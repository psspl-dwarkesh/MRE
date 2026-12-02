"use client";

// Lightweight SVG charts for the platform screens.

import { useEffect, useId, useRef, useState } from "react";
import type { Point } from "@/lib/iot/history";

/* ---------------- sparkline ---------------- */

export function Sparkline({
  values,
  width = 120,
  height = 32,
  color = "var(--action)",
  fill = true,
  max,
}: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
  fill?: boolean;
  max?: number;
}) {
  const gid = `sg${useId().replace(/:/g, "")}`;
  if (values.length < 2) return <svg width={width} height={height} aria-hidden />;
  const lo = Math.min(...values);
  const hi = max ?? Math.max(...values);
  const span = hi - lo || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * width, height - 2 - ((v - lo) / span) * (height - 4)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && <path d={`${d}L${width},${height}L0,${height}Z`} fill={`url(#${gid})`} />}
      <path d={d} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.4} fill={color} />
    </svg>
  );
}

/* ---------------- time series ---------------- */

export interface Limit {
  value: number;
  label: string;
  tone: "critical" | "warning" | "info";
}

const TONE: Record<Limit["tone"], string> = { critical: "#b42318", warning: "#c27a12", info: "#2b6b86" };

/** Round-number axis ticks, never finer than the attribute's own precision (`minStep`). */
function niceTicks(lo: number, hi: number, n = 4, minStep = 0): number[] {
  const span = hi - lo || 1;
  const raw = Math.max(span / n, minStep);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const onGrid = (s: number) => minStep === 0 || Math.abs(s / minStep - Math.round(s / minStep)) < 1e-9;
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && onGrid(s)) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function timeLabel(t: number, span: number) {
  const d = new Date(t);
  if (span > 2 * 86_400_000) return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...(span < 15 * 60_000 ? { second: "2-digit" } : {}) });
}

/** Drawing width before the container has been measured (and without ResizeObserver). */
const FALLBACK_W = 760;
const MIN_W = 240;

/**
 * Rendered width of an element in CSS pixels, tracked with ResizeObserver.
 * Returns 0 until the first measurement.
 */
function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      if (next > 0) setW(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

export function TimeSeriesChart({
  points,
  unit,
  decimals = 1,
  limits = [],
  height = 220,
  color = "#0a6b63",
  label,
  from,
  to,
}: {
  points: Point[];
  unit: string;
  decimals?: number;
  limits?: Limit[];
  height?: number;
  color?: string;
  label: string;
  from?: number;
  to?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const measured = useWidth(ref);
  // One SVG unit per CSS pixel: axis and limit labels keep their real size on
  // every screen instead of shrinking with a fixed-width drawing.
  const W = measured > 0 ? Math.max(MIN_W, measured) : FALLBACK_W;
  const H = height;
  const narrow = W < 480;
  const pad = { l: 46, r: narrow ? 8 : 14, t: 12, b: 26 };
  const plotW = W - pad.l - pad.r;
  // Attribute precision comes from editable device types; keep it in a range Intl accepts.
  const dp = Math.max(0, Math.min(6, Math.round(decimals) || 0));
  /** Pointer position as a fraction of the chart width, or null when not inspecting. */
  const [hoverX, setHoverX] = useState<number | null>(null);
  const gid = `ts${useId().replace(/:/g, "")}`;

  const valid = points.filter((p) => p.v != null) as { t: number; v: number }[];
  const t0 = from ?? points[0]?.t ?? 0;
  const t1 = to ?? points[points.length - 1]?.t ?? 1;
  let lo = Math.min(...valid.map((p) => p.v), ...limits.map((l) => l.value));
  let hi = Math.max(...valid.map((p) => p.v), ...limits.map((l) => l.value));
  if (!Number.isFinite(lo)) {
    lo = 0;
    hi = 1;
  }
  const padY = (hi - lo || Math.abs(hi) || 1) * 0.12;
  lo -= padY;
  hi += padY;
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * plotW;
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);

  // Split into segments at gaps (missing values).
  const segs: string[] = [];
  let cur = "";
  for (const p of points) {
    if (p.v == null) {
      if (cur) segs.push(cur);
      cur = "";
      continue;
    }
    cur += `${cur ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
  }
  if (cur) segs.push(cur);
  const area = segs.map((s) => {
    const first = s.slice(1).split("L")[0].split(",")[0];
    const last = s.split("L").pop()!.replace("M", "").split(",")[0];
    return `${s}L${last},${H - pad.b}L${first},${H - pad.b}Z`;
  });

  const yt = niceTicks(lo, hi, 4, 10 ** -dp);
  // About one time label per 120 px, between 3 and 6.
  const nx = Math.max(3, Math.min(6, Math.floor(plotW / 120) + 1));
  const xt = Array.from({ length: nx }, (_, i) => t0 + ((t1 - t0) * i) / (nx - 1));

  // Nearest reading to the pointer; recomputed as live data moves under it.
  let hp: { t: number; v: number } | null = null;
  if (hoverX != null) {
    const t = t0 + ((hoverX * W - pad.l) / plotW) * (t1 - t0);
    let bd = Infinity;
    for (const p of valid) {
      const d = Math.abs(p.t - t);
      if (d < bd) {
        bd = d;
        hp = p;
      }
    }
  }
  const tipAt = hp ? Math.min(1, Math.max(0, x(hp.t) / W)) : 0;

  const track = (e: React.PointerEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    setHoverX(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)));
  };

  return (
    <div
      className="ts-chart"
      ref={ref}
      onPointerMove={track}
      onPointerDown={track}
      // A lifted finger also "leaves"; keep the tapped reading until the next tap or a scroll.
      onPointerLeave={(e) => e.pointerType === "mouse" && setHoverX(null)}
      onPointerCancel={() => setHoverX(null)}
    >
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.18" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {yt.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="#e3eaed" />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#6b7a84">
              {v.toLocaleString("en-GB", { maximumFractionDigits: 2 })}
            </text>
          </g>
        ))}
        {xt.map((t, i) => (
          <text key={i} x={x(t)} y={H - 8} textAnchor={i === 0 ? "start" : i === nx - 1 ? "end" : "middle"} fontSize="11" fill="#6b7a84">
            {timeLabel(t, t1 - t0)}
          </text>
        ))}
        {limits.map((l) => (
          <g key={l.label}>
            <line x1={pad.l} x2={W - pad.r} y1={y(l.value)} y2={y(l.value)} stroke={TONE[l.tone]} strokeDasharray="5 4" strokeWidth={1.2} />
            <text x={W - pad.r - 4} y={y(l.value) - 5} textAnchor="end" fontSize="10.5" fontWeight={600} fill={TONE[l.tone]}>
              {l.label}
            </text>
          </g>
        ))}
        {area.map((a, i) => (
          <path key={`a${i}`} d={a} fill={`url(#${gid})`} />
        ))}
        {segs.map((s, i) => (
          <path key={`s${i}`} d={s} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
        ))}
        {valid.length > 0 && <circle cx={x(valid[valid.length - 1].t)} cy={y(valid[valid.length - 1].v)} r={3.5} fill={color} stroke="#fff" strokeWidth={1.5} />}
        {hp && (
          <g>
            <line x1={x(hp.t)} x2={x(hp.t)} y1={pad.t} y2={H - pad.b} stroke="#9fb1b8" strokeDasharray="3 3" />
            <circle cx={x(hp.t)} cy={y(hp.v)} r={4} fill="#fff" stroke={color} strokeWidth={2} />
          </g>
        )}
      </svg>
      {hp && (
        // Slide the tip's anchor with the point so it never spills past the chart edges.
        <div className="ts-tip" style={{ left: `${tipAt * 100}%`, transform: `translateX(-${tipAt * 100}%)` }}>
          <strong>
            {hp.v.toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp })} {unit}
          </strong>
          <span>{new Date(hp.t).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
        </div>
      )}
    </div>
  );
}

/* ---------------- bar list ---------------- */

export function BarList({ items }: { items: { label: React.ReactNode; value: number; display?: string; tone?: "critical" | "warning"; max?: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.max ?? i.value));
  return (
    <div className="barlist">
      {items.map((it, i) => (
        <div className="bl-row" key={i}>
          <span>{it.label}</span>
          <span className="num" style={{ fontWeight: 600 }}>
            {it.display ?? it.value}
          </span>
          <span className="bl-track">
            <span className="bl-fill" data-tone={it.tone} style={{ width: `${(it.value / max) * 100}%`, display: "block" }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/* ---------------- donut ---------------- */

export function Donut({
  segments,
  size = 132,
  thickness = 14,
  center,
  label,
}: {
  segments: { value: number; color: string; label: string }[];
  size?: number;
  thickness?: number;
  center?: React.ReactNode;
  label: string;
}) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const offsets = segments.map((_, i) => segments.slice(0, i).reduce((a, x) => a + (x.value / total) * c, 0));
  return (
    <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#edf2f4" strokeWidth={thickness} />
        {segments.map((s, i) => {
          const len = (s.value / total) * c;
          return (
            <circle
              key={s.label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={thickness}
              strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
              strokeDashoffset={-offsets[i]}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              style={{ transition: "stroke-dasharray .6s var(--ease-out), stroke-dashoffset .6s var(--ease-out)" }}
            />
          );
        })}
      </svg>
      {center && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center" }}>{center}</div>}
    </div>
  );
}

/* ---------------- rate bars ---------------- */

export function RateBars({ values, height = 64, color = "#0a6b63", label }: { values: number[]; height?: number; color?: string; label: string }) {
  const W = 300;
  const max = Math.max(1, ...values);
  const bw = W / values.length;
  return (
    <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} preserveAspectRatio="none" role="img" aria-label={label}>
      {values.map((v, i) => {
        const h = (v / max) * (height - 2);
        return <rect key={i} x={i * bw + 0.5} y={height - h} width={Math.max(1, bw - 1.5)} height={h} rx={1} fill={color} opacity={0.35 + (0.65 * i) / values.length} />;
      })}
    </svg>
  );
}
