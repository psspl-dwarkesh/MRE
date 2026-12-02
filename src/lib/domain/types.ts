// Shared domain types. All sample data is fictional.

export type SiteKind = "industrial" | "energy";
export type AssetType = "pump" | "motor" | "compressor" | "fan" | "genset";
export type Priority = "urgent" | "attention" | "routine";
export type CaseStatus = "open" | "in_review" | "awaiting_inspection" | "resolved";
export type SourceKind = "historian" | "scada" | "inspection";
export type FeedHealth = "healthy" | "stale" | "attention";

export interface Site {
  id: string;
  name: string;
  kind: SiteKind;
  timezone: string;
  timezoneLabel: string;
}

export interface Asset {
  id: string;
  siteId: string;
  name: string;
  type: AssetType;
  model: string;
}

export interface SourceDef {
  id: string;
  name: string;
  kind: SourceKind;
  siteId: string;
  format: string;
  method: string;
  /** Expected cadence in minutes; used to describe freshness. */
  cadenceMinutes: number | null;
  /** Delivery health of the feed as of the data reference time (on schedule
   *  or stale). Mapping attention is derived live from the current mappings by
   *  `sourceHealth()` in the store, so it is never stored here. */
  health: Exclude<FeedHealth, "attention">;
  healthNote: string;
  lastReceivedAt: string | null;
  /** Whether the viewer can run a sample import for this source. */
  importable: boolean;
}

/** A row as supplied by a source, before validation. */
export interface RawRow {
  sourceRecordId: string;
  originalAssetKey: string;
  observedAt: string; // ISO with offset, may be empty for invalid rows
  receivedAt: string;
  metric: string;
  unit: string;
  value: number | null;
  payload?: Record<string, string>;
}

/** A validated, persisted source record. Unique on (sourceId, sourceRecordId). */
export interface SourceRecord extends RawRow {
  sourceId: string;
  assetId: string | null;
}

export type MappingStatus = "approved" | "pending" | "needs_mapping";

export interface Mapping {
  sourceId: string;
  siteId: string;
  originalAssetKey: string;
  status: MappingStatus;
  assetId: string | null;
  candidateAssetId: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  note: string;
}

export interface Rejection {
  sourceRecordId: string;
  originalAssetKey: string;
  reason: string;
}

export interface ImportRun {
  sourceId: string;
  ranAt: string;
  rows: number;
  accepted: number;
  duplicates: number;
  rejected: number;
}

export interface HistoryEntry {
  at: string;
  actor: string;
  action: string;
  revision: number;
}

export interface CaseState {
  owner: string | null;
  status: CaseStatus;
  revision: number;
  history: HistoryEntry[];
}

export interface EvidenceRef {
  id: string;
  label: string;
  sourceId: string;
  sourceRecordId: string | null;
  observedAt: string;
  kind: "measurement" | "event" | "record";
  detail: string;
}

export interface SeriesPoint {
  t: string;
  actual: number | null;
  expected: number | null;
  sourceRecordId: string | null;
  excludedReason?: string | null;
  missing?: boolean;
}

export interface Investigation {
  id: string;
  assetId: string;
  title: string;
  category: string;
  priority: Priority;
  openedAt: string;
  windowStart: string;
  windowEnd: string;
  finding: string;
  signal: { tag: string; label: string; unit: string; decimals: number; sourceId: string; intervalLabel: string };
  estimatedImpactEur: number | null;
  impactBasis: string;
  nextAction: string;
  initial: CaseState;
}

export interface BaselineInterval {
  start: string;
  /** Expected value in the baseline's unit. */
  expected: number;
  eligible: boolean;
  reason: string;
}

export interface Baseline {
  revision: string;
  description: string;
  /** Unit of the expected values. Only "kW" baselines are priced into MWh. */
  unit: string;
  intervalMinutes: number;
  intervals: BaselineInterval[];
}
