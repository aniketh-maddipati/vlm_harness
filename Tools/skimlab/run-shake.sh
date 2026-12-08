#!/usr/bin/env bash
# Camera shake over a folder of clips, with the app's own measure (SkimShake, SkimShakeReader) built with swiftc.
# Mac only. Reads the clips, writes the numbers to ~/LuminaEvidence/skimlab/shake/<date-time>/ (JSON per clip and
# shake.tsv), nothing next to the clips. Not screen-owning. Bounded through Scripts/test_guard.py (SKIMLAB_LIMIT, 1800 s).
#
#   bash Tools/skimlab/run-shake.sh [clip or folder]...     (default: the T7 fixtures, see below)
#
# Environment:
#   LUMINA_VIDEO_DIR   the folder with the seven yvid-a7siii clips (default /Volumes/T7, its top level only)
#   SKIMLAB_EVIDENCE   evidence folder (default ~/LuminaEvidence/skimlab)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "${1:-}" != "--guarded" ]; then
  exec python3 "$ROOT/Scripts/test_guard.py" run --name skimlab-shake --limit "${SKIMLAB_LIMIT:-1800}" -- bash "$0" --guarded "$@"
fi
shift
EVID="${SKIMLAB_EVIDENCE:-$HOME/LuminaEvidence/skimlab}"
mkdir -p "$EVID/build"
BIN="$EVID/build/skimlab-shake"
swiftc -O -swift-version 5 -o "$BIN" "$ROOT/Lumina/Sets/Video/SkimShake.swift" "$ROOT/Lumina/Sets/Core/SkimShakeReader.swift" "$HERE/shake/main.swift"
RUN="$EVID/shake/$(date +%Y%m%d-%H%M%S)"; mkdir -p "$RUN"
if [ $# -eq 0 ]; then
  V="${LUMINA_VIDEO_DIR:-/Volumes/T7}"
  set -- /Volumes/T7/Lumina/fixtures/video/a7m3-day1/CLIP "$V"/yvid-a7siii-C00*.mp4
fi
"$BIN" --out "$RUN" "$@" | tee "$RUN/log.txt"
echo "evidence: $RUN"
