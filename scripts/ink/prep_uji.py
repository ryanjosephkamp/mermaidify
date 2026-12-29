"""UJI pen characters: every sample as strokes in millimeters with the writer. python prep_uji.py raw/uji/ujipenchars2.txt data/uji.json"""
import json, sys
out, cur = [], None
for l in open(sys.argv[1], encoding="latin-1"):
    p = l.split()
    if l.startswith("WORD"): cur = dict(c=p[1], w=p[2].split("_")[2].split("-")[0], set=p[2][:3], s=[]); out.append(cur)
    elif p and p[0] == "POINTS": v = list(map(int, p[3:])); cur["s"].append([(v[i] / 100, v[i + 1] / 100) for i in range(0, len(v), 2)])
json.dump(out, open(sys.argv[2], "w"))
import collections
c = collections.Counter(o["c"] for o in out); print(len(out), len({o["w"] for o in out}), "".join(sorted(c)))
import statistics as st
for ch in "xagtHl1.,?":
    ys = [(min(p[1] for s in o["s"] for p in s), max(p[1] for s in o["s"] for p in s)) for o in out if o["c"] == ch]
    if ys: print(ch, len(ys), "top %.2f bottom %.2f" % (st.median(y[0] for y in ys), st.median(y[1] for y in ys)))
