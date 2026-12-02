"""lifteval night: the lift form refitted so a lit night isn't read as underexposed.

    python3 -I Tools/lifteval/night.py <evidence dir> [<night shoot dir>]
Reads signals-v3b.jsonl (with `lightRoom`, the 99.9th percentile's headroom) and labels.json; fits each form on the
catalog's even half (mehendi frames left out), reports the odd half, mehendi (held out) and, with no labels, how many
frames of an unedited night shoot each form flags (lift ≥ 0.5).
`lightRoom` came from a trial build (LookSignals' headroom read at 0.999 as well as 0.99); the forms that use it lost
half the daytime recall and nothing on the owner's night frames, so it was dropped (2026-12-02, notes.md there).
"""
import itertools, json, os, sys

import numpy as np

def rows(d, name="signals-v3b.jsonl", lab=None):
    out = []
    for line in open(os.path.join(d, name)):
        r = json.loads(line); f = r["s"]["frame"]
        if lab is not None and r["id"] not in lab: continue
        out.append({"id": r["id"], "ef": f["exposure"], "hf": f["headroom"], "lr": f.get("lightRoom", 0.0),
                    "y": lab[r["id"]]["lift"] if lab else None, "set": lab[r["id"]]["set"] if lab else "night"})
    return out

FORMS = {
    # the shipped form (headroom at 1 %, darkness unbounded)
    "v3": (lambda r, p: p[0] * max(0, r["hf"] - p[1]) + p[2] * max(0, p[3] - r["ef"]) + p[4],
           [np.arange(0.5, 1.31, 0.1), np.arange(0, 0.81, 0.1), np.arange(0, 0.41, 0.05), [0.5], np.arange(-0.4, 0.21, 0.05)]),
    # darkness counts only as far as the lights are under white
    "gate": (lambda r, p: p[0] * max(0, r["hf"] - p[1]) + p[2] * max(0, p[3] - r["ef"]) * min(1, r["lr"] / p[5]) + p[4],
             [np.arange(0.5, 1.31, 0.1), np.arange(0, 0.81, 0.1), np.arange(0, 0.41, 0.05), [0.5], np.arange(-0.4, 0.21, 0.05), [0.25, 0.5, 1.0]]),
    # the lights' headroom in place of the 1 % one, darkness gated
    "lights": (lambda r, p: p[0] * max(0, r["lr"] - p[1]) + p[2] * max(0, p[3] - r["ef"]) * min(1, r["lr"] / p[5]) + p[4],
               [np.arange(0.5, 1.51, 0.1), np.arange(0, 0.81, 0.1), np.arange(0, 0.41, 0.05), [0.5], np.arange(-0.4, 0.21, 0.05), [0.25, 0.5, 1.0]]),
}

def score(R, f, p):
    y = np.array([r["y"] for r in R]); x = np.array([f(r, p) for r in R])
    tp = int(((x >= 0.5) & (y >= 0.5)).sum()); fp = int(((x >= 0.5) & (y < 0.5)).sum()); fn = int(((x < 0.5) & (y >= 0.5)).sum())
    return {"mae": round(float(np.abs(x - y).mean()), 3), "P": round(tp / max(1, tp + fp), 2), "R": round(tp / max(1, tp + fn), 2)}

def main(d, night=None):
    lab = json.load(open(os.path.join(d, "labels.json")))
    stems = {k[3:] for k, v in lab.items() if v["set"] == "mehendi"}
    lab = {k: v for k, v in lab.items() if not (v["set"] == "lr" and k[3:].rsplit("-", 1)[0] in stems)}
    R = rows(d, lab=lab); ids = sorted(lab)
    half = {k: i % 2 for i, k in enumerate(ids)}
    dev = [r for r in R if r["set"] == "lr" and half[r["id"]] == 0]; un = [r for r in R if r["set"] == "lr" and half[r["id"]] == 1]
    me = [r for r in R if r["set"] == "mehendi"]
    N = rows(night) if night else []
    res = {}
    for name, (f, grid) in FORMS.items():
        best = min(((float(np.mean([abs(f(r, p) - r["y"]) for r in dev])), p) for p in itertools.product(*grid)), key=lambda t: t[0])
        p = [round(float(v), 2) for v in best[1]]
        res[name] = {"params": p, "fit": score(dev, f, p), "unseen": score(un, f, p), "mehendi": score(me, f, p),
                     "nightFlagged": f"{sum(f(r, p) >= 0.5 for r in N)} / {len(N)}"}
        print(name, json.dumps(res[name]))
    json.dump(res, open(os.path.join(d, "night-fit.json"), "w"), indent=1)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
