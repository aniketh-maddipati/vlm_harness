#!/usr/bin/env python3
"""Put the sliders' measured calibration into both pages (docs/video/SLIDERS.md, Tools/videoeval/sliders/cal2.py).

  python3 Scripts/slider_calibration.py [calibration.json]   # default: Tools/videoeval/sliders/calibration.json
  python3 Scripts/slider_calibration.py --check [file]        # exit 1 when a page's block differs from the file

The pages have no network, so the numbers live in each page between its markers, keyed by the page's own slider keys:
  Edit v23 (Stills)  // CAL-BEGIN … // CAL-END      static CAL     ← pages.stills.sliders
  Skim v3            // GS-CAL-BEGIN … // GS-CAL-END static GS_CAL ← pages.skim.sliders (with `bases` where one curve
                                                                      doesn't hold across S-Log3, HLG and Rec.709)
Each page fits a curve to its own range (cal(k)). Only the fields the slider reads are kept: curve, dragGain,
keyStep, ticks, min, max (and bases). Then copy the pages into Lumina/Sets/Web (bash Scripts/sets_sync_ui.sh; the
Skim page: cp), as for any page edit.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = {
    'stills': (os.path.join(ROOT, 'design/handoff/lumina-cull/Lumina Edit v23.dc.html'), 'CAL', '  // CAL-BEGIN', '  // CAL-END\n'),
    'skim': (os.path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html'), 'GS_CAL', '  // GS-CAL-BEGIN', '  // GS-CAL-END\n'),
}
FIELDS = ('min', 'max', 'curve', 'dragGain', 'keyStep', 'ticks')
BASE_FIELDS = ('curve', 'dragGain', 'keyStep', 'ticks')


def block(cal, page):
    _, name, begin, end = PAGES[page]
    out = {}
    for k, s in cal['pages'][page]['sliders'].items():
        e = {f: s[f] for f in FIELDS}
        if s.get('bases'):
            e['bases'] = {b: {f: v[f] for f in BASE_FIELDS} for b, v in s['bases'].items()}
        out[k] = e
    head = '%s (Scripts/slider_calibration.py from calibration.json v%s, %s; do not edit by hand)\n' % (begin, cal.get('version'), cal.get('date'))
    return head + '  static %s = %s;\n%s' % (name, json.dumps(out, separators=(',', ':')), end)


def main():
    a = [x for x in sys.argv[1:] if x != '--check']
    f = a[0] if a else os.path.join(ROOT, 'Tools/videoeval/sliders/calibration.json')
    cal = json.load(open(f))
    if cal.get('version') != 2:
        sys.exit('calibration.json v2 expected (Tools/videoeval/sliders/cal2.py build)')
    bad = 0
    for page, (path, name, begin, end) in PAGES.items():
        if page not in cal['pages']:
            sys.exit('no %s page in %s' % (page, f))
        new = block(cal, page)
        src = open(path, encoding='utf-8').read()
        i, j = src.index(begin), src.index(end) + len(end)
        if '--check' in sys.argv:
            same = src[i:j] == new
            bad += not same
            print('%s: %s %s' % (page, 'same as' if same else 'DIFFERS from', f))
            continue
        open(path, 'w', encoding='utf-8').write(src[:i] + new + src[j:])
        print('%s: %s from %s · %d sliders' % (page, name, f, len(cal['pages'][page]['sliders'])))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
