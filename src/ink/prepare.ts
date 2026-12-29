/** Strokes made ready for the networks, exactly as scripts/ink/ink.py makes them for training. */
import { dist, pathLength } from "../reader/geometry.ts";
import type { Point } from "../reader/geometry.ts";

export type Ink = readonly (readonly Point[])[];

/** n points spaced evenly along a stroke. */
export function evenly(p: readonly Point[], n: number): Point[] {
  const L = pathLength(p), out: Point[] = [];
  if (p.length < 2 || !(L > 0)) return Array.from({ length: n }, (): Point => [p[0][0], p[0][1]]);
  let i = 1, before = 0, step = dist(p[0], p[1]);
  for (let k = 0; k < n; k++) {
    const at = (L * k) / (n - 1);
    while (i < p.length - 1 && before + step < at) (before += step), (step = dist(p[i], p[++i]));
    const t = step > 0 ? Math.min(1, (at - before) / step) : 0;
    out.push([p[i - 1][0] + t * (p[i][0] - p[i - 1][0]), p[i - 1][1] + t * (p[i][1] - p[i - 1][1])]);
  }
  return out;
}

const STEP = 0.3;

/** A line of writing: middled and sized by the spread of its height, with points an even step apart. */
export function line(strokes: Ink): { x: Float32Array; y: Float32Array; pen: Uint8Array } {
  let w = 0, m = 0, x0 = Infinity, x1 = -Infinity;
  const pieces: [number, number][] = [];
  for (const s of strokes) {
    for (const [x] of s) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x));
    for (let i = 1; i < s.length; i++) {
      const d = dist(s[i - 1], s[i]) + 1e-6, y = (s[i][1] + s[i - 1][1]) / 2;
      pieces.push([y, d]);
      w += d;
      m += y * d;
    }
  }
  let v = 1;
  if (pieces.length) {
    m /= w;
    v = Math.max(Math.sqrt(pieces.reduce((a, [y, d]) => a + (y - m) ** 2 * d, 0) / w), 0.02 * (x1 - x0), 1e-3);
  } else {
    const all = strokes.flat();
    m = all.reduce((a, q) => a + q[1], 0) / all.length;
  }
  const xs: number[] = [], ys: number[] = [], pen: number[] = [];
  for (const s of strokes) {
    const p = s.map(([x, y]): Point => [(x - x0) / v, (y - m) / v]), L = pathLength(p);
    const e = p.length === 1 || L < STEP * 0.5 ? p.slice(0, 1) : evenly(p, Math.max(2, Math.round(L / STEP) + 1));
    e.forEach(([x, y], i) => (xs.push(x), ys.push(y), pen.push(i ? 0 : 1)));
  }
  return { x: Float32Array.from(xs), y: Float32Array.from(ys), pen: Uint8Array.from(pen) };
}
