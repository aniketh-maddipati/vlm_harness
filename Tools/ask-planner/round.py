#!/usr/bin/env python3
"""One automatic training round of the ask planner on Tinker, from the owner's own asks (approved 2026-12-03; automatic
rounds stop at $50 total, counted from the $15.30 spent before them, per the Tinker console).

    TINKER_API_KEY=... python Tools/ask-planner/round.py --file ~/LuminaEvidence/asks/ready-3.jsonl [--dry-run]

1. Refuses when ~/LuminaEvidence/.tests-off or ~/LuminaEvidence/loop/rounds.off exists (also checked between training
   steps), when rounds/STOPPED exists, when another round runs (a lock), when the file holds any held-out ask (the file
   is refused whole, logged and skipped), or when it has fewer than 50 usable rows (left for a later, larger file).
   At $50 total: writes loop/inbox/rounds-stopped-<time>.json once and leaves rounds/STOPPED, which only the owner clears.
2. round_rows.mjs: kept / good / rephrase rows → chat rows (bad left out), each program validated, held / spare asks and
   their one-word neighbours dropped, so the held-out 300 stay unseen.
3. Train set = the new rows × --repeat + --replay rows drawn from the base train set (so the round doesn't forget).
   Estimated $ (training tokens + two held evals) must be ≤ --max-usd ($1; owner 2026-12-04, was $5) or nothing starts. Nor does it start while
   the Tinker credit left is under --max-usd: Tinker's API has no balance call, so the credit is counted from
   rounds/credit.json ({"usd": 4.70, "at": "2026-12-04T03:55:00Z"}, UTC, the console's balance; rewrite it after a top-up) minus the
   rounds the ledger has after that date. It logs "waiting for credit" to rounds/rounds.log and leaves the file for later
   (a round that runs out of credit mid-way wastes what it spent).
4. LoRA SFT from the current model's Tinker state (rounds/current.json; first round: s1-r16), one pass, lr --lr.
5. Held 300 scored after (heldeval.py), then through gate.mjs --meaning; adopted only if the gated program % is higher than
   the current model's and gated unsafe is not higher. The adopted state is saved; --local also downloads the LoRA,
   merges it into the local base, converts it to 4-bit MLX in mlx/round-<n>-4bit and points mlx/current at it.
6. One line appended to rounds/ledger.jsonl, printed, and written to loop/inbox/round-<n>.json (live-loop forwards it).
Text only: asks, the planner card (handles, counts, words) and programs. The key comes from the environment only.
"""
import argparse, fcntl, json, os, random, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/ask-planner/tinker'
HERE = Path(__file__).resolve().parent
RD = EV / 'rounds'
LOOP = Path.home() / 'LuminaEvidence/loop'
OFF = [Path.home() / 'LuminaEvidence/.tests-off', LOOP / 'rounds.off']
PRICE = {'train': 0.737, 'prefill': 0.33, 'sample': 1.005}
SPENT_BEFORE_ROUNDS = 15.30  # Tinker console, usage page 2026-12-04: $14.26 tokens + $1.04 storage (the session estimate was $13.9)
FIRST = {'name': 's1-r16', 'state': 'tinker://01a97df9-7182-5f6c-bfb2-16bbd79476eb:train:0/weights/s1-r16-lr34-final-state',
         'held_gated': {'program': 51.3, 'unsafe': 6}, 'mlx': str(EV / 'mlx/s1-r16-4bit')}


def node(*a):
    r = subprocess.run(['node', *map(str, a)], capture_output=True, text=True)
    if r.returncode: sys.exit(f'node {a[0]} failed: {r.stderr[-400:]}')
    return r.stdout


def gated_score(name, preds):
    g = EV / 'eval' / f'{name}-m.jsonl'
    node(HERE / 'gate.mjs', '--in', preds, '--out', g, '--meaning')
    node(HERE.parent / 'askplan/eval.mjs', '--runner', 'pred', '--file', g, '--model', f'{name}-m', '--out', EV / 'eval')
    s = json.loads(sorted((EV / 'eval').glob(f'pred-{name}-m-held-*.json'))[-1].read_text())['all']
    return {'program': s['program'], 'intent': s['intent'], 'unsafe': s['unsafe']}


def off():
    return next((str(f) for f in OFF if f.exists()), None)


def credit_left(past):
    """Tinker credit left: rounds/credit.json (the console's balance on a date) minus the rounds after that date."""
    f = RD / 'credit.json'
    c = json.loads(f.read_text()) if f.exists() else {'usd': 4.70, 'at': '2026-12-04T03:55:00Z'}  # UTC, as the ledger's 'at'
    return c['usd'] - sum(r.get('usd', 0) for r in past if r.get('at', '9999') >= c['at'])


def inbox(name, obj):
    (LOOP / 'inbox').mkdir(parents=True, exist_ok=True)
    (LOOP / 'inbox' / name).write_text(json.dumps(dict(at=time.strftime('%Y-%m-%dT%H:%M:%S%z'), **obj)) + '\n')


def stop(spent, why):
    """At the cap: the inbox note once, and the STOPPED marker nothing but the owner clears."""
    if not (RD / 'STOPPED').exists():
        (RD / 'STOPPED').write_text(json.dumps({'spent': round(spent, 2), 'why': why}) + '\n')
        inbox(f"rounds-stopped-{time.strftime('%Y%m%d-%H%M%S')}.json", {'spent': round(spent, 2), 'why': why})
    sys.exit(why)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True)
    ap.add_argument('--min-rows', type=int, default=50)
    ap.add_argument('--repeat', type=int, default=3)
    ap.add_argument('--replay', type=int, default=300)
    ap.add_argument('--lr', type=float, default=1e-4)
    ap.add_argument('--batch', type=int, default=16)
    ap.add_argument('--max-usd', type=float, default=1)  # owner 2026-12-04: use the $4.70 left; rounds estimate ~$0.2
    ap.add_argument('--stop-usd', type=float, default=50)
    ap.add_argument('--local', action='store_true', help='on adoption: download, merge, 4-bit MLX, point mlx/current at it')
    ap.add_argument('--dry-run', action='store_true', help='rows and the estimate only, no Tinker call')
    a = ap.parse_args()
    if off():
        sys.exit(f'{off()} is present: not starting')
    RD.mkdir(parents=True, exist_ok=True)
    if (RD / 'STOPPED').exists():
        sys.exit('rounds/STOPPED is present: automatic rounds are stopped until the owner removes it')
    lock = open(RD / '.lock', 'w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        sys.exit('another round is running')
    ledger = RD / 'ledger.jsonl'
    past = [json.loads(l) for l in open(ledger)] if ledger.exists() else []
    spent = SPENT_BEFORE_ROUNDS + sum(r.get('usd', 0) for r in past)
    if spent >= a.stop_usd:
        stop(spent, f'spend ${spent:.2f} ≥ ${a.stop_usd}: automatic rounds stop here')
    n = len(past) + 1
    held = node(HERE / 'round_rows.mjs', '--in', a.file, '--held-check').strip().splitlines()[-1]
    if held != 'held 0':
        with open(RD / 'refused.jsonl', 'a') as f:
            f.write(json.dumps({'at': time.strftime('%Y-%m-%dT%H:%M:%S'), 'file': str(a.file), 'why': held}) + '\n')
        print(f'REFUSED {a.file}: {held} (held-out asks in the file)', flush=True); sys.exit(4)
    out = RD / f'round-{n}'; out.mkdir(exist_ok=True)
    stats = json.loads(node(HERE / 'round_rows.mjs', '--in', a.file, '--out', out / 'new.jsonl', '--seen', RD / 'trained.txt').strip().splitlines()[-1])
    new = [json.loads(l) for l in open(out / 'new.jsonl') if l.strip()]
    if len(new) < a.min_rows:
        sys.exit(f'{len(new)} usable rows < {a.min_rows}: no round yet ({stats})')
    base = [json.loads(l) for l in open(EV / 'data2/train.jsonl') if l.strip()]
    rng = random.Random(n)
    mix = new * a.repeat + rng.sample(base, min(a.replay, len(base)))
    rng.shuffle(mix)
    (out / 'train.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in mix))
    cur = json.loads((RD / 'current.json').read_text()) if (RD / 'current.json').exists() else FIRST
    est_tok = sum(len(json.dumps(r['messages'])) for r in mix) / 3.2  # ≈ chars per Qwen token on these prompts
    est = est_tok / 1e6 * PRICE['train'] + 0.06  # + one held eval
    line = {'round': n, 'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'file': str(a.file), 'rows': stats, 'train_rows': len(mix), 'from': cur['name'], 'est_usd': round(est, 2), 'spent_before': round(spent, 2)}
    print(json.dumps(line), flush=True)
    if est > a.max_usd:
        sys.exit(f'estimate ${est:.2f} > ${a.max_usd}: not starting')
    left = credit_left(past)
    if left < a.max_usd:
        msg = f'waiting for credit: ${left:.2f} left on Tinker < --max-usd ${a.max_usd} (rounds/credit.json; the owner tops up): not starting'
        with open(RD / 'rounds.log', 'a') as f:
            f.write(time.strftime('%Y-%m-%dT%H:%M:%S') + ' ' + str(a.file) + ' ' + msg + '\n')
        sys.exit(msg)
    if spent + est > a.stop_usd:
        stop(spent, f'spend ${spent:.2f} + this round ${est:.2f} would pass ${a.stop_usd}: automatic rounds stop here')
    if a.dry_run:
        return
    if not os.environ.get('TINKER_API_KEY'):
        sys.exit('TINKER_API_KEY is not set (read it from Keychain into this process only)')

    import tinker
    from tinker_cookbook import renderers
    from tinker_cookbook.supervised.data import conversation_to_datum
    from tinker_cookbook.supervised.common import compute_mean_nll
    from tinker_cookbook.tokenizer_utils import get_tokenizer
    from heldeval import held_eval
    ren = renderers.get_renderer('qwen3_5_disable_thinking', get_tokenizer('Qwen/Qwen3.5-4B'))
    data = [conversation_to_datum(r['messages'], ren, 2048, renderers.TrainOnWhat.LAST_ASSISTANT_MESSAGE) for r in mix]
    sc = tinker.ServiceClient()
    tc = sc.create_training_client_from_state(cur['state']); tc = tc.result() if hasattr(tc, 'result') else tc
    t0, used, steps = time.time(), 0, (len(data) + a.batch - 1) // a.batch
    for s in range(steps):
        if off():
            sys.exit(f'{off()} appeared: stopping')
        b = data[s * a.batch:(s + 1) * a.batch]
        fb = tc.forward_backward(b, loss_fn='cross_entropy')
        op = tc.optim_step(tinker.AdamParams(learning_rate=a.lr * (1 - s / steps), beta1=0.9, beta2=0.95, eps=1e-8))
        r = fb.result(); op.result(); used += sum(d.model_input.length for d in b)
        if s % 10 == 0 or s == steps - 1:
            print(json.dumps({'step': s, 'nll': round(compute_mean_nll([x['logprobs'] for x in r.loss_fn_outputs], [d.loss_fn_inputs['weights'] for d in b]), 4)}), flush=True)
    name = f'round-{n}'
    sampler = tc.save_weights_for_sampler(name).result().path
    hc = sc.create_sampling_client(model_path=sampler); hc = hc.result() if not hasattr(hc, 'sample') else hc
    raw = held_eval(hc, ren, name)
    after = gated_score(name, EV / 'eval' / f'{name}.jsonl')
    usd = used / 1e6 * PRICE['train'] + raw['eval_usd']
    before = cur['held_gated']
    adopt = after['program'] > before['program'] and after['unsafe'] <= before['unsafe']
    line.update(usd=round(usd, 2), before=before, after=after, raw=raw, adopted=adopt, minutes=round((time.time() - t0) / 60, 1))
    if adopt:
        state = tc.save_state(f'{name}-state').result().path
        new_cur = {'name': name, 'state': state, 'sampler': sampler, 'held_gated': after}
        if a.local:
            new_cur['mlx'] = local_build(name, state)
        (RD / 'current.json').write_text(json.dumps(new_cur, indent=1))
        with open(RD / 'trained.txt', 'a') as f:  # the ready files are rolling sets: these rows don't count as new again
            f.write((out / 'new.keys').read_text())
        line['state'] = state
    with open(ledger, 'a') as f:
        f.write(json.dumps(line) + '\n')
    inbox(f'round-{n}.json', {'round': n, 'file': str(a.file), 'usd': line['usd'], 'total': round(spent + usd, 2), 'adopted': adopt, 'before': before, 'after': after})
    print('ROUND ' + json.dumps({k: line[k] for k in ('round', 'train_rows', 'before', 'after', 'adopted', 'usd')}) + f' · total ${spent + usd:.2f}', flush=True)
    if spent + usd >= a.stop_usd:
        stop(spent + usd, f'spend ${spent + usd:.2f} reached ${a.stop_usd}: automatic rounds stop here')


def local_build(name, state):
    """Download the adopted LoRA, merge it into the local base, 4-bit MLX, and point mlx/current at it (the bf16 merge is deleted)."""
    import re, shutil
    from tinker_cookbook import weights
    # the merge holds the 4B in bf16 on the CPU (~9 GB): only while the Mac has room and no test suite runs
    free = int(re.search(r'(\d+)%', subprocess.run(['memory_pressure'], capture_output=True, text=True).stdout.splitlines()[-1]).group(1))
    busy = '[guard]' in subprocess.run(['python3', str(HERE.parent.parent / 'Scripts/test_guard.py'), 'status'], capture_output=True, text=True).stdout
    if free < 50 or busy:
        return f'deferred (memory free {free} %, suites running: {busy})'

    lora, merged, mlx = EV / f'hf/lora-{name}', EV / f'merged/{name}-bf16', EV / f'mlx/{name}-4bit'
    weights.download(tinker_path=state, output_dir=str(lora))
    weights.build_hf_model(base_model=str(EV / 'hf/Qwen3.5-4B'), adapter_path=str(lora), output_path=str(merged), dtype='bfloat16', device='cpu')
    subprocess.run([str(Path.home() / 'LuminaEvidence/venv-coreml/bin/python'), '-m', 'mlx_lm', 'convert', '--hf-path', str(merged),
                    '--mlx-path', str(mlx), '-q', '--q-bits', '4'], check=True, env=dict(os.environ, HF_HUB_OFFLINE='1'))
    shutil.rmtree(merged)
    cur = EV / 'mlx/current'
    if cur.is_symlink() or cur.exists():
        cur.unlink()
    cur.symlink_to(mlx)
    lms = Path.home() / '.lmstudio/bin/lms'  # the app's warm loads ask-planner-current (→ mlx/current) only when nothing is loaded
    if lms.exists():
        subprocess.run([str(lms), 'unload', 'ask-planner'], capture_output=True)
    return str(mlx)


if __name__ == '__main__':
    main()
