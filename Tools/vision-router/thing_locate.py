#!/usr/bin/env python3
# Live 4B locate (the app's SetsAskModel.locate prompt and schema; LM Studio on 127.0.0.1:1234, nothing leaves the Mac) on
# thumbs, for the thing-judge measure: which frames the model sees the thing in and its box (0–1000).
#   thing_locate.py <thing> <out.jsonl> <thumb>...     # appends; a thumb already answered is skipped
# Card, "clock tower": seen in 16 of 58 (the Bund's Customs House 01660–63, 01670 and the tower frames 01680–90), subject 10,
# 1.2 s a photo. The box runs off the top on 01662, 01663, 01689, 01690, as the frames do (sheet-tower.jpg); 01660's box
# starts 2 px in and is not cut. "person" on the 62 face frames: a Vision face sits inside the box on 41 of 58.
import base64, io, json, sys, time, urllib.request
from PIL import Image
thing, outp, files = sys.argv[1], sys.argv[2], sys.argv[3:]
done = set()
try:
    for l in open(outp): done.add(json.loads(l)['file'])
except FileNotFoundError: pass
out = open(outp, 'a')
SCHEMA = {'type': 'object', 'additionalProperties': False, 'required': ['seen', 'subject', 'box'], 'properties': {
    'seen': {'type': 'string', 'enum': ['yes', 'no', "can't tell"]}, 'subject': {'type': 'boolean'},
    'box': {'type': 'array', 'items': {'type': 'integer'}, 'minItems': 4, 'maxItems': 4}}}
TEXT = f"Is there a {thing} in this photo? seen: yes, no or can't tell. box: the {thing}'s bounding box as [x1, y1, x2, y2] on a 0-1000 scale ([0, 0, 0, 0] if not seen). subject: true only if the {thing} is the main subject of the photo."
for f in files:
    if f in done: continue
    im = Image.open(f).convert('RGB'); im.thumbnail((768, 768)); b = io.BytesIO(); im.save(b, 'JPEG', quality=85)
    body = {'model': 'qwen3-vl-4b-instruct-mlx', 'temperature': 0, 'max_tokens': 60, 'messages': [{'role': 'user', 'content': [
        {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()}}, {'type': 'text', 'text': TEXT}]}],
        'response_format': {'type': 'json_schema', 'json_schema': {'name': 'locate', 'strict': True, 'schema': SCHEMA}}}
    t0 = time.time()
    try: rec = json.loads(json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:1234/v1/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json'}), timeout=120))['choices'][0]['message']['content'])
    except Exception as e: rec = {'error': str(e)[:120]}
    rec.update(file=f, thing=thing, ms=int((time.time() - t0) * 1000)); out.write(json.dumps(rec) + '\n'); out.flush()
print('done', len(files))
