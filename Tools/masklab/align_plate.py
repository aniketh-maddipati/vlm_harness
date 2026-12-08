#!/usr/bin/env python3
"""Aligned plate: Skim's clean plate for a camera that moves. Measures only; the app's half is a later change.

    python align_plate.py FRAMES_DIR HOLES_DIR OUT_DIR [--grow 3] [--take 5] [--reach 45]

SkimPlate fills the hole with the median of the clip's own frames where the shape isn't, which holds only for a still
camera. Here each frame t gets its own plate: other frames s (nearest first, spread out to --reach frames away) are
warped onto t by the homography between them (ORB features off the holes, RANSAC), and each hole pixel takes the
median of the first --take warped frames that show it (not in their own hole, inside their frame). A pan, a tilt, a
zoom and a hand-held drift are all one homography on a distant background; near things with parallax are not, which
the score shows. What no frame shows stays a hole: OUT_DIR/left/<n>.png (white where it couldn't fill), for an
inpainter to finish (LaMa through IOPaint in the lab), and the share of the hole left is the flag a user would see.

Writes OUT_DIR/frames/<n:05d>.png (the frame, filled where it could be), OUT_DIR/left/<n:05d>.png and
OUT_DIR/plate.json (per frame: hole px, left px, frames used, homographies that failed). The idea is FGVC's (Gao et
al. 2020: borrow the background along the motion); nothing is taken from its code.
"""
import argparse, json, os, re, sys, time

import cv2
import numpy as np

FRAME = re.compile(r"^(\d+)\.(png|jpe?g)$", re.IGNORECASE)


def listing(d):
    return {int(m.group(1)): os.path.join(d, f) for f in os.listdir(d) if (m := FRAME.match(f))}


def offsets(reach):
    """Frames to borrow from, nearest first and spread out: ±1, ±2, ±3, ±5, ±8, … up to `reach`."""
    out, k, step = [], 1, 1
    while k <= reach:
        out += [k, -k]
        k += step
        if k > 3:
            step = max(1, int(k * 0.5))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("frames")
    ap.add_argument("holes")
    ap.add_argument("out")
    ap.add_argument("--grow", type=int, default=3, help="px the hole is grown by, so the object's edge is never copied")
    ap.add_argument("--take", type=int, default=5, help="warped frames whose median fills a pixel")
    ap.add_argument("--reach", type=int, default=45, help="farthest frame borrowed from")
    ap.add_argument("--min-inliers", type=int, default=25)
    a = ap.parse_args()
    fr, ho = listing(a.frames), listing(a.holes)
    keys = sorted(k for k in fr if k in ho)
    if not keys:
        sys.exit("align_plate: no frames with holes")
    os.makedirs(os.path.join(a.out, "frames"), exist_ok=True)
    os.makedirs(os.path.join(a.out, "left"), exist_ok=True)
    t0 = time.perf_counter()
    img = {k: cv2.imread(fr[k], cv2.IMREAD_COLOR) for k in keys}
    h, w = img[keys[0]].shape[:2]
    kern = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * a.grow + 1, 2 * a.grow + 1))
    hole = {}
    for k in keys:
        m = cv2.imread(ho[k], cv2.IMREAD_GRAYSCALE)
        if m.shape != (h, w):
            m = cv2.resize(m, (w, h), interpolation=cv2.INTER_NEAREST)
        hole[k] = cv2.dilate((m >= 128).astype(np.uint8), kern) > 0
    # features once a frame, off the hole (grown more: the object's own motion must not vote)
    orb = cv2.ORB_create(nfeatures=3000, fastThreshold=10)
    big = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
    feats = {}
    for k in keys:
        g = cv2.cvtColor(img[k], cv2.COLOR_BGR2GRAY)
        allow = (cv2.dilate(hole[k].astype(np.uint8), big) == 0).astype(np.uint8) * 255
        feats[k] = orb.detectAndCompute(g, allow)
    bf = cv2.BFMatcher(cv2.NORM_HAMMING)
    cache = {}

    def homography(s, t):
        """Maps frame s onto frame t; None when too few features agree."""
        if (s, t) in cache:
            return cache[(s, t)]
        (ks, ds), (kt, dt) = feats[s], feats[t]
        H = None
        if ds is not None and dt is not None and len(ks) >= 8 and len(kt) >= 8:
            good = [m for m, n in (p for p in bf.knnMatch(ds, dt, k=2) if len(p) == 2) if m.distance < 0.8 * n.distance]
            if len(good) >= a.min_inliers:
                src = np.float32([ks[m.queryIdx].pt for m in good])
                dst = np.float32([kt[m.trainIdx].pt for m in good])
                H, inl = cv2.findHomography(src, dst, cv2.RANSAC, 3.0)
                if H is None or int(inl.sum()) < a.min_inliers:
                    H = None
        cache[(s, t)] = H
        return H

    offs = offsets(a.reach)
    log = {}
    for t in keys:
        need = hole[t]
        n_hole = int(need.sum())
        stack, have, used, failed = [], np.zeros((h, w), np.int32), 0, 0
        if n_hole:
            ys, xs = np.nonzero(need)
            vals = np.zeros((a.take, n_hole, 3), np.float32)
            cnt = np.zeros(n_hole, np.int32)
            for o in offs:
                s = t + o
                if s not in img:
                    continue
                H = homography(s, t)
                if H is None:
                    failed += 1
                    continue
                warped = cv2.warpPerspective(img[s], H, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
                ok = cv2.warpPerspective((~hole[s]).astype(np.uint8) * 255, H, (w, h), flags=cv2.INTER_NEAREST,
                                         borderMode=cv2.BORDER_CONSTANT, borderValue=0)[ys, xs] == 255
                take = ok & (cnt < a.take)
                if take.any():
                    idx = np.nonzero(take)[0]
                    vals[cnt[idx], idx] = warped[ys[idx], xs[idx]]
                    cnt[idx] += 1
                    used += 1
                if (cnt >= a.take).all():
                    break
            out = img[t].copy()
            filled = cnt > 0
            if filled.any():
                v = vals[:, filled]                       # take × n × 3
                c = cnt[filled]
                v = np.where((np.arange(a.take)[:, None] < c[None, :])[..., None], v, np.nan)
                out[ys[filled], xs[filled]] = np.clip(np.nanmedian(v, axis=0), 0, 255).astype(np.uint8)
            left = np.zeros((h, w), np.uint8)
            left[ys[~filled], xs[~filled]] = 255
        else:
            out, left = img[t], np.zeros((h, w), np.uint8)
        cv2.imwrite(os.path.join(a.out, "frames", f"{t:05d}.png"), out)
        cv2.imwrite(os.path.join(a.out, "left", f"{t:05d}.png"), left)
        log[t] = {"hole": n_hole, "left": int((left > 0).sum()), "used": used, "failed": failed}
    total = time.perf_counter() - t0
    hole_px = sum(v["hole"] for v in log.values())
    left_px = sum(v["left"] for v in log.values())
    json.dump({"frames": len(keys), "seconds": round(total, 2), "fps": round(len(keys) / total, 2),
               "left_share": round(left_px / hole_px, 4) if hole_px else 0, "per_frame": log},
              open(os.path.join(a.out, "plate.json"), "w"))
    print(f"{len(keys)} frames, {total:.1f} s, left {left_px / max(1, hole_px):.1%} of the hole")


if __name__ == "__main__":
    main()
