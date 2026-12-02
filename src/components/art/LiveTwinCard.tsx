"use client";

// Dark "live device" card: a small digital-twin readout with ticking values.
// Values are illustrative sample telemetry generated in the browser.

import { useEffect, useState } from "react";
import s from "./art.module.css";

const SEED = [70.8, 71.0, 70.9, 71.3, 71.6, 71.4, 71.9, 72.1, 71.8, 72.0, 72.4, 72.2, 72.6, 72.5, 72.9, 73.1, 72.8, 73.0, 73.4, 73.2, 73.5, 73.3, 73.6, 73.8];

interface Reading {
  temp: number[];
  vib: number;
  rpm: number;
  load: number;
  t: number;
}

const INITIAL: Reading = { temp: SEED, vib: 3.02, rpm: 1486, load: 71, t: 0 };

function Spark({ values }: { values: number[] }) {
  const W = 236;
  const H = 40;
  const lo = Math.min(...values) - 0.4;
  const hi = Math.max(...values) + 0.4;
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * W).toFixed(1)},${(H - ((v - lo) / (hi - lo)) * H).toFixed(1)}`).join("");
  const last = values[values.length - 1];
  return (
    <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden style={{ display: "block", marginTop: 6 }}>
      <defs>
        <linearGradient id="twin-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#3fd1b5" stopOpacity="0.35" />
          <stop offset="1" stopColor="#3fd1b5" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d}L${W},${H}L0,${H}Z`} fill="url(#twin-fill)" />
      <path d={d} fill="none" stroke="#3fd1b5" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      <circle cx={W} cy={H - ((last - lo) / (hi - lo)) * H} r={2.6} fill="#3fd1b5" />
    </svg>
  );
}

export function LiveTwinCard({ className }: { className?: string }) {
  const [r, setR] = useState<Reading>(INITIAL);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => {
      setR((p) => {
        const last = p.temp[p.temp.length - 1];
        // Mean-reverting walk around 72.5 °C.
        const next = Math.round((last + (72.5 - last) * 0.12 + (Math.random() - 0.5) * 0.7) * 10) / 10;
        return {
          temp: [...p.temp.slice(1), next],
          vib: Math.round((3 + (Math.random() - 0.5) * 0.3) * 100) / 100,
          rpm: Math.round(1486 + (Math.random() - 0.5) * 8),
          load: Math.round(71 + (Math.random() - 0.5) * 4),
          t: p.t + 1,
        };
      });
    }, 1400);
    return () => clearInterval(id);
  }, []);

  const temp = r.temp[r.temp.length - 1];
  const watch = temp > 74;

  return (
    <div className={`${s.twin} ${className ?? ""}`} role="group" aria-label="Sample live device card for Gearbox 112">
      <div className={s.twinHead}>
        <div>
          <div className={s.twinSub}>GBX-112 · Shah Alam, MY</div>
          <div className={s.twinTitle}>Gearbox 112</div>
        </div>
        <span className={s.twinLive}>
          <i aria-hidden />
          Live
        </span>
      </div>
      <div className={s.twinBig}>
        <strong aria-live="off">{temp.toFixed(1)}</strong>
        <span>°C gearbox temperature</span>
      </div>
      <Spark values={r.temp} />
      <div className={s.twinRows}>
        <div className={s.twinCell}>
          <small>Vibration</small>
          <b>{r.vib.toFixed(2)}</b> <small style={{ display: "inline" }}>mm/s</small>
        </div>
        <div className={s.twinCell}>
          <small>Shaft speed</small>
          <b>{r.rpm.toLocaleString("en-GB")}</b> <small style={{ display: "inline" }}>RPM</small>
        </div>
        <div className={s.twinCell}>
          <small>Operating load</small>
          <b>{r.load}</b> <small style={{ display: "inline" }}>%</small>
        </div>
        <div className={s.twinCell}>
          <small>Rule R-001</small>
          <b>&gt; 90 °C</b>
        </div>
      </div>
      <div className={s.twinFoot}>
        <span className={s.twinStatus} data-s={watch ? "watch" : "ok"}>
          {watch ? "Watch" : "Healthy"}
        </span>
        <span>Sample telemetry · every 1–5 s</span>
      </div>
    </div>
  );
}
