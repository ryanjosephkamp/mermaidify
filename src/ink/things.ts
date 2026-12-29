/** A drawing of a thing, such as a truck or a cloud, to its name. Trained on Google's Quick, Draw! drawings. */
import type { Point } from "../reader/geometry.ts";
import type { Net } from "./net.ts";

export interface Guess {
  name: string;
  /** How sure, from 0 to 1. */
  p: number;
}
const FEAT = 30, WAVES = [3.14159265, 6.2831853, 12.5663706, 25.1327412, 50.2654825, 100.530965];

/** Drops the points a line through its neighbors would not miss by more than `e` (Ramer, Douglas, and Peucker). */
function thin(p: Point[], e: number): Point[] {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length), stack: [number, number][] = [[0, p.length - 1]];
  keep[0] = keep[p.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop()!, [x0, y0] = p[a], dx = p[b][0] - x0, dy = p[b][1] - y0, L = Math.hypot(dx, dy);
    let far = e, at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = L ? Math.abs((p[i][0] - x0) * dy - (p[i][1] - y0) * dx) / L : Math.hypot(p[i][0] - x0, p[i][1] - y0);
      if (d > far) [far, at] = [d, i];
    }
    if (at >= 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}
/** The strokes as Quick, Draw! keeps them: 255 across the longer side, thinned; then the longer side made 1, middled on 0. */
export function simplify(strokes: readonly (readonly Point[])[]): Point[][] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s) (x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (x1 = Math.max(x1, x)), (y1 = Math.max(y1, y));
  const k = 255 / Math.max(x1 - x0, y1 - y0, 1e-6), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return strokes.map((s) => thin(s.map(([x, y]): Point => [(x - cx) * k, (y - cy) * k]), 2).map(([x, y]): Point => [x / 255, y / 255]));
}

export function nameThing(net: Net, strokes: readonly (readonly Point[])[], most = 6): Guess[] {
  const S = simplify(strokes.filter((s) => s.length)), n = Math.min(320, S.reduce((a, s) => a + s.length, 0));
  if (n < 2) return [];
  const x = new Float32Array(n * FEAT);
  let i = 0, px = 0, py = 0;
  for (const s of S)
    for (let j = 0; j < s.length && i < n; j++, i++) {
      const [cx, cy] = s[j], o = i * FEAT;
      x[o] = cx * 2;
      x[o + 1] = cy * 2;
      if (i) (x[o + 2] = (cx - px) * 4), (x[o + 3] = (cy - py) * 4);
      x[o + 4] = j === 0 ? 1 : 0;
      x[o + 5] = j === s.length - 1 ? 1 : 0;
      WAVES.forEach((f, w) => {
        x[o + 6 + w * 4] = Math.sin(cx * f);
        x[o + 7 + w * 4] = Math.sin(cy * f);
        x[o + 8 + w * 4] = Math.cos(cx * f);
        x[o + 9 + w * 4] = Math.cos(cy * f);
      });
      [px, py] = [cx, cy];
    }
  return net.scoped(() => {
    const [h0, d] = net.dense("enc.inp", net.put(x), n), h = net.encode(h0, n, d), [a] = net.dense("att", h, n);
    const at = net.get(a, n), H = net.get(h, n * d), both = new Float32Array(2 * d), top = Math.max(...at);
    let sum = 0;
    for (let t = 0; t < n; t++) sum += at[t] = Math.exp(at[t] - top);
    for (let t = 0; t < n; t++)
      for (let c = 0; c < d; c++) {
        both[c] += (H[t * d + c] * at[t]) / sum;
        both[d + c] += H[t * d + c] / n;
      }
    const [l, m] = net.dense("head", net.put(both), 1), out = net.get(l, m), best = Math.max(...out);
    let total = 0;
    for (let c = 0; c < m; c++) total += out[c] = Math.exp(out[c] - best);
    return [...out.keys()].sort((p, q) => out[q] - out[p]).slice(0, most).map((c) => ({ name: net.names[c], p: out[c] / total }));
  });
}
