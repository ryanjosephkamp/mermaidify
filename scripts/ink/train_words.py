"""Trains the network that reads writing: python train_words.py out.pt epochs composed.npz[,more] [didi_words.npz times] [--from w.pt]"""
import json, math, sys, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from net import Encoder
from ink import CHARS, ID
RAW = 6; WIN, HOP = 5, 3; WAVES = (4., 9., 20., 45.); FEAT = WIN * RAW + 1 + 2 * len(WAVES)
class Words(nn.Module):
    """A line of writing to letters: one token for every 3 points, and for each token the letter it ends, or none (CTC)."""
    def __init__(s, d=160, layers=5, heads=4, drop=.08): super().__init__(); s.enc = Encoder(FEAT, d, layers, heads, 9, 2, drop); s.head = nn.Linear(d, len(CHARS) + 1)
    def forward(s, x, m): return s.head(s.enc(x, m))
def tokens(xy, pen, m):
    """Each point: its step (0 where the pen was lifted, with the jump kept apart), height, and pen marks; then windows of 5, 3 apart."""
    B, T, _ = xy.shape; f = m.to(xy.dtype); d = torch.zeros_like(xy); d[:, 1:] = xy[:, 1:] - xy[:, :-1]; on = (1 - pen)[..., None]
    p = torch.cat([d * on / .3, (d * (1 - on)).clamp(-6, 6) / 3, xy[..., 1:] / 2, pen[..., None]], -1) * f[..., None]
    p = F.pad(p, (0, 0, 1, 1 + (HOP - T % HOP) % HOP + HOP)); w = p.unfold(1, WIN, HOP).flatten(2)[:, : -(-T // HOP)]
    c = xy[:, ::HOP][:, : w.shape[1]]; tm = m[:, ::HOP][:, : w.shape[1]]
    s = [c[..., 1:] / 2] + [g(c[..., :1] * 6.2831853 / l) for l in WAVES for g in (torch.sin, torch.cos)]
    return torch.cat([w] + s, -1) * tm[..., None].to(xy.dtype), tm
def load(f):
    z = np.load(f); return z["xy"].astype(np.float32), z["pen"], z["off"], list(z["text"])
class Set:
    def __init__(s, parts):
        X = [load(f) for f in parts]; s.xy = np.concatenate([x[0] for x in X]); s.pen = np.concatenate([x[1] for x in X]); o, off = 0, [np.zeros(1, np.int64)]
        for x in X: off.append(x[2][1:] + o); o += x[2][-1]
        s.off = np.concatenate(off); s.text = [t for x in X for t in x[3]]; s.L = np.diff(s.off)
        s.y = [np.array([ID[c] for c in t], np.int64) for t in s.text]
    def batch(s, ids, dev, aug, rng):
        l = s.L[ids]; T = int(-(-l.max() // 24) * 24); B = len(ids); k = np.arange(T)[None] < l[:, None]; at = (s.off[ids][:, None] + np.arange(T)[None])[k]
        xy = np.zeros((B, T, 2), np.float32); pen = np.zeros((B, T), np.float32); xy[k] = s.xy[at]; pen[k] = s.pen[at]
        xy, pen, m = (torch.from_numpy(v).to(dev) for v in (xy, pen, k))
        if aug:
            r = lambda a: torch.randn(B, 1, device=dev) * a; x, y = xy[..., 0], xy[..., 1]; z = torch.exp(r(.07)); a, b = r(.03), r(.12)
            x, y = x * z * torch.exp(r(.1)), y * z; x = x + y * b; y = y + r(.12) + a * (x - x.amax(1, keepdim=True) / 2).clamp(-12, 12)
            for _ in range(2): y = y + r(.09) * torch.sin(x * (.3 + 1.2 * torch.rand(B, 1, device=dev)) + r(3)); x = x + r(.07) * torch.sin(y * 2 + x * .5 + r(3))
            xy = torch.stack([x, y], -1) + torch.randn_like(xy) * .025
        x, tm = tokens(xy * m[..., None], pen * m, m); ys = [s.y[i] for i in ids]
        return x, tm, torch.from_numpy(np.concatenate(ys)), torch.tensor([len(v) for v in ys]), [s.text[i] for i in ids]
    def batches(s, ids, tok, rng):
        ids = rng.permutation(ids); out = []
        for i in range(0, len(ids), 6000):
            q = ids[i:i + 6000]; q = q[np.argsort(s.L[q], kind="stable")]; j = 0
            while j < len(q):
                b = 256
                while b * s.L[q[min(len(q), j + b) - 1]] > tok: b = int(b * .85)
                out.append(q[j:j + b]); j += b
        rng.shuffle(out); return out
def greedy(logit, tm):
    a = logit.argmax(-1).cpu().numpy(); n = tm.sum(1).cpu().numpy(); out = []
    for r, k in zip(a, n): r = r[:k]; r = r[np.r_[True, r[1:] != r[:-1]]]; out.append("".join(CHARS[c - 1] for c in r if c))
    return out
def edits(a, b):
    p = list(range(len(b) + 1))
    for i, x in enumerate(a): q = [i + 1]; [q.append(min(q[-1] + 1, p[j + 1] + 1, p[j] + (x != y))) for j, y in enumerate(b)]; p = q
    return p[-1]
if __name__ == "__main__":
    torch.manual_seed(1); rng = np.random.default_rng(1); dev = "mps"; torch.mps.set_per_process_memory_fraction(.08)
    out, EPOCHS, parts = sys.argv[1], float(sys.argv[2]), sys.argv[3].split(","); real, times = (sys.argv[4], int(sys.argv[5])) if len(sys.argv) > 5 and sys.argv[4][0] != "-" else (None, 0)
    S = Set(parts + ([real + "_train.npz"] if real else [])); nreal = len(load(real + "_train.npz")[3]) if real else 0; N = len(S.text); hold = N - nreal - 2000
    base = np.arange(hold); extra = np.arange(N - nreal, N); tests = {"composed": (S, np.arange(hold, N - nreal))}
    if real: tests |= {k: (q, np.arange(len(q.text))) for k in ("seen", "unseen") for q in [Set([f"{real}_{k}.npz"])]}
    net = Words().to(dev)
    if "--from" in sys.argv: net.load_state_dict(torch.load(sys.argv[sys.argv.index("--from") + 1])["net"])
    ema = {k: v.detach().clone() for k, v in net.state_dict().items()}; TOK = 28000
    per = np.concatenate([base] + [extra] * times) if real else base; one = len(S.batches(per, TOK, rng)); steps = int(EPOCHS * one); LR = 1.6e-3 if "--from" not in sys.argv else 1e-3
    print(N, nreal, "steps", steps, sum(p.numel() for p in net.parameters()) / 1e6, "M", flush=True)
    opt = torch.optim.AdamW(net.parameters(), LR, weight_decay=.03, betas=(.9, .98)); i, t0, run, q = 0, time.time(), 0., []
    def score():
        keep = {k: v.clone() for k, v in net.state_dict().items()}; net.load_state_dict(ema); net.eval(); r = []
        with torch.no_grad():
            for k, (s, ids) in tests.items():
                e = c = w = n = 0; ids = ids if len(ids) <= 3000 else rng.permutation(ids)[:3000]
                for b in s.batches(ids, 60000, rng):
                    x, tm, _, _, T = s.batch(b, dev, False, rng); G = greedy(net(x, tm), tm)
                    for g, t in zip(G, T): e += edits(g, t); c += len(t); w += g == t; n += 1
                r.append(f"{k} {w / n:.3f} words, {e / c:.3f} letters wrong")
        net.load_state_dict(keep); net.train(); return " | ".join(r)
    while i < steps:
        if not q: q = S.batches(per, TOK, rng)
        lr = LR * min(1, (i + 1) / 500) * (.5 + .5 * math.cos(math.pi * i / steps)) + 1e-6
        for g in opt.param_groups: g["lr"] = lr
        x, tm, y, yl, _ = S.batch(q.pop(), dev, True, rng)
        with torch.autocast("mps", dtype=torch.bfloat16): h = net(x, tm)
        lp = h.float().log_softmax(-1).transpose(0, 1).cpu()   # CTC runs on the processor
        loss = F.ctc_loss(lp, y, tm.sum(1).cpu(), yl, zero_infinity=True)
        opt.zero_grad(set_to_none=True); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 1.); opt.step(); i += 1; torch.mps.synchronize()
        d = min(.999, i / (i + 100)); v = net.state_dict()
        with torch.no_grad():
            for k in ema: ema[k].lerp_(v[k], 1 - d)
        run = loss.item() if not run else .98 * run + .02 * loss.item()
        if i % 50 == 0: torch.mps.empty_cache()
        if i % 1000 == 0 or i == steps: print(f"{i}/{steps} loss {run:.3f} {score()} {time.time() - t0:.0f}s", flush=True); torch.save(dict(net=ema, chars=CHARS), out)
        elif i % 200 == 0: print(i, f"{run:.3f} {time.time() - t0:.0f}s", flush=True)
