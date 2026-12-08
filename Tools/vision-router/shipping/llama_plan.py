# Qwen3-4B embedded through llama.cpp (llama-cpp-python, Metal): the plan prompt in, JSON out, the JSON schema enforced
# as a grammar (what LM Studio does, what mlx-lm cannot). Same JSONL protocol as mlx_plan.py: {id, system, user, schema?}
# in, {id, text, ms, prompt_tokens, new_tokens} out; the first row also reports the load. Greedy. The weights: the GGUF
# the owner approved on 2026-12-02 (unsloth/Qwen3-4B-Instruct-2507-GGUF, Qwen3-4B-Instruct-2507-Q4_K_M.gguf, 2.5 GB):
#   ~/LuminaEvidence/venv-coreml/bin/python llama_plan.py ~/LuminaEvidence/models/qwen3-4b-gguf/Qwen3-4B-Instruct-2507-Q4_K_M.gguf
# llama.cpp keeps the KV cache of the longest shared prompt prefix between calls (the system prompt stays resident).
# GRAMMAR=0 turns the schema grammar off (plain JSON asked for in words, as mlx_plan.py).
import json, os, sys, time, resource
from llama_cpp import Llama
path = os.path.expanduser(sys.argv[1]); grammar = os.environ.get('GRAMMAR', '1') == '1'; no_think = os.environ.get('NO_THINK', '0') == '1'
import io, contextlib
t0 = time.perf_counter()
with contextlib.redirect_stderr(io.StringIO()):
    llm = Llama(model_path=path, n_ctx=4096, n_gpu_layers=-1, n_threads=8, verbose=False, seed=0, flash_attn=True)
load_s = time.perf_counter() - t0
first = True
for line in sys.stdin:
    line = line.strip()
    if not line: continue
    o = json.loads(line)
    kw = {}
    if grammar and o.get('schema'): kw['response_format'] = {'type': 'json_object', 'schema': o['schema']}
    user = (o['user'] + ' /no_think') if no_think else o['user']
    t = time.perf_counter()
    with contextlib.redirect_stderr(io.StringIO()):
        r = llm.create_chat_completion(messages=[{'role': 'system', 'content': o['system']}, {'role': 'user', 'content': user}],
                                       temperature=0.0, max_tokens=int(o.get('max_tokens', 500)), **kw)
    ms = (time.perf_counter() - t) * 1000
    u = r.get('usage') or {}
    row = {'id': o['id'], 'text': r['choices'][0]['message']['content'], 'ms': round(ms, 1), 'prompt_tokens': u.get('prompt_tokens'), 'new_tokens': u.get('completion_tokens'), 'finish': r['choices'][0].get('finish_reason')}
    if first: row['load_s'] = round(load_s, 2); first = False
    row['peak_rss_mb'] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e6)
    print(json.dumps(row), flush=True)
