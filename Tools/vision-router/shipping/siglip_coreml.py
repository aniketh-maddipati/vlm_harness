# SigLIP 2 base (google/siglip2-base-patch16-224, Apache-2.0) as two Core ML models, the shipping form of the wide
# search's index (Debug today: Tools/vision-router/siglip_server.py on 127.0.0.1:1236). Converts from the local
# Hugging Face cache (HF_HUB_OFFLINE: nothing is fetched), then measures size, ms per photo and per query on this Mac,
# and compares the vectors with the server's (~/LuminaEvidence/vision-router/siglip/base.npy, the 58 card photos).
#   ~/LuminaEvidence/venv-coreml/bin/python Tools/vision-router/shipping/siglip_coreml.py [out dir] [thumbs dir] [base prefix]
# Writes <out>/SiglipImage.mlpackage (input: 224×224 RGB image, scale 1/127.5, bias −1 → 768-d L2-normalised vector),
#        <out>/SiglipImageArray.mlpackage (the same on a [1,3,224,224] float tensor: the exact-comparison form),
#        <out>/SiglipText.mlpackage (input: int32 [1,64] token ids, Gemma tokenizer, eos then pad to 64 → 768-d),
#        <out>/report.json. Models and vectors stay in ~/LuminaEvidence (derived weights, 2 × ~180 MB).
import json, os, sys, time, resource
os.environ.setdefault('HF_HUB_OFFLINE', '1'); os.environ.setdefault('TOKENIZERS_PARALLELISM', 'false')
import numpy as np, torch, coremltools as ct
from PIL import Image
from transformers import AutoModel, AutoProcessor

MID = 'google/siglip2-base-patch16-224'
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/LuminaEvidence/vision-router/coreml')
THUMBS = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser('~/LuminaEvidence/vision-router/thumbs')
BASE = sys.argv[3] if len(sys.argv) > 3 else os.path.expanduser('~/LuminaEvidence/vision-router/siglip/base')
os.makedirs(OUT, exist_ok=True)
R = {'model': MID, 'coremltools': ct.__version__, 'torch': torch.__version__}

t0 = time.time()
model = AutoModel.from_pretrained(MID, dtype=torch.float32).eval()
proc = AutoProcessor.from_pretrained(MID)
R['load_s'] = round(time.time() - t0, 1)
scale, bias = float(model.logit_scale.exp()), float(model.logit_bias)
R['scale'], R['bias'] = scale, bias
pooled = lambda t: t.pooler_output if hasattr(t, 'pooler_output') else t

class Img(torch.nn.Module):
    def __init__(s, m): super().__init__(); s.m = m
    def forward(s, pixel_values): return torch.nn.functional.normalize(pooled(s.m.get_image_features(pixel_values=pixel_values)), dim=-1)
class Txt(torch.nn.Module):
    def __init__(s, m): super().__init__(); s.m = m
    def forward(s, input_ids): return torch.nn.functional.normalize(pooled(s.m.get_text_features(input_ids=input_ids)), dim=-1)

def convert(mod, example, inputs, name):
    # torch.export (+ run_decompositions) for the image tower: torch.jit.trace chokes on the MAP head's nn.MultiheadAttention
    # (an int() of a shape, coremltools 9.0 / torch 2.15); the text tower converts either way. Export first, trace as the fallback.
    t = time.time(); mod = mod.eval()
    def go(src): return ct.convert(src, inputs=inputs, outputs=[ct.TensorType(name='embedding')], convert_to='mlprogram',
                                   compute_precision=ct.precision.FLOAT16, minimum_deployment_target=ct.target.macOS15, compute_units=ct.ComputeUnit.ALL)
    try:
        ml = go(torch.export.export(mod, (example,)).run_decompositions({})); R.setdefault('route', {})[name] = 'torch.export'
    except Exception as e:
        with torch.no_grad(): tr = torch.jit.trace(mod, example)
        ml = go(tr); R.setdefault('route', {})[name] = 'torch.jit.trace (export: %s)' % (type(e).__name__ + ' ' + str(e).split('\n')[0][:60])
    ml.author = 'Lumina (converted from ' + MID + ')'; ml.license = 'Apache-2.0 (the weights); see THIRD-PARTY-NOTICES'
    ml.short_description = name
    p = os.path.join(OUT, name + '.mlpackage'); ml.save(p)
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(p) for f in fs)
    return ml, p, round(size / 1e6, 1), round(time.time() - t, 1)

px = torch.zeros(1, 3, 224, 224)
img_arr, p_arr, sz_arr, s_arr = convert(Img(model), px, [ct.TensorType(name='pixel_values', shape=(1, 3, 224, 224))], 'SiglipImageArray')
img_pic, p_pic, sz_pic, s_pic = convert(Img(model), px, [ct.ImageType(name='image', shape=(1, 3, 224, 224), scale=1 / 127.5, bias=[-1, -1, -1], color_layout=ct.colorlayout.RGB)], 'SiglipImage')
ids = torch.zeros(1, 64, dtype=torch.int32)
txt, p_txt, sz_txt, s_txt = convert(Txt(model), ids, [ct.TensorType(name='input_ids', shape=(1, 64), dtype=np.int32)], 'SiglipText')
R['image_mb'], R['image_convert_s'], R['text_mb'], R['text_convert_s'] = sz_pic, s_pic, sz_txt, s_txt
R['image_array_mb'] = sz_arr
print('converted', R, flush=True)

# The 58 card photos the server indexed, in the index's order.
meta = json.load(open(BASE + '.json')); E = np.load(BASE + '.npy').astype(np.float32)
files = [f for f in meta['files'] if f.startswith('card-')]; idx = [meta['files'].index(f) for f in files]
ims = [Image.open(os.path.join(THUMBS, f)).convert('RGB') for f in files]

def compare(a, b):
    a = a / np.linalg.norm(a, axis=-1, keepdims=True); b = b / np.linalg.norm(b, axis=-1, keepdims=True)
    d = np.abs(a - b); cos = (a * b).sum(-1)
    return {'n': int(len(a)), 'max_abs': float(d.max()), 'p99_abs': float(np.quantile(d, 0.99)), 'mean_abs': float(d.mean()),
            'cos_min': float(cos.min()), 'cos_median': float(np.median(cos)), 'within_1e-3_all': bool((d.max(-1) < 1e-3).all()), 'rows_within_1e-3': int((d.max(-1) < 1e-3).sum())}

# PyTorch fp32 reference on the same pixels (the server runs fp16 on MPS: base.npy)
with torch.no_grad():
    pv = proc(images=ims, return_tensors='pt')['pixel_values']
    ref = torch.nn.functional.normalize(pooled(model.get_image_features(pixel_values=pv)), dim=-1).numpy()
R['server_fp16_vs_torch_fp32'] = compare(E[idx], ref)

def bench(ml, feed, n=None, warm=3):
    xs = feed if isinstance(feed, list) else [feed]
    for i in range(warm): ml.predict(xs[i % len(xs)])
    ts, outs = [], []
    for x in xs if n is None else (xs * (n // len(xs) + 1))[:n]:
        t = time.perf_counter(); o = ml.predict(x); ts.append((time.perf_counter() - t) * 1000); outs.append(o['embedding'].reshape(-1))
    ts = np.array(ts); return {'ms_median': round(float(np.median(ts)), 2), 'ms_p95': round(float(np.quantile(ts, 0.95)), 2), 'ms_mean': round(float(ts.mean()), 2)}, np.stack(outs)

units = {'all': ct.ComputeUnit.ALL, 'cpu_ne': ct.ComputeUnit.CPU_AND_NE, 'cpu_gpu': ct.ComputeUnit.CPU_AND_GPU, 'cpu': ct.ComputeUnit.CPU_ONLY}
R['image'] = {}
for uname, cu in units.items():
    t = time.time(); m = ct.models.MLModel(p_arr, compute_units=cu); load = round((time.time() - t) * 1000)
    stats, out = bench(m, [{'pixel_values': pv[i:i + 1].numpy()} for i in range(len(files))])
    R['image'][uname] = {'load_ms': load, **stats, 'vs_server': compare(out, E[idx]), 'vs_torch_fp32': compare(out, ref)}
    print('image', uname, R['image'][uname], flush=True)
# the picture-input form: Core ML takes the 224×224 PIL image (resized by PIL as the processor does: bilinear)
m = ct.models.MLModel(p_pic, compute_units=ct.ComputeUnit.ALL)
small = [im.resize((224, 224), Image.BILINEAR) for im in ims]
stats, out = bench(m, [{'image': s} for s in small])
R['image']['picture_input_all'] = {**stats, 'vs_server': compare(out, E[idx]), 'vs_torch_fp32': compare(out, ref)}
print('image picture', R['image']['picture_input_all'], flush=True)

# Text: the server's prompt form, padded to 64 with eos then pad (the model pools the last position, so padding is part of the input)
qs = ['buildings lit up at night', 'the Bund', 'a red car', 'food', 'boats', 'people walking', 'a clock tower', 'misty mountains', 'a cat', 'street signs',
      'a bridge over a river', 'a tall white tower in Kyoto city', 'the Shanghai skyline at night seen across the river', 'motorcycle', 'warm up']
enc = proc(text=['this is a photo of ' + q + '.' for q in qs], padding='max_length', max_length=64, truncation=True, return_tensors='pt')
R['text_tokens_example'] = enc['input_ids'][0].tolist()[:12]
R['pad_id'] = int(proc.tokenizer.pad_token_id); R['eos_id'] = int(proc.tokenizer.eos_token_id)
with torch.no_grad(): tref = torch.nn.functional.normalize(pooled(model.get_text_features(input_ids=enc['input_ids'])), dim=-1).numpy()
R['text'] = {}
for uname, cu in units.items():
    t = time.time(); m = ct.models.MLModel(p_txt, compute_units=cu); load = round((time.time() - t) * 1000)
    stats, out = bench(m, [{'input_ids': enc['input_ids'][i:i + 1].numpy().astype(np.int32)} for i in range(len(qs))], n=60)
    R['text'][uname] = {'load_ms': load, **stats, 'vs_torch_fp32': compare(out[:len(qs)], tref)}
    print('text', uname, R['text'][uname], flush=True)
# match probabilities, Core ML text × Core ML image, against torch for one query: the number the ask line compares
m_t = ct.models.MLModel(p_txt, compute_units=ct.ComputeUnit.ALL); m_i = ct.models.MLModel(p_arr, compute_units=ct.ComputeUnit.ALL)
ti = m_t.predict({'input_ids': enc['input_ids'][0:1].numpy().astype(np.int32)})['embedding'].reshape(-1)
ii = np.stack([m_i.predict({'pixel_values': pv[i:i + 1].numpy()})['embedding'].reshape(-1) for i in range(len(files))])
p_ml = 1 / (1 + np.exp(-(scale * (ii @ ti) + bias))); p_ref = 1 / (1 + np.exp(-(scale * (ref @ tref[0]) + bias))); p_srv = 1 / (1 + np.exp(-(scale * (E[idx] @ tref[0]) + bias)))
R['match_prob_' + qs[0]] = {'coreml_vs_torch_max_abs': float(np.abs(p_ml - p_ref).max()), 'server_vs_torch_max_abs': float(np.abs(p_srv - p_ref).max()),
                             'coreml_top3': [files[i] for i in np.argsort(-p_ml)[:3]], 'torch_top3': [files[i] for i in np.argsort(-p_ref)[:3]], 'best_coreml': float(p_ml.max()), 'best_torch': float(p_ref.max())}
json.dump({'files': files, 'image': ii.tolist(), 'text_ids': enc['input_ids'].numpy().astype(int).tolist(), 'text': tref.tolist(), 'queries': qs, 'scale': scale, 'bias': bias}, open(os.path.join(OUT, 'vectors.json'), 'w'))
R['peak_rss_mb'] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e6)
json.dump(R, open(os.path.join(OUT, 'report.json'), 'w'), indent=1)
print(json.dumps(R, indent=1))
