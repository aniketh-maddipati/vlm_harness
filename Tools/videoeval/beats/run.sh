#!/bin/bash
# Beat and bar grid accuracy: SkimBeats as the app runs it on songs with a known grid (songs.py), scored.
#   bash Tools/videoeval/beats/run.sh SET [MODEL.mlmodelc [cpu|ane|gpu|all]]
#   (SET: a folder songs.py made, e.g. ~/LuminaEvidence/videoeval/beats/set2; MODEL: the learned tracker, compiled)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../.." && pwd)
set=${1:?usage: run.sh SET [MODEL.mlmodelc [units]]}; model=${2:-}; units=${3:-gpu}; tag=${model:+-learned-$units}; ev=${LUMINA_EVIDENCE:-$HOME/LuminaEvidence}/videoeval/beats
py=${PYTHON:-$HOME/LuminaEvidence/venv-parity/bin/python}
mkdir -p "$ev/bin"
swiftc -O -parse-as-library "$repo/Lumina/Sets/Video/SkimBeats.swift" "$repo/Lumina/Sets/Video/SkimFFT.swift" "$repo/Lumina/Sets/Video/SkimMel.swift" \
  "$repo/Lumina/Sets/Core/SkimBeatModel.swift" "$here/beatrun.swift" -o "$ev/bin/beatrun"
nice -n 10 "$ev/bin/beatrun" "$set/manifest.jsonl" 22050 ${model:+"$model" "$units"} > "$set/res-native$tag.jsonl"
"$py" "$here/score.py" "$set/manifest.jsonl" "$set/res-native$tag.jsonl" --json "$set/score-native$tag.json" | tee "$set/score-native$tag.txt"
