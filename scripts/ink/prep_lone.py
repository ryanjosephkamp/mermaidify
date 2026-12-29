"""Pages with little on them, for the sorter: things, words, and shapes that stand alone, at every size a hand draws.

  python prep_lone.py out.npz count seed [split]
"""
import numpy as np, sys
import prep_sort as P
XY, PEN, OFF, LAB, NAMES = P.XY, P.PEN, P.OFF, P.Z["lab"], [str(n) for n in P.Z["names"]]
PLAIN = {NAMES.index(n) for n in ("square", "triangle", "circle", "hexagon", "octagon", "line", "squiggle", "zigzag") if n in NAMES}
NT = len(OFF) - 1
def thing(r):
    while True:
        i = int(r.integers(NT)); i = i - i % 20 + (19 if P.split != "train" else int(r.integers(19))); i = min(i, NT - 1)
        if int(LAB[i]) not in PLAIN: break
    a, p = XY[OFF[i]:OFF[i + 1]].astype(np.float32), PEN[OFF[i]:OFF[i + 1]]; b = np.where(p)[0].tolist() + [len(a)]
    a = a - (a.max(0) + a.min(0)) / 2; a /= max(1, np.ptp(a, axis=0).max()); return [a[b[j]:b[j + 1]] for j in range(len(b) - 1)]
def outline(r):
    """The outline somebody drew around one of a chart's shapes, middled and one wide."""
    while True:
        S, lab, nodes, _ = P.D[r.integers(len(P.D))]; q = nodes[r.integers(len(nodes))]
        x0, y0, x1, y1 = q["x"] - q["w"] / 2 - 20, q["y"] - q["h"] / 2 - 20, q["x"] + q["w"] / 2 + 20, q["y"] + q["h"] / 2 + 20
        T = [np.asarray(s, np.float32) for s, l in zip(S, lab) if l == 0 and min(p[0] for p in s) > x0 and max(p[0] for p in s) < x1 and min(p[1] for p in s) > y0 and max(p[1] for p in s) < y1]
        if not T: continue
        a = np.concatenate(T); lo, hi = a.min(0), a.max(0); z = hi - lo
        if z.min() < 20: continue
        return [(t - (lo + hi) / 2) / z.max() for t in T], z / z.max()
def size(r, lo, hi): return float(np.exp(r.uniform(np.log(lo), np.log(hi))))
def word(r, h):
    s, z = P.ink(int(r.integers(len(P.QO) - 1))); k = h / max(z[1], 1); return [q * k for q in s], z * k
def arrow(r, a, b):
    """A line from one place to another, bowed and wavering a little, with its head in the same stroke, apart, or none."""
    d = b - a; L = float(np.hypot(*d)); u = d / max(L, 1); v = np.array([-u[1], u[0]]); t = np.linspace(0, 1, max(8, int(L / 6)))[:, None]
    bow = r.normal() * .08 * L; w = np.cumsum(r.normal(size=(len(t), 1)) * .5, axis=0); w -= w * 0 + t * w[-1]
    q = a + d * t + v * (4 * t * (1 - t) * bow + w); h = r.uniform(9, 22); A = lambda s: q[-1] - u * h + v * h * .6 * s
    p = r.random()
    if p < .4: return [np.concatenate([q, np.linspace(q[-1], A(1), 4), np.linspace(A(1), q[-1], 4), np.linspace(q[-1], A(-1), 4)])]
    if p < .85: return [q, np.concatenate([np.linspace(A(1), q[-1], 5), np.linspace(q[-1], A(-1), 5)])]
    return [q]
def item(r, one):
    """One thing on the page: its strokes with their kinds, about (0, 0), and its half width and height."""
    p = r.random(); T = []
    if p < (.72 if one else .5):
        z = size(r, 55, 420 if one else 230); s = thing(r); T = [(q * z, 3) for q in s]
        if r.random() < .22:   # its name under it
            w, wz = word(r, r.uniform(13, 34)); a = np.concatenate([q for q, _ in T]); at = np.array([r.normal() * 8, a[:, 1].max() + r.uniform(8, 26) + wz[1] / 2]); T += [(q + at, 2) for q in w]
    elif p < (.86 if one else .84):
        s, z = outline(r); k = size(r, 70, 460 if one else 260); T = [(q * k, 0) for q in s]; box = z * k; c = r.random()
        if c < .3:
            w, wz = word(r, min(r.uniform(12, 40), box[1] * .5)); f = min(1, .8 * box[0] / max(wz[0], 1)); T += [(q * f, 2) for q in w]
        elif c < .55: m = box.min() * r.uniform(.4, .75); T += [(q * m, 3) for q in thing(r)]
    else:
        w, wz = word(r, size(r, 14, 90 if one else 50)); T = [(q, 2) for q in w]
    a = np.concatenate([q for q, _ in T]); lo, hi = a.min(0), a.max(0); return [(q - (lo + hi) / 2, l) for q, l in T], (hi - lo) / 2
def page(r):
    n = 1 if r.random() < .5 else int(r.integers(2, 6)); items = [item(r, n == 1) for _ in range(n)]; T = []; at = []
    if n == 1: at = [np.zeros(2)]
    else:
        cols = int(r.integers(1, 4)); step = np.array([max(i[1][0] for i in items) * 2, max(i[1][1] for i in items) * 2]) + r.uniform(30, 130, 2)
        at = [np.array([k % cols, k // cols]) * step + r.normal(size=2) * 9 for k in range(n)]
    own = [[(q + a, l) for q, l in i[0]] for i, a in zip(items, at)]; lines = []
    if n > 1 and r.random() < .72:
        for k in range(1, n):
            if r.random() < .15: continue
            a, b = at[k - 1], at[k]; d = b - a; L = np.hypot(*d) + 1e-6; e = d / L; g = r.uniform(4, 16)
            out = lambda h: min(h[0] / max(abs(e[0]), 1e-3), h[1] / max(abs(e[1]), 1e-3)) + g
            p, q = a + e * out(items[k - 1][1]), b - e * out(items[k][1])
            if (q - p) @ e < 26: continue
            lines.append([(s, 1) for s in arrow(r, p, q)])
    if r.random() < .5: seq = [o for o in own] + lines
    else: seq = [x for k in range(n) for x in ([own[k]] + ([lines[k]] if k < len(lines) else []))]
    T = [t for s in seq for t in s]
    return ([t[0] for t in T], [t[1] for t in T]) if 1 <= len(T) <= 110 else None
if __name__ == "__main__":
    n = P.count; r = np.random.default_rng(P.seed + 7000); A, L, Y, K = [], [], [], []
    while len(K) < n:
        o = page(r)
        if not o: continue
        a, l = P.pack(o[0]); A.append(a); L.append(l); Y += o[1]; K.append(len(a))
    np.savez(P.out, p=np.concatenate(A), len=np.concatenate(L), y=np.array(Y, np.int8), off=np.r_[0, np.cumsum(K)]); print(len(K), np.bincount(Y))
