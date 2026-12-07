#!/usr/bin/env python3
"""LoRA SFT of a small student planner on this Mac (mlx-lm), in little memory: the Mac is shared.

Qwen3.5's linear-attention layers and its 248k vocabulary make mlx_lm.lora need 6–19 GB here. This trainer keeps the peak
under ~4 GB: the loss reads logits for the answer tokens only (the prompt is masked anyway), every layer is recomputed in
the backward pass (gradient checkpointing), batch 1 with gradient accumulation. It stops itself if MLX's peak passes
--max-gb. Same data as the Tinker runs (prepare.mjs chat rows), same render (enable_thinking=False), so mlx_local.py runs
the result with --adapter. Text only, local folders only (HF_HUB_OFFLINE=1).

    python Tools/ask-planner/sft_local.py --model ~/LuminaEvidence/ask-planner/tinker/hf/Qwen3.5-0.8B \
        --data ~/LuminaEvidence/ask-planner/tinker/data2 --out ~/LuminaEvidence/ask-planner/tinker/students/adapter-0.8B
"""
import argparse, json, math, os, random, sys, time
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--data', required=True, help='folder with train.jsonl / val.jsonl (prepare.mjs chat rows)')
    ap.add_argument('--out', required=True, help='adapter folder (mlx-lm format)')
    ap.add_argument('--layers', type=int, default=-1, help='LoRA on the last N layers (-1 = all)')
    ap.add_argument('--rank', type=int, default=16)
    ap.add_argument('--lr', type=float, default=2e-4)
    ap.add_argument('--accum', type=int, default=8, help='examples per optimizer step (batch 1 each)')
    ap.add_argument('--epochs', type=float, default=2)
    ap.add_argument('--val-every', type=int, default=150, help='optimizer steps between val losses')
    ap.add_argument('--max-gb', type=float, default=5.0, help='stop if MLX peak memory passes this')
    ap.add_argument('--seed', type=int, default=0)
    a = ap.parse_args()
    if (Path.home() / 'LuminaEvidence/.tests-off').exists():
        sys.exit('~/LuminaEvidence/.tests-off is present: not starting')
    os.environ['HF_HUB_OFFLINE'] = '1'
    import mlx.core as mx, mlx.nn as nn, mlx.optimizers as optim
    from mlx.utils import tree_flatten, tree_map
    from mlx_lm import load
    from mlx_lm.tuner.utils import linear_to_lora_layers
    from mlx_lm.tuner.trainer import grad_checkpoint

    mx.set_cache_limit(int(0.5e9))
    model, tok = load(os.path.expanduser(a.model))
    lm = getattr(model, 'language_model', model)
    nl = len(lm.model.layers) if a.layers < 0 else a.layers
    model.train(); model.freeze()
    lora = {'rank': a.rank, 'scale': 2.0, 'dropout': 0.0}
    linear_to_lora_layers(model, nl, lora)
    for cls in {type(l) for l in lm.model.layers}:  # each layer class (linear and full attention) recomputed in backward
        grad_checkpoint(next(l for l in lm.model.layers if type(l) is cls))
    tied = getattr(lm.args, 'tie_word_embeddings', False)
    head = (lambda h: lm.model.embed_tokens.as_linear(h)) if tied else (lambda h: lm.lm_head(h))

    def encode(r):
        ids = tok.apply_chat_template(r['messages'], tokenize=True, return_dict=False)
        off = len(tok.apply_chat_template(r['messages'][:-1], tokenize=True, return_dict=False, add_generation_prompt=True, enable_thinking=False))
        return ids, off
    load_rows = lambda f: [encode(json.loads(l)) for l in open(Path(os.path.expanduser(a.data)) / f) if l.strip()]
    train, val = load_rows('train.jsonl'), load_rows('val.jsonl')

    def loss_fn(m, x, off):
        h = lm.model(x[:, :-1])[:, off - 1:]
        return nn.losses.cross_entropy(head(h).astype(mx.float32), x[:, off:]).mean()

    steps = int(len(train) * a.epochs / a.accum)
    sched = optim.join_schedules([optim.linear_schedule(0, a.lr, 5), optim.cosine_decay(a.lr, max(1, steps - 5))], [5])
    opt = optim.Adam(learning_rate=sched)
    vg = nn.value_and_grad(model, loss_fn)
    out = Path(os.path.expanduser(a.out)); out.mkdir(parents=True, exist_ok=True)
    (out / 'adapter_config.json').write_text(json.dumps({'fine_tune_type': 'lora', 'num_layers': nl, 'lora_parameters': lora,
                                                        'model': a.model, 'trainer': 'sft_local.py', 'accum': a.accum, 'lr': a.lr, 'epochs': a.epochs}, indent=1))
    log = open(out / 'metrics.jsonl', 'w')
    save = lambda name: mx.save_safetensors(str(out / name), dict(tree_flatten(model.trainable_parameters())))

    def val_loss():
        model.eval(); tot = 0.0
        for ids, off in val:
            tot += loss_fn(model, mx.array([ids]), off).item()
        model.train(); return tot / len(val)

    rng = random.Random(a.seed); order = []
    t0 = time.time(); best = math.inf
    print(json.dumps({'rows': len(train), 'val': len(val), 'layers': nl, 'steps': steps, 'accum': a.accum}), flush=True)
    for step in range(steps):
        acc, tl = None, 0.0
        for _ in range(a.accum):
            if not order:
                order = list(range(len(train))); rng.shuffle(order)
            ids, off = train[order.pop()]
            l, g = vg(model, mx.array([ids]), off)
            acc = g if acc is None else tree_map(mx.add, acc, g)
            mx.eval(acc); tl += l.item()
        opt.update(model, tree_map(lambda x: x / a.accum, acc)); mx.eval(model.parameters(), opt.state)
        peak = mx.get_peak_memory() / 1e9
        m = {'step': step + 1, 'loss': round(tl / a.accum, 4), 'peak_gb': round(peak, 2), 's_per_step': round((time.time() - t0) / (step + 1), 2)}
        if peak > a.max_gb:
            print(json.dumps(m), f'MLX peak {peak:.2f} GB > --max-gb {a.max_gb}: stopping', flush=True); log.write(json.dumps(m) + '\n'); sys.exit(3)
        if (step + 1) % a.val_every == 0 or step + 1 == steps:
            m['val'] = round(val_loss(), 4)
            if m['val'] < best:
                best = m['val']; save('adapters.safetensors')
        log.write(json.dumps(m) + '\n'); log.flush()
        if step < 3 or (step + 1) % 10 == 0 or 'val' in m:
            print(json.dumps(m), flush=True)
    if best == math.inf:
        save('adapters.safetensors')
    print(json.dumps({'done': steps, 'best_val': best, 'minutes': round((time.time() - t0) / 60, 1), 'peak_gb': round(mx.get_peak_memory() / 1e9, 2)}), flush=True)


if __name__ == '__main__':
    main()
