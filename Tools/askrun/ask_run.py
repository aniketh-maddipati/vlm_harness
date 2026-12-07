#!/usr/bin/env python3
"""Runs a phrase list through the ask line of the running Lumina Dev (Debug) and writes the table.

  python3 Tools/askrun/ask_run.py PHRASES            stage PHRASES in the running app, start the run, collect it
  python3 Tools/askrun/ask_run.py --collect          collect the newest run started another way (Debug ▸ Run Ask Phrases,
                                                     LUMINA_ASK_PHRASES at launch), from the last 30 minutes of the log
  options: --bundle-id ID (default com.lumina.app.dev) · --timeout S (default 240) · --out DIR (default ~/LuminaEvidence/ask-runs)
           --sha SHA (what the table is named by; default the hot build's HEAD)

The app (SetsAskRunner.swift, Debug only) is sandboxed: PHRASES is copied into its bundle (Contents/Resources/ask-phrases.txt),
`notifyutil -p <bundle id>.askRun` starts the run, and the result comes back through the unified log (`askrun <id> i/n <part>`).
No key events, no screen, no new window: the shoot that is open in the app is the one asked. The run takes back what each
ask did and says at the end whether the decisions are as it found them. Writes <sha8>-<time>.json and .md, the .md with the
differences from the run before.
"""
import argparse, datetime, json, os, plistlib, shutil, subprocess, sys, threading, time

SUBSYSTEM = 'com.aniketh.lumina'
PRED = f'subsystem == "{SUBSYSTEM}" AND eventMessage BEGINSWITH "askrun "'


def running_app(bundle_id):
    out = subprocess.run(['ps', '-axo', 'pid=,command='], capture_output=True, text=True).stdout
    apps, other = [], []
    for line in out.splitlines():
        pid, _, cmd = line.strip().partition(' ')
        if '.app/Contents/MacOS/' not in cmd:
            continue
        app = cmd.split('/Contents/MacOS/')[0]
        try:
            with open(os.path.join(app, 'Contents/Info.plist'), 'rb') as f:
                bid = plistlib.load(f).get('CFBundleIdentifier', '')
        except OSError:
            continue
        if bid == bundle_id:
            apps.append(app)
        elif bid.startswith('com.lumina') or bid.startswith('com.aniketh.lumina'):
            other.append(bid)
    return sorted(set(apps)), sorted(set(other))


def assemble(messages):
    """messages: eventMessage strings in order → {id: json text} for every run that finished."""
    parts, done, order = {}, set(), []
    for m in messages:
        bits = m.split(' ', 3)
        if len(bits) < 3 or bits[0] != 'askrun':
            continue
        rid = bits[1]
        if rid not in order:
            order.append(rid)
        if bits[2] == 'done':
            done.add(rid)
        elif '/' in bits[2] and len(bits) == 4:
            i, n = bits[2].split('/')
            parts.setdefault(rid, {})[int(i)] = (int(n), bits[3])
    out = {}
    for rid in order:
        P = parts.get(rid)
        if rid in done and P and len(P) == next(iter(P.values()))[0]:
            out[rid] = ''.join(P[i][1] for i in sorted(P))
    return out


def stream_until_done(bundle_id, timeout):
    proc = subprocess.Popen(['/usr/bin/log', 'stream', '--style', 'ndjson', '--predicate', PRED], stdout=subprocess.PIPE, text=True)
    msgs, lock = [], threading.Lock()

    def reader():
        for line in proc.stdout:
            try:
                m = json.loads(line).get('eventMessage', '')
            except ValueError:
                continue
            with lock:
                msgs.append(m)
    threading.Thread(target=reader, daemon=True).start()
    time.sleep(1.5)  # the stream is listening
    subprocess.run(['notifyutil', '-p', bundle_id + '.askRun'], check=True)
    t0, started = time.time(), None
    try:
        while time.time() - t0 < timeout:
            time.sleep(0.5)
            with lock:
                cur = list(msgs)
            for m in cur:
                b = m.split(' ')
                if started is None and len(b) >= 3 and b[2] == 'start':
                    started = b[1]
            if started is None and time.time() - t0 > 15:
                sys.exit('ask_run: the app did not start a run in 15 s (is it a Debug build with the runner, and is Pick showing?)')
            got = assemble(cur)
            if started and started in got:
                return started, got[started]
            if started and time.time() - t0 > 2:
                print(f'\r  running {started}: {int(time.time() - t0)} s', end='', file=sys.stderr, flush=True)
        sys.exit(f'ask_run: no result in {timeout} s')
    finally:
        proc.terminate()
        print('', file=sys.stderr)


def collect_recent():
    out = subprocess.run(['/usr/bin/log', 'show', '--last', '30m', '--style', 'ndjson', '--predicate', PRED], capture_output=True, text=True).stdout
    msgs = []
    for line in out.splitlines():
        try:
            msgs.append(json.loads(line).get('eventMessage', ''))
        except ValueError:
            pass
    got = assemble(msgs)
    if not got:
        sys.exit('ask_run: no finished run in the last 30 minutes of the log')
    rid = list(got)[-1]
    return rid, got[rid]


def cell(v):
    return str(v if v is not None else '–').replace('|', '\\|').replace('\n', ' ')


def stages(r):
    """The Mac calls the phrase made after its ⏎ (or still open at ⏎), as `name ms` (`lm` = the model's own part)."""
    out = []
    for c in r.get('stages') or []:
        at, ms = c.get('at'), c.get('ms')
        if at is None and ms is not None and ms < 50:
            continue
        out.append(f"{c.get('stage')} {ms if ms is not None else '…'}" + (f" (lm {c['lm']})" if c.get('lm') else '') + (f" @{at}" if at else ''))
    return ' · '.join(out)


def stage_table(res):
    """Per stage over the run: calls, p50 / p95 / max ms."""
    by = {}
    for r in res.get('rows', []):
        for c in r.get('stages') or []:
            if c.get('ms') is not None:
                by.setdefault(c['stage'], []).append(c['ms'])
    def pct(a, p):
        a = sorted(a)
        return a[min(len(a) - 1, max(0, -(-int(p * 100) * len(a) // 100) - 1))]
    L = ['| stage | calls | p50 ms | p95 ms | max ms |', '|---|---|---|---|---|']
    for k, a in sorted(by.items(), key=lambda x: -max(x[1])):
        L.append(f'| {k} | {len(a)} | {pct(a, .5)} | {pct(a, .95)} | {max(a)} |')
    return L


def table(res):
    rows = res.get('rows', [])
    L = ['| # | phrase | kind | typed n | ⏎ n | B1 | visible ms | first ms | settled ms | stages after ⏎ | not a word | err | answer |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|']
    for r in rows:
        kind = r.get('kind', '') + (' ' + r['sub'] if r.get('sub') else '') + (' ⏱' if r.get('timeout') else '')
        L.append('| ' + ' | '.join(cell(x) for x in [r.get('i'), r.get('q'), kind, r.get('typedN'), r.get('goN'), '≠' if r.get('b1') else '',
                                                    r.get('visibleMs'), r.get('firstMs'), r.get('settledMs'), stages(r), ', '.join(r.get('unknown') or []) or ('yes' if r.get('notWord') else ''),
                                                    len(r.get('errors') or []) or '', (r.get('text') or '')[:70] + (' ⇥ ' + r['suggest'] if r.get('suggest') else '')]) + ' |')
    return L


def diff(prev, cur):
    P = {r['q']: r for r in prev.get('rows', [])}
    C = {r['q']: r for r in cur.get('rows', [])}
    out = []
    for q, r in C.items():
        p = P.get(q)
        if not p:
            out.append(f'- new: “{q}”')
            continue
        ch = []
        for k, name in [('kind', 'kind'), ('typedN', 'typed n'), ('goN', '⏎ n'), ('b1', 'B1'), ('notWord', 'not a word'), ('text', 'answer')]:
            if p.get(k) != r.get(k):
                ch.append(f'{name} {cell(p.get(k))} → {cell(r.get(k))}')
        a, b = p.get('settledMs'), r.get('settledMs')
        if a is not None and b is not None and abs(b - a) > 300 and (b > 1.5 * a or a > 1.5 * b):
            ch.append(f'settled {a} → {b} ms')
        if len(p.get('errors') or []) != len(r.get('errors') or []):
            ch.append(f"errors {len(p.get('errors') or [])} → {len(r.get('errors') or [])}")
        if ch:
            out.append(f'- “{q}”: ' + '; '.join(ch))
    for q in P:
        if q not in C:
            out.append(f'- gone: “{q}”')
    return out or ['- no change']


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('phrases', nargs='?')
    ap.add_argument('--collect', action='store_true')
    ap.add_argument('--render', metavar='JSON', help="write the .md table beside a run's JSON (the probe's ask-latency scenario), nothing else")
    ap.add_argument('--bundle-id', default='com.lumina.app.dev')
    ap.add_argument('--timeout', type=int, default=240)
    ap.add_argument('--out', default=os.path.expanduser('~/LuminaEvidence/ask-runs'))
    ap.add_argument('--sha')
    a = ap.parse_args()
    if a.render:
        with open(a.render) as f:
            res = json.load(f)
        S = res['summary']
        name = os.path.splitext(os.path.basename(a.render))[0]
        head = (f"{name} · {S['phrases']} phrases · {S['photos']} photos · visible p50 {S.get('visibleMedMs')} / p95 {S.get('visibleP95Ms')} ms ({S.get('over100Visible')} over 100) · "
                f"settled p50 {S['settledMedMs']} / p95 {S.get('settledP95Ms')} ms · first p50 {S['firstMedMs']} / p95 {S.get('firstP95Ms')} ms · errors {S['errors']} · timeouts {S['timeouts']}"
                + (' · WINDOW HIDDEN' if S.get('hidden') else ''))
        md = [f'# Ask run {name}', '', head, '', 'targets: visible ≤ 100 ms every ask · settled p50 ≤ 500 ms, p95 ≤ 1 s', ''] + table(res)
        if any(r.get('stages') for r in res.get('rows', [])):
            md += ['', '## Stages'] + stage_table(res)
        out = os.path.splitext(a.render)[0] + '.md'
        with open(out, 'w') as f:
            f.write('\n'.join(md) + '\n')
        print(head)
        print(out)
        return
    if not a.collect and not a.phrases:
        ap.error('a phrase file, or --collect')
    apps, other = running_app(a.bundle_id)
    if other:
        print('ask_run: note: other Lumina apps are running too: ' + ', '.join(other), file=sys.stderr)
    if a.collect:
        rid, text = collect_recent()
        source = 'collected'
    else:
        if len(apps) != 1:
            sys.exit(f'ask_run: need exactly one running {a.bundle_id} (found {len(apps)}); start it with Scripts/dev.sh')
        dest = os.path.join(apps[0], 'Contents/Resources/ask-phrases.txt')
        shutil.copyfile(a.phrases, dest)
        rid, text = stream_until_done(a.bundle_id, a.timeout)
        source = os.path.basename(a.phrases)
    res = json.loads(text)
    if res.get('error'):
        sys.exit('ask_run: the page said: ' + res['error'])
    sha = a.sha or subprocess.run(['git', '-C', os.path.expanduser('~/Library/Caches/com.lumina.dev/hot'), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip() or 'unknown'
    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    os.makedirs(a.out, exist_ok=True)
    prevs = sorted((f for f in os.listdir(a.out) if f.endswith('.json')), key=lambda f: os.path.getmtime(os.path.join(a.out, f)))
    prev_name = prevs[-1] if prevs else None
    base = os.path.join(a.out, f'{sha[:8]}-{stamp}')
    res['meta'] = {'run': rid, 'sha': sha, 'at': stamp, 'phrases': source, 'app': apps[0] if apps else None,
                   'appBuilt': datetime.datetime.fromtimestamp(os.path.getmtime(os.path.join(apps[0], 'Contents/MacOS/Lumina'))).isoformat(timespec='seconds') if apps else None}
    with open(base + '.json', 'w') as f:
        json.dump(res, f, indent=1, ensure_ascii=False)
    S = res['summary']
    head = (f"{S['phrases']} phrases · {S['ms'] / 1000:.0f} s · {S['photos']} photos · first med {S['firstMedMs']} / p95 {S.get('firstP95Ms')} ms · settled med {S['settledMedMs']} ms · "
            f"typed med {S['typedMedMs']} ms · B1 {S['b1']} · not a word {S['notWord']} · errors {S['errors']} · timeouts {S['timeouts']} · "
            f"decisions {'as found' if S['decisionsSame'] else 'CHANGED'} · undo {'as found' if S['undoSame'] else 'CHANGED'}")
    md = [f'# Ask run {sha[:8]} · {stamp}', '', f'{source} · run {rid} · app built {res["meta"]["appBuilt"]}', '', head, '',
          'kinds: ' + ', '.join(f'{k} {v}' for k, v in sorted(S['kinds'].items(), key=lambda x: -x[1])), '']
    if S.get('visibleMedMs') is not None or S.get('hidden') is not None:
        md += [f"visible after ⏎ med {S.get('visibleMedMs')} / p95 {S.get('visibleP95Ms')} ms ({S.get('over100Visible')} over 100 ms) · settled p95 {S.get('settledP95Ms')} ms"
               + (' · WINDOW HIDDEN: timers throttled, times are not the owner\'s' if S.get('hidden') else ''), '']
    md += table(res)
    if any(r.get('stages') for r in res.get('rows', [])):
        md += ['', '## Stages (every call the phrases made to the Mac)'] + stage_table(res)
    errs = [(r['i'], e) for r in res['rows'] for e in r.get('errors') or []]
    if errs:
        md += ['', '## Errors'] + [f'- {i}: {e}' for i, e in errs]
    if prev_name:
        with open(os.path.join(a.out, prev_name)) as f:
            prev = json.load(f)
        md += ['', f'## Against {prev_name[:-5]}'] + diff(prev, res)
    with open(base + '.md', 'w') as f:
        f.write('\n'.join(md) + '\n')
    print(head)
    print(base + '.md')


if __name__ == '__main__':
    main()
