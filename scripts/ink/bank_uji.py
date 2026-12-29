import json, pickle, collections
B = collections.defaultdict(lambda: collections.defaultdict(list)); keep = set(open("ink.py").read().split('CHARS = "')[1].split('"\n')[0])
for o in json.load(open("data/uji.json")):
    if o["c"] in keep: B["u" + o["w"]][o["c"]].append([[((x) / 6.4, (y - 18.15) / 6.4) for x, y in s] for s in o["s"]])
# The set has no "'", "/", "+", "&", or "#": drawn here with a few plain strokes, for every writer.
import random; random.seed(1); j = lambda v: v + random.gauss(0, .05)
for w in B:
    for _ in range(3):
        L = lambda *p: [(j(a), j(b)) for a, b in p]
        B[w]["'"].append([L((.05, -1.5), (0, -1.15))]); B[w]["/"].append([L((.5, -1.5), (0, .15))]); B[w]["+"].append([L((0, -.5), (.6, -.5)), L((.3, -.85), (.3, -.15))])
        B[w]["&"].append([L((.75, 0), (.2, -.9), (.25, -1.35), (.5, -1.35), (.5, -1.), (.05, -.45), (.1, -.05), (.4, 0), (.75, -.5))])
        B[w]["#"].append([L((.25, -1.3), (.1, 0)), L((.6, -1.3), (.45, 0)), L((0, -.9), (.8, -.9)), L((-.05, -.4), (.75, -.4))])
pickle.dump({w: dict(v) for w, v in B.items()}, open("data/bank_uji.pkl", "wb")); print(len(B), len({c for w in B for c in B[w]}))
