"""Pixels for the grade ask eval (uday.mjs): Uday's Saratoga edit as the sliders worker's `reach` reads it
(Tools/videoeval/sliders/run.py uday_frames: the same frames.npz, cuts, masks, eval frames = every other valid frame of a shot).
Writes a float32 file of (shot, og display rgb, his grade display rgb) rows to ~/LuminaEvidence (his footage stays private:
measured, never copied; this is a sample of pixel values, kept with the evidence, never in the repo).

  ~/LuminaEvidence/venv-parity/bin/python Tools/videoeval/grade/uday_px.py [--per 3000]
"""
import os, sys, datetime
import numpy as np

UDAY = "/Volumes/T7/Lumina/uday/saratoga/work"
OUT = os.path.expanduser("~/LuminaEvidence/videoeval/grade-ask/" + datetime.date.today().isoformat())


def disp(x):
    """Code as recorded → what a browser shows for narrow-range video (as `his` in run.py)."""
    return np.clip((x * 1023 - 64) / 876, 0, 1)


def main():
    per = int(sys.argv[sys.argv.index("--per") + 1]) if "--per" in sys.argv else 3000
    z = np.load(os.path.join(UDAY, "fit", "frames.npz"))
    og, gr = z["og"], z["gr"]
    n = min(len(og), len(gr)); og, gr = og[:n], gr[:n]
    cuts = [float(x) for x in open(os.path.join(UDAY, "cuts.txt")).read().split()]
    t = np.arange(n) * 3 / 24.0
    shot = np.searchsorted(cuts, t, side="right")
    valid = np.array([min(abs(x - c) for c in cuts) >= 3 / 24 for x in t])
    H, W = og.shape[1:3]
    mask = np.ones((n, H, W), bool)
    mask[shot == 0, int(.30 * H):int(.80 * H), :] = False
    bh, bw = int(.12 * H), int(.12 * W)
    mask[:, :bh], mask[:, -bh:], mask[:, :, :bw], mask[:, :, -bw:] = False, False, False, False
    rows = []
    for k in sorted(set(shot[valid])):
        rng = np.random.default_rng(int(k))
        test = np.where((shot == k) & valid)[0]
        for i in test[::2]:
            m = np.where(mask[i].reshape(-1))[0]
            idx = np.sort(rng.choice(m, min(per, len(m)), replace=False))
            a = disp(og[i].reshape(-1, 3)[idx].astype(np.float64)); b = disp(gr[i].reshape(-1, 3)[idx].astype(np.float64))
            rows.append(np.concatenate([np.full((len(idx), 1), k), np.full((len(idx), 1), i), a, b], 1))
    R = np.concatenate(rows).astype(np.float32)
    os.makedirs(OUT, exist_ok=True)
    R.tofile(os.path.join(OUT, "uday-px.f32"))
    print(f"{len(R)} px, {len(set(R[:, 0]))} shots, {len(set(R[:, 1]))} frames → {OUT}/uday-px.f32")


main()
