# Mask lab

How well do automatic masks hold an object? This measures it, with numbers only. It changes nothing
in the app. The first question: you select an object on one frame of a clip. Which tracker keeps
its mask on that object through the rest of the clip, how steady is the mask, and how fast is the
tracker on this Mac?

```bash
bash Tools/masklab/run-tracker-test.sh                # every tracker on every clip with a prompt → report (Mac)
python3 -m unittest discover -s Tools/masklab/tests   # the scoring tests, synthetic data, Linux too (or: make masklab-test)
swift test --package-path Tools/masklab/track         # masklab-track's Foundation-only half, Linux too
```

Clips, frames, masks and labels stay out of the repo, which is public. Everything a run reads or
writes, apart from the clips, lives in `~/LuminaEvidence/masklab/`:

```
~/LuminaEvidence/masklab/
  prompts.json                         what to track in each clip (below)
  labels/<clip>/<frame>.png            hand labels, sparse
  runs/<date-time>/<tracker>/<clip>/   one PNG mask per frame + timing.json
  runs/<date-time>/report.json, report.txt, log.txt
  runs/latest                          → the newest run
```

## Running

1. Copy `prompts.example.json` to `~/LuminaEvidence/masklab/prompts.json` and give each clip an entry.
2. `bash Tools/masklab/run-tracker-test.sh`. It builds `track/` (`swift build -c release`), runs
   `vision-box` and `vision-instance` on every `.mp4` / `.mov` at the top level of
   `LUMINA_VIDEO_DIR` (default `/Volumes/T7`, where the seven `yvid-a7siii-C00*.mp4` clips are) that
   has a prompt, then scores. A clip without a prompt is listed as skipped. The clips are only read.
3. Read `runs/latest/report.txt`; `report.json` has every number, per labelled frame too.

The run goes through `Scripts/test_guard.py` (name `masklab`, one hour by default,
`MASKLAB_LIMIT=<s>`), so it ends, only one runs at a time, and it is refused while
`~/LuminaEvidence/.tests-off` exists. It does not take the screen. The other settings
(`MASKLAB_TRACKERS`, `MASKLAB_PROXY`, `MASKLAB_FRAMES`, `MASKLAB_SAVE_FRAMES`, `MASKLAB_SAM2_MODEL`,
`MASKLAB_EVIDENCE`) are listed at the top of the script.

### prompts.json

One entry per clip, keyed by the clip's file name without its extension:

```json
{
  "yvid-a7siii-C001": {"start": 0, "box": [0.40, 0.25, 0.20, 0.55]},
  "yvid-a7siii-C002": {"start": 48, "point": [0.52, 0.48], "frames": 600}
}
```

- `start`: the frame the object is selected on. Frame numbers count from the clip's first frame,
  starting at 0, in presentation order (the same as ffmpeg's `n`).
- `box`: `[x, y, w, h]`, or `point`: `[x, y]`. Normalized 0…1 with the origin at the frame's top
  left, so they don't depend on the proxy size. A box measured in pixels on a frame of width W and
  height H is `[x/W, y/H, w/W, h/H]`.
- `frames` (optional): stop after this many frames.
- Keys that start with `_` are ignored.

## Labelling

A label is the true mask of the object on one frame: an 8-bit PNG, white (≥ 128) on the object,
black elsewhere, saved as `labels/<clip>/<frame>.png` (`120.png` and `000120.png` are the same
frame). Labels are sparse: label some frames, spread over the clip (every 30th frame and the last
one is a good start, plus frames where the object is hard: occluded, turning, near another object).
Only labelled frames are scored for IoU and boundary.

Draw the labels on the proxy frames, so they line up with the masks pixel for pixel:
`MASKLAB_SAVE_FRAMES=30 bash Tools/masklab/run-tracker-test.sh` also writes every 30th tracked frame
as `runs/<…>/vision-box/<clip>/frames/<frame>.png`. Paint over a copy in any editor (a white layer,
then export the layer alone on black). A label of another size still works: the run's mask is
resampled to the label's size (nearest neighbour), and the boundary tolerance is in label pixels.
A hand label is a judgement; where the object's edge is unclear (hair, motion blur), keep it tight
and use the boundary tolerance for the rest.

## What is measured (`score.py`)

Per tracker and clip:

| column | what |
|---|---|
| `lab` | labelled frames scored (inside the run's frames) |
| `IoU` | mean IoU of the run's mask with the label. A labelled frame the run wrote no mask for counts as empty. Both empty counts as 1 |
| `Δ/100f` | drift: least-squares slope of IoU over frame number, per 100 frames. Negative = the mask slides off with time |
| `last10` | mean IoU of the labelled frames in the last 10 % of the run's frames (— when none is labelled there) |
| `BF` | boundary F-score: a boundary pixel of one mask counts when the other's boundary is within `--tolerance` pixels (3). The measure DAVIS calls F (Perazzi et al. 2016), written from its definition |
| `flick` | flicker: mean changed area between consecutive masks, relative to the mask's mean area (0 = still, 2 = jumped to another place), on frames between two labelled frames at most `--still-gap` (30) apart whose labels have IoU ≥ `--still-iou` (0.95), i.e. where the object itself holds still. — when no such stretch is labelled |
| `flickAll` | the same over every consecutive pair, labels or not (real motion counts too, so compare trackers on the same clip only) |
| `fps` | frames / wall-clock seconds from `timing.json` (decode, tracker and PNG writes); `report.json` also has the tracker's own work per frame, median and p95 |
| `empty` | frames written empty: the tracker had nothing to pick (lost) |

`python3 Tools/masklab/score.py RUN [RUN…] --labels DIR [--out report.json]` scores any runs
(each a folder with one subfolder per clip, or one clip folder). Without labels it still reports
fps, `flickAll` and empty frames.

## The trackers (`track/`, `masklab-track`)

A SwiftPM command line tool (macOS 14+, no dependencies). It decodes the clip with AVAssetReader at
the proxy size (long edge `--proxy`, 720 by default, never upscaled; the decoder scales, so no 4K
frame is kept), decodes and drops the frames before `--start`, and from there writes one mask per
frame (`<out>/000123.png`, 8-bit, 255 = in) and `timing.json`:

```
tracker, clip, start_frame, frames, total_ms (wall clock from the start frame's decode to the last write),
per_frame_ms (the tracker's own work), decode_ms, lost (frames written empty), confidence (vision-box),
proxy [w, h], source [w, h], prompt, model, device {model, os, cores, memory_gb}
```

```bash
swift build -c release --package-path Tools/masklab/track
Tools/masklab/track/.build/release/masklab-track /Volumes/T7/yvid-a7siii-C001.mp4 --start 0 \
  --box 0.40,0.25,0.20,0.55 --tracker vision-box --out /tmp/C001-box
```

- **`vision-box`**: `VNTrackObjectRequest` (accurate) follows the box from frame to frame; on each
  frame `VNGenerateForegroundInstanceMaskRequest` finds the foreground instances and the one with
  the highest IoU with the tracked box is the mask (`generateScaledMaskForImage`, thresholded at
  0.5). Below an IoU of 0.05 nothing is picked and the frame is written empty. A point prompt
  starts the box from the instance under the point.
- **`vision-instance`**: no tracker. Each frame takes the foreground instance with the highest IoU
  with the last non-empty mask; the start frame takes the instance the prompt picks (the one under
  the point, or the one with the highest IoU with the box).
- **`vision-oracle`**: not a tracker. On each labelled frame it takes the foreground instance with the highest IoU
  with the hand label (`--labels <clip's labels folder>`; the runner passes `labels/<clip>`). It is the most any
  tracker that picks one of Vision's instances can score, so a low score here means Vision's masks are the limit,
  not the tracking. Frames without a label are written empty.
- **`sam2-coreml`** (experimental): only with `--model <dir>`, a folder holding Apple's Core ML
  conversion of SAM 2.1 (Hugging Face `apple/coreml-sam2.1-*`; nothing is downloaded by this tool
  or its script; put the files there yourself). Without `--model` it stops and says so. The code
  was written against this **assumed** interface, not checked against the real files:
  - three models in the folder whose names contain `ImageEncoder`, `PromptEncoder` and
    `MaskDecoder` (`.mlpackage`, compiled on load, or `.mlmodelc`);
  - image encoder: one square image input (e.g. 1024 × 1024; the frame is stretched to it), its
    outputs (e.g. `image_embedding`, `feats_s0`, `feats_s1`) passed on by name;
  - prompt encoder: `points` [1, N, 2] in the encoder's input pixels and `labels` [1, N]
    (1 = on the object, 2 / 3 = a box's corners);
  - mask decoder: each input named like an encoder or prompt-encoder output (exactly, or with or
    without a trailing `s`); outputs `low_res_masks` [1, K, h, w] (logits, > 0 is in) and
    `scores` [1, K] (the highest is kept).
  The tool checks this before the first frame and, when a name is wrong, prints the names the
  models really have. These conversions take one image and one prompt: SAM 2's video memory is not
  in them, so this is SAM per frame with the prompt carried forward as the last mask's box (grown
  by 10 % per side), not SAM 2's own video tracking.

- **`edgetam-coreml`**: EdgeTAM's video tracking (facebookresearch/EdgeTAM, Apache-2.0: SAM 2 with a small image
  encoder and a memory of the clip compressed to 512 tokens a frame) on Core ML and Swift alone, no PyTorch. Only
  with `--model <dir>`, the folder `edgetam_export_swift.py` writes from EdgeTAM's checkpoint (nothing is downloaded):
  - four packages. `edgetam_swift_image_encoder` takes the frame stretched to 1024 × 1024 (normalisation inside).
    `edgetam_swift_mask_decoder` returns all four candidate masks with their predicted IoU and an object pointer
    each (already projected, and "no object" mixed in when the object is judged absent); its dense prompt is
    "no mask" or, for a start from a mask, the mask's embedding. `edgetam_swift_memory_encoder`
    takes the features and the kept mask's 256 × 256 logits and gives the frame's 512 memory tokens.
    `edgetam_swift_memory_attention` takes the features, a bank of fixed slots (7 frames × 512 tokens, then
    16 pointers × 4 tokens) and a mask that says which slots are filled, so the first frames of a clip, when the bank
    is not full yet, are computed exactly, not padded. Every position code is a constant inside the package;
  - `edgetam_swift_tables.json`, 40 KB: the prompt encoder's tables, "no memory" and the start mask's 4 × 4 convolution.
  What Swift does (`MaskLabCore/EdgeTAMBank.swift`, Foundation only, tested on Linux): a click or a box into prompt
  tokens (a Fourier code of the point plus its label's embedding), which frames and pointers go in which slot, which
  candidate is kept (a tracked frame or one click: the best of three by predicted IoU; a box: the single mask unless
  it is unstable), and the logits to the frame's size (bilinear) cut at 0. The export checks each rewritten module
  against EdgeTAM's own in PyTorch and each package against PyTorch, and writes the differences to `export.json`.
  `MASKLAB_EDGETAM_UNITS` = `gpu` (default) | `all` | `ne` | `cpu` picks Core ML's compute units (the same masks on
  each; `cpu` about 3 frames a second); a `.mlmodelc`
  beside a package (`xcrun coremlcompiler compile`) is loaded instead of compiling the package on every run.
  `--start-mask <png>` (the runner: `MASKLAB_START_MASKS=<dir>`, `<clip>-0.png` or `<clip>.png`) starts from a mask
  of the thing, not from the box: a pick by another model, Vision's for one, handed over. The mask is brought to the
  model's sizes in Swift (`EdgeTAMMaskStart`), is itself the prompt frame's answer and memory, and the decoder is
  asked only for the object pointer.
  One object, forward from the prompt frame; a correction click on a later frame is not built.

      python edgetam_export_swift.py --out MODELS      # a Python with torch + coremltools, EDGETAM_REPO = a checkout with its checkpoint
      MASKLAB_EDGETAM_MODEL=MODELS MASKLAB_TRACKERS=edgetam-coreml MASKLAB_PROXY=1024 bash Tools/masklab/run-tracker-test.sh

The track's `preferredTransform` is not applied (the clips this was written for are landscape).
`MaskLabCore` (arguments, boxes, masks, instance picking, the timing file) is Foundation only and
tested on Linux; the AVFoundation / Vision / Core ML half builds on a Mac only (on Linux the tool
checks its arguments and says it needs macOS).

**Status:** the AVFoundation / Vision / Core ML code has not been compiled or run yet; it was
written on Linux. The first Mac run is also its first build.

## The app's own track (`skim/`, `masklab-skim`)

`MASKLAB_TRACKERS="vision-box vision-instance skim"` adds the track Skim's Viewer runs (**Follow through the clip**,
`SkimTracker`), built with `swiftc` from the app's own files (`LookMasks`, `SetsMasks`, `SkimFollow`, `SkimFollower`,
`SkimTracker`, `SkimPrompt`, `SkimEdgeTAMBank`, `SkimEdgeTAM`; `skim/Stub.swift` stands in for the reader and the
matte's file name). It takes masklab-track's
arguments and writes the same masks and `timing.json`. The start frame's shape is chosen the way the page chooses it:
Vision's shape that the box overlaps most, or the smallest one under the point, with its kind. Masks are the followed
outlines rastered at `SkimFollow.proxyEdge` (720). `timing.json` also has `sure` (frames per state), `sure_frames` (each
frame's state, from the start frame) and `refind`.

`score.py` reports each clip's share of frames the app calls sure (`sure` column), the IoU of the labelled frames in
each state (`iou_by_sure` in `report.json`, and the run's line under the table), and a line per run with J, F, J&F,
fps and the sure share. The strip can be trusted when "sure" frames score high and "shaky" and "lost" ones low.

`MASKLAB_SKIM_EDGETAM=<dir>` (the folder `edgetam_export_swift.py` writes, with the compiled `.mlmodelc` beside each
package) makes the track follow with EdgeTAM, as the app does when the models are in its bundle (`SkimEdgeTAM`: the
shape found on the start frame is the model's start, every other frame's outline is the model's own mask). Without it
the track follows as the app does without the models (Vision's tracker and shapes). `MASKLAB_SKIM_START=box` starts
EdgeTAM from the found shape's box, not its outline (a comparison only; the app never does when a shape was found).
`timing.json` then also has `engine` (`edgetam`, `vision`, or `edgetam, then vision` when a model call failed part
way), `edgetam_frames`, `edgetam_ms` (mean ms a followed frame, outline and all), `edgetam_parts_ms` (inside the
model: scale, encoder, attention, decoder, memory, pick) and `peak_footprint_mb`. The `look` cue is not logged while
EdgeTAM follows (it is a feature print a frame). `MASKLAB_SKIM_BACK=1` (either engine) writes the whole track from the
clip's first frame, so with `--start N` the way back from frame N is written and scored too.

    MASKLAB_SKIM_EDGETAM=~/LuminaEvidence/outline-acc/edgetam-swift/models MASKLAB_TRACKERS=skim-prompted \
      LUMINA_VIDEO_DIR=<clips> MASKLAB_EVIDENCE=~/LuminaEvidence/outline-acc/edgetam-swift bash Tools/masklab/run-tracker-test.sh

`--stride N` sets `SkimFollow.maxStride` (outline every Nth frame at most, the outline carried by the tracker between;
the app's default is 6, `timing.json` records `max_stride`).

## Where a click's time goes (`outline-bench/`, `masklab-outline-bench`)

Built like `masklab-skim` (the same app files plus `outline-bench/main.swift`). `click CLIP… --frames N --points K --out
F.json` times a click on Skim's Viewer in its parts: the frame decoded at 1024, the JPEG there and back, Vision's
shapes, the prompted request (cold, a new seed, an added point), the edge snap and the outline, the app's own call
(first and second click, quick and then snapped), and the IoU of the cheaper variants (no snap, `.fast`, half size)
against the snapped outline. `follow CLIP --seconds S --out F.json` splits a follow frame: decode at 720, Vision's
tracker, Vision's shapes near the box and whole, the prompted outline. Numbers for docs/masking/OUTLINING.md, "Latency".

## Sky (`sky/`, `masklab-sky`)

The app's sky mask on stills, for checking it on real photos: `bash Tools/masklab/sky/run-sky-test.sh [folder]` (default
`/Volumes/Untitled`) builds `masklab-sky` with `swiftc` from the app's own `LookMasks.swift` and `SetsMasks.swift` (a stub
stands in for the app's reader), takes `SKY_N` photos (240) spread evenly through the folder, reads each one's embedded
preview at 1024 px as the app does, and writes to `~/LuminaEvidence/skymask/<date-time>/` (`latest` points at it): an
overlay per photo (the sky the app would offer tinted blue, every other shape outlined, and a caption with the gate's
score, the sky offered and the finder's area with the gate open), contact sheets of twelve, and `report.json` with each
photo's top scene labels. Nothing is written next to the photos. Same guard as the tracker test.

## Sky on a clip (`sky/clip/`, `masklab-skyclip`)

The sky held steady through a whole clip (`Lumina/Sets/Video/SkimSky.swift`): the stills finder on every frame, then one
decision per half second (a frame has sky when 40 % of the frames within ±12 pass Vision's sky label with a sky found,
so a pan down onto water loses it and a frame whose label failed keeps it), then each frame's mask the Gaussian mean of
its neighbours' (±8 frames) moved into place by the camera's motion (Vision's translational registration between
consecutive frames) and made firm around one half. `bash Tools/skyeval/video_sky.sh slog3|709 <clip> …` builds it from
the app's own files, writes the frames in the clip's display rendition and runs it; per frame it writes `raw/` (the
finder as Skim's Follow uses it today, found again in each frame behind the gate), `open/` (gate open) and `steady/`.
`python Tools/skyeval/video_sky.py score <clip> …` scores the three against hand labels in
`~/LuminaEvidence/video/sky/labels/<clip>/` (made with `video_sky.py label` from seeds drawn by eye: clouds are sky;
distant hills in haze, water and buildings are not): IoU, boundary F (3 px), drift (IoU slope per 100 frames), leak
(share of the mask that is not sky), haze taken (share of the bright, nearly grey not-sky pixels the mask takes),
miss, and flicker along the camera's motion (share of the frame whose side changes between consecutive frames, and
that change over the sky's area). Same guard and evidence rules as the tracker test.

## EdgeTAM on Core ML (`edgetam_coreml.py`)

EdgeTAM (Apache-2.0, a SAM 2 with a spatial perceiver: 512 memory tokens a frame) with its four heavy parts on Core ML
(`/Volumes/LuminaFactory/models/edgetam-coreml`: the image encoder, memory attention, memory encoder and the video mask
decoder, which `edgetam_export_decoder.py` exports again because the first package's IoU heads were wrong) and the
rest (prompt encoder, memory bank, object pointers) in the reference PyTorch. Runs in `venv-edgetam` against
`/Volumes/LuminaFactory/ref/EdgeTAM`. The memory attention package takes a fixed bank (7 frames, 16 pointers): until a
clip has that many the bank is repeated cyclically (`--pad repeat`) or attention falls back to torch (`--pad torch`).

    taskpolicy -b nice -n 10 venv-edgetam/bin/python edgetam_coreml.py davis --davis datasets/davis2017/DAVIS --out RUN --prompt mask
    taskpolicy -b nice -n 10 venv-edgetam/bin/python edgetam_coreml.py clips --frames-root FRAMES --prompts prompts.json --out RUN [--fixes]

`clips` reads `FRAMES/<clip>/<n:06d>.jpg` and a prompts file (`{"clip": {"start": n, "box": [x, y, w, h]}}`, fractions),
propagates from the start frame forward and back, and writes `RUN/edgetam-coreml/<clip>/<n:06d>.png` + `timing.json`.
`--fixes` adds each prompt's `"fixes": [{"frame": n, "point": [x, y], "label": 1|0}]`, the one-click correction: the
click joins the clip's prompts and the whole clip is propagated again both ways.

## Healing a moving camera (`align_plate.py`)

SkimPlate's clean plate holds only for a still camera. `align_plate.py FRAMES HOLES OUT` gives each frame its own plate
from other frames warped onto it (ORB off the holes, RANSAC homography, median of the first `--take` that show each
pixel; FGVC's idea, none of its code), and leaves what no frame shows in `OUT/left/` for LaMa (IOPaint) and the flag.
`heal_score.py` scores it like the other healers (RORD-50's real removals are the truth; DAVIS's synthetic holes cover
moving foreground and are the wrong test for removal).

## Masks as layers through the render (`render/`, `masklab-render`)

`masklab-render CLIP MASKS_DIR OUT.mov [--from s] [--length s] [--inside warm|none] [--outside mute|none] [--patch p.mov]`
turns a run's masks into the followed outlines the bridge hands Skim's render and renders through the app's own
`SkimRender` (the shot's cube outside, the inside cube through the feathered matte, the Remove patch under both):

    swiftc -O -swift-version 5 -o masklab-render Lumina/Sets/Look/LookMasks.swift Lumina/Sets/Video/SkimFollow.swift \
      Lumina/Sets/Video/SkimRenderPlan.swift Lumina/Sets/Core/SkimRender.swift Tools/masklab/render/Stub.swift Tools/masklab/render/main.swift

## Rules

- Numbers only: no clip, frame, mask or label is committed. Clip names appear in the reports.
- Structure only from RapidRAW (AGPL) and other copyleft projects: ideas, cited in a comment, never
  code. Nothing here comes from one.
- A tracker that looks better here is not yet in the app; that is a separate change.
