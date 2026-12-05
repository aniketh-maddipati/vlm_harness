#!/usr/bin/env python3
"""Index GarageBand's Apple Loops: each loop's beat count, time signature, category and length (from the CAF's
'uuid' metadata and 'pakt' frame count and the AAC priming to trim, 2112 frames: 48 ms the decoder leaves in), so a mix of loops has a known tempo and starts on a downbeat.

    loops.py [ROOT] > loops.json
"""
import json, os, struct, sys


def meta(path):
    d = open(path, 'rb').read()
    i, out, rate, frames, priming = 8, {}, None, None, 0
    while i + 12 <= len(d):
        t = d[i:i + 4]; n = struct.unpack('>q', d[i + 4:i + 12])[0]
        body = d[i + 12:i + 12 + n]
        if t == b'desc':
            rate = struct.unpack('>d', body[:8])[0]
        elif t == b'pakt':
            frames = struct.unpack('>q', body[8:16])[0]
            priming = struct.unpack('>i', body[16:20])[0]
        elif t == b'uuid':
            parts = body[16 + 4:].split(b'\0')
            for k, v in zip(parts[::2], parts[1::2]):
                out[k.decode('utf-8', 'replace')] = v.decode('utf-8', 'replace')
        if n < 0:
            break
        i += 12 + n
    if not rate or not frames or 'beat count' not in out:
        return None
    dur = frames / rate
    beats = int(out['beat count'])
    return dict(path=path, folder=os.path.basename(os.path.dirname(path)), category=out.get('category', ''),
                sub=out.get('subcategory', ''), sig=out.get('time signature', ''), beats=beats, dur=dur, rate=rate, priming=priming,
                bpm=round(beats * 60 / dur, 2))


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else '/Library/Audio/Apple Loops/Apple'
    rows = []
    for dp, _, fs in os.walk(root):
        for f in fs:
            if f.endswith('.caf'):
                m = meta(os.path.join(dp, f))
                if m:
                    rows.append(m)
    json.dump(rows, sys.stdout, indent=0)


if __name__ == '__main__':
    main()
