"""Ink as the page prepares it: a line of writing, middled and sized by its spread, then evenly spaced points."""
import numpy as np
CHARS = " abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789?!.,-'&/+%$#:()"
ID = {c: i + 1 for i, c in enumerate(CHARS)}   # 0 is the blank
STEP = .3   # the space between points, in spreads
def even(s, step):
    """One stroke with points a step apart."""
    s = np.asarray(s, np.float32)
    if len(s) == 1: return s
    d = np.hypot(*np.diff(s, axis=0).T); c = np.r_[0, np.cumsum(d)]
    if c[-1] < step * .5: return s[:1]
    k = np.linspace(0, c[-1], max(2, int(round(c[-1] / step)) + 1)); return np.stack([np.interp(k, c, s[:, 0]), np.interp(k, c, s[:, 1])], 1)
def spread(strokes):
    """The middle height and the spread of the ink's height, by length, so a dot weighs little."""
    y, w = [], []
    for s in strokes:
        s = np.asarray(s, np.float32)
        if len(s) < 2: continue
        d = np.hypot(*np.diff(s, axis=0).T); y.append((s[1:, 1] + s[:-1, 1]) / 2); w.append(d)
    if not y: p = np.concatenate([np.asarray(s, np.float32) for s in strokes]); return float(p[:, 1].mean()), 1.
    y, w = np.concatenate(y), np.concatenate(w) + 1e-6; m = (y * w).sum() / w.sum(); v = np.sqrt((((y - m) ** 2) * w).sum() / w.sum())
    # Writing with no height, such as a dash, is sized by its width.
    x = np.concatenate([np.asarray(s, np.float32)[:, 0] for s in strokes]); return float(m), float(max(v, .02 * (x.max() - x.min()), 1e-3))
def prepare(strokes):
    """xy (n, 2) and pen (n,): 1 where a stroke starts."""
    m, v = spread(strokes); x0 = min(float(np.asarray(s)[:, 0].min()) for s in strokes); xy, pen = [], []
    for s in strokes:
        e = even((np.asarray(s, np.float32) - [x0, m]) / v, STEP); xy.append(e); p = np.zeros(len(e), np.uint8); p[0] = 1; pen.append(p)
    return np.concatenate(xy), np.concatenate(pen)
