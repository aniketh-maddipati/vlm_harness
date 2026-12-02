#!/usr/bin/env python3
# Escalation test: tier 1's subject box, cropped from the 1536 px preview, and one focused question to the VLM.
#   cropask.py <model id> <labels img dir> <sample.json> <out.jsonl>
import base64, io, json, os, sys, time, urllib.request
from PIL import Image
model, d, samp, outp = sys.argv[1:5]
S = json.load(open(samp)); out = open(outp, 'w')
SCHEMA = {'type': 'object', 'additionalProperties': False, 'required': ['sharp'], 'properties': {'sharp': {'type': 'string', 'enum': ['sharp', 'a little soft', 'soft', "can't tell"]}}}
ASK = ('This is a crop of the main subject of a photo, at the size the camera preview holds. Judge only focus and motion blur, not exposure or noise: '
       'are the subject\'s edges and fine detail (eyes, text, texture) crisp? sharp = crisp; a little soft = slightly soft but usable; soft = clearly blurred or missed focus.')
for r in S:
    f = r['id'].replace('/', '-').replace('.ARW', '.jpg'); im = Image.open(os.path.join(d, f)).convert('RGB'); W, H = im.size
    b = r.get('box') or [0.25, 0.25, 0.5, 0.5]   # x, y, w, h (0..1); no subject → the centre
    m = 0.05; x0, y0 = max(0, b[0] - m), max(0, b[1] - m); x1, y1 = min(1, b[0] + b[2] + m), min(1, b[1] + b[3] + m)
    c = im.crop((int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H))); c.thumbnail((1024, 1024))
    buf = io.BytesIO(); c.save(buf, 'JPEG', quality=92)
    body = {'model': model, 'temperature': 0, 'max_tokens': 30, 'messages': [{'role': 'user', 'content': [
        {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()}}, {'type': 'text', 'text': ASK}]}],
        'response_format': {'type': 'json_schema', 'json_schema': {'name': 'q', 'strict': True, 'schema': SCHEMA}}}
    t0 = time.time()
    try: rec = json.loads(json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:1234/v1/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json'}), timeout=300))['choices'][0]['message']['content'])
    except Exception as e: rec = {'sharp': "can't tell", 'error': str(e)[:100]}
    rec.update(file=f, crop=bool(r.get('box')), ms=int((time.time() - t0) * 1000)); out.write(json.dumps(rec) + '\n'); out.flush()
