#!/usr/bin/env python3
"""OverlapRule on the metadata of real files (see README.md)."""
import calendar, copy, json, os, re, subprocess, sys, tempfile
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))


def when(x):
    for k, clip in (('DateTimeOriginal', 0), ('CreationDate', 1), ('CreateDate', 1)):
        m = re.match(r'(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)([+-]\d\d:\d\d)?', str(x.get(k, '')))
        if not m or m.group(1) == '0000':
            continue
        wall = calendar.timegm(tuple(int(g) for g in m.groups()[:6]) + (0, 0, 0))
        off = m.group(7) or (x.get('OffsetTimeOriginal') if not clip else None)
        sub = float('0.' + str(x['SubSecTimeOriginal'])) if k == 'DateTimeOriginal' and str(x.get('SubSecTimeOriginal', '')).isdigit() else 0
        z = re.match(r'([+-])(\d\d):(\d\d)', str(off or ''))
        if z:
            return wall - (1 if z.group(1) == '+' else -1) * (int(z.group(2)) * 3600 + int(z.group(3)) * 60) + sub, True
        return wall + sub, k == 'CreateDate' and clip == 1
    return None, False


def shots(files):
    out, seen = [], set()
    for f in files:
        for x in json.load(open(f)):
            if x['FileName'].startswith('._') or x['SourceFile'] in seen:
                continue
            at, zoned = when(x)
            if at is None and re.search(r'\.(mov|mp4)$', x['FileName'], re.I):
                continue                                    # read without its moov: the full read of it is in another file
            seen.add(x['SourceFile'])
            out.append(dict(id=x['SourceFile'], place='folder', name=x['FileName'], bytes=x.get('FileSize', 0), at=at, zoned=zoned,
                            camera=str(x.get('Model', '')), pixels=int(x.get('ImageWidth') or 0) * int(x.get('ImageHeight') or 0), print=None, truth=x['SourceFile']))
    return out


real = shots(sys.argv[1:])
phone = [dict(s, place='phone') for s in real if 'iPhone' in s['camera'] or re.match(r'IMG_\d', s['name'])]


def mac(place='folder', n=None, **change):
    out = []
    for s in phone[::n or 1]:
        c = dict(copy.deepcopy(s), place=place, id='mac/' + s['id'])
        for k, f in change.items():
            c[k] = f(s)
        out.append(c)
    return phone + out


stem = lambda n: n.rsplit('.', 1)[0]
ext = lambda n: n.rsplit('.', 1)[1]
still = lambda s: not re.search(r'\.(mov|mp4)$', s['name'], re.I)
cases = [
    ('every real file against every other', real),
    ('half of the phone copied as is', mac(n=2)),
    ('all in Photos, size not known', mac('photos', bytes=lambda s: 0)),
    ('copied twice: "IMG_1234 (1)"', mac(name=lambda s: stem(s['name']) + ' (1).' + ext(s['name']))),
    ('photos arrived as JPEG', mac(name=lambda s: stem(s['name']) + '.jpeg' if still(s) else s['name'], bytes=lambda s: s['bytes'] // 2 if still(s) else s['bytes'])),
    ('time zone lost (read 5 h 30 off)', mac(at=lambda s: s['at'] and s['at'] + 19800, zoned=lambda s: False)),
    ('time lost, same bytes', mac(at=lambda s: None)),
    ('time lost, bytes compared', [dict(s, print=s['truth']) for s in mac(at=lambda s: None)]),
    ('renamed by day and place, same bytes', mac(name=lambda s: 'Trip %d.%s' % (phone.index(s), ext(s['name'])))),
    ('renamed, bytes compared', [dict(s, print=s['truth']) for s in mac(name=lambda s: 'Trip %d.%s' % (phone.index(s), ext(s['name'])))]),
    ('renamed and converted', mac(name=lambda s: 'Trip %d.jpg' % phone.index(s) if still(s) else 'Trip %d.mp4' % phone.index(s), bytes=lambda s: s['bytes'] // 2)),
]
with tempfile.TemporaryDirectory() as d:
    subprocess.run(['swiftc', '-O', '-o', d + '/eval', ROOT + '/Tools/overlap/main.swift', ROOT + '/Lumina/Sets/Core/OverlapRule.swift'], check=True)
    r = subprocess.run([d + '/eval'], input=json.dumps([dict(name=n, shots=s) for n, s in cases]), text=True, capture_output=True, check=True)
for line in r.stdout.splitlines():
    o = json.loads(line)
    print('%-42s files %4d  groups %4d  wrong merges %d  left apart %3d  ask bytes %3d  phone %3d %s  %.1f ms' % (
        o['case'], o['files'], o['groups'], o['wrongMerges'], o['leftApart'], o['askBytes'], o['phone'], o['states'], o['ms']))
    for w in o['wrong'] if '-v' in os.environ.get('OVERLAP', '') else []:
        print('     ', w)
