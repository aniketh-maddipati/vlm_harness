#!/usr/bin/env python3
"""Auto, fitted to the owner's own finished edits. Measures and proposes; the page's numbers are changed by hand.

    python3 Tools/parity/auto_fit.py table  --labels <labels.json> --previews <dir> --exif <exif.json> --dates <dates.json> --out <table.json>
                                            [--base <lumina-render auto --list raws.txt, its JSON lines>]
    python3 Tools/parity/auto_fit.py fit    --table <table.json> [--source preview|base] [--held-day 2026:05:19] [--out fit.json] [--rules-out auto.json]
    python3 Tools/parity/auto_fit.py pixels --table <table.json> --fit fit.json --refs <parity-personal>/refs.json --root <evidence dir>
    python3 Tools/parity/auto_fit.py carry  --table <table.json> --fit fit.json [--source preview|base] [--held-day 2026:05:19]
    python3 Tools/parity/auto_fit.py three  --table <table.json> --fit fit.json [--source preview|base] [--step 0.3]

What it is. The owner's finished Lightroom edits (the catalog's and the mehendi exports) are nearly one recipe:
white balance as shot, Highlights down, Shadows up, a little Whites, Blacks down, Contrast +6, Vibrance +15 and a
small Exposure move. `fit` asks which of those follow the photo: per slider, the constant (the median of the other
shoots) against one or two numbers read from the preview (`auto_features.py`, the page's `autoStatsOf`), scored
leaving one capture day out at a time, then once on the held-out shoot. `pixels` renders the candidates through
`lumina-render` and scores them against the owner's own exports in ΔE2000 (the number that matters).

Two sources of the numbers. `preview`: the camera's embedded JPEG at 160 px, what the page reads by itself
(lumina-core `autoLook`, the web preview and the fallback). `base`: Lumina's own render of the RAW at 256 px with no
look (`lumina-render auto`, the Swift the app runs for `lumina.auto`), which is what Lightroom's Auto looks at too;
`fit --source base --rules-out` writes the `auto` stage for rules-v1.json.

Per-shoot carry (`carry`, lumina-core `autoCarry`): Auto follows the shoot. Each photo of the shoot the owner
finished says where the finished look sits beyond Auto's recipe for it; the next Auto adds the weighted median of
those (weight e^(−d / 5), d = how many finished photos away) × W / (W + 1). `carry` replays a capture day in order,
each photo's Auto carrying from the ones before it, with the recipe fitted on the other days.

Auto's three (`three`, Edit's hold A): darker, Auto, brighter, Exposure ∓ step. After the carry the owner's edits
differ from Auto slider by slider with nothing in common between sliders (correlations under 0.3), and Exposure is the
one that shows, so the three differ in Exposure only. `three` replays a day where the owner never touches a slider and
only takes the nearest of the three; a side pick is a finished photo, so the carry learns from picks alone.

Rules: the held-out shoot (the mehendi day, in either source) is never fitted. A photo counts only if it carries
the recipe (Contrast, Vibrance or Highlights moved): the untouched frames say nothing about Auto. Photos, labels
and renders stay in ~/LuminaEvidence; this prints numbers only.
"""
import argparse
import json
import math
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import auto_features  # noqa: E402

SRC = "f"  # which stats a fit reads: "f" the preview's, "b" the RAW render's (`fit --source`)
TARGETS = {"ev": "Exposure2012", "hl": "Highlights2012", "sh": "Shadows2012", "wh": "Whites2012", "bl": "Blacks2012",
           "con": "Contrast2012", "vib": "Vibrance"}
# the candidates `fit` tries per slider (names from auto_features.stats_of); the first is the one the page ships
CANDIDATES = {"ev": [["p75"], ["med"], ["mean"], ["p75", "p25"]], "hl": [["p95"], ["p99"], ["p95", "clipHi"]],
              "sh": [["p25"], ["p10"], ["p25", "p75"]], "wh": [["p99", "p05"], ["p99"]], "bl": [["p05"], ["p10"]],
              "con": [], "vib": []}
# the same question on the RAW render's stats (AutoStats has the percentiles and the mean, no clip shares)
CANDIDATES_BASE = {"ev": [["mean"], ["med"], ["p75"], ["med", "mean"], ["p75", "mean"]], "hl": [["p95"], ["p99"], ["p05", "p95"]],
                   "sh": [["p25"], ["p10"], ["p05"]], "wh": [["p05", "p99"], ["p99"]], "bl": [["p05"], ["p10"]], "con": [], "vib": []}
STAT_NAME = {"p05": "P05", "p10": "P10", "p25": "P25", "med": "Med", "p75": "P75", "p95": "P95", "p99": "P99", "mean": "Mean"}
# what a prediction is kept inside: about the 2nd to 98th percentile of the labels (the page's AUTO_FIT repeats these)
RANGE = {"ev": (-1.25, 1.25), "hl": (-90, -35), "sh": (25, 75), "wh": (-5, 50), "bl": (-50, -10), "con": (0, 20), "vib": (0, 30)}


def lin(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def page_auto_v1(st):
    """lumina-core's autoLook before this fit (its tone part; its grey-world white balance is scored apart)."""
    mL, hiL, ev = max(0.002, lin(st["med"])), max(0.002, lin(st["p99"])), 0.0
    if st["med"] < 0.30:
        ev = min(0.6, math.log2(0.18 / mL) * 0.5, max(0, math.log2(0.995 / hiL)) + 0.2)
    elif st["med"] > 0.62 and st["clipHi"] > 0.01:
        ev = -min(0.5, math.log2(mL / 0.18) * 0.5)
    ev = max(-0.5, min(0.6, ev))
    ev = 0.0 if abs(ev) < 0.1 else ev
    hl = -round(min(60, 20 + st["clipHi"] * 800)) if (st["clipHi"] > 0.003 or st["p99"] > 0.97) else 0
    sh = round(min(40, 10 + st["clipLo"] * 400)) if (st["clipLo"] > 0.01 or st["p05"] < 0.05) else 0
    return {"ev": ev, "hl": hl, "sh": sh, "wh": 0, "bl": 0, "con": 0, "vib": 0}


def carries_recipe(r):
    return abs(r["Contrast2012"]) > 0 or abs(r["Vibrance"]) > 0 or abs(r["Highlights2012"]) > 0


def solve(rows, names, key, lam=1e-3):
    if not names:
        return np.array([float(np.median([r[TARGETS[key]] for r in rows]))])
    X = np.array([[1.0] + [r[SRC][n] for n in names] for r in rows])
    y = np.array([r[TARGETS[key]] for r in rows])
    reg = np.eye(X.shape[1]) * lam * len(rows)
    reg[0, 0] = 0
    return np.linalg.solve(X.T @ X + reg, X.T @ y)


def predict(w, rows, names, key):
    X = np.array([[1.0] + [r[SRC][n] for n in names] for r in rows])
    lo, hi = RANGE[key]
    return np.clip(X @ w, lo, hi)


def errors(w, rows, names, key):
    return np.abs(predict(w, rows, names, key) - np.array([r[TARGETS[key]] for r in rows]))


def leave_day_out(dev, names, key):
    out = []
    for day in sorted({r["day"] for r in dev}):
        train, test = [r for r in dev if r["day"] != day], [r for r in dev if r["day"] == day]
        out += list(errors(solve(train, names, key), test, names, key))
    return np.array(out)


def cmd_table(a):
    rows = json.load(open(a.labels))
    exif = {x["SourceFile"]: x for x in json.load(open(a.exif))}
    dates = json.load(open(a.dates))
    feats = {}
    for r in rows:
        s = r["stem"]
        if s not in feats:
            feats[s] = auto_features.stats_of(auto_features.load_160(os.path.join(a.previews, s + ".jpg")))
        r["f"], r["day"], r["iso"] = feats[s], dates[r["raw"]], exif[r["raw"]].get("ISO")
    if a.base:
        base = {}
        for line in open(a.base):
            j = json.loads(line)
            if j.get("ok"):
                base[os.path.realpath(j["image"])] = {k: j["stats"][v] for k, v in STAT_NAME.items()}
        for r in rows:
            b = base.get(os.path.realpath(r["raw"]))
            if b:
                r["b"] = b
        print(f"RAW render stats for {sum(1 for r in rows if 'b' in r)} of {len(rows)} edits")
    json.dump(rows, open(a.out, "w"))
    print(f"{len(rows)} edits, {len(feats)} photos, {len({r['day'] for r in rows})} capture days → {a.out}")


def split(rows, held_day):
    dev = [r for r in rows if r["day"] != held_day and carries_recipe(r)]
    held = [r for r in rows if r["day"] == held_day and r["set"] == "mehendi" and carries_recipe(r)]
    return dev, held


def rules_stage(fit):
    """The fit as rules-v1.json's `auto` stage: `<key>` + Σ `<key><Stat>` × stat inside `<key>Min` … `<key>Max` (LookMath.autoLook)."""
    c = {}
    for key, f in fit.items():
        c[key] = f["w"][0]
        for coef, name in zip(f["w"][1:], f["from"]):
            c[key + STAT_NAME[name]] = coef
        c[key + "Min"], c[key + "Max"] = f["range"]
    return {"form": "slider = base + Σ coefficient × stat of the photo's own 256 px render, inside min … max", "locked": True, "coefficients": c}


def cmd_fit(a):
    global SRC
    SRC = "b" if a.source == "base" else "f"
    cands = CANDIDATES_BASE if a.source == "base" else CANDIDATES
    rows = [r for r in json.load(open(a.table)) if SRC in r]
    dev, held = split(rows, a.held_day)
    print(f"dev {len(dev)} edits on {len({r['day'] for r in dev})} days · held-out {len(held)} edits ({a.held_day})")
    print("white balance as shot: dev %.0f %% · held-out %.0f %%" % (100 * np.mean([r["wbMode"] == "As Shot" for r in dev]),
                                                                    100 * np.mean([r["wbMode"] == "As Shot" for r in held])))
    print("\nmean |error| per slider (leave one day out · held-out); * = better than the constant on both")
    print(f"{'':4}{'Auto before':>16}{'constant':>16}  candidates")
    fit = {}
    for key in TARGETS:
        v1d = np.mean([abs(page_auto_v1(r["f"])[key] - r[TARGETS[key]]) for r in dev])
        v1h = np.mean([abs(page_auto_v1(r["f"])[key] - r[TARGETS[key]]) for r in held])
        cd, ch = leave_day_out(dev, [], key).mean(), errors(solve(dev, [], key), held, [], key).mean()
        line, chosen = f"{key:4}{v1d:8.2f} ·{v1h:6.2f}{cd:8.2f} ·{ch:6.2f}  ", None
        for names in cands[key]:
            d, h = leave_day_out(dev, names, key).mean(), errors(solve(dev, names, key), held, names, key).mean()
            ok = d < cd and h < ch
            if ok and chosen is None:
                chosen = names
            line += f"{'+'.join(names)} {d:.2f} · {h:.2f}{'*' if ok else ''}   "
        names = chosen or []
        w = solve(dev, names, key)
        fit[key] = {"from": names, "w": [round(float(x), 4) for x in w], "range": list(RANGE[key]),
                    "devMean": round(float(leave_day_out(dev, names, key).mean()), 3),
                    "heldMean": round(float(errors(w, held, names, key).mean()), 3)}
        print(line)
    print("\nchosen (constant where no candidate beat it on both):")
    for key, f in fit.items():
        print(f"  {key:4} = " + " + ".join([f"{f['w'][0]:g}"] + [f"{c:g}·{n}" for c, n in zip(f["w"][1:], f["from"])]))
    if a.out:
        json.dump(fit, open(a.out, "w"), indent=1)
    if a.rules_out:
        json.dump(rules_stage(fit), open(a.rules_out, "w"), indent=1)
    return fit


def apply_fit(fit, st):
    out = {}
    for key, f in fit.items():
        v = f["w"][0] + sum(c * st[n] for c, n in zip(f["w"][1:], f["from"]))
        out[key] = float(min(f["range"][1], max(f["range"][0], v)))
    return out


def apply_rules_stage(stage, st):
    """LookMath.autoLook: the rules' `auto` stage on a photo's stats (lower-case names), rounded as the app rounds."""
    c, out = stage["coefficients"], {}
    for key in TARGETS:
        v = c.get(key, 0.0) + sum(c.get(key + big, 0.0) * st[small] for small, big in STAT_NAME.items())
        v = min(c.get(key + "Max", math.inf), max(c.get(key + "Min", -math.inf), v))
        half_away = lambda x: math.floor(abs(x) + 0.5) * (1 if x >= 0 else -1)  # noqa: E731  Swift's rounded()
        out[key] = half_away(half_away(v / 0.05) * 5) / 100 if key == "ev" else float(half_away(v))
    return out


def look_text(v):
    def n(x):
        return f"{x:+.0f}"
    return f"ev:{v['ev']:+.2f} con:{n(v['con'])} hl:{n(v['hl'])} sh:{n(v['sh'])} wh:{n(v['wh'])} bl:{n(v['bl'])} vib:{n(v['vib'])} shp:40"


def cmd_pixels(a):
    import parity_personal as pp
    rows = json.load(open(a.table))
    if a.exif:
        add_light(rows, a.exif)
    _, held = split(rows, a.held_day)
    by = {r["stem"]: r for r in held}
    fit = json.load(open(a.fit))
    const = {k: {"from": [], "w": [float(np.median([r[TARGETS[k]] for r in rows if r["day"] != a.held_day and carries_recipe(r)]))],
                 "range": list(RANGE[k])} for k in TARGETS}
    refs = [r for r in json.load(open(a.refs))["refs"] if r["kind"] == "edit" and not r.get("error") and r["stem"] in by
            and r["bucket"] == "basic-only" and r.get("whiteBalance") == "As Shot" and not r.get("crop")]
    if a.limit:
        refs = refs[: a.limit]
    variants = {"untouched": lambda st: "shp:40", "auto-before": lambda st: look_text(page_auto_v1(st)),
                "recipe-constant": lambda st: look_text(apply_fit(const, st)), "auto-preview": lambda st: look_text(apply_fit(fit, st)),
                "auto-raw": "app", "auto-raw-carry": "carry", "auto-three": "three", "owner-sliders": None}
    os.makedirs(os.path.join(a.root, "render"), exist_ok=True)
    # the app's own Auto (lumina.auto): the Swift measure and the rules' auto stage, through `lumina-render auto`
    app, recipe, shoot = {}, {}, {}  # by file stem: the table and the refs name the same RAW by different paths
    stem_of = lambda p: os.path.splitext(os.path.basename(p))[0]  # noqa: E731
    p = subprocess.run([a.render_bin, "auto"] + sorted({r["raw"] for r in held}), capture_output=True, text=True)
    for line in p.stdout.splitlines():
        j = json.loads(line)
        if j.get("ok") and j.get("look"):
            app[stem_of(j["image"])], recipe[stem_of(j["image"])] = look_text(j["look"]), j["look"]
    if not app:
        print("lumina-render auto gave no looks (no auto stage in the rules?): auto-raw is skipped", file=sys.stderr)
        variants.pop("auto-raw")
        variants.pop("auto-raw-carry")
        variants.pop("auto-three")
    # the same with the shoot's carry: the day replayed in capture order, each photo carrying from the finished photos before it
    # (the owner's own sliders on them, as the page reads its looks), rounded as the page's autoAdd rounds
    done = []
    for r in sorted(held, key=lambda r: int("".join(c for c in r["stem"] if c.isdigit()) or 0)):
        rec = recipe.get(r["stem"])
        if rec is None:
            continue
        own = {k: r[TARGETS[k]] for k in TARGETS}
        off = carry(nearest([x[1:] for x in done if x[0] != r["stem"]], r.get("lv")))
        half_away = lambda x: math.floor(abs(x) + 0.5) * (1 if x >= 0 else -1)  # noqa: E731
        shoot.setdefault(r["stem"], look_text({k: (half_away((rec[k] + off.get(k, 0)) / 0.05) * 5 / 100 if k == "ev" else float(half_away(rec[k] + off.get(k, 0))))
                                              for k in TARGETS}))
        if carries(own):
            done.append((r["stem"], own, rec, r.get("lv")))
    # … and where the owner never touches a slider and only takes the nearest of Auto's three (hold A: Exposure ∓ 0.30): the day
    # replayed once more, the carry learning from the side picks only (`replay_three`, here on the app's rounded recipes)
    three, picks = {}, []
    for r in sorted(held, key=lambda r: int("".join(c for c in r["stem"] if c.isdigit()) or 0)):
        rec = recipe.get(r["stem"])
        if rec is None or r["stem"] in three:
            continue
        off = carry(nearest(picks, r.get("lv")))
        half_away = lambda x: math.floor(abs(x) + 0.5) * (1 if x >= 0 else -1)  # noqa: E731
        auto = {k: (half_away((rec[k] + off.get(k, 0)) / 0.05) * 5 / 100 if k == "ev" else float(half_away(rec[k] + off.get(k, 0)))) for k in TARGETS}
        p = min((-1, 0, 1), key=lambda d: (abs(r[TARGETS["ev"]] - (auto["ev"] + d * 0.3)), abs(d)))
        look = {**auto, "ev": round(auto["ev"] + p * 0.3, 2)}
        three[r["stem"]] = look_text(look)
        if p:
            picks.append((look, rec, r.get("lv")))
    jobs, pairs = [], []
    for r in refs:
        st = by[r["stem"]]["f"]
        for name, f in variants.items():
            if f in ("app", "carry", "three") and r["stem"] not in app:
                continue
            out = os.path.join(a.root, "render", f"{r['id']}__{name}.tif")
            pairs.append((r, name, out))
            jobs.append({"image": r["raw"], "look": r["look"] if f is None else app[r["stem"]] if f == "app" else shoot[r["stem"]] if f == "carry" else three[r["stem"]] if f == "three" else f(st), "px": r["renderPx"], "out": out, "space": "srgb"})
    plan = os.path.join(a.root, "render", "jobs.json")
    json.dump(jobs, open(plan, "w"))
    print(f"rendering {len(jobs)} looks of {len(refs)} edits …", file=sys.stderr)
    p = subprocess.run([a.render_bin, "batch", plan, "--cache", os.path.join(a.root, "cache", "develop")], capture_output=True, text=True)
    if p.returncode not in (0, 1):
        print(p.stderr[-600:], file=sys.stderr)
        return 1
    res = {n: [] for n in variants}
    for r, name, out in pairs:
        m = pp.measure_job({"id": r["id"], "ref": r["path"], "render": out, "comparePx": 1024, "space": r.get("space") or "srgb",
                            "refCache": os.path.join(a.root, "cache", "ref-lab")})
        if m["ok"]:
            res[name].append((m["measure"]["all"]["median"], m["measure"]["all"]["p95"], m["measure"]["dL"]))
    print(f"\nΔE2000 against the owner's exports, {len(refs)} held-out edits (white balance as shot, no crop, basic sliders)")
    print(f"{'':18}{'median':>8}{'p95':>8}{'mean ΔL*':>10}   (median over photos of each photo's median / p95)")
    summary = {}
    for name, v in res.items():
        if v:
            v = np.array(v)
            summary[name] = [float(np.median(v[:, 0])), float(np.median(v[:, 1])), float(np.mean(v[:, 2]))]
            print(f"{name:18}{summary[name][0]:8.2f}{summary[name][1]:8.2f}{summary[name][2]:+10.2f}")
    json.dump(summary, open(os.path.join(a.root, "pixels.json"), "w"), indent=1)
    return 0


AUTO_KEYS = tuple(TARGETS)
CARRY_SCALE, CARRY_DOUBT, CARRY_NEAR, CARRY_LIGHT = 5.0, 1.0, 8, 1.0


def light_value(fnum, exp, iso):
    """lumina-core `lightValue`: exiftool's LightValue from aperture, shutter (s) and ISO; None without all three."""
    try:
        fnum, exp, iso = float(fnum), float(exp), float(iso)
    except (TypeError, ValueError):
        return None
    return 2 * math.log2(fnum) - math.log2(exp) - math.log2(iso / 100) if fnum > 0 and exp > 0 and iso > 0 else None


def add_light(rows, exif_path):
    """Each row gets `lv` from an exiftool JSON list (FNumber, ExposureTime, ISO), matched by file stem."""
    ex = {os.path.splitext(os.path.basename(x["SourceFile"]))[0]: x for x in json.load(open(exif_path))}
    for r in rows:
        x = ex.get(r["stem"], {})
        t = x.get("ExposureTime")
        if isinstance(t, str) and "/" in t:
            n, d = t.split("/")
            t = float(n) / float(d)
        r["lv"] = light_value(x.get("FNumber"), t, x.get("ISO"))
    return sum(1 for r in rows if r.get("lv") is not None)


def nearest(done, lv=None):
    """The carry's pairs for a photo with light value `lv`, from the finished photos before it: [(look, recipe, lv)], oldest first."""
    return [(d + 1, look, rc, abs(lv - l) if lv is not None and l is not None else 0.0) for d, (look, rc, l) in enumerate(reversed(done[-CARRY_NEAR:]))]


def carries(look):
    """lumina-core `autoCarries`: a look counts when at least four of Auto's seven sliders are set."""
    return sum(1 for k in AUTO_KEYS if look.get(k)) >= 4


def carry(pairs):
    """lumina-core `autoCarry`. pairs: (d, look, recipe[, light]), d = 1 for the nearest finished photo, light = stops of light
    value between that photo and this one (each counts as CARRY_LIGHT photos further). Returns the offsets."""
    P = [(x[0], x[1], x[2], abs(x[3]) if len(x) > 3 and x[3] else 0.0) for x in pairs if x[0] > 0]
    if not P:
        return {}
    w = [math.exp(-(d + CARRY_LIGHT * light) / CARRY_SCALE) for d, _, _, light in P]
    W, off = sum(w), {}
    for k in AUTO_KEYS:
        r = sorted(((look.get(k) or 0) - (rec.get(k) or 0), wi) for (_, look, rec, _), wi in zip(P, w))
        c, m = 0.0, r[-1][0]
        for v, wi in r:
            c += wi
            if c >= W / 2:
                m = v
                break
        off[k] = m * W / (W + CARRY_DOUBT)
    return off


def replay(rows, recipes):
    """A shoot in capture order: each photo's Auto with the carry of the finished photos before it.
    Returns per slider the |error| without and with the carry, the first photo (nothing to carry) left out."""
    plain, carried, done = {k: [] for k in AUTO_KEYS}, {k: [] for k in AUTO_KEYS}, []
    for r, rec in zip(rows, recipes):
        own = {k: r[TARGETS[k]] for k in AUTO_KEYS}
        if done:
            off = carry(nearest(done, r.get("lv")))
            for k in AUTO_KEYS:
                plain[k].append(abs(own[k] - rec[k]))
                carried[k].append(abs(own[k] - (rec[k] + off[k])))
        if carries(own):
            done.append((own, rec, r.get("lv")))
    return plain, carried


def replay_three(rows, recipes, step):
    """A shoot in capture order where the owner only ever takes one of Auto's three (Exposure −step, 0, +step on Auto with the
    carry): the nearest to their own Exposure. A side pick is a finished photo and feeds the carry; the middle is an untouched
    Auto and does not. Returns the |Exposure error| of plain Auto and of the pick, and the picks (−1, 0, 1)."""
    plain, picked, picks, done = [], [], [], []
    for r, rec in zip(rows, recipes):
        own = r[TARGETS["ev"]]
        off = carry(nearest(done, r.get("lv")))
        auto = {k: rec[k] + off.get(k, 0) for k in AUTO_KEYS}
        p = min((-1, 0, 1), key=lambda d: (abs(own - (auto["ev"] + d * step)), abs(d)))
        plain.append(abs(own - rec["ev"]))
        picked.append(abs(own - (auto["ev"] + p * step)))
        picks.append(p)
        if p:
            done.append(({**auto, "ev": auto["ev"] + p * step}, rec, r.get("lv")))
    return plain, picked, picks


def cmd_three(a):
    global SRC
    SRC = "b" if a.source == "base" else "f"
    rows = [r for r in json.load(open(a.table)) if SRC in r]
    if a.exif:
        print(f"light value for {add_light(rows, a.exif)} of {len(rows)} edits: the carry counts a stop of light as {CARRY_LIGHT:g} photo further")
    dev, held = split(rows, a.held_day)
    order = lambda t: sorted(t, key=lambda r: int("".join(c for c in r["stem"] if c.isdigit()) or 0))  # noqa: E731
    names = {k: f["from"] for k, f in json.load(open(a.fit)).items()}

    def recipes(train, test):
        P = {k: predict(solve(train, names[k], k), test, names[k], k) for k in TARGETS}
        return [{k: float(P[k][i]) for k in TARGETS} for i in range(len(test))]

    days = [order([r for r in dev if r["day"] == d]) for d in sorted({r["day"] for r in dev})]
    sets = {"other shoots, leave one day out": [(t, recipes([r for r in dev if r["day"] != t[0]["day"]], t)) for t in days],
            "held-out": [(order(held), recipes(dev, order(held)))]}
    out = {}
    print("mean |Exposure error| in stops: Auto alone → the nearest of Auto's three, the carry learning from the picks only")
    for name, runs in sets.items():
        print(name)
        for step in ([a.step] if a.step else [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5]):
            res = [replay_three(t, rec, step) for t, rec in runs]
            plain, picked = np.concatenate([x[0] for x in res]), np.concatenate([x[1] for x in res])
            picks = np.concatenate([x[2] for x in res])
            out[(name, step)] = (float(plain.mean()), float(picked.mean()))
            print(f"  ±{step:.2f}: {plain.mean():.3f} → {picked.mean():.3f}   darker {np.mean(picks < 0):.0%} · Auto {np.mean(picks == 0):.0%} · brighter {np.mean(picks > 0):.0%}")
    return out


def cmd_carry(a):
    global SRC
    SRC = "b" if a.source == "base" else "f"
    rows = [r for r in json.load(open(a.table)) if SRC in r]
    if a.exif:
        print(f"light value for {add_light(rows, a.exif)} of {len(rows)} edits: the carry counts a stop of light as {CARRY_LIGHT:g} photo further")
    dev, held = split(rows, a.held_day)
    order = lambda t: sorted(t, key=lambda r: int("".join(c for c in r["stem"] if c.isdigit()) or 0))  # noqa: E731
    names = {k: f["from"] for k, f in json.load(open(a.fit)).items()}  # which stats each slider follows: `fit`'s choice

    def recipes(train, test):
        P = {k: predict(solve(train, names[k], k), test, names[k], k) for k in TARGETS}
        return [{k: float(P[k][i]) for k in TARGETS} for i in range(len(test))]

    sets = {"other shoots, leave one day out": [], "held-out": []}
    for day in sorted({r["day"] for r in dev}):
        t = order([r for r in dev if r["day"] == day])
        sets["other shoots, leave one day out"].append(replay(t, recipes([r for r in dev if r["day"] != day], t)))
    h = order(held)
    sets["held-out"].append(replay(h, recipes(dev, h)))
    out = {}
    print("mean |error| per slider, Auto → Auto with the shoot's carry (each photo carries from the finished ones before it)")
    for name, runs in sets.items():
        n = sum(len(p["ev"]) for p, _ in runs)
        line = f"{name} ({n} edits): "
        for k in AUTO_KEYS:
            p, c = np.mean([v for pl, _ in runs for v in pl[k]]), np.mean([v for _, ca in runs for v in ca[k]])
            out[(name, k)] = (float(p), float(c))
            line += f"{k} {p:.2f} → {c:.2f}   "
        print(line)
    return out


def read_logs(paths):
    """The app's Auto logs (Help ▸ Save Auto Log…, `lumina-auto-log.json`): every row of every file, with its shoot."""
    rows = []
    for p in paths:
        j = json.load(open(p))
        if j.get("v") != 1:
            raise SystemExit(f"{p}: not an Auto log this tool reads (v {j.get('v')})")
        rows += [{**r, "shoot": j.get("shoot")} for r in j["rows"]]
    return rows


def log_summary(rows):
    """What the owner did after Auto: Autos kept as set, the three's picks, and per slider how far (mean |move| over the changed
    ones) and which way (mean signed move over all of them: where Auto leans wrong) they moved it."""
    changed = [r for r in rows if not r["kept"]]
    out = {"n": len(rows), "kept": len(rows) - len(changed), "changed": len(changed),
           "picks": {name: sum(1 for r in rows if r["pick"] == v) for name, v in (("darker", -1), ("auto", 0), ("brighter", 1))}, "move": {}, "lean": {}}
    for k in AUTO_KEYS:
        out["move"][k] = float(np.mean([abs(r["moved"].get(k, 0)) for r in changed])) if changed else 0.0
        out["lean"][k] = float(np.mean([r["moved"].get(k, 0) for r in rows])) if rows else 0.0
    return out


def cmd_log(a):
    rows = read_logs(a.files)
    s = log_summary(rows)
    if not s["n"]:
        print("no Auto in these logs")
        return 0
    print(f"{s['n']} Autos in {len({r['shoot'] for r in rows})} shoot(s): {s['kept']} kept as set ({s['kept'] / s['n']:.0%}), {s['changed']} changed")
    print(f"Auto's three: darker {s['picks']['darker']} · Auto {s['picks']['auto']} · brighter {s['picks']['brighter']}")
    print("slider   mean |move| when changed   mean move over all (where Auto leans)")
    for k in AUTO_KEYS:
        print(f"  {k:>3}   {s['move'][k]:8.2f}                 {s['lean'][k]:+8.2f}")
    return s


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("table")
    for n in ("labels", "previews", "exif", "dates", "out"):
        t.add_argument("--" + n, required=True)
    t.add_argument("--base", help="JSON lines from `lumina-render auto`")
    f = sub.add_parser("fit")
    f.add_argument("--table", required=True)
    f.add_argument("--held-day", default="2026:05:19")
    f.add_argument("--out")
    f.add_argument("--source", choices=["preview", "base"], default="preview")
    f.add_argument("--rules-out", help="the fit as rules-v1.json's auto stage")
    p = sub.add_parser("pixels")
    p.add_argument("--table", required=True)
    p.add_argument("--fit", required=True)
    p.add_argument("--refs", required=True)
    p.add_argument("--root", required=True)
    p.add_argument("--held-day", default="2026:05:19")
    p.add_argument("--limit", type=int)
    p.add_argument("--render-bin", default=os.path.join(HERE, "lumina-render", ".build", "release", "lumina-render"))
    c = sub.add_parser("carry")
    c.add_argument("--table", required=True)
    c.add_argument("--fit", required=True, help="`fit --out` of the same source")
    c.add_argument("--held-day", default="2026:05:19")
    c.add_argument("--source", choices=["preview", "base"], default="base")
    t3 = sub.add_parser("three")
    t3.add_argument("--table", required=True)
    t3.add_argument("--fit", required=True, help="`fit --out` of the same source")
    t3.add_argument("--held-day", default="2026:05:19")
    t3.add_argument("--source", choices=["preview", "base"], default="base")
    t3.add_argument("--step", type=float, help="one step only (the page's is 0.3)")
    lg = sub.add_parser("log", help="what was changed after Auto, from the app's saved Auto logs")
    lg.add_argument("files", nargs="+")
    for q in (p, c, t3):
        q.add_argument("--exif", help="exiftool JSON (FNumber, ExposureTime, ISO): the carry then weighs by light, as the page does")
    a = ap.parse_args(argv)
    r = {"table": cmd_table, "fit": cmd_fit, "pixels": cmd_pixels, "carry": cmd_carry, "three": cmd_three, "log": cmd_log}[a.cmd](a)
    return r if isinstance(r, int) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
