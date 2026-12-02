# Port plan: the fluid canvas as a layer on the real Stills page

Page = `design/handoff/lumina-cull/Lumina Sets v12.dc.html` (S). The existing design is not altered: at home the
layer sets nothing, so the page renders byte for byte as now. Each step is one PR, edited in the handoff folder,
copied with `Scripts/sets_sync_ui.sh`, `python3 Scripts/page_bytes.py` all equal. No native code.

**Landed (minimum, 2026-11-17):** `window.luminaCanvas` in the page: `apply(ops, label, {replace})` for the ask line's `view` and `group`
ops, `back / forward / home / state / items`. It uses the page's own rows (`cvRows` re-rows the same stacks; `layout()` leaves
out-of-scope photos out) and `flipTake / flipPlay` at 260 ms. esc steps back, ⇧esc home. `node Tests/web/canvas-ops.mjs`.
Still wireframe-only: order, size, side by side, large + strip, ranked order with a cut line, the rest line, crumbs.

**What already does keyed moves:** `flipTake` / `flipPlay` (S:1376–1388: row order, row done, trim), stack
`takeFold` / `fold` / `unfurl` (S:781–786). Both find elements by `data-tile` and `data-lumina="row"`; so will the layer.

1. **Model file.** `canvas-model.js` → `lumina-canvas.js` beside `lumina-core-v4.js` and `lumina-ask.js`, with its
   Node test in CI's design handoff job. Not loaded yet. Checks: its test, `page_bytes.py` list, `trust_check.py`.
2. **The layer, inert.** `state.canvas = {steps, at}` (not persisted, not on ⌘Z). `canvasShow()` runs after render:
   at `at === 0` it clears what it set and returns. Checks: fixtures, `plumbing-harness.mjs`, `parity.mjs` (0 px).
3. **Slots from the page's own grid.** Home slot of each tile and row header = its `layout()` cell (S:818), read as
   offsets. For a phrase: `solve` + `slots`, then `transform: translate() scale()`, `z-index`, `opacity` on the
   existing `[data-tile]` and row-header nodes, 280 ms ease-out. Out-of-scope tiles shrink to a rest line under the
   last row. Added nodes: headers for rows the page lacks, in one overlay. Check: new `Tests/web/canvas-moves.mjs`
   (this folder's check, ported: nothing jumps on apply, every tile back on its pixel after esc, home = no inline styles).
4. **Ask line in.** `lumina-ask.js` `plan()` ops `view` / `group` → `applyOps`; its undo ops → one step back.
5. **Keys and crumbs.** esc pops a canvas step only when no sheet, large view, stack or mode is open; ⇧esc = home;
   crumbs in the footer line. Checks: `stills-reversible.mjs` gains apply → esc → same `luminaState()`;
   `GRAMMAR.md` and `lumina-v4-data.js` change together.
6. **Side by side and large + strip.** Same transforms; the lead tile swaps to the large view's source (S:420) when
   it lands, so it is sharp. Folded stack frames are drawn (as on open, S:874) before "retakes together" fans them.

## Risks

- **0 px parity.** Safe while steps 2–6 are inert at home; `parity.mjs` and `probe.sh screens` prove it each step.
- **Row windowing.** Only rows near the viewport are in the document (gap rows, S:190). A phrase needs every
  in-scope tile: widen the window to the scope while a canvas step is active (`eagerTiles`, S:883), cap by count.
- **Scroll and axis.** `onScroll` / `syncAx` (S:850–855) assume time rows top to bottom. Under a canvas step the
  scroller's height comes from the slots and the axis fades unless rows are still by time. `probe.sh scroll` reports drift.
- **Keys act on the cursor's cell.** Arrow moves follow `layout().cells`, not slots: step 5 maps them through the
  solved order or the cursor walks the hidden home grid.
- **`stills-reversible.mjs`** pins esc order (large view → stack → mode); canvas steps go last.
- **Scale.** Prototype moves 40; the page holds thousands. Transform only tiles on screen at either end, as `flipTake` does.
