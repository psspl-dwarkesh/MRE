// Three severity lanes showing how a reading is routed: logged, alerted,
// or escalated into a case.

import s from "./art.module.css";

const LANES = [
  {
    level: "Info",
    color: "#2b6b86",
    soft: "#e8f1f5",
    reading: "Feeder voltage 433 V",
    rule: "inside 390–435 V",
    outcome: "Logged to history",
    cls: "",
  },
  {
    level: "Warning",
    color: "#9a5b00",
    soft: "#fbefdc",
    reading: "Bearing 86.4 °C",
    rule: "> 85 °C",
    outcome: "Alert · acknowledge",
    cls: s.tokenB,
  },
  {
    level: "Critical",
    color: "#b42318",
    soft: "#fbe7e5",
    reading: "Gearbox 98 °C",
    rule: "> 90 °C",
    outcome: "Live toast · open a case",
    cls: s.tokenC,
  },
];

export function EscalationLanes() {
  const W = 520;
  const laneH = 76;
  const cols = [24, 186, 340];
  return (
    <svg
      className={s.svg}
      viewBox={`0 0 ${W} ${laneH * 3 + 40}`}
      role="img"
      aria-label="Severity routing. Info: a reading inside its band is logged. Warning: a reading above its threshold raises an alert to acknowledge. Critical: a reading above a critical threshold raises a live notification and is opened as a case."
    >
      {["Reading", "Rule", "Outcome"].map((h, i) => (
        <text key={h} x={cols[i] + 4} y={16} fontSize={10} letterSpacing="0.12em" fill="#4f606b" className={s.mono}>
          {h.toUpperCase()}
        </text>
      ))}
      {LANES.map((l, i) => {
        const y = 28 + i * laneH;
        return (
          <g key={l.level}>
            <rect x={0} y={y} width={W} height={laneH - 10} rx={12} fill={l.soft} />
            <rect x={0} y={y} width={4} height={laneH - 10} rx={2} fill={l.color} />
            {/* track */}
            <line x1={156} y1={y + 46} x2={cols[2] - 10} y2={y + 46} stroke={l.color} strokeOpacity={0.35} strokeDasharray="3 5" />
            <g className={`${s.token} ${l.cls}`} style={{ ["--dx" as string]: `${cols[2] - 172}px` }}>
              <circle cx={160} cy={y + 46} r={5} fill={l.color} />
              <circle cx={160} cy={y + 46} r={9} fill="none" stroke={l.color} strokeOpacity={0.35} />
            </g>
            {/* reading */}
            <text x={cols[0]} y={y + 22} fontSize={11} fontWeight={700} fill={l.color} className={s.mono} letterSpacing="0.08em">
              {l.level.toUpperCase()}
            </text>
            <text x={cols[0]} y={y + 50} fontSize={12.5} fontWeight={600} fill="#172b38">
              {l.reading}
            </text>
            {/* rule */}
            <rect x={cols[1]} y={y + 32} width={118} height={26} rx={7} fill="#ffffff" stroke={l.color} strokeOpacity={0.35} />
            <text x={cols[1] + 59} y={y + 49} textAnchor="middle" fontSize={12} fill="#172b38" className={s.mono}>
              {l.rule}
            </text>
            {/* outcome */}
            <rect x={cols[2]} y={y + 32} width={W - cols[2] - 14} height={26} rx={13} fill={l.color} />
            <text x={cols[2] + (W - cols[2] - 14) / 2} y={y + 49} textAnchor="middle" fontSize={12} fontWeight={600} fill="#ffffff">
              {l.outcome}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
