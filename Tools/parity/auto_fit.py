#!/usr/bin/env python3
"""Auto, fitted to the owner's own finished edits. Measures and proposes; the page's numbers are changed by hand.

    python3 Tools/parity/auto_fit.py table  --labels <labels.json> --previews <dir> --exif <exif.json> --dates <dates.json> --out <table.json>
                                            [--base <lumina-render auto --list raws.txt, its JSON lines>]
    python3 Tools/parity/auto_fit.py fit    --table <table.json> [--source preview|base] [--held-day 2026:05:19] [--out fit.json] [--rules-out auto.json]
    python3 Tools/parity/auto_fit.py pixels --table <table.json> --fit fit.json --refs <parity-personal>/refs.json --root <evidence dir>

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
                "auto-raw": "app", "owner-sliders": None}
    os.makedirs(os.path.join(a.root, "render"), exist_ok=True)
    # the app's own Auto (lumina.auto): the Swift measure and the rules' auto stage, through `lumina-render auto`
    app = {}
    p = subprocess.run([a.render_bin, "auto"] + sorted({r["raw"] for r in refs}), capture_output=True, text=True)
    for line in p.stdout.splitlines():
        j = json.loads(line)
        if j.get("ok") and j.get("look"):
            app[j["image"]] = look_text(j["look"])
    if not app:
        print("lumina-render auto gave no looks (no auto stage in the rules?): auto-raw is skipped", file=sys.stderr)
        variants.pop("auto-raw")
    jobs, pairs = [], []
    for r in refs:
        st = by[r["stem"]]["f"]
        for name, f in variants.items():
            if f == "app" and r["raw"] not in app:
                continue
            out = os.path.join(a.root, "render", f"{r['id']}__{name}.tif")
            pairs.append((r, name, out))
            jobs.append({"image": r["raw"], "look": r["look"] if f is None else app[r["raw"]] if f == "app" else f(st), "px": r["renderPx"], "out": out, "space": "srgb"})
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
    a = ap.parse_args(argv)
    r = {"table": cmd_table, "fit": cmd_fit, "pixels": cmd_pixels}[a.cmd](a)
    return r if isinstance(r, int) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
