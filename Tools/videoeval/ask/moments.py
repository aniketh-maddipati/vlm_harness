#!/usr/bin/env python3
"""Moment search on the T7 clips, measured: frame embeddings (SigLIP 2, the dev server on :1236) rank 1 fps frames for a
query, a local VLM (LM Studio, Qwen3-VL-4B) verifies the top candidates, kept frames merge into moments (clip, in, out).

Everything stays on this Mac: frames go to 127.0.0.1 only (the SigLIP server, LM Studio). Evidence:
~/LuminaEvidence/videoeval/ask/{frames,emb.npz,describe.jsonl,queries.json,search-<date>.json}.

    python3 Tools/videoeval/ask/moments.py embed                 # frames/<clip>/<n>.jpg → emb.npz (n-1 = second in the clip)
    python3 Tools/videoeval/ask/moments.py describe              # every frame → {caption, things, action, place, light} (VLM)
    python3 Tools/videoeval/ask/moments.py propose               # queries.json: ~60 queries + ranges from the descriptions (UNVERIFIED)
    python3 Tools/videoeval/ask/moments.py search [--k 24]       # SigLIP top-k + VLM verify per query → P/R vs queries.json
    python3 Tools/videoeval/ask/moments.py score                 # moment-level P/R, ±2 s, search-only vs search + verify
    python3 Tools/videoeval/ask/moments.py sheet                 # verify sheet (HTML) for the owner: each query's ranges as frames

Ground truth here is the VLM's own per-frame description, matched to the query's words: it is a proposal, marked
"verified": false until the owner ticks it on the sheet. The verify step asks a different, query-specific question, but it
is the same model: P/R against unverified ranges measures agreement, not truth.
"""
import argparse, base64, json, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/videoeval/ask'
FR = EV / 'frames'
SIG = 'http://127.0.0.1:1236'
LMS = 'http://127.0.0.1:1234/v1/chat/completions'
VLM = 'qwen3-vl-4b-instruct-mlx'


def post(url, obj, timeout=300):
    req = urllib.request.Request(url, data=json.dumps(obj).encode(), headers={'content-type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


STRIDE = 2  # seconds between the frames the eval uses (describe ~4 s a frame on this Mac; 1 fps would take 70 min)


def frames(stride=STRIDE):
    out = []
    for d in sorted(p for p in FR.iterdir() if p.is_dir()):
        for f in sorted(d.glob('*.jpg')):
            if (int(f.stem) - 1) % stride == 0:
                out.append((d.name, int(f.stem) - 1, f))
    return out


def b64(f):
    return base64.b64encode(f.read_bytes()).decode()


def embed(a):
    import numpy as np
    F = frames(1); embs = []
    for i in range(0, len(F), 16):
        embs += post(SIG + '/image', {'images': [b64(f) for _, _, f in F[i:i + 16]]})['emb']
        print(f'{i + 16}/{len(F)}', end='\r', flush=True)
    np.savez(EV / 'emb.npz', emb=np.array(embs, dtype='float32'), clip=np.array([c for c, _, _ in F]), sec=np.array([s for _, s, _ in F]))
    print(f'\n{len(F)} frames embedded')


def vlm(f, prompt, max_tokens=200):
    t = time.perf_counter()
    j = post(LMS, {'model': VLM, 'temperature': 0, 'max_tokens': max_tokens, 'messages': [{'role': 'user', 'content': [
        {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + b64(f)}}, {'type': 'text', 'text': prompt}]}]})
    return j['choices'][0]['message']['content'], (time.perf_counter() - t) * 1000


DESCRIBE = ('Describe this video frame for a search index. Answer JSON only: {"caption": one short sentence, "things": [up to 8 short '
            'noun phrases for what is visible], "action": what people or things are doing ("" if nothing), "place": a few words, '
            '"light": one of golden|blue|night|harsh|soft|indoor|backlit}')


def describe(a):
    F = frames(); done = set()
    out = EV / 'describe.jsonl'
    if out.exists():
        done = {(r['clip'], r['sec']) for r in map(json.loads, open(out))}
    todo = [x for x in F if (x[0], x[1]) not in done]

    def one(x):
        c, s, f = x
        try:
            text, ms = vlm(f, DESCRIBE)
            m = re.search(r'\{.*\}', text, re.S)
            d = json.loads(m.group(0)) if m else {'caption': text}
        except Exception as e:
            d, ms = {'err': repr(e)[:120]}, 0
        return dict(clip=c, sec=s, ms=round(ms), **d)
    with open(out, 'a') as fo, ThreadPoolExecutor(4) as ex:
        for i, r in enumerate(ex.map(one, todo)):
            fo.write(json.dumps(r) + '\n'); fo.flush()
            if i % 25 == 0:
                print(f'{i}/{len(todo)} {r.get("caption", "")[:80]}', flush=True)


STOP = set('a an the of in on at with and or to from by is are its it this that some two one three few several'.split())


def words(s):
    s = ' '.join(map(str, s)) if isinstance(s, list) else str(s or '')
    return [w[:-1] if len(w) > 3 and w.endswith('s') and not w.endswith('ss') else w for w in re.findall(r'[a-z]+', s.lower()) if w not in STOP]


def desc_text(r):
    j = lambda v: ' '.join(map(str, v)) if isinstance(v, list) else str(v or '')
    return ' '.join([j(r.get('caption')), j(r.get('things')), j(r.get('action')), j(r.get('place'))])


def _runs(secs, step):
    out = []
    for x in sorted(set(secs)):
        if out and x - out[-1][1] <= step - 1:
            out[-1][1] = x + step
        else:
            out.append([x, x + step])
    return out


def ranges(secs):
    """seconds (1 fps frames) → [[in, out)] runs; a 1 s gap is bridged."""
    out = []
    for s in sorted(set(secs)):
        if out and s - out[-1][1] <= STRIDE - 1:
            out[-1][1] = s + STRIDE
        else:
            out.append([s, s + STRIDE])
    return out


def propose(a):
    """Queries from the VLM's own descriptions: frequent things / actions / places that appear in 2+ clips and on < 40 % of frames."""
    D = [json.loads(l) for l in open(EV / 'describe.jsonl')]
    D = [r for r in D if 'err' not in r and r['sec'] % STRIDE == 0]
    from collections import Counter, defaultdict
    phr = defaultdict(set)
    for r in D:
        th = r.get('things') if isinstance(r.get('things'), list) else []
        for p in th + ([r['action']] if isinstance(r.get('action'), str) and r['action'] else []):
            p = ' '.join(words(p))
            if 1 <= len(p.split()) <= 3 and len(p) > 2:
                phr[p].add((r['clip'], r['sec']))
    clips = lambda S: len({c for c, _ in S})
    cand = sorted(((p, S) for p, S in phr.items() if clips(S) >= 2 and len(S) < 0.4 * len(D) and len(S) >= 3), key=lambda x: -len(x[1]))
    json.dump([{'q': p, 'frames': len(S), 'clips': clips(S)} for p, S in cand[:200]], open(EV / 'candidates.json', 'w'), indent=0)
    print(f'{len(D)} frames described, {len(cand)} candidate phrases → candidates.json (pick queries into queries.src.json)')


def gt_for(q, D):
    """Frames whose description holds every content word of the query (or a listed synonym group)."""
    alts = q.get('any') or [q['q']]
    hits = []
    for r in D:
        t = set(words(desc_text(r)))
        if any(all(w in t for w in words(alt)) for alt in alts):
            hits.append((r['clip'], r['sec']))
    by = {}
    for c, s in hits:
        by.setdefault(c, []).append(s)
    return {c: ranges(S) for c, S in sorted(by.items())}


def build_queries(a):
    """queries.src.json ([{q, any?, aspect}]) → queries.json with ranges from the descriptions, unverified."""
    D = [r for r in map(json.loads, open(EV / 'describe.jsonl')) if 'err' not in r and r['sec'] % STRIDE == 0]
    src = json.load(open(EV / 'queries.src.json'))
    SND = [json.loads(l) for l in open(EV / 'sounds.jsonl')] if (EV / 'sounds.jsonl').exists() else []
    ranges1 = lambda S: [[a_, b] for a_, b in _runs(S, 1)]
    out = []
    for q in src:
        if q.get('aspect', 'frame') == 'frame':
            g, by = gt_for(q, D), 'qwen3-vl-4b describe + word match'
        else:  # sound: Apple's on-device classifier (sounds.swift), 1 s windows, any listed label at ≥ min confidence
            hit = {}
            for r in SND:
                if any(l in q['labels'] and float(c) >= q.get('min', 0.5) for l, c in r['labels']):
                    hit.setdefault(r['clip'], []).append(r['sec'])
            g, by = {c: ranges1(S) for c, S in sorted(hit.items())}, 'SoundAnalysis classifier v1'
        out.append({**q, 'ranges': g, 'seconds': sum(b - a_ for R in g.values() for a_, b in R), 'verified': False, 'by': by})
    json.dump(out, open(EV / 'queries.json', 'w'), indent=1)
    print(f'{len(out)} queries, {sum(1 for q in out if q["seconds"])} with ranges')


VERIFY = 'Does this video frame show {q}? Answer yes or no.'


def search(a):
    import numpy as np
    Z = np.load(EV / 'emb.npz'); keep = Z['sec'] % STRIDE == 0
    E, C, S = Z['emb'][keep], Z['clip'][keep], Z['sec'][keep]
    Q = [q for q in json.load(open(EV / 'queries.json')) if q.get('aspect', 'frame') == 'frame' and q['seconds']]
    files = {(c, s): FR / c / f'{s + 1:04d}.jpg' for c, s in zip(C, S)}
    rows, lat = [], {'text_ms': [], 'rank_ms': [], 'verify_ms': [], 'query_ms': []}
    for q in Q:
        t0 = time.perf_counter()
        t = post(SIG + '/text', {'texts': [q['q']]})
        tq = (time.perf_counter() - t0) * 1000
        t1 = time.perf_counter()
        sim = E @ np.array(t['emb'][0], dtype='float32')
        prob = 1 / (1 + np.exp(-(sim * t['scale'] + t['bias'])))
        kq = max(a.kmin, min(a.k, int((prob >= a.pc).sum())))  # candidates: p ≥ pc, at least kmin, at most k
        order = np.argsort(-sim)[:kq]
        tr = (time.perf_counter() - t1) * 1000
        t2 = time.perf_counter()
        with ThreadPoolExecutor(4) as ex:
            ans = list(ex.map(lambda i: vlm(files[(C[i], int(S[i]))], VERIFY.format(q=q['q']), 4), order))
        tv = (time.perf_counter() - t2) * 1000
        gt = {(c, s) for c, R in q['ranges'].items() for a_, b in R for s in range(a_, b, STRIDE)}
        top = [(str(C[i]), int(S[i])) for i in order]
        yes = [x for x, (txt, _) in zip(top, ans) if txt.strip().lower().startswith('yes')]
        sig = [(str(C[i]), int(S[i])) for i in np.where(prob >= a.p)[0]]
        rec = lambda P: {'tp': len(set(P) & gt), 'fp': len(set(P) - gt), 'fn': len(gt - set(P))}
        lat['text_ms'].append(tq); lat['rank_ms'].append(tr); lat['verify_ms'].append(tv); lat['query_ms'].append(tq + tr + tv)
        rows.append({'q': q['q'], 'gt': len(gt), 'cands': int(kq), 'verified': rec(yes), 'topk': rec(top), 'siglip_p': rec(sig), 'yes': yes, 'ms': round(tq + tr + tv)})
        print(f"{q['q'][:28]:28} gt {len(gt):3}  verify tp {rows[-1]['verified']['tp']:2} fp {rows[-1]['verified']['fp']:2} fn {rows[-1]['verified']['fn']:3}  {rows[-1]['ms']} ms", flush=True)

    def pr(key):
        tp = sum(r[key]['tp'] for r in rows); fp = sum(r[key]['fp'] for r in rows); fn = sum(r[key]['fn'] for r in rows)
        P = tp / (tp + fp) if tp + fp else 0; R = tp / (tp + fn) if tp + fn else 0
        macroP = sum(r[key]['tp'] / max(1, r[key]['tp'] + r[key]['fp']) for r in rows) / len(rows)
        macroR = sum(r[key]['tp'] / max(1, r[key]['tp'] + r[key]['fn']) for r in rows) / len(rows)
        return {'P': round(P, 3), 'R': round(R, 3), 'macroP': round(macroP, 3), 'macroR': round(macroR, 3)}
    q = lambda L, p: round(sorted(L)[min(len(L) - 1, int(p * len(L)))], 1)
    rep = {'queries': len(rows), 'k': a.k, 'kmin': a.kmin, 'pc': a.pc, 'cands_mean': round(sum(r['cands'] for r in rows) / len(rows), 1), 'siglip_p': a.p, 'frames': int(len(C)), 'unit': f'frames every {STRIDE} s',
           'verified': pr('verified'), 'topk_unverified': pr('topk'), 'siglip_threshold': pr('siglip_p'),
           'latency': {k: {'p50': q(v, .5), 'p95': q(v, .95)} for k, v in lat.items()}, 'gt': 'UNVERIFIED (VLM describe + word match)'}
    out = EV / f"search-{time.strftime('%Y-%m-%d')}-k{a.k}.json"
    json.dump({'report': rep, 'rows': rows}, open(out, 'w'), indent=1)
    print(json.dumps(rep, indent=1))


def score(a):
    """Moment-level P/R from the newest search run: predicted frames → moments (runs on the 2 s grid); a predicted moment is
    right if it overlaps a proposed range of the same clip within ±tol s, a proposed range is found if a predicted moment
    does. Search-only (SigLIP p ≥ --p) and search + verify, side by side."""
    import numpy as np
    run = json.load(open(sorted(EV.glob('search-*.json'))[-1]))
    Z = np.load(EV / 'emb.npz'); keep = Z['sec'] % STRIDE == 0
    E, C, S = Z['emb'][keep], Z['clip'][keep], Z['sec'][keep]
    Q = {q['q']: q for q in json.load(open(EV / 'queries.json'))}
    t = post(SIG + '/text', {'texts': [r['q'] for r in run['rows']]})
    T = np.array(t['emb'], dtype='float32'); prob = 1 / (1 + np.exp(-((E @ T.T) * t['scale'] + t['bias'])))
    tol = a.tol

    def moments(frames):
        by = {}
        for c, s_ in frames:
            by.setdefault(c, []).append(s_)
        return [(c, x, y) for c, L in by.items() for x, y in ranges(L)]
    near = lambda m, n: m[0] == n[0] and m[1] - tol < n[2] and n[1] - tol < m[2]

    def pr(pred_frames_by_q):
        tp = fp = found = total = 0; per = []
        for r in run['rows']:
            gt = [(c, x, y) for c, R in Q[r['q']]['ranges'].items() for x, y in R]
            pm = moments(pred_frames_by_q[r['q']])
            ok = sum(any(near(m, g) for g in gt) for m in pm); hit = sum(any(near(g, m) for m in pm) for g in gt)
            tp += ok; fp += len(pm) - ok; found += hit; total += len(gt)
            per.append((r['q'], ok, len(pm), hit, len(gt)))
        return {'P': round(tp / max(1, tp + fp), 3), 'R': round(found / max(1, total), 3), 'pred_moments': tp + fp, 'gt_moments': total}, per
    sig = {r['q']: [(str(C[i]), int(S[i])) for i in np.where(prob[:, j] >= a.p)[0]] for j, r in enumerate(run['rows'])}
    ver = {r['q']: [tuple(x) for x in r['yes']] for r in run['rows']}
    out = {'tol_s': tol, 'siglip_only': pr(sig)[0], 'siglip_plus_verify': pr(ver)[0], 'frame_level': {k: run['report'][k] for k in ('siglip_threshold', 'verified')},
           'latency': run['report']['latency'], 'per_query_verify': pr(ver)[1]}
    json.dump(out, open(EV / f"score-{time.strftime('%Y-%m-%d')}.json", 'w'), indent=1)
    print(json.dumps({k: v for k, v in out.items() if k != 'per_query_verify'}, indent=1))


def sheet(a):
    """One HTML page: each query, its proposed ranges as frame strips, a yes/no per range. Saved choices download as JSON."""
    Q = json.load(open(EV / 'queries.json'))
    th = lambda c, s: (FR / c / f'{s + 1:04d}.jpg')
    blocks = []
    for i, q in enumerate(Q):
        items = []
        for c, R in q['ranges'].items():
            for j, (a_, b) in enumerate(R):
                secs = sorted({a_, (a_ + b - 1) // 2, b - 1})
                imgs = ''.join(f'<img loading="lazy" src="frames/{c}/{s + 1:04d}.jpg" title="{c} {s}s">' for s in secs if th(c, s).exists())
                if q.get('aspect') == 'sound':
                    imgs += f'<audio controls preload="none" src="audio/{c}.wav#t={a_},{b}"></audio>'
                rid = f'{i}:{c}:{a_}-{b}'
                items.append(f'<div class="r"><div class="m">{c} · {a_}–{b} s</div><div class="s">{imgs}</div>'
                             f'<label><input type="radio" name="{rid}" value="yes">yes</label><label><input type="radio" name="{rid}" value="no">no</label></div>')
        blocks.append(f'<section id="q{i}"><h2>{i + 1}. {q["q"]} <small>{q.get("aspect", "frame")} · {q["seconds"]} s · {len(items)} ranges</small> <button class="all" onclick="allYes({i})">all yes</button></h2>'
                      f'{"".join(items) or "<p>no range proposed</p>"}<label class="miss">missing ranges: <input name="miss:{i}" placeholder="C0012 4-9, …"></label></section>')
    html = ('<!doctype html><meta charset=utf-8><title>Moment queries: verify</title><style>body{font:13px -apple-system,sans-serif;margin:16px;background:#1e1d1b;color:#efece6}'
            'h2{font:600 15px -apple-system;margin:22px 0 6px}small{color:#9a958d;font-weight:400}.r{display:flex;gap:10px;align-items:center;margin:4px 0}'
            '.m{width:120px;color:#b8b3ab}.s img{height:54px;margin-right:2px;border-radius:3px}.s audio{height:28px;vertical-align:middle;margin-left:6px}label{margin-right:8px}.miss input{width:260px;background:#2a2927;color:#efece6;border:1px solid #444}'
            'button{padding:3px 9px;background:#3a3936;color:#efece6;border:0;border-radius:6px}#save{position:fixed;top:12px;right:16px;padding:8px 14px;background:#ffd27a;color:#1e1d1b;border-radius:8px;font-weight:700}</style>'
            '<h1>Moment queries: proposed, unverified</h1><p>Frame queries: ranges from Qwen3-VL-4B describing every 2 s. Sound queries: Apple’s on-device sound classifier. Tick yes / no per range (frames shown: first, middle, last). Add ranges it missed. Save downloads verify.json: put it in ~/LuminaEvidence/videoeval/ask/.</p>'
            '<button id="save" onclick="save()">Save</button>' + ''.join(blocks) +
            '<script>function allYes(i){document.querySelectorAll("#q"+i+" input[value=yes]").forEach(e=>e.checked=true)}function save(){const o={};document.querySelectorAll("input").forEach(e=>{if(e.type==="radio"?e.checked:e.value)o[e.name]=e.value});'
            'const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(o,null,1)],{type:"application/json"}));a.download="verify.json";a.click()}</script>')
    (EV / 'verify-sheet.html').write_text(html)
    print(EV / 'verify-sheet.html')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['embed', 'describe', 'propose', 'queries', 'search', 'score', 'sheet'])
    ap.add_argument('--tol', type=float, default=2, help='score: ± seconds a moment may miss by')
    ap.add_argument('--k', type=int, default=96, help='at most this many candidates verified per query')
    ap.add_argument('--p', type=float, default=0.03, help='SigLIP-only baseline: frames with sigmoid prob ≥ p')
    ap.add_argument('--pc', type=float, default=0.01, help='verify candidates: SigLIP prob ≥ pc')
    ap.add_argument('--kmin', type=int, default=16)
    a = ap.parse_args()
    {'embed': embed, 'describe': describe, 'propose': propose, 'queries': build_queries, 'search': search, 'score': score, 'sheet': sheet}[a.cmd](a)
