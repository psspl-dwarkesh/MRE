// Pure domain store. Loads fixtures through one code path so a replayed import
// is idempotent by construction, and case/mapping edits are deterministic.
// The same functions run on the server (seed) and in the browser (viewer edits).

import type {
  CaseState,
  CaseStatus,
  EvidenceRef,
  FeedHealth,
  ImportRun,
  Investigation,
  Mapping,
  Rejection,
  SourceRecord,
} from "./types.ts";
import { seedData, DATA_REFERENCE } from "./fixtures.ts";
import type { DemoData } from "./fixtures.ts";
import { computeEnergy } from "./calc.ts";
import type { EnergyResult } from "./calc.ts";

export interface ImportState {
  records: SourceRecord[];
  runs: ImportRun[];
  rejections: Record<string, Rejection[]>;
}

export interface DemoState {
  data: DemoData;
  mappings: Mapping[];
  caseStates: Record<string, CaseState>;
  imports: ImportState;
  tariff: { ratePerMwh: number; currency: string };
  /** True once any viewer edit has been applied in this browser. */
  touched: boolean;
}

const key = (sourceId: string, recordId: string) => `${sourceId}::${recordId}`;

function resolveAsset(mappings: Mapping[], sourceId: string, assetKey: string): string | null {
  const m = mappings.find(
    (x) => x.sourceId === sourceId && x.originalAssetKey === assetKey && x.status === "approved",
  );
  return m?.assetId ?? null;
}

/** A row needs a numeric value only when it carries a measured unit. */
function isMeasurement(unit: string): boolean {
  return unit.trim() !== "";
}

/**
 * Import (or replay) a source batch. Duplicates are detected on
 * (sourceId, sourceRecordId); invalid rows are rejected; valid rows resolve
 * their asset through the current approved mappings. Replaying the same batch
 * accepts nothing new and preserves the totals.
 */
export function importSource(state: DemoState, sourceId: string, nowIso: string): DemoState {
  const rows = state.data.rawRows[sourceId] ?? [];
  const seen = new Set(state.imports.records.map((r) => key(r.sourceId, r.sourceRecordId)));

  let accepted = 0;
  let duplicates = 0;
  const rejected: Rejection[] = [];
  const newRecords: SourceRecord[] = [];

  for (const row of rows) {
    if (seen.has(key(sourceId, row.sourceRecordId))) {
      duplicates += 1;
      continue;
    }
    if (!row.observedAt) {
      rejected.push({ sourceRecordId: row.sourceRecordId, originalAssetKey: row.originalAssetKey, reason: "Missing observation time" });
      continue;
    }
    if (isMeasurement(row.unit) && row.value == null) {
      rejected.push({ sourceRecordId: row.sourceRecordId, originalAssetKey: row.originalAssetKey, reason: "Missing value" });
      continue;
    }
    newRecords.push({ ...row, sourceId, assetId: resolveAsset(state.mappings, sourceId, row.originalAssetKey) });
    accepted += 1;
  }

  const run: ImportRun = { sourceId, ranAt: nowIso, rows: rows.length, accepted, duplicates, rejected: rejected.length };

  return {
    ...state,
    touched: state.touched || accepted > 0,
    imports: {
      records: [...state.imports.records, ...newRecords],
      runs: [run, ...state.imports.runs],
      rejections: { ...state.imports.rejections, [sourceId]: rejected },
    },
  };
}

/** Re-resolve every persisted record's asset against the current mappings. */
function reresolve(state: DemoState): DemoState {
  const records = state.imports.records.map((r) => ({ ...r, assetId: resolveAsset(state.mappings, r.sourceId, r.originalAssetKey) }));
  return { ...state, imports: { ...state.imports, records } };
}

export function approveMapping(state: DemoState, sourceId: string, assetKey: string, assetId: string, actor: string, nowIso: string): DemoState {
  const mappings = state.mappings.map((m) =>
    m.sourceId === sourceId && m.originalAssetKey === assetKey
      ? { ...m, status: "approved" as const, assetId, candidateAssetId: assetId, decidedBy: actor, decidedAt: nowIso }
      : m,
  );
  return reresolve({ ...state, mappings, touched: true });
}

export function removeMapping(state: DemoState, sourceId: string, assetKey: string): DemoState {
  const mappings = state.mappings.map((m) =>
    m.sourceId === sourceId && m.originalAssetKey === assetKey
      ? { ...m, status: "needs_mapping" as const, assetId: null, decidedBy: null, decidedAt: null, note: "Mapping removed by reviewer." }
      : m,
  );
  return reresolve({ ...state, mappings, touched: true });
}

export function setOwner(state: DemoState, invId: string, owner: string | null, actor: string, nowIso: string): DemoState {
  const cur = state.caseStates[invId];
  const revision = cur.revision + 1;
  const next: CaseState = {
    ...cur,
    owner,
    revision,
    history: [...cur.history, { at: nowIso, actor, action: owner ? `Owner set to ${owner}` : "Owner cleared", revision }],
  };
  return { ...state, touched: true, caseStates: { ...state.caseStates, [invId]: next } };
}

const STATUS_LABEL: Record<CaseStatus, string> = {
  open: "Open",
  in_review: "In review",
  awaiting_inspection: "Awaiting inspection",
  resolved: "Resolved",
};

/** Validation for a status change, independent of the current state. */
export function statusChangeError(status: CaseStatus, opts?: { reason?: string; reviewer?: string }): string | undefined {
  if (status === "resolved" && (!opts?.reason?.trim() || !opts?.reviewer?.trim())) {
    return "A reason and reviewer are required to resolve a case.";
  }
  return undefined;
}

export function setStatus(
  state: DemoState,
  invId: string,
  status: CaseStatus,
  actor: string,
  nowIso: string,
  opts?: { reason?: string; reviewer?: string },
): { state: DemoState; error?: string } {
  const error = statusChangeError(status, opts);
  if (error) return { state, error };
  const cur = state.caseStates[invId];
  const revision = cur.revision + 1;
  const detail =
    status === "resolved" ? ` — ${opts?.reason?.trim()} (reviewer ${opts?.reviewer?.trim()})` : "";
  const next: CaseState = {
    ...cur,
    status,
    owner: status === "resolved" && opts?.reviewer ? cur.owner ?? opts.reviewer : cur.owner,
    revision,
    history: [...cur.history, { at: nowIso, actor, action: `Status → ${STATUS_LABEL[status]}${detail}`, revision }],
  };
  return { state: { ...state, touched: true, caseStates: { ...state.caseStates, [invId]: next } } };
}

export function setTariff(state: DemoState, ratePerMwh: number): DemoState {
  if (!Number.isFinite(ratePerMwh) || ratePerMwh < 0) return state;
  return { ...state, touched: true, tariff: { ...state.tariff, ratePerMwh } };
}

/* ---------------- Selectors ---------------- */

export function getInvestigation(state: DemoState, id: string): Investigation | undefined {
  return state.data.investigations.find((i) => i.id === id);
}
export function getAsset(state: DemoState, id: string) {
  return state.data.assets.find((a) => a.id === id);
}
export function getSite(state: DemoState, id: string) {
  return state.data.sites.find((s) => s.id === id);
}
export function getSource(state: DemoState, id: string) {
  return state.data.sources.find((s) => s.id === id);
}

export function caseEnergy(state: DemoState, invId: string): EnergyResult | null {
  const inv = getInvestigation(state, invId);
  const s = state.data.series[invId];
  const b = state.data.baselines[invId];
  // Only genuine power cases (kW) are priced into MWh / exposure.
  if (!inv || inv.signal.unit !== "kW" || !s || !b || b.unit !== "kW") return null;
  return computeEnergy(s, b.intervalMinutes, state.tariff.ratePerMwh);
}

/** The case's next action, or a closed state once the case is resolved. */
export function caseNextAction(state: DemoState, invId: string): { label: string; done: boolean } {
  const inv = getInvestigation(state, invId);
  const cs = state.caseStates[invId];
  if (cs?.status === "resolved") return { label: "No further action — case resolved", done: true };
  return { label: inv?.nextAction ?? "—", done: false };
}

/** Evidence currently attached to a case. Record-kind evidence detaches when
 *  its source record is no longer mapped to this case's asset. */
export function caseEvidence(state: DemoState, invId: string): { attached: EvidenceRef[]; detached: EvidenceRef[] } {
  const inv = getInvestigation(state, invId);
  const refs = state.data.evidence[invId] ?? [];
  if (!inv) return { attached: refs, detached: [] };
  const attached: EvidenceRef[] = [];
  const detached: EvidenceRef[] = [];
  for (const ref of refs) {
    if (ref.kind === "measurement" || ref.sourceRecordId == null) {
      attached.push(ref);
      continue;
    }
    const rec = state.imports.records.find((r) => r.sourceId === ref.sourceId && r.sourceRecordId === ref.sourceRecordId);
    if (rec && rec.assetId === inv.assetId) attached.push(ref);
    else detached.push(ref);
  }
  return { attached, detached };
}

export interface QueueRow {
  inv: Investigation;
  assetName: string;
  siteName: string;
  siteKind: string;
  state: CaseState;
  impactEur: number | null;
}

const PRIORITY_RANK = { urgent: 0, attention: 1, routine: 2 } as const;

export function queueRows(state: DemoState, filter: { siteId?: string; priority?: string } = {}): QueueRow[] {
  const rows: QueueRow[] = state.data.investigations.map((inv) => {
    const asset = getAsset(state, inv.assetId);
    const site = asset ? getSite(state, asset.siteId) : undefined;
    const energy = caseEnergy(state, inv.id);
    const impactEur = energy?.exposureEur ?? inv.estimatedImpactEur;
    return {
      inv,
      assetName: asset?.name ?? inv.assetId,
      siteName: site?.name ?? "—",
      siteKind: site?.kind ?? "",
      state: state.caseStates[inv.id],
      impactEur,
    };
  });
  const filtered = rows.filter((r) => {
    if (filter.siteId && getAsset(state, r.inv.assetId)?.siteId !== filter.siteId) return false;
    if (filter.priority && r.inv.priority !== filter.priority) return false;
    return true;
  });
  // Urgent (safety) first, then by estimated value, unknown impact last.
  filtered.sort((a, b) => {
    const p = PRIORITY_RANK[a.inv.priority] - PRIORITY_RANK[b.inv.priority];
    if (p !== 0) return p;
    const ai = a.impactEur ?? -1;
    const bi = b.impactEur ?? -1;
    return bi - ai;
  });
  return filtered;
}

export interface MappingException {
  mapping: Mapping;
  recordCount: number;
}

export function mappingExceptions(state: DemoState): MappingException[] {
  return state.mappings
    .filter((m) => m.status !== "approved")
    .map((m) => ({
      mapping: m,
      recordCount: state.imports.records.filter((r) => r.sourceId === m.sourceId && r.originalAssetKey === m.originalAssetKey).length,
    }));
}

export interface SourceHealth {
  health: FeedHealth;
  note: string;
  /** Records from this source still waiting for an approved asset match. */
  unmatchedRecords: number;
  /** Asset keys from this source without an approved mapping. */
  unmappedKeys: number;
}

/**
 * Live health of a source: the feed's delivery health (on schedule or stale)
 * combined with its current mapping exceptions, so approving or removing a
 * mapping is reflected immediately.
 */
export function sourceHealth(state: DemoState, sourceId: string): SourceHealth {
  const src = getSource(state, sourceId);
  const exceptions = mappingExceptions(state).filter((m) => m.mapping.sourceId === sourceId);
  const unmatchedRecords = exceptions.reduce((n, m) => n + m.recordCount, 0);
  const unmappedKeys = exceptions.length;
  if (!src) return { health: "healthy", note: "", unmatchedRecords, unmappedKeys };

  const mappingNote =
    unmatchedRecords === 1
      ? "One record is waiting for an asset match."
      : unmatchedRecords > 1
        ? `${unmatchedRecords} records are waiting for an asset match.`
        : unmappedKeys === 1
          ? "One asset key is waiting for a mapping."
          : `${unmappedKeys} asset keys are waiting for a mapping.`;

  if (src.health === "stale") {
    return { health: "stale", note: unmappedKeys ? `${src.healthNote} ${mappingNote}` : src.healthNote, unmatchedRecords, unmappedKeys };
  }
  if (unmappedKeys > 0) return { health: "attention", note: mappingNote, unmatchedRecords, unmappedKeys };
  return { health: "healthy", note: src.healthNote, unmatchedRecords, unmappedKeys };
}

export interface FeedAttention {
  /** Sources that are stale or have records waiting for an asset match. */
  feeds: number;
  stale: number;
  unmatchedRecords: number;
}

export function feedAttention(state: DemoState, siteId?: string): FeedAttention {
  const out: FeedAttention = { feeds: 0, stale: 0, unmatchedRecords: 0 };
  for (const src of state.data.sources) {
    if (siteId && src.siteId !== siteId) continue;
    const h = sourceHealth(state, src.id);
    if (h.health !== "healthy") out.feeds += 1;
    if (h.health === "stale") out.stale += 1;
    out.unmatchedRecords += h.unmatchedRecords;
  }
  return out;
}

/** Number of feeds (sources) that are stale or carry unmatched records. */
export function feedsNeedingAttention(state: DemoState, siteId?: string): number {
  return feedAttention(state, siteId).feeds;
}

export function openInvestigations(state: DemoState): number {
  return Object.values(state.caseStates).filter((c) => c.status !== "resolved").length;
}

/* ---------------- Init / (de)serialise ---------------- */

export function initState(): DemoState {
  const data = seedData();
  const caseStates: Record<string, CaseState> = {};
  for (const inv of data.investigations) caseStates[inv.id] = structuredClone(inv.initial);

  let state: DemoState = {
    data,
    mappings: structuredClone(data.mappings),
    caseStates,
    imports: { records: [], runs: [], rejections: {} },
    tariff: { ...data.tariff },
    touched: false,
  };
  // Seed the persisted records deterministically through the import path.
  for (const src of data.sources) {
    if (src.importable) state = importSource(state, src.id, DATA_REFERENCE);
  }
  // Seeding is the baseline, not a viewer edit.
  return { ...state, touched: false, imports: { ...state.imports, runs: [] } };
}

/** Serialise only the mutable overlay for localStorage. */
export interface Overlay {
  v: 1;
  mappings: Mapping[];
  caseStates: Record<string, CaseState>;
  tariff: { ratePerMwh: number; currency: string };
  extraRuns: ImportRun[];
}

export function toOverlay(state: DemoState): Overlay {
  return { v: 1, mappings: state.mappings, caseStates: state.caseStates, tariff: state.tariff, extraRuns: state.imports.runs };
}

export function applyOverlay(base: DemoState, overlay: Overlay | null): DemoState {
  if (!overlay || overlay.v !== 1) return base;
  let state: DemoState = {
    ...base,
    mappings: overlay.mappings ?? base.mappings,
    caseStates: overlay.caseStates ?? base.caseStates,
    tariff: overlay.tariff ?? base.tariff,
  };
  state = reresolve(state);
  state = { ...state, imports: { ...state.imports, runs: overlay.extraRuns ?? [] }, touched: true };
  return state;
}
