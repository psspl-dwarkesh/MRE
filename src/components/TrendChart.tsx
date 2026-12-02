"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { SeriesPoint } from "@/lib/domain/types";
import { fmtDateTime, fmtTime } from "@/lib/domain/time";

interface Props {
  series: SeriesPoint[];
  unit: string;
  label: string;
  actualLabel?: string;
  expectedLabel?: string;
  selectedIndex: number | null;
  onSelect: (index: number) => void;
}

/** Width used for the server render and before the container is measured. */
const DEFAULT_W = 720;
const MIN_W = 260;
/** Minimum distance between x-axis label centres, in CSS px. */
const LABEL_GAP = 56;
/** Half the width of an "00:00" x label at 11px, so edge labels stay inside the chart. */
const X_LABEL_HALF = 17;

const fmtTick = (v: number) => v.toLocaleString("en-GB", { maximumFractionDigits: 2 });

/** Round axis bounds and evenly spaced ticks (1, 2, 2.5 or 5 × 10ⁿ apart). */
function niceScale(lo: number, hi: number, count: number): { min: number; max: number; ticks: number[] } {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return { min, max, ticks };
}

export function TrendChart({ series, unit, label, actualLabel = "Actual", expectedLabel = "Expected", selectedIndex, onSelect }: Props) {
  const titleId = useId();
  const descId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_W);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [focusIdx, setFocusIdx] = useState<number | null>(null);
  /** The interval that holds the chart's single Tab stop (roving tabindex). */
  const [rovingIdx, setRovingIdx] = useState<number | null>(null);

  // Draw the chart at the container's real width so one viewBox unit is one
  // CSS pixel: labels stay legible and hit targets keep their size on phones.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (w > 0) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = Math.max(MIN_W, width);
  const compact = W < 480;
  const H = compact ? 240 : 280;
  // Narrow charts put the y-axis labels inside the plot, just above their
  // gridlines, so the intervals get the full width: twelve intervals still get
  // tap columns of 24px or more on a 360px phone.
  const PAD = compact ? { l: 12, r: 12, t: 32, b: 36 } : { l: 52, r: 16, t: 26, b: 40 };
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const n = series.length;

  const values: number[] = [];
  for (const p of series) {
    if (p.actual != null) values.push(p.actual);
    if (p.expected != null) values.push(p.expected);
  }
  const rawMin = values.length ? Math.min(...values) : 0;
  const rawMax = values.length ? Math.max(...values) : 1;
  const span = rawMax - rawMin || Math.abs(rawMax) || 1;
  const { min, max, ticks: tickVals } = niceScale(rawMin - span * 0.08, rawMax + span * 0.08, compact ? 3 : 4);

  const x = (i: number) => (n <= 1 ? PAD.l + innerW / 2 : PAD.l + (i / (n - 1)) * innerW);
  const y = (v: number) => PAD.t + innerH - ((v - min) / (max - min)) * innerH;
  const step = n <= 1 ? innerW : innerW / (n - 1);
  // Each interval owns a full-height column centred on its point, clipped to
  // the plot for drawing. The tap targets of the first and last columns also
  // reach into the axis margins so they are at least 24px wide.
  const colLeft = (i: number) => Math.max(PAD.l, x(i) - step / 2);
  const colRight = (i: number) => Math.min(W - PAD.r, x(i) + step / 2);
  const edgeReach = Math.max(step / 2, 24 - step / 2);
  const hitLeft = (i: number) => (i === 0 ? Math.max(0, x(i) - edgeReach) : x(i) - step / 2);
  const hitRight = (i: number) => (i === n - 1 ? Math.min(W, x(i) + edgeReach) : x(i) + step / 2);

  // Expected (dashed) path
  const expectedPath = series
    .map((p, i) => (p.expected == null ? null : `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.expected).toFixed(1)}`))
    .filter(Boolean)
    .join(" ");

  // Actual segments split on missing samples
  const segments: string[] = [];
  let cur: string[] = [];
  series.forEach((p, i) => {
    if (p.actual == null) {
      if (cur.length) segments.push(cur.join(" "));
      cur = [];
    } else {
      cur.push(`${cur.length === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.actual).toFixed(1)}`);
    }
  });
  if (cur.length) segments.push(cur.join(" "));

  // X labels: as many as fit without overlapping, kept inside the chart's edges.
  const labelEvery = Math.max(1, Math.ceil(LABEL_GAP / Math.max(step, 1)));
  const showXLabel = (i: number) => i % labelEvery === 0 || (i === n - 1 && ((n - 1) % labelEvery) * step >= LABEL_GAP);
  const labelX = (i: number) => Math.min(W - X_LABEL_HALF, Math.max(X_LABEL_HALF, x(i)));

  // One Tab stop for the whole chart: the last interval focused, else the
  // selected one, else the first. Arrow keys, Home and End move between them.
  const tabStop = Math.min(n - 1, Math.max(0, rovingIdx ?? selectedIndex ?? 0));

  const summary = `${label} over ${n} intervals. ${series.filter((p) => p.excludedReason).length} excluded, ${series.filter((p) => p.missing).length} missing.`;

  const pointLabel = (p: SeriesPoint) => {
    const value = p.actual == null ? "no valid reading" : `${actualLabel} ${p.actual} ${unit}`;
    const state = p.missing ? ", missing reading" : p.excludedReason ? `, ${p.excludedReason}` : "";
    return `${fmtDateTime(p.t)}: ${value}${state}`;
  };

  const onKey = (e: KeyboardEvent<SVGRectElement>, i: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(i);
      return;
    }
    const next =
      e.key === "ArrowRight" ? Math.min(n - 1, i + 1)
      : e.key === "ArrowLeft" ? Math.max(0, i - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? n - 1
      : null;
    if (next == null) return;
    e.preventDefault();
    setRovingIdx(next);
    e.currentTarget.ownerSVGElement?.querySelector<SVGRectElement>(`[data-interval="${next}"]`)?.focus();
  };

  const highlight = hoverIdx ?? focusIdx;

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <svg
        className="chart-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="group"
        aria-labelledby={titleId}
        aria-describedby={descId}
        preserveAspectRatio="xMidYMid meet"
        onPointerLeave={() => setHoverIdx(null)}
      >
        <title id={titleId}>{summary}</title>
        <desc id={descId}>Use the left and right arrow keys to move between intervals, and Enter to inspect one.</desc>

        {/* gridlines */}
        {tickVals.map((v, i) => (
          <line key={`g${i}`} x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth={1} aria-hidden="true" />
        ))}

        {/* selected / hovered interval column (behind the data) */}
        {selectedIndex != null && selectedIndex < n && (
          <rect
            x={colLeft(selectedIndex)}
            y={PAD.t}
            width={colRight(selectedIndex) - colLeft(selectedIndex)}
            height={innerH}
            fill="var(--selected)"
            aria-hidden="true"
          />
        )}
        {highlight != null && highlight !== selectedIndex && (
          <rect x={colLeft(highlight)} y={PAD.t} width={colRight(highlight) - colLeft(highlight)} height={innerH} fill="var(--hover)" aria-hidden="true" />
        )}

        {/* excluded-interval bands + missing markers */}
        {series.map((p, i) =>
          p.excludedReason ? (
            <g key={`c${i}`} aria-hidden="true">
              <rect x={colLeft(i)} y={PAD.t} width={colRight(i) - colLeft(i)} height={innerH} fill="var(--chart-curtail)" />
              <line x1={colLeft(i)} x2={colLeft(i)} y1={PAD.t} y2={PAD.t + innerH} stroke="var(--chart-curtail-line)" strokeWidth={1} strokeDasharray="2 2" />
            </g>
          ) : null,
        )}
        {series.map((p, i) =>
          p.missing ? (
            <line key={`m${i}`} x1={x(i)} x2={x(i)} y1={PAD.t} y2={PAD.t + innerH} stroke="var(--muted)" strokeWidth={1} strokeDasharray="1 3" aria-hidden="true" />
          ) : null,
        )}

        {/* expected */}
        {expectedPath && <path d={expectedPath} fill="none" stroke="var(--chart-expected)" strokeWidth={2} strokeDasharray="6 4" aria-hidden="true" />}

        {/* actual (draws in on mount) */}
        {segments.map((d, i) => (
          <path
            key={i}
            className="chart-draw"
            style={{ ["--len" as string]: 1400 } as React.CSSProperties}
            d={d}
            fill="none"
            stroke="var(--chart-actual)"
            strokeWidth={2}
            aria-hidden="true"
          />
        ))}

        {/* y labels: left of the plot, or inside it above each gridline on narrow charts */}
        {tickVals.map((v, i) =>
          compact ? (
            <text
              key={`y${i}`}
              x={PAD.l + 2}
              y={y(v) - 5}
              textAnchor="start"
              fontSize={11}
              fill="var(--muted)"
              stroke="var(--surface)"
              strokeWidth={3}
              strokeLinejoin="round"
              style={{ paintOrder: "stroke" }}
              aria-hidden="true"
            >
              {fmtTick(v)}
            </text>
          ) : (
            <text key={`y${i}`} x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--muted)" aria-hidden="true">
              {fmtTick(v)}
            </text>
          ),
        )}
        <text
          x={compact ? PAD.l + 2 : PAD.l - 8}
          y={11}
          textAnchor={compact ? "start" : "end"}
          fontSize={11}
          fill="var(--muted)"
          aria-hidden="true"
        >
          {unit}
        </text>

        {/* x labels (as many as fit) */}
        {series.map((p, i) =>
          showXLabel(i) ? (
            <text key={`x${i}`} x={labelX(i)} y={H - PAD.b + 18} textAnchor="middle" fontSize={11} fill="var(--muted)" aria-hidden="true">
              {fmtTime(p.t)}
            </text>
          ) : null,
        )}

        {/* visible points */}
        {series.map((p, i) => {
          if (p.actual == null) return null;
          const sel = selectedIndex === i;
          return (
            <g key={`p${i}`} aria-hidden="true" pointerEvents="none">
              {sel && <circle cx={x(i)} cy={y(p.actual)} r={8} fill="none" stroke="var(--action)" strokeWidth={2} />}
              <circle
                className="chart-point"
                cx={x(i)}
                cy={y(p.actual)}
                r={sel || highlight === i ? 4.5 : 3.5}
                fill={p.excludedReason ? "var(--chart-curtail-line)" : "var(--chart-actual)"}
              />
            </g>
          );
        })}

        {/* interaction layer: one full-height column per interval */}
        {series.map((p, i) => (
          <rect
            key={`h${i}`}
            data-interval={i}
            className="chart-hit"
            x={hitLeft(i)}
            y={PAD.t}
            width={hitRight(i) - hitLeft(i)}
            height={innerH}
            fill="transparent"
            role="button"
            tabIndex={i === tabStop ? 0 : -1}
            aria-pressed={selectedIndex === i}
            aria-label={pointLabel(p)}
            style={{ cursor: "pointer", outline: "none" }}
            onClick={() => onSelect(i)}
            onKeyDown={(e) => onKey(e, i)}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") setHoverIdx(i);
            }}
            onFocus={(e) => {
              setRovingIdx(i);
              // Draw the focus ring for keyboard focus only, not after a click or tap.
              setFocusIdx(e.currentTarget.matches(":focus-visible") ? i : null);
            }}
            onBlur={() => setFocusIdx((f) => (f === i ? null : f))}
          />
        ))}

        {/* keyboard focus ring (drawn on top, not interactive) */}
        {focusIdx != null && focusIdx < n && (
          <rect
            x={colLeft(focusIdx) + 1}
            y={PAD.t + 1}
            width={colRight(focusIdx) - colLeft(focusIdx) - 2}
            height={innerH - 2}
            fill="none"
            stroke="var(--action)"
            strokeWidth={2}
            rx={4}
            pointerEvents="none"
            aria-hidden="true"
          />
        )}
      </svg>

      <div className="legend" style={{ marginTop: 8 }}>
        <span><i className="swatch" /> {actualLabel}</span>
        <span><i className="swatch swatch-expected" /> {expectedLabel}</span>
        {series.some((p) => p.excludedReason) && <span><i className="swatch swatch-curtail" /> Export limit (excluded)</span>}
        {series.some((p) => p.missing) && <span style={{ color: "var(--muted)" }}>⋮ Missing reading (gap)</span>}
      </div>

      {/* Accessible data table */}
      <details style={{ marginTop: 4 }}>
        <summary className="t-meta" style={{ cursor: "pointer", padding: "8px 0", width: "fit-content" }}>Show data table</summary>
        <div className="table-wrap" style={{ marginTop: 4 }}>
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th className="num-cell">{actualLabel} ({unit})</th>
                <th className="num-cell">{expectedLabel} ({unit})</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {series.map((p, i) => (
                <tr
                  key={i}
                  onClick={() => onSelect(i)}
                  style={selectedIndex === i ? { background: "var(--selected)", boxShadow: "inset 2px 0 0 var(--action)" } : undefined}
                >
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(p.t)}</td>
                  <td className="num-cell">{p.actual ?? "—"}</td>
                  <td className="num-cell">{p.expected ?? "—"}</td>
                  <td className="t-meta">{p.missing ? "Missing" : p.excludedReason ? p.excludedReason : "Eligible"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
