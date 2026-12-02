// Deterministic seed for the IoT platform. Sites near real cities.
// Times are relative to `now` so the fleet always looks current.

import type { Alert, AttributeDef, Device, DeviceType, Entity, Rule, Condition } from "./types.ts";
import { hashStr, unit } from "./prng.ts";

/**
 * Version of this seed. Saved browser state records it, and state saved against
 * another version is discarded, so returning visitors always see the current
 * fleet. Bump it whenever entities, types, devices, rules or alerts change.
 */
export const SEED_VERSION = 3;

const attr = (
  key: string,
  name: string,
  unitLabel: string,
  min: number,
  max: number,
  simBase: number,
  simNoise: number,
  decimals = 1,
): AttributeDef => ({
  key,
  name,
  dataType: decimals === 0 ? "integer" : "number",
  unit: unitLabel,
  min,
  max,
  simBase,
  simNoise,
  decimals,
});

export const SEED_TYPES: DeviceType[] = [
  {
    id: "motor",
    name: "Motor",
    icon: "motor",
    description: "Induction motor driving process equipment.",
    attributes: [
      attr("bearing_temp", "Bearing temperature", "°C", 20, 95, 63, 1.1),
      attr("vibration", "Vibration", "mm/s", 0, 7.1, 2.4, 0.22, 2),
      attr("current", "Current", "A", 0, 180, 118, 3.5, 0),
      attr("voltage", "Voltage", "V", 380, 440, 414, 1.6, 0),
      attr("power_consumption", "Power consumption", "kW", 0, 90, 62, 2),
      attr("operating_load", "Operating load", "%", 0, 100, 74, 2.5, 0),
    ],
  },
  {
    id: "pump",
    name: "Pump",
    icon: "pump",
    description: "Centrifugal pump on a process or utility line.",
    attributes: [
      attr("bearing_temp", "Bearing temperature", "°C", 20, 95, 58, 1.0),
      attr("vibration", "Vibration", "mm/s", 0, 7.1, 2.1, 0.2, 2),
      attr("power_consumption", "Power consumption", "kW", 0, 60, 38, 1.4),
      attr("energy_consumption", "Energy consumption", "kWh", 0, 60, 38, 1.4),
      attr("operating_load", "Operating load", "%", 0, 100, 68, 2.5, 0),
    ],
  },
  {
    id: "gearbox",
    name: "Gearbox",
    icon: "gearbox",
    description: "Speed-reducing gearbox on a rotating drive train.",
    attributes: [
      attr("gearbox_temp", "Gearbox temperature", "°C", 40, 90, 71, 0.9),
      attr("bearing_temp", "Bearing temperature", "°C", 20, 95, 66, 1.0),
      attr("vibration", "Vibration", "mm/s", 0, 7.1, 3.0, 0.25, 2),
      attr("rotor_speed", "Rotor speed", "RPM", 0, 1800, 1485, 5, 0),
      attr("operating_load", "Operating load", "%", 0, 100, 71, 2.5, 0),
    ],
  },
  {
    id: "genset",
    name: "Generator Set",
    icon: "genset",
    description: "Gas-engine generator set feeding the site grid.",
    attributes: [
      attr("load_demand", "Load demand", "%", 30, 100, 80, 2.5, 0),
      attr("engine_speed", "Engine speed", "RPM", 0, 1600, 1500, 3, 0),
      attr("power_generation", "Power output", "kW", 0, 3000, 2350, 70, 0),
      attr("exhaust_temp", "Exhaust temperature", "°C", 300, 600, 470, 4, 0),
      attr("generator_temp", "Generator winding temperature", "°C", 30, 120, 79, 1.2),
      attr("ambient_temp", "Ambient temperature", "°C", -20, 45, 14, 0.4),
      attr("vibration", "Vibration", "mm/s", 0, 7.1, 2.2, 0.2, 2),
    ],
  },
  {
    id: "meter",
    name: "Energy Meter",
    icon: "meter",
    description: "Three-phase energy meter on a feeder.",
    attributes: [
      attr("voltage", "Voltage", "V", 380, 440, 412, 1.8, 0),
      attr("current", "Current", "A", 0, 400, 218, 6, 0),
      attr("power_consumption", "Power consumption", "kW", 0, 220, 140, 4),
      attr("energy_consumption", "Energy consumption", "kWh", 0, 220, 140, 4),
    ],
  },
];

export const SEED_ENTITIES: Entity[] = [
  { id: "IN", name: "India", parentId: null, level: "Country", geo: { lat: 21.5, lng: 78.5 } },
  { id: "IN-GJ", name: "Gujarat", parentId: "IN", level: "State", geo: { lat: 22.6, lng: 71.6 } },
  { id: "IN-GJ-AHM", name: "Ahmedabad Plant", parentId: "IN-GJ", level: "Site", geo: { lat: 23.0225, lng: 72.5714 } },
  { id: "IN-GJ-AHM-A", name: "Production Unit A", parentId: "IN-GJ-AHM", level: "Unit" },
  { id: "IN-GJ-AHM-B", name: "Production Unit B", parentId: "IN-GJ-AHM", level: "Unit" },
  { id: "IN-TN", name: "Tamil Nadu", parentId: "IN", level: "State", geo: { lat: 11.1, lng: 78.6 } },
  { id: "IN-TN-TUT", name: "Thoothukudi Power Plant", parentId: "IN-TN", level: "Site", geo: { lat: 8.7642, lng: 78.1348 } },
  { id: "IN-TN-TUT-H1", name: "Engine Hall 1", parentId: "IN-TN-TUT", level: "Unit" },
  { id: "MY", name: "Malaysia", parentId: null, level: "Country", geo: { lat: 3.9, lng: 102.2 } },
  { id: "MY-JHR", name: "Johor", parentId: "MY", level: "State", geo: { lat: 1.9, lng: 103.4 } },
  { id: "MY-JHR-PGU", name: "Pasir Gudang Plant", parentId: "MY-JHR", level: "Site", geo: { lat: 1.4703, lng: 103.9030 } },
  { id: "MY-JHR-PGU-U", name: "Utilities Block", parentId: "MY-JHR-PGU", level: "Unit" },
  { id: "MY-SEL", name: "Selangor", parentId: "MY", level: "State", geo: { lat: 3.3, lng: 101.5 } },
  { id: "MY-SEL-SHA", name: "Shah Alam Plant", parentId: "MY-SEL", level: "Site", geo: { lat: 3.0733, lng: 101.5185 } },
  { id: "MY-SEL-SHA-L1", name: "Line 1", parentId: "MY-SEL-SHA", level: "Unit" },
  { id: "NL", name: "Netherlands", parentId: null, level: "Country", geo: { lat: 52.3, lng: 5.0 } },
  { id: "NL-NH", name: "North Holland", parentId: "NL", level: "Province", geo: { lat: 52.38, lng: 4.9 } },
  { id: "NL-NH-AMS", name: "Amsterdam Energy Centre", parentId: "NL-NH", level: "Site", geo: { lat: 52.3702, lng: 4.8952 } },
  { id: "NL-NH-AMS-U", name: "Engine Hall", parentId: "NL-NH-AMS", level: "Unit" },
  { id: "NL-NH-ZAA", name: "Zaandam Plant", parentId: "NL-NH", level: "Site", geo: { lat: 52.4389, lng: 4.8295 } },
  { id: "NL-NH-ZAA-U", name: "Utilities Block", parentId: "NL-NH-ZAA", level: "Unit" },
  { id: "NL-GR", name: "Groningen", parentId: "NL", level: "Province", geo: { lat: 53.2, lng: 6.6 } },
  { id: "NL-GR-EEM", name: "Eemshaven Energy Centre", parentId: "NL-GR", level: "Site", geo: { lat: 53.4386, lng: 6.8347 } },
  { id: "NL-GR-EEM-H", name: "Engine Hall", parentId: "NL-GR-EEM", level: "Unit" },
];

interface DevSpec {
  id: string;
  name: string;
  typeId: string;
  entityId: string;
  condition?: Condition;
  offlineHours?: number;
  manufacturer: string;
  model: string;
  installed: string;
}

const SPECS: DevSpec[] = [
  { id: "MTR-001", name: "Motor 001", typeId: "motor", entityId: "IN-GJ-AHM-A", manufacturer: "ABB", model: "M3BP 315", installed: "2021-03-14" },
  { id: "GBX-002", name: "Gearbox 002", typeId: "gearbox", entityId: "IN-GJ-AHM-A", condition: "overheating", offlineHours: 2.7, manufacturer: "Flender", model: "FZG H2SH", installed: "2019-08-02" },
  { id: "PMP-003", name: "Pump 003", typeId: "pump", entityId: "IN-GJ-AHM-A", manufacturer: "KSB", model: "Etanorm 125", installed: "2022-01-20" },
  { id: "MTR-004", name: "Motor 004", typeId: "motor", entityId: "IN-GJ-AHM-A", manufacturer: "Siemens", model: "1LE1 280", installed: "2020-11-05" },
  { id: "MTR-005", name: "Motor 005", typeId: "motor", entityId: "IN-GJ-AHM-B", manufacturer: "ABB", model: "M3BP 280", installed: "2023-04-11" },
  { id: "PMP-006", name: "Pump 006", typeId: "pump", entityId: "IN-GJ-AHM-B", manufacturer: "Grundfos", model: "NB 100", installed: "2022-09-30" },
  { id: "EM-007", name: "Energy Meter 007", typeId: "meter", entityId: "IN-GJ-AHM-B", manufacturer: "Schneider", model: "PM5560", installed: "2021-06-18" },
  { id: "GEN-M01", name: "Genset M01", typeId: "genset", entityId: "IN-TN-TUT-H1", manufacturer: "Cummins", model: "QSK60 · 2.0 MW", installed: "2018-02-10" },
  { id: "GEN-M02", name: "Genset M02", typeId: "genset", entityId: "IN-TN-TUT-H1", manufacturer: "Cummins", model: "QSK60 · 2.0 MW", installed: "2018-02-10" },
  { id: "GEN-M03", name: "Genset M03", typeId: "genset", entityId: "IN-TN-TUT-H1", manufacturer: "Cummins", model: "QSK60 · 2.0 MW", installed: "2018-02-12" },
  { id: "GEN-M04", name: "Genset M04", typeId: "genset", entityId: "IN-TN-TUT-H1", offlineHours: 26, manufacturer: "Cummins", model: "QSK60 · 2.0 MW", installed: "2018-02-12" },
  { id: "PMP-101", name: "Pump 101", typeId: "pump", entityId: "MY-JHR-PGU-U", manufacturer: "Grundfos", model: "NK 150", installed: "2020-05-07" },
  { id: "PMP-102", name: "Pump 102", typeId: "pump", entityId: "MY-JHR-PGU-U", condition: "vibration", manufacturer: "Grundfos", model: "NK 150", installed: "2020-05-07" },
  { id: "MTR-103", name: "Motor 103", typeId: "motor", entityId: "MY-JHR-PGU-U", manufacturer: "WEG", model: "W22 250", installed: "2019-10-22" },
  { id: "EM-104", name: "Energy Meter 104", typeId: "meter", entityId: "MY-JHR-PGU-U", condition: "energy_excess", manufacturer: "Schneider", model: "PM5560", installed: "2020-05-01" },
  { id: "MTR-111", name: "Motor 111", typeId: "motor", entityId: "MY-SEL-SHA-L1", manufacturer: "WEG", model: "W22 280", installed: "2021-07-15" },
  { id: "GBX-112", name: "Gearbox 112", typeId: "gearbox", entityId: "MY-SEL-SHA-L1", manufacturer: "SEW", model: "X-series", installed: "2021-07-15" },
  { id: "MTR-113", name: "Motor 113", typeId: "motor", entityId: "MY-SEL-SHA-L1", condition: "bearing_wear", manufacturer: "Siemens", model: "1LE1 315", installed: "2017-03-03" },
  { id: "EM-114", name: "Energy Meter 114", typeId: "meter", entityId: "MY-SEL-SHA-L1", offlineHours: 6, manufacturer: "ABB", model: "M4M 30", installed: "2021-07-01" },
  { id: "GEN-03", name: "Genset 03", typeId: "genset", entityId: "NL-GR-EEM-H", manufacturer: "INNIO Jenbacher", model: "J620 · 3.0 MW", installed: "2016-09-01" },
  { id: "GEN-05", name: "Genset 05", typeId: "genset", entityId: "NL-NH-AMS-U", manufacturer: "INNIO Jenbacher", model: "J620 · 3.0 MW", installed: "2016-09-01" },
  { id: "GEN-07", name: "Genset 07", typeId: "genset", entityId: "NL-GR-EEM-H", condition: "underperforming", manufacturer: "INNIO Jenbacher", model: "J620 · 3.0 MW", installed: "2016-09-03" },
  { id: "GEN-09", name: "Genset 09", typeId: "genset", entityId: "NL-NH-AMS-U", manufacturer: "INNIO Jenbacher", model: "J620 · 3.0 MW", installed: "2016-09-03" },
  { id: "GEN-12", name: "Genset 12", typeId: "genset", entityId: "NL-NH-ZAA-U", manufacturer: "INNIO Jenbacher", model: "J620 · 3.0 MW", installed: "2016-09-05" },
  { id: "EM-EEM", name: "Grid Meter EEM", typeId: "meter", entityId: "NL-GR-EEM", manufacturer: "Landis+Gyr", model: "E650", installed: "2016-08-20" },
];

const CONDITION_AGE: Partial<Record<Condition, number>> = {
  overheating: 6.2 * 3_600_000,
  bearing_wear: 7 * 86_400_000,
  vibration: 8 * 3_600_000,
  energy_excess: 12 * 3_600_000,
  underperforming: 10 * 86_400_000,
};

/** Nearest ancestor (or self) that carries a geo point. */
export function siteGeo(entities: Entity[], entityId: string) {
  let e = entities.find((x) => x.id === entityId);
  while (e && !e.geo) e = entities.find((x) => x.id === e!.parentId);
  return e?.geo ?? { lat: 0, lng: 0 };
}

/**
 * Map position of a device placed under an entity: its site's point, scattered a
 * few hundred metres by a hash of the device id so the result is stable.
 */
export function deviceGeo(entities: Entity[], entityId: string, deviceId: string) {
  const base = siteGeo(entities, entityId);
  const h = hashStr(deviceId);
  const spread = 0.004;
  return {
    lat: base.lat + (unit(h) - 0.5) * spread,
    lng: base.lng + (unit(h + 7) - 0.5) * spread * 1.6,
  };
}

export function buildDevices(entities: Entity[], now: number): Device[] {
  return SPECS.map((s, i) => {
    const h = hashStr(s.id);
    const geo = deviceGeo(entities, s.entityId, s.id);
    const offline = s.offlineHours != null;
    return {
      id: s.id,
      name: s.name,
      typeId: s.typeId,
      entityId: s.entityId,
      connectivity: offline ? "offline" : "online",
      lastSeen: offline ? now - s.offlineHours! * 3_600_000 : now - (i % 5) * 1000,
      meta: {
        manufacturer: s.manufacturer,
        model: s.model,
        serial: `${s.manufacturer.slice(0, 3).toUpperCase()}-${(h % 900000) + 100000}`,
        installedAt: s.installed,
      },
      geo,
      condition: s.condition ?? "normal",
      conditionSince: s.condition ? now - (CONDITION_AGE[s.condition] ?? 0) : undefined,
    };
  });
}

export function buildRules(now: number): Rule[] {
  const r = (p: Omit<Rule, "action" | "createdAt" | "enabled"> & { enabled?: boolean }): Rule => ({
    enabled: true,
    action: "alert",
    createdAt: now - 20 * 86_400_000,
    ...p,
  });
  return [
    r({ id: "R-001", name: "Gearbox overheating", deviceTypeId: "gearbox", deviceId: null, attr: "gearbox_temp", op: "gt", value: 90, severity: "critical" }),
    r({ id: "R-002", name: "Bearing temperature high", deviceTypeId: null, deviceId: null, attr: "bearing_temp", op: "gt", value: 85, severity: "warning" }),
    r({ id: "R-003", name: "Vibration (ISO 10816 zone D)", deviceTypeId: null, deviceId: null, attr: "vibration", op: "gt", value: 7.1, severity: "critical" }),
    r({ id: "R-004", name: "Vibration elevated (sustained)", deviceTypeId: null, deviceId: null, attr: "vibration", op: "sustained", value: 4.5, windowSec: 30, severity: "warning" }),
    r({ id: "R-005", name: "Sudden bearing temperature change", deviceTypeId: null, deviceId: null, attr: "bearing_temp", op: "change", value: 12, severity: "warning" }),
    r({ id: "R-006", name: "Reduced power output", deviceTypeId: "genset", deviceId: null, attr: "power_generation", op: "lt", value: 1500, severity: "warning" }),
    r({ id: "R-007", name: "Excessive energy consumption", deviceTypeId: "meter", deviceId: null, attr: "power_consumption", op: "gt", value: 180, severity: "warning" }),
    r({ id: "R-008", name: "Motor power above rating", deviceTypeId: "motor", deviceId: null, attr: "power_consumption", op: "gt", value: 85, severity: "warning" }),
    r({ id: "R-009", name: "Generator temperature out of band", deviceTypeId: "genset", deviceId: null, attr: "generator_temp", op: "range", value: 30, value2: 110, severity: "critical" }),
    r({ id: "R-010", name: "Feeder voltage out of band", deviceTypeId: "meter", deviceId: null, attr: "voltage", op: "range", value: 390, value2: 435, severity: "info", enabled: false }),
  ];
}

export function buildAlerts(devices: Device[], now: number): Alert[] {
  const H = 3_600_000;
  const ent = (id: string) => devices.find((d) => d.id === id)!.entityId;
  const a = (p: Partial<Alert> & Pick<Alert, "id" | "ruleId" | "ruleName" | "deviceId" | "attr" | "severity" | "value" | "threshold" | "message" | "t">): Alert => ({
    entityId: ent(p.deviceId),
    lastT: p.t,
    occurrences: 1,
    status: "active",
    ...p,
  });
  return [
    a({ id: "AL-1042", ruleId: "R-001", ruleName: "Gearbox overheating", deviceId: "GBX-002", attr: "gearbox_temp", severity: "critical", value: 98, threshold: "> 90 °C", message: "Gearbox 002: temperature threshold exceeded", t: now - 3.1 * H, lastT: now - 2.75 * H, occurrences: 14 }),
    a({ id: "AL-1041", ruleId: "R-002", ruleName: "Bearing temperature high", deviceId: "MTR-113", attr: "bearing_temp", severity: "warning", value: 86.4, threshold: "> 85 °C", message: "Motor 113: bearing temperature high", t: now - 0.8 * H, occurrences: 6 }),
    a({ id: "AL-1040", ruleId: "R-006", ruleName: "Reduced power output", deviceId: "GEN-07", attr: "power_generation", severity: "warning", value: 1362, threshold: "< 1,500 kW", message: "Genset 07: output below expected for the load demand", t: now - 7.5 * H, lastT: now - 0.2 * H, occurrences: 22, note: "Linked to investigation INV-2007." }),
    a({ id: "AL-1039", ruleId: "R-007", ruleName: "Excessive energy consumption", deviceId: "EM-104", attr: "power_consumption", severity: "warning", value: 191.2, threshold: "> 180 kW", message: "Energy Meter 104: consumption above expected", t: now - 9.2 * H, occurrences: 31 }),
    a({ id: "AL-1037", ruleId: "R-004", ruleName: "Vibration elevated (sustained)", deviceId: "PMP-102", attr: "vibration", severity: "warning", value: 5.62, threshold: "> 4.5 mm/s for 30 s", message: "Pump 102: vibration elevated", t: now - 5.4 * H, status: "acknowledged", ackBy: "A. Okafor", ackAt: now - 5 * H, occurrences: 9 }),
    a({ id: "AL-1031", ruleId: "R-003", ruleName: "Vibration (ISO 10816 zone D)", deviceId: "MTR-001", attr: "vibration", severity: "critical", value: 7.42, threshold: "> 7.1 mm/s", message: "Motor 001: vibration in zone D", t: now - 38 * H, status: "resolved", ackBy: "L. Brandt", ackAt: now - 37.6 * H, resolvedBy: "L. Brandt", resolvedAt: now - 30 * H, note: "Coupling realigned; vibration back to 2.3 mm/s." }),
    a({ id: "AL-1028", ruleId: "R-009", ruleName: "Generator temperature out of band", deviceId: "GEN-M03", attr: "generator_temp", severity: "critical", value: 112.6, threshold: "outside 30–110 °C", message: "Genset M03: generator temperature out of band", t: now - 52 * H, status: "resolved", ackBy: "S. Nguyen", ackAt: now - 51.8 * H, resolvedBy: "S. Nguyen", resolvedAt: now - 47 * H, note: "Cooling fan replaced." }),
    a({ id: "AL-1024", ruleId: "R-006", ruleName: "Reduced power output", deviceId: "GEN-05", attr: "power_generation", severity: "warning", value: 1420, threshold: "< 1,500 kW", message: "Genset 05: reduced power output", t: now - 70 * H, status: "resolved", resolvedBy: "R. Meijer", resolvedAt: now - 66 * H, note: "Grid export limit window:not equipment loss." }),
    a({ id: "AL-1019", ruleId: "R-002", ruleName: "Bearing temperature high", deviceId: "PMP-003", attr: "bearing_temp", severity: "warning", value: 87.1, threshold: "> 85 °C", message: "Pump 003: bearing temperature high", t: now - 101 * H, status: "resolved", resolvedBy: "A. Okafor", resolvedAt: now - 98 * H, note: "Re-greased bearing." }),
    a({ id: "AL-1012", ruleId: "R-003", ruleName: "Vibration (ISO 10816 zone D)", deviceId: "GBX-112", attr: "vibration", severity: "critical", value: 7.9, threshold: "> 7.1 mm/s", message: "Gearbox 112: vibration in zone D", t: now - 140 * H, status: "resolved", resolvedBy: "L. Brandt", resolvedAt: now - 131 * H, note: "Loose mounting bolt torqued." }),
  ];
}

export const REVIEWERS = ["R. Meijer", "A. Okafor", "L. Brandt", "S. Nguyen"];
