"use client";

// Node graph: three sensor channels feed a rule; the rule raises an alert;
// the alert becomes an investigation case. "Replay" re-mounts the scene so
// the sequence runs again.

import { useState } from "react";
import { Icon } from "@/components/ui";
import s from "./art.module.css";

type N = { id: string; x: number; y: number; title: string; sub: string; tone: "sensor" | "rule" | "alert" | "case"; at: number };

const NODES: N[] = [
  { id: "temp", x: 78, y: 62, title: "Bearing temp", sub: "86.4 °C", tone: "sensor", at: 0 },
  { id: "vib", x: 78, y: 146, title: "Vibration", sub: "4.1 mm/s", tone: "sensor", at: 0.1 },
  { id: "load", x: 78, y: 230, title: "Load", sub: "74 %", tone: "sensor", at: 0.2 },
  { id: "rule", x: 262, y: 120, title: "R-002", sub: "> 85 °C", tone: "rule", at: 0.9 },
  { id: "alert", x: 402, y: 82, title: "AL-1041", sub: "Warning", tone: "alert", at: 1.6 },
  { id: "case", x: 438, y: 214, title: "Investigation", sub: "Owner · evidence", tone: "case", at: 2.2 },
];

const EDGES: { from: string; to: string; at: number; muted?: boolean }[] = [
  { from: "temp", to: "rule", at: 0.4 },
  { from: "vib", to: "rule", at: 0.5, muted: true },
  { from: "load", to: "rule", at: 0.6, muted: true },
  { from: "rule", to: "alert", at: 1.2 },
  { from: "alert", to: "case", at: 1.8 },
];

const FILL: Record<N["tone"], { bg: string; stroke: string; ink: string }> = {
  sensor: { bg: "#ffffff", stroke: "#b8cbd1", ink: "#172b38" },
  rule: { bg: "#eef3f6", stroke: "#8fa6b1", ink: "#172b38" },
  alert: { bg: "#fff4e3", stroke: "#e2b56c", ink: "#8a4b00" },
  case: { bg: "#e3f2ef", stroke: "#7fbcb0", ink: "#005f59" },
};

const W = 128;
const H = 44;

function edgePath(a: N, b: N) {
  const x1 = a.x + W / 2;
  const y1 = a.y;
  const x2 = b.x - W / 2;
  const y2 = b.y;
  if (x2 <= x1 + 10) {
    // vertical-ish hop (alert → case)
    return `M${a.x},${a.y + H / 2} C${a.x},${a.y + 70} ${b.x},${b.y - 70} ${b.x},${b.y - H / 2}`;
  }
  const mx = (x1 + x2) / 2;
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
}

export function SignalGraph() {
  const [run, setRun] = useState(0);
  const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));

  return (
    <div className={s.graphWrap}>
      <div className={s.graphCanvas}>
        <svg
          key={run}
          className={s.svg}
          viewBox="0 0 520 280"
          role="img"
          aria-label="Signal graph: a bearing temperature reading of 86.4 °C trips rule R-002, which raises warning alert AL-1041; the alert is opened as an investigation case."
        >
          {EDGES.map((e) => {
            const d = edgePath(byId[e.from], byId[e.to]);
            return (
              <g key={`${e.from}-${e.to}`}>
                <path d={d} fill="none" stroke="#dbe5e8" strokeWidth={2} />
                <path
                  d={d}
                  pathLength={1}
                  fill="none"
                  stroke={e.muted ? "#9fb6bd" : "#0a6b63"}
                  strokeWidth={e.muted ? 1.4 : 2}
                  className={s.edge}
                  style={{ animationDelay: `${e.at}s` }}
                />
                {!e.muted && (
                  <circle r={4} fill="#0a6b63" className={s.packet} opacity={0}>
                    <animateMotion dur="0.7s" begin={`${e.at}s`} fill="freeze" path={d} />
                    <animate attributeName="opacity" values="0;1;1;0" dur="0.7s" begin={`${e.at}s`} fill="freeze" />
                  </circle>
                )}
              </g>
            );
          })}

          {NODES.map((n) => {
            const f = FILL[n.tone];
            return (
              <g key={n.id} className={s.node} style={{ animationDelay: `${n.at}s` }}>
                <rect x={n.x - W / 2} y={n.y - H / 2} width={W} height={H} rx={10} fill={f.bg} stroke={f.stroke} />
                {n.tone === "sensor" && <circle cx={n.x - W / 2 + 14} cy={n.y} r={4} fill="#3fd1b5" />}
                {n.tone === "alert" && <circle cx={n.x - W / 2 + 14} cy={n.y} r={4} fill="#c27a12" />}
                {n.tone === "rule" && <path d={`M${n.x - W / 2 + 9},${n.y - 4}h10M${n.x - W / 2 + 9},${n.y}h6M${n.x - W / 2 + 9},${n.y + 4}h8`} stroke="#4f606b" strokeWidth={1.4} strokeLinecap="round" />}
                {n.tone === "case" && <path d={`M${n.x - W / 2 + 9},${n.y}l3.5,3.5 6.5,-7`} stroke="#005f59" strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
                <text x={n.x - W / 2 + 26} y={n.y - 3} fontSize={12} fontWeight={650} fill={f.ink}>
                  {n.title}
                </text>
                <text x={n.x - W / 2 + 26} y={n.y + 12} fontSize={11} fill="#4f606b" className={s.mono}>
                  {n.sub}
                </text>
              </g>
            );
          })}
        </svg>
        <button className={`btn btn-sm ${s.replay}`} onClick={() => setRun((r) => r + 1)} aria-label="Replay the signal sequence">
          <Icon name="play" size={13} /> Replay
        </button>
      </div>

      <div className={s.ctx} key={`ctx${run}`}>
        <dl className={s.ctxList}>
          <dt>Device</dt>
          <dd>Motor 113 · MTR-113</dd>
          <dt>Location</dt>
          <dd>Malaysia › Selangor › Shah Alam</dd>
          <dt>Rule</dt>
          <dd>Bearing temperature high</dd>
          <dt>Condition</dt>
          <dd>&gt; 85 °C · warning</dd>
        </dl>
        <div className={s.eventCard} role="note">
          <strong>Warning · AL-1041</strong>
          86.4 °C on Motor 113. The 7-day trend is rising about 3 °C a day — open it as a case and assign an owner.
        </div>
      </div>
    </div>
  );
}
