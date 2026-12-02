// Deterministic telemetry model: value = f(device, attribute, time).
// History and the live heartbeat read from the same function, so the live
// tail joins the stored history without a seam.

import type { Device, DeviceType } from "./types.ts";
import { gauss, hashStr, mix } from "./prng.ts";

export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

/** Smoothly interpolated value noise, roughly in [-1, 1]. */
function smooth(seed: number, t: number, period: number): number {
  const x = t / period;
  const k = Math.floor(x);
  const f = x - k;
  const s = f * f * (3 - 2 * f);
  const a = gauss(mix(seed, k));
  const b = gauss(mix(seed, k + 1));
  return (a + (b - a) * s) * 1.6;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, d: number) => {
  const p = 10 ** d;
  return Math.round(v * p) / p;
};

/** How far a seeded condition has developed at time t (0–1). */
function onset(device: Device, t: number, rampMs: number): number {
  if (!device.conditionSince || device.condition === "normal") return 0;
  return clamp((t - device.conditionSince) / rampMs, 0, 1);
}

const TEMP_KEYS = new Set(["bearing_temp", "gearbox_temp", "generator_temp"]);

/**
 * All attribute values of a device at time t. Values for an offline device
 * after its last communication are null.
 */
export function sampleDevice(device: Device, type: DeviceType, t: number, ignoreOffline = false): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  if (!ignoreOffline && device.connectivity === "offline" && t > device.lastSeen) {
    for (const a of type.attributes) out[a.key] = null;
    return out;
  }
  const h = hashStr(device.id);
  const dayPhase = Math.sin(2 * Math.PI * (t / DAY));
  const load = clamp(0.75 + smooth(h, t, 35 * MIN) * 0.08 + 0.05 * dayPhase, 0.35, 1);

  // Generator sets: load demand drives everything else.
  const demandDef = type.attributes.find((a) => a.key === "load_demand");
  const demand = demandDef
    ? clamp(demandDef.simBase + smooth(h + 11, t, 45 * MIN) * 4 + smooth(h + 12, t, 7 * HOUR) * 3 + 5 * dayPhase, 30, 100)
    : 0;
  const demandRatio = demandDef ? demand / demandDef.simBase : 1;

  for (const a of type.attributes) {
    const s = mix(h, hashStr(a.key));
    const slow = smooth(s, t, 20 * MIN) * a.simNoise;
    const fast = gauss(mix(s, Math.floor(t / 5000))) * a.simNoise * 0.5;
    let v: number;

    if (demandDef) {
      switch (a.key) {
        case "load_demand":
          v = demand + fast * 0.4;
          break;
        case "engine_speed":
          v = a.simBase + fast * 0.5;
          break;
        case "power_generation":
          v = clamp(a.simBase * demandRatio, 0, a.max) + slow + fast;
          break;
        case "exhaust_temp":
          v = a.simBase + (demandRatio - 1) * 60 + slow + fast;
          break;
        case "generator_temp":
          v = a.simBase + (demandRatio - 1) * 14 + slow + fast;
          break;
        case "ambient_temp":
          v = a.simBase + 4 * Math.sin(2 * Math.PI * (t / DAY - 0.3)) + slow * 0.5;
          break;
        default:
          v = a.simBase * (0.9 + 0.1 * demandRatio) + slow + fast;
      }
    } else {
      const lr = load / 0.75;
      switch (a.key) {
        case "power_consumption":
        case "energy_consumption":
        case "current":
        case "operating_load":
          v = a.simBase * lr + slow + fast;
          break;
        case "vibration":
          v = a.simBase * (0.85 + 0.15 * lr) + slow + fast;
          break;
        case "voltage":
          v = a.simBase - (load - 0.75) * 8 + slow + fast;
          break;
        case "rotor_speed":
          v = a.simBase * (0.985 + 0.02 * lr) + fast;
          break;
        default:
          v = TEMP_KEYS.has(a.key) ? a.simBase + (load - 0.75) * 18 + slow + fast : a.simBase + slow + fast;
      }
    }

    // Seeded operating conditions.
    switch (device.condition) {
      case "overheating": {
        const p = onset(device, t, 3 * HOUR);
        if (a.key === "gearbox_temp") v += 27 * p;
        if (a.key === "bearing_temp") v += 10 * p;
        break;
      }
      case "bearing_wear": {
        const p = onset(device, t, 7 * DAY);
        if (a.key === "bearing_temp") v += 23 * p;
        if (a.key === "vibration") v += 1.7 * p;
        break;
      }
      case "vibration": {
        const p = onset(device, t, 2 * HOUR);
        if (a.key === "vibration") v += 3.5 * p;
        break;
      }
      case "energy_excess": {
        const p = onset(device, t, HOUR);
        if (a.key === "power_consumption" || a.key === "energy_consumption") v += 48 * p;
        if (a.key === "current") v += 78 * p;
        break;
      }
      case "underperforming": {
        const p = onset(device, t, HOUR);
        if (a.key === "power_generation") v *= 1 - 0.42 * p;
        if (a.key === "exhaust_temp") v += 22 * p;
        break;
      }
    }

    if (a.key !== "ambient_temp" && a.key !== "voltage") v = Math.max(0, v);
    out[a.key] = round(v, a.decimals);
  }
  return out;
}

export interface Point {
  t: number;
  v: number | null;
}

export type RangeKey = "1h" | "6h" | "24h" | "7d";

export const RANGES: Record<RangeKey, { label: string; span: number; step: number }> = {
  "1h": { label: "Last hour", span: HOUR, step: MIN },
  "6h": { label: "6 hours", span: 6 * HOUR, step: 5 * MIN },
  "24h": { label: "24 hours", span: DAY, step: 10 * MIN },
  "7d": { label: "7 days", span: 7 * DAY, step: HOUR },
};

/** Deterministic history for one attribute, aligned to the step grid. */
export function historySeries(device: Device, type: DeviceType, attr: string, from: number, to: number, step: number): Point[] {
  const pts: Point[] = [];
  const start = Math.ceil(from / step) * step;
  for (let t = start; t <= to; t += step) {
    pts.push({ t, v: sampleDevice(device, type, t)[attr] ?? null });
  }
  return pts;
}

export interface SeriesStats {
  min: number | null;
  max: number | null;
  avg: number | null;
  count: number;
  missing: number;
}

export function seriesStats(points: Point[]): SeriesStats {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let n = 0;
  let missing = 0;
  for (const p of points) {
    if (p.v == null || !Number.isFinite(p.v)) {
      missing++;
      continue;
    }
    if (p.v < min) min = p.v;
    if (p.v > max) max = p.v;
    sum += p.v;
    n++;
  }
  return n === 0
    ? { min: null, max: null, avg: null, count: 0, missing }
    : { min, max, avg: sum / n, count: n, missing };
}

export interface SplicedSeries {
  points: Point[];
  stats: SeriesStats;
}

/**
 * Join the live tail (readings actually ingested, simulated ones included) onto
 * deterministic history for a range view. History runs up to the step bucket
 * that holds the first live reading; from there the live readings are averaged
 * per step bucket (a bucket with no valid reading stays a gap), so a dense 1–5 s
 * tail does not outweigh the coarser history grid. Min and max come from the raw
 * readings, so a short excursion is never averaged away.
 */
export function spliceLive(
  history: Point[],
  live: Point[],
  opts: { from: number; to: number; step: number; decimals?: number },
): SplicedSeries {
  const { from, to, step } = opts;
  const hist = history.filter((p) => p.t >= from && p.t <= to);
  const tail = live.filter((p) => p.t >= from && p.t <= to);
  if (!tail.length) return { points: hist, stats: seriesStats(hist) };

  const cut = Math.floor(tail[0].t / step) * step;
  const before = hist.filter((p) => p.t < cut);
  const points = [...before];
  const scale = opts.decimals == null ? null : 10 ** opts.decimals;
  let bucket: number | null = null;
  let sum = 0;
  let n = 0;
  const close = () => {
    if (bucket == null) return;
    const mean = n ? sum / n : null;
    points.push({ t: bucket, v: mean == null || scale == null ? mean : Math.round(mean * scale) / scale });
  };
  for (const p of tail) {
    const b = Math.floor(p.t / step) * step;
    if (b !== bucket) {
      close();
      bucket = b;
      sum = 0;
      n = 0;
    }
    if (p.v != null && Number.isFinite(p.v)) {
      sum += p.v;
      n++;
    }
  }
  close();

  const stats = seriesStats(points);
  const raw = seriesStats([...before, ...tail]);
  return { points, stats: { ...stats, min: raw.min, max: raw.max } };
}
