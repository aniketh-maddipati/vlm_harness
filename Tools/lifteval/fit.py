"""lifteval fit: which reading of the camera JPEG predicts how far the owner brightened the photo.

    python3 -I Tools/lifteval/fit.py <evidence dir> [--json out.json]
Reads signals.jsonl (the runner) and labels.json (labels.py). Fits on the Lightroom catalog set's even photos,
reports its odd half and the mehendi exports (measured only, never fitted: the held-out shoot).
"""
import json, math, os, sys

import numpy as np

def held_out(lab):
    """The catalog holds the mehendi shoot too: those frames are left out of it, so mehendi stays unseen."""
    stems = {k[3:] for k, v in lab.items() if v["set"] == "mehendi"}
    return {k: v for k, v in lab.items() if not (v["set"] == "lr" and k[3:].rsplit("-", 1)[0] in stems)}

def load(d):
    sig = {}
    for line in open(os.path.join(d, "signals.jsonl")):
        r = json.loads(line); sig[r["id"]] = r
    lab = json.load(open(os.path.join(d, "labels.json")))
    lab = held_out(lab)
    rows = []
    for i, (k, v) in enumerate(sorted(lab.items())):
        if k not in sig: continue
        s = sig[k]["s"]; f = s["frame"]
        th = s["things"]
        subj = next((t for t in th if t["id"] == "subject" and t["area"] >= 0.03 and "sharp" in t), None)
        faces = sorted([t for t in th if t["kind"] == "face"], key=lambda t: -t["area"])
        rows.append({"id": k, "set": v["set"], "half": i % 2, "y": v["lift"], "yLog": v["liftLog"],
                     "ef": f["exposure"], "hf": f["headroom"], "low": f["low"], "high": f["high"],
                     "es": subj["exposure"] if subj else None, "hs": subj["headroom"] if subj else None,
                     "eface": faces[0]["exposure"] if faces else None, "iso": sig[k].get("iso"),
                     "exp": v["crs"].get("Exposure2012")})
    return rows

def predict(r, p, form):
    T, k, c = p
    e = r["ef"]
    if form in ("subject", "subjectCap") and r["es"] is not None: e = 0.5 * r["ef"] + 0.5 * r["es"]
    lift = k * (T - e)
    if form in ("cap", "subjectCap"): lift = min(lift, r["hf"] + c)
    return lift

def err(rows, p, form):
    return np.array([predict(r, p, form) - r["y"] for r in rows])

def fit(rows, form):
    best = None
    for T in np.arange(-3.5, 0.01, 0.05):
        for k in ((1.0,) if form == "plain1" else np.arange(0.3, 1.21, 0.05)):
            for c in ((0,) if "ap" not in form else np.arange(-0.5, 2.01, 0.25)):
                p = (float(T), float(k), float(c))
                e = np.abs(err(rows, p, form)).mean()
                if best is None or e < best[0]: best = (e, p)
    return best[1]

def classify(rows, p, form, cut=0.5, truth=0.5):
    tp = sum(1 for r in rows if predict(r, p, form) >= cut and r["y"] >= truth)
    fp = sum(1 for r in rows if predict(r, p, form) >= cut and r["y"] < truth)
    fn = sum(1 for r in rows if predict(r, p, form) < cut and r["y"] >= truth)
    return {"precision": round(tp / max(1, tp + fp), 2), "recall": round(tp / max(1, tp + fn), 2), "n": len(rows), "positives": tp + fn}

def report(rows, p, form):
    e = err(rows, p, form); y = np.array([r["y"] for r in rows]); yh = y + e
    return {"mae": round(float(np.abs(e).mean()), 3), "p90": round(float(np.quantile(np.abs(e), 0.9)), 3),
            "corr": round(float(np.corrcoef(y, yh)[0, 1]), 3), "maeZero": round(float(np.abs(y - np.median(y)).mean()), 3),
            "liftCut0.5": classify(rows, p, form)}

def chosen(dev):
    """The form LookSignals ships: k · max(0, headroom − room) + wE · max(0, mid − exposure) + base."""
    def P(r, p):
        room, k, wE, mid, base = p
        return k * max(0, r["hf"] - room) + wE * max(0, mid - r["ef"]) + base
    best = None
    for room in np.arange(0, 0.81, 0.1):
        for k in np.arange(0.5, 1.31, 0.1):
            for wE in np.arange(0, 0.41, 0.05):
                for mid in np.arange(-2, 0.51, 0.5):
                    for base in np.arange(-0.4, 0.21, 0.05):
                        p = (room, k, wE, mid, base)
                        e = float(np.mean([abs(P(r, p) - r["y"]) for r in dev]))
                        if best is None or e < best[0]: best = (e, p)
    return [round(float(v), 2) for v in best[1]]

def main(d, out=None):
    rows = load(d)
    lr = [r for r in rows if r["set"] == "lr"]; me = [r for r in rows if r["set"] == "mehendi"]
    dev = [r for r in lr if r["half"] == 0]; unseen = [r for r in lr if r["half"] == 1]
    res = {}
    for form in ("plain1", "plain", "cap", "subject", "subjectCap"):
        p = fit(dev, form)
        res[form] = {"params": {"target": round(p[0], 2), "k": round(p[1], 2), "cap": round(p[2], 2)},
                     "dev": report(dev, p, form), "unseen": report(unseen, p, form), "mehendi": report(me, p, form)}
        print(form, json.dumps(res[form]))
    res["chosen"] = {"room, k, wE, mid, base": chosen(dev)}
    print("chosen", res["chosen"])
    if out: json.dump(res, open(out, "w"), indent=1)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[3] if len(sys.argv) > 3 and sys.argv[2] == "--json" else None)
