#!/usr/bin/env python3
"""Put the sliders' measured calibration into Skim's grade panel (docs/video/SLIDERS.md).

  python3 Scripts/skim_calibration.py [calibration.json]     # default: Tools/videoeval/sliders/calibration.json,
                                                              # else the newest ~/LuminaEvidence/videoeval/sliders/*/calibration.json
  python3 Scripts/skim_calibration.py --check [file]          # exit 1 when the page's block differs from the file

The page has no network, so the numbers live in the page between // GS-CAL-BEGIN and // GS-CAL-END (static GS_CAL),
keyed as the look string keys them (ev, con, …, cDark, cMid, cLight, hue_red, sat_red, lum_red); the page maps its own keys onto them and
fits each curve to its own range (cal(k)). Temperature and Tint are not taken: the page's preview moves them in its own
units, not kelvin. Only the fields the slider reads are kept: curve, dragGain, keyStep, ticks, min, max.
"""
import glob, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html')
KEYS = ['ev', 'con', 'wh', 'hl', 'sh', 'bl', 'vib', 'sat', 'cDark', 'cMid', 'cLight'] + [p + '_' + h for p in ('hue', 'sat', 'lum') for h in ('red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta')]


def source(arg):
    if arg: return arg
    f = os.path.join(ROOT, 'Tools/videoeval/sliders/calibration.json')
    if os.path.exists(f): return f
    ev = sorted(glob.glob(os.path.expanduser('~/LuminaEvidence/videoeval/sliders/*/calibration.json')))
    if not ev: sys.exit('no calibration.json')
    return ev[-1]


def block(cal):
    out = {}
    for k in KEYS:
        s = cal['sliders'].get(k)
        if not s: continue
        out[k] = {'min': s['min'], 'max': s['max'], 'curve': s['curve'], 'dragGain': s['dragGain'], 'keyStep': s['keyStep'], 'ticks': s['ticks']}
    head = '  // GS-CAL-BEGIN (Scripts/skim_calibration.py from calibration.json v%s, %s; do not edit by hand)\n' % (cal.get('version'), cal.get('date'))
    return head + '  static GS_CAL = ' + json.dumps(out, separators=(',', ':')) + ';\n  // GS-CAL-END\n'


def main():
    a = [x for x in sys.argv[1:] if x != '--check']
    f = source(a[0] if a else None)
    new = block(json.load(open(f)))
    src = open(PAGE, encoding='utf-8').read()
    i, j = src.index('  // GS-CAL-BEGIN'), src.index('  // GS-CAL-END\n') + len('  // GS-CAL-END\n')
    if '--check' in sys.argv:
        same = src[i:j] == new
        print(('same as ' if same else 'DIFFERS from ') + f); sys.exit(0 if same else 1)
    open(PAGE, 'w', encoding='utf-8').write(src[:i] + new + src[j:])
    print('GS_CAL from', f, '·', new.count('"curve"'), 'sliders')


main()
