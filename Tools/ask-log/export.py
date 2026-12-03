#!/usr/bin/env python3
"""The ask line's real asks (SetsAskLog: shoots/<id>/asks.jsonl and asks.1.jsonl in each Lumina app's container) → one JSONL
file for the planner's data set, ~/LuminaEvidence/ask-planner/real-asks.jsonl by default. Read on the Mac by hand; nothing is
sent anywhere. Each line: the log's record (v 1) plus where it came from: app (the container), shoot (id), shoot_title and
shoot_photos (from that container's shoots/index.json), and seq (its order in the shoot). Records already in the output (same
app, shoot, t and q) are not added twice, so it can be run again after more culling.

  python3 Tools/ask-log/export.py                       # every Lumina container found
  python3 Tools/ask-log/export.py --root <dir>          # a shoots/ folder copied elsewhere (a container this shell can't read)
  python3 Tools/ask-log/export.py --out <file> --summary

Record (SetsAskLog.version 1; the fields the planner's spec reads, proposed in docs/ask-canvas when it lands):
  v, t (ISO, the Mac's), build (debug | release), q (the text, ≤ 400), outcome (kept | undo | esc | retyped | none | left),
  after (ms from ⏎ to the outcome), applied (bool), ok (the plan read whole), n (photos it came to), of (photos in the shoot),
  view (cull | …), surface (pick), why (the line's answer when it didn't apply, ≤ 200), next (the retyped text),
  parsed (the grammar's reading: verb, scope, arr, unknown), ran (what the page ran when it differs: the image match, a
  follow-up), loose (words it let through unread), fixes ({word: fix} from lumina.askWords), lemmas ({word: lemma}, NLTagger
  over the whole ask), level (grammar | word | example | planner | match | none: which level answered), ms (⏎ to applied or to
  the line's answer), ops ([{op, key?, by?, v?, n, on: ["p12", …]}]: photos as handles, never file names), looks
  ([{h, before, after}]: a look step's look strings, for a later judge).
  Outcome as SPEC.md §7 names it is added as spec_outcome (kept → kept, undo → undone, esc → escaped, retyped → retyped,
  none / left as they are)."""
import argparse, glob, json, os, sys

HOME = os.path.expanduser('~')
APPS = ['com.lumina.app', 'com.lumina.app.dev', 'com.aniketh.lumina']

def roots():
    for app in APPS:
        r = os.path.join(HOME, 'Library/Containers', app, 'Data/Library/Application Support/Lumina/shoots')
        yield app, r

def read_root(app, root):
    titles = {}
    try:
        for s in json.load(open(os.path.join(root, 'index.json'))):
            if isinstance(s, dict) and 'id' in s: titles[s['id']] = s
    except (OSError, ValueError):
        pass
    out = []
    for folder in sorted(glob.glob(os.path.join(root, '*'))):
        sid = os.path.basename(folder)
        rows = []
        for name in ('asks.1.jsonl', 'asks.jsonl'):   # older first
            try:
                with open(os.path.join(folder, name), encoding='utf-8') as f:
                    for line in f:
                        try:
                            r = json.loads(line)
                        except ValueError:
                            continue
                        if isinstance(r, dict) and r.get('v') == 1 and isinstance(r.get('q'), str): rows.append(r)
            except OSError:
                continue
        rows.sort(key=lambda r: r.get('t', ''))
        meta = titles.get(sid, {})
        for i, r in enumerate(rows):
            so = {'undo': 'undone', 'esc': 'escaped'}.get(r.get('outcome'), r.get('outcome'))
            out.append(dict(r, app=app, shoot=sid, shoot_title=meta.get('title'), shoot_photos=meta.get('photos'), seq=i, spec_outcome=so))
    return out

def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--root', action='append', help='a shoots/ folder (repeatable); default: every Lumina container')
    ap.add_argument('--out', default=os.path.join(HOME, 'LuminaEvidence/ask-planner/real-asks.jsonl'))
    ap.add_argument('--summary', action='store_true', help='print counts per outcome and the words the grammar did not know')
    a = ap.parse_args()
    found, denied = [], []
    for app, root in ([('root', r) for r in a.root] if a.root else roots()):
        if not os.path.isdir(root):
            if os.path.exists(os.path.dirname(root)) or a.root: denied.append(root)
            continue
        try:
            found += read_root(app, root)
        except PermissionError:
            denied.append(root)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    have = set()
    if os.path.exists(a.out):
        for line in open(a.out, encoding='utf-8'):
            try:
                r = json.loads(line); have.add((r.get('app'), r.get('shoot'), r.get('t'), r.get('q')))
            except ValueError:
                pass
    new = [r for r in found if (r['app'], r['shoot'], r.get('t'), r['q']) not in have]
    with open(a.out, 'a', encoding='utf-8') as f:
        for r in new: f.write(json.dumps(r, ensure_ascii=False, sort_keys=True) + '\n')
    print('%d asks read, %d new → %s' % (len(found), len(new), a.out))
    for d in denied: print('not read (no folder, or macOS refused this shell: give it Full Disk Access or pass --root): %s' % d, file=sys.stderr)
    if a.summary and found:
        by, unk = {}, {}
        for r in found:
            by[r.get('outcome')] = by.get(r.get('outcome'), 0) + 1
            for w in ((r.get('parsed') or {}).get('unknown') or []): unk[w] = unk.get(w, 0) + 1
        print('outcomes: ' + ', '.join('%s %d' % kv for kv in sorted(by.items(), key=lambda kv: -kv[1])))
        print('unknown words: ' + ', '.join('%s %d' % kv for kv in sorted(unk.items(), key=lambda kv: -kv[1])[:40]))

if __name__ == '__main__':
    main()
