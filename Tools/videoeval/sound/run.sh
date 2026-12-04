#!/bin/bash
# Sound-sync accuracy: synthetic pairs from real clips' sound, SkimSync as the app runs it, scored.
#   bash Tools/videoeval/sound/run.sh [--n 240] [--seed 1] [--reach 300] [--long 12]
# Sources: ~/LuminaEvidence/videoeval/sound/cache/*.f32 (16 kHz mono f32le; extract.sh makes them from a list of clips).
# Evidence: ~/LuminaEvidence/videoeval/sound/<date>/ (pairs deleted after the run unless --keep).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../.." && pwd)
ev=${LUMINA_EVIDENCE:-$HOME/LuminaEvidence}/videoeval/sound
n=240; seed=1; reach=300; long=0; keep=0; sync=${SKIMSYNC:-$repo/Lumina/Sets/Video/SkimSync.swift}; adapter=${SYNC_ADAPTER:-$here/adapter.swift}; tag=${TAG:-}
while [ $# -gt 0 ]; do case $1 in --n) n=$2; shift;; --seed) seed=$2; shift;; --reach) reach=$2; shift;; --long) long=$2; shift;; --keep) keep=1;; *) echo "unknown $1"; exit 2;; esac; shift; done
py=${PYTHON:-$HOME/LuminaEvidence/venv-parity/bin/python}
out=$ev/$(date +%F)/seed$seed${tag:+-$tag}; mkdir -p "$out" "$ev/bin"
swiftc -O -parse-as-library "$sync" "$repo/Lumina/Sets/Video/SkimFFT.swift" "$adapter" "$here/syncrun.swift" -o "$ev/bin/syncrun${tag:+-$tag}"
[ -s "$out/manifest.jsonl" ] && [ -d "$out/pairs" ] || "$py" "$here/pairs.py" "$ev/cache" "$out" --n "$n" --seed "$seed" --long "$long"
"$ev/bin/syncrun${tag:+-$tag}" "$out/manifest.jsonl" "$reach" > "$out/results.jsonl"
"$py" "$here/score.py" "$out/manifest.jsonl" "$out/results.jsonl" --json "$out/score.json" | tee "$out/score.txt"
[ $keep = 1 ] || rm -rf "$out/pairs"
