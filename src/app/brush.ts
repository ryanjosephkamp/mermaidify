/**
 * Ink with a nib: each stroke as the outline of a line that starts and ends a little finer, runs a little thinner where
 * the hand went fast, and stays round at every corner. Kept as a path for each stroke, so a drawing is laid out once.
 */
import { dist, type Point } from "../reader/geometry.ts";

/** How wide the nib is, in drawing units at 100%. */
export const NIB = 3.3;

/** The stroke's middle line, rounded through the middles of its segments, with how wide the nib is at each point. */
function centerline(p: readonly Point[]): { x: number[]; y: number[]; w: number[] } {
  const x: number[] = [], y: number[] = [], pace: number[] = [];
  const put = (a: number, b: number, v: number) => (x.push(a), y.push(b), pace.push(v));
  put(p[0][0], p[0][1], 0);
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]], v = dist(a, b) + dist(b, c);
    // A sharp corner keeps its point; a gentle bend is rounded through the middles of the lines that meet there.
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]), sharp = dot < 0.2 * dist(a, b) * dist(b, c);
    if (sharp) put(b[0], b[1], v);
    else {
      const m0: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m1: Point = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
      if (v > 6) put(0.5625 * m0[0] + 0.375 * b[0] + 0.0625 * m1[0], 0.5625 * m0[1] + 0.375 * b[1] + 0.0625 * m1[1], v);
      put(0.25 * m0[0] + 0.5 * b[0] + 0.25 * m1[0], 0.25 * m0[1] + 0.5 * b[1] + 0.25 * m1[1], v);
      if (v > 6) put(0.0625 * m0[0] + 0.375 * b[0] + 0.5625 * m1[0], 0.0625 * m0[1] + 0.375 * b[1] + 0.5625 * m1[1], v);
    }
  }
  const last = p[p.length - 1];
  put(last[0], last[1], 0);
  const n = x.length, w = new Array<number>(n), from = new Array<number>(n);
  let run = 0;
  for (let i = 0; i < n; i++) from[i] = run += i ? Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]) : 0;
  let v = 0;
  for (let i = 0; i < n; i++) {
    v += (pace[i] - v) * 0.25;
    const ends = Math.min(1, 0.62 + from[i] / 13) * Math.min(1, 0.5 + (run - from[i]) / 15);
    w[i] = ends * (1.08 - 0.3 * Math.min(1, v / 46));
  }
  return { x, y, w };
}

/** A stroke's outline, filled to draw it. `width` is the nib's, in the units of its points. */
export function inked(p: readonly Point[], width = NIB): Path2D {
  const path = new Path2D(), r0 = width / 2;
  if (!p.length) return path;
  const c = p.length > 1 ? centerline(p) : null;
  if (!c || (c.x.length === 2 && Math.hypot(c.x[1] - c.x[0], c.y[1] - c.y[0]) < 0.5)) {
    path.arc(p[0][0], p[0][1], r0 * 1.15, 0, 7);
    return path;
  }
  const { x, y, w } = c, n = x.length;
  // Every piece runs the same way round, so where the stroke crosses itself the ink stays whole.
  const dot = (i: number) => {
    path.moveTo(x[i] + r0 * w[i], y[i]);
    path.arc(x[i], y[i], r0 * w[i], 0, 2 * Math.PI);
  };
  dot(0);
  let px = 0, py = 0;
  for (let i = 1; i < n; i++) {
    const dx = x[i] - x[i - 1], dy = y[i] - y[i - 1], l = Math.hypot(dx, dy);
    if (l < 1e-4) continue;
    const ux = dx / l, uy = dy / l, a = r0 * w[i - 1], b = r0 * w[i];
    if (i > 1 && ux * px + uy * py < 0.995) dot(i - 1);
    path.moveTo(x[i - 1] + uy * a, y[i - 1] - ux * a);
    path.lineTo(x[i] + uy * b, y[i] - ux * b);
    path.lineTo(x[i] - uy * b, y[i] + ux * b);
    path.lineTo(x[i - 1] - uy * a, y[i - 1] + ux * a);
    path.closePath();
    px = ux;
    py = uy;
  }
  dot(n - 1);
  return path;
}

/** The same stroke as SVG path text, for a picture of it. */
export function svgLine(p: readonly Point[], at: (q: Point) => Point = (q) => q, digits = 1): string {
  const f = (v: number) => String(+v.toFixed(digits)), q = p.map(at);
  if (q.length === 1) return `M${f(q[0][0])} ${f(q[0][1])}h.01`;
  let d = `M${f(q[0][0])} ${f(q[0][1])}`;
  for (let i = 1; i < q.length - 1; i++) d += `Q${f(q[i][0])} ${f(q[i][1])} ${f((q[i][0] + q[i + 1][0]) / 2)} ${f((q[i][1] + q[i + 1][1]) / 2)}`;
  return d + `L${f(q[q.length - 1][0])} ${f(q[q.length - 1][1])}`;
}
