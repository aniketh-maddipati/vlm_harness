#!/usr/bin/env python3
"""A7 · SigLIP /text latency at rest and during a sustained /image fill."""
from __future__ import annotations
import argparse, base64, json, os, sys, threading, time, urllib.request
from pathlib import Path

def pct(xs, p):
    if not xs: return None
    s = sorted(xs)
    if len(s) == 1: return s[0]
    k = (len(s) - 1) * p / 100.0
    f = int(k); c = min(f + 1, len(s) - 1)
    return s[f] + (s[c] - s[f]) * (k - f)

def post(url, body, timeout):
    data = json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'}, method='POST')
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            ms = (time.perf_counter() - t0) * 1000
            return ms, json.loads(raw), None
    except Exception as e:
        ms = (time.perf_counter() - t0) * 1000
        return ms, None, f'{type(e).__name__}: {e}'

def get(url, timeout):
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            raw = r.read()
            ms = (time.perf_counter() - t0) * 1000
            return ms, json.loads(raw), None
    except Exception as e:
        ms = (time.perf_counter() - t0) * 1000
        return ms, None, f'{type(e).__name__}: {e}'

def rss_of(pid):
    try:
        import subprocess
        out = subprocess.check_output(['ps', '-o', 'rss=', '-p', str(pid)], text=True).strip()
        return int(out) * 1024
    except Exception:
        return None

def summary(rows):
    ok = [r['client_ms'] for r in rows if r.get('ok')]
    srv = [r['server_ms'] for r in rows if r.get('server_ms') is not None]
    return {
        'n': len(rows), 'n_ok': len(ok),
        'p50_client_ms': pct(ok, 50), 'p95_client_ms': pct(ok, 95),
        'min_client_ms': min(ok) if ok else None, 'max_client_ms': max(ok) if ok else None,
        'p50_server_ms': pct(srv, 50), 'p95_server_ms': pct(srv, 95),
        'errors': [r['err'] for r in rows if r.get('err')][:8],
    }

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='http://127.0.0.1:1236')
    ap.add_argument('--thumbs', default=str(Path.home() / 'LuminaEvidence/vision-router/thumbs'))
    ap.add_argument('--n-text', type=int, default=31)
    ap.add_argument('--n-during', type=int, default=31)
    ap.add_argument('--batch', type=int, default=16)
    ap.add_argument('--fill-batches', type=int, default=8, help='how many /image batches the filler keeps sending')
    ap.add_argument('--out', required=True)
    ap.add_argument('--label', default='before')
    ap.add_argument('--pid', type=int, default=0)
    args = ap.parse_args()

    base = args.base.rstrip('/')
    hms, health, herr = get(base + '/health', 5)
    if herr:
        print('health failed', herr, file=sys.stderr); sys.exit(2)

    thumbs = sorted(Path(args.thumbs).glob('nov-*.jpg'))
    if len(thumbs) < args.batch:
        print(f'need ≥{args.batch} nov-*.jpg, have {len(thumbs)}', file=sys.stderr); sys.exit(2)
    # cycle through thumbs for many batches
    def batch_b64(i):
        start = (i * args.batch) % max(1, len(thumbs) - args.batch + 1)
        chunk = thumbs[start:start + args.batch]
        if len(chunk) < args.batch:
            chunk = (thumbs * ((args.batch // len(thumbs)) + 2))[:args.batch]
        return [base64.b64encode(p.read_bytes()).decode() for p in chunk]

    rss0 = rss_of(args.pid) if args.pid else None

    img_ms, img_body, img_err = post(base + '/image', {'images': batch_b64(0)}, timeout=300)

    rest = []
    for i in range(args.n_text):
        ms, body, err = post(base + '/text', {'texts': [f'a quiet street at dusk {i}']}, timeout=60)
        rest.append({'client_ms': ms, 'server_ms': (body or {}).get('ms'), 'err': err,
                     'ok': err is None and body and 'emb' in body})
        time.sleep(0.02)

    stop = threading.Event()
    fill = {'batches': 0, 'ms': 0.0, 'err': None, 'started': None, 'done': None}

    def do_fill():
        fill['started'] = time.perf_counter()
        i = 0
        while not stop.is_set() and i < args.fill_batches:
            ms, body, err = post(base + '/image', {'images': batch_b64(i + 1)}, timeout=300)
            fill['batches'] += 1
            fill['ms'] += ms
            if err:
                fill['err'] = err
                break
            i += 1
        fill['done'] = time.perf_counter()

    th = threading.Thread(target=do_fill, daemon=True)
    th.start()
    # wait until at least one image batch is in flight / done once
    time.sleep(0.02)
    during = []
    while len(during) < args.n_during:
        if not th.is_alive() and len(during) >= 8:
            break
        ms, body, err = post(base + '/text', {'texts': ['people walking near water']}, timeout=180)
        during.append({'client_ms': ms, 'server_ms': (body or {}).get('ms'), 'err': err,
                       'ok': err is None and body and 'emb' in body,
                       't': time.perf_counter(), 'fill_alive': th.is_alive(),
                       'fill_batches_done': fill['batches']})
    stop.set()
    th.join(timeout=300)

    # health after load
    h2ms, health2, _ = get(base + '/health', 5)
    rss1 = rss_of(args.pid) if args.pid else None

    out = {
        'label': args.label,
        'when': time.strftime('%Y-%m-%dT%H:%M:%S'),
        'base': base,
        'health_ms': hms, 'health': health, 'health_after': health2, 'health_after_ms': h2ms,
        'rss_before_bytes': rss0, 'rss_after_bytes': rss1,
        'image_batch16': {'client_ms': img_ms, 'server_ms': (img_body or {}).get('ms'), 'err': img_err,
                         'emb_n': len((img_body or {}).get('emb') or [])},
        'text_at_rest': summary(rest),
        'text_during_image': summary(during),
        'fill': {k: fill[k] for k in ('batches', 'ms', 'err', 'started', 'done')},
        'text_at_rest_rows': rest,
        'text_during_rows': during,
    }
    Path(args.out).write_text(json.dumps(out, indent=2))
    print(json.dumps({
        'label': args.label,
        'health_queue': (health2 or {}).get('queue'),
        'image_batch16_client_ms': img_ms,
        'text_rest_p50': out['text_at_rest']['p50_client_ms'],
        'text_rest_p95': out['text_at_rest']['p95_client_ms'],
        'text_during_p50': out['text_during_image']['p50_client_ms'],
        'text_during_p95': out['text_during_image']['p95_client_ms'],
        'fill_batches': fill['batches'], 'fill_ms': fill['ms'],
        'rss_before_MB': None if rss0 is None else round(rss0 / (1024 * 1024), 1),
        'rss_after_MB': None if rss1 is None else round(rss1 / (1024 * 1024), 1),
    }, indent=2))

if __name__ == '__main__':
    main()
