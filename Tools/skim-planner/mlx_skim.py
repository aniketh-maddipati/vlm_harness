#!/usr/bin/env python3
"""Skim's planner trained and measured on this Mac alone (mlx-lm), the route that costs nothing and sends nothing: the rows
gen.mjs wrote, a LoRA on the model the app already asks (LM Studio's Qwen3-4B-Instruct-2507, 4-bit MLX, read where it lies and
never fetched), the loss on the answer only. Run with ~/LuminaEvidence/venv-coreml/bin/python.

    mlx_skim.py train --name m1 [--epochs 1 --rows 0 --rank 16 --lr 1e-4 --batch 2 --extra x.jsonl --max-min 120]
    mlx_skim.py eval  --name m1 [--adapter m1 | --model <folder>]   → eval/<name>.preds.jsonl for score.mjs
    mlx_skim.py fuse  --name m1 [--lmstudio]            # adapter into the base → mlx/m1-4bit [linked as skim-planner-m1]

One bounded run: a fixed number of steps, a wall-clock limit (--max-min), stops when ~/LuminaEvidence/.tests-off appears,
refuses under 30 % free memory, holds MLX to --mem-gb. The adapter is saved every 50 steps, so a stopped run keeps what it learned.
Not Tinker's base: Qwen3.5-4B's gated-delta layers train in MLX only as a per-token loop (measured 2026-12-08: 1.1 GB and 2.4 s
for every 128 tokens of one row, so about 12 GB and 20 s a row, 10 hours an epoch); Qwen3-4B is a plain transformer.
"""
import argparse, json, os, re, subprocess, sys, time
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/skim-planner'
BASE = Path.home() / '.lmstudio/models/lmstudio-community/Qwen3-4B-Instruct-2507-MLX-4bit'
OFF = Path.home() / 'LuminaEvidence/.tests-off'
TAIL = 160   # the longest answer the loss looks at, in tokens
os.environ['HF_HUB_OFFLINE'] = '1'


def jl(p):
    return [json.loads(l) for l in open(p) if l.strip()]


def guard(need=30):
    if OFF.exists():
        sys.exit('~/LuminaEvidence/.tests-off is present: not starting')
    free = int(re.search(r'(\d+)%', subprocess.run(['memory_pressure'], capture_output=True, text=True).stdout.splitlines()[-1]).group(1))
    if free < need:
        sys.exit(f'not now: memory free {free} % (needs {need} %)')


def prompt_of(tok, system, user):
    """What the model is given, as the app's bridge sends it (the user's sentence cut at 400), ending where a no-thinking answer starts."""
    return tok.apply_chat_template([{'role': 'system', 'content': system}, {'role': 'user', 'content': user[:400]}],
                                   add_generation_prompt=True, tokenize=False, enable_thinking=False)


class Rows:
    """Chat rows as (tokens, where the answer starts): the trainer's loss counts the answer only."""
    def __init__(self, rows, tok):
        self.rows, self.tok = rows, tok

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        return self.rows[i]

    def process(self, d):
        m = d['messages']
        p = self.tok.encode(prompt_of(self.tok, m[0]['content'], m[1]['content']), add_special_tokens=False)
        a = self.tok.encode(m[2]['content'] + '<|im_end|>\n', add_special_tokens=False)
        if len(a) > TAIL:
            sys.exit(f'an answer of {len(a)} tokens: raise TAIL')
        return (p + a, len(p))


def answer_loss(model, batch, lengths):
    """mlx-lm's loss scores the whole vocabulary (248 k) at every prompt token before masking it away: 4 GB a copy for four rows.
    This one takes the hidden states where the answer is (TAIL places from its start) and puts only those through the head."""
    import mlx.core as mx, mlx.nn as nn
    lm = getattr(model, 'language_model', model)
    inputs, targets = batch[:, :-1], batch[:, 1:]
    h = lm.model(inputs)
    B, T, H = h.shape
    idx = lengths[:, 0:1] - 1 + mx.arange(TAIL)[None]
    valid = idx < lengths[:, 1:2] - 1
    idx = mx.minimum(idx, T - 1)
    flat = (mx.arange(B)[:, None] * T + idx).reshape(-1)
    hs = h.reshape(B * T, H)[flat]
    logits = lm.lm_head(hs) if hasattr(lm, 'lm_head') else lm.model.embed_tokens.as_linear(hs)
    ce = nn.losses.cross_entropy(logits, targets.reshape(-1)[flat]) * valid.reshape(-1)
    n = valid.sum()
    return ce.astype(mx.float32).sum() / n, n


def train(a):
    guard()
    import random
    import mlx.core as mx, mlx.optimizers as optim
    from mlx_lm import load
    from mlx_lm.tuner.callbacks import TrainingCallback
    from mlx_lm.tuner.datasets import CacheDataset
    from mlx_lm.tuner.trainer import TrainingArgs, train as fit
    from mlx_lm.tuner.utils import linear_to_lora_layers

    out = EV / f'mlx/lora-{a.name}'
    if (out / 'adapters.safetensors').exists() and not a.resume:
        sys.exit(f'{out} exists')
    out.mkdir(parents=True, exist_ok=True)
    rows = jl(EV / 'data/train.jsonl')
    random.Random(a.seed).shuffle(rows)
    rows = rows[:a.rows] if a.rows else rows
    if a.extra:
        rows += jl(a.extra)
    val = jl(EV / 'data/val.jsonl')[:a.val]
    iters = a.iters or int(len(rows) * a.epochs) // a.batch
    model, tok = load(str(BASE))
    model.freeze()
    cfg = {'rank': a.rank, 'scale': a.scale, 'dropout': 0.0}
    linear_to_lora_layers(model, -1, cfg)
    if a.resume:
        model.load_weights(str(a.resume), strict=False)
    json.dump({'fine_tune_type': 'lora', 'num_layers': -1, 'lora_parameters': cfg, 'base': str(BASE), 'rows': len(rows), 'iters': iters,
               'batch': a.batch, 'lr': a.lr, 'seed': a.seed, 'extra': a.extra, 'resume': a.resume}, open(out / 'adapter_config.json', 'w'), indent=1)
    warm = max(1, iters // 20)
    lr = optim.join_schedules([optim.linear_schedule(a.lr / 20, a.lr, warm), optim.cosine_decay(a.lr, iters - warm, a.lr / 10)], [warm])
    log, t0 = open(out / 'metrics.jsonl', 'a'), time.time()

    class Stop(Exception):
        pass

    class Watch(TrainingCallback):
        def on_train_loss_report(self, i):
            log.write(json.dumps({'it': i['iteration'], 'loss': round(i['train_loss'], 4), 'tok_s': round(i['tokens_per_second']), 'tokens': i['trained_tokens'],
                                  'peak_gb': round(i['peak_memory'], 1), 's': round(time.time() - t0)}) + '\n'); log.flush()
            print(f"step {i['iteration']} / {iters} · loss {i['train_loss']:.4f} · {i['tokens_per_second']:.0f} tok/s · {i['peak_memory']:.1f} GB · {time.time() - t0:.0f} s", flush=True)
            if OFF.exists() or time.time() - t0 > a.max_min * 60:
                raise Stop('.tests-off' if OFF.exists() else f'{a.max_min} min limit')

        def on_val_loss_report(self, i):
            log.write(json.dumps({'it': i['iteration'], 'val_loss': round(i['val_loss'], 4)}) + '\n'); log.flush()
            print(f"step {i['iteration']} · val loss {i['val_loss']:.4f}", flush=True)

    args = TrainingArgs(batch_size=a.batch, iters=iters, val_batches=-1, steps_per_report=5, steps_per_eval=a.eval_every, steps_per_save=50,
                        max_seq_length=4096, adapter_file=str(out / 'adapters.safetensors'), grad_checkpoint=True)
    mx.random.seed(a.seed)
    mx.set_memory_limit(int(a.mem_gb * 1e9)); mx.set_cache_limit(int(2e9))
    print(f'{len(rows)} rows · {iters} steps of {a.batch} · rank {a.rank} · lr {a.lr} · limit {a.max_min} min', flush=True)
    try:
        fit(model, optim.Adam(learning_rate=lr), CacheDataset(Rows(rows, tok)), CacheDataset(Rows(val, tok)), args, loss=answer_loss, training_callback=Watch())
    except Stop as e:
        print(f'stopped: {e}; the adapter saved at the last 50th step stays in {out}', flush=True)
    print(out)


def evaluate(a):
    guard(20)
    import mlx.core as mx
    from mlx_lm import load, stream_generate
    from mlx_lm.sample_utils import make_sampler
    folder = Path(a.model).expanduser() if a.model else BASE
    ad = EV / f'mlx/lora-{a.adapter}' if a.adapter else None
    model, tok = load(str(folder), adapter_path=ad and str(ad))
    rows, sampler = jl(a.prompts or EV / 'data/held.jsonl'), make_sampler(temp=0.0)
    rows = rows[:a.limit] if a.limit else rows
    (EV / 'eval').mkdir(exist_ok=True)
    out, t0 = EV / f'eval/{a.name}.preds.jsonl', time.time()
    with open(out, 'w') as f:
        for i, r in enumerate(rows):
            if OFF.exists():
                print('.tests-off appeared: stopping'); break
            t, text = time.perf_counter(), ''
            for g in stream_generate(model, tok, prompt=prompt_of(tok, r['system'], r['user']), max_tokens=200, sampler=sampler):
                text += g.text
            f.write(json.dumps({'id': r['id'], 'text': text, 'ms': round((time.perf_counter() - t) * 1000), 'err': ''}) + '\n'); f.flush()
            if i % 50 == 0:
                print(f'{i} / {len(rows)} · {text[:90]}', flush=True)
    print(f'{out} · {time.time() - t0:.0f} s · peak {mx.get_peak_memory() / 1e9:.1f} GB')


def fuse(a):
    guard()
    out = EV / f'mlx/{a.name}-4bit'
    if out.exists():
        sys.exit(f'{out} exists')
    subprocess.run([sys.executable, '-m', 'mlx_lm', 'fuse', '--model', str(BASE), '--adapter-path', str(EV / f'mlx/lora-{a.name}'), '--save-path', str(out)], check=True)
    if a.lmstudio:
        link = Path.home() / f'.lmstudio/models/lumina/skim-planner-{a.name}'
        link.parent.mkdir(parents=True, exist_ok=True)
        if not link.exists():
            link.symlink_to(out)
        print('LM Studio: ' + link.name)
    print(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['train', 'eval', 'fuse'])
    ap.add_argument('--name'); ap.add_argument('--adapter'); ap.add_argument('--model'); ap.add_argument('--prompts'); ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--epochs', type=float, default=1); ap.add_argument('--iters', type=int, default=0); ap.add_argument('--rows', type=int, default=0)
    ap.add_argument('--rank', type=int, default=16); ap.add_argument('--scale', type=float, default=10.0); ap.add_argument('--lr', type=float, default=1e-4)
    ap.add_argument('--batch', type=int, default=2); ap.add_argument('--seed', type=int, default=0); ap.add_argument('--val', type=int, default=40)
    ap.add_argument('--eval-every', type=int, default=100); ap.add_argument('--extra'); ap.add_argument('--resume'); ap.add_argument('--max-min', type=float, default=120)
    ap.add_argument('--lmstudio', action='store_true'); ap.add_argument('--mem-gb', type=float, default=12)
    a = ap.parse_args()
    if not a.name:
        sys.exit('--name is required')
    if not BASE.is_dir():
        sys.exit(f'no {BASE} (this script never downloads a model)')
    {'train': train, 'eval': evaluate, 'fuse': fuse}[a.cmd](a)


if __name__ == '__main__':
    main()
