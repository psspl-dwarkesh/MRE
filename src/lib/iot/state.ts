// Platform state and its deterministic initial value.

import type { Alert, Device, DeviceType, Entity, IngestStats, Rule, RuleStats, Severity, Simulation, StressResult } from "./types.ts";
import { SEED_ENTITIES, SEED_TYPES, buildAlerts, buildDevices, buildRules } from "./seed.ts";
import { sampleDevice } from "./history.ts";
import { hashStr } from "./prng.ts";

export interface RuleLogEntry {
  id: string;
  t: number;
  ruleId: string;
  /** Rule name when the entry was written, so the log still reads after a rename or delete. */
  ruleName?: string;
  deviceId: string;
  /** Attribute the value was measured on; label the value with this, not the rule's current attribute. */
  attr?: string;
  value: number;
  alertId: string;
  kind: "opened" | "repeat" | "acknowledged" | "resolved";
}

export interface Notice {
  id: string;
  alertId: string;
  severity: Severity;
  title: string;
  t: number;
}

export interface Latest {
  t: number;
  values: Record<string, number | null>;
}

export interface IotState {
  entities: Entity[];
  types: DeviceType[];
  devices: Device[];
  rules: Rule[];
  alerts: Alert[];
  ruleStats: Record<string, RuleStats>;
  ruleLog: RuleLogEntry[];
  sims: Simulation[];
  stress: StressResult[];
  stressProgress: number | null;
  ingest: IngestStats;
  latest: Record<string, Latest>;
  notices: Notice[];
  seq: { alert: number; sim: number; stress: number; log: number; device: number; rule: number };
  /** Wall clock of the last engine tick (updates once a second). */
  now: number;
  /** True once the viewer has changed configuration in this browser. */
  touched: boolean;
}

export const EMPTY_INGEST = (now: number): IngestStats => ({
  accepted: 0,
  failed: 0,
  rate: Array(60).fill(0),
  latency: [],
  startedAt: now,
  failedReasons: {},
});

export function initIotState(now: number): IotState {
  const entities = structuredClone(SEED_ENTITIES);
  const types = structuredClone(SEED_TYPES);
  const devices = buildDevices(entities, now);
  const rules = buildRules(now);
  const alerts = buildAlerts(devices, now).sort((a, b) => b.lastT - a.lastT);

  const ruleStats: Record<string, RuleStats> = {};
  for (const r of rules) {
    const mine = alerts.filter((a) => a.ruleId === r.id);
    ruleStats[r.id] = {
      evaluated: r.enabled ? 40_000 + (hashStr(r.id) % 90_000) : 0,
      triggered: mine.reduce((s, a) => s + a.occurrences, 0),
      lastTriggered: mine.length ? Math.max(...mine.map((a) => a.lastT)) : null,
    };
  }

  const ruleLog: RuleLogEntry[] = [];
  let log = 1;
  for (const a of [...alerts].reverse()) {
    const entry = { ruleId: a.ruleId, ruleName: a.ruleName, deviceId: a.deviceId, attr: a.attr, value: a.value, alertId: a.id };
    ruleLog.push({ id: `L-${log++}`, t: a.t, ...entry, kind: "opened" });
    if (a.ackAt) ruleLog.push({ id: `L-${log++}`, t: a.ackAt, ...entry, kind: "acknowledged" });
    if (a.resolvedAt) ruleLog.push({ id: `L-${log++}`, t: a.resolvedAt, ...entry, kind: "resolved" });
  }
  ruleLog.sort((a, b) => b.t - a.t);

  const H = 3_600_000;
  const pastSim = (id: string, deviceId: string, scenario: Simulation["scenario"], agoH: number, min: number, interval: 1 | 3 | 5): Simulation => {
    const startedAt = now - agoH * H;
    const type = types.find((t) => t.id === devices.find((d) => d.id === deviceId)!.typeId)!;
    return {
      id,
      deviceId,
      intervalSec: interval,
      durationMin: min,
      scenario,
      startedAt,
      endsAt: startedAt + min * 60_000,
      endedAt: startedAt + min * 60_000,
      records: Math.round((min * 60) / interval) * type.attributes.length,
      status: "completed",
      lastTick: startedAt + min * 60_000,
    };
  };
  const sims = [
    pastSim("SIM-0003", "MTR-001", "vibration", 38.3, 10, 1),
    pastSim("SIM-0002", "GEN-M03", "temp_spike", 52.4, 15, 3),
    pastSim("SIM-0001", "PMP-003", "normal", 75, 30, 5),
  ];

  const latest: Record<string, Latest> = {};
  for (const d of devices) {
    const type = types.find((t) => t.id === d.typeId)!;
    const t = d.connectivity === "offline" ? d.lastSeen : now;
    latest[d.id] = { t, values: sampleDevice({ ...d, connectivity: "online" }, type, t) };
  }

  return {
    entities,
    types,
    devices,
    rules,
    alerts,
    ruleStats,
    ruleLog,
    sims,
    stress: [],
    stressProgress: null,
    ingest: EMPTY_INGEST(now),
    latest,
    notices: [],
    seq: { alert: 1043, sim: 4, stress: 1, log, device: 200, rule: 11 },
    now,
    touched: false,
  };
}
