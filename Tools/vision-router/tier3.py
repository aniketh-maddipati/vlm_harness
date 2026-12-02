#!/usr/bin/env python3
# Tier 3: a local VLM in LM Studio (localhost only) writes the same index record as tier 2, plus a subject box.
#   tier3.py <model id> <thumbs dir> <out.jsonl> [list.txt | -] [limit] [px]
# Nothing leaves the Mac: the only URL is 127.0.0.1.
import base64, io, json, os, sys, time, urllib.request
model, d, outp = sys.argv[1:4]
want = None if len(sys.argv) < 5 or sys.argv[4] == '-' else set(open(sys.argv[4]).read().split())
limit = int(sys.argv[5]) if len(sys.argv) > 5 else None; px = int(sys.argv[6]) if len(sys.argv) > 6 else 768
workers = int(sys.argv[7]) if len(sys.argv) > 7 else 1   # parallel requests (LM Studio batches them)
files = sorted(f for f in os.listdir(d) if f.endswith('.jpg') and (want is None or f in want))[:limit]
done = set()
if os.path.exists(outp):
    for l in open(outp): done.add(json.loads(l)['file'])
E = lambda *v: {'type': 'string', 'enum': list(v)}
SCHEMA = {'type': 'object', 'additionalProperties': False, 'required': ['caption', 'tags', 'subject', 'side', 'box', 'sharp', 'focus', 'blown'], 'properties': {
    'caption': {'type': 'string'}, 'tags': {'type': 'array', 'items': {'type': 'string'}, 'maxItems': 12}, 'subject': {'type': 'string'},
    'side': E('left', 'centre', 'right', 'none'), 'box': {'type': 'array', 'items': {'type': 'integer'}, 'minItems': 4, 'maxItems': 4},
    'sharp': E('sharp', 'a little soft', 'soft', "can't tell"), 'focus': E('on the subject', 'behind the subject', 'nowhere', "can't tell"),
    'blown': E('fine', "blown, doesn't matter", 'blown, hurts', "can't tell")}}
ASK = ('You index a photographer\'s travel photos so they can find them later. Fill every field: caption = one plain sentence of what the photo shows '
       'and where, if a place is recognisable; tags = up to 12 short lowercase tags (objects, place, activity, food, vehicles, signs, weather, time of day); '
       'subject = the main subject in two to four words or none; side = where it sits; box = the subject\'s box [x1, y1, x2, y2] on a 0-1000 scale; '
       'sharp = how sharp the subject looks; focus = where the focus landed; blown = pure white areas without detail. Say can\'t tell when the photo does not show it.')
def jpeg(p):
    try:
        from PIL import Image
        im = Image.open(p).convert('RGB'); im.thumbnail((px, px)); b = io.BytesIO(); im.save(b, 'JPEG', quality=88); return b.getvalue()
    except ImportError: return open(p, 'rb').read()
out = open(outp, 'a'); tot = 0
def one(f):
    body = {'model': model, 'temperature': 0, 'max_tokens': 400,
            'messages': [{'role': 'user', 'content': [{'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + base64.b64encode(jpeg(os.path.join(d, f))).decode()}},
                                                     {'type': 'text', 'text': ASK}]}],
            'response_format': {'type': 'json_schema', 'json_schema': {'name': 'photo', 'strict': True, 'schema': SCHEMA}}}
    t0 = time.time()
    try:
        r = json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:1234/v1/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json'}), timeout=300))
        rec = json.loads(r['choices'][0]['message']['content']); rec['usage'] = r.get('usage')
    except Exception as e: rec = {'error': str(e)[:200]}
    rec.update(file=f, ms=int((time.time() - t0) * 1000)); return rec
from concurrent.futures import ThreadPoolExecutor
todo = [f for f in files if f not in done]; T0 = time.time()
with ThreadPoolExecutor(workers) as ex:
    for rec in ex.map(one, todo): out.write(json.dumps(rec) + '\n'); out.flush()
wall = time.time() - T0
print(len(todo), 'photos', '%.2f s/photo wall, %d workers' % (wall / max(len(todo), 1), workers))
