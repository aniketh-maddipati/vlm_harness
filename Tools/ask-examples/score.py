#!/usr/bin/env python3
"""Scores level 2 (SetsAskExamples) on the planner's held rows: for each distance limit, the rows it answers (nearest example at
or under it) go to Tools/askplan/eval.mjs --runner pred as programs, the rest as no answer. Reports program / intent accuracy
over all 300 held rows (how many it catches) and over the rows it answered (its precision), the domain router's accuracy, the
ops-in-top-8 recall (level 3's prompt) and latency.  python3 score.py held.jsonl <askplan dir> <out dir>"""
import glob, json, os, re, subprocess, sys
rows = [json.loads(l) for l in open(sys.argv[1])]
ask, out = sys.argv[2], sys.argv[3]
n = len(rows)
def ev(preds, name):
    f = os.path.join(out, 'preds-%s.jsonl' % name)
    with open(f, 'w') as h:
        for p in preds: h.write(json.dumps(p) + '\n')
    r = subprocess.run(['node', os.path.join(ask, 'eval.mjs'), '--runner', 'pred', '--file', f, '--split', 'held', '--out', out], capture_output=True, text=True)
    import glob, shutil
    for g in glob.glob(os.path.join(out, 'pred-held-*.rows.jsonl')): shutil.move(g, os.path.join(out, 'rows-%s.jsonl' % name))
    m = re.search(r'^all\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)', r.stdout, re.M)
    return (float(m.group(2)), float(m.group(3)), float(m.group(4)), int(m.group(6))) if m else (r.stdout[-400:] + r.stderr[-400:])
ms = sorted(r['ms'] for r in rows)
print('held rows %d · latency per ask p50 %.1f / p95 %.1f ms' % (n, ms[n // 2], ms[int(n * .95)]))
dom = sum(r['domain'] == r['gold_domain'] for r in rows)
print('domain router (find / layout / view / edit / export / decline): %d / %d = %.0f %%' % (dom, n, 100 * dom / n))
cov = [len(set(r['gold_ops']) - {'<cant>', '<ask>'}) and len((set(r['gold_ops']) - {'<cant>', '<ask>'}) & set(r['ops'])) / len(set(r['gold_ops']) - {'<cant>', '<ask>'}) for r in rows]
print('level 3: gold ops found in the 8 ops of the nearest examples: %.0f %% (mean per ask)' % (100 * sum(cov) / n))
G = {}
for g in sorted(glob.glob(os.path.join(os.path.dirname(os.path.dirname(out.rstrip('/'))), 'LuminaEvidence/ask-planner/eval/grammar-held-*.rows.jsonl')) or glob.glob(os.path.expanduser('~/LuminaEvidence/ask-planner/eval/grammar-held-*.rows.jsonl'))):
    G = {j['id']: j for j in map(json.loads, open(g))}
print('grammar alone: program %.1f %%, intent %.1f %% (its own answers: %d)' % (100 * sum(g['program'] for g in G.values()) / n, 100 * sum(g['intent'] for g in G.values()) / n, sum(g['pred'] == 'act' for g in G.values())))
print('limit   answered   program/300  intent/300  stepF1  unsafe   program/answered   cascade (grammar, then examples) program / intent')
for t in [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 9]:
    ans = [r for r in rows if r['d'] <= t and r['program'] is not None]
    res = ev([{'id': r['id'], 'program': r['program']} for r in ans], 't%s' % t)
    if isinstance(res, str): print('eval failed:', res); break
    prog, intent, f1, unsafe = res
    right = round(prog * n / 100)
    E = {j['id']: j for j in map(json.loads, open(os.path.join(out, 'rows-t%s.jsonl' % t)))}
    use = lambda i: G[i] if i in G and G[i]['pred'] == 'act' and G[i]['valid'] else E.get(i, {})
    cp = sum(bool(use(r['id']).get('program')) for r in rows); ci = sum(bool(use(r['id']).get('intent')) for r in rows)
    print('%5.2f   %4d       %5.1f %%     %5.1f %%    %5.1f   %3d      %5.1f %%             %5.1f %% / %5.1f %%' % (t, len(ans), prog, intent, f1, unsafe, 100 * right / len(ans) if ans else 0, 100 * cp / n, 100 * ci / n))
