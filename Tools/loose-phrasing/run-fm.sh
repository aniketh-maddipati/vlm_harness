#!/bin/bash
# Builds and runs the Foundation Models candidates over eval.json, one after another (each ~2–5 min). Bounded: 15 min.
set -e; cd "$(dirname "$0")"
git show claude/ask-quality-dev:design/handoff/lumina-cull/lumina-ask.js > .grammar-quality.js 2>/dev/null || true
node prompt.mjs > results/instructions.txt; PROMPT=v2 node prompt.mjs > results/instructions-v2.txt; PROMPT=v3 node prompt.mjs > results/instructions-v3.txt
swiftc -O fm/main.swift -o fm/ask-fm; swiftc -O fm/structured.swift -o fm/ask-fm-structured
for v in "$@"; do s=$(date +%s); case $v in
  apple-fm) perl -e 'alarm shift; exec @ARGV' 900 ./fm/ask-fm results/instructions.txt < results/phrases.jsonl > results/apple-fm.jsonl ;;
  apple-fm-v2) perl -e 'alarm shift; exec @ARGV' 900 ./fm/ask-fm results/instructions-v2.txt < results/phrases.jsonl > results/apple-fm-v2.jsonl ;;
  apple-fm-v3) perl -e 'alarm shift; exec @ARGV' 900 ./fm/ask-fm results/instructions-v3.txt < results/phrases.jsonl > results/apple-fm-v3.jsonl ;;
  apple-fm-structured) perl -e 'alarm shift; exec @ARGV' 900 ./fm/ask-fm-structured results/instructions-v2.txt results/words.json < results/phrases.jsonl > results/apple-fm-structured.jsonl ;;
esac; echo "$v wall $(( $(date +%s) - s )) s for $(wc -l < results/phrases.jsonl) phrases"; done
