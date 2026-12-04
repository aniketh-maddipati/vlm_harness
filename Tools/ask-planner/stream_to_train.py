#!/usr/bin/env python3
"""The ask stream → a rolling training set for the planner (owner, 2026-12-03: "a stream so that we can train faster").

Reads ~/LuminaEvidence/asks/stream.jsonl and the day files (collect-asks.py writes both) and keeps, in the same folder:

  labels.jsonl  his labelled failures: an ask he marked wrong with ⌥⌘/ and a note → {ask, meant, wrong_program?}
                (the app already runs what he meant the next time he asks the same words: plumbing's askLabels)
  train.jsonl   the rolling set: worked pairs {ask, program, label "good"} (acted or refined, applied, never marked wrong,
                a rephrase's first wording with the program he then kept) and the labelled failures {ask, meant, label
                "wrong"}, one row per ask and answer, newest kept
  ready-<n>.jsonl  the whole set, n rows, once it holds 50 or more pairs that weren't in the last ready file, with a note
                in ~/LuminaEvidence/loop/inbox/asks-ready-<n>.json

The planner's held-out 300 (~/LuminaEvidence/ask-planner/data.jsonl, split "held") are left out, and every ready file is
read back and checked against them before it stays; without the held-out list nothing is written. Asks that name a file or a
path are left out.

Training rounds (owner, 2026-12-03: "in the cloud yeah") are tinker-planner's: Tools/ask-planner/round_watch.sh (launchd
com.lumina.loop.rounds, WatchPaths on this folder) starts one Tinker round per new ready file, one at a time, under its $5
estimate, its $50 stop and $60 cap; loop/rounds.off stops them. This file only writes the ready files. Never trained locally.

`meant` is his note in his words (prose; the app runs it as an ask in place of the words he labelled). When that run worked
(acted on), the same words come back as a worked pair with the program that ran, and the label row is dropped as resolved.
"""
import datetime, glob, json, os, re, sys

HOME = os.path.expanduser('~')
ASKS = os.environ.get('LUMINA_ASKS_DIR') or os.path.join(HOME, 'LuminaEvidence/asks')
HELD = os.environ.get('LUMINA_HELD_FILE') or os.path.join(HOME, 'LuminaEvidence/ask-planner/data.jsonl')
INBOX = os.environ.get('LUMINA_INBOX_DIR') or os.path.join(HOME, 'LuminaEvidence/loop/inbox')
READY_EVERY = int(os.environ.get('LUMINA_READY_EVERY') or 50)
NAMED = re.compile(r'(^|[\s"\'(])[\w.-]+\.(arw|cr2|cr3|nef|raf|dng|rw2|orf|jpe?g|heic|heif|png|tiff?|mov|mp4|m4v|xmp|json)\b|[~/\\][\w .-]+[/\\]|\bDSC_?\d{3,}|\bIMG_?\d{3,}|\bC\d{4}\b', re.I)
WORKED = {'acted', 'refined', 'kept'}


def norm(s):
    return re.sub(r'[^a-z0-9]+', ' ', str(s).lower()).strip()


def held_set():
    try:
        out = set()
        for line in open(HELD, encoding='utf-8'):
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if r.get('split') == 'held' and isinstance(r.get('ask'), str):
                out.add(norm(r['ask']))
        return out
    except OSError:
        return None


def rows():
    """Every outcome line (the ⏎ events, outcome open, are the stream's own), in time order, once each."""
    seen, out = set(), []
    files = sorted(glob.glob(os.path.join(ASKS, '????-??-??.jsonl'))) + [os.path.join(ASKS, 'stream.jsonl')]
    for f in files:
        try:
            lines = open(f, encoding='utf-8').read().splitlines()
        except OSError:
            continue
        for line in lines:
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if not isinstance(r, dict) or not isinstance(r.get('q'), str) or r.get('outcome') in (None, 'open'):
                continue
            k = (r.get('id') or '', r.get('t') or '', r.get('q'), r.get('outcome'), r.get('via') or '')
            if k in seen:
                continue
            seen.add(k)
            out.append(r)
    out.sort(key=lambda r: r.get('t') or '')
    return out


def build(rs, held):
    wrong_ids = {r['id'] for r in rs if r.get('id') and (r.get('flag') == 'wrong' or r.get('outcome') == 'wrong')}
    # rows come in time order: a label drops the pairs before it for those words; a worked pair after it resolves the label
    pairs, labels = {}, {}
    for r in rs:
        q = r['q'].strip()[:400]
        if not q or norm(q) in held or NAMED.search(q):
            continue
        if r.get('flag') == 'wrong' or r.get('outcome') == 'wrong':
            if r.get('note'):
                lab = {'ask': q, 'meant': r['note'][:400], 'label': 'wrong'}
                if isinstance(r.get('program'), dict):
                    lab['wrong_program'] = r['program']
                if isinstance(r.get('card'), str) and r['card'] and not NAMED.search(r['card']):
                    lab['card'] = r['card']
                labels[norm(q)] = lab
                pairs = {k: v for k, v in pairs.items() if k[0] != norm(q)}
            continue
        p = r.get('program')
        if not isinstance(p, dict) or p.get('v') != 1 or not isinstance(p.get('do'), list):
            continue
        ok = (r.get('outcome') in WORKED and r.get('applied') and not r.get('flag') and r.get('id') not in wrong_ids) \
            or (r.get('via') == 'rephrase' and r.get('label') in ('rephrase', 'good', 'kept'))
        if ok:
            row = {'ask': q, 'program': p, 'label': 'good'}
            if isinstance(r.get('card'), str) and r['card'] and not NAMED.search(r['card']):
                row['card'] = r['card']   # the planner card the ask saw (handles, counts, words)
            pairs[(norm(q), json.dumps(p, sort_keys=True))] = row
            labels.pop(norm(q), None)
    return list(pairs.values()), list(labels.values())


def key(r):
    return json.dumps([norm(r['ask']), r.get('program'), r.get('meant')], sort_keys=True)


def write(path, items):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        for x in items:
            f.write(json.dumps(x, ensure_ascii=False, sort_keys=True) + '\n')
    os.replace(tmp, path)


def update(quiet=False):
    held = held_set()
    if held is None:
        if not quiet:
            print('stream_to_train: no held-out list at ' + HELD + ': refusing to write a training set without it')
        return None
    pairs, labels = build(rows(), held)
    os.makedirs(ASKS, exist_ok=True)
    write(os.path.join(ASKS, 'labels.jsonl'), labels)
    train = pairs + labels
    write(os.path.join(ASKS, 'train.jsonl'), train)
    state_f = os.path.join(ASKS, 'train-state.json')
    try:
        state = json.load(open(state_f))
    except (OSError, ValueError):
        state = {'ready': []}
    last = set(state.get('last_keys') or [])
    new = [r for r in train if key(r) not in last]
    out = {'pairs': len(pairs), 'labels': len(labels), 'rows': len(train), 'new': len(new), 'ready': None}
    if len(new) >= READY_EVERY:
        n = len(train)
        path = os.path.join(ASKS, f'ready-{n}.jsonl')
        write(path, train)
        # read it back: not one held-out ask in it, or it goes
        back = [json.loads(l) for l in open(path, encoding='utf-8') if l.strip()]
        leak = [r['ask'] for r in back if norm(r['ask']) in held]
        if leak:
            os.remove(path)
            print('stream_to_train: REFUSED ready file, held-out asks in it: ' + '; '.join(leak[:3]), file=sys.stderr)
            return out
        state = {'ready': (state.get('ready') or []) + [os.path.basename(path)], 'last_keys': [key(r) for r in train],
                 'at': datetime.datetime.now().isoformat(timespec='seconds')}
        json.dump(state, open(state_f, 'w'), indent=1)
        os.makedirs(INBOX, exist_ok=True)
        json.dump({'at': state['at'], 'kind': 'asks-ready', 'file': path, 'rows': n, 'new': len(new), 'pairs': len(pairs), 'labels': len(labels),
                   'held_checked': len(held), 'next': "a training round only with the owner's yes (Tinker: one at a time, with a $ estimate; local LoRA: his yes for nightly local)"},
                  open(os.path.join(INBOX, f'asks-ready-{n}.json'), 'w'), indent=1)
        out['ready'] = path
    if not quiet:
        print('stream_to_train: ' + json.dumps(out))
    return out


if __name__ == '__main__':
    update()
