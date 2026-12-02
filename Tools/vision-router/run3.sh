#!/bin/zsh
# Tier 3 passes for one model, in order: can't-tell frames, labelled photos (1024 px), whole index (2 workers).
#   run3.sh <model id> <tag>
E=~/LuminaEvidence/vision-router; V=~/LuminaEvidence/venv-parity/bin/python3; T=${0:A:h}/tier3.py
$V $T $1 $E/thumbs $E/tier3-$2-canttell.jsonl $E/canttell50.txt 999 768 1
$V $T $1 $HOME/LuminaEvidence/signals/2026-11-30-labels/img $E/tier3-$2-labels.jsonl - 999 1024 1
$V $T $1 $E/thumbs $E/tier3-$2.jsonl - 9999 768 2
