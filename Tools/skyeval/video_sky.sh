#!/usr/bin/env bash
# Blue skies on video, measured (Tools/skyeval/README.md, video_sky.py): prep + mask + measure for each clip, bounded.
#
#   bash Tools/skyeval/video_sky.sh slog3 /Volumes/T7/friend_test_log/C4958.MP4 …
#   bash Tools/skyeval/video_sky.sh 709 /Volumes/T7/yvid-a7siii-C0079-…mp4 …
#
# Builds masklab-skyclip from the app's own finder (LookMasks, SetsMasks) and Lumina/Sets/Video/SkimSky.swift, then
# per clip: frames at 960 px, the masks, the measures. Only reads the clips. Evidence: ~/LuminaEvidence/video/sky/<clip>/.
# Runs as a background job (taskpolicy -b, nice 10: land gates get the performance cores).
# Under Scripts/test_guard.py (name video-sky, VIDEO_SKY_LIMIT seconds, 3600 by default): one at a time, ends, refused
# while ~/LuminaEvidence/.tests-off exists. Python: VIDEO_SKY_PY (an arm64 venv with numpy, Pillow, scipy).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "${1:-}" != "--guarded" ]; then
  exec taskpolicy -b nice -n 10 python3 "$ROOT/Scripts/test_guard.py" run --name video-sky --limit "${VIDEO_SKY_LIMIT:-3600}" -- bash "$0" --guarded "$@"
fi
shift
TRANSFER="$1"; shift
PY="${VIDEO_SKY_PY:-/Volumes/LuminaFactory/venv-sky/bin/python}"
EVID="$HOME/LuminaEvidence/video/sky"; mkdir -p "$EVID/build"
swiftc -O -swift-version 5 -o "$EVID/build/masklab-skyclip" "$ROOT/Lumina/Sets/Look/LookMasks.swift" "$ROOT/Lumina/Sets/Core/SetsMasks.swift" \
  "$ROOT/Lumina/Sets/Video/SkimFollow.swift" "$ROOT/Lumina/Sets/Video/SkimExport.swift" "$ROOT/Lumina/Sets/Video/SkimSky.swift" \
  "$ROOT/Tools/masklab/sky/Stub.swift" "$ROOT/Tools/masklab/sky/clip/main.swift" 2>&1 | grep -v warning || true
STEMS=()
for clip in "$@"; do
  stem="$(basename "${clip%.*}")"; STEMS+=("$stem")
  [ -f "$EVID/$stem/meta.json" ] || "$PY" "$HERE/video_sky.py" prep "$clip" --transfer "$TRANSFER" ${VIDEO_SKY_STEP:+--step "$VIDEO_SKY_STEP"}
  [ -f "$EVID/$stem/mask/clip.json" ] || "$PY" "$HERE/video_sky.py" mask "$stem"
done
"$PY" "$HERE/video_sky.py" measure "${STEMS[@]}"
