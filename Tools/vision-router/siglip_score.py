# SigLIP 2 finds vs the hand-checked truth: precision / recall at the top N, and at a probability threshold.
#   python3 siglip_score.py <scores.json> <truth.json> [threshold …]
import json, sys
S = json.load(open(sys.argv[1])); T = json.load(open(sys.argv[2])); ths = [float(x) for x in sys.argv[3:]] or [0.01, 0.03, 0.1]
files = S['files']
def pr(got, want):
    tp = len(got & want); return (tp / len(got) if got else 1.0), (tp / len(want) if want else 1.0)
rows, tot = [], {f'top10': [0, 0, 0], f'top{0}': [0, 0, 0], **{f'p≥{t}': [0, 0, 0] for t in ths}}
print(f"{'ask':28} {'n':>4}  {'P@10':>5} {'R@10':>5}  {'P@n':>5}  " + '  '.join(f'P/R p≥{t}' for t in ths))
for q, sc in S['scores'].items():
    want = set(T.get(q, []))
    if not want: continue
    order = sorted(range(len(files)), key=lambda i: -sc[i])
    top = lambda k: {files[i] for i in order[:k]}
    p10, r10 = pr(top(10), want); pn, _ = pr(top(len(want)), want)
    cells = []
    for t in ths:
        got = {files[i] for i in range(len(files)) if sc[i] >= t}; p, r = pr(got, want)
        k = tot[f'p≥{t}']; k[0] += len(got & want); k[1] += len(got); k[2] += len(want)
        cells.append(f'{p:.2f}/{r:.2f} ({len(got)})')
    tot['top10'][0] += len(top(10) & want); tot['top10'][1] += 10; tot['top10'][2] += len(want)
    tot['top0'][0] += len(top(len(want)) & want); tot['top0'][1] += len(want); tot['top0'][2] += len(want)
    print(f'{q:28} {len(want):>4}  {p10:5.2f} {r10:5.2f}  {pn:5.2f}  ' + '  '.join(cells))
print('micro', ' '.join(f"{k}: P {v[0]/max(1,v[1]):.2f} R {v[0]/max(1,v[2]):.2f}" for k, v in tot.items()), '· text', S['text_ms'], 'ms/query')
