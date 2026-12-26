"""Trains the network that sorts strokes into outlines, lines, writing, and things: python train_sort.py sort.pt steps"""
import math, sys, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from net import Block, Norm
PTS = 24; PAIR = 12; OWN = 2 * PTS + 8
class Sorter(nn.Module):
    def __init__(s, d=96, layers=4, heads=4, drop=.05):
        super().__init__(); s.a, s.b = nn.Linear(OWN, 160), nn.Linear(160, d); s.p, s.q = nn.Linear(PAIR, 24), nn.Linear(24, heads * layers); s.blocks = nn.ModuleList(Block(d, heads, 5, 2, drop) for _ in range(layers)); s.norm = Norm(d); s.head = nn.Linear(d, 4); s.h = heads
    def forward(s, own, pair, m):
        x = s.b(F.hardswish(s.a(own))) * m[..., None].to(own.dtype); B, T = m.shape
        w = s.q(F.hardswish(s.p(pair))).view(B, T, T, len(s.blocks), s.h).permute(3, 0, 4, 1, 2)
        for i, b in enumerate(s.blocks): x = b(x, m, w[i])
        return s.head(s.norm(x))
def inputs(p, L):
    """p (B, T, 24, 2) in units of 100 screen pixels, L (B, T) each stroke's length: what each stroke is, and how each pair lies."""
    lo, hi = p.amin(2), p.amax(2); c, z = (lo + hi) / 2, hi - lo; g = z.amax(-1).clamp(min=.02); lg = torch.log(g); ends = (p[:, :, 0] - p[:, :, -1]).norm(dim=-1)
    own = torch.cat([((p - c[:, :, None]) / g[..., None, None]).flatten(2), torch.stack([lg, torch.log(z[..., 0] + .02), torch.log(z[..., 1] + .02), torch.log(L + .02), ends / g, ends / (L + .02), L / (g * 4), (L < .06).to(p.dtype)], -1)], -1)
    ci, cj = c[:, :, None], c[:, None]; d = cj - ci; gi, gj = g[:, :, None], g[:, None]; r = d.norm(dim=-1)
    li, hii, lj, hj = lo[:, :, None], hi[:, :, None], lo[:, None], hi[:, None]; t = .06
    inn = ((li > lj - t) & (hii < hj + t)).all(-1).to(p.dtype); out = ((lj > li - t) & (hj < hii + t)).all(-1).to(p.dtype)
    apart = torch.maximum(lj - hii, li - hj).clamp(min=0).norm(dim=-1); T = p.shape[1]; o = torch.arange(T, device=p.device).to(p.dtype); q = (o[None] - o[:, None])[None].expand(len(p), T, T)
    pair = torch.stack([(d[..., 0] * 2).clamp(-3, 3), (d[..., 1] * 2).clamp(-3, 3), (r * 2).clamp(max=4), (d[..., 0] / (gi + gj)).clamp(-3, 3), (d[..., 1] / (gi + gj)).clamp(-3, 3), lg[:, None] - lg[:, :, None], inn, out, (apart * 4).clamp(max=4), (q / 4).clamp(-3, 3), (q.abs() <= 1).to(p.dtype), (q == 0).to(p.dtype)], -1)
    return own, pair
def load(fs):
    Z = [np.load(f) for f in fs]; o, off = 0, [np.zeros(1, np.int64)]
    for z in Z: off.append(z["off"][1:] + o); o += z["off"][-1]
    return np.concatenate([z["p"] for z in Z]) / 100, np.concatenate([z["len"] for z in Z]) / 100, np.concatenate([z["y"] for z in Z]).astype(np.int64), np.concatenate(off)
def batch(S, ids, dev, aug, rng):
    P, L, Y, O = S; n = O[np.array(ids) + 1] - O[ids]; T = int(-(-n.max() // 8) * 8); B = len(ids); p = np.zeros((B, T, PTS, 2), np.float32); l = np.zeros((B, T), np.float32); y = np.full((B, T), -100); k = np.arange(T)[None] < n[:, None]
    for i, j in enumerate(ids):
        s = np.arange(O[j], O[j + 1])
        if aug and rng.random() < .2: s = rng.permutation(s)
        p[i, :len(s)], l[i, :len(s)], y[i, :len(s)] = P[s], L[s], Y[s]
    p, l, y, m = (torch.from_numpy(v).to(dev) for v in (p, l, y, k))
    if aug:
        z = torch.exp(torch.randn(B, device=dev) * .28); a = torch.randn(B, device=dev) * .05; f = torch.where(torch.rand(B, T, device=dev) < .25, -1, 1)
        x0, y0 = p[..., 0] * z[:, None, None], p[..., 1] * z[:, None, None]; p = torch.stack([x0 * a.cos()[:, None, None] - y0 * a.sin()[:, None, None], x0 * a.sin()[:, None, None] + y0 * a.cos()[:, None, None]], -1); l = l * z[:, None]
        p = torch.where((f < 0)[..., None, None], p.flip(2), p) + torch.randn_like(p) * .006
    return *inputs(p, l), m, y
if __name__ == "__main__":
    torch.manual_seed(2); rng = np.random.default_rng(2); dev = "mps"; torch.mps.set_per_process_memory_fraction(.06); steps = int(sys.argv[2])
    # Pages with one or a few things on them, beside the whole flowcharts; and a start from an earlier network.
    more = sys.argv[4].split(",") if len(sys.argv) > 4 else []; top = 8e-4 if len(sys.argv) > 3 else 2e-3
    A, E, E2 = load([f"data/s{i}.npz" for i in (1, 2, 3, 4)] + more), load(["data/s_test.npz"]), load(["data/lone_test.npz"]); net = Sorter().to(dev)
    if len(sys.argv) > 3: net.load_state_dict(torch.load(sys.argv[3], map_location=dev)["net"])
    ema = {k: v.detach().clone() for k, v in net.state_dict().items()}; opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=.02)
    print(len(A[3]) - 1, sum(p.numel() for p in net.parameters()) / 1e3, "K", flush=True); sizes = np.diff(A[3]); t0 = time.time(); q = []; run = 0
    def score(E=E):
        keep = {k: v.clone() for k, v in net.state_dict().items()}; net.load_state_dict(ema); net.eval(); C = np.zeros((4, 4), int); whole = n = 0; o = np.argsort(np.diff(E[3]), kind="stable")
        with torch.no_grad():
            for i in range(0, len(o), 64):
                a, b, m, y = batch(E, o[i:i + 64], dev, False, rng); g = net(a, b, m).argmax(-1); ok = y >= 0; np.add.at(C, (y[ok].cpu().numpy(), g[ok].cpu().numpy()), 1); whole += ((g == y) | ~ok).all(1).sum().item(); n += len(y)
        net.load_state_dict(keep); net.train(); return f"strokes {np.trace(C) / C.sum():.4f} drawings {whole / n:.3f} by kind {np.round(np.diag(C) / C.sum(1), 3).tolist()}"
    for i in range(1, steps + 1):
        if not q:
            ids = rng.permutation(len(sizes))
            for j in range(0, len(ids), 4000): s = ids[j:j + 4000]; s = s[np.argsort(sizes[s], kind="stable")]; q += [s[k:k + 48] for k in range(0, len(s), 48)]
            rng.shuffle(q)
        for g in opt.param_groups: g["lr"] = top * min(1, i / 300) * (.5 + .5 * math.cos(math.pi * i / steps)) + 1e-6
        a, b, m, y = batch(A, q.pop(), dev, True, rng)
        with torch.autocast("mps", dtype=torch.bfloat16): h = net(a, b, m)
        loss = F.cross_entropy(h.float().flatten(0, 1), y.flatten()); opt.zero_grad(set_to_none=True); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 1.); opt.step(); torch.mps.synchronize(); d = min(.999, i / (i + 100)); v = net.state_dict()
        with torch.no_grad():
            for k in ema: ema[k].lerp_(v[k], 1 - d)
        run = loss.item() if not run else .98 * run + .02 * loss.item()
        if i % 50 == 0: torch.mps.empty_cache()
        if i % 1000 == 0 or i == steps: print(i, f"{run:.4f}", score(), "| alone", score(E2), f"{time.time() - t0:.0f}s", flush=True); torch.save(dict(net=ema), sys.argv[1])
        elif i % 200 == 0: print(i, f"{run:.4f} {time.time() - t0:.0f}s", flush=True)
