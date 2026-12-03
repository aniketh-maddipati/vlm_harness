#!/bin/bash
# Builds measure.swift with the app's SetsAskExamples.swift, runs it on the planner's rows (train = index, held = asks) and
# scores it with the planner's own eval (Tools/askplan/eval.mjs --runner pred) per distance limit. macOS only.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
EV="${LUMINA_EVIDENCE:-$HOME/LuminaEvidence}"; DATA="$EV/ask-planner/data.jsonl"; OUT="$EV/ask-examples"; mkdir -p "$OUT"
ASKPLAN="${ASKPLAN:-$ROOT/Tools/askplan}"
B="$(mktemp -d)"; trap 'rm -rf "$B"' EXIT
mkdir -p "$B/src"; cp "$ROOT/Lumina/Sets/Core/SetsAskExamples.swift" "$B/src/"; cp "$HERE/measure.swift" "$B/src/main.swift"
swiftc -O -swift-version 5 -o "$B/measure" "$B/src/SetsAskExamples.swift" "$B/src/main.swift"
"$B/measure" "$DATA" "${INDEX:-$ROOT/Lumina/Resources/ask-examples.json}" > "$OUT/held.jsonl"
python3 "$HERE/score.py" "$OUT/held.jsonl" "$ASKPLAN" "$OUT"
