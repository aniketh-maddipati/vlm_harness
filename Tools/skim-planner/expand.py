#!/usr/bin/env python3
"""More ways of saying the train asks, from a large hosted model on Tinker (text only, made-up asks): rewordings that keep the steps.

For each chosen train row the model sees the ask and its gold steps and writes rewordings an editor might type (terse, rambling,
slang, typos, a wish or a question where the source is one), away from the app's own words. A second pass asks the same model
whether each rewording asks for the same thing; only a yes is kept. expand_check.mjs then keeps the ones the page would really send
to the Mac's model on that row's shoot, and drops any within one word of a held row. Held rows are never a source.

    TINKER_API_KEY=... python Tools/skim-planner/expand.py --limit 900 --out ~/LuminaEvidence/skim-planner/expand/x1.jsonl
"""
import argparse, json, random, re, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from tinker_skim import EV, OFF, guard, ledger

PRICE = {'prefill': 0.6, 'sample': 2.0}  # USD / M tokens: a cautious guess for a 35B-A3B sampler (Tools/ask-planner/expand_llm.py)
GEN = """A film editor types requests into a video-sorting app's ask line, in their own loose, non-technical words. Here is one request and what the app does for it.
REQUEST: {ask}
APP STEPS: {steps}
THE APP CANNOT DO OR SEE: {cant}
Write {n} different ways an editor might type this same request: one very short, one long and rambling, one in slang, one with typos and odd or missing punctuation, one phrased as a wish or a complaint. Keep everything the steps depend on: each action (and no action where there is none), which clips, each part and their order. Do not add a request. Do not use these app words: {avoid}. One per line, no numbering, no quotes."""
CHECK = """Two requests typed into a video-sorting app's ask line.
A: {ask}
B: {new}
Does B ask for the same thing as A: the same actions on the same clips, the same parts, nothing added, dropped or changed (a question stays a question, "bin" is not "show", "blurry" is not "shaky")? Typos, slang and rambling are fine. Answer yes or no."""
norm = lambda s: ' '.join(re.findall(r'[a-z0-9]+', s.lower()))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default='Qwen/Qwen3.6-35B-A3B')
    ap.add_argument('--per', type=int, default=5); ap.add_argument('--limit', type=int, default=900)
    ap.add_argument('--out', required=True); ap.add_argument('--workers', type=int, default=24); ap.add_argument('--seed', type=int, default=0)
    ap.add_argument('--max-usd', type=float, default=5); ap.add_argument('--task-usd', type=float, default=20)
    a = ap.parse_args()
    src = [json.loads(l) for l in open(EV / 'data/train-meta.jsonl') if l.strip()]
    src = [r for r in src if r['find']]
    random.Random(a.seed).shuffle(src); src = src[:a.limit]
    guard(len(src) * (350 + a.per * 150) / 1e6 * PRICE['prefill'] + len(src) * (a.per * 45 + 10) / 1e6 * PRICE['sample'], a)
    import tinker
    from tinker_cookbook import renderers, model_info
    from tinker_cookbook.tokenizer_utils import get_tokenizer
    rn = [r for r in model_info.get_model_attributes(a.model).recommended_renderers if 'disable' in r][0]
    ren = renderers.get_renderer(rn, get_tokenizer(a.model))
    sc = tinker.ServiceClient().create_sampling_client(base_model=a.model); sc = sc.result() if hasattr(sc, 'result') and not hasattr(sc, 'sample') else sc
    tok = {'prefill': 0, 'sample': 0}

    def ask_model(text, max_tokens, temp):
        p = ren.build_generation_prompt([{'role': 'user', 'content': text}])
        r = sc.sample(prompt=p, num_samples=1, sampling_params=tinker.SamplingParams(max_tokens=max_tokens, temperature=temp, stop=ren.get_stop_sequences())).result(timeout=90)
        tok['prefill'] += p.length; tok['sample'] += len(r.sequences[0].tokens)
        return renderers.get_text_content(ren.parse_response(r.sequences[0].tokens)[0]).strip()

    def one(r):
        if OFF.exists():
            return [], {'off': 1}
        g = r['gold']; avoid = sorted({w for s in g['steps'] for w in s.split() if len(w) > 2 and w not in ('those', 'first', 'the', 'ones', 'day', 'all', 'clips')})
        try:
            lines = ask_model(GEN.format(ask=r['user'], steps=json.dumps(g['steps']) if g['steps'] else 'none', cant=', '.join(g['cant']) or 'nothing', n=a.per, avoid=', '.join(avoid) or 'none'), 420, 0.9).split('\n')
        except Exception:
            return [], {'err': 1}
        out, seen, st = [], set(), {'gen': 0, 'dup': 0, 'no': 0}
        for l in lines:
            l = re.sub(r'^\s*(?:[-*•]|\d+[.)])\s*', '', l).strip().strip('"').strip()
            if not l or len(l) > 400:
                continue
            st['gen'] += 1; n = norm(l)
            if n in seen or n == norm(r['user']):
                st['dup'] += 1; continue
            seen.add(n)
            try:
                v = ask_model(CHECK.format(ask=r['user'], new=l), 4, 0.0).lower()
            except Exception:
                continue
            if not v.startswith('yes'):
                st['no'] += 1; continue
            out.append({'id': f"x.{r['id']}.{len(out)}", 'from': r['id'], 'user': l, 'gold': g, 'shown': r.get('shown'), 'shoot': r['shoot'], 'src': r['src'], 'intent': r['intent']})
        return out, st

    t0, rows, tot = time.time(), 0, {}
    Path(a.out).expanduser().parent.mkdir(parents=True, exist_ok=True)
    try:
        with ThreadPoolExecutor(a.workers) as ex, open(Path(a.out).expanduser(), 'w') as f:
            for c, st in ex.map(one, src):
                rows += len(c)
                for x in c:
                    f.write(json.dumps(x) + '\n')
                f.flush()
                for k, v in st.items():
                    tot[k] = tot.get(k, 0) + v
    finally:
        usd = tok['prefill'] / 1e6 * PRICE['prefill'] + tok['sample'] / 1e6 * PRICE['sample']
        ledger('expand ' + Path(a.out).name, usd, sources=len(src), kept=rows, **tot)
        print(json.dumps({'sources': len(src), 'kept': rows, **tot, **tok, 'usd_est': round(usd, 3), 's': round(time.time() - t0, 1)}))


if __name__ == '__main__':
    main()
