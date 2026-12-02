// Shared calculation and formatting. Every surface (case view, Explain finding,
// CSV export) reads its numbers from here so they can never disagree.

import type { SeriesPoint } from "./types.ts";

export const DEFAULT_RATE_EUR_PER_MWH = 75;
export const CURRENCY = "EUR";

export interface EnergyResult {
  /** Eligible intervals that contributed to the estimate. */
  eligibleCount: number;
  intervalMinutes: number;
  /** Estimated generation gap in MWh, or null when no baseline is available. */
  gapMwh: number | null;
  /** Gross exposure in EUR, or null when the estimate is suppressed. */
  exposureEur: number | null;
  ratePerMwh: number;
  currency: string;
  hasBaseline: boolean;
  excludedCount: number;
  missingCount: number;
}

const round = (n: number, dp: number) => {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
};

/**
 * Estimate the generation gap and gross exposure from a measured/expected
 * series. Only intervals that are present, not missing and not excluded count.
 * A series with no expected values (baseline removed) suppresses the estimate.
 */
export function computeEnergy(
  series: SeriesPoint[],
  intervalMinutes: number,
  ratePerMwh: number,
): EnergyResult {
  const hasBaseline = series.some((p) => p.expected != null);
  const eligible = series.filter(
    (p) => !p.missing && !p.excludedReason && p.actual != null && p.expected != null,
  );
  const hoursPerInterval = intervalMinutes / 60;

  let gapKwh = 0;
  for (const p of eligible) {
    gapKwh += ((p.expected as number) - (p.actual as number)) * hoursPerInterval;
  }
  const gapMwh = round(gapKwh / 1000, 3);

  return {
    eligibleCount: eligible.length,
    intervalMinutes,
    gapMwh: hasBaseline ? gapMwh : null,
    exposureEur: hasBaseline ? round(gapMwh * ratePerMwh, 2) : null,
    ratePerMwh,
    currency: CURRENCY,
    hasBaseline,
    excludedCount: series.filter((p) => !!p.excludedReason).length,
    missingCount: series.filter((p) => p.missing).length,
  };
}

/* ---------- Formatting (deterministic, SSR-stable) ---------- */

/** "0.4" — up to `dp` decimals, trailing zeros trimmed, never scientific. */
export function fmtNum(n: number, dp = 2): string {
  const s = n.toFixed(dp);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

export function fmtMwh(mwh: number | null): string {
  return mwh == null ? "—" : `${fmtNum(mwh, 3)} MWh`;
}

export function fmtEur(eur: number | null): string {
  if (eur == null) return "—";
  return `€${fmtNum(eur, 2)}`;
}

export function fmtRate(rate: number): string {
  return `€${fmtNum(rate, 2)}/MWh`;
}

/** Power in kW with no decimals: "2,400 kW". */
export function fmtKw(kw: number | null): string {
  if (kw == null) return "—";
  return `${Math.round(kw).toLocaleString("en-GB")} kW`;
}

export function fmtMw(kw: number | null): string {
  if (kw == null) return "—";
  return `${fmtNum(kw / 1000, 2)} MW`;
}
