#!/usr/bin/env python3
"""The week's asks (~/LuminaEvidence/asks/*.jsonl, from collect-asks.py) → a digest for the learn-from-use round.

  worked   acted (a keep or reject inside the result, or Edit opened), refined (a follow-up built on it), kept (every build's
           record: applied, no ⌘Z within 10 s)
  failed   undone (⌘Z / esc within 10 s), wrong (⇧⌘/, with his note), not applied (the line had no answer)
  retyped  a new ask sharing half the words came right after
  ignored  applied, then nothing done with it (neither worked nor failed)

Writes ~/LuminaEvidence/asks/digest-<date>/digest.md (counts, the top 20 failures in his words, the paths and ms) and
candidates.jsonl: text-only rows {ask, label, outcome, program?, note?, next?} for the planner's next round. Asks in the
held-out 300 and asks that name a file or a path are left out. Nothing is sent anywhere: a training round on Tinker uses these
rows only with the owner's yes.

  python3 Tools/ask-planner/collect-asks.py && python3 Tools/ask-planner/digest.py [--days 7] [--out dir]
"""
import argparse, collections, datetime, glob, json, os, re, statistics

HOME = os.path.expanduser('~')
ASKS = os.environ.get('LUMINA_ASKS_DIR') or os.path.join(HOME, 'LuminaEvidence/asks')
HELD = os.path.join(HOME, 'LuminaEvidence/ask-planner/data.jsonl')
NAMED = re.compile(r'(^|[\s"\'(])[\w.-]+\.(arw|cr2|cr3|nef|raf|dng|rw2|orf|jpe?g|heic|heif|png|tiff?|mov|mp4|m4v|xmp|json)\b|[~/\\][\w .-]+[/\\]|\bDSC_?\d{3,}|\bIMG_?\d{3,}', re.I)
WORKED, FAILED = {'acted', 'refined', 'kept'}, {'undone', 'undo', 'wrong'}


def norm(s):
    return re.sub(r'[^a-z0-9]+', ' ', str(s).lower()).strip()


def load(days):
    since = datetime.date.today() - datetime.timedelta(days=days - 1)
    rows = []
    for f in sorted(glob.glob(os.path.join(ASKS, '????-??-??.jsonl'))):
        try:
            if datetime.date.fromisoformat(os.path.basename(f)[:10]) < since:
                continue
        except ValueError:
            continue
        for line in open(f, encoding='utf-8'):
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if isinstance(r, dict) and isinstance(r.get('q'), str):
                rows.append(r)
    return rows


def fold(rows):
    """One row per ask: a later ⇧⌘/ line (via flag) marks the ask it names wrong, with its note."""
    flags = {r['id']: r for r in rows if r.get('via') == 'flag' and r.get('id')}
    out = []
    for r in rows:
        if r.get('via') in ('flag', 'rephrase'):
            continue
        f = flags.get(r.get('id'))
        if f:
            r = dict(r, outcome='wrong', flag='wrong', label='bad')
            if f.get('note'):
                r['note'] = f['note']
        out.append(r)
    return out, [r for r in rows if r.get('via') == 'rephrase']


def group(r):
    o = r.get('outcome')
    if o in WORKED:
        return 'worked'
    if o in FAILED or not r.get('applied'):
        return 'failed'
    if o == 'retyped':
        return 'retyped'
    return 'ignored'


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--days', type=int, default=7)
    ap.add_argument('--out')
    a = ap.parse_args()
    rows, reph = fold(load(a.days))
    out = a.out or os.path.join(ASKS, 'digest-' + datetime.date.today().isoformat())
    os.makedirs(out, exist_ok=True)
    held = set()
    try:
        for line in open(HELD, encoding='utf-8'):
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if r.get('split') == 'held':
                held.add(norm(r.get('ask', '')))
    except OSError:
        print('digest: no held-out list at ' + HELD + ' (no candidates written without it)')
    G = collections.defaultdict(list)
    for r in rows:
        G[group(r)].append(r)
    fails = collections.Counter()
    say = {}
    for r in G['failed'] + G['retyped']:
        k = norm(r['q'])
        fails[k] += 1
        s = say.setdefault(k, {'q': r['q'], 'outcomes': collections.Counter(), 'notes': [], 'next': []})
        s['outcomes'][r.get('outcome') if r.get('applied') or r.get('outcome') in FAILED else 'no answer'] += 1
        if r.get('note'):
            s['notes'].append(r['note'])
        if r.get('next'):
            s['next'].append(r['next'])
    paths = collections.Counter(p for r in rows for p in (r.get('path') or [r.get('level') or 'none']))
    stage = collections.defaultdict(list)
    for r in rows:
        for k, v in (r.get('stages') or {}).items():
            stage[k].append(v)

    def ms(L):
        if not L:
            return '–'
        L = sorted(L)
        return f'{int(statistics.median(L))} / {L[min(len(L) - 1, int(len(L) * 0.95))]}'

    md = [f'# Asks, the last {a.days} days ({datetime.date.today().isoformat()})', '',
          f'{len(rows)} asks · worked {len(G["worked"])} · failed {len(G["failed"])} · retyped {len(G["retyped"])} · ignored {len(G["ignored"])}', '',
          '## Top 20 failures, in his words', '', '| ask | times | how | what he meant / typed next |', '|---|---|---|---|']
    for k, n in fails.most_common(20):
        s = say[k]
        how = ', '.join(f'{o} {c}' for o, c in s['outcomes'].most_common())
        meant = '; '.join((['“' + x + '”' for x in s['notes'][:2]]) + (['→ ' + x for x in s['next'][:2]]))
        md.append(f"| {s['q'].replace('|', '/')} | {n} | {how} | {meant.replace('|', '/')} |")
    md += ['', '## Paths', '', ', '.join(f'{p} {n}' for p, n in paths.most_common()), '', '## ms per stage (p50 / p95)', '']
    md += [f'- {k}: {ms(v)}' for k, v in sorted(stage.items())]
    for g in ('worked', 'retyped', 'ignored'):
        md += ['', f'## {g.capitalize()} ({len(G[g])})', ''] + [f"- {r['q']}" + (f" → {r.get('next')}" if r.get('next') else '') for r in G[g][:60]]
    open(os.path.join(out, 'digest.md'), 'w', encoding='utf-8').write('\n'.join(md) + '\n')
    cand = []
    if held:
        for r in rows + reph:
            if norm(r['q']) in held or NAMED.search(r['q']):
                continue
            g = group(r) if r.get('via') != 'rephrase' else 'worked'
            label = 'good' if g == 'worked' else 'bad' if g in ('failed', 'retyped') else None
            if not label:
                continue
            c = {'ask': r['q'], 'label': 'rephrase' if r.get('via') == 'rephrase' else label, 'outcome': r.get('outcome')}
            for k in ('program', 'note', 'next'):
                if r.get(k):
                    c[k] = r[k]
            cand.append(c)
        with open(os.path.join(out, 'candidates.jsonl'), 'w', encoding='utf-8') as f:
            for c in cand:
                f.write(json.dumps(c, ensure_ascii=False) + '\n')
    print(f'digest: {len(rows)} asks → {out}/digest.md · {len(cand)} candidate rows (sent nowhere; Tinker only with his yes)')


if __name__ == '__main__':
    main()
