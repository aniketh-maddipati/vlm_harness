# Whole-clip masks and healing, measured (2026-12-04)

The charter is masks and healing that hold for a whole clip, measured. Evidence (masks, renders, logs) lives in
`~/LuminaEvidence/video/masks/`; nothing in this note is a frame. The Mac was at load 29–39 throughout, so every fps
below is a floor, not a clean number.

## Masks: DAVIS 2017 val (61 objects, first-frame mask as the prompt)

| tracker | J&F | J (mean IoU) | median IoU | objects lost (IoU < 0.3) | fps |
|---|---:|---:|---:|---:|---:|
| `skim`: the app's SkimTracker (lab run 2026-10-23) | 0.436 | 0.442 | — | — | 14–17 |
| `skim-prompted` (2026-10-23) | 0.605 | 0.602 | — | — | 12 |
| EdgeTAM, Python (factory run) | 0.788 | 0.793 | 0.869 | 4 | 8.8 |
| **EdgeTAM on Core ML** (`edgetam_coreml.py`, GPU) | **0.823** | **0.835** | **0.904** | 3 | 9.4 under load |
| SAM 2.1-large (23 of the objects only) | 0.925 | 0.929 | 0.950 | 0 | 1.1 |

On the 23 objects all three EdgeTAM / SAM runs share, EdgeTAM Core ML scores J 0.910 (median 0.930) against SAM 2.1-large's
0.929 (median 0.950) at 8× the speed. The three objects it loses are `lab-coat_1`, `lab-coat_2` (a small phone in a hand)
and `kite-surf_2` (a thin kite line); `india_2` goes empty for its last 29 frames. Report:
`runs/davis-val/report.txt`.

Median IoU ≥ 0.85 holds on DAVIS. Real time at 720 px does not: the image encoder runs at 1024 px, and EdgeTAM's
published ~20 fps on GPU alone is still under 24p, so propagation has to run as a background job keyed by clip content
and cached (the owner's rule: the canvas shows the frames already done and never stalls scrub or play).

### Core ML: what made it match

- The video mask decoder package was exported again (`edgetam_export_decoder.py`); the first one's IoU heads read ~1e-6.
- Inputs must be contiguous float32 arrays and outputs copied. Torch views went in as stale buffers and froze every
  frame's object score at 0.28.
- The memory encoder takes logits. For a mask from clicks (`binarize_mask_from_pts_for_mem_enc`) it takes ±20.
- The memory-attention package has a fixed bank of 7 frames and 16 pointers. Until a clip has that many, the bank is
  repeated cyclically (`--pad repeat`, the default).
- Nothing leaves the Mac: Hugging Face Hub offline, and the timm backbone is built without its ImageNet download.

## Masks: T7 clips (drift over 26–38 s, 10 labels a clip)

Labels: SAM 2.1-large from hand boxes, every ~3 s, checked by eye (`labels/`). Clips are 1280 px proxies of the owner's
own footage. The car (`cc-C0237`) is driven behind; the truck (`cc-C0338`) leaves the frame (empty labels); the kayaker
(`cc-C0375`) is small in a pan; the heron (`t7-C0054`) has thin legs.

| tracker | clip | IoU | Δ/100 frames | last 10 % | boundary F | empty frames |
|---|---|---:|---:|---:|---:|---:|
| skim | cc-C0237 car | 0.822 | −0.067 | 0.000 | 0.541 | 2 |
| skim | cc-C0338 truck | 0.908 | +0.009 | 1.000 | 0.874 | 158 |
| skim-prompted | cc-C0237 car | 0.357 | +0.111 | 0.000 | 0.188 | 541 of 721 |
| skim-prompted | cc-C0338 truck | 0.289 | +0.112 | 1.000 | 0.290 | 726 of 913 |
| EdgeTAM Core ML | all four | pending | | | | |

### Why the prompted mode lost the object, and the fix

Both prompted runs logged "the prompted segmenter found nothing" on frame 0 and then gave nothing on almost every
frame. Three other GPU / Neural Engine jobs were running at the time. Run alone afterwards, the same request outlines the
car at once, and the prompted track scores IoU 0.953 over the first 160 frames (3.7 fps), better than the plain track.
So the segmenter fails under load, and the tracker turned that failure into a lost object: `SkimTracker.shapes`
returned no shapes when `SkimPrompt.outlineSync` gave nil. The frame counted as lost; after `lostFor` frames the
feature print found the object again among Vision's shapes, and the next frame went back to the failing segmenter.

Fix (`SkimTracker.shapes`): a frame the segmenter gives nothing for takes Vision's own shapes, the plain path that held
0.82 / 0.91 under the same load, and is marked shaky so the strip shows it. Measured by making the segmenter fail on
purpose in a lab build (a scratch copy of `SkimPrompt`, not committed), car clip, frames 0–160:

| segmenter fails on | before: IoU | after: IoU | before: empty frames | after: empty frames | flicker before → after |
|---|---:|---:|---:|---:|---:|
| 50 % of frames | 0.635 | 0.954 | 78 of 161 | 0 | 1.02 → 0.03 |
| every frame | 0.000 | 0.942 | 121 of 161 | 0 | 1.00 → 0.02 |

Never silent (follow-up): `outlineSync` now returns why it failed (the model's state when it isn't ready, else the
error), the track counts those frames, and the Follow line says so: "can’t outline · <why> · 12 of 300 frames followed
without it" (`SkimFollow.promptNote`, `SkimFollowTests.testAFailedOutlineSaysWhy`, `skim-track-browser.mjs`). A
`notReady` model is not a refusal: the request still answers then (measured), so it is named only when the request fails.

Not yet measured: the kayaker and heron for skim, and EdgeTAM on all four. The run was stopped before it wrote a clip
(the land gates' pauses counted against its limit, then the video side paused). It needs one heavy slot of about an
hour: `masklab-drift2`.

## Masks as layers through the render

`masklab-render` hands a run's masks to the app's own `SkimRender` as followed outlines: the shot's cube outside, the
inside cube through the feathered matte. It renders 5 s of `cc-C0237` (the skim masks, car warmed and the rest muted) at
48 fps, with outlines at 1.8 ms a frame (`renders/skim-C0237-inside.mov`). The grade inside or outside a mask already
holds for the whole clip in the render. What is missing is a tracker good enough to feed it, which is the table above.

Found on the way: a reel of clips with no sound failed to render (−11838, the empty sound track). Fixed (`c4f2d7a0`).

## Healing

- SkimPlate (median plate) is still-camera only and refuses a moving camera (shake > 6, unseen > 2 %).
- `align_plate.py` gives each frame its own plate from neighbours warped by homography, and leaves what no frame shows
  to LaMa, flagged. On RORD-50 (real removals with real truth), 2 sequences have run, one of them among the 12 with earlier healer scores: 81 frames at 0.5–0.7 fps
  under load, with 0–6 % of the hole left to LaMa.
- DAVIS's synthetic holes are the wrong test for removal: they cover moving foreground, so a plate from other frames
  ghosts it (camel: 14.3 dB, against LaMa 17.0).
- Pending: RORD's other 11 sequences scored against lama / flow-lama / skim-plate, and the two removal demos with
  before/after recordings: the kayaker in a pan (aligned plate), and a passing car on a still camera (`t7-C0099`,
  SkimPlate).

## Next

1. The drift table above, with EdgeTAM (one heavy slot).
2. A box seed against the labels (tight and 10 % loose), for the ask bar's referent (`referent-*.json`).
3. RORD's remaining sequences, and the removal demos.
4. App side, a separate change: EdgeTAM as Skim's Follow, as a background job cached by clip content, emitting
   `SkimFollow.Sample` outlines, so the matte, the inside grade and the Remove patch take it unchanged.
