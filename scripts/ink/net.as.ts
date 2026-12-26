// The arithmetic of the ink networks, in 32-bit SIMD. Built by scripts/ink/build.sh into net.wasm.
//
// Weights are rows of 32-bit numbers; a sequence is n rows of d. One call runs one block of an encoder: a depthwise
// convolution, attention, and two dense layers, each with a norm before it and what came in added after.
let top: usize = 1 << 12;
/** Room for some bytes, 16 apart, growing the memory when it runs out. */
export function room(bytes: i32): usize {
  const p = top;
  top += (usize(bytes) + 15) & ~15;
  const need = i32((top + 65535) >> 16), have = memory.size();
  if (need > have) memory.grow(need - have);
  return p;
}
export function mark(): usize { return top; }
export function release(to: usize): void { top = to; }

@inline function sum4(a: v128): f32 {
  return f32x4.extract_lane(a, 0) + f32x4.extract_lane(a, 1) + f32x4.extract_lane(a, 2) + f32x4.extract_lane(a, 3);
}
function dot(a: usize, b: usize, n: i32): f32 {
  let s = f32x4.splat(0), i = 0;
  for (; i + 4 <= n; i += 4) s = f32x4.add(s, f32x4.mul(v128.load(a + (<usize>i << 2)), v128.load(b + (<usize>i << 2))));
  let r = sum4(s);
  for (; i < n; i++) r += load<f32>(a + (<usize>i << 2)) * load<f32>(b + (<usize>i << 2));
  return r;
}
/** y = x W + b for n rows: W has a row of `inp` weights for each of `out` results. */
export function linear(w: usize, b: usize, x: usize, y: usize, n: i32, inp: i32, out: i32): void {
  const row = <usize>inp << 2, c4 = inp & ~3;
  for (let t = 0; t < n; t++) {
    const xt = x + <usize>t * row, yt = y + ((<usize>t * out) << 2);
    let r = 0;
    for (; r + 4 <= out; r += 4) {
      const p0 = w + <usize>r * row, p1 = p0 + row, p2 = p1 + row, p3 = p2 + row;
      let a = f32x4.splat(0), c = f32x4.splat(0), d = f32x4.splat(0), e = f32x4.splat(0), j = 0;
      for (; j < c4; j += 4) {
        const o = <usize>j << 2, v = v128.load(xt + o);
        a = f32x4.add(a, f32x4.mul(v128.load(p0 + o), v));
        c = f32x4.add(c, f32x4.mul(v128.load(p1 + o), v));
        d = f32x4.add(d, f32x4.mul(v128.load(p2 + o), v));
        e = f32x4.add(e, f32x4.mul(v128.load(p3 + o), v));
      }
      const t0 = v128.shuffle<f32>(a, c, 0, 4, 1, 5), t1 = v128.shuffle<f32>(a, c, 2, 6, 3, 7), t2 = v128.shuffle<f32>(d, e, 0, 4, 1, 5), t3 = v128.shuffle<f32>(d, e, 2, 6, 3, 7);
      let s = f32x4.add(f32x4.add(v128.shuffle<f32>(t0, t2, 0, 1, 4, 5), v128.shuffle<f32>(t0, t2, 2, 3, 6, 7)), f32x4.add(v128.shuffle<f32>(t1, t3, 0, 1, 4, 5), v128.shuffle<f32>(t1, t3, 2, 3, 6, 7)));
      for (; j < inp; j++) {
        const o = <usize>j << 2;
        s = f32x4.add(s, f32x4.mul(f32x4.splat(load<f32>(xt + o)), f32x4(load<f32>(p0 + o), load<f32>(p1 + o), load<f32>(p2 + o), load<f32>(p3 + o))));
      }
      v128.store(yt + (<usize>r << 2), f32x4.add(s, v128.load(b + (<usize>r << 2))));
    }
    for (; r < out; r++) store<f32>(yt + (<usize>r << 2), dot(w + <usize>r * row, xt, inp) + load<f32>(b + (<usize>r << 2)));
  }
}
/** x · max(0, min(6, x + 3)) / 6, in place. */
export function bend(x: usize, n: i32): void {
  const zero = f32x4.splat(0), six = f32x4.splat(6), three = f32x4.splat(3), k = f32x4.splat(1 / <f32>6);
  let i = 0;
  for (; i + 4 <= n; i += 4) {
    const p = x + (<usize>i << 2), v = v128.load(p);
    v128.store(p, f32x4.mul(f32x4.mul(v, f32x4.min(six, f32x4.max(zero, f32x4.add(v, three)))), k));
  }
  for (; i < n; i++) {
    const p = x + (<usize>i << 2), v = load<f32>(p);
    store<f32>(p, v * min<f32>(6, max<f32>(0, v + 3)) * (1 / <f32>6));
  }
}
/** Each row over its root mean square, times the gains. */
export function norm(g: usize, x: usize, y: usize, n: i32, d: i32): void {
  for (let t = 0; t < n; t++) {
    const p = x + ((<usize>t * d) << 2), q = y + ((<usize>t * d) << 2);
    const k: f32 = 1 / sqrt<f32>(dot(p, p, d) / <f32>d + 1e-6), kk = f32x4.splat(k);
    let i = 0;
    for (; i + 4 <= d; i += 4) { const o = <usize>i << 2; v128.store(q + o, f32x4.mul(f32x4.mul(v128.load(p + o), v128.load(g + o)), kk)); }
    for (; i < d; i++) { const o = <usize>i << 2; store<f32>(q + o, load<f32>(p + o) * load<f32>(g + o) * k); }
  }
}
function add(x: usize, y: usize, n: i32): void {
  let i = 0;
  for (; i + 4 <= n; i += 4) { const o = <usize>i << 2; v128.store(x + o, f32x4.add(v128.load(x + o), v128.load(y + o))); }
  for (; i < n; i++) { const o = <usize>i << 2; store<f32>(x + o, load<f32>(x + o) + load<f32>(y + o)); }
}
/** Each channel with its neighbors in time, k of them; w holds k weights for each of the d channels, time first. */
function conv(w: usize, b: usize, x: usize, y: usize, n: i32, d: i32, k: i32): void {
  const h = k >> 1;
  for (let t = 0; t < n; t++) {
    const q = y + ((<usize>t * d) << 2);
    for (let i = 0; i < d; i += 4) {
      const o = <usize>i << 2;
      let s = v128.load(b + o);
      for (let j = max(0, h - t); j < k && t + j - h < n; j++) s = f32x4.add(s, f32x4.mul(v128.load(w + ((<usize>j * d) << 2) + o), v128.load(x + ((<usize>(t + j - h) * d) << 2) + o)));
      v128.store(q + o, s);
    }
  }
}
@inline function exp4(v: v128): v128 {
  const x = f32x4.min(f32x4.splat(80), f32x4.max(f32x4.splat(-80), v)), n = f32x4.nearest(f32x4.mul(x, f32x4.splat(1.44269504)));
  let r = f32x4.sub(x, f32x4.mul(n, f32x4.splat(0.693359375)));
  r = f32x4.add(r, f32x4.mul(n, f32x4.splat(2.1219444e-4)));
  let p = f32x4.splat(1.3981999e-3);
  p = f32x4.add(f32x4.mul(p, r), f32x4.splat(8.3345205e-3));
  p = f32x4.add(f32x4.mul(p, r), f32x4.splat(4.1666545e-2));
  p = f32x4.add(f32x4.mul(p, r), f32x4.splat(1.6666579e-1));
  p = f32x4.add(f32x4.mul(p, r), f32x4.splat(0.5));
  p = f32x4.add(f32x4.mul(p, r), f32x4.splat(1));
  p = f32x4.add(f32x4.mul(p, r), f32x4.splat(1));
  return f32x4.mul(p, i32x4.shl(i32x4.add(i32x4.trunc_sat_f32x4_s(n), i32x4.splat(127)), 23));
}
/** m holds n rows of queries, keys, and values, each d wide in `heads` parts; bias, if any, is heads × n × n, added before the softmax. */
function attend(m: usize, bias: usize, y: usize, s: usize, n: i32, d: i32, heads: i32): void {
  const c = d / heads, k: f32 = 1 / sqrt<f32>(<f32>c), stride = (<usize>d * 3) << 2;
  memory.fill(y, 0, (<usize>n * d) << 2);
  memory.fill(s + ((<usize>n) << 2), 0, 16);
  for (let h = 0; h < heads; h++) {
    const q0 = m + ((<usize>h * c) << 2), k0 = q0 + (<usize>d << 2), v0 = k0 + (<usize>d << 2);
    for (let i = 0; i < n; i++) {
      const q = q0 + <usize>i * stride, row = bias + (((<usize>h * n + i) * n) << 2);
      let most: f32 = -1e30;
      for (let j = 0; j < n; j++) {
        let a = dot(q, k0 + <usize>j * stride, c) * k;
        if (bias) a += load<f32>(row + (<usize>j << 2));
        store<f32>(s + (<usize>j << 2), a);
        if (a > most) most = a;
      }
      const mm = f32x4.splat(most);
      let total: f32 = 0;
      for (let j = 0; j < n; j += 4) { const p = s + (<usize>j << 2); v128.store(p, exp4(f32x4.sub(v128.load(p), mm))); }
      for (let j = 0; j < n; j++) total += load<f32>(s + (<usize>j << 2));
      const out = y + ((<usize>i * d + h * c) << 2), inv: f32 = 1 / total;
      for (let j = 0; j < n; j++) {
        const a: f32 = load<f32>(s + (<usize>j << 2)) * inv;
        if (a < 1e-7) continue;
        const v = v0 + <usize>j * stride, aa = f32x4.splat(a);
        for (let e = 0; e < c; e += 4) { const o = <usize>e << 2; v128.store(out + o, f32x4.add(v128.load(out + o), f32x4.mul(v128.load(v + o), aa))); }
      }
    }
  }
}
/** One block, in place. `p` lists where its weights are; `ff` is how many times wider the middle of its dense part is. */
export function block(p: usize, x: usize, bias: usize, n: i32, d: i32, heads: i32, k: i32, ff: i32): void {
  const was = top, nd = n * d, a = room(nd * 4), b = room(nd * 4 * max(3, ff)), s = room((n + 8) * 4);
  norm(load<u32>(p), x, a, n, d);
  conv(load<u32>(p + 4), load<u32>(p + 8), a, b, n, d, k);
  bend(b, nd);
  linear(load<u32>(p + 12), load<u32>(p + 16), b, a, n, d, d);
  add(x, a, nd);
  norm(load<u32>(p + 20), x, a, n, d);
  linear(load<u32>(p + 24), load<u32>(p + 28), a, b, n, d, 3 * d);
  attend(b, bias, a, s, n, d, heads);
  linear(load<u32>(p + 32), load<u32>(p + 36), a, b, n, d, d);
  add(x, b, nd);
  norm(load<u32>(p + 40), x, a, n, d);
  linear(load<u32>(p + 44), load<u32>(p + 48), a, b, n, d, ff * d);
  bend(b, nd * ff);
  linear(load<u32>(p + 52), load<u32>(p + 56), b, a, n, ff * d, d);
  add(x, a, nd);
  top = was;
}
