// Isometric helpers shared by the welcome-page art.
// World units project to screen with a 30° isometric projection:
// +x runs down-right, +y runs down-left, +z runs up.

export const COS = Math.cos(Math.PI / 6);

export type V3 = [number, number, number];

/**
 * Round to 2 decimals. Every trig-derived number that ends up in an SVG
 * attribute goes through this so the server and browser render identical
 * strings (unrounded floats can differ in the last digit → hydration error).
 */
export const r2 = (n: number) => Math.round(n * 100) / 100;

export function P(x: number, y: number, z = 0): [number, number] {
  return [r2((x - y) * COS), r2((x + y) * 0.5 - z)];
}

export function pts(list: V3[]): string {
  return list
    .map(([x, y, z]) => {
      const [a, b] = P(x, y, z);
      return `${a.toFixed(1)},${b.toFixed(1)}`;
    })
    .join(" ");
}

export function pathOf(list: V3[], close = false): string {
  return (
    list
      .map(([x, y, z], i) => {
        const [a, b] = P(x, y, z);
        return `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`;
      })
      .join("") + (close ? "Z" : "")
  );
}

export interface BoxProps {
  x: number;
  y: number;
  z?: number;
  w: number;
  d: number;
  h: number;
  top?: string;
  left?: string;
  right?: string;
  stroke?: string;
  strokeWidth?: number;
  className?: string;
}

/** A shaded isometric box: top, +y face (lower left), +x face (lower right). */
export function Box({ x, y, z = 0, w, d, h, top = "#ffffff", left = "#e8f0ef", right = "#d3e2e0", stroke = "#8fa9ab", strokeWidth = 0.8, className }: BoxProps) {
  const t = z + h;
  return (
    <g className={className} stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round">
      <polygon points={pts([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, t], [x, y + d, t]])} fill={left} />
      <polygon points={pts([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, t], [x + w, y, t]])} fill={right} />
      <polygon points={pts([[x, y, t], [x + w, y, t], [x + w, y + d, t], [x, y + d, t]])} fill={top} />
    </g>
  );
}

/** Upright cylinder centred on a ground point. */
export function Cylinder({ x, y, z = 0, r, h, fill = "#eef5f4", side = "#d6e4e2", stroke = "#8fa9ab" }: { x: number; y: number; z?: number; r: number; h: number; fill?: string; side?: string; stroke?: string }) {
  const [cx, cy] = P(x, y, z);
  const rx = r2(r * COS * 1.15);
  const ry = r2(rx / 2);
  return (
    <g stroke={stroke} strokeWidth={0.8}>
      <path d={`M${cx - rx},${cy}L${cx - rx},${cy - h}A${rx} ${ry} 0 0 0 ${cx + rx},${cy - h}L${cx + rx},${cy}A${rx} ${ry} 0 0 1 ${cx - rx},${cy}Z`} fill={side} />
      <ellipse cx={cx} cy={cy - h} rx={rx} ry={ry} fill={fill} />
    </g>
  );
}
