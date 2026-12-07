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
- **Names.** Vision's classifier on a layer's cut-out says "people" at 0.71 to 0.86 for people and under 0.35 for
  everything else; its other labels (document, structure, art …) do not name layers, so only people are named and
  every layer is shown as its own small picture.
- **In front or behind** has no measure (no depth on a clip). The page lists the layers that touch the pick and are
  things of their own; things start kept, people start not (a kept shape stands still, as the camera must). Kept
  either way is harmless: a layer behind the pick shares no pixels with it.
- **Open.** A kept thing that moves needs its own follow. Leaves the person shows through stay (the plant's layer is
  a blob). The fourth person in a tight group is still missed sometimes: more seeds inside a person's box.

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

- **In the app (uncommitted, branch `claude/inspiring-merkle-9bc07f`).** `lumina.video.track` is unchanged for the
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
- **Not built, not measured:** a correction click on a later frame; several things at once (one bank each; the
  encoder's 13 ms is shared); the Neural Engine (79 ms a frame, a third of the memory); the sure / shaky / lost words
  from the decoder's own figures are not calibrated (sure 93 % of frames at IoU 0.81, shaky 0.42, lost 0.47);
  `skimFollow` (frames sent by the page) is untouched; a follow in the running app's window; a specked thing
  (`lab-coat_1`, about 1 % of the frame) is lost by every method.

## Order

1. B and B2, with the SAM 2.1 speed fix (1.6 fps today).
2. One PR on the page and the Mac side: click and click again, Esc, the strip's red marks, and the six controls that go.
3. Drag along the edge: the tracer, then refined by the model. The tracer is in (2026-10-23): a drag on the outline
   redraws that stretch along the picture's edges, and a drag with no outline draws a new shape by hand. A hand fix
   holds on its own frame; carrying it through the clip (as a scribble prompt) is next.
4. A screenshot sheet of each control on a DAVIS clip, then the owner tries it on a T7 clip.
