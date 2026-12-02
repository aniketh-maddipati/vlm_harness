"""lifteval noise cut: where `cleanIso` should sit, from the owner's clean / ok / noisy answers on lifted frames.

    python3 -I Tools/lifteval/noise_cut.py <noise dir> <labels.json>
pick.json there holds each frame's liftIso (ISO × 2^lift). "noisy" is the positive class; every cut between two
answered frames is tried, and precision / recall of "liftIso over the cut" against "noisy" printed, best F1 first.
"""
import json, os, sys

def main(d, labels):
    pick = {p["id"]: p for p in json.load(open(os.path.join(d, "pick.json")))}
    lab = json.load(open(labels))
    rows = sorted((pick[k]["liftIso"], v) for k, v in lab.items() if k in pick)
    print(len(rows), "answered:", {v: sum(1 for _, x in rows if x == v) for v in ("clean", "ok", "noisy")})
    for iso, v in rows: print(f"  {iso:8.0f}  {v}")
    out = []
    for cut in sorted({iso for iso, _ in rows}):
        tp = sum(1 for iso, v in rows if iso > cut and v == "noisy"); fp = sum(1 for iso, v in rows if iso > cut and v != "noisy")
        fn = sum(1 for iso, v in rows if iso <= cut and v == "noisy")
        p = tp / max(1, tp + fp); r = tp / max(1, tp + fn); f1 = 2 * p * r / max(1e-9, p + r)
        out.append((f1, cut, p, r))
    for f1, cut, p, r in sorted(out, reverse=True)[:5]:
        print(f"cleanIso {cut:.0f}: precision {p:.2f} recall {r:.2f} F1 {f1:.2f}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
