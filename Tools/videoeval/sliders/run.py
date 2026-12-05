#!/usr/bin/env python3
"""The video slider eval: are the look's sliders calibrated on video, and can they reach a real grade?

  python3 -I Tools/videoeval/sliders/run.py detect     # which base, from metadata and from codes alone (VideoPolicy.detect)
  python3 -I Tools/videoeval/sliders/run.py bodies     # one scene on two profiles / bodies, ΔE after each base
  python3 -I Tools/videoeval/sliders/run.py cross      # (a) one virtual chart through each camera's base
  python3 -I Tools/videoeval/sliders/run.py units      # (b) Exposure in stops, Temperature in Kelvin
  python3 -I Tools/videoeval/sliders/run.py even       # (c) ΔE per step across each slider, on the T7 clips
  python3 -I Tools/videoeval/sliders/run.py reach [n…] # (d) sliders fitted per shot to Uday's grade (private, T7); n = only these shots
  python3 -I Tools/videoeval/sliders/run.py reach-pool [--workers 2] [n…] # the unsaved shots as processes, 2 at a time, background
  python3 -I Tools/videoeval/sliders/run.py reach-merge # reach.json from the shots done
  python3 -I Tools/videoeval/sliders/run.py calibrate  # (e) calibration.json from (c) and (d)
  python3 -I Tools/videoeval/sliders/run.py sheets     # contact sheets
  python3 -I Tools/videoeval/sliders/run.py all

Numbers to ~/LuminaEvidence/videoeval/sliders/<date>/<measure>.json, contact sheets beside them, and
calibration.json (what the page reads) into this folder. Measures only; nothing here changes the look."""
import datetime
import json
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import vs  # noqa: E402
from vs import LM  # noqa: E402

DATE = os.environ.get("LUMINA_DATE") or datetime.date.today().isoformat()
OUT = os.path.join(vs.EVIDENCE, DATE)
CAL = os.path.join(vs.HERE, "calibration.json")
CAMERA_ORDER = ["slog3", "hlg", "rec709", "appleLog", "fLog", "fLog2", "vLog"]


def save(name, obj):
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, name + ".json")
    with open(p, "w") as f:
        json.dump(obj, f, indent=1)
    print(f"→ {p}")
    return p


def load(name):
    with open(os.path.join(OUT, name + ".json")) as f:
        return json.load(f)


# ---- (a) cross-camera -------------------------------------------------------------------------------

# ColorChecker Classic, sRGB (D65) 8-bit, the published averages (BabelColor). Patch 22 is the 18 % grey card.
CHECKER = np.array([[115, 82, 68], [194, 150, 130], [98, 122, 157], [87, 108, 67], [133, 128, 177], [103, 189, 170],
                    [214, 126, 44], [80, 91, 166], [193, 90, 99], [94, 60, 108], [157, 188, 64], [224, 163, 46],
                    [56, 61, 150], [70, 148, 73], [175, 54, 60], [231, 199, 31], [187, 86, 149], [8, 133, 161],
                    [243, 243, 242], [200, 200, 200], [160, 160, 160], [122, 122, 121], [85, 85, 85], [52, 52, 52]]) / 255.0
CHECKER_NAMES = ["dark skin", "light skin", "blue sky", "foliage", "blue flower", "bluish green", "orange", "purplish blue",
                 "moderate red", "purple", "yellow green", "orange yellow", "blue", "green", "red", "yellow", "magenta", "cyan",
                 "white", "neutral 8", "neutral 6.5", "neutral 5", "neutral 3.5", "black"]


def hlg_oetf(e):
    e = np.maximum(np.asarray(e, dtype=np.float64), 0)
    return np.where(e <= 1 / 12, np.sqrt(3 * e), LM.HLG_A * np.log(np.maximum(12 * e - LM.HLG_B, 1e-12)) + LM.HLG_C)


def apple_log_encode(r):
    r0, rt, c, beta, gamma, delta = -0.05641088, 0.01, 47.28711236, 0.00964052, 0.08550479, 0.69336945
    r = np.maximum(np.asarray(r, dtype=np.float64), r0)
    return np.where(r < rt, c * (r - r0) ** 2, gamma * np.log2(np.maximum(r, rt) + beta) + delta)


def f_log_encode(x, two=False):
    k = LM.F_LOG2 if two else LM.F_LOG
    x = np.asarray(x, dtype=np.float64)
    return np.where(x >= k["cut1"], k["c"] * np.log10(k["a"] * np.maximum(x, k["cut1"]) + k["b"]) + k["d"], k["e"] * x + k["f"])


def v_log_encode(x):
    x = np.asarray(x, dtype=np.float64)
    return np.where(x < 0.01, 5.6 * x + 0.125, 0.241514 * np.log10(np.maximum(x, 0.01) + 0.00873) + 0.598206)


FORWARD = {"slog3": LM.linear_to_slog3, "appleLog": apple_log_encode, "fLog": f_log_encode,
           "fLog2": lambda x: f_log_encode(x, True), "vLog": v_log_encode}


def encode(scene, base):
    """Scene light (Rec.709 primaries, grey 0.18) → the code a camera records with that profile (published
    forward curves, 10-bit; Rec.709 8-bit), clipped as the camera clips."""
    x = np.asarray(scene, dtype=np.float64)
    if base == "rec709":
        e = np.clip(LM.rec709_encode(np.maximum(x, 0)), 0, 1)
        return np.round((e * 876 + 64) / 1023 * 255) / 255
    wide = np.maximum(x @ np.linalg.inv(LM.GAMUT_TO_709.get(base, LM.BT2020_TO_709)).T, 0)
    if base == "hlg":
        e = np.clip(hlg_oetf(wide / LM.HLG_GREY_SCALE), 0, 1)
    else:
        e = np.clip(FORWARD[base](wide), 0, 1)
    if base in LM.VIDEO_NARROW:
        return np.round(e * 876 + 64) / 1023
    return np.round(e * 1023) / 1023


def stills_display(scene, look, R):
    """The same scene as a photo: the RAW's linear decode (taken as the scene) through the camera profile
    carrying Exposure, then the look."""
    x = LM.profile_with_ev(scene, look["ev"], R)
    y = LM.flat(x, {**look, "ev": 0.0}, vs.AS_SHOT, R)
    return np.clip(LM.srgb_encode(LM.output_transform(y, R)), 0, 1)


def video_display(scene, base, look, R):
    return vs.render(encode(scene, base)[None], base, look, R, blur=False)[0]


CROSS_MOVES = [("ev", 1.0), ("ev", -1.0), ("wb", 6500.0), ("wb", 4000.0), ("tint", 25.0), ("con", 50.0), ("hl", -50.0),
               ("sh", 50.0), ("wh", 50.0), ("bl", -50.0), ("vib", 50.0), ("sat", 50.0), ("sat", -50.0)]


def cross():
    R = vs.rules()
    scene = LM.srgb_decode(CHECKER)
    rest = LM.parse_look("")
    disp = {b: video_display(scene, b, rest, R) for b in CAMERA_ORDER}
    disp["stills"] = stills_display(scene, rest, R)
    labs = {k: vs.lab(v) for k, v in disp.items()}
    names = CAMERA_ORDER + ["stills"]
    pairs = {}
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            d = vs.D.delta_e2000(labs[a], labs[b])
            pairs[f"{a}~{b}"] = dict(median=round(float(np.median(d)), 2), max=round(float(d.max()), 2),
                                     greys=round(float(d[18:].mean()), 2), skin=round(float(d[:2].mean()), 2),
                                     worst=CHECKER_NAMES[int(d.argmax())])
    grey = {k: dict(L=round(float(labs[k][21, 0]), 1), chroma=round(float(np.hypot(*labs[k][21, 1:])), 2)) for k in names}
    skin = {k: [dict(L=round(float(labs[k][j, 0]), 1), C=round(float(np.hypot(*labs[k][j, 1:])), 1),
                     h=round(float(np.degrees(np.arctan2(labs[k][j, 2], labs[k][j, 1])) % 360), 1)) for j in (0, 1)] for k in names}
    # the same slider move on each camera: ΔE of the move (rest → moved), its ratio to the photo's
    moves = []
    for key, v in CROSS_MOVES:
        look = vs.look_with(key, v)
        row = dict(slider=key, value=v)
        dm = {}
        for b in names:
            moved = stills_display(scene, look, R) if b == "stills" else video_display(scene, b, look, R)
            dm[b] = float(np.mean(vs.D.delta_e2000(labs[b], vs.lab(moved))))
            row[b] = round(dm[b], 2)
        row["ratio_to_stills"] = {b: round(dm[b] / max(dm["stills"], 1e-6), 2) for b in CAMERA_ORDER}
        moves.append(row)
    out = dict(note="One virtual ColorChecker (published sRGB values as scene light, patch 22 = 18 % grey) recorded through each "
                    "profile's published forward curve (10-bit; Rec.709 8-bit) and read back through its base; `stills` = the same "
                    "scene as a RAW's linear decode through the camera profile. Measures the bases' rendering, not sensors: no clip "
                    "pair of one scene on two cameras exists on this Mac.",
               ask="Owner: shoot 10 s of a grey card or ColorChecker in one light on the a7S III (S-Log3), the a7 III (Rec.709) and "
                   "the iPhone (HLG), plus one ARW, so the bases can be measured on real sensors.",
               pairs=pairs, grey=grey, skin=skin, moves=moves)
    save("cross", out)
    return out


# ---- (b) units --------------------------------------------------------------------------------------

def light_rgb(K):
    """A light of K kelvin (Planckian, Kim et al.) as linear Rec.709 with green 1: the app's own whiteRGB."""
    return LM.white_rgb(K, 0.0)


def units():
    R = vs.rules()
    grey = np.full((1, 3), 0.18)
    rows = {}
    for b in CAMERA_ORDER + ["stills"]:
        Y = {}
        for ev in (-2, -1, 0, 1, 2):
            look = {**LM.parse_look(""), "ev": float(ev)}
            d = stills_display(grey, look, R) if b == "stills" else video_display(grey, b, look, R)
            Y[ev] = float(LM.srgb_decode(d)[0, 1])
        L = {ev: float(vs.lab(np.array([[y, y, y]]) ** 0 * LM.srgb_encode(np.array([[y, y, y]])))[0, 0]) for ev, y in Y.items()}
        rows[b] = dict(grey_display=round(Y[0], 4), grey_L=round(L[0], 1),
                       display_stops_per_stop={str(ev): round(float(np.log2(Y[ev] / Y[0]) / ev), 3) for ev in (-2, -1, 1, 2)},
                       dL_per_stop={"+1": round(L[1] - L[0], 1), "-1": round(L[-1] - L[0], 1)})
    # scene light: +1 is ×2 at the gain (by construction; checked through each base's own decode)
    scene_ratio = {}
    for b in CAMERA_ORDER:
        code = encode(grey, b)
        s0 = LM.video_scene(code, b)
        scene_ratio[b] = round(float((s0 * 2.0)[0, 1] / s0[0, 1]), 4)
    # Temperature in Kelvin: a grey lit by K, the camera balanced for 5500 K; Temperature set to K should make it grey
    temps = {}
    for K in (3000, 3200, 4300, 5000, 6500, 7500, 9000):
        cast = 0.18 * light_rgb(K) / light_rgb(vs.AS_SHOT[0])
        row = {}
        for b in CAMERA_ORDER + ["stills"]:
            res = {}
            for name, look in (("as shot", LM.parse_look("")), ("Temperature = K", vs.look_with("wb", float(K)))):
                d = stills_display(cast[None], look, R) if b == "stills" else video_display(cast[None], b, look, R)
                lab = vs.lab(d)[0]
                res[name] = round(float(np.hypot(lab[1], lab[2])), 2)
            # the Kelvin that neutralises it best (a search on the slider)
            ks = np.exp(np.linspace(np.log(2500), np.log(10000), 121))
            cs = []
            for kk in ks:
                d = stills_display(cast[None], vs.look_with("wb", float(kk)), R) if b == "stills" else video_display(cast[None], b, vs.look_with("wb", float(kk)), R)
                lab = vs.lab(d)[0]
                cs.append(np.hypot(lab[1], lab[2]))
            res["best K"] = int(round(float(ks[int(np.argmin(cs))]), -1))
            res["best chroma"] = round(float(min(cs)), 2)
            row[b] = res
        temps[str(K)] = row
    out = dict(note="Exposure: an 18 % grey (scene light 0.18) through each base at −2…+2; `display_stops_per_stop` = log2 of the "
                    "displayed luminance ratio per slider stop (1.0 = the display moves a full stop). Scene light is ×2 per stop on "
                    "every base by construction (`scene_ratio`). Temperature: a grey lit by a light of K kelvin (Planck), the camera balanced for 5500 K; C*ab left after setting Temperature to K (0 = Kelvin means Kelvin), "
                    "and the slider value that neutralises it best.",
               exposure=rows, scene_ratio=scene_ratio, temperature=temps)
    save("units", out)
    return out


# ---- detection: which base, with no user step (VideoPolicy.detect) --------------------------------------

GH6 = "/Volumes/T7/Lumina/datasets/vendor-log/panasonic/dpreview-gh6"
# DPReview's GH6 files are 8-bit re-encodes; V-Log is tagged full range and read as tagged (read as narrow
# range instead, the same-scene pair with Standard is ΔE 8.2 against 6.0: the tag is right about the range).
DETECT_EXTRA = [("Panasonic GH6 V-Log", "vLog", f"{GH6}/PictureProfile_Vlog.mov"),
                ("Panasonic GH6 V-Log", "vLog", f"{GH6}/DynamicRangeBoost_Off_Vlogiso250.mov"),
                ("Panasonic GH6 Standard", "rec709", f"{GH6}/PictureProfile_Standard.mov"),
                ("Panasonic GH6 CinelikeD2", "rec709", f"{GH6}/PictureProfile_CinelikeD2.mov")]
LOG_CEILING, LOG_FLOOR = 860.0 / 1023, 87.0 / 1023       # VideoPolicy.logCeiling / logFloor


def tags_of(path):
    out = vs.subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                             "stream=color_transfer,color_primaries:format_tags=make,com.apple.quicktime.make", "-of", "json", path],
                            capture_output=True, text=True).stdout
    j = json.loads(out or "{}")
    st, tg = (j.get("streams") or [{}])[0], (j.get("format") or {}).get("tags", {})
    side = os.path.join(os.path.dirname(path), os.path.splitext(os.path.basename(path))[0] + "M01.XML")
    gamma = None
    if os.path.exists(side):
        import re
        m = re.search(r'CaptureGammaEquation" value="([^"]+)"', open(side, errors="ignore").read())
        gamma = m.group(1) if m else None
    return dict(sidecarGamma=gamma, transfer=st.get("color_transfer"), primaries=st.get("color_primaries"),
                make=tg.get("make") or tg.get("com.apple.quicktime.make"))


def detect_rule(t, codes):
    """VideoPolicy.detect's rule, for the fixtures (the Swift is what ships; VideoBaseTests.testDetect holds the same rows)."""
    low = lambda v: (v or "").lower()  # noqa: E731
    g = low(t.get("sidecarGamma"))
    if g.startswith("s-log3"):
        return "slog3", False, f"sidecar {g}"
    if g in ("rec709", "rec709-xvycc", "rec709-xvycc-cine", "cine1", "cine2", "cine3", "cine4", "still", "itu709", "itu709-800"):
        return "rec709", False, f"sidecar {g}"
    tr, pr, mk = low(t.get("transfer")), low(t.get("primaries")), low(t.get("make"))
    if "b67" in tr or "hlg" in tr:
        return "hlg", False, f"transfer {tr}"
    if "apple" in mk and "2020" in pr:
        return "appleLog", True, "Apple + BT.2020"
    if codes is not None:
        lo, hi = codes
        if hi <= LOG_CEILING and lo >= LOG_FLOOR:
            b = "fLog" if "fuji" in mk else "vLog" if "panasonic" in mk else "appleLog" if "apple" in mk else "slog3"
            return b, True, f"codes look log (top {hi * 1023:.0f}, floor {lo * 1023:.0f})"
        return "rec709", not ("709" in tr or "601" in tr), f"codes reach {hi * 1023:.0f}"
    return None, False, "nothing to go on"


def clip_codes(path, n=4, force_range=None):
    info = vs.probe(path)
    if force_range:
        info["range"] = force_range
    return np.stack([vs.read_frame(path, info["duration"] * (k + 0.5) / n, info) for k in range(n)])


def code_stats(c):
    return float(np.percentile(c.min(-1), 0.1)), float(np.percentile(c.max(-1), 99.9))


def detect():
    rows = []
    seen = set()
    for cam, truth, path in vs.CLIPS + DETECT_EXTRA:
        if path in seen or not os.path.exists(path):
            continue
        seen.add(path)
        c = clip_codes(path)
        st = code_stats(c)
        t = tags_of(path)
        full = detect_rule(t, st)
        bare = detect_rule({}, st)                       # no sidecar, no tags, no maker: the codes alone
        maker = detect_rule({"make": "Panasonic" if "GH6" in cam else None}, st)
        rows.append(dict(camera=cam, clip=os.path.basename(path), truth=truth, floor=round(st[0] * 1023, 1), top=round(st[1] * 1023, 1),
                         with_metadata=dict(base=full[0], guess=full[1], why=full[2]),
                         codes_only=dict(base=bare[0], guess=bare[1], log_right=(bare[0] != "rec709") == (truth not in ("rec709", "hlg"))),
                         codes_and_maker=maker[0]))
    right = sum(r["with_metadata"]["base"] == r["truth"] for r in rows)
    log_right = sum(r["codes_only"]["log_right"] for r in rows)
    out = dict(note="VideoPolicy.detect on every fixture clip: with what the clip says (sidecar, colour tags, maker), and with "
                    "nothing but its codes (log or display, the guess the page must say). `top` / `floor`: 99.9th / 0.1th "
                    "percentile of the recorded codes (of 1023). GH6's re-encodes carry no maker, so its V-Log is guessed S-Log3 (flagged); with the maker, V-Log.",
               with_metadata_right=f"{right}/{len(rows)}", codes_only_log_vs_display_right=f"{log_right}/{len(rows)}", clips=rows,
               no_fixture="Owner: no clip on this Mac in Apple Log (iPhone 15 Pro+), F-Log / F-Log2 (Fujifilm), D-Log M (DJI), "
                          "C-Log (Canon), nor one scene on the a7S III, a7 III and iPhone; 10 s of each, same light, would test "
                          "detection and the bases on real files.")
    save("detect", out)
    return out


# ---- across bodies: the same scene after its base -------------------------------------------------------

BODY_PAIRS = [("GH6 Standard ~ V-Log (picture profiles)", (f"{GH6}/PictureProfile_Standard.mov", "rec709", None),
               (f"{GH6}/PictureProfile_Vlog.mov", "vLog", None)),
              # (the gallery's LowLight_iso6400 Standard and V-Log clips are two different scenes: not a pair)
              ("GH6 Standard ~ CinelikeD2", (f"{GH6}/PictureProfile_Standard.mov", "rec709", None),
               (f"{GH6}/PictureProfile_CinelikeD2.mov", "rec709", None))]


def _small(img, k=8):
    h, w = img.shape[0] // k * k, img.shape[1] // k * k
    return img[:h, :w].reshape(h // k, k, w // k, k, 3).mean((1, 3))


def bodies():
    R = vs.rules()
    rest = LM.parse_look("")
    out_pairs = []
    for name, (pa, ba, ra), (pb, bb, rb) in BODY_PAIRS:
        if not (os.path.exists(pa) and os.path.exists(pb)):
            continue
        ca, cb = clip_codes(pa, force_range=ra), clip_codes(pb, force_range=rb)
        da = [_small(vs.render(c, ba, rest, R)) for c in ca]
        db = [_small(vs.render(c, bb, rest, R)) for c in cb]
        d0 = float(np.median([np.median(vs.de(a, b)) for a, b in zip(da, db)]))
        # the Exposure on the second side that brings the pair closest (separate takes may be metered apart)
        best = (d0, 0.0)
        for ev in np.arange(-3.0, 1.01, 0.25):
            db2 = [_small(vs.render(c, bb, {**rest, "ev": float(ev)}, R)) for c in cb]
            d = float(np.median([np.median(vs.de(a, b)) for a, b in zip(da, db2)]))
            if d < best[0]:
                best = (d, float(ev))
        # what the codes-only guess (S-Log3) would cost on a V-Log side
        wrong = None
        if bb == "vLog":
            dw = [_small(vs.render(c, "slog3", rest, R)) for c in cb]
            wrong = round(float(np.median([np.median(vs.de(a, b)) for a, b in zip(da, dw)])), 2)
        out_pairs.append(dict(pair=name, bases=[ba, bb], median_dE=round(d0, 2), exposure_matched=dict(ev=round(best[1], 2), median_dE=round(best[0], 2)),
                              second_read_as_slog3=wrong))
        print(f"  {name}: ΔE {d0:.2f} · with Exposure {best[1]:+.1f} on the second: {best[0]:.2f}")
    out = dict(note="One scene on two picture profiles of one body (DPReview's GH6 gallery, 8-bit re-encodes, separate takes: "
                    "framing and moment differ a little, so ΔE is on 8×8-pixel means of 256-px frames, median of 4 frames). Each "
                    "side through its own base at rest; then the Exposure on the second side that brings them closest.",
               pairs=out_pairs,
               no_fixture="Owner: no same-scene pair across bodies on this Mac. 10 s of one grey card / ColorChecker in one light on "
                          "the a7S III (S-Log3), a7 III (Rec.709) and iPhone (HLG, and Apple Log on a 15 Pro or later), plus any "
                          "Fujifilm (F-Log2), DJI (D-Log M) or Canon (C-Log3) body you can borrow, would give a ΔE per pair.")
    save("bodies", out)
    return out


# ---- (c) evenness -----------------------------------------------------------------------------------

def grid(key):
    s = vs.SLIDERS[key]
    if key == "wb":                                  # even in mired, 10 mired apart
        m = np.arange(1e6 / s["hi"], 1e6 / s["lo"] + 1e-6, 10.0)
        return np.sort(1e6 / m)
    if key == "ev":
        return np.round(np.arange(s["lo"], s["hi"] + 1e-9, 0.25), 4)
    n = 41 if s["hi"] - s["lo"] >= 200 else 21
    return np.linspace(s["lo"], s["hi"], n)


def track_pos(key, v):
    """Where the page's track puts a value today (Edit v23 pos(): linear; Temperature log)."""
    s = vs.SLIDERS[key]
    v = np.asarray(v, dtype=np.float64)
    if s.get("pos") == "log":
        return np.log(v / s["lo"]) / np.log(s["hi"] / s["lo"])
    return (v - s["lo"]) / (s["hi"] - s["lo"])


def _sub(c):
    return c[::2, ::2]


def even(keys=None):
    R = vs.rules()
    rows = vs.frames()
    keys = keys or list(vs.SLIDERS)
    rest_cache = {}
    out = {}
    t0 = time.time()
    for key in keys:
        s = vs.SLIDERS[key]
        vals = grid(key)
        blur = bool(s.get("blur"))
        per_frame = []                         # (base, frame index, [display per value])
        for fi, (cam, base, clip, codes) in enumerate(rows):
            c = codes if blur else _sub(codes)
            renders = [vs.lab(vs.render(c, base, vs.look_with(key, float(v)), R, blur=blur)) for v in vals]
            steps = [float(np.mean(vs.D.delta_e2000(renders[i], renders[i + 1]))) for i in range(len(vals) - 1)]
            rest_i = int(np.argmin(np.abs(vals - s["rest"])))
            from_rest = [float(np.mean(vs.D.delta_e2000(renders[rest_i], r))) for r in renders]
            per_frame.append(dict(base=base, cam=cam, clip=clip, steps=steps, from_rest=from_rest))
        out[key] = dict(values=[float(v) for v in vals], frames=per_frame)
        print(f"  {key:12s} {len(vals)} values · {time.time() - t0:.0f} s", flush=True)
    save("even-raw", out)
    return summarise_even(out)


def stats_of(steps, dq):
    """Evenness of one step profile: ΔE per unit track distance, its max/min, dead zones and jumps."""
    r = np.asarray(steps) / np.maximum(np.asarray(dq), 1e-9)
    med = float(np.median(r))
    return dict(max_over_min=round(float(r.max() / max(r.min(), 1e-6)), 1), median_dE_per_track=round(med, 1),
                dead=int((r < 0.1 * med).sum()), jumps=int((r > 3 * med).sum()), n=int(len(r)))


def summarise_even(raw=None):
    raw = raw or load("even-raw")
    summary = {}
    for key, d in raw.items():
        vals = np.array(d["values"])
        dq = np.diff(track_pos(key, vals))
        per_base = {}
        for b in CAMERA_ORDER:
            fr = [f for f in d["frames"] if f["base"] == b]
            if not fr:
                continue
            st = np.mean([f["steps"] for f in fr], axis=0)
            per_base[b] = stats_of(st, dq)
        allst = np.mean([np.mean([f["steps"] for f in d["frames"] if f["base"] == b], axis=0) for b in CAMERA_ORDER
                         if any(f["base"] == b for f in d["frames"])], axis=0)
        # the calibrated track (built on even-numbered frames, scored on the odd ones: no frame scores its own curve)
        fit = [f for i, f in enumerate(d["frames"]) if i % 2 == 0]
        held = [f for i, f in enumerate(d["frames"]) if i % 2 == 1]
        q = even_track(key, vals, np.mean([f["steps"] for f in fit], axis=0))
        held_steps = np.mean([f["steps"] for f in held], axis=0)
        summary[key] = dict(label=vs.SLIDERS[key]["label"], today=stats_of(allst, dq), per_base=per_base,
                            calibrated_held_out=stats_of(held_steps, np.diff(q)),
                            dE_full_range=round(float(np.sum(allst)), 1))
    save("even", summary)
    return summary


def even_track(key, vals, steps):
    """Track position (0…1) per grid value with equal ΔE per distance on each side of rest; rest stays where
    the page puts it today."""
    s = vs.SLIDERS[key]
    c = np.concatenate([[0.0], np.cumsum(np.maximum(steps, 1e-6))])
    ri = int(np.argmin(np.abs(vals - s["rest"])))
    q_rest = float(track_pos(key, vals[ri]))
    q = np.empty_like(c)
    lo, hi = c[ri] - c[0], c[-1] - c[ri]
    q[: ri + 1] = q_rest - (c[ri] - c[: ri + 1]) / max(lo, 1e-9) * q_rest
    q[ri:] = q_rest + (c[ri:] - c[ri]) / max(hi, 1e-9) * (1 - q_rest)
    return q


# ---- (d) reach: Uday's grade ---------------------------------------------------------------------------

UDAY = "/Volumes/T7/Lumina/uday/saratoga/work"
CORE = ["ev", "wb", "tint", "con", "hl", "sh", "wh", "bl", "vib", "sat"]
EXTRA = [f"{t}_{c}" for t in ("hue", "sat", "lum") for c in vs.COLS] + ["cDark", "cMid", "cLight"]


def uday_frames():
    z = np.load(os.path.join(UDAY, "fit", "frames.npz"))
    og, gr = z["og"], z["gr"]
    n = min(len(og), len(gr))
    og, gr = og[:n], gr[:n]
    cuts = [float(x) for x in open(os.path.join(UDAY, "cuts.txt")).read().split()]
    t = np.arange(n) * 3 / 24.0
    shot = np.searchsorted(cuts, t, side="right")
    valid = np.array([min(abs(x - c) for c in cuts) >= 3 / 24 for x in t])
    Hh, Ww = og.shape[1:3]
    mask = np.ones((n, Hh, Ww), bool)
    mask[shot == 0, int(.30 * Hh):int(.80 * Hh), :] = False              # the title card, shot 1
    bh, bw = int(.12 * Hh), int(.12 * Ww)
    mask[:, :bh], mask[:, -bh:], mask[:, :, :bw], mask[:, :, -bw:] = False, False, False, False
    return og, gr, shot, valid, mask


def his(gr):
    """His grade's code as display (narrow range read as recorded, as the earlier fits)."""
    return np.clip((gr * 1023 - 64) / 876, 0, 1)


def color_grade(display, p):
    """A candidate slider set the look doesn't have (harness only): three-way colour grading, a chroma push
    per tonal zone in Oklab (shadows, midtones, highlights: a, b each)."""
    lin = LM.srgb_decode(display)
    lab = LM.to_oklab(lin)
    Lk = np.clip(lab[..., :1], 0, 1)
    ms, mh = (1 - Lk) ** 2, Lk ** 2
    mm = np.clip(1 - ms - mh, 0, 1)
    add = ms * np.array(p[0:2]) + mm * np.array(p[2:4]) + mh * np.array(p[4:6])
    lab = np.concatenate([lab[..., :1], lab[..., 1:] + add * 0.1], axis=-1)
    return np.clip(LM.srgb_encode(LM.from_oklab(lab)), 0, 1)


class Fit:
    """Slider values for a set of sliders, fitted to a grade on pixels grouped by frame (each group has its own tone anchor)."""

    def __init__(self, keys, R, grade=False):
        self.keys, self.R, self.grade = keys, R, grade
        lo = [vs.SLIDERS[k]["lo"] if k != "wb" else 1e6 / 10000 for k in keys]
        hi = [vs.SLIDERS[k]["hi"] if k != "wb" else 1e6 / 2500 for k in keys]
        if grade:
            lo, hi = lo + [-1.0] * 6, hi + [1.0] * 6
        self.lo, self.hi = np.array(lo, float), np.array(hi, float)
        self.x0 = np.array([1e6 / vs.AS_SHOT[0] if k == "wb" else 0.0 for k in keys] + ([0.0] * 6 if grade else []))
        self.scale = np.array([0.5 if k == "ev" else 20.0 if k == "wb" else 15.0 for k in keys] + ([0.3] * 6 if grade else []))

    def look(self, p, base=None):
        look = dict(base or LM.parse_look(""))
        for k, v in zip(self.keys, p):
            look = vs.look_with(k, 1e6 / v if k == "wb" else float(v), look)
        return look

    def display(self, groups, p, base=None):
        look = self.look(p, base)
        out = []
        for codes in groups:
            d = vs.render(codes[:, None, :], "slog3", look, self.R, blur=False)[:, 0, :]
            if self.grade:
                d = color_grade(d, p[len(self.keys):])
            out.append(d)
        return np.concatenate(out)

    def fit(self, groups, target, base=None, p0=None, nfev=60):
        from scipy.optimize import least_squares
        ref = vs.lab(target)
        x0 = np.clip(self.x0 if p0 is None else p0, self.lo, self.hi)

        def resid(p):
            return vs.D.delta_e2000(vs.lab(self.display(groups, p, base)), ref)
        r = least_squares(resid, x0, bounds=(self.lo, self.hi), x_scale=self.scale, diff_step=1e-3, max_nfev=nfev)
        return r.x


def reach(only=None):
    """Every shot, or `only` (shot numbers from 1): each shot is saved as reach-shot-<n>.json when done, and
    reach.json is built from all of them (`reach-merge`), so shots can run as separate processes."""
    R = vs.rules()
    og, gr, shot, valid, mask = uday_frames()
    rng = np.random.default_rng(0)

    def groups(frames_idx, k=500):
        G, T = [], []
        for i in frames_idx:
            m = np.where(mask[i].reshape(-1))[0]
            idx = rng.choice(m, min(k, len(m)), replace=False)
            G.append(og[i].reshape(-1, 3)[idx].astype(np.float64))
            T.append(his(gr[i].reshape(-1, 3)[idx].astype(np.float64)))
        return G, np.concatenate(T)

    def score(frames_idx, f, p, base=None):
        d = []
        for i in frames_idx:
            m = mask[i].reshape(-1)
            c = og[i].reshape(-1, 3)[m][::4].astype(np.float64)
            t = his(gr[i].reshape(-1, 3)[m][::4].astype(np.float64))
            d.append(vs.D.delta_e2000(vs.lab(f.display([c], p, base)), vs.lab(t)))
        d = np.concatenate(d)
        return float(np.median(d)), float(np.percentile(d, 95))

    shots = sorted(set(shot[valid]))
    rest = Fit([], R)
    core, full, graded = Fit(CORE, R), Fit(CORE + EXTRA, R), Fit(CORE + EXTRA, R, grade=True)
    touch = Fit(["ev", "wb", "tint"], R)
    per = {}
    t0 = time.time()
    for k in shots:
        if only and int(k) + 1 not in only:
            continue
        rng = np.random.default_rng(int(k))
        test = np.where((shot == k) & valid)[0]
        ev_i, fit_i = test[::2], test[1::2]
        trn = np.where((shot != k) & valid)[0][::4]
        row = {"base": score(ev_i, rest, np.zeros(0))}
        # one set of slider values for the film, fitted on the other shots (as the 17³ LUT was)
        G, T = groups(trn, 150)
        p_sh = full.fit(G, T, nfev=40)
        row["shared"] = score(ev_i, full, p_sh)
        shared_look = full.look(p_sh)
        # + three numbers for this shot (Exposure, Temperature, Tint) on half its frames, scored on the other half
        Gk, Tk = groups(fit_i, 800)
        p_t = touch.fit(Gk, Tk, base=shared_look)
        row["shared+touch"] = score(ev_i, touch, p_t, base=shared_look)
        # every slider for this shot alone (the reach): core ten, then + HSL and the curve, then + colour grading
        p_c = core.fit(Gk, Tk)
        row["shot core10"] = score(ev_i, core, p_c)
        p_f = full.fit(Gk, Tk, p0=np.concatenate([p_c, np.zeros(len(EXTRA))]))
        row["shot all sliders"] = score(ev_i, full, p_f)
        p_g = graded.fit(Gk, Tk, p0=np.concatenate([p_f, np.zeros(6)]))
        row["shot + colour grading"] = score(ev_i, graded, p_g)
        row["values"] = {kk: round(1e6 / v if kk == "wb" else float(v), 2) for kk, v in zip(full.keys, p_f)}
        row["shared_values"] = {kk: round(1e6 / v if kk == "wb" else float(v), 2) for kk, v in zip(full.keys, p_sh)}
        row["touch_values"] = {kk: round(1e6 / v if kk == "wb" else float(v), 2) for kk, v in zip(touch.keys, p_t)}
        row["grading"] = [round(float(v), 3) for v in p_g[len(full.keys):]]
        per[int(k)] = row
        save(f"reach-shot-{int(k) + 1}", {m: (list(v) if isinstance(v, tuple) else v) for m, v in row.items()})
        print(f"  shot {k + 1}: " + " · ".join(f"{m} {row[m][0]:.2f}" for m in row if isinstance(row[m], tuple)) + f"  ({time.time() - t0:.0f} s)", flush=True)
    if only:
        return None
    return reach_merge()


REACH_SHOTS = 8   # Uday's Saratoga edit


def reach_pool(workers=2, shots=None):
    """The shots not yet saved (or `shots`), each its own process, at most `workers` at a time (default 2; the Mac is
    shared), each at background priority (`taskpolicy -b nice -n 10`, arm64 python), then reach-merge. Run it inside
    one guard named video-sliders-…, so gate-yield.sh can pause it during a land gate."""
    import subprocess
    todo = shots or [n for n in range(1, REACH_SHOTS + 1) if not os.path.exists(os.path.join(OUT, f"reach-shot-{n}.json"))]
    py = [sys.executable] if os.uname().machine != "x86_64" or not os.path.exists("/usr/bin/arch") else ["/usr/bin/arch", "-arm64", sys.executable]
    nice = ["taskpolicy", "-b", "nice", "-n", "10"] if os.path.exists("/usr/sbin/taskpolicy") else ["nice", "-n", "10"]
    print(f"reach-pool: shots {todo}, {workers} at a time", flush=True)
    live, failed = [], []
    while todo or live:
        while todo and len(live) < max(1, workers):
            n = todo.pop(0)
            live.append((n, subprocess.Popen(nice + py + [os.path.abspath(__file__), "reach", str(n)])))
        time.sleep(2)
        for n, p in list(live):
            if p.poll() is not None:
                live.remove((n, p))
                if p.returncode:
                    failed.append(n)
                print(f"  shot {n}: exit {p.returncode}", flush=True)
    reach_merge()
    if failed:
        print(f"reach-pool: shots {failed} failed")
        sys.exit(1)


def reach_merge():
    per = {}
    for name in sorted(os.listdir(OUT)):
        if name.startswith("reach-shot-") and name.endswith(".json"):
            per[int(name[len("reach-shot-"):-5]) - 1] = load(name[:-5])
    first = per[min(per)]
    metrics = [m for m in first if isinstance(first[m], list) and len(first[m]) == 2 and m not in ("grading",)]
    med = {m: dict(median=round(float(np.median([per[k][m][0] for k in per])), 2), p95=round(float(np.median([per[k][m][1] for k in per])), 2)) for m in metrics}
    # which slider matters: drop each core slider from the shot fit (refit without it) on the median shot
    out = dict(note="Uday's Saratoga edit (S-Log3 ProRes ↔ his grade, frames as the earlier fits read them: 8 shots, borders and "
                    "the title card masked). ΔE2000 rows: median over shots of each shot's median / p95, scored on frames the fit "
                    "never saw (half of each shot; `shared` is fitted on the other shots only). The look's sliders after the S-Log3 base, "
                    "no LUT. Earlier fits on the same frames: log as shot 13.36, Sony s709 LUT 10.67, one shared 17³ LUT 8.74, LUT + "
                    "per-shot 3 gains + 3×3 5.95.",
               earlier=dict(log=13.36, sony_s709=10.67, lut17_shared=8.74, lut_plus_touch=5.95),
               shots=len(per), median_over_shots=med, per_shot={str(k + 1): r for k, r in sorted(per.items())})
    save("reach", out)
    return out


# ---- (e) calibration ----------------------------------------------------------------------------------

JND = 1.0           # ΔE2000 of one key step: one just-noticeable step
MAX_KEY_STEP = 1 / 40


def calibrate():
    raw = load("even-raw")
    rch = load("reach") if os.path.exists(os.path.join(OUT, "reach.json")) else None
    used = {}
    if rch:
        for r in rch["per_shot"].values():
            # a shot's own fit counts only when it beats the shared look + Exposure / Temperature / Tint (else it
            # stuck: Uday's shot 1, a title over a fade, came back at Exposure −4.7, Blacks +79)
            trusted = r["shot all sliders"][0] <= r["shared+touch"][0]
            for src in (("values", "shared_values") if trusted else ("shared_values",)):
                for k, v in r[src].items():
                    used.setdefault(k, []).append(v)
    sliders = {}
    for key, d in raw.items():
        s = vs.SLIDERS[key]
        vals = np.array(d["values"])
        steps = np.mean([np.mean([f["steps"] for f in d["frames"] if f["base"] == b], axis=0) for b in CAMERA_ORDER
                         if any(f["base"] == b for f in d["frames"])], axis=0)
        from_rest = np.mean([np.mean([f["from_rest"] for f in d["frames"] if f["base"] == b], axis=0) for b in CAMERA_ORDER
                             if any(f["base"] == b for f in d["frames"])], axis=0)
        q = even_track(key, vals, steps)
        ri = int(np.argmin(np.abs(vals - s["rest"])))
        # the range people use: where one slider alone moves the picture as far as a real grade does (USE ΔE from
        # rest), widened to hold every value Uday's grade asked of it
        lo_i = max([i for i in range(ri + 1) if from_rest[i] >= USE_DE] or [0])
        hi_i = min([i for i in range(ri, len(vals)) if from_rest[i] >= USE_DE] or [len(vals) - 1])
        u_lo, u_hi = float(vals[lo_i]), float(vals[hi_i])
        if key in used:
            u_lo, u_hi = min(u_lo, float(np.min(used[key]))), max(u_hi, float(np.max(used[key])))
        qlo, qhi = float(np.interp(u_lo, vals, q)), float(np.interp(u_hi, vals, q))
        de_per_q = [float(np.sum(steps[:ri]) / max(q[ri] - q[0], 1e-9)),
                    float(np.sum(steps[ri:]) / max(q[-1] - q[ri], 1e-9))]
        # one just-noticeable step; ΔE here is the frame's mean, which understates a slider that moves only some
        # pixels (the HSL sliders: a whole track is ~1.5), so a key step is never more than 1/40 of the track
        step_q = min(JND / max(de_per_q), MAX_KEY_STEP)
        # ticks at real units: a stop; 10 mired (labelled K); 25 otherwise
        if key == "ev":
            tv = np.arange(np.ceil(s["lo"]), np.floor(s["hi"]) + 1e-9, 1.0)
        elif key == "wb":
            tv = 1e6 / np.arange(np.ceil(1e6 / s["hi"] / 10) * 10, 1e6 / s["lo"] + 1e-6, 10.0)
        else:
            tv = np.arange(s["lo"], s["hi"] + 1e-9, 25.0)
        knots = np.linspace(0, len(vals) - 1, min(len(vals), 21)).round().astype(int)
        sliders[key] = dict(
            label=s["label"], unit=s["unit"], min=s["lo"], max=s["hi"], rest=s["rest"],
            curve=[[round(float(q[i]), 4), round(float(vals[i]), 2 if key == "ev" else 0)] for i in sorted(set(knots.tolist()))],
            useful=[round(u_lo, 2), round(u_hi, 2)],
            dragGain=round(qhi - qlo, 3),
            keyStep=round(step_q, 4),
            keyStepAtRest=round(float(np.interp(q[ri] + step_q, q, vals) - vals[ri]), 3 if key == "ev" else 1),
            ticks=[[round(float(np.interp(v, vals, q)), 4), round(float(v), 1 if key == "wb" else 2)] for v in tv],
            dEPerTrack=[round(x, 1) for x in de_per_q])
    cal = dict(
        version=1, date=DATE,
        about=("Video and photo sliders, measured (Tools/videoeval/sliders). Per slider: `curve` = [track position 0…1, value] "
               "knots, linear between them: equal ΔE2000 per track distance on each side of rest (rest keeps today's place); "
               "`useful` = the values one full drag covers, `dragGain` = the track distance that is (multiply the drag's "
               "dx / width by it); `keyStep` = one just-noticeable step (ΔE2000 1 on the frame mean, at most 1/40 of the track) in track distance, `keyStepAtRest` the same "
               "in the slider's units at rest; `ticks` = [position, value] at real units (a stop; 10 mired, shown in K; 25); "
               "`dEPerTrack` = ΔE2000 per full track below and above rest. Temperature's value is kelvin; its curve is even in "
               "ΔE, which is near even in mired."),
        jnd=JND, useDE=USE_DE, sliders=sliders)
    with open(CAL, "w") as f:
        json.dump(cal, f, indent=1)
    print(f"→ {CAL}")
    save("calibration", cal)
    return cal


USE_DE = 12.0      # ΔE2000 from rest that a whole grade moves a picture (Uday: log → grade 13.4, Sony s709 → grade 10.7)


# ---- contact sheets ---------------------------------------------------------------------------------

def _tile(img, w=256):
    from PIL import Image
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    return im.resize((w, int(im.height * w / im.width)))


def sheets():
    from PIL import Image, ImageDraw
    R = vs.rules()
    rows = vs.frames()
    os.makedirs(OUT, exist_ok=True)
    # 1. every clip at rest: code as recorded | through its base
    pick = []
    seen = set()
    for r in rows:
        if r[2] not in seen:
            seen.add(r[2])
            pick.append(r)
    W, H = 256, 144
    sh = Image.new("RGB", (W * 2 + 30, (H + 18) * len(pick) + 24), (18, 18, 18))
    dr = ImageDraw.Draw(sh)
    dr.text((10, 6), "as recorded (code)  |  through its base, sliders at rest", fill="white")
    for i, (cam, base, clip, codes) in enumerate(pick):
        y = 24 + i * (H + 18)
        sh.paste(_tile(codes, W), (10, y + 14))
        sh.paste(_tile(vs.render(codes, base, LM.parse_look(""), R), W), (20 + W, y + 14))
        dr.text((10, y), f"{cam} · {clip} · base {base}", fill=(255, 214, 120))
    p = os.path.join(OUT, "bases.jpg")
    sh.save(p, quality=88)
    print(f"→ {p}")
    # 2. sweeps: one frame per camera, six sliders at five positions
    one = {}
    for r in rows:
        one.setdefault(r[1], r)
    moves = [("ev", [-2, -1, 0, 1, 2]), ("wb", [3000, 4200, 5500, 7500, 10000]), ("con", [-100, -50, 0, 50, 100]),
             ("hl", [-100, -50, 0, 50, 100]), ("sh", [-100, -50, 0, 50, 100]), ("sat", [-100, -50, 0, 50, 100])]
    w2, h2 = 160, 90
    for base, (cam, _, clip, codes) in one.items():
        sh = Image.new("RGB", (w2 * 5 + 120, (h2 + 4) * len(moves) + 20), (18, 18, 18))
        dr = ImageDraw.Draw(sh)
        dr.text((6, 4), f"{cam} · {clip}", fill="white")
        for j, (key, vals) in enumerate(moves):
            dr.text((6, 24 + j * (h2 + 4) + h2 // 2), vs.SLIDERS[key]["label"], fill=(255, 214, 120))
            for i, v in enumerate(vals):
                sh.paste(_tile(vs.render(codes, base, vs.look_with(key, float(v)), R), w2), (110 + i * w2, 20 + j * (h2 + 4)))
        p = os.path.join(OUT, f"sweep-{base}.jpg")
        sh.save(p, quality=88)
        print(f"→ {p}")
    # 3. one scene, two profiles: each side as recorded and through its base
    pairs = [(n, a, b) for n, a, b in BODY_PAIRS if os.path.exists(a[0]) and os.path.exists(b[0])]
    if pairs:
        sh = Image.new("RGB", (W * 4 + 50, (H + 18) * len(pairs) + 24), (18, 18, 18))
        dr = ImageDraw.Draw(sh)
        dr.text((10, 6), "first: as recorded | through its base     second: as recorded | through its base", fill="white")
        for i, (name, (pa, ba, ra), (pb, bb, rb)) in enumerate(pairs):
            ca, cb = clip_codes(pa, n=1, force_range=ra)[0], clip_codes(pb, n=1, force_range=rb)[0]
            y = 24 + i * (H + 18)
            for j, im in enumerate([ca, vs.render(ca, ba, LM.parse_look(""), R), cb, vs.render(cb, bb, LM.parse_look(""), R)]):
                sh.paste(_tile(im, W), (10 + j * (W + 10), y + 14))
            dr.text((10, y), f"{name} · {ba} | {bb}", fill=(255, 214, 120))
        p = os.path.join(OUT, "bodies.jpg")
        sh.save(p, quality=88)
        print(f"→ {p}")
    # 4. Uday: log | base | sliders fitted to the shot | his grade (private: evidence folder only)
    if os.path.exists(os.path.join(OUT, "reach.json")) and os.path.exists(UDAY):
        rch = load("reach")
        og, gr, shot, valid, mask = uday_frames()
        full = Fit(CORE + EXTRA, R)
        sh = Image.new("RGB", (w2 * 2 * 4 + 50, (h2 * 2 + 20) * len(rch["per_shot"]) + 24), (18, 18, 18))
        dr = ImageDraw.Draw(sh)
        dr.text((10, 6), "log  |  S-Log3 base  |  the look's sliders fitted to the shot (no LUT)  |  his grade", fill="white")
        for r, (k, row) in enumerate(sorted(rch["per_shot"].items(), key=lambda kv: int(kv[0]))):
            idx = np.where((shot == int(k) - 1) & valid)[0]
            i = idx[len(idx) // 2]
            c = og[i].astype(np.float64)
            p = np.array([1e6 / row["values"][kk] if kk == "wb" else row["values"][kk] for kk in full.keys])
            ims = [his(c), vs.render(c, "slog3", LM.parse_look(""), R), vs.render(c, "slog3", full.look(p), R), his(gr[i])]
            y = 24 + r * (h2 * 2 + 20)
            for j, im in enumerate(ims):
                sh.paste(_tile(im, w2 * 2), (10 + j * (w2 * 2 + 10), y + 14))
            dr.text((10, y), f"shot {k}: base {row['base'][0]:.1f} · sliders {row['shot all sliders'][0]:.1f} ΔE", fill=(255, 214, 120))
        p = os.path.join(OUT, "uday-reach.jpg")
        sh.save(p, quality=88)
        print(f"→ {p}")


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    steps = {"detect": detect, "bodies": bodies, "cross": cross, "units": units, "even": even, "summary": summarise_even, "reach": reach, "calibrate": calibrate, "sheets": sheets}
    if what == "all":
        for name in ("detect", "bodies", "cross", "units", "even", "reach", "calibrate", "sheets"):
            steps[name]()
    elif what == "reach" and len(sys.argv) > 2:
        reach(only={int(a) for a in sys.argv[2:]})
    elif what == "reach-pool":
        args, workers = sys.argv[2:], 2
        if "--workers" in args:
            i = args.index("--workers"); workers = int(args[i + 1]); del args[i:i + 2]
        reach_pool(workers, [int(a) for a in args] or None)
    elif what == "reach-merge":
        reach_merge()
    elif what in steps:
        steps[what]()
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == "__main__":
    main()
