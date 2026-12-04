"""Contact sheets of face crops, numbered, for labelling by eye. Measures only.
python sheet.py <faces.json dir> <n> → <dir>/label-set.json (the n faces, spread evenly) + sheet-<k>.jpg (20 a sheet)"""
import json, sys, os
from PIL import Image, ImageDraw
d = sys.argv[1]; n = int(sys.argv[2])
faces = json.load(open(os.path.join(d, 'faces.json')))['faces']
pick = [faces[round(i * (len(faces) - 1) / (n - 1))] for i in range(n)]
json.dump([{'k': k + 1, 'crop': f['crop']} for k, f in enumerate(pick)], open(os.path.join(d, 'label-set.json'), 'w'), indent=1)
S = 220
for s in range(0, n, 20):
    sheet = Image.new('RGB', (5 * S, 4 * S), 'black'); dr = ImageDraw.Draw(sheet)
    for j, f in enumerate(pick[s:s + 20]):
        im = Image.open(os.path.join(d, 'crops', f['crop'])).convert('RGB'); im.thumbnail((S - 8, S - 8))
        x, y = (j % 5) * S, (j // 5) * S
        sheet.paste(im, (x + 4, y + 4)); dr.rectangle([x + 4, y + 4, x + 40, y + 26], fill='black'); dr.text((x + 8, y + 8), str(s + j + 1), fill='yellow')
    sheet.save(os.path.join(d, f'sheet-{s // 20 + 1}.jpg'), quality=88)
print('ok')
