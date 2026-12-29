"""300 of Didi's test drawings with names, for scripts/measure-named.ts: python named_cases.py out.json.gz split count seed"""
import glob, gzip, json, sys, numpy as np
out, split, count, seed = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]); R = []
for f in sorted(glob.glob("data/didi[0-9].jsonl")):
    for l in open(f):
        r = json.loads(l)
        if r["split"] != split or not r["edges"] or r["lab"].count(3) > .25 * len(r["lab"]): continue
        R.append(r)
print(len(R), "in", split); rng = np.random.default_rng(seed); P = [R[i] for i in rng.permutation(len(R))[:count]]
json.dump([dict(key=r["key"], label=r["label"], strokes=r["strokes"], nodes=[dict(shape=n["shape"], x=round(n["x"], 1), y=round(n["y"], 1), w=round(n["w"], 1), h=round(n["h"], 1), name=n["label"]) for n in r["nodes"]], edges=[[e["a"], e["b"], e["label"]] for e in r["edges"]]) for r in P], gzip.open(out, "wt"))
