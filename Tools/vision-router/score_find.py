#!/usr/bin/env python3
# Find-by-meaning: each tier's hits vs the hand-checked truth. Truth is pooled: every photo any tier (or the
# auto expansion) returned was looked at by hand; recall is against that pool's true photos (TREC-style).
#   score_find.py <hits.json> <truth.json>
import json, sys
H = json.load(open(sys.argv[1])); T = json.load(open(sys.argv[2]))
tiers = [t for t in H]
print('%-28s %5s ' % ('ask', 'true') + ' '.join('%-16s' % t for t in tiers))
tot = {t: [0, 0, 0] for t in tiers}
for q, truth in T.items():
    truth = set(truth); row = '%-28s %5d ' % (q, len(truth))
    for t in tiers:
        h = set(H[t].get(q, [])); tp = len(h & truth); tot[t][0] += tp; tot[t][1] += len(h); tot[t][2] += len(truth)
        p = tp / len(h) if h else float('nan'); r = tp / len(truth) if truth else float('nan')
        row += '%-16s ' % ('P%.2f R%.2f' % (p, r) if h else 'P --  R0.00')
    print(row)
print('%-28s %5s ' % ('all asks (micro)', '') + ' '.join('%-16s' % ('P%.2f R%.2f' % (v[0] / max(v[1], 1), v[0] / max(v[2], 1))) for v in tot.values()))
