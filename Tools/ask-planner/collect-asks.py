#!/usr/bin/env python3
"""The owner's asks from Lumina Dev → ~/LuminaEvidence/asks/<date>.jsonl, one line per ask as SetsAskLog wrote it.

The app is sandboxed and its container is closed to other apps, so a Debug build also writes each ask-log line to the
unified log ("asklog <key> <i>/<n> <part>", subsystem com.aniketh.lumina; long lines in parts). This script joins the parts
and appends what it hasn't seen yet. It also reads the containers' shoots/*/asks*.jsonl when this shell may (a Terminal with
Full Disk Access). Text only; nothing is sent anywhere. Run it again any time: lines already copied are not copied twice.

  python3 Tools/ask-planner/collect-asks.py                 # the last 7 days of the log, and the containers if readable
  python3 Tools/ask-planner/collect-asks.py --last 1d
  python3 Tools/ask-planner/collect-asks.py --follow        # the live stream: keep copying as he asks (Ctrl-C stops)

--follow is the stream (owner, 2026-12-03): every ⏎ (outcome "open") and every outcome line goes to
~/LuminaEvidence/asks/stream.jsonl as the unified log delivers it, with "logged" (the app's log time) and "streamed" (this
copy's time); outcome lines also go to the day files, and stream_to_train.update() refreshes labels.jsonl, train.jsonl and
the ready files after each one. Scripts/asks_stream.sh runs it as a launchd agent (one tail; nothing else polls).
"""
import argparse, datetime, glob, json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stream_to_train  # noqa: E402

HOME = os.path.expanduser('~')
OUT = os.environ.get('LUMINA_ASKS_DIR') or os.path.join(HOME, 'LuminaEvidence/asks')
SUBSYSTEM = 'com.aniketh.lumina'
PRED = f'subsystem == "{SUBSYSTEM}" AND eventMessage BEGINSWITH "asklog "'
APPS = ['com.lumina.app.dev', 'com.lumina.app', 'com.aniketh.lumina']
PART = re.compile(r'^asklog (\w+) (\d+)/(\d+) (.*)$', re.S)


def key(r):
    return (r.get('id') or '', r.get('t') or '', r.get('q') or '', r.get('outcome') or '', r.get('via') or '')


def day_of(r):
    t = r.get('t') or ''
    try:
        return datetime.datetime.fromisoformat(t.replace('Z', '+00:00')).astimezone().date().isoformat()
    except ValueError:
        return datetime.date.today().isoformat()


def seen():
    have = set()
    for f in glob.glob(os.path.join(OUT, '*.jsonl')):
        for line in open(f, encoding='utf-8'):
            try:
                have.add(key(json.loads(line)))
            except ValueError:
                pass
    return have


def write(rows, have):
    n = 0
    os.makedirs(OUT, exist_ok=True)
    for r in sorted(rows, key=lambda r: r.get('t') or ''):
        if r.get('outcome') == 'open':   # a ⏎ event: the stream's own, not an ask's line
            continue
        r = {k: v for k, v in r.items() if k not in ('logged', 'streamed')}
        k = key(r)
        if k in have:
            continue
        have.add(k)
        with open(os.path.join(OUT, day_of(r) + '.jsonl'), 'a', encoding='utf-8') as f:
            f.write(json.dumps(r, ensure_ascii=False, sort_keys=True) + '\n')
        n += 1
    return n


class Joiner:
    """Unified-log parts → whole lines (a part's key ties it to its line)."""
    def __init__(self):
        self.parts = {}

    def add(self, msg, ts=None):
        m = PART.match(msg or '')
        if not m:
            return None
        k, i, n, text = m.group(1), int(m.group(2)), int(m.group(3)), m.group(4)
        got = self.parts.setdefault(k, {})
        got[i] = text
        if len(got) < n:
            return None
        del self.parts[k]
        try:
            r = json.loads(''.join(got[j] for j in range(1, n + 1)))
        except (ValueError, KeyError):
            return None
        # only the app's own Debug lines: SetsAskLog says its build, and plumbing gives every Debug ask an 8-letter id (a unit
        # test's lines, from before the app stopped tests streaming, have none or a short one)
        if not isinstance(r, dict) or not isinstance(r.get('q'), str) or r.get('build') != 'debug' or len(str(r.get('id') or '')) < 6:
            return None
        if ts:
            r['logged'] = ts
        return r


def from_log(last):
    out = subprocess.run(['/usr/bin/log', 'show', '--last', last, '--style', 'ndjson', '--predicate', PRED], capture_output=True, text=True).stdout
    J, rows = Joiner(), []
    for line in out.splitlines():
        try:
            r = J.add(json.loads(line).get('eventMessage', ''))
        except ValueError:
            continue
        if r:
            rows.append(r)
    return rows


def stamp(ts):
    """log stream's "2026-12-03 15:01:06.765653-0800" → ISO with ms."""
    try:
        return datetime.datetime.strptime(ts, '%Y-%m-%d %H:%M:%S.%f%z').isoformat(timespec='milliseconds')
    except (TypeError, ValueError):
        return None


def from_containers():
    rows, closed = [], 0
    for app in APPS:
        root = os.path.join(HOME, 'Library/Containers', app, 'Data/Library/Application Support/Lumina/shoots')
        try:
            folders = os.listdir(root)
        except PermissionError:
            closed += 1
            continue
        except OSError:
            continue
        for sid in folders:
            for name in ('asks.1.jsonl', 'asks.jsonl'):
                try:
                    for line in open(os.path.join(root, sid, name), encoding='utf-8'):
                        try:
                            r = json.loads(line)
                        except ValueError:
                            continue
                        if isinstance(r, dict) and r.get('build') == 'debug' and isinstance(r.get('q'), str):
                            rows.append(r)
                except OSError:
                    pass
    return rows, closed


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--last', default='7d', help="how far back the unified log is read (log show's --last), default 7d")
    ap.add_argument('--follow', action='store_true', help='keep copying new asks until Ctrl-C')
    a = ap.parse_args()
    have = seen()
    rows = from_log(a.last)
    crow, closed = from_containers()
    n = write(rows + crow, have)
    print(f'asks: {n} new lines → {OUT} (log {len(rows)}, containers {len(crow)}' + (f', {closed} container(s) closed to this shell' if closed else '') + ')')
    if not a.follow:
        return
    J = Joiner()
    stream_to_train.update(quiet=True)
    p = subprocess.Popen(['/usr/bin/log', 'stream', '--style', 'ndjson', '--predicate', PRED], stdout=subprocess.PIPE, text=True, bufsize=1)
    sf = os.path.join(OUT, 'stream.jsonl')
    try:
        for line in p.stdout:
            try:
                ev = json.loads(line)
                r = J.add(ev.get('eventMessage', ''), stamp(ev.get('timestamp')))
            except ValueError:
                continue
            if not r:
                continue
            r['streamed'] = datetime.datetime.now().astimezone().isoformat(timespec='milliseconds')
            with open(sf, 'a', encoding='utf-8') as f:
                f.write(json.dumps(r, ensure_ascii=False, sort_keys=True) + '\n')
            if r.get('outcome') != 'open':
                write([r], have)
                t = stream_to_train.update(quiet=True)
                if t and t.get('ready'):
                    print(f"asks: ready file {t['ready']} ({t['rows']} rows)", flush=True)
            print(f"asks: + {r.get('outcome')} · {r.get('q')[:60]}", flush=True)
    except KeyboardInterrupt:
        pass
    finally:
        p.terminate()


if __name__ == '__main__':
    main()
