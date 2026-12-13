# Skim canvas: instant grids (branch video/skim-canvas)

**Since 2026-12-13 the grid is Photos' Sort: full rows, the time rail, stacks (LOCAL-CHANGES 372). The zoom levels, scene tiles and
one-minute runs described below are history.**

Goal: the scenes/clips grid as one canvas drawn from decoded thumbnails, so moving the grouping from 1 to 500
holds 60 fps with no grey tiles; zoom is grouping (contact sheet → moments → takes → one clip); a bottom dock of
selected clips by scene, elastic. Plan (task list from the chat):
1.1 Thumbnail cache, decode once — DONE (Component.ThumbCache, makeBmp, covers pinned, 128 MB LRU, luminaSkimDebug()).
1.2 Layout as maths (zoom, window, clips, groups → rects), Node-testable, < 2 ms for 500 — DONE (see Status).
1.3 Canvas drawing (DPR-aware, visible only, placeholders, no flashes), < 4 ms full redraw for 500 in Safari.
1.4 Zoom = grouping, animated ~150 ms; pinch, slider and −/= drive it.
1.5 Hit-testing: hover, click, double-click, box, hold-and-tap, keys. Viewer stays.
1.6 Swap in for Scenes and Clips; timing on 162 fixture and the 400-clip card.
2.1–2.2 Dock: selected clips by scene, elastic, click to jump, drag out to remove, totals.
Grouping logic (takes, shot type, accidental, usable stretch) is video/skim-grouping; Rec.709 is video/skim-rec709.

## Status (2026-10-08, after 1.2)
Done:
- 1.1 ThumbCache (LOCAL-CHANGES 45). The bitmaps are made and pinned but nothing draws from them yet: tiles are
  still CSS backgrounds on blob: URLs.
- Tiles are never empty (LOCAL-CHANGES 50), still in the DOM grid. `tone()` gives a still neutral tone (`Component.PH`)
  when a clip has no frame, and the tile writes the clip's name and time · length over it (`waiting`, `phSub`,
  `data-lumina="tile-wait"`). `pic(slot, clip, i)` lays a new picture over the one the slot showed before and
  `picWait` lets go of the old one once the new one is decoded. A slot is a scene tile (`this.gSlot[g.i]`) or a
  clip's frame (`c._sl[i]`). No fade, no breathing.
- 1.2 layout maths (LOCAL-CHANGES 51): static, no DOM, in the page. `layGeo` / `laySceneGeo` (columns, tile and
  picture sizes, gaps), `layClips` (sections, rows laid out, spacers, tile rects), `layScenes` (tile rects),
  `layout({lv, z, win:{vw, cw, top, h}, groups:[{i, n}], cur:{gi, k}})` as the one way in, `layHit(rects, x, y)`.
  `tileGeo`, `sceneGrid` and the Clips windowing in `renderVals` call them, so the DOM grid and the maths cannot
  drift. `node --test Tests/web/skim-layout.test.mjs` (8 tests): equal to the pre-1.2 code over random windows,
  zooms and groupings; 500 clips in 0.002–0.008 ms median, Node on this Mac (not a browser number).
Checked in headless Chromium with the 600 and 1,500 test loads (not Safari, not the app, not a real card): while
the read ran and the scene slider was moved, no scene tile was without a picture or a placeholder.

What 1.3 needs:
- A canvas per grid inside the scroller (sticky, the scroller's size × devicePixelRatio), with a spacer of
  `layout().height`; redraw on scroll, resize, bump and slider input, one requestAnimationFrame at a time.
- Draw from `this.thumbs.get(id, i, 'g')` at the rects from `layout()`. Scenes need the cover only (pinned, so always
  there once read). Clips need 8 frames a tile: `ensure` those in the window, draw the cover stretched or the
  placeholder until they land, never clear a tile before its new bitmap is ready.
- Scenes rows are a fixed height in the maths (cover + 74 px); the DOM rows grow when a scene has more than one
  line of dots. On canvas, draw the dots in one line or as the bar. `head` is the slider's height above the grid.
- The Rec.709 preview is a CSS filter on each tile today (`pvFlt`, an SVG filter for S-Log3). On canvas: either
  `ctx.filter` per tile (check Safari supports the url() filter and what it costs) or bake it into the bitmap in
  `makeBmp` and key the cache by preview on/off. Decide by measuring; this is the main unknown.
- Text (names, times, flags, marks, the selection and current outlines) either drawn on the canvas or left as a
  thin DOM layer over it placed from the same rects. Hit-testing (1.5) starts from `layHit`.
- The < 4 ms redraw budget has to be measured in Safari with the page's clock; nothing is measured yet.
- `data-clip`, `data-gi`, `data-sec` are used by scrolling and drag-select; keep them on whatever
  stays in the DOM, or move those to the rects.

## Status (2026-10-08, the one grid, opt-in)
Scenes and Clips fused into one grid behind `?canvas=1` / `#canvas` (debug mode: a toggle in the top bar). DOM
tiles, not canvas drawing, so on-demand reading keeps reading `[data-gi]` tiles. LOCAL-CHANGES 130 to 138.
- Model: capture time is the only axis; one fold value (`nCut`) for slider, pinch and − / =; levels are the grid
  (lv 0 with `state.cv`) and the Viewer (lv 2). lv 1 is not used while the switch is on.
- Code: `cvGrid` … `cvHints` just above `index()`; the plain functions (`foldTiles`, `foldSum`, `foldMark`,
  `foldSplit`, `foldStep`, `foldPinch`, `foldWord`, `layFuseGeo`, `layFuse`) above them; the template block
  `<sc-if value="{{ lvF }}">`. Hooks into the old paths are single guarded lines (`if (this.cvGrid()) …`).
- No home in the one grid (listed, not dropped silently): the Clips tile zoom (pinch grew and shrank tiles; pinch
  now folds); the short line joining two scenes shot under a minute apart (the tile's "gap of N s" says it in
  words); ⇧← ⇧→ extending a selection clip by clip (a dragged box still selects); the scene strip above Clips
  (the grid is that strip; it is still above the Viewer); "N of M decided" per scene (the four counts say it).
Before it becomes the default: try it on the real card in Safari and the app (only headless Chromium with made-up
clips so far); decide what a saved `state.cuts` should mean; give the pinch a real trackpad pass in WebKit
(gesture events, not ⌃-wheel); then canvas drawing (1.3) can replace the DOM tiles using `layFuse` rects.

## Status (2026-10-09, one grid)
The DOM grid became the one grid instead of a canvas (LOCAL-CHANGES 148, 149): clips first, scenes as headers, six
sizes on a pinch that follows the fingers, skimming on every tile, Export as a sheet over it. Drawing to a canvas
(1.3) was not needed for 150 clips at 60 fps in Chromium; not yet measured in Safari or on a 400-clip card.

## Status (2026-10-12, time axis)
The one grid is one canvas on capture time (LOCAL-CHANGES 150): runs of clips per interval beside a solid rod, a pinch
and − / = move along the intervals (`Component.TI`, 5 s to a day, default a minute) and regroup, no size or scene strip,
no scene headers. Checked in headless Chromium with the 150-clip test load (made-up clips): the rod and its marks, the
regroup on a ⌃-wheel pinch and on − / =, no page errors. Not yet tried in Safari, the app or on a real card.

## Status (2026-10-12, the dock, branch video/skim-dock on video/skim-canvas)
2.1 in a first form (LOCAL-CHANGES 170 to 172): every selected clip in one sticky row above the key bar, each a
button, double-click to open in the Viewer, ↓ / ⇧↓ ← → ↑ between the dock and the time canvas or the Viewer. Not done
from 2.1–2.2: elastic sizing, drag out to remove, totals per run. It touches the grid only through `cvGrid`, `cvG`,
`cvGeo`, `cvSecs`, `laySecNav`, `scOf` / `gOfAll` and `wantScroll = ['@cur']`.

## Status (2026-10-12, elastic tiles, branch video/skim-elastic on video/skim-condensed)
LOCAL-CHANGES 220 to 222: `zlFit` grows tiles when few clips leave the screen empty, and every double-click in has a
double-click out (Viewer and dock back to the clips; Takes back to Chapters; double tap on a phone). Not solved: runs of
one clip each still start a row each, so a sparse shoot on the one-minute interval leaves the right of the screen
empty; filling that needs runs to share a row beside the rod (a time-axis layout change), or a longer interval.

## Status (2026-10-14, runs share a row)
LOCAL-CHANGES 283 solves the sparse shoot above: runs that fit beside the run before them share its row, each with its own
mark and short rod, tiles at the size the stacked layout gave them or larger. The rod in the left gutter still marks
the first run of every row; time reads left to right, then down.

## Status (2026-12-06, views: the fluid canvas on the one grid)
LOCAL-CHANGES 343. The one grid takes temporary views from the ask line and `window.luminaCanvas.arrange`: sections under
bands (on top / an order / groups; `tvStep`, `tvSecs`) or the time grid with the clips asked for outlined. A view replaces
the time runs in `index()` (one tile per clip in the view's order, `SC` the view's sections) and the stacked layout
(`laySecs`, a 58 px band per section, no rod, no shared rows); every clip is in it once and none is hidden. The time runs
stay beside it (`runOf`, `runs`) for the ask line's "this scene" and for `tvRule`. Views stack in `state.tvs` (esc back,
⇧esc home), are not undo steps, and belong to Sort alone: Export and the Reel read the shoot in time order.
