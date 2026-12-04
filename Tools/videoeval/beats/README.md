# Beat and bar grid accuracy

Measures `Lumina/Sets/Video/SkimBeats.swift` (the native beat, bar and phrase grid the Reel cuts on) against songs
with a known grid, next to the page's own `beatsOf` (Skim page) and `Tools/films/beats.py` (the film branch). Measures
only; nothing here ships but the model `beatthis_coreml.py` converts (vendored at `Models/BeatThisSmall0.mlpackage`). No downloads: the songs are click tracks and the Mac's own GarageBand Apple Loops.

```bash
python3 Tools/videoeval/beats/loops.py > ~/LuminaEvidence/videoeval/beats/loops.json      # index the Apple Loops
python3 Tools/videoeval/beats/songs.py ~/LuminaEvidence/videoeval/beats/loops.json ~/LuminaEvidence/videoeval/beats/set2 --n 90 --seed 2
bash Tools/videoeval/beats/run.sh ~/LuminaEvidence/videoeval/beats/set2                   # SkimBeats -O, scored
bash Tools/videoeval/beats/run.sh ~/LuminaEvidence/videoeval/beats/set2 MODEL.mlmodelc [cpu|ane|gpu|all]   # the learned path
node Tools/videoeval/beats/page-beats.mjs MANIFEST > res-page.jsonl                       # the page's beatsOf
```

- `loops.py`: each loop's beat count and time signature (CAF `uuid` metadata) and the AAC priming to trim (`pakt`:
  2112 frames, 48 ms the decoder leaves in, which otherwise reads as a 43 ms beat error).
- `songs.py`: click tracks (straight, swung, drifting, mid-bar starts) and songs built from loops in 4- and 8-bar
  sections (styles band / nodrums / sparse), resampled 0.8–1.25×. Truth: beats, downbeats, section starts.
- `score.py`: beat F (±70 ms), "any lvl" (best F at the true, double or half grid: a grid a cut can still use), median
  beat error, tempo within 4 % (×2 / ×½ apart as octave), downbeats within one frame (41.7 ms), phrases within a frame.
  A refusal counts as a miss.

## Numbers (2026-12-04; set2 = 90 songs held out, set1 = 60 songs tuned on)

| finder (set2) | tempo ok | octave | beat F | any lvl | beat err | down ≤ 1 frame | phrase ≤ 1 frame | time / song |
|---|---|---|---|---|---|---|---|---|
| page `beatsOf` | 48 % | 27 % | 0.41 | 0.58 | 5.1 ms | — (none) | — | 8 ms |
| film `beats.py` | 27 % | — | 0.20 | 0.30 | — | 2 % | — | 0.5 s |
| **SkimBeats** | 60 % | 28 % | 0.58 | 0.74 | 9.6 ms | 41 % | 40 % | 58 ms |
| … click / band / nodrums / sparse | 60 / 63 / 53 / 67 % | | 0.83 / 0.65 / 0.42 / 0.53 | 0.94 / 0.77 / 0.65 / 0.68 | | 15 / 58 / 40 / 36 % | | |
| SkimBeats, set1 | 68 % | 18 % | 0.64 | 0.78 | 9.4 ms | 51 % | 55 % | 54 ms |

**The learned path** (`SkimBeats.learned`: Beat This! small through Core ML, `SkimBeatModel`, fp16 on the GPU; its beats
moved onto SkimBeats' onsets within 35 ms; phrases found on its bar lines; a beat grid at twice SkimBeats' tempo halved
onto the onsets). Measured through the Swift path, equal to the Python reference within 1 point on every column:

| set2 (held out) | tempo ok | octave | beat F | any lvl | beat err | down ≤ 1 frame | phrase ≤ 1 frame | time / song |
|---|---|---|---|---|---|---|---|---|
| SkimBeats alone | 60 % | 28 % | 0.58 | 0.74 | 9.6 ms | 41 % | 40 % | 58 ms |
| Beat This! small (PyTorch, CPU) | 47 % | 33 % | 0.65 | 0.79 | 16.1 ms | 61 % | — | 1.1 s |
| **learned path (Swift, Core ML)** | 53 % | 29 % | 0.65 | 0.76 | 10.3 ms | 63 % | 56 % | 0.43 s |
| … band / nodrums / sparse / click | 63 / 53 / 53 / 33 % | | 0.77 / 0.66 / 0.39 / 0.64 | | | 75 / 74 / 36 / 42 % | 65 / 61 / 30 % | |
| learned path, set1 (tuned on) | 62 % | 18 % | 0.71 | 0.77 | 9.4 ms | 68 % | 59 % | 0.41 s |

Time per song (90 s of music, 4 chunks) measured with the Mac at load 23–35 and the runner at nice 10: the model ~100 ms a
30 s chunk on the GPU or the CPU, the log-mel 37 ms, SkimBeats' own pass 75 ms. Not yet measured on a quiet M1. The
Neural Engine was dropped: its first compile of this model ran past 11 minutes on the busy Mac and was stopped. The
tempo guard (halving a grid at twice SkimBeats' tempo) moves set2 tempo 46 → 53 % and clicks' beat F 0.59 → 0.64, at
0.79 → 0.76 any-level F. fp16 = fp32 within 1 point.

One set2 song (s045) is silence (a loop that did not decode); SkimBeats refuses it, counted as a miss.

What the grid gives a cut: beats a cut can land on (within ~10 ms when the tempo level is right; a third of the time
the grid is at double or half the tempo, still on the beat); bar lines right about half the time on music with drums,
weaker without; phrase starts every 4–8 bars from the bar lines. Downbeats are the weak part: one tap on "bar 1" by
the user (or a kick drum in the music) fixes the phase, and phrases then run every 4 or 8 bars from it.
