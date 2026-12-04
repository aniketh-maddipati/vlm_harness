#!/usr/bin/env python3
"""Score sound-sync results against the manifest's truth.

    score.py MANIFEST RESULTS [--frame 0.0417] [--json OUT]

Related pairs: right = sure and within one frame (23.976 fps: 41.7 ms); refused = not sure; wrong = sure and off by
more than a frame. Unrelated pairs: a false match is any sure answer. Within-frame counts refusals as misses.
"""
import argparse, json, sys
import numpy as np


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('manifest'); ap.add_argument('results')
    ap.add_argument('--frame', type=float, default=1001 / 24000)
    ap.add_argument('--json')
    a = ap.parse_args()
    man = {r['id']: r for r in map(json.loads, open(a.manifest))}
    res = {r['id']: r for r in map(json.loads, open(a.results))}
    rows = []
    for pid, m in man.items():
        r = res.get(pid, {'ok': False})
        sure = bool(r.get('ok') and r.get('sure'))
        err = (r['offset'] - m['truth']) if (m['kind'] == 'related' and r.get('ok')) else None
        rows.append(dict(id=pid, kind=m['kind'], tier=m['tier'], sure=sure, err=err, ms=r.get('ms', 0), src=m['src'],
                         ppm=m.get('ppm', 0), overlap=m.get('overlap'), quiet=m.get('quiet')))
    out = {}
    print(f"{'set':<18}{'n':>4}{'≤1 frame':>10}{'refused':>9}{'wrong':>7}{'p50 ms':>8}{'p95 ms':>8}{'run ms':>8}")
    for kind, tier in [('related', t) for t in ['easy', 'phone', 'hard', 'long', 'all']] + [('unrelated', 'all'), ('unrelated', 'long')]:
        R = [x for x in rows if x['kind'] == kind and (tier == 'all' or x['tier'] == tier)]
        if not R:
            continue
        n = len(R)
        if kind == 'related':
            ok = [x for x in R if x['sure'] and abs(x['err']) <= a.frame]
            wrong = [x for x in R if x['sure'] and abs(x['err']) > a.frame]
            refused = [x for x in R if not x['sure']]
            e = np.abs([x['err'] for x in R if x['sure']]) * 1000 if len(R) > len(refused) else np.array([np.nan])
            line = dict(n=n, within=len(ok) / n, refused=len(refused) / n, wrong=len(wrong) / n,
                        p50=float(np.median(e)), p95=float(np.percentile(e, 95)), run=float(np.median([x['ms'] for x in R])))
            print(f"{kind[:3] + ' ' + tier:<18}{n:>4}{line['within']:>10.1%}{line['refused']:>9.1%}{line['wrong']:>7.1%}{line['p50']:>8.1f}{line['p95']:>8.1f}{line['run']:>8.0f}")
        else:
            fm = [x for x in R if x['sure']]
            line = dict(n=n, false=len(fm) / n, run=float(np.median([x['ms'] for x in R])))
            print(f"{'unrel ' + tier:<18}{n:>4}{'':>10}{1 - line['false']:>9.1%}{line['false']:>7.1%}{'':>8}{'':>8}{line['run']:>8.0f}")
        out[f'{kind}-{tier}'] = line
    bad = [x for x in rows if x['kind'] == 'related' and x['sure'] and abs(x['err']) > a.frame] + [x for x in rows if x['kind'] == 'unrelated' and x['sure']]
    for x in bad[:20]:
        print('  wrong:', x['id'], x['tier'], x['src'], 'err', None if x['err'] is None else round(x['err'] * 1000, 1), 'ms')
    if a.json:
        json.dump(dict(summary=out, rows=rows), open(a.json, 'w'), indent=1)


if __name__ == '__main__':
    main()
