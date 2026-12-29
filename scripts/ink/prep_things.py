"""Quick, Draw! drawings packed for training: python prep_things.py raw/qd data/things.npz [per class]"""
import json, os, sys
import numpy as np
src, out, most = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 10**9
names = [l.strip() for l in open(src + "/categories.txt") if l.strip()]
# The set's bare figures: on this page those are the flowchart's own shapes and lines.
skip = {"circle", "square", "triangle", "diamond", "hexagon", "octagon", "line", "squiggle", "zigzag", "camouflage"}
names = [n for n in names if n not in skip]
xy, pen, off, lab = [], [], [0], []; total = 0
for c, n in enumerate(names):
    k = 0
    with open(f"{src}/{n}.ndjson", "rb") as f:
        for line in f:
            if not line.endswith(b"\n") or k >= most: break
            r = json.loads(line)
            if not r["recognized"]: continue
            d = r["drawing"]; m = sum(len(s[0]) for s in d)
            if m < 4 or m > 250: continue
            for s in d:
                a = np.array(s, np.uint8).T
                p = np.zeros(len(a), np.uint8); p[0] = 1
                xy.append(a); pen.append(p)
            total += m; off.append(total); lab.append(c); k += 1
np.savez(out, xy=np.concatenate(xy), pen=np.concatenate(pen), off=np.array(off, np.int64), lab=np.array(lab, np.int16), names=np.array(names))
c = np.bincount(lab); L = np.diff(off); print(len(names), len(lab), "per class", c.min(), int(np.median(c)), c.max(), "points", np.percentile(L, [50, 90, 97, 99.5]))
