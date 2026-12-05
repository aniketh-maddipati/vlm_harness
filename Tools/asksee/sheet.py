# Blind contact sheets for hand judgment: python3 sheet.py <see.json> <exif.csv> <previews root> <outdir> <measure> [n=20] [seed]
# Picks n photos spread over the measure's range (quantile strata, both shoots), shuffles them, draws ids only (no numbers).
# grain sheets show the flattest 256 px crop at 100 % beside a small whole frame.
import json, sys, os, random, csv
from PIL import Image, ImageDraw, ImageFilter, ImageStat
see, exif, root, out, meas = sys.argv[1:6]; n = int(sys.argv[6]) if len(sys.argv) > 6 else 20; seed = int(sys.argv[7]) if len(sys.argv) > 7 else 7
d = json.load(open(see)); ex = os.environ.get('SEE_EXCLUDE'); d = {k: v for k, v in d.items() if not ex or k not in set(sum((json.load(open(f)) for f in ex.split(',')), []))}; ori = {os.path.basename(r['SourceFile'])[:-4]: int(r['Orientation'] or 1) for r in csv.DictReader(open(exif))}
key = {'tilt': lambda v: abs(v['tilt']) if v['tilt'] is not None else -1, 'clutter': lambda v: v['clutter'], 'grain': lambda v: v['grain'] if v['grain'] is not None else -1}[meas]
ks = sorted(d, key=lambda k: key(d[k])); rnd = random.Random(seed)
pick = [rnd.choice(ks[int(i * len(ks) / n):int((i + 1) * len(ks) / n)]) for i in range(n)]; rnd.shuffle(pick)
def load(k):
    im = Image.open(os.path.join(root, k + '.jpg')); o = ori.get(k.split('/')[1], 1)
    return im.transpose(Image.ROTATE_90) if o == 8 else im.transpose(Image.ROTATE_270) if o == 6 else im.rotate(180) if o == 3 else im
cw, ch = (560, 300) if meas == 'grain' else (420, 300)
sheet = Image.new('RGB', (cw * 4, ch * ((n + 3) // 4)), 'white'); dr = ImageDraw.Draw(sheet)
for i, k in enumerate(pick):
    im = load(k); x0, y0 = (i % 4) * cw, (i // 4) * ch
    if meas == 'grain':
        g = im.convert('L').filter(ImageFilter.BoxBlur(2)); best = None
        for y in range(0, im.height - 256, 64):
            for x in range(0, im.width - 256, 64):
                s = ImageStat.Stat(g.crop((x, y, x + 256, y + 256))); m, sd = s.mean[0], s.stddev[0]
                if 30 < m < 225 and (best is None or sd < best[0]): best = (sd, x, y)
        b = best or (0, 0, 0); sheet.paste(im.crop((b[1], b[2], b[1] + 256, b[2] + 256)), (x0 + 2, y0 + 20))
        t = im.copy(); t.thumbnail((290, 270)); sheet.paste(t, (x0 + 262, y0 + 20))
    else:
        t = im.copy(); t.thumbnail((cw - 4, ch - 22)); sheet.paste(t, (x0 + 2, y0 + 20))
        if meas == 'tilt':  # a level and a plumb guide through the middle, so a lean shows
            w, h = t.size; dr.line([(x0 + 2, y0 + 20 + h // 2), (x0 + 2 + w, y0 + 20 + h // 2)], fill=(255, 0, 255), width=1); dr.line([(x0 + 2 + w // 2, y0 + 20), (x0 + 2 + w // 2, y0 + 20 + h)], fill=(255, 0, 255), width=1)
    dr.text((x0 + 4, y0 + 4), f'{i + 1:02d} {k}', fill='black')
os.makedirs(out, exist_ok=True); tag = os.environ.get('SEE_TAG', meas); sheet.save(os.path.join(out, f'{tag}.jpg'), quality=88)
json.dump(pick, open(os.path.join(out, f'{tag}.ids.json'), 'w'))
print(os.path.join(out, f'{tag}.jpg'))
