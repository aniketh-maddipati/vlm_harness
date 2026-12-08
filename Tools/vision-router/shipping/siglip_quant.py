# Smaller SigLIP 2 Core ML models and what they cost in matches: 8-bit (linear, per channel) and 4-bit (palettised)
# weights of the fp16 models from siglip_coreml.py, then the ask line's own decision compared with the server's on the
# 58 card photos: for each query, the kept set (p ≥ max(floor 0.003, 0.1 · best), SetsAskSiglip's rule) from the server's
# vectors (base.npy × the server's text) against the kept set from each Core ML pair (image × text on the Neural Engine).
#   ~/LuminaEvidence/venv-coreml/bin/python siglip_quant.py [coreml dir] [thumbs dir] [base prefix]
import json, os, sys, time
os.environ.setdefault('HF_HUB_OFFLINE', '1')
import numpy as np, torch, coremltools as ct
import coremltools.optimize.coreml as cto
from PIL import Image
from transformers import AutoModel, AutoProcessor
MID = 'google/siglip2-base-patch16-224'
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/LuminaEvidence/vision-router/coreml')
THUMBS = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/LuminaEvidence/vision-router/thumbs')
BASE = sys.argv[3] if len(sys.argv) > 3 else os.path.expanduser('~/LuminaEvidence/vision-router/siglip/base')
FLOOR, REL = 0.003, 0.1
meta = json.load(open(BASE + '.json')); E = np.load(BASE + '.npy').astype(np.float32)
files = [f for f in meta['files'] if f.startswith('card-')]; idx = [meta['files'].index(f) for f in files]; Es = E[idx]
model = AutoModel.from_pretrained(MID, dtype=torch.float32).eval(); proc = AutoProcessor.from_pretrained(MID)
scale, bias = float(model.logit_scale.exp()), float(model.logit_bias)
pooled = lambda t: t.pooler_output if hasattr(t, 'pooler_output') else t
ims = [Image.open(os.path.join(THUMBS, f)).convert('RGB') for f in files]
pv = proc(images=ims, return_tensors='pt')['pixel_values'].numpy()
QS = ['buildings lit up at night', 'the Bund', 'a red car', 'food', 'boats', 'people walking', 'a clock tower', 'misty mountains', 'a cat', 'street signs',
      'a bridge over a river', 'a tall white tower in Kyoto city', 'the Shanghai skyline at night seen across the river', 'motorcycle', 'a cruise ship', 'neon signs', 'a river at dusk', 'a man on a scooter', 'skyscrapers', 'a crowd']
ids = proc(text=['this is a photo of ' + q + '.' for q in QS], padding='max_length', max_length=64, truncation=True, return_tensors='pt')['input_ids']
with torch.no_grad(): T = torch.nn.functional.normalize(pooled(model.get_text_features(input_ids=ids)), dim=-1).numpy()
prob = lambda I, t: 1 / (1 + np.exp(-(scale * (I @ t) + bias)))
kept = lambda p: {files[i] for i in range(len(files)) if p[i] >= max(FLOOR, REL * p.max())}
ref = {q: kept(prob(Es, T[i])) for i, q in enumerate(QS)}   # the server's decision (its own fp16 vectors)

def size(p): return round(sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(p) for f in fs) / 1e6, 1)
def variants(name):
    src = os.path.join(OUT, name + '.mlpackage'); out = {'fp16': src}
    m = ct.models.MLModel(src)
    for tag, cfg in [('int8', cto.OptimizationConfig(global_config=cto.OpLinearQuantizerConfig(mode='linear_symmetric', dtype='int8', granularity='per_channel'))),
                     ('int4', cto.OptimizationConfig(global_config=cto.OpPalettizerConfig(mode='kmeans', nbits=4, granularity='per_grouped_channel', group_size=32)))]:
        p = os.path.join(OUT, name + '-' + tag + '.mlpackage')
        if not os.path.exists(p):
            t = time.time(); q = cto.linear_quantize_weights(m, cfg) if tag == 'int8' else cto.palettize_weights(m, cfg); q.save(p); print(name, tag, 'in', round(time.time() - t, 1), 's', flush=True)
        out[tag] = p
    return out
IM, TX = variants('SiglipImageArray'), variants('SiglipText')
def run(p, key, xs, n=None):
    m = ct.models.MLModel(p, compute_units=ct.ComputeUnit.CPU_AND_NE)
    for x in xs[:3]: m.predict({key: x})
    ts, outs = [], []
    for x in xs: t = time.perf_counter(); o = m.predict({key: x}); ts.append((time.perf_counter() - t) * 1000); outs.append(o['embedding'].reshape(-1))
    return np.stack(outs), float(np.median(ts))
R = {'queries': QS, 'n_photos': len(files), 'rule': 'kept = p >= max(%g, %g*best)' % (FLOOR, REL), 'rows': []}
imgs = {k: run(p, 'pixel_values', [pv[i:i + 1] for i in range(len(files))]) for k, p in IM.items()}
txts = {k: run(p, 'input_ids', [ids[i:i + 1].numpy().astype(np.int32) for i in range(len(QS))]) for k, p in TX.items()}
for ik, (I, ims_ms) in imgs.items():
    for tk, (Tq, t_ms) in txts.items():
        if ik != tk and 'fp16' not in (ik, tk): continue
        jac, same, dn, best = [], 0, [], []
        for i, q in enumerate(QS):
            k = kept(prob(I, Tq[i])); r = ref[q]; u = len(k | r); jac.append(len(k & r) / u if u else 1.0); same += k == r; dn.append(len(k) - len(r)); best.append(float(prob(I, Tq[i]).max()) - float(prob(Es, T[i]).max()))
        cos_i = float(((I / np.linalg.norm(I, axis=1, keepdims=True)) * Es).sum(1).min()); cos_t = float(((Tq / np.linalg.norm(Tq, axis=1, keepdims=True)) * T).sum(1).min())
        R['rows'].append({'image': ik, 'image_mb': size(IM[ik]), 'text': tk, 'text_mb': size(TX[tk]), 'image_ms': round(ims_ms, 2), 'text_ms': round(t_ms, 2), 'cos_min_image': round(cos_i, 5), 'cos_min_text': round(cos_t, 5),
                          'kept_same': '%d/%d' % (same, len(QS)), 'jaccard_min': round(min(jac), 3), 'jaccard_mean': round(float(np.mean(jac)), 3), 'kept_diff_max': int(max(abs(d) for d in dn)), 'best_diff_max': round(max(abs(b) for b in best), 3)})
        print(R['rows'][-1], flush=True)
json.dump(R, open(os.path.join(OUT, 'quant.json'), 'w'), indent=1)
