# Port plan: the fluid canvas in the real Stills page

Page = `design/handoff/lumina-cull/Lumina Sets v12.dc.html` (S). Each step is one PR, edited in the handoff folder,
copied with `Scripts/sets_sync_ui.sh`, `python3 Scripts/page_bytes.py` 12 / 12. Nothing here needs native code.

**What already does keyed moves:** `flipTake` / `flipPlay` (S:1376–1388, used by row order, row done, trim),
`takeFold` / `fold` / `unfurl` for stacks (S:781–786), the row-height transition (S:197), tile width/height (S:212).

1. **Model file.** `canvas-model.js` becomes `lumina-canvas.js` beside `lumina-core-v4.js`, with its Node test
   (CI: design handoff job). Not loaded by the page yet. Checks: its test, `page_bytes.py` list +1, `trust_check.py`.
2. **One layout value in state.** `state.canvas = {steps, at}`; home maps to today's `cuts / td / tsz / ord / pass`.
   `layout()` (S:818) reads scope, group and order from it when `at > 0`; at home it runs exactly as now.
   Checks: fixtures, `plumbing-harness.mjs`, `parity.mjs` (0 px: home must render byte-identical).
3. **Rows keyed by what they group.** Row key (S:2030) becomes `day:2`, `lens:35mm`, `stack:<gid>` under a canvas
   layout; first-photo key stays at home. `flipPlay` then slides the header instead of redrawing it.
4. **Regroup with the existing FLIP.** `canvasApply(layout)` = `flipTake({fade:true, gone})` → `setState` →
   `flipPlay`. Out-of-scope photos become a `rest` row drawn as the finished-row line (S:192). Lift the 24-ghost
   and 120 ms limits for this path (280 ms). Check: new `Tests/web/canvas-moves.mjs` (the prototype's check, ported:
   no photo jumps on apply, every photo back on its pixel after esc, same count of tiles).
5. **Keys and crumbs.** esc pops one step before its other meanings run out (after sheet, large view, stack);
   ⇧esc = step 0; crumbs in the footer line. The ask line (sibling wireframe) calls `canvasApply`.
   Checks: `stills-reversible.mjs` gains apply → esc → same `luminaState()`; GRAMMAR.md + `lumina-v4-data.js` updated together.
6. **Side by side and large + strip** as canvas views: reuse trim's keepers layout (S:1369) and the large view (S:420).
7. **Slots (only if 4 is not smooth enough).** Tiles become absolutely placed children of the scroller, positioned
   by `lumina-canvas.js` slots, so a tile is one element for the whole session. Biggest change; do it last, on data.

## Risks

- **0 px parity.** Anything that touches the home render fails `parity.mjs` / `probe.sh screens`. Steps 2–6 must be
  inert at `at === 0`. Step 7 changes tile DOM and anti-aliasing: needs the owner's OK and re-recorded references.
- **`stills-reversible.mjs`** pins esc order (large view → stack → mode) and ⌘Z for passes. Canvas steps go under
  esc only when nothing else is open, and are not on the ⌘Z stack (they change the view, not the photos).
- **Plumbing.** `onScroll`, `syncAx` and row windowing (S:850–855, gap rows S:190) assume rows top to bottom by time;
  a canvas layout must feed the same `L.rows` shape or the axis goes off. `probe.sh scroll` reports it.
- **Sessions.** `state.canvas` is view state: persist `at: 0` only, or a reopened shoot lands mid-question.
- **Scale.** The prototype moves 40; the page windows thousands. Animate only on-screen rows (as `flipTake` does).
