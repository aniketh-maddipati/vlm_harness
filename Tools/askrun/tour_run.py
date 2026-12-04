#!/usr/bin/env python3
"""Runs the in-app tour in the running Lumina Dev (Debug) and copies its screenshots to ~/LuminaEvidence/live-loop/<sha8>/.

  python3 Tools/askrun/tour_run.py               start the tour on the shoot open in Lumina Dev, wait for it, copy the PNGs
  options: --bundle-id ID (default com.lumina.app.dev) · --timeout S (default 120) · --out DIR (default ~/LuminaEvidence/live-loop)
           --sha SHA (names the run; default the hot build's HEAD)

The app (SetsTourRunner.swift, Debug only) walks live-loop's 17 steps through the page's own handlers, snapshots its web view
after each one and takes every decision back. No key events, no screen: the window may be behind others or on another Space.
`notifyutil -s/-p <bundle id>.tour` starts it (the state value is the sha8, which names the run); the result comes back through
the unified log (`tour <id> i/n <part>`). The app is sandboxed and its container is closed to this process, so it writes the PNGs
and tour.json to its own system cache folder (`getconf DARWIN_USER_CACHE_DIR`/<bundle id>/tour/<sha8>/), which this copies.
"""
import argparse, json, os, plistlib, shutil, subprocess, sys, threading, time

SUBSYSTEM = 'com.aniketh.lumina'
PRED = f'subsystem == "{SUBSYSTEM}" AND eventMessage BEGINSWITH "tour "'


def running(bundle_id):
    out = subprocess.run(['ps', '-axo', 'pid=,command='], capture_output=True, text=True).stdout
    apps, other = [], []
    for line in out.splitlines():
        _, _, cmd = line.strip().partition(' ')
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


def assemble(messages, rid):
    parts, done = {}, False
    for m in messages:
        bits = m.split(' ', 3)
        if len(bits) < 3 or bits[0] != 'tour' or bits[1] != rid:
            continue
        if bits[2] == 'done':
            done = True
        elif '/' in bits[2] and len(bits) == 4:
            i, n = bits[2].split('/')
            parts[int(i)] = (int(n), bits[3])
    if done and parts and len(parts) == next(iter(parts.values()))[0]:
        return ''.join(parts[i][1] for i in sorted(parts))
    return None


def run_tour(bundle_id, sha8, timeout):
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
    name = bundle_id + '.tour'
    subprocess.run(['notifyutil', '-s', name, str(int(sha8, 16))], check=True)
    subprocess.run(['notifyutil', '-p', name], check=True)
    t0, started = time.time(), False
    try:
        while time.time() - t0 < timeout:
            time.sleep(0.5)
            with lock:
                cur = list(msgs)
            if not started:
                started = any(m == f'tour {sha8} start' for m in cur)
                if not started and time.time() - t0 > 15:
                    sys.exit('tour_run: the app did not start the tour in 15 s (a Debug build with the tour, Pick showing a shoot?)')
                continue
            got = assemble(cur, sha8)
            if got is not None:
                return got
            print(f'\r  tour {sha8}: {int(time.time() - t0)} s', end='', file=sys.stderr, flush=True)
        sys.exit(f'tour_run: no result in {timeout} s')
    finally:
        proc.terminate()
        print('', file=sys.stderr)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--bundle-id', default='com.lumina.app.dev')
    ap.add_argument('--timeout', type=int, default=120)
    ap.add_argument('--out', default=os.path.expanduser('~/LuminaEvidence/live-loop'))
    ap.add_argument('--sha')
    a = ap.parse_args()
    apps, other = running(a.bundle_id)
    if len(apps) != 1:
        sys.exit(f'tour_run: need exactly one running {a.bundle_id} (found {len(apps)}); start it with Scripts/dev.sh')
    if other:
        print('tour_run: note: other Lumina apps are running too: ' + ', '.join(other), file=sys.stderr)
    sha = a.sha or subprocess.run(['git', '-C', os.path.expanduser('~/Library/Caches/com.lumina.dev/hot'), 'rev-parse', 'HEAD'],
                                  capture_output=True, text=True).stdout.strip()
    sha8 = (sha or '%08x' % int(time.time()))[:8]
    res = json.loads(run_tour(a.bundle_id, sha8, a.timeout))
    src = res.get('dir')
    dest = os.path.join(a.out, sha8)
    os.makedirs(dest, exist_ok=True)
    copied = []
    if src and os.path.isdir(src):
        for f in sorted(os.listdir(src)):
            if f.endswith('.png') or f == 'tour.json':
                shutil.copyfile(os.path.join(src, f), os.path.join(dest, f))
                copied.append(f)
    res['meta'] = {'sha': sha, 'app': apps[0], 'from': src}
    with open(os.path.join(dest, 'tour.json'), 'w') as f:
        json.dump(res, f, indent=1, ensure_ascii=False, sort_keys=True)
    if res.get('error'):
        print('tour_run: the app said: ' + str(res['error']), file=sys.stderr)
    end = res.get('end') or {}
    for s in res.get('steps', []):
        print(f"  {'pass' if s.get('pass') else 'FAIL'}  {s.get('id', ''):22} {s.get('ms', 0):>5} ms  {s.get('note', '')[:110]}")
    pngs = [f for f in copied if f.endswith('.png')]
    print(f"tour {sha8}: {'PASS' if res.get('pass') else 'FAIL'} · {len(res.get('steps', [])) - len(res.get('failed', []))}/{len(res.get('steps', []))} steps · "
          f"{res.get('ms', 0) / 1000:.1f} s · {len(pngs)} PNGs · {'all taken back' if end.get('restored') else 'NOT AS FOUND'}")
    print(dest)
    sys.exit(0 if res.get('steps') else 1)


if __name__ == '__main__':
    main()
