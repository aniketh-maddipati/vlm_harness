# SigLIP 2 for Lumina Dev's wide search (Debug only): a loopback server the app's SetsAskSiglip calls, the way the
# ask line calls LM Studio for the 4B. Binds 127.0.0.1 only; the model comes from the local Hugging Face cache
# (HF_HUB_OFFLINE), so nothing is fetched and nothing leaves the Mac.
#   ~/LuminaEvidence/venv-siglip/bin/python Tools/vision-router/siglip_server.py [port=1236] [model=google/siglip2-base-patch16-224]
# GET  /health            → {model, dim, scale, bias, queue, text_waiting, inflight}
# POST /image {images: [base64 JPEG]} → {emb: [[float]], ms}     L2-normalised image embeddings
# POST /text  {texts:  [string]}      → {emb: [[float]], scale, bias, ms}
# A match is sigmoid(scale · (image · text) + bias), the model's own probability; the app does the dot products.
#
# Concurrency (A7): ThreadingHTTPServer so a live /text is not stuck behind an /image fill on the socket
# accept loop. The model stays behind one lock; /text waits are counted so an /image yields until no
# /text is waiting. Each request has a deadline (default 60 s) from accept; over it returns 503.
import base64, io, json, os, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
os.environ.setdefault('HF_HUB_OFFLINE', '1')
import torch
from PIL import Image
from transformers import AutoModel, AutoProcessor

port = int(sys.argv[1]) if len(sys.argv) > 1 else 1236
mid = sys.argv[2] if len(sys.argv) > 2 else 'google/siglip2-base-patch16-224'
# Per-request wall deadline (seconds). Matches SetsAskSiglip session resource timeout (60 s).
REQ_DEADLINE_S = float(os.environ.get('SIGLIP_REQ_DEADLINE', '60'))
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
model = AutoModel.from_pretrained(mid, torch_dtype=torch.float16).to(dev).eval()
proc = AutoProcessor.from_pretrained(mid)
scale, bias = float(model.logit_scale.exp().detach()), float(model.logit_bias.detach())

def feats(t): return t.pooler_output if hasattr(t, 'pooler_output') else t
def norm(t): return torch.nn.functional.normalize(t.float(), dim=-1).cpu().tolist()

# Image fill throttle: at most this many photos per model hold. Between chunks the lock is
# released so a waiting /text can run (live ask before indexing). Batch size from the app stays 16.
IMAGE_CHUNK = int(os.environ.get('SIGLIP_IMAGE_CHUNK', '4'))

def _images_chunk(b64s):
    ims = [Image.open(io.BytesIO(base64.b64decode(b))).convert('RGB') for b in b64s]
    x = proc(images=ims, return_tensors='pt').to(dev)
    with torch.no_grad(): return norm(feats(model.get_image_features(pixel_values=x['pixel_values'].to(torch.float16))))

def texts(qs):
    x = proc(text=['this is a photo of ' + q + '.' for q in qs], padding='max_length', max_length=64, truncation=True, return_tensors='pt').to(dev)
    with torch.no_grad(): return norm(feats(model.get_text_features(**x)))

DIM = len(texts(['warm up'])[0])

# One model lock; /text takes priority over /image fills.
_model_lock = threading.Lock()
_text_waiting = 0
_text_mu = threading.Lock()
_inflight = 0
_queued = 0
_stats_mu = threading.Lock()

def _text_waiting_n():
    with _text_mu:
        return _text_waiting

def _run_model(prefer_text, fn, deadline):
    """Run fn under the model lock. /image yields while any /text is waiting. Raises TimeoutError on deadline."""
    global _text_waiting, _inflight, _queued
    with _stats_mu:
        _queued += 1
    held_queue = True
    if prefer_text:
        with _text_mu:
            _text_waiting += 1
    try:
        while True:
            if time.time() > deadline:
                raise TimeoutError('deadline before model lock')
            if not prefer_text:
                if _text_waiting_n() > 0:
                    time.sleep(0.001)
                    continue
            if _model_lock.acquire(timeout=max(0.001, deadline - time.time())):
                break
        with _stats_mu:
            _inflight += 1
            _queued = max(0, _queued - 1)
            held_queue = False
        try:
            if time.time() > deadline:
                raise TimeoutError('deadline at model lock')
            return fn()
        finally:
            with _stats_mu:
                _inflight -= 1
            _model_lock.release()
    finally:
        if prefer_text:
            with _text_mu:
                _text_waiting -= 1
        if held_queue:
            with _stats_mu:
                _queued = max(0, _queued - 1)

def images_throttled(b64s, deadline):
    """Embed images in IMAGE_CHUNK slices; between slices drop the lock so /text can cut in."""
    out = []
    for i in range(0, len(b64s), max(1, IMAGE_CHUNK)):
        chunk = b64s[i:i + max(1, IMAGE_CHUNK)]
        out.extend(_run_model(False, lambda c=chunk: _images_chunk(c), deadline))
    return out

class H(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        # Per-request socket deadline (SetsAskSiglip resource timeout is 60 s).
        try: self.request.settimeout(REQ_DEADLINE_S)
        except OSError: pass
        self._deadline = time.time() + REQ_DEADLINE_S

    def send(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code)
        self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path == '/health':
            with _stats_mu:
                q, inf = _queued, _inflight
            with _text_mu:
                tw = _text_waiting
            # Shape SetsAskSiglip.health reads: model, dim (scale/bias kept; queue* are additive).
            return self.send(200, {'model': mid, 'dim': DIM, 'scale': scale, 'bias': bias,
                                   'queue': q, 'text_waiting': tw, 'inflight': inf})
        self.send(404, {'error': 'not found'})
    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}'); t0 = time.time()
            if self.path == '/image':
                emb = images_throttled(body.get('images') or [], self._deadline)
                out = {'emb': [[round(v, 5) for v in e] for e in emb]}
            elif self.path == '/text':
                def work(): return {'emb': [[round(v, 5) for v in e] for e in texts(body.get('texts') or [])], 'scale': scale, 'bias': bias}
                out = _run_model(True, work, self._deadline)
            else:
                return self.send(404, {'error': 'not found'})
            out['ms'] = round((time.time() - t0) * 1000, 1); self.send(200, out)
        except TimeoutError as e:
            self.send(503, {'error': str(e)[:200]})
        except Exception as e:
            self.send(400, {'error': str(e)[:200]})
    def log_message(self, *a): pass

print(f'siglip {mid} on 127.0.0.1:{port} ({dev}, dim {DIM}, threaded, deadline {REQ_DEADLINE_S}s, image_chunk {IMAGE_CHUNK})', flush=True)
ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
