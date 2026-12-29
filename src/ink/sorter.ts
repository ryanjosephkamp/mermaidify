/** Which strokes are outlines, which are lines, which are writing, and which are drawings of things. */
import { bbox, dist, pathLength } from "../reader/geometry.ts";
import type { Net } from "./net.ts";
import { evenly, type Ink } from "./prepare.ts";

export const KINDS = ["outline", "line", "writing", "thing"] as const;
export type Kind = (typeof KINDS)[number];
const PTS = 24, OWN = 2 * PTS + 8, PAIR = 12;

/** For each stroke, how likely each kind is. `unit` is how many of the drawing's units 100 pixels of screen are. */
export function sort(net: Net, strokes: Ink, unit = 100): Float32Array[] {
  const n = strokes.length;
  if (!n) return [];
  const own = new Float32Array(n * OWN), pair = new Float32Array(n * n * PAIR), hold = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  const S = strokes.map((s) => {
    const p = evenly(s, PTS), b = bbox(p), g = Math.max(b.w / unit, b.h / unit, 0.02), L = pathLength(s) / unit;
    return { p, g, lg: Math.log(g), L, x: b.cx / unit, y: b.cy / unit, w: b.w / unit, h: b.h / unit, x0: b.x0 / unit, x1: b.x1 / unit, y0: b.y0 / unit, y1: b.y1 / unit, ends: dist(p[0], p[PTS - 1]) / unit };
  });
  S.forEach((s, i) => {
    const o = i * OWN;
    s.p.forEach(([x, y], k) => ((own[o + 2 * k] = (x / unit - s.x) / s.g), (own[o + 2 * k + 1] = (y / unit - s.y) / s.g)));
    own.set([s.lg, Math.log(s.w + 0.02), Math.log(s.h + 0.02), Math.log(s.L + 0.02), s.ends / s.g, s.ends / (s.L + 0.02), s.L / (s.g * 4), s.L < 0.06 ? 1 : 0], o + 2 * PTS);
    S.forEach((t, j) => {
      const dx = t.x - s.x, dy = t.y - s.y, r = Math.hypot(dx, dy), e = 0.06, q = j - i;
      const within = s.x0 > t.x0 - e && s.x1 < t.x1 + e && s.y0 > t.y0 - e && s.y1 < t.y1 + e, around = t.x0 > s.x0 - e && t.x1 < s.x1 + e && t.y0 > s.y0 - e && t.y1 < s.y1 + e;
      const apart = Math.hypot(Math.max(t.x0 - s.x1, s.x0 - t.x1, 0), Math.max(t.y0 - s.y1, s.y0 - t.y1, 0));
      pair.set([hold(dx * 2, 3), hold(dy * 2, 3), Math.min(r * 2, 4), hold(dx / (s.g + t.g), 3), hold(dy / (s.g + t.g), 3), t.lg - s.lg, +within, +around, Math.min(apart * 4, 4), hold(q / 4, 3), Math.abs(q) <= 1 ? 1 : 0, q ? 0 : 1], (i * n + j) * PAIR);
    });
  });
  return net.scoped(() => {
    const [a, wide] = net.dense("a", net.put(own), n);
    net.bend(a, n * wide);
    const [x, d] = net.dense("b", a, n), [p, some] = net.dense("p", net.put(pair), n * n);
    net.bend(p, n * n * some);
    const [q, each] = net.dense("q", p, n * n), w = net.get(q, n * n * each), H = net.heads, turned = new Float32Array(w.length);
    // From a row for each pair to a square for each block's heads.
    for (let k = 0; k < each; k++) for (let i = 0; i < n * n; i++) turned[k * n * n + i] = w[i * each + k];
    const bias = net.put(turned), h = net.encode(x, n, d, (b) => bias + b * H * n * n * 4), [l, m] = net.dense("head", h, n), out = net.get(l, n * m);
    return S.map((_, i) => {
      const row = out.slice(i * m, i * m + m), top = Math.max(...row);
      let s = 0;
      for (let c = 0; c < m; c++) s += row[c] = Math.exp(row[c] - top);
      return row.map((v) => v / s);
    });
  });
}
