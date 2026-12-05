# Skim sound tracks

Owner's design, 2026-12-04: sound gets its own widget, part of the cut's primitive, which you can change on the canvas,
copy to try alternatives side by side, wide like Audacity, and scrub. It's for calibrating the beat and the sound by eye and by ear.

## The primitive

A cut holds shots and tracks. The lanes are timeline's (ruled 2026-12-04: one copy, one model): the cut statement's
lanes (`cutV`, Picks + the variants), ⌘D lane copy (`skHand` dup / ⇧⌘D remove), one undo step per change (`stmtDo`,
`k:'cut'`), and each lane's song: `lane.song`, Picks' in `cutSong.picks`, one plain object copied whole with the lane
(`songIn` keeps its fields). The track widget reads and writes that object and keeps nothing per lane of its own.

```
Track = { song   lane.song / cutSong.picks: {name, sha}   (sha256 of the file's bytes; off, gain, in, out to come)
          off    the song's offset (0 so far)
          rows   which rows are shown: beats, your beats, bars, phrases, loudness, sounds, spectrogram
          fix    the owner's corrected beats for this song, per song (not per lane) }
```

- The songs this page holds: `this.songs[name]` (timeline's lookup, `stmtSongGo` → `rlMu`) and the same objects by
  sha in `this.songBy`. A lane copied with ⌘D copies its `song`, so its track, rows and answer key follow with no
  hook of the widget's.
- Choosing a song (Music…, or a file dropped on a lane) or removing it is one step: `stmtDo` for a variant, its own
  `k:'picks'` step for Picks (an ask that changes Picks' song is still one step: timeline's `tlKeep` writes it inside
  its own). A corrected beat is `k:'beats'` per song. Selection, zoom and scrub are not steps.
- **Pins (P / ⇧P):** the shot under the playhead keeps the whole bars it covers on its lane's song (`shot.bars`,
  carried by `cutShots` / `cutOut` / `cutIn` like timeline's `lead` / `tail`, one `stmtDo` step); `cutFlow` lays a
  lane: a pinned shot starts on a bar and plays its bars (fewer when its clip hasn't the frames), the shot before it
  stretches or is cut to that bar. Another song under the lane re-flows the pins onto its own bars. Without a pin it
  is timeline's `reelSnap`. In the statement later as engine's `pin:s3@bar5x2`.
- **Each lane from here (⌥Space):** every lane plays in turn from the playhead (or the I O loop's start) for the loop
  or 8 s, then it stops. Timeline's compare puts two lanes side by side; this is for hearing them one after another.
- The Reel's mix and Render read the lane on show's song (`rlMu`).

## The widget (Reel ▸ under the lanes)

Full width, tall. The lane on show's track, in reel time, on the same playhead as the lanes above it.

- **Waveform:** a min/max envelope per pixel (one row per channel when the song is stereo) from a peak pyramid built
  once at decode (256 samples a bin, then ×4 per level). Drawing picks the level nearest one bin a pixel. A 5 min song
  draws in ≤ 150 ms.
- **Ruler:** time with ticks that fit the zoom (m:ss, then s, then 0.1 s).
- **Zoom:** from the whole song down to single beats (≥ 1 s across). ⌃-wheel (pinch) zooms about the pointer, a plain
  wheel / two-finger swipe pans. = / − / 0 zoom (about the playhead) whatever the pointer is on, the band or the song, else
  the one last clicked; that one has a faint outline while both show (one gesture per move: no ⌘= / ⌘−). Visible `−  +  Fit` buttons do the same. p95 ≤ 16 ms a frame.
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

Timeline's: ⌘D copies the lane on show with its song; another song for a lane (Music… on it, or a file dropped on its
row) is that lane's `song`; the lanes stack, each tagged with its song; compare and fold. P pins a shot to bars and
the next song re-flows it; ⌥Space plays each lane in turn from here. The widget shows the lane on
show's song and follows ↑ ↓; the view and the I O loop are reel time and stay when the lane changes.

## The bridge (sound-sync owns the analysis)

`lumina.video.sound({path} | {name, b64})` → `skimSound` (sound-sync, 5c103a9c):
`{v:1, key, sha, dur, rate, bpm, learned, beats:{skim, beatthis, grid}, downbeats:{…}, bars, phrases:[[a,b]],
lufs:{step:0.1, window:3, short, integrated}, labels:null}`, or `{v:1, error}`. Times are seconds from the file's start.

The page (slice 5, `trSound`): a chosen song is sent once as `{name, b64}`, after its waveform is drawn. An answer
whose sha is not the song's is not taken. What is kept (`trSndKeep`, numbers only) goes into the song's cache entry,
so a song read again sends nothing. Shown beats: grid, else Beat This!, else the Mac's own, else the page's. Your beats
(the answer key) win over all of them. Snapping, pins and bars use the same beats, and bars come from the shown row's
downbeats. Rows:
- phrases: the ranges, numbered.
- loudness: short-term from −40 to 0 LUFS, −70 drawn as silence, the integrated value as a gold line and in the
  row's name.
- beats: the row's name says which source.
A tick dragged on the beats row copies the shown beats into your beats. Without the op (the web preview) the page's
own beats stay. Test: `Tests/web/skim-track-sound-browser.mjs`, with the op stood in.

## Slices

1. Wide waveform + ruler + zoom + scrub (`Tests/web/skim-track-wave-browser.mjs`).
2. Beats and bars rows from `beatsOf`.
3. Per-lane songs (now timeline's lane.song), the widget following the lane on show.
4. Tap and drag to correct, plus the saved answer key.
5. Native layers (both beat rows, phrases, loudness, labels) once `skimSound` lands.
