#!/usr/bin/env python3
"""Moment search on the T7 clips, measured: frame embeddings (SigLIP 2, the dev server on :1236) rank 1 fps frames for a
query, a local VLM (LM Studio, Qwen3-VL-4B) verifies the top candidates, kept frames merge into moments (clip, in, out).

Everything stays on this Mac: frames go to 127.0.0.1 only (the SigLIP server, LM Studio). Evidence:
~/LuminaEvidence/videoeval/ask/{frames,emb.npz,describe.jsonl,queries.json,search-<date>.json}.

    python3 Tools/videoeval/ask/moments.py embed                 # frames/<clip>/<n>.jpg → emb.npz (n-1 = second in the clip)
    python3 Tools/videoeval/ask/moments.py describe              # every frame → {caption, things, action, place, light} (VLM)
    python3 Tools/videoeval/ask/moments.py propose               # queries.json: ~60 queries + ranges from the descriptions (UNVERIFIED)
    python3 Tools/videoeval/ask/moments.py search [--expand]     # SigLIP top-k + VLM verify per query (+ the rest of each clip with a yes)
    python3 Tools/videoeval/ask/moments.py score [--run f]       # moment P/R ±2 s vs the VLM labels and the owner's marks (verify.json)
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
CACHE = EV / 'verify-cache.jsonl'  # {q, clip, sec, yes, ms}: one VLM answer per (query, frame), reused by every later run


def load_cache():
    """The verify answers so far. Seeded once from the first k96 run (its yes frames, and its candidates without a yes as no)."""
    import numpy as np
    if not CACHE.exists():
        first = EV / 'search-2026-12-04-k96.json'
        if first.exists():
            run = json.load(open(first)); Z = np.load(EV / 'emb.npz'); keep = Z['sec'] % STRIDE == 0
            E, C, S = Z['emb'][keep], Z['clip'][keep], Z['sec'][keep]
            t = post(SIG + '/text', {'texts': [r['q'] for r in run['rows']]}); T = np.array(t['emb'], dtype='float32')
            with open(CACHE, 'w') as f:
                for j, r in enumerate(run['rows']):
                    yes = {tuple(x) for x in r['yes']}
                    for i in np.argsort(-(E @ T[j]))[:r['cands']]:
                        k = (str(C[i]), int(S[i]))
                        f.write(json.dumps({'q': r['q'], 'clip': k[0], 'sec': k[1], 'yes': k in yes, 'ms': None, 'seed': 'k96'}) + '\n')
    out = {}
    for l in open(CACHE) if CACHE.exists() else []:
        r = json.loads(l); out[(r['q'], r['clip'], r['sec'])] = r['yes']
    return out


# Post-processing, fixed by 2-fold cross-validation over the 51 queries (both folds chose the same values; the scratch
# studies of 2026-12-04, on the k96 run and then on the clip-top 2 + expand run). A yes counts when its own SigLIP prob is
# ≥ max(yes_abs, yes_rel × the query's best frame); verified frames grow into neighbours (±4 s) whose 5-frame smoothed
# prob is ≥ grow_p and that the VLM didn't say no to; frames ≤ gap s apart merge; a moment needs min_yes verified frames.
# SigLIP-only: smoothed prob ≥ sig_p, merged at sig_gap.
POST = {'w': 5, 'yes_abs': 0.002, 'yes_rel': 0.01, 'grow_p': 0.002, 'gap': 8, 'min_yes': 2, 'sig_p': 0.01, 'sig_gap': 16}


def smooth(p, C, S, w):
    import numpy as np
    out = p.copy()
    for c in set(C.tolist()):
        I = np.where(C == c)[0]; I = I[np.argsort(S[I])]
        out[I] = np.convolve(np.pad(p[I], (w // 2, w // 2), mode='edge'), np.ones(w) / w, 'valid')
    return out


def merge(frames, gap):
    """(clip, sec) frames → moments (clip, in, out): neighbours ≤ gap s apart join."""
    out = []
    for c, s_ in sorted(set(frames)):
        if out and out[-1][0] == c and s_ - out[-1][2] <= gap:
            out[-1][2] = s_ + STRIDE
        else:
            out.append([c, s_, s_ + STRIDE])
    return [tuple(m) for m in out]


def search(a):
    """SigLIP ranks every frame; the VLM answers yes / no on the candidates (global: p ≥ pc, kmin…k), then, with --expand, on
    the rest of each clip that got a yes (frames with p ≥ --lo, best first, at most --per-clip). --clip-top N adds each clip's
    best N frames to the first stage, so a broad query reaches clips the global top-k never ranks. Answers are cached."""
    import numpy as np
    Z = np.load(EV / 'emb.npz'); keep = Z['sec'] % STRIDE == 0
    E, C, S = Z['emb'][keep], Z['clip'][keep], Z['sec'][keep]
    Q = [q for q in json.load(open(EV / 'queries.json')) if q.get('aspect', 'frame') == 'frame' and q['seconds']]
    files = {(str(c), int(s)): FR / str(c) / f'{int(s) + 1:04d}.jpg' for c, s in zip(C, S)}
    cache = load_cache(); fc = open(CACHE, 'a')
    rows, lat = [], {'text_ms': [], 'rank_ms': [], 'verify_ms': [], 'expand_ms': [], 'expand_new': []}

    def ask(q, keys):
        new = [k for k in keys if (q, *k) not in cache]
        t = time.perf_counter()
        def one(k):  # one retry (LM Studio answers 500 while another session loads a model); a frame still failing stays unasked
            for i in range(2):
                try:
                    return vlm(files[k], VERIFY.format(q=q), 4)
                except Exception:
                    time.sleep(5)
            return None
        with ThreadPoolExecutor(4) as ex:
            ans = list(ex.map(one, new))
        for k, x in zip(new, ans):
            if x is None:
                continue
            txt, ms = x
            cache[(q, *k)] = txt.strip().lower().startswith('yes')
            fc.write(json.dumps({'q': q, 'clip': k[0], 'sec': k[1], 'yes': cache[(q, *k)], 'ms': round(ms)}) + '\n'); fc.flush()
        return (time.perf_counter() - t) * 1000, len(new)
    for q in Q:
        t0 = time.perf_counter(); t = post(SIG + '/text', {'texts': [q['q']]}); tq = (time.perf_counter() - t0) * 1000
        t1 = time.perf_counter()
        sim = E @ np.array(t['emb'][0], dtype='float32'); prob = 1 / (1 + np.exp(-(sim * t['scale'] + t['bias'])))
        kq = max(a.kmin, min(a.k, int((prob >= a.pc).sum()))); order = np.argsort(-sim)[:kq]
        tr = (time.perf_counter() - t1) * 1000
        cands = [(str(C[i]), int(S[i])) for i in order]
        if a.clip_top:  # top-k per clip, not only global: every clip's best frames, so a broad query reaches every clip
            for c in sorted(set(C.tolist())):
                I = np.where(C == c)[0]; I = I[np.argsort(-sim[I])][:a.clip_top]
                cands += [(c, int(S[i])) for i in I if prob[i] >= a.clip_lo and (c, int(S[i])) not in cands]
        tv, _ = ask(q['q'], cands)
        te = nn = 0
        if a.expand:
            hit = {c for c, s_ in cands if cache.get((q['q'], c, s_))}
            more = []
            for c in sorted(hit):
                I = np.where(C == c)[0]; I = I[np.argsort(-sim[I])]
                more += [(c, int(S[i])) for i in I if prob[i] >= a.lo and (c, int(S[i])) not in cands][:a.per_clip]
            te, nn = ask(q['q'], more); cands += more
        cands = [k for k in cands if (q['q'], *k) in cache]
        yes = [k for k in cands if cache[(q['q'], *k)]]
        lat['text_ms'].append(tq); lat['rank_ms'].append(tr); lat['verify_ms'].append(tv); lat['expand_ms'].append(te); lat['expand_new'].append(nn)
        rows.append({'q': q['q'], 'cands': int(kq), 'asked': len(cands), 'yes': yes, 'no': [k for k in cands if k not in yes]})
        print(f"{q['q'][:28]:28} asked {len(cands):3} yes {len(yes):3}  new {nn:3} {round(te)} ms", flush=True)
    qt = lambda L, p: round(sorted(L)[min(len(L) - 1, int(p * len(L)))], 1)
    rep = {'queries': len(rows), 'k': a.k, 'kmin': a.kmin, 'pc': a.pc, 'clip_top': a.clip_top, 'clip_lo': a.clip_lo, 'expand': a.expand, 'lo': a.lo, 'per_clip': a.per_clip,
           'asked_mean': round(sum(r['asked'] for r in rows) / len(rows), 1), 'frames': int(len(C)), 'unit': f'frames every {STRIDE} s',
           'latency': {k: {'p50': qt(v, .5), 'p95': qt(v, .95)} for k, v in lat.items()},
           'latency_note': 'verify_ms counts only answers not already cached (the k96 seed has none); expand_ms is the second stage alone'}
    out = EV / f"search-{time.strftime('%Y-%m-%d')}-k{a.k}{f'-clip{a.clip_top}' if a.clip_top else ''}{'-expand' if a.expand else ''}.json"
    json.dump({'report': rep, 'rows': rows}, open(out, 'w'), indent=1)
    print(json.dumps(rep, indent=1)); print(out)


def load_marks():
    """The owner's marks (verify.json from the sheet) → {query: [(clip, in, out)]} of ranges marked yes, plus missing ranges."""
    f = EV / 'verify.json'
    if not f.exists():
        return None
    v = json.load(open(f)); Q = json.load(open(EV / 'queries.json')); out = {q['q']: [] for q in Q}
    for k, ans in v.items():
        if k.startswith('miss:'):
            q = Q[int(k[5:])]['q']
            for part in re.split(r'\s*,\s*', ans.strip()):
                m = re.match(r'(\S+)\s+(\d+)\s*-\s*(\d+)', part)
                if m:
                    out[q].append((m.group(1), int(m.group(2)), int(m.group(3))))
        elif ans == 'yes':
            i, c, r = k.split(':'); x, y = r.split('-')
            out[Q[int(i)]['q']].append((c, int(x), int(y)))
    marked = {int(k.split(':')[0]) for k in v if not k.startswith('miss:')}
    return {Q[i]['q']: out[Q[i]['q']] for i in marked}  # only queries the owner went through


def score(a):
    """Moment-level P/R of a search run (--run, default the newest): a predicted moment is right if it overlaps a range of the
    same clip within ±tol s; a range is found if a predicted moment does. Against the VLM labels (queries.json) and, once
    verify.json exists, against the owner's marks. SigLIP only vs SigLIP + verify, with the fixed post-processing (POST)."""
    import numpy as np
    rf = Path(a.run) if a.run else sorted(EV.glob('search-*.json'), key=lambda p: p.stat().st_mtime)[-1]
    run = json.load(open(rf))
    Z = np.load(EV / 'emb.npz'); keep = Z['sec'] % STRIDE == 0
    E, C, S = Z['emb'][keep], Z['clip'][keep], Z['sec'][keep]
    Q = {q['q']: q for q in json.load(open(EV / 'queries.json'))}
    t = post(SIG + '/text', {'texts': [r['q'] for r in run['rows']]})
    T = np.array(t['emb'], dtype='float32'); prob = 1 / (1 + np.exp(-((E @ T.T) * t['scale'] + t['bias'])))
    tol = a.tol; near = lambda m, n: m[0] == n[0] and m[1] - tol < n[2] and n[1] - tol < m[2]
    key = lambda i: (str(C[i]), int(S[i]))
    sig, ver, raw = {}, {}, {}
    for j, r in enumerate(run['rows']):
        ps = smooth(prob[:, j], C, S, POST['w'])
        sig[r['q']] = merge([key(i) for i in np.where(ps >= POST['sig_p'])[0]], POST['sig_gap'])
        yes0 = {tuple(x) for x in r['yes']}; no = {tuple(x) for x in r.get('no', [])}
        pos = {key(i): i for i in range(len(C))}; bar = max(POST['yes_abs'], POST['yes_rel'] * prob[:, j].max())
        yes = {f for f in yes0 if prob[pos[f], j] >= bar}
        grow = {key(i) for i in np.where(ps >= POST['grow_p'])[0]} - no
        grow = {f for f in grow if any((f[0], f[1] + d) in yes for d in (-4, -2, 2, 4))}
        ver[r['q']] = [m for m in merge(yes | grow, POST['gap']) if sum(1 for f in yes if f[0] == m[0] and m[1] <= f[1] < m[2]) >= POST['min_yes']]
        raw[r['q']] = merge(yes0, STRIDE - 1)  # every yes alone, no filter, smoothing or merging (the first report's form)

    def pr(pred, truth):
        tp = fp = found = total = 0; per = []
        for q, gt in truth.items():
            if q not in pred:
                continue
            pm = pred[q]; ok = sum(any(near(m, g) for g in gt) for m in pm); hit = sum(any(near(g, m) for m in pm) for g in gt)
            tp += ok; fp += len(pm) - ok; found += hit; total += len(gt); per.append((q, ok, len(pm), hit, len(gt)))
        return {'P': round(tp / max(1, tp + fp), 3), 'R': round(found / max(1, total), 3), 'pred_moments': tp + fp, 'gt_moments': total, 'queries': len(per)}, per
    labels = {q: [(c, x, y) for c, R in Q[q]['ranges'].items() for x, y in R] for q in sig}
    out = {'run': run['report'], 'tol_s': tol, 'post': POST,
           'vs_labels': {'siglip_only': pr(sig, labels)[0], 'siglip_plus_verify': pr(ver, labels)[0], 'verify_unmerged': pr(raw, labels)[0]},
           'per_query_verify': pr(ver, labels)[1]}
    marks = load_marks()
    if marks:
        out['vs_owner'] = {'siglip_only': pr(sig, marks)[0], 'siglip_plus_verify': pr(ver, marks)[0], 'verify_unmerged': pr(raw, marks)[0]}
    json.dump(out, open(EV / ('score-' + rf.stem.removeprefix('search-') + '-post.json'), 'w'), indent=1)
    print(json.dumps({k: v for k, v in out.items() if k not in ('per_query_verify', 'run')}, indent=1))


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
    ap.add_argument('--expand', action='store_true', help='search: verify the rest of every clip that got a yes')
    ap.add_argument('--lo', type=float, default=0.0005, help='expand: frames with SigLIP prob ≥ lo')
    ap.add_argument('--per-clip', type=int, default=24, help='expand: at most this many more frames per clip')
    ap.add_argument('--clip-top', type=int, default=0, help='search: also verify each clip\'s best N frames')
    ap.add_argument('--clip-lo', type=float, default=0.0002, help='clip-top: only frames with SigLIP prob ≥ this')
    ap.add_argument('--run', help='score: a search-*.json (default the newest)')
    a = ap.parse_args()
    {'embed': embed, 'describe': describe, 'propose': propose, 'queries': build_queries, 'search': search, 'score': score, 'sheet': sheet}[a.cmd](a)
