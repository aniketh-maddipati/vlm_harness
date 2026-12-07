#!/usr/bin/env python3
"""Denoise, measured: how the RAW decoders' luminance noise reduction behaves, and the fit that gives the look's `nr` one meaning.

    python3 Tools/parity/denoise_fit.py plan    --exif <exif.json> --defaults <lumina-render noise, JSON lines> --root <evidence dir> [--per-iso 2]
    lumina-render batch <root>/jobs.json --no-cache
    python3 Tools/parity/denoise_fit.py measure --root <evidence dir>
    python3 Tools/parity/denoise_fit.py fit     --root <evidence dir>
    python3 Tools/parity/denoise_fit.py plan … --levels nr      then batch, measure and
    python3 Tools/parity/denoise_fit.py check   --root <evidence dir>      (does Denoise +50 leave half the noise on each decoder?)

What it is. Core Image's decoders each come with their own luminance noise reduction for a file (it follows the ISO:
`lumina-render noise`), and the same amount is not the same strength on two decoders. `plan` picks RAWs across ISO and
writes renders of a centre crop at full size for each decoder at amounts placed between none, the decoder's own and
full. `measure` reads the noise left (the spread of luma in the flattest blocks) and the fine detail left (the spread in
the busiest blocks, less the noise). `fit` asks how the noise left falls between the decoder's own amount and full, per
decoder: noise / noise at the decoder's own = (1 − t)^γ, t = (amount − own) / (1 − own). The γ go into rules-v1.json
(`rawDevelop.nrGamma8` / `nrGamma9`), where the look's `nr` (−100 … 100 around the decoder's own) reads them
(`LookMath.denoiseAmount`, `denoise_amount` here). The plan asks for a decoder amount through `nr` by inverting that with
the rules as they are (`nr_for`), so the measurement does not depend on the γ already there. Photos and renders stay in
~/LuminaEvidence; this prints numbers only.
"""
import argparse
import json
import math
import os
import sys

import numpy as np

LEVELS = (("none", None), ("half", None), ("own", None), ("t25", 0.25), ("t50", 0.5), ("t75", 0.75), ("t90", 0.9), ("full", 1.0))
NR_LEVELS = (-100, -50, 0, 25, 50, 75, 100)   # `plan --levels nr`: the slider itself, for `check`
RULES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Lumina", "Sets", "Look", "rules-v1.json")
CROP = "0.3,0.3,0.4,0.4"   # the middle of the frame, at full size
B = 16                      # block size for the noise and detail read


def amount(level, t, own):
    return 0.0 if level == "none" else own / 2 if level == "half" else own if level == "own" else own + (1 - own) * t


def denoise_amount(nr, own, gamma):
    """LookMath.denoiseAmount: the look's `nr` (−100 … 100) as the decoder's amount (0 … 1) around its own."""
    o = min(1.0, max(0.0, own if math.isfinite(own) else 0.0))
    n = min(100.0, max(-100.0, nr if math.isfinite(nr) else 0.0)) / 100
    if n < 0:
        return o * (1 + n)
    return o + (1 - o) * (1 - (1 - n) ** (1 / max(0.05, gamma)))


def nr_for(amount, own, gamma):
    """The `nr` that makes the decoder run at `amount`: denoise_amount turned round."""
    if amount < own:
        return -100 * (1 - amount / own)
    return 0.0 if own >= 1 else 100 * (1 - (1 - (amount - own) / (1 - own)) ** max(0.05, gamma))


def gammas(path):
    c = json.load(open(path))["stages"]["rawDevelop"]["coefficients"]
    return lambda dec: c.get(f"nrGamma{dec}", c.get("nrGamma", 1.0))


def cmd_plan(a):
    gamma = gammas(a.rules)
    iso = {os.path.realpath(x["SourceFile"]): x.get("ISO") for x in json.load(open(a.exif))}
    own = {}
    for line in open(a.defaults):
        j = json.loads(line)
        own[os.path.realpath(j["image"])] = {int(k[1:]): v.get("luminance") for k, v in j.items() if k.startswith("d") and isinstance(v, dict)}
    picked, jobs, table = [], [], []
    for target in (400, 800, 1600, 3200, 6400, 12800):
        near = sorted((p for p, i in iso.items() if i and 0.75 * target <= i <= 1.3 * target and p in own), key=lambda p: (abs(iso[p] - target), p))
        picked += near[:: max(1, len(near) // a.per_iso)][: a.per_iso]
    os.makedirs(os.path.join(a.root, "render"), exist_ok=True)
    for p in picked:
        stem = os.path.splitext(os.path.basename(p))[0]
        for dec in a.decoders:
            d = own[p].get(dec)
            if d is None:
                continue
            g = gamma(dec)
            if a.levels == "nr":
                levels = [("own" if n == 0 else "full" if n == 100 else f"n{n}", None, float(n)) for n in NR_LEVELS]
            else:
                levels = [(level, t, None) for level, t in LEVELS if not (level == "half" and d < 0.04)]
            for level, t, nr in levels:
                if nr is None:
                    nr = nr_for(amount(level, t, d), d, g)
                amt = denoise_amount(nr, d, g)
                out = os.path.join(a.root, "render", f"{stem}__d{dec}__{level}.tif")
                look = f"shp:0 crop:{CROP}" + ("" if level == "own" else f" nr:{nr:.3f}")
                jobs.append({"image": p, "look": look, "px": 8000, "out": out, "space": "srgb", "decoder": dec})
                table.append({"image": p, "stem": stem, "iso": iso[p], "decoder": dec, "level": level, "t": t, "nr": nr, "own": d, "amount": amt, "out": out})
    json.dump(jobs, open(os.path.join(a.root, "jobs.json"), "w"))
    json.dump(table, open(os.path.join(a.root, "plan.json"), "w"), indent=1)
    print(f"{len(picked)} RAWs (ISO {sorted({iso[p] for p in picked})}), {len(jobs)} renders → {a.root}/jobs.json")


def noise_detail(rgb):
    """rgb: H × W × 3 in 0 … 1 (sRGB). Noise: the median spread of luma (× 255) over the flattest tenth of the blocks, each with its
    own plane taken out. Detail: the same over the busiest tenth. Chroma: the spread of (R − G, B − G) / 2 over the flattest tenth."""
    rgb = np.asarray(rgb, dtype=np.float64)
    Y = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    H, W = (Y.shape[0] // B) * B, (Y.shape[1] // B) * B
    blk = Y[:H, :W].reshape(H // B, B, W // B, B).transpose(0, 2, 1, 3).reshape(-1, B, B)
    yy, xx = np.mgrid[0:B, 0:B]
    A = np.stack([np.ones(B * B), xx.ravel() - (B - 1) / 2, yy.ravel() - (B - 1) / 2], 1)
    flat = blk.reshape(len(blk), -1)
    res = flat - (flat @ A) @ np.linalg.inv(A.T @ A) @ A.T
    sd = res.std(1) * 255
    mid = (flat.mean(1) > 0.08) & (flat.mean(1) < 0.85)      # not clipped black or white
    o = np.argsort(sd[mid])
    n = max(8, len(o) // 10)
    c1, c2 = (rgb[..., 0] - rgb[..., 1])[:H, :W], (rgb[..., 2] - rgb[..., 1])[:H, :W]
    cb = lambda c: c.reshape(H // B, B, W // B, B).transpose(0, 2, 1, 3).reshape(-1, B * B).std(1) * 255  # noqa: E731
    chroma = ((cb(c1) + cb(c2)) / 2)[mid][o[:n]]
    return {"noise": float(np.median(sd[mid][o[:n]])), "detail": float(np.median(sd[mid][o[-n:]])), "chroma": float(np.median(chroma)),
            "flat": [int(i) for i in np.flatnonzero(mid)[o[:n]]], "busy": [int(i) for i in np.flatnonzero(mid)[o[-n:]]], "sd": sd}


def cmd_measure(a):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import delta_e
    plan = json.load(open(os.path.join(a.root, "plan.json")))
    by = {}
    for r in plan:
        by.setdefault((r["stem"], r["decoder"]), []).append(r)
    out = []
    for (stem, dec), rows in sorted(by.items()):
        ref = next((r for r in rows if r["level"] == "own" and os.path.exists(r["out"])), None)
        if ref is None:
            continue
        base = noise_detail(delta_e.read_rgb01(ref["out"])[0])
        for r in rows:
            if not os.path.exists(r["out"]):
                continue
            m = noise_detail(delta_e.read_rgb01(r["out"])[0])
            # the same blocks as the decoder's own render picked, so a level is compared on the same places
            r2 = {k: r.get(k) for k in ("stem", "iso", "decoder", "level", "t", "nr", "own", "amount")}
            r2.update(noise=float(np.median(m["sd"][base["flat"]])), busy=float(np.median(m["sd"][base["busy"]])), chroma=m["chroma"])
            out.append(r2)
    json.dump(out, open(os.path.join(a.root, "measure.json"), "w"), indent=1)
    print(f"{len(out)} renders measured → {a.root}/measure.json")
    names = list(dict.fromkeys(r["level"] for r in plan))
    print(f"{'ISO':>6} {'dec':>3} {'own':>5}  " + "  ".join(f"{lv:>10}" for lv in names) + "     (noise left · busy blocks' spread, luma × 255)")
    for (stem, dec), rows in sorted(by.items(), key=lambda kv: (kv[1][0]["iso"], kv[0])):
        got = {r["level"]: r for r in out if r["stem"] == stem and r["decoder"] == dec}
        if got:
            print(f"{rows[0]['iso']:6} {dec:3} {rows[0]['own']:5.2f}  " + "  ".join(f"{got[lv]['noise']:4.2f}·{got[lv]['busy']:5.2f}" if lv in got else f"{'—':>10}" for lv in names))
    return 0


def fit_gamma(rows):
    """noise / own noise = (1 − t)^γ over the levels above the decoder's own: least squares in the ratio, γ on a grid."""
    pts = [(r["t"], r["ratio"]) for r in rows if r["t"] is not None and 0 < r["t"] < 1]
    grid = np.arange(0.2, 6.01, 0.02)
    err = [float(np.mean([((1 - t) ** g - q) ** 2 for t, q in pts])) for g in grid]
    i = int(np.argmin(err))
    return float(grid[i]), math.sqrt(err[i])


def ratios(root):
    """measure.json with each render's noise as a share of the decoder's own (`ratio`, the floor at full taken out) and `keep`."""
    m = json.load(open(os.path.join(root, "measure.json")))
    own = {(r["stem"], r["decoder"]): r for r in m if r["level"] == "own"}
    full = {(r["stem"], r["decoder"]): r for r in m if r["level"] == "full"}
    for r in m:
        o, f = own[(r["stem"], r["decoder"])], full.get((r["stem"], r["decoder"]))
        floor = f["noise"] if f else 0.0     # what is left at full is not noise the control can reach
        r["ratio"] = max(0.0, (r["noise"] - floor) / max(1e-6, o["noise"] - floor))
        r["keep"] = r["busy"] / max(1e-6, o["busy"])
    return m


def cmd_check(a):
    """After `plan --levels nr`: the noise left at each Denoise value, per decoder, against what the slider promises."""
    m, out = ratios(a.root), {}
    for dec in sorted({r["decoder"] for r in m}):
        rows = [r for r in m if r["decoder"] == dec and r["own"] >= a.min_own and r.get("nr") is not None]
        out[dec] = {}
        print(f"decoder {dec}: {len({r['stem'] for r in rows})} photos with an own amount ≥ {a.min_own}")
        for n in sorted({r["nr"] for r in rows}):
            q = [r for r in rows if r["nr"] == n]
            got, want = float(np.mean([r["ratio"] for r in q])), 1 - n / 100 if n >= 0 else None
            out[dec][str(int(n))] = round(got, 3)
            print(f"   Denoise {n:+5.0f}: noise left {got:5.2f}" + (f" (promised {want:.2f})" if want is not None else "  (grain back)") + f"   busy blocks keep {np.mean([r['keep'] for r in q]):.2f}")
    json.dump(out, open(os.path.join(a.root, "check.json"), "w"), indent=1)
    return 0


def cmd_fit(a):
    m = ratios(a.root)
    out = {}
    for dec in sorted({r["decoder"] for r in m}):
        rows = [r for r in m if r["decoder"] == dec and r["own"] >= a.min_own]
        if not rows:
            continue
        g, rms = fit_gamma(rows)
        out[dec] = {"gamma": round(g, 2), "rms": round(rms, 3), "photos": len({r["stem"] for r in rows})}
        print(f"decoder {dec}: γ = {g:.2f} (rms {rms:.3f} of the ratio, {out[dec]['photos']} photos with an own amount ≥ {a.min_own})")
        for lv, t in LEVELS:
            q = [r for r in rows if r["level"] == lv]
            if q and t is not None:
                print(f"   t {t:4.2f}: noise left {np.mean([r['ratio'] for r in q]):.2f} (fit {(1 - t) ** g:.2f})   busy blocks keep {np.mean([r['keep'] for r in q]):.2f}")
    json.dump(out, open(os.path.join(a.root, "fit.json"), "w"), indent=1)
    return out


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("plan")
    for n in ("exif", "defaults", "root"):
        p.add_argument("--" + n, required=True)
    p.add_argument("--per-iso", type=int, default=2)
    p.add_argument("--decoders", type=int, nargs="+", default=[8, 9])
    p.add_argument("--levels", choices=("amount", "nr"), default="amount")
    p.add_argument("--rules", default=RULES)
    for name in ("measure", "fit", "check"):
        q = sub.add_parser(name)
        q.add_argument("--root", required=True)
        if name != "measure":
            q.add_argument("--min-own", type=float, default=0.0)
    a = ap.parse_args(argv)
    r = {"plan": cmd_plan, "measure": cmd_measure, "fit": cmd_fit, "check": cmd_check}[a.cmd](a)
    return r if isinstance(r, int) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
