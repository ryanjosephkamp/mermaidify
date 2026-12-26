"""Words written from single letters: python compose.py bank.pkl out.npz count seed [spliced words.pkl]

Each word takes one writer's letters, set side by side with a hand's slack, some joined, dots and crosses sometimes last.
"""
import json, pickle, re, sys, glob
import numpy as np
from ink import CHARS, ID, prepare
from multiprocessing import Pool
bank_file, out, count, seed = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
HELD = set(json.load(open("data/held.json")))
W = [w for n in (10, 20, 35, 40) for f in ("english", "american") for w in json.load(open(f"words/package/{f}-words-{n}.json"))]
HOT = [w for n in (10, 20) for f in ("english", "american") for w in json.load(open(f"words/package/{f}-words-{n}.json"))]
bad = {x for h in HELD for x in h.lower().split()}
W, HOT = [[w for w in L if w.lower() not in bad and len(w) > 1] for L in (W, HOT)]
BANK = pickle.load(open(bank_file, "rb"))   # writer -> letter -> [strokes, with the baseline at 0 and a small letter 1 tall]
WR = list(BANK)
ALL = {}
for w in WR:
    for c, v in BANK[w].items(): ALL.setdefault(c, []).extend((w, x) for x in v)
def text(r):
    k = r.random()
    if k < .16: n = r.integers(1, 7); return "".join(CHARS[r.integers(1, 53)] if r.random() < .3 else CHARS[r.integers(1, 27)] for _ in range(n))
    if k < .24:
        n = r.integers(1, 5); s = "".join(CHARS[r.integers(53, 63)] for _ in range(n)); q = r.random()
        return "$" + s if q < .1 else s + "%" if q < .2 else s + "." + CHARS[r.integers(53, 63)] if q < .3 else "#" + s if q < .36 else s
    w = (HOT if r.random() < .5 else W)[0:]; w = w[r.integers(len(w))]
    if r.random() < .32: v = HOT[r.integers(len(HOT))]; w = w + " " + v if r.random() < .8 else w + CHARS[-14:][r.choice([4, 7, 6])] + v
    q = r.random(); w = w.capitalize() if q < .3 else w.upper() if q < .42 else w
    q = r.random(); return w + "?" if q < .06 else w + "!" if q < .08 else w + "." if q < .1 else w
def word(r):
    for _ in range(20):
        t = text(r)[:18].strip(); w = WR[r.integers(len(WR))]; B = BANK[w]; S = []; x = 0.; spans = []; loose = r.random() < .3
        size, slack, tight = 1., r.random() * .05, r.normal(.22, .16)
        delay = r.random() < .3; join = r.random() * .5 if r.random() < .5 else 0; late = []
        for i, c in enumerate(t):
            if c == " ": x += r.uniform(.5, 1.3); continue
            v = B.get(c)
            if not v or loose and r.random() < .3:
                v = [q for _, q in (ALL.get(c) or [])]
                if not v: break
            g = v[r.integers(len(v))]; k = 1 + r.normal() * .05; dy = r.normal() * .05
            p = [np.asarray(s, np.float32) * k for s in g]; x0 = min(s[:, 0].min() for s in p); x1 = max(s[:, 0].max() for s in p)
            p = [s + [x - x0, dy] for s in p]; x += max(.08, x1 - x0) + max(-.12, tight + r.normal() * .1)
            if S and join and p and c.isalpha() and t[i - 1].isalpha() and r.random() < join and not late:
                a, b = S[-1][-1], p[0][0]
                if b[0] - a[0] < 1.4: m = (a + b) / 2 + [0, r.normal() * .1]; S[-1] = np.concatenate([S[-1], m[None], p[0]]); p = p[1:]
            if delay and len(p) > 1 and c in "itjxTf": S.append(p[0]); late += p[1:]
            else: S += p
            if late and (i + 1 == len(t) or t[i + 1] == " "): S += late; late = []
        else:
            S += late; a, b = r.normal() * .05, r.normal() * .14; sx = np.exp(r.normal() * .13)
            wob = [(r.normal() * .035, r.uniform(.6, 3), r.random() * 6.28) for _ in range(3)]; O = []
            for s in S:
                X, Y = s[:, 0] * sx, s[:, 1]; X = X - Y * b; Y = Y + X * a + sum(h * np.sin(X * f + q) for h, f, q in wob); X = X + sum(h * np.sin(Y * f * 2 + q) for h, f, q in wob[:2]); O.append(np.stack([X, Y], 1))
            return O, t
def run(job):
    n, sd = job; r = np.random.default_rng(sd); xy, pen, L, T = [], [], [], []
    for _ in range(n):
        S, t = word(r); a, b = prepare(S)
        if len(a) > 640 or not t: continue
        xy.append(a.astype(np.float16)); pen.append(b); L.append(len(a)); T.append(t)
    return np.concatenate(xy), np.concatenate(pen), L, T
if __name__ == "__main__":
    with Pool(5) as p: R = p.map(run, [(count // 50, seed * 1000 + i) for i in range(50)], 1)
    np.savez(out, xy=np.concatenate([r[0] for r in R]), pen=np.concatenate([r[1] for r in R]), off=np.r_[0, np.cumsum([l for r in R for l in r[2]])], text=np.array([t for r in R for t in r[3]]))
    print(sum(len(r[3]) for r in R), R[0][3][:24], "points", np.percentile([l for r in R for l in r[2]], [5, 50, 95]))
