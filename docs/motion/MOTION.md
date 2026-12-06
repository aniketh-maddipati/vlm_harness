# Motion and smoothness, Skim and Stills (charter 2026-12-06, owner-approved)

One set of timings and curves for both pages; every animation interruptible; nothing tweens under the hand; throws
that keep their speed; transform and opacity only while dragging; Reduce Motion respected; gain changes ramped.

## Tokens (agreed 2026-12-06; one source: `lumina-motion.js`, loaded by Stills and Skim)

| Token | Value | For |
|---|---|---|
| `--t1` | 120 ms | press, hover, small fades, exits |
| `--t2` | 180 ms | panels, folds, menus, a step change |
| `--t3` | 240 ms | big things: the Viewer, panes, layout moves |
| ease | `cubic-bezier(0.2,0.8,0.2,1)` (CSS) | what arrives and is never redirected: a fade, a fold, a menu |
| `arrive` | spring, ζ 1 (no overshoot), 180 ms | what slides to a place and can be sent elsewhere mid-way: thumbs, knobs. Keeps its speed |
| `snap` / `settle` / `soft` | springs, ζ 0.8: 120 / 240 / 240 ms (were 120 / 320 / 450) | throws and releases, stacks fanning and folding, tiles and rows (FLIP), panes |
| `glide` | friction 4 /s, the arrive spring past an end | a throw: a flicked lane keeps its speed, slows, stretches a little at an end |
| loop | unchanged (breathe, shimmer, dots) | loading only; one 1 ms frame under Reduce Motion |

`lumina-motion.js` is one file in two places (`design/handoff/lumina-cull/`, `design/handoff/lumina-skim/`), both held
equal to the bundle's copy by `SetsPageBytesTests` (and `Scripts/page_bytes.py`), as `support.js` is.

## Interruptible (`node Tests/web/skim-interrupt.mjs`): a move redirected a third of the way in

Animations slowed 20× (CDP `Animation.setPlaybackRate`), one sample per 0.8 ms of animation time. Speed change at the
redirect as a share of the move's own peak speed; gate ≤ 35 %, and no step larger than twice the clean run's.

| Case | before (CSS transition, M2) | after (arrive spring, M3) |
|---|---|---|
| steps thumb sent back (⌘2 → ⌘4, then ⌘1) | **134 %** (5322 px/s), step 4.5 px | 16 % (494 px/s), step 1.3 px |
| steps thumb sent further (⌘1 → ⌘3, then ⌘4) | **63 %** (2515 px/s) | 4 % (130 px/s) |
| Export switch flipped twice | **94 %** (299 px/s) | 12 % (29 px/s) |

A CSS transition redirected keeps its place but starts its ease again: the speed jumps. The spring starts from the
place and speed it had (`LuminaMotion.move`). Two fixes in the shared file made that hold: its `linear()` curves are
sampled closer together at the start (40 points on a 1.6 power; a reversal on `arrive` turns in ~3 ms, which 32 even
points lost), and a new move starts on the current frame's clock, so no frame holds still between the old and the new.
Evidence: `~/LuminaEvidence/motion/interrupt-{before,after}.json`.

## Inventory (`node Tests/web/motion-inventory.mjs`, full list in INVENTORY.md)

| Page | rows | on tokens | raw (live) | js | loop | dead* |
|---|---|---|---|---|---|---|
| Skim v3 | 131 | 49 | **0** (was 37) | **0** (was 3) | 15 | 49 |
| Sets v12 (Stills) | 190 | 156 | 8 | 2 | 2 | 0 |
| Edit v23 | 67 | 0 | 58 | 0 | 3 | 0 |
| lumina-canvas.js | 10 | 8 | 0 | 2 | 0 | 0 |

Skim (slice M2): every live duration is a token. The 400–450 ms springs on folds, the menu, chevrons, the switch knob
and presses are `--t2` / `--t1` on the one ease; the strip's 450 ms lift spring is gone (it was already `--t2` above it);
`press`, `cutIn` (its wave now ends within `--t1`, was up to 600 ms), `rise`, `lmFoldIn` and the grid's Web Animations
(off: `Component.MOTION` is false) read the tokens. `LUMINA_MOTION_CHECKED="Lumina Skim v3.dc.html" node
Tests/web/motion-inventory.mjs --check` holds it there.

**Reduce Motion** (`node Tests/web/skim-reduced-motion.mjs`): the same walk (clips, every step, the Viewer, a mark, the ask
card, Export's folds) with it off and on. Off: 19 animations end, every one 120 / 180 ms, no delay; one loading loop.
On: 6 start, each 1 ms, once, no delay; no transition runs.

\* Skim switches every transition off (`*{transition:none!important}`) unless it is marked `!important`: 51 inline
transitions never run. They stay listed so nobody thinks they do.

## Draggables, Skim (`node Tests/web/skim-drag-frames.mjs`): Chromium, this Mac, 60 Hz, 48 moves each

Before: 2026-12-06 morning (`~/LuminaEvidence/motion/drag-chromium-before.json`); after: hot/dev 380e0c18
(`…/drag-chromium-after.json`). Layout per move is a count and a time: what is left is a readout's text changing
(a timecode), not the moved thing.

| Draggable | owner | before: under pointer · layout/move | after: under pointer · layout/move (ms) | frame p95 | skipped |
|---|---|---|---|---|---|
| Viewer band, seek | polish | **0/48 (a frame late, 17.7 px)** · 3.0 | 48/48 (0.5 px) · 2.0 (0.17) | 16.7 | 0 |
| Viewer band, range edge | polish | canvas · 1.0 | canvas · 1.0 (0.07) | 16.7 | 0 |
| Reel strip, seek | timeline | 48/48 · 2.1 | 48/48 (0.3 px) · 1.1 (0.10) | 16.8 | 0 |
| Reel, trim an edge | timeline | canvas · 0.0 | canvas · 0.0 | 16.7 | 0 |
| Reel, pan past an end (new) | timeline | hard stop | rubber, back on glide · 0.0 | 16.7 | 0 |
| Song lane, scrub | sound-track | 48/48 · 1.5 | 48/48 (0.5 px) · 1.0 (0.11) | 16.7 | 0 |
| Sort grid, pinch | polish | — · 0.3 | — · 0.3 (0.03) | 16.7 | 0 |
| Sort grid, drag-select | polish | — · 0.1 | — · 0.1 | 16.7 | 0 |
| Color panel, slider | grade-panel | — · 0.9 | — · 0.9 (0.18) | 16.8 | **1** |

Fixed: the Viewer's head by transform on the same frame (polish, 627f6bd3); the Reel's head (timeline, bf81e4e6) and the
song lane's (sound-track, 380e0c18) by transform, the lane's box read once per drag. Edit v23 (Stills): no tween under
the hand on the straighten axis, the canvas zoom and the curve's line (a42c1f30).

**Throws** (charter item 4): a trackpad flick already keeps its speed (macOS sends the momentum as wheel events); the
ends were hard stops. Both lanes now stretch past an end (`LuminaMotion.rubber`, at most ~40 px) and come back on
`glide` with the speed they had, by transform; Reduce Motion: back in one step. Reel: timeline 51b4c056
(`skim-pan-rubber-browser`); song lane: sound-track f23eacf0 (`skim-song-rubber-browser`); same constants
(`Component.RLOV`), the same numbers (pulls 14.2 → 32.6 px, back in 9 frames).

## Audio

A bar's play started at full level, scrub grains attacked in 4 ms, the Reel's ducking and the clip's own level stepped
`media.volume` once a frame. Now (sound-track, c3196503 and 380e0c18): a 12 ms attack, 10 ms grain attacks, the music
and the clip each through a GainNode, levels moved by `setTargetAtTime` (τ 15 ms).

## Not yet done

WebKit frame times at 60 / 120 Hz (the probe, when the heavy slot frees); the Color panel slider's one skipped frame
(grade-panel's, to look at with WebKit's numbers).

## Stills, slice 2 (the Stills coordinator's yes, 2026-12-06)

Every duration left on Sets v12 and Edit v23 is on the springs (`--m-snap` 120, `--m-arrive` 180, `--m-settle` 240):

| What | before | after |
|---|---|---|
| Edit v23: 41 rows of `120ms ease-out` (fades, borders, backgrounds, `born`) | 120 ms ease-out | 120 ms snap spring |
| Edit v23: 80 / 90 / 100 / 140 / 150 ms rows (9) | 80–150 ms | 120 ms snap |
| Edit v23: 160 / 180 ms rows (8) | 160–180 ms ease-out | 180 ms arrive |
| Edit v23: a 220 ms move | 220 ms | 240 ms settle |
| Edit v23, under the hand (charter item 3): the straighten axis, the canvas zoom scale (×2), the curve's line while its point is dragged | 80 / 90 / 120 ms tween behind the hand | none: drawn where the hand is |
| Sets v12: the result card's actions and save strip | 420 / 520 ms spring | 180 ms arrive |
| Sets v12: askRise (the people card) | 200 ms | 180 ms arrive |
| Sets v12: a people slot's ring | 120 ms ease-out | 120 ms snap |
| Kept: the landing's 650 ms pause (wordmark + Enter, not a move); the load bar's `width 400ms linear` (follows the read) | | |
