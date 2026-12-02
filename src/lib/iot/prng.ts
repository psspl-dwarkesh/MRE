// Deterministic pseudo-random helpers so history is stable across renders.

/** FNV-1a 32-bit string hash. */
export function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mix two integers into a well-distributed 32-bit value. */
export function mix(a: number, b: number): number {
  let h = (a ^ Math.imul(b, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Uniform [0,1) from a seed. */
export function unit(seed: number): number {
  return mix(seed, 0x27d4eb2d) / 4294967296;
}

/** Approximately normal(0,1) from a seed (sum of uniforms). */
export function gauss(seed: number): number {
  return unit(seed) + unit(seed + 1) + unit(seed + 2) + unit(seed + 3) - 2;
}

/** Stateful generator (mulberry32) for live simulation. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
