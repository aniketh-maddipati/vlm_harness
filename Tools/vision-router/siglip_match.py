# lumina.match, research form: a plan step's content phrase → a score per photo, with the cut computed here.
# The contract agreed with loose-phrasing (shared notes ask-plan-format.md, "Score"):
#   in : [{content, without?, look? (string or list), rel?, ids?}]   rel overrides REL (broaden / fewer: 0.25 → 0.1 → 0.05 → 0.02)
#        look 'index': captions of the photos the 4B index names with content's capitalised words (up to 6)   look = the text model's visual rewrite of a name ("a tall white tower in the city")
#   out: [{scores: {id: p}, cut, best, found, sure: [id], without_cut, model, ms}]
# p is SigLIP 2's own match probability (sigmoid of scale · cos + bias), max over content and look.
# cut is per query, relative to the best photo: max(FLOOR, REL · best). One fixed cut per model fails on bare words
# (food, boats rank right but score low). found = some kept photo is sure, or best ≥ STRONG (without 4B tags: best ≥ FOUND);
# otherwise the step declines ("nothing looks like …"). best alone can't: "shots at f/1.8" 0.032 beats "boats" 0.008.
# sure = kept ids the 4B index also tags with a content word (4B ∩ SigLIP measured P 0.94–0.98); the rest are "maybe".
# A keep / drop action still runs the 4B check on each kept id before it acts (router.cjs), not here.
#   ~/LuminaEvidence/venv-siglip/bin/python siglip_match.py <model> <index prefix> <requests.json | -> [4b.jsonl] > out.json
# From Node: spawnSync(py, [script, model, prefix, '-', tags], {input: JSON.stringify(reqs)}) → JSON.parse(stdout).
# ids = preview names in the index (e.g. card-<file>.jpg); unknown ids are skipped and listed in `unknown`.
import json, os, re, sys, time
import numpy as np, torch
from transformers import AutoModel, AutoProcessor

FLOOR, REL, FOUND, STRONG = 0.003, 0.1, 0.01, 0.1   # REL 0.25 → 0.1 (owner: broad; 15 asks mean P .83→.78, R .54→.67)
os.environ.setdefault('HF_HUB_OFFLINE', '1')
mid, prefix, reqf = sys.argv[1:4]
tagf = sys.argv[4] if len(sys.argv) > 4 else None
meta = json.load(open(prefix + '.json')); files = meta['files']
E = torch.tensor(np.load(prefix + '.npy').astype(np.float32))
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
model = AutoModel.from_pretrained(mid, torch_dtype=torch.float16).to(dev).eval()
proc = AutoProcessor.from_pretrained(mid)
scale, bias = float(model.logit_scale.exp()), float(model.logit_bias)

def sing(w): return w[:-1] if len(w) > 3 and w.endswith('s') and not w.endswith('ss') else w
def words(s): return {sing(w) for w in re.findall(r'[a-z]+', (s or '').lower()) if len(w) > 2} - {'the', 'and', 'with', 'photo', 'photos', 'show', 'some'}
tags = {}
if tagf:
    for line in open(tagf):
        r = json.loads(line); tags[r['file']] = words(' '.join(r.get('tags') or []) + ' ' + (r.get('subject') or ''))

def probs(q):
    x = proc(text=['this is a photo of ' + q + '.'], padding='max_length', max_length=64, return_tensors='pt').to(dev)
    with torch.no_grad():
        t = model.get_text_features(**x); t = t.pooler_output if hasattr(t, 'pooler_output') else t
    t = torch.nn.functional.normalize(t.float(), dim=-1).cpu()[0]
    return torch.sigmoid(scale * (E @ t) + bias).numpy()

caps = []
if tagf:
    for line in open(tagf):
        r = json.loads(line); caps.append(((r.get('subject') or '').lower(), (' '.join(r.get('tags') or []) + ' ' + (r.get('caption') or '')).lower(), r.get('caption') or ''))
def index_look(content):
    name = [w.lower() for w in re.findall(r"[A-Z][a-z]+", content)]
    if not name: return []
    hit = [c for c in caps if all(w in c[0] + ' ' + c[1] for w in name)]
    hit.sort(key=lambda c: not all(w in c[0] for w in name))   # photos whose subject is the name first
    return [c[2] for c in hit[:6]]

probs('warm up')
out = []
for r in json.load(sys.stdin if reqf == '-' else open(reqf)):
    t0 = time.perf_counter()
    pos = {f: i for i, f in enumerate(files)}
    idx = [pos[i] for i in r['ids'] if i in pos] if r.get('ids') else list(range(len(files)))
    unknown = [i for i in r.get('ids') or [] if i not in pos]
    look = r.get('look'); look = [look] if isinstance(look, str) and look != 'index' else look
    if look == 'index': look = index_look(r['content'])
    p = np.maximum.reduce([probs(q) for q in [r['content'], *(look or [])] if q])[idx]
    rel = float(r.get('rel', REL)); best = float(p.max()) if len(p) else 0.0; cut = max(FLOOR, rel * best)
    keep = {files[i]: float(v) for i, v in zip(idx, p)}
    res = {'content': r['content'], 'best': round(best, 4), 'cut': round(cut, 4), 'found': best >= FOUND, 'unknown': unknown, 'rel': rel, 'looks': look or []}
    if r.get('without'):
        w = probs(r['without'])[idx]; wcut = max(FLOOR, REL * float(w.max()))
        res['without_cut'] = round(wcut, 4); res['without'] = {files[i]: round(float(v), 4) for i, v in zip(idx, w) if v >= wcut}
    want = words(r['content'])
    kept = [f for f, v in keep.items() if v >= cut and f not in res.get('without', {})]
    res['kept'] = len(kept); res['sure'] = sorted(f for f in kept if tags.get(f, set()) & want)
    res['found'] = (bool(res['sure']) or best >= STRONG) if tags else best >= FOUND
    res['scores'] = {f: round(v, 4) for f, v in sorted(keep.items(), key=lambda kv: -kv[1]) if v >= FLOOR}
    res['model'] = mid; res['ms'] = round((time.perf_counter() - t0) * 1000, 1)
    out.append(res)
json.dump(out, sys.stdout, indent=1)
