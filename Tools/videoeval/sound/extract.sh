#!/bin/bash
# Each source clip's sound as 16 kHz mono f32le (what SkimSignals reads: mono at SkimTracks.audioRate), once.
#   bash Tools/videoeval/sound/extract.sh LIST   (one clip path a line)
# into ~/LuminaEvidence/videoeval/sound/cache/<name>.f32. Reads the clips only.
set -euo pipefail
list=${1:?usage: extract.sh LIST}
cache=${LUMINA_EVIDENCE:-$HOME/LuminaEvidence}/videoeval/sound/cache; mkdir -p "$cache"
while IFS= read -r f; do
  [ -n "$f" ] || continue
  b=$(basename "$f"); b=${b%.*}
  case "$f" in *november_2026*) b="nov-$b";; *a7m3-day1*) b="d1-$b";; *yvid-*) b="yvid-${b:12:5}";; *IMG_*|*E64D*) b="ph-$b";; esac
  [ -s "$cache/$b.f32" ] || nice ffmpeg -nostdin -v error -y -i "$f" -vn -ac 1 -ar 16000 -f f32le "$cache/$b.f32"
  echo "$b $(( $(stat -f%z "$cache/$b.f32") / 64000 )) s"
done < "$list"
