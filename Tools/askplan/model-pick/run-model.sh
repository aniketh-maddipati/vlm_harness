#!/bin/bash
# One model through every set (P2 model pick). The model must already be loaded (`lms ps`); this loads nothing.
#   bash Tools/askplan/model-pick/run-model.sh <model id> [tag] [--no-think]
set -u
M=$1; TAG=${2:-vl-loaded}; shift; shift || true
cd "$(dirname "$0")/../../.."
lms ps | grep -q "^$M " || { echo "not loaded: $M"; exit 2; }
for spec in "program dev 2" "program attr 1" "gloss dev 2" "gloss attr 1"; do
  set -- $spec
  nice -n 10 node Tools/askplan/model-pick/bench.mjs --model "$M" --runner $1 --set $2 --passes $3 --tag "$TAG" ${NT:-} | head -1
done
