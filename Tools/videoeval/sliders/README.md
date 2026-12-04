# Video sliders: per-camera bases, evenness, calibration

Are the look's sliders calibrated on video, and can they reach a real grade? Numbers only; nothing here
changes the look. The one slider is Edit v23's (`docs/video/SLIDERS.md`); this folder measures it on video
and writes `calibration.json`, the numbers the page reads.

```bash
PY=~/LuminaEvidence/venv-parity/bin/python      # numpy, scipy, PIL
$PY Tools/videoeval/sliders/run.py detect     # which base, from metadata and from codes alone (VideoPolicy.detect)
$PY Tools/videoeval/sliders/run.py bodies     # one scene on two profiles / bodies, ΔE after each base
$PY Tools/videoeval/sliders/run.py cross      # one virtual ColorChecker through every base, and the same slider move on each
$PY Tools/videoeval/sliders/run.py units      # Exposure in stops, Temperature in Kelvin
$PY Tools/videoeval/sliders/run.py even       # ΔE2000 per step across every slider on the T7 clips (~1 h)
$PY Tools/videoeval/sliders/run.py reach      # sliders fitted per shot to Uday's grade (private, T7; ~1 h)
$PY Tools/videoeval/sliders/run.py reach-pool [--workers 2] [shot …]   # the unsaved shots as separate processes, 2 at a time, background priority
$PY Tools/videoeval/sliders/run.py calibrate  # calibration.json from even + reach
$PY Tools/videoeval/sliders/run.py sheets     # contact sheets
make videoeval-test                           # the harness's maths, synthetic (Linux too)
```

Long runs go through the guard, one at a time: `python3 Scripts/test_guard.py run --name video-sliders-even --limit 5400 -- taskpolicy -b nice -n 10 $PY … even`
(the `video-` name lets `~/LuminaEvidence/feed/bin/gate-yield.sh` pause it while a land gate runs).
Evidence (JSON, logs, contact sheets, the frame cache) goes to `~/LuminaEvidence/videoeval/sliders/<date>/`, never here.
Uday's footage (`/Volumes/T7/Lumina/uday/saratoga`) is private: measured, never copied, never in the repo.

## The bases (in the app)

A clip's code values go through its camera's base into the look's working space (linear, Rec.709
primaries, white 1), then the look's stages run as on a photo. `LookMath.videoBase` (Swift),
`LookKernels.lookVideoBase` (Metal) and `Tools/parity/lookmath.py` `video_base` (numpy) are three copies;
`lumina-render ramp` + `lookmath.py --check` and `VideoBaseTests` hold them equal (Metal vs Swift ≤ 2.4e-6).

| base | curve | gamut | range |
|---|---|---|---|
| `slog3` | Sony S-Log3 (grey 420/1023) | S-Gamut3.Cine | code/1023 |
| `hlg` | ARIB STD-B67, BT.2408 grey 0.38 | BT.2020 | narrow |
| `rec709` | BT.709 OETF undone and redone (as shot at 0) | Rec.709 | narrow |
| `appleLog` | Apple Log (grey 0.4883; = Apple's AppleLogToLin LUT to 3e-5) | BT.2020 | narrow |
| `fLog`, `fLog2` | Fujifilm F-Log / F-Log2 (grey 470 / 400) | F-Gamut (= BT.2020) | code/1023 |
| `vLog` | Panasonic V-Log (grey 433) | V-Gamut | code/1023 |

Not built: DJI D-Log M (DJI publishes LUTs only, no curve), Canon C-Log2/3 (no reference on this Mac).
Fujifilm's "FLog → FLog BT.709" LUT does soft gamut mapping (a fitted matrix is no primaries matrix), so
it cannot check the curve; F-Log's stands on the data sheets' grey and black codes.

Exposure and white balance are gains on scene light inside the base. Temperature / Tint are von Kries in
Rec.709 RGB between Planckian whites (tint = Duv / 3000, + = a greener light, the picture goes magenta),
from the as-shot pair (5500 K / 0 for a clip, which records none).

**Detection** (`VideoPolicy.detect`): Sony's sidecar, an HLG / PQ transfer tag, a maker's log tag, Apple +
BT.2020 (Apple Log, unchecked: no sample), else the codes: a log clip never reaches the top of the code
range (every log fixture ≤ 826 of 1023, every display clip ≥ 882; threshold 860). A base from the codes
is a guess and says so. Sony MP4s and re-exports say bt709 whatever was shot, so that tag alone is never
trusted over codes that look like log.

## Measures

- `detect`: every fixture clip, with its metadata and with codes alone.
- `bodies`: same-scene pairs (DPReview's GH6 gallery: Standard / V-Log / CinelikeD2), ΔE2000 on 8×8 means.
- `cross`: a virtual ColorChecker recorded through each profile's published forward curve, read back
  through its base; `stills` = the same scene as a RAW through the camera profile. Measures the bases'
  rendering, not sensors.
- `units`: Exposure (display stops per slider stop; scene light ×2 per stop), Temperature (C* of a K-lit
  grey after Temperature = K).
- `even`: per slider, ΔE2000 between neighbouring values on 56 frames from 13 clips (S-Log3, HLG,
  Rec.709); max/min step ratio, dead zones (< 0.1 × median), jumps (> 3 × median), today's linear track
  and the calibrated one (built on even frames, scored on odd ones).
- `reach`: per shot of Uday's Saratoga edit, slider values fitted to his grade (no LUT), scored on frames
  the fit never saw; compared with the earlier LUT fits (shared 17³ 8.74, + per-shot touch 5.95).
- `calibrate`: `calibration.json` (format in its `about`).

## Results, 2026-12-04 (evidence `~/LuminaEvidence/videoeval/sliders/2026-12-04/`)

- Bases: Metal ≡ Swift ≤ 2.4e-6, numpy ≡ Swift; the six scene-referred bases agree on a virtual chart to median
  ΔE 0.11–0.13; Rec.709 (as shot) sits 7.5 from them; Temperature = K leaves a K-lit grey at C* ≤ 0.6 (photos: 4.6 at 3000 K).
- Detection: log vs display from codes alone 17/17 clips; right base with metadata 15/17 (GH6 re-encodes carry no maker).
- Across bodies: GH6 Standard ~ V-Log ΔE 5.99 (one body, two looks); Standard ~ CinelikeD2 2.85.
- Evenness (max/min ΔE per track distance, today → calibrated, held-out frames): Blacks 16.6 → 1.7, Dehaze 11.2 → 3.2
  (4 jumps → 0), Vibrance 4.0 → 2.5, Exposure 3.2 → 1.1, Temperature 3.2 → 1.8; every slider ≤ 3.2, no dead zones, no jumps.
- Reach (Uday, 8 shots, median of per-shot medians): base 14.9, one shared look 8.05 (17³ LUT 8.74), shared + Exposure /
  Temperature / Tint per shot 6.94 (LUT + 12 numbers 5.95), every slider per shot 4.23, + colour grading 4.11: no slider
  missing. Shot 1 is a title over a fade; shot 3's fit sticks flat (the optimiser, not the sliders).
