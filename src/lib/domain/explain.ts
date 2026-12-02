// Deterministic "Evidence summary" for Explain finding. It reads the case,
// baseline, exclusions and mapped inspection, reuses the computed numbers, and
// exposes allow-listed citation IDs that link to a chart interval or source row.

import type { DemoState } from "./store.ts";
import { caseEnergy, caseEvidence, caseNextAction, getAsset, getInvestigation, getSource } from "./store.ts";
import { fmtEur, fmtMwh, fmtMw, fmtRate } from "./calc.ts";
import { fmtDateTime, fmtDateTimeRange } from "./time.ts";

export interface Citation {
  id: string;
  label: string;
  /** Link target: a chart interval timestamp or a source record. */
  observedAt: string | null;
  sourceId: string | null;
  sourceRecordId: string | null;
}

export interface ExplainSection {
  heading: string;
  lines: { text: string; cites?: string[] }[];
}

export interface Explanation {
  mode: "Evidence summary";
  question: string;
  sections: ExplainSection[];
  citations: Citation[];
  handoff: string;
}

export function buildExplanation(state: DemoState, invId: string): Explanation | null {
  const inv = getInvestigation(state, invId);
  if (!inv) return null;
  const asset = getAsset(state, inv.assetId);
  const energy = caseEnergy(state, invId);
  const { attached, detached } = caseEvidence(state, invId);
  const baseline = state.data.baselines[invId];

  const citations: Citation[] = [];
  const cite = (c: Omit<Citation, "id">): string => {
    const id = `c${citations.length + 1}`;
    citations.push({ id, ...c });
    return id;
  };

  const assetName = asset?.name ?? inv.assetId;
  const whatHappened: ExplainSection["lines"] = [];
  const need: ExplainSection["lines"] = [];
  const evidenceLines: ExplainSection["lines"] = [];

  if (energy && energy.hasBaseline) {
    const eligiblePts = (state.data.series[invId] ?? []).filter((p) => !p.missing && !p.excludedReason && p.actual != null);
    const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    const actualMean = mean(eligiblePts.map((p) => p.actual as number));
    const expectedMean = mean(eligiblePts.map((p) => p.expected as number));
    const firstEligible = eligiblePts[0];
    const cEligible = firstEligible
      ? cite({ label: `Eligible interval ${fmtDateTime(firstEligible.t)}`, observedAt: firstEligible.t, sourceId: inv.signal.sourceId, sourceRecordId: firstEligible.sourceRecordId })
      : undefined;
    whatHappened.push({
      text: `${assetName} is running with no active controller alarm but sits below expected power. Across ${energy.eligibleCount} eligible ${baseline?.intervalMinutes}-minute intervals the observed mean is ${fmtMw(actualMean)} against ${fmtMw(expectedMean)} expected (reference ${baseline?.revision}).`,
      cites: cEligible ? [cEligible] : [],
    });
    whatHappened.push({
      text: `Estimated generation gap is ${fmtMwh(energy.gapMwh)}; gross exposure is ${fmtEur(energy.exposureEur)} at ${fmtRate(energy.ratePerMwh)}. The rate is an adjustable input and the energy figure is independent of it.`,
    });
  } else {
    whatHappened.push({
      text: `${assetName}: ${inv.finding}`,
    });
    if (!energy?.hasBaseline) {
      whatHappened.push({ text: `No priced power baseline applies to this case, so no generation gap or exposure is estimated. This remains an observation.` });
    }
  }

  // Exclusions / gaps
  const series = state.data.series[invId] ?? [];
  const curtailed = series.filter((p) => p.excludedReason);
  const missing = series.filter((p) => p.missing);
  for (const p of curtailed) {
    const id = cite({ label: `Excluded interval ${fmtDateTime(p.t)}`, observedAt: p.t, sourceId: inv.signal.sourceId, sourceRecordId: p.sourceRecordId });
    need.push({ text: `${p.excludedReason} at ${fmtDateTime(p.t)}: excluded from the loss so it is not counted as equipment loss.`, cites: [id] });
  }
  for (const p of missing) {
    const id = cite({ label: `Missing reading ${fmtDateTime(p.t)}`, observedAt: p.t, sourceId: inv.signal.sourceId, sourceRecordId: null });
    need.push({ text: `No valid reading at ${fmtDateTime(p.t)}, shown as a coverage gap, not a loss.`, cites: [id] });
  }
  need.push({
    text: energy?.hasBaseline
      ? `A comparable load band on a sister unit and an independent revenue meter would help rule out measurement bias before recommending action.`
      : `An independent measurement and the recent maintenance history would help rule out measurement bias before recommending action.`,
  });

  // Evidence (attached records)
  for (const ref of attached) {
    const src = getSource(state, ref.sourceId);
    const id = cite({ label: ref.label, observedAt: ref.observedAt, sourceId: ref.sourceId, sourceRecordId: ref.sourceRecordId });
    evidenceLines.push({ text: `${ref.label} · ${src?.name ?? ref.sourceId}: ${ref.detail}`, cites: [id] });
  }
  if (detached.length) {
    for (const ref of detached) {
      need.push({ text: `${ref.label} is not currently mapped to ${assetName}; it has left the case and is waiting under Needs mapping.` });
    }
  }

  const sections: ExplainSection[] = [
    { heading: "What happened", lines: whatHappened },
    { heading: "Evidence", lines: evidenceLines.length ? evidenceLines : [{ text: "No source records are attached to this case yet." }] },
    { heading: "What we still need", lines: need },
  ];

  const handoff = buildHandoff(state, invId);

  return {
    mode: "Evidence summary",
    question: `Why is ${assetName} in the queue, and what would an engineer need before recommending action?`,
    sections,
    citations,
    handoff,
  };
}

export function buildHandoff(state: DemoState, invId: string): string {
  const inv = getInvestigation(state, invId);
  if (!inv) return "";
  const asset = getAsset(state, inv.assetId);
  const energy = caseEnergy(state, invId);
  const cs = state.caseStates[invId];
  const { attached } = caseEvidence(state, invId);
  const baseline = state.data.baselines[invId];

  const lines = [
    `Draft handoff · ${asset?.name ?? inv.assetId} · ${inv.title}`,
    `Status: ${cs.status.replace("_", " ")} · Owner: ${cs.owner ?? "unassigned"}`,
    `Window: ${fmtDateTimeRange(inv.windowStart, inv.windowEnd)} (${inv.signal.intervalLabel})`,
  ];
  if (energy?.hasBaseline) {
    lines.push(
      `Estimated generation gap: ${fmtMwh(energy.gapMwh)} over ${energy.eligibleCount} eligible intervals.`,
      `Gross exposure: ${fmtEur(energy.exposureEur)} at ${fmtRate(energy.ratePerMwh)} (adjustable tariff).`,
      `Baseline: ${baseline?.revision}. Excluded: ${energy.excludedCount} export-limited, ${energy.missingCount} missing.`,
    );
  } else {
    lines.push(`No baseline available, reported as an observation, not a priced loss.`);
  }
  lines.push(`Evidence: ${attached.map((e) => e.label).join("; ") || "none attached"}.`);
  lines.push(`Assumptions: energy from eligible intervals only; tariff is an adjustable input; inspection adds context and still needs engineer review.`);
  lines.push(`Next action: ${caseNextAction(state, invId).label}.`);
  return lines.join("\n");
}
