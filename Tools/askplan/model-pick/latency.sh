#!/bin/bash
# Latency under three conditions for one loaded model: alone (VL not loaded is not ours to force: "alone" = VL idle or absent, as
# sampled), VL loaded and kept busy by vl-busy.mjs. Program (dev, 2 passes) and gloss on every ask (dev, 2 passes).
#   bash Tools/askplan/model-pick/latency.sh <model id> <tag> [busy-image.jpg]
set -u
M=$1; TAG=$2; IMG=${3:-}
cd "$(dirname "$0")/../../.."
lms ps | grep -q "^$M " || { echo "not loaded: $M"; exit 2; }
if [ -n "$IMG" ]; then nice -n 10 node Tools/askplan/model-pick/vl-busy.mjs --image "$IMG" --seconds 900 > ~/LuminaEvidence/model-pick/vl-busy-$M-$TAG.log 2>&1 & BP=$!; sleep 3; fi
nice -n 10 node Tools/askplan/model-pick/bench.mjs --model "$M" --runner program --set dev --passes 2 --tag "$TAG" | head -1
nice -n 10 node Tools/askplan/model-pick/bench.mjs --model "$M" --runner gloss --set dev --passes 2 --tag "$TAG" --gloss-always | head -1
if [ -n "$IMG" ]; then kill -TERM $BP; wait $BP; cat ~/LuminaEvidence/model-pick/vl-busy-$M-$TAG.log; fi
