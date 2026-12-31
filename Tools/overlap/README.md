# Overlap check

`OverlapRule` (which files on the phone, in Photos and in folders are one shot) run on the metadata of real files.

    python3 Tools/overlap/overlap_eval.py META.json [META.json …]

`META.json` is exiftool's `-j -n` output with FileName, FileSize, Model, DateTimeOriginal, SubSecTimeOriginal,
OffsetTimeOriginal, CreationDate, CreateDate, ImageWidth, ImageHeight. Metadata stays in `~/LuminaEvidence/phone-overlap`.
Nothing is read but these files; the script compiles the app's own `OverlapRule.swift`.

`bash Tools/overlap/measure.sh phone|photos` measures a real iPhone or the real Photos library with the app's own readers.

Two measures:
- **false merges**: every real file against every other. Files of different shots that land in one group.
- **found again**: each phone file against a stand-in for its copy on the Mac, changed the way that copy usually is
  (renamed, converted, time zone lost, time lost). The changes are made up; the files, times and names are real.
