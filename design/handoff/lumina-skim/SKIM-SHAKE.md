# Skim: camera shake, measured (roadmap P7.1, 2026-12-02)

The Mac reads each clip itself (`SkimShakeReader`, Skim's `lumina.video.shake`, the bridge op `skimShake`) and the maths is
`Lumina/Sets/Video/SkimShake.swift` (Foundation only, `LuminaLogicTests/SkimShakeTests.swift`). The page asks after the
shoot's first pass, one clip at a time, the clip on show first (`shakePump`); the answer lands in the clip's facts and its
saved cover. `Tools/skimlab/run-shake.sh` measures a folder of clips to a TSV and one JSON per clip under
`~/LuminaEvidence/skimlab/shake/<run>/`; the numbers below are the run `20261202-141623`.

## The measure, in one sentence each

- **Shift.** Every frame is lined up with the one before it (Vision's translational registration) on a 320 px proxy
  (AVAssetReader, BGRA, the first 10 minutes at most); the shift is in shares of the frame width. The registration is
  whole proxy pixels, so one step is 0.31 % of the width.
- **Pan.** The camera's own movement is the shift averaged over the half second around the frame; per second the pan is
  that average's speed, in % of the width a second. A shift over 20 % of the width between two frames is a jump (a cut,
  a whip, a failed registration), left out of both.
- **Shake.** What is left after the pan is taken out, RMS per second, in % of the frame width a frame.
- **The clip's number** is the median of its *calm* seconds: pan under 150 % of the width a second (one and a half
  frames a second) and at most half its frames jumps. The worst calm second is kept beside it. A clip with no calm
  second (a whip from end to end) has no number, only its pan.
- **Shaky** from 1.0 % (three proxy pixels a frame). The facts line says the number every time; the chip and the ask
  line's "shaky" rest on the flag. The tooltip (`SHAKE_TIP`) carries this definition.
- Along the way, four frames a second get the page's own sharpness (`lap / 0.05`, capped at 1) and mean brightness, kept
  per second for the parts of a clip that are blurred or dark (GROUPING.md 4 and 5).

## Why these lines

- Measured on clips cut from one still photo (ffmpeg crop with a known path): a still clip reads 0 shake and 0 pan, a
  steady 60 px/s pan 0.13 (the one-pixel rounding), ±8 px of jitter on a pan 0.54, ±20 px of jitter 1.33, a still clip
  that starts panning at 3 s reads 0 shake and the pan from the right second.
- The first line tried, 0.30 %, flagged 30 of the 50 a7 III clips: nothing told apart. The whip pans (300 to 460 % a
  second) read as shake of 10 % and more, so a clip's median was often a whip's; hence the calm-second rule.
- At 1.0 % on the calm median: 10 of 50 a7 III clips flagged (walks and one-handed shots), six between 0.6 and 1.0
  (C0004 0.66, C0005 0.81, C0012 0.97, C0013 0.72, C0015 0.94, C0031 0.61), five with no number (C0002, C0006, C0008,
  C0010, C0011: whips end to end, 177 to 460 % a second), the six a7S III clips (tripod) at 0. A line through every clip
  would say nothing; this one says which clips were walked.
- Speed: 30,060 frames in 558 s on this Mac, 54 frames a second at `.utility` (the a7 III clips 70 to 80 a second, the
  600 Mb/s All-I 4K 60p ones 30). A 12 s clip answers in about 4 s after the first pass.

## The 56 T7 clips (a7m3-day1 C0001 to C0050; the six a7S III clips by their number)

| clip | s | fps | calm s | shake | worst | pan %/s | shaky |
|---|---|---|---|---|---|---|---|
| C0001 | 3.5 | 23.98 | 4 / 4 | 0.14 | 0.96 | 6 |  |
| C0002 | 12.0 | 23.98 | 0 / 13 | — | — | 388 |  |
| C0003 | 4.0 | 23.98 | 4 / 5 | 0.36 | 1.19 | 17 |  |
| C0004 | 3.5 | 23.98 | 1 / 4 | 0.66 | 0.66 | 211 |  |
| C0005 | 10.0 | 23.98 | 10 / 11 | 0.81 | 1.26 | 16 |  |
| C0006 | 5.0 | 23.98 | 0 / 6 | — | — | 177 |  |
| C0007 | 20.5 | 23.98 | 2 / 21 | 4.29 | 5.98 | 433 | shaky |
| C0008 | 17.5 | 23.98 | 0 / 18 | — | — | 460 |  |
| C0009 | 6.0 | 23.98 | 2 / 7 | 2.25 | 2.71 | 217 | shaky |
| C0010 | 4.0 | 23.98 | 0 / 5 | — | — | 397 |  |
| C0011 | 6.0 | 23.98 | 0 / 7 | — | — | 435 |  |
| C0012 | 7.5 | 23.98 | 8 / 8 | 0.97 | 1.94 | 18 |  |
| C0013 | 15.0 | 23.98 | 15 / 16 | 0.72 | 1.85 | 27 |  |
| C0014 | 4.5 | 23.98 | 5 / 5 | 1.48 | 2.51 | 35 | shaky |
| C0015 | 6.0 | 23.98 | 6 / 7 | 0.94 | 1.30 | 19 |  |
| C0016 | 18.5 | 23.98 | 19 / 19 | 0.46 | 2.57 | 36 |  |
| C0017 | 11.0 | 23.98 | 11 / 12 | 0.26 | 0.54 | 8 |  |
| C0018 | 16.0 | 23.98 | 16 / 17 | 5.12 | 7.58 | 133 | shaky |
| C0019 | 11.5 | 23.98 | 9 / 12 | 1.35 | 2.79 | 305 | shaky |
| C0020 | 4.0 | 23.98 | 4 / 5 | 1.11 | 1.52 | 32 | shaky |
| C0021 | 11.5 | 23.98 | 12 / 12 | 0.17 | 0.23 | 6 |  |
| C0022 | 17.0 | 23.98 | 17 / 18 | 0.16 | 0.30 | 34 |  |
| C0023 | 16.5 | 23.98 | 17 / 17 | 0.10 | 0.24 | 5 |  |
| C0024 | 21.5 | 23.98 | 7 / 22 | 1.58 | 7.35 | 229 | shaky |
| C0025 | 11.5 | 23.98 | 12 / 12 | 0.10 | 0.22 | 5 |  |
| C0026 | 13.5 | 23.98 | 14 / 14 | 0.38 | 1.10 | 90 |  |
| C0027 | 9.0 | 23.98 | 8 / 10 | 0.52 | 1.48 | 241 |  |
| C0028 | 8.5 | 23.98 | 9 / 9 | 0.25 | 0.81 | 13 |  |
| C0029 | 19.0 | 23.98 | 19 / 20 | 1.14 | 5.02 | 100 | shaky |
| C0030 | 12.5 | 23.98 | 13 / 13 | 0.19 | 0.76 | 97 |  |
| C0031 | 12.0 | 23.98 | 12 / 13 | 0.61 | 1.80 | 143 |  |
| C0032 | 16.0 | 23.98 | 16 / 17 | 0.28 | 2.85 | 46 |  |
| C0033 | 16.5 | 23.98 | 17 / 17 | 0.27 | 1.56 | 75 |  |
| C0034 | 36.5 | 23.98 | 36 / 37 | 1.05 | 4.77 | 160 | shaky |
| C0035 | 3.5 | 23.98 | 4 / 4 | 0.19 | 0.31 | 11 |  |
| C0036 | 26.5 | 23.98 | 27 / 27 | 0.15 | 1.01 | 103 |  |
| C0037 | 14.0 | 23.98 | 14 / 15 | 0.21 | 1.03 | 62 |  |
| C0038 | 11.5 | 23.98 | 12 / 12 | 0.13 | 0.75 | 15 |  |
| C0039 | 5.5 | 23.98 | 6 / 6 | 0.30 | 1.15 | 32 |  |
| C0040 | 26.5 | 23.98 | 27 / 27 | 0.20 | 0.70 | 54 |  |
| C0041 | 11.5 | 23.98 | 12 / 12 | 0.34 | 1.46 | 54 |  |
| C0042 | 15.0 | 23.98 | 15 / 16 | 0.20 | 0.44 | 29 |  |
| C0043 | 15.0 | 23.98 | 15 / 16 | 0.56 | 3.61 | 72 |  |
| C0044 | 7.5 | 23.98 | 8 / 8 | 0.45 | 1.03 | 40 |  |
| C0045 | 32.5 | 23.98 | 33 / 33 | 0.28 | 1.01 | 69 |  |
| C0046 | 25.5 | 23.98 | 26 / 26 | 0.13 | 0.95 | 54 |  |
| C0047 | 6.0 | 23.98 | 2 / 7 | 5.04 | 7.08 | 174 | shaky |
| C0048 | 5.5 | 23.98 | 6 / 6 | 0.28 | 0.97 | 8 |  |
| C0049 | 21.0 | 23.98 | 21 / 22 | 0.12 | 1.27 | 81 |  |
| C0050 | 29.0 | 23.98 | 29 / 30 | 0.15 | 0.26 | 51 |  |
| C0054 | 26.5 | 23.98 | 27 / 27 | 0.00 | 0.13 | 0 |  |
| C0070 | 77.6 | 59.94 | 78 / 78 | 0.00 | 0.00 | 0 |  |
| C0079 | 64.6 | 29.97 | 65 / 65 | 0.00 | 0.00 | 0 |  |
| C0094 | 62.1 | 29.97 | 62 / 63 | 0.00 | 0.00 | 0 |  |
| C0095 | 61.6 | 29.97 | 62 / 62 | 0.00 | 0.00 | 0 |  |
| C0099 | 53.6 | 59.94 | 54 / 54 | 0.00 | 0.00 | 0 |  |
