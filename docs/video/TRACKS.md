# Skim sound tracks

Owner's design, 2026-12-04: sound gets its own widget, part of the cut's primitive, which you can change on the canvas,
copy to try alternatives side by side, wide like Audacity, and scrub. It's for calibrating the beat and the sound by eye and by ear.

## The primitive

A cut holds shots and tracks. Today a cut is one lane of the Reel (`rlLanes`: Picks + the variants in `cutV`).

```
Track = { src: song | clip sound | voice   (a song is keyed by sha256 of its bytes)
          in, out          seconds of the song used
          off              reel time the song's `in` plays at (0 = the reel's start)
          gain             0…1, before the duck under speech
          pins             on the shots: s.bars = m, the shot keeps m whole bars (P pins, ⇧P unpins)
          layers           which rows are shown: wave beats bars phrases loud labels spec
          fix              the owner's corrected beats for this song, if any }
```

- Each lane owns its track. Picks owns one too (`rlTr0`); a variant owns `v.tr`. A new variant copies its lane's track.
- Saved with the session (`keepTake` → `tr`): the song's name and sha and the fields above. A song whose file is gone
  after a reload says so on its row (`♪ name · not here`) until Music… finds it again.
- One undo step per change (`k:'cut'`: the lanes, their tracks and the lane on show, before and after): choosing a
  song, removing it, the beat snap, a pin, ⌘D, and the Reel's own edits (drop, move, trim, copy, fold). A corrected
  beat is `k:'beats'` per song. Selection, zoom and scrub are not steps. ⌘Z / ⇧⌘Z work on the Reel.
- Not yet: `gain` is kept but the mix still uses the Reel's level; pins to a time (only pins to bars so far).
- The Reel's mix and Render read the lane on show's track. Nothing else changes: `reelGains`, `musicFrom = in`.

## The widget (Reel ▸ under the lanes)

Full width, tall. The lane on show's track, in reel time, on the same playhead as the lanes above it.

- **Waveform:** a min/max envelope per pixel (one row per channel when the song is stereo) from a peak pyramid built
  once at decode (256 samples a bin, then ×4 per level). Drawing picks the level nearest one bin a pixel. A 5 min song
  draws in ≤ 150 ms.
- **Ruler:** time with ticks that fit the zoom (m:ss, then s, then 0.1 s).
- **Zoom:** from the whole song down to single beats (≥ 1 s across). ⌃-wheel (pinch) zooms about the pointer, a plain
  wheel / two-finger swipe pans, ⌘= / ⌘− zoom about the playhead. Visible `−  +  Fit` buttons do the same. p95 ≤ 16 ms a frame.
- **Rows under the waveform,** each with its label on the left, which a click turns on or off (no hidden rows):
  `beats` (ticks), `bars` (numbered), `phrases` (blocks), `loudness` (short-term LUFS line), `sounds` (wind / voice /
  birds…), `spectrogram`. A row with nothing measured yet says `not measured`.
- **Scrub:** a drag on the waveform plays the audio under the pointer while you drag (Web Audio grains of 60 ms from
  the decoded buffer, on `pointerrawupdate` where the browser has it, since `pointermove` waits for the next frame).
  From pointer to sound ≤ 1 frame: the handler plus Web Audio's own buffer; the device's output latency is reported. Space plays and pauses the reel. J / L shuttle as in the Viewer (L
  plays, then 2× 4× 8×; J halves, then stops, then steps back a second). ← / → step a shot, as before. I / O set a selection on the track, and Space then loops it
  (esc clears it). A click on a bar number plays that bar.

## Read once, never waited on

The owner's rule (2026-12-04): latency first, nothing glitches, smooth at 500 clips. A song's waveform and beat are
computed once, keyed by its content, and kept across reloads; opening the widget, zooming, scrubbing and switching
lanes never wait on analysis: what is there is drawn, the rest fills in.

- **Cache:** `lumina-skim:song:<sha>` in the page's own store (localStorage, and the Mac's `skim/store.json` in the
  app): the pyramid from 1024 samples a bin up, a byte per value (≈ 45 KB for 5 min stereo), and the beat. A song read
  again draws from it at once (sha + unpack) while its samples decode for the sound and the finest zoom; its beat is
  not looked for again. Song and answer-key entries are per song, not per shoot (`Component.isSongKey`): closing or
  reopening a shoot never drops them. When the analysis pass's ops land this moves to `Component.contentKey(file)`
  and `lumina.video.cacheGet/cachePut('wave', key, json, b64)`; answer keys stay by whole-file sha.
- **First read:** decode (Web Audio, async), then the pyramid and the waveform drawn, then the beat a frame later
  (`beatsOf` on the main thread: 26–107 ms for 1–5 min, once per song ever). With `skimSound` the beat comes from
  the Mac instead.
- **Measured** (`Tests/web/skim-track-scale-browser.mjs`, 500 clips + 5 songs, headless Chromium, load ~32): see
  the latest run's report; lane switch handled p95 1.6 ms (its frame drawn 26 ms), zoom / pan p95 1.9 ms, pointer →
  sound 5.5 ms.

## Calibration

- **Two beat rows:** `SkimBeats` and `Beat This!`, one above the other, from sound-sync's `skimSound` op, so you can
  see where they disagree. With no op (the browser preview), one row: the page's own `beatsOf`.
- **Correct:** drag a tick on the beats row or on your beats row to move it; you hear the sound at the tick as it
  moves, and letting go is one undo step (your beats start as a copy of the found ones). While the song plays, B taps
  your own beat (the key's own moment, the sound's output latency taken off): four or more taps a steady time apart
  (each gap within 12 %, a skipped beat allowed) are fitted to one tempo and laid over the whole song when the taps
  stop (2 s after the last, or when it stops playing), the first tap a bar's first beat. While stopped, B is still the
  beat snap. Your beats, gold on their own row, replace the found ones in the snap, the bars and the re-flow. ⇧B (or
  Use the found beats) goes back to the found ones for this song; esc while tapping drops the taps.
- **Answer key:** the corrections per song are `{v:1, sha, name, dur, beats, downbeats, d0, by:{tap, drag}, at}`
  (seconds from the file's start, the sha SHA-256 of the file's bytes), kept by the page's own store under
  `lumina-skim:beats-truth:<sha>` (localStorage, and in the app `skimSave` → the container's `skim/store.json`), so
  a song read again has them back. Save answer key… writes `<sha>.json` through the page's download (the app's save
  panel, a browser's Downloads: no new bridge op). `python3 Scripts/beats_truth_pull.py [paths]` (Downloads by default;
  also a `luminaSkimTruth.all()` dump) files them as `~/LuminaEvidence/videoeval/beats/truth/<sha>.json`, sound-sync's
  test set; a newer `at` wins. Never in the repo.

## Replicate to test

- **⌘D** duplicates the lane on show with its track (as V does, plus the track).
- **Another song for a lane** (Music… on that lane, or a file dropped on its row) re-flows the lane: shots pinned to
  bars move onto the new song's bars, and each shot's length is cut at the bar boundary nearest its own length (the
  elastic part). Unpinned shots keep the beat snap as today. One undo step.
- Lanes stack one above another, full width, each tagged with its song. **Each lane from here** (a button, ⌥Space)
  plays every lane in turn from the playhead, for the loop (I O) or 8 s, so you can compare them by ear. The view and
  the loop are reel time and stay when the lane changes. **Fold** keeps one, as today.

## The bridge (sound-sync owns the analysis)

`lumina.video.sound({path} | {name, b64})` → `skimSound`:
`{v:1, sha, dur, rate, bpm, beats:{skim, beatthis}, downbeats:{skim, beatthis}, bars, phrases:[[a,b]], lufs:{step,
short, integrated}, labels:[{a,b,kind,p}]}`. Any field may be missing. The page draws only what is there.

## Slices

1. Wide waveform + ruler + zoom + scrub (`Tests/web/skim-track-wave-browser.mjs`).
2. Beats and bars rows from `beatsOf`.
3. Per-lane tracks, ⌘D, song swap with the re-flow.
4. Tap and drag to correct, plus the saved answer key.
5. Native layers (both beat rows, phrases, loudness, labels) once `skimSound` lands.
