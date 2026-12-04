#!/usr/bin/env python3
"""Score a beat finder's results against songs.py's grid.

    score.py MANIFEST RESULTS [--json OUT]

beat F: beats within ±70 ms (the usual tolerance), each truth beat matched once. any lvl: the best F against the
grid at twice or half the tempo (either phase) too: a grid a cut can still use. beat err: median |error| of the
matched beats (ms). tempo: within 4 % of the truth; ×2 / ×½ counted apart (octave). down F: downbeats within ±70 ms.
down ≤1f: share of true downbeats with a found downbeat within one frame (41.7 ms): a cut placed on it lands on
the bar line. phrase ≤1f: the same for section starts (only the bar lines the finder calls phrase starts count).
"""
import argparse, json
import numpy as np

TOL, FRAME = 0.07, 1001 / 24000


def match(truth, est, tol):
    truth, est = np.asarray(truth), np.asarray(est)
    if len(truth) == 0 or len(est) == 0:
        return 0, []
    used, hits, errs = set(), 0, []
    for t in truth:
        j = int(np.argmin(np.abs(est - t)))
        if abs(est[j] - t) <= tol and j not in used:
            used.add(j); hits += 1; errs.append(est[j] - t)
    return hits, errs


def fmeasure(truth, est, tol):
    h, errs = match(truth, est, tol)
    p = h / len(est) if len(est) else 0
    r = h / len(truth) if len(truth) else 0
    return (2 * p * r / (p + r) if p + r else 0), errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('manifest'); ap.add_argument('results'); ap.add_argument('--json')
    a = ap.parse_args()
    man = {r['id']: r for r in map(json.loads, open(a.manifest))}
    res = {r['id']: r for r in map(json.loads, open(a.results))}
    rows = []
    for pid, m in man.items():
        r = res.get(pid) or {}
        if r.get('ok') is False or 'beats' not in r:  # refused or missing: a miss
            r = dict(r, bpm=0, beats=[], downbeats=[], phrases=[])
        f, errs = fmeasure(m['beats'], r['beats'], TOL)
        tb = np.asarray(m['beats'])
        levels = [tb, np.sort(np.concatenate([tb, (tb[:-1] + tb[1:]) / 2])), tb[0::2], tb[1::2]]
        fany = max(fmeasure(v, r['beats'], TOL)[0] for v in levels)
        ratio = (r['bpm'] or 1e-9) / m['bpm']
        tempo = 'ok' if abs(ratio - 1) <= 0.04 else 'x2' if abs(ratio - 2) <= 0.08 else 'x½' if abs(ratio - 0.5) <= 0.02 else \
            'x⅔' if abs(ratio - 2 / 3) <= 0.03 else 'x1.5' if abs(ratio - 1.5) <= 0.06 else 'wrong'
        df, derrs = fmeasure(m['downbeats'], r.get('downbeats', []), TOL)
        dh, _ = match(m['downbeats'], r.get('downbeats', []), FRAME)
        ph = r.get('phrases')
        pf = match(m['phrases'], ph, FRAME)[0] / len(m['phrases']) if ph is not None and m['phrases'] else None
        rows.append(dict(id=pid, kind=m['kind'], style=m['style'], bpm=m['bpm'], est=r['bpm'], tempo=tempo, beatF=f, beatAny=fany,
                         beatErr=float(np.median(np.abs(errs)) * 1000) if errs else None, downF=df,
                         down1f=dh / len(m['downbeats']) if m['downbeats'] else None, phrase1f=pf, ms=r.get('ms', 0)))
    out = {}
    print(f"{'set':<10}{'n':>4}{'tempo ok':>9}{'octave':>7}{'beat F':>8}{'any lvl':>8}{'err ms':>8}{'down F':>8}{'down≤1f':>9}{'phr≤1f':>8}{'run ms':>8}")
    for st in ['click', 'band', 'nodrums', 'sparse', 'all']:
        R = [x for x in rows if st == 'all' or x['style'].split('+')[0] in ((st,) if st != 'click' else ('swing', 'straight'))]
        if not R:
            continue
        mean = lambda k: float(np.mean([x[k] for x in R if x[k] is not None])) if any(x[k] is not None for x in R) else float('nan')
        line = dict(n=len(R), tempo=np.mean([x['tempo'] == 'ok' for x in R]), octave=np.mean([x['tempo'] in ('x2', 'x½') for x in R]),
                    beatF=mean('beatF'), beatAny=mean('beatAny'), beatErr=float(np.median([x['beatErr'] for x in R if x['beatErr'] is not None] or [np.nan])),
                    downF=mean('downF'), down1f=mean('down1f'), phrase1f=mean('phrase1f'), run=float(np.median([x['ms'] for x in R])))
        print(f"{st:<10}{line['n']:>4}{line['tempo']:>9.0%}{line['octave']:>7.0%}{line['beatF']:>8.2f}{line['beatAny']:>8.2f}{line['beatErr']:>8.1f}"
              f"{line['downF']:>8.2f}{line['down1f']:>9.0%}{line['phrase1f']:>8.0%}{line['run']:>8.0f}")
        out[st] = {k: float(v) for k, v in line.items()}
    if a.json:
        json.dump(dict(summary=out, rows=rows), open(a.json, 'w'), indent=1)


if __name__ == '__main__':
    main()
