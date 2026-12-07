"""Score age bands against labels. python3 score.py <dir> <ages.json> → accuracy (4 bands and child/adult/senior), confusion,
on all labelled faces and on the 60 stratified (every middle/older/child face + young spread evenly to 60)."""
import json, sys, os
d = sys.argv[1]; A = json.load(open(os.path.join(d, sys.argv[2])))
faces = json.load(open(os.path.join(d, 'faces.json')))['faces']; L = json.load(open(os.path.join(d, 'labels.json')))
truth = {}
for k in range(1, len(faces) + 1):
    truth[k] = 'older' if k in L['older'] else 'middle' if k in L['middle'] else 'child' if k in L['child'] else 'young'
by = {a['crop']: a for a in A['ages']}
pred = {k: by.get(f['crop'], {}).get('band') for k, f in enumerate(faces, 1)}
age = {k: by.get(f['crop'], {}).get('age') for k, f in enumerate(faces, 1)}
other = [k for k in truth if truth[k] != 'young']; young = [k for k in truth if truth[k] == 'young']
n = 60 - len(other); s60 = sorted(other + [young[round(i * (len(young) - 1) / (n - 1))] for i in range(n)])
B = ['child', 'young', 'middle', 'older']; C3 = {'child': 'child', 'young': 'adult', 'middle': 'adult', 'older': 'senior'}
def rep(name, ks):
    ok = sum(pred[k] == truth[k] for k in ks); ok3 = sum(pred[k] and C3[pred[k]] == C3[truth[k]] for k in ks)
    print(f'{name}: n={len(ks)} 4-band {ok}/{len(ks)} = {ok/len(ks):.0%} · child/adult/senior {ok3}/{len(ks)} = {ok3/len(ks):.0%}')
    print('  truth\\pred ' + ' '.join(f'{b:>6}' for b in B + ['none']))
    for t in B:
        row = [sum(1 for k in ks if truth[k] == t and pred[k] == p) for p in B + [None]]
        if sum(row): print(f'  {t:>10} ' + ' '.join(f'{x:>6}' for x in row))
    for t in B:
        ag = sorted(age[k] for k in ks if truth[k] == t and age[k] is not None)
        if ag: print(f'  {t} ages: median {ag[len(ag)//2]} range {ag[0]}–{ag[-1]}')
print(f"{A['model']} batch {A['batch']} lanes {A['lanes']}: {A['faces']} faces in {A['seconds']:.0f} s = {A['per100']:.1f} s / 100 faces")
rep('all 188', list(truth)); rep('labelled 60 (stratified)', s60)
json.dump(s60, open(os.path.join(d, 'label-60.json'), 'w'))
