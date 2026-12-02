#!/usr/bin/env python3
# Subject names + boxes drawn on the frames, for hand checking:  boxsheet.py <thumbs> <index.jsonl> <list.txt> <out.jpg> [tier2.jsonl]
import json, sys
from PIL import Image, ImageDraw
d, idxp, lst, outp = sys.argv[1:5]
I = {r['file']: r for r in map(json.loads, open(idxp))}
I2 = {r['file']: r for r in map(json.loads, open(sys.argv[5]))} if len(sys.argv) > 5 else {}
files = open(lst).read().split(); W, H, C = 300, 225, 5; rows = (len(files) + C - 1) // C
sh = Image.new('RGB', (C * W, rows * (H + 40)), 'white'); dr = ImageDraw.Draw(sh)
for i, f in enumerate(files):
    im = Image.open(d + '/' + f).convert('RGB'); im.thumbnail((W - 4, H - 4)); x, y = (i % C) * W, (i // C) * (H + 40); sh.paste(im, (x + 2, y + 2))
    r = I.get(f, {}); b = r.get('box')
    if b and b[2] > b[0]:
        w, h = im.size; dr.rectangle([x + 2 + b[0] * w / 1000, y + 2 + b[1] * h / 1000, x + 2 + b[2] * w / 1000, y + 2 + b[3] * h / 1000], outline='lime', width=3)
    dr.text((x + 2, y + H - 2), '%d %s: %s' % (i + 1, f.replace('.jpg', ''), r.get('subject', r.get('error', '?'))[:34]), fill='black')
    if f in I2: dr.text((x + 2, y + H + 12), 'FM: ' + I2[f].get('subject', '?')[:40], fill='blue')
sh.save(outp, quality=85)
