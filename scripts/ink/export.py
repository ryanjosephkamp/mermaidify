"""Writes a trained network for the page: python export.py things.pt|words.pt|sort.pt out.bin

A header in JSON, then the numbers: each dense layer's rows as whole numbers from -127 to 127 with a scale for each
row, and everything small as 32-bit numbers.
"""
import json, struct, sys
import numpy as np, torch
from ink import CHARS
z = torch.load(sys.argv[1], map_location="cpu", weights_only=False); W = {k: v.float().numpy() for k, v in z["net"].items()}; body, T = b"", []
for k, v in W.items():
    if k.endswith("conv.weight"): v = v[:, 0].T   # time first, then channels
    if v.ndim == 2 and "conv" not in k:
        s = np.abs(v).max(1) / 127 + 1e-12; q = np.round(v / s[:, None]).astype(np.int8); data = s.astype("<f4").tobytes() + q.tobytes(); kind = "q"
    else: data = v.astype("<f4").tobytes(); kind = "f"
    T.append([k, kind, list(v.shape), len(body)]); body += data + b"\0" * (-len(data) % 4)
head = dict(tensors=T, **({"names": [str(n) for n in z["names"]]} if "names" in z else {}), **({"chars": CHARS} if "head.weight" in W and W["head.weight"].shape[0] == len(CHARS) + 1 else {})); h = json.dumps(head, separators=(",", ":")).encode(); h += b" " * (-len(h) % 4)
open(sys.argv[2], "wb").write(struct.pack("<I", len(h)) + h + body); print(sys.argv[2], (4 + len(h) + len(body)) // 1024, "KB")
