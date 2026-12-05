"""Shared parts of the video slider eval: the clips, their frames, the sliders, a render, ΔE2000.

A frame is a clip's code values (R'G'B' as code/1023, no range expansion: S-Log3's own scale), read once
with ffmpeg at a small size and cached in ~/LuminaEvidence/videoeval/sliders/cache (never committed). A
render is the camera's base (lookmath.video_base, Exposure and white balance on scene light) then the look's stages as on a
photo (lookmath.flat / apply_image, Exposure 0), then the output transform and the sRGB encode, which is
what ΔE2000 is measured on. Numbers only."""
import json
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, "Tools", "parity"))
import delta_e as D  # noqa: E402
import lookmath as LM  # noqa: E402

np.seterr(all="ignore")
EVIDENCE = os.path.expanduser(os.environ.get("LUMINA_VIDEOEVAL", "~/LuminaEvidence/videoeval/sliders"))
CACHE = os.path.join(EVIDENCE, "cache")
RULES_PATH = os.path.join(REPO, "Lumina", "Sets", "Look", "rules-v1.json")
AS_SHOT = (5500.0, 0.0)          # a clip has no as-shot white balance: Temperature rests at 5500 K / 0

T7 = "/Volumes/T7"
FIX = f"{T7}/Lumina/fixtures/video"
# (camera, base, path): every clip a measure reads. Read only.
CLIPS = [
    ("ILCE-7SM3 S-Log3", "slog3", f"{FIX}/a7s3/PRIVATE/M4ROOT/CLIP/C0001.MP4"),
    ("ILCE-7SM3 S-Log3", "slog3", f"{FIX}/a7s3/PRIVATE/M4ROOT/CLIP/C0002.MP4"),
    ("ILCE-7SM3 S-Log3", "slog3", f"{FIX}/a7s3/PRIVATE/M4ROOT/CLIP/C0004.MP4"),
    ("S-Log3 re-export", "slog3", f"{FIX}/slog3-reexport/clip1-slog3.mov"),
    ("S-Log3 re-export", "slog3", f"{FIX}/slog3-reexport/clip2-slog3.mov"),
    ("iPhone HLG", "hlg", os.path.expanduser("~/LuminaEvidence/skim-reel/clips/IMG_6412.MOV")),
    ("ILCE-7M3 Rec.709", "rec709", f"{FIX}/a7m3-day1/CLIP/C0002.MP4"),
    ("ILCE-7M3 Rec.709", "rec709", f"{FIX}/a7m3-day1/CLIP/C0005.MP4"),
    ("ILCE-7M3 Rec.709", "rec709", f"{FIX}/a7m3-day1/CLIP/C0010.MP4"),
    ("ILCE-7SM3 Rec.709", "rec709", f"{T7}/yvid-a7siii-C0079-xavcsi-alli-42210bit-4k30p300Mbps.mp4"),
    ("ILCE-7SM3 Rec.709", "rec709", f"{T7}/yvid-a7siii-C0094-xavcsi-alli-42210bit-4k30p300Mbps.mp4"),
    ("Sony xvYCC", "rec709", os.path.expanduser("~/LuminaEvidence/skim-reel/clips/C0020.MP4")),
    ("Sony xvYCC", "rec709", os.path.expanduser("~/LuminaEvidence/skim-reel/clips/C0024.MP4")),
]
FRAMES_PER_CLIP = {"hlg": 8}     # the one HLG clip gets more frames
W, H = 256, 144

# The sliders: the page's ids and ranges (Edit v23's static SL / COLSPEC / CURVE / VIG / MLOC), and how each
# sets the look. `pos`: how the page's track maps today (linear, or log for Temperature).
COLS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"]
SLIDERS = {
    "wb": dict(label="Temperature", lo=2500.0, hi=10000.0, rest=AS_SHOT[0], unit="K", pos="log"),
    "tint": dict(label="Tint", lo=-150.0, hi=150.0, rest=0.0, unit=""),
    "ev": dict(label="Exposure", lo=-5.0, hi=5.0, rest=0.0, unit="EV"),
    "con": dict(label="Contrast", lo=-100.0, hi=100.0, rest=0.0, unit=""),
    "wh": dict(label="Whites", lo=-100.0, hi=100.0, rest=0.0, unit=""),
    "hl": dict(label="Highlights", lo=-100.0, hi=100.0, rest=0.0, unit=""),
    "sh": dict(label="Shadows", lo=-100.0, hi=100.0, rest=0.0, unit=""),
    "bl": dict(label="Blacks", lo=-100.0, hi=100.0, rest=0.0, unit=""),
    "vib": dict(label="Vibrance", lo=-100.0, hi=100.0, rest=0.0, unit=""),
    "sat": dict(label="Saturation", lo=-100.0, hi=100.0, rest=0.0, unit=""),
    "cDark": dict(label="Dark tones", lo=-50.0, hi=50.0, rest=0.0, unit=""),
    "cMid": dict(label="Midtones", lo=-50.0, hi=50.0, rest=0.0, unit=""),
    "cLight": dict(label="Light tones", lo=-50.0, hi=50.0, rest=0.0, unit=""),
    "clr": dict(label="Clarity", lo=-100.0, hi=100.0, rest=0.0, unit="", blur=True),
    "dhz": dict(label="Dehaze", lo=-100.0, hi=100.0, rest=0.0, unit="", blur=True),
    "vig": dict(label="Vignette", lo=-100.0, hi=100.0, rest=0.0, unit="", blur=True),
}
for t, key in (("hue", "mixh"), ("sat", "mixs"), ("lum", "mixl")):
    for i, c in enumerate(COLS):
        SLIDERS[f"{t}_{c}"] = dict(label=f"{t.title()} {c}", lo=-100.0, hi=100.0, rest=0.0, unit="", mixer=(key, i))


def rules():
    with open(RULES_PATH) as f:
        return json.load(f)


# ---- frames ----------------------------------------------------------------------------------------

def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=color_range,color_space,pix_fmt:format=duration", "-of", "json", path],
                         capture_output=True, check=True, text=True).stdout
    j = json.loads(out)
    s, fmt = j["streams"][0], j.get("format", {})
    return dict(range=s.get("color_range") or "tv", matrix="bt2020" if "2020" in (s.get("color_space") or "") else "bt709",
                duration=float(fmt.get("duration") or 0))


def read_frame(path, t, info):
    """Code values (H, W, 3) of the frame at t seconds: code/1023, narrow range left as recorded."""
    vf = (f"scale={W}:{H}:flags=area:in_range={'pc' if info['range'] == 'pc' else 'tv'}:out_range=pc:"
          f"in_color_matrix={info['matrix']},format=rgb48le")
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", path, "-frames:v", "1", "-vf", vf, "-f", "rawvideo", "-"],
                         capture_output=True, check=True).stdout
    e = np.frombuffer(raw, np.uint16)[: H * W * 3].reshape(H, W, 3).astype(np.float64) / 65535.0
    return e if info["range"] == "pc" else (e * 876 + 64) / 1023     # back to the code the camera wrote


def frames(refresh=False):
    """[(camera, base, clip name, codes (H, W, 3))], cached."""
    os.makedirs(CACHE, exist_ok=True)
    cache = os.path.join(CACHE, f"frames-{W}.npz")
    if os.path.exists(cache) and not refresh:
        z = np.load(cache, allow_pickle=True)
        return list(z["rows"])
    rows = []
    for cam, base, path in CLIPS:
        if not os.path.exists(path):
            print(f"  missing {path}", file=sys.stderr)
            continue
        info = probe(path)
        n = FRAMES_PER_CLIP.get(base, 4)
        for k in range(n):
            t = info["duration"] * (k + 0.5) / n
            try:
                rows.append((cam, base, os.path.basename(path), read_frame(path, t, info)))
            except Exception as e:     # noqa: BLE001  a frame that won't decode is left out and said
                print(f"  {os.path.basename(path)} @ {t:.1f}s: {e}", file=sys.stderr)
    np.savez(cache, rows=np.array(rows, dtype=object))
    return rows


# ---- the look over a base ---------------------------------------------------------------------------

def look_with(key, value, look=None):
    """The look with one slider set to `value` (the page's id)."""
    look = dict(look or LM.parse_look(""))
    s = SLIDERS[key]
    if key == "wb":
        look["wb"] = (value, (look["wb"] or AS_SHOT)[1])
    elif key == "tint":
        look["wb"] = ((look["wb"] or AS_SHOT)[0], value)
    elif key in ("cDark", "cMid", "cLight"):
        tc = list(look.get("tc") or (0.0, 0.0, 0.0))
        tc[("cDark", "cMid", "cLight").index(key)] = value
        look["tc"] = tuple(tc)
    elif "mixer" in s:
        name, i = s["mixer"]
        v = list(look[name])
        v[i] = value
        look[name] = tuple(v)
    else:
        look[key] = value
    return look


def needs_blur(look):
    return any(look.get(k) for k in ("clr", "dhz", "vig"))


def render(codes, base, look, R, blur=None):
    """Working space → display code (sRGB-encoded, 0…1) of one frame through its base and the look."""
    x = LM.video_base(codes, base, look["ev"], gains=LM.video_white_gains(look["wb"], AS_SHOT))
    rest = {**look, "ev": 0.0, "wb": None}        # Exposure and white balance were the base's, on scene light
    if blur if blur is not None else needs_blur(look):
        y = LM.apply_image(x, rest, AS_SHOT, R)
    else:
        anchor = LM.tone_anchor(x, R)
        y = LM.flat(x, rest, AS_SHOT, R, anchor=anchor)
    return np.clip(LM.srgb_encode(LM.output_transform(y, R)), 0.0, 1.0)


def lab(display):
    return D.to_lab(np.clip(display, 0, 1), "srgb")


def de(a, b):
    """ΔE2000 per pixel between two display images (or Lab arrays when given 3-vectors already in Lab)."""
    return D.delta_e2000(lab(a), lab(b))
