// Bulk stress test: synthetic devices push readings through the same
// validate → normalise → rule-check path used by live ingestion. Timings are
// measured in the viewer's browser; they are not server benchmarks.

import type { DeviceType, Rule, StressResult } from "./types.ts";
import { validateReading, percentile } from "./ingest.ts";
import { checkCondition } from "./rules.ts";
import { rng } from "./prng.ts";

export interface StressOptions {
  devices: number;
  readingsPerDevice: number;
  batchSize: number;
}

export const STRESS_PRESETS: { label: string; opts: StressOptions }[] = [
  { label: "1,000 devices × 20", opts: { devices: 1000, readingsPerDevice: 20, batchSize: 2000 } },
  { label: "10,000 devices × 10", opts: { devices: 10_000, readingsPerDevice: 10, batchSize: 5000 } },
  { label: "10,000 devices × 50", opts: { devices: 10_000, readingsPerDevice: 50, batchSize: 10_000 } },
];

/**
 * Shortest run that gets a throughput figure. Browser timers resolve to about
 * 0.1 ms (1 ms in some browsers), so shorter runs would report a rate made up
 * mostly of timer rounding.
 */
export const MIN_TIMED_MS = 5;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export async function runStress(
  opts: StressOptions,
  types: DeviceType[],
  rules: Rule[],
  onProgress: (fraction: number) => void,
): Promise<Omit<StressResult, "id" | "ranAt">> {
  const r = rng(opts.devices * 7919 + opts.readingsPerDevice);
  const total = opts.devices * opts.readingsPerDevice;
  const active = rules.filter((x) => x.enabled && x.op !== "sustained");
  const prev = new Map<number, number>();
  const firing = new Set<string>();
  const batchTimes: number[] = [];
  let accepted = 0;
  let failed = 0;
  let produced = 0;
  const t0 = now();
  let sliceStart = now();

  while (produced < total) {
    const n = Math.min(opts.batchSize, total - produced);
    const b0 = now();
    for (let i = 0; i < n; i++) {
      const idx = produced + i;
      const dev = idx % opts.devices;
      const type = types[dev % types.length];
      const def = type.attributes[(idx / opts.devices) % type.attributes.length | 0];
      const x = r();
      // ~0.3 % failed payloads and ~0.5 % anomalous values.
      const raw = x < 0.0015 ? null : x < 0.003 ? NaN : x < 0.008 ? def.max * 1.15 : def.simBase + (r() - 0.5) * def.simNoise * 4;
      const res = validateReading(raw, def);
      if (!res.ok) {
        failed++;
        continue;
      }
      accepted++;
      const key = dev * 64 + type.attributes.indexOf(def);
      const p = prev.get(key) ?? null;
      prev.set(key, res.v);
      for (const rule of active) {
        if (rule.attr !== def.key || (rule.deviceTypeId && rule.deviceTypeId !== type.id) || rule.deviceId) continue;
        if (checkCondition(rule, { v: res.v, prev: p, t: idx, since: null, decimals: def.decimals }).hit) firing.add(`${rule.id}|${dev}`);
      }
    }
    produced += n;
    batchTimes.push(now() - b0);
    if (now() - sliceStart > 24) {
      onProgress(produced / total);
      await new Promise((res) => setTimeout(res, 0));
      sliceStart = now();
    }
  }
  const durationMs = Math.max(0, now() - t0);
  const sorted = [...batchTimes].sort((a, b) => a - b);
  onProgress(1);
  return {
    devices: opts.devices,
    readings: total,
    accepted,
    failed,
    alertsWouldFire: firing.size,
    durationMs,
    readingsPerSec: durationMs >= MIN_TIMED_MS ? Math.round((total / durationMs) * 1000) : null,
    p50BatchMs: percentile(sorted, 50),
    p95BatchMs: percentile(sorted, 95),
    batchSize: opts.batchSize,
  };
}
