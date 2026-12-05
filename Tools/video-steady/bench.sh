#!/bin/bash
# Steady's bench, built from the app's own files (no Xcode project):
#   bash Tools/video-steady/bench.sh metrics /Volumes/T7/Lumina/fixtures/video/a7m3-day1/CLIP/C0018.MP4
#   bash Tools/video-steady/bench.sh side <clip> <out-dir> [calm|locked]
# Tracks are kept in LUMINA_STEADY_DIR (default ~/LuminaEvidence/video/stabilize/tracks). Read only on the clips.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${LUMINA_BENCH_BUILD:-$HOME/Library/Caches/com.lumina.dev/video-steady-bench}"
mkdir -p "$OUT"
SRC=("$ROOT/Lumina/Sets/Video/VideoSteady.swift" "$ROOT/Lumina/Sets/Video/VideoSteadyReader.swift" "$ROOT/Lumina/Sets/Video/VideoGyro.swift" "$ROOT/Tools/video-steady/main.swift")
NEW=0; for f in "${SRC[@]}"; do [[ "$f" -nt "$OUT/bench" ]] && NEW=1; done
if [[ $NEW == 1 || ! -x "$OUT/bench" ]]; then
  xcrun swiftc -O -module-name steadybench -o "$OUT/bench" "${SRC[@]}" 2>&1 | grep -v "warning:" | grep -E "error" -A3 || true
  [[ -x "$OUT/bench" ]] || { echo "bench: build failed"; exit 1; }
fi
exec "$OUT/bench" "$@"
