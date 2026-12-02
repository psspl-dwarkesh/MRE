// Deterministic sample data. Everything here is fictional and labelled
// "Sample data" in the UI. The GEN-07 numbers are fixed so that the case view,
// Explain finding and CSV export agree: six eligible 10-minute intervals with a
// 2.4 MW expected / 2.0 MW observed mean give a 0.4 MWh gap (€30 at €75/MWh,
// €40 at €100/MWh), with one grid-export-limit interval and one missing interval.

import type {
  Asset,
  Baseline,
  CaseState,
  EvidenceRef,
  Investigation,
  Mapping,
  RawRow,
  SeriesPoint,
  Site,
  SourceDef,
} from "./types.ts";
import { DEFAULT_RATE_EUR_PER_MWH, CURRENCY } from "./calc.ts";

export interface DemoData {
  sites: Site[];
  assets: Asset[];
  sources: SourceDef[];
  investigations: Investigation[];
  baselines: Record<string, Baseline>;
  series: Record<string, SeriesPoint[]>;
  evidence: Record<string, EvidenceRef[]>;
  rawRows: Record<string, RawRow[]>;
  mappings: Mapping[];
  reviewers: string[];
  tariff: { ratePerMwh: number; currency: string };
}

export const DATA_REFERENCE = "2026-11-30T23:59:00+01:00";

/* ---------------- Sites ---------------- */

const sites: Site[] = [
  {
    id: "site-ind",
    name: "Rotterdam Process Plant",
    kind: "industrial",
    timezone: "Europe/Amsterdam",
    timezoneLabel: "CET (UTC+01:00)",
  },
  {
    id: "site-energy",
    name: "Eemshaven Energy Centre (sample)",
    kind: "energy",
    timezone: "Europe/Amsterdam",
    timezoneLabel: "CET (UTC+01:00)",
  },
];

/* ---------------- Assets ---------------- */

const genset = (n: number): Asset => ({
  id: `GEN-${String(n).padStart(2, "0")}`,
  siteId: "site-energy",
  name: `Genset ${String(n).padStart(2, "0")}`,
  type: "genset",
  model: "J620 · 3.0 MW",
});

const assets: Asset[] = [
  { id: "MP-204", siteId: "site-ind", name: "Boiler feed pump A", type: "pump", model: "KSB HGM 4-stage" },
  { id: "MTR-118", siteId: "site-ind", name: "Cooling water motor", type: "motor", model: "ABB M3BP 315" },
  { id: "CMP-002", siteId: "site-ind", name: "Instrument air compressor", type: "compressor", model: "Atlas GA-90" },
  ...[1, 3, 5, 7, 9, 12].map(genset),
];

/* ---------------- Sources ---------------- */

const sources: SourceDef[] = [
  {
    id: "SRC-HIST",
    name: "Plant historian",
    kind: "historian",
    siteId: "site-ind",
    format: "Historian CSV (hourly)",
    method: "Process tag export",
    cadenceMinutes: 60,
    health: "healthy",
    healthNote: "Last batch received on schedule.",
    lastReceivedAt: "2026-11-30T19:00:00+01:00",
    importable: true,
  },
  {
    id: "SRC-SCADA",
    name: "Generator SCADA feed",
    kind: "scada",
    siteId: "site-energy",
    format: "SCADA 10-min CSV",
    method: "10-min aggregated telemetry",
    cadenceMinutes: 10,
    health: "healthy",
    healthNote: "Last batch received on schedule.",
    lastReceivedAt: "2026-11-30T23:50:00+01:00",
    importable: true,
  },
  {
    id: "SRC-INSP",
    name: "Inspection & protection events",
    kind: "inspection",
    siteId: "site-energy",
    format: "Specialist CSV / event feed",
    method: "Borescope inspection + protection relay event",
    cadenceMinutes: null,
    // Delivery is healthy; the unmapped T99 record raises "Attention" live
    // through sourceHealth() until a reviewer approves a match.
    health: "healthy",
    healthNote: "Events arriving as expected.",
    lastReceivedAt: "2026-11-29T14:12:00+01:00",
    importable: true,
  },
];

/* ---------------- Mappings ---------------- */

const mappings: Mapping[] = [
  {
    sourceId: "SRC-HIST", siteId: "site-ind", originalAssetKey: "PMP-204",
    status: "approved", assetId: "MP-204", candidateAssetId: "MP-204",
    decidedBy: "L. Brandt", decidedAt: "2026-11-02T09:00:00+01:00", note: "Historian tag group for boiler feed pump A.",
  },
  {
    sourceId: "SRC-SCADA", siteId: "site-energy", originalAssetKey: "GS07",
    status: "approved", assetId: "GEN-07", candidateAssetId: "GEN-07",
    decidedBy: "L. Brandt", decidedAt: "2026-11-02T09:05:00+01:00", note: "SCADA unit id GS07 is genset GEN-07.",
  },
  {
    sourceId: "SRC-INSP", siteId: "site-energy", originalAssetKey: "T07",
    status: "approved", assetId: "GEN-07", candidateAssetId: "GEN-07",
    decidedBy: "A. Okafor", decidedAt: "2026-11-25T10:00:00+01:00", note: "Inspection asset key T07 matches genset GEN-07.",
  },
  {
    sourceId: "SRC-INSP", siteId: "site-energy", originalAssetKey: "T03",
    status: "approved", assetId: "GEN-03", candidateAssetId: "GEN-03",
    decidedBy: "A. Okafor", decidedAt: "2026-11-29T15:00:00+01:00", note: "Event asset key T03 matches genset GEN-03.",
  },
  {
    sourceId: "SRC-INSP", siteId: "site-energy", originalAssetKey: "T99",
    status: "needs_mapping", assetId: null, candidateAssetId: null,
    decidedBy: null, decidedAt: null, note: "No genset matches key T99 at this site.",
  },
];

/* ---------------- Raw rows (import batches) ---------------- */

// GEN-07 SCADA batch — the authored case series mirrors these ids.
const scadaRows: RawRow[] = [
  scada("SC-0700", "2026-11-27T10:00:00+01:00", 1960),
  scada("SC-0710", "2026-11-27T10:10:00+01:00", 2010),
  scada("SC-0720", "2026-11-27T10:20:00+01:00", 820, { setpoint: "export_limit" }),
  scada("SC-0730", "2026-11-27T10:30:00+01:00", 1990),
  scada("SC-0740", "2026-11-27T10:40:00+01:00", null), // missing sample -> rejected on import
  scada("SC-0750", "2026-11-27T10:50:00+01:00", 2040),
  scada("SC-0800", "2026-11-27T11:00:00+01:00", 1980),
  scada("SC-0810", "2026-11-27T11:10:00+01:00", 2020),
];

function scada(id: string, at: string, value: number | null, extra: Record<string, string> = {}): RawRow {
  return {
    sourceRecordId: id,
    originalAssetKey: "GS07",
    observedAt: at,
    receivedAt: "2026-11-27T11:12:00+01:00",
    metric: "active_power",
    unit: "kW",
    value,
    payload: { load_band: "80-90 %", ...extra },
  };
}

const histRows: RawRow[] = [
  178, 176, 172, 169, 166, 162, 159, 157, 155, 154, 156, 155,
].map((v, i) => ({
  sourceRecordId: `HS-${String(i).padStart(2, "0")}`,
  originalAssetKey: "PMP-204",
  observedAt: `2026-11-28T${String(8 + i).padStart(2, "0")}:00:00+01:00`,
  receivedAt: `2026-11-28T${String(8 + i).padStart(2, "0")}:04:00+01:00`,
  metric: "discharge_flow",
  unit: "m3/h",
  value: v,
}));

const inspRows: RawRow[] = [
  {
    sourceRecordId: "INSP-T07",
    originalAssetKey: "T07",
    observedAt: "2026-11-24T09:40:00+01:00",
    receivedAt: "2026-11-25T08:30:00+01:00",
    metric: "borescope_inspection",
    unit: "",
    value: null,
    payload: { cylinder: "C4", finding: "Exhaust valve deposits, minor", severity: "monitor", method: "borescope photo", image: "unavailable" },
  },
  {
    sourceRecordId: "EVT-T03",
    originalAssetKey: "T03",
    observedAt: "2026-11-29T14:12:00+01:00",
    receivedAt: "2026-11-29T14:13:00+01:00",
    metric: "partial_discharge_event",
    unit: "",
    value: null,
    payload: { event: "Partial discharge on stator winding", severity: "review", method: "protection relay / PD sensor", phase: "L2" },
  },
  {
    sourceRecordId: "REC-T99",
    originalAssetKey: "T99",
    observedAt: "2026-11-26T11:00:00+01:00",
    receivedAt: "2026-11-26T12:00:00+01:00",
    metric: "borescope_inspection",
    unit: "",
    value: null,
    payload: { cylinder: "C9", finding: "Surface mark, review", severity: "monitor" },
  },
];

const rawRows: Record<string, RawRow[]> = {
  "SRC-SCADA": scadaRows,
  "SRC-HIST": histRows,
  "SRC-INSP": inspRows,
};

/* ---------------- Series ---------------- */

const EXPECTED_KW = 2400;

const gen07Series: SeriesPoint[] = scadaRows.map((r) => {
  const limited = r.payload?.setpoint === "export_limit";
  const missing = r.value == null;
  return {
    t: r.observedAt,
    actual: r.value,
    expected: EXPECTED_KW,
    sourceRecordId: missing ? null : r.sourceRecordId,
    excludedReason: limited ? "Grid export limit active" : null,
    missing,
  };
});

const pumpSeries: SeriesPoint[] = histRows.map((r) => ({
  t: r.observedAt,
  actual: r.value,
  expected: 180,
  sourceRecordId: r.sourceRecordId,
  excludedReason: null,
  missing: false,
}));

/* ---------------- Baselines ---------------- */

const gen07Baseline: Baseline = {
  revision: "bv-2026.11-r3",
  description: "Expected active power from healthy same-model gensets at a comparable load demand.",
  unit: "kW",
  intervalMinutes: 10,
  intervals: gen07Series.map((p) => ({
    start: p.t,
    expected: EXPECTED_KW,
    eligible: !p.missing && !p.excludedReason,
    reason: p.missing ? "No valid sample" : p.excludedReason ? "Grid export limit active" : "Eligible — comparable conditions",
  })),
};

const pumpBaseline: Baseline = {
  revision: "pb-2026.11-r1",
  description: "Expected discharge flow at rated duty for boiler feed pump A.",
  unit: "m³/h",
  intervalMinutes: 60,
  intervals: pumpSeries.map((p) => ({ start: p.t, expected: 180, eligible: true, reason: "Rated duty reference" })),
};

/* ---------------- Evidence ---------------- */

const evidence: Record<string, EvidenceRef[]> = {
  "INV-2007": [
    { id: "ev-1", label: "Eligible interval — 10:00", sourceId: "SRC-SCADA", sourceRecordId: "SC-0700", observedAt: "2026-11-27T10:00:00+01:00", kind: "measurement", detail: "2.0 MW observed vs 2.4 MW expected (10-min mean)." },
    { id: "ev-2", label: "Export-limited interval — 10:20", sourceId: "SRC-SCADA", sourceRecordId: "SC-0720", observedAt: "2026-11-27T10:20:00+01:00", kind: "measurement", detail: "Excluded from loss: grid export limit active." },
    { id: "ev-3", label: "Missing sample — 10:40", sourceId: "SRC-SCADA", sourceRecordId: null, observedAt: "2026-11-27T10:40:00+01:00", kind: "measurement", detail: "No valid SCADA sample; interval shown as a gap." },
    { id: "ev-4", label: "Inspection record — T07", sourceId: "SRC-INSP", sourceRecordId: "INSP-T07", observedAt: "2026-11-24T09:40:00+01:00", kind: "record", detail: "Exhaust valve deposits (minor), cylinder C4. Mapped from key T07 → GEN-07." },
  ],
  "INV-2003": [
    { id: "ev-1", label: "Partial discharge — T03", sourceId: "SRC-INSP", sourceRecordId: "EVT-T03", observedAt: "2026-11-29T14:12:00+01:00", kind: "event", detail: "Protection relay / PD sensor detection. Severity: review. Mapped from key T03 → GEN-03." },
  ],
  "INV-1001": [
    { id: "ev-1", label: "Flow reading — 15:00", sourceId: "SRC-HIST", sourceRecordId: "HS-07", observedAt: "2026-11-28T15:00:00+01:00", kind: "measurement", detail: "157 m³/h observed vs 180 m³/h rated duty." },
    { id: "ev-2", label: "Flow reading — 17:00", sourceId: "SRC-HIST", sourceRecordId: "HS-09", observedAt: "2026-11-28T17:00:00+01:00", kind: "measurement", detail: "154 m³/h observed vs 180 m³/h rated duty." },
  ],
};

/* ---------------- Case states ---------------- */

const caseState = (status: CaseState["status"], owner: string | null, openedAt: string): CaseState => ({
  owner,
  status,
  revision: 1,
  history: [{ at: openedAt, actor: "System", action: "Case opened", revision: 1 }],
});

/* ---------------- Investigations ---------------- */

const investigations: Investigation[] = [
  {
    id: "INV-2003",
    assetId: "GEN-03",
    title: "Partial discharge — insulation safety review",
    category: "Electrical / safety review",
    priority: "urgent",
    openedAt: "2026-11-29T14:15:00+01:00",
    windowStart: "2026-11-29T14:00:00+01:00",
    windowEnd: "2026-11-29T14:20:00+01:00",
    finding: "The protection relay detected partial discharge on the GEN-03 stator winding. Sensor event only — not a confirmed damage assessment.",
    signal: { tag: "partial_discharge_event", label: "Protection event", unit: "", decimals: 0, sourceId: "SRC-INSP", intervalLabel: "Event" },
    estimatedImpactEur: null,
    impactBasis: "Safety review — not priced.",
    nextAction: "Assign inspection",
    initial: caseState("open", null, "2026-11-29T14:15:00+01:00"),
  },
  {
    id: "INV-2007",
    assetId: "GEN-07",
    title: "Output below expected for load demand",
    category: "Performance shortfall",
    priority: "attention",
    openedAt: "2026-11-27T11:15:00+01:00",
    windowStart: "2026-11-27T10:00:00+01:00",
    windowEnd: "2026-11-27T11:20:00+01:00",
    finding: "GEN-07 is running with no active controller alarm but delivers below expected power across eligible intervals.",
    signal: { tag: "active_power", label: "Active power", unit: "kW", decimals: 0, sourceId: "SRC-SCADA", intervalLabel: "10-min mean" },
    estimatedImpactEur: null, // priced live from the series + tariff
    impactBasis: "Estimated generation gap × tariff over eligible intervals.",
    nextAction: "Review evidence",
    initial: caseState("in_review", null, "2026-11-27T11:15:00+01:00"),
  },
  {
    id: "INV-1001",
    assetId: "MP-204",
    title: "Discharge flow below rated duty",
    category: "Throughput shortfall",
    priority: "attention",
    openedAt: "2026-11-28T16:00:00+01:00",
    windowStart: "2026-11-28T08:00:00+01:00",
    windowEnd: "2026-11-28T19:00:00+01:00",
    finding: "Boiler feed pump A holds a persistent discharge-flow shortfall against rated duty with no active trip.",
    signal: { tag: "discharge_flow", label: "Discharge flow", unit: "m³/h", decimals: 0, sourceId: "SRC-HIST", intervalLabel: "Hourly mean" },
    estimatedImpactEur: null,
    impactBasis: "Throughput shortfall — not priced in this sample.",
    nextAction: "Assign reviewer",
    initial: caseState("open", null, "2026-11-28T16:00:00+01:00"),
  },
  {
    id: "INV-2009",
    assetId: "GEN-09",
    title: "Sensor coverage gap",
    category: "Data coverage",
    priority: "attention",
    openedAt: "2026-11-29T08:00:00+01:00",
    windowStart: "2026-11-28T00:00:00+01:00",
    windowEnd: "2026-11-29T08:00:00+01:00",
    finding: "Exhaust temperature sensor feed is stale; coverage gap flagged rather than treated as equipment loss.",
    signal: { tag: "coverage", label: "Feed coverage", unit: "%", decimals: 0, sourceId: "SRC-SCADA", intervalLabel: "10-min mean" },
    estimatedImpactEur: null,
    impactBasis: "Coverage issue — no energy loss attributed.",
    nextAction: "Check feed",
    initial: caseState("open", null, "2026-11-29T08:00:00+01:00"),
  },
  {
    id: "INV-2005",
    assetId: "GEN-05",
    title: "Minor ignition timing drift",
    category: "Performance shortfall",
    priority: "routine",
    openedAt: "2026-11-26T12:00:00+01:00",
    windowStart: "2026-11-25T00:00:00+01:00",
    windowEnd: "2026-11-26T12:00:00+01:00",
    finding: "Small ignition timing drift observed in one load band; low estimated effect.",
    signal: { tag: "active_power", label: "Active power", unit: "kW", decimals: 0, sourceId: "SRC-SCADA", intervalLabel: "10-min mean" },
    estimatedImpactEur: 8,
    impactBasis: "Scenario estimate over one load band.",
    nextAction: "Monitor",
    initial: caseState("open", "S. Nguyen", "2026-11-26T12:00:00+01:00"),
  },
];

const series: Record<string, SeriesPoint[]> = {
  "INV-2007": gen07Series,
  "INV-1001": pumpSeries,
};

const baselines: Record<string, Baseline> = {
  "INV-2007": gen07Baseline,
  "INV-1001": pumpBaseline,
};

export function seedData(): DemoData {
  return {
    sites,
    assets,
    sources,
    investigations,
    baselines,
    series,
    evidence,
    rawRows,
    mappings,
    reviewers: ["R. Meijer", "A. Okafor", "L. Brandt", "S. Nguyen"],
    tariff: { ratePerMwh: DEFAULT_RATE_EUR_PER_MWH, currency: CURRENCY },
  };
}

/** The investigation that carries the full cross-source GEN-07 case. */
export const FEATURED_CASE = "INV-2007";
