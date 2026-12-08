"""Held-out scoring inside a Tinker run: the run's own sampling client answers the 300 held prompts (greedy, no thinking),
Tools/askplan/eval.mjs scores them (runner pred), and the run logs program / intent / valid / unsafe. Used by train.py and
rl.py to choose and stop runs on the real metric instead of val loss. ~112k prefill + ~10k sampled tokens (~$0.05) a call.

Held prompts are sampled, never trained on: nothing here feeds a gradient.
"""
import json, subprocess, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/ask-planner/tinker'
HERE = Path(__file__).resolve().parent


def held_eval(sampling_client, renderer, name, prompts=EV / 'data/held.jsonl', workers=32, max_tokens=300):
    import tinker
    from tinker_cookbook import renderers
    rows = [json.loads(l) for l in open(prompts) if l.strip()]
    params = tinker.SamplingParams(max_tokens=max_tokens, temperature=0.0, stop=renderer.get_stop_sequences())
    tok = {'prefill': 0, 'sample': 0}

    def one(r):
        mi = renderer.build_generation_prompt([{'role': 'system', 'content': r['system']}, {'role': 'user', 'content': r['user']}])
        t = time.perf_counter()
        try:
            res = sampling_client.sample(prompt=mi, num_samples=1, sampling_params=params).result(timeout=120)
            toks = res.sequences[0].tokens
            tok['prefill'] += mi.length; tok['sample'] += len(toks)
            return {'id': r['id'], 'text': renderers.get_text_content(renderer.parse_response(toks)[0]), 'ms': (time.perf_counter() - t) * 1000}
        except Exception as e:
            return {'id': r['id'], 'text': '', 'err': repr(e)[:200], 'ms': 0}

    out = EV / 'eval' / f'{name}.jsonl'
    out.parent.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(workers) as ex:
        preds = list(ex.map(one, rows))
    out.write_text(''.join(json.dumps(p) + '\n' for p in preds))
    subprocess.run(['node', str(HERE.parent / 'askplan/eval.mjs'), '--runner', 'pred', '--file', str(out), '--model', name, '--out', str(EV / 'eval')],
                   check=True, capture_output=True)
    rep = sorted((EV / 'eval').glob(f'pred-{name}-held-*.json'))[-1]
    s = json.loads(rep.read_text())['all']
    usd = tok['prefill'] / 1e6 * 0.33 + tok['sample'] / 1e6 * 1.005
    return {'program': s['program'], 'intent': s['intent'], 'valid': s['valid'], 'unsafe': s['unsafe'], 'eval_usd': round(usd, 3)}
