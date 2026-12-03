#!/bin/bash
# Validator metric (loop-infra contract): the speed bar at this sha → OUTDIR/speed.json
#   {"next_photo_p95_ms": …, "zoom100_p95_ms": …, …}
# next_photo: large view → (key to the next photo's embedded preview on screen, first pixels);
# zoom100: Z held in the large view to 100 % on screen with its zoom animation done (full).
# probe.sh scenarios speed-keys on real ARWs on the internal disk (LUMINA_SPEED_DIR, default the
# probe's scroll-408 fixture), so the number is the app's, not the medium's. About a minute.
set -euo pipefail
OUT="${1:?usage: speed.sh OUTDIR}"; mkdir -p "$OUT"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$ROOT"
[ -e ~/LuminaEvidence/.tests-off ] && { echo "tests are off (~/LuminaEvidence/.tests-off)"; exit 75; }
DIR="${LUMINA_SPEED_DIR:-$HOME/LuminaEvidence/fixtures/scroll-408}"
[ -d "$DIR" ] || { echo "speed: $DIR not found (LUMINA_SPEED_DIR)"; exit 3; }
LUMINA_PROBE_OUT="$OUT/probe" LUMINA_SCROLL_DIR="$DIR" bash Scripts/probe.sh scenarios speed-keys > "$OUT/speed-probe.log" 2>&1 || true
python3 - "$OUT" <<'PY'
import json, os, sys
out = sys.argv[1]; d = os.path.join(out, 'probe', 'speed-keys')
def get(n):
    try:
        v = json.load(open(os.path.join(d, 'speed-' + n + '.json'))); return json.loads(v) if isinstance(v, str) else v
    except Exception: return None
r, keys = {}, {'next_photo': ('large-right', 'first'), 'next_photo_full': ('large-right', 'full'), 'grid_next': ('grid-right', 'first'),
                'next_burst': ('grid-enter', 'first'), 'zoom100': ('zoom-in-large', 'full'), 'zoom100_from_grid': ('zoom-from-grid', 'full')}
for k, (n, f) in keys.items():
    v = get(n)
    if v and v.get(f): r[k + '_p50_ms'], r[k + '_p95_ms'] = v[f].get('p50'), v[f].get('p95')
    if v: r[k + '_timeouts'] = v.get('timeouts')
json.dump(r, open(os.path.join(out, 'speed.json'), 'w'), indent=1); print(json.dumps(r))
if 'next_photo_p95_ms' not in r: sys.exit(1)
PY
