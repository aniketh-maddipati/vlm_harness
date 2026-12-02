"""lifteval report: the app's own `lift` (signals v3) against how much brighter the owner's edits are.

    python3 -I Tools/lifteval/report.py <evidence dir>
Reads signals-v3.jsonl and labels.json; writes report.json and contact sheets (sheet-*.jpg: the camera JPEG beside
the owner's edit, the app's lift and verdict under it). The verdict's cuts are copied from LookSignalQuery.
"""
import json, os, sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

LIFT_FROM, CLEAN_ISO = 0.5, 6400.0   # LookSignalQuery.liftFrom, .cleanIso

def verdict(lift, iso):
    if lift < LIFT_FROM: return "ok"
    if iso is None: return None
    return "lift" if iso * 2 ** max(0, lift) <= CLEAN_ISO else "tooDark"

def held_out(lab):
    """The catalog holds the mehendi shoot too: those frames are left out of it, so mehendi stays unseen."""
    stems = {k[3:] for k, v in lab.items() if v["set"] == "mehendi"}
    return {k: v for k, v in lab.items() if not (v["set"] == "lr" and k[3:].rsplit("-", 1)[0] in stems)}

def load(d):
    lab = held_out(json.load(open(os.path.join(d, "labels.json"))))
    rows = []
    for i, line in enumerate(open(os.path.join(d, "signals-v3.jsonl"))):
        r = json.loads(line)
        if r["id"] not in lab: continue
        s = r["s"]; L = lab[r["id"]]
        rows.append({"id": r["id"], "set": L["set"], "half": sorted(lab).index(r["id"]) % 2, "lift": s["lift"], "iso": s.get("iso"),
                     "liftIso": s.get("liftIso"), "owner": L["lift"], "exposure": s["frame"]["exposure"], "headroom": s["frame"]["headroom"],
                     "verdict": verdict(s["lift"], s.get("iso"))})
    return rows

def score(R):
    y = np.array([r["owner"] for r in R]); x = np.array([r["lift"] for r in R])
    tp = int(((x >= LIFT_FROM) & (y >= 0.5)).sum()); fp = int(((x >= LIFT_FROM) & (y < 0.5)).sum()); fn = int(((x < LIFT_FROM) & (y >= 0.5)).sum())
    vs = {}
    for r in R: vs[str(r["verdict"])] = vs.get(str(r["verdict"]), 0) + 1
    return {"n": len(R), "mae": round(float(np.abs(x - y).mean()), 3), "maeConstant": round(float(np.abs(y - np.median(y)).mean()), 3),
            "corr": round(float(np.corrcoef(x, y)[0, 1]), 3),
            "wantsLift": {"precision": round(tp / max(1, tp + fp), 2), "recall": round(tp / max(1, tp + fn), 2), "ownerLifted": tp + fn, "flagged": tp + fp},
            "verdicts": vs}

def sheet(d, rows, name, title):
    if not rows: return
    cell, pad, cap = 256, 8, 34
    cols = 4
    H = 40 + ((len(rows) + cols - 1) // cols) * (cell * 2 // 3 + cap + pad)
    W = cols * (2 * cell + 3 * pad)
    im = Image.new("RGB", (W, H), (24, 24, 24)); dr = ImageDraw.Draw(im)
    try: font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 14)
    except OSError: font = ImageFont.load_default()
    dr.text((pad, 10), title, fill=(230, 230, 230), font=font)
    for i, r in enumerate(rows):
        x0 = (i % cols) * (2 * cell + 3 * pad) + pad; y0 = 40 + (i // cols) * (cell * 2 // 3 + cap + pad)
        for j, sub in enumerate(("img", "ref")):
            p = os.path.join(d, sub, r["id"] + ".jpg")
            if os.path.exists(p):
                t = Image.open(p).convert("RGB"); t.thumbnail((cell, cell * 2 // 3)); im.paste(t, (x0 + j * (cell + pad), y0))
        iso = f"ISO {int(r['iso'])}" if r["iso"] else "ISO ?"
        at = f" -> ISO {int(r['liftIso'])}" if r["liftIso"] and r["lift"] > 0 else ""
        dr.text((x0, y0 + cell * 2 // 3 + 2), f"lift {r['lift']:+.1f} · {r['verdict'] or 'can’t tell'} · {iso}{at}", fill=(240, 240, 200), font=font)
        dr.text((x0, y0 + cell * 2 // 3 + 18), f"{r['id']}  owner {r['owner']:+.1f}  (camera JPEG | owner's edit)", fill=(160, 160, 160), font=font)
    im.save(os.path.join(d, name), quality=85)

def main(d):
    rows = load(d)
    lr = [r for r in rows if r["set"] == "lr"]; me = [r for r in rows if r["set"] == "mehendi"]
    rep = {"fitHalf": score([r for r in lr if r["half"] == 0]), "unseenHalf": score([r for r in lr if r["half"] == 1]),
           "mehendiHeldOut": score(me), "all": score(rows)}
    json.dump(rep, open(os.path.join(d, "report.json"), "w"), indent=1)
    print(json.dumps(rep, indent=1))
    by = lambda v: sorted([r for r in rows if r["verdict"] == v], key=lambda r: -r["lift"])
    sheet(d, by("lift")[:24], "sheet-lift.jpg", "exposure: lift (clean) — largest lifts first")
    sheet(d, by("tooDark")[:24], "sheet-tooDark.jpg", "exposure: tooDark — the lift would look like ISO > 6400")
    sheet(d, sorted([r for r in rows if r["lift"] >= LIFT_FROM and r["owner"] < 0.2], key=lambda r: r["owner"])[:16],
          "sheet-false-alarms.jpg", "flagged for a lift the owner didn't make (owner < +0.2)")
    sheet(d, sorted([r for r in rows if r["lift"] < LIFT_FROM and r["owner"] >= 1.0], key=lambda r: -r["owner"])[:16],
          "sheet-missed.jpg", "owner lifted ≥ 1 stop, not flagged")

if __name__ == "__main__":
    main(sys.argv[1])
