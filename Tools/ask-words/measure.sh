#!/bin/bash
# Builds measure.swift with the app's SetsAskWords.swift and scores it on misses.json (score.py). macOS only.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
OUT="${LUMINA_EVIDENCE:-$HOME/LuminaEvidence}/ask-words"; mkdir -p "$OUT"
B="$(mktemp -d)"; trap 'rm -rf "$B"' EXIT
mkdir -p "$B/src"; cp "$ROOT/Lumina/Sets/Core/SetsAskWords.swift" "$B/src/"; cp "$HERE/measure.swift" "$B/src/main.swift"
swiftc -O -swift-version 5 -o "$B/measure" "$B/src/SetsAskWords.swift" "$B/src/main.swift"
"$B/measure" "$HERE" > "$OUT/answers.jsonl"
python3 "$HERE/score.py" "$HERE/misses.json" "$OUT/answers.jsonl" "$@"
