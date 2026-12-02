// Ingestion validation and normalisation.

import type { AttributeDef } from "./types.ts";

export type FailReason = "Unknown device" | "Unknown attribute" | "Missing value" | "Malformed value" | "Out of physical range";

export const FAIL_REASONS: FailReason[] = [
  "Missing value",
  "Malformed value",
  "Out of physical range",
  "Unknown device",
  "Unknown attribute",
];

/** Plausible physical bounds: the operating range widened generously. */
export function physicalBounds(def: AttributeDef): [number, number] {
  const span = Math.max(1, def.max - def.min);
  return [def.min - span, def.max + span * 1.5];
}

export type Validation = { ok: true; v: number } | { ok: false; reason: FailReason };

export function validateReading(v: unknown, def: AttributeDef | undefined, deviceKnown = true): Validation {
  if (!deviceKnown) return { ok: false, reason: "Unknown device" };
  if (!def) return { ok: false, reason: "Unknown attribute" };
  if (v === null || v === undefined || v === "") return { ok: false, reason: "Missing value" };
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return { ok: false, reason: "Malformed value" };
  const [lo, hi] = physicalBounds(def);
  if (n < lo || n > hi) return { ok: false, reason: "Out of physical range" };
  const p = 10 ** def.decimals;
  return { ok: true, v: Math.round(n * p) / p };
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}
