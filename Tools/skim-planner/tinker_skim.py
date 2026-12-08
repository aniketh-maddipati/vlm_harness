#!/usr/bin/env python3
"""Skim's planner LoRA on Tinker: SFT on gen.mjs's train.jsonl, and the held rows through Tinker's sampler.

    TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" python Tools/skim-planner/tinker_skim.py train --run k1
    TINKER_API_KEY=... python Tools/skim-planner/tinker_skim.py sample --name before-tinker-base            # the untrained base
    TINKER_API_KEY=... python Tools/skim-planner/tinker_skim.py sample --name k1 --sampler tinker://…

Text only, all of it made up (gen.mjs): the brief for an invented shoot, a typed sentence, the steps. No owner shoot, file name,
path or pixel. The held rows are sampled, never trained on. The key comes from the environment only and is never printed.
Guards (the conventions of Tools/ask-planner): ~/LuminaEvidence/.tests-off stops it before it starts and between steps; a run
estimated over --max-usd ($5) is refused; nothing starts once the task's ledger (ledger.jsonl) plus the estimate passes --task-usd
($20). Costs are estimates from token counts at PRICE. Evidence: ~/LuminaEvidence/skim-planner/.
"""
import argparse, json, os, random, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/skim-planner'
HERE = Path(__file__).resolve().parent
OFF = Path.home() / 'LuminaEvidence/.tests-off'
PRICE = {'train': 0.737, 'prefill': 0.33, 'sample': 1.005}  # USD per million tokens, Qwen3.5-4B (Tools/ask-planner/train.py)
LEDGER = EV / 'ledger.jsonl'


def spent():
    return sum(json.loads(l).get('usd', 0) for l in open(LEDGER)) if LEDGER.exists() else 0.0


def ledger(what, usd, **more):
    EV.mkdir(parents=True, exist_ok=True)
    with open(LEDGER, 'a') as f:
        f.write(json.dumps(dict(at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), what=what, usd=round(usd, 3), **more)) + '\n')


def guard(est, a):
    if OFF.exists():
        sys.exit('~/LuminaEvidence/.tests-off is present: not starting')
    if not os.environ.get('TINKER_API_KEY'):
        sys.exit('TINKER_API_KEY is not set (read it from Keychain into this process only)')
    s = spent()
    print(f'estimate ${est:.2f} · spent on this task so far ${s:.2f} · caps ${a.max_usd} a run, ${a.task_usd} in all', flush=True)
    if est > a.max_usd:
        sys.exit(f'estimated ${est:.2f} > --max-usd {a.max_usd}: not starting')
    if s + est > a.task_usd:
        sys.exit(f'${s:.2f} spent + ${est:.2f} would pass the task cap ${a.task_usd}: stopping here')


def held_eval(client, ren, name, prompts, workers=32, max_tokens=200):
    """The held rows through a sampling client (greedy, no thinking) → eval/<name>.preds.jsonl, scored by score.mjs."""
    import tinker
    from tinker_cookbook import renderers
    rows = [json.loads(l) for l in open(prompts) if l.strip()]
    params = tinker.SamplingParams(max_tokens=max_tokens, temperature=0.0, stop=ren.get_stop_sequences())
    tok = {'prefill': 0, 'sample': 0}

    def one(r):
        mi = ren.build_generation_prompt([{'role': 'system', 'content': r['system']}, {'role': 'user', 'content': r['user'][:400]}])
        t = time.perf_counter()
        try:
            res = client.sample(prompt=mi, num_samples=1, sampling_params=params).result(timeout=180)
            toks = res.sequences[0].tokens
            tok['prefill'] += mi.length; tok['sample'] += len(toks)
            return {'id': r['id'], 'text': renderers.get_text_content(ren.parse_response(toks)[0]), 'ms': 0, 'tinker_ms': (time.perf_counter() - t) * 1000}
        except Exception as e:
            return {'id': r['id'], 'text': '', 'err': repr(e)[:200], 'ms': 0}

    (EV / 'eval').mkdir(parents=True, exist_ok=True)
    out = EV / 'eval' / f'{name}.preds.jsonl'
    with ThreadPoolExecutor(workers) as ex:
        preds = list(ex.map(one, rows))
    out.write_text(''.join(json.dumps(p) + '\n' for p in preds))
    r = subprocess.run(['node', str(HERE / 'score.mjs'), '--preds', str(out), '--held', str(prompts), '--sentences', str(Path(prompts).parent / 'held-sentences.jsonl')], capture_output=True, text=True)
    if r.returncode:
        sys.exit('score.mjs failed: ' + r.stderr[-400:])
    s = json.loads((EV / 'eval' / f'{name}.score.json').read_text())
    usd = tok['prefill'] / 1e6 * PRICE['prefill'] + tok['sample'] / 1e6 * PRICE['sample']
    t = s['table'][0]
    return {'n': t['n'], 'ok': t['ok_pct'], 'exact': t['exact_pct'], 'unsafe': t['unsafe'], 'sentences': s['sentences'], 'errors': sum(1 for p in preds if p.get('err')), 'usd': round(usd, 3)}, r.stdout


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['train', 'sample'])
    ap.add_argument('--run'); ap.add_argument('--name'); ap.add_argument('--sampler')
    ap.add_argument('--model', default='Qwen/Qwen3.5-4B')
    ap.add_argument('--renderer', default='qwen3_5_disable_thinking')
    ap.add_argument('--data', default=str(EV / 'data'))
    ap.add_argument('--rank', type=int, default=32)
    ap.add_argument('--lr', type=float, default=None)
    ap.add_argument('--batch', type=int, default=16)
    ap.add_argument('--epochs', type=int, default=2)
    ap.add_argument('--max-usd', type=float, default=5)
    ap.add_argument('--task-usd', type=float, default=20)
    ap.add_argument('--seed', type=int, default=0)
    ap.add_argument('--from-state', default=None, help='train: go on from a saved Tinker state (a second round)')
    ap.add_argument('--extra', default=None, help='train: more chat rows (expand_check.mjs); the epoch is these plus --replay rows of train.jsonl')
    ap.add_argument('--replay', type=int, default=600)
    a = ap.parse_args()
    held = Path(a.data) / 'held.jsonl'
    held_chars = sum(len(json.loads(l)['system']) + len(json.loads(l)['user']) for l in open(held))
    held_est = held_chars / 3.6 / 1e6 * PRICE['prefill'] + 0.03

    if a.cmd == 'sample':
        guard(held_est, a)
        import tinker
        from tinker_cookbook import renderers
        from tinker_cookbook.tokenizer_utils import get_tokenizer
        ren = renderers.get_renderer(a.renderer, get_tokenizer(a.model))
        sc = tinker.ServiceClient()
        c = sc.create_sampling_client(model_path=a.sampler) if a.sampler else sc.create_sampling_client(base_model=a.model)
        c = c.result() if hasattr(c, 'result') and not hasattr(c, 'sample') else c
        h, table = held_eval(c, ren, a.name, held)
        ledger('sample ' + a.name, h['usd'], held=h)
        print(table); print(json.dumps(h))
        return

    import tinker
    from tinker_cookbook import renderers, hyperparam_utils
    from tinker_cookbook.supervised.data import conversation_to_datum
    from tinker_cookbook.supervised.common import compute_mean_nll
    from tinker_cookbook.tokenizer_utils import get_tokenizer
    out = EV / 'runs' / a.run
    if out.exists() and any(out.iterdir()):
        sys.exit(f'{out} exists: pick another --run')
    ren = renderers.get_renderer(a.renderer, get_tokenizer(a.model))
    lr = a.lr or hyperparam_utils.get_lr(a.model)
    load = lambda f: [conversation_to_datum(json.loads(l)['messages'], ren, 2048, renderers.TrainOnWhat.LAST_ASSISTANT_MESSAGE) for l in open(Path(a.data) / f) if l.strip()]
    train, val = load('train.jsonl'), load('val.jsonl')
    if a.extra:
        x = [conversation_to_datum(json.loads(l)['messages'], ren, 2048, renderers.TrainOnWhat.LAST_ASSISTANT_MESSAGE) for l in open(os.path.expanduser(a.extra)) if l.strip()]
        train = x + random.Random(a.seed + 1).sample(train, min(a.replay, len(train)))
    ntok = lambda L: sum(d.model_input.length for d in L)
    per = len(train) // a.batch
    steps = per * a.epochs
    est = (ntok(train) / len(train) * a.batch * steps + ntok(val) * a.epochs) / 1e6 * PRICE['train'] + held_est * a.epochs
    print(f'{a.model} · {a.renderer} · rank {a.rank} · lr {lr:.2e} · batch {a.batch} · {steps} steps ({a.epochs} epochs of {len(train)} rows) · val {len(val)}', flush=True)
    guard(est, a)
    out.mkdir(parents=True, exist_ok=True)
    (out / 'config.json').write_text(json.dumps(dict(vars(a), lr=lr, steps=steps, train_rows=len(train), est_usd=round(est, 2), price=PRICE), indent=1))

    sc = tinker.ServiceClient()
    tc = sc.create_training_client_from_state(a.from_state) if a.from_state else sc.create_lora_training_client(base_model=a.model, rank=a.rank)
    tc = tc.result() if hasattr(tc, 'result') else tc
    rng, order, used, usd_eval, t0 = random.Random(a.seed), [], 0, 0.0, time.time()
    log, saved = open(out / 'metrics.jsonl', 'w'), []

    def val_nll():
        fs = [(i, tc.forward(val[i:i + 64], loss_fn='cross_entropy')) for i in range(0, len(val), 64)]
        lps, ws = [], []
        for i, f in fs:
            lps += [x['logprobs'] for x in f.result().loss_fn_outputs]; ws += [d.loss_fn_inputs['weights'] for d in val[i:i + 64]]
        return compute_mean_nll(lps, ws)

    def submit(step):
        nonlocal order
        if not order:
            order = list(range(len(train))); rng.shuffle(order)
        idx, order = order[:a.batch], order[a.batch:]
        b = [train[i] for i in idx]
        cur = lr * max(0.05, 1 - step / steps)
        return b, cur, tc.forward_backward(b, loss_fn='cross_entropy'), tc.optim_step(tinker.AdamParams(learning_rate=cur, beta1=0.9, beta2=0.95, eps=1e-8))

    try:
        nxt = submit(0)
        for step in range(steps):
            if OFF.exists():
                print('.tests-off appeared: stopping', flush=True); break
            b, cur, fb, op = nxt
            end = (step + 1) % per == 0  # an epoch ends: the next step waits for the checkpoint and the held score
            nxt = submit(step + 1) if step + 1 < steps and not end else None
            r = fb.result(); op.result()
            used += ntok(b)
            m = {'step': step, 'lr': cur, 'train_nll': compute_mean_nll([x['logprobs'] for x in r.loss_fn_outputs], [d.loss_fn_inputs['weights'] for d in b]), 'tokens': used, 's': round(time.time() - t0, 1)}
            if end:
                e = (step + 1) // per
                m['val_nll'] = val_nll(); used += ntok(val)
                m['sampler'] = tc.save_weights_for_sampler(f'{a.run}-e{e}').result().path
                m['state'] = tc.save_state(f'{a.run}-e{e}-state').result().path
                hc = sc.create_sampling_client(model_path=m['sampler']); hc = hc.result() if hasattr(hc, 'result') and not hasattr(hc, 'sample') else hc
                m['held'], table = held_eval(hc, ren, f'{a.run}-e{e}', held); usd_eval += m['held']['usd']
                saved.append({'epoch': e, 'sampler': m['sampler'], 'state': m['state'], 'held': m['held'], 'val_nll': m['val_nll']})
                (out / 'result.json').write_text(json.dumps({'epochs': saved, 'tokens': used}, indent=1))
                print(table, flush=True)
                if step + 1 < steps:
                    nxt = submit(step + 1)
            log.write(json.dumps(m) + '\n'); log.flush()
            if step % 10 == 0 or end:
                print(json.dumps({k: (round(v, 4) if isinstance(v, float) else v) for k, v in m.items() if k not in ('sampler', 'state')}), flush=True)
    finally:
        usd = used / 1e6 * PRICE['train'] + usd_eval
        ledger('train ' + a.run, usd, tokens=used, minutes=round((time.time() - t0) / 60, 1), epochs=[{k: s[k] for k in ('epoch', 'held')} for s in saved])
        print(f'spent on this run ≈ ${usd:.2f} · task total ≈ ${spent():.2f}', flush=True)


if __name__ == '__main__':
    main()
