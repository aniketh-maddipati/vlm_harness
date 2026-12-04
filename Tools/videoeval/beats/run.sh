#!/bin/bash
# Beat and bar grid accuracy: SkimBeats as the app runs it on songs with a known grid (songs.py), scored.
#   bash Tools/videoeval/beats/run.sh SET    (SET: a folder songs.py made, e.g. ~/LuminaEvidence/videoeval/beats/set2)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../.." && pwd)
set=${1:?usage: run.sh SET}; ev=${LUMINA_EVIDENCE:-$HOME/LuminaEvidence}/videoeval/beats
py=${PYTHON:-$HOME/LuminaEvidence/venv-parity/bin/python}
mkdir -p "$ev/bin"
swiftc -O -parse-as-library "$repo/Lumina/Sets/Video/SkimBeats.swift" "$repo/Lumina/Sets/Video/SkimFFT.swift" "$here/beatrun.swift" -o "$ev/bin/beatrun"
"$ev/bin/beatrun" "$set/manifest.jsonl" > "$set/res-native.jsonl"
"$py" "$here/score.py" "$set/manifest.jsonl" "$set/res-native.jsonl" --json "$set/score-native.json" | tee "$set/score-native.txt"
