# Motion and smoothness, Skim and Stills (charter 2026-12-06, owner-approved)

One set of timings and curves for both pages; every animation interruptible; nothing tweens under the hand; throws
that keep their speed; transform and opacity only while dragging; Reduce Motion respected; gain changes ramped.

## Tokens (proposed; Stills changes wait for its owner)

| Token | Value | For |
|---|---|---|
| `--t1` | 120 ms | press, hover, small fades, exits |
| `--t2` | 180 ms | panels, folds, menus, a step change |
| `--t3` | 240 ms | big things: the Viewer, panes, layout moves |
| arrival | critically damped spring (ζ 1) sampled to `linear()`; CSS fallback `cubic-bezier(0.2,0.8,0.2,1)` | everything that arrives: an ease-out that keeps its speed when redirected |
| release | one spring, ζ 0.8, settles in 240 ms | throws and releases (a flicked lane, a dropped tile) |
| loop | unchanged (breathe, shimmer, dots) | loading only; a still dot under Reduce Motion |

One source: `lumina-motion.js` (Stills loads it already; Skim would load the same file). Today Stills' springs are
snap 120 / settle 320 / soft 450 ms; the charter's 120–250 ms range makes settle and soft 240.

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

| Draggable | owner | before: under pointer · layout/move | after | handler p95 | skipped |
|---|---|---|---|---|---|
| Viewer band, seek | polish | **0/48 (one move behind, 17.7 px)** · 3.0 | **48/48 (0.5 px)** · 2.0 (0.18 ms) | 0.2 ms | 0 |
| Viewer band, range edge | polish | canvas · 1.0 | — | 0.5 ms | 0 |
| Reel strip, seek | timeline | 48/48 · 2.1 (0.12 ms) | — | 0.4 ms | 0 |
| Reel, trim an edge | timeline | canvas · 0.0 | — | 1.0 ms | 0 |
| Song lane, scrub | sound-track | 48/48 · 1.5 (0.14 ms) | — | 0.2 ms | 0 |
| Sort grid, pinch | polish | — · 0.3 | — | 0.6 ms | 0 |
| Sort grid, drag-select | polish | — · 0.1 | — | 0.4 ms | 0 |
| Color panel, slider | grade-panel | — · 0.9 | — | 0.5 ms | 1 |

Fixed: the Viewer's head followed a seek drag only after the whole page drew again (a frame late, 3 layouts a move);
now it moves under the pointer by transform on the same frame and the page follows once a frame with the newest time.
Left: the playheads of the Reel and the song lane move by `left` (a layout each move, ~0.1 ms here): transform is the
fix, theirs to take (timeline, sound-track). WebKit numbers (60 / 120 Hz) after the heavy slot frees.

## Audio

Filed with sound-track: a bar's play starts at full level (no attack); scrub grains attack in 4 ms; the Reel's ducking
steps `media.volume` once a frame. The fix: a GainNode and `setTargetAtTime`, 10–20 ms.

## Not yet done

Interrupt test (needs the shared spring in Skim), throws on the Reel / song lane, the tokens on Edit v23 and Stills
(their owner's yes), WebKit frame times.
