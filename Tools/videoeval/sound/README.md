# Sound sync accuracy

Measures `Lumina/Sets/Video/SkimSync.swift` (the Reel's `lumina.video.sync`: how far apart a phone and a camera
started, from their sound) the way the app runs it. Measures only; nothing here ships.

```bash
bash Tools/videoeval/sound/extract.sh LIST          # clips → ~/LuminaEvidence/videoeval/sound/cache/*.f32 (ffmpeg, 16 kHz mono)
bash Tools/videoeval/sound/run.sh --seed 2 --long 12   # pairs, SkimSync, score → ~/LuminaEvidence/videoeval/sound/<date>/seed2/
```

- `pairs.py`: synthetic pairs from the cached sound. Related: two windows of one source, one heard through a
  phone-like microphone (`easy`: another camera; `phone`: room, band 100–300 Hz … 3.4–7 kHz, automatic gain, its own
  noise at 5–20 dB SNR, wind in a third; `hard`: −5–8 dB SNR, wind, clipping), its own gain and polarity, a clock
  0 / ±80 / ±300 ppm off, partial overlaps from 6 s, either side the phone. `--long N`: sources joined into 6–10 min
  days with 2–5 min of phone at ±60 ppm. Unrelated: other sources, the same source's two halves (the same place, no
  moment shared), a long stretch reversed. Both sides get their own noise above the source's floor so the camera's
  electronic self-noise is not what they share. Truth is the offset at the middle of the overlap.
- `syncrun.swift` + `adapter.swift`: `SkimSync.swift` and `SkimFFT.swift` compiled with `-O`, fed in 4096-sample
  pieces, matched within ± reach (300 s: the least the page asks).
- `score.py`: within one frame (41.7 ms, 23.976 fps) counts only sure answers; refused = not sure; wrong = sure and
  more than a frame off; unrelated: any sure answer is a false match.

Real pairs: none on this Mac or the T7 (2026-12-04: the iPhone clips are from 2020 and 2024, the Sony clips from
2026, no overlapping times). A 30 s phone + Sony recording of the same moment is the missing check.

## Numbers (2026-12-04, 27 sources: a7m3-day1, november_2026, a7siii, five iPhone clips)

| set (reach 300 s) | n | within 1 frame | refused | wrong | p50 / p95 error |
|---|---|---|---|---|---|
| SkimSync before (onset envelopes), seed 2 | 252 | 16.7 % | 83.3 % | 0 % | 1.3 / 3.7 ms |
| now, seed 1 (tuned on) | 240 | 96.7 % | 3.3 % | 0 % | 0.1 / 0.9 ms |
| now, seed 2 (held out) | 252 | 95.2 % | 4.8 % | 0 % | 0.1 / 0.6 ms |
| … easy / phone / hard / long | 60 / 120 / 60 / 12 | 100 / 93.3 / 95.0 / 91.7 % | | 0 % | |

False matches on unrelated pairs: before 0.8–1.7 %; now 0 / 132 (seed 2) and 1 / 120 (seed 1: an iPhone clip whose
two halves really do repeat a sound 55 s apart; its own self-correlation peaks there). Time: ~0.1 s a pair of short
clips, ~2 s for a 10 min clip against 5 min (Release, M-series, with other work running).

What was learnt on the way: the onset envelope alone finds trip sound (wind, water, murmur) 7–33 % of the time even
ignoring its confidence; whole-clip GCC-PHAT finds it 90 %+ but (1) the clips' abrupt starts and ends correlate with
each other (Sony clips end on 12-frame GOP lines, so length differences are multiples of 0.5005 s): taper the ends;
(2) clock drift over 100 ppm blurs the phase above ~1 kHz across a 15 s overlap (oracle de-drift: 93.8 → 98.8 %
right): hence the 2 s pieces summed over a drift search; (3) a reverb tail 17 dB over the direct sound moves the peak
15–40 ms: the model's direct-to-reverberant ratio is −6…+10 dB.

## Real pairs (phone + camera, measured in place)

`bash Tools/videoeval/sound/realrun.sh PAIRS SONY_INDEX [--reach 1800] [--truth TRUTH.json]`: `realsync` reads each
clip's sound as the app does (`SkimSignals.sound`) where it sits (read only, nothing copied) and runs `SkimSync.match`;
`realreport.py` reports sure / refused, z, time per pair, and the self-check without an answer key: the camera clock's
error (sound offset minus clock offset, UTC; the a7 III stayed on −05:00 for the SG/JP trip) should be one number per
day, so a sure pair more than 2 s from its day's median is a suspect. With `--truth` ({id: offset s} from a clap or the
owner's own sync): within one frame / wrong / refused. Heavy: under the guard as `video-realsync` on the efficiency
cores, so land gates pause it. Evidence: `~/LuminaEvidence/videoeval/sync/<date>/`.

