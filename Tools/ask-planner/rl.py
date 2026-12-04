#!/usr/bin/env python3
"""RL after SFT for the ask planner on Tinker (GRPO-style, text only).

Starts from an SFT run's saved state (train.py result.json `state`), samples a group of programs per train prompt,
scores each with reward.mjs (the data set's checker + the eval's scoring: exact program +1, unsafe change −1, invalid
−0.5, partial = step F1), centres the rewards per group and takes an importance-sampling step. Prompts are train rows only
(train.jsonl, or --prompt-file with --only-prefix x. for the generated rewordings the SFT model hasn't seen; never val,
held or spare). Rows the SFT model already always gets right give zero advantage and are skipped
by the maths, so the steps go to the rows it gets wrong.

    TINKER_API_KEY=... python Tools/ask-planner/rl.py --run rl1 --from-run r1-q35-4b --steps 40

Evidence: ~/LuminaEvidence/ask-planner/tinker/runs/<run>/ (metrics.jsonl, result.json). Stops on .tests-off and over --max-usd.
"""
import argparse, json, os, random, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/ask-planner/tinker'
HERE = Path(__file__).resolve().parent
PRICE = {'train': 0.737, 'prefill': 0.33, 'sample': 1.005}  # USD / M tokens, see train.py


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--run', required=True)
    ap.add_argument('--from-run', required=True, help='an SFT run under runs/ with result.json')
    ap.add_argument('--model', default='Qwen/Qwen3.5-4B')
    ap.add_argument('--renderer', default='qwen3_5_disable_thinking')
    ap.add_argument('--steps', type=int, default=40)
    ap.add_argument('--prompts', type=int, default=32, help='prompts per step')
    ap.add_argument('--group', type=int, default=8)
    ap.add_argument('--lr', type=float, default=2e-5)
    ap.add_argument('--temp', type=float, default=1.0)
    ap.add_argument('--max-tokens', type=int, default=256)
    ap.add_argument('--max-usd', type=float, default=10)
    ap.add_argument('--save-every', type=int, default=10)
    ap.add_argument('--seed', type=int, default=0)
    ap.add_argument('--prompt-file', default=str(EV / 'data/train.jsonl'), help='chat rows (prepare.mjs train.jsonl format)')
    ap.add_argument('--held-every', type=int, default=10, help='score the 300 held asks every N steps (heldeval.py); 0 = off')
    ap.add_argument('--patience', type=int, default=2, help='stop after this many held evals without a better program %%')
    ap.add_argument('--only-prefix', default='', help='use only prompt ids with this prefix (x. = generated rows)')
    ap.add_argument('--extra', default=None, help='generated rows for the reward (check_extra.mjs output)')
    a = ap.parse_args()
    if (Path.home() / 'LuminaEvidence/.tests-off').exists():
        sys.exit('~/LuminaEvidence/.tests-off is present: not starting')
    import tinker, torch
    from tinker import types
    from tinker.types.tensor_data import TensorData
    from tinker_cookbook import renderers
    from tinker_cookbook.tokenizer_utils import get_tokenizer

    out = EV / 'runs' / a.run
    if out.exists() and any(out.iterdir()):
        sys.exit(f'{out} exists: pick another --run')
    out.mkdir(parents=True)
    src = json.loads((EV / 'runs' / a.from_run / 'result.json').read_text())
    (out / 'config.json').write_text(json.dumps(dict(vars(a), from_state=src['state']), indent=1))
    tok = get_tokenizer(a.model)
    ren = renderers.get_renderer(a.renderer, tok)
    rows = [r for r in (json.loads(l) for l in open(a.prompt_file) if l.strip()) if r['id'].startswith(a.only_prefix)]
    rng = random.Random(a.seed)
    rew = subprocess.Popen(['node', str(HERE / 'reward.mjs')] + (['--extra', a.extra] if a.extra else []), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)

    def score(rid, text):
        rew.stdin.write(json.dumps({'id': rid, 'text': text}) + '\n'); rew.stdin.flush()
        return json.loads(rew.stdout.readline())

    sc = tinker.ServiceClient()
    tc = sc.create_training_client_from_state(src['state'])
    tc = tc.result() if hasattr(tc, 'result') else tc
    params = types.SamplingParams(max_tokens=a.max_tokens, temperature=a.temp, stop=ren.get_stop_sequences())
    adam = types.AdamParams(learning_rate=a.lr, beta1=0.9, beta2=0.95, eps=1e-8)
    log, t0, usd, order = open(out / 'metrics.jsonl', 'w'), time.time(), 0.0, []
    best = [-1.0, -1, None, 0]  # held program %, step, sampler path, evals since it last improved
    best_state = [None]
    from heldeval import held_eval
    def tc_sampler(path_):
        c = sc.create_sampling_client(model_path=path_)
        return c.result() if not hasattr(c, 'sample') else c
    for step in range(a.steps):
        if (Path.home() / 'LuminaEvidence/.tests-off').exists():
            print('.tests-off appeared: stopping', flush=True); break
        if len(order) < a.prompts:
            order += rng.sample(range(len(rows)), len(rows))
        batch, order = [rows[i] for i in order[:a.prompts]], order[a.prompts:]
        smp = tc.save_weights_and_get_sampling_client()
        smp = smp.result() if hasattr(smp, 'result') and not hasattr(smp, 'sample') else smp
        prompts = [ren.build_generation_prompt(r['messages'][:2]) for r in batch]
        futs = [smp.sample(prompt=p, num_samples=a.group, sampling_params=params) for p in prompts]
        datums, R, n_prog, n_unsafe, n_invalid, pre, gen, tr = [], [], 0, 0, 0, 0, 0, 0
        for r, p, f in zip(batch, prompts, futs):
            res = f.result(); pre += p.length; seqs = res.sequences
            G = []
            for s in seqs:
                msg, _ = ren.parse_response(s.tokens)
                o = score(r['id'], renderers.get_text_content(msg))
                G.append(o['r']); gen += len(s.tokens)
                n_prog += bool(o.get('program')); n_unsafe += bool(o.get('unsafe')); n_invalid += not o.get('valid', False)
            mean = sum(G) / len(G); R.append(mean)
            if all(abs(g - mean) < 1e-9 for g in G):
                continue
            for s, g in zip(seqs, G):
                ob = p.length - 1
                mi = p.append(types.EncodedTextChunk(tokens=s.tokens[:-1]))
                tgt = [0] * ob + list(s.tokens)
                lp = [0.0] * ob + list(s.logprobs)
                adv = [0.0] * ob + [g - mean] * (mi.length - ob)
                datums.append(types.Datum(model_input=mi, loss_fn_inputs={
                    'target_tokens': TensorData.from_torch(torch.tensor(tgt)),
                    'logprobs': TensorData.from_torch(torch.tensor(lp)),
                    'advantages': TensorData.from_torch(torch.tensor(adv))}))
                tr += mi.length
        if datums:
            fb = tc.forward_backward(datums, loss_fn='importance_sampling'); op = tc.optim_step(adam)
            fb.result(); op.result()
        usd += pre / 1e6 * PRICE['prefill'] + gen / 1e6 * PRICE['sample'] + tr / 1e6 * PRICE['train']
        n = len(batch) * a.group
        m = {'step': step, 'reward': round(sum(R) / len(R), 4), 'program': round(n_prog / n, 3), 'unsafe': round(n_unsafe / n, 3),
             'invalid': round(n_invalid / n, 3), 'datums': len(datums), 'usd': round(usd, 3), 's': round(time.time() - t0, 1)}
        if a.held_every and (step % a.held_every == 0 or step == a.steps - 1):
            path_ = tc.save_weights_for_sampler(f'{a.run}-{step:04d}').result().path
            hs = tc_sampler(path_)
            h = held_eval(hs, ren, f'{a.run}-{step:04d}'); usd += h['eval_usd']
            m.update(sampler=path_, held=h)
            if h['program'] > best[0]:  # a new best also keeps its training state: only states can be downloaded
                best[:] = [h['program'], step, path_, 0]; m['state'] = tc.save_state(f'{a.run}-{step:04d}-state').result().path; best_state[0] = m['state']
            else:
                best[3] += 1
        elif a.save_every and step and step % a.save_every == 0:
            m['sampler'] = tc.save_weights_for_sampler(f'{a.run}-{step:04d}').result().path
        log.write(json.dumps(m) + '\n'); log.flush(); print(json.dumps(m), flush=True)
        if a.held_every and best[3] >= a.patience:
            print(f'held program % stalled for {a.patience} evals (best {best[0]} at step {best[1]}): stopping', flush=True); break
        if usd > a.max_usd:
            print(f'spent ~${usd:.2f} > --max-usd {a.max_usd}: stopping', flush=True); break
    path = tc.save_weights_for_sampler(f'{a.run}-final').result().path
    state = tc.save_state(f'{a.run}-final-state').result().path
    res = {'sampler': path, 'state': state, 'usd_est': round(usd, 2), 'minutes': round((time.time() - t0) / 60, 1),
           'best_held': {'program': best[0], 'step': best[1], 'sampler': best[2], 'state': best_state[0]}}
    (out / 'result.json').write_text(json.dumps(res, indent=1)); print(json.dumps(res), flush=True)
    rew.terminate()


if __name__ == '__main__':
    main()
