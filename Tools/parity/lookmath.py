#!/usr/bin/env python3
"""numpy mirror of Lumina/Sets/Look/LookMath.swift, coefficient for coefficient.

Used by fit.py (a stage's transfer function fitted against Lightroom's sweep without rendering
through Core Image per evaluation) and checked against the real graph with

    lumina-render ramp --out ramp.json && python3 Tools/parity/lookmath.py --check ramp.json

which fails when the Metal/Swift chain and this file disagree by more than 1 %. Every function
takes linear values in the working space (sRGB primaries) and the rules dict from rules-v1.json.
Point stages take arrays of shape (..., 3); the blur-based stages take the pixel and its base.
"""
import json
import sys

import numpy as np

STAGES = ["exposure", "whiteBalance", "whitesBlacks", "tone", "contrast", "dehaze", "curve", "colour", "mixer", "grade", "clarity", "sharpen", "vignette"]
LR_SLIDERS = ["Exposure", "Temperature", "Tint", "Contrast", "Highlights", "Shadows", "Whites", "Blacks",
              "Vibrance", "Saturation", "Clarity", "Sharpness", "Dehaze"]
# which stage a Lightroom slider exercises
SLIDER_STAGE = {"Exposure": "exposure", "Temperature": "whiteBalance", "Tint": "whiteBalance", "Contrast": "contrast",
                "Highlights": "tone", "Shadows": "tone", "Whites": "whitesBlacks", "Blacks": "whitesBlacks",
                "Vibrance": "colour", "Saturation": "colour", "Clarity": "clarity", "Sharpness": "sharpen", "Dehaze": "dehaze"}


def k(rules, stage, name, fallback):
    return float(rules["stages"].get(stage, {}).get("coefficients", {}).get(name, fallback))


def gamma(rules):
    return float(rules.get("perceptualGamma", 2.2))


def luma_weights(rules):
    return np.asarray(rules.get("luma", [0.2126, 0.7152, 0.0722]), dtype=np.float64)


def luma(rgb, rules):
    return np.tensordot(rgb, luma_weights(rules), axes=([-1], [0]))


def smoothstep(e0, e1, x):
    x = np.asarray(x, dtype=np.float64)
    if e1 <= e0:
        return (x >= e1).astype(np.float64)
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def perceptual(x, rules):
    return np.power(np.maximum(0.0, x), 1.0 / gamma(rules))


def linear(p, rules):
    return np.power(np.maximum(0.0, p), gamma(rules))


# ---- the base match form (LookMath.baseMatch): rawDevelop's base, and the camera profile ---------

BASE_KEYS = ("lift", "s", "rg", "rb", "gr", "gb", "br", "bg", "hiDesat", "hiFrom", "loDesat", "loBelow")
BASE_RESET = {"lift": 0.0, "s": 0.0, "rg": 0.0, "rb": 0.0, "gr": 0.0, "gb": 0.0, "br": 0.0, "bg": 0.0,
              "hiDesat": 0.0, "hiFrom": 0.9, "loDesat": 0.0, "loBelow": 0.2}


def base_match(rgb, m, rules):
    """A midtone curve on luma (hue kept), a colour mix whose rows sum to 1, then colour fading
    toward luma near white and in the deepest shadows (LookMath.baseMatch). m: BASE_KEYS."""
    m = {**BASE_RESET, **m}
    c = np.asarray(rgb, dtype=np.float64)
    y = luma(c, rules)
    p = perceptual(y, rules)
    pc = np.clip(p, 0.0, 1.0)
    y2 = linear(p + m["lift"] * p * (1 - pc) + m["s"] * p * (1 - pc) * (pc - 0.5), rules)
    g = np.where(y > 1e-6, y2 / np.maximum(y, 1e-6), 1.0)
    t = c * g[..., None]
    rows = np.array([[1 - m["rg"] - m["rb"], m["rg"], m["rb"]],
                     [m["gr"], 1 - m["gr"] - m["gb"], m["gb"]],
                     [m["br"], m["bg"], 1 - m["br"] - m["bg"]]])
    mixed = t @ rows.T
    if m["hiDesat"] == 0 and m["loDesat"] == 0:
        return mixed
    ym = luma(mixed, rules)
    q = np.clip(perceptual(ym, rules), 0.0, 1.0)
    hi = np.clip((q - m["hiFrom"]) / max(1e-3, 1 - m["hiFrom"]), 0.0, 1.0)
    lo = np.clip((m["loBelow"] - q) / max(1e-3, m["loBelow"]), 0.0, 1.0)
    keep = np.clip(1 - m["hiDesat"] * hi * hi - m["loDesat"] * lo * lo, 0.0, 1.0)
    return ym[..., None] + (mixed - ym[..., None]) * keep[..., None]


# ---- look strings ---------------------------------------------------------------------------

VIGNETTE_SHAPE = (50.0, 0.0, 50.0, 0.0)      # vigs: midpoint, roundness, feather, highlights at reset
VIGNETTE_SHAPE_RANGES = ((0.0, 100.0), (-100.0, 100.0), (0.0, 100.0), (0.0, 100.0))
CURVE_KEYS = ("crv", "crvr", "crvg", "crvb")   # the point curves: all channels, red, green, blue
CURVE_MAX_POINTS = 64
CURVE_NODES = 256
MIXER_KEYS = ("mixh", "mixs", "mixl")          # the colour mixer: hue, saturation, luminance, eight values each
MIXER_COLOURS = ("red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta")
MIXER_HUES = (("hueRed", 29.0), ("hueOrange", 55.0), ("hueYellow", 105.0), ("hueGreen", 143.0), ("hueAqua", 195.0),
              ("hueBlue", 262.0), ("huePurple", 296.0), ("hueMagenta", 335.0))


# colour grading (Look.Grade): grade.<sh|mid|hi|all>.<h|s|l>, grade.blend, grade.bal, grade.rel, grade.lift, grade.skin
GRADE_REGIONS = ("sh", "mid", "hi", "all")
GRADE_PARTS = (("h", (0.0, 360.0), False), ("s", (0.0, 100.0), False), ("l", (-100.0, 100.0), True))    # key, range, signed
GRADE_SLIDERS = (("blend", (0.0, 100.0), 50.0, False), ("bal", (-100.0, 100.0), 0.0, True), ("lift", (0.0, 100.0), 0.0, False))
GRADE_RESET = {**{f"grade.{r}.{part}": 0.0 for r in GRADE_REGIONS for part, _, _ in GRADE_PARTS},
               "grade.blend": 50.0, "grade.bal": 0.0, "grade.rel": False, "grade.lift": 0.0, "grade.skin": True}
GRADE_HUES = (("hueAt0", 29.23), ("hueAt60", 109.77), ("hueAt120", 142.50), ("hueAt180", 194.77), ("hueAt240", 264.05), ("hueAt300", 328.36))
GRADE_PERCENTILES = (10.0, 50.0, 90.0)       # ToneAnchor.tones: a photo's dark, middle and bright tones
GRADE_GAMUT_STEPS = 12


def _numbers(key, raw, ranges):
    """`a,b,c`: exactly len(ranges) numbers, each clamped into its range (Look.parse's `list`)."""
    parts = raw.split(",")
    if len(parts) != len(ranges):
        raise ValueError(f"{key} wants {len(ranges)} numbers, got {raw!r}")
    return tuple(min(hi, max(lo, float(v))) for v, (lo, hi) in zip(parts, ranges))


def _signed(v, d=0):
    r = round(v, d)
    if r == 0:
        return "0" if d == 0 else f"{0:.{d}f}"
    return ("+" if r > 0 else "") + f"{r:.{d}f}"


def parse_look(s):
    """The look string → dict (the twelve sliders + bw). Mirrors Look.parse, without clamping."""
    look = {"ev": 0.0, "wb": None, "con": 0.0, "hl": 0.0, "sh": 0.0, "wh": 0.0, "bl": 0.0, "vib": 0.0, "sat": 0.0,
            "clr": 0.0, "dhz": 0.0, "shp": 0.0, "vig": 0.0, "vigs": VIGNETTE_SHAPE, "tc": (0.0, 0.0, 0.0),
            "crv": None, "crvr": None, "crvg": None, "crvb": None, "mixh": (0.0,) * 8, "mixs": (0.0,) * 8, "mixl": (0.0,) * 8, "bw": False, "prof": "adobe", "crop": None, "nr": None, "rot": 0,
            **GRADE_RESET}
    s = (s or "").strip()
    if s in ("", "none"):
        return look
    for tok in s.split():
        key, _, raw = tok.partition(":")
        if key == "wb":
            kv, tint = raw.split("/")
            look["wb"] = (float(kv), float(tint))
        elif key == "vigs":
            look["vigs"] = _numbers(key, raw, VIGNETTE_SHAPE_RANGES)
        elif key == "tc":
            look["tc"] = _numbers(key, raw, ((-50.0, 50.0),) * 3)
        elif key in MIXER_KEYS:
            look[key] = _numbers(key, raw, ((-100.0, 100.0),) * 8)
        elif key in CURVE_KEYS:
            # x,y/x,y/…: 2 to 64 points in 0…1 (four decimals), x strictly increasing; the diagonal is no curve
            pts = []
            for part in raw.split("/"):
                xy = part.split(",")
                if len(xy) != 2:
                    raise ValueError(f"{key} wants x,y/x,y/…, got {raw!r}")
                pts.append(tuple(round(min(1.0, max(0.0, float(v))), 4) for v in xy))
            if not 2 <= len(pts) <= CURVE_MAX_POINTS or any(a[0] >= b[0] for a, b in zip(pts, pts[1:])):
                raise ValueError(f"{key} wants 2 to {CURVE_MAX_POINTS} points with x increasing, got {raw!r}")
            identity = pts[0][0] == 0 and pts[-1][0] == 1 and all(x == y for x, y in pts)
            look[key] = None if identity else tuple(pts)
        elif key.startswith("grade."):
            if key not in GRADE_RESET:
                raise ValueError(f"unknown look key {key!r}")
            name = key.split(".")[-1]
            if key == "grade.rel":
                look[key] = raw in ("1", "true")
            elif key == "grade.skin":
                look[key] = raw not in ("0", "false")
            elif name == "h" and key.count(".") == 2:
                look[key] = float(raw) % 360.0                       # an angle: it wraps
            else:
                lo, hi = next(r for n, r, *_ in GRADE_PARTS + GRADE_SLIDERS if n == name)
                look[key] = min(hi, max(lo, float(raw)))
        elif key == "bw":
            look["bw"] = raw in ("1", "true")
        elif key == "prof":
            # The profile: adobe (the base) or camera (the `camera` stage, by the photo's Creative Style).
            if raw not in ("adobe", "camera"):
                raise ValueError(f"prof wants camera or adobe, got {raw!r}")
            look["prof"] = raw
        elif key == "nr":
            # Detail ▸ luminance noise reduction: a develop (RAW stage) parameter, not a look stage.
            look["nr"] = min(100.0, max(0.0, float(raw)))
        elif key == "crop":
            box, _, rot = raw.partition("/")
            x, y, w, h = (float(v) for v in box.split(","))
            look["crop"] = (x, y, w, h, float(rot) if rot else 0.0)
        elif key == "rot":
            # A quarter turn, clockwise: geometry like the crop (applied after it), no colour maths.
            v = float(raw)
            if v != round(v) or int(v) % 90:
                raise ValueError(f"rot wants 0, 90, 180 or 270, got {raw!r}")
            look["rot"] = int(v) % 360
        elif key in look:
            look[key] = float(raw)
        else:
            raise ValueError(f"unknown look key {key!r}")
    return look


def single(slider, value, as_shot=(5500.0, 0.0)):
    """The look with one Lightroom slider set (Look.single)."""
    look = parse_look("")
    if slider == "Exposure":
        look["ev"] = value
    elif slider == "Temperature":
        look["wb"] = (value, as_shot[1])
    elif slider == "Tint":
        look["wb"] = (as_shot[0], value)
    elif slider in ("Sharpness", "Sharpening"):
        look["shp"] = value
    else:
        look[{"Contrast": "con", "Highlights": "hl", "Shadows": "sh", "Whites": "wh", "Blacks": "bl",
              "Vibrance": "vib", "Saturation": "sat", "Clarity": "clr", "Dehaze": "dhz"}[slider]] = value
    return look


def format_look(look):
    """Canonical text (Look.format)."""
    def signed(v, d):
        r = round(v, d)
        if r == 0:
            return "0" if d == 0 else f"{0:.{d}f}"
        return ("+" if r > 0 else "") + f"{r:.{d}f}"
    out = [f"ev:{signed(look['ev'], 2)}"]
    if look.get("wb") is not None:
        out.append(f"wb:{int(round(look['wb'][0]))}/{signed(look['wb'][1], 0)}")
    for key in ("con", "hl", "sh", "wh", "bl", "vib", "sat", "clr"):
        out.append(f"{key}:{signed(look[key], 0)}")
    if look.get("dhz"):
        out.append(f"dhz:{signed(look['dhz'], 0)}")        # only off reset (Look.format)
    out.append(f"shp:{int(round(look['shp']))}")
    out.append(f"vig:{signed(look['vig'], 0)}")
    shape = tuple(look.get("vigs") or VIGNETTE_SHAPE)
    if shape != VIGNETTE_SHAPE:
        out.append(f"vigs:{int(round(shape[0]))},{signed(shape[1], 0)},{int(round(shape[2]))},{int(round(shape[3]))}")
    tc = tuple(look.get("tc") or (0.0, 0.0, 0.0))
    if any(tc):
        out.append("tc:" + ",".join(signed(v, 0) for v in tc))
    for key in CURVE_KEYS:
        if look.get(key):
            unit = lambda v: (f"{v:.4f}".rstrip("0").rstrip("."))
            out.append(f"{key}:" + "/".join(f"{unit(x)},{unit(y)}" for x, y in look[key]))
    for key in MIXER_KEYS:
        if any(look.get(key) or ()):
            out.append(f"{key}:" + ",".join(signed(v, 0) for v in look[key]))
    plain = lambda v: signed(v, 0).lstrip("+")
    for r in GRADE_REGIONS:
        for part, _, is_signed in GRADE_PARTS:
            v = look.get(f"grade.{r}.{part}", 0.0)
            if v:
                out.append(f"grade.{r}.{part}:" + (signed(v, 0) if is_signed else plain(v)))
    for name, _, reset, is_signed in GRADE_SLIDERS:
        if name == "lift" and look.get("grade.rel"):
            out.append("grade.rel:1")
        v = look.get(f"grade.{name}", reset)
        if v != reset:
            out.append(f"grade.{name}:" + (signed(v, 0) if is_signed else plain(v)))
    if look.get("grade.skin", True) is False:
        out.append("grade.skin:0")
    if look.get("prof") == "camera":
        out.append("prof:camera")
    if look.get("nr") is not None:
        out.append(f"nr:{int(round(look['nr']))}")
    if look.get("bw"):
        out.append("bw:1")
    if look.get("crop"):
        x, y, w, h, r = look["crop"]
        out.append(f"crop:{x:.4f},{y:.4f},{w:.4f},{h:.4f}" + (f"/{r:.2f}" if r else ""))
    if look.get("rot"):
        out.append(f"rot:{int(look['rot'])}")
    return " ".join(out)


# ---- stages -----------------------------------------------------------------------------------

def exposure_gain(ev, rules):
    return 2.0 ** (ev * k(rules, "exposure", "stopsPerUnit", 1.0))


def exposure(x, ev, rules):
    """LookMath.exposure per channel: a scene gain seen through a sigmoid tone curve,
    y' = w·G·t / (1 + (G − 1)·t) with t = x / w; the tangent continues it below 0 and above w."""
    return through_curve(x, exposure_gain(ev, rules), max(0.05, k(rules, "exposure", "white", 1.0)))


def through_curve(x, g, w):
    """A gain `g` (a number, or an array that broadcasts against x) through the tone curve."""
    x = np.asarray(x, dtype=np.float64)
    g = np.asarray(g, dtype=np.float64)
    t = np.clip(x / w, 0.0, 1.0)
    mid = w * g * t / (1 + (g - 1) * t)
    return np.where(x <= 0, x * g, np.where(x >= w, w + (x - w) / g, mid))


def white_balance_gains(target, as_shot, rules):
    """Per-channel gains (3,) taking as_shot=(kelvin, tint) to target. Identity for None."""
    if target is None:
        return np.ones(3)
    dm = 1e6 / max(1000.0, as_shot[0]) - 1e6 / max(1000.0, target[0])
    dt = target[1] - as_shot[1]
    g = np.array([2.0 ** (dm * k(rules, "whiteBalance", "redPerMired", 0.0025) + dt * k(rules, "whiteBalance", "redPerTint", 0.0)),
                  2.0 ** (-dt * k(rules, "whiteBalance", "greenPerTint", 0.004)),
                  2.0 ** (-dm * k(rules, "whiteBalance", "bluePerMired", 0.0025) + dt * k(rules, "whiteBalance", "bluePerTint", 0.0))])
    if k(rules, "whiteBalance", "preserveLuma", 1) >= 0.5:
        g = g / float(np.dot(g, luma_weights(rules)))
    return g


def whites_blacks(p, whites, rules):
    """Whites: perceptual, per channel. Blacks is `blacks` below."""
    w_amt = whites * k(rules, "whitesBlacks", "whitesPerUnit", 0.003)
    pc = np.clip(p, 0.0, 1.0)
    return np.maximum(0.0, p + w_amt * np.power(pc, k(rules, "whitesBlacks", "whitesPower", 2.0)))


# Blacks: LightCraft's Process V4 form (MIT, ArtCraft Team and the LightCraft contributors), LookMath.blacks.
BLACKS_KNOTS = np.array([0.0, 0.02, 0.05, 0.09, 0.14, 0.2, 0.28, 0.38, 0.5, 0.65, 0.82, 1.0])
TO_PROPHOTO = np.array([[0.529345908, 0.330072837, 0.140581255], [0.098374379, 0.873460924, 0.028164697],
                        [0.016883188, 0.117672476, 0.865444335]])
FROM_PROPHOTO = np.array([[2.034076081, -0.727334443, -0.306741639], [-0.22881345, 1.231730369, -0.002916919],
                          [-0.008569752, -0.153286622, 1.161856374]])
PROPHOTO_Y = np.array([0.2880402, 0.7118741, 0.0000857])


def blacks_curve(blacks, rules):
    """(D at the knots, a, perChannel) or None, as LookMath.blacksCurve."""
    if not np.isfinite(blacks) or blacks == 0:
        return None
    side = "blacksUp" if blacks > 0 else "blacksDown"
    d = np.array([k(rules, "whitesBlacks", f"{side}{i}", 0.0) for i in range(11)] + [0.0])
    tau = min(max(k(rules, "whitesBlacks", side + "Tau", 1.0), 1e-3), 1e3)
    q = k(rules, "whitesBlacks", side + "Q", 1.0)
    t = min(abs(blacks) / 100.0, 1.0)
    s = ((1 - np.exp(-t / tau)) / (1 - np.exp(-1 / tau))) ** q
    w = min(1.0, max(0.0, k(rules, "whitesBlacks", side + "PerChannel", 1.0)))
    return d, (s if blacks > 0 else -s), w


def srgb_encode(l):
    l = np.asarray(l, dtype=np.float64)
    return np.where(l <= 0.0031308, 12.92 * np.maximum(0.0, l), 1.055 * np.power(np.maximum(l, 0.0031308), 1 / 2.4) - 0.055)


def srgb_decode(e):
    e = np.asarray(e, dtype=np.float64)
    return np.where(e <= 0.04045, e / 12.92, np.power((np.maximum(e, 0.04045) + 0.055) / 1.055, 2.4))


def blacks_f(v, curve):
    d, a, _ = curve
    dv = np.interp(np.clip(v, 0.0, 1.0), BLACKS_KNOTS, d)
    dv = np.where(np.asarray(v) >= 1.0, 0.0, dv)
    return np.maximum(0.0, v + a * dv)


def blacks_channel(l, curve):
    l = np.asarray(l, dtype=np.float64)
    f0 = float(srgb_decode(blacks_f(0.0, curve)))
    return np.where(l < 0, l + f0, srgb_decode(blacks_f(srgb_encode(l), curve)))


def blacks(c, curve):
    """(..., 3) linear working RGB → the same after Blacks."""
    p = np.asarray(c, dtype=np.float64) @ TO_PROPHOTO.T
    y = p @ PROPHOTO_Y
    ok = (y > 1e-6) & (y <= 1.0)
    ratio = np.where(ok, blacks_channel(y, curve) / np.where(ok, y, 1.0), 1.0)
    w = curve[2]
    o = w * blacks_channel(p, curve) + (1 - w) * p * ratio[..., None]
    return o @ FROM_PROPHOTO.T


TONE_REFERENCE = 0.18
BRIGHT_Y = 0.5668          # relative luminance of L* 80
TONE_HIGH_PERCENTILE = 95.0
REFERENCE_ANCHOR = {"mean": TONE_REFERENCE, "spread": None, "bright": None, "high": None, "tones": None}


def tone_anchor(img, rules):
    """LookMath.toneAnchor: what the tone stage reads a photo against. mean = 2^(mean(log2(max(luma,
    1e-4)))) in [0.001, 4], spread = the standard deviation of log2 luma, bright = the share of
    pixels above L* 80, high = the 95th percentile of luma (linear interpolation) in [0.001, 4],
    tones = its 10th, 50th and 90th percentile in [0, 4] (the grade's relative regions)."""
    y = luma(np.asarray(img, dtype=np.float64), rules)
    l = np.log2(np.maximum(1e-4, y))
    finite = np.where(np.isfinite(y), y, 0.0)
    high = float(np.percentile(finite, TONE_HIGH_PERCENTILE))
    return {"mean": float(min(4.0, max(1e-3, 2.0 ** l.mean()))), "spread": float(l.std()), "bright": float((y > BRIGHT_Y).mean()),
            "high": min(4.0, max(1e-3, high)), "tones": [min(4.0, max(0.0, float(np.percentile(finite, q)))) for q in GRADE_PERCENTILES]}


def tone_normalisers(anchor, rules):
    """(shadows mask scale, highlights mask scale, shadows strength, highlights strength)."""
    t = lambda n, d: k(rules, "tone", n, d)
    mean = min(4.0, max(1e-3, anchor["mean"])); ratio = TONE_REFERENCE / mean
    spread_c = t("spreadCentre", 1.5); d_spread = (anchor["spread"] if anchor.get("spread") is not None else spread_c) - spread_c
    bright_c = t("brightCentre", 0.2); d_bright = (anchor["bright"] if anchor.get("bright") is not None else bright_c) - bright_c
    d_mean = np.log2(mean) - t("meanCentre", float(np.log2(TONE_REFERENCE)))
    clamp = lambda x: float(min(4.0, max(0.25, x)))
    d_high = t("highCentre", 0.0) - float(np.log2(min(4.0, max(1e-3, anchor["high"])))) if anchor.get("high") is not None else 0.0
    return (ratio ** t("shadowsAdapt", 0.0) * 2.0 ** (t("shadowsHighAdapt", 0.0) * d_high), ratio ** t("highlightsAdapt", 0.0) * 2.0 ** (t("highlightsHighAdapt", 0.0) * d_high),
            clamp(np.exp(t("shadowsBright", 0.0) * d_bright + t("shadowsSpread", 0.0) * d_spread)),
            clamp(np.exp(t("highlightsMean", 0.0) * d_mean + t("highlightsSpread", 0.0) * d_spread)))


def tone_gain(base, anchor, highlights, shadows, rules):
    """LookMath.toneGain: a local scene gain from the base's luma, read relative to the photo.
    Shadows decay as exp(−p / shadowsTau); Highlights grow linearly up to highlightsKnee."""
    ns, nh, gs, gh = tone_normalisers(anchor, rules)
    base = np.asarray(base, dtype=np.float64)
    ps, ph = perceptual(base * ns, rules), perceptual(base * nh, rules)
    s = shadows * k(rules, "tone", "shadowsStopsPerUnit", 0.01) * gs * np.exp(-ps / max(0.01, k(rules, "tone", "shadowsTau", 0.2)))
    h = highlights * k(rules, "tone", "highlightsStopsPerUnit", 0.01) * gh * np.minimum(1.0, ph / max(0.01, k(rules, "tone", "highlightsKnee", 0.7)))
    return 2.0 ** (s + h)


def tone_chroma_params(highlights, rules):
    """(log2 chroma per mask, lo, hi) for this Highlights value, or None. Lightroom's Highlights moves
    colour in the photo's highlights as well as their brightness: −100 gives them back chroma, +100
    takes it away (measured on its own base → slider exports, 2026-11-12 Tools/parity/hl_chroma)."""
    if not np.isfinite(highlights) or highlights == 0:
        return None
    side = "highlightsChromaDown" if highlights < 0 else "highlightsChromaUp"
    kap = k(rules, "tone", side, 0.0)
    if kap == 0:
        return None
    return kap * highlights / 100.0, k(rules, "tone", side + "Lo", 0.8), k(rules, "tone", side + "Hi", 1.1)


def tone_chroma(c, base, highlights, rules):
    """LookMath.toneChroma: after the tone curve, chroma around luma scaled by 2^(a·smoothstep(lo, hi, p)),
    p the base's perceptual luma (absolute, not the photo-relative mask: fitted both ways, absolute won);
    capped so no channel goes below (1 − highlightsChromaSatMax) of the luma (1: down to 0). Luma is kept."""
    q = tone_chroma_params(highlights, rules)
    if q is None:
        return c
    a, lo, hi = q
    s = 2.0 ** (a * smoothstep(lo, hi, perceptual(np.asarray(base, dtype=np.float64), rules)))
    c = np.asarray(c, dtype=np.float64)
    y = luma(c, rules)
    spread = y - c.min(axis=-1)
    sat_max = min(1.0, max(0.0, k(rules, "tone", "highlightsChromaSatMax", 1.0)))
    cap = np.where(spread > 1e-9, sat_max * np.maximum(y, 0.0) / np.where(spread > 1e-9, spread, 1.0), np.inf)
    s = np.minimum(s, np.maximum(cap, 1.0))
    return y[..., None] + (c - y[..., None]) * s[..., None]


def tone_white(rules):
    return max(0.05, k(rules, "tone", "white", 1.0))


def tone_detail(y, base, rules):
    d = k(rules, "tone", "detailGain", 1.0)
    if abs(d - 1.0) <= 1e-9:
        return np.ones_like(np.asarray(y, dtype=np.float64))
    return np.power(np.maximum(1e-6, y) / np.maximum(1e-6, base), d - 1.0)


def contrast_curve(p, contrast, rules):
    m = min(0.95, max(0.05, k(rules, "contrast", "midpoint", 0.46)))
    a = 2.0 ** (contrast * k(rules, "contrast", "slopePerUnit", 0.006))
    p = np.asarray(p, dtype=np.float64)
    below = m * np.power(np.clip(p, 0, None) / m, a)
    above = 1.0 - (1.0 - m) * np.power(np.clip(1.0 - p, 0, None) / (1.0 - m), a)
    out = np.where(p < m, below, above)
    out = np.where(p <= 0.0, 0.0, out)
    out = np.where(p >= 1.0, p, out)
    return out


def contrast(rgb, amount, rules):
    if amount == 0:
        return rgb
    mix = min(1.0, max(0.0, k(rules, "contrast", "lumaMix", 0.5)))
    per = linear(contrast_curve(perceptual(rgb, rules), amount, rules), rules)
    y = luma(rgb, rules)
    ratio = np.where(y > 1e-9, linear(contrast_curve(perceptual(y, rules), amount, rules), rules) / np.maximum(y, 1e-9), 1.0)
    by_luma = rgb * ratio[..., None]
    return per + (by_luma - per) * mix


# ---- dehaze (the atmospheric model, LookMath.dehaze) ---------------------------------------------

def dehaze_airlight(anchor, rules):
    """A, a grey: airlightScale * the anchor's high, or airlight when the anchor has none."""
    high = (anchor or {}).get("high")
    a = high * k(rules, "dehaze", "airlightScale", 1.0) if high is not None else k(rules, "dehaze", "airlight", 1.0)
    return max(0.05, a)


def dehaze_omega(amount, rules):
    return min(0.95, amount * k(rules, "dehaze", "omegaPerUnit", 0.006))


def dehaze_transmission(dark, a, omega, rules):
    p = max(1.0, k(rules, "dehaze", "hazePower", 1.0))
    w = np.power(np.clip(np.asarray(dark, dtype=np.float64) / a, 0.0, 1.0), p)
    return np.maximum(max(0.02, min(1.0, k(rules, "dehaze", "minTransmission", 0.1))), 1.0 - omega * w)


def dehaze(rgb, dark, amount, anchor, rules):
    """(rgb - A) / t + A per channel; `dark` is the (blurred) min channel, shape rgb.shape[:-1]."""
    if amount == 0:
        return rgb
    a = dehaze_airlight(anchor, rules)
    t = dehaze_transmission(dark, a, dehaze_omega(amount, rules), rules)
    return (np.asarray(rgb, dtype=np.float64) - a) / t[..., None] + a


def curve_runs(look):
    return any(look.get("tc") or ()) or any(look.get(key) for key in CURVE_KEYS)


def curve_spline(points):
    """LookMath.CurveSpline: the monotone cubic (Fritsch–Carlson, the page's cSpline) through the
    points after their y are kept in 0…1 and made non-decreasing; flat beyond the first and last
    point. Returns a function of an array."""
    xs = np.array([p[0] for p in points], dtype=np.float64)
    ys = np.maximum.accumulate(np.clip(np.array([p[1] for p in points], dtype=np.float64), 0.0, 1.0))
    n = len(xs)
    if n < 2:
        return lambda x: np.asarray(x, dtype=np.float64)
    d = (ys[1:] - ys[:-1]) / np.maximum(1e-6, xs[1:] - xs[:-1])
    m = np.zeros(n)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        m[i] = 0.0 if d[i - 1] * d[i] <= 0 else (d[i - 1] + d[i]) / 2
    for i in range(n - 1):
        if d[i] == 0:
            m[i] = m[i + 1] = 0.0
            continue
        a, b = m[i] / d[i], m[i + 1] / d[i]
        s = a * a + b * b
        if s > 9:
            t = 3 / np.sqrt(s)
            m[i], m[i + 1] = t * a * d[i], t * b * d[i]

    def f(x):
        x = np.asarray(x, dtype=np.float64)
        i = np.clip(np.searchsorted(xs, x, side="left") - 1, 0, n - 2)
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        t2, t3 = t * t, t * t * t
        y = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
        return np.where(x <= xs[0], ys[0], np.where(x >= xs[-1], ys[-1], np.clip(y, 0.0, 1.0)))
    return f


def curve_region_points(dark, mid, light, rules):
    """The region sliders (tc) as points (LookMath.curveRegionPoints)."""
    per = k(rules, "curve", "regionPerUnit", 0.005)
    dark_at = min(0.45, max(0.05, k(rules, "curve", "darkAt", 0.25)))
    light_at = min(0.95, max(0.55, k(rules, "curve", "lightAt", 0.75)))
    mid_at = min(light_at - 0.05, max(dark_at + 0.05, k(rules, "curve", "midAt", 0.5)))
    return [(0.0, 0.0), (dark_at, dark_at + dark * per), (mid_at, mid_at + mid * per), (light_at, light_at + light * per), (1.0, 1.0)]


def curve_tables(look, rules):
    """LookMath.curveTables: (3, CURVE_NODES), each channel's transfer F_c(M(p)) at p = i / (nodes − 1).
    M is the all-channels point curve when set, else the region sliders; never falling."""
    x = np.linspace(0.0, 1.0, CURVE_NODES)
    tc = tuple(look.get("tc") or (0.0, 0.0, 0.0))
    if look.get("crv"):
        m = curve_spline(look["crv"])(x)
    elif any(tc):
        m = curve_spline(curve_region_points(*tc, rules))(x)
    else:
        m = x
    return np.stack([np.maximum.accumulate(np.clip(curve_spline(look[key])(m) if look.get(key) else m, 0.0, 1.0)) for key in ("crvr", "crvg", "crvb")])


def curve_lookup(table, p):
    """Linear between nodes; above white the curve goes on at slope 1 (LookMath.curveLookup)."""
    p = np.asarray(p, dtype=np.float64)
    x = np.clip(p, 0.0, 1.0) * (len(table) - 1)
    i = np.minimum(np.floor(x), len(table) - 2).astype(int)
    return table[i] + (table[i + 1] - table[i]) * (x - i) + np.maximum(0.0, p - 1.0)


def curve(rgb, look, rules):
    """The stage on colours (..., 3): each channel's perceptual value through its table."""
    t = curve_tables(look, rules)
    p = perceptual(np.asarray(rgb, dtype=np.float64), rules)
    return linear(np.stack([curve_lookup(t[c], p[..., c]) for c in range(3)], axis=-1), rules)


def cbrt_signed(x):
    return np.sign(x) * np.power(np.abs(x), 1.0 / 3.0)


M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
               [0.2119034982, 0.6806995451, 0.1073969566],
               [0.0883024619, 0.2817188376, 0.6299787005]])
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
               [1.9779984951, -2.4285922050, 0.4505937099],
               [0.0259040371, 0.7827717662, -0.8086757660]])
M2I = np.array([[1.0, 0.3963377774, 0.2158037573],
                [1.0, -0.1055613458, -0.0638541728],
                [1.0, -0.0894841775, -1.2914855480]])
M1I = np.array([[4.0767416621, -3.3077115913, 0.2309699292],
                [-1.2684380046, 2.6097574011, -0.3413193965],
                [-0.0041960863, -0.7034186147, 1.7076147010]])


def to_oklab(rgb):
    lms = cbrt_signed(rgb @ M1.T)
    return lms @ M2.T


def from_oklab(lab):
    lms = lab @ M2I.T
    return (lms ** 3) @ M1I.T


def chroma_factor(C, hue_deg, vibrance, saturation, bw, rules):
    if bw:
        return np.zeros_like(C)
    sat = max(0.0, 1.0 + saturation * k(rules, "colour", "saturationPerUnit", 0.01))
    cmax = max(1e-6, k(rules, "colour", "vibranceChromaMax", 0.25))
    dh = np.mod(np.abs(hue_deg - k(rules, "colour", "skinHue", 60.0)), 360.0)
    dh = np.where(dh > 180.0, 360.0 - dh, dh)
    skin = np.exp(-np.power(dh / max(1e-6, k(rules, "colour", "skinWidth", 25.0)), 2))
    protect = 1.0 - k(rules, "colour", "skinProtect", 0.7) * skin if vibrance > 0 else np.ones_like(skin)
    up = k(rules, "colour", "vibrancePerUnit", 0.01)
    per_unit = up if vibrance > 0 else k(rules, "colour", "vibranceDownPerUnit", up)
    taper = 1.0 - min(1.0, max(0.0, k(rules, "colour", "vibranceFloor", 0.0)))
    vib = np.maximum(0.0, 1.0 + vibrance * per_unit * (1.0 - taper * np.minimum(1.0, C / cmax)) * protect)
    return sat * vib


def colour(rgb, vibrance, saturation, bw, rules):
    if vibrance == 0 and saturation == 0 and not bw:
        return rgb
    lab = to_oklab(rgb)
    C = np.hypot(lab[..., 1], lab[..., 2])
    h = np.degrees(np.arctan2(lab[..., 2], lab[..., 1]))
    h = np.where(h < 0, h + 360.0, h)
    f = chroma_factor(C, h, vibrance, saturation, bw, rules)
    f = np.where(C > 1e-9, f, 1.0)
    out = from_oklab(np.stack([lab[..., 0], lab[..., 1] * f, lab[..., 2] * f], axis=-1))
    return np.maximum(0.0, out)


# ---- sky blue (LookSky's `blu`, inside a mask; LookMath.skyBlue) ----------------------------------

SKY_BLUE = dict(hue=257.7, cap_share=0.4, cusp_l=0.60, cusp_c=0.219, turn_full=35.0, turn_none=70.0, grey_full=0.02, grey_none=0.05)


def sky_blue(rgb, amount):
    """LookMath.skyBlue: in Oklab, L held; hue turned toward the target, chroma raised toward a cap."""
    s = min(1.0, max(0.0, amount / 100.0))
    rgb = np.asarray(rgb, dtype=np.float64)
    if s <= 0:
        return rgb
    k = SKY_BLUE
    lab = to_oklab(rgb)
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C = np.hypot(a, b)
    dh = np.fmod(k["hue"] - np.degrees(np.arctan2(b, a)), 360.0)
    dh = np.where(dh > 180, dh - 360, np.where(dh <= -180, dh + 360, dh))
    turn = np.where(C > 1e-9, 1 - smoothstep(k["turn_full"], k["turn_none"], np.abs(dh)), 0.0)
    r = np.radians(s * turn * dh)
    a, b = a * np.cos(r) - b * np.sin(r), a * np.sin(r) + b * np.cos(r)
    lc = np.clip(L, 0, 1)
    cap = k["cap_share"] * np.where(lc <= k["cusp_l"], k["cusp_c"] * lc / k["cusp_l"], k["cusp_c"] * (1 - lc) / (1 - k["cusp_l"]))
    add = s * np.maximum(turn, 1 - smoothstep(k["grey_full"], k["grey_none"], C)) * np.maximum(0, cap - np.hypot(a, b))
    ht = np.radians(k["hue"])
    out = from_oklab(np.stack([L, a + add * np.cos(ht), b + add * np.sin(ht)], axis=-1))
    return np.maximum(out, 0.0)


def mixer_runs(look):
    return any(any(look.get(key) or ()) for key in MIXER_KEYS)


def mixer_centres(rules):
    return np.array([k(rules, "mixer", name, default) for name, default in MIXER_HUES])


def mixer_band(hue_deg, centres):
    """LookMath.mixerBand on an array of hues: (lower band, upper band, the upper band's weight)."""
    h = np.asarray(hue_deg, dtype=np.float64)
    n = len(centres)
    i = np.full(h.shape, n - 1, dtype=int)
    for b in range(n):
        i = np.where(h >= centres[b], b, i)
    j = np.where(i == n - 1, 0, i + 1)
    hi = centres[j] + np.where(j == 0, 360.0, 0.0)
    hh = h + np.where((j == 0) & (h < centres[i]), 360.0, 0.0)
    t = np.clip((hh - centres[i]) / np.maximum(1e-3, hi - centres[i]), 0.0, 1.0)
    return i, j, t * t * (3.0 - 2.0 * t)


def mixer(rgb, look, rules):
    """LookMath.mixer: hue turn, chroma scale and lightness scale per band, in Oklab; a pixel
    without chroma is returned as it came."""
    if not mixer_runs(look):
        return rgb
    rgb = np.asarray(rgb, dtype=np.float64)
    lab = to_oklab(rgb)
    C = np.hypot(lab[..., 1], lab[..., 2])
    h = np.degrees(np.arctan2(lab[..., 2], lab[..., 1]))
    h = np.where(h < 0, h + 360.0, h)
    i, j, w = mixer_band(h, mixer_centres(rules))
    at = lambda key: (lambda v: v[i] + (v[j] - v[i]) * w)(np.asarray(look[key], dtype=np.float64))
    turn = np.radians(at("mixh") * k(rules, "mixer", "hueDegreesPerUnit", 0.3))
    sat = np.maximum(0.0, 1.0 + at("mixs") * k(rules, "mixer", "saturationPerUnit", 0.01))
    L = np.maximum(0.0, lab[..., 0] * (1.0 + at("mixl") * k(rules, "mixer", "luminancePerUnit", 0.003) * C / (C + max(1e-6, k(rules, "mixer", "luminanceChromaKnee", 0.05)))))
    cs, sn = np.cos(turn), np.sin(turn)
    out = from_oklab(np.stack([L, (lab[..., 1] * cs - lab[..., 2] * sn) * sat, (lab[..., 1] * sn + lab[..., 2] * cs) * sat], axis=-1))
    # without chroma, relative to the lightness: an exact grey has C / L near 4e-8 from the matrices' rounding
    return np.where((C > np.maximum(1e-9, 1e-6 * np.abs(lab[..., 0])))[..., None], np.maximum(0.0, out), rgb)


# ---- grade (colour grading: a colour per tone; LookMath.grade) -------------------------------------

def grade_runs(look):
    """Look.Grade.isNeutral, negated: a wheel has an amount or a lightness, or something is lifted."""
    return bool(look.get("grade.lift")) or any(look.get(f"grade.{r}.{part}") for r in GRADE_REGIONS for part in ("s", "l"))


def grade_hue(wheel, rules):
    """LookMath.gradeHue: the wheel's degrees → an Oklab hue angle in degrees, linear between the six hues' own."""
    v = [k(rules, "grade", name, default) for name, default in GRADE_HUES]
    if any(a >= b for a, b in zip(v, v[1:])) or v[5] >= v[0] + 360:
        v = [default for _, default in GRADE_HUES]
    x = (float(wheel) % 360.0) / 60.0
    i = min(5, int(np.floor(x)))
    lo, hi = v[i], (v[0] + 360.0 if i == 5 else v[i + 1])
    return lo + (hi - lo) * (x - i)


def grade_separated(c, rules):
    """LookMath.gradeSeparated: three centres inside 0.05 … 0.97, in order, at least minGap apart."""
    if len(c) != 3 or not all(np.isfinite(c)):
        return [0.25, 0.55, 0.85]
    gap = min(0.2, max(0.02, k(rules, "grade", "minGap", 0.08)))
    a = sorted(float(v) for v in c)
    lo = min(0.95 - 2 * gap, max(0.05, a[0]))
    hi = min(0.97, max(lo + 2 * gap, a[2]))
    return [lo, min(hi - gap, max(lo + gap, a[1])), hi]


def grade_fixed_centres(rules):
    return grade_separated([k(rules, "grade", "shadowsAt", 0.25), k(rules, "grade", "midtonesAt", 0.55), k(rules, "grade", "highlightsAt", 0.85)], rules)


def grade_centres(look, anchor, as_shot, rules, linear_base=False):
    """LookMath.gradeCentres(look:anchor:…): the fixed regions, or with grade.rel the photo's own dark,
    middle and bright tones (anchor["tones"], luma percentiles of the developed frame) as greys through
    the stages before the grade, as Oklab L. `anchor` is the photo's as measured."""
    fixed = grade_fixed_centres(rules)
    tones = (anchor or {}).get("tones")
    if not look.get("grade.rel") or not tones or len(tones) != 3:
        return fixed
    l, a, greys = dict(look), dict(anchor), [float(t) for t in tones]
    if linear_base and look["ev"] != 0 and "profile" in rules.get("stages", {}):
        greys = [exposure_through_profile(t, look["ev"], rules) for t in greys]
        a["mean"] = exposure_through_profile(a["mean"], look["ev"], rules)
        if a.get("high") is not None:
            a["high"] = exposure_through_profile(a["high"], look["ev"], rules)
        l["ev"] = 0.0
    at = [float(to_oklab(flat(np.full(3, max(0.0, g)), l, as_shot, rules, anchor=a, up_to="grade"))[0]) for g in greys]
    return grade_separated(at, rules) if all(np.isfinite(at)) else fixed


def grade_form(look, centres, rules):
    """LookMath.GradeForm: the stage's numbers for one look and its regions' centres."""
    kk = lambda n, d: k(rules, "grade", n, d)
    c = grade_separated(centres, rules)
    b = min(100.0, max(0.0, look.get("grade.blend", 50.0)))
    at0, at50, at100 = kk("blendAt0", 0.1), kk("blendAt50", 1.0), kk("blendAt100", 2.5)
    wide = max(0.02, at0 + (at50 - at0) * b / 50 if b <= 50 else at50 + (at100 - at50) * (b - 50) / 50)
    f = {"centres": c, "edge1": (c[0] + c[1]) / 2, "inv_width1": 1 / max(1e-3, wide * (c[1] - c[0])),
         "edge2": (c[1] + c[2]) / 2, "inv_width2": 1 / max(1e-3, wide * (c[2] - c[1])),
         "balance_gamma": 2.0 ** (-look.get("grade.bal", 0.0) / 100 * kk("balanceStops", 1.0)), "envelope_gamma": max(0.05, kk("envelopeGamma", 1.0))}
    f["lift_power"] = max(1.0, kk("liftPower", 3.0))
    f["lift"] = min(0.9 / f["lift_power"], max(0.0, look.get("grade.lift", 0.0) * kk("liftPerUnit", 0.0012)))
    per = kk("chromaPerUnit", 0.001)
    for r, name in zip(GRADE_REGIONS, ("shadows", "midtones", "highlights", "global")):
        amount = look.get(f"grade.{r}.s", 0.0) * per * max(0.0, kk(name + "Chroma", 1.0))
        h = np.radians(grade_hue(look.get(f"grade.{r}.h", 0.0), rules))
        f[name] = (amount * np.cos(h), amount * np.sin(h))
    lums = [look.get(f"grade.{r}.l", 0.0) + look.get("grade.all.l", 0.0) for r in ("sh", "mid", "hi")]
    f["lum"] = None
    if any(lums):
        per_l = kk("luminancePerUnit", 0.005)
        xs = [x ** (1 / f["balance_gamma"]) for x in c]
        f["lum"] = curve_spline([(0.0, 0.0)] + [(x, x ** (2.0 ** (-l * per_l))) for x, l in zip(xs, lums)] + [(1.0, 1.0)])
    f["skin_protect"] = min(1.0, max(0.0, kk("skinProtect", 0.8))) if look.get("grade.skin", True) else 0.0
    f["skin_hue"] = kk("skinHue", k(rules, "colour", "skinHue", 60.0))
    f["skin_width"] = max(1e-6, kk("skinWidth", k(rules, "colour", "skinWidth", 25.0)))
    f["skin_lo"] = max(0.0, kk("skinChromaLo", 0.02))
    f["skin_hi"] = max(f["skin_lo"] + 1e-6, kk("skinChromaHi", 0.05))
    f["knee"] = min(0.98, max(0.5, kk("gamutKnee", 0.8)))
    return f


def grade_step(x):
    return 0.5 - 0.5 * np.cos(np.pi * np.clip(x + 0.5, 0.0, 1.0))


def grade_weights(L, f):
    """LookMath.gradeWeights: (shadows, midtones, highlights), never negative, summing to 1."""
    t = np.power(np.clip(L, 0.0, 1.0), f["balance_gamma"])
    s1, s2 = grade_step((t - f["edge1"]) * f["inv_width1"]), grade_step((t - f["edge2"]) * f["inv_width2"])
    return 1 - s1, s1 * (1 - s2), s1 * s2


def grade_in_gamut(L, a, b):
    return from_oklab(np.stack([L, a, b], axis=-1)).min(axis=-1) >= 0


def grade(rgb, f):
    """LookMath.grade on colours (..., 3) in the linear working space."""
    rgb = np.asarray(rgb, dtype=np.float64)
    lab = to_oklab(rgb)
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    ws, wm, wh = grade_weights(L, f)
    L1 = np.where((L > 0) & (L < 1), f["lum"](L), L) if f["lum"] is not None else L
    ratio = np.where(L > 1e-6, L1 / np.where(L > 1e-6, L, 1.0), 1.0)
    a, b = a * ratio, b * ratio
    L2 = L1 + f["lift"] * np.power(1 - np.clip(L1, 0.0, 1.0), f["lift_power"]) if f["lift"] > 0 else L1
    dx = f["global"][0] + ws * f["shadows"][0] + wm * f["midtones"][0] + wh * f["highlights"][0]
    dy = f["global"][1] + ws * f["shadows"][1] + wm * f["midtones"][1] + wh * f["highlights"][1]
    C0 = np.hypot(a, b)
    if f["skin_protect"] > 0:
        dh = np.mod(np.abs(np.degrees(np.arctan2(b, a)) - f["skin_hue"]), 360.0)
        dh = np.where(dh > 180.0, 360.0 - dh, dh)
        m = np.where(C0 > 1e-9, f["skin_protect"] * np.exp(-np.power(dh / f["skin_width"], 2)) * smoothstep(f["skin_lo"], f["skin_hi"], C0), 0.0)
        ux, uy = np.cos(np.radians(f["skin_hue"])), np.sin(np.radians(f["skin_hue"]))
        along = np.maximum(0.0, dx * ux + dy * uy)
        dx, dy = (1 - m) * dx + m * along * ux, (1 - m) * dy + m * along * uy
    Lc = np.clip(L2, 0.0, 1.0)
    envelope = np.power(np.maximum(0.0, 4 * Lc * (1 - Lc)), f["envelope_gamma"])
    dx, dy = dx * envelope, dy * envelope
    same = (dx == 0) & (dy == 0) & (L2 == L)
    a1, b1 = a + dx, b + dy
    C1 = np.hypot(a1, b1)
    knee = f["knee"]
    squeeze = (C1 > 1e-9) & ~grade_in_gamut(L2, a1 / knee, b1 / knee)
    lo, hi = np.zeros_like(C1), np.full_like(C1, 1 / knee)
    for _ in range(GRADE_GAMUT_STEPS):
        mid = (lo + hi) / 2
        inside = grade_in_gamut(L2, a1 * mid, b1 * mid)
        lo, hi = np.where(inside, mid, lo), np.where(inside, hi, mid)
    u = 1 / np.maximum(1e-6, lo)
    soft = knee + (1 - knee) * (1 - np.exp(-(u - knee) / (1 - knee)))
    s = np.where(squeeze, np.minimum(lo, np.maximum(lo * soft, np.minimum(1.0, C0 / np.maximum(C1, 1e-12)))), 1.0)
    out = np.maximum(0.0, from_oklab(np.stack([L2, a1 * s, b1 * s], axis=-1)))
    return np.where(same[..., None], rgb, out)


def clarity(q, base, amount, rules):
    mid = 1.0 - np.power(np.abs(2.0 * np.clip(q, 0.0, 1.0) - 1.0), k(rules, "clarity", "midtonePower", 2.0))
    return np.maximum(0.0, q + amount * k(rules, "clarity", "amountPerUnit", 0.01) * (q - base) * mid)


def sharpen(q, blur, amount, rules):
    hp = q - blur
    t = max(1e-6, k(rules, "sharpen", "threshold", 0.01))
    mask = smoothstep(t, 2.0 * t, np.abs(hp))
    return np.maximum(0.0, q + amount * k(rules, "sharpen", "amountPerUnit", 0.01) * hp * mask)


def vignette_form(shape, vignette, aspect, rules):
    """LookMath.VignetteForm: the vignette's numbers for one frame, on the page's scale. shape =
    (midpoint, roundness, feather, highlights); aspect = width / height. Roundness 0 is the frame's
    ellipse, +100 a circle in pixels, -100 the frame's rectangle."""
    v = lambda n, d: k(rules, "vignette", n, d)
    mid, rnd, fea, hl = shape
    d0 = v("midpointAt0", 0.5) + mid / 100.0 * v("midpointPer100", 0.5)
    w = max(1e-3, v("featherAt0", 0.08) + fea / 100.0 * v("featherPer100", 0.6))
    e0 = d0 - v("featherInside", 0.3) * w
    q = min(100.0, max(-100.0, rnd))
    a = min(100.0, max(0.01, aspect)); t = max(0.0, q) / 100.0; n = np.sqrt((a * a + 1.0) / 2.0)
    power = 2.0 + (-q / 100.0) * (max(2.0, v("rectPower", 8.0)) - 2.0) if q < 0 else 2.0
    sx, sy = 1.0 + t * (a / n - 1.0), 1.0 + t * (1.0 / n - 1.0)
    return {"edge0": e0, "edge1": e0 + w, "sx": float(sx), "sy": float(sy), "power": power,
            "norm": float(1.0 / (sx ** power + sy ** power) ** (1.0 / power)),
            "keep": min(1.0, max(0.0, hl / 100.0)) if vignette < 0 else 0.0, "keepPower": max(0.1, v("highlightsPower", 2.0)),
            "stopsPerUnit": v("stopsPerUnit", 0.02)}


def vignette_distance(u, v, form):
    """0 at the centre, 1 at the corners; u, v in −1…1 across the frame."""
    p = form["power"]
    return np.power(np.power(np.abs(u) * form["sx"], p) + np.power(np.abs(v) * form["sy"], p), 1.0 / p) * form["norm"]


def vignette(rgb, d, vignette, form, rules):
    """LookMath.vignette: the stage on colours (..., 3) at distance d (vignette_distance)."""
    rgb = np.asarray(rgb, dtype=np.float64)
    stops = vignette * form["stopsPerUnit"] * smoothstep(form["edge0"], form["edge1"], d)
    if form["keep"] > 0:
        p = np.clip(perceptual(luma(rgb, rules), rules), 0.0, 1.0)
        stops = stops * (1.0 - form["keep"] * np.power(p, form["keepPower"]))
    return rgb * np.asarray(2.0 ** stops)[..., None]


# ---- outputTransform (the display mapper) -------------------------------------------------------

GREY = TONE_REFERENCE
WHITE_EV = float(np.log2(1.0 / GREY))      # display white, in stops above mid grey


def mapper(rules):
    """"clamp", "hueClamp" (what ships) or "sigmoid" (LookRules.mapper)."""
    return rules["stages"].get("outputTransform", {}).get("mapper") or "clamp"


def display_mapper(rules):
    """LookMath.DisplayMapper's numbers: (kneeEV, maxEV, inset, rotate, hueKeep), kept in range."""
    o = lambda n, d: k(rules, "outputTransform", n, d)
    return (min(WHITE_EV - 0.05, o("kneeEV", 2.0)), max(WHITE_EV + 0.05, o("maxEV", 6.5)), min(0.9, max(0.0, o("inset", 0.2))),
            o("rotate", 0.0), min(1.0, max(0.0, o("hueKeep", 1.0))))


def mapper_matrices(inset, rotate):
    """(inset, outset): every primary `inset` of the way to white, turned `rotate` degrees about the
    grey axis, and the inverse. Rows sum to 1."""
    t = np.radians(rotate); c = np.cos(t); d = (1.0 - c) / 3.0; s = np.sin(t) / np.sqrt(3.0)
    turn = np.array([[c + d, d - s, d + s], [d + s, c + d, d - s], [d - s, d + s, c + d]])
    return (1.0 - inset) * turn + inset / 3.0, turn.T / (1.0 - inset) - inset / (3.0 * (1.0 - inset))


def shoulder(x, knee_ev, max_ev):
    """One channel through the shoulder: the identity up to the knee, then in log2 around mid grey
    L' = knee + H·(1 − (1 − u)^q), q = (max − knee) / H, reaching 1 at max_ev with slope 0."""
    x = np.asarray(x, dtype=np.float64)
    knee, h = GREY * 2.0 ** knee_ev, WHITE_EV - knee_ev
    u = (np.log2(np.clip(x, knee, GREY * 2.0 ** max_ev) / GREY) - knee_ev) / (max_ev - knee_ev)
    return np.where(x > knee, GREY * 2.0 ** (knee_ev + h * (1.0 - np.power(np.maximum(0.0, 1.0 - u), (max_ev - knee_ev) / h))), x)


def hue_clamp(c, rules):
    """LookMath.hueClamp: the clamp inside white; past it, in perceptual space, the largest channel to
    1, the smallest to min(itself, 1), the middle kept between them."""
    x = np.maximum(np.asarray(c, dtype=np.float64), 0.0)
    g = float(rules.get("perceptualGamma", 2.2))
    p = np.power(x, 1.0 / g)
    pmx, pmn = p.max(axis=-1, keepdims=True), p.min(axis=-1, keepdims=True)
    lo, span = np.minimum(pmn, 1.0), pmx - pmn
    q = np.where(span > 1e-9, lo + (1.0 - lo) * (p - pmn) / np.where(span > 1e-9, span, 1.0), 1.0)
    return np.where(x.max(axis=-1, keepdims=True) > 1.0, np.power(q, g), x)


def output_transform(rgb, rules):
    """LookMath.output: the rules' mapper on colours (..., 3), inside 0…1 (linear, working space)."""
    c = np.asarray(rgb, dtype=np.float64)
    if mapper(rules) == "hueClamp":
        return hue_clamp(c, rules)
    if mapper(rules) != "sigmoid":
        return np.clip(c, 0.0, 1.0)
    knee_ev, max_ev, inset, rotate, hue_keep = display_mapper(rules)
    m, o = mapper_matrices(inset, rotate)
    x = np.minimum(c @ m.T, GREY * 2.0 ** max_ev)
    p = shoulder(x, knee_ev, max_ev)
    xmax, xmin = x.max(axis=-1, keepdims=True), x.min(axis=-1, keepdims=True)
    pmax, pmin = p.max(axis=-1, keepdims=True), p.min(axis=-1, keepdims=True)
    span = xmax - xmin
    kept = pmin + (x - xmin) * ((pmax - pmin) / np.where(span > 1e-6, span, 1.0))
    p = np.where(span > 1e-6, p + (kept - p) * hue_keep, p)
    return np.clip(p @ o.T, 0.0, 1.0)


def apply_luma_ratio(rgb, y_new, y_old):
    ratio = np.where(y_old > 1e-9, y_new / np.maximum(y_old, 1e-9), 1.0)
    return rgb * ratio[..., None]


# ---- the chain ----------------------------------------------------------------------------------

def exposure_through_profile(y, ev, rules):
    """LookMath.exposureThroughProfile: a profiled grey of luma y, its linear grey gained by 2^ev and
    profiled again (how the tone anchor moves with Exposure on a linear base)."""
    stage = rules.get("stages", {}).get("profile")
    if not ev or not stage:
        return float(y)
    import profile_math
    f = lambda x, st=stage: float(luma(profile_math.profile(np.array([x, x, x], dtype=np.float64), st, rules), rules))
    hi = 1.0
    while f(hi) < y and hi < 4096:
        hi *= 2
    lo = 0.0
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if f(mid) < y else (lo, mid)
    return f((lo + hi) / 2, exposed_profile(rules, ev))


def profile_with_ev(rgb, ev, rules):
    """The camera profile with the look's Exposure added to its own (Developed.linear)."""
    import profile_math
    stage = exposed_profile(rules, ev)
    return profile_math.profile(rgb, stage, rules)


def exposed_profile(rules, ev):
    """LookMath.exposed: the profile stage carrying Exposure on the sensor data, the gain on (x + δ) less δ."""
    stage = json.loads(json.dumps(rules["stages"]["profile"]))
    e0 = float(stage["coefficients"].get("exposure", 0.0)); g0 = 2.0 ** e0; s = 2.0 ** float(ev) - 1.0
    if ev < 0:
        stage["coefficients"]["offset"] = k(rules, "exposure", "blackOffset", 0.0) * g0 * s
    else:
        stage["coefficients"]["lift"] = k(rules, "exposure", "liftAmount", 0.0) * g0 * s
        stage["coefficients"]["liftCentre"] = k(rules, "exposure", "liftCentre", -7.5)
        stage["coefficients"]["liftWidth"] = k(rules, "exposure", "liftWidth", 3.25)
    stage["coefficients"]["exposure"] = e0 + float(ev)
    return stage


def flat(rgb, look, as_shot, rules, vignette_r=0.0, anchor=None, aspect=1.5, linear_base=False, up_to=None):
    """Every stage on colours (..., 3) where blur(x) == x (LookMath.flat). linear_base: rgb is the linear
    decode; the profile runs first carrying Exposure, and the exposure stage is skipped. up_to: stop
    before that stage."""
    c = np.array(rgb, dtype=np.float64)
    anchor = dict(anchor or REFERENCE_ANCHOR)
    photo = dict(anchor)                 # as measured: the grade's relative regions start from it
    exposed = bool(linear_base and "profile" in rules.get("stages", {}))
    if exposed:
        c = profile_with_ev(c, look["ev"], rules)
    order = [s for s in rules.get("order", ["rawDevelop"] + STAGES + ["outputTransform"]) if s in STAGES]
    for stage in order:
        if stage == up_to:
            return c
        if stage == "exposure":
            if look["ev"] != 0 and exposed:
                anchor["mean"] = exposure_through_profile(anchor["mean"], look["ev"], rules)
                if anchor.get("high") is not None:
                    anchor["high"] = exposure_through_profile(anchor["high"], look["ev"], rules)
            elif look["ev"] != 0:
                c = exposure(c, look["ev"], rules)
                anchor["mean"] = float(exposure(anchor["mean"], look["ev"], rules))
                if anchor.get("high") is not None:
                    anchor["high"] = float(exposure(anchor["high"], look["ev"], rules))
        elif stage == "whiteBalance":
            if look["wb"] is not None:
                # scene gains through the tone curve, per channel (LookMath.flat)
                c = through_curve(c, white_balance_gains(look["wb"], as_shot, rules), max(0.05, k(rules, "whiteBalance", "white", 1.0)))
        elif stage == "whitesBlacks":
            if look["wh"] != 0:
                c = linear(whites_blacks(perceptual(c, rules), look["wh"], rules), rules)
            bc = blacks_curve(look["bl"], rules)
            if bc is not None:
                c = blacks(c, bc)
        elif stage == "tone":
            if look["hl"] != 0 or look["sh"] != 0:
                y = luma(c, rules)
                g = tone_gain(y, anchor, look["hl"], look["sh"], rules)
                c = through_curve(c * tone_detail(y, y, rules)[..., None], g[..., None], tone_white(rules))
                c = tone_chroma(c, y, look["hl"], rules)
        elif stage == "contrast":
            c = contrast(c, look["con"], rules)
        elif stage == "dehaze":
            if look["dhz"] != 0:
                c = dehaze(c, c.min(axis=-1), look["dhz"], anchor, rules)
        elif stage == "curve":
            if curve_runs(look):
                c = curve(c, look, rules)
        elif stage == "colour":
            c = colour(c, look["vib"], look["sat"], look["bw"], rules)
        elif stage == "mixer":
            c = mixer(c, look, rules)
        elif stage == "grade":
            if grade_runs(look):
                c = grade(c, grade_form(look, grade_centres(look, photo, as_shot, rules, linear_base), rules))
        elif stage == "vignette":
            if look["vig"] != 0:
                shape = tuple(look.get("vigs") or VIGNETTE_SHAPE)
                c = vignette(c, vignette_r, look["vig"], vignette_form(shape, look["vig"], aspect, rules), rules)
    return c


def apply_image(img, look, as_shot, rules, sigma_scale=None, linear_base=False):
    """The chain on a whole image (H, W, 3) in the working space, blurs included (scipy). The
    blur radii are fractions of the long edge, as in the graph; sharpen's is radiusPx at refPx.
    linear_base: img is the linear decode; the profile runs first carrying Exposure (Developed.linear)."""
    from scipy.ndimage import gaussian_filter
    c = np.array(img, dtype=np.float64)
    long_edge = max(c.shape[0], c.shape[1])
    exposed = bool(linear_base and "profile" in rules.get("stages", {}))
    if exposed:
        anchor = tone_anchor(profile_with_ev(c, 0.0, rules), rules)     # of the profiled frame, as the app measures it
        photo, given = dict(anchor), look                                # as measured, and the look with its Exposure: the grade's regions
        c = profile_with_ev(c, look["ev"], rules)
        if look["ev"] != 0:
            anchor["mean"] = exposure_through_profile(anchor["mean"], look["ev"], rules)
            anchor["high"] = exposure_through_profile(anchor["high"], look["ev"], rules)
        look = {**look, "ev": 0.0}
    else:
        anchor = tone_anchor(c, rules)        # of the developed frame, before any stage
        photo, given = dict(anchor), look
    order = [s for s in rules.get("order", ["rawDevelop"] + STAGES + ["outputTransform"]) if s in STAGES]
    for stage in order:
        if stage in ("exposure", "whiteBalance", "whitesBlacks", "contrast", "curve", "colour", "mixer"):
            one = {**look, "hl": 0, "sh": 0, "vig": 0, "clr": 0, "shp": 0}
            sub = {"stages": rules["stages"], "order": ["rawDevelop", stage, "outputTransform"],
                   "perceptualGamma": gamma(rules), "luma": list(luma_weights(rules))}
            c = flat(c, one, as_shot, sub)
            if stage == "exposure" and look["ev"] != 0:
                anchor["mean"] = float(exposure(anchor["mean"], look["ev"], rules))
                anchor["high"] = float(exposure(anchor["high"], look["ev"], rules))
        elif stage == "grade" and grade_runs(look):
            c = grade(c, grade_form(look, grade_centres(given, photo, as_shot, rules, exposed), rules))
        elif stage == "tone" and (look["hl"] != 0 or look["sh"] != 0):
            y = luma(c, rules)
            base = gaussian_filter(y, k(rules, "tone", "radiusFraction", 0.03) * long_edge, mode="nearest")
            g = tone_gain(base, anchor, look["hl"], look["sh"], rules)
            c = through_curve(c * tone_detail(y, base, rules)[..., None], g[..., None], tone_white(rules))
            c = tone_chroma(c, base, look["hl"], rules)
        elif stage == "dehaze" and look["dhz"] != 0:
            dark = gaussian_filter(c.min(axis=-1), k(rules, "dehaze", "radiusFraction", 0.02) * long_edge, mode="nearest")
            c = dehaze(c, dark, look["dhz"], anchor, rules)
        elif stage == "clarity" and look["clr"] != 0:
            y = luma(c, rules)
            q = perceptual(y, rules)
            base = gaussian_filter(q, k(rules, "clarity", "radiusFraction", 0.02) * long_edge, mode="nearest")
            c = apply_luma_ratio(c, linear(clarity(q, base, look["clr"], rules), rules), y)
        elif stage == "sharpen" and look["shp"] != 0:
            y = luma(c, rules)
            q = perceptual(y, rules)
            sigma = k(rules, "sharpen", "radiusPx", 1.0) * long_edge / max(1.0, k(rules, "sharpen", "refPx", 2048))
            base = gaussian_filter(q, sigma, mode="nearest") if sigma > 0.05 else q
            c = apply_luma_ratio(c, linear(sharpen(q, base, look["shp"], rules), rules), y)
        elif stage == "vignette" and look["vig"] != 0:
            h, w = c.shape[:2]
            yy, xx = np.mgrid[0:h, 0:w]
            form = vignette_form(tuple(look.get("vigs") or VIGNETTE_SHAPE), look["vig"], w / h, rules)
            d = vignette_distance((xx + 0.5 - w / 2) / (w / 2), ((h - 1 - yy) + 0.5 - h / 2) / (h / 2), form)
            c = vignette(c, d, look["vig"], form, rules)
    return c


# ---- video bases (LookMath.videoBase): a clip's code values into the working space -------------

VIDEO_BASES = ("slog3", "hlg", "rec709", "appleLog", "fLog", "fLog2", "vLog")
VIDEO_NARROW = ("hlg", "rec709", "appleLog")     # narrow-range signals; the camera log curves are code/1023
SGAMUT3CINE_TO_709 = np.array([[1.626947409729, -0.54013853887, -0.086808870859],
                               [-0.178515527115, 1.417940927464, -0.239425400349],
                               [-0.044436115009, -0.195919966172, 1.240356081181]])
BT2020_TO_709 = np.array([[1.660491002108, -0.587641138789, -0.07284986332],
                          [-0.124550474522, 1.132899897126, -0.008349422604],
                          [-0.018150763355, -0.100578898008, 1.118729661363]])
V_GAMUT_TO_709 = np.array([[1.806575883725, -0.695697274084, -0.110878609641],
                           [-0.170090343102, 1.305955216095, -0.135864872993],
                           [-0.025205784017, -0.154468329361, 1.179674113377]])
# the shared tone map: display value (sRGB-encoded) at S-Log3 code i/32, Skim's SL3T
VIDEO_TONE = np.array([0.0000, 0.0225, 0.0459, 0.0709, 0.0984, 0.1292, 0.1631, 0.1996, 0.2387, 0.2810, 0.3268,
                       0.3766, 0.4301, 0.4876, 0.5500, 0.6167, 0.6851, 0.7530, 0.8170, 0.8740, 0.9223, 0.9604,
                       0.9866, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000])
SLOG3_CUT = 171.2102946929
HLG_GREY_SCALE = 0.18 / (0.38 * 0.38 / 3)
HLG_A, HLG_B, HLG_C = 0.17883277, 0.28466892, 0.55991073


def slog3_to_linear(v):
    c = np.asarray(v, dtype=np.float64) * 1023
    return np.where(c >= SLOG3_CUT, 10 ** ((c - 420) / 261.5) * 0.19 - 0.01, (c - 95) * 0.01125 / (SLOG3_CUT - 95))


def linear_to_slog3(x):
    x = np.asarray(x, dtype=np.float64)
    return np.where(x >= 0.01125, (420 + np.log10((np.maximum(x, 0.01125) + 0.01) / 0.19) * 261.5) / 1023,
                    (x * (SLOG3_CUT - 95) / 0.01125 + 95) / 1023)


def hlg_to_linear(e):
    e = np.asarray(e, dtype=np.float64)
    return np.where(e <= 0.5, np.maximum(e, 0) ** 2 / 3, (np.exp((np.maximum(e, 0.5) - HLG_C) / HLG_A) + HLG_B) / 12)


def rec709_encode(l):
    l = np.asarray(l, dtype=np.float64)
    return np.where(l < 0.018, 4.5 * l, 1.099 * np.power(np.maximum(l, 0.018), 0.45) - 0.099)


def rec709_decode(e):
    e = np.asarray(e, dtype=np.float64)
    return np.where(e < 0.081, e / 4.5, np.power((np.maximum(e, 0.081) + 0.099) / 1.099, 1 / 0.45))


def narrow_range(v):
    return (np.asarray(v, dtype=np.float64) * 1023 - 64) / 876


def video_tone_map(x):
    """The shared tone map, per channel: scene light (grey 0.18) → working space."""
    p = np.clip(linear_to_slog3(x), 0.0, 1.0) * (len(VIDEO_TONE) - 1)
    i = np.minimum(np.floor(p).astype(int), len(VIDEO_TONE) - 2)
    f = p - i
    return srgb_decode(VIDEO_TONE[i] + (VIDEO_TONE[i + 1] - VIDEO_TONE[i]) * f)


def apple_log_to_linear(p):
    """Apple Log (Apple Log Profile white paper): signal → scene reflectance, 18 % grey at 0.4883."""
    p = np.asarray(p, dtype=np.float64)
    r0, rt, c, beta, gamma, delta = -0.05641088, 0.01, 47.28711236, 0.00964052, 0.08550479, 0.69336945
    pt = c * (rt - r0) ** 2
    return np.where(p < pt, np.sqrt(np.maximum(p, 0) / c) + r0, 2.0 ** ((np.maximum(p, pt) - delta) / gamma) - beta)


F_LOG = dict(a=0.555556, b=0.009468, c=0.344676, d=0.790453, e=8.735631, f=0.092864, cut1=0.00089)
F_LOG2 = dict(a=5.555556, b=0.064829, c=0.245281, d=0.384316, e=8.799461, f=0.092864, cut1=0.000889)


def f_log_to_linear(v, two=False):
    """Fujifilm F-Log / F-Log2 (Data Sheets): code/1023 → scene reflectance."""
    k = F_LOG2 if two else F_LOG
    v = np.asarray(v, dtype=np.float64)
    return np.where(v >= k["e"] * k["cut1"] + k["f"], (10 ** ((v - k["d"]) / k["c"]) - k["b"]) / k["a"], (v - k["f"]) / k["e"])


def v_log_to_linear(v):
    """Panasonic V-Log (Reference manual): code/1023 → scene reflectance."""
    v = np.asarray(v, dtype=np.float64)
    return np.where(v < 0.181, (v - 0.125) / 5.6, 10 ** ((v - 0.598206) / 0.241514) - 0.00873)


SCENE_DECODE = {"slog3": slog3_to_linear, "hlg": lambda e: hlg_to_linear(e) * HLG_GREY_SCALE, "appleLog": apple_log_to_linear,
                "fLog": f_log_to_linear, "fLog2": lambda v: f_log_to_linear(v, True), "vLog": v_log_to_linear}
GAMUT_TO_709 = {"slog3": SGAMUT3CINE_TO_709, "vLog": V_GAMUT_TO_709}


def video_scene(code, base, narrow=True):
    """Scene light (Rec.709 primaries, grey 0.18) of a clip's code values (..., 3), before the gain; for
    rec709, the inverse OETF."""
    v = np.asarray(code, dtype=np.float64)
    if base not in VIDEO_BASES:
        raise ValueError(base)
    e = narrow_range(v) if narrow and base in VIDEO_NARROW else v
    if base == "rec709":
        return rec709_decode(e)
    return SCENE_DECODE[base](e) @ GAMUT_TO_709.get(base, BT2020_TO_709).T


def video_render(x, base):
    """Scene light (after the gain) → the working space: the shared tone map, or for rec709 the OETF + sRGB decode."""
    return srgb_decode(rec709_encode(x)) if base == "rec709" else video_tone_map(x)


# white balance on scene light (LookMath.videoWhiteGains): von Kries in Rec.709 RGB between Planckian whites

def planck_xy(k):
    t = min(25000.0, max(1667.0, float(k)))
    a = 1e3 / t
    x = (-0.2661239 * a ** 3 - 0.2343589 * a * a + 0.8776956 * a + 0.179910) if t <= 4000 else \
        (-3.0258469 * a ** 3 + 2.1070379 * a * a + 0.2226347 * a + 0.240390)
    if t <= 2222:
        y = -1.1063814 * x ** 3 - 1.34811020 * x * x + 2.18555832 * x - 0.20219683
    elif t <= 4000:
        y = -0.9549476 * x ** 3 - 1.37418593 * x * x + 2.09137015 * x - 0.16748867
    else:
        y = 3.0817580 * x ** 3 - 5.87338670 * x * x + 3.75112997 * x - 0.37001483
    return x, y


def white_rgb(kelvin, tint):
    """(kelvin, tint) → linear Rec.709 white with green 1; tint moves off the locus by tint/3000 in CIE 1960 uv."""
    def uv(k):
        x, y = planck_xy(k)
        d = -2 * x + 12 * y + 3
        return 4 * x / d, 6 * y / d
    k = min(25000.0, max(1667.0, float(kelvin)))
    u0, v0 = uv(k)
    u1, v1 = uv(k * 1.01)
    ua, va = uv(k / 1.01)
    nu, nv = -(v1 - va), u1 - ua
    n = max(1e-12, (nu * nu + nv * nv) ** 0.5)
    nu, nv = nu / n, nv / n
    if nv < 0:
        nu, nv = -nu, -nv
    u, v = u0 + nu * tint / 3000, v0 + nv * tint / 3000
    x, y = 3 * u / (2 * u - 8 * v + 4), 2 * v / (2 * u - 8 * v + 4)
    X, Z = x / y, (1 - x - y) / y
    r = 3.2404542 * X - 1.5371385 - 0.4985314 * Z
    g = -0.9692660 * X + 1.8760108 + 0.0415560 * Z
    b = 0.0556434 * X - 0.2040259 + 1.0572252 * Z
    return np.array([r / g, 1.0, b / g])


def video_white_gains(target, as_shot):
    """Per-channel gains on scene light taking a white lit as `as_shot` (K, tint) to one lit as `target`."""
    if target is None:
        return np.ones(3)
    a, b = white_rgb(*as_shot), white_rgb(*target)
    return np.array([a[0] / b[0], 1.0, a[2] / b[2]])


def video_base(code, base, ev=0.0, narrow=True, gains=None):
    """LookMath.videoBase: code values (code/1023, ..., 3) → the working space, Exposure and white balance
    (`gains`, video_white_gains) on scene light."""
    g = (np.ones(3) if gains is None else np.asarray(gains, dtype=np.float64)) * 2.0 ** float(ev)
    return video_render(video_scene(code, base, narrow) * g, base)


# ---- the check against lumina-render ramp -----------------------------------------------------

def check(path, tolerance=0.02):
    """Compare a `lumina-render ramp` dump with this mirror. Returns (worst_abs_error, rows)."""
    with open(path) as f:
        dump = json.load(f)
    rules = {"stages": {s: {"coefficients": c} for s, c in dump["rules"].items()}, "perceptualGamma": dump["perceptualGamma"],
             "order": dump["order"]}
    rules["stages"].setdefault("outputTransform", {"coefficients": {}})["mapper"] = dump.get("mapper", "clamp")
    look = parse_look(dump["look"])
    as_shot = (dump["asShot"]["kelvin"], dump["asShot"]["tint"])
    worst, rows = 0.0, []
    for row in dump["patches"]:
        mine = flat(np.array(row["in"]), look, as_shot, rules)
        graph = np.array(row["graph"])
        swift = np.array(row["math"])
        e_graph = float(np.max(np.abs(mine - graph)))
        e_swift = float(np.max(np.abs(mine - swift)))
        worst = max(worst, e_graph, e_swift)
        rows.append((row["in"], list(mine), list(graph), list(swift), e_graph, e_swift))
    # outputTransform alone (the dump's mapper), on colours up to far above white
    for row in dump.get("display", []):
        mine = output_transform(np.array(row["in"]), rules)
        e_graph = float(np.max(np.abs(mine - np.array(row["graph"]))))
        e_swift = float(np.max(np.abs(mine - np.array(row["math"]))))
        worst = max(worst, e_graph, e_swift)
        rows.append((row["in"], list(mine), row["graph"], row["math"], e_graph, e_swift))
    # colour grading (the `grade` stage), each row with its own look, on greys and colours
    for row in dump.get("grade", []):
        mine = flat(np.array(row["in"]), parse_look(row["look"]), as_shot, rules)
        e_graph = float(np.max(np.abs(mine - np.array(row["graph"]))))
        e_swift = float(np.max(np.abs(mine - np.array(row["math"]))))
        worst = max(worst, e_graph, e_swift)
        rows.append((row["in"], list(mine), row["graph"], row["math"], e_graph, e_swift))
    # sky blue alone (LookSky's `blu`), on sky-like colours
    for row in dump.get("skyBlue", []):
        mine = sky_blue(np.array(row["in"]), row["amount"])
        e_graph = float(np.max(np.abs(mine - np.array(row["graph"]))))
        e_swift = float(np.max(np.abs(mine - np.array(row["math"]))))
        worst = max(worst, e_graph, e_swift)
        rows.append((row["in"], list(mine), row["graph"], row["math"], e_graph, e_swift))
    # the video bases alone (LookMath.videoBase), code values through each camera's base
    for row in dump.get("videoBase", []):
        wb = row.get("wb")
        gains = video_white_gains(tuple(wb), (dump["asShot"]["kelvin"], dump["asShot"]["tint"])) if wb else None
        mine = video_base(np.array(row["in"]), row["base"], row["ev"], gains=gains)
        e_graph = float(np.max(np.abs(mine - np.array(row["graph"]))))
        e_swift = float(np.max(np.abs(mine - np.array(row["math"]))))
        worst = max(worst, e_graph, e_swift)
        rows.append((row["in"], list(mine), row["graph"], row["math"], e_graph, e_swift))
    return worst, rows


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "--check":
        worst, rows = check(sys.argv[2])
        for inp, mine, graph, swift, eg, es in rows:
            flag = "" if max(eg, es) <= 0.02 else "   <-- differs"
            print(f"in {np.round(inp, 3)}  numpy {np.round(mine, 4)}  graph {np.round(graph, 4)}  swift {np.round(swift, 4)}  err {eg:.4f}/{es:.4f}{flag}")
        print(f"worst |numpy - graph|, |numpy - swift| = {worst:.4f}  ({'ok' if worst <= 0.02 else 'FAIL'})")
        sys.exit(0 if worst <= 0.02 else 1)
    print(__doc__)
