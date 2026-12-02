#!/usr/bin/env bash
# Builds lifteval's runner against the app's own signals sources (no Xcode project, no app).
#   bash Tools/lifteval/build.sh [out]      default ~/Library/Caches/com.lumina.dev/lifteval/measure
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$HOME/Library/Caches/com.lumina.dev/lifteval/measure}"
mkdir -p "$(dirname "$OUT")"
xcrun swiftc -O -swift-version 5 -o "$OUT" "$ROOT/Tools/lifteval/main.swift" \
  "$ROOT"/Lumina/Sets/Core/{SetsSignals,SetsMasks,SetsIngest,SetsFileOps}.swift "$ROOT"/Lumina/Sets/Look/{LookMasks,LookSignals,LookSensor}.swift "$ROOT"/Lumina/Sets/Video/{SkimFollow,SkimExport}.swift
echo "$OUT"
