#!/usr/bin/env python3
# Find-by-meaning over each tier's index. Query → expansion (lexicon.json, or the on-device model's expand.json) → hits.
#   match.py <evidence dir> [lexicon.json|expand.json] > hits.json
# Tier 1: Vision labels (conf >= 0.3) or OCR text containing a sign string. Tiers 2/3: caption + tags + subject contain a word.
# "on the left": a person box centred left of 0.4 (tier 1 human rectangles, tier 3 subject box, tier 2 its side word).
import json, os, re, sys
ev = sys.argv[1]; lex = json.load(open(sys.argv[2]))
PEOPLE = ['person', 'woman', 'man', 'girl', 'boy', 'people', 'tourist', 'lady', 'child', 'traveller', 'traveler']
def load(p):
    p = os.path.join(ev, p)
    return {r['file']: r for r in map(json.loads, open(p)) if 'error' not in r} if os.path.exists(p) else {}
def has(text, words): return any(re.search(r'(?<![a-z])' + re.escape(w.lower().replace('_', ' ')) + r'(?![a-z])', text) for w in words)
def t1(r, q, e):
    if q.endswith('on the left'): return any(b[0] + b[2] / 2 < 0.4 and b[2] * b[3] >= 0.02 for b in r['people'])
    labs = {k for k, c in r['labels'] if c >= 0.3}; txt = ' '.join(r['text']).lower()
    return bool(labs & set(e.get('labels', []))) or any(s.lower() in txt for s in e.get('signs', []) if len(s) > 1)
def words(r): return (r.get('caption', '') + ' | ' + ' '.join(r.get('tags', [])) + ' | ' + r.get('subject', '')).lower()
def t2(r, q, e):
    if q.endswith('on the left'): return r.get('side') == 'left' and has(r.get('subject', '').lower(), PEOPLE)
    return has(words(r), e.get('words', []))
def t3(r, q, e):
    if q.endswith('on the left'):
        b = r.get('box') or [0, 0, 0, 0]
        return has(r.get('subject', '').lower(), PEOPLE) and (b[0] + b[2]) / 2 < 400 and b[2] > b[0]
    return has(words(r), e.get('words', []))
out = {}
for name, idx, fn in [('t1', load('tier1.jsonl'), t1), ('t2', load('tier2.jsonl'), t2), ('t3-8b', load('tier3-8b.jsonl'), t3), ('t3-4b', load('tier3-4b.jsonl'), t3)]:
    if not idx: continue
    out[name] = {q: sorted(f for f, r in idx.items() if fn(r, q, e)) for q, e in lex.items()}
    out[name]['_n'] = len(idx)
json.dump(out, sys.stdout, indent=0)
