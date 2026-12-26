"""Didi's names, each with its ink, in three sets: train; seen (other drawings, same names); unseen (names never trained on)."""
import json, glob, collections
import numpy as np
from ink import prepare
HELD = set(json.load(open("data/held.json"))); O = {k: [] for k in ("train", "seen", "unseen")}; raw = []
for f in sorted(glob.glob("data/didi[0-9].jsonl")):
    for l in open(f):
        r = json.loads(l)
        if r["lab"].count(3) > .25 * len(r["lab"]): continue
        for n in r["names"]:
            if not n["s"] or not n["text"]: continue
            S = [r["strokes"][i] for i in n["s"]]; P = np.concatenate([np.array(s) for s in S]); w = np.ptp(P[:, 0])
            k = "unseen" if n["text"] in HELD else "train" if r["split"] == "train" else "seen"
            if k == "unseen" and r["split"] == "train": continue
            xy, pen = prepare(S)
            if not 6 <= len(xy) <= 640: continue
            O[k].append((xy, pen, n["text"], r["key"], n["s"]))
for k, v in O.items():
    np.savez(f"data/dw_{k}.npz", xy=np.concatenate([x[0] for x in v]).astype(np.float16), pen=np.concatenate([x[1] for x in v]), off=np.r_[0, np.cumsum([len(x[0]) for x in v])], text=np.array([x[2] for x in v]), key=np.array([x[3] for x in v]))
    print(k, len(v), len({x[2] for x in v}), "names", len({x[3] for x in v}), "drawings")
