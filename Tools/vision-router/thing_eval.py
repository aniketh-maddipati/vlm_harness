# Thing-word eval: how well does each way of reading a bare thing word ("automobile", "dog") pick the photos that show it?
#   vision  : Apple Vision's scene labels, the line's old path (the label itself, or the labels lumina-ask's WORDS.scene maps the word to)
#   4b      : the 4B index's own tags / subject contain the word
#   siglip  : SigLIP 2 base, cut max(0.003, 0.1 · best), no found test
#   union   : vision ∪ app
#   all3    : vision ∪ 4b ∪ app
#   vote    : in at least two of vision, 4b, siglip; or app
#   app     : what Lumina Dev does now: siglip, and the word counts only if the 4B says yes on 2 of the top 3 and best ≥ 0.008 (else 0)
# Truth: Qwen3-VL-8B (LM Studio, 127.0.0.1:1234) answers yes / no per photo. Every photo of the card shoot (58) is judged for
# every word; on the November shoot (906) the pool is every photo any method keeps plus SigLIP's top 40, capped at 100.
# Recall there is relative to the pool (standard pooled-IR caveat). Nothing leaves the Mac; judgments are cached.
#   ~/LuminaEvidence/venv-siglip/bin/python Tools/vision-router/thing_eval.py [--words a,b] [--limit-s 3600]
import base64, io, json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
os.environ.setdefault('HF_HUB_OFFLINE', '1')
import numpy as np, torch
from PIL import Image
from transformers import AutoModel, AutoProcessor

EV = os.path.expanduser('~/LuminaEvidence/vision-router'); OUT = os.path.join(EV, 'thing-eval'); os.makedirs(OUT, exist_ok=True)
WORDS = ['automobile', 'car', 'vehicle', 'motorcycle', 'scooter', 'bicycle', 'bus', 'truck', 'boat', 'train', 'airplane',
         'dog', 'cat', 'bird', 'child', 'food', 'tree', 'flower', 'bridge', 'tower', 'river', 'umbrella', 'lantern', 'statue']
args = sys.argv[1:]
if '--words' in args: WORDS = args[args.index('--words') + 1].split(',')
LIMIT = float(args[args.index('--limit-s') + 1]) if '--limit-s' in args else 3600
T0 = time.time(); CACHED_ONLY = '--cached-only' in args
# lumina-ask's WORDS.scene, for the vision path (word → labels it may mean)
SCENE = {'cars': ['automobile', 'car', 'vehicle'], 'car': ['automobile', 'car', 'vehicle'], 'motorbike': ['motorcycle', 'scooter', 'moped'],
         'bikes': ['bicycle', 'motorcycle', 'scooter'], 'trees': ['tree', 'foliage', 'plant'], 'river': ['river', 'water', 'liquid'],
         'food': ['food', 'dish', 'meal'], 'dogs': ['dog'], 'cats': ['cat'], 'flowers': ['flower', 'plant'], 'towers': ['tower', 'clock tower', 'skyscraper'],
         'tower': ['tower', 'clock tower', 'skyscraper']}
# the tight map the app uses: a word means its own label, plus only labels that are the same thing
TIGHT = {'car': ['automobile', 'car'], 'automobile': ['automobile', 'car'], 'vehicle': ['vehicle', 'automobile', 'car', 'bus', 'truck', 'motorcycle', 'bicycle', 'scooter', 'train'],
         'motorcycle': ['motorcycle', 'moped'], 'scooter': ['scooter', 'moped'], 'tower': ['tower', 'clock tower'], 'flower': ['flower'], 'tree': ['tree'], 'river': ['river'], 'food': ['food', 'dish', 'meal']}
L1 = [json.loads(l) for l in open(os.path.join(EV, 'tier1.jsonl'))]
L4 = [json.loads(l) for l in open(os.path.join(EV, 'tier3-4b.jsonl'))]
meta = json.load(open(os.path.join(EV, 'siglip/base.json'))); files = meta['files']
E = torch.tensor(np.load(os.path.join(EV, 'siglip/base.npy')).astype(np.float32))
def fname(r): return r.get('file') or r.get('name')
vis, visc = {}, {}
for i, r in enumerate(L1):
    f = fname(r) or files[i]
    labs = sorted([(n.lower().replace('_', ' '), c) for n, c in r.get('labels', []) if c >= 0.25], key=lambda x: -x[1])[:12]
    vis[f] = {n for n, _ in labs}; visc[f] = {n: c for n, c in labs}
def sing(w): return w[:-1] if len(w) > 3 and w.endswith('s') and not w.endswith('ss') else w
def words(s): return {sing(w) for w in re.findall(r'[a-z]+', (s or '').lower())}
tag4 = {fname(r): words(' '.join(r.get('tags') or []) + ' ' + (r.get('subject') or '')) for r in L4}

dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
mid = 'google/siglip2-base-patch16-224'
model = AutoModel.from_pretrained(mid, torch_dtype=torch.float16).to(dev).eval(); proc = AutoProcessor.from_pretrained(mid)
scale, bias = float(model.logit_scale.exp()), float(model.logit_bias)
def probs(q):
    x = proc(text=['this is a photo of ' + q + '.'], padding='max_length', max_length=64, return_tensors='pt').to(dev)
    with torch.no_grad():
        t = model.get_text_features(**x); t = t.pooler_output if hasattr(t, 'pooler_output') else t
    t = torch.nn.functional.normalize(t.float(), dim=-1).cpu()
    return torch.sigmoid(scale * (E @ t[0]) + bias).numpy()

def ask(mdl, f, word, cache):
    k = mdl + '|' + f + '|' + word
    if k in cache: return cache[k]
    if CACHED_ONLY: return None   # --cached-only: an unjudged photo counts as not shown
    im = Image.open(os.path.join(EV, 'thumbs', f)).convert('RGB'); im.thumbnail((512, 512)); b = io.BytesIO(); im.save(b, 'JPEG', quality=85)
    art = 'an' if word[0] in 'aeiou' else 'a'
    body = {'model': mdl, 'temperature': 0, 'max_tokens': 4, 'messages': [{'role': 'user', 'content': [
        {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()}},
        {'type': 'text', 'text': f'Does this photo clearly show {art} {word}? Answer only yes or no.'}]}]}
    for _ in range(3):
        try:
            req = urllib.request.Request('http://127.0.0.1:1234/v1/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json'})
            a = json.load(urllib.request.urlopen(req, timeout=120))['choices'][0]['message']['content'].strip().lower()
            cache[k] = 'yes' if a.startswith('yes') else 'no'; return cache[k]
        except Exception as e: err = str(e)
    cache[k] = None; return None

CP = os.path.join(OUT, 'judge-cache.json'); cache = json.load(open(CP)) if os.path.exists(CP) else {}
def save(): json.dump(cache, open(CP, 'w'))
J8, J4 = 'qwen3-vl-8b-instruct-mlx', 'qwen3-vl-4b-instruct-mlx'
shoots = {'card': [i for i, f in enumerate(files) if f.startswith('card-')], 'nov': [i for i, f in enumerate(files) if f.startswith('nov-')]}
rows = []
for w in WORDS:
    if time.time() - T0 > LIMIT: print('limit reached', flush=True); break
    p = probs(w); sw = sing(w); vlabs = set(SCENE.get(w, [])) | {w, sw}
    for sh, idx in shoots.items():
        fs = [files[i] for i in idx]; ps = p[idx]; best = float(ps.max()); cut = max(0.003, 0.1 * best)
        order = np.argsort(-ps); kept = [fs[i] for i in order if ps[i] >= cut]
        top3 = kept[:3]
        with ThreadPoolExecutor(3) as ex: y4 = list(ex.map(lambda f: ask(J4, f, w, cache), top3))
        found = sum(1 for a in y4 if a == 'yes') >= min(2, len(top3)) and best >= 0.008 and len(top3) > 0
        M = {'vision': {f for f in fs if vis.get(f, set()) & vlabs}, '4b': {f for f in fs if sw in tag4.get(f, set())},
             'siglip': set(kept), 'app': set(kept) if found else set()}
        M['union'] = M['vision'] | M['app']
        tl = set(TIGHT.get(w, [w, sw])); vt = {f for f in fs if vis.get(f, set()) & tl}; pf = {fs[i]: float(ps[i]) for i in range(len(fs))}
        for X in (0.001, 0.002, 0.003): M[f'mix{X}'] = {f for f in vt if pf[f] >= X or f in M['4b']} | M['4b'] | M['app']
        M['mixT'] = vt | M['4b'] | M['app']
        for C in (0.4, 0.6): M[f'mixC{C}'] = {f for f in vt if visc.get(f, {}).get(next(iter(vis[f] & tl)), 0) >= C} | M['4b'] | M['app']
        M['all3'] = M['vision'] | M['4b'] | M['app']
        M['vote'] = {f for f in fs if (f in M['vision']) + (f in M['4b']) + (f in M['siglip']) >= 2} | M['app']
        pool = fs if sh == 'card' else list(dict.fromkeys([f for m in M.values() for f in m] + [fs[i] for i in order[:40]]))[:100]
        with ThreadPoolExecutor(4) as ex: J = dict(zip(pool, ex.map(lambda f: ask(J8, f, w, cache), pool)))
        save()
        truth = {f for f, a in J.items() if a == 'yes'}
        r = {'word': w, 'shoot': sh, 'truth': len(truth), 'pool': len(pool), 'best': round(best, 4), 'found': found, 'y4': y4}
        for k, S in M.items():
            S = S & set(pool) if sh == 'nov' else S
            tp = len(S & truth); r[k] = {'n': len(S), 'tp': tp, 'P': round(tp / len(S), 2) if S else None, 'R': round(tp / len(truth), 2) if truth else None}
        rows.append(r); print(json.dumps(r), flush=True)
json.dump(rows, open(os.path.join(OUT, 'rows.json'), 'w'), indent=1)
# summary: per method, words where the thing is there (truth > 0) and where it is not
for sh in ['card', 'nov', 'all']:
    R = [r for r in rows if sh == 'all' or r['shoot'] == sh]
    print(f'\n== {sh}: {len(R)} word·shoot')
    for k in ['vision', '4b', 'siglip', 'app', 'union', 'all3', 'vote', 'mixT', 'mixC0.4', 'mixC0.6']:
        pres = [r for r in R if r['truth'] > 0]; absn = [r for r in R if r['truth'] == 0]
        P = [r[k]['P'] for r in pres if r[k]['P'] is not None]; Rr = [r[k]['R'] for r in pres]
        tp = sum(r[k]['tp'] for r in pres); n = sum(r[k]['n'] for r in pres); t = sum(r['truth'] for r in pres)
        fp_abs = sum(r[k]['n'] for r in absn); zero_ok = sum(1 for r in absn if r[k]['n'] == 0)
        print(f"{k:7s} present {len(pres):2d}: micro P {tp / max(n, 1):.2f} R {tp / max(t, 1):.2f} | macro P {np.mean(P) if P else 0:.2f} R {np.mean(Rr) if Rr else 0:.2f} | absent {len(absn):2d}: says 0 on {zero_ok}, {fp_abs} wrong photos")
