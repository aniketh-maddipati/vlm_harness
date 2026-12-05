"""Who is who on a labelled shoot (Tools/peopleage/REPORT.md "Who is who"): Vision feature prints of the face crops,
one photo of a person against the rest (AUC), and the rule PeopleMatch ships: grow through the shoot at a chain
distance, maybe within a near distance of a found face. Numbers only.

  swiftc -O Tools/peopleage/who_prints.swift -o /tmp/who_prints
  /tmp/who_prints ~/LuminaEvidence/people-age/mehendi 1.0 > d18.json   # crops as cut (1.8 x the face)
  python3 Tools/peopleage/who_score.py d18.json ~/LuminaEvidence/people-age/mehendi/who-labels.json

who-labels.json: {"bride": [face numbers], "<name>": [...], "other": [...]}, faces numbered from 1 in faces.json order.
"""
import json, sys

D = json.load(open(sys.argv[1])); L = json.load(open(sys.argv[2]))
d = lambda i, j: D[i - 1][j - 1]
N = len(D); allf = [i for i in range(1, N + 1) if D[i - 1][0] >= 0]
bride = set(L['bride']); named = {k: set(v) for k, v in L.items() if k not in ('bride', 'other', 'note')}
others = set(L['other']).union(*named.values())

def auc(pos, neg): return sum((p < n) + 0.5 * (p == n) for p in pos for n in neg) / (len(pos) * len(neg))

def grow(seed, t):
    S = set(seed); ch = True
    while ch:
        ch = False
        for i in allf:
            if i not in S and min(d(r, i) for r in S) < t: S.add(i); ch = True
    return S

print(f'{N} faces, bride {len(bride)}, others {len(others)}')
print('one reference against the rest (bride)')
for refs in ([5], [86], [143], [5, 86, 143]):
    pos = [min(d(r, i) for r in refs) for i in bride if i not in refs]; neg = [min(d(r, i) for r in refs) for i in others]
    print(f'  refs {refs}: AUC {auc(pos, neg):.3f}')
print('grown through the shoot (bride)')
for t in (0.35, 0.40, 0.45):
    for seed in ([5], [86], [143], [61]):
        S = grow(seed, t)
        print(f'  chain {t} seed {seed}: bride {len(S & bride) - len(set(seed) & bride)}/{len(bride) - 1}, others {len(S & others)}')
print('grown from other people (wrong = the bride or someone else)')
for name, T in named.items():
    seed = min(T)
    for t in (0.40, 0.45):
        S = grow([seed], t)
        print(f'  {name} chain {t}: {len((S & T) - {seed})}/{len(T) - 1}, bride {len(S & bride)}, other {len(S - T - bride)}')
print('maybe: within near of a sure face (chain 0.40 from face 5)')
S = grow([5], 0.40)
for m in (0.45, 0.50, 0.55):
    Mb = {i for i in allf if i not in S and min(d(s, i) for s in S) < m}
    print(f'  near {m}: sure {len(S & bride)} wrong {len(S & others)} | maybe bride {len(Mb & bride)} others {len(Mb & others)} | missed {len(bride - S - Mb)}')
