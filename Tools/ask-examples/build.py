#!/usr/bin/env python3
"""Writes the ask line's bundled examples (Lumina/Resources/ask-examples.json, read by SetsAskExamples) from the planner's
rows (~/LuminaEvidence/ask-planner/data.jsonl, docs/ask-canvas/SPEC.md §9): the train split only (the held rows stay the
test), no typo rows (askWords fixes spelling; typos only crowd the index), none of the owner's own asks (src "owner": his
words stay in ~/LuminaEvidence), one row per ask text. Only {ask, program, src}: no photos, no names of files.
  python3 Tools/ask-examples/build.py [--data <data.jsonl>] [--out <json>]"""
import argparse, json, os
ap = argparse.ArgumentParser()
ap.add_argument('--data', default=os.path.expanduser('~/LuminaEvidence/ask-planner/data.jsonl'))
ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '../../Lumina/Resources/ask-examples.json'))
a = ap.parse_args()
seen, out = set(), []
for line in open(a.data, encoding='utf-8'):
    r = json.loads(line)
    if r.get('split') != 'train' or r.get('kind') == 'typo' or r.get('src') == 'owner': continue
    k = r['ask'].strip().lower()
    if k in seen: continue
    seen.add(k); out.append({'ask': r['ask'].strip(), 'program': r['program'], 'src': r.get('src', '')})
json.dump(out, open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'), sort_keys=True)
print('%d examples → %s (%d bytes)' % (len(out), os.path.relpath(a.out), os.path.getsize(a.out)))
