import { afterEach, describe, expect, it, vi } from "vitest";
import { initIotState, type IotState } from "../src/lib/iot/state.ts";
import { IotEngine, MAX_DECIMALS } from "../src/lib/iot/engine.ts";
import { sampleDevice, historySeries, seriesStats, spliceLive, HOUR, MIN, type Point } from "../src/lib/iot/history.ts";
import { checkCondition, thresholdLabel, validateRule } from "../src/lib/iot/rules.ts";
import { validateReading } from "../src/lib/iot/ingest.ts";
import { SCENARIOS, scenarioApplies, scenariosFor, simTick } from "../src/lib/iot/sim.ts";
import { rng } from "../src/lib/iot/prng.ts";
import { answer, SUGGESTIONS } from "../src/lib/iot/ai.ts";
import { healthMap, fleetSummary, fmtVal, safeDecimals } from "../src/lib/iot/select.ts";
import { alertsCsv, cell, devicesCsv, telemetryCsv } from "../src/lib/iot/export.ts";
import { MIN_TIMED_MS, runStress } from "../src/lib/iot/stress.ts";
import { SEED_VERSION, deviceGeo } from "../src/lib/iot/seed.ts";
import type { Scenario } from "../src/lib/iot/types.ts";

const NOW = Date.UTC(2026, 11, 2, 9, 0, 0);

/** The engine's working state (getSnapshot only refreshes on flush). */
const work = (e: IotEngine) => (e as unknown as { s: IotState }).s;
const deviceOf = (e: IotEngine, id: string) => work(e).devices.find((d) => d.id === id)!;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("IoT seed", () => {
  const s = initIotState(NOW);
  it("has a multi-root hierarchy and five device types", () => {
    expect(s.entities.filter((e) => e.parentId === null).map((e) => e.name)).toEqual(["India", "Malaysia", "Netherlands"]);
    expect(s.types.map((t) => t.id)).toEqual(["motor", "pump", "gearbox", "genset", "meter"]);
    expect(s.devices.length).toBeGreaterThanOrEqual(25);
  });
  it("derives health from connectivity and open alerts", () => {
    const h = healthMap(s);
    expect(h["GBX-002"]).toBe("offline");
    expect(h["MTR-113"]).toBe("warning");
    expect(h["MTR-001"]).toBe("healthy");
    const f = fleetSummary(s);
    expect(f.online + f.offline).toBe(f.total);
  });
  it("history is deterministic", () => {
    const d = s.devices.find((x) => x.id === "GEN-07")!;
    const t = s.types.find((x) => x.id === "genset")!;
    expect(sampleDevice(d, t, NOW - HOUR)).toEqual(sampleDevice(d, t, NOW - HOUR));
    expect(historySeries(d, t, "power_generation", NOW - HOUR, NOW, MIN)).toHaveLength(61);
  });
});

describe("rule conditions", () => {
  const base = { prev: null, t: 0, since: null };
  it("handles each operator", () => {
    expect(checkCondition({ op: "gt", value: 90 }, { ...base, v: 91 }).hit).toBe(true);
    expect(checkCondition({ op: "lt", value: 10 }, { ...base, v: 11 }).hit).toBe(false);
    expect(checkCondition({ op: "eq", value: 5 }, { ...base, v: 5.004, decimals: 2 }).hit).toBe(true);
    expect(checkCondition({ op: "range", value: 30, value2: 110 }, { ...base, v: 112 }).hit).toBe(true);
    expect(checkCondition({ op: "change", value: 12 }, { ...base, v: 80, prev: 66 }).hit).toBe(true);
  });
  it("only fires sustained rules after the window", () => {
    const r = { op: "sustained" as const, value: 4.5, windowSec: 30 };
    const a = checkCondition(r, { v: 5, prev: null, t: 0, since: null });
    expect(a).toEqual({ hit: false, since: 0 });
    expect(checkCondition(r, { v: 5, prev: 5, t: 29_000, since: a.since }).hit).toBe(false);
    expect(checkCondition(r, { v: 5, prev: 5, t: 30_000, since: a.since }).hit).toBe(true);
    expect(checkCondition(r, { v: 4, prev: 5, t: 31_000, since: a.since })).toEqual({ hit: false, since: null });
  });
  it("validates rule input", () => {
    expect(validateRule({ name: "x", attr: "vibration", op: "range", value: 5, value2: 4 })).toMatch(/upper bound/);
    expect(validateRule({ name: "x", attr: "vibration", op: "gt", value: 5 })).toBeNull();
  });
});

describe("ingestion", () => {
  const def = initIotState(NOW).types[0].attributes[0];
  it("rejects missing, malformed and implausible values", () => {
    expect(validateReading(null, def)).toEqual({ ok: false, reason: "Missing value" });
    expect(validateReading(NaN, def)).toEqual({ ok: false, reason: "Malformed value" });
    expect(validateReading(def.max * 12, def)).toEqual({ ok: false, reason: "Out of physical range" });
    expect(validateReading(63.456, def)).toEqual({ ok: true, v: 63.5 });
  });

  it("healthy devices stay quiet over an hour of heartbeats; seeded conditions only repeat existing alerts", () => {
    const s = initIotState(NOW);
    const e = new IotEngine(s);
    const before = s.alerts.length;
    for (let t = NOW; t < NOW + HOUR; t += 5000) {
      for (const d of s.devices) {
        if (d.connectivity !== "online") continue;
        const type = s.types.find((x) => x.id === d.typeId)!;
        e.ingestSet(d.id, sampleDevice(d, type, t), t);
      }
    }
    const after = e.getSnapshot();
    // getSnapshot is only refreshed on flush; read working state via a fresh snapshot.
    const alerts = (e as unknown as { s: typeof s }).s.alerts;
    const created = alerts.slice(0, alerts.length - before);
    expect(created.map((a) => `${a.deviceId}:${a.ruleId}`)).toEqual([]);
    expect(alerts.find((a) => a.id === "AL-1040")!.occurrences).toBeGreaterThan(22);
    expect(after).toBeTruthy();
  });

  it("a gradual temperature scenario raises a critical gearbox alert", () => {
    const s = initIotState(NOW);
    const e = new IotEngine(s);
    const d = s.devices.find((x) => x.id === "GBX-112")!;
    const type = s.types.find((x) => x.id === "gearbox")!;
    const r = rng(1);
    for (let t = NOW; t < NOW + 5 * MIN; t += 1000) e.ingestSet(d.id, simTick(d, type, "temp_ramp", NOW, t, r).values, t);
    const alerts = (e as unknown as { s: typeof s }).s.alerts;
    expect(alerts.some((a) => a.deviceId === "GBX-112" && a.ruleId === "R-001" && a.status === "active")).toBe(true);
  });

  it("dropout scenario produces failed records", () => {
    const s = initIotState(NOW);
    const e = new IotEngine(s);
    const d = s.devices.find((x) => x.id === "PMP-101")!;
    const type = s.types.find((x) => x.id === "pump")!;
    const r = rng(7);
    for (let t = NOW; t < NOW + 3 * MIN; t += 1000) {
      const tick = simTick(d, type, "dropout", NOW, t, r);
      if (!tick.disconnected) e.ingestSet(d.id, tick.values, t);
    }
    const ing = (e as unknown as { s: typeof s }).s.ingest;
    expect(ing.failed).toBeGreaterThan(0);
    expect(ing.accepted).toBeGreaterThan(ing.failed);
  });
});

describe("analytics assistant", () => {
  const s = initIotState(NOW);
  it("answers every suggested question with a non-fallback intent", () => {
    for (const q of SUGGESTIONS) expect(answer(q, s, NOW).intent, q).not.toBe("help");
  });
  it("finds the seeded degradation on MTR-113", () => {
    const a = answer("Which devices show signs of degradation?", s, NOW);
    expect(a.table!.rows.some((r) => r[0] === "MTR-113")).toBe(true);
  });
  it("compares India and Malaysia", () => {
    const a = answer("Compare performance between India and Malaysia", s, NOW);
    expect(a.table!.rows.map((r) => r[0])).toEqual(["India", "Malaysia"]);
  });
  it("finds quiet losses: GEN-07 and EM-104 run inefficiently, healthy gensets do not", () => {
    const a = answer("Which assets look healthy but run inefficiently?", s, NOW);
    expect(a.intent).toBe("quiet_loss");
    const ids = a.table!.rows.map((r) => r[0]);
    expect(ids).toContain("GEN-07");
    expect(ids).toContain("EM-104");
    for (const id of ["GEN-03", "GEN-05", "GEN-09", "GEN-12", "MTR-001"]) expect(ids).not.toContain(id);
  });
});

describe("exports and stress", () => {
  it("escapes formula-like strings but keeps negative numbers", () => {
    expect(cell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(cell(-3.5)).toBe("-3.5");
    expect(alertsCsv(initIotState(NOW)).split("\r\n")[1]).toMatch(/^alert_id,status,severity/);
  });
  it("device export can be limited to the rows a filtered list shows", () => {
    const s = initIotState(NOW);
    const lines = devicesCsv(s, s.devices.filter((d) => d.id === "GEN-07")).trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatch(/^GEN-07,/);
    expect(devicesCsv(s).trim().split("\r\n")).toHaveLength(2 + s.devices.length);
  });
  it("stress run accounts for every reading and only times runs the clock can resolve", async () => {
    const s = initIotState(NOW);
    const res = await runStress({ devices: 20_000, readingsPerDevice: 10, batchSize: 10_000 }, s.types, s.rules, () => {});
    expect(res.accepted + res.failed).toBe(200_000);
    if (res.durationMs >= MIN_TIMED_MS) expect(res.readingsPerSec).toBeGreaterThan(0);
    else expect(res.readingsPerSec).toBeNull();
  });
  it("a run too short to time reports no throughput instead of a timer artifact", async () => {
    const s = initIotState(NOW);
    const res = await runStress({ devices: 1, readingsPerDevice: 1, batchSize: 2000 }, s.types, s.rules, () => {});
    expect(res.accepted + res.failed).toBe(1);
    expect(res.durationMs).toBeLessThan(MIN_TIMED_MS);
    expect(res.readingsPerSec).toBeNull();
  });
});

describe("number formatting", () => {
  it("never throws on bad decimals from configuration", () => {
    for (const d of [-1, 101, 2.7, NaN, Infinity]) expect(() => fmtVal(12.345, d)).not.toThrow();
    expect(fmtVal(12.345, -1)).toBe("12");
    expect(fmtVal(12.345, 2.7)).toBe("12.35");
    expect(safeDecimals(-3)).toBe(0);
    expect(safeDecimals(9, 3)).toBe(3);
  });
  it("the engine stores attribute decimals as a whole number from 0 to the maximum", () => {
    const e = new IotEngine(initIotState(NOW));
    const motor = work(e).types.find((t) => t.id === "motor")!;
    const attributes = motor.attributes.map((a, i) => ({ ...a, decimals: i === 0 ? -1 : i === 1 ? 7 : a.decimals }));
    e.updateDeviceType("motor", { attributes });
    const saved = work(e).types.find((t) => t.id === "motor")!.attributes;
    expect(saved[0].decimals).toBe(0);
    expect(saved[1].decimals).toBe(MAX_DECIMALS);
    expect(saved[2].decimals).toBe(motor.attributes[2].decimals);
  });
});

describe("device lifecycle", () => {
  it("moves a device: position, map point and open alerts follow; unknown entities are refused", () => {
    const e = new IotEngine(initIotState(NOW));
    expect(e.moveDevice("MTR-113", "NOPE")).toMatch(/exists/);
    expect(e.moveDevice("MTR-113", "MY-JHR-PGU-U")).toBeNull();
    const d = deviceOf(e, "MTR-113");
    expect(d.entityId).toBe("MY-JHR-PGU-U");
    expect(d.geo).toEqual(deviceGeo(work(e).entities, "MY-JHR-PGU-U", "MTR-113"));
    expect(work(e).alerts.find((a) => a.id === "AL-1041")!.entityId).toBe("MY-JHR-PGU-U");
  });
  it("an entity with devices names the way out, and can be deleted once they are moved", () => {
    const e = new IotEngine(initIotState(NOW));
    expect(e.deleteEntity("IN-GJ-AHM-B")).toMatch(/^3 devices are still assigned here\. Move them .* or delete them first\.$/);
    for (const id of ["MTR-005", "PMP-006", "EM-007"]) e.moveDevice(id, "IN-GJ-AHM-A");
    expect(e.deleteEntity("IN-GJ-AHM-B")).toBeNull();
    expect(work(e).entities.some((x) => x.id === "IN-GJ-AHM-B")).toBe(false);
  });
  it("deletes a device: its simulation stops and its open alerts are closed with a note", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(initIotState(NOW));
    e.startSim({ deviceId: "MTR-113", intervalSec: 1, durationMin: 5, scenario: "normal" });
    e.deleteDevice("MTR-113");
    const s = work(e);
    expect(s.devices.some((d) => d.id === "MTR-113")).toBe(false);
    expect(s.sims.find((x) => x.deviceId === "MTR-113")!.status).toBe("stopped");
    const al = s.alerts.find((a) => a.id === "AL-1041")!;
    expect(al).toMatchObject({ status: "resolved", resolvedBy: "System" });
    expect(al.note).toMatch(/deleted from the registry/);
    expect(s.ruleLog[0]).toMatchObject({ alertId: "AL-1041", kind: "resolved", attr: "bearing_temp" });
  });
});

describe("rule edits and alert history", () => {
  it("seeded open alerts match their rules, so new hits keep adding to them", () => {
    const s = initIotState(NOW);
    for (const a of s.alerts.filter((x) => x.status !== "resolved")) {
      const rule = s.rules.find((r) => r.id === a.ruleId)!;
      const unit = s.types.flatMap((t) => t.attributes).find((x) => x.key === a.attr)!.unit;
      expect(a.threshold, a.id).toBe(thresholdLabel(rule, unit));
      expect(a.severity, a.id).toBe(rule.severity);
    }
  });
  it("after a rule's attribute and threshold change, hits open a new alert instead of merging into the old one", () => {
    const e = new IotEngine(initIotState(NOW));
    e.updateRule("R-002", { attr: "vibration", value: 2 });
    e.ingestSet("MTR-113", { vibration: 4.4 }, NOW + 1000);
    const s = work(e);
    expect(s.alerts.find((a) => a.id === "AL-1041")).toMatchObject({ attr: "bearing_temp", value: 86.4, threshold: "> 85 °C", occurrences: 6 });
    const fresh = s.alerts.find((a) => a.ruleId === "R-002" && a.deviceId === "MTR-113" && a.attr === "vibration")!;
    expect(fresh).toMatchObject({ value: 4.4, threshold: "> 2 mm/s", status: "active" });
    // The log records the attribute actually measured.
    expect(s.ruleLog[0]).toMatchObject({ alertId: fresh.id, attr: "vibration", ruleName: "Bearing temperature high", kind: "opened" });
    expect(s.ruleLog.filter((l) => l.alertId === "AL-1041").every((l) => l.attr === "bearing_temp")).toBe(true);
  });
});

describe("scenarios", () => {
  const s = initIotState(NOW);
  const offered = (typeId: string) => scenariosFor(s.types.find((t) => t.id === typeId)!).map((x) => x.id);
  it("only offers scenarios that change the device type's readings", () => {
    expect(offered("genset")).not.toContain("energy_excess");
    expect(offered("gearbox")).not.toContain("energy_excess");
    for (const id of ["temp_ramp", "temp_spike", "vibration"] as Scenario[]) expect(offered("meter")).not.toContain(id);
    expect(offered("motor")).toEqual(SCENARIOS.map((x) => x.id));
    for (const t of s.types) {
      expect(offered(t.id)).toContain("normal");
      expect(offered(t.id)).toContain("dropout");
    }
  });
  it("every offered scenario bends at least one reading", () => {
    for (const type of s.types) {
      const device = s.devices.find((d) => d.typeId === type.id && d.connectivity === "online")!;
      for (const sc of SCENARIOS.filter((x) => x.id !== "normal" && x.id !== "dropout")) {
        const r1 = rng(5);
        const r2 = rng(5);
        let differs = false;
        for (let t = NOW; t <= NOW + 5 * MIN && !differs; t += 5000) {
          differs = JSON.stringify(simTick(device, type, sc.id, NOW, t, r1).values) !== JSON.stringify(simTick(device, type, "normal", NOW, t, r2).values);
        }
        expect(differs, `${type.id} ${sc.id}`).toBe(scenarioApplies(sc.id, type));
      }
    }
  });
  it("a fleet run gives each device a scenario that fits it", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(initIotState(NOW));
    e.startFleetSim(["GEN-03", "EM-007", "MTR-001"], ["energy_excess"], 1, 5);
    const scenarioOf = (id: string) => work(e).sims.find((x) => x.deviceId === id && x.status === "running")!.scenario;
    expect(scenarioOf("GEN-03")).toBe("normal");
    expect(scenarioOf("EM-007")).toBe("energy_excess");
    expect(scenarioOf("MTR-001")).toBe("energy_excess");
  });
});

describe("simulation lifecycle", () => {
  const isolated = (keep: string) => {
    const s = initIotState(NOW);
    s.devices = s.devices.map((d) => (d.id === keep ? d : { ...d, connectivity: "offline" as const }));
    return s;
  };
  const runUntil = (pred: () => boolean, maxMs: number) => {
    for (let t = 0; t < maxMs && !pred(); t += 250) vi.advanceTimersByTime(250);
    return pred();
  };

  it("dropout: gaps in the live chart, dropped sets counted per reading, records reconcile with ingestion", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(isolated("MTR-004"));
    e.start();
    const buf = e.liveSeries("MTR-004", "bearing_temp");
    e.startSim({ deviceId: "MTR-004", intervalSec: 1, durationMin: 2, scenario: "dropout" });
    vi.advanceTimersByTime(75_000);
    const s = work(e);
    expect(seriesStats(buf).missing).toBeGreaterThan(0);
    const dropped = s.ingest.failedReasons["Dropped heartbeat"];
    expect(dropped).toBeGreaterThan(0);
    expect(dropped % 6).toBe(0); // a motor reports six attributes per set
    expect(s.sims[0].records).toBe(s.ingest.accepted + s.ingest.failed);
    e.stop();
  });

  it("stopping a dropout run while the device is offline puts it back online", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(initIotState(NOW));
    e.start();
    const id = e.startSim({ deviceId: "MTR-001", intervalSec: 1, durationMin: 5, scenario: "dropout" });
    expect(runUntil(() => deviceOf(e, "MTR-001").connectivity === "offline", 120_000)).toBe(true);
    e.stopSim(id);
    expect(deviceOf(e, "MTR-001").connectivity).toBe("online");
    e.stop();
  });

  it("a dropout run that ends on a dropped heartbeat, or is stopped with the fleet, leaves no device offline", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(initIotState(NOW));
    e.start();
    e.startSim({ deviceId: "MTR-001", intervalSec: 1, durationMin: 1, scenario: "dropout" });
    expect(runUntil(() => deviceOf(e, "MTR-001").connectivity === "offline", 50_000)).toBe(true);
    vi.setSystemTime(work(e).sims[0].endsAt + 1);
    vi.advanceTimersByTime(250);
    expect(work(e).sims[0].status).toBe("completed");
    expect(deviceOf(e, "MTR-001").connectivity).toBe("online");

    e.startFleetSim(["PMP-101", "MTR-103", "GEN-05"], ["dropout"], 1, 5);
    expect(runUntil(() => ["PMP-101", "MTR-103", "GEN-05"].some((id) => deviceOf(e, id).connectivity === "offline"), 120_000)).toBe(true);
    e.stopAllSims();
    for (const id of ["PMP-101", "MTR-103", "GEN-05"]) expect(deviceOf(e, id).connectivity).toBe("online");
    e.stop();
  });

  it("disconnecting a device during a simulation sticks", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(initIotState(NOW));
    e.start();
    e.startSim({ deviceId: "GEN-03", intervalSec: 1, durationMin: 5, scenario: "normal" });
    vi.advanceTimersByTime(3000);
    e.setDeviceOnline("GEN-03", false);
    vi.advanceTimersByTime(10_000);
    expect(deviceOf(e, "GEN-03").connectivity).toBe("offline");
    expect(work(e).sims.find((x) => x.deviceId === "GEN-03")!.status).toBe("stopped");
    e.stop();
  });
});

describe("live telemetry", () => {
  it("all of a device's live series share timestamps, so a CSV row is one complete reading set", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(initIotState(NOW));
    const first = e.liveSeries("GEN-07", "load_demand");
    const s = work(e);
    const d = deviceOf(e, "GEN-07");
    const type = s.types.find((t) => t.id === "genset")!;
    for (let t = NOW + 1234; t < NOW + 30_000; t += 5000) e.ingestSet("GEN-07", sampleDevice(d, type, t), t);
    vi.setSystemTime(NOW + 6 * MIN);
    const series: Record<string, Point[]> = {};
    for (const a of type.attributes) series[a.key] = [...e.liveSeries("GEN-07", a.key)];
    for (const a of type.attributes) expect(series[a.key].map((p) => p.t), a.key).toEqual(first.map((p) => p.t));
    const rows = telemetryCsv(s, "GEN-07", series).trim().split("\r\n").slice(2);
    expect(rows.length).toBeGreaterThan(60);
    for (const r of rows) expect(r.split(",").every((c) => c !== ""), r).toBe(true);
  });

  it("rejected readings are gaps, not silently skipped", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(initIotState(NOW));
    const buf = e.liveSeries("MTR-001", "bearing_temp");
    const before = seriesStats(buf).missing;
    e.ingestSet("MTR-001", { bearing_temp: null, vibration: 2.1 }, NOW + 1000);
    e.ingestSet("MTR-001", { bearing_temp: NaN }, NOW + 2000);
    expect(seriesStats(buf).missing).toBe(before + 2);
    expect(e.liveSeries("MTR-001", "current").at(-1)).toEqual({ t: NOW + 2000, v: null });
  });

  it("a history range includes the readings actually ingested, excursions included", () => {
    const hist: Point[] = [];
    for (let t = NOW - HOUR; t <= NOW; t += MIN) hist.push({ t, v: 80 });
    const live: Point[] = [];
    for (let t = NOW - 75_000; t <= NOW; t += 1000) live.push({ t, v: 80 + (15 * (t - (NOW - 75_000))) / 75_000 });
    live[40] = { t: live[40].t, v: null };
    const { points, stats } = spliceLive(hist, live, { from: NOW - HOUR, to: NOW, step: MIN, decimals: 1 });
    expect(stats.max).toBe(95);
    expect(stats.min).toBe(80);
    expect(points.at(-1)!.t).toBe(NOW);
    expect(points.filter((p) => p.t >= NOW - 2 * MIN).every((p) => p.v != null && p.v >= 80)).toBe(true);
    // One point per minute: the dense tail is averaged, not appended raw.
    expect(points.length).toBeLessThanOrEqual(62);
    expect(new Set(points.map((p) => p.t)).size).toBe(points.length);
  });

  it("the engine's range series carries an ingested excursion", () => {
    vi.useFakeTimers({ now: NOW });
    const e = new IotEngine(initIotState(NOW));
    e.liveSeries("GEN-03", "generator_temp");
    e.ingestSet("GEN-03", { generator_temp: 104.2 }, NOW + 500);
    vi.setSystemTime(NOW + 1000);
    const r = e.rangeSeries("GEN-03", "generator_temp", NOW + 1000 - HOUR, NOW + 1000, MIN);
    expect(r.stats.max).toBe(104.2);
    expect(r.points.length).toBeGreaterThan(50);
  });
});

/* ---------------- persistence and multiple tabs ---------------- */

const KEY = "ap-iot-v1";

class MemoryStorage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

function browser() {
  const storage = new MemoryStorage();
  const noop = () => {};
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { addEventListener: noop, removeEventListener: noop });
  vi.stubGlobal("document", { addEventListener: noop, removeEventListener: noop, visibilityState: "visible" });
  return storage;
}

type Internals = {
  onStorage: (e: Partial<StorageEvent>) => void;
  flushPersist: () => void;
  onVisibility: () => void;
  onPageShow: (e: Partial<PageTransitionEvent>) => void;
};
const internals = (e: IotEngine) => e as unknown as Internals;
/** Deliver the storage event other tabs get after a write. */
const deliver = (to: IotEngine, storage: MemoryStorage) =>
  internals(to).onStorage({ key: KEY, newValue: storage.getItem(KEY), storageArea: storage as unknown as Storage });
const settle = () => Promise.resolve();
const stored = (storage: MemoryStorage) =>
  JSON.parse(storage.getItem(KEY)!) as { seed: number; rev: string; touched: boolean; devices: { id: string }[]; alerts: { id: string; status: string }[] };
const statusOf = (alerts: { id: string; status: string }[], id: string) => alerts.find((a) => a.id === id)?.status;
const meta = { manufacturer: "", model: "", serial: "", installedAt: "" };

describe("persistence", () => {
  it("passive viewing never writes, so the next visit gets the current seed", () => {
    const storage = browser();
    const e = new IotEngine();
    e.ingestSet("MTR-113", { bearing_temp: 88 }, Date.now());
    internals(e).flushPersist();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("an explicit change is written at once with the seed version and a revision", async () => {
    const storage = browser();
    const e = new IotEngine();
    const id = e.registerDevice({ name: "Tab A pump", typeId: "pump", entityId: "IN-GJ-AHM-A", meta });
    await settle();
    const p = stored(storage);
    expect(p).toMatchObject({ seed: SEED_VERSION, touched: true });
    expect(p.rev).toBeTruthy();
    expect(p.devices.some((d) => d.id === id)).toBe(true);
    expect(new IotEngine().getSnapshot().devices.some((d) => d.id === id)).toBe(true);
  });

  it("discards a snapshot from an older seed, or one saved without any change", () => {
    const storage = browser();
    const legacy = { v: 1, savedAt: NOW, touched: false, entities: [], types: [], devices: [{ id: "WTG-07" }], rules: [], alerts: [], ruleStats: {}, ruleLog: [], sims: [], stress: [], seq: {} };
    storage.setItem(KEY, JSON.stringify(legacy));
    let snap = new IotEngine().getSnapshot();
    expect(snap.devices.some((d) => d.id === "GEN-07")).toBe(true);
    expect(snap.touched).toBe(false);
    expect(storage.getItem(KEY)).toBeNull();

    storage.setItem(KEY, JSON.stringify({ ...legacy, touched: true, seed: SEED_VERSION - 1, rev: "x" }));
    snap = new IotEngine().getSnapshot();
    expect(snap.devices.some((d) => d.id === "WTG-07")).toBe(false);
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("an idle second tab adopts another tab's change instead of writing its older snapshot over it", async () => {
    const storage = browser();
    const a = new IotEngine();
    const b = new IotEngine();
    b.ackAlerts(["AL-1041"], "R. Meijer");
    await settle();
    deliver(a, storage);
    expect(work(a).alerts.find((x) => x.id === "AL-1041")!.status).toBe("acknowledged");

    const id = a.registerDevice({ name: "Tab A pump", typeId: "pump", entityId: "IN-GJ-AHM-A", meta });
    await settle();
    // Tab B saves derived alert data before the storage event reaches it.
    b.ingestSet("MTR-113", { bearing_temp: 88 }, Date.now());
    internals(b).flushPersist();
    expect(stored(storage).devices.some((d) => d.id === id)).toBe(true);
    expect(work(b).devices.some((d) => d.id === id)).toBe(true);

    deliver(b, storage); // the late event is a no-op now
    b.ingestSet("MTR-113", { bearing_temp: 88.5 }, Date.now());
    internals(b).flushPersist();
    expect(stored(storage).devices.some((d) => d.id === id)).toBe(true);
    deliver(a, storage);
    expect(work(a).devices.some((d) => d.id === id)).toBe(true);
  });

  it("Reset demo in one tab resets the others, and they do not write the old state back", async () => {
    const storage = browser();
    const a = new IotEngine();
    const b = new IotEngine();
    a.registerDevice({ name: "Tab A pump", typeId: "pump", entityId: "IN-GJ-AHM-A", meta });
    await settle();
    deliver(b, storage);
    expect(work(b).devices).toHaveLength(26);

    a.reset();
    internals(b).onStorage({ key: KEY, newValue: null, storageArea: storage as unknown as Storage });
    expect(work(b).devices).toHaveLength(25);
    expect(work(b).touched).toBe(false);
    b.ingestSet("MTR-113", { bearing_temp: 88 }, Date.now());
    internals(b).flushPersist();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("an explicit change in a tab that has not handled another tab's write yet is applied on top of it", async () => {
    const storage = browser();
    const a = new IotEngine();
    const b = new IotEngine();
    b.ackAlerts(["AL-1041"], "R. Meijer");
    await settle();
    // Tab A acts before B's storage event reaches it (still queued, or A was frozen in the background).
    const id = a.registerDevice({ name: "Tab A pump", typeId: "pump", entityId: "IN-GJ-AHM-A", meta });
    await settle();
    const p = stored(storage);
    expect(p.devices.some((d) => d.id === id)).toBe(true);
    expect(statusOf(p.alerts, "AL-1041")).toBe("acknowledged");
    expect(statusOf(work(a).alerts, "AL-1041")).toBe("acknowledged");

    deliver(b, storage);
    expect(work(b).devices.some((d) => d.id === id)).toBe(true);
    expect(statusOf(work(b).alerts, "AL-1041")).toBe("acknowledged");
  });

  it("a tab that missed a reset applies its next change to the seed, not to the old state", async () => {
    const storage = browser();
    const a = new IotEngine();
    const b = new IotEngine();
    a.registerDevice({ name: "Tab A pump", typeId: "pump", entityId: "IN-GJ-AHM-A", meta });
    await settle();
    deliver(b, storage);
    expect(work(b).devices).toHaveLength(26);

    a.reset();
    b.ackAlerts(["AL-1041"], "R. Meijer");
    await settle();
    expect(work(b).devices).toHaveLength(25);
    expect(stored(storage).devices).toHaveLength(25);
    expect(statusOf(stored(storage).alerts, "AL-1041")).toBe("acknowledged");
  });

  it("a tab shown again catches up with writes it missed, and a hidden tab writes pending data at once", async () => {
    const storage = browser();
    const a = new IotEngine();
    const b = new IotEngine();
    b.ackAlerts(["AL-1041"], "R. Meijer");
    await settle();
    internals(a).onVisibility();
    expect(statusOf(work(a).alerts, "AL-1041")).toBe("acknowledged");

    b.resolveAlerts(["AL-1041"], "R. Meijer", "Checked on site");
    await settle();
    internals(a).onPageShow({ persisted: false });
    expect(statusOf(work(a).alerts, "AL-1041")).toBe("acknowledged");
    internals(a).onPageShow({ persisted: true }); // restored from the back/forward cache
    expect(statusOf(work(a).alerts, "AL-1041")).toBe("resolved");

    const rev = stored(storage).rev;
    a.ingestSet("MTR-113", { bearing_temp: 88 }, Date.now());
    (globalThis.document as { visibilityState: string }).visibilityState = "hidden";
    internals(a).onVisibility();
    expect(stored(storage).rev).not.toBe(rev);
    expect(statusOf(stored(storage).alerts, "AL-1041")).toBe("resolved");
  });
});
