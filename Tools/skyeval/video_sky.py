"""Blue skies on video, measured (research tool, never shipped). Evidence in ~/LuminaEvidence/video/sky/.

How much of a "blown" sky is really gone, and how much only looks gone because the Rec.709 view clips it, over the
whole clip; then the steady sky mask (masklab-skyclip: the app's stills finder per frame, held steady by
Lumina/Sets/Video/SkimSky.swift) scored against hand labels; then the sky grade and the fill as renders.

Steps (each reads what the one before wrote under --root/<clip>/):

  prep     ffmpeg decodes the clip at the proxy size (960 px long edge) with NO range expansion, so every value is the
           camera's own code / 1023. Per frame it writes
             display/<n>.jpg  what a viewer sees: S-Log3 through the look's video base (the sliders worker's
                              LookMath.videoBase: Sony's S-Log3 curve and S-Gamut3.Cine matrix, then Skim's SL3T tone
                              table, which reaches white at S-Log3 code 0.719, scene light 3.0); Rec.709 as recorded
                              (narrow range: code 64 = black, 940 = white).
             peak/<n>.png     16-bit: the largest channel's camera code (×64), for the source ceiling.
             over/<n>.png     8-bit: 255 where any channel is past the view's white (S-Log3: scene light after the
                              matrix ≥ 3.0; Rec.709: code ≥ 940, the super-whites 940 … 1019 the camera keeps).
  mask     masklab-skyclip on display/ → raw/ (today's per-frame finder), open/, steady/, clip.json
  measure  the source ceiling (the code a channel piles up at: the camera's own clip), then per frame inside the
           steady sky: share past the view's white, share clipped in the source. Recoverable = past white but not
           clipped in the source.
  sheet    contact sheet: display, the three masks, the classes.

  python Tools/skyeval/video_sky.py prep /Volumes/T7/friend_test_log/C4958.MP4 --transfer slog3
  python Tools/skyeval/video_sky.py mask C4958
  python Tools/skyeval/video_sky.py measure C4958 [C4866 …]
"""
import argparse
import glob
import json
import os
import subprocess
import sys

import numpy as np
from PIL import Image

ROOT = os.path.expanduser("~/LuminaEvidence/video/sky")
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
SKYCLIP = os.path.join(ROOT, "build", "masklab-skyclip")
LONG = 960

# ---- the look's video base (LookMath.videoBase, claude/video-sliders-7e69fa: the sliders worker's; repeated here) ----
SGC_TO_709 = np.array([[1.626947409729, -0.54013853887, -0.086808870859],
                       [-0.178515527115, 1.417940927464, -0.239425400349],
                       [-0.044436115009, -0.195919966172, 1.240356081181]])
VIDEO_TONE = np.array([0.0000, 0.0225, 0.0459, 0.0709, 0.0984, 0.1292, 0.1631, 0.1996, 0.2387, 0.2810, 0.3268,
                       0.3766, 0.4301, 0.4876, 0.5500, 0.6167, 0.6851, 0.7530, 0.8170, 0.8740, 0.9223, 0.9604,
                       0.9866, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000])
SLOG3_CUT = 171.2102946929


def slog3_to_linear(v):
    c = v * 1023
    return np.where(c >= SLOG3_CUT, 10 ** ((c - 420) / 261.5) * 0.19 - 0.01, (c - 95) * 0.01125 / (SLOG3_CUT - 95))


def linear_to_slog3(x):
    x = np.asarray(x, dtype=np.float64)
    return np.where(x >= 0.01125, (420 + np.log10((np.maximum(x, 0.01125) + 0.01) / 0.19) * 261.5) / 1023,
                    (x * (SLOG3_CUT - 95) / 0.01125 + 95) / 1023)


def tone(x):
    """Scene light (grey 0.18) → the view's sRGB-encoded value, Skim's SL3T indexed by S-Log3 code."""
    n = len(VIDEO_TONE) - 1
    p = np.clip(linear_to_slog3(x), 0, 1) * n
    i = np.minimum(n - 1, np.floor(p).astype(int))
    f = p - i
    return VIDEO_TONE[i] + (VIDEO_TONE[i + 1] - VIDEO_TONE[i]) * f


# Where the view reaches white: SL3T is 1.0 from index 23 of 32 on.
WHITE_CODE = 23 / 32
WHITE_LINEAR = float(slog3_to_linear(np.array(WHITE_CODE)))


def slog3_scene(code):
    """code (…, 3) → scene light after the gamut matrix (Rec.709 primaries, grey 0.18)."""
    return slog3_to_linear(code) @ SGC_TO_709.T


def view(code, transfer):
    """code/1023 (…, 3) → (display sRGB-encoded 0…1, past the view's white: bool)."""
    if transfer == "slog3":
        lin = slog3_scene(code)
        return np.clip(tone(lin), 0, 1), (lin >= WHITE_LINEAR).any(-1)
    e = (code * 1023 - 64) / 876
    return np.clip(e, 0, 1), (code * 1023 >= 940 - 0.5).any(-1)


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height,r_frame_rate,nb_frames,duration,pix_fmt,color_transfer", "-of", "json", path],
                         capture_output=True, text=True, check=True).stdout
    return json.loads(out)["streams"][0]


def frames(path, w, h, step=1, start=None, seconds=None):
    """Yields code/1023 float32 frames (h, w, 3) decoded with no range expansion."""
    vf = f"scale={w}:{h}:flags=area:in_range=pc:out_range=pc:in_color_matrix=bt709:out_color_matrix=bt709,format=rgb48le"
    if step > 1:
        vf = f"select='not(mod(n\\,{step}))'," + vf
    cmd = ["ffmpeg", "-v", "error"]
    if start:
        cmd += ["-ss", str(start)]
    cmd += ["-i", path]
    if seconds:
        cmd += ["-t", str(seconds)]
    cmd += ["-vf", vf, "-vsync", "0", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    size = w * h * 3 * 2
    while True:
        buf = p.stdout.read(size)
        if len(buf) < size:
            break
        yield (np.frombuffer(buf, np.uint16).reshape(h, w, 3).astype(np.float32) / 65535.0)
    p.wait()


def clip_dir(stem):
    return os.path.join(ROOT, stem)


def cmd_prep(a):
    info = probe(a.clip)
    W, H = int(info["width"]), int(info["height"])
    w = LONG if W >= H else round(LONG * W / H / 2) * 2
    h = round(w * H / W / 2) * 2
    stem = os.path.splitext(os.path.basename(a.clip))[0]
    d = clip_dir(a.name or stem)
    for sub in ("display", "peak", "over"):
        os.makedirs(os.path.join(d, sub), exist_ok=True)
    n = 0
    for code in frames(a.clip, w, h, a.step, a.start, a.seconds):
        disp, over = view(code, a.transfer)
        Image.fromarray((disp * 255 + 0.5).astype(np.uint8)).save(os.path.join(d, "display", f"{n:06d}.jpg"), quality=95)
        peak = np.round(code.max(-1) * 1023 * 64).astype(np.uint16)
        Image.fromarray(peak).save(os.path.join(d, "peak", f"{n:06d}.png"))
        Image.fromarray((over * 255).astype(np.uint8)).save(os.path.join(d, "over", f"{n:06d}.png"))
        n += 1
    fps = info.get("r_frame_rate", "0/1").split("/")
    meta = {"clip": a.clip, "transfer": a.transfer, "frames": n, "step": a.step, "start": a.start, "seconds": a.seconds,
            "size": [w, h], "source": [W, H], "fps": float(fps[0]) / max(1.0, float(fps[1])), "pix_fmt": info.get("pix_fmt"),
            "whiteLinear": WHITE_LINEAR if a.transfer == "slog3" else None}
    json.dump(meta, open(os.path.join(d, "meta.json"), "w"), indent=1)
    print(f"{stem}: {n} frames {w}×{h} → {d}")


def cmd_mask(a):
    for stem in a.clips:
        d = clip_dir(stem)
        subprocess.run([SKYCLIP, os.path.join(d, "display"), os.path.join(d, "mask")], check=True)


def load(path):
    return np.asarray(Image.open(path))


SPREAD = 6   # codes: the proxy's area scaling and 4:2:x chroma spread a clipped pile over a few codes


def ceiling(d, n, floor=700):
    """The source's clip: the highest code above `floor` (the view's white: a pile-up under it is a flat wall, not a
    clip) where the brightest channel piles up (a local peak of the
    5-code smoothed histogram holding ≥ 0.05 % of the pixels). The a7 III's Rec.709 piles up at 968 … 973, the
    a7S III's at 982 … 987 (super-whites past 940). None when nothing piles up: the clip never reached its ceiling."""
    hist = np.zeros(1026, np.int64)
    for i in range(0, n, max(1, n // 60)):
        p = load(os.path.join(d, "peak", f"{i:06d}.png")).astype(np.int64) // 64
        hist += np.bincount(np.clip(p, 0, 1025).ravel(), minlength=hist.size)[:hist.size]
    total = hist.sum()
    top = int(np.nonzero(hist)[0].max())
    s = np.convolve(hist, np.ones(5), mode="same")
    for c in range(min(top, 1020), floor, -1):
        win = s[max(0, c - 8):c + 9]
        if s[c] >= win.max() and s[c] >= 0.0005 * total:
            return c, top, hist
    return None, top, hist


def cmd_measure(a):
    rows = []
    for stem in a.clips:
        d = clip_dir(stem)
        meta = json.load(open(os.path.join(d, "meta.json")))
        cj = json.load(open(os.path.join(d, "mask", "clip.json")))
        n = meta["frames"]
        ceil, top, _ = ceiling(d, n, 735 if meta["transfer"] == "slog3" else 930)
        per = []
        for i in range(n):
            sky = load(os.path.join(d, "mask", "steady", f"{i:06d}.png")) >= 128
            if sky.sum() == 0:
                per.append(None)
                continue
            over = load(os.path.join(d, "over", f"{i:06d}.png")) >= 128
            peak = load(os.path.join(d, "peak", f"{i:06d}.png")).astype(np.int64) // 64
            gone = peak >= (ceil - SPREAD) if ceil is not None else np.zeros_like(over)
            s = sky.sum()
            per.append({"sky": float(s / sky.size), "over": float((over & sky).sum() / s), "gone": float((gone & sky).sum() / s),
                        "recoverable": float((over & ~gone & sky).sum() / s)})
        have = [p for p in per if p]
        agg = lambda k: float(np.mean([p[k] for p in have])) if have else None
        over_m, gone_m, rec_m = agg("over"), agg("gone"), agg("recoverable")
        row = {"clip": stem, "transfer": meta["transfer"], "frames": n, "framesWithSky": len(have), "hasSky": cj["hasSky"],
               "ceilingCode": ceil, "topCode": top, "skyShare": agg("sky"), "skyPastWhite": over_m, "skyClippedInSource": gone_m,
               "skyRecoverable": rec_m, "recoverableOfPastWhite": (rec_m / over_m) if over_m else None}
        json.dump({"summary": row, "frames": per}, open(os.path.join(d, "measure.json"), "w"), indent=1)
        rows.append(row)
        f = lambda v: "–" if v is None else f"{100 * v:.1f}%"
        print(f"{stem:44s} {meta['transfer']:5s} sky {f(row['skyShare'])} past-white {f(over_m)} clipped-in-source {f(gone_m)} "
              f"recoverable {f(rec_m)} ({f(row['recoverableOfPastWhite'])} of past-white) ceiling {ceil} top {top}")
    if a.out:
        json.dump(rows, open(a.out, "w"), indent=1)


# ---- labels and scores -------------------------------------------------------------------------------------------
#
# A label is the true sky on one proxy frame, ~/LuminaEvidence/video/sky/labels/<clip>/<n>.png (255 sky), the mask
# lab's format. They are made with `label` from seeds drawn by eye on the frame (labels/<clip>/seeds.json:
# {"<n>": {"sky": [[[x, y], …], …], "ground": [[[x, y], …], …]}}, polygons in proxy pixels): every pixel inside a sky
# polygon is sky, inside a ground polygon not, and the band left between them goes to whichever side the random walker
# on the frame's colour reaches first (scikit-image), so the edge follows the picture. Clouds are sky (Lightroom's
# Select Sky takes them); distant hills in haze, water and snow are not: that is where the seeds decide the leak.

HAZE_L, HAZE_C = 55.0, 14.0   # a bright, nearly grey pixel that is not sky: what the colour finder takes for sky


def lab(rgb8):
    sys.path.insert(0, os.path.join(REPO, "Tools", "parity"))
    from skimage.color import rgb2lab
    return rgb2lab(rgb8.astype(np.float64) / 255)


def cmd_label(a):
    from PIL import ImageDraw
    from skimage.segmentation import random_walker
    for stem in a.clips:
        ld = os.path.join(ROOT, "labels", stem)
        seeds = json.load(open(os.path.join(ld, "seeds.json")))
        for key, s in seeds.items():
            if key.startswith("_"):
                continue
            n = int(key)
            img = np.asarray(Image.open(os.path.join(clip_dir(stem), "display", f"{n:06d}.jpg")).convert("RGB"))
            h, w = img.shape[:2]
            marks = Image.new("L", (w, h), 0)
            dr = ImageDraw.Draw(marks)
            for poly in s.get("ground", []):
                dr.polygon([tuple(p) for p in poly], fill=2)
            for poly in s.get("sky", []):
                dr.polygon([tuple(p) for p in poly], fill=1)
            m = np.asarray(marks).astype(np.int32)
            L = lab(img)
            feat = np.stack([L[..., 0] / 100, L[..., 1] / 60, L[..., 2] / 60], -1)
            # Half size for the walker, then the band is read back at full size (nearest): the seeds are most of the frame.
            small = feat[::2, ::2]
            ms = m[::2, ::2]
            if (ms == 1).any() and (ms == 2).any():
                r = random_walker(small, ms, beta=300, mode="cg_j", channel_axis=-1)
                full = np.kron(r, np.ones((2, 2), int))[:h, :w]
            else:
                full = np.where(ms.any() and (ms == 1).any(), 1, 2) * np.ones((h, w), int)
            out = np.where(m == 1, 1, np.where(m == 2, 2, full)) == 1
            Image.fromarray((out * 255).astype(np.uint8)).save(os.path.join(ld, f"{n:06d}.png"))
            print(f"{stem} {n}: sky {out.mean() * 100:.1f}% (seeded {(m == 1).mean() * 100:.0f}% sky, {(m == 2).mean() * 100:.0f}% ground)")


def shifted(m, dx, dy):
    """m moved so content at (x, y) lands at (x + dx, y + dy) (rounded); pixels moved in from outside are None-marked
    by the second array."""
    h, w = m.shape
    dx, dy = int(round(dx)), int(round(dy))
    out = np.zeros_like(m)
    valid = np.zeros(m.shape, bool)
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = m[ys, xs]
    valid[yd, xd] = True
    return out, valid


def cmd_score(a):
    sys.path.insert(0, os.path.join(REPO, "Tools", "masklab"))
    import score as ms
    rows = []
    for stem in a.clips:
        d = clip_dir(stem)
        cj = json.load(open(os.path.join(d, "mask", "clip.json")))
        n = cj["frames"]
        sh = [(r["dx"], r["dy"]) for r in cj["rows"]]
        ld = os.path.join(ROOT, "labels", stem)
        labelled = sorted(int(f[:-4]) for f in os.listdir(ld) if f[:-4].isdigit()) if os.path.isdir(ld) else []
        for variant in ("raw", "open", "steady"):
            get = lambda i: np.asarray(Image.open(os.path.join(d, "mask", variant, f"{i:06d}.png"))) >= 128
            # flicker along the camera's motion: share of the frame whose side changes, per pair; and the mean area
            # change between pairs relative to the sky's area (the mask lab's measure, motion compensated)
            fl, rel = [], []
            prev = get(0)
            for i in range(1, n):
                cur = get(i)
                moved, valid = shifted(prev, *sh[i])
                x = (moved ^ cur) & valid
                fl.append(float(x.sum() / max(1, valid.sum())))
                area = (moved[valid].sum() + cur[valid].sum()) / 2
                rel.append(float(x.sum() / area) if area else 0.0)
                prev = cur
            ious, bfs, leaks, hazes, misses, frames = [], [], [], [], [], []
            for i in labelled:
                if i >= n:
                    continue
                lab_m = np.asarray(Image.open(os.path.join(ld, f"{i:06d}.png"))) >= 128
                pred = get(i)
                img = np.asarray(Image.open(os.path.join(d, "display", f"{i:06d}.jpg")).convert("RGB"))
                L = lab(img)
                chroma = np.hypot(L[..., 1], L[..., 2])
                haze = ~lab_m & (L[..., 0] >= HAZE_L) & (chroma <= HAZE_C)
                ious.append(ms.iou(pred, lab_m))
                bfs.append(ms.boundary_f(pred, lab_m, 3.0))
                leaks.append(float((pred & ~lab_m).sum() / max(1, pred.sum())))
                hazes.append(float((pred & haze).sum() / max(1, haze.sum())) if haze.sum() >= 200 else None)
                misses.append(float((~pred & lab_m).sum() / max(1, lab_m.sum())))
                frames.append(i)
            slope = ms.slope(frames, ious)
            hz = [v for v in hazes if v is not None]
            row = {"clip": stem, "variant": variant, "frames": n, "labelled": len(frames),
                   "iou": float(np.mean(ious)) if ious else None, "iouMin": float(np.min(ious)) if ious else None,
                   "bf": float(np.mean(bfs)) if bfs else None,
                   "driftPer100": slope * 100 if slope is not None else None,
                   "leak": float(np.mean(leaks)) if leaks else None, "hazeTaken": float(np.mean(hz)) if hz else None,
                   "miss": float(np.mean(misses)) if misses else None,
                   "flicker": float(np.mean(fl)) if fl else 0.0, "flickerP95": float(np.percentile(fl, 95)) if fl else 0.0,
                   "flickerRel": float(np.mean(rel)) if rel else 0.0,
                   "perFrame": [{"n": f, "iou": i_, "bf": b_, "leak": l_, "haze": h_} for f, i_, b_, l_, h_ in zip(frames, ious, bfs, leaks, hazes)]}
            rows.append(row)
            f = lambda v, k=100, s="%": "–" if v is None else (f"{v * k:.1f}{s}" if s else f"{v:.3f}")
            print(f"{stem[:28]:28s} {variant:6s} lab {len(frames):2d} IoU {f(row['iou'], 1, '')} min {f(row['iouMin'], 1, '')} "
                  f"BF {f(row['bf'], 1, '')} drift/100f {f(row['driftPer100'], 1, '')} leak {f(row['leak'])} haze {f(row['hazeTaken'])} "
                  f"miss {f(row['miss'])} flicker {f(row['flicker'], 100, '%')} p95 {f(row['flickerP95'], 100, '%')} rel {f(row['flickerRel'])}")
    if a.out:
        json.dump(rows, open(a.out, "w"), indent=1)


# ---- renders: today, the grade, the headroom roll-off, the fill -----------------------------------------------------
#
# Four versions of a stretch of a clip (default 5 s from --start), each frame through the app's own look pipeline
# (Tools/parity/lumina-render batch, the steady mask attached as the sky with "skyMask"):
#   today      the view as it is (S-Log3 through the base, Rec.709 as recorded), no look
#   grade      today + the sky grade, ordinary sliders inside the sky: mask:sky/hl=…,dhz=…,sat=… (saturation keeps each
#              pixel's own hue; nothing turns the sky toward a chosen blue)
#   recovered  the PROPOSED base option (for the sliders worker): above the base's knee (display 0.874, SL3T index 19)
#              scene light is compressed up to the clip's own brightest sky value instead of flattening at 3.0, keeping
#              each pixel's channel ratios; then the same grade. Rec.709: the super-whites 940 … ceiling the same way.
#   filled     recovered + the fill, only on pixels clipped in the source inside the sky: the unclipped sky around the
#              hole carried in (normalised Gaussian, so a gradient continued from the edge, in the sky's own colours),
#              feathered 3 px and kept inside the mask, and only for a hole ringed by smooth sky (a clipped wall or cloud
#              top the mask leaked onto stays as it is). Every filled pixel is written to fill/<n>.png and the clip is
#              captioned FILL. Where a frame has no unclipped sky at all there is no hue to continue and nothing is filled.

KNEE_INDEX = 19
KNEE = float(VIDEO_TONE[KNEE_INDEX])


def srgb_decode(e):
    e = np.asarray(e, np.float64)
    return np.where(e <= 0.04045, e / 12.92, ((e + 0.055) / 1.055) ** 2.4)


def srgb_encode(l):
    l = np.clip(np.asarray(l, np.float64), 0, None)
    return np.where(l <= 0.0031308, 12.92 * l, 1.055 * np.power(l, 1 / 2.4) - 0.055)


def rolloff(code, transfer, peak):
    """The proposed headroom roll-off: display (sRGB-encoded, 0 … 1). `peak`: the scene light (S-Log3) or the
    narrow-range signal (Rec.709) the shoulder reaches white at, the clip's own brightest unclipped sky."""
    today, _ = view(code, transfer)
    if transfer == "slog3":
        lin = np.maximum(slog3_scene(code), 1e-6)
        knee_lin = float(slog3_to_linear(np.array(KNEE_INDEX / 32)))
        m = lin.max(-1)
        u = np.clip(np.log(np.maximum(m, knee_lin) / knee_lin) / np.log(max(peak, knee_lin * 1.01) / knee_lin), 0, 1)
    else:
        e = (code * 1023 - 64) / 876
        lin = np.maximum(e, 1e-6)
        knee_lin = KNEE
        m = lin.max(-1)
        u = np.clip((np.maximum(m, knee_lin) - knee_lin) / max(peak - knee_lin, 1e-3), 0, 1)
    d = KNEE + (1 - KNEE) * (1 - (1 - u) ** 2)
    if transfer == "slog3":
        scaled = srgb_encode(lin * (srgb_decode(d) / m)[..., None])
    else:
        scaled = lin * (d / m)[..., None]
    w = np.clip((m - knee_lin) / (0.5 * knee_lin), 0, 1)[..., None]
    w = w * w * (3 - 2 * w)
    return np.clip(np.where(m[..., None] > knee_lin, (1 - w) * today + w * scaled, today), 0, 1)


SKY_SMOOTH = 0.012


def gauss(img, sigma):
    from scipy.ndimage import gaussian_filter
    if img.ndim == 3:
        return np.stack([gaussian_filter(img[..., c], sigma) for c in range(img.shape[-1])], -1)
    return gaussian_filter(img, sigma)


def fill(rgb, sky, gone, sigma=24.0):
    """Clipped sky pixels replaced by the unclipped sky carried in from the hole's edge. Returns (rgb, filled 0 … 1)."""
    from scipy.ndimage import binary_dilation, label as components, uniform_filter
    hole = gone & sky
    if hole.sum() == 0:
        return rgb, np.zeros(sky.shape, np.float32)
    # Only holes the sky surrounds: the unclipped ring around a hole must be mostly inside the mask and smooth the way
    # sky is (the finder's own measure: local deviation of luma under 0.012). A clipped wall, cloud top or sun glint the
    # mask leaked onto is ringed by texture and stays as it is.
    y = rgb @ np.array([0.2126, 0.7152, 0.0722])
    dev = np.sqrt(np.maximum(uniform_filter(y * y, 5) - uniform_filter(y, 5) ** 2, 0))
    parts, count = components(hole)
    keep = np.zeros(hole.shape, bool)
    for i in range(1, count + 1):
        part = parts == i
        ring = binary_dilation(part, iterations=6) & ~binary_dilation(part, iterations=2) & ~gone
        if ring.sum() < 20:
            continue
        if (ring & sky).sum() / ring.sum() >= 0.6 and np.median(dev[ring & sky]) < SKY_SMOOTH:
            keep |= part
    hole = keep
    if hole.sum() == 0:
        return rgb, np.zeros(sky.shape, np.float32)
    near = binary_dilation(hole, iterations=3)
    valid = (sky & ~near).astype(np.float64)
    if valid.sum() < 200:
        return rgb, np.zeros(sky.shape, np.float32)
    lin = srgb_decode(rgb)
    num, den = gauss(lin * valid[..., None], sigma), gauss(valid, sigma)
    # Holes wider than the kernel: widen until every hole pixel has some sky to continue from.
    for k in (2, 4, 8):
        if (den[hole] > 1e-4).all():
            break
        n2, d2 = gauss(lin * valid[..., None], sigma * k), gauss(valid, sigma * k)
        use = den < 1e-4
        num[use], den[use] = n2[use], d2[use]
    carried = srgb_encode(num / np.maximum(den, 1e-6)[..., None])
    alpha = np.clip(gauss(hole.astype(np.float64), 1.5) * 1.5, 0, 1) * sky
    alpha[den < 1e-4] = 0
    return rgb * (1 - alpha[..., None]) + carried * alpha[..., None], alpha.astype(np.float32)


def save16(rgb, path):
    import tifffile
    tifffile.imwrite(path, np.round(np.clip(rgb, 0, 1) * 65535).astype(np.uint16), photometric="rgb")


RENDER = os.path.join(REPO, "Tools", "parity", "lumina-render", ".build", "release", "lumina-render")


def cmd_render(a):
    from PIL import ImageDraw
    d = clip_dir(a.clip)
    meta = json.load(open(os.path.join(d, "meta.json")))
    ms_ = json.load(open(os.path.join(d, "measure.json")))["summary"]
    w, h = meta["size"]
    step, fps = meta["step"], meta["fps"]
    count = a.count or int(round(5 * fps / step))
    start = a.start
    out = os.path.join(d, "render")
    for sub in ("src", "fill", "today", "grade", "recovered", "filled", "sheet"):
        os.makedirs(os.path.join(out, sub), exist_ok=True)
    look = f"mask:sky/hl={a.hl:+d},dhz={a.dhz:+d},sat={a.sat:+d}"
    t0 = (meta.get("start") or 0) + start * step / fps
    codes = list(frames(meta["clip"], w, h, step, t0, count * step / fps + 0.5 / fps * step))[:count]
    ceil = ms_["ceilingCode"]
    # the shoulder's white: the brightest sky value that is not clipped, over this stretch
    vals = []
    for k, code in enumerate(codes):
        sky = load(os.path.join(d, "mask", "steady", f"{start + k:06d}.png")) >= 128
        peakc = code.max(-1) * 1023
        ok = sky & ((peakc < ceil - SPREAD) if ceil else True)
        if ok.any():
            if meta["transfer"] == "slog3":
                vals.append(np.percentile(slog3_scene(code[ok].astype(np.float64)).max(-1), 99.9))
            else:
                vals.append(np.percentile(((code[ok] * 1023 - 64) / 876).max(-1), 99.9))
    peak = float(np.max(vals)) if vals else (WHITE_LINEAR if meta["transfer"] == "slog3" else 1.0)
    jobs, filled_px, sky_px = [], 0, 0
    rec_stats = {"pastWhite": 0, "todayFlat": 0, "recoveredFlat": 0, "todayC": [], "recoveredC": [], "todayL": [], "recoveredL": []}
    for k, code in enumerate(codes):
        n = start + k
        maskp = os.path.join(d, "mask", "steady", f"{n:06d}.png")
        sky = load(maskp) >= 128
        today, _ = view(code, meta["transfer"])
        rec = rolloff(code, meta["transfer"], peak)
        gone = (code.max(-1) * 1023 >= ceil - SPREAD) if ceil else np.zeros(sky.shape, bool)
        fl, alpha = fill(rec, sky, gone)
        # what the roll-off gives back: sky pixels past the view's white today, flat (all channels ≥ 0.98) today vs after
        _, over = view(code, meta["transfer"])
        pw = sky & over & ~gone
        if pw.sum():
            rec_stats["pastWhite"] += int(pw.sum())
            rec_stats["todayFlat"] += int((today[pw].min(-1) >= 0.98).sum())
            rec_stats["recoveredFlat"] += int((rec[pw].min(-1) >= 0.98).sum())
            for nm, im in (("today", today), ("recovered", rec)):
                L_ = lab((np.clip(im[pw], 0, 1) * 255).astype(np.uint8)[None])[0]
                rec_stats[nm + "C"].append(float(np.median(np.hypot(L_[:, 1], L_[:, 2]))))
                rec_stats[nm + "L"].append(float(np.median(L_[:, 0])))
        filled_px += int((alpha >= 0.5).sum()); sky_px += int(sky.sum())
        Image.fromarray((alpha * 255).astype(np.uint8)).save(os.path.join(out, "fill", f"{n:06d}.png"))
        for name, img in (("today", today), ("recovered", rec), ("filled", fl)):
            save16(img, os.path.join(out, "src", f"{name}-{n:06d}.tif"))
        jobs += [{"image": os.path.join(out, "src", f"today-{n:06d}.tif"), "look": "", "px": max(w, h), "space": "srgb", "out": os.path.join(out, "today", f"{n:06d}.tif")},
                 {"image": os.path.join(out, "src", f"today-{n:06d}.tif"), "look": look, "px": max(w, h), "space": "srgb", "skyMask": maskp, "out": os.path.join(out, "grade", f"{n:06d}.tif")},
                 {"image": os.path.join(out, "src", f"recovered-{n:06d}.tif"), "look": look, "px": max(w, h), "space": "srgb", "skyMask": maskp, "out": os.path.join(out, "recovered", f"{n:06d}.tif")},
                 {"image": os.path.join(out, "src", f"filled-{n:06d}.tif"), "look": look, "px": max(w, h), "space": "srgb", "skyMask": maskp, "out": os.path.join(out, "filled", f"{n:06d}.tif")}]
    json.dump(jobs, open(os.path.join(out, "jobs.json"), "w"))
    r = subprocess.run([RENDER, "batch", os.path.join(out, "jobs.json")], capture_output=True, text=True)
    bad = [l for l in r.stdout.splitlines() if '"ok":false' in l]
    if bad:
        print("\n".join(bad[:5]))
    # the 2 × 2 clip: today | grade / recovered | filled, captioned
    cap = {"today": "today", "grade": f"grade {look[9:]}", "recovered": "recovered (proposed base) + grade",
           "filled": "recovered + grade + FILL (clipped in source)"}
    os.makedirs(os.path.join(out, "quad"), exist_ok=True)
    for k in range(len(codes)):
        n = start + k
        Q = Image.new("RGB", (w * 2, h * 2))
        for j, v in enumerate(("today", "grade", "recovered", "filled")):
            im = Image.open(os.path.join(out, v, f"{n:06d}.tif")).convert("RGB")
            dr = ImageDraw.Draw(im)
            fl_on = v == "filled" and (load(os.path.join(out, "fill", f"{n:06d}.png")) >= 128).any()
            dr.rectangle([0, 0, 8 + 7 * len(cap[v]), 18], fill=(0, 0, 0))
            dr.text((4, 4), cap[v], fill=(255, 210, 122) if fl_on else (239, 236, 230))
            Q.paste(im, ((j % 2) * w, (j // 2) * h))
        Q.save(os.path.join(out, "quad", f"{n:06d}.jpg"), quality=92)
    mp4 = os.path.join(out, f"{a.clip}-sky-{start:06d}.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", str(fps / step), "-start_number", str(start), "-i",
                    os.path.join(out, "quad", "%06d.jpg"), "-frames:v", str(len(codes)), "-c:v", "libx264", "-crf", "20",
                    "-pix_fmt", "yuv420p", mp4], check=True)
    info = {"clip": a.clip, "start": start, "frames": len(codes), "look": look, "peak": peak, "ceiling": ceil,
            "filledShareOfSky": filled_px / max(1, sky_px), "mp4": mp4,
            "recovery": {"pastWhiteSkyPx": rec_stats["pastWhite"],
                         "flatToday": rec_stats["todayFlat"] / max(1, rec_stats["pastWhite"]),
                         "flatRecovered": rec_stats["recoveredFlat"] / max(1, rec_stats["pastWhite"]),
                         "chromaToday": float(np.median(rec_stats["todayC"])) if rec_stats["todayC"] else None,
                         "chromaRecovered": float(np.median(rec_stats["recoveredC"])) if rec_stats["recoveredC"] else None,
                         "LToday": float(np.median(rec_stats["todayL"])) if rec_stats["todayL"] else None,
                         "LRecovered": float(np.median(rec_stats["recoveredL"])) if rec_stats["recoveredL"] else None}}
    json.dump(info, open(os.path.join(out, "render.json"), "w"), indent=1)
    print(json.dumps(info))


def cmd_sheet(a):
    """One contact sheet: per rendered clip, the 2 × 2 at the middle of its stretch, with the steady mask beside it."""
    from PIL import ImageDraw
    tiles = []
    for stem in a.clips:
        d = clip_dir(stem)
        rj = os.path.join(d, "render", "render.json")
        if not os.path.exists(rj):
            continue
        r = json.load(open(rj))
        n = r["start"] + r["frames"] // 2
        q = Image.open(os.path.join(d, "render", "quad", f"{n:06d}.jpg")).convert("RGB").resize((960, 540))
        im = np.asarray(Image.open(os.path.join(d, "display", f"{n:06d}.jpg")).convert("RGB")).astype(np.float64)
        m = load(os.path.join(d, "mask", "steady", f"{n:06d}.png")).astype(np.float64)[..., None] / 255
        ov = Image.fromarray(np.clip(im * (0.3 + 0.7 * m) + (1 - m) * np.array([80, 0, 0]), 0, 255).astype(np.uint8)).resize((960, 540))
        row = Image.new("RGB", (1920, 560), (20, 19, 18))
        row.paste(q, (0, 20)); row.paste(ov, (960, 20))
        rec = r.get("recovery", {})
        ImageDraw.Draw(row).text((6, 4), f"{stem} frame {n} · sky past white flat {rec.get('flatToday', 0) * 100:.0f}% → {rec.get('flatRecovered', 0) * 100:.1f}% · "
                                 f"filled {r['filledShareOfSky'] * 100:.1f}% of sky · right: steady sky mask (red = not sky)", fill=(239, 236, 230))
        tiles.append(row)
    if not tiles:
        return
    S = Image.new("RGB", (1920, 560 * len(tiles)))
    for i, t in enumerate(tiles):
        S.paste(t, (0, 560 * i))
    out = a.out or os.path.join(ROOT, "sheet.jpg")
    S.save(out, quality=88)
    print(out)


def main(argv=None):
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("prep")
    p.add_argument("clip")
    p.add_argument("--transfer", choices=["slog3", "709"], required=True)
    p.add_argument("--name")
    p.add_argument("--step", type=int, default=1)
    p.add_argument("--start", type=float)
    p.add_argument("--seconds", type=float)
    p = sp.add_parser("mask")
    p.add_argument("clips", nargs="+")
    p = sp.add_parser("measure")
    p.add_argument("clips", nargs="+")
    p.add_argument("--out")
    p = sp.add_parser("label")
    p.add_argument("clips", nargs="+")
    p = sp.add_parser("score")
    p.add_argument("clips", nargs="+")
    p.add_argument("--out")
    p = sp.add_parser("render")
    p.add_argument("clip")
    p.add_argument("--start", type=int, default=0)
    p.add_argument("--count", type=int)
    p.add_argument("--hl", type=int, default=-40)
    p.add_argument("--dhz", type=int, default=15)
    p.add_argument("--sat", type=int, default=20)
    p = sp.add_parser("sheet")
    p.add_argument("clips", nargs="+")
    p.add_argument("--out")
    a = ap.parse_args(argv)
    {"sheet": cmd_sheet, "render": cmd_render, "prep": cmd_prep, "mask": cmd_mask, "measure": cmd_measure, "label": cmd_label, "score": cmd_score}[a.cmd](a)


if __name__ == "__main__":
    main()
