#!/usr/bin/env python3
# Live escalation: the VLM looks only at the candidates an index returned and says yes / no / can't tell for the ask.
#   verify.py <model id> <thumbs> <hits.json> <tier key> <out.json> [px]
import base64, io, json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
model, d, hitsp, tier, outp = sys.argv[1:6]; px = int(sys.argv[6]) if len(sys.argv) > 6 else 768
H = json.load(open(hitsp))[tier]
SCHEMA = {'type': 'object', 'additionalProperties': False, 'required': ['answer'], 'properties': {'answer': {'type': 'string', 'enum': ['yes', 'no', "can't tell"]}}}
def ask(q, f):
    im = Image.open(os.path.join(d, f)).convert('RGB'); im.thumbnail((px, px)); b = io.BytesIO(); im.save(b, 'JPEG', quality=88)
    text = 'Does this photo show %s? Answer yes only if it is clearly visible in the photo.' % q
    if q.endswith('on the left'): text = 'Is there a person who stands out in the left part of this photo (not just a crowd)?'
    body = {'model': model, 'temperature': 0, 'max_tokens': 20, 'messages': [{'role': 'user', 'content': [
        {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()}}, {'type': 'text', 'text': text}]}],
        'response_format': {'type': 'json_schema', 'json_schema': {'name': 'v', 'strict': True, 'schema': SCHEMA}}}
    t0 = time.time()
    try: a = json.loads(json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:1234/v1/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json'}), timeout=300))['choices'][0]['message']['content'])['answer']
    except Exception as e: a = "can't tell"
    return f, a, time.time() - t0
out = {}; T0 = time.time(); n = 0
for q, fs in H.items():
    if q == '_n': continue
    t = time.time()
    with ThreadPoolExecutor(2) as ex: res = list(ex.map(lambda f: ask(q, f), fs))
    out[q] = {'yes': [f for f, a, _ in res if a == 'yes'], 'cant': [f for f, a, _ in res if a == "can't tell"], 'n': len(fs), 's': round(time.time() - t, 1)}
    n += len(fs); print(q, len(fs), 'candidates', out[q]['s'], 's', len(out[q]['yes']), 'yes', flush=True)
out['_wall'] = {'s': round(time.time() - T0, 1), 'n': n}
json.dump(out, open(outp, 'w'), indent=0)
