// Isometric industrial site: a plant, pumps, a tank, a meter, an edge gateway
// and an energy yard (two containerised generator sets and a transformer),
// with the platform layers floating above and numbered callouts for the five
// steps.

import s from "./art.module.css";
import { Box, Cylinder, P, pts, type V3 } from "./iso";

const INK = "#3b5866";
const TEAL = "#0a6b63";
const GLOW = "#2fbfa3";

/** Containerised generator set: louvred enclosure, roof cooler, exhaust stack. */
function Genset({ x, y, stack = 50, delay = "0s" }: { x: number; y: number; stack?: number; delay?: string }) {
  const w = 64;
  const d = 26;
  const h = 24;
  const [sx, sy] = P(x + 50, y + 13, h + stack);
  const [lx, ly] = P(x + w, y + 4, h - 4);
  const heat = `M${sx},${sy - 3} c-3,-5 3,-9 0,-14 c-3,-5 3,-9 0,-14`;
  return (
    <g>
      <Box x={x} y={y} w={w} d={d} h={h} top="#f4f8f8" left="#e3ecea" right="#d1e0de" />
      {/* louvres on the long face */}
      {[0, 1, 2, 3, 4].map((i) => (
        <polygon key={i} points={pts([[x + 8 + i * 9, y + d, 6], [x + 13 + i * 9, y + d, 6], [x + 13 + i * 9, y + d, 18], [x + 8 + i * 9, y + d, 18]])} fill="#c9dbd9" stroke="#9fb6b8" strokeWidth={0.5} />
      ))}
      {/* service door on the end face */}
      <polygon points={pts([[x + w, y + 7, 0], [x + w, y + 17, 0], [x + w, y + 17, 18], [x + w, y + 7, 18]])} fill="#bcd3d0" stroke="#8fa9ab" strokeWidth={0.6} />
      {/* roof cooler */}
      <Box x={x + 4} y={y + 3} z={h} w={20} d={20} h={5} top="#e6efee" />
      {[0, 1].map((i) => {
        const [fx, fy] = P(x + 9 + i * 10, y + 13, h + 5);
        return <ellipse key={`f${i}`} cx={fx} cy={fy} rx={3.6} ry={1.9} fill="#d3e2e0" stroke="#8fa9ab" strokeWidth={0.6} />;
      })}
      {/* exhaust stack and heat shimmer */}
      <Cylinder x={x + 50} y={y + 13} z={h} r={4} h={stack} fill="#e9f0f0" side="#c7d6d6" />
      <path d={heat} fill="none" stroke="#9fb9bb" strokeWidth={1.4} strokeLinecap="round" className={s.heat} style={{ animationDelay: delay }} />
      <path d={heat} fill="none" stroke="#b9cfd0" strokeWidth={1.2} strokeLinecap="round" className={`${s.heat} ${s.heat2}`} style={{ animationDelay: delay }} />
      {/* running light */}
      <circle cx={lx} cy={ly} r={2} fill={GLOW} />
      <circle cx={lx} cy={ly} r={6} fill="none" stroke={GLOW} strokeWidth={1.2} className={s.ping} style={{ animationDelay: delay }} />
    </g>
  );
}

/** Step-up transformer with cooling fins and three bushings. */
function Transformer({ x, y }: { x: number; y: number }) {
  const w = 30;
  const d = 26;
  const h = 26;
  return (
    <g>
      <Box x={x} y={y} w={w} d={d} h={h} top="#eef3f4" left="#dde6e8" right="#cdd9dc" />
      <g stroke="#9fb4b8" strokeWidth={1.2}>
        {[0, 1, 2, 3].map((i) => {
          const [ax, ay] = P(x + w, y + 5 + i * 5.5, 3);
          const [bx, by] = P(x + w, y + 5 + i * 5.5, h - 4);
          return <line key={i} x1={ax} y1={ay} x2={bx} y2={by} />;
        })}
        {[0, 1, 2].map((i) => {
          const [ax, ay] = P(x + 4 + i * 4, y + d, 3);
          const [bx, by] = P(x + 4 + i * 4, y + d, h - 4);
          return <line key={`l${i}`} x1={ax} y1={ay} x2={bx} y2={by} />;
        })}
      </g>
      {[0, 1, 2].map((i) => (
        <Cylinder key={`b${i}`} x={x + 8 + i * 7} y={y + 13} z={h} r={2.2} h={9} fill="#f7fbfb" side="#d8e3e4" />
      ))}
    </g>
  );
}

function Tile({ x, y, z, label, glyph, tone = "teal", className }: { x: number; y: number; z: number; label: string; glyph: React.ReactNode; tone?: "teal" | "warm" | "ink"; className?: string }) {
  const top = tone === "warm" ? "#fff3e1" : tone === "ink" ? "#e8eef1" : "#e3f2ef";
  const side = tone === "warm" ? "#f3dcb8" : tone === "ink" ? "#cdd9de" : "#c6e2dc";
  const [cx, cy] = P(x + 28, y + 28, z + 6);
  return (
    <g className={className}>
      <Box x={x} y={y} z={z} w={56} d={56} h={6} top={top} left={side} right={side} stroke="#88a3a6" />
      <g transform={`translate(${cx} ${cy})`}>{glyph}</g>
      <text x={cx} y={cy + 40} textAnchor="middle" fontSize={11} fontWeight={600} fill={INK}>
        {label}
      </text>
    </g>
  );
}

function Callout({ n, x, y, tx, ty, label }: { n: number; x: number; y: number; tx: number; ty: number; label: string }) {
  const w = label.length * 6.2 + 34;
  const right = tx >= x;
  const lx = right ? tx : tx - w;
  return (
    <g>
      <line x1={x} y1={y} x2={tx} y2={ty} stroke={INK} strokeWidth={0.8} strokeDasharray="2 3" />
      <circle cx={x} cy={y} r={2.4} fill={INK} />
      <g transform={`translate(${lx} ${ty - 11})`}>
        <rect width={w} height={22} rx={11} fill="#ffffff" stroke="#cbd8dc" />
        <circle cx={11} cy={11} r={8} fill="#172b38" />
        <text x={11} y={14.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#fff" className={s.mono}>
          {n}
        </text>
        <text x={24} y={15} fontSize={11} fontWeight={600} fill="#172b38">
          {label}
        </text>
      </g>
    </g>
  );
}

export function IsoSite() {
  const ground: V3[] = [
    [0, 0, 0],
    [300, 0, 0],
    [300, 300, 0],
    [0, 300, 0],
  ];
  const grid: React.ReactNode[] = [];
  for (let i = 30; i < 300; i += 30) {
    const [a1, b1] = P(i, 0);
    const [a2, b2] = P(i, 300);
    const [c1, d1] = P(0, i);
    const [c2, d2] = P(300, i);
    grid.push(<line key={`gx${i}`} x1={a1} y1={b1} x2={a2} y2={b2} />, <line key={`gy${i}`} x1={c1} y1={d1} x2={c2} y2={d2} />);
  }

  const [gwx, gwy] = P(140, 170, 44);
  const [rx, ry] = P(-2, 78, 146);
  const [ax, ay] = P(78, -2, 166);
  const [dx, dy] = P(178, -62, 152);
  const link1 = `M${gwx},${gwy} C${gwx - 30},${gwy - 60} ${rx - 10},${ry + 70} ${rx},${ry + 18}`;
  const link2 = `M${rx + 26},${ry} C${rx + 60},${ry - 34} ${ax - 50},${ay - 8} ${ax - 24},${ay}`;
  const link3 = `M${ax + 26},${ay} C${ax + 60},${ay - 6} ${dx - 50},${dy - 26} ${dx - 24},${dy}`;
  const [p1x, p1y] = P(197, 59, 16);
  const [m1x, m1y] = P(77, 165, 32);

  return (
    <svg className={s.svg} viewBox="-290 -190 580 520" role="img" aria-label="Illustration: an industrial site with a plant, pumps, a storage tank, an energy meter, two generator sets and a transformer; sensor data flows to an edge gateway and on to rules, alerts and decisions.">
      <defs>
        <linearGradient id="site-glow" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#dff1ed" />
          <stop offset="1" stopColor="#f4f8f8" stopOpacity="0" />
        </linearGradient>
      </defs>

      <ellipse cx={0} cy={168} rx={300} ry={150} fill="url(#site-glow)" />

      {/* ground slab */}
      <Box x={0} y={0} z={-10} w={300} d={300} h={10} top="#f6faf9" left="#e3ecea" right="#d5e3e1" stroke="#b5c9ca" />
      <g stroke="#e1ebea" strokeWidth={0.8}>{grid}</g>
      <polygon points={pts(ground)} fill="none" stroke="#b5c9ca" strokeWidth={0.8} />
      {/* access road */}
      <polygon points={pts([[0, 128, 0], [300, 128, 0], [300, 146, 0], [0, 146, 0]])} fill="#e7eeee" />
      <line x1={P(0, 137)[0]} y1={P(0, 137)[1]} x2={P(300, 137)[0]} y2={P(300, 137)[1]} stroke="#ffffff" strokeWidth={1.2} strokeDasharray="6 6" />

      {/* plant */}
      <Box x={30} y={30} w={120} d={80} h={50} />
      {[0, 1, 2, 3].map((j) => (
        <polygon key={`wr${j}`} points={pts([[150, 40 + j * 17, 18], [150, 50 + j * 17, 18], [150, 50 + j * 17, 34], [150, 40 + j * 17, 34]])} fill="#b9d7d3" stroke="#8fa9ab" strokeWidth={0.6} />
      ))}
      {[0, 1, 2, 3].map((i) => (
        <polygon key={`wl${i}`} points={pts([[40 + i * 22, 110, 18], [52 + i * 22, 110, 18], [52 + i * 22, 110, 34], [40 + i * 22, 110, 34]])} fill="#b9d7d3" stroke="#8fa9ab" strokeWidth={0.6} />
      ))}
      <polygon points={pts([[128, 110, 0], [142, 110, 0], [142, 110, 22], [128, 110, 22]])} fill="#9fbcbc" stroke="#8fa9ab" strokeWidth={0.6} />
      <Box x={46} y={44} z={50} w={44} d={30} h={12} top="#eef6f5" />
      <Box x={120} y={44} z={50} w={12} h={42} d={12} top="#e6efee" />

      {/* pipes, pumps and tank */}
      <path d={`M${P(150, 59, 8).join(",")}L${P(186, 59, 8).join(",")}`} stroke="#7f9a9d" strokeWidth={3} strokeLinecap="round" />
      <path d={`M${P(150, 94, 8).join(",")}L${P(186, 94, 8).join(",")}`} stroke="#7f9a9d" strokeWidth={3} strokeLinecap="round" />
      <path d={`M${P(210, 59, 8).join(",")}L${P(240, 59, 8).join(",")}L${P(240, 40, 8).join(",")}`} stroke="#7f9a9d" strokeWidth={3} strokeLinecap="round" fill="none" />
      <Box x={186} y={50} w={24} d={18} h={15} top="#dbefeb" />
      <Box x={186} y={85} w={24} d={18} h={15} top="#dbefeb" />
      <Cylinder x={255} y={32} r={20} h={46} />

      {/* meter and edge gateway */}
      <Box x={70} y={160} w={14} d={10} h={32} top="#f4f8f8" />
      <polygon points={pts([[72, 170, 18], [82, 170, 18], [82, 170, 27], [72, 170, 27]])} fill="#172b38" />
      <Box x={130} y={160} w={20} d={20} h={26} top="#d1ebe6" />
      <line x1={P(140, 170, 26)[0]} y1={P(140, 170, 26)[1]} x2={gwx} y2={gwy} stroke={INK} strokeWidth={1.2} />
      <circle cx={gwx} cy={gwy} r={2.6} fill={TEAL} />
      <circle cx={gwx} cy={gwy} r={9} fill="none" stroke={TEAL} strokeWidth={1.2} className={s.ping} />
      <circle cx={gwx} cy={gwy} r={9} fill="none" stroke={TEAL} strokeWidth={1.2} className={`${s.ping} ${s.ping2}`} />

      {/* sensor pings */}
      <circle cx={p1x} cy={p1y} r={2.2} fill={GLOW} />
      <circle cx={p1x} cy={p1y} r={7} fill="none" stroke={GLOW} strokeWidth={1.2} className={s.ping} />
      <circle cx={m1x} cy={m1y} r={2.2} fill={GLOW} />
      <circle cx={m1x} cy={m1y} r={7} fill="none" stroke={GLOW} strokeWidth={1.2} className={`${s.ping} ${s.ping2}`} />

      {/* sensor → gateway dashed links */}
      <path d={`M${p1x},${p1y} Q${(p1x + gwx) / 2 + 30},${(p1y + gwy) / 2} ${gwx},${gwy}`} fill="none" stroke={TEAL} strokeWidth={1} className={s.flowSlow} opacity={0.7} />
      <path d={`M${m1x},${m1y} Q${(m1x + gwx) / 2},${m1y - 30} ${gwx},${gwy}`} fill="none" stroke={TEAL} strokeWidth={1} className={s.flowSlow} opacity={0.7} />

      {/* energy yard (back to front): power cable, two gensets, transformer */}
      <path d={`M${P(260, 171, 3).join(",")}L${P(280, 171, 3).join(",")}L${P(280, 263, 3).join(",")}L${P(262, 263, 3).join(",")}M${P(260, 211, 3).join(",")}L${P(280, 211, 3).join(",")}`} stroke="#7f9a9d" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path d={`M${P(260, 171, 3).join(",")}L${P(280, 171, 3).join(",")}L${P(280, 263, 3).join(",")}L${P(262, 263, 3).join(",")}`} stroke="#c27a12" strokeWidth={1.2} fill="none" className={s.flowSlow} opacity={0.8} />
      <Genset x={196} y={158} stack={54} />
      <Genset x={196} y={198} stack={46} delay="1.2s" />
      <Transformer x={232} y={250} />

      {/* platform layers */}
      <path d={link1} fill="none" stroke={TEAL} strokeWidth={1.3} className={s.flow} />
      <path d={link2} fill="none" stroke={TEAL} strokeWidth={1.3} className={s.flow} />
      <path d={link3} fill="none" stroke="#c27a12" strokeWidth={1.3} className={s.flow} />
      <g className={s.packet}>
        <circle r={3.2} fill={TEAL}>
          <animateMotion dur="2.6s" repeatCount="indefinite" path={link1} />
        </circle>
        <circle r={3.2} fill={TEAL}>
          <animateMotion dur="2.6s" begin="0.9s" repeatCount="indefinite" path={link2} />
        </circle>
        <circle r={3.2} fill="#c27a12">
          <animateMotion dur="2.6s" begin="1.8s" repeatCount="indefinite" path={link3} />
        </circle>
      </g>

      <g className={s.bob}>
        <Tile
          x={-30}
          y={50}
          z={140}
          label="Rules"
          glyph={
            <g stroke={INK} strokeWidth={1.6} strokeLinecap="round" fill="none" transform="scale(1 0.58) rotate(45)">
              <path d="M-12,-6H12M-12,0H4M-12,6H8" />
            </g>
          }
        />
      </g>
      <g className={`${s.bob} ${s.bob2}`}>
        <Tile
          x={50}
          y={-30}
          z={160}
          label="Alerts"
          tone="warm"
          glyph={
            <g>
              <ellipse cx={0} cy={0} rx={11} ry={6.4} fill="#c27a12" />
              <ellipse cx={0} cy={0} rx={17} ry={10} fill="none" stroke="#c27a12" strokeWidth={1.2} className={s.ping} />
            </g>
          }
        />
      </g>
      <g className={`${s.bob} ${s.bob3}`}>
        <Tile
          x={150}
          y={-90}
          z={146}
          label="Decide"
          tone="ink"
          glyph={
            <g stroke="#0a6b63" strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" transform="scale(1 0.58) rotate(45)">
              <path d="M-9,0 L-3,6 L10,-7" />
            </g>
          }
        />
      </g>

      {/* numbered callouts */}
      <Callout n={1} x={p1x} y={p1y - 4} tx={p1x + 40} ty={p1y - 40} label="Sensors" />
      <Callout n={2} x={gwx - 2} y={gwy + 4} tx={gwx - 70} ty={gwy + 50} label="Edge · ingest" />
      <Callout n={3} x={rx - 40} y={ry + 10} tx={rx - 70} ty={ry + 46} label="Rules" />
      <Callout n={4} x={ax + 4} y={ay - 18} tx={ax + 34} ty={ay - 44} label="Alerts" />
      <Callout n={5} x={dx - 14} y={dy + 18} tx={dx - 34} ty={dy + 62} label="Decide" />
    </svg>
  );
}
