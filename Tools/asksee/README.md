# ask-see: measures and a vision check for the ask line

Signals the ask line reasons over when its tags can't answer ("lowest grain first", "tilted ones", "cluttered",
"where she's laughing"). Measures only; the ask line's planning is `lumina-ask.js` / ask-reason's.

## The measures (page side, every build, AI off included)

`LuminaMeasure.see(img)` / `seeL(L, W, H)` / `seeMany([{id, src}])` in `design/handoff/lumina-cull/lumina-measure.js`,
on the embedded preview as stored (1616 × 1080 on the a7 III / a7R), ~45 ms a photo in Chromium (p50; max 129 ms).

| name | unit | range | what | "yes" cut |
|---|---|---|---|---|
| `tilt` | degrees, + = level lines rise to the right (turn clockwise to level) | −12 … 12, `null` = can't say | structure-tensor orientation of line-like edges at 512 px, folded to ±45°; plumb lines (weighted to the frame's middle) lead when they are ≥ 25 % of the line mass; level lines alone count only as a horizon (one peak ≥ 35 %) | tilted: \|tilt\| ≥ 2 |
| `clutter` | share | 0 … 1 | pixels on an edge at 512 px (Sobel > 48), over 0.6 | busy ≥ 0.75, clean < 0.35 |
| `grain` | grey levels rms (0 … 255) | ~0.4 … 4, `null` = nothing flat | 3 × 3 residual on the flattest 16 px blocks (5 × 5-smoothed std ≤ 2.5, mid-greys), their 25th percentile | grainy ≥ 0.85 |

Also returned: `tiltBy` (`plumb` / `level`), `tiltConf`, `edges`, `spread` (share of a 6 × 6 grid holding edges), `flat` (blocks read).

### Agreement with hand judgment (2026-12-04, mehendi-copy 236 + shanghai-copy 58)

Judged by Claude from the previews (blind to the numbers for clutter and grain; tilt from large views with guide lines),
20 photos a measure, stratified over the measure's range. Calibration = the set the cuts were tuned on; holdout = 20 fresh
photos judged after the last change.

| measure | calibration | holdout | note |
|---|---|---|---|
| tilt: tilted? | 20 / 20 | 18 / 20 | + 12 / 12 on the 12 photos it read most tilted; tilted calls right 9 of 11 over all three sets. Level-line-only reads were 0 / 5 right before the horizon rule (perspective: railings, roads, a table edge) |
| clutter: busy? | 19 / 20 | 18 / 20 | ρ 0.82 / 0.74 with a 3-level judgment; "clean?" 16 / 17 of 20; edges × spread was worse (ρ 0.69) |
| grain: grainy? | 19 / 20 | 18 / 19 | ISO ≥ 4000 alone: 19 / 20, 15 / 19. The embedded preview is the camera's noise-reduced JPEG: below ISO 3200 nothing shows |

Known limits: lines thinner than a pixel at 512 px (string lights) read up to 20 % low on tilt (the fixture holds it);
a lawn or a speckled step can pass as flat (the 25th percentile mostly absorbs it: one miss in 39).

Fixture: `node design/handoff/lumina-cull/lumina-measure.test.mjs`. In the page: `node Tests/web/ask-see.mjs`.

Re-run: `node Tools/asksee/measure.mjs <preview dirs> --exif exif.csv --out see.json` (the page's own code in headless
Chromium); `python3 Tools/asksee/sheet.py …` draws blind judging sheets. Evidence: `~/LuminaEvidence/ask-see/`
(`see-v3.json`, `judge/*.labels.json`).

## The vision check (Debug only)

`lumina.see(rels, question, each?, par?)` → `{rel: {yes, why, ms} | null}`: plumbing → bridge op `askSee` →
`SetsAskModel.see`: the 768 px preview and the question to the vision model LM Studio already has loaded on
`127.0.0.1:1234` (`qwen3-vl-4b-instruct-mlx`), JSON schema `{yes, why}`. Never loads a model. Release: no op, no
`lumina.see`. AI off: nothing asked, the page says nothing about it.

`node Tools/asksee/vision_eval.mjs <asks.src.txt> <previews> <out.json>`: P/R and latency on hand-judged asks
(`~/LuminaEvidence/ask-see/vision/asks.src.txt`: 40 content asks, 8 candidates each).

### First P/R (2026-12-04, 14:20, qwen3-vl-4b-instruct-mlx at 768 px, 2 in flight)

40 content asks (28 mehendi-copy, 12 shanghai-copy), 8 candidates each, ~half true, judged from contact sheets
before the run: **P 0.854, R 0.881** (320 photos; a timeout counts as "no"). Answered only (297): P 0.854, R 0.965.
21 of 40 asks exact. Of the 23 answered disagreements (20 yes, 3 no) about 6 read the photo literally where the label meant the subject
(pink flowers on the dress's embroidery, a real P sign under a no-entry sign, people reflected in a door's glass);
counted as wrong all the same. Weakest: shop / sign words on shanghai night frames (S01, S10, S12: any lit sign
reads as "the hotel sign"), "a boat" on dark water, gaze ("looking at the camera" R 0.5).

Latency in that run is not the model's own: the 4B was shared with another session's run and three landings were
running (load 29): p50 5.2 s a photo answered, 23 of 320 past the 8 s cap. Measured 2026-12-02 on a quiet Mac:
~1.8 s a photo with two in flight. A clean measure (768 vs 448 px, 1 / 2 / 4 in flight) waits for a quiet Mac.
Budget until then: the canvas shows the measures' guess at once; the check runs on at most 4 candidates, 2 in flight,
8 s cap per photo, and refines the view as answers land; never more than one check at a time.
