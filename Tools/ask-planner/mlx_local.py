#!/usr/bin/env python3
"""The ask planner on this Mac through mlx-lm: held.jsonl prompts (prepare.mjs) → preds.jsonl {id, text, ms, ntok, tps}
for `node Tools/askplan/eval.mjs --runner pred`. Local folders only, nothing is fetched (HF_HUB_OFFLINE=1).

    python Tools/ask-planner/mlx_local.py --model ~/LuminaEvidence/ask-planner/tinker/mlx/r1-4bit --out preds.jsonl

Greedy, no thinking, one row at a time (as the app would ask), so `ms` is the local latency of one ask. Also prints the
model's resident memory (mx.get_peak_memory) and decode tokens/s. Text only.
"""
import argparse, json, os, sys, time
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/ask-planner/tinker'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--adapter', default=None)
    ap.add_argument('--prompts', default=str(EV / 'data/held.jsonl'))
    ap.add_argument('--out', required=True)
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--max-tokens', type=int, default=300)
    a = ap.parse_args()
    for p in [a.model] + ([a.adapter] if a.adapter else []):
        if not os.path.isdir(os.path.expanduser(p)):
            sys.exit(f'not a local folder: {p} (this runner never downloads a model)')
    os.environ['HF_HUB_OFFLINE'] = '1'
    import mlx.core as mx
    from mlx_lm import load, stream_generate
    from mlx_lm.sample_utils import make_sampler

    model, tok = load(os.path.expanduser(a.model), adapter_path=a.adapter and os.path.expanduser(a.adapter))
    sampler = make_sampler(temp=0.0)
    rows = [json.loads(l) for l in open(a.prompts) if l.strip()]
    rows = rows[:a.limit] if a.limit else rows
    lat, tps = [], []
    with open(a.out, 'w') as f:
        for r in rows:
            msgs = [{'role': 'system', 'content': r['system']}, {'role': 'user', 'content': r['user']}]
            prompt = tok.apply_chat_template(msgs, add_generation_prompt=True, tokenize=False, enable_thinking=False)
            t = time.perf_counter(); text, last = '', None
            for last in stream_generate(model, tok, prompt=prompt, max_tokens=a.max_tokens, sampler=sampler):
                text += last.text
            ms = (time.perf_counter() - t) * 1000
            lat.append(ms); tps.append(last.generation_tps if last else 0)
            f.write(json.dumps({'id': r['id'], 'text': text, 'ms': ms, 'ntok': last.generation_tokens if last else 0,
                                'prompt_tps': last.prompt_tps if last else 0, 'tps': tps[-1]}) + '\n')
            f.flush()
    lat.sort(); tps.sort()
    print(json.dumps({'rows': len(rows), 'p50ms': round(lat[len(lat) // 2]), 'p95ms': round(lat[int(len(lat) * 0.95)]),
                      'decode_tps_p50': round(tps[len(tps) // 2], 1), 'peak_gb': round(mx.get_peak_memory() / 1e9, 2)}))


if __name__ == '__main__':
    main()
