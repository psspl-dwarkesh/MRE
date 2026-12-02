// Client-side platform engine: an external store (for useSyncExternalStore)
// that runs simulations, a fleet heartbeat, ingestion and the rule engine.
// Configuration persists to this browser only; telemetry lives in memory.
//
// Persistence rules:
// - Nothing is written until the viewer changes something (`touched`), so a
//   visitor who only looks always gets the current seed.
// - Snapshots record the seed version; one saved against another seed is
//   discarded on load.
// - Several tabs share one snapshot. Explicit changes are written at once; a tab
//   adopts what another tab wrote (storage event) and never writes derived
//   telemetry over a snapshot that changed since it last synced.
// - Every explicit change first catches up with the stored snapshot, so it is
//   applied to (and written over) the newest configuration even when this tab
//   has not handled another tab's storage event yet: the event is still queued,
//   or the tab was frozen in the background or restored from the back/forward
//   cache. Becoming visible again catches up the same way.

import type { Alert, AttributeDef, Device, DeviceType, Entity, Rule, Scenario, Simulation, StressResult } from "./types.ts";
import type { IotState, Latest, Notice, RuleLogEntry } from "./state.ts";
import { EMPTY_INGEST, initIotState } from "./state.ts";
import { historySeries, sampleDevice, seriesStats, spliceLive, type Point, type SplicedSeries } from "./history.ts";
import { scenarioApplies, simTick } from "./sim.ts";
import { validateReading } from "./ingest.ts";
import { checkCondition, ruleApplies, thresholdLabel } from "./rules.ts";
import { runStress, type StressOptions } from "./stress.ts";
import { SEED_VERSION, deviceGeo } from "./seed.ts";
import { descendantIds, safeDecimals } from "./select.ts";
import { hashStr, rng } from "./prng.ts";

const STORAGE_KEY = "ap-iot-v1";
const TICK_MS = 250;
const HEARTBEAT_MS = 5000;
const BUFFER_CAP = 900;
const LIVE_SEED_SPAN = 5 * 60_000;
const LIVE_SEED_STEP = 5000;
const SAVE_DEBOUNCE_MS = 1500;

/** Highest attribute precision the platform accepts (matches the device type editor). */
export const MAX_DECIMALS = 3;

const perfNow = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

type Persisted = Pick<
  IotState,
  "entities" | "types" | "devices" | "rules" | "alerts" | "ruleStats" | "ruleLog" | "sims" | "stress" | "seq" | "touched"
> & {
  v: 1;
  /** Seed the snapshot was built on (SEED_VERSION). */
  seed: number;
  /** Unique per write, so a tab can tell whether storage changed since it last synced. */
  rev: string;
  savedAt: number;
};

const slug = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 18) || "X";

/** Attribute precision as a whole number the formatter and rounding can always use. */
function normaliseType(t: DeviceType): DeviceType {
  if (t.attributes.every((a) => safeDecimals(a.decimals, MAX_DECIMALS) === a.decimals)) return t;
  return { ...t, attributes: t.attributes.map((a) => ({ ...a, decimals: safeDecimals(a.decimals, MAX_DECIMALS) })) };
}

/** A stored snapshot this version can use, or null (absent, unreadable, older seed or never touched). */
function parseStored(raw: string | null): Persisted | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<Persisted> | null;
    if (!p || p.v !== 1 || p.seed !== SEED_VERSION || p.touched !== true || typeof p.rev !== "string") return null;
    const lists = [p.entities, p.types, p.devices, p.rules, p.alerts, p.ruleLog, p.sims, p.stress];
    if (!lists.every(Array.isArray) || !p.seq || !p.ruleStats) return null;
    return p as Persisted;
  } catch {
    return null;
  }
}

function fromPersisted(p: Persisted, now: number): IotState {
  const types = p.types.map(normaliseType);
  return {
    entities: p.entities,
    types,
    devices: p.devices,
    rules: p.rules,
    alerts: p.alerts,
    ruleStats: p.ruleStats,
    ruleLog: p.ruleLog,
    sims: p.sims,
    stress: p.stress,
    seq: p.seq,
    touched: true,
    stressProgress: null,
    ingest: EMPTY_INGEST(now),
    notices: [],
    now,
    // Devices that were online when saved report again now; offline ones keep their last values.
    latest: Object.fromEntries(
      p.devices.map((d) => {
        const type = types.find((t) => t.id === d.typeId);
        const t = d.connectivity === "offline" ? d.lastSeen : now;
        return [d.id, { t, values: type ? sampleDevice({ ...d, connectivity: "online" }, type, t) : {} }];
      }),
    ),
  };
}

const hasKey = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export class IotEngine {
  private s: IotState;
  private published: IotState;
  private listeners = new Set<() => void>();
  private buffers = new Map<string, Point[]>();
  /** Devices whose live buffers exist; each of their reading sets is buffered for every attribute. */
  private liveDevices = new Set<string>();
  private prevVal = new Map<string, number>();
  private sustained = new Map<string, number>();
  private simRng = new Map<string, () => number>();
  private dirty = false;
  private persistDirty = false;
  /** An explicit change by the viewer (not derived telemetry) is waiting to be written. */
  private userDirty = false;
  private commitQueued = false;
  /** Revision of the stored snapshot this tab last loaded, adopted or wrote. */
  private rev: string | null = null;
  private readonly tabId = Math.random().toString(36).slice(2, 8);
  private writes = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastHeartbeat = 0;
  private lastSecond = 0;
  private secCount = 0;
  private lastNowUpdate = 0;
  private stressing = false;

  constructor(initial?: IotState) {
    const now = Date.now();
    if (initial) {
      this.s = initial;
    } else {
      const stored = IotEngine.readStored();
      this.s = stored ? fromPersisted(stored, now) : initIotState(now);
      this.rev = stored?.rev ?? null;
    }
    this.published = this.snapshot();
  }

  /* ---------------- store contract ---------------- */

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.published;

  private snapshot(): IotState {
    return {
      ...this.s,
      ruleStats: { ...this.s.ruleStats },
      ingest: { ...this.s.ingest, rate: [...this.s.ingest.rate], latency: [...this.s.ingest.latency], failedReasons: { ...this.s.ingest.failedReasons } },
      latest: { ...this.s.latest },
    };
  }

  private flush() {
    if (!this.dirty) return;
    this.dirty = false;
    this.published = this.snapshot();
    for (const l of this.listeners) l();
  }

  /**
   * Apply a state change. `touch` marks an explicit change by the viewer: it is
   * written straight away. `persist` marks derived data worth keeping (alerts,
   * simulation progress): it is written after a short debounce.
   */
  private patch(p: Partial<IotState>, opts: { persist?: boolean; touch?: boolean; now?: boolean } = {}) {
    this.s = { ...this.s, ...p };
    if (opts.touch) {
      this.s.touched = true;
      this.commit();
    } else if (opts.persist) {
      this.schedulePersist();
    }
    this.dirty = true;
    if (opts.now) this.flush();
  }

  /* ---------------- lifecycle ---------------- */

  start() {
    if (this.timer) return;
    const now = Date.now();
    // Close simulations that ran out while the page was closed.
    const expired = this.s.sims.filter((x) => x.status === "running" && x.endsAt <= now);
    if (expired.length) {
      const ids = new Set(expired.map((x) => x.id));
      this.patch(
        {
          sims: this.s.sims.map((x) => (ids.has(x.id) ? { ...x, status: "completed" as const, endedAt: x.endsAt } : x)),
          devices: this.reconnected(expired, now),
        },
        { persist: true },
      );
    }
    this.patch({ now });
    this.lastSecond = Math.floor(now / 1000);
    this.lastHeartbeat = now - HEARTBEAT_MS + 600;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", this.flushPersist);
      window.addEventListener("pageshow", this.onPageShow);
      window.addEventListener("storage", this.onStorage);
      document.addEventListener("visibilitychange", this.onVisibility);
    }
    this.flush();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", this.flushPersist);
      window.removeEventListener("pageshow", this.onPageShow);
      window.removeEventListener("storage", this.onStorage);
      document.removeEventListener("visibilitychange", this.onVisibility);
    }
    if (this.persistDirty) this.save();
  }

  /** Write pending changes now (page hidden or unloading) instead of waiting for the debounce. */
  private flushPersist = () => {
    if (!this.persistDirty) return;
    this.save();
  };

  /** Hidden: write pending changes now. Visible again: catch up with writes missed while frozen in the background. */
  private onVisibility = () => {
    if (document.visibilityState === "hidden") this.flushPersist();
    else this.sync();
  };

  /** Restored from the back/forward cache, which delivers no storage events. */
  private onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) this.sync();
  };

  private tick() {
    const now = Date.now();
    let sims = this.s.sims;
    let simsChanged = false;
    const ended: Simulation[] = [];
    const edit = (i: number, next: Simulation) => {
      if (sims === this.s.sims) sims = [...sims];
      sims[i] = next;
      simsChanged = true;
    };

    for (let i = 0; i < sims.length; i++) {
      const sim = sims[i];
      if (sim.status !== "running") continue;
      if (now >= sim.endsAt) {
        edit(i, { ...sim, status: "completed", endedAt: sim.endsAt });
        ended.push(sim);
        continue;
      }
      const ivl = sim.intervalSec * 1000;
      if (now - sim.lastTick < ivl) continue;
      const device = this.s.devices.find((d) => d.id === sim.deviceId);
      const type = device && this.s.types.find((t) => t.id === device.typeId);
      if (!device || !type) {
        edit(i, { ...sim, status: "stopped", endedAt: now });
        continue;
      }
      let r = this.simRng.get(sim.id);
      if (!r) this.simRng.set(sim.id, (r = rng(hashStr(sim.id) ^ sim.startedAt)));
      const tick = simTick(device, type, sim.scenario, sim.startedAt, now, r);
      if (tick.disconnected) {
        // The whole reading set is lost: count every reading, and leave a gap in the live chart.
        this.fail("Dropped heartbeat", type.attributes.length);
        if (this.liveDevices.has(device.id)) for (const a of type.attributes) this.pushLive(device.id, a.key, { t: now, v: null });
        if (device.connectivity === "online") this.setConnectivity(device.id, "offline");
      } else {
        if (device.connectivity === "offline") this.setConnectivity(device.id, "online");
        this.ingestSet(device.id, tick.values, now);
      }
      edit(i, { ...sim, lastTick: sim.lastTick + ivl * Math.floor((now - sim.lastTick) / ivl), records: sim.records + type.attributes.length });
    }
    if (simsChanged) this.patch(ended.length ? { sims, devices: this.reconnected(ended, now) } : { sims }, { persist: true });

    if (now - this.lastHeartbeat >= HEARTBEAT_MS) {
      this.lastHeartbeat = now;
      const simulated = new Set(this.s.sims.filter((x) => x.status === "running").map((x) => x.deviceId));
      for (const d of this.s.devices) {
        if (d.connectivity !== "online" || simulated.has(d.id)) continue;
        const type = this.s.types.find((t) => t.id === d.typeId);
        if (type) this.ingestSet(d.id, sampleDevice(d, type, now), now);
      }
    }

    const sec = Math.floor(now / 1000);
    if (sec !== this.lastSecond) {
      const steps = Math.min(60, sec - this.lastSecond);
      const rate = this.s.ingest.rate;
      rate.push(this.secCount);
      for (let k = 1; k < steps; k++) rate.push(0);
      while (rate.length > 60) rate.shift();
      this.secCount = 0;
      this.lastSecond = sec;
      this.dirty = true;
    }
    if (now - this.lastNowUpdate >= 1000) {
      this.lastNowUpdate = now;
      this.s.now = now;
      this.dirty = true;
    }
    this.flush();
  }

  /**
   * Devices with a dropout simulation among `ended` go back online. Only that
   * scenario takes a device offline, and every simulation starts with the device
   * online, so ending one hands the device back connected and the heartbeat resumes.
   */
  private reconnected(ended: Simulation[], now: number): Device[] {
    const ids = new Set(ended.filter((x) => x.scenario === "dropout").map((x) => x.deviceId));
    if (!ids.size || !this.s.devices.some((d) => ids.has(d.id) && d.connectivity === "offline")) return this.s.devices;
    return this.s.devices.map((d) => (ids.has(d.id) && d.connectivity === "offline" ? { ...d, connectivity: "online" as const, lastSeen: now } : d));
  }

  /* ---------------- ingestion and rules ---------------- */

  private fail(reason: string, n: number) {
    const ing = this.s.ingest;
    ing.failed += n;
    ing.failedReasons[reason] = (ing.failedReasons[reason] ?? 0) + n;
    this.dirty = true;
  }

  private setConnectivity(id: string, c: Device["connectivity"]) {
    this.s.devices = this.s.devices.map((d) => (d.id === id ? { ...d, connectivity: c } : d));
    this.dirty = true;
  }

  /** Validate → normalise → buffer → evaluate rules for one device reading set. */
  ingestSet(deviceId: string, values: Record<string, number | null>, t: number) {
    const p0 = perfNow();
    const device = this.s.devices.find((d) => d.id === deviceId);
    const type = device && this.s.types.find((x) => x.id === device.typeId);
    if (!device || !type) {
      this.fail("Unknown device", Object.keys(values).length);
      return;
    }
    const live = this.liveDevices.has(deviceId);
    const prevLatest = this.s.latest[deviceId];
    const latest: Latest = { t, values: { ...(prevLatest?.values ?? {}) } };
    const ing = this.s.ingest;
    for (const [key, raw] of Object.entries(values)) {
      const def = type.attributes.find((a) => a.key === key);
      const res = validateReading(raw, def);
      if (!res.ok) {
        this.fail(res.reason, 1);
        if (res.reason === "Missing value") latest.values[key] = null;
        // A rejected reading is a gap in the live chart and counts as missing.
        if (live && def) this.pushLive(deviceId, key, { t, v: null });
        continue;
      }
      ing.accepted++;
      this.secCount++;
      latest.values[key] = res.v;
      if (live) this.pushLive(deviceId, key, { t, v: res.v });
      const bk = `${deviceId}|${key}`;
      const prev = this.prevVal.get(bk) ?? null;
      this.prevVal.set(bk, res.v);
      for (const rule of this.s.rules) {
        if (!ruleApplies(rule, device, type, key)) continue;
        const sk = `${rule.id}|${deviceId}`;
        const st = (this.s.ruleStats[rule.id] ??= { evaluated: 0, triggered: 0, lastTriggered: null });
        st.evaluated++;
        const out = checkCondition(rule, { v: res.v, prev, t, since: this.sustained.get(sk) ?? null, decimals: def!.decimals });
        if (out.since == null) this.sustained.delete(sk);
        else this.sustained.set(sk, out.since);
        if (out.hit) this.raise(rule, device, def!, res.v, t);
      }
    }
    // Keep all of the device's series on the same timestamps, so one reading set is one export row.
    if (live) for (const a of type.attributes) if (!hasKey(values, a.key)) this.pushLive(deviceId, a.key, { t, v: null });
    this.s.latest[deviceId] = latest;
    if (device.lastSeen !== t) {
      const idx = this.s.devices.indexOf(device);
      const devices = [...this.s.devices];
      devices[idx] = { ...devices[idx], lastSeen: t };
      this.s.devices = devices;
    }
    ing.latency.push(perfNow() - p0);
    if (ing.latency.length > 400) ing.latency.splice(0, ing.latency.length - 400);
    this.dirty = true;
  }

  private log(e: Omit<RuleLogEntry, "id">) {
    const id = `L-${this.s.seq.log}`;
    this.s.seq = { ...this.s.seq, log: this.s.seq.log + 1 };
    this.s.ruleLog = [{ id, ...e }, ...this.s.ruleLog].slice(0, 400);
  }

  private raise(rule: Rule, device: Device, def: AttributeDef, v: number, t: number) {
    const st = this.s.ruleStats[rule.id];
    st.triggered++;
    st.lastTriggered = t;
    const threshold = thresholdLabel(rule, def.unit);
    // A hit only adds to an open alert raised under the rule as it is now. After the
    // rule's attribute, condition or severity is edited, hits open a new alert, so an
    // alert never mixes readings of different attributes or thresholds.
    const idx = this.s.alerts.findIndex(
      (a) =>
        a.ruleId === rule.id &&
        a.deviceId === device.id &&
        a.status !== "resolved" &&
        a.attr === def.key &&
        a.threshold === threshold &&
        a.severity === rule.severity,
    );
    if (idx >= 0) {
      const a = this.s.alerts[idx];
      const alerts = [...this.s.alerts];
      alerts[idx] = { ...a, ruleName: rule.name, lastT: t, occurrences: a.occurrences + 1, value: v };
      this.s.alerts = alerts;
      const lastLog = this.s.ruleLog.find((l) => l.alertId === a.id);
      if (!lastLog || t - lastLog.t > 60_000) this.log({ t, ruleId: rule.id, ruleName: rule.name, deviceId: device.id, attr: def.key, value: v, alertId: a.id, kind: "repeat" });
    } else {
      const id = `AL-${this.s.seq.alert}`;
      this.s.seq = { ...this.s.seq, alert: this.s.seq.alert + 1 };
      const alert: Alert = {
        id,
        ruleId: rule.id,
        ruleName: rule.name,
        deviceId: device.id,
        entityId: device.entityId,
        attr: def.key,
        severity: rule.severity,
        value: v,
        threshold,
        message: `${device.name} — ${rule.name.charAt(0).toLowerCase()}${rule.name.slice(1)}`,
        t,
        lastT: t,
        occurrences: 1,
        status: "active",
      };
      let alerts = [alert, ...this.s.alerts];
      if (alerts.length > 400) {
        const drop = alerts.map((x, i) => [x, i] as const).reverse().find(([x]) => x.status === "resolved");
        if (drop) alerts = alerts.filter((_, i) => i !== drop[1]);
      }
      this.s.alerts = alerts;
      const notice: Notice = { id: `N-${id}`, alertId: id, severity: rule.severity, title: alert.message, t };
      this.s.notices = [notice, ...this.s.notices].slice(0, 5);
      this.log({ t, ruleId: rule.id, ruleName: rule.name, deviceId: device.id, attr: def.key, value: v, alertId: id, kind: "opened" });
    }
    this.schedulePersist();
  }

  /* ---------------- telemetry access ---------------- */

  /**
   * Live buffer for one attribute. The first request for a device creates the
   * buffers of all its attributes from one five-minute grid of history; from then
   * on every reading set (accepted, rejected or dropped) is appended to all of
   * them at the same timestamp, so the series line up row for row.
   */
  liveSeries(deviceId: string, attr: string): Point[] {
    const have = this.buffers.get(`${deviceId}|${attr}`);
    if (have) return have;
    if (!this.liveDevices.has(deviceId)) this.seedLive(deviceId);
    return this.buffers.get(`${deviceId}|${attr}`) ?? this.alignedBuffer(deviceId, attr, Infinity);
  }

  /**
   * A history range with the live tail spliced in: deterministic history up to
   * the first buffered reading, then the ingested (and simulated) readings
   * averaged per `step`. Use it for the 1h–7d views and their CSV export, so
   * ranges show what was actually ingested, alert excursions included.
   */
  rangeSeries(deviceId: string, attr: string, from: number, to: number, step: number): SplicedSeries {
    const device = this.s.devices.find((d) => d.id === deviceId);
    const type = device && this.s.types.find((t) => t.id === device.typeId);
    if (!device || !type) return { points: [], stats: seriesStats([]) };
    const def = type.attributes.find((a) => a.key === attr);
    const history = historySeries(device, type, attr, from, to, step);
    return spliceLive(history, this.liveSeries(deviceId, attr), { from, to, step, decimals: def?.decimals });
  }

  /** Create the buffers of every attribute of a device from one shared grid. */
  private seedLive(deviceId: string) {
    const device = this.s.devices.find((d) => d.id === deviceId);
    const type = device && this.s.types.find((t) => t.id === device.typeId);
    if (!device || !type) return;
    const bufs = type.attributes.map((a) => {
      const buf: Point[] = [];
      this.buffers.set(`${deviceId}|${a.key}`, buf);
      return [a.key, buf] as const;
    });
    const now = Date.now();
    for (let t = Math.ceil((now - LIVE_SEED_SPAN) / LIVE_SEED_STEP) * LIVE_SEED_STEP; t < now - LIVE_SEED_STEP; t += LIVE_SEED_STEP) {
      const vals = sampleDevice(device, type, t);
      // An offline device has no values after it was last seen; those grid points are left out for every series alike.
      if (type.attributes.every((a) => vals[a.key] == null)) continue;
      for (const [k, buf] of bufs) buf.push({ t, v: vals[k] ?? null });
    }
    this.liveDevices.add(deviceId);
  }

  /**
   * Buffer for an attribute that has none yet although its device is live (the
   * attribute was added to the type later), filled with history on the
   * timestamps its sibling series already hold before `before`.
   */
  private alignedBuffer(deviceId: string, key: string, before: number): Point[] {
    const device = this.s.devices.find((d) => d.id === deviceId);
    const type = device && this.s.types.find((t) => t.id === device.typeId);
    let times: number[] = [];
    for (const a of type?.attributes ?? []) {
      const sibling = this.buffers.get(`${deviceId}|${a.key}`);
      if (sibling && a.key !== key) {
        times = sibling.filter((p) => p.t < before).map((p) => p.t);
        break;
      }
    }
    const buf: Point[] = device && type ? times.map((t) => ({ t, v: sampleDevice(device, type, t)[key] ?? null })) : [];
    this.buffers.set(`${deviceId}|${key}`, buf);
    return buf;
  }

  private pushLive(deviceId: string, key: string, p: Point) {
    const buf = this.buffers.get(`${deviceId}|${key}`) ?? this.alignedBuffer(deviceId, key, p.t);
    buf.push(p);
    if (buf.length > BUFFER_CAP) buf.splice(0, buf.length - BUFFER_CAP);
  }

  /** Forget the in-memory telemetry of a device (it was deleted). */
  private dropTelemetry(deviceId: string) {
    const prefix = `${deviceId}|`;
    for (const k of [...this.buffers.keys()]) if (k.startsWith(prefix)) this.buffers.delete(k);
    for (const k of [...this.prevVal.keys()]) if (k.startsWith(prefix)) this.prevVal.delete(k);
    for (const k of [...this.sustained.keys()]) if (k.endsWith(`|${deviceId}`)) this.sustained.delete(k);
    for (const x of this.s.sims) if (x.deviceId === deviceId) this.simRng.delete(x.id);
    this.liveDevices.delete(deviceId);
  }

  /* ---------------- persistence ---------------- */

  /** Derived data (alerts, simulation progress): written after a short debounce. */
  private schedulePersist() {
    this.persistDirty = true;
    if (this.saveTimer || typeof window === "undefined") return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save();
    }, SAVE_DEBOUNCE_MS);
  }

  /** Explicit changes: written once the current task's patches are done, before another tab can interleave. */
  private commit() {
    this.persistDirty = true;
    this.userDirty = true;
    if (this.commitQueued || typeof window === "undefined") return;
    this.commitQueued = true;
    queueMicrotask(() => {
      this.commitQueued = false;
      this.flushPersist();
    });
  }

  private save() {
    const explicit = this.userDirty;
    this.persistDirty = false;
    this.userDirty = false;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    // Passive viewing never writes, so a visitor who changed nothing always gets the current seed.
    if (!this.s.touched || typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const stored = parseStored(raw);
      // null: nothing stored. undefined: a snapshot this version cannot use, which ours replaces.
      // An explicit change caught up with storage when it started (sync) and is written in the
      // same task, so it already contains any other tab's write; only derived data can be stale.
      const storedRev = raw == null ? null : stored ? stored.rev : undefined;
      if (!explicit && storedRev !== undefined && storedRev !== this.rev) {
        // Another tab wrote (or reset the demo) after this tab last synced, and its storage
        // event has not arrived yet. Only derived telemetry is pending here: take theirs.
        this.adopt(stored);
        return;
      }
      const s = this.s;
      const rev = `${Date.now().toString(36)}-${this.tabId}-${++this.writes}`;
      const data: Persisted = {
        v: 1,
        seed: SEED_VERSION,
        rev,
        savedAt: Date.now(),
        entities: s.entities,
        types: s.types,
        devices: s.devices,
        rules: s.rules,
        alerts: s.alerts.slice(0, 250),
        ruleStats: s.ruleStats,
        ruleLog: s.ruleLog.slice(0, 200),
        sims: s.sims.slice(0, 60),
        stress: s.stress.slice(0, 20),
        seq: s.seq,
        touched: s.touched,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      this.rev = rev;
    } catch {
      /* storage full or blocked: keep running in memory */
    }
  }

  /** Another tab changed the shared snapshot: adopt it instead of later writing an older one over it. */
  private onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== STORAGE_KEY) return;
    try {
      if (e.storageArea !== localStorage) return;
    } catch {
      return;
    }
    if (e.newValue == null) {
      this.adopt(null);
      return;
    }
    const p = parseStored(e.newValue);
    // Ignore snapshots this version cannot use (another app version) and echoes of our own write.
    if (!p || p.rev === this.rev) return;
    if (this.userDirty) {
      // This tab's explicit change is newer than their write: write it, and the other tab adopts it.
      this.flushPersist();
      return;
    }
    this.adopt(p);
  };

  /**
   * Catch up with the stored snapshot when another tab changed it after this tab
   * last synced and its storage event has not been handled here (still queued,
   * or missed while frozen or in the back/forward cache). Called before every
   * explicit change, so the change applies to the newest configuration instead
   * of being written over it. Skipped while this tab's own explicit change is
   * waiting to be written: that one is newer.
   */
  private sync() {
    if (this.userDirty || typeof window === "undefined") return;
    let raw: string | null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      return;
    }
    if (raw == null) {
      // Another tab reset the demo (or cleared site data) after this tab wrote or adopted a snapshot.
      if (this.rev !== null) this.adopt(null);
      return;
    }
    // A snapshot this version cannot use is left for this tab's next write to replace.
    const stored = parseStored(raw);
    if (stored && stored.rev !== this.rev) this.adopt(stored);
  }

  /**
   * Replace configuration with a snapshot another tab wrote, keeping this tab's
   * in-memory telemetry (buffers, ingest counters, latest values). `null` means
   * the other tab reset the demo.
   */
  private adopt(p: Persisted | null) {
    const now = Date.now();
    if (!p) {
      this.resetMemory(now);
      return;
    }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.persistDirty = false;
    this.userDirty = false;
    const next = fromPersisted(p, now);
    const ids = new Set(next.devices.map((d) => d.id));
    const latest: Record<string, Latest> = { ...next.latest };
    for (const [id, l] of Object.entries(this.s.latest)) if (ids.has(id)) latest[id] = l;
    for (const id of [...this.liveDevices]) if (!ids.has(id)) this.dropTelemetry(id);
    // Sustained windows survive unless their rule changed or went away.
    const ruleKey = (r: Rule | undefined) => (r ? JSON.stringify(r) : "");
    for (const k of [...this.sustained.keys()]) {
      const ruleId = k.slice(0, k.indexOf("|"));
      if (ruleKey(this.s.rules.find((r) => r.id === ruleId)) !== ruleKey(next.rules.find((r) => r.id === ruleId))) this.sustained.delete(k);
    }
    this.s = {
      ...next,
      latest,
      ingest: this.s.ingest,
      notices: this.s.notices.filter((n) => next.alerts.some((a) => a.id === n.alertId)),
      stressProgress: this.s.stressProgress,
    };
    this.rev = p.rev;
    this.dirty = true;
    this.flush();
  }

  /** The stored snapshot when this version can use it. An unusable one (older seed, never touched) is removed. */
  private static readStored(): Persisted | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const p = parseStored(raw);
      if (raw && !p) localStorage.removeItem(STORAGE_KEY);
      return p;
    } catch {
      return null;
    }
  }

  static load(now: number): IotState | null {
    const p = IotEngine.readStored();
    return p ? fromPersisted(p, now) : null;
  }

  /* ---------------- actions: hierarchy ---------------- */

  addEntity(parentId: string | null, name: string, level: string): string {
    this.sync();
    const clean = name.trim();
    const parent = parentId ? this.s.entities.find((e) => e.id === parentId) : null;
    let id = parent ? `${parent.id}-${slug(clean).slice(0, 4)}` : slug(clean).slice(0, 4);
    let n = 2;
    while (this.s.entities.some((e) => e.id === id)) id = `${id.replace(/-\d+$/, "")}-${n++}`;
    const entity: Entity = { id, name: clean, parentId, level: level.trim() || "Group" };
    this.patch({ entities: [...this.s.entities, entity] }, { touch: true, now: true });
    return id;
  }

  renameEntity(id: string, name: string, level?: string) {
    this.sync();
    this.patch(
      { entities: this.s.entities.map((e) => (e.id === id ? { ...e, name: name.trim() || e.name, level: level?.trim() || e.level } : e)) },
      { touch: true, now: true },
    );
  }

  /** Returns an error message when the entity still holds children or devices. */
  deleteEntity(id: string): string | null {
    this.sync();
    if (this.s.entities.some((e) => e.parentId === id)) return "Remove or move its child entities first.";
    const ids = descendantIds(this.s.entities, id);
    const n = this.s.devices.filter((d) => ids.has(d.entityId)).length;
    if (n) return `${n === 1 ? "1 device is" : `${n} devices are`} still assigned here. Move ${n === 1 ? "it" : "them"} to another entity or delete ${n === 1 ? "it" : "them"} first.`;
    this.patch({ entities: this.s.entities.filter((e) => e.id !== id) }, { touch: true, now: true });
    return null;
  }

  /* ---------------- actions: devices and types ---------------- */

  registerDevice(input: { name: string; typeId: string; entityId: string; meta: Device["meta"]; id?: string }): string {
    this.sync();
    const type = this.s.types.find((t) => t.id === input.typeId);
    const prefix = type ? slug(type.name).replace(/-/g, "").slice(0, 3) : "DEV";
    let id = input.id?.trim().toUpperCase() || `${prefix}-${this.s.seq.device}`;
    while (this.s.devices.some((d) => d.id === id)) id = `${id}-B`;
    const now = Date.now();
    const device: Device = {
      id,
      name: input.name.trim(),
      typeId: input.typeId,
      entityId: input.entityId,
      connectivity: "online",
      lastSeen: now,
      meta: input.meta,
      geo: deviceGeo(this.s.entities, input.entityId, id),
      condition: "normal",
    };
    const latest = { ...this.s.latest, [id]: { t: now, values: type ? sampleDevice(device, type, now) : {} } };
    this.s.latest = latest;
    this.patch({ devices: [...this.s.devices, device], seq: { ...this.s.seq, device: this.s.seq.device + 1 } }, { touch: true, now: true });
    return id;
  }

  /**
   * Update a device's master data. A new `entityId` re-parents it: the map position
   * follows the new site and its open alerts move with it. An unknown entity id is ignored.
   */
  updateDevice(id: string, p: Partial<Pick<Device, "name" | "entityId" | "meta" | "typeId">>) {
    this.sync();
    const cur = this.s.devices.find((d) => d.id === id);
    if (!cur) return;
    const { entityId, ...rest } = p;
    const moved = entityId != null && entityId !== cur.entityId && this.s.entities.some((e) => e.id === entityId);
    const next: Device = { ...cur, ...rest };
    if (moved) {
      next.entityId = entityId;
      next.geo = deviceGeo(this.s.entities, entityId, id);
    }
    this.patch(
      {
        devices: this.s.devices.map((d) => (d.id === id ? next : d)),
        alerts: moved ? this.s.alerts.map((a) => (a.deviceId === id && a.status !== "resolved" ? { ...a, entityId } : a)) : this.s.alerts,
      },
      { touch: true, now: true },
    );
  }

  /** Re-parent a device in the hierarchy. Returns an error message, or null when done. */
  moveDevice(id: string, entityId: string): string | null {
    this.sync();
    const device = this.s.devices.find((d) => d.id === id);
    if (!device) return `Device ${id} is not registered.`;
    if (!this.s.entities.some((e) => e.id === entityId)) return "Choose a position that exists in the hierarchy.";
    if (device.entityId !== entityId) this.updateDevice(id, { entityId });
    return null;
  }

  setDeviceOnline(id: string, online: boolean) {
    this.sync();
    const now = Date.now();
    this.patch(
      {
        devices: this.s.devices.map((d) => (d.id === id ? { ...d, connectivity: online ? "online" : "offline", lastSeen: online ? now : d.lastSeen } : d)),
        // Disconnecting ends the device's running simulation; otherwise its next tick would reconnect it.
        sims: online ? this.s.sims : this.s.sims.map((x) => (x.deviceId === id && x.status === "running" ? { ...x, status: "stopped" as const, endedAt: now } : x)),
      },
      { touch: true, now: true },
    );
  }

  /**
   * Remove a device from the registry. Its running simulation stops, its open
   * alerts are resolved with a note (nothing is left to work on), and its alert
   * and rule history stay for the record.
   */
  deleteDevice(id: string) {
    this.sync();
    const device = this.s.devices.find((d) => d.id === id);
    if (!device) return;
    const now = Date.now();
    this.dropTelemetry(id);
    const closing = "Closed automatically: device deleted from the registry.";
    const alerts = this.s.alerts.map((a) => {
      if (a.deviceId !== id || a.status === "resolved") return a;
      this.log({ t: now, ruleId: a.ruleId, ruleName: a.ruleName, deviceId: a.deviceId, attr: a.attr, value: a.value, alertId: a.id, kind: "resolved" });
      return { ...a, status: "resolved" as const, resolvedBy: "System", resolvedAt: now, note: a.note ? `${a.note} ${closing}` : closing, ackBy: a.ackBy ?? "System", ackAt: a.ackAt ?? now };
    });
    const latest = { ...this.s.latest };
    delete latest[id];
    this.s.latest = latest;
    this.patch(
      {
        devices: this.s.devices.filter((d) => d.id !== id),
        sims: this.s.sims.map((x) => (x.deviceId === id && x.status === "running" ? { ...x, status: "stopped" as const, endedAt: now } : x)),
        alerts,
        notices: this.s.notices.filter((n) => !alerts.some((a) => a.id === n.alertId && a.deviceId === id)),
      },
      { touch: true, now: true },
    );
  }

  addDeviceType(input: Omit<DeviceType, "id">): string {
    this.sync();
    let id = slug(input.name).toLowerCase();
    while (this.s.types.some((t) => t.id === id)) id = `${id}-2`;
    this.patch({ types: [...this.s.types, normaliseType({ ...input, id })] }, { touch: true, now: true });
    return id;
  }

  updateDeviceType(id: string, p: Partial<Omit<DeviceType, "id">>) {
    this.sync();
    this.patch({ types: this.s.types.map((t) => (t.id === id ? normaliseType({ ...t, ...p }) : t)) }, { touch: true, now: true });
  }

  /* ---------------- actions: rules ---------------- */

  addRule(input: Omit<Rule, "id" | "createdAt" | "action">): string {
    this.sync();
    const id = `R-${String(this.s.seq.rule).padStart(3, "0")}`;
    const rule: Rule = { ...input, id, action: "alert", createdAt: Date.now() };
    this.patch(
      {
        rules: [...this.s.rules, rule],
        ruleStats: { ...this.s.ruleStats, [id]: { evaluated: 0, triggered: 0, lastTriggered: null } },
        seq: { ...this.s.seq, rule: this.s.seq.rule + 1 },
      },
      { touch: true, now: true },
    );
    return id;
  }

  updateRule(id: string, p: Partial<Omit<Rule, "id" | "createdAt" | "action">>) {
    this.sync();
    for (const k of [...this.sustained.keys()]) if (k.startsWith(`${id}|`)) this.sustained.delete(k);
    this.patch({ rules: this.s.rules.map((r) => (r.id === id ? { ...r, ...p } : r)) }, { touch: true, now: true });
  }

  toggleRule(id: string) {
    this.sync();
    const r = this.s.rules.find((x) => x.id === id);
    if (r) this.updateRule(id, { enabled: !r.enabled });
  }

  deleteRule(id: string) {
    this.sync();
    for (const k of [...this.sustained.keys()]) if (k.startsWith(`${id}|`)) this.sustained.delete(k);
    this.patch({ rules: this.s.rules.filter((r) => r.id !== id) }, { touch: true, now: true });
  }

  /* ---------------- actions: alerts ---------------- */

  ackAlerts(ids: string[], by: string) {
    this.sync();
    const now = Date.now();
    const set = new Set(ids);
    const alerts = this.s.alerts.map((a) => {
      if (!set.has(a.id) || a.status !== "active") return a;
      this.log({ t: now, ruleId: a.ruleId, ruleName: a.ruleName, deviceId: a.deviceId, attr: a.attr, value: a.value, alertId: a.id, kind: "acknowledged" });
      return { ...a, status: "acknowledged" as const, ackBy: by, ackAt: now };
    });
    this.patch({ alerts }, { touch: true, now: true });
  }

  resolveAlerts(ids: string[], by: string, note: string) {
    this.sync();
    const now = Date.now();
    const set = new Set(ids);
    const alerts = this.s.alerts.map((a) => {
      if (!set.has(a.id) || a.status === "resolved") return a;
      this.log({ t: now, ruleId: a.ruleId, ruleName: a.ruleName, deviceId: a.deviceId, attr: a.attr, value: a.value, alertId: a.id, kind: "resolved" });
      return { ...a, status: "resolved" as const, resolvedBy: by, resolvedAt: now, note: note.trim() || a.note, ackBy: a.ackBy ?? by, ackAt: a.ackAt ?? now };
    });
    this.patch({ alerts }, { touch: true, now: true });
  }

  dismissNotice(id: string) {
    this.patch({ notices: this.s.notices.filter((n) => n.id !== id) }, { now: true });
  }

  /* ---------------- actions: simulation ---------------- */

  startSim(input: { deviceId: string; intervalSec: 1 | 3 | 5; durationMin: number; scenario: Scenario }): string {
    this.sync();
    const now = Date.now();
    const id = `SIM-${String(this.s.seq.sim).padStart(4, "0")}`;
    const durationMin = Math.min(30, Math.max(1, input.durationMin));
    const sim: Simulation = {
      id,
      ...input,
      durationMin,
      startedAt: now,
      endsAt: now + durationMin * 60_000,
      records: 0,
      status: "running",
      lastTick: now - input.intervalSec * 1000,
    };
    const sims = this.s.sims.map((x) => (x.deviceId === input.deviceId && x.status === "running" ? { ...x, status: "stopped" as const, endedAt: now } : x));
    const devices = this.s.devices.map((d) => (d.id === input.deviceId ? { ...d, connectivity: "online" as const, lastSeen: now } : d));
    this.patch({ sims: [sim, ...sims].slice(0, 120), devices, seq: { ...this.s.seq, sim: this.s.seq.sim + 1 } }, { touch: true, now: true });
    return id;
  }

  /**
   * Start one simulation per device, cycling through the given scenarios. Each
   * device only gets scenarios that change its readings; a device none of them
   * fit runs normal operation.
   */
  startFleetSim(deviceIds: string[], scenarios: Scenario[], intervalSec: 1 | 3 | 5, durationMin: number): number {
    this.sync();
    deviceIds.forEach((id, i) => {
      const device = this.s.devices.find((d) => d.id === id);
      const type = device && this.s.types.find((t) => t.id === device.typeId);
      const fits = type ? scenarios.filter((sc) => scenarioApplies(sc, type)) : scenarios;
      const pool: Scenario[] = fits.length ? fits : ["normal"];
      this.startSim({ deviceId: id, intervalSec, durationMin, scenario: pool[i % pool.length] });
    });
    return deviceIds.length;
  }

  stopSim(id: string) {
    this.sync();
    const now = Date.now();
    const ended = this.s.sims.filter((x) => x.id === id && x.status === "running");
    this.patch(
      {
        sims: this.s.sims.map((x) => (x.id === id && x.status === "running" ? { ...x, status: "stopped" as const, endedAt: now } : x)),
        devices: this.reconnected(ended, now),
      },
      { touch: true, now: true },
    );
  }

  stopAllSims() {
    this.sync();
    const now = Date.now();
    const ended = this.s.sims.filter((x) => x.status === "running");
    this.patch(
      {
        sims: this.s.sims.map((x) => (x.status === "running" ? { ...x, status: "stopped" as const, endedAt: now } : x)),
        devices: this.reconnected(ended, now),
      },
      { touch: true, now: true },
    );
  }

  /* ---------------- actions: stress test ---------------- */

  async runStress(opts: StressOptions): Promise<StressResult | null> {
    if (this.stressing) return null;
    this.stressing = true;
    this.patch({ stressProgress: 0 }, { now: true });
    try {
      const res = await runStress(opts, this.s.types, this.s.rules, (f) => this.patch({ stressProgress: f }, { now: true }));
      this.sync();
      const result: StressResult = { id: `ST-${this.s.seq.stress}`, ranAt: Date.now(), ...res };
      this.patch(
        { stress: [result, ...this.s.stress].slice(0, 20), stressProgress: null, seq: { ...this.s.seq, stress: this.s.seq.stress + 1 } },
        { touch: true, now: true },
      );
      return result;
    } finally {
      this.stressing = false;
      if (this.s.stressProgress != null) this.patch({ stressProgress: null }, { now: true });
    }
  }

  resetIngestStats() {
    this.patch({ ingest: EMPTY_INGEST(Date.now()) }, { now: true });
  }

  /* ---------------- reset ---------------- */

  /** Back to the seed in this tab and every other open tab (they see the key removed). */
  reset() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    this.resetMemory(Date.now());
  }

  private resetMemory(now: number) {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.persistDirty = false;
    this.userDirty = false;
    this.rev = null;
    this.buffers.clear();
    this.liveDevices.clear();
    this.prevVal.clear();
    this.sustained.clear();
    this.simRng.clear();
    this.s = initIotState(now);
    this.dirty = true;
    this.flush();
  }
}
