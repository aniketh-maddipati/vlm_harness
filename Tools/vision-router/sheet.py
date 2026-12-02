#!/usr/bin/env python3
# Contact sheets for hand-checking: sheet.py <thumbs dir> <out prefix> <per sheet> [file ...]  (no files = all)
import os, sys
from PIL import Image, ImageDraw
d, pre, per = sys.argv[1], sys.argv[2], int(sys.argv[3])
files = sys.argv[4:] or sorted(f for f in os.listdir(d) if f.endswith('.jpg'))
W, H, C = 200, 150, 10
for s in range(0, len(files), per):
    chunk = files[s:s + per]; rows = (len(chunk) + C - 1) // C
    sh = Image.new('RGB', (C * W, rows * (H + 14)), 'white'); dr = ImageDraw.Draw(sh)
    for i, f in enumerate(chunk):
        im = Image.open(os.path.join(d, f)); im.thumbnail((W - 4, H - 4))
        x, y = (i % C) * W, (i // C) * (H + 14); sh.paste(im, (x + 2, y + 2)); dr.text((x + 2, y + H), f.replace('.jpg', ''), fill='black')
    sh.save('%s-%02d.jpg' % (pre, s // per), quality=80)
print((len(files) + per - 1) // per, 'sheets')
