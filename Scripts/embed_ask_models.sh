#!/bin/sh
# Xcode "Embed Ask Models" phase: the ask line's image match, SigLIP 2 base as two Core ML models (Apache-2.0,
# Tools/vision-router/SHIPPING.md), and its tokenizer's tables, compiled from a folder outside the repo into the
# app's Resources (weights never enter the repo). The folder is what Tools/vision-router/shipping/siglip_ship.py
# makes: SiglipImage.mlpackage, SiglipText.mlpackage, siglip-tokenizer.bin. LUMINA_MODELS_DIR names another.
# Without the folder (CI, a Mac without the models) the build goes on and says so: the app then has no image
# match ("no image match running" on the line), which SetsAskMatch answers as `model: false`.
#   SiglipImage.mlpackage  → Resources/SiglipImage.mlmodelc   (coremlcompiler; skipped when the copy is newer)
#   SiglipText.mlpackage   → Resources/SiglipText.mlmodelc
#   siglip-tokenizer.bin   → Resources/siglip-tokenizer.bin
set -eu
ROOT="${SRCROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
MODELS="${LUMINA_MODELS_DIR:-$HOME/LuminaEvidence/vision-router/ship}"
DEST="${TARGET_BUILD_DIR:-$ROOT/build}/${UNLOCALIZED_RESOURCES_FOLDER_PATH:-}"
mkdir -p "$DEST"
# The Skim app ships no Pick page and no match (Config/Skim.xcconfig sets LUMINA_SKIM_APP).
case " ${SWIFT_ACTIVE_COMPILATION_CONDITIONS:-} " in *" LUMINA_SKIM_APP "*)
  rm -rf "$DEST/SiglipImage.mlmodelc" "$DEST/SiglipText.mlmodelc" "$DEST/siglip-tokenizer.bin"; echo "note: Lumina Skim: no ask models"; exit 0 ;;
esac
newest() { find "$1" -type f -newer "$2" 2>/dev/null | head -1; }
missing=""
for m in SiglipImage SiglipText; do
  src="$MODELS/$m.mlpackage"; out="$DEST/$m.mlmodelc"
  if [ ! -d "$src" ]; then missing="$missing $m.mlpackage"; rm -rf "$out"; continue; fi
  if [ -d "$out" ] && [ -z "$(newest "$src" "$out/coremldata.bin")" ]; then echo "ask models: $m.mlmodelc up to date"; continue; fi
  rm -rf "$out"
  xcrun coremlcompiler compile "$src" "$DEST" >/dev/null
  echo "ask models: $m.mlpackage compiled → $m.mlmodelc"
done
if [ -f "$MODELS/siglip-tokenizer.bin" ]; then
  if [ ! -f "$DEST/siglip-tokenizer.bin" ] || [ -n "$(newest "$MODELS/siglip-tokenizer.bin" "$DEST/siglip-tokenizer.bin")" ]; then cp "$MODELS/siglip-tokenizer.bin" "$DEST/siglip-tokenizer.bin"; echo "ask models: siglip-tokenizer.bin copied"; fi
else missing="$missing siglip-tokenizer.bin"; rm -f "$DEST/siglip-tokenizer.bin"; fi
if [ -n "$missing" ]; then
  # Half a pair is no match either: the loader needs all three.
  rm -rf "$DEST/SiglipImage.mlmodelc" "$DEST/SiglipText.mlmodelc" "$DEST/siglip-tokenizer.bin"
  echo "warning: no ask models in $MODELS (missing:$missing): this build has no image match (Tools/vision-router/shipping/siglip_ship.py makes them)"
fi
