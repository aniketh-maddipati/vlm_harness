#!/bin/bash
# Builds the video engine's bench from the app's own files (no Xcode project) and runs it:
#   bash Tools/video-engine/bench.sh t0 /Volumes/T7/Lumina/fixtures/video/a7m3-day1
# Evidence: pipe into ~/LuminaEvidence/video/engine/. Read only on the clips.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${LUMINA_BENCH_BUILD:-$HOME/Library/Caches/com.lumina.dev/video-engine-bench}"
mkdir -p "$OUT"
SRC=("$ROOT/Lumina/Sets/Video/VideoPolicy.swift" "$ROOT/Lumina/Sets/Video/CutStatement.swift" "$ROOT/Lumina/Sets/Video/SkimStore.swift" "$ROOT/Lumina/Sets/Video/VideoBoxes.swift" "$ROOT/Lumina/Sets/Video/VideoIngest.swift")
for f in "$ROOT"/Tools/video-engine/engine/*.swift; do [[ -f $f ]] && SRC+=("$f"); done
for f in VideoFrames VideoProxyCache VideoProxy VideoPlayer VideoSteady VideoSteadyReader VideoGyro VideoEngine; do [[ -f "$ROOT/Lumina/Sets/Video/$f.swift" ]] && SRC+=("$ROOT/Lumina/Sets/Video/$f.swift"); done
NEW=0; for f in "${SRC[@]}" "$ROOT/Tools/video-engine/main.swift"; do [[ "$f" -nt "$OUT/bench" ]] && NEW=1; done
if [[ $NEW == 1 || ! -x "$OUT/bench" ]]; then
  xcrun swiftc -O -module-name bench -o "$OUT/bench" "${SRC[@]}" "$ROOT/Tools/video-engine/main.swift" 2>&1 | grep -v "warning:" | grep -E "error|^/" || true
  [[ -x "$OUT/bench" ]] || { echo "bench: build failed"; exit 1; }
fi
exec "$OUT/bench" "$@"
