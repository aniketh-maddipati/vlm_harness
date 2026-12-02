# SigLIP 2 for Lumina Dev's wide search (Debug only): a loopback server the app's SetsAskSiglip calls, the way the
# ask line calls LM Studio for the 4B. Binds 127.0.0.1 only; the model comes from the local Hugging Face cache
# (HF_HUB_OFFLINE), so nothing is fetched and nothing leaves the Mac.
#   ~/LuminaEvidence/venv-siglip/bin/python Tools/vision-router/siglip_server.py [port=1236] [model=google/siglip2-base-patch16-224]
# GET  /health            → {model, dim, scale, bias}
# POST /image {images: [base64 JPEG]} → {emb: [[float]], ms}     L2-normalised image embeddings
# POST /text  {texts:  [string]}      → {emb: [[float]], scale, bias, ms}
# A match is sigmoid(scale · (image · text) + bias), the model's own probability; the app does the dot products.
import base64, io, json, os, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer
os.environ.setdefault('HF_HUB_OFFLINE', '1')
import torch
from PIL import Image
from transformers import AutoModel, AutoProcessor

port = int(sys.argv[1]) if len(sys.argv) > 1 else 1236
mid = sys.argv[2] if len(sys.argv) > 2 else 'google/siglip2-base-patch16-224'
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
model = AutoModel.from_pretrained(mid, torch_dtype=torch.float16).to(dev).eval()
proc = AutoProcessor.from_pretrained(mid)
scale, bias = float(model.logit_scale.exp().detach()), float(model.logit_bias.detach())

def feats(t): return t.pooler_output if hasattr(t, 'pooler_output') else t
def norm(t): return torch.nn.functional.normalize(t.float(), dim=-1).cpu().tolist()

def images(b64s):
    ims = [Image.open(io.BytesIO(base64.b64decode(b))).convert('RGB') for b in b64s]
    x = proc(images=ims, return_tensors='pt').to(dev)
    with torch.no_grad(): return norm(feats(model.get_image_features(pixel_values=x['pixel_values'].to(torch.float16))))

def texts(qs):
    x = proc(text=['this is a photo of ' + q + '.' for q in qs], padding='max_length', max_length=64, truncation=True, return_tensors='pt').to(dev)
    with torch.no_grad(): return norm(feats(model.get_text_features(**x)))

DIM = len(texts(['warm up'])[0])

class H(BaseHTTPRequestHandler):
    def send(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code)
        self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path == '/health': return self.send(200, {'model': mid, 'dim': DIM, 'scale': scale, 'bias': bias})
        self.send(404, {'error': 'not found'})
    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}'); t0 = time.time()
            if self.path == '/image': out = {'emb': [[round(v, 5) for v in e] for e in images(body.get('images') or [])]}
            elif self.path == '/text': out = {'emb': [[round(v, 5) for v in e] for e in texts(body.get('texts') or [])], 'scale': scale, 'bias': bias}
            else: return self.send(404, {'error': 'not found'})
            out['ms'] = round((time.time() - t0) * 1000, 1); self.send(200, out)
        except Exception as e: self.send(400, {'error': str(e)[:200]})
    def log_message(self, *a): pass

print(f'siglip {mid} on 127.0.0.1:{port} ({dev}, dim {DIM})', flush=True)
HTTPServer(('127.0.0.1', port), H).serve_forever()
