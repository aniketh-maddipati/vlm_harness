# SigLIP 2 cut-off rules and combinations with the 4B's index (hits-lex t3-4b), micro P / R over the 14 finds (+ clock tower).
#   python3 siglip_combo.py <scores.json> <hits-lex.json> <truth.json>
import json, sys
S = json.load(open(sys.argv[1])); H = json.load(open(sys.argv[2]))['t3-4b']; T = json.load(open(sys.argv[3])); F = S['files']
asks = [q for q in S['scores'] if T.get(q) and q != 'person on the left']
def sig(q, rule):
    sc = S['scores'][q]; m = max(sc)
    return {F[i] for i, v in enumerate(sc) if rule(v, m)}
rules = {'p≥0.03': lambda v, m: v >= 0.03, 'p≥0.01': lambda v, m: v >= 0.01,
         'p≥0.003 & ≥0.1·max': lambda v, m: v >= 0.003 and v >= 0.1 * m, 'p≥0.003 & ≥0.25·max': lambda v, m: v >= 0.003 and v >= 0.25 * m}
def micro(fn):
    tp = got = want = 0; per = {}
    for q in asks:
        g, w = fn(q), set(T[q]); tp += len(g & w); got += len(g); want += len(w); per[q] = (len(g & w), len(g), len(w))
    return tp / max(1, got), tp / max(1, want), per
out = {'4B tags': lambda q: set(H.get(q, []))}
for k, r in rules.items():
    out['SigLIP ' + k] = (lambda r: lambda q: sig(q, r))(r)
    out['4B ∪ SigLIP ' + k] = (lambda r: lambda q: set(H.get(q, [])) | sig(q, r))(r)
    out['4B ∩ SigLIP ' + k] = (lambda r: lambda q: set(H.get(q, [])) & sig(q, r))(r)
for k, fn in out.items():
    p, r, per = micro(fn); print(f'{k:34} P {p:.2f} R {r:.2f}  F1 {2*p*r/max(1e-9,p+r):.2f}')
