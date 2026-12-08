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
# And Skim's learned beat tracker, in both apps (Beat This! small, MIT, CPJKU; TRUST.md "Bundled models"): its fp16
# package is vendored in the repo at Models/ (4.6 MB; outside Xcode's synchronized Lumina/ folder, so Xcode compiles
# no second copy); LUMINA_BEATS_DIR names another folder to try a model. Release's preflight fails without it; a
# Debug build goes on, and SkimBeats then finds the grid itself:
#   Models/BeatThisSmall0.mlpackage → Resources/BeatThisSmall0.mlmodelc
# And Skim's follow, in both apps: EdgeTAM (facebookresearch/EdgeTAM, Apache-2.0; TRUST.md "Bundled models") as four
# Core ML models and their tables, from a folder outside the repo that Tools/masklab/edgetam_export_swift.py writes
# (LUMINA_EDGETAM_DIR names another). All five or none: without the whole set the build goes on and says so, and the
# follow is Vision's tracker as before (SkimEdgeTAM.ready):
#   edgetam_swift_image_encoder.mlpackage    → Resources/edgetam_swift_image_encoder.mlmodelc
#   edgetam_swift_mask_decoder.mlpackage     → Resources/edgetam_swift_mask_decoder.mlmodelc
#   edgetam_swift_memory_encoder.mlpackage   → Resources/edgetam_swift_memory_encoder.mlmodelc
#   edgetam_swift_memory_attention.mlpackage → Resources/edgetam_swift_memory_attention.mlmodelc
#   edgetam_swift_tables.json                → Resources/edgetam_swift_tables.json
set -eu
ROOT="${SRCROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
MODELS="${LUMINA_MODELS_DIR:-$HOME/LuminaEvidence/vision-router/ship}"
DEST="${TARGET_BUILD_DIR:-$ROOT/build}/${UNLOCALIZED_RESOURCES_FOLDER_PATH:-}"
mkdir -p "$DEST"
newest() { find "$1" -type f -newer "$2" 2>/dev/null | head -1; }
BEATS="${LUMINA_BEATS_DIR:-$ROOT/Models}"
if [ -d "$BEATS/BeatThisSmall0.mlpackage" ]; then
  if [ -d "$DEST/BeatThisSmall0.mlmodelc" ] && [ -z "$(newest "$BEATS/BeatThisSmall0.mlpackage" "$DEST/BeatThisSmall0.mlmodelc/coremldata.bin")" ]; then echo "beat model: BeatThisSmall0.mlmodelc up to date"
  else rm -rf "$DEST/BeatThisSmall0.mlmodelc"; xcrun coremlcompiler compile "$BEATS/BeatThisSmall0.mlpackage" "$DEST" >/dev/null; echo "beat model: BeatThisSmall0.mlpackage compiled → BeatThisSmall0.mlmodelc"; fi
else rm -rf "$DEST/BeatThisSmall0.mlmodelc"; echo "note: no beat model in $BEATS: Skim's beat grid is SkimBeats' own"; fi
EDGETAM="${LUMINA_EDGETAM_DIR:-$HOME/LuminaEvidence/edgetam/ship}"
TAM="edgetam_swift_image_encoder edgetam_swift_mask_decoder edgetam_swift_memory_encoder edgetam_swift_memory_attention"
tam_missing=""
for m in $TAM; do [ -d "$EDGETAM/$m.mlpackage" ] || tam_missing="$tam_missing $m.mlpackage"; done
[ -f "$EDGETAM/edgetam_swift_tables.json" ] || tam_missing="$tam_missing edgetam_swift_tables.json"
if [ -z "$tam_missing" ]; then
  for m in $TAM; do
    src="$EDGETAM/$m.mlpackage"; out="$DEST/$m.mlmodelc"
    if [ -d "$out" ] && [ -z "$(newest "$src" "$out/coremldata.bin")" ]; then echo "follow models: $m.mlmodelc up to date"; continue; fi
    rm -rf "$out"
    xcrun coremlcompiler compile "$src" "$DEST" >/dev/null
    echo "follow models: $m.mlpackage compiled → $m.mlmodelc"
  done
  if [ ! -f "$DEST/edgetam_swift_tables.json" ] || [ -n "$(newest "$EDGETAM/edgetam_swift_tables.json" "$DEST/edgetam_swift_tables.json")" ]; then
    cp "$EDGETAM/edgetam_swift_tables.json" "$DEST/edgetam_swift_tables.json"; echo "follow models: edgetam_swift_tables.json copied"
  fi
else
  # Part of the set is no engine either: the loader needs all five.
  rm -rf "$DEST/edgetam_swift_image_encoder.mlmodelc" "$DEST/edgetam_swift_mask_decoder.mlmodelc" "$DEST/edgetam_swift_memory_encoder.mlmodelc" \
    "$DEST/edgetam_swift_memory_attention.mlmodelc" "$DEST/edgetam_swift_tables.json"
  echo "note: no EdgeTAM models in $EDGETAM (missing:$tam_missing): Skim's follow is Vision's tracker (Tools/masklab/edgetam_export_swift.py makes them)"
fi
# The Skim app ships no Pick page and no match (Config/Skim.xcconfig sets LUMINA_SKIM_APP).
case " ${SWIFT_ACTIVE_COMPILATION_CONDITIONS:-} " in *" LUMINA_SKIM_APP "*)
  rm -rf "$DEST/SiglipImage.mlmodelc" "$DEST/SiglipText.mlmodelc" "$DEST/siglip-tokenizer.bin"; echo "note: Lumina Skim: no ask models"; exit 0 ;;
esac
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
