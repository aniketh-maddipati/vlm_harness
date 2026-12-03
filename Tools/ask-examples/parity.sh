#!/bin/bash
# The Mac's program validator (Lumina/Sets/Core/SetsAskProgram.swift) against Tools/askplan/lang.mjs on the planner's data
# set, the bundled examples and their mutations; fails on any disagreement. Also checks ask-ops.json is lang.mjs's. macOS only.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
node "$HERE/ops.mjs" --check
B="$(mktemp -d)"; trap 'rm -rf "$B"' EXIT
mkdir -p "$B/src"; cp "$ROOT/Lumina/Sets/Core/SetsAskProgram.swift" "$B/src/"; cp "$HERE/parity.swift" "$B/src/main.swift"
swiftc -O -swift-version 5 -o "$B/parity" "$B/src/SetsAskProgram.swift" "$B/src/main.swift"
node "$HERE/parity.mjs" > "$B/rows.jsonl"
"$B/parity" "$ROOT/Lumina/Resources/ask-ops.json" < "$B/rows.jsonl" > "$B/mac.jsonl"
node "$HERE/parity.mjs" --compare "$B/mac.jsonl" "$B/rows.jsonl"
