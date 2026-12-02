#!/usr/bin/env python3
# A model's quality words vs the owner's 150 labels (same flaws and positives as signals/…-labels/score.py).
#   quality.py <labels.json> <index.jsonl> [name]
# A model's "can't tell" is counted and left out, never matched.
import json, sys
L = json.load(open(sys.argv[1])); idx = {r['file']: r for r in map(json.loads, open(sys.argv[2])) if 'error' not in r}
name = sys.argv[3] if len(sys.argv) > 3 else sys.argv[2]
def key(i): return i.replace('/', '-').replace('.ARW', '.jpg')
def score(flaw, field, said, usable, positive):
    tp = fp = fn = tn = ct = 0
    for i, l in L.items():
        r = idx.get(key(i))
        if r is None or field not in r or not usable(l): continue
        if r[field] == "can't tell": ct += 1; continue
        y = positive(l); h = said(r[field])
        tp += h and y; fp += h and not y; fn += y and not h; tn += (not h) and (not y)
    p = tp / (tp + fp) if tp + fp else 0; rc = tp / (tp + fn) if tp + fn else 0; f1 = 2 * p * rc / (p + rc) if p + rc else 0
    print('  %-24s n %3d flawed %2d  said %3d  precision %.2f  recall %.2f  F1 %.2f  can\'t tell %d' % (flaw, tp + fp + fn + tn, tp + fn, tp + fp, p, rc, f1, ct))
print(name, '(%d of %d labelled photos indexed)' % (sum(key(i) in idx for i in L), len(L)))
score('soft', 'sharp', lambda v: v == 'soft', lambda l: l.get('sharp') not in (None, "can't tell"), lambda l: l['sharp'] == 'soft')
score('soft or a little soft', 'sharp', lambda v: v != 'sharp', lambda l: l.get('sharp') not in (None, "can't tell"), lambda l: l['sharp'] != 'sharp')
score('focus behind', 'focus', lambda v: v == 'behind the subject', lambda l: l.get('focus') not in (None, 'no one subject'), lambda l: l['focus'] == 'behind it')
score('blown, hurts', 'blown', lambda v: v == 'blown, hurts', lambda l: l.get('blown') not in (None, "can't tell"), lambda l: l['blown'] == 'blown, hurts')
score('blown (any)', 'blown', lambda v: v.startswith('blown'), lambda l: l.get('blown') not in (None, "can't tell"), lambda l: l['blown'].startswith('blown'))
