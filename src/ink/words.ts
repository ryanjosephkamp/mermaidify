/** A line of handwriting to text. The network gives each short piece of the line its letter, and a search finds the best text. */
import type { Net } from "./net.ts";
import { line, type Ink } from "./prepare.ts";

const RAW = 6, WIN = 5, HOP = 3, WAVES = [4, 9, 20, 45], FEAT = WIN * RAW + 1 + 2 * WAVES.length;

export interface Letters {
  /** How many pieces, and for each the log of how likely nothing (0) and each character (1 and up) is. */
  n: number;
  of: number;
  log: Float32Array;
}

export const letters = (net: Net, strokes: Ink): Letters => lettersOf(net, line(strokes));
export function lettersOf(net: Net, { x, y, pen }: ReturnType<typeof line>): Letters {
  const T = Math.min(x.length, 1500), n = Math.ceil(T / HOP), f = new Float32Array(n * FEAT), p = new Float32Array(T * RAW);
  const hold = (v: number) => Math.max(-6, Math.min(6, v)) / 3;
  for (let i = 0; i < T; i++) {
    const dx = i ? x[i] - x[i - 1] : 0, dy = i ? y[i] - y[i - 1] : 0, o = i * RAW;
    if (pen[i]) (p[o + 2] = hold(dx)), (p[o + 3] = hold(dy));
    else (p[o] = dx / 0.3), (p[o + 1] = dy / 0.3);
    p[o + 4] = y[i] / 2;
    p[o + 5] = pen[i];
  }
  for (let t = 0; t < n; t++) {
    const at = t * HOP, o = t * FEAT;
    for (let c = 0; c < RAW; c++)
      for (let w = 0; w < WIN; w++) {
        const i = at - 1 + w;
        if (i >= 0 && i < T) f[o + c * WIN + w] = p[i * RAW + c];
      }
    f[o + 30] = y[at] / 2;
    WAVES.forEach((l, k) => {
      const a = (x[at] * 6.2831853) / l;
      f[o + 31 + 2 * k] = Math.sin(a);
      f[o + 32 + 2 * k] = Math.cos(a);
    });
  }
  return net.scoped(() => {
    const [h, d] = net.dense("enc.inp", net.put(f), n), [l, of] = net.dense("head", net.encode(h, n, d), n), log = net.get(l, n * of);
    for (let t = 0; t < n; t++) {
      const row = log.subarray(t * of, t * of + of), top = Math.max(...row);
      let s = 0;
      for (const v of row) s += Math.exp(v - top);
      const k = top + Math.log(s);
      for (let c = 0; c < of; c++) row[c] -= k;
    }
    return { n, of, log };
  });
}

/** The likeliest letter of each piece, joined: what the network says before any word list is asked. */
export function plainly(l: Letters, chars: string): string {
  let out = "", was = 0;
  for (let t = 0; t < l.n; t++) {
    let c = 0;
    for (let k = 1; k < l.of; k++) if (l.log[t * l.of + k] > l.log[t * l.of + c]) c = k;
    if (c && c !== was) out += chars[c - 1];
    was = c;
  }
  return out.trim();
}
