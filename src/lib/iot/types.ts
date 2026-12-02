// Industrial IoT domain model. Everything is configurable data: entities,
// device types and their attributes, devices, rules. Sample data only.

export type Severity = "info" | "warning" | "critical";
export type Health = "healthy" | "warning" | "critical" | "offline";
export type Connectivity = "online" | "offline";
export type DataType = "number" | "integer";

export interface Geo {
  lat: number;
  lng: number;
}

export interface Entity {
  id: string;
  name: string;
  parentId: string | null;
  /** Level label, e.g. Country, Region, Site, Unit. Depth is unrestricted. */
  level: string;
  geo?: Geo;
}

export interface AttributeDef {
  key: string;
  name: string;
  dataType: DataType;
  unit: string;
  /** Expected operating range. */
  min: number;
  max: number;
  /** Simulation defaults. */
  simBase: number;
  simNoise: number;
  decimals: number;
}

export interface DeviceType {
  id: string;
  name: string;
  icon: "motor" | "pump" | "gearbox" | "genset" | "meter" | "generic";
  description: string;
  attributes: AttributeDef[];
}

export interface DeviceMeta {
  manufacturer: string;
  model: string;
  serial: string;
  installedAt: string; // ISO date
}

/** A seeded operating condition that shapes a device's history and live data. */
export type Condition =
  | "normal"
  | "bearing_wear"
  | "overheating"
  | "vibration"
  | "energy_excess"
  | "underperforming";

export interface Device {
  id: string;
  name: string;
  typeId: string;
  entityId: string;
  connectivity: Connectivity;
  /** Epoch ms of last communication. */
  lastSeen: number;
  meta: DeviceMeta;
  geo: Geo;
  condition: Condition;
  /** Epoch ms the seeded condition began developing. */
  conditionSince?: number;
}

export type Scenario =
  | "normal"
  | "temp_ramp"
  | "temp_spike"
  | "vibration"
  | "energy_excess"
  | "power_drop"
  | "dropout";

export interface Reading {
  deviceId: string;
  attr: string;
  t: number;
  v: number | null;
}

export type RuleOp = "gt" | "lt" | "eq" | "range" | "change" | "sustained";

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  /** Scope: a device type, a single device, or both null for all devices with the attribute. */
  deviceTypeId: string | null;
  deviceId: string | null;
  attr: string;
  op: RuleOp;
  /** Threshold (gt/lt/eq/sustained), lower bound (range) or max delta (change). */
  value: number;
  /** Upper bound for range. */
  value2?: number;
  /** Seconds the condition must hold for sustained rules. */
  windowSec?: number;
  severity: Severity;
  action: "alert";
  createdAt: number;
}

export type AlertStatus = "active" | "acknowledged" | "resolved";

export interface Alert {
  id: string;
  ruleId: string;
  ruleName: string;
  deviceId: string;
  entityId: string;
  attr: string;
  severity: Severity;
  value: number;
  threshold: string;
  message: string;
  t: number;
  lastT: number;
  occurrences: number;
  status: AlertStatus;
  ackBy?: string;
  ackAt?: number;
  resolvedBy?: string;
  resolvedAt?: number;
  note?: string;
}

export interface RuleStats {
  evaluated: number;
  triggered: number;
  lastTriggered: number | null;
}

export type SimStatus = "running" | "completed" | "stopped";

export interface Simulation {
  id: string;
  deviceId: string;
  intervalSec: 1 | 3 | 5;
  durationMin: number;
  scenario: Scenario;
  startedAt: number;
  endsAt: number;
  records: number;
  status: SimStatus;
  endedAt?: number;
  lastTick: number;
}

export interface IngestStats {
  accepted: number;
  failed: number;
  /** Readings per second over the last 60 seconds (oldest first). */
  rate: number[];
  /** Processing latency samples in ms (validate → normalise → rules). */
  latency: number[];
  startedAt: number;
  failedReasons: Record<string, number>;
}

export interface StressResult {
  id: string;
  ranAt: number;
  devices: number;
  readings: number;
  accepted: number;
  failed: number;
  alertsWouldFire: number;
  durationMs: number;
  /** Null when the run finished too quickly for the browser timer to measure a rate. */
  readingsPerSec: number | null;
  p50BatchMs: number;
  p95BatchMs: number;
  batchSize: number;
}
