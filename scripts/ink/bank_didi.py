"""Cuts Didi's training names into letters with the network's own alignment: python bank_didi.py w1.pt data/bank_didi.pkl"""
import pickle, sys, collections
import numpy as np, torch
from ink import CHARS, ID
from train_words import Words, Set
torch.set_num_threads(4); dev = "cpu"; net = Words().eval(); net.load_state_dict(torch.load(sys.argv[1], map_location="cpu", weights_only=False)["net"])
S = Set(["data/dw_train.npz"]); rng = np.random.default_rng(0); HOP = 3; words, kept, seen = [], 0, 0; KEY = np.load("data/dw_train.npz")["key"]
def align(lp, y):
    """The likeliest path through blank, y1, blank, y2, ... : for each token, which letter it draws, or -1."""
    T, L = len(lp), len(y); z = np.zeros(2 * L + 1, int); z[1::2] = y; e = lp[:, z]; D = np.full((T, len(z)), -1e9); B = np.zeros((T, len(z)), int); D[0, :2] = e[0, :2]
    for t in range(1, T):
        a = D[t - 1]; b = np.r_[-1e9, a[:-1]]; c = np.r_[-1e9, -1e9, a[:-2]]; ok = (z != 0) & np.r_[True, True, z[2:] != z[:-2]]; c = np.where(ok, c, -1e9)
        q = np.stack([a, b, c]); k = q.argmax(0); D[t] = q[k, np.arange(len(z))] + e[t]; B[t] = k
    s = 2 * L if D[-1, -1] > D[-1, -2] else 2 * L - 1; path = []; score = max(D[-1, -1], D[-1, -2])
    for t in range(T - 1, -1, -1): path.append((s - 1) // 2 if s % 2 else -1); s -= B[t, s]
    return np.array(path[::-1]), score / L
order = np.argsort(S.L, kind="stable")
for i in range(0, len(order), 256):
    ids = order[i:i + 256]
    with torch.no_grad(): x, tm, _, _, T = S.batch(ids, dev, False, rng); LP = net(x, tm).log_softmax(-1).numpy()
    for r, j in enumerate(ids):
        seen += 1; n = int(tm[r].sum()); y = S.y[j]; text = S.text[j]
        if n < 2 * len(y): continue
        path, sc = align(LP[r, :n], y)
        if sc < -1.1: continue
        xy, pen = S.xy[S.off[j]:S.off[j + 1]], S.pen[S.off[j]:S.off[j + 1]]; sid = np.cumsum(pen) - 1; peak = [np.where(path == k)[0] for k in range(len(y))]
        if any(len(p) == 0 for p in peak): continue
        end = np.array([p[-1] * HOP + 2 for p in peak]); start = np.array([p[0] * HOP for p in peak])
        own = np.searchsorted(end, np.arange(len(xy)), side="left").clip(0, len(y) - 1)   # up to a letter's last token is that letter's
        # A whole stroke belongs to one letter unless the letters are joined.
        for s in range(sid[-1] + 1):
            m = sid == s; c = np.bincount(own[m], minlength=len(y)); k = c.argmax()
            if c[k] >= .72 * m.sum(): own[m] = k
        # A dot or a cross made after the word goes back to the letter under it.
        xs = [xy[own == k, 0] for k in range(len(y))]
        if any(len(v) == 0 for k, v in enumerate(xs) if text[k] != " "): continue
        for s in range(sid[-1] + 1):
            m = sid == s; k = own[m][0]
            if (own[m] == k).all() and np.ptp(xy[m, 1]) < 1.6 and m.sum() < 16:
                cx = xy[m, 0].mean(); d = [abs(cx - np.median(v)) if len(v) else 99 for v in xs]; b = int(np.argmin(d))
                if text[b] in "itjxfAEFHTIJ!?" and d[b] < .7 * d[k]: own[m] = b
        kept += 1; kept_letters = [k for k in range(len(y)) if text[k] != " "]; prev = None
        if not all((own == k).any() for k in kept_letters): continue
        low = [k for k in kept_letters if text[k] in "acemnorsuvwxz"]; caps = [k for k in kept_letters if text[k].isupper() or text[k] in "bdhkl"]
        if low: base = np.median([xy[own == k, 1].max() for k in low]); tall = np.median([np.ptp(xy[own == k, 1]) for k in low])
        elif caps: base = np.median([xy[own == k, 1].max() for k in caps]); tall = np.median([np.ptp(xy[own == k, 1]) for k in caps]) / 1.6
        else: continue
        if not .5 < tall < 4: continue
        L = {}
        for k in kept_letters:
            m = own == k
            if not m.any(): continue
            p = (xy[m] - [0, base]) / tall; q = sid[m]; left = p[:, 0].min(); w = np.ptp(p[:, 0]); h = np.ptp(p[:, 1])
            if w > 3.2 or h > 4.5 or p[:, 1].max() > 1.6 or p[:, 1].min() < -3.4: continue
            L.setdefault(text[k], []).append([(p[q == u] - [left, 0]).astype(np.float32) for u in dict.fromkeys(q)])
        ws = [max(t[:, 0].max() for t in g) for v in L.values() for g in v]; joined = np.mean([len(set(sid[own == k]) & set(sid[own == k - 1])) > 0 for k in kept_letters[1:]]) if len(kept_letters) > 1 else 0
        words.append((S.text[j], L, float(np.mean(ws)) if ws else 1., float(joined), str(KEY[j])))
# Drawings with a like hand are put together, so each group has nearly every letter.
by = collections.defaultdict(list)
for w in words: by[w[4]].append(w)
keys = list(by); F = np.array([[np.mean([w[2] for w in by[k]]), np.mean([w[3] for w in by[k]])] for k in keys]); F = (F - F.mean(0)) / (F.std(0) + 1e-6); o = np.lexsort((F[:, 0], np.digitize(F[:, 1], np.quantile(F[:, 1], [.25, .5, .75])))); G = np.array_split(o, 140); out = {}
for g, m in enumerate(G):
    B = collections.defaultdict(list)
    for d in m:
        for w in by[keys[d]]:
            for c, v in w[1].items(): B[c] += v
    out[f"d{g}"] = {c: v[:60] for c, v in B.items()}
pickle.dump(out, open(sys.argv[2], "wb")); n = collections.Counter(c for B in out.values() for c, v in B.items() for _ in v)
print(seen, "names,", kept, "cut,", len(out), "hands,", {c: n[c] for c in CHARS if c != " "}); print("letters a hand", np.percentile([len(B) for B in out.values()], [5, 50, 95]))
