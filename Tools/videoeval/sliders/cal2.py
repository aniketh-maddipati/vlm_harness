#!/usr/bin/env python3
"""Slider calibration v2: every slider Skim v3 and Edit v23 show, measured through the maths that draws it.

  $PY Tools/videoeval/sliders/cal2.py skim  [key …]   # Skim's sliders through the page's own look (skim_px.mjs), per base
  $PY Tools/videoeval/sliders/cal2.py stills [key …]  # Edit's sliders through the look maths on ARW linear decodes
  $PY Tools/videoeval/sliders/cal2.py build           # calibration.json v2 + the v1 → v2 table (cal2-table.json / .md)
  $PY Tools/videoeval/sliders/cal2.py copies          # the same look through Skim's LOOK block and through the app's look, ΔE2000
  $PY Tools/videoeval/sliders/cal2.py masks           # sliders inside a mask (Edit's path, Skim's inside pass) and Layer opacity
  $PY Tools/videoeval/sliders/cal2.py mehendi [keys] # Edit's adopted tracks on the owner's mehendi shoot (T7 mounted), nothing fitted

Skim draws a clip's look with its own maths (LOOK-BEGIN … LOOK-END: lkPx, after lkSl3 for S-Log3), not with the
app's look stages, so its sliders are measured on that: the page's block run in Node on the cached clip frames,
per base (S-Log3: the table, Exposure a shift of the code; HLG: the log filter; Rec.709: as shot). Edit draws
through LookPipeline: its sliders are measured with lookmath on the camera profile over the owner's own ARW
linear decodes (~/LuminaEvidence/profile/linear-1024).

Each slider: ΔE2000 between neighbouring values, per frame, in four contexts (the rest look; Exposure +1 and −1;
Contrast +30 — Saturation +30 replaces the context that is the slider itself). Curves are fitted on one set of
clips / photos and scored on others (held out). Evidence → ~/LuminaEvidence/videoeval/sliders/<date>/cal2-*.json.
Measures only; nothing here changes a stage's maths."""
import datetime
import json
import os
import subprocess
import sys
import time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import vs  # noqa: E402
from vs import LM  # noqa: E402

DATE = os.environ.get("LUMINA_DATE") or datetime.date.today().isoformat()
OUT = os.path.join(vs.EVIDENCE, DATE)
WORK = os.path.join(vs.EVIDENCE, "cache", "cal2")
CAL = os.path.join(vs.HERE, "calibration.json")
NODE = os.environ.get("NODE", "node")
SKIM_PX = os.path.join(vs.HERE, "skim_px.mjs")
PROFILE = os.path.expanduser("~/LuminaEvidence/profile")
PART = os.environ.get("CAL2_PART", "")      # two workers write their own raw files; build reads them all

JND = 1.0
MAX_KEY_STEP = 1 / 40
USE_DE = 12.0
SPREAD_HOLDS = 1.5          # one curve holds across sources when no stretch of track moves them 1.5× apart
CONTEXTS = [("rest", {}), ("ev+1", {"ev": 1.0}), ("ev-1", {"ev": -1.0}), ("con+30", {"con": 30.0})]


def save(name, obj):
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, name + ".json")
    with open(p, "w") as f:
        json.dump(obj, f, indent=1)
    print(f"→ {p}", flush=True)
    return p


def load(name):
    with open(os.path.join(OUT, name + ".json")) as f:
        return json.load(f)


def load_parts(name):
    """name.json and every name-<part>.json, merged (None when there are none)."""
    import glob
    fs = sorted(glob.glob(os.path.join(OUT, name + ".json")) + glob.glob(os.path.join(OUT, name + "-*.json")))
    out = {}
    for f in fs:
        with open(f) as h:
            out.update(json.load(h))
    return out or None


def contexts_for(key):
    """The four looks a slider is measured over; one that sets the slider's own key is swapped for Saturation +30."""
    out = []
    for name, L in CONTEXTS:
        if key in L:
            out.append(("sat+30", {"sat": 30.0}))
        else:
            out.append((name, L))
    seen, uniq = set(), []
    for n, L in out:
        if n not in seen:
            seen.add(n)
            uniq.append((n, L))
    return uniq


# ---- Skim ---------------------------------------------------------------------------------------------

SKIM_MODES = {"slog3": 1, "hlg": 2, "rec709": 0}
SKIM_HUES = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"]
SKIM_ZONES = ["sh", "mid", "hi", "all"]
WHEEL_HUES = [30.0, 120.0, 210.0, 300.0]


def skim_sliders():
    """Every slider Skim's grade panel shows (gsSpecOf over its sections), plus the wheel's strength per zone."""
    S = {}
    for k, lab, lo, hi in [("temp", "Temperature", -100, 100), ("tint", "Tint", -100, 100), ("ev", "Exposure", -4, 4),
                           ("con", "Contrast", -100, 100), ("wh", "Whites", -100, 100), ("hl", "Highlights", -100, 100),
                           ("sh", "Shadows", -100, 100), ("bl", "Blacks", -100, 100), ("vib", "Vibrance", -100, 100),
                           ("sat", "Saturation", -100, 100), ("cDark", "Dark tones", -50, 50), ("cMid", "Midtones", -50, 50),
                           ("cLight", "Light tones", -50, 50)]:
        S[k] = dict(label=lab, lo=float(lo), hi=float(hi), rest=0.0)
    for h in SKIM_HUES:
        for x, n in (("h", "Hue"), ("s", "Saturation"), ("l", "Luminance")):
            S[f"mix.{h}.{x}"] = dict(label=f"{h} {n.lower()}", lo=-100.0, hi=100.0, rest=0.0)
    # The grade's own controls (wheels, per-zone Luminance, Blending, Balance) belong to the colour-grading session, whose maths
    # is being rebuilt in Oklab (2026-12-06): not calibrated here. skim_grade_sliders() keeps their measure for that session.
    return S


def skim_grade_sliders():
    S = {}
    for z in SKIM_ZONES:
        S[f"grade.{z}.l"] = dict(label=f"{z} luminance", lo=-100.0, hi=100.0, rest=0.0)
        S[f"grade.{z}.s"] = dict(label=f"{z} tint strength (wheel radius)", lo=0.0, hi=100.0, rest=0.0, wheel=z)
    S["grade.blend"] = dict(label="Blending", lo=0.0, hi=100.0, rest=50.0)
    S["grade.bal"] = dict(label="Balance", lo=-100.0, hi=100.0, rest=0.0)
    return S


def skim_grid(key, s):
    if key == "ev":
        return np.round(np.arange(s["lo"], s["hi"] + 1e-9, 0.5), 4)
    return np.linspace(s["lo"], s["hi"], 21)


def skim_variants(key, s):
    """Looks a slider is pooled over inside one context: the wheel's strength at four hues (its angle is the hue)."""
    if s.get("wheel"):
        return [{f"grade.{s['wheel']}.h": h} for h in WHEEL_HUES]
    return [{}]


def skim_frames():
    """[(base, clip, codes (36, 64, 3))] from the v1 frame cache, every 4th pixel (the look is per pixel)."""
    out = []
    for cam, base, clip, codes in vs.frames():
        if base in SKIM_MODES:
            out.append((base, f"{cam}/{clip}", np.asarray(codes)[::4, ::4]))
    return out


def _skim_run(codes, mode, looks, tag):
    os.makedirs(WORK, exist_ok=True)
    n = codes.shape[0]
    fin, fout, fj = (os.path.join(WORK, f"{tag}.{x}") for x in ("in.f32", "out.f32", "json"))
    codes.astype(np.float32).tofile(fin)
    with open(fj, "w") as f:
        json.dump({"in": fin, "out": fout, "n": n, "mode": mode, "looks": looks}, f)
    subprocess.run([NODE, SKIM_PX, fj], check=True)
    out = np.fromfile(fout, np.float32).reshape(len(looks), n, 3).astype(np.float64)
    for p in (fin, fout, fj):
        os.remove(p)
    return out


def skim_measure(keys=None):
    S = {**skim_sliders(), **skim_grade_sliders()}
    keys = keys or list(skim_sliders())
    frames = skim_frames()
    by_base = {}
    for i, (base, clip, c) in enumerate(frames):
        by_base.setdefault(base, []).append((i, clip, c))
    res = {}
    t0 = time.time()
    done = _done("cal2-skim-raw")
    for key in keys:
        if key in done:
            continue
        s = S[key]
        vals = skim_grid(key, s)
        ctxs = contexts_for(key)
        rec = dict(values=[float(v) for v in vals], contexts=[n for n, _ in ctxs], frames=[])
        per = {}       # frame index → {ctx: {"steps": […], "from_rest": […]}}
        for cname, cL in ctxs:
            for var in skim_variants(key, s):
                looks = [{**cL, **var, key: float(v)} for v in vals]
                for base, fr in by_base.items():
                    codes = np.concatenate([c.reshape(-1, 3) for _, _, c in fr])
                    disp = _skim_run(codes, SKIM_MODES[base], looks, f"{key}-{cname}-{base}")
                    lab = vs.lab(disp)
                    ri = int(np.argmin(np.abs(vals - s["rest"])))
                    st = vs.D.delta_e2000(lab[:-1], lab[1:])
                    fr_ = vs.D.delta_e2000(lab[ri][None], lab)
                    off = 0
                    for fi, clip, c in fr:
                        m = c.shape[0] * c.shape[1]
                        d = per.setdefault(fi, dict(base=base, clip=clip, ctx={}))
                        e = d["ctx"].setdefault(cname, dict(steps=np.zeros(len(vals) - 1), from_rest=np.zeros(len(vals)), n=0))
                        e["steps"] += st[:, off:off + m].mean(axis=1)
                        e["from_rest"] += fr_[:, off:off + m].mean(axis=1)
                        e["n"] += 1
                        off += m
        for fi in sorted(per):
            d = per[fi]
            rec["frames"].append(dict(base=d["base"], clip=d["clip"], ctx={c: dict(steps=(e["steps"] / e["n"]).round(5).tolist(),
                                                                                  from_rest=(e["from_rest"] / e["n"]).round(4).tolist())
                                                                           for c, e in d["ctx"].items()}))
        res[key] = rec
        _keep("cal2-skim-raw", key, rec)
        print(f"  skim {key:14s} {len(vals)} values × {len(ctxs)} contexts · {time.time() - t0:.0f} s", flush=True)
    return res


def _keep(stem, key, rec):
    """Each slider saved as it finishes (a stopped run keeps what it measured)."""
    name = stem + (f"-{PART}" if PART else "")
    old = load(name) if os.path.exists(os.path.join(OUT, name + ".json")) else {}
    old[key] = rec
    save(name, old)


# ---- Stills (Edit v23) ------------------------------------------------------------------------------

def stills_sliders():
    """Every slider Edit v23 shows (SL, CURVE, COLSPEC, DETAIL, VIG, the masks' MLOC), with its look key."""
    S = {}
    for k, lab, lo, hi, rest in [("wb", "Temperature", 2500, 10000, None), ("tint", "Tint", -150, 150, 0), ("ev", "Exposure", -5, 5, 0),
                                 ("con", "Contrast", -100, 100, 0), ("wh", "Whites", -100, 100, 0), ("hl", "Highlights", -100, 100, 0),
                                 ("sh", "Shadows", -100, 100, 0), ("bl", "Blacks", -100, 100, 0), ("sat", "Saturation", -100, 100, 0),
                                 ("cDark", "Dark tones", -50, 50, 0), ("cMid", "Midtones", -50, 50, 0), ("cLight", "Light tones", -50, 50, 0),
                                 ("shp", "Sharpening", 0, 150, 40), ("vig", "Vignette", -100, 100, 0), ("vMid", "Midpoint", 0, 100, 50),
                                 ("vRound", "Roundness", -100, 100, 0), ("vFeather", "Feather", 0, 100, 50), ("vHl", "Keep highlights", 0, 100, 0),
                                 ("vib", "Vibrance (masks)", -100, 100, 0), ("clr", "Clarity (masks)", -100, 100, 0)]:
        S[k] = dict(label=lab, lo=float(lo), hi=float(hi), rest=vs.AS_SHOT[0] if rest is None else float(rest))
    for t, n in (("hue", "Hue"), ("sat", "Saturation"), ("lum", "Luminance")):
        for c in vs.COLS:
            S[f"{t}_{c}"] = dict(label=f"{n} {c}", lo=-100.0, hi=100.0, rest=0.0)
    S["wb"]["pos"] = "log"
    S["clr"]["spatial"] = True
    for k in ("vig", "vMid", "vRound", "vFeather", "vHl"):
        S[k]["spatial"] = "vig"
    S["shp"]["spatial"] = "detail"
    for k in ("vMid", "vRound", "vFeather", "vHl"):
        S[k]["needs"] = {"vig": -50.0}
    return S


def stills_grid(key, s):
    if key == "wb":
        m = np.linspace(1e6 / s["hi"], 1e6 / s["lo"], 21)
        return np.sort(1e6 / m)
    if key == "ev":
        return np.round(np.arange(s["lo"], s["hi"] + 1e-9, 0.5), 4)
    return np.linspace(s["lo"], s["hi"], 21)


def stills_look(key, v, ctx):
    """The look string's dict for the page's key at v over the context."""
    look = LM.parse_look("")
    look["shp"] = 40.0            # the page's Sharpening rests at Lightroom's 40 (plumbing's macLook)
    for k, x in {**ctx}.items():
        look = _set(look, k, x)
    return _set(look, key, v)


def _set(look, key, v):
    vg = list(look.get("vigs") or LM.VIGNETTE_SHAPE)
    i = {"vMid": 0, "vRound": 1, "vFeather": 2, "vHl": 3}.get(key)
    if i is not None:
        vg[i] = float(v)
        return {**look, "vigs": tuple(vg)}
    if key in vs.SLIDERS or key in ("cDark", "cMid", "cLight"):
        return vs.look_with(key, float(v), look)
    return {**look, key: float(v)}


def stills_photos(split, R):
    """(stem, set, {"small": 85 px, "mid": 256 px, "crop": a 384 px crop at 1024 px, "anchor"}) for the fit set
    (portraits + sweep) or the held-out one (every 12th Death Valley photo). Working-linear decodes."""
    if split == "mehendi":
        rows = mehendi_index()
    else:
        with open(os.path.join(PROFILE, "index.json")) as f:
            idx = json.load(f)
        rows = [e for e in idx if e["set"] in ("portraits", "sweep")] if split == "fit" else [e for e in idx if e["set"] == "dv"][::12]
    out = []
    for e in rows:
        if not os.path.exists(e["linear"]):
            continue
        img, sp = vs.D.read_rgb01(e["linear"])
        img = vs.D.to_working_linear(img.astype(np.float64), sp or "prophoto")
        h, w = img.shape[:2]
        small = _box(img, 12)
        v = dict(small=small, mid=_box(img, 4), crop=img[(h - 384) // 2:(h + 384) // 2, (w - 384) // 2:(w + 384) // 2].copy(),
                 anchor=LM.tone_anchor(LM.profile_with_ev(small, 0.0, R), R))
        out.append((e["stem"], e["set"], v))
    return out


def _box(img, f):
    h, w = (img.shape[0] // f) * f, (img.shape[1] // f) * f
    return img[:h, :w].reshape(h // f, f, w // f, f, 3).mean(axis=(1, 3))


def stills_render(img, look, R, spatial, anchor=None):
    """spatial: True runs the blur stages (apply_image); "vig" the per-pixel chain with the vignette's distance map
    (the vignette has no blur: LookMath.vignette at each pixel's distance, as apply_image places it)."""
    h, w = img.shape[:2]
    if spatial is True:
        y = LM.apply_image(img, look, vs.AS_SHOT, R, linear_base=True)
    else:
        d = 0.0
        if spatial == "vig" and look["vig"] != 0:
            yy, xx = np.mgrid[0:h, 0:w]
            form = LM.vignette_form(tuple(look.get("vigs") or LM.VIGNETTE_SHAPE), look["vig"], w / h, R)
            d = LM.vignette_distance((xx + 0.5 - w / 2) / (w / 2), ((h - 1 - yy) + 0.5 - h / 2) / (h / 2), form)
        y = LM.flat(img, look, vs.AS_SHOT, R, vignette_r=d, anchor=anchor, aspect=w / h, linear_base=True)
    return np.clip(LM.srgb_encode(LM.output_transform(y, R)), 0.0, 1.0)


SPATIAL_PHOTOS = 8        # per split: a blur stage on 256 px (or a 384 px crop) costs ~10× a per-pixel one


def stills_measure(keys=None, splits=("fit", "held"), raw_name="cal2-stills-raw"):
    S = stills_sliders()
    keys = keys or list(S)
    R = vs.rules()
    # Sharpening at the canvas's scale: a 384 px crop of the 1024 px decode, with the blur the whole 1024 px frame gets
    Rd = json.loads(json.dumps(R))
    Rd["stages"]["sharpen"]["coefficients"]["refPx"] = R["stages"]["sharpen"]["coefficients"].get("refPx", 2048) * 384 / 1024
    photos = {sp: stills_photos(sp, R) for sp in splits}
    done = _done(raw_name)
    res = {}
    t0 = time.time()
    for key in keys:
        s = S[key]
        vals = stills_grid(key, s)
        ctxs = [(n, {**s.get("needs", {}), **L}) for n, L in contexts_for(key)]
        if key in ("vMid", "vRound", "vFeather"):
            ctxs = ctxs + [("vig+50", {"vig": 50.0})]
        rec = dict(values=[float(v) for v in vals], contexts=[n for n, _ in ctxs], frames=[])
        if key in done:
            continue
        if s.get("spatial") in (None, False, "vig") and key not in ANCHORED:
            rec["frames"] = _stills_batched(key, s, vals, ctxs, photos, R)
            res[key] = rec
            _keep(raw_name, key, rec)
            print(f"  stills {key:12s} {len(vals)} values × {len(ctxs)} contexts · {time.time() - t0:.0f} s", flush=True)
            continue
        for sp, ph in photos.items():
            if s.get("spatial") in (True, "detail"):
                ph = ph[:: max(1, len(ph) // SPATIAL_PHOTOS)][:SPATIAL_PHOTOS]
            for stem, setname, V in ph:
                if s.get("spatial") == "detail":
                    x, rr, spatial = V["crop"], Rd, True
                elif s.get("spatial") is True:
                    x, rr, spatial = V["mid"], R, True
                elif s.get("spatial") == "vig":
                    x, rr, spatial = V["small"], R, "vig"
                else:
                    x, rr, spatial = V["small"], R, False
                d = dict(base="arw", split=sp, clip=f"{setname}/{stem}", ctx={})
                ri = int(np.argmin(np.abs(vals - s["rest"])))
                for cname, cL in ctxs:
                    labs = [vs.lab(stills_render(x, stills_look(key, float(v), cL), rr, spatial, V["anchor"])) for v in vals]
                    st = [float(np.mean(vs.D.delta_e2000(labs[i], labs[i + 1]))) for i in range(len(vals) - 1)]
                    fr = [float(np.mean(vs.D.delta_e2000(labs[ri], L))) for L in labs]
                    d["ctx"][cname] = dict(steps=np.round(st, 5).tolist(), from_rest=np.round(fr, 4).tolist())
                rec["frames"].append(d)
        res[key] = rec
        _keep(raw_name, key, rec)
        print(f"  stills {key:12s} {len(vals)} values × {len(ctxs)} contexts · {time.time() - t0:.0f} s", flush=True)
    return res


ANCHORED = ("hl", "sh")      # Highlights and Shadows read the photo's own tone anchor: one photo per call


def _done(stem):
    """Sliders this worker's raw file already holds (a restarted run carries on)."""
    name = stem + (f"-{PART}" if PART else "")
    return set(load(name)) if os.path.exists(os.path.join(OUT, name + ".json")) else set()


def _vig_d(img, look, R):
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    form = LM.vignette_form(tuple(look.get("vigs") or LM.VIGNETTE_SHAPE), look["vig"], w / h, R)
    return LM.vignette_distance((xx + 0.5 - w / 2) / (w / 2), ((h - 1 - yy) + 0.5 - h / 2) / (h / 2), form)


def _stills_batched(key, s, vals, ctxs, photos, R):
    """Every photo of a split in one call per value: the per-pixel chain (no blur, no tone anchor: every slider but
    Highlights and Shadows), the vignette at each photo's own distance map. Per-photo ΔE means as stills_measure."""
    frames = []
    ri = int(np.argmin(np.abs(vals - s["rest"])))
    for sp, ph in photos.items():
        X = np.concatenate([V["small"].reshape(-1, 3) for _, _, V in ph])
        cuts = np.cumsum([0] + [V["small"].shape[0] * V["small"].shape[1] for _, _, V in ph])
        recs = [dict(base="arw", split=sp, clip=f"{setname}/{stem}", ctx={}) for stem, setname, _ in ph]
        for cname, cL in ctxs:
            labs = []
            for v in vals:
                look = stills_look(key, float(v), cL)
                d = 0.0
                if s.get("spatial") == "vig" and look["vig"] != 0:
                    d = np.concatenate([_vig_d(V["small"], look, R).reshape(-1) for _, _, V in ph])
                y = LM.flat(X, look, vs.AS_SHOT, R, vignette_r=d, linear_base=True)
                labs.append(vs.lab(np.clip(LM.srgb_encode(LM.output_transform(y, R)), 0.0, 1.0)))
            st = np.array([vs.D.delta_e2000(labs[i], labs[i + 1]) for i in range(len(vals) - 1)])
            fr = np.array([vs.D.delta_e2000(labs[ri], L) for L in labs])
            for j, r in enumerate(recs):
                a, b = cuts[j], cuts[j + 1]
                r["ctx"][cname] = dict(steps=np.round(st[:, a:b].mean(axis=1), 5).tolist(), from_rest=np.round(fr[:, a:b].mean(axis=1), 4).tolist())
        frames += recs
    return frames


# ---- curves, evenness, the table ----------------------------------------------------------------------

def track_today(page, key, s, v):
    """Where the page's track puts a value without calibration: linear; Edit's Temperature log."""
    v = np.asarray(v, dtype=np.float64)
    if s.get("pos") == "log":
        return np.log(v / s["lo"]) / np.log(s["hi"] / s["lo"])
    return (v - s["lo"]) / (s["hi"] - s["lo"])


def even_curve(vals, steps, rest, q_rest, pin=True):
    """Track position per value with equal ΔE per distance on each side of rest (rest keeps its place), or over
    the whole track (pin False: Edit's Temperature, whose rest is each photo's own)."""
    c = np.concatenate([[0.0], np.cumsum(np.maximum(steps, 1e-6))])
    if not pin:
        return c / c[-1]
    ri = int(np.argmin(np.abs(vals - rest)))
    q = np.empty_like(c)
    lo, hi = c[ri], c[-1] - c[ri]
    q[: ri + 1] = q_rest - (c[ri] - c[: ri + 1]) / max(lo, 1e-9) * q_rest if lo > 0 else q_rest
    q[ri:] = q_rest + (c[ri:] - c[ri]) / max(hi, 1e-9) * (1 - q_rest) if hi > 0 else q_rest
    return pin_rest(vals, q, rest, q_rest)


def pin_rest(vals, q, rest, q_rest):
    """Rest exactly at its place when it falls between two measured values (Edit's Sharpening rests at 40 on a 7.5 grid):
    each side of it stretched to meet it."""
    qr = float(np.interp(rest, vals, q))
    if abs(qr - q_rest) < 1e-9 or not (0 < qr < 1):
        return q
    return np.where(q <= qr, q * q_rest / qr, q_rest + (q - qr) * (1 - q_rest) / (1 - qr))


def evenness(steps, dq):
    r = np.asarray(steps) / np.maximum(np.asarray(dq), 1e-9)
    med = float(np.median(r))
    return dict(maxOverMin=round(float(r.max() / max(r.min(), 1e-6)), 2), dead=int((r < 0.1 * med).sum()),
                jumps=int((r > 3 * med).sum()), dEPerTrack=round(med, 2))


def spread(profiles, q):
    """How far apart sources move along the track: per eighth of the track, each source's ΔE per distance over its
    own mean; the largest ratio between two sources in any eighth."""
    seg = np.clip((((q[:-1] + q[1:]) / 2) * 8).astype(int), 0, 7)
    dq = np.diff(q)
    norm = {}
    for b, st in profiles.items():
        r = np.asarray(st) / np.maximum(dq, 1e-9)
        per = np.array([r[seg == j].mean() if (seg == j).any() else np.nan for j in range(8)])
        norm[b] = per / np.nanmean(per)
    M = np.array(list(norm.values()))
    ok = ~np.isnan(M).any(axis=0)
    if M.shape[0] < 2 or not ok.any():
        return 1.0
    return round(float(np.max(M[:, ok].max(axis=0) / np.maximum(M[:, ok].min(axis=0), 1e-6))), 2)


def v1_positions(key, s, vals):
    """Skim's track today: calibration v1 (GS_CAL) fitted to the page's range as the page's cal(k) does, else linear."""
    with open(CAL) as f:
        cal = json.load(f)
    if cal.get("version") != 1:
        cal = cal.get("v1") or {}
    ck = None
    import re
    if key in ("ev", "con", "wh", "hl", "sh", "bl", "vib", "sat", "cDark", "cMid", "cLight"):
        ck = key
    m = re.match(r"^mix\.(\w+)\.(h|s|l)$", key)
    if m:
        ck = {"h": "hue", "s": "sat", "l": "lum"}[m.group(2)] + "_" + m.group(1)
    C = ck and (cal.get("sliders") or {}).get(ck)
    if not C:
        return None
    K = np.array(C["curve"], dtype=np.float64)
    at = lambda v: np.interp(v, K[:, 1], K[:, 0])
    qa, qb = at(s["lo"]), at(s["hi"])
    return np.clip((at(vals) - qa) / (qb - qa), 0, 1)


def _mean(frames, ctx, field="steps"):
    xs = [f["ctx"][ctx][field] for f in frames if ctx in f["ctx"]]
    return np.mean(xs, axis=0) if xs else None


def build_page(page, raw, S, fit_of, held_of, bases):
    """Per slider: the v2 curve (pooled over contexts, fitted on fit_of frames), and its evenness against v1 on the
    held-out frames, per base and per context."""
    sliders, table = {}, {}
    for key, d in raw.items():
        s = S[key]
        vals = np.array(d["values"])
        ctxs = d["contexts"]
        q_today = track_today(page, key, s, vals)
        q_v1 = v1_positions(key, s, vals) if page == "skim" else None
        q_v1 = q_today if q_v1 is None else q_v1
        ri = int(np.argmin(np.abs(vals - s["rest"])))
        pin = not (page == "stills" and key == "wb")
        fit = {b: [f for f in d["frames"] if f["base"] == b and fit_of(f)] for b in bases}
        held = {b: [f for f in d["frames"] if f["base"] == b and held_of(f)] for b in bases}
        fit = {b: v for b, v in fit.items() if v}
        held = {b: v for b, v in held.items() if v}
        # per-base fitted profile: the mean over contexts of the mean over frames
        prof = {b: np.mean([_mean(fr, c) for c in ctxs if _mean(fr, c) is not None], axis=0) for b, fr in fit.items()}
        shared = np.mean(list(prof.values()), axis=0)
        q0 = float(track_today(page, key, s, s["rest"]))
        q_shared = even_curve(vals, shared, s["rest"], q0, pin)
        sp = spread(prof, q_shared)
        per_base_curves = {}
        if len(prof) > 1 and sp > SPREAD_HOLDS:
            per_base_curves = {b: even_curve(vals, p, s["rest"], q0, pin) for b, p in prof.items()}
        q_for = lambda b: per_base_curves.get(b, q_shared)
        # scored on held-out frames, every context
        row = dict(label=s["label"], spreadAcrossBases=sp, perBase=bool(per_base_curves), bases={})
        if page == "skim" and v1_positions(key, s, vals) is not None:
            # v1's curve came from the app's look stages, not from what Skim draws: how far v2 moves each value on the track
            # (max over the track and over bases), and v1's own claim on the maths it measured
            qs = [q_for(b) for b in held] or [q_shared]
            row["v1WrongMaths"] = dict(maxTrackShift=round(float(max(np.max(np.abs(q - q_v1)) for q in qs)), 3),
                                       v1ClaimedMaxOverMin=V1_CLAIM.get(V1_KEY(key)))
        for b, fr in held.items():
            cell = {}
            for c in ctxs:
                st = _mean(fr, c)
                if st is None:
                    continue
                cell[c] = dict(v1=evenness(st, np.diff(q_v1)), v2=evenness(st, np.diff(q_for(b))))
            row["bases"][b] = cell
        # adopted only where it is the more even track on the held-out frames (the worst context, averaged over bases,
        # and no more dead ends or jumps); otherwise the slider keeps the track it has today (Skim: v1's curve, Edit: linear)
        def score(which):
            cells = [(cell[c][which]) for cell in row["bases"].values() for c in cell]
            worst = [max(cell[c][which]["maxOverMin"] for c in cell) for cell in row["bases"].values() if cell]
            return (float(np.mean(worst)) if worst else 1.0), sum(x["dead"] + x["jumps"] for x in cells)
        (s2, b2), (s1, b1) = score("v2"), score("v1")
        row["adopted"] = "v2" if (s2 <= s1 and b2 <= b1) else "kept"
        if row["adopted"] == "kept":
            q_shared, per_base_curves = q_v1, {}
            row["perBase"] = False
            shared = np.mean(list(prof.values()), axis=0)
        # the useful range: one slider alone moving the picture as far as a real grade does (USE_DE from rest)
        fr_all = np.mean([_mean(fr, "rest", "from_rest") for fr in fit.values() if _mean(fr, "rest", "from_rest") is not None], axis=0)
        lo_i = max([i for i in range(ri + 1) if fr_all[i] >= USE_DE] or [0])
        hi_i = min([i for i in range(ri, len(vals)) if fr_all[i] >= USE_DE] or [len(vals) - 1])

        def entry(q, steps):
            qlo, qhi = float(np.interp(vals[lo_i], vals, q)), float(np.interp(vals[hi_i], vals, q))
            dpq = [float(np.sum(steps[:ri]) / max(q[ri] - q[0], 1e-9)) if ri > 0 else 0.0,
                   float(np.sum(steps[ri:]) / max(q[-1] - q[ri], 1e-9)) if ri < len(vals) - 1 else 0.0]
            step_q = min(JND / max(max(dpq), 1e-9), MAX_KEY_STEP)
            knots = sorted(set(np.linspace(0, len(vals) - 1, min(len(vals), 21)).round().astype(int).tolist()) | {ri})
            dec = 2 if key == "ev" else 0
            curve = [[round(float(q[i]), 4), round(float(vals[i]), dec)] for i in knots]
            if pin and not np.isclose(vals, s["rest"]).any():
                curve = sorted(curve + [[round(float(np.interp(s["rest"], vals, q)), 4), round(float(s["rest"]), dec)]])
            return dict(curve=curve,
                        dragGain=round(qhi - qlo, 3), keyStep=round(step_q, 4),
                        ticks=[[round(float(np.interp(t, vals, q)), 4), round(float(t), 1)] for t in ticks_of(page, key, s)],
                        dEPerTrack=[round(x, 1) for x in dpq])
        e = dict(label=s["label"], min=s["lo"], max=s["hi"], rest=None if key == "wb" and page == "stills" else s["rest"],
                 useful=[round(float(vals[lo_i]), 2), round(float(vals[hi_i]), 2)], **entry(q_shared, shared))
        if per_base_curves:
            e["bases"] = {b: entry(q, prof[b]) for b, q in per_base_curves.items()}
        sliders[key] = e
        table[key] = row
    return sliders, table


def _v1_claims():
    p = os.path.join(vs.EVIDENCE, "2026-12-04", "even.json")
    if not os.path.exists(p):
        return {}
    with open(p) as f:
        return {k: v["calibrated_held_out"]["max_over_min"] for k, v in json.load(f).items()}


V1_CLAIM = _v1_claims()


def V1_KEY(key):
    import re
    m = re.match(r"^mix\.(\w+)\.(h|s|l)$", key)
    return {"h": "hue", "s": "sat", "l": "lum"}[m.group(2)] + "_" + m.group(1) if m else key


def ticks_of(page, key, s):
    if key == "ev":
        return np.arange(np.ceil(s["lo"]), np.floor(s["hi"]) + 1e-9, 1.0)
    if key == "wb":
        return 1e6 / np.arange(np.ceil(1e6 / s["hi"] / 10) * 10, 1e6 / s["lo"] + 1e-6, 10.0)
    step = 10.0 if s["hi"] - s["lo"] <= 100 and s["lo"] < 0 else 25.0
    return np.arange(s["lo"], s["hi"] + 1e-9, step)


# held-out clips: by clip for S-Log3 and Rec.709, by frame for the one HLG clip
SKIM_HELD = ("C0002.MP4", "clip2-slog3.mov", "C0005.MP4", "C0094", "C0024.MP4")


def skim_is_held(f):
    if f["base"] == "hlg":
        return f.get("_i", 0) % 2 == 1
    return any(h in f["clip"] for h in SKIM_HELD)


def build():
    out = dict(version=2, date=DATE, jnd=JND, useDE=USE_DE, spreadHolds=SPREAD_HOLDS, pages={})
    tables = {}
    raw = load_parts("cal2-skim-raw")
    if raw:
        for d in raw.values():
            n = {}
            for f in d["frames"]:
                if f["base"] == "hlg":
                    f["_i"] = n.setdefault(f["clip"], 0)
                    n[f["clip"]] += 1
        raw = {k: v for k, v in raw.items() if k in skim_sliders()}
        sl, tb = build_page("skim", raw, skim_sliders(), lambda f: not skim_is_held(f), skim_is_held, list(SKIM_MODES))
        out["pages"]["skim"] = dict(source="Skim v3's own look (LOOK block: lkSl3, lkPx) on clip frames", sliders=sl)
        tables["skim"] = tb
    raw = load_parts("cal2-stills-raw")
    if raw:
        sl, tb = build_page("stills", raw, stills_sliders(), lambda f: f["split"] == "fit", lambda f: f["split"] == "held", ["arw"])
        out["pages"]["stills"] = dict(source="LookPipeline's stages (lookmath) through the camera profile on ARW linear decodes", sliders=sl)
        tables["stills"] = tb
    out["about"] = ABOUT
    out["notSliders"] = NOT_SLIDERS
    with open(CAL) as f:
        prev = json.load(f)
    out["v1"] = prev if prev.get("version") == 1 else prev.get("v1")
    with open(CAL, "w") as f:
        json.dump(out, f, indent=1)
    print(f"→ {CAL}")
    save("cal2-table", tables)
    write_table_md(tables)
    return out


ABOUT = ("Slider calibration v2 (Tools/videoeval/sliders/cal2.py). pages.<stills|skim>.sliders, keyed by the page's own "
         "keys. Per slider: `curve` = [track position 0…1, value] knots, linear between: equal ΔE2000 per track distance on "
         "each side of rest (rest keeps today's place; Edit's Temperature, whose rest is each photo's own, over the whole "
         "track), pooled over four contexts (rest, Exposure ±1, Contrast +30); `bases` (Skim) = per-base curves where one "
         "curve does not hold across S-Log3, HLG and Rec.709 (their spread > spreadHolds), the page picks by the clip's "
         "detected base; `useful` = the values one full drag covers, `dragGain` its track distance; `keyStep` one "
         "just-noticeable step (ΔE2000 1, ≤ 1/40 of the track); `ticks` [position, value]; `dEPerTrack` below / above rest. "
         "`v1` = calibration v1 as it was.")

NOT_SLIDERS = {
    "Steady (Skim)": "a three-way switch (Off · Calm · Locked), no track",
    "audio gain / fade (Skim)": "no control on either page (the Final Cut file carries gain 0)",
    "crop angle (Edit)": "no slider: straighten is a line drawn on the photo, ← / → in Crop move it 0.1° a press; even in its own unit (degrees) by construction",
    "grade (Skim: wheels, per-zone Luminance, Blending, Balance)": "the colour-grading session's (its maths is being rebuilt in Oklab, 2026-12-06); that session writes their entries",
    "nr (Edit, Noise)": "the RAW decoder's own noise reduction (CIRAWFilter); not in the look maths, and what it changes is grain, which ΔE2000 on tone and colour does not see; not measured, left on its straight track (0…100 = luminanceNoiseReductionAmount)",
    "mAmt (Edit masks, Layer opacity)": "a linear mix of the layer, so how even it is depends on the layer's own look: on its straight track, max/min 1.04 (Contrast +40) to 1.70 (Exposure +1) on four looks (cal2-masks.json); one curve cannot fit every look, so it stays straight",
}


def write_table_md(tables):
    lines = ["# Slider calibration v1 → v2", "", f"{DATE}. Held-out frames / photos. max/min = largest over smallest ΔE2000 "
             "per track distance (1 = perfectly even); dead = steps < 0.1 × median; jumps = > 3 × median. "
             "worst ctx = the worst of rest, Exposure ±1, Contrast +30. v1 = the track today: Skim's v1 curve, Edit's straight track "
             "(Edit never applied v1). adopted: v2, or kept (today's track stays: v2 was not more even on the held-out set).", ""]
    for page, tb in tables.items():
        lines += [f"## {page}", "", "| slider | base | v1 max/min | v2 max/min | v1 worst ctx | v2 worst ctx | dead v1→v2 | jumps v1→v2 | spread | per base | adopted | v1 wrong maths: track shift (v1's claim) |",
                  "|---|---|---|---|---|---|---|---|---|---|---|---|"]
        for key, row in tb.items():
            for b, cell in row["bases"].items():
                r = cell.get("rest") or next(iter(cell.values()))
                w1 = max(c["v1"]["maxOverMin"] for c in cell.values())
                w2 = max(c["v2"]["maxOverMin"] for c in cell.values())
                d1 = sum(c["v1"]["dead"] for c in cell.values())
                d2 = sum(c["v2"]["dead"] for c in cell.values())
                j1 = sum(c["v1"]["jumps"] for c in cell.values())
                j2 = sum(c["v2"]["jumps"] for c in cell.values())
                lines.append(f"| {key} | {b} | {r['v1']['maxOverMin']} | {r['v2']['maxOverMin']} | {w1} | {w2} | {d1}→{d2} | {j1}→{j2} | "
                             f"{row['spreadAcrossBases']} | {'yes' if row['perBase'] else ''} | {row.get('adopted', '')} | "
                             + (f"{row['v1WrongMaths']['maxTrackShift']} ({row['v1WrongMaths']['v1ClaimedMaxOverMin']})" if row.get('v1WrongMaths') else "") + " |")
        lines.append("")
    p = os.path.join(OUT, "cal2-table.md")
    with open(p, "w") as f:
        f.write("\n".join(lines))
    print(f"→ {p}")


# ---- the two copies: Skim's LOOK block vs the app's look on the same clip and look ----------------------

COPY_LOOKS = [("rest", {}), ("ev+1", {"ev": 1.0}), ("ev-1", {"ev": -1.0}), ("con+30", {"con": 30.0}), ("hl-50", {"hl": -50.0}),
              ("sh+50", {"sh": 50.0}), ("sat+30", {"sat": 30.0}), ("vib+40", {"vib": 40.0}),
              ("combo", {"ev": 0.5, "con": 20.0, "hl": -40.0, "sh": 30.0, "sat": 10.0})]


def copies():
    """ΔE2000 between what Skim draws (lkSl3 / log filter / as shot, then lkPx) and what the app's look renders (the camera
    base, then LookPipeline's stages: lookmath) for the same look values, per base, on the cached frames. Temperature and
    Tint are left out (Skim's are its own ±100, the app's Kelvin). Also how far one step of each slider moves each copy."""
    R = vs.rules()
    frames = skim_frames()
    out = {}
    for base, mode in SKIM_MODES.items():
        fr = [c for b, _, c in frames if b == base][::2]
        codes = np.concatenate([c.reshape(-1, 3) for c in fr])
        skim = _skim_run(codes, mode, [L for _, L in COPY_LOOKS], f"copies-{base}")
        row = {}
        for (name, L), sk in zip(COPY_LOOKS, skim):
            look = LM.parse_look("")
            for k, v in L.items():
                look = vs.look_with(k, v, look)
            nat = np.concatenate([vs.render(c, base, look, R, blur=False).reshape(-1, 3) for c in fr])
            d = vs.D.delta_e2000(vs.lab(sk), vs.lab(nat))
            row[name] = dict(median=round(float(np.median(d)), 2), p95=round(float(np.percentile(d, 95)), 2))
        # the move each copy makes from its own rest (how strong the same number is in each)
        rest_sk = vs.lab(skim[0])
        rest_nat = vs.lab(np.concatenate([vs.render(c, base, LM.parse_look(""), R, blur=False).reshape(-1, 3) for c in fr]))
        moves = {}
        for (name, L), sk in list(zip(COPY_LOOKS, skim))[1:]:
            look = LM.parse_look("")
            for k, v in L.items():
                look = vs.look_with(k, v, look)
            nat = vs.lab(np.concatenate([vs.render(c, base, look, R, blur=False).reshape(-1, 3) for c in fr]))
            moves[name] = dict(skim=round(float(np.mean(vs.D.delta_e2000(rest_sk, vs.lab(sk)))), 2),
                               app=round(float(np.mean(vs.D.delta_e2000(rest_nat, nat))), 2))
        out[base] = dict(frames=len(fr), skimVsApp=row, moveFromRest=moves)
        print(f"  {base}: " + " · ".join(f"{n} {v['median']}/{v['p95']}" for n, v in row.items()), flush=True)
    save("cal2-copies", out)
    return out


# ---- masks: a slider inside a mask, and the layer's opacity ---------------------------------------------

MASK_KEYS = ["ev", "con", "hl", "sh", "wh", "bl", "vib", "sat"]     # Edit's MK (Clarity: a blur stage, measured globally)
SKIM_MASK_KEYS = ["ev", "temp", "con", "hl", "sh", "sat", "vib"]


def regions(h, w):
    yy, xx = np.mgrid[0:h, 0:w]
    u, v = (xx + 0.5) / w - 0.5, (yy + 0.5) / h - 0.5
    return {"subject": (u / 0.3) ** 2 + (v / 0.35) ** 2 <= 1.0, "sky": yy < 0.3 * h}


def _q(cal_entry, vals):
    K = np.array(cal_entry["curve"], dtype=np.float64)
    return np.interp(vals, K[:, 1], K[:, 0])


def masks():
    """Edit: each mask slider on the picture the global look made, through LookPipeline.apply's path (the local's
    stages on the global result, toned Exposure, blended through the mask), ΔE on the region only, scored on the
    page's v2 track; and Layer opacity (mAmt) on a straight track. Skim: its inside pass is the same look on the
    shape's pixels, so each slider on the region's pixels alone."""
    with open(CAL) as f:
        cal = json.load(f)
    R = vs.rules()
    S = stills_sliders()
    ph = stills_photos("fit", R)[::4] + stills_photos("held", R)[::4]
    out = {"stills": {}, "skim": {}, "mAmt": {}}
    for key in MASK_KEYS:
        s = S[key]
        vals = stills_grid(key, s)
        rows = {r: [] for r in ("frame", "subject", "sky")}
        for stem, setname, V in ph:
            x = V["small"]
            rest = stills_look("ev", 0.0, {})
            y0 = LM.flat(x, rest, vs.AS_SHOT, R, anchor=V["anchor"], aspect=x.shape[1] / x.shape[0], linear_base=True)
            loc = LM.parse_look("")
            labs = [vs.lab(np.clip(LM.srgb_encode(LM.output_transform(
                LM.flat(y0, _set(loc, key, float(v)), vs.AS_SHOT, R, anchor=V["anchor"], aspect=x.shape[1] / x.shape[0]), R)), 0, 1)) for v in vals]
            de = [vs.D.delta_e2000(labs[i], labs[i + 1]) for i in range(len(vals) - 1)]
            rg = regions(*x.shape[:2])
            rows["frame"].append([float(d.mean()) for d in de])
            for r, m in rg.items():
                rows[r].append([float(d[m].mean()) for d in de])
        q2, q1 = _q(cal["pages"]["stills"]["sliders"][key], vals), track_today("stills", key, s, vals)
        out["stills"][key] = {r: dict(v1=evenness(np.mean(st, axis=0), np.diff(q1)), v2=evenness(np.mean(st, axis=0), np.diff(q2)))
                              for r, st in rows.items()}
        print(f"  mask {key}: " + " · ".join(f"{r} {v['v1']['maxOverMin']}→{v['v2']['maxOverMin']}" for r, v in out["stills"][key].items()), flush=True)
    # Layer opacity: a mask's look at amt % over the global result (CIBlendWithRedMask, working space)
    amts = np.linspace(0, 100, 21)
    for name, L in (("ev+1", {"ev": 1.0}), ("con+40", {"con": 40.0}), ("sat+40", {"sat": 40.0}), ("ev-1 sh+40", {"ev": -1.0, "sh": 40.0})):
        st_all = []
        for stem, setname, V in ph:
            x = V["small"]
            y0 = LM.flat(x, stills_look("ev", 0.0, {}), vs.AS_SHOT, R, anchor=V["anchor"], aspect=x.shape[1] / x.shape[0], linear_base=True)
            loc = LM.parse_look("")
            for k, v in L.items():
                loc = _set(loc, k, v)
            y1 = LM.flat(y0, loc, vs.AS_SHOT, R, anchor=V["anchor"], aspect=x.shape[1] / x.shape[0])
            m = regions(*x.shape[:2])["subject"]
            labs = [vs.lab(np.clip(LM.srgb_encode(LM.output_transform(y0 + a / 100.0 * (y1 - y0), R)), 0, 1))[m] for a in amts]
            st_all.append([float(np.mean(vs.D.delta_e2000(labs[i], labs[i + 1]))) for i in range(len(amts) - 1)])
        out["mAmt"][name] = evenness(np.mean(st_all, axis=0), np.diff(amts / 100.0))
        print(f"  mAmt {name}: {out['mAmt'][name]}", flush=True)
    # Skim: the region's pixels alone, through the page's look, on the v2 track (per base where it has them)
    frames = skim_frames()
    SK = skim_sliders()
    for key in SKIM_MASK_KEYS:
        s = SK[key]
        vals = skim_grid(key, s)
        ce = cal["pages"]["skim"]["sliders"][key]
        res = {}
        for base, mode in SKIM_MODES.items():
            fr = [c for b, _, c in frames if b == base]
            m = regions(*fr[0].shape[:2])["subject"]
            codes = np.concatenate([c[m] for c in fr])
            disp = _skim_run(codes, mode, [{key: float(v)} for v in vals], f"mask-{key}-{base}")
            lab = vs.lab(disp)
            st = vs.D.delta_e2000(lab[:-1], lab[1:]).mean(axis=1)
            q2 = _q(ce.get("bases", {}).get(base, ce), vals)
            res[base] = dict(v2=evenness(st, np.diff(q2)), straight=evenness(st, np.diff(track_today("skim", key, s, vals))))
        out["skim"][key] = res
        print(f"  skim mask {key}: " + " · ".join(f"{b} {v['v2']['maxOverMin']}" for b, v in res.items()), flush=True)
    save("cal2-masks", out)
    return out


# ---- the owner's own shoot (mehendi), held out of everything: the adopted tracks scored, nothing fitted -------

MEHENDI_RAWS = os.path.expanduser(os.environ.get("LUMINA_MEHENDI_RAWS", "~/Pictures/lumina-harness/mehendi-94"))
MEHENDI_EVERY = 3
RENDER = os.path.join(vs.HERE, "..", "..", "parity", "lumina-render", ".build", "release", "lumina-render")


def mehendi_index():
    """Every MEHENDI_EVERY'th RAW of the owner's mehendi shoot, decoded linear at 1024 px as the profile set's are
    (lumina-render with rules-v1.json minus the profile stage: the decoder's linear output, boostAmount 0, the base
    match at identity), into ~/LuminaEvidence/profile/linear-1024-mehendi. Private data stays where it is."""
    raws = sorted(f for f in os.listdir(MEHENDI_RAWS) if f.upper().endswith(".ARW") and not f.startswith("._"))[::MEHENDI_EVERY]
    dst = os.path.join(PROFILE, "linear-1024-mehendi")
    os.makedirs(dst, exist_ok=True)
    rows = [dict(set="mehendi", stem=os.path.splitext(f)[0], raw=os.path.join(MEHENDI_RAWS, f),
                 linear=os.path.join(dst, os.path.splitext(f)[0] + ".tif")) for f in raws]
    todo = [r for r in rows if not os.path.exists(r["linear"])]
    if todo:
        import subprocess, tempfile
        rules = json.load(open(os.path.join(vs.HERE, "..", "..", "..", "Lumina", "Sets", "Look", "rules-v1.json")))
        rules["stages"].pop("profile", None)
        with tempfile.TemporaryDirectory() as td:
            rp, jp = os.path.join(td, "rules.json"), os.path.join(td, "jobs.json")
            json.dump(rules, open(rp, "w"))
            json.dump([dict(image=r["raw"], look="", px=1024, out=r["linear"], space="prophoto") for r in todo], open(jp, "w"))
            subprocess.run([RENDER, "batch", jp, "--rules", rp, "--no-cache"], check=True, stdout=subprocess.DEVNULL)
    return rows


def mehendi(keys=None):
    """Each Edit slider on the mehendi photos (measured as the held-out set is), scored on the track calibration.json
    gives it against the straight track it had before v2. Numbers only: cal2-mehendi.json / .md."""
    stills_measure(keys, splits=("mehendi",), raw_name="cal2-stills-mehendi")
    raw = load_parts("cal2-stills-mehendi")
    cal = json.load(open(CAL))["pages"]["stills"]["sliders"]
    S = stills_sliders()
    out = {}
    for key, d in raw.items():
        s, vals = S[key], np.array(d["values"])
        q_new, q_old = _q(cal[key], vals), track_today("stills", key, s, vals)
        cell = {c: dict(v1=evenness(_mean(d["frames"], c), np.diff(q_old)), v2=evenness(_mean(d["frames"], c), np.diff(q_new)))
                for c in d["contexts"] if _mean(d["frames"], c) is not None}
        out[key] = dict(photos=len(d["frames"]), worst=dict(v1=max(x["v1"]["maxOverMin"] for x in cell.values()),
                                                           v2=max(x["v2"]["maxOverMin"] for x in cell.values())), ctx=cell)
        print(f"  mehendi {key:12s} worst ctx {out[key]['worst']['v1']} → {out[key]['worst']['v2']}", flush=True)
    save("cal2-mehendi", out)
    w1, w2 = [o["worst"]["v1"] for o in out.values()], [o["worst"]["v2"] for o in out.values()]
    lines = ["# Slider calibration v2 on the owner's mehendi shoot (held out of everything)", "",
             f"{DATE}. {len(raw and next(iter(raw.values()))['frames'])} photos. Straight track (before v2) → calibration.json's track; "
             f"worst context max/min. Median {np.median(w1):.2f} → {np.median(w2):.2f}, worst {max(w1)} → {max(w2)}.", "",
             "| slider | before | v2 |", "|---|---|---|"] + [f"| {k} | {o['worst']['v1']} | {o['worst']['v2']} |" for k, o in out.items()]
    with open(os.path.join(OUT, "cal2-mehendi.md"), "w") as f:
        f.write("\n".join(lines) + "\n")
    print(f"→ {os.path.join(OUT, 'cal2-mehendi.md')}")
    return out


def main():
    a = sys.argv[1:]
    if not a:
        print(__doc__)
        return
    cmd, keys = a[0], a[1:] or None
    if cmd == "skim":
        skim_measure(keys)
    elif cmd == "stills":
        stills_measure(keys)
    elif cmd == "build":
        build()
    elif cmd == "masks":
        masks()
    elif cmd == "copies":
        copies()
    elif cmd == "mehendi":
        mehendi(keys)
    else:
        sys.exit(f"unknown {cmd}")


if __name__ == "__main__":
    main()
