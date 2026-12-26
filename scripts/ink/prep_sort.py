"""Whole drawings for the network that sorts strokes: outline 0, line 1, writing 2, thing 3.

  python prep_sort.py out.npz count seed

Real Didi drawings with their names, as drawn; some with a Quick, Draw! drawing put where a name was, or in place of a
whole shape, so a thing stands inside a shape or alone at a line's end; and some with writing dropped.
"""
import json, glob, sys
import numpy as np
from multiprocessing import Pool
out, count, seed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); split = sys.argv[4] if len(sys.argv) > 4 else "train"
PTS = 24
def pack(S):
    """Each stroke as 24 points, with its box: what the page hands the network."""
    r = np.zeros((len(S), PTS, 2), np.float32); L = np.zeros(len(S), np.float32)
    for i, s in enumerate(S):
        s = np.asarray(s, np.float32); d = np.hypot(*np.diff(s, axis=0).T) if len(s) > 1 else np.zeros(1); c = np.r_[0, np.cumsum(d)]
        if len(s) < 2 or c[-1] == 0: r[i] = s[0]; continue
        k = np.linspace(0, c[-1], PTS); r[i, :, 0] = np.interp(k, c, s[:, 0]); r[i, :, 1] = np.interp(k, c, s[:, 1]); L[i] = c[-1]
    return r, L
def sound(r):
    """Whether the drawing sits on its chart, so its labels can be trusted: every shape has its outline, every name its ink, and no name is as big as its shape."""
    B = [(min(p[0] for p in s), min(p[1] for p in s), max(p[0] for p in s), max(p[1] for p in s)) for s in r["strokes"]]
    for i, q in enumerate(r["nodes"]):
        x0, y0, x1, y1 = q["x"] - q["w"] / 2, q["y"] - q["h"] / 2, q["x"] + q["w"] / 2, q["y"] + q["h"] / 2; mine = []
        for b, l in zip(B, r["lab"]):
            if l == 0 and b[0] > x0 - 22 and b[2] < x1 + 22 and b[1] > y0 - 20 and b[3] < y1 + 20: mine.append(b)
            if l == 0 and b[0] > x0 + .2 * q["w"] and b[2] < x1 - .2 * q["w"] and b[1] > y0 + .15 * q["h"] and b[3] < y1 - .15 * q["h"]: return False
        if not mine: return False
        u = (min(b[0] for b in mine), min(b[1] for b in mine), max(b[2] for b in mine), max(b[3] for b in mine))
        if u[2] - u[0] < .75 * q["w"] or u[3] - u[1] < .72 * q["h"]: return False
    for n in r["names"]:
        if not n["s"] and n["text"]: return False
        if n["own"][0] == "n":
            q = r["nodes"][n["own"][1]]
            if any(B[i][3] - B[i][1] > .74 * q["h"] or B[i][2] - B[i][0] > .92 * q["w"] for i in n["s"]): return False
    return True
def load():
    D = []
    for f in sorted(glob.glob("data/didi[0-9].jsonl")):
        for l in open(f):
            r = json.loads(l)
            if (r["split"] == "train") != (split == "train") or r["lab"].count(3) > .06 * len(r["lab"]): continue
            if not sound(r): continue
            D.append((r["strokes"], r["lab"], r["nodes"], r["names"]))
    return D
Z = np.load("data/things.npz"); XY, PEN, OFF = Z["xy"], Z["pen"], Z["off"]; NT = len(OFF) - 1
def thing(r):
    # The last twentieth of the drawings of each thing are kept for tests; a random draw here stays clear of whole tests by split.
    i = int(r.integers(NT)); i = i - i % 20 + (19 if split != "train" else int(r.integers(19))); i = min(i, NT - 1)
    a, p = XY[OFF[i]:OFF[i + 1]].astype(np.float32), PEN[OFF[i]:OFF[i + 1]]; b = np.where(p)[0].tolist() + [len(a)]
    a = a - (a.max(0) + a.min(0)) / 2; a /= max(1, np.ptp(a, axis=0).max()); return [a[b[j]:b[j + 1]] for j in range(len(b) - 1)]
Q = np.load("data/dw_train.npz" if split == "train" else "data/dw_seen.npz"); QX, QP, QO = Q["xy"].astype(np.float32), Q["pen"], Q["off"]
def ink(i):
    a, p = QX[QO[i]:QO[i + 1]], QP[QO[i]:QO[i + 1]]; b = np.where(p)[0].tolist() + [len(a)]; a = a - (a.max(0) + a.min(0)) / 2; return [a[b[j]:b[j + 1]] for j in range(len(b) - 1)], np.ptp(a, axis=0)
def write(r, x, y, w, h):
    s, z = ink(int(r.integers(len(QO) - 1))); k = min(.82 * w / max(z[0], 1), .6 * h / max(z[1], 1), r.uniform(9, 16) / 1.6) * r.uniform(.7, 1.05); return [q * k + [x + r.normal() * 3, y + r.normal() * 2] for q in s]
def grown(r):
    """A generated flowchart, with words or things put in it."""
    S, lab, nodes = G[r.integers(len(G))]; S = [np.asarray(s, np.float32) for s in S]; T = list(zip(S, lab)); p = r.random(); add = []
    if p < .72:
        for q in nodes:
            if min(q["w"], q["h"]) < 34 or r.random() < .25: continue
            if p < .5: add.append((write(r, q["x"], q["y"], q["w"], q["h"]), 2))
            else: z = min(q["w"], q["h"]) * r.uniform(.4, .8); add.append(([s * z + [q["x"] + r.normal() * .05 * q["w"], q["y"]] for s in thing(r)], 3))
        if r.random() < .3:
            i = [k for k, l in enumerate(lab) if l == 1 and len(S[k]) > 8]
            for k in i[:int(r.integers(1, 4))]: m = S[k][len(S[k]) // 2]; add.append((write(r, m[0] + r.choice([-1, 1]) * r.uniform(24, 46), m[1] + r.normal() * 6, 70, 40), 2))
    for t, l in add: at = int(r.integers(len(T) + 1)) if r.random() < .5 else len(T); T[at:at] = [(s, l) for s in t]
    return ([t[0] for t in T], [t[1] for t in T]) if 2 <= len(T) <= 110 else None
def one(r):
    if r.random() < .33: return grown(r)
    S, lab, nodes, names = D[r.integers(len(D))]; S = [np.asarray(s, np.float32) for s in S]; lab = list(lab); drop = set(); add = []
    p = r.random(); how = "names" if p < .4 else "things" if p < .9 else "bare"
    if how != "names":
        for n in names:
            if n["own"][0] == "n":
                q = nodes[n["own"][1]]; k = r.random()
                if how == "bare": drop |= set(n["s"]); continue
                if k < .42:   # a thing in the shape, in the name's place or above it
                    drop |= set(n["s"])
                    z = min(q["w"], q["h"]) * r.uniform(.45, .85); add.append([s * z + [q["x"] + r.normal() * .06 * q["w"], q["y"] + r.normal() * .05 * q["h"]] for s in thing(r)])
                elif k < .72:   # the thing is the shape
                    drop |= set(n["s"]); box = [q["x"] - q["w"] / 2, q["y"] - q["h"] / 2, q["x"] + q["w"] / 2, q["y"] + q["h"] / 2]
                    for i, s in enumerate(S):
                        if lab[i] == 0 and (np.abs(s[:, 0].mean() - q["x"]) < .7 * q["w"]) and (np.abs(s[:, 1].mean() - q["y"]) < .75 * q["h"]) and s[:, 0].min() > box[0] - 25 and s[:, 0].max() < box[2] + 25 and s[:, 1].min() > box[1] - 25 and s[:, 1].max() < box[3] + 25: drop.add(i)
                    z = max(q["h"], min(q["w"], q["h"] * 1.5)) * r.uniform(.9, 1.35); add.append([s * z + [q["x"], q["y"]] for s in thing(r)])
                    if r.random() < .35: pass
            elif how == "bare": drop |= set(n["s"])
    T = [(s, l) for i, (s, l) in enumerate(zip(S, lab)) if i not in drop]
    for t in add: at = int(r.integers(len(T) + 1)); T[at:at] = [(s, 3) for s in t]
    # Marks that fit nothing on the chart (the 3 of the source set) are left out of the score.
    if not 2 <= len(T) <= 110: return None
    return [t[0] for t in T], [t[1] for t in T]
def run(job):
    n, sd = job; r = np.random.default_rng(sd); A, L, Y, K = [], [], [], []
    for _ in range(n):
        o = one(r)
        if not o: continue
        a, l = pack(o[0]); A.append(a); L.append(l); Y += o[1]; K.append(len(a))
    return np.concatenate(A), np.concatenate(L), Y, K
if __name__ == "__main__":
    pass
D = load()
# The source's own "fits nothing" label is 3 too; those strokes are dropped so 3 means a thing.
D = [([s for s, l in zip(S, lab) if l != 3], [l for l in lab if l != 3], nodes, [dict(own=n["own"], s=[sum(1 for x in lab[:i] if x != 3) for i in n["s"]]) for n in names]) for S, lab, nodes, names in D]
G = []
for l in open("data/gen.jsonl"):
    o = json.loads(l)
    if (o["split"] == "train") == (split == "train"): i = [k for k, v in enumerate(o["lab"]) if v != 3]; G.append(([o["strokes"][k] for k in i], [o["lab"][k] for k in i], o["nodes"]))
if __name__ == "__main__":
    print(len(D), "drawings", flush=True)
    R = [run((count, seed))]
    np.savez(out, p=np.concatenate([r[0] for r in R]), len=np.concatenate([r[1] for r in R]), y=np.array([y for r in R for y in r[2]], np.int8), off=np.r_[0, np.cumsum([k for r in R for k in r[3]])])
    y = np.array([y for r in R for y in r[2]]); print(len(R[0][3]), np.bincount(y))
