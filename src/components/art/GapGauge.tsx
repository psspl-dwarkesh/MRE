// Performance-ratio gauge and actual-vs-expected gap chart for the GEN-07
// sample case (eight 10-minute intervals; one under a grid export limit, one
// missing).

import s from "./art.module.css";

const EXPECTED = 2400;
const r2 = (n: number) => Math.round(n * 100) / 100;
const SERIES: { v: number | null; limited?: boolean }[] = [
  { v: 1960 },
  { v: 2010 },
  { v: 820, limited: true },
  { v: 1990 },
  { v: null },
  { v: 2040 },
  { v: 1980 },
  { v: 2020 },
];

const eligible = SERIES.filter((p) => p.v != null && !p.limited).map((p) => p.v as number);
export const RATIO = Math.round((eligible.reduce((a, b) => a + b, 0) / eligible.length / EXPECTED) * 100);

function Gauge() {
  const cx = 130;
  const cy = 124;
  const r = 98;
  const pt = (pct: number, rad = r): [number, number] => {
    const a = Math.PI * (1 - pct / 100);
    return [r2(cx + rad * Math.cos(a)), r2(cy - rad * Math.sin(a))];
  };
  const band = (a: number, b: number, color: string) => {
    const [x0, y0] = pt(a);
    const [x1, y1] = pt(b);
    return <path d={`M${x0},${y0}A${r},${r} 0 0 1 ${x1},${y1}`} stroke={color} strokeWidth={16} fill="none" />;
  };
  const deg = r2((RATIO / 100) * 180 - 90);
  return (
    <svg className={s.svg} viewBox="0 0 260 160" role="img" aria-label={`Gauge: GEN-07 produced ${RATIO} percent of expected power on eligible intervals.`}>
      {band(0, 70, "#f3d2cd")}
      {band(70.6, 90, "#f6e2c2")}
      {band(90.6, 100, "#cfe8df")}
      {[0, 25, 50, 75, 100].map((t) => {
        const [x0, y0] = pt(t, r - 14);
        const [x1, y1] = pt(t, r - 22);
        const [tx, ty] = pt(t, r - 34);
        return (
          <g key={t}>
            <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#8fa6b1" />
            <text x={tx} y={ty + 4} textAnchor="middle" fontSize={9.5} fill="#4f606b" className={s.mono}>
              {t}
            </text>
          </g>
        );
      })}
      <g transform={`translate(${cx} ${cy})`}>
        <g className={s.needle} style={{ ["--from" as string]: `${-(deg + 90)}deg` }}>
          <g transform={`rotate(${deg})`}>
            <circle r={r - 10} fill="none" />
            <path d={`M-4,0 L0,${-(r - 12)} L4,0 Z`} fill="#172b38" />
          </g>
        </g>
        <circle r={8} fill="#172b38" />
        <circle r={3} fill="#fff" />
      </g>
      <text x={cx} y={cy + 30} textAnchor="middle" fontSize={26} fontWeight={700} fill="#172b38">
        {RATIO} %
      </text>
    </svg>
  );
}

function GapChart() {
  const W = 300;
  const H = 130;
  const pad = { l: 8, r: 8, t: 14, b: 22 };
  const max = 2600;
  const bw = (W - pad.l - pad.r) / SERIES.length;
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  return (
    <svg className={s.svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bar chart: eight intervals of actual power against 2,400 kW expected. Interval 3 ran under a grid export limit and interval 5 is missing; both are excluded.">
      <defs>
        <pattern id="gap-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#c27a12" strokeWidth="2" opacity="0.5" />
        </pattern>
      </defs>
      {SERIES.map((p, i) => {
        const x = pad.l + i * bw + 5;
        const w = bw - 10;
        if (p.v == null)
          return (
            <g key={i}>
              <rect x={x} y={pad.t} width={w} height={H - pad.t - pad.b} rx={4} fill="none" stroke="#cbd8dc" strokeDasharray="3 3" />
              <text x={x + w / 2} y={H - 8} textAnchor="middle" fontSize={9.5} fill="#4f606b" className={s.mono}>
                n/a
              </text>
            </g>
          );
        return (
          <g key={i}>
            {!p.limited && <rect x={x} y={y(EXPECTED)} width={w} height={y(p.v) - y(EXPECTED)} fill="#fbe7e5" stroke="#e7b3ad" strokeWidth={0.8} />}
            <rect x={x} y={y(p.v)} width={w} height={H - pad.b - y(p.v)} rx={2} fill={p.limited ? "url(#gap-hatch)" : "#0a6b63"} stroke={p.limited ? "#c27a12" : "none"} strokeWidth={0.8} />
            <text x={x + w / 2} y={H - 8} textAnchor="middle" fontSize={9.5} fill="#4f606b" className={s.mono}>
              {p.limited ? "limit" : String(i + 1).padStart(2, "0")}
            </text>
          </g>
        );
      })}
      <line x1={pad.l} x2={W - pad.r} y1={y(EXPECTED)} y2={y(EXPECTED)} stroke="#172b38" strokeDasharray="5 4" />
      <text x={W - pad.r} y={y(EXPECTED) - 4} textAnchor="end" fontSize={10} fontWeight={600} fill="#172b38">
        Expected 2,400 kW
      </text>
    </svg>
  );
}

export function GapGauge() {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Gauge />
      <GapChart />
      <div className="row wrap" style={{ gap: 14, fontSize: 12, color: "var(--muted)" }}>
        <span className="row" style={{ gap: 6 }}>
          <i style={{ width: 12, height: 10, borderRadius: 2, background: "#0a6b63", display: "inline-block" }} /> Actual
        </span>
        <span className="row" style={{ gap: 6 }}>
          <i style={{ width: 12, height: 10, borderRadius: 2, background: "#fbe7e5", border: "1px solid #e7b3ad", display: "inline-block" }} /> Gap counted
        </span>
        <span className="row" style={{ gap: 6 }}>
          <i style={{ width: 12, height: 10, borderRadius: 2, border: "1px solid #c27a12", display: "inline-block" }} /> Export-limited / missing — excluded
        </span>
      </div>
    </div>
  );
}
