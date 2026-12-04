# Beat and bar grid accuracy

Measures `Lumina/Sets/Video/SkimBeats.swift` (the native beat, bar and phrase grid the Reel cuts on) against songs
with a known grid, next to the page's own `beatsOf` (Skim page) and `Tools/films/beats.py` (the film branch). Measures
only; nothing here ships. No downloads: the songs are click tracks and the Mac's own GarageBand Apple Loops.

```bash
python3 Tools/videoeval/beats/loops.py > ~/LuminaEvidence/videoeval/beats/loops.json      # index the Apple Loops
python3 Tools/videoeval/beats/songs.py ~/LuminaEvidence/videoeval/beats/loops.json ~/LuminaEvidence/videoeval/beats/set2 --n 90 --seed 2
bash Tools/videoeval/beats/run.sh ~/LuminaEvidence/videoeval/beats/set2                   # SkimBeats -O, scored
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

One set2 song (s045) is silence (a loop that did not decode); SkimBeats refuses it, counted as a miss.

What the grid gives a cut: beats a cut can land on (within ~10 ms when the tempo level is right; a third of the time
the grid is at double or half the tempo, still on the beat); bar lines right about half the time on music with drums,
weaker without; phrase starts every 4–8 bars from the bar lines. Downbeats are the weak part: one tap on "bar 1" by
the user (or a kick drum in the music) fixes the phase, and phrases then run every 4 or 8 bars from it.
