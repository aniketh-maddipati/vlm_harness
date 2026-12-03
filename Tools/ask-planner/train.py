#!/usr/bin/env python3
"""LoRA SFT of the ask planner on Tinker (text only: asks, state cards, programs; no photo, no pixel).

Reads prepare.mjs's train.jsonl / val.jsonl, trains a LoRA on a hosted base model, logs loss, tokens and an estimated cost
per step, and saves sampler weights at the end (and every --save-every steps). Evidence: <out>/<run>/.

    TINKER_API_KEY=... python Tools/ask-planner/train.py --run r1 --model Qwen/Qwen3.5-4B --epochs 3

The key comes from the environment only (read from Keychain by the caller); it is never printed or written.
Stops before starting if ~/LuminaEvidence/.tests-off exists, or if the estimated cost is over --max-usd.
"""
import argparse, json, math, os, random, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/ask-planner/tinker'
# USD per million tokens. Tinker bills tokens; these rates are the Qwen3.5-4B listing seen 2026-12-03 (third-party copy of
# thinkingmachines.ai/tinker/pricing). Costs reported here are estimates from token counts.
PRICE = {'train': 0.737, 'prefill': 0.33, 'sample': 1.005}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--run', required=True)
    ap.add_argument('--model', default='Qwen/Qwen3.5-4B')
    ap.add_argument('--renderer', default=None, help='default: the cookbook recommendation, no-thinking variant when there is one')
    ap.add_argument('--data', default=str(EV / 'data'))
    ap.add_argument('--rank', type=int, default=32)
    ap.add_argument('--lr', type=float, default=None, help='default: tinker_cookbook.hyperparam_utils.get_lr(model)')
    ap.add_argument('--batch', type=int, default=32)
    ap.add_argument('--epochs', type=float, default=3)
    ap.add_argument('--max-steps', type=int, default=None)
    ap.add_argument('--eval-every', type=int, default=20)
    ap.add_argument('--save-every', type=int, default=0)
    ap.add_argument('--max-usd', type=float, default=20)
    ap.add_argument('--held-every', type=int, default=0, help='score the 300 held asks every N steps (heldeval.py; sampled, never trained on)')
    ap.add_argument('--patience', type=int, default=2, help='with --held-every: stop after this many evals without a better program %%')
    ap.add_argument('--seed', type=int, default=0)
    a = ap.parse_args()
    if (Path.home() / 'LuminaEvidence/.tests-off').exists():
        sys.exit('~/LuminaEvidence/.tests-off is present: not starting')
    if not os.environ.get('TINKER_API_KEY'):
        sys.exit('TINKER_API_KEY is not set (read it from Keychain into this process only)')

    import tinker
    from tinker_cookbook import model_info, renderers, hyperparam_utils
    from tinker_cookbook.supervised.data import conversation_to_datum
    from tinker_cookbook.supervised.common import compute_mean_nll
    from tinker_cookbook.tokenizer_utils import get_tokenizer

    out = EV / 'runs' / a.run
    if out.exists() and any(out.iterdir()):
        sys.exit(f'{out} exists: pick another --run')
    out.mkdir(parents=True, exist_ok=True)
    rn = a.renderer or model_info.get_recommended_renderer_name(a.model)
    if not a.renderer:
        alt = model_info.get_model_attributes(a.model).recommended_renderers if hasattr(model_info, 'get_model_attributes') else ()
        for r in alt or ():
            if 'disable_thinking' in r:
                rn = r
    tok = get_tokenizer(a.model)
    ren = renderers.get_renderer(rn, tok)
    lr = a.lr or hyperparam_utils.get_lr(a.model)
    load = lambda f: [json.loads(l) for l in open(Path(a.data) / f) if l.strip()]
    train = [conversation_to_datum(r['messages'], ren, 2048, renderers.TrainOnWhat.LAST_ASSISTANT_MESSAGE) for r in load('train.jsonl')]
    val = [conversation_to_datum(r['messages'], ren, 2048, renderers.TrainOnWhat.LAST_ASSISTANT_MESSAGE) for r in load('val.jsonl')]
    ntok = lambda L: sum(d.model_input.length for d in L)
    per_epoch = len(train) // a.batch
    steps = min(a.max_steps or 10**9, int(per_epoch * a.epochs))
    est_tokens = ntok(train) / len(train) * a.batch * steps + ntok(val) * (steps // a.eval_every + 1)
    est = est_tokens / 1e6 * PRICE['train']
    cfg = dict(vars(a), renderer=rn, lr=lr, steps=steps, train_rows=len(train), val_rows=len(val),
               prompt_tokens_p50=sorted(d.model_input.length for d in train)[len(train) // 2],
               est_tokens=int(est_tokens), est_usd=round(est, 2), price=PRICE)
    (out / 'config.json').write_text(json.dumps(cfg, indent=1))
    print(f'{a.model} · {rn} · rank {a.rank} · lr {lr:.2e} · batch {a.batch} · {steps} steps · ~{est_tokens/1e6:.2f}M tokens · est ${est:.2f}', flush=True)
    if est > a.max_usd:
        sys.exit(f'estimated ${est:.2f} > --max-usd {a.max_usd}: ask first')

    sc = tinker.ServiceClient()
    tc = sc.create_lora_training_client(base_model=a.model, rank=a.rank)
    tc = tc.result() if hasattr(tc, 'result') else tc
    rng = random.Random(a.seed)
    order, log, used, t0 = [], open(out / 'metrics.jsonl', 'w'), 0, time.time()
    best = [-1.0, -1, None, 0]  # held program %, step, sampler, evals since it last improved
    best_state = [None]
    from heldeval import held_eval

    def val_nll():
        fs = [tc.forward(val[i:i + 64], loss_fn='cross_entropy') for i in range(0, len(val), 64)]
        lps, ws = [], []
        for i, f in zip(range(0, len(val), 64), fs):
            r = f.result()
            lps += [x['logprobs'] for x in r.loss_fn_outputs]
            ws += [d.loss_fn_inputs['weights'] for d in val[i:i + 64]]
        return compute_mean_nll(lps, ws)

    def submit(step):
        nonlocal order
        if not order:
            order = list(range(len(train)))
            rng.shuffle(order)
        idx, order = order[:a.batch], order[a.batch:]
        batch = [train[i] for i in idx]
        cur = lr * max(0.0, 1 - step / steps)
        fb = tc.forward_backward(batch, loss_fn='cross_entropy')
        op = tc.optim_step(tinker.AdamParams(learning_rate=cur, beta1=0.9, beta2=0.95, eps=1e-8))
        return batch, cur, fb, op

    # pipelined: step k+1 is queued on Tinker before step k's result is read (the server runs them in order)
    nxt = submit(0)
    for step in range(steps):
        if (Path.home() / 'LuminaEvidence/.tests-off').exists():
            print('.tests-off appeared: stopping', flush=True)
            break
        batch, cur, fb, op = nxt
        held_now = a.held_every and step and (step % a.held_every == 0 or step == steps - 1)
        evaluating = step % a.eval_every == 0 or step == steps - 1 or (a.save_every and step and step % a.save_every == 0) or held_now
        nxt = submit(step + 1) if step + 1 < steps and not evaluating else None
        r = fb.result(); op.result()
        nll = compute_mean_nll([x['logprobs'] for x in r.loss_fn_outputs], [d.loss_fn_inputs['weights'] for d in batch])
        used += ntok(batch)
        m = {'step': step, 'lr': cur, 'train_nll': nll, 'tokens': used, 'usd': round(used / 1e6 * PRICE['train'], 4), 's': round(time.time() - t0, 1)}
        if step % a.eval_every == 0 or step == steps - 1:
            m['val_nll'] = val_nll(); used += ntok(val); m['tokens'] = used
        if a.save_every and step and step % a.save_every == 0:
            m['sampler'] = tc.save_weights_for_sampler(f'{a.run}-{step:04d}').result().path
        if held_now:
            p_ = m.get('sampler') or tc.save_weights_for_sampler(f'{a.run}-{step:04d}').result().path
            hc = sc.create_sampling_client(model_path=p_); hc = hc.result() if not hasattr(hc, 'sample') else hc
            h = held_eval(hc, ren, f'{a.run}-{step:04d}'); m.update(sampler=p_, held=h); print(json.dumps({'step': step, 'held': h}), flush=True)
            if h['program'] > best[0]:  # a new best also keeps its training state: only states can be downloaded
                best[:] = [h['program'], step, p_, 0]; m['state'] = tc.save_state(f'{a.run}-{step:04d}-state').result().path; best_state[0] = m['state']
            else:
                best[3] += 1
            if best[3] >= a.patience:
                log.write(json.dumps(m) + '\n'); print(f'held program % stalled (best {best[0]} at step {best[1]}): stopping', flush=True); break
        if nxt is None and step + 1 < steps:
            nxt = submit(step + 1)
        log.write(json.dumps(m) + '\n'); log.flush()
        if 'val_nll' in m or step % 10 == 0:
            print(json.dumps(m), flush=True)

    path = tc.save_weights_for_sampler(f'{a.run}-final').result().path
    state = tc.save_state(f'{a.run}-final-state').result().path
    res = {'best_held': {'program': best[0], 'step': best[1], 'sampler': best[2], 'state': best_state[0]}, 'sampler': path, 'state': state, 'tokens': used, 'usd_est': round(used / 1e6 * PRICE['train'], 2), 'minutes': round((time.time() - t0) / 60, 1)}
    (out / 'result.json').write_text(json.dumps(res, indent=1))
    print(json.dumps(res), flush=True)


if __name__ == '__main__':
    main()
