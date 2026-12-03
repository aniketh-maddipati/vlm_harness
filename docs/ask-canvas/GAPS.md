# Gap table: the ask-driven canvas

For each op and language part of [SPEC.md](SPEC.md), as of hot/dev `b727ab5f` plus the three ask workers' uncommitted work
(read 2026-12-03 17:40), updated after ask-canvas-ops landed (178a2934) and the page's op table:

- **present**: an ask reaches it today in hot/dev.
- **partial**: it exists, but only by hand, only in Edit or Debug, only in a worker's branch that hasn't landed, or with
  some arguments missing.
- **missing**: nothing does it yet.

**Owner** is who would build it:

- **UI**: Claude, the Sets page + `lumina-ask.js`.
- **Mac**: Claude, native Swift.
- **Model**: this worker (Fable): planner, data, NL stages, signals that need a model.
- **Gemini**: grouping, scoring and thresholds (`buildShoot`, `culleval`, `SetsAsk*` scoring).

"Carrier" is the file that would hold it.

## Ops (39)

| op | state | what exists / what's missing | carrier | owner |
|---|---|---|---|---|
| view | present | plan op `view` → `cvApply` | Sets v12 `cvApply` | UI |
| select | present | ask "select these", "select this row", "and the next row" (the page's `extendRows`, which no key reached) | `cvDo` `select` | UI |
| cursor | partial | keys move it; an ask can't put it on a named photo (`photo` opens the large view) | `cvDo` | UI |
| goto | present | rail click (`railGo`); ask "go to 9:30" (178a2934) | `cvDo` `goto` | UI |
| back | present | Esc, `luminaCanvas.back`, `restore` undo ops | Sets v12 `cvGo` | UI |
| home | present | ⇧Esc, `luminaCanvas.home/reset`, "start over" | Sets v12 | UI |
| group | present | day, body, lens, src, none, similar, focus, hi; **hour, person, place missing** | `cvRows` | UI (+Model: person) |
| order | present | sharp, time, newest; score, faces missing | `cvRows` | UI |
| breaks | present | `tdSet` / ⌥− ⌥=; ask "by the hour" (178a2934) | `cvDo` `breaks` | UI |
| zoom | present | = − pinch; ask "bigger", "3 per row" (178a2934) | `cvDo` `zoom` | UI |
| stacks | present | `unf` state; ask "unfurl", "fold them back" (178a2934) | `unfSet` | UI |
| stack | present | → / ↑ open and close; ask `stack1` (178a2934) | `cvDo` | UI |
| move | present | M / ⇧M, drop (Debug); ask "to the row above"; before / after a named photo: fable-dock-dnd's `move {to}` | `cvMoveKey` | UI |
| join | present | drop on a stack (Debug); ask "group these" | `cvDo` `join` | UI |
| split | present | B cuts; ask "ungroup" | `cvDo` `split` | UI |
| lock | present | plan op `lock` | `cvLockSet` | UI |
| mode | present | `pickOne`, first pass | `cvModeSet` | UI |
| layout | missing | lanes by person or place, time left to right | Sets v12 (new `cvLayout`) | UI + Model (names) |
| keep | present | plan op `keep` | page marks | UI |
| unkeep | present | plan op `unkeep` | page marks | UI |
| mark | partial | the maybe band is a view label ("· maybe"), not a stored word | Sets v12 marks | UI |
| tv | present | strip, compare, grid (the Sort grid on the set), full; `CV_OPS.tv` (do / can / close); a place, not an undo step | `tvOpen`, `CV_OPS.tv` | UI |
| overlay | partial | focus marks (`mark:focus`), F held (Debug); hi, dust, faces missing | `cvFlOn` | UI |
| look | partial | Sort: ev, temp, con only (goes to Edit). Edit's ask: every key, on Edit's photo | `EDIT` in `lumina-ask.js` | UI |
| crop | partial | Edit ask: 1:1 4:5 3:2 16:9 on one photo; no focal-length crop, no batch from Sort, no subject anchor | `EDIT_RAT`; `LookString` crop | UI + Mac (anchor: `SetsMasks`) |
| straighten | partial | the look string has `crop:…/r`; no ask word, no auto horizon | `LookString`; Vision horizon | UI + Mac |
| heal | partial | `LookDust` finds and heals dust in Edit; no ask op, no batch | `SetsDust`, `LookDust` | Mac + UI |
| remove | missing | no inpainting beyond `LookDust`'s clone (dust-sized) | new `LookFill` (Core ML inpaint) | Model + Mac |
| mask | partial | Edit ask regions: sky, subject, background, person-1 → `mask:` locals; not from Sort, one photo | `EDIT_REG`, `SetsMasks` | UI |
| copylook | partial | `lookCopy` op in Edit's ask; ⌘C / ⌘V | `EDIT.fold` | UI |
| stitch | missing | no panorama: alignment, warp, seam, blend; no made items | new `SetsStitch` (Vision registration) | Mac + Model |
| hdr | missing | brackets are stacks only | new `SetsMerge` | Mac |
| set | missing | no named sets that outlive an ask | `SetsShootStore` + page | UI + Mac |
| variant | missing | one look per photo (`rowLook` per row only) | session `look` → list | UI + Mac |
| export | partial | Save step's own ask surface (`EXPORT`: options, destinations); not a program op from Sort | `EXPORT`, `SetsExport` | UI (fable-dock-dnd) |
| tether | partial | the Save dock's destination, by hand | Save dock | UI (fable-dock-dnd) |
| count | partial | the line reports counts; "how many" is read as a noop | `lumina-ask.js` | UI |
| say | present | the report line | Sets v12 `say` | UI |
| why | partial | `judgeWords`, `railWhy` say why; no ask op | `LuminaAsk.judgeWords` | UI |

**Ops: 20 present · 13 partial · 6 missing.** export and tether are fable-dock-dnd's.

## Language, references and signals (20)

| part | state | notes | carrier | owner |
|---|---|---|---|---|
| `where` (scope words) | present | kind, part, time, day, keep, has, is, focus, hi, sky, eyes, expo, cut, body, lens, tags, text | `TEST` in `lumina-ask.js` | UI |
| `where num` (comparisons) | missing | "sharper than 0.6", "under ISO 3200" | interpreter | Model |
| `match` (found / maybe) | present | SigLIP 2 | `SetsAskMatch`, `askMatchOf` | Gemini (thresholds) |
| `best` n, per stack / row | present | `best N`, each burst, each row | `propose`, `resolve` | UI |
| `best` per hour / person / scene at other breaks | missing | — | interpreter | UI |
| `spread` (n across groups) | missing | "20 that tell the day" | interpreter | Model |
| `edge` first / last | present | `arr.edge` | `lumina-ask.js` | UI |
| `and` / `or` / `minus` | partial | or chips, not, "the rest"; no free set algebra | interpreter | UI |
| `regions` from Sort | present | `luminaCanvas.regions(q)`: signals' things, masks' sky / background, dust spots as nodes, measured on request (≤ 200) | Sets v12 `cvRegions` | UI |
| `for` / `groups` | missing | chain steps, no loops | interpreter | UI |
| `if` | missing | — | interpreter | UI |
| `ask` (one question back) | partial | declines in a line ("best how many?"); no choices, no answer turn | Sets v12 ask line | UI |
| `cant` | present | "can't do X yet", "not a word it knows" | ask line | UI |
| `@this` `@here` `@screen` `@open` | partial | `askOnScreen`, `ctx.view`, cursor; not as named refs | interpreter + `luminaCanvas.state` | UI |
| `@these` `@last` | partial | inside one ask (chain `cur`, `rest`); not across asks | event log | UI |
| `@person`, `person:` names | missing | no face identity, no naming gesture | FeaturePrint on face crops + cluster + name UI | Model + UI |
| place | missing | no place per row | tags + text + gaps | Model |
| faces as regions | present | face boxes from `lumina.signals`' things, each naming its person (`of`) | `cvRegions` | UI |
| text as regions | partial | words only | `SetsTags` | Mac |
| made items (`n1`) | missing | — | page data + `SetsShootStore` | UI + Mac |

**Language: 7 present · 5 partial · 8 missing.**

## Machinery (11)

| part | state | notes | carrier | owner |
|---|---|---|---|---|
| validator + interpreter | partial | reference in `Tools/askplan/lang.mjs`; not in the page | `lumina-ask.js` beside `chain` | UI (port) |
| one transaction, one ⌘Z | present | `cvRun` runs a program's steps through `cvOp`, `undoJoin` folds them; keeps are one step | Sets v12 | UI |
| op contract on the page | present | `CV_OPS`: args + need, target, change, cost, can, preview, describe; `luminaCanvas.ops/can/preview/do` | Sets v12 | UI |
| preview before apply | present | chips, live preview step (`replace`) | Sets v12 | UI |
| state card | partial | the model gets a word list, not a card | `Tools/askplan/card.mjs` → page | UI + Model |
| cascade 1: grammar | present | `lumina-ask.js` | — | UI |
| cascade 2: NaturalLanguage | missing | lemma, spelling, synonyms | new `SetsAskNormalize` | Mac + Model |
| cascade 3: intent + slots | missing | Create ML classifier + tagger, ~5 MB | new model + bridge op | Model |
| cascade 4: planner | partial | Debug Qwen via LM Studio plans content + chips, not programs | `SetsAskModel` | Model |
| the gate (licence for change ops) | partial | in `Tools/loose-phrasing` (eval only) | page | UI + Model |
| event log | missing | — | new `SetsAskLog` (append-only JSONL) | Mac |

**Machinery: 4 present · 4 partial · 3 missing.**

## Totals

| | present | partial | missing |
|---|---|---|---|
| ops (39) | 20 | 13 | 6 |
| language (20) | 7 | 5 | 8 |
| machinery (11) | 4 | 4 | 3 |
| **all (70)** | **31** | **22** | **17** |

**By owner, open items** (partial or missing):

- UI 28.
- Mac 12.
- Model 12.
- Gemini 0: `match` is present, and its thresholds (A18) are tuning, not a gap.

An item shared between two owners counts for both.
