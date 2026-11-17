# Canvas model

An added layer over the page as it is: home is today's layout, and at home the model does nothing.
The code is `canvas-model.js` (no DOM, runs in Node). `node canvas-model.test.mjs` checks everything on this page;
`--examples` prints the table below from the code.

```mermaid
flowchart LR
  P[phrase] --> W[words it knows] --> L[layout]
  A[ask line ops: view, group] --> L
  L --> H[history: push]
  L --> S[solve: rows, covers, rest]
  S --> X[slots: x y w h z opacity per photo]
  X --> G[each element is carried from its place in the page to its slot]
  H -- esc / crumb / shift esc --> L
```

## The layout (all a statement may write)

```js
{ scope:  {},                 // which photos: day, lens, kept, sky, people, stacked, ids, ANDed. {} = everything
  group:  'time',             // rows: time (the page's own rows) | day | lens | body | src | stack | none
  order:  'time',             // inside a row: time | sharp
  size:   'm',                // s | m | l
  cols:   0,                  // photos per row; 0 = what the size fits
  view:   'grid',             // grid | side (pinned side by side) | large (one large + strip)
  stacks: 'folded',           // folded | open
  panels: { axis: true, tray: true } }
```

That value is home: the page exactly as it is today. Eight fields, plain JSON, compared with `diff(a, b)`.

## Rules

- **Words, not a model.** A fixed list (`LEX`) turns words into fields. A word it does not know changes nothing and is named in the footer.
- **New question or refine.** A phrase that names photos (day 2, kept, sky) starts from home. One that doesn't (by lens, larger) changes what is on screen.
- **History is a list and a place in it.** `apply` adds a step after the current one. `back` (esc) and `forward` move the place; `go(i)` is a crumb click; `home` (⇧esc) is step 0. Going back deletes nothing, so every move has an inverse. A new phrase after going back replaces the steps ahead.
- **Every photo is always somewhere.** `solve` puts each one in a row, under a stack cover, or in the rest line. The test counts 40 every time.
- **Slots.** `slots(solved, box)` gives each photo and row header a resting place: `x y w h z o role`. The layer carries each element there with a transform from its own place in the page (move + scale), plus depth and opacity. Elements never change parent and are never restyled. At home there is no transform at all, so going back lands exactly.
- **From the ask line.** `applyOps(history, ops, label)` takes what `lumina-ask.js` `plan()` returns: `{op:'view', ids}` becomes `scope.ids`, `{op:'group', by}` becomes `group`. Its undo ops (`restore:true`) are one step back.

- **Live.** While a phrase is typed, the words so far are one step that keeps being replaced (`apply` from the layout before typing began), so the canvas moves word by word. ⏎ keeps the step, esc drops it.

## Not in the model yet (owner asks, 2026-11-17)

Every criterion in four roles (filter, group by, order by, size / pin), and a ranked "meaning" order with a soft cut line.
Today: filter = day, lens, kept, sky, people, retakes, an id list; group = time, day, lens, camera, source, stack, none; order = time, sharpness.
Next: one criteria table (facts, measures, meaning, relations) that all three roles read, `rank: {by, q | id, cut}` in the layout, and a cut-line slot.

## Examples (fields changed from home)

| Phrase | Layout change |
|---|---|
| day 2 by lens | scope.day 2 · group lens · axis off |
| compare the kept side by side | scope.kept · group none · view side · axis, tray off |
| sharpest first, large | order sharp · view large · group none · axis, tray off |
| retakes together | scope.stacked · group stack · stacks open · axis off |
| just the sky ones, two per row | scope.sky · cols 2 |
| people, larger | scope.people · size l |
| day 3 kept | scope.day 3 · scope.kept |
| by lens | group lens · axis off |
| everything by day, smaller | group day · size s |
| day 1 open stacks, hide tray | scope.day 1 · stacks open · tray off |
