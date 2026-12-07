#!/usr/bin/env python3
"""Auto's features: the numbers the page's Auto reads from a photo's preview (lumina-core `autoStatsOf`).

One definition, two copies: this file (numpy, what `auto_fit.py` fits on) and `autoStatsOf` in
`design/handoff/lumina-cull/lumina-core-v4.js` (what the page runs). `Tools/parity/tests/test_auto.py` holds
them equal on the same pixels through the fixture `auto-fixture.json`.

Input: an sRGB 8-bit picture W = 160 wide (the page draws the thumbnail into a 160 px canvas), RGBA or RGB.
Everything is on encoded values in 0 … 1 unless it says linear.

  Y      0.2126 R + 0.7152 G + 0.0722 B
  q(f)   nearest rank on sorted Y: S[min(N − 1, floor(f · N))]
  clipHi share of Y ≥ 0.985, clipLo share of Y ≤ 0.02
  mx     max(R, G, B) per pixel; mx99 its q(0.99)
  sat    (max − min) / max(max, 0.02) per pixel; satMean its mean; sat50 its median
  centre the middle half of the width and of the height: its median Y
  top / bottom  the upper and the lower third: median Y each
  subj   8 × 8 cells, each the mean |4·Y − neighbours| (Y in 0 … 255); cells ≥ 0.45 × the sharpest cell are
         "where the detail is"; subj = median Y over those cells' pixels, subjShare = their share of the frame
  skin   pixels with Cb in 77 … 127 and Cr in 133 … 173 (BT.601, 8-bit) and Y in 0.08 … 0.95:
         skinShare, skinY = their median Y (0 when the share is under 1 %)
  dark   min(R, G, B) per pixel, then the minimum over each 5 × 5 block (blocks from the top left, the ragged
         edge dropped); dark50 = the blocks' median (haze lifts it)
  r, g, b  means over mid-tone pixels (0.15 < Y < 0.85, max < 0.97), as before
"""
import json
import math
import sys

import numpy as np

W = 160
QS = (0.01, 0.05, 0.10, 0.25, 0.50, 0.75, 0.90, 0.95, 0.99)
QN = ("p01", "p05", "p10", "p25", "med", "p75", "p90", "p95", "p99")


def _q(sorted_v, f):
    n = len(sorted_v)
    return float(sorted_v[min(n - 1, int(math.floor(f * n)))]) if n else 0.0


def stats_of(rgb):
    """rgb: H × W × 3 (or 4) uint8. Returns the feature dict (plain floats)."""
    a = np.asarray(rgb)[..., :3].astype(np.float64) / 255.0
    H, Wd, _ = a.shape
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    Y = 0.2126 * R + 0.7152 * G + 0.0722 * B
    N = H * Wd
    S = np.sort(Y.ravel())
    st = {n: _q(S, f) for n, f in zip(QN, QS)}
    st["mean"] = float(Y.mean())
    st["clipHi"] = float((Y >= 0.985).sum() / N)
    st["clipLo"] = float((Y <= 0.02).sum() / N)
    mx = a.max(axis=2)
    mn = a.min(axis=2)
    st["mx99"] = _q(np.sort(mx.ravel()), 0.99)
    sat = (mx - mn) / np.maximum(mx, 0.02)
    st["satMean"] = float(sat.mean())
    st["sat50"] = _q(np.sort(sat.ravel()), 0.5)
    x0, x1, y0, y1 = Wd // 4, Wd - Wd // 4, H // 4, H - H // 4
    st["centre"] = _q(np.sort(Y[y0:y1, x0:x1].ravel()), 0.5)
    t = max(1, H // 3)
    st["top"] = _q(np.sort(Y[:t].ravel()), 0.5)
    st["bottom"] = _q(np.sort(Y[H - t:].ravel()), 0.5)
    # where the detail is
    L = Y * 255.0
    lap = np.zeros_like(L)
    lap[1:-1, 1:-1] = np.abs(4 * L[1:-1, 1:-1] - L[1:-1, :-2] - L[1:-1, 2:] - L[:-2, 1:-1] - L[2:, 1:-1])
    Gd = 8
    cells = np.zeros((Gd, Gd))
    box = []
    for gy in range(Gd):
        for gx in range(Gd):
            xa, xb = (gx * Wd) // Gd, ((gx + 1) * Wd) // Gd
            ya, yb = (gy * H) // Gd, ((gy + 1) * H) // Gd
            cells[gy, gx] = lap[ya:yb, xa:xb].sum() / max(1, (xb - xa) * (yb - ya))
            box.append((ya, yb, xa, xb))
    thr = cells.max() * 0.45
    sel = np.zeros((H, Wd), bool)
    for i, (ya, yb, xa, xb) in enumerate(box):
        if cells[i // Gd, i % Gd] >= thr:
            sel[ya:yb, xa:xb] = True
    st["subj"] = _q(np.sort(Y[sel]), 0.5) if sel.any() else st["med"]
    st["subjShare"] = float(sel.sum() / N)
    # skin
    r8, g8, b8 = R * 255, G * 255, B * 255
    cb = 128 - 0.168736 * r8 - 0.331264 * g8 + 0.5 * b8
    cr = 128 + 0.5 * r8 - 0.418688 * g8 - 0.081312 * b8
    sk = (cb >= 77) & (cb <= 127) & (cr >= 133) & (cr <= 173) & (Y > 0.08) & (Y < 0.95)
    st["skinShare"] = float(sk.sum() / N)
    st["skinY"] = _q(np.sort(Y[sk]), 0.5) if st["skinShare"] >= 0.01 else 0.0
    # dark channel
    bh, bw = H // 5, Wd // 5
    d = mn[:bh * 5, :bw * 5].reshape(bh, 5, bw, 5).min(axis=(1, 3))
    st["dark50"] = _q(np.sort(d.ravel()), 0.5)
    mid = (Y > 0.15) & (Y < 0.85) & (mx < 0.97)
    n = int(mid.sum())
    st["r"] = float(R[mid].sum() / n) if n else 0.5
    st["g"] = float(G[mid].sum() / n) if n else 0.5
    st["b"] = float(B[mid].sum() / n) if n else 0.5
    return st


def load_160(path):
    """A preview JPEG as the page sees it: upright is not needed (the stats that use position are computed on the
    stored frame, as the page's thumbnail is before CSS turns it), 160 px wide."""
    from PIL import Image
    im = Image.open(path).convert("RGB")
    h = max(1, round(W * im.height / im.width))
    return np.asarray(im.resize((W, h), Image.BILINEAR, reducing_gap=2.0))


if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(p, json.dumps(stats_of(load_160(p))))
