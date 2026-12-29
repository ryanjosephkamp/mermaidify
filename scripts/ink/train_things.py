"""Trains the network that knows things: python train_things.py data/things.npz things.pt [epochs]"""
import math, sys, time
import numpy as np, torch, torch.nn.functional as F
from net import Things, feats
torch.manual_seed(1); rng = np.random.default_rng(1); dev = "mps"; torch.mps.set_per_process_memory_fraction(.12)
Z = np.load(sys.argv[1]); XY, PEN, OFF, LAB = Z["xy"].astype(np.float32) / 255, Z["pen"], Z["off"], Z["lab"].astype(np.int64)
EPOCHS = float(sys.argv[3]) if len(sys.argv) > 3 else 10; N = len(LAB); L = np.diff(OFF); C = int(LAB.max()) + 1
test = np.zeros(N, bool)
for c in range(C): i = np.where(LAB == c)[0]; test[i[-len(i) // 20:]] = True   # the last twentieth of each thing is never trained on
tr, te = np.where(~test & (L <= 160))[0], np.where(test & (L <= 160))[0]; print("train", len(tr), "test", len(te), flush=True)
def batch(ids, aug):
    l = L[ids]; T = int(-(-l.max() // 8) * 8); B = len(ids)
    k = np.arange(T)[None] < l[:, None]; at = (OFF[ids][:, None] + np.arange(T)[None])[k]
    xy = np.zeros((B, T, 2), np.float32); pen = np.zeros((B, T), np.float32); xy[k] = XY[at]; pen[k] = PEN[at]
    xy, pen, m = torch.from_numpy(xy).to(dev), torch.from_numpy(pen).to(dev), torch.from_numpy(k).to(dev)
    if aug:
        # A drawing half made: some lose their last strokes.
        cut = torch.from_numpy((rng.random(B) < .15)).to(dev); ns = pen.sum(1, keepdim=True); s = pen.cumsum(1)
        keep = torch.where(cut[:, None], s <= torch.clamp((ns * (0.5 + .5 * torch.rand_like(ns))).ceil(), min=1), torch.ones_like(m)); m = m & keep
        a = torch.randn(B, device=dev) * .12; sx, sy = 1 + torch.randn(B, device=dev) * .1, 1 + torch.randn(B, device=dev) * .1; sh = torch.randn(B, device=dev) * .08
        c = xy - .5; x, y = c[..., 0] * sx[:, None], c[..., 1] * sy[:, None]; x = x + sh[:, None] * y
        xy = torch.stack([x * a.cos()[:, None] - y * a.sin()[:, None], x * a.sin()[:, None] + y * a.cos()[:, None]], -1) + .5 + torch.randn_like(xy) * .008
    # Middle it and make its longer side 1, as the page does.
    big = torch.where(m[..., None], xy, torch.full_like(xy, -9)).amax(1); small = torch.where(m[..., None], xy, torch.full_like(xy, 9)).amin(1)
    xy = (xy - ((big + small) / 2)[:, None]) / (big - small).amax(-1).clamp(min=.05)[:, None, None] + .5
    f = m.float(); end = torch.zeros_like(pen); end[:, :-1] = pen[:, 1:] * f[:, 1:]; end[torch.arange(B, device=dev), m.sum(1) - 1] = 1
    return feats(xy, pen, end) * f[..., None], m, torch.from_numpy(LAB[ids]).to(dev)
def batches(ids, bs):
    ids = rng.permutation(ids); out = []
    for i in range(0, len(ids), bs * 60):
        s = ids[i:i + bs * 60]; s = s[np.argsort(L[s], kind="stable")]; j = 0
        while j < len(s):
            # Long drawings go in smaller batches, so no batch holds more than 18,000 points.
            b = bs
            while b * L[s[min(len(s), j + b) - 1]] > 18000: b = int(b * .85)
            out.append(s[j:j + b]); j += b
    rng.shuffle(out); return out
net = Things(C, 176, 5).to(dev); ema = {k: v.detach().clone() for k, v in net.state_dict().items()}; print(sum(p.numel() for p in net.parameters()) / 1e6, "M", flush=True)
BS = 512; steps = int(EPOCHS * len(tr) / BS); LR = 1.8e-3
opt = torch.optim.AdamW(net.parameters(), LR, weight_decay=.03, betas=(.9, .98))
def score():
    keep = {k: v.clone() for k, v in net.state_dict().items()}; net.load_state_dict(ema); net.eval(); one = three = n = 0
    with torch.no_grad():
        for s in batches(te[::3], 1024):
            x, m, y = batch(s, False); top = net(x, m).topk(3).indices; one += (top[:, 0] == y).sum().item(); three += (top == y[:, None]).any(1).sum().item(); n += len(s)
    net.load_state_dict(keep); net.train(); return one / n, three / n
i, t0, run = 0, time.time(), 0.; q = []
while i < steps:
    if not q: q = batches(tr, BS)
    lr = LR * min(1, (i + 1) / 600) * (.5 + .5 * math.cos(math.pi * i / steps)) + 1e-6
    for g in opt.param_groups: g["lr"] = lr
    x, m, y = batch(q.pop(), True); 
    with torch.autocast("mps", dtype=torch.bfloat16): out = net(x, m)
    loss = F.cross_entropy(out.float(), y, label_smoothing=.05)
    opt.zero_grad(set_to_none=True); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 1.); opt.step(); i += 1
    torch.mps.synchronize()   # keeps the work queue, and so the memory, short
    if i % 50 == 0: torch.mps.empty_cache()
    d = min(.999, i / (i + 100)); v = net.state_dict()
    with torch.no_grad():
        for k in ema: ema[k].lerp_(v[k], 1 - d)
    if i % 100 == 0: run = loss.item() if not run else .9 * run + .1 * loss.item()
    if i % 500 == 0: print(i, round(run, 3), f'{torch.mps.driver_allocated_memory() / 1e9:.1f} GB', f'{time.time() - t0:.0f}s', flush=True)
    if i % 1000 == 0 or i == steps:
        a, b = score(); print(f"{i}/{steps} loss {run:.3f} top1 {a:.4f} top3 {b:.4f} {time.time() - t0:.0f}s", flush=True)
        torch.save(dict(net=ema, names=list(Z["names"])), sys.argv[2])
