# Qwen3-4B embedded through MLX (mlx-lm, no LM Studio): the plan prompt in, JSON out. Reads JSONL {id, system, user}
# on stdin, writes JSONL {id, text, ms, prompt_tokens, new_tokens, cached_tokens} on stdout; the first line also
# reports the load. The weights are the ones LM Studio already holds on this Mac (nothing is downloaded):
#   ~/LuminaEvidence/venv-coreml/bin/python mlx_plan.py ~/.lmstudio/models/lmstudio-community/Qwen3-4B-Instruct-2507-MLX-4bit
# Greedy. No grammar: mlx-lm has no constrained decoding, so the JSON is asked for in words and parsed by the caller.
# CACHE=1 keeps the system prompt's KV cache between asks (the app would), trimming back to the shared prefix each time.
import json, os, sys, time, resource
import mlx.core as mx
from mlx_lm import load, stream_generate
from mlx_lm.sample_utils import make_sampler
from mlx_lm.models.cache import make_prompt_cache, trim_prompt_cache

path = os.path.expanduser(sys.argv[1]); use_cache = os.environ.get('CACHE', '1') == '1'
t0 = time.perf_counter(); model, tok = load(path); load_s = time.perf_counter() - t0
mem0 = mx.get_active_memory() / 1e6
sampler = make_sampler(temp=0.0)
cache, prev = (make_prompt_cache(model) if use_cache else None), []
first = True
for line in sys.stdin:
    line = line.strip()
    if not line: continue
    o = json.loads(line)
    msgs = [{'role': 'system', 'content': o['system']}, {'role': 'user', 'content': o['user']}]
    ids = tok.apply_chat_template(msgs, add_generation_prompt=True, tokenize=True)
    if hasattr(ids, 'tolist'): ids = ids.tolist()
    if isinstance(ids, dict): ids = ids['input_ids']
    t = time.perf_counter(); cached = 0
    if use_cache:
        n = 0
        while n < min(len(prev), len(ids)) and prev[n] == ids[n]: n += 1
        n = max(0, n - 1)   # keep one token to re-process so the last position is recomputed
        have = len(prev)
        if have and n < have: trim_prompt_cache(cache, have - n)
        cached = n if have else 0
        feed = ids[n:] if have else ids
    else:
        feed = ids; cache = make_prompt_cache(model)
    text, new = '', 0
    for r in stream_generate(model, tok, mx.array(feed) if not isinstance(feed, list) else feed, max_tokens=int(o.get('max_tokens', 500)), sampler=sampler, prompt_cache=cache):
        text += r.text; new += 1
        if r.finish_reason: break
    ms = (time.perf_counter() - t) * 1000
    if use_cache:
        # the cache now holds prompt + generated tokens; remember the prompt only, and trim the generated tail off
        gen_len = new
        try: trim_prompt_cache(cache, gen_len)
        except Exception: cache, prev = make_prompt_cache(model), []
        else: prev = list(ids)
    row = {'id': o['id'], 'text': text, 'ms': round(ms, 1), 'prompt_tokens': len(ids), 'new_tokens': new, 'cached_tokens': cached}
    if first:
        row['load_s'] = round(load_s, 2); row['model_mb'] = round(mem0); row['peak_rss_mb'] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e6); first = False
    row['active_mb'] = round(mx.get_active_memory() / 1e6); row['peak_mb'] = round(mx.get_peak_memory() / 1e6)
    print(json.dumps(row), flush=True)
