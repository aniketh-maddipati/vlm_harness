#!/usr/bin/env python3
# What the app bundles for the ask line's image match, made from the Core ML conversion (siglip_coreml.py / siglip_quant.py)
# and the Gemma tokenizer of google/siglip2-base-patch16-224 (Apache-2.0), into a folder outside the repo that the Xcode
# build phase Scripts/embed_ask_models.sh copies into the app (weights never enter the repo):
#   <ship>/SiglipImage.mlpackage      the image tower, fp16, with the model's logit scale and bias in its metadata
#   <ship>/SiglipText.mlpackage       the text tower that ships (fp16 or int8, --text); the other kept beside it for the measure
#   <ship>/siglip-tokenizer.bin       the tokenizer's tables in SetsAskTokenizer's form (single-character tokens, byte tokens, merges)
#   <ship>/oracle.json                what the tests compare with: token ids for test strings (the `tokenizers` library), the server's
#                                     probabilities and kept sets for the 20 queries over the 58 card photos (base.npy)
#   <ship>/ship.json                  sizes, SHA-256 of each file, versions
#   ~/LuminaEvidence/venv-coreml/bin/python Tools/vision-router/shipping/siglip_ship.py [--text fp16|int8] [--coreml DIR] [--out DIR]
import argparse, hashlib, json, os, shutil, struct, sys, time
os.environ.setdefault('HF_HUB_OFFLINE', '1')
import numpy as np

MID = 'google/siglip2-base-patch16-224'
QS = ['buildings lit up at night', 'the Bund', 'a red car', 'food', 'boats', 'people walking', 'a clock tower', 'misty mountains', 'a cat', 'street signs',
      'a bridge over a river', 'a tall white tower in Kyoto city', 'the Shanghai skyline at night seen across the river', 'motorcycle', 'a cruise ship',
      'neon signs', 'a river at dusk', 'a man on a scooter', 'skyscrapers', 'a crowd']
# Strings the Swift tokenizer is held to (the prompt form is added here, as the server adds it): capitals, numbers,
# punctuation, accents, CJK, an emoji, doubled spaces, and one long enough to be cut at 64.
TOK = QS + ['the Bund at night', 'Kyoto Tower', 'café au lait', 'DSC01644', 'a dog & a cat, 2 of them!', 'tokyo 東京 skyline', 'a 🚲 by the river',
            'double  space', ' leading space', 'trailing space ', 'UPPER CASE WORDS', "it's a photographer's day", 'naïve façade', 'Ærø', 'x' * 40,
            ' '.join(['a very long phrase about nothing in particular that goes on'] * 4), '']
FLOOR, REL = 0.003, 0.1
PROMPT = lambda q: 'this is a photo of ' + q + '.'

ap = argparse.ArgumentParser()
ap.add_argument('--text', default='fp16', choices=['fp16', 'int8'])
ap.add_argument('--coreml', default=os.path.expanduser('~/LuminaEvidence/vision-router/coreml'))
ap.add_argument('--out', default=os.path.expanduser('~/LuminaEvidence/vision-router/ship'))
ap.add_argument('--base', default=os.path.expanduser('~/LuminaEvidence/vision-router/siglip/base'))
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
import coremltools as ct, torch
from transformers import AutoModel, AutoProcessor, AutoTokenizer

rep = json.load(open(os.path.join(a.coreml, 'report.json')))
scale, bias = float(rep['scale']), float(rep['bias'])
tok = AutoTokenizer.from_pretrained(MID)
snap = os.path.dirname(tok.vocab_file) if getattr(tok, 'vocab_file', None) else None
tj = None
for root in [snap] if snap else []:
    p = os.path.join(root, 'tokenizer.json')
    if os.path.exists(p): tj = p
if tj is None:
    from huggingface_hub import hf_hub_download
    tj = hf_hub_download(MID, 'tokenizer.json')
T = json.load(open(tj))
assert T['model']['type'] == 'BPE' and T['model']['byte_fallback'] and T['normalizer'] == {'type': 'Replace', 'pattern': {'String': ' '}, 'content': '▁'}, 'tokenizer shape changed'
vocab, merges = T['model']['vocab'], T['model']['merges']
rev = os.path.basename(os.path.dirname(tj)) if '/snapshots/' in tj else ''

def sha(p):
    h = hashlib.sha256()
    if os.path.isdir(p):
        for d, _, fs in sorted(os.walk(p)):
            for f in sorted(fs):
                h.update(f.encode()); h.update(open(os.path.join(d, f), 'rb').read())
    else: h.update(open(p, 'rb').read())
    return h.hexdigest()

def size(p): return sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(p) for f in fs) if os.path.isdir(p) else os.path.getsize(p)

# 1. The models, with what the app reads from their metadata.
def ship_model(src, dst, kind, index):
    m = ct.models.MLModel(src, skip_model_load=True)
    md = m.user_defined_metadata
    md['lumina.model'] = MID; md['lumina.revision'] = rev; md['lumina.tower'] = kind; md['lumina.index'] = index
    md['lumina.scale'] = repr(scale); md['lumina.bias'] = repr(bias); md['lumina.prompt'] = PROMPT('{}'); md['lumina.licence'] = 'Apache-2.0'
    m.author = 'Google (SigLIP 2); converted with coremltools %s' % ct.__version__
    m.license = 'Apache-2.0'
    m.short_description = 'SigLIP 2 base (patch16, 224) %s tower, for Lumina\'s ask line: what the photos show, matched to words. Runs on the Mac.' % kind
    if os.path.exists(dst): shutil.rmtree(dst)
    m.save(dst)

INDEX = 'siglip2-base-patch16-224/coreml-fp16'   # the index's model name: a shoot indexed by another model is indexed again
ship_model(os.path.join(a.coreml, 'SiglipImage.mlpackage'), os.path.join(a.out, 'SiglipImage.mlpackage'), 'image', INDEX)
for v, name in (('fp16', 'SiglipText.mlpackage'), ('int8', 'SiglipText-int8.mlpackage')):
    ship_model(os.path.join(a.coreml, name), os.path.join(a.out, 'SiglipText-%s.mlpackage' % v), 'text', INDEX)
chosen = os.path.join(a.out, 'SiglipText.mlpackage')
if os.path.exists(chosen): shutil.rmtree(chosen)
shutil.copytree(os.path.join(a.out, 'SiglipText-%s.mlpackage' % a.text), chosen)

# 2. The tokenizer's tables. Format (little endian): 'LTK1', then counts, then
#    singles: (scalar u32, id i32) for every vocabulary entry of one unicode scalar; bytes: 256 × i32 (the id of <0xHH>, −1 if none);
#    merges, in rank order: (left i32, right i32, result i32). Ids of pad, eos, unk follow the counts.
singles = sorted((ord(s), i) for s, i in vocab.items() if len(s) == 1)
bytes_ = [vocab.get('<0x%02X>' % b, -1) for b in range(256)]
mg = [(vocab[l], vocab[r], vocab[l + r]) for l, r in merges]
with open(os.path.join(a.out, 'siglip-tokenizer.bin'), 'wb') as f:
    f.write(b'LTK1'); f.write(struct.pack('<iiiiii', len(singles), len(mg), vocab['<pad>'], vocab['<eos>'], vocab['<unk>'], 64))
    for s, i in singles: f.write(struct.pack('<Ii', s, i))
    f.write(struct.pack('<256i', *bytes_))
    for l, r, o in mg: f.write(struct.pack('<iii', l, r, o))

# 3. The oracle: token ids per test string (padded to 64 as the model takes them), the server's decision per query.
ids = tok([PROMPT(q) for q in TOK], padding='max_length', max_length=64, truncation=True)['input_ids']
meta = json.load(open(a.base + '.json')); E = np.load(a.base + '.npy').astype(np.float32)
files = [f for f in meta['files'] if f.startswith('card-')]; Es = E[[meta['files'].index(f) for f in files]]
model = AutoModel.from_pretrained(MID, dtype=torch.float32).eval(); proc = AutoProcessor.from_pretrained(MID)
assert abs(float(model.logit_scale.exp()) - scale) < 1e-4 and abs(float(model.logit_bias) - bias) < 1e-4
pooled = lambda t: t.pooler_output if hasattr(t, 'pooler_output') else t
enc = proc(text=[PROMPT(q) for q in QS], padding='max_length', max_length=64, truncation=True, return_tensors='pt')
with torch.no_grad(): Tq = torch.nn.functional.normalize(pooled(model.get_text_features(input_ids=enc['input_ids'])), dim=-1).numpy()
prob = lambda I, t: 1 / (1 + np.exp(-(scale * (I @ t) + bias)))
server = {}
for i, q in enumerate(QS):
    p = prob(Es, Tq[i]); cut = max(FLOOR, REL * float(p.max()))
    server[q] = {'best': float(p.max()), 'cut': cut, 'kept': sorted(files[j] for j in range(len(files)) if p[j] >= cut), 'p': {files[j]: float(p[j]) for j in range(len(files))}}
json.dump({'model': MID, 'revision': rev, 'scale': scale, 'bias': bias, 'prompt': PROMPT('{}'), 'rule': 'kept = p >= max(%g, %g*best)' % (FLOOR, REL),
           'tokens': [{'text': t, 'ids': i} for t, i in zip(TOK, ids)], 'files': files, 'server': server},
          open(os.path.join(a.out, 'oracle.json'), 'w'), indent=1)

# 4. What is there.
out = {'model': MID, 'revision': rev, 'coremltools': ct.__version__, 'torch': torch.__version__, 'text_shipped': a.text, 'made': time.strftime('%Y-%m-%dT%H:%M:%S'),
       'files': {n: {'bytes': size(os.path.join(a.out, n)), 'sha256': sha(os.path.join(a.out, n))}
                 for n in ['SiglipImage.mlpackage', 'SiglipText.mlpackage', 'SiglipText-fp16.mlpackage', 'SiglipText-int8.mlpackage', 'siglip-tokenizer.bin']},
       'singles': len(singles), 'merges': len(mg), 'byte_tokens': sum(1 for b in bytes_ if b >= 0)}
json.dump(out, open(os.path.join(a.out, 'ship.json'), 'w'), indent=1)
print(json.dumps(out, indent=1))
