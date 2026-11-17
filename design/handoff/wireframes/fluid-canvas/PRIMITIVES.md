# Fluid canvas: what the Stills page is made of

Read from `lumina-cull/Lumina Sets v12.dc.html` (**S**), `Lumina Edit v23.dc.html` (**E**), `GRAMMAR.md`, `docs/editing/UX.md`.
Line numbers are for those files at `10357a58`.

```mermaid
flowchart LR
  A[state: cuts, tsz, td, ord, open, pass, large] --> B[layout: rows, cells, y]
  B --> C[elements keyed by photo id and row key]
  C --> D[flipTake: where is everything now]
  D --> E[state changes, page re-lays]
  E --> F[flipPlay: slide each from where it was, 120 ms]
  F --> G[inverse key puts the state back, same slide]
```

## Elements

| Element | Keeps its identity by | Placed by (state) | Where |
|---|---|---|---|
| Photo tile | `data-tile` = photo id | `layout()` cell: row, line, column | S:211, S:818 |
| Stack (cover + badge) | group id `gid`; cover is a tile | `open` (folded / open), frames under the cover | S:211 `data-open`, S:220 badge, S:874 |
| Row | `data-key` = `'k'` + first photo id | `cuts` (splits/merges), `td` (time breaks) | S:197, key made at S:2030 |
| Row header | its row | time, progress, reason | S:199–204 |
| Finished row (folds to a 22 px line) | same row key | `done[key]` | S:192, S:1362 |
| Tile line (one wrap of a row) | none: rebuilt each layout | `tsz`, window width | S:209, S:842 |
| Time axis | one per page | scroll + `td` | S:171, S:854 `syncAx` |
| Picks tray | `data-tray` = photo id (a second element per pick) | `marks`, `trayHide` | S:245–250, S:1152 |
| Large view + frame strip + its axis | `data-id` = photo id | `large`, `cur`, `open` | S:420, S:445, S:456 |
| Footer line, key bar | one each | `say()`, view | S:689, S:688 |
| Steps (Open Pick Edit Save) | one | `view` | S:33 |
| Edit: canvas, filmstrip, contact sheet, rail + panel rows, facts | photo id in the strip | Edit's own state | E:40, E:164, E:150, E:223, E:253, E:179 |

## Moves the page already makes (each has its inverse)

| Move | Keys | State | Motion today |
|---|---|---|---|
| Tile size, up to one per row | `−` `+`, pinch | `tsz` | CSS width/height + row height, S:1178 |
| Time breaks (coarser / finer rows) | `⌥−` `⌥=` `⌥0` | `td` | rows rebuilt, anchored on the cursor, S:743 |
| Split / merge a row | `B` `⇧B`, drag header | `cuts` | rebuild, S:1169–1175 |
| Stack open / fold | `↓` `↑`, drag edge | `open` | frames fan out / fold as copies, S:781–786 |
| Large view | `Space`, `=` at one per row | `large` | S:1219, closes with esc |
| Row order (time, sharpest, least clipped) | `S` | `ord[key]` | **flipTake / flipPlay**, S:1358 |
| Row done / reopen | `D` `⇧D` | `done` | flip + fade, S:1362–1367 |
| Keepers side by side (trim to target) | `⇧T` | `pass:2, trim` | flip + fade, S:1369 |
| Passes (kept only / all) | `⇧P` | `pass`, `passN` | S:1155–1158 |
| Contact sheet (Edit) | `Space` with a selection | Edit | E:150 |

## What this means for a fluid canvas

**The canvas is an added layer; the design above does not change.** Home is today's page, and at home the layer does nothing.

- **The grid is already slots.** `layout()` gives every cell a row, a line, a column, and a size (S:818). The layer reads those as each element's home slot and, for a phrase, gives it another: position, size, depth, opacity. The element stays where the page put it and is carried by a transform. No element is restyled or re-parented.
- **The keyed-move engine exists.** `flipTake` / `flipPlay` (S:1376–1388) already slide every on-screen tile (`t:<id>`) and row (`r:<id>`) by transform, 120 ms. The layer is the same idea held instead of played once: the transform stays until esc.
- **Row headers:** a row the page has (time rows) keeps its header, which slides. Rows it does not have (lens, camera, retakes, the rest line) get an added header that fades in and out.
- **No single layout value today.** The arrangement is spread over `cuts`, `td`, `tsz`, `ord`, `done`, `open`, `pass`, `trim`, `large`. The layer adds one value on top (`canvas-model.js`) and leaves those alone.
- **Out of scope has no home yet** except `pass:2` (hidden) and a finished row's 22 px line. The layer reuses the line idea: the rest shrinks to a thin strip, nothing is removed.
- **Folded stack frames are not in the document** (only the cover, S:211). To fan "retakes together" out of a cover the page must draw them, as it does when a stack opens (S:874).
