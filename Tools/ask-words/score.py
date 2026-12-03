#!/usr/bin/env python3
"""Scores SetsAskWords' answers (measure.sh) against misses.json: precision and recall of the fixes, per way found
(known / lemma / spell / near), and the near threshold swept. A fix is right when it is one of the word's `accept`; any fix
for a word with accept [] is wrong. Precision = right fixes / fixes given; recall = right fixes / words that have a right fix.
  python3 score.py misses.json answers.jsonl [--limit 0.9]"""
import json, sys
gold = json.load(open(sys.argv[1]))['items']
rows, timing = [], None
for line in open(sys.argv[2]):
    d = json.loads(line)
    if 'word' in d: rows.append(d)
    else: timing = d
limit = float(sys.argv[sys.argv.index('--limit') + 1]) if '--limit' in sys.argv else None
pos = sum(1 for w in gold if gold[w])

def fix_at(r, lim):
    """The fix with the near threshold at lim (lemma / spell unchanged)."""
    if r['how'] in ('known', 'lemma', 'spell'): return r['fix'], r['how']
    n = r['near'][0] if r['near'] else None   # the hint: the nearest grammar word
    return (n[0], 'near') if n and n[1] <= lim else (None, None)

def score(lim, show=False):
    by = {}
    right = given = 0
    for r in rows:
        f, how = fix_at(r, lim)
        if f is None: continue
        ok = f in gold[r['word']]
        given += 1; right += ok
        b = by.setdefault(how, [0, 0]); b[0] += ok; b[1] += 1
        if show: print('  %-12s → %-14s %-6s %s' % (r['word'], f, how, 'ok' if ok else 'WRONG (want %s)' % (gold[r['word']] or 'none')))
    return right, given, by

print('words %d (with a right fix %d, without %d)' % (len(rows), pos, len(rows) - pos))
if timing: print('latency: first call %.1f ms (embedding load), then per word p50 %.2f / p95 %.2f / max %.2f ms' % (timing['first_ms'], timing['p50_ms'], timing['p95_ms'], timing['max_ms']))
print('near distance of the best word, right vs wrong (no lemma/spell fix):')
for r in sorted(rows, key=lambda r: r['near'][0][1] if r['near'] else 9):
    if r['how'] in ('known', 'lemma', 'spell'): continue
    n = r['near'][0] if r['near'] else None
    hit = n and n[0] in gold[r['word']]
    any5 = [x[0] for x in r['near'] if x[0] in gold[r['word']]]
    print('  %-12s %-14s %s %s%s' % (r['word'], n[0] if n else '—', ('%.3f' % n[1]) if n else ' —  ', 'RIGHT' if hit else ('none-wanted' if not gold[r['word']] else 'wrong'), (' (in top 5: %s)' % ','.join(any5)) if any5 and not hit else ''))
print('threshold sweep (lemma + spell fixes, + the near hint taken at ≤ t):')
for t in [0.0, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 2.0]:
    right, given, by = score(t)
    print('  t %.2f: P %.2f (%d/%d)  R %.2f  %s' % (t, right / given if given else 0, right, given, right / pos, ' '.join('%s %d/%d' % (k, v[0], v[1]) for k, v in sorted(by.items()))))
if limit is not None:
    print('fixes at %.2f:' % limit); score(limit, show=True)
