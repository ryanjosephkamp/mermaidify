"""One small encoder for ink, used three ways. Kept to plain parts so a page can run it: linear layers, a depthwise
convolution, attention, hard-swish, and a norm that only scales."""
import torch, torch.nn as nn, torch.nn.functional as F
class Norm(nn.Module):
    def __init__(s, d): super().__init__(); s.g = nn.Parameter(torch.ones(d))
    def forward(s, x): return x * s.g * torch.rsqrt(x.pow(2).mean(-1, keepdim=True) + 1e-6)
class Block(nn.Module):
    def __init__(s, d, heads, k=7, ff=2, drop=0.):
        super().__init__(); s.h = heads
        s.n0, s.n1, s.n2 = Norm(d), Norm(d), Norm(d)
        s.conv = nn.Conv1d(d, d, k, padding=k // 2, groups=d) if k else None; s.mix = nn.Linear(d, d) if k else None
        s.qkv, s.out = nn.Linear(d, 3 * d), nn.Linear(d, d)
        s.up, s.down = nn.Linear(d, ff * d), nn.Linear(ff * d, d); s.drop = drop
    def forward(s, x, m, bias=None):
        B, T, D = x.shape; f = m[..., None].to(x.dtype); dr = lambda y: F.dropout(y, s.drop, s.training)
        if s.conv is not None:
            x = x + dr(s.mix(F.hardswish(s.conv((s.n0(x) * f).transpose(1, 2)).transpose(1, 2))))
        q, k, v = s.qkv(s.n1(x)).view(B, T, 3, s.h, D // s.h).permute(2, 0, 3, 1, 4)
        a = (~m)[:, None, None, :].to(x.dtype) * -1e4
        if bias is not None: a = a + bias
        y = F.scaled_dot_product_attention(q, k, v, attn_mask=a.expand(B, s.h, T, T))
        x = x + dr(s.out(y.transpose(1, 2).reshape(B, T, D)))
        x = x + dr(s.down(F.hardswish(s.up(s.n2(x)))))
        return x * f
class Encoder(nn.Module):
    def __init__(s, inp, d, layers, heads, k=7, ff=2, drop=0.):
        super().__init__(); s.inp = nn.Linear(inp, d); s.blocks = nn.ModuleList(Block(d, heads, k, ff, drop) for _ in range(layers)); s.norm = Norm(d)
    def forward(s, x, m, bias=None):
        x = s.inp(x) * m[..., None].to(x.dtype)
        for b in s.blocks: x = b(x, m, bias)
        return s.norm(x)
class Things(nn.Module):
    """A drawing, one token a point, to one of the things."""
    def __init__(s, n, d=192, layers=6, heads=4, drop=.05):
        super().__init__(); s.enc = Encoder(FEAT, d, layers, heads, 7, 2, drop); s.att = nn.Linear(d, 1); s.head = nn.Linear(2 * d, n)
    def forward(s, x, m):
        h = s.enc(x, m); a = s.att(h)[..., 0].masked_fill(~m, -1e4).softmax(-1)
        f = m[..., None].to(h.dtype); mean = (h * f).sum(1) / f.sum(1)
        return s.head(torch.cat([(h * a[..., None]).sum(1), mean], -1))
FEAT = 4 + 2 + 24
def feats(xy, pen, end):
    """xy in 0..1, centered on 0.5. Position, step from the last point, pen marks, and waves of the position."""
    d = torch.zeros_like(xy); d[:, 1:] = xy[:, 1:] - xy[:, :-1]
    c = xy - .5; w = [c * 2, d * 4, pen[..., None], end[..., None]]
    for f in (3.14159265, 6.2831853, 12.5663706): w += [torch.sin(c * f), torch.cos(c * f)]
    for f in (25.1327412, 50.2654825, 100.530965): w += [torch.sin(c * f), torch.cos(c * f)]
    return torch.cat(w, -1)
