# Outlining: flexible, accurate, by trackpad

Owner's asks (2026-10-23): "can we improve the flexibility and accuracy of outlining", "more trackpad control of
outlining", "to make fine corrections, need a tracer guiding as we are outlining". This is part of the tracking objective (TRACKING-EXPERIMENTS.md): the same fix serves both.

## The yardstick

Owner (2026-10-23): "the idea is that lumina does masking and healing as easy as lr mobile but for videos". Each
step is measured by taps and time to a good result as well as accuracy. Next, in order:

1. One-tap masks: Subject, Sky, People, Background, as Lightroom Mobile's Select buttons (Vision finds them already).
2. Brush to select or remove: one stroke over the thing, handed to the model as a scribble prompt
   (`init(seedScribbleBuffer:)`), then followed and, for Remove, patched.
3. Following starts by itself after the tap.
4. Remove on a moving camera (the parked healing work).

Queued measurements (from the strategy page, 2026-10-23):

- Click-started J&F on the 61 DAVIS val objects for EdgeTAM and SAM 2.1 Base+, seeded with Apple's click mask.
- Volumetric J (`score.py` `vj`) next to per-frame J, which scores an empty mask on a hidden object as 1.0.
- Taps to 90% IoU (NoC90) on DAVIS-585 and COCO-MVal: Apple's prompted segmenter against SAM 2.1 Small.
- Lightroom side by side on 200 stills (50 each of people, objects, sky, removals), by taps and time as well as accuracy.
- Flow-guided fill plus LaMa against ProPainter on DAVIS with synthetic masks. ProPainter, ObjectClear, MatAnyone and
  MiniMax-Remover are reference only (licences); EdgeTAM, SAM 2.1, LaMa and MI-GAN can ship.

## Why outlining is stuck today

A click in the Viewer picks one of Vision's ready-made shapes (`olPick`: click = only this shape, ⇧-click adds a
shape, ⌥-click takes one away). If Vision merged the dog with its owner, no click can split them. On DAVIS val, the
best Vision shape per frame reaches only J&F 0.50 (E1), and of the 15 objects Skim does worst on, 13 never get a
Vision shape of their own.

## The model behind the clicks

macOS 27's Vision has a prompted segmenter, `GenerateIterativeSegmentationRequest` (found in the macOS 27.0 SDK's
Vision swiftinterface):

- seeds: `init(seedPoint:)`, `init(seedBox:)`, `init(seedScribbleBuffer:)`
- refinement: `addIncludedPoint(_:)`, `addExcludedPoint(_:)`
- `qualityLevel` (accurate, balanced, fast), `regionOfInterest`, a compute device per stage
- result: a mask pixel buffer. Its model is downloaded on demand (`DownloadableAssetsRequest`), not bundled.

It ships with the OS, so no outside model is needed for picking and refining. SAM 2.1 and EdgeTAM are measured next
to it (experiment B below) and stay the plan for carrying a mask through the clip where Vision's tracking loses it.
Open questions: whether the download works from the sandboxed app, how it behaves offline, and how fast it is per
added point.

## Controls: click, click again, drag an edge, Esc

Owner (2026-10-23): "how to make it simpler and more intuitive with less variation in controls". Today's Viewer has
11 outline controls (O, hover, click, ⇧-click, ⌥-click, scroll for the edge, ⇧-scroll to soften, ⏎, Esc, { }, "Fix
this stretch"). They come down to:

| gesture | does |
|---|---|
| click | outlines the thing under it, and following it through the clip starts by itself |
| click again | outside the outline adds that part, inside takes it away (one click on the neighbour Vision merged in takes it out) |
| drag along the edge | the tracer for fine corrections: the line snaps to the picture's edges and replaces that stretch |
| Esc | undoes the last click or drag; a second Esc lets go of the shape |

No modifier keys and no modes. Pinch and two-finger pan still zoom and move, as everywhere else. What goes:

- ⇧-click and ⌥-click: inside or outside decides.
- ⏎: following starts on the first click and restarts after each fix.
- Scroll and ⇧-scroll for the edge: a soft edge sized to the shape, kept as a setting in Export.
- The O switch: outlines show on hover.
- { } and "Fix this stretch": the strip only marks what needs you, in red where the track is unsure. A click on a mark
  jumps there, and a click on the frame fixes it the same way. Only that stretch is followed again.

Every gesture shows its result while the finger is still down. The target is under 100 ms per click on the M4 Pro,
measured before the UI is built.

### The tracer, for fine corrections

A magnetic trace in the style of intelligent scissors (live wire). A drag that starts on the outline's edge follows
the cursor but snaps to the strongest nearby edge in the frame. The path from the last anchor to the cursor is shown live, before
it's committed:

- The cost of each pixel comes from the frame's own edges: gradient strength, and the edge direction against the path's
  direction, on the 720 proxy and only in a band around the cursor. A shortest path from the last anchor to the cursor
  (Dijkstra) runs on each move, which is fast at that size.
- Anchors drop on their own after the cursor has stayed on the same edge for a while, as Photoshop's magnetic lasso
  does, so the drag never has to stop. Letting go ends the trace, and Esc takes it back.
- The trace replaces just the stretch of the outline between where it started and where it rejoined it.
- The traced stretch is then handed to the model as a scribble along the edge, with an included point inside and an
  excluded point outside, so the mask beyond the stretch stays consistent. The edge snap runs on the result.
- Pinch zoom works mid-trace, so a hair-width edge can be traced at 400%.

The edge snap (`LookMasks.guided`) stays on top of whichever mask comes back.

## Experiments before building

- **B. Prompts on merged objects.** DAVIS val frame 0 of lab-coat, gold-fish, pigs and shooting: Vision's best shape
  against one click, a click plus one excluded click on the merged neighbour, and a box. Run with SAM 2.1 small,
  EdgeTAM and `GenerateIterativeSegmentationRequest`, scored against the labels, with ms per prompt. Sheet:
  `checkpoints/06-prompts-on-merged.jpg`.
- **B2. Box from the track, mask from the prompt.** Every frame: Skim's tracked box as the seed box. This is E4's
  "Vision tracks the box, the model makes the mask", with Apple's model as the first candidate.

### B results (2026-10-23): Apple's prompted segmenter on merged objects

DAVIS 2017 val frame 0, the 16 labelled objects of lab-coat, gold-fish, pigs and shooting. Mean IoU against the label
(`Tools/masklab/prompts_merged.py`, `masklab-iterative`; sheet `checkpoints/06-prompts-on-merged.jpg`). The click is
the label's pixel nearest its centroid; the exclude click sits on the neighbour Vision merged in.

| | 1 click | click + exclude | box |
|---|---|---|---|
| Vision's best instance (vision-oracle) | 0.240 | | |
| GenerateIterativeSegmentationRequest, fast | 0.751 | 0.768 | 0.806 |
| balanced | 0.753 | 0.771 | 0.809 |
| accurate | 0.747 | 0.759 | 0.770 |

Two of the 16 are specks of 18 and 14 px (lab-coat_1 and _2) that nothing finds. Without them, balanced reaches 0.86
with one click and 0.89 with a box, against Vision's 0.27. Per object (balanced, one click): lab-coat_3/4/5
0.96/0.91/0.92, gold-fish_1–5 0.86–0.97, pigs_1–3 0.96–0.98; shooting_1 (a person holding a gun) 0.38, 0.64 with
the exclude click. Accurate is no better than balanced.

Time (M4 Pro, one process per request, so the first request includes a ~150 ms model load): the first request on a
frame ~310 ms (fast, balanced) and ~410 ms (accurate); each added include or exclude point ~20 ms (balanced) and ~40 ms
(accurate). The image encoding is kept between points, so a fix-up click is immediate. In process, warm: 155 ms
balanced for the first request. The model is a one-time download from Apple (`downloadAssets`, ~55 MB, 5.9 s here)
into macOS's own protected storage. SAM 2.1 small and EdgeTAM rows follow.

**Brush (scribble), 2026-10-23.** The same 16 objects, seeded with `init(seedScribbleBuffer:)`: a stroke along the
label's skeleton, 2 % of the long edge wide, kept inside the label (`Tools/masklab/scribble_merged.py`). Balanced:

| | 1 click | click + exclude | box | brush stroke |
|---|---|---|---|---|
| all 16 | 0.753 | 0.771 | 0.809 | **0.835** |
| 14 (without the two specks) | 0.861 | 0.881 | 0.886 | **0.924** |

The stroke wins most on thin or busy shapes: shooting_2 0.67 → 0.89, gold-fish_2 0.82 → 0.96, gold-fish_1 0.86 → 0.93.
First request ~163 ms median, the same as a click. What the buffer is, measured (the SDK documents none of it): a
one-channel `CVPixelBuffer` wrapped as `CVReadOnlyPixelBuffer(unsafeBuffer:)`; `OneComponent8` with the stroke at 255
and `OneComponent32Float` with the stroke at 1.0 give the same mask; its origin is the image's top left (a vertically
flipped stroke scores 0), unlike `NormalizedPoint`'s bottom left; a buffer at half the image's size works the same
(it is scaled to the image). Points added after a scribble seed: up to 13 (the doc comment).

## Latency and the click grammar (2026-12-04)

Owner (2026-12-04): "we seriously need to upgrade the UX and latency for outline". What changed, measured on the T7
a7m3-day1 clips (3840×2160 H.264, 23.98p) in one heavy-slot run, nice'd (`Tools/masklab/outline-bench` and
`masklab-skim`, the app's own code; evidence and shots in `~/LuminaEvidence/outline-ux/2026-12-04/`):

| | before | after |
|---|---|---|
| click → first outline drawn, p50 / p95 | 263 / 322 ms (nothing drawn until the Mac answered) | 11–15 ms pointed first (the outline hover asked for); 0.5 ms otherwise (Vision's own shape stands in) |
| click → refined outline | 263 / 322 ms | 11–15 ms pointed first; otherwise quick 142 / 195 ms, then the edge snapped +69 / 108 ms |
| a second click on the same frame | 186 / 236 ms | quick 66 / 112 ms, snapped +64 / 92 ms |
| the edge snap alone | 134 ms | 60 ms (bit-identical output) |
| follow, 1080p, clip-seconds per second (outlined by clicks / Vision's shapes) | 0.25× / 0.50× | 1.06× / 1.05× |
| follow, 4K | 0.25× / 0.48× | 1.03× / 0.95× |
| labelled clips, J (outlined by clicks / Vision's shapes) | 0.868 / 0.865 | 0.879 / 0.861 |

Native numbers are the app's own `SkimPrompt.outline` on three 4K clips × 5 frames, before and after back to back in
one run (`runs/ab`, two passes before, one after); page numbers are the headless test's performance marks. Where a cold
click went (p50, ms): Vision's request 105–118, the edge snap (`LookMasks.guided`) 130–140, the outline 4, the JPEG
there and back 18; the page's own draw under 1 ms. The outline before its edge is snapped matches the snapped one at
IoU 0.978 p50 but 0.728 at worst, so it is drawn first and always replaced; a half-size frame (0.976 p50, 0.015 at
worst) is not used. A follow frame at 4K: decode 15 at 720 px, Vision's tracker
6, the prompted outline 145, Vision's shapes near the box 52. So the outline, not the decode, held follow to 6 fps.

- **Follow outlines every few frames** (`SkimFollow.stride`, at most `maxStride` 6): the fewest frames that bring the
  outline's measured cost under the clip's frame time, the last outline carried on Vision's tracker in between, and
  outlined anyway where the tracker wavers or the box changes size by more than 15 %.
- **The edge snap reads memory in order**: the same sums in the same order (bit-identical output), 77 → 26 ms on a
  1024 × 576 frame.
- **The edge is snapped after the outline is drawn**: the page asks `quick` (the Mac answers before it snaps the edge,
  marked quick), draws it, then asks the same clicks again; the Mac snaps the mask it kept without asking Vision, and
  the snapped outline replaces the quick one in place (the same ⌘Z step).
- **Hover outlines ahead**: 70 ms after the pointer rests, one request at a time, latest wins, cached per frame (8 per
  frame, 16 frames); the subject is outlined ahead once the frame is read. A click inside a cached outline picks it
  without asking the Mac. A call a newer one overtook is dropped on the Mac (`SkimPrompt.Session.gen`).
- **One gesture per move**, superseding the table above: click adds, ⇧-click takes away, esc lets go, ⌘Z undoes one
  step (the pick and its follow together). Following starts 450 ms after a pick and restarts after each change; no
  Follow button. One sentence under the picture ("Following · 62% · 2 spots to check"), the details on a click; Save
  matte the one primary action, the rest quiet buttons. Checked headlessly: `Tests/web/skim-outline-ux-browser.mjs`.

## Layers: found without a click (2026-12-06)

Owner, 2026-12-06: outlining should depend less on drawing, with "many identified layers", and "if it identifies a
person behind the plant, keep the plant and take out the person behind".

```mermaid
flowchart LR
  A[frame on show] --> B[people: Vision's human boxes]
  A --> C[60 points, the middle first]
  B --> D[prompted segmenter, one ask each]
  C --> D
  D --> E{new? IoU under 0.8, 0.2% to 60% of the frame}
  E -->|yes| F[edge snapped, listed at once]
  F --> G[point: outlined · click or its picture: picked]
  G --> H[layers that touch the pick: stay in front]
  H --> I[Remove: hole = followed shape − kept layers]
```

- **Why.** Vision's instance finders give one shape for things that touch (the plant and the person behind it). The
  prompted segmenter gives just the one under a point, so the Mac asks it about a spread of points and about each
  person the human detector boxes (`SkimLayers`, `SkimLayerFinder`, bridge op `skimLayers`).
- **Measured** on 1280 px frames of the owner's clips (T7 `clips/sd-20261023`, M-series, macOS 27): about 70 ms a
  point; a frame's search 5.3 s for 26 to 31 layers, the first after 0.3 s (3.5 s on the first frame of a session,
  the model loading). A fence is one layer and each person behind it another; single trees; each bottle on a table.
  Grid alone missed two people standing between points; the human boxes found three of the four.
- **Latency (2026-12-06, same frames).** Where a 4.7 s search went: 74 % the 60 asks (58 ms each, on the GPU, one at
  a time: the quality level, one handler for the frame, 2 to 8 asks at once and a 512 px frame each change it by
  under 5 %), 10 % Vision's classifier, 8 % reading each answer at full size, 4 % the edge snap. 35 of the 60 answers
  were a layer already listed, but skipping points a layer covers loses 38 % of the layers (what lies on or in
  another: a bag, a bottle on a table), so every point is still asked. What changed:

  | | before | now |
  |---|---|---|
  | a frame's search, optimised (Release) | 4.6 to 5.0 s | 4.2 to 4.6 s |
  | half of a frame's layers listed | 2.0 to 3.4 s | 1.1 to 2.9 s |
  | a frame's search without the optimiser (Debug: Lumina Dev, Lumina Skim's hot builds) | 30 s, the limit, 16 of 26 layers | 9.6 s, all 26 |
  | first layer, Debug | 4.7 s | 0.4 s |
  | a click's outline after Vision's answer (edge snap, box, outline), Debug | 1.46 s | 0.02 to 0.37 s |
  | the same, Release | 11 ms | 1 ms |
  | the model's load (up to 3.3 s) | on the first pointing | when the Viewer opens |
  | the page reads new layers | every 250 ms | every 100 ms |

  - **Points no layer covers go first** (`SkimLayers.next`), and of those the one nearest the pointer (the page
    sends it with each read): the same asks in a better order.
  - **A layer is worked out inside its own box** (`SkimLayers.crop`, `part`, `placed`): an answer is compared
    small, drawn by Core Graphics (no full-size copy), and only a new layer's own part of the frame (13 % of it on
    average) is read at full size, edge snapped and outlined. The numbers are the full frame's (a test holds box,
    area and outline equal). The click's own outline (`SkimPrompt.shape`) does the same.
  - **Tried and left out:** the edge snap on every 2nd to 4th pixel (He and Sun's fast guided filter): 2× on the
    Debug build only, and up to 2.9 % of a layer's pixels fall on the other side of its edge.
  - **Since (the same day):** the edge snap is off (`SkimLayers.snaps`; "Accuracy against hand labels" below has why),
    so its share of these times is gone: a layer costs its ask and its outline.
- **Names.** Vision's classifier on a layer's cut-out says "people" at 0.71 to 0.86 for people and under 0.35 for
  everything else; its other labels (document, structure, art …) do not name layers, so only people are named and
  every layer is shown as its own small picture.
- **In front or behind** has no measure (no depth on a clip). The page lists the layers that touch the pick and are
  things of their own; things start kept, people start not (a kept shape stands still, as the camera must). Kept
  either way is harmless: a layer behind the pick shares no pixels with it.
- **Open.** A kept thing that moves needs its own follow. Leaves the person shows through stay (the plant's layer is
  a blob). The fourth person in a tight group is still missed sometimes: more seeds inside a person's box.

## Accuracy against hand labels (2026-12-06)

What the Mac's own models give, scored the same way for each: DAVIS 2017 val, the first frame of each of the 30
sequences, its 60 hand-labelled things (854 × 480), IoU and boundary F at 3 px. The click is the labelled thing's
deepest point, the box its own box. Vision's `GenerateIterativeSegmentationRequest` at `balanced` unless said; SAM 2.1
small is Apple's Core ML conversion (Apache-2.0, 90 MB). Evidence: `~/LuminaEvidence/outline-acc/`.

| prompt | IoU | F | IoU ≥ 0.75 | small · mid · large (IoU) |
|---|---|---|---|---|
| one click | 0.794 | 0.794 | 77 % | 0.51 · 0.84 · 0.95 |
| one click + the edge snap as the app ran it (radius 6) | 0.785 | 0.778 | 75 % | 0.50 · 0.83 · 0.95 |
| one click + edge snap, radius 2 | 0.795 | 0.791 | 77 % | 0.52 · 0.85 · 0.95 |
| one click, as the outline the page gets | 0.791 | 0.792 | 77 % | 0.51 · 0.84 · 0.95 |
| one click, `accurate` / `fast` | 0.776 / 0.790 | 0.762 / 0.794 | 70 / 77 % | |
| one click, then its own box + the click | 0.798 | 0.799 | 78 % | 0.51 · 0.85 · 0.96 |
| one click, asked again zoomed in on its box | 0.781 – 0.786 | 0.777 – 0.785 | 70 – 73 % | 0.47 · 0.84 · 0.95 |
| two clicks | 0.821 | 0.830 | 80 % | 0.61 · 0.86 · 0.93 |
| a drawn box | 0.826 | 0.868 | 78 % | 0.58 · 0.88 · 0.94 |
| a drawn box + a click | 0.842 | 0.872 | 82 % | 0.65 · 0.87 · 0.96 |
| SAM 2.1 small, one click (its own best of three) | 0.715 | 0.682 | 58 % | 0.47 · 0.74 · 0.94 |
| SAM 2.1 small, one click (the best of its three, chosen by hand) | 0.793 | 0.771 | 72 % | 0.56 · 0.83 · 0.94 |
| SAM 2.1 small, a drawn box / + a click | 0.797 / 0.804 | 0.806 / 0.816 | 70 / 72 % | 0.54 · 0.84 · 0.94 |

Small is under 1 % of the frame, large over 10 %. Every thing one click gets under 0.75 covers less than 5 % of it.

- **Picking stays on Vision's segmenter.** It beats SAM 2.1 small on every prompt (and answers in 66 ms against 209 ms
  to encode a frame and tens of ms a prompt), ships with macOS and needs no download of ours.
- **The edge snap is off** (`SkimLayers.snaps`). It lowered both scores, and at a small radius it changed nothing.
  Vision's own edge is the better one. It was also most of a click's time in a Debug build.
- **A box is the better prompt**: +0.03 IoU and +0.07 F over a click, +0.05 / +0.08 with a click in it, most of it on
  small things. People are already asked about by their box. Whatever names a thing for the ask line should hand over
  a box, not a point. A drag over a thing as a gesture is not built.
- **What did not help:** `accurate`, asking again zoomed in, asking again with the answer's own box, a second point
  taken from the answer. Giving the click twice (it answers in 15 ms, the frame's encoding reused) is another mask:
  0.730.
- **An ask with more than its seed is answered from the frame asked about just before.** Vision keeps the last
  frame's encoding and an ask with added points or a box and a point reuses it without checking the frame (that is
  why it takes 15 ms and not 66). On 30 things, two clicks: 0.824 on the frame asked about last, **0.295** after one
  ask about another frame of the clip. A follow asks about other frames all the time, so every second click after a
  pick was at risk. One click alone and one box alone always read their own frame. `SkimPrompt.Gate` now takes every
  ask (clicks, the layers, a follow), one at a time, and puts a seed-only ask of the right frame before an ask with
  more than its seed about another frame than the last: 0.824 again. A request kept and added to is not cured by
  that (0.337) and is no better or faster on its own frame (0.825, 16 ms against 15), so every click is a new request
  holding all the clicks so far.
- **Every layer, found without a click:** the layer that best fits each labelled thing: IoU 0.702, F 0.736; 72 % of
  things have a layer at IoU ≥ 0.5; large 0.96, mid 0.80, **small 0.18**. Asking about the holes the layers leave
  (`SkimLayers.gaps`) brought 23.4 → 29.6 layers a frame and 0.694 → 0.702. A small thing still needs a click on it (0.51).
  The whole search on three of the owner's frames (C0003 / C0021 / C0029), Release: 6.9 / 4.5 / 7.1 s for 39 / 8 / 20
  layers (before the hole asks and with the snap: 4.8 / 4.3 / 4.8 s for 30 / 7 / 13); Debug 8.0 / 5.5 / 6.4 s (before:
  10.8 / 9.4 / 7.6 s). People and what is under the pointer still come first.
- **Through the clip** (all 61 things, every frame, `score.py`): the app's follow J&F 0.609. Asking each frame from
  the mask of the frame before with Vision alone (its box; its box and its deepest point; that with a guard against
  jumps): 0.596, 0.620, 0.617, at 7 to 10 fps. No gain: what EdgeTAM has over it (0.79) is its memory of the clip,
  not its prompt. EdgeTAM on Core ML is the open step for layers that hold through a clip.

## Names: which layer a word means (2026-12-07)

The ask line says "the plant", "the trash can", "the car on the right". People are named by Vision (above); for
everything else each listed layer is cut from the frame and read by the ask line's own image match, SigLIP 2 base as
the two Core ML models already in the Lumina app's bundle (`SetsAskMatch`), against the word: `SkimLayerNames`,
`lumina.video.layerNames`. Nothing new ships for it. Lumina Skim on its own has no match models: there a named thing
still needs a place or a number.

Measured on the frames above (DAVIS 2017 val, first frames), the 23 things in them that are not people, each asked
for by one plain word (bike, swan, camel, car, cow, dog, fish, horse, box, motorbike, backpack, pig, scooter, gun,
cart, goat). Right = the layer named has IoU ≥ 0.5 with a labelled thing of that kind. Evidence:
`~/LuminaEvidence/outline-acc/name-f0.txt`, `name-f0.json` (every layer's score), `name-app-f0-c.txt` (through the app's code), `name-windows-f0.txt` (the windows, below).

| what the model is shown | right, of 23 |
|---|---|
| the layer's box as the frame has it | 4 |
| the layer's box with a wide margin (0.6 of its long edge) | 1 |
| the layer's box, everything that is not the layer grey (the cut-out) | 11 |
| the cut-out; a region over 25 % of the frame gives way to a layer inside it that matches ≥ 0.5 as well (the lab's rule) | **13** |
| the same through the app's code (`SkimLayerNames`, `SkimLayers.named`: a near-tie, ≥ 0.85 of the best, goes to the bigger layer first) | **12** |

- **A fitting layer is listed for 16 of the 23**, so the name is right for 13 of 16 where the layer exists (81 %).
  The other 7 are the small things the layer search misses (a far car, a motorbike under its rider): finding them is
  the gain, not naming them. The rule's numbers (`namedBig` 0.25, `namedInto` 0.5, `namedTie` 0.85) were chosen on these same 23 asks; treat 13 as the
  upper end until other frames are scored. The app's code got 11 twice with `namedInto` 0.6 and no tie rule (the swan's
  own layer scored 0.55 of its water's on that search, not the lab's 0.66) and 12 with the numbers above: the layer
  search differs a little run to run, and the rule has to hold over that.
- **The cut-out, not the box.** With the frame around it the model reads the scene, not the layer: 4 right.
- **A big layer is a region.** The water around the swan and the lawn around the dog match "swan" and "dog" better
  than the animal's own layer, because the animal is in their cut-out. A layer over a quarter of the frame gives way
  to the best layer inside it that still matches (11 → 13). Preferring the biggest near-best layer, or the layer
  that holds the pick, changed nothing or lost one.
- **A word for something not there** (umbrella, giraffe, laptop on every frame, 90 asks): 86 stay under the floor
  (`SkimLayers.namedFloor` 0.006) and are refused; every right answer was over it (lowest 0.011). The four that pass
  are an umbrella at 0.06 on two frames, a laptop at 0.03 in a shop and a giraffe at 0.02 on the camel. The match's
  absolute value is low and uneven for things that are there (0.011 to 0.77), so it says "none here", not "how sure".
- **Cost:** 5.9 ms a cut-out on the Neural Engine and 4 ms a word. Through the app's code, on a Mac busy with other
  runs: the first word on a frame 276 ms (median; every layer cut and read once), a word after it 16 ms. Asked once per frame and word,
  after the whole list is in.
- **People stay Vision's.** Of the 18 labelled people a layer marked person fits 12; SigLIP on the cut-outs gets 7.
  Missed: a dancer upside down (found as a layer, not marked a person), riders on motorbikes and a scooter (no layer
  of their own).
- **Windows do not find the missing things (measured, not built).** 207 sliding windows a frame read by the same
  model (1,050 ms a frame, once), the word's three best windows handed to the segmenter as boxes (465 ms a word): a
  window gave a fitting layer for 3 of the 7 things with none, but the extra layers pulled the name off a right layer
  elsewhere: 13 right → 11. The match ranks cut-outs, it does not localise.
- **Open.** A thing with no layer cannot be named: that needs a detector that takes words ("a box is the better
  prompt", above). Parts: "the wheel" is not tried.

## Through the clip: EdgeTAM in Swift on Core ML (2026-12-07)

EdgeTAM (facebookresearch/EdgeTAM, Apache-2.0) follows a picked thing through a clip with nothing but Core ML and
Swift. Measured first in the mask lab (`masklab-track --tracker edgetam-coreml`, `Tools/masklab/README.md`), then
through the app's own track (`SkimTracker` with `SkimEdgeTAM`, built by `masklab-skim`). DAVIS 2017 val, all 61
hand-labelled things, every frame, forward from the first frame, scored by `score.py` (J = `iou`, F = `bf` at 3 px).
M4 Pro, 24 GB, macOS 27.0.1, Core ML on the GPU, other sessions' tests running on the Mac throughout.
Evidence: `~/LuminaEvidence/outline-acc/edgetam-swift/` (`runs/`, `export.json`, `units/`, `owner-clips/`, `back/`).

| follow | start | J | F | J&F | things under J 0.5 | a followed frame |
|---|---|---|---|---|---|---|
| the app's track before (Vision's prompted segmenter, the box followed), 2026-12-06 | box | 0.606 | 0.611 | 0.609 | 25 | about 12 a second |
| the same on hot/dev, 2026-12-07 (it now outlines up to every 6th frame and carries the outline between, `SkimFollow.stride`) | box | 0.515 | 0.404 | 0.459 | 27 | 29 a second |
| EdgeTAM, its own PyTorch on MPS | the label's box | 0.793 | 0.783 | 0.788 | 8 | 8.8 a second |
| EdgeTAM, its own PyTorch on MPS | Vision's one-click mask | | | 0.755 | | |
| EdgeTAM, Core ML + Swift, in the lab | the label's box | 0.798 | 0.787 | 0.792 | 7 | 45.6 ms |
| EdgeTAM, Core ML + Swift, in the lab | Vision's one-click mask | 0.758 | 0.749 | 0.754 | 10 | |
| **the app's track with EdgeTAM** | **the pick's outline (Vision's prompted segmenter on the box)** | **0.775** | **0.764** | **0.770** | **9** | **42.5 ms** |
| the app's track with EdgeTAM (`MASKLAB_SKIM_START=box`) | that outline's box | 0.769 | 0.757 | 0.763 | | |

- **In the app.** `lumina.video.track` is unchanged for the
  page: same ops, same reply. With the five model files in the bundle and a GPU, a person or object starts from the
  pick's outline as a mask and every other frame's outline is EdgeTAM's, both ways from the chosen frame, a fix
  included. The sky, the background, a build without the files, a Mac without a GPU for Core ML, a start that cannot
  be made or does not read back (`Session.finds`), and every frame after a model call fails are followed as before.
  One follow at a time (`SkimEdgeTAM.Hall`); the models are loaded for a follow and let go after it.
- **A start from the outline is not worse than a start from its box** (0.770 against 0.763), so the outline it is.
  In the lab a hand-labelled box scores higher (0.792) than Vision's one-click mask (0.754) because the box is the
  truth and the mask is Vision's guess: frame 0 already has IoU 0.77.
- **It is the same tracker.** Per thing the lab's J is within 0.012 of the PyTorch run on average from a box and
  within 0.001 from a mask (the frames come from the `.mov`, the packages compute in float16, the frame is resampled
  another way).
- **What runs where.** Four Core ML packages, exported from the checkpoint by `Tools/masklab/edgetam_export_swift.py`:
  the image encoder, the mask decoder (all four candidates, each with its object pointer, and a mask prompt), the
  memory encoder (with the spatial perceiver) and the memory attention over a bank of fixed slots with a mask of the
  filled ones. In Swift (`Lumina/Sets/Video/SkimEdgeTAMBank.swift`, Foundation only): the prompt tokens, a mask
  made a start, the bank, the choice among the candidates, the mask at the frame's size. Each rewritten module was
  checked against EdgeTAM's own in PyTorch (difference ≤ 1.5e-6) before conversion.
- **Speed through the app's code.** A followed frame takes 42.5 ms (median): encoder 12.9, attention 16.6, decoder
  5.3, memory encoder 4.3, the frame scaled 1.8, the outline about 1. With the clip's decode and start-up, 15 frames
  a second over the DAVIS run; 14 to 17 on 4K clips. The GPU hands back 16-bit floats whatever the package declares;
  read through `NSNumber` a frame took 248 ms.
- **The CPU alone gives the same masks at about 3 frames a second** (one clip, J 0.962 on both). The earlier note
  that it gives empty masks was wrong: the bank's empty places were handed to the model unzeroed, and a masked place
  holding NaN still poisons the attention (NaN × 0). The bank now zeroes them (`fill`), and the start's read-back
  catches a path that goes wrong. The app still never follows on the CPU alone: too slow.
- **Memory.** Peak footprint of the lab process a clip: median 739 MB, at most 760 MB, with Vision's prompted
  segmenter loaded beside EdgeTAM (the follow before, alone: 376 MB on one clip).
- **What ships:** 38.4 MB in each app (compiled: encoder 9.6, decoder 12.5, attention 12.0, memory encoder 4.3, the
  table 40 KB), copied in at build time by `Scripts/embed_ask_models.sh` from `~/LuminaEvidence/edgetam/ship`, all
  five or none; rows in `docs/release/TRUST.md`, the licence in the notices.
- **The way back** (`MASKLAB_SKIM_BACK=1`, four things chosen mid-clip): EdgeTAM J 0.803 going back and 0.808 going
  forward; the follow before 0.692 and 0.706.
- **The owner's clips, by eye** (two 4K fixture clips, 300 frames each, sheets in `owner-clips/`): a bird held by
  both, with gaps in the follow before; a truck held through its turn by EdgeTAM and dropped at frame 171 before.
- **Which tracker followed is shown** (2026-12-08). `skimTrackPoll` answers `engine` ("vision", "edgetam",
  "edgetam, then vision") and `engineMs` (mean ms a model frame); the Viewer's Picture card says "followed by ·
  EdgeTAM · 42 ms a frame", or "Vision's tracker". Tests: `skim-track-browser` (the row from the poll),
  `SkimEdgeTAMTests` (through the bridge: `edgetam` with its ms when the models are there, `vision` without).
- **The start the app really has** (2026-12-08, from the evidence above, nothing new run). The 0.770 row started from
  the prompted segmenter on the **label's own box** (`prompts.json` holds boxes, no clicks). In the app a pick is a
  click, and on DAVIS first frames (`~/LuminaEvidence/outline-acc/prompts-f0.txt`): one click 0.794, the click then
  its own box + the click 0.798, a drawn box + a click 0.842. So "start from the pick's box + click" is worth +0.004
  on the frame for a click pick; the +0.048 needs a box drawn by hand, a gesture the app does not have. From Vision's
  one-click mask the lab's EdgeTAM follows at 0.754, which is nearer the app's real number than 0.770.
- **Sure, shaky, lost: calibrated** (2026-12-08, `SkimFollow.tamSureness`, EdgeTAM frames only; Vision's tracker
  keeps its rule). A frame EdgeTAM followed is sure only when the decoder's fit is ≥ 0.9, the area is within 2× of the
  start frame's and within 1.2× of the last frame's, and it was not just found again. Fitted by `calibrate.py` on
  DAVIS (the most frames sure with IoU when sure ≥ 0.85 and ≤ 5 % of them under 0.5), held out on VOST (objects
  that change shape: cut, peel, knead; the first 60 of 101 by name, 6,365 labelled frames):

  | | sure | IoU when sure | sure frames under IoU 0.5 | IoU when not sure |
  |---|---|---|---|---|
  | DAVIS, the rule before | 93 % | 0.818 | 10.5 % | 0.459 |
  | DAVIS, fitted (the app's own states, re-run) | 49 % | 0.879 | 4.9 % | 0.708 |
  | VOST, the rule before | 59 % | 0.475 | 41.6 % | 0.279 |
  | VOST, fitted (never seen by the fit) | 16 % | 0.679 | 17.6 % | 0.341 |

  On frames it never saw, a sure frame is wrong less than half as often, and the gap between sure and not sure grows
  0.20 → 0.34. It misses the 5 % aim on VOST, and the strip shows more amber. Looser fits (≤ 6 to 8 % bad on DAVIS)
  were worse held out (23 to 34 % bad on VOST). Evidence `~/LuminaEvidence/outline-acc/correction/calibrate-*.json`.
- **The correction click** (2026-12-08). Fix this stretch (a shaky or lost frame, the shape chosen there again)
  follows it on the Mac both ways from that frame and now goes **until it agrees with the track** (outline IoU ≥ 0.8
  at the proxy size, `SkimFollow.agrees`) **or is no longer sure of a frame** (`fixEnds`), and replaces only the
  frames before that; the poll's `span` tells the page which (`skimTrack` with `agree`). Before, it replaced the
  stretch between the strip's sure frames, and the frames around a bad stretch are often wrongly sure, so a fix took 1
  to 5 frames. Measured in the lab (`MASKLAB_SKIM_FIX=N:x,y`, `MASKLAB_SKIM_FIX_AGREE=1` runs the app's own Fix): the
  track run first, then a click on the label's deepest point at its worst non-sure frame with the label ≥ 0.5 % of the
  frame and J < 0.7 there (DAVIS 11 things, VOST 28 of the 60), J&F over the whole clip:

  | | DAVIS (11) | VOST (28, held out) |
  |---|---|---|
  | no fix | 0.664 | 0.524 |
  | the stretch between the sure frames (before) | 0.670 | 0.546 |
  | until it agrees | 0.712 | **0.474** |
  | every frame | 0.680 | 0.423 |
  | **until it agrees or is unsure (the app, re-run through its code)** | **0.700** | **0.552** |

  Until it agrees alone won on DAVIS and lost on VOST: one click on a thing that changes shape often outlines it
  poorly (J ≈ 0.4 on the clicked frame), the fix never agrees and runs through the whole clip (peel onion 0.66 →
  0.06). Stopping where the fix is unsure keeps DAVIS's gain and is no worse than before on VOST. Comparing the outlines
  on a 160 px plane or after a box test missed agreements on small or speckled shapes (DAVIS pigs: IoU 0.81, boxes
  apart), so the fix ran too far; it compares at the proxy size. The track is the same run to run (IoU 1.000 on 20
  things). Tests: `SkimFollowTests` (`agrees`, `nearest`, `fixEnds`, `tamSureness`), `skim-track-browser` (the page
  sends `agree` and merges only the Mac's `span`). Evidence `~/LuminaEvidence/outline-acc/correction/`.
- **Not built, not measured:** several things at once (one bank each; the encoder's 13 ms is shared); the Neural
  Engine (79 ms a frame, a third of the memory); a correction of more than one click; `skimFollow` (frames sent by the
  page) is untouched; a follow in the running app's window; a specked thing (`lab-coat_1`, about 1 % of the frame)
  is lost by every method.

## Order

1. B and B2, with the SAM 2.1 speed fix (1.6 fps today).
2. One PR on the page and the Mac side: click and click again, Esc, the strip's red marks, and the six controls that go.
3. Drag along the edge: the tracer, then refined by the model. The tracer is in (2026-10-23): a drag on the outline
   redraws that stretch along the picture's edges, and a drag with no outline draws a new shape by hand. A hand fix
   holds on its own frame; carrying it through the clip (as a scribble prompt) is next.
4. A screenshot sheet of each control on a DAVIS clip, then the owner tries it on a T7 clip.
