"""Didi's drawings with names, sorted: what each stroke is (outline, line, or writing), and each name with its ink.

  python prep_didi.py raw/didi/text.ndjson out.jsonl [max]

Coordinates: a chart's standard node is 120 units wide, as in scripts/didi.ts.
"""
import json, math, re, sys, collections
src, out, most = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 10**9
XD = "raw/didi/x/xdot/%s.xdot"
stmt = re.compile(r'^\s*("?[\w.]+"?)\s*(->\s*("?[\w.]+"?))?\s*\[([^\]]*)\]', re.M)
def attr(a, k):
    m = re.search(r'\b%s=(?:"([^"]*)"|([^,\s\]]+))' % k, a)
    return (m.group(1) if m.group(1) is not None else m.group(2)) if m else None
clean = lambda s: re.sub(r"\s+", " ", (s or "").replace("\\n", " ").replace("\\N", " ")).strip()
cache = {}
def chart(id):
    if id in cache: return cache[id]
    t = open(XD % id, encoding="utf8").read()
    bb = [float(v) for v in re.search(r'bb="([^"]+)"', t).group(1).split(",")]
    nodes, edges, lhs = {}, [], [None]
    dflt = {}
    for m in stmt.finditer(t):
        a, b, at = m.group(1).strip('"'), m.group(3), m.group(4)
        if a in ("graph", "edge"): continue
        if a == "node": dflt = {k: attr(at, k) for k in ("shape", "width", "height")}; continue
        if b:
            pos = (attr(at, "pos") or "").replace("\\\r\n", "").replace("\\\n", ""); pts = []
            start = end = None
            for q in pos.split():
                if q[:2] == "e,": end = tuple(map(float, q[2:].split(",")))
                elif q[:2] == "s,": start = tuple(map(float, q[2:].split(",")))
                else: pts.append(tuple(map(float, q.split(","))))
            if start: pts = [start] + pts
            if end: pts = pts + [end]
            lp = attr(at, "lp")
            edges.append(dict(a=a, b=b.strip('"'), pts=pts, label=clean(attr(at, "label")), lp=tuple(map(float, lp.split(","))) if lp else None))
            continue
        pos = attr(at, "pos")
        if not pos: continue
        x, y = map(float, pos.split(",")[:2])
        nodes[a] = dict(shape=attr(at, "shape") or dflt.get("shape") or "ellipse", x=x, y=y, w=float(attr(at, "width") or dflt.get("width")) * 72, h=float(attr(at, "height") or dflt.get("height")) * 72, label=clean(attr(at, "label")))
    cache[id] = (bb, nodes, edges)
    return cache[id]
def outline(n):
    x, y, w, h, s = n["x"], n["y"], n["w"] / 2, n["h"] / 2, n["shape"]
    if s == "box" or s == "rect": P = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    elif s == "diamond": P = [(0, -1), (1, 0), (0, 1), (-1, 0)]
    elif s == "parallelogram": P = [(-.6, -1), (1, -1), (.6, 1), (-1, 1)]
    elif s == "octagon": c = .586; P = [(-1 + c, -1), (1 - c, -1), (1, -1 + c), (1, 1 - c), (1 - c, 1), (-1 + c, 1), (-1, 1 - c), (-1, -1 + c)]
    else: P = [(math.cos(k * math.pi / 16), math.sin(k * math.pi / 16)) for k in range(32)]
    pts = [(x + a * w, y + b * h) for a, b in P]
    return pts + [pts[0]]
def segd(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]; L = dx * dx + dy * dy or 1
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
polyd = lambda p, q: min(segd(p, q[i], q[i + 1]) for i in range(len(q) - 1))
n = kept = words = 0; tally = collections.Counter()
o = open(out, "w")
for line in open(src, "rb"):
    if not line.endswith(b"\n"): break
    if kept >= most: break
    r = json.loads(line); n += 1
    bb, nodes, edges = chart(r["label_id"])
    if not nodes: continue
    W, H = r["writing_guide"]["width"], r["writing_guide"]["height"]; bw, bh = bb[2], bb[3]
    pw, ph = (bw + 8) * 4 / 3, (bh + 8) * 4 / 3; fit = min(W / pw, H / ph); k = fit * 4 / 3
    ox, oy = (W - pw * fit) / 2, (H - ph * fit) / 2; unit = 120 / (54 * k)
    T = lambda p: ((ox + (p[0] + 4) * k) * unit, (oy + (bh - p[1] + 4) * k) * unit)
    s = k * unit
    ids = list(nodes); N = []
    for i in ids:
        q = nodes[i]; x, y = T((q["x"], q["y"]))
        N.append(dict(shape=q["shape"], x=x, y=y, w=q["w"] * s, h=q["h"] * s, label=q["label"]))
    E = []
    for e in edges:
        if e["a"] not in nodes or e["b"] not in nodes: continue
        E.append(dict(a=ids.index(e["a"]), b=ids.index(e["b"]), pts=[T(p) for p in e["pts"]], label=e["label"], lp=T(e["lp"]) if e["lp"] else None))
    outs = [outline(q) for q in N]
    # Where each name is printed: 14 point type, about half as wide as it is tall per letter.
    tb = [(q["x"], q["y"], max(9, len(q["label"]) * 7.4) * s / 2 + 8, 10 * s + 5, ("n", i)) for i, q in enumerate(N) if q["label"]]
    tb += [(e["lp"][0], e["lp"][1], max(9, len(e["label"]) * 7.4) * s / 2 + 8, 10 * s + 5, ("e", i)) for i, e in enumerate(E) if e["label"] and e["lp"]]
    strokes, labs, owner = [], [], []
    for d in r["drawing"]:
        pts = []
        for x, y in zip(d[0], d[1]):
            p = (round(x * unit, 1), round(y * unit, 1))
            if not pts or math.hypot(p[0] - pts[-1][0], p[1] - pts[-1][1]) >= .8: pts.append(p)
        if not pts: continue
        sub = pts[:: max(1, len(pts) // 14)]
        cx, cy = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2, (min(p[1] for p in pts) + max(p[1] for p in pts)) / 2
        diag = math.hypot(max(p[0] for p in pts) - min(p[0] for p in pts), max(p[1] for p in pts) - min(p[1] for p in pts))
        best = (1e9, None)
        for x, y, w, h, own in tb:
            f = sum(abs(p[0] - x) <= w and abs(p[1] - y) <= h for p in sub) / len(sub)
            if f > .55: best = min(best, (math.hypot((cx - x) / w, (cy - y) / h), own))
        do = min((sum(polyd(p, q) for p in sub) / len(sub) for q in outs), default=1e9)
        de = min((sum(polyd(p, e["pts"]) for p in sub) / len(sub) for e in E if len(e["pts"]) > 1), default=1e9)
        side = max(p[1] for p in pts) - min(p[1] for p in pts)
        if best[1] and best[1][0] == "n" and do < 7 and side > .62 * N[best[1][1]]["h"]: best = (1e9, None)
        if not best[1]:
            # Writing that ran past where the name was printed: small, inside a shape, and clear of its outline.
            for i, q in enumerate(N):
                if q["label"] and all(abs(p[0] - q["x"]) < q["w"] / 2 and abs(p[1] - q["y"]) < q["h"] / 2 for p in sub) and do > .11 * q["h"] and side < .62 * q["h"] and diag < .7 * q["w"]: best = (0, ("n", i))
        if best[1] and diag < 330: lab, own = 2, best[1]
        elif min(do, de) > 40: lab, own = 3, None
        else: lab, own = (0, None) if do <= de else (1, None)
        strokes.append(pts); labs.append(lab); owner.append(own)
    names = []
    for x, y, w, h, own in tb:
        idx = [i for i, q in enumerate(owner) if q == own]
        text = N[own[1]]["label"] if own[0] == "n" else E[own[1]]["label"]
        names.append(dict(own=own, text=text, s=idx)); words += bool(idx)
    tally.update(labs); kept += 1
    o.write(json.dumps(dict(key=r["key"], label=r["label_id"], split=r["split"], strokes=strokes, lab=labs, nodes=[{**q, **{z: round(q[z], 1) for z in "xywh"}} for q in N], edges=[dict(a=e["a"], b=e["b"], label=e["label"], lp=e["lp"]) for e in E], names=names), separators=(",", ":")) + "\n")
print(n, kept, words, dict(tally))
