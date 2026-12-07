#!/bin/bash
# Sound sync on real phone + camera pairs, measured in place (read only, nothing copied): realsync on every pair,
# then realreport (clock error per day as the self-check, an answer key when there is one).
#   bash Tools/videoeval/sound/realrun.sh PAIRS SONY_INDEX [--reach 1800] [--truth TRUTH.json]
# Heavy (every clip's sound decoded): on the efficiency cores, under the guard as video-realsync, so land gates pause it.
# Evidence: ~/LuminaEvidence/videoeval/sync/<date>/ (results.jsonl, report.json, report.txt).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../.." && pwd)
pairs=$1 sony=$2; shift 2
reach=1800 truth=
while [ $# -gt 0 ]; do case $1 in --reach) reach=$2; shift;; --truth) truth=$2; shift;; *) echo "unknown $1"; exit 2;; esac; shift; done
ev=${LUMINA_EVIDENCE:-$HOME/LuminaEvidence}/videoeval; out=$ev/sync/$(date +%F); mkdir -p "$out" "$ev/sound/bin"
taskpolicy -b nice -n 10 swiftc -O -parse-as-library "$repo/Lumina/Sets/Core/SkimSignals.swift" "$repo/Lumina/Sets/Video/SkimTracks.swift" \
  "$repo/Lumina/Sets/Video/SkimSync.swift" "$repo/Lumina/Sets/Video/SkimFFT.swift" "$here/realsync.swift" -o "$ev/sound/bin/realsync"
python3 "$repo/Scripts/test_guard.py" run --name video-realsync --limit 7200 -- \
  taskpolicy -b nice -n 10 "$ev/sound/bin/realsync" "$pairs" "$reach" > "$out/results.jsonl"
python3 -I "$here/realreport.py" "$pairs" "$out/results.jsonl" "$sony" --json "$out/report.json" ${truth:+--truth "$truth"} | tee "$out/report.txt"
