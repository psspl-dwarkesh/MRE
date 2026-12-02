"use client";

// Asset-performance lifecycle ring: seven segments, one per platform screen.
// Hover or focus a segment to read it; each segment links to its screen.

import Link from "next/link";
import { useEffect, useState } from "react";
import s from "./art.module.css";

import { SCREENS } from "./screens";

const C = 210;
const R0 = 104;
const R1 = 150;
const GAP = 2.2; // degrees

// Rounded so server and browser render identical attribute strings
// (unrounded trig output differed in the last digit → hydration mismatch).
const r2 = (n: number) => Math.round(n * 100) / 100;

function polar(r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [r2(C + r * Math.cos(a)), r2(C + r * Math.sin(a))];
}

function arc(a0: number, a1: number) {
  const [x0, y0] = polar(R1, a0);
  const [x1, y1] = polar(R1, a1);
  const [x2, y2] = polar(R0, a1);
  const [x3, y3] = polar(R0, a0);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${x0},${y0}A${R1},${R1} 0 ${large} 1 ${x1},${y1}L${x2},${y2}A${R0},${R0} 0 ${large} 0 ${x3},${y3}Z`;
}

const TONES = ["#0a6b63", "#0e7a70", "#13897c", "#2b6b86", "#a9792f", "#1d5f73", "#0f4f5b"];

export function LifecycleRing() {
  const [active, setActive] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setActive((a) => (a + 1) % SCREENS.length), 3200);
    return () => clearInterval(id);
  }, [held]);

  const step = 360 / SCREENS.length;
  const cur = SCREENS[active];

  return (
    <div className={s.ringWrap} onMouseLeave={() => setHeld(false)}>
      <svg className={s.svg} viewBox="0 0 420 420" role="group" aria-label="The seven platform screens, arranged as a lifecycle">
        <circle cx={C} cy={C} r={R1 + 30} fill="none" stroke="#dbe5e8" strokeDasharray="2 6" />
        <g className={s.spinSlow} style={{ animationDuration: "60s" }}>
          <circle cx={C} cy={C} r={R0 - 14} fill="none" stroke="#cfe0dd" strokeDasharray="1 7" strokeWidth={2} />
        </g>
        {SCREENS.map((sc, i) => {
          const a0 = i * step + GAP / 2;
          const a1 = (i + 1) * step - GAP / 2;
          const mid = (a0 + a1) / 2;
          const [nx, ny] = polar((R0 + R1) / 2, mid);
          const [lx, ly] = polar(R1 + 20, mid);
          const on = i === active;
          const anchor = lx > C + 8 ? "start" : lx < C - 8 ? "end" : "middle";
          return (
            <Link
              key={sc.n}
              href={sc.href}
              className={`${s.seg} ${on ? s.segOn : s.segDim}`}
              aria-label={`${sc.n} ${sc.title}: ${sc.desc}`}
              onMouseEnter={() => {
                setHeld(true);
                setActive(i);
              }}
              onFocus={() => {
                setHeld(true);
                setActive(i);
              }}
              onBlur={() => setHeld(false)}
            >
              <path d={arc(a0, a1)} fill={on ? TONES[i] : "#e7efef"} stroke={on ? TONES[i] : "#cddbdc"} strokeWidth={1} style={{ transition: "fill .3s ease" }} />
              <text x={nx} y={ny + 4} textAnchor="middle" fontSize={12} fontWeight={600} fill={on ? "#ffffff" : "#4f606b"} className={s.mono}>
                {sc.n}
              </text>
              <text x={lx} y={ly + 4} textAnchor={anchor} fontSize={12} fontWeight={on ? 700 : 500} fill={on ? "#172b38" : "#4f606b"}>
                {sc.title}
              </text>
            </Link>
          );
        })}
      </svg>
      <div className={s.ringCenter} aria-live="polite">
        <span className={s.ringNum}>SCREEN {cur.n} / 07</span>
        <span className={s.ringTitle}>{cur.title}</span>
        <span className={s.ringDesc}>{cur.desc}</span>
      </div>
    </div>
  );
}
