// Deterministic CSV export. One row per interval plus a case summary, so the
// file reproduces the visible calculation. String cells are escaped against
// CSV-injection and the payload is UTF-8.

import type { DemoState } from "./store.ts";
import { caseEnergy, getAsset, getInvestigation } from "./store.ts";

/** Quote a cell and neutralise formula-like leading characters. */
function cell(value: string | number | null | undefined): string {
  let s = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

function row(cells: (string | number | null | undefined)[]): string {
  return cells.map(cell).join(",");
}

export function buildCaseCsv(state: DemoState, invId: string): string {
  const inv = getInvestigation(state, invId);
  if (!inv) return "";
  const asset = getAsset(state, inv.assetId);
  const cs = state.caseStates[invId];
  const energy = caseEnergy(state, invId);
  const baseline = state.data.baselines[invId];
  const series = state.data.series[invId] ?? [];
  const hoursPer = (baseline?.intervalMinutes ?? 0) / 60;

  const unit = inv.signal.unit || baseline?.unit || "";

  const lines: string[] = [];
  lines.push(row(["# Asset Performance — case export (sample data)"]));
  // Column order is stable: interval_gap_mwh stays at index 13.
  lines.push(
    row([
      "case_id", "status", "asset", "owner", "observed_at", "expected", "actual",
      "unit", "duration_min", "validity", "exclusion", "rate_eur_per_mwh", "currency",
      "interval_gap_mwh", "source", "baseline_revision",
    ]),
  );

  for (const p of series) {
    const validity = p.missing ? "missing" : p.excludedReason ? "excluded" : "eligible";
    // Only priced power cases (kW) carry an energy gap; other signals are
    // exported as observations with the gap left blank.
    const gap =
      energy && validity === "eligible" && p.expected != null && p.actual != null
        ? ((p.expected - p.actual) * hoursPer) / 1000
        : null;
    lines.push(
      row([
        inv.id,
        cs.status,
        asset?.name ?? inv.assetId,
        cs.owner ?? "",
        p.t,
        p.expected ?? "",
        p.actual ?? "",
        unit,
        baseline?.intervalMinutes ?? "",
        validity,
        p.excludedReason ?? "",
        energy?.ratePerMwh ?? "",
        energy?.currency ?? "",
        gap == null ? (energy ? "0" : "") : gap.toFixed(6),
        inv.signal.sourceId,
        baseline?.revision ?? "",
      ]),
    );
  }

  lines.push(row([]));
  lines.push(row(["# summary"]));
  lines.push(row(["pricing", energy ? "priced" : `not priced — ${inv.impactBasis}`]));
  lines.push(row(["eligible_intervals", energy ? energy.eligibleCount : ""]));
  lines.push(row(["estimated_gap_mwh", energy?.gapMwh ?? ""]));
  lines.push(row(["rate_eur_per_mwh", energy?.ratePerMwh ?? ""]));
  lines.push(row(["gross_exposure_eur", energy?.exposureEur ?? ""]));
  lines.push(row(["baseline_revision", baseline?.revision ?? ""]));
  lines.push(row(["generated_from", "deterministic Evidence summary — sample data"]));

  return lines.join("\r\n") + "\r\n";
}

export function csvFilename(invId: string): string {
  return `${invId}-case-export.csv`;
}
