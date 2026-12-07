#!/usr/bin/env python3
"""Fit the colour grading stage (`grade`, docs/editing/COLOUR-GRADING.md step 2) to Lightroom's Color
Grading, on Lightroom's own base export.

    python3 Tools/parity/grade_fit.py [refs.json] [--px 512] [--samples 1500] [--holdout 5]
                                      [--rules rules-v1.json] [--out fit.json] [--write]
    python3 Tools/parity/grade_fit.py --consistency <refs.json> [--look "<grade keys>"] [--px 256] [--out c.json]
    python3 Tools/parity/grade_fit.py --quality <refs.json> [--look "<grade keys>"] [--px 256] [--out q.json]
    python3 Tools/parity/grade_fit.py --selftest

The references are sweep 6 ("Lumina sweep 6 Grade" from `lr_cc_sweep.py presets --sweep batch`: each
wheel at 4 hues × 2 amounts, lightness ±50, Blending 25 / 75, Balance ±50, 10 seeded combos), ingested
by `lr_cc_sweep.py ingest-sweeps` into ~/LuminaEvidence/parity/sweeps/refs/sweep06/refs.json (the
default). Per photo the base export is the input and each graded export the target, so the fit sees
the grade alone and none of Lumina's base (how Contrast's form and Vibrance were checked).

- It moves `FREE` inside `BOUNDS`. It leaves the lift (Lightroom has none), the skin protection (off
  in a look that stands for Lightroom's, `parity.lr_to_look`), the gamut knee and `minGap`.
- A weak ridge toward the starting numbers keeps what the sweep cannot see where it was. The report
  marks those coefficients `weak` (their uncertainty is over a tenth of their range, or the ridge
  holds them back by over 3 % of it) and the ones `atBound`: neither is a measurement of Lightroom.
  The `±` is the pixels' noise at the solution, nothing more: it is far smaller than the real error.
- Every `--holdout`-th photo is left out of the fit and scored apart; the numbers are ΔE2000, median
  and p95 over the sampled pixels, next to `noGrade` (the base export against the graded one: how
  much there was to explain).
- Nothing is written without `--write`, and `--write` refuses a fit that the held-out photos do not
  agree with (`adoptable`). The stage stays `locked: false`: locking is `loop.sh`'s and the owner's.

`--consistency` needs no graded export: it takes any refs.json of display-referred exports (the base
exports of a shoot), applies one grade to every photo with fixed regions and with the photo's own
(`grade.rel`), and reports how alike the result is across the set: each region's share of the
picture, the cast the grade gives the whole photo, and what it does to skin-hued pixels with the
skin protection on and off. Measures only (the document's "consistency" and "skin hue drift").

`--quality` takes the same refs and asks three questions public research gives a yardstick for
(measures only; the sources are at `PREFERRED_SKIN`, `nayatani_gamma` and `quality`):
- where skin lands against the preferred skin colour (psychophysical studies put it at one hue for
  every skin type), before the grade and after it with the protection on and off;
- how much lighter or darker a tint *looks*: the stage holds Oklab L, but a colourful pixel looks
  brighter than a grey of the same luminance (Helmholtz–Kohlrausch), more so in blue than in yellow;
- whether the colour a tint asks for keeps its hue and lightness on the display through an exposure
  sweep, with the stage's gamut roll-off and with the offset simply added and clamped.
"""
import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import delta_e  # noqa: E402
import lookmath as lm  # noqa: E402
import parity  # noqa: E402

RULES = os.path.join(HERE, "..", "..", "Lumina", "Sets", "Look", "rules-v1.json")
REFS = "~/LuminaEvidence/parity/sweeps/refs/sweep06/refs.json"
AS_SHOT = (5500.0, 0.0)          # the grade does not read it

# What the fit may move. `globalChroma` is the unit the three regions' strengths are read against
# (with it free too, chromaPerUnit × the four strengths has one number too many).
FREE = ["shadowsAt", "midtonesAt", "highlightsAt", "blendAt0", "blendAt50", "blendAt100", "balanceStops", "chromaPerUnit",
        "shadowsChroma", "midtonesChroma", "highlightsChroma", "envelopeGamma", "luminancePerUnit"] + [n for n, _ in lm.GRADE_HUES]
# The bounds hold what the tests hold: the centres stay in order (their ranges do not overlap), the
# wheel's six angles stay in order (15° either side of the working space's own), widths and
# strengths stay positive.
BOUNDS = {"shadowsAt": (0.08, 0.40), "midtonesAt": (0.40, 0.70), "highlightsAt": (0.70, 0.95),
          "blendAt0": (0.02, 0.8), "blendAt50": (0.3, 2.0), "blendAt100": (1.0, 5.0), "balanceStops": (0.2, 3.0),
          "chromaPerUnit": (0.0002, 0.004), "shadowsChroma": (0.3, 3.0), "midtonesChroma": (0.3, 3.0), "highlightsChroma": (0.3, 3.0),
          "envelopeGamma": (0.2, 3.0), "luminancePerUnit": (0.001, 0.02),
          **{n: (v - 15.0, v + 15.0) for n, v in lm.GRADE_HUES}}
RIDGE = 0.05                     # the cost of a coefficient crossing its whole range, in Oklab × 100 rms over all the data
WEAK = 0.10                      # a standard deviation over this share of the range: the sweep does not pin it
PULLED = 0.03                    # the ridge holding a coefficient back by over this share of its range: the same


def with_coefficients(rules, values):
    r = json.loads(json.dumps(rules))
    r["stages"].setdefault("grade", {}).setdefault("coefficients", {}).update({n: float(v) for n, v in values.items()})
    return r


def start_of(rules):
    defaults = {"shadowsAt": 0.25, "midtonesAt": 0.55, "highlightsAt": 0.85, "blendAt0": 0.1, "blendAt50": 1.0, "blendAt100": 2.5, "balanceStops": 1.0,
                "chromaPerUnit": 0.001, "shadowsChroma": 1.0, "midtonesChroma": 1.0, "highlightsChroma": 1.0, "envelopeGamma": 1.0,
                "luminancePerUnit": 0.005, **dict(lm.GRADE_HUES)}
    return {n: lm.k(rules, "grade", n, defaults[n]) for n in FREE}


def grade_moves(settings):
    """The Color Grading controls an export moved, as grade keys: {} for a base or another feature's export."""
    look = parity.lr_to_look(settings or {}, {}, AS_SHOT)
    return {k: v for k, v in look.items() if k.startswith("grade.") and k not in ("grade.rel", "grade.skin") and v != lm.GRADE_RESET[k]} if lm.grade_runs(look) else {}


def only_the_grade(settings):
    """True when nothing but Color Grading differs from the sweeps' base (a combo with Exposure in it
    is another stage's business)."""
    import lr_cc_sweep
    try:
        return all(k in parity.LR_GRADE for k in lr_cc_sweep.moves_of(settings))
    except (KeyError, TypeError, ValueError):
        return all(k in parity.LR_GRADE for k in settings)


def pairs_of(refs):
    """[(stem, base path, graded path, look, preset)] for every photo that has its base and a graded export."""
    by = {}
    for r in refs:
        if r.get("error"):
            continue
        entry = by.setdefault(r["stem"], {"base": None, "graded": []})
        s = r.get("settings") or {}
        if r.get("kind") == "base":
            entry["base"] = r["path"]
        elif grade_moves(s) and only_the_grade(s):
            entry["graded"].append((r["path"], parity.lr_to_look(s, {}, AS_SHOT), r.get("preset") or lm.format_look(parity.lr_to_look(s, {}, AS_SHOT)).split(" grade.", 1)[-1]))
    return [(stem, e["base"], path, look, preset) for stem, e in sorted(by.items()) if e["base"] for path, look, preset in e["graded"]]


def sample(base_lin, ref_lin, n, seed):
    """n pixels of the pair that neither export clipped (a clipped channel is not what the grade made)."""
    b, r = base_lin.reshape(-1, 3), ref_lin.reshape(-1, 3)
    ok = np.flatnonzero((b.max(axis=1) < 0.97) & (r.max(axis=1) < 0.97) & (b.min(axis=1) > 0.0) & np.isfinite(b).all(axis=1) & np.isfinite(r).all(axis=1))
    if ok.size > n:
        ok = np.random.default_rng(seed).choice(ok, n, replace=False)
    return b[ok], r[ok]


def load(pairs, px, n):
    """The pairs' pixels: [{"stem", "preset", "look", "base", "ref"}], base and ref linear, working space."""
    import fit
    out = []
    for i, (stem, base, graded, look, preset) in enumerate(pairs):
        p = fit.load_pair(graded, base, px)
        b, r = sample(p["base_lin"], p["ref_lin"], n, seed=i)
        if len(b):
            out.append({"stem": stem, "preset": preset, "look": look, "base": b, "ref": r})
    return out


def predict(d, rules):
    return np.clip(lm.grade(d["base"], lm.grade_form(d["look"], lm.grade_fixed_centres(rules), rules)), 0.0, 1.0)


def lab(lin):
    return delta_e.xyz_to_lab(np.clip(lin, 0, 1) @ delta_e.SRGB_TO_XYZ.T, delta_e.D65)


def score(data, rules=None):
    """ΔE2000 of the stage's output (or, with no rules, of the untouched base) against the graded export."""
    de = [delta_e.delta_e2000(lab(predict(d, rules) if rules else d["base"]), lab(d["ref"])) for d in data]
    if not de:
        return {"pairs": 0}
    v = np.concatenate(de)
    return {"pairs": len(de), "median": float(np.median(v)), "p95": float(np.percentile(v, 95)), "worstPair": float(max(np.median(x) for x in de))}


def fit(data, rules, free=FREE, max_nfev=40):
    """Least squares in Oklab on the sampled pixels, each coefficient scaled to its bounds. Returns
    (fitted rules, {name: {start, fit, sd, weak, atBound}})."""
    from scipy.optimize import least_squares
    lo = np.array([BOUNDS[n][0] for n in free]); hi = np.array([BOUNDS[n][1] for n in free])
    start = start_of(rules)
    u0 = np.clip((np.array([start[n] for n in free]) - lo) / (hi - lo), 0.0, 1.0)
    refs = [lm.to_oklab(d["ref"]) for d in data]
    count = sum(r.size for r in refs)

    def residuals(u, ridge=True):
        r = with_coefficients(rules, dict(zip(free, lo + u * (hi - lo))))
        parts = [((lm.to_oklab(predict(d, r)) - t) * 100.0).ravel() for d, t in zip(data, refs)]
        if ridge:
            parts.append(np.sqrt(count) * RIDGE * (u - u0))
        return np.concatenate(parts)

    # A wide finite-difference step: the gamut roll-off's boundary is found by bisection, so the
    # output moves in steps of 1 / 4096 of the chroma under a smaller one.
    res = least_squares(residuals, u0, bounds=(0.0, 1.0), loss="soft_l1", f_scale=1.0, diff_step=1e-2, max_nfev=max_nfev)
    u = res.x
    jac = res.jac[:count]
    plain = residuals(u, ridge=False)
    sigma2 = float(np.mean(plain ** 2))
    cov = np.linalg.pinv(jac.T @ jac, rcond=1e-10) * sigma2 * count / max(1, count - len(free))
    sd = np.sqrt(np.clip(np.diag(cov), 0, None))
    # A direction the data does not see at all has a zero singular value: the pseudo-inverse drops
    # it, so its sd reads 0. Its column's own size tells it apart.
    blind = np.sqrt((jac ** 2).sum(axis=0)) < 1e-6 * np.sqrt(count)
    # How far the ridge holds each coefficient from where the data alone would put it (first order).
    # The sd above is the pixels' noise only; a coefficient few presets touch shows here instead.
    pull = np.linalg.pinv(jac.T @ jac, rcond=1e-10) @ (count * RIDGE ** 2 * (u - u0))
    fitted = dict(zip(free, lo + u * (hi - lo)))
    report = {}
    for i, n in enumerate(free):
        report[n] = {"start": float(start[n]), "fit": float(fitted[n]), "sd": None if blind[i] else float(sd[i] * (hi[i] - lo[i])),
                     "pull": None if blind[i] else float(pull[i] * (hi[i] - lo[i])),
                     "weak": bool(blind[i] or sd[i] > WEAK or abs(pull[i]) > PULLED), "atBound": bool(u[i] < 1e-3 or u[i] > 1 - 1e-3)}
    return with_coefficients(rules, fitted), report


def adoptable(report):
    """Why a fit may not be written, or None. The held-out photos decide (the rule every stage is
    adopted by): they must exist, and the fit must not be worse on them than the start."""
    held, was = report.get("fit", {}).get("heldOut", {}), report.get("start", {}).get("heldOut", {})
    if not held.get("pairs"):
        return "no held-out photos: a fit nothing checked is not written (--holdout, at least two photos)"
    if held["median"] > was["median"] or held["p95"] > was["p95"] + 0.25:
        return f"held-out photos are worse: median {was['median']:.2f} → {held['median']:.2f}, p95 {was['p95']:.2f} → {held['p95']:.2f}"
    return None


def run(data, rules, holdout=5, max_nfev=40):
    stems = sorted({d["stem"] for d in data})
    held_stems = set(stems[holdout - 1::holdout]) if holdout and len(stems) > 1 else set()
    train = [d for d in data if d["stem"] not in held_stems]
    held = [d for d in data if d["stem"] in held_stems]
    fitted, coefficients = fit(train, rules, max_nfev=max_nfev)
    per = {}
    for d in data:
        per.setdefault(d["preset"], []).append(d)
    return fitted, {
        "photos": len(stems), "heldOutPhotos": sorted(held_stems), "pairs": len(data),
        "noGrade": score(data), "start": {"train": score(train, rules), "heldOut": score(held, rules)},
        "fit": {"train": score(train, fitted), "heldOut": score(held, fitted)},
        "coefficients": coefficients,
        "presets": {name: {"start": score(ds, rules).get("median"), "fit": score(ds, fitted).get("median")} for name, ds in sorted(per.items())},
    }


def text(report):
    def line(s):
        return f"{s['median']:.2f} / {s['p95']:.2f} ({s['pairs']} pairs)" if s.get("pairs") else "none"
    out = [f"grade fit: {report['photos']} photos, {report['pairs']} graded exports · ΔE2000 median / p95",
           f"  no grade (what there is to explain)  {line(report['noGrade'])}",
           f"  start   train {line(report['start']['train'])} · held out {line(report['start']['heldOut'])}",
           f"  fit     train {line(report['fit']['train'])} · held out {line(report['fit']['heldOut'])}", ""]
    for n, c in report["coefficients"].items():
        flags = " ".join(f for f, on in (("weak", c["weak"]), ("atBound", c["atBound"])) if on)
        sd = "   (unseen)" if c["sd"] is None else f" ± {c['sd']:.3g}" + (f", held back {c['pull']:+.3g}" if abs(c["pull"]) > 0.01 * (BOUNDS[n][1] - BOUNDS[n][0]) else "")
        out.append(f"  {n:<18} {c['start']:>9.5g} → {c['fit']:>9.5g}{sd}  {flags}")
    weak = [n for n, c in report["coefficients"].items() if c["weak"] or c["atBound"]]
    if weak:
        out += ["", "  not measured by this sweep (kept near their start, or stopped by a bound): " + ", ".join(weak)]
    return "\n".join(out)


# ---- one grade across a set of photos: how alike it lands (no Lightroom needed) ----

CONSISTENCY_LOOK = "grade.sh.h:200 grade.sh.s:60 grade.hi.h:40 grade.hi.s:50"      # teal shadows, orange highlights


def load_image(path, px):
    """A display-referred export as linear working pixels (N × 3), at about px on the long edge."""
    rgb, space = delta_e.read_rgb01(path)
    step = max(1, int(round(max(rgb.shape[:2]) / px)))
    return delta_e.to_working_linear(rgb[step // 2::step, step // 2::step], space or "srgb").reshape(-1, 3)


def tones_of(lin, rules):
    y = lm.luma(lin, rules)
    return [float(np.clip(np.percentile(y, p), 0.0, 4.0)) for p in lm.GRADE_PERCENTILES]


def skin_pixels(lin, rules):
    """(mask, Oklab chroma, Oklab hue in degrees): the skin-hued pixels, inside the stage's skin band,
    with colour, not near black or white. A hue band, not a face: warm sand and rock are in it too."""
    skin_hue, skin_width = lm.k(rules, "grade", "skinHue", lm.k(rules, "colour", "skinHue", 60.0)), lm.k(rules, "grade", "skinWidth", lm.k(rules, "colour", "skinWidth", 25.0))
    lab_ = lm.to_oklab(lin)
    C, h = np.hypot(lab_[..., 1], lab_[..., 2]), np.degrees(np.arctan2(lab_[..., 2], lab_[..., 1]))
    return (np.abs((h - skin_hue + 180) % 360 - 180) < skin_width / 2) & (C > 0.04) & (lab_[..., 0] > 0.35) & (lab_[..., 0] < 0.9), C, h


def consistency(images, rules, look_text=CONSISTENCY_LOOK):
    """`images`: [(stem, linear working pixels N × 3)]. Per mode (fixed regions, the photo's own):
    per photo the regions' shares of the picture (the mean of each weight) and the cast (the mean
    Oklab (Δa, Δb) × 100 the grade gives the photo); across photos their median and spread. Then
    skin-hued pixels (inside the skin band, with colour, not near black or white): the hue they
    turn by, chroma-weighted, with the protection on and off."""
    base = lm.parse_look(look_text)
    out = {"look": look_text, "photos": len(images)}
    for mode in ("fixed", "relative"):
        shares, casts = [], []
        for _, lin in images:
            look = dict(base, **{"grade.rel": mode == "relative", "grade.skin": True})
            centres = lm.grade_centres(look, {"mean": 0.18, "spread": None, "bright": None, "high": None, "tones": tones_of(lin, rules)}, AS_SHOT, rules)
            f = lm.grade_form(look, centres, rules)
            before = lm.to_oklab(lin)
            shares.append([float(np.mean(w)) for w in lm.grade_weights(before[..., 0], f)])
            casts.append(100.0 * (lm.to_oklab(lm.grade(lin, f)) - before)[..., 1:].mean(axis=0))
        shares, casts = np.array(shares), np.array(casts)
        out[mode] = {"shares": {n: {"median": float(np.median(shares[:, i])), "p5": float(np.percentile(shares[:, i], 5)), "p95": float(np.percentile(shares[:, i], 95)),
                                    "sd": float(shares[:, i].std())} for i, n in enumerate(("shadows", "midtones", "highlights"))},
                     "cast": {"mean": [float(v) for v in casts.mean(axis=0)], "spread": float(np.sqrt(((casts - casts.mean(axis=0)) ** 2).sum(axis=1).mean()))}}
    drift = {"on": [], "off": []}
    for _, lin in images:
        skin, C, h = skin_pixels(lin, rules)
        if skin.mean() < 0.01:
            continue
        for key, on in (("on", True), ("off", False)):
            look = dict(base, **{"grade.rel": False, "grade.skin": on})
            g = lm.to_oklab(lm.grade(lin[skin], lm.grade_form(look, lm.grade_fixed_centres(rules), rules)))
            turn = np.abs((np.degrees(np.arctan2(g[..., 2], g[..., 1])) - h[skin] + 180) % 360 - 180)
            drift[key].append(float(np.average(turn, weights=C[skin])))
    out["skin"] = {"photos": len(drift["on"]), **{k: (float(np.median(v)) if v else None) for k, v in drift.items()}}
    return out


def consistency_text(c):
    out = [f"one grade across {c['photos']} photos: {c['look']}"]
    for mode in ("fixed", "relative"):
        s = c[mode]["shares"]
        out.append(f"  {mode:<8} regions' share of the picture, median (5th … 95th percentile): " + " · ".join(
            f"{n} {s[n]['median']:.2f} ({s[n]['p5']:.2f} … {s[n]['p95']:.2f})" for n in ("shadows", "midtones", "highlights")))
        out.append(f"  {'':<8} cast (mean Oklab Δa, Δb × 100) {c[mode]['cast']['mean'][0]:+.2f}, {c[mode]['cast']['mean'][1]:+.2f} · spread across photos {c[mode]['cast']['spread']:.2f}")
    k = c["skin"]
    if k["photos"]:
        out.append(f"  skin-hued pixels ({k['photos']} photos with ≥ 1 % of them): hue turned by {k['on']:.1f}° with the protection, {k['off']:.1f}° without (median over photos)")
    return "\n".join(out)


# ---- three more measures of a grade, each with a published yardstick (no Lightroom needed) ----

# The preferred skin colour centre for mixed skin colours, CIELAB a*, b* adapted to D50 (H. Zeng, "Preferred
# Skin Colour Reproduction", PhD thesis, University of Leeds, 2011: abstract, and tables 4.2.1.3-1/2,
# 4.4.1.3-1, 4.5-1). Every skin-tone group, observer group and experiment there lands at a* 19.3 … 21.4,
# b* 22.1 … 25.0: hue 48.4 … 49.7°, C*ab 29.3 … 32.8. Preferred skin is more chromatic than real skin,
# and observers agree on its hue far more than on its chroma, so the hue is the number to hold.
PREFERRED_SKIN = (21.0, 24.0)
# Where real skin is, same thesis (§3.6.1.2): the centres of its skin colour ellipses keep one hue at every
# lightness, 47.35°. The band and the chroma and lightness limits around it are this file's own choice: a
# hue band is not a face, and warm sand, wood and rock fall in it too.
REAL_SKIN_HUE, REAL_SKIN_BAND, REAL_SKIN_CHROMA, REAL_SKIN_LIGHTNESS = 47.35, 15.0, (8.0, 50.0), (25.0, 92.0)
QUALITY_HUES = (0.0, 60.0, 120.0, 180.0, 240.0, 300.0)     # the wheel's six hues
QUALITY_AMOUNT = 50.0                                      # a global tint of this amount
QUALITY_EXPOSURES = (-2.0, -1.0, 0.0, 1.0, 2.0)
QUALITY_PIXELS = 12000                                     # per photo, for the tint measures
D65_UV = (0.19783, 0.46832)                                # CIE 1976 u′, v′ of D65
D65_TO_D50 = np.linalg.inv(delta_e.BRADFORD_D50_TO_D65)
NAYATANI = {"VAC": -0.1340, "VCC": -0.8660}                # variable achromatic colour / variable chromatic colour
NAYATANI_ADAPTING = 63.66                                  # cd/m², where K_Br is 1


def lab_d50(lin):
    """Linear working pixels (sRGB primaries, D65) → CIELAB adapted to D50, where the skin studies report."""
    return delta_e.xyz_to_lab(np.asarray(lin, dtype=np.float64) @ delta_e.SRGB_TO_XYZ.T @ D65_TO_D50.T, delta_e.D50)


def from_lab_d50(lab):
    """CIELAB adapted to D50 → linear working pixels (the inverse of `lab_d50`)."""
    lab = np.asarray(lab, dtype=np.float64)
    fy = (lab[..., 0] + 16) / 116
    f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], axis=-1)
    d = 6 / 29
    xyz = np.where(f > d, f ** 3, 3 * d * d * (f - 4 / 29)) * delta_e.D50
    return xyz @ delta_e.BRADFORD_D50_TO_D65.T @ delta_e.XYZ_TO_SRGB.T


def real_skin(lin):
    """(mask, C*ab, h_ab in degrees) of the pixels around real skin's hue (`REAL_SKIN_HUE`), CIELAB at D50."""
    lab = lab_d50(lin)
    C, h = np.hypot(lab[..., 1], lab[..., 2]), np.degrees(np.arctan2(lab[..., 2], lab[..., 1]))
    return ((np.abs((h - REAL_SKIN_HUE + 180) % 360 - 180) < REAL_SKIN_BAND) & (C > REAL_SKIN_CHROMA[0]) & (C < REAL_SKIN_CHROMA[1])
            & (lab[..., 0] > REAL_SKIN_LIGHTNESS[0]) & (lab[..., 0] < REAL_SKIN_LIGHTNESS[1])), C, h


def oklab_hue(lin):
    o = lm.to_oklab(np.asarray(lin, dtype=np.float64))
    return float(np.degrees(np.arctan2(o[..., 2], o[..., 1])))


def nayatani_q(theta):
    c, s = np.cos, np.sin
    return (-0.01585 - 0.03017 * c(theta) - 0.04556 * c(2 * theta) - 0.02667 * c(3 * theta) - 0.00295 * c(4 * theta)
            + 0.14592 * s(theta) + 0.05084 * s(2 * theta) - 0.01900 * s(3 * theta) - 0.00764 * s(4 * theta))


def nayatani_k_br(adapting):
    p = np.power(adapting, 0.4495)
    return 0.2717 * (6.469 + 6.362 * p) / (6.469 + p)


def nayatani_gamma(uv, white=D65_UV, adapting=NAYATANI_ADAPTING, method="VAC"):
    """Nayatani's (1997) estimate of the Helmholtz–Kohlrausch effect for object colours, Γ, from CIE 1976
    u′v′ (..., 2) and the white's: 1 for a grey, above it for a colour that looks brighter than its
    luminance says. (Y. Nayatani, "Simple estimation methods for the Helmholtz–Kohlrausch effect", Color
    Research & Application 22(6), 1997; the constants and the form as colour-science's `colour.appearance.hke`
    has them, whose doctest values the tests hold. Structure only is shared: no code was copied.)"""
    du, dv = uv[..., 0] - white[0], uv[..., 1] - white[1]
    return 1 + (NAYATANI[method] * nayatani_q(np.arctan2(dv, du)) + 0.0872 * nayatani_k_br(adapting)) * 13 * np.hypot(du, dv)


def lstar(y):
    d = 6 / 29
    return 116 * np.where(y > d ** 3, np.cbrt(np.maximum(y, 0.0)), y / (3 * d * d) + 4 / 29) - 16


def equivalent_lightness(lin, adapting=NAYATANI_ADAPTING):
    """(L*, L*eq) of display pixels against display white: L*eq is the lightness of the grey that looks as
    bright as the pixel. The grey's luminance is the pixel's × 0.4462·(Γ + 0.3086)³, Nayatani's factor for
    luminous colours (1 at Γ = 1)."""
    xyz = np.maximum(np.asarray(lin, dtype=np.float64), 0.0) @ delta_e.SRGB_TO_XYZ.T
    d = xyz[..., 0] + 15 * xyz[..., 1] + 3 * xyz[..., 2]
    ok = d > 1e-9
    safe = np.where(ok, d, 1.0)
    uv = np.stack([np.where(ok, 4 * xyz[..., 0] / safe, D65_UV[0]), np.where(ok, 9 * xyz[..., 1] / safe, D65_UV[1])], axis=-1)
    looks = 0.4462 * np.power(np.maximum(0.0, nayatani_gamma(uv, adapting=adapting) + 0.3086), 3)
    return lstar(xyz[..., 1]), lstar(xyz[..., 1] * looks)


def thinned(lin, n=QUALITY_PIXELS):
    return lin[::max(1, len(lin) // n)]


def quality(images, rules, look_text=CONSISTENCY_LOOK):
    """`images`: [(stem, linear working pixels N × 3)]. Three measures, each a median over the photos:

    - `skin`: the pixels around real skin's hue (`real_skin`), before the grade `look_text` and after it
      with the protection on and off: their mean CIELAB (D50) hue and chroma, how far that mean is
      from `PREFERRED_SKIN`, and `turn`, the hue each pixel turned by (chroma-weighted mean, degrees).
      `line` is where the stage's skin line is against real and preferred skin, as Oklab hues.
    - `lightness`: per wheel hue, a global tint of `QUALITY_AMOUNT`: the mean change of L* (what the
      stage holds) and of L*eq (what is seen, `equivalent_lightness`).
    - `hold`: per exposure of `QUALITY_EXPOSURES`, the six tints: the colour each asks for (the pixel's
      Oklab a, b plus the offset) against what the display shows, with the stage's gamut roll-off
      (`rolloff`) and with the offset added and the result clamped (`clamp`): the hue it is off by
      (degrees, weighted by the asked chroma), the share of pixels off by over 2°, the Oklab
      lightness it is off by (× 100), and the share of the asked chroma that is shown (what the
      roll-off gives up to keep the other two). Hue held across exposure and no clipping at the gamut's edge are
      the stated goals of ACES 2's output rendering; CIE 156:2004 judges gamut mapping by eye, so
      these are numbers for the part that can be counted."""
    base, fixed = lm.parse_look(look_text), lm.grade_fixed_centres(rules)
    out = {"look": look_text, "photos": len(images), "preferredSkin": {"a": PREFERRED_SKIN[0], "b": PREFERRED_SKIN[1],
           "hue": float(np.degrees(np.arctan2(PREFERRED_SKIN[1], PREFERRED_SKIN[0]))), "chroma": float(np.hypot(*PREFERRED_SKIN))}}
    shown = lambda x: lm.output_transform(x, rules)

    rows, turns = {"base": [], "on": [], "off": []}, {"on": [], "off": []}
    for _, lin in images:
        skin, C, h = real_skin(shown(lin))
        if skin.mean() < 0.01:
            continue
        px = lin[skin]
        rows["base"].append(lab_d50(shown(px))[:, 1:].mean(axis=0))
        for key, on in (("on", True), ("off", False)):
            f = lm.grade_form(dict(base, **{"grade.rel": False, "grade.skin": on}), fixed, rules)
            ab = lab_d50(shown(lm.grade(px, f)))[:, 1:]
            rows[key].append(ab.mean(axis=0))
            turns[key].append(float(np.average(np.abs((np.degrees(np.arctan2(ab[:, 1], ab[:, 0])) - h[skin] + 180) % 360 - 180), weights=C[skin])))
    mid = 65.0
    out["skin"] = {"photos": len(rows["base"]), "line": {
        "stage": float(lm.k(rules, "grade", "skinHue", lm.k(rules, "colour", "skinHue", 60.0))),
        "real": oklab_hue(from_lab_d50([mid, 20 * np.cos(np.radians(REAL_SKIN_HUE)), 20 * np.sin(np.radians(REAL_SKIN_HUE))])),
        "preferred": oklab_hue(from_lab_d50([mid, PREFERRED_SKIN[0], PREFERRED_SKIN[1]]))}}
    for key, v in rows.items():
        if v:
            ab = np.array(v)
            out["skin"][key] = {"hue": float(np.median(np.degrees(np.arctan2(ab[:, 1], ab[:, 0])))), "chroma": float(np.median(np.hypot(ab[:, 0], ab[:, 1]))),
                                "away": float(np.median(np.hypot(ab[:, 0] - PREFERRED_SKIN[0], ab[:, 1] - PREFERRED_SKIN[1])))}
            if key in turns:
                out["skin"][key]["turn"] = float(np.median(turns[key]))

    tints = {hue: lm.grade_form(lm.parse_look(f"grade.all.h:{hue:g} grade.all.s:{QUALITY_AMOUNT:g} grade.skin:0"), fixed, rules) for hue in QUALITY_HUES}
    small = [thinned(lin) for _, lin in images]
    out["lightness"] = {}
    for hue, f in tints.items():
        dl, de = [], []
        for lin in small:
            l0, e0 = equivalent_lightness(shown(lin))
            l1, e1 = equivalent_lightness(shown(lm.grade(lin, f)))
            dl.append(float(np.mean(l1 - l0)))
            de.append(float(np.mean(e1 - e0)))
        out["lightness"][f"{hue:g}"] = {"lstar": float(np.median(dl)), "equivalent": float(np.median(de)), "equivalentP95": float(np.percentile(np.abs(de), 95))}

    out["hold"] = {}
    for ev in QUALITY_EXPOSURES:
        got = {name: {"hue": [], "bent": [], "lightness": [], "chroma": []} for name in ("rolloff", "clamp")}
        for f in tints.values():
            for lin in small:
                x = np.clip(lm.exposure(lin, ev, rules) if ev else lin, 0.0, 1.0)
                lab0 = lm.to_oklab(x)
                lc = np.clip(lab0[..., 0], 0.0, 1.0)
                envelope = np.power(np.maximum(0.0, 4 * lc * (1 - lc)), f["envelope_gamma"])
                asked = np.stack([lab0[..., 0], lab0[..., 1] + envelope * f["global"][0], lab0[..., 2] + envelope * f["global"][1]], axis=-1)
                ca, ha = np.hypot(asked[..., 1], asked[..., 2]), np.degrees(np.arctan2(asked[..., 2], asked[..., 1]))
                for name, rgb in (("rolloff", lm.grade(x, f)), ("clamp", np.maximum(0.0, lm.from_oklab(asked)))):
                    lab1 = lm.to_oklab(shown(rgb))
                    c1 = np.hypot(lab1[..., 1], lab1[..., 2])
                    keep = (ca > 0.02) & (c1 > 0.005)
                    if not keep.any():
                        continue
                    off = np.abs((np.degrees(np.arctan2(lab1[..., 2], lab1[..., 1])) - ha + 180) % 360 - 180)[keep]
                    got[name]["hue"].append(float(np.average(off, weights=ca[keep])))
                    got[name]["bent"].append(float(np.mean(off > 2.0)))
                    got[name]["lightness"].append(float(100 * np.mean(np.abs(lab1[..., 0] - asked[..., 0])[keep])))
                    got[name]["chroma"].append(float(c1[keep].sum() / ca[keep].sum()))
        out["hold"][f"{ev:+g}"] = {name: {k_: (float(np.median(v)) if v else None) for k_, v in g.items()} for name, g in got.items()}
    return out


def quality_text(q):
    p = q["preferredSkin"]
    out = [f"three measures of a grade across {q['photos']} photos: {q['look']}"]
    s = q["skin"]
    if s["photos"]:
        out.append(f"  pixels around real skin's hue ({s['photos']} photos), mean CIELAB (D50) colour against the preferred skin colour (hue {p['hue']:.1f}°, C*ab {p['chroma']:.1f}):")
        for key, name in (("base", "before the grade"), ("on", "graded, protection on"), ("off", "graded, protection off")):
            out.append(f"    {name:<24} hue {s[key]['hue']:5.1f}°  C*ab {s[key]['chroma']:5.1f}  {s[key]['away']:5.1f} from the preferred centre"
                       + (f"  each pixel turned {s[key]['turn']:.1f}°" if "turn" in s[key] else ""))
    ln = s["line"]
    out.append(f"  the stage's skin line is at Oklab hue {ln['stage']:.1f}°; real skin is at {ln['real']:.1f}°, preferred skin at {ln['preferred']:.1f}°")
    out.append(f"  a global tint of {QUALITY_AMOUNT:g}, mean change of L* (held) and of the lightness seen (Helmholtz–Kohlrausch, Nayatani 1997):")
    out.append("    " + " · ".join(f"{h}° {v['lstar']:+.2f} / {v['equivalent']:+.2f}" for h, v in q["lightness"].items()))
    out.append("  the asked colour against the display, the six tints through an exposure sweep: hue off (°), pixels off by > 2°, Oklab L off (× 100), asked chroma shown")
    for ev, v in q["hold"].items():
        out.append(f"    {ev:>3} EV   " + "   ".join(f"{name} {g['hue']:.2f}° {100 * g['bent']:.1f} % {g['lightness']:.2f} {100 * g['chroma']:.1f} %" for name, g in v.items() if g["hue"] is not None))
    return "\n".join(out)


# ---- a made-up Lightroom, to check the procedure before anyone exports anything ----

TRUTH = {"shadowsAt": 0.20, "midtonesAt": 0.50, "highlightsAt": 0.80, "blendAt0": 0.25, "blendAt50": 0.8, "blendAt100": 2.0, "balanceStops": 1.3,
         "chromaPerUnit": 0.0014, "shadowsChroma": 1.2, "midtonesChroma": 0.85, "highlightsChroma": 0.9, "envelopeGamma": 0.7, "luminancePerUnit": 0.0035,
         "hueAt0": 35.0, "hueAt60": 103.0, "hueAt120": 148.0, "hueAt180": 200.0, "hueAt240": 258.0, "hueAt300": 322.0}


def sweep_looks():
    """Sweep 6's presets as looks: [(preset name, look)], the table the owner's presets are written from."""
    import lr_cc_sweep
    return [(name, parity.lr_to_look({**lr_cc_sweep.EXT_BASE, **moves}, {}, AS_SHOT)) for sweep, _, name, moves in lr_cc_sweep.ext_table() if sweep == 6]


def synthetic(rules, photos=3, pixels=300, seed=11, looks=None):
    """Sweep 6 from a Lightroom whose grade is this stage with `TRUTH`'s numbers: random colours from
    black to white as the base export, both exports rounded to 8 bits as a JPEG's are."""
    truth = with_coefficients(rules, TRUTH)
    rng = np.random.default_rng(seed)

    def eight_bit(lin):
        return delta_e.decode_srgb(np.round(delta_e.encode_srgb(np.clip(lin, 0, 1)) * 255.0) / 255.0)
    data = []
    for p in range(photos):
        L, C, h = rng.uniform(0.04, 0.97, pixels), rng.uniform(0, 0.12, pixels) * rng.uniform(0, 1, pixels), rng.uniform(0, 2 * np.pi, pixels)
        base = lm.from_oklab(np.stack([L, C * np.cos(h), C * np.sin(h)], axis=-1))
        base = eight_bit(base[(base.min(axis=1) > 0) & (base.max(axis=1) < 0.97)])
        for name, look in looks or sweep_looks():
            d = {"stem": f"photo{p}", "preset": name, "look": look, "base": base}
            d["ref"] = eight_bit(predict(d, truth))
            data.append(d)
    return data, truth


def selftest():
    with open(RULES) as f:
        rules = json.load(f)
    data, truth = synthetic(rules)
    fitted, report = run(data, rules, holdout=3)
    floor = score([d for d in data if d["stem"] in report["heldOutPhotos"]], truth)
    print(text(report))
    print(f"\n  the made-up Lightroom's own numbers on the held-out photo (8-bit rounding): {floor['median']:.2f} / {floor['p95']:.2f}")
    held = report["fit"]["heldOut"]
    ok = held["median"] <= floor["median"] + 0.1 and held["median"] < 0.5 * report["start"]["heldOut"]["median"] and adoptable(report) is None
    for n, c in report["coefficients"].items():
        if not c["weak"] and not c["atBound"] and abs(c["fit"] - TRUTH[n]) > 0.12 * (BOUNDS[n][1] - BOUNDS[n][0]):
            print(f"  FAIL {n}: {c['fit']:.5g}, the made-up Lightroom has {TRUTH[n]:.5g}")
            ok = False
    print("selftest", "ok" if ok else "FAILED")
    return 0 if ok else 1


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("refs", nargs="?", default=REFS)
    ap.add_argument("--px", type=int, default=512)
    ap.add_argument("--samples", type=int, default=1500)
    ap.add_argument("--holdout", type=int, default=5)
    ap.add_argument("--rules", default=RULES)
    ap.add_argument("--out")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--consistency", metavar="REFS")
    ap.add_argument("--quality", metavar="REFS")
    ap.add_argument("--look", default=CONSISTENCY_LOOK)
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if a.consistency or a.quality:
        given = a.consistency or a.quality
        with open(os.path.expanduser(given)) as f:
            d = json.load(f)
        with open(a.rules) as f:
            rules = json.load(f)
        refs = [r for r in (d["refs"] if isinstance(d, dict) else d) if os.path.exists(r.get("path", ""))]
        if not refs:
            print(f"{given}: none of its files is there", file=sys.stderr)
            return 2
        images = [(r["stem"], load_image(r["path"], a.px if a.px != 512 else 256)) for r in refs]
        c = consistency(images, rules, a.look) if a.consistency else quality(images, rules, a.look)
        print(consistency_text(c) if a.consistency else quality_text(c))
        if a.out:
            with open(a.out, "w") as f:
                json.dump(c, f, indent=1, sort_keys=True)
        return 0
    import lr_cc_sweep
    path = os.path.expanduser(a.refs)
    gone = lr_cc_sweep.unplugged(path)
    if gone or not os.path.exists(path):
        print(gone or f"{path} is not there: export sweep 6 (docs/editing/prompts/SWEEPS-OWNER.md), then `lr_cc_sweep.py ingest-sweeps`", file=sys.stderr)
        return 2
    with open(path) as f:
        d = json.load(f)
    with open(a.rules) as f:
        rules = json.load(f)
    pairs = pairs_of(d["refs"] if isinstance(d, dict) else d)
    if not pairs:
        print(f"{path}: no photo has both its base export and a Color Grading export", file=sys.stderr)
        return 2
    fitted, report = run(load(pairs, a.px, a.samples), rules, holdout=a.holdout)
    print(text(report))
    if a.out:
        with open(a.out, "w") as f:
            json.dump(report, f, indent=1, sort_keys=True)
    if a.write:
        why = adoptable(report)
        if why:
            print(f"\nnot written: {why}", file=sys.stderr)
            return 1
        for n in FREE:
            rules["stages"]["grade"]["coefficients"][n] = float(f"{report['coefficients'][n]['fit']:.5g}")
        with open(a.rules, "w") as f:
            json.dump(rules, f, indent=2)
            f.write("\n")
        print(f"\nwritten: {a.rules} (the Swift fallbacks in LookMath.GradeForm and `start_of` here must follow)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
