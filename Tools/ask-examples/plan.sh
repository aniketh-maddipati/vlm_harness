#!/bin/bash
# Levels 3–4 on the planner's held rows: the small prompt's size (mode prompt), the Foundation Models planner under the ops
# schema on every row (plan), or the cascade examples → planner (cascade); scored by Tools/askplan/eval.mjs --runner pred.
#   bash Tools/ask-examples/plan.sh [prompt|plan|cascade] [limit rows]      macOS 26+, Apple Intelligence on for plan / cascade
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."; MODE="${1:-plan}"; N="${2:-100000}"
OUT="${LUMINA_EVIDENCE:-$HOME/LuminaEvidence}/ask-examples"; mkdir -p "$OUT"; D="$(date +%F)"
B="$(mktemp -d)"; trap 'rm -rf "$B"' EXIT
mkdir -p "$B/src"; for f in SetsAskExamples SetsAskProgram SetsAskPrompt SetsAskPlanner; do cp "$ROOT/Lumina/Sets/Core/$f.swift" "$B/src/"; done
cp "$HERE/plan.swift" "$B/src/main.swift"
swiftc -O -swift-version 5 -o "$B/plan" "$B"/src/*.swift
node "$HERE/cards.mjs" held | head -n "$N" > "$B/cards.jsonl"
"$B/plan" "$ROOT/Lumina/Resources/ask-ops.json" "$ROOT/Lumina/Resources/ask-examples.json" "$MODE" < "$B/cards.jsonl" > "$OUT/plan-$MODE-$D.jsonl"
python3 - "$OUT/plan-$MODE-$D.jsonl" <<'PY'
import json, sys
R = [json.loads(l) for l in open(sys.argv[1])]
q = lambda a, p: sorted(a)[min(len(a) - 1, int(len(a) * p))] if a else 0
t = [r['tokens'] for r in R]; ms = [r['ms'] for r in R]; v = [r for r in R if r.get('level') == 'planner']
print(f"{len(R)} rows · small prompt p50 {q(t, .5)} / max {max(t)} tokens (system p50 {q([r['system'] for r in R], .5)}) · ms p50 {q(ms, .5)} p95 {q(ms, .95)}")
if v: print(f"planner: {sum(1 for r in v if r.get('valid'))} / {len(v)} valid" + (f" · why: {v[0].get('why')}" if v[0].get('why') else ''))
PY
if [ "$MODE" != prompt ]; then node "$ROOT/Tools/askplan/eval.mjs" --runner pred --file "$OUT/plan-$MODE-$D.jsonl" --limit "$(wc -l < "$OUT/plan-$MODE-$D.jsonl" | tr -d " ")" --out "$OUT" 2>&1 | tail -4; fi
