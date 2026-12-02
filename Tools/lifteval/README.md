# lifteval: does a frame want a lift, and does the RAW take it cleanly?

Measures only. Checks `LookSignals.lift` (signals v3) and `LookSignalQuery`'s `exposure` verdict against the
owner's own edits. Photos, renders and numbers stay in `~/LuminaEvidence/signals/<date>-lift/`.

```bash
bash Tools/lifteval/build.sh                                   # the runner, built from the app's own signals sources
D=~/LuminaEvidence/signals/2026-12-02-lift                     # holds lr.json, mehendi.json, list.json ([{id, raw, ref}])
~/Library/Caches/com.lumina.dev/lifteval/measure $D/list.json $D/signals-v3.jsonl $D/img   # ~4 min for 690 ARWs on the T7
P=~/LuminaEvidence/venv-parity/bin/python
$P -I Tools/lifteval/labels.py $D        # label: how much brighter the owner's edit is than the camera JPEG, stops
$P -I Tools/lifteval/fit.py $D --json $D/fit.json    # forms tried, the shipped form's grid fit (catalog, even half)
$P -I Tools/lifteval/report.py $D        # the app's lift vs the labels, report.json, contact sheets sheet-*.jpg
```

## Labels

- **Fitted on:** the Lightroom CC catalog's own renders of the owner's edits (`~/LuminaEvidence/lr-catalog/index.json`,
  one import, 2026-07-20) against the RAW's embedded JPEG, even half; the odd half is reported unseen. Frames of the
  mehendi shoot are left out of it.
- **Held out:** the 94 mehendi exports (`~/jeevana_mehendi_2026` beside `~/Pictures/lumina-harness/mehendi-94`).
- The label is the difference in median luminance, so it holds the base render's difference too (Adobe Color
  against Sony's JPEG) and every slider that brightens (Exposure, Shadows, Whites, curves). Catalog renders can be
  stale against the final export (DSC08406: catalog −0.4, export +1.5), so the catalog labels are noisy.
- **No labels for "cleanly".** `cleanIso` (6400) is a first guess: the shadows of a frame lifted by L stops look
  like ISO × 2^L. Nothing here checks it against noise anyone judged.

## Night (2026-12-02)

On an unedited night shoot the lift flags nearly every frame, and at ISO 3200–4000 most read "noisy". `night.py`
tried switching off the darkness term where the lights sit at white. It cost half the daytime recall and agreed with
the owner's own 12 night edits no better (7 of 12; he lifts his night frames by a median of +1 stop), so the form
stayed. What still reads wrong at night is the unlabelled `cleanIso` cut.

## Setting `cleanIso` (labels asked 2026-12-02)

```bash
xcrun swiftc -O -o ~/Library/Caches/com.lumina.dev/lifteval/lifted Tools/lifteval/lifted.swift
~/Library/Caches/com.lumina.dev/lifteval/lifted $D/noise/pick.json $D/noise    # 30 lifted frames, whole + 100 % crop
open $D/noise/label.html                                                        # owner answers clean / ok / noisy, saves labels.json
python3 -I Tools/lifteval/noise_cut.py $D/noise ~/Downloads/labels.json         # the cut on ISO × 2^lift, precision / recall
```
The 30 frames are spread over liftIso 500 … 90 000 (about four per stop) from the catalog, mehendi and the Goodfellas
shoot, shown blind (no ISO, no lift). The renders are Apple's RAW decode with its default noise reduction, not
Lumina's Edit pipeline.
