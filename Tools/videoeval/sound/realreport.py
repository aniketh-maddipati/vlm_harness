"""Sound sync on real phone + camera pairs: what SkimSync found, how sure, how long, and whether it agrees with itself.

    python3 -I realreport.py PAIRS RESULTS SONY_INDEX [--json OUT] [--truth TRUTH]

PAIRS: the pair manifest ({id, a: camera clip, b: phone clip, ...}); RESULTS: realsync's output; SONY_INDEX: the
camera clips' starts in UTC (from M01.XML). The phone clip's start is read from its own metadata (ffprobe:
com.apple.quicktime.creationdate, else creation_time). With no answer key, a pair is checked against the others:
`clock error` = the offset the sound gives minus the offset the two clocks give. One camera clock left wrong by a fixed
amount gives the same error on every pair of a day (to a few seconds of drift), so a pair far from its day's median is
a suspect. TRUTH (optional): {id: offset in s} from a clap or the owner's own sync; then error per pair in frames.
Reads metadata only; writes only OUT."""
import argparse, datetime, json, statistics, subprocess, sys
from collections import defaultdict


def lines(p):
    with open(p) as f:
        return [json.loads(l) for l in f if l.strip()]


def phone_start(path):
    try:
        out = subprocess.run(['ffprobe', '-v', 'quiet', '-print_format', 'json', '-show_entries', 'format_tags', path],
                             capture_output=True, text=True, timeout=30).stdout
        tags = {k.lower(): v for k, v in json.loads(out or '{}').get('format', {}).get('tags', {}).items()}
    except Exception:
        return None
    for k in ('com.apple.quicktime.creationdate', 'creation_time'):
        if k in tags:
            try:
                return datetime.datetime.fromisoformat(tags[k].replace('Z', '+00:00')).astimezone(datetime.timezone.utc)
            except ValueError:
                pass
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pairs'); ap.add_argument('results'); ap.add_argument('sony')
    ap.add_argument('--json'); ap.add_argument('--truth'); ap.add_argument('--fps', type=float, default=24000 / 1001)
    a = ap.parse_args()
    pairs = {p['id']: p for p in lines(a.pairs)}
    res = {r['id']: r for r in lines(a.results)}
    sony = {s['path']: s for s in lines(a.sony)}
    truth = json.load(open(a.truth)) if a.truth else {}
    rows = []
    for pid, p in pairs.items():
        r = res.get(pid, {})
        s = sony.get(p['a'])
        cam = datetime.datetime.fromisoformat(s['start']) if s else None
        ph = phone_start(p['b'])
        clock = (ph - cam).total_seconds() if cam and ph else None
        row = dict(id=pid, ok=bool(r.get('ok')), sure=bool(r.get('sure')), offset=r.get('offset'), z=r.get('z'),
                   drift=r.get('drift'), clock=clock, day=s['start'][:10] if s else None, error=r.get('error'),
                   ms=sum(r.get(k, 0) or 0 for k in ('decodeMsA', 'decodeMsB', 'matchMs')), matchMs=r.get('matchMs'))
        if row['sure'] and clock is not None:
            row['clockError'] = row['offset'] - clock
        if pid in truth and row['sure']:
            row['frames'] = abs(row['offset'] - truth[pid]) * a.fps
        rows.append(row)
    by_day = defaultdict(list)
    for r in rows:
        if 'clockError' in r: by_day[r['day']].append(r['clockError'])
    med = {d: statistics.median(v) for d, v in by_day.items()}
    for r in rows:
        if 'clockError' in r:
            r['fromDay'] = r['clockError'] - med[r['day']]
    n = len(rows); sure = [r for r in rows if r['sure']]
    agree = [r for r in sure if 'fromDay' in r and abs(r['fromDay']) <= 2]
    out = dict(pairs=n, decoded=sum(1 for r in rows if not r['error']), sure=len(sure),
               agreeWithDay=len(agree), suspects=[r['id'] for r in sure if 'fromDay' in r and abs(r['fromDay']) > 2],
               clockErrorByDay={d: round(m, 3) for d, m in sorted(med.items())},
               spreadByDay={d: round(statistics.median([abs(x - med[d]) for x in v]), 3) for d, v in sorted(by_day.items()) if len(v) > 1},  # median distance
               zMedianSure=round(statistics.median([r['z'] for r in sure]), 1) if sure else None,
               msMedian=round(statistics.median([r['ms'] for r in rows if r['ms']]), 1) if any(r['ms'] for r in rows) else None,
               matchMsMedian=round(statistics.median([r['matchMs'] for r in rows if r['matchMs']]), 1) if any(r['matchMs'] for r in rows) else None)
    if truth:
        fr = [r['frames'] for r in rows if 'frames' in r]
        out.update(truthPairs=sum(1 for r in rows if r['id'] in truth), withinOneFrame=sum(1 for f in fr if f <= 1),
                   wrong=sum(1 for f in fr if f > 1), refusedWithTruth=sum(1 for r in rows if r['id'] in truth and not r['sure']))
    out['rows'] = rows
    print(f"pairs {n}  decoded {out['decoded']}  sure {len(sure)}  agree with their day (±2 s) {len(agree)}  suspects {len(out['suspects'])}")
    print(f"camera clock error by day (s): {out['clockErrorByDay']}  spread {out['spreadByDay']}")
    print(f"z median (sure) {out['zMedianSure']}  time per pair median {out['msMedian']} ms (match {out['matchMsMedian']} ms)")
    if truth:
        print(f"answer key: {out['truthPairs']} pairs, within 1 frame {out['withinOneFrame']}, wrong {out['wrong']}, refused {out['refusedWithTruth']}")
    if a.json:
        json.dump(out, open(a.json, 'w'), indent=1)


if __name__ == '__main__':
    sys.exit(main())
