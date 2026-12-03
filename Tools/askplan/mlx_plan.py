#!/usr/bin/env python3
"""The planner eval's MLX runner: a local model (+ an optional LoRA adapter, e.g. one trained on Tinker and exported)
reads the same prompts as every other runner and answers each with one program.

stdin: JSONL {id, system, user}; stdout: JSONL {id, text, ms[, err]}. Greedy, one row at a time, nothing kept between rows.

    node Tools/askplan/eval.mjs --runner cmd --model qwen3-1.7b-lora \
      --cmd "python3 Tools/askplan/mlx_plan.py --model <local dir> --adapter <local adapter dir>"

Nothing is downloaded here: --model and --adapter must be folders already on the Mac (a download needs the owner's yes).
Needs `mlx-lm` in the venv that runs it. Text only: no photo goes in or out.
"""
import argparse, json, os, sys, time


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True, help='a local MLX model folder (never a hub id: nothing is fetched)')
    ap.add_argument('--adapter', default=None, help='a local LoRA adapter folder')
    ap.add_argument('--max-tokens', type=int, default=400)
    ap.add_argument('--no-think', action='store_true', help='Qwen3: ask for no thinking block (enable_thinking=False)')
    a = ap.parse_args()
    for p in [a.model] + ([a.adapter] if a.adapter else []):
        if not os.path.isdir(p):
            sys.exit(f'not a local folder: {p} (this runner never downloads a model)')
    os.environ['HF_HUB_OFFLINE'] = '1'  # belt and braces: no hub access even if a path were a name
    from mlx_lm import load, generate
    from mlx_lm.sample_utils import make_sampler

    model, tok = load(a.model, adapter_path=a.adapter)
    sampler = make_sampler(temp=0.0)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        row = json.loads(line)
        msgs = [{'role': 'system', 'content': row['system']}, {'role': 'user', 'content': row['user']}]
        kw = {'enable_thinking': False} if a.no_think else {}
        prompt = tok.apply_chat_template(msgs, add_generation_prompt=True, tokenize=False, **kw)
        t = time.perf_counter()
        out = {'id': row['id']}
        try:
            out['text'] = generate(model, tok, prompt=prompt, max_tokens=a.max_tokens, sampler=sampler, verbose=False)
        except Exception as e:  # one bad row is a miss, not the end of the run
            out['text'], out['err'] = '', repr(e)
        out['ms'] = (time.perf_counter() - t) * 1000
        print(json.dumps(out), flush=True)


if __name__ == '__main__':
    main()
