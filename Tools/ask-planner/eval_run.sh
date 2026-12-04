#!/bin/bash
# One held-out eval of a Tinker sampler checkpoint: sample the 300 held prompts, score raw, after the gate, and (ALTS=n) after
# the consensus gate (a change statement must appear in all n extra samples at temp 0.7).
#   [ALTS=5] bash Tools/ask-planner/eval_run.sh <name> <tinker://… sampler path>
# The key is read from Keychain into this process only. Reports: ~/LuminaEvidence/ask-planner/tinker/eval/.
set -e
name=$1; sampler=$2; H="$(cd "$(dirname "$0")" && pwd)"; EV=~/LuminaEvidence/ask-planner/tinker; PY=~/LuminaEvidence/venv-tinker/bin/python
[ -e ~/LuminaEvidence/.tests-off ] && { echo '.tests-off present: not starting'; exit 75; }
mkdir -p $EV/eval
TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" $PY -W ignore $H/tinker_plan.py --sampler "$sampler" --out $EV/eval/$name.jsonl ${ALTS:+--alts $ALTS}
node $H/gate.mjs --in $EV/eval/$name.jsonl --out $EV/eval/$name-gated.jsonl > /dev/null
node $H/../askplan/eval.mjs --runner pred --file $EV/eval/$name.jsonl --model $name --out $EV/eval | sed -n 2,3p
node $H/../askplan/eval.mjs --runner pred --file $EV/eval/$name-gated.jsonl --model $name-gated --out $EV/eval | sed -n 3p | sed 's/^all     /gated   /'
if [ -n "$ALTS" ]; then
  node $H/gate.mjs --in $EV/eval/$name.jsonl --out $EV/eval/$name-agree.jsonl --agree $ALTS > /dev/null
  node $H/../askplan/eval.mjs --runner pred --file $EV/eval/$name-agree.jsonl --model $name-agree --out $EV/eval | sed -n 3p | sed 's/^all     /agree   /'
fi
