#!/usr/bin/env python3
"""One video round of the ask planner on Tinker: one planner for Photos and Video (coordinator, 2026-12-04).

Continues from the stills planner's current Tinker state (Tools/ask-planner rounds/current.json, else s1-r16), trains one
LoRA SFT pass on the video train rows (prepare.mjs, repeated) mixed with a replay of the stills train rows, then scores
BOTH held-out sets with the run's own sampler:
  - video held (data.jsonl split=held, never trained on) → Tools/videoeval/ask/eval.mjs --runner pred
  - stills held 300 → Tools/ask-planner/heldeval.py + gate.mjs --meaning, as round.py scores its rounds
The "before" scores come from the current state's sampler on the same prompts. Adopted only if video held program % is
higher and the stills gated program % is not lower and gated unsafe not higher. On adoption the state is written to
rounds/current.json (the stills rounds continue from it) and a ledger line is added; the local MLX build is left to
round.py --local (it unloads the app's planner).

--own (2026-12-07): the video planner as its own adapter. One adapter for both cost Stills each time Video learned
(video-r3: video 41.3 → 48.8 %, stills 51.7 → 49.0 %, unsafe 5 → 13, not adopted). With --own the round continues from
the video adapter's own state (videoeval/ask/tinker/current.json; the first time from the stills planner's current
state), trains on the video rows alone (no replay unless --replay says so), scores the video held set only, adopts when
its program % is higher and valid % not lower, and writes only its own current.json: the stills planner's state and
scores are not touched. The ledger still gets the round's dollars.

Text only: asks, a state card with names, and programs. No frame, clip or audio. The key comes from the environment
(read from Keychain by the caller), never printed:
    TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" ~/LuminaEvidence/venv-tinker/bin/python \
        Tools/videoeval/ask/tinker_round.py [--dry-run]
Stops before starting when ~/LuminaEvidence/.tests-off or loop/rounds.off exists, when the estimate is over --max-usd,
or when the credit left (rounds/credit.json minus the ledger) is under the estimate. Shares round.py's lock.
"""
import argparse, fcntl, json, os, random, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
AP = ROOT / 'Tools/ask-planner'
sys.path.insert(0, str(AP))
SEV = Path.home() / 'LuminaEvidence/ask-planner/tinker'          # the stills planner's evidence
RD = SEV / 'rounds'
VEV = Path.home() / 'LuminaEvidence/videoeval/ask'
VCUR = VEV / 'tinker/current.json'                               # --own: the video adapter's own state
OFF = [Path.home() / 'LuminaEvidence/.tests-off', Path.home() / 'LuminaEvidence/loop/rounds.off']
PRICE = {'train': 0.737, 'prefill': 0.33, 'sample': 1.005}
FIRST = {'name': 's1-r16', 'state': 'tinker://01a97df9-7182-5f6c-bfb2-16bbd79476eb:train:0/weights/s1-r16-lr34-final-state',
         'held_gated': {'program': 51.3, 'unsafe': 6}}


def node(*a):
    r = subprocess.run(['node', *map(str, a)], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f'node {a[0]} failed: {r.stderr[-400:]}')
    return r.stdout


def sample_all(client, ren, rows, out, workers=32, max_tokens=300):
    import tinker
    from tinker_cookbook import renderers
    params = tinker.SamplingParams(max_tokens=max_tokens, temperature=0.0, stop=ren.get_stop_sequences())
    tok = {'prefill': 0, 'sample': 0}

    def one(r):
        mi = ren.build_generation_prompt([{'role': 'system', 'content': r['system']}, {'role': 'user', 'content': r['user']}])
        t = time.perf_counter()
        try:
            res = client.sample(prompt=mi, num_samples=1, sampling_params=params).result(timeout=120)
            toks = res.sequences[0].tokens
            tok['prefill'] += mi.length; tok['sample'] += len(toks)
            return {'id': r['id'], 'text': renderers.get_text_content(ren.parse_response(toks)[0]), 'ms': (time.perf_counter() - t) * 1000}
        except Exception as e:
            return {'id': r['id'], 'text': '', 'err': repr(e)[:200], 'ms': 0}
    with ThreadPoolExecutor(workers) as ex:
        preds = list(ex.map(one, rows))
    Path(out).write_text(''.join(json.dumps(p) + '\n' for p in preds))
    return tok['prefill'] / 1e6 * PRICE['prefill'] + tok['sample'] / 1e6 * PRICE['sample']


def video_score(preds, name):
    rep = json.loads(node(HERE / 'eval.mjs', '--runner', 'pred', '--file', preds, '--name', name, '--split', 'held').strip().splitlines()[-1])
    return {k: rep[k] for k in ('program', 'intent', 'valid', 'ms_p50', 'ms_p95')}


def stills_score(client, ren, name):
    from heldeval import held_eval
    raw = held_eval(client, ren, name)
    g = SEV / 'eval' / f'{name}-m.jsonl'
    node(AP / 'gate.mjs', '--in', SEV / 'eval' / f'{name}.jsonl', '--out', g, '--meaning')
    node(ROOT / 'Tools/askplan/eval.mjs', '--runner', 'pred', '--file', g, '--model', f'{name}-m', '--out', SEV / 'eval')
    s = json.loads(sorted((SEV / 'eval').glob(f'pred-{name}-m-held-*.json'))[-1].read_text())['all']
    return {'program': s['program'], 'intent': s['intent'], 'unsafe': s['unsafe'], 'raw': raw}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--repeat', type=int, default=4, help='passes over the video train rows')
    ap.add_argument('--own', action='store_true', help="the video planner's own adapter: stills neither replayed, scored nor changed")
    ap.add_argument('--replay', type=int, default=None, help='stills train rows mixed in (data2/train.jsonl); default 600, with --own 0')
    ap.add_argument('--replay-multi', action='store_true', help='replay every multi-step stills row first (video-r1 made stills chains unsafe)')
    ap.add_argument('--lr', type=float, default=1e-4)
    ap.add_argument('--batch', type=int, default=16)
    ap.add_argument('--max-usd', type=float, default=5)
    ap.add_argument('--name', default=time.strftime('video-%Y%m%d-%H%M'))
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()
    if a.replay is None:
        a.replay = 0 if a.own else 600
    if any(f.exists() for f in OFF):
        sys.exit('tests-off / rounds.off present: not starting')
    lock = open(RD / '.lock', 'w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        sys.exit('a stills round is running: not starting')
    print(node(HERE / 'prepare.mjs').strip(), flush=True)
    vtrain = [json.loads(l) for l in open(VEV / 'tinker/train.jsonl') if l.strip()]
    vheld = [json.loads(l) for l in open(VEV / 'tinker/held.jsonl') if l.strip()]
    held_asks = {json.loads(l)['ask'].lower() for l in open(VEV / 'data.jsonl') if json.loads(l)['split'] == 'held'}
    assert not any(r['messages'][1]['content'].split('ASK: ')[-1].lower() in held_asks for r in vtrain), 'a held ask is in train'
    base = [json.loads(l) for l in open(SEV / 'data2/train.jsonl') if l.strip()]
    rng = random.Random(7)
    if a.replay_multi:
        nsteps = lambda r: len(json.loads(r['messages'][2]['content']).get('do', []))
        multi = [r for r in base if nsteps(r) > 1]; single = [r for r in base if nsteps(r) <= 1]
        replay = multi[:a.replay] + rng.sample(single, max(0, min(a.replay - len(multi), len(single))))
    else:
        replay = rng.sample(base, min(a.replay, len(base)))
    mix = vtrain * a.repeat + replay
    rng.shuffle(mix)
    out = VEV / 'tinker' / a.name; out.mkdir(parents=True, exist_ok=True)
    (out / 'train.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in mix))
    ledger = RD / 'ledger.jsonl'
    past = [json.loads(l) for l in open(ledger)] if ledger.exists() else []
    c = json.loads((RD / 'credit.json').read_text()) if (RD / 'credit.json').exists() else {'usd': 4.70, 'at': '2026-12-04T03:55:00Z'}
    left = c['usd'] - sum(r.get('usd', 0) for r in past if r.get('at', '9999') >= c['at'])
    cur = json.loads((RD / 'current.json').read_text()) if (RD / 'current.json').exists() else FIRST
    if a.own and VCUR.exists():
        cur = json.loads(VCUR.read_text())
    est_tok = sum(len(json.dumps(r['messages'])) for r in mix) / 3.2
    est = est_tok / 1e6 * PRICE['train'] + (0.10 if a.own else 0.25)  # + the held evals (video, and stills unless --own; before + after)
    plan = {'name': a.name, 'own': a.own, 'from': cur['name'], 'video_train': len(vtrain), 'repeat': a.repeat, 'replay': len(replay), 'replay_multi': a.replay_multi,
            'lr': a.lr, 'rows': len(mix),
            'est_usd': round(est, 2), 'credit_left': round(left, 2)}
    print(json.dumps(plan), flush=True)
    if est > a.max_usd:
        sys.exit(f'estimate ${est:.2f} > --max-usd {a.max_usd}: not starting')
    if left < est:
        sys.exit(f'credit left ${left:.2f} < estimate ${est:.2f}: not starting (rounds/credit.json)')
    if a.dry_run:
        return
    if not os.environ.get('TINKER_API_KEY'):
        sys.exit('TINKER_API_KEY is not set (read it from Keychain into this process only)')

    import tinker
    from tinker_cookbook import renderers
    from tinker_cookbook.supervised.data import conversation_to_datum
    from tinker_cookbook.supervised.common import compute_mean_nll
    from tinker_cookbook.tokenizer_utils import get_tokenizer
    ren = renderers.get_renderer('qwen3_5_disable_thinking', get_tokenizer('Qwen/Qwen3.5-4B'))
    sc = tinker.ServiceClient()
    t0, usd = time.time(), 0.0

    # before: the current state's sampler on both held sets
    tc = sc.create_training_client_from_state(cur['state']); tc = tc.result() if hasattr(tc, 'result') else tc
    s0 = tc.save_weights_for_sampler(f'{a.name}-before').result().path
    h0 = sc.create_sampling_client(model_path=s0); h0 = h0.result() if not hasattr(h0, 'sample') else h0
    usd += sample_all(h0, ren, vheld, out / 'before-video.jsonl')
    before = {'video': video_score(out / 'before-video.jsonl', f'{a.name}-before'), 'stills': None if a.own else cur.get('held_gated')}
    print(json.dumps({'before': before}), flush=True)

    data = [conversation_to_datum(r['messages'], ren, 2048, renderers.TrainOnWhat.LAST_ASSISTANT_MESSAGE) for r in mix]
    used, steps = 0, (len(data) + a.batch - 1) // a.batch
    log = open(out / 'metrics.jsonl', 'w')
    for s in range(steps):
        if any(f.exists() for f in OFF):
            sys.exit('tests-off / rounds.off appeared: stopping')
        b = data[s * a.batch:(s + 1) * a.batch]
        fb = tc.forward_backward(b, loss_fn='cross_entropy')
        op = tc.optim_step(tinker.AdamParams(learning_rate=a.lr * (1 - s / steps), beta1=0.9, beta2=0.95, eps=1e-8))
        r = fb.result(); op.result(); used += sum(d.model_input.length for d in b)
        m = {'step': s, 'nll': round(compute_mean_nll([x['logprobs'] for x in r.loss_fn_outputs], [d.loss_fn_inputs['weights'] for d in b]), 4), 'tokens': used}
        log.write(json.dumps(m) + '\n'); log.flush()
        if s % 10 == 0 or s == steps - 1:
            print(json.dumps(m), flush=True)
    usd += used / 1e6 * PRICE['train']
    sampler = tc.save_weights_for_sampler(a.name).result().path
    hc = sc.create_sampling_client(model_path=sampler); hc = hc.result() if not hasattr(hc, 'sample') else hc
    usd += sample_all(hc, ren, vheld, out / 'after-video.jsonl')
    after = {'video': video_score(out / 'after-video.jsonl', a.name)}
    if a.own:
        st = {'raw': None}; after['stills'] = None
        adopt = after['video']['program'] > before['video']['program'] and after['video']['valid'] >= before['video']['valid']
    else:
        st = stills_score(hc, ren, a.name); usd += st['raw']['eval_usd']
        after['stills'] = {k: st[k] for k in ('program', 'intent', 'unsafe')}
        bs = before['stills'] or {'program': 0, 'unsafe': 1e9}
        adopt = after['video']['program'] > before['video']['program'] and after['stills']['program'] >= bs['program'] and after['stills']['unsafe'] <= bs['unsafe']
    kind = 'video-own' if a.own else 'video'
    res = dict(plan, at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), kind=kind, sampler=sampler, before=before, after=after,
               stills_raw=st['raw'], adopted=adopt, usd=round(usd, 2), tokens=used, minutes=round((time.time() - t0) / 60, 1))
    if adopt:
        state = tc.save_state(f'{a.name}-state').result().path
        res['state'] = state
    if adopt and a.own:
        VCUR.write_text(json.dumps({'name': a.name, 'state': state, 'sampler': sampler, 'video_held': after['video'], 'from': cur['name']}, indent=1) + '\n')
    elif adopt:
        (RD / 'current.json').write_text(json.dumps({'name': a.name, 'state': state, 'sampler': sampler, 'held_gated': after['stills'],
                                                     'video_held': after['video']}, indent=1) + '\n')
    (out / 'result.json').write_text(json.dumps(res, indent=1) + '\n')
    with open(ledger, 'a') as f:  # the stills ledger counts every Tinker dollar (credit_left, the $50 stop)
        f.write(json.dumps({'round': f'{a.name}', 'kind': kind, 'at': res['at'], 'from': cur['name'], 'train_rows': len(mix), 'usd': res['usd'],
                            'before': before, 'after': after, 'adopted': adopt}) + '\n')
    print('VIDEO ROUND ' + json.dumps({k: res[k] for k in ('before', 'after', 'adopted', 'usd', 'minutes')}), flush=True)


if __name__ == '__main__':
    main()
