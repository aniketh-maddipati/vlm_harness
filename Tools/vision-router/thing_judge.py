#!/usr/bin/env python3
# Per-thing vs per-frame judges on the owner's 150 quality labels (signals/2026-11-30-labels): does judging a thing inside the
# vision model's box beat the frame, or tier 1's subject mask? (2026-12-02: no. soft F1 box 0.38 / frame 0.42 / mask 0.52;
# focus behind box 0.39 / mask 0.77; blown box 0.43 / frame 0.56. The 4B's subject box and the mask agree at IoU ≥ 0.5 on
# half the photos. So the box judges only the thing the line names; the frame's and the subject's verdicts stay.)
#   ~/LuminaEvidence/venv-siglip/bin/python Tools/vision-router/thing_judge.py      # report → ~/LuminaEvidence/vision-router/thing-judge/
#   frame   : the frame's own numbers (sharp, high)
#   tier1   : the thing the label was given for (the signals' subject mask, else the frame), what score.py measured
#   box     : inside the 4B's subject box (tier3-4b-labels.jsonl, 0-1000): sharp = crispest signals grid cell whose centre is in the box
#             (plumbing's inBox), lead = log2(crispest inside / crispest outside), blown = share of the box's pixels at white (the 1536 px image)
# Each flaw: best-F1 cut on the same labels (as score.py), plus the fixed cut the page uses today. Actions: right = the flaw said and labelled,
# unsafe = said and not labelled, declined = no number to judge by.
import json, math, os, sys, random
import numpy as np
from PIL import Image
EV = os.path.expanduser('~/LuminaEvidence'); LB = EV + '/signals/2026-11-30-labels'
L = json.load(open(LB + '/labels.json')); S = {r['id']: r for r in json.load(open(LB + '/sample.json'))}
sig = {}
for run, f in [('november', 'signals.jsonl'), ('mehendi', 'signals.jsonl'), ('card-bund', 'out.jsonl')]:
    for l in open(EV + '/signals/2026-11-30-%s/%s' % (run, f)): r = json.loads(l); sig[run + '/' + r['file']] = r
B = {r['file']: r for r in map(json.loads, open(EV + '/vision-router/tier3-4b-labels.jsonl'))}
key = lambda i: i.replace('/', '-').replace('.ARW', '.jpg')
def frac(b): return [b[0] / 1000, b[1] / 1000, (b[2] - b[0]) / 1000, (b[3] - b[1]) / 1000] if b and b != [0, 0, 0, 0] and b[2] > b[0] and b[3] > b[1] else None
def in_box(g, b):
    C, R, V = g['columns'], g['rows'], g['sharp']; mid = any_ = out = None
    for i, v in enumerate(V):
        if v is None: continue
        c, rw = i % C, i // C; x0, y0, x1, y1 = c / C, rw / R, (c + 1) / C, (rw + 1) / R
        touch = not (x1 <= b[0] or x0 >= b[0] + b[2] or y1 <= b[1] or y0 >= b[1] + b[3])
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; inside = b[0] <= cx <= b[0] + b[2] and b[1] <= cy <= b[1] + b[3]
        if inside: mid = v if mid is None else max(mid, v)
        elif not touch: out = v if out is None else max(out, v)
        if touch: any_ = v if any_ is None else max(any_, v)
    s = mid if mid is not None else any_
    lead = math.log2(s / out) if s and out else None
    return s, lead
blown_cache = {}
def blown_in(i, b):
    f = LB + '/img/' + key(i)
    if not os.path.exists(f): return None
    a = np.asarray(Image.open(f).convert('RGB')); H, W = a.shape[:2]
    x0, y0, x1, y1 = int(b[0] * W), int(b[1] * H), int((b[0] + b[2]) * W), int((b[1] + b[3]) * H)
    c = a[y0:y1, x0:x1]
    if c.size == 0: return None
    return float((c.min(axis=2) >= 250).mean())
rows = []
for i, l in L.items():
    r = sig.get(i); b4 = B.get(key(i))
    if not r: continue
    t = next((t for t in r['things'] if t['id'] == S[i]['thing']), None)
    box = frac(b4['box']) if b4 else None
    bs, bl = in_box(r['grid'], box) if box else (None, None)
    rows.append(dict(id=i, l=l, frame=dict(sharp=r['frame'].get('sharp'), lead=None, high=r['frame']['high']),
                     tier1=dict(sharp=(t or r['frame']).get('sharp'), lead=t.get('lead') if t else None, high=r['frame']['high']),
                     box=dict(sharp=bs, lead=bl, high=blown_in(i, box) if box else None), hasbox=box is not None))
print('labels %d, with a 4B box %d' % (len(rows), sum(r['hasbox'] for r in rows)))
def pr(pairs, cut, below):
    tp = fp = fn = 0
    for v, y in pairs:
        h = (v < cut) if below else (v >= cut); tp += h and y; fp += h and not y; fn += y and not h
    p = tp / (tp + fp) if tp + fp else 0; rc = tp / (tp + fn) if tp + fn else 0
    return p, rc, (2 * p * rc / (p + rc) if p + rc else 0), tp, fp
def best(pairs, below):
    cuts = sorted({v for v, _ in pairs}); cuts = [(a + b) / 2 for a, b in zip(cuts, cuts[1:])]
    return max(cuts, key=lambda c: pr(pairs, c, below)[2]) if cuts else None
def report(name, kkey, below, positive, usable, fixed):
    print('\n%s (%s %s cut)' % (name, kkey, '<' if below else '>='))
    for m in ('frame', 'tier1', 'box'):
        pairs, declined = [], 0
        for r in rows:
            if not usable(r['l']): continue
            v = r[m][kkey]
            if v is None: declined += 1; continue
            pairs.append((v, positive(r['l'])))
        pos = sum(y for _, y in pairs)
        if pos < 5: print('  %-6s too few' % m); continue
        c = best(pairs, below); p, rc, f1, tp, fp = pr(pairs, c, below); p2, rc2, f12, tp2, fp2 = pr(pairs, fixed, below)
        print('  %-6s n %3d flawed %2d declined %2d | best cut %+.2f  P %.2f R %.2f F1 %.2f (right %d unsafe %d) | page cut %+.2f  P %.2f R %.2f F1 %.2f (right %d unsafe %d)'
              % (m, len(pairs), pos, declined, c, p, rc, f1, tp, fp, fixed, p2, rc2, f12, tp2, fp2))
ok = lambda l: not l.get('wrong')
report('soft', 'sharp', True, lambda l: l['sharp'] == 'soft', lambda l: ok(l) and l.get('sharp') not in (None, "can't tell"), 0.50)
report('soft or a little soft', 'sharp', True, lambda l: l['sharp'] != 'sharp', lambda l: ok(l) and l.get('sharp') not in (None, "can't tell"), 0.50)
report('focus behind', 'lead', True, lambda l: l['focus'] == 'behind it', lambda l: ok(l) and l.get('focus') not in (None, 'no one subject'), -0.7)
report('blown, hurts', 'high', False, lambda l: l['blown'] == 'blown, hurts', lambda l: l.get('blown') not in (None, "can't tell"), 0.30)
json.dump(rows, open(EV + '/vision-router/thing-judge/rows.json', 'w'))
