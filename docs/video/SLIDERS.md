# Sliders: one slider for photos and video

Owner, 2026-12-04: really well calibrated sliders, polished and simple, no hidden controls, fast, as the foundation.

## The rule
There is one slider: Edit v23's (`design/handoff/lumina-cull/Lumina Edit v23.dc.html`, `data-lumina="slider"`).
Video's grade panel uses it as it is. Nothing gets a second slider, a second feel or a second set of names.

## What it already does (keep all of it)
- **The whole row is the handle.** A drag moves the value from where it is; it never jumps to the pointer.
- **Rest point.** A soft snap with one haptic tick at rest (0 or as shot). ⌥ drags without the snap and moves at a tenth of the speed.
- **Reset.** Double-click gives Auto's value for that one slider, and double-click again exactly rest, each one ⌘Z
  (owner 2026-11-13, #366); 0 (the slider under the pointer) or ⌫ (the focused one) resets; on touch, a long press does.
- **Cancel.** esc during a drag puts the value back.
- **Typed values.** Click the value to type one, shown in its unit (`+0.70 EV`, `5200 K`).
- **Trackpad and keys.** A horizontal trackpad swipe nudges by one step; the arrow keys step through the focused slider.
- **What it acts on.** A histogram band under the track shows the tones the slider changes: Blacks, Shadows, Exposure, Highlights, Whites.
- **Ticks.** A scale of ticks, and a detent line where rest is.
- **Names and order are Lightroom's.** Temperature, Tint, Exposure, Contrast, Whites, Highlights, Shadows, Blacks, Saturation, then HSL (Hue / Saturation / Luminance × 8 colours), curve (Dark / Mid / Light), vignette, detail.

## What calibration adds (from the `sliders` worker's measurements)
1. **Even track.** Equal distance on the track gives an equal visible change (ΔE2000) across the range. Each slider gets a measured position↔value curve in place of the straight line, with no dead ends and no jumps. Temperature already moves in multiplicative steps; it moves to even mired steps.
2. **Units that hold on every source.** Exposure 1.0 = one stop on ARW, S-Log3, HLG and Rec.709, because sliders run after the per-camera base in one working space. Temperature starts at the as-shot Kelvin.
3. **Ticks at real units.** Exposure: one major tick per stop. Temperature: a tick every 10 mired, labelled in K. Others: every 25.
4. **Drag gain.** One full drag across the track covers the range people use (measured from the T7 clips and Uday's grade, not the whole numeric range). The outer ends stay reachable by typing or by ⌥ plus more drag.
5. **Keys step by the measured step** (one just-noticeable step), not by a fixed 1 or 0.05. Nothing to learn.

## Calibration v2 (2026-12-06): every slider, measured through what draws it
- **Two pages, two maths, one method.** Skim draws a clip's look with its own maths (the page's LOOK block: `lkSl3`, `lkPx`,
  which the shader `LK_FS` follows); Edit draws through `LookPipeline`. So Skim's sliders are measured by running the page's
  own block on clip frames (`Tools/videoeval/sliders/skim_px.mjs`), Edit's with `lookmath` through the camera profile on
  the owner's ARW linear decodes. v1 had measured both on the app's look stages over video, which is not what Skim draws.
- **Every slider either page shows**: Skim's Temperature, Tint, Light, Curve, Mixer (8 × H/S/L); Edit's Light, Balance, Curve, Mixer (8 × H/S/L),
  Vignette and its four shape sliders, Sharpening, and the masks' Vibrance and Clarity. A mask's sliders are the same keys,
  so they take the same track (checked on the region, through each page's mask path).
- **Per base.** One curve holds across S-Log3, HLG and Rec.709 when no eighth of the track moves them more than 1.5× apart
  (relative to each one's own mean); where it doesn't, the slider carries per-base curves and Skim picks by the clip's
  detected base, as its preview draws it (S-Log3 through the table, HLG / S-Log2 through the log filter, else as shot).
- **In context.** Each slider is measured at rest and with Exposure +1, Exposure −1 and Contrast +30 (Saturation +30 when
  the context is the slider itself; the vignette's shape sliders under a −50 and a +50 vignette); the curve is fitted on
  all four together, and the table reports the worst of them.
- **Held out.** Curves are fitted on some clips and photos and scored on others: Skim on clips it never saw (the one HLG
  clip by alternate frames), Edit fitted on portraits + the sweep and scored on Death Valley.
- **Not sliders** (`calibration.json` `notSliders`): Steady is a three-way switch; neither page has an audio gain or fade
  control; Edit's crop angle is a drawn line and ←/→ at 0.1° a press, already even in degrees. Skim's grade controls
  (wheels, per-zone Luminance, Blending, Balance) belong to the colour-grading session (its maths moves to Oklab), which
  writes their entries.
- **One generator, both pages**: `python3 Scripts/slider_calibration.py` writes `static CAL` into Edit v23 and
  `static GS_CAL` into Skim v3 from `calibration.json`; `--check` fails when either differs.
  `node --test Tests/web/slider-cal.test.mjs` runs both pages' own `cal(k)` on every slider they show.
- **Adopted only where it is more even.** A slider takes its v2 curve only when, on the held-out set, its worst context
  is at least as even as today's track and it adds no dead end or jump; otherwise today's track stays (Skim: v1's curve,
  Edit: straight). Rest is pinned exactly even when it falls between measured values (Sharpening's 40).
- **Keys.** The keys keep their own units on both pages (one slider: Skim's methods are Edit's byte for byte):
  0.05 EV, 2 % of Kelvin, 2 points; ⇧ × 5, ⌥ ÷ 10, as Lightroom's. Calibration moves the track, drag and ticks, not
  the keys (`Tests/web/edit-zoom.mjs` holds ⇧. = +0.25 EV). `keyStep` (one just-noticeable step) stays in the file,
  measured, for a key mode that wants it.

### Results (2026-12-06, held out; max/min of ΔE2000 per track distance, worst of the four contexts; 1 = even)
Full table: `~/LuminaEvidence/videoeval/sliders/2026-12-06/cal2-table.md` (numbers only).

| page | sliders | median | worst | jumps | dead ends | v2 adopted / kept |
|---|---|---|---|---|---|---|
| Skim (× 3 bases) | 37 | 1.45 → 1.31 | 46.5 → 12.8 | 15 → 0 | 25 → 0 | 31 / 6 (wh, cDark, cMid, mix.red.h, mix.aqua.s, mix.aqua.l) |
| Edit (ARW) | 44 | 1.50 → 1.32 | 11.3 → 4.2 | 5 → 0 | 0 → 0 | 35 / 9 (con, vHl, hue_red, hue_blue, hue_magenta, sat_purple, sat_magenta, lum_red, lum_green) |

- Largest gains: Skim Blacks 15.5 → 1.9, Saturation red 46.5 → 12.8, green 14.1 → 8.6, Vibrance 9.3 → 5.7; Edit Exposure
  11.3 → 4.2 (its ends clip: what is left), Blacks 10.3 → 2.1, Roundness 6.9 → 1.4, Tint 3.5 → 1.6.
- **Per base** (one curve did not hold): Skim Exposure, Blacks, and Saturation for red, orange, yellow, green, blue, purple
  and magenta. The worst numbers left are HLG's: one clip, held out by alternate frames, where those hues barely
  appear, so they are noise-limited.
- **v1 measured the wrong maths** (its curves came from the app's look stages over video, not Skim's LOOK block): the
  Skim sliders whose v2 track moves a value by ≥ 3 % of the track are Exposure (0.04), Blacks (0.15) and Saturation for
  red (0.22), orange (0.04), yellow (0.04), green (0.07), blue (0.09) and purple (0.08). The rest moved < 3 %.
- **Masks**: Edit's local sliders on a subject and a sky region, straight → v2: Exposure 4.2 → 1.3–1.6 (sky 6.1 → 3.2),
  Blacks 8.1–9.1 → 1.8–1.9, Vibrance 3.6–3.9 → 2.6–2.8, Saturation 2.3 → 1.6. Layer opacity (`mAmt`) stays straight:
  1.04–1.70 depending on the layer's look.
- **Skim page vs the app's look, same values** (median / p95 ΔE2000, `cal2-copies.json`): S-Log3 0.45 / 1.17 at rest,
  0.5–1.7 per slider, 2.2 / 3.2 combined; Rec.709 0.0 at rest, 2.1–2.9 for Exposure ±1 and Shadows +50, 3.3 / 7.8
  combined; HLG 10.5 at rest (Skim's generic log filter, not an HLG decode). The two copies are not one maths yet.
- **The owner's mehendi shoot** (held out of everything: 32 of its 94 RAWs, nothing fitted; `cal2.py mehendi`,
  `cal2-mehendi.md`), Edit's 44 sliders, straight track → v2, worst context: median 1.61 → 1.32, p95 6.70 → 2.77,
  max 20.7 → 5.4 (Exposure), ≤ 1.5 on 21 → 28 sliders, dead ends and jumps 6 → 0. Worse on one: Sharpening
  1.05 → 1.16. Still above 1.5: Exposure 5.4, Vibrance 3.4, vignette 2.8, Saturation red 2.5, Shadows / Blacks /
  Curve and a few HSL 1.5–1.9.
- **Open: HLG, Skim page vs the app, ΔE 10.5 median at rest** (16.4 p95; 9.9–15.4 per slider). Cause: Skim previews
  HLG (and S-Log2) through one generic log filter (contrast 1.35, saturation 1.45, × 0.96: LK_FS mode 2), not an HLG
  decode, so the page shows a different picture from the one the app renders before any slider moves. HLG's curves
  are measured on what Skim draws today; they need measuring again once the page decodes HLG. Not fixed here.

## Video panel, the additions (all visible, nothing behind a held key)
- **Applies to:** `This shot · Range · All shots`, a three-part control above the sliders. It picks the layer the sliders write.
- **Base line:** read only, e.g. `S-Log3 → working`, with its own on/off for comparing.
- **Before / After:** a visible button beside the panel title, replacing hold-to-compare.
- **Match:** a visible `Match to…` button: click a shot, and the per-shot balance moves (as slider values, editable).
- **Candidates from a prompt land as slider positions:** 3 chips; hovering shows where each would put the sliders.
- **Masks:** a mask is a layer. Its sliders are this same list, with a header naming the mask.

## Speed (gates, as Stills)
Drag → canvas p95 ≤ 16 ms, rest render ≤ 120 ms, on video frames the same as on photos.

## Who does what
- `sliders` worker: the calibration numbers (even-track curves, gains, steps, ticks), the per-camera bases, the harness.
- Grade-panel worker (after `salvage` lands): Skim's panel uses Edit v23's slider with those numbers. The hold-E panel and G compare are replaced by the visible controls above.
- Stills gets the same calibration through the same component.
