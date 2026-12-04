#!/usr/bin/env python3
"""More train asks from a large hosted model on Tinker (text only): rewordings of train asks that keep their program.

For each chosen train row (never val, held or spare families) the model sees the ask and its gold program and writes
rewordings a photographer might type (terse, chatty, one with a typo). A second pass asks the same model, per rewording,
whether it asks for the same thing as the source ask (same action and photos, no detail added, dropped or changed:
"sharpest" is not "best"); only a yes is kept. A rewording equal to, or within one word of, any held or spare ask is
dropped, so the held-out set stays unseen. The rows keep the source's family, ctx, turns and program; check_extra.mjs
then runs every one through the data set's checker on the sample world.

    TINKER_API_KEY=... python Tools/ask-planner/expand_llm.py --cats chain,followup --per 6 --limit 400 --out rows.jsonl

Output rows: {id: x.<src id>.<k>, kind: llm, src: llm, …, split: train, from: <src id>}, written as each source finishes.
Every model call has a 60 s timeout (a hung call costs one source, not the run).
"""
import argparse, json, random, re, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

EVA = Path.home() / 'LuminaEvidence/ask-planner'
PRICE = {'prefill': 0.6, 'sample': 2.0}  # USD / M tokens: a cautious guess for a 35B-A3B sampler (not seen on the price list)

GEN = """A photographer types short requests into a photo app's command line. Here is one request and the exact program it maps to.
REQUEST: {ask}
PROGRAM: {program}
Write {n} different ways the same photographer might type this exact request: some terse, some chatty, one with a small typo.
Keep every detail the program depends on: the action, which photos, every number, name, time and key word (sharpest is not best,
burst is not row, keep is not show). Don't add anything. One per line, no numbering, no quotes."""
CHECK = """Two requests typed into a photo app's command line.
A: {ask}
B: {new}
Does B ask for the same thing as A: the same action on the same photos, with no detail added, dropped or changed (numbers,
names, times; "sharpest" is not "best", "keep" is not "show")? Small typos and casual wording are fine. Answer yes or no."""

norm = lambda s: ' '.join(re.findall(r'[a-z0-9]+', s.lower()))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default='Qwen/Qwen3.6-35B-A3B')
    ap.add_argument('--cats', default='', help='comma list of categories to expand (default: all)')
    ap.add_argument('--kinds', default='seed,para,compound,followup,frame', help='source row kinds')
    ap.add_argument('--per', type=int, default=6)
    ap.add_argument('--limit', type=int, default=300, help='source rows')
    ap.add_argument('--out', required=True)
    ap.add_argument('--workers', type=int, default=24)
    ap.add_argument('--seed', type=int, default=0)
    ap.add_argument('--rejects', default=None, help="also write the verifier's no answers here")
    a = ap.parse_args()
    if (Path.home() / 'LuminaEvidence/.tests-off').exists():
        sys.exit('~/LuminaEvidence/.tests-off is present: not starting')
    import tinker
    from tinker_cookbook import renderers, model_info
    from tinker_cookbook.tokenizer_utils import get_tokenizer

    data = [json.loads(l) for l in open(EVA / 'data.jsonl') if l.strip()]
    train_ids = {json.loads(l)['id'] for l in open(EVA / 'tinker/data/train.jsonl') if l.strip()}  # val families excluded
    unseen = [norm(r['ask']) for r in data if r['split'] in ('held', 'spare')]
    unseen_sets = [set(u.split()) for u in unseen]
    known = {norm(r['ask']) for r in data}
    cats = set(filter(None, a.cats.split(','))); kinds = set(a.kinds.split(','))
    src = [r for r in data if r['id'] in train_ids and r['kind'] in kinds and (not cats or r['cat'] in cats)]
    random.Random(a.seed).shuffle(src); src = src[:a.limit]

    rn = [r for r in model_info.get_model_attributes(a.model).recommended_renderers if 'disable' in r][0]
    ren = renderers.get_renderer(rn, get_tokenizer(a.model))
    sc = tinker.ServiceClient().create_sampling_client(base_model=a.model)
    sc = sc.result() if not hasattr(sc, 'sample') else sc
    tok = {'prefill': 0, 'sample': 0}
    rej = []

    def ask_model(text, max_tokens, temp):
        p = ren.build_generation_prompt([{'role': 'user', 'content': text}])
        r = sc.sample(prompt=p, num_samples=1, sampling_params=tinker.SamplingParams(max_tokens=max_tokens, temperature=temp, stop=ren.get_stop_sequences())).result(timeout=60)
        tok['prefill'] += p.length; tok['sample'] += len(r.sequences[0].tokens)
        m, _ = ren.parse_response(r.sequences[0].tokens)
        return renderers.get_text_content(m).strip()

    def near_unseen(n):
        w = set(n.split())
        return n in unseen or any(len(w ^ u) <= 1 for u in unseen_sets)

    def one(r):
        prog = json.dumps(r['program'])
        ctx = r['ask'] if not r.get('turns') else r['ask'] + '   (said right after: "' + r['turns'][0]['ask'] + '")'
        try:
            lines = ask_model(GEN.format(ask=ctx, program=prog, n=a.per), 300, 0.9).split('\n')
        except Exception:
            return [], {'err': 1}
        cands, seen, st = [], set(), {'gen': 0, 'dup': 0, 'unseen': 0, 'no': 0}
        for l in lines:
            l = re.sub(r'^\s*(?:[-*•]|\d+[.)])\s*', '', l).strip().strip('"').strip()
            if not l or len(l) > 160:
                continue
            st['gen'] += 1; n = norm(l)
            if n in known or n in seen:
                st['dup'] += 1; continue
            if near_unseen(n):
                st['unseen'] += 1; continue
            seen.add(n)
            try:
                v = ask_model(CHECK.format(ask=ctx, new=l), 4, 0.0).lower()
            except Exception:
                continue
            if not v.startswith('yes'):
                st['no'] += 1
                if a.rejects:
                    rej.append({'from': r['id'], 'ask': r['ask'], 'new': l, 'said': v})
                continue
            row = {k: v for k, v in r.items() if k not in ('id', 'ask', 'kind', 'src', 'verdict', 'split')}
            cands.append(dict(row, id=f"x.{r['id']}.{len(cands)}", ask=l, kind='llm', src='llm', split='train', **{'from': r['id']}))
        return cands, st

    t0 = time.time(); rows, tot = [], {}
    with ThreadPoolExecutor(a.workers) as ex, open(a.out, 'w') as f:  # rows are written as each source finishes
        for c, st in ex.map(one, src):
            rows += c
            for r in c:
                f.write(json.dumps(r) + '\n')
            f.flush()
            for k, v in st.items():
                tot[k] = tot.get(k, 0) + v
    if a.rejects:
        Path(a.rejects).write_text(''.join(json.dumps(x) + '\n' for x in rej))
    usd = tok['prefill'] / 1e6 * PRICE['prefill'] + tok['sample'] / 1e6 * PRICE['sample']
    print(json.dumps({'sources': len(src), 'kept': len(rows), **tot, **tok, 'usd_est': round(usd, 3), 's': round(time.time() - t0, 1)}))


if __name__ == '__main__':
    main()
