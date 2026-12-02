// Isometric pipeline: Devices → Ingest → Store → Rules → Alert → Decide,
// with data packets on the line and a dashed fix loop back to the devices.

import s from "./art.module.css";
import { Box, P } from "./iso";

const STEPS = [
  { n: "01", label: "Devices", h: 30, top: "#e8f1f5", side: "#d3e3ea", right: "#c1d6df" },
  { n: "02", label: "Ingest", h: 38, top: "#e3f2ef", side: "#cde5e0", right: "#b9d9d2" },
  { n: "03", label: "Store", h: 46, top: "#e3f2ef", side: "#cde5e0", right: "#b9d9d2" },
  { n: "04", label: "Rules", h: 40, top: "#e8eef1", side: "#d2dde2", right: "#c0cfd5" },
  { n: "05", label: "Alert", h: 34, top: "#fff1dc", side: "#f3dcb8", right: "#e9cb9b" },
  { n: "06", label: "Decide", h: 42, top: "#d6eee9", side: "#b9ddd5", right: "#9ccbc1" },
];

const GAP = 78;
const SIZE = 42;

export function IsoPipeline() {
  const centers = STEPS.map((st, i) => P(i * GAP + SIZE / 2, SIZE / 2, st.h));
  const line = centers.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const [fx, fy] = centers[0];
  const [lx, ly] = centers[centers.length - 1];
  const loop = `M${lx},${ly} C${lx + 10},${ly - 190} ${fx + 40},${fy - 170} ${fx},${fy}`;
  // Point at t = 0.5 on the loop, for its label.
  const mx = 0.125 * lx + 0.375 * (lx + 10) + 0.375 * (fx + 40) + 0.125 * fx;
  const my = 0.125 * ly + 0.375 * (ly - 190) + 0.375 * (fy - 170) + 0.125 * fy;

  return (
    <svg
      className={s.svg}
      viewBox="-80 -100 560 380"
      role="img"
      aria-label="Pipeline: devices send readings to ingest, readings are stored, rules evaluate them, alerts are raised and a person decides; resolved alerts feed back to tune devices and rules."
    >
      {/* floor shadow */}
      <path d={`M${P(-20, -20)[0]},${P(-20, -20)[1]}L${P(5 * GAP + SIZE + 20, -20).join(",")}L${P(5 * GAP + SIZE + 20, SIZE + 20).join(",")}L${P(-20, SIZE + 20).join(",")}Z`} fill="#eef5f4" stroke="#dbe7e6" />

      {/* fix loop */}
      <path d={loop} fill="none" stroke="#c27a12" strokeWidth={1.4} className={s.flowSlow} />
      <g transform={`translate(${mx} ${my - 18})`}>
        <rect x={-70} y={-12} width={140} height={24} rx={12} fill="#fff8ec" stroke="#f0d9b5" />
        <text x={0} y={4} textAnchor="middle" fontSize={11} fontWeight={600} fill="#8a4b00">
          Fix loop · tune rules &amp; assets
        </text>
      </g>

      {STEPS.map((st, i) => (
        <Box key={st.n} x={i * GAP} y={0} w={SIZE} d={SIZE} h={st.h} top={st.top} left={st.side} right={st.right} stroke="#8aa4a7" />
      ))}

      {/* flow line across the tops */}
      <path d={line} fill="none" stroke="#0a6b63" strokeWidth={1.6} className={s.flow} />

      <g className={s.packet}>
        {[0, 1.1, 2.2].map((b) => (
          <circle key={b} r={3.6} fill="#0a6b63" stroke="#fff" strokeWidth={1}>
            <animateMotion dur="3.3s" begin={`${b}s`} repeatCount="indefinite" path={line} />
          </circle>
        ))}
        <circle r={3.6} fill="#c27a12" stroke="#fff" strokeWidth={1}>
          <animateMotion dur="5s" begin="1.5s" repeatCount="indefinite" path={loop} />
        </circle>
      </g>

      {STEPS.map((st, i) => {
        const [x, y] = centers[i];
        const [tx, ty] = P(i * GAP + SIZE / 2, SIZE + 30, 0);
        return (
          <g key={`l${st.n}`}>
            <circle cx={x} cy={y} r={4} fill="#fff" stroke="#0a6b63" strokeWidth={1.6} />
            <text x={tx} y={ty + 4} textAnchor="middle" fontSize={10} letterSpacing="0.1em" fill="#4f606b" className={s.mono}>
              {st.n}
            </text>
            <text x={tx} y={ty + 18} textAnchor="middle" fontSize={12.5} fontWeight={650} fill="#172b38">
              {st.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
