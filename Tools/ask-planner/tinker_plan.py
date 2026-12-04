#!/usr/bin/env python3
"""Sample the ask planner LoRA on Tinker's hosted sampler: held.jsonl prompts (prepare.mjs) → preds.jsonl {id, text, ms}.
Score it with the planner eval:  node Tools/askplan/eval.mjs --runner pred --file <preds> --model <name>

    TINKER_API_KEY=... python Tools/ask-planner/tinker_plan.py --sampler tinker://…/sampler_weights/… --out preds.jsonl

Greedy, no thinking, 300 tokens max. Text only. `ms` is Tinker's round trip (network + queue), not a local latency.
"""
import argparse, json, os, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/ask-planner/tinker'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sampler', required=True, help='a tinker:// sampler weights path (train.py result.json)')
    ap.add_argument('--model', default='Qwen/Qwen3.5-4B')
    ap.add_argument('--renderer', default='qwen3_5_disable_thinking')
    ap.add_argument('--prompts', default=str(EV / 'data/held.jsonl'))
    ap.add_argument('--out', required=True)
    ap.add_argument('--max-tokens', type=int, default=300)
    ap.add_argument('--workers', type=int, default=32)
    ap.add_argument('--alts', type=int, default=0, help='also sample this many answers at --alt-temp (for gate.mjs --agree)')
    ap.add_argument('--alt-temp', type=float, default=0.7)
    a = ap.parse_args()
    if (Path.home() / 'LuminaEvidence/.tests-off').exists():
        sys.exit('~/LuminaEvidence/.tests-off is present: not starting')
    import tinker
    from tinker_cookbook import renderers
    from tinker_cookbook.tokenizer_utils import get_tokenizer

    tok = get_tokenizer(a.model)
    ren = renderers.get_renderer(a.renderer, tok)
    sc = tinker.ServiceClient().create_sampling_client(model_path=a.sampler)
    sc = sc.result() if hasattr(sc, 'result') and not hasattr(sc, 'sample') else sc
    params = tinker.SamplingParams(max_tokens=a.max_tokens, temperature=0.0, stop=ren.get_stop_sequences())
    rows = [json.loads(l) for l in open(a.prompts) if l.strip()]
    stats = {'prefill': 0, 'sample': 0}

    def one(r):
        msgs = [{'role': 'system', 'content': r['system']}, {'role': 'user', 'content': r['user']}]
        mi = ren.build_generation_prompt(msgs)
        t = time.perf_counter()
        try:
            res = sc.sample(prompt=mi, num_samples=1, sampling_params=params).result()
            toks = res.sequences[0].tokens
            text = renderers.get_text_content(ren.parse_response(toks)[0])
            stats['prefill'] += mi.length; stats['sample'] += len(toks)
            o = {'id': r['id'], 'text': text, 'ms': (time.perf_counter() - t) * 1000, 'ntok': len(toks)}
            if a.alts:
                ap_ = tinker.SamplingParams(max_tokens=a.max_tokens, temperature=a.alt_temp, stop=ren.get_stop_sequences())
                alt = sc.sample(prompt=mi, num_samples=a.alts, sampling_params=ap_).result()
                o['alts'] = [renderers.get_text_content(ren.parse_response(q.tokens)[0]) for q in alt.sequences]
                stats['prefill'] += mi.length; stats['sample'] += sum(len(q.tokens) for q in alt.sequences)
            return o
        except Exception as e:
            return {'id': r['id'], 'text': '', 'err': repr(e)[:300], 'ms': (time.perf_counter() - t) * 1000}

    t0 = time.time()
    with ThreadPoolExecutor(a.workers) as ex, open(a.out, 'w') as f:
        for o in ex.map(one, rows):
            f.write(json.dumps(o) + '\n')
    usd = stats['prefill'] / 1e6 * 0.33 + stats['sample'] / 1e6 * 1.005
    print(json.dumps({'rows': len(rows), 'prefill_tokens': stats['prefill'], 'sample_tokens': stats['sample'], 'usd_est': round(usd, 3), 's': round(time.time() - t0, 1)}))


if __name__ == '__main__':
    main()
