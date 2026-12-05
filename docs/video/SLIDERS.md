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
