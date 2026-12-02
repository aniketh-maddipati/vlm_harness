# SigLIP 2 text side: each query → its embedding → a match probability per photo (the model's own sigmoid:
# logit = scale · cos + bias), so a threshold means the same thing for every wording.
#   ~/LuminaEvidence/venv-siglip/bin/python siglip_find.py <hf model id> <index prefix> <queries.json | words…> > scores.json
# Out: {model, files, text_ms (per query, after warm-up), scores: {query: [p per photo]}}
import json, os, sys, time
import numpy as np, torch
from transformers import AutoModel, AutoProcessor

os.environ.setdefault('HF_HUB_OFFLINE', '1')
mid, prefix = sys.argv[1:3]
qs = sys.argv[3:]
if len(qs) == 1 and qs[0].endswith('.json'): qs = json.load(open(qs[0]))
meta = json.load(open(prefix + '.json')); E = torch.tensor(np.load(prefix + '.npy').astype(np.float32))
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
model = AutoModel.from_pretrained(mid, torch_dtype=torch.float16).to(dev).eval()
proc = AutoProcessor.from_pretrained(mid)
scale, bias = float(model.logit_scale.exp()), float(model.logit_bias)
def text(q):
    x = proc(text=['this is a photo of ' + q + '.'], padding='max_length', max_length=64, return_tensors='pt').to(dev)
    with torch.no_grad():
        t = model.get_text_features(**x)
        t = t.pooler_output if hasattr(t, 'pooler_output') else t
    return torch.nn.functional.normalize(t.float(), dim=-1).cpu()[0]
text('warm up')
out, ms = {}, []
for q in qs:
    t0 = time.perf_counter(); t = text(q); p = torch.sigmoid(scale * (E @ t) + bias); ms.append((time.perf_counter() - t0) * 1000)
    out[q] = [round(float(v), 5) for v in p]
json.dump({'model': mid, 'files': meta['files'], 'text_ms': round(float(np.median(ms)), 1), 'scores': out}, sys.stdout)
