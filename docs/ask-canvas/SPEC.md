# The ask-driven canvas: spec

Status: draft 1, 2026-12-03. Scope: the Sort step's canvas (`window.luminaCanvas`) and the ask line (`lumina-ask.js`).
Code: `Tools/askplan/` (the language, a reference interpreter, the checker, the eval). Data: `~/LuminaEvidence/ask-planner/`.
Gaps and owners: [GAPS.md](GAPS.md).

**Goal.** Anything a click, key or pinch can do on the Sort canvas, an ask can do too. Asks can also do things no single
click does: crop by ratio or focal length, heal or remove regions, stitch frames into a panorama, open a temporary
slideshow or compare, lay the shoot out by time or by person. A local planner writes a small program over canvas
primitives. The page runs it as one visible, undoable step.

**Rules this keeps** (owner's rulings):

- Nothing leaves the Mac. No cloud model runs in the app.
- AI is unseen: it makes small nudges you can scrub. Every action is visible and undoable, and "0" beats the nearest junk.
- One gesture per move. Shift reverses, Esc cancels, one ⌘Z undoes the ask.
- Personal data stays in `~/LuminaEvidence`. Your shoots are test sets, not training data.

---

## 1. World model

A tree of five kinds of node. Every node has a short **handle** used in programs and in the state card. Handles are
stable for a turn and renumbered in time order when the shoot opens.

```
shoot
 └─ row r1…      a time row (scene, or the time axis' breaks: 10 s … 3 h)
     └─ stack s1…   a burst or bracket (camera sequence), or an alike run (lumina.near)
         └─ photo p1…   a frame, or a made item n1… (a stitch, an HDR merge)
             └─ region g1…   face · person · sky · subject · background · dust · text · object
```

```ts
type Handle = `p${number}` | `n${number}` | `s${number}` | `r${number}` | `g${number}`;
interface Shoot  { days: number; bodies: string[]; lenses: string[]; tags: Record<string, number>; people: Record<string, number>; pinnedDecoder: number }
interface Row    { id: Handle; label: string /* "09:25" or "09:19–10:18" */; ids: Handle[]; place?: string; light: 'morning'|'midday'|'afternoon'|'evening'|'night' }
interface Stack  { id: Handle; kind: 'burst' | 'bracket' | 'alike'; ids: Handle[]; pick?: Handle }
interface Photo  {
  id: Handle; t: number /* ms */; day: number; row: Handle; stack: Handle | null; made?: { kind: 'stitch'|'hdr'; from: Handle[] };
  body: string; lens: string; fl: number; iso: number; tall: boolean; src: string;      // EXIF and source
  kept: boolean; mark?: 'maybe'; look: string /* "ev:+0.70 wb:5200/+3 crop:…" */;         // decisions and look
  sharp: number; light: number;                                                           // the page's own measure
  focus?: 'on'|'behind'; subject?: number; hi?: 'none'|'fixable'|'gone'; sky?: 'blue'|'grey'|'white'|'warm'|'dark';
  eyes?: 'open'|'shut'; expo?: 'ok'|'lift'|'grain'; cut?: 'off'; score?: number;          // judged (lumina.signals → LuminaAsk.judge)
  tags: string[]; faces: number; text: string[]; people: { name: string | null }[];       // Vision (lumina.tags) + names
  alike?: string; match?: Record<string, number>; dust: number; regions: Handle[];        // near, SigLIP, dust, masks
}
interface Region { id: Handle; photo: Handle; kind: 'face'|'person'|'sky'|'subject'|'background'|'dust'|'text'|'object';
                   name?: string; label?: string; box?: [number, number, number, number]; outline?: 'cached' }
```

### Where each field lives today

| Node · field | Source of truth | Read by the page through | State |
|---|---|---|---|
| shoot: days, bodies, lenses, sources | `buildShoot` (`lumina-core-v4.js`) | `LuminaAsk.context(items)` | present |
| shoot: pinned decoder, header | `SetsShootStore`, `Lumina.json` | plumbing | present |
| row: ids, label, light | `buildShoot` rows + time breaks (`TIME_DETAIL`, `tdSet`) | page `data.R`; `luminaCanvas.state()` | present |
| row: place | none (Vision tags per photo only) | — | missing: from tags + text + time gaps |
| stack: burst / bracket | camera sequence (`buildShoot`, `p.start`) | page `data.G`; `items().stack` | present (A19 more stacks: Gemini) |
| stack: alike | `SetsNear` (`lumina.near`, FeaturePrint ≤ `nearLimit`) | `cvAlike()`, `cvRows` fold (Debug) | partial (Debug only) |
| photo: t, body, lens, fl, iso, tall | EXIF, page reader `readOne` | `askItems()`, `luminaCanvas.items()` | present |
| photo: kept, mark | page `state.marks`, `state.flags`; sessions | `askItems().kept` | present (`maybe` = ask's maybe set only) |
| photo: look (crop, heal, masks) | the look string (`LookString.swift`), session `look` per photo | Edit (`lumina.edit`) | present in Edit; not addressable from Sort |
| photo: sharp, light | page measure (`lumina-measure.js`) | `askItems().sharp/lum` | present |
| photo: focus, subject, hi, sky, eyes, expo, cut | `SetsSignals` (`lumina.signals`) → `LuminaAsk.judge` | `luminaCanvas.judged(id)`, `askItems()` | present (measured as the shoot opens) |
| photo: tags, faces, text | `SetsTags` (`lumina.tags`, Vision) | `askItems().tags/faces/text` | present |
| photo: people names | none | — | **missing**: face prints + naming |
| photo: match (phrase → score) | `SetsAskSiglip` + `SetsAskMatch` (`lumina.match`, SigLIP 2) | `askMatchOf`; found / maybe band | present |
| photo: alike key | `SetsNear` | `askItems().alike` | partial (Debug) |
| photo: dust | `SetsDust` (`lumina.dust`) → `LookDust` | Edit's dust spots | present in Edit |
| region: subject, person, object, background, sky | `SetsMasks` (`lumina.masks`, Vision instances + saliency + sky) → `LookMasks` | `luminaCanvas.regions(q)` (nodes); Edit's mask list | present |
| region: face, person, animal, object boxes | Vision (inside `SetsSignals`, `things`) | `luminaCanvas.regions(q)`: a face's `of` names its person | present |
| region: text boxes | Vision text (inside `SetsTags`) | words only | partial |
| region: dust spots | `SetsDust` (`lumina.dust`) / Edit's search (`luminaDustResult`) | `luminaCanvas.regions({kind:'dust'})` | present |
| made items (stitch, HDR) | none | — | missing |

**Regions on the page.** `luminaCanvas.regions({ids?, kind?, measure?})` gives one node per thing inside each photo:
`{id: '<photo>#<thing>', photo, kind, box, area, label?, of?, sharp?, src}`. Each box is `[x, y, w, h]`, fractions of the
photo from its top left.

- The kinds are face, person, animal, object, subject, sky, background and dust.
- The sources are signals' things first, then masks' selections that signals don't have (sky, background), then the
  dust spots.
- `ids` defaults to what the canvas shows.
- Without `measure`, only what is already measured answers. With it, the Mac is asked once per photo (at most 200,
  the program budget) and the answer is cached with the shoot's signals.
- The answer also says how many photos were `measured` out of the `total`.
- `Tests/web/canvas-ops.mjs` checks it.

The checker's world (`Tools/askplan/world.mjs`) is the page's own sample shoot (107 photos, 9 rows, 7 bursts,
1 bracket, 3 bodies) read headless. Fixture signals stand in for what the sample has no measure of: tags, names, text,
regions, dust and match scores. They are written by rule, seeded on the photo, and marked `fixture`.

---

## 1b. Signals: what an attribute word is reasoned onto (ask-reason, 2026-12-04)

An attribute word is never a tag search. "least grainy", "dark", "warm", "wide", "busy", "the ones I'd regret deleting"
each name a number every photo already has (or can be given). The line reasons the word onto that number and combines
freely: a **band** (bare word: "grainy"), an **order** (a degree word or a superlative: "least grainy", "grainiest",
"warmest first"), a **count** ("the 5 least grainy", "the least grainy one"), negation ("not grainy"), and several at once
("dark and least grainy": the dark band, ordered by grain). **Never "none":** an empty band falls back to the order over
everything, and the reply says so ("none shaky (slower than 2/focal), so ordered"). Code: `Tools/askplan/signals.mjs`
(`CATALOGUE`, `ATTR`, `read`, `reason`, `card`); with AI off the page runs the same table (ported into `lumina-ask.js`).

On the page (2026-12-04): the reasoner is `LuminaAsk.SIG` in `lumina-ask.js` (`Tools/askplan/signals.mjs` re-exports it). `parse`
hands it a clause's attribute words only where the grammar would leave a word unknown ("least", "warmest", "iso above 5000"), each
with its degree word, cut, count, "first" and "here"; the grammar keeps everything it reads ("dark and least grainy": the grammar's
dark, SIG's order; "keep the sharpest westin" stays the best one). When the grammar's plan finds nothing to do and SIG reads the
words ("cool tones", "close-ups" without faces measured), `chain` reads the clause again with SIG taking every attribute word.
`resolve` runs the steps on the set the rest of the statement found; `plan` adds `{op:'order', by:'sig:<signal>:<dir>:<basis>'}`,
which the page's canvas ranks through `askRankVal` → `LuminaAsk.rank` (highest first, unmeasured last), plus a view when a band or
count narrowed the set; `glimpse` leads with the reply line. A word with two senses takes the one the shoot supports and says so
(the line has no question card yet).

**The reply line** is what it did, how many, and the range it ordered over on what is shown:
`least grainy first · ISO 400–12800` (shanghai-copy) · `grainy (past ISO 3200 once lifted) · 14 of 236 · ISO 4000–8000`
(mehendi-copy) · `busy (top third of this shoot) · 20 of 58 · by colour` (a proxy, named).

**Bands.** A signal with a fitted or physical cut uses it (grain: ISO after lift > 3200, `LookSignalQuery.cleanIso`;
lift > 0.5 EV; eyes < 0.15; shake: shutter slower than 2/focal; tilt > 1°). Every other signal's band is the top or bottom
third of *this shoot's* measured values, so "wide" on a 28–75 mm night walk is 28 mm, and "dark" on a lit wedding is its
own darkest third.

| id | words (low ↔ high) | unit | read from | items field (992ebf6f) | shanghai-copy (58) | mehendi-copy (236) |
|---|---|---|---|---|---|---|
| grain | clean ↔ grainy, noisy | noise 0…1, else ISO after lift | ask-see measured noise when the shoot has it (grainy ≥ 0.22; 18/19 with the eye vs ISO ≥ 4000 15/19), else ISO × 2^max(0, lift); the reply says which | `noise`*, `iso`, `lift` | ISO 400–12800 | ISO 160–8000 |
| iso | low ↔ high ISO | ISO | EXIF 0x8827 | `iso` | 400–12800 | 160–8000 |
| shutter | fast ↔ slow shutter, long exposure | s | EXIF 0x829A | `exp` | 1/640–1/25 s | 1/800–1/50 s |
| aperture | wide open, bokeh ↔ stopped down | f | EXIF 0x829D | `fnum` | f/2.8–7.1 | f/1.8–4 |
| focal | wide ↔ telephoto | mm | EXIF 0x920A | `fl` | 28–75 mm | 28–85 mm |
| shake | steady ↔ shaky | shutter × mm | EXIF exp × fl (core's `shake`) | `exp`, `fl` | ×0.04–1.12 | ×0.11–0.98 |
| light | dark ↔ bright | mean luma | page measure, 360 px | `lum` | 3–41 % | 14–54 % |
| lift | well exposed ↔ underexposed | EV | Mac `LookSignals.lift` | `lift` | (signals) | (signals) |
| sharp | soft, blurry ↔ sharp, crisp | 0…1 | Mac subject sharpness, else page Laplacian | `subSharp`, `sharp` | | |
| motion | still ↔ motion blur | 0…1 | Mac `frame.streak` (not passed yet), else shake | `streak`* | | |
| warm | cool ↔ warm | red − blue | page `col.w` | `col.w` | +1…+27 | −5…+19 |
| colour | muted, b&w ↔ colourful | coloured share | page `col.h` (12 hues) | `col.h` | 1–69 % | 15–66 % |
| faces | empty ↔ crowded | count | Mac Vision (`lumina.tags`) | `faces` | | |
| close | wide shot ↔ close-up, tight | face share | Mac eyes pass `face.a` (proxy: focal) | `face.a` | | |
| smile | serious ↔ smiling | 0…1 | Mac eyes pass | `face.smile` | | |
| contact | looking away, candid ↔ at the camera | −\|yaw\| ° | Mac eyes pass | `face.yaw` | | |
| eyes | shut, blinking ↔ open | openness | Mac eyes pass / judge | `face.eyes`, `shut` | | |
| busy | calm, minimal ↔ busy, cluttered | 0…1 | ask-see clutter (edge share at 512 px): busy ≥ 0.75, calm < 0.35 (18/20 held out); colour stands in until measured, said | `clutter`* | | |
| tilt | level ↔ tilted, crooked | ° | ask-see `LuminaMeasure` (page, every build): straight lines on the preview, null = none; tilted at \|tilt\| ≥ 2° (18/20 held out) | `tilt`* | | |
| time | early ↔ late | clock | EXIF DateTimeOriginal | `date` | 07:54–10:18 | 14:13–20:24 |
| twins | one-off ↔ retakes | frames in stack | page stacks + `lumina.near` alike | `stack`, `alike` | | |
| worth | safe to delete ↔ "I'd regret deleting" | 0…1 | composite: focus × no fatal flaw, + best of its stack, + faces, kept, stars | several | | |
| stars | unstarred ↔ starred | 0…5 | page `state.stars` | `stars` | | |

\* not on the items yet: the Mac measures it (`LookSignals.Measure`), `judge` / `askItems` drop it. Blank cells: measured
in the app as the shoot opens (Vision, eyes pass), not in the EXIF-only check above.

**Grain, measured.** A noise estimate on the embedded preview (Immerkær's operator on flat pixels at 1536 px, luma and
chroma) tracks ISO at Spearman 0.19 (shanghai) and 0.21 (mehendi): the camera's JPEG is noise-reduced, so the preview hides
the grain the RAW will show. The grain a photo will show is its ISO pushed by the lift it needs, which the Mac already
measures (`liftIso`); no new measure.

**Tags are one signal** (owner 2026-12-04: "not rely on auto tagging and completing"): Vision labels and SigLIP scores are
the `tags` signal, with their confidence, read only when the ask is about content (a thing, a place, a sign). Quality words
never fall to a tag search, and no ask ends in "none · closest: …" chips: it gets its best reasoned reading on the canvas, and
the reply line says what it assumed (`least grainy first · by ISO · ISO 400–12800`, `… · assumed less noise`).

**Two senses** (`AMBIG`: clean = noise or clutter; soft = focus or colours; quiet = calm or few people; best): the 2–3 choice
question card only when this shoot has real spread on both senses; otherwise the sense the shoot supports, said.

**Find or sort.** show / find / only → a filter. sort / compare / survey / lay out / break down / "which is best" / "what do I
have" → a view: sections by the deciding signal (its cut, else thirds), order inside, the signal on the tiles, the time axis
split when asked; it sets aside, never decides. Both when asked ("show me the wide open ones, sorted by focus"). Opposite words
on one signal are its axis ("darkest to brightest"). The reply names the view: `clean · grainy, by ISO · ISO 400–12800`.
The view spec is provisional until canvas-views' `luminaViews.schema`; the page validates it with `luminaViews.validate`.

**Missing measures** (`MISSING`; ask-see adds the first three and a local vision check, ask-reason reads its fields):

| signal | words | the measure wanted | field |
|---|---|---|---|
| tilt | tilted, crooked, level | measured (ask-see, 1ec983fe): signed °, cut 2° | `tilt` |
| busy | busy, cluttered, calm, minimal | measured (ask-see): clutter 0…1, busy ≥ 0.75 / calm < 0.35 | `clutter` |
| grain (measured) | grainy | measured (ask-see): 3×3 residual on the flattest blocks, grainy ≥ 0.22 | `noise` |
| text | "the hotel sign", "the menu" | text boxes with their words and the object they sit on | regions |
| worth | "the ones I'd regret deleting" | uniqueness among near-alike frames + the owner's keep history | `worth` |
| motion | motion blur, streaky | the Mac's `frame.streak`, passed through askItems | `streak` |
| framing | centred, rule of thirds | subject box position | `subjectBox` |

**Turns** (`Tools/askplan/turns.mjs`): each turn keeps its typed words and runs them once over a base: new (everything),
refine ("only …", "and …", "of those": the last result), replace ("no, …": the last turn's base), adjust ("more", "less",
"flip it": the last order changed, nothing re-read), back ("undo that"). A follow-up is never written out and re-read as text
(the React #185 loop), a seq already applied returns the same state object, and the chain is at most 8 turns.

**The planner sees** `card(items)`: one line per signal with its range on this shoot and its two words, appended to the
state card (§5), so one model call can reason any word onto it (§6, one call).

---

## 2. Primitives

Seven kinds. Every op takes its target in `on` (a set expression, §4), or no target.

| kind | ops | what it touches |
|---|---|---|
| **select** | `view` `select` `cursor` `goto` `back` `home` | which photos show, the selection, the cursor, the rail |
| **arrange** | `group` `order` `breaks` `zoom` `stacks` `stack` `move` `join` `split` `lock` `mode` `layout` | rows, stacks, tile size, time axis |
| **decide** | `keep` `unkeep` `mark` | the decisions (kept, or the maybe word) |
| **view** | `tv` `overlay` | temporary views (strip, compare, grid, full) and overlays (focus, highlights, dust, faces) |
| **transform** | `look` `crop` `straighten` `heal` `remove` `mask` `copylook` | each photo's look string: never the original |
| **compose** | `stitch` `hdr` | several photos → one made item |
| **create** | `set` `variant` `export` `tether` | a named set, a second look of a photo, files written by the Save step, the Save dock's destination (`export` and `tether` are fable-dock-dnd's, as are the drop forms of `move` and `join`) |
| **query** | `count` `say` `why` | words back on the line; nothing changes |

Full op table with arguments: `OPS` in `Tools/askplan/lang.mjs`, which is the source of truth. A summary:

```
view on                      select on                  cursor on(1)               goto at:"hh:mm"
group by:By                  order by:Key dir:asc|desc  breaks sec:N | v:scene|auto|fine|coarse
zoom step:±N | per:N | reset stacks v:open|fold        stack on v:open|fold       move on to:above|below|new
join on                      split on                   lock v:bool                mode v:pickOne|first|none
layout on by:By lanes:bool   keep on                    unkeep on                  mark on word:maybe|none
tv on kind:strip|compare|grid|full sec:N                overlay what:focus|hi|dust|faces|none
look on key:K by:N|to:N|auto crop on ratio:"4:5"|fl:N|mm:"…" anchor:subject|face|center|keep
straighten on deg:N|auto     heal on:regions            remove on:regions          mask on:regions key:K by:N
copylook on from:ref         stitch on proj:auto|cylinder|plane|sphere            hdr on
set on name                  variant on name            export on as:jpeg|raw|xmp|instagram|web|print px:N
count on                     say text                   why on(1)
```

### Folded in from the workers running now (uncommitted, read 2026-12-03 17:40)

- **ask-canvas-ops** (`luminaCanvas.do` / `cvRun`, `Component.CVO`) gives `stacks`, `stack1` (= `stack`), `zoom`, `breaks`,
  `goto`, `move`, `join`, `split`, `select`, `photo` (= `tv full` on one photo, Space), `back`, `done`. Each runs the page's
  own click, key or pinch. `cvRun` joins one phrase's steps into one undo step. This spec keeps their names and arguments
  (`zoom {per}`, `breaks {sec}`, `goto {min}` ≡ `goto at`). `done` (row done, D) becomes `mark`-free sugar for `lock` on
  one row, and is listed as a canvas key in GAPS.
- **ask-temp-views** gives `{op:'tv', kind: strip|compare|grid|full}` on the photos found or shown. Esc comes back to the
  canvas underneath.
- **ask-query-complexity** is parsing only (synonyms, contractions, clock without am/pm, "the last 20 minutes", stacks
  words). It adds no op, and the cascade's first stage gets better through it.

---

## 3. The op contract

Each op is one object. The page holds the real ones; `lang.mjs` holds a simulated set with the same shape.

On the page the table is `Component.CV_OPS` (Sets v12, beside `cvDo`). `luminaCanvas.ops()` lists it,
`luminaCanvas.can(o)` checks the keys, their types, where the page is and the op's own `can`, `luminaCanvas.preview(o)` says
what it would touch and changes nothing, and `luminaCanvas.do(o)` runs `can` and then the click's own function. An entry
without `apply` runs through `cvDo`'s case. `cvRun` runs a program through the same path. `Tests/web/canvas-ops.mjs` checks
the contract.

```ts
interface Op<Args> {
  name: string;
  target: 'photos' | 'regions' | null;          // what `on` must hold
  args: Schema<Args>;                           // §4 types; validated before anything runs
  change: boolean;                              // touches decisions, looks or the shoot (gated, on ⌘Z) vs the view only
  cost: 'view' | 'page' | 'mac';                // mac = rendered or measured by the Mac: queued, budgeted
  can(world, on, args): true | string;          // why not, in a few words ("compare takes 2–4 photos (6)")
  preview(world, on, args): Preview;            // no state change: ghost tiles, counts, a crop frame, a seam line
  apply(world, on, args, tx): Effect;           // records its inverse in tx
  undo(effect): void;                           // the inverse; runs in reverse order for the transaction
  describe(on, args, effect): string;           // the crumb, ≤ 40 chars: "crop 4:5 · 3 photos"
}
interface Preview { ids: Handle[]; say: string; ghosts?: GhostSpec[]; costMs?: number }
interface Effect  { op: string; on: Handle[] | null; args: object; made?: Handle; inverse: unknown }
```

**Transactions.** One program is one transaction:

1. `begin(label)`.
2. Every `apply` records its inverse.
3. `commit()` pushes one entry onto the page's undo list (`state.undo`) with the label the line shows.

⌘Z undoes the whole ask. ⇧⌘Z redoes it. Esc before ⏎ cancels the preview, and nothing was applied.

View-only ops (`view`, `group`, `tv` and the rest) are recorded in the same transaction, so one ⌘Z returns the canvas
too. That is the rule ask-canvas-ops' `cvRun` already follows. It changes one thing about `cvApply` today, which keeps
view steps off ⌘Z: decided in §10.

**Mac ops** (`heal`, `remove`, `mask`, `stitch`, `hdr`, `export`) apply their look-string change at once: the tile shows
"healing…". The Mac then renders behind the visible worker queue. Undo removes the look keys and cancels the job.

**Stars and labels** (2026-12-03) are page ops of the ask line, not canvas ops: `{op:'rate',ids,n}` (0 … 5) and `{op:'label',ids,v}` (`Red` … `Purple`, `''` = none), applied by `askGo` in the same `apply` as the ask's keep, so one ⌘Z. Keys 1–5 (stars) and Y / ⇧Y (label: red → yellow → green → blue → purple → none) do the same on the cursor or the selection. Saved as `xmp:Rating` / `xmp:Label`.

**Preview first.** Programs from the planner (stages 3–4, §6) apply only on ⏎. Programs from the grammar (stage 1) keep
today's behaviour, where the chips are the preview and ⏎ applies.

---

## 4. The program language

A JSON AST. No text is evaluated, ever. `validate()` checks the shape and `run()` interprets it.

```
Program   := {"v":1, "do":[Stmt…]}                       one ask = one program = one transaction
Stmt      := {"let":name, "be":Expr}
           | {"op":Op, "on":Expr?, …args}
           | {"for":name, "in":Expr|Groups, "do":[Stmt…]}   loops: ≤ 3 deep, ≤ 1,000 turns
           | {"if":{"empty":Expr} | {"count":Expr,"op":Cmp,"v":n}, "then":[…], "else":[…]?}
           | {"ask":"one line?", "choices":["…","…"]?}      stops the program: nothing applies
           | {"cant":"what it can't do, ≤ 60 chars"}         declines a part; the rest runs
Expr      := "@this"|"@these"|"@screen"|"@last"|"@all"|"@here"|"@kept"|"@open"   references (§5)
           | "$name"                                        a variable
           | {"all":"photos"|"stacks"|"rows"} | {"id":[Handle…]}
           | {"of":"photos"|"stacks"|"rows", "in":Expr}     the stacks these photos are in, …
           | {"where":Pred, "in":Expr?}                     filter (default: what the canvas shows)
           | {"match":"phrase", "band":"found"|"maybe", "in":Expr?}     image match (SigLIP)
           | {"best":Key, "n":N?, "per":By?, "in":Expr?}    top n, per group when per is set
           | {"spread":N, "per":By?, "key":Key?, "in":Expr?}   n spread across groups, round robin
           | {"edge":"first"|"last", "n":N?, "in":Expr?}    by time
           | {"and":[Expr…]} | {"or":[Expr…]} | {"minus":[Expr, Expr]}
           | {"regions":Kind, "who":name|"@person"?, "in":Expr?}
Groups    := {"groups":By, "in":Expr?}                      only in for
Pred      := {"is":sharp|soft|retake|dark|bright|tall|wide|kept|unkept|stacked|single|made}
           | {"has":sky|people|faces|text|dust|person} | {"tag":"…"} | {"text":"…"} | {"looks":"…"} | {"place":"…"}
           | {"person":"Priya"|"@person"} | {"focus":on|behind} | {"hi":blown|fixable|gone|none}
           | {"sky":blue|grey|white|warm|dark} | {"eyes":open|shut} | {"expo":lift|clean|grain|ok} | {"cut":"off"}
           | {"time":{"from":"hh:mm","to":"hh:mm"}} | {"part":morning|…} | {"day":n} | {"body":"…"} | {"lens":"…"}
           | {"num":{"k":sharp|subject|light|faces|fl|iso|dust, "op":Cmp, "v":n}} | {"in":Expr}
           | {"not":Pred} | {"all":[Pred…]} | {"any":[Pred…]}
By        := scene|row|stack|hour|day|body|lens|src|person|similar|focus|hi|orientation|place|time|none | {"minutes":n}
Key       := sharp|subject|score|time|newest|light|faces|eyes|size
```

**Why JSON, not a JS subset.** A small model emits it under constrained decoding: a JSON-schema grammar in MLX or
LM Studio, guided generation in Foundation Models. The validator is 150 lines. Nothing in it can reach a property, a
global or a string that turns into code.

**Sandbox and budgets** (`BUDGET` in `lang.mjs`):

| limit | value | at the limit |
|---|---|---|
| statements | 64 | invalid |
| op calls after loops unroll | 512 | stops, says "over 512 op calls" |
| loop turns | 1,000 | stops |
| expression depth | 8 | invalid |
| photos sent to the Mac in one ask | 200 | asks "the Mac would work on 312 photos: ⏎ to go on" |
| strings | 120 chars (40 for names) | invalid |

The interpreter has no clock, no randomness, no I/O, no network and no files. It reads the world it is given and
returns effects. On the page it runs over `luminaCanvas.items()` plus the judged signals, and effects go to
`luminaCanvas.do` / `apply`. Programs never name paths or files: only handles.

**Failure is a line, never a guess.** An empty target, an op whose `can()` refuses, a reference with nothing behind
it, or a budget all stop the program before anything applies. The line then says why, in the op's words.

---

## 5. The state card

What the planner sees. It is at most 1,500 tokens (measured on the sample: 274). Handles, counts and words only: no paths,
file names or pixels. Built by `card()` in `Tools/askplan/card.mjs`.

```
SCREEN
step: sort · showing 15 of 107 · rows by time
cursor: p12 09:25 row r2 in stack s2 (31, closed) · Priya · person, adult, dress · sharp 0.81
selected: p40 p41 p42
on screen: r1 09:12 street (11) · r2 09:25 garden (13)
LAST
ask: "storefronts"
result: p1 p2 p4 p7 p9 … p31 p33 (15) · person: Priya
NAMES
people: Priya (50), Arjun (14) · unnamed faces in 9
sets: the day (20)
SHOOT
107 photos · 1 day · 09:12–11:58 · kept 7 · 8 stacks (1 bracket)
bodies: ILCE-7M4 101, ILCE-7M3 3, iPhone 15 Pro 3 · lenses: FE 24mm F1.4 GM 72, …
rows: r1 09:12 street 11 · r2 09:25 garden 37 · r3 09:28 rooftop 8 · …
tags: person 54, dress 37, sky 31, storefront 18, …
text read: open 6, goodfellas 4, westin 3
signals: focus on 81 / behind 26 · blown 12 · eyes shut 11 · dust in 28 · sky in 31
```

### References

Each reference resolves on screen first, then the last turn, then names. If it is still ambiguous, the line asks one
short question.

| said | reference | resolves to (first that exists) |
|---|---|---|
| this, this one, it | `@this` | the cursor's unit: a closed stack's frames, or the photo (an open stack: the frame) |
| these, them, those | `@these` | the selection → the last turn's result → what the canvas shows |
| here, this row | `@here` | the cursor's row |
| what's showing | `@screen` | the canvas's view (a find, a temp view) → the rows on screen |
| that, the ones you found | `@last` | the last turn's result |
| the keepers | `@kept` | kept photos |
| this stack | `@open` | the open stack |
| her, him, them (a person) | `@person` | the named person in the cursor's photo → in the selection → the last turn's person → in the last result → the shoot's only named person. Two or more at a level: "who: Priya or Arjun?" |
| Priya, Arjun | a name | `W.people`, case-insensitive; unknown → "no one called X" |
| the storefronts, the skyline | a phrase | `{match}` (SigLIP) or `{tag}` (Vision): the planner chooses |

**Pronouns never carry a guessed gender.** Lumina knows names, not pronouns. "Her" and "him" resolve exactly like
"them (a person)", by salience. The test is W17.

---

## 6. The understanding cascade

Each stage runs only if the one before it leaves an unknown word or low confidence. Every stage's output is a
program (stage 1 compiles its statement into one), so the same validator, preview and transaction serve all four.

```
ask ─► 1 grammar (lumina-ask.js)            0–2 ms     fully read? → program (compiled from the statement)
  │ unknown word
  ▼
       2 NaturalLanguage                    5–20 ms    NLTagger lemma, spelling (NSSpellChecker with the shoot's own
                                                       words as learned words), synonyms (NLEmbedding neighbours ≥ 0.6
                                                       to the grammar's words) → rewritten ask → grammar again
  │ still unknown, or more than one clause the grammar can't join
  ▼
       3 intent + slots                     2–5 ms     Create ML text classifier over ~45 intents (one per op plus
                                                       compound templates) + word tagger for slots (target phrase,
                                                       ratio, mm, count, person, time). Fills a template program.
  │ low confidence (< 0.8), or the template fails can()
  ▼
       4 planner                            200–800 ms Qwen3-1.7B/4B LoRA (MLX, 4-bit) or Foundation Models;
                                                       prompt = language card (~900 tokens) + state card (≤ 1,500)
                                                       + ask; output constrained to §4's JSON schema
  ▼
validate → run on a copy (preview) → gate → chips → ⏎ applies (one transaction)
```

**The gate** (from `Tools/loose-phrasing`, where it brought unsafe actions to 0):

- A change op (keep, unkeep, look, crop, heal, remove, stitch, export…) survives only if the ask's own words ask for a
  change of that kind.
- A program that copies a prompt example word for word is dropped.
- An empty or failing program is a one-line decline.

**Where each stage lives.**

| stage | where | today |
|---|---|---|
| 1 | page | `lumina-ask.js` |
| 2 | Mac, behind one bridge op | `lumina.normalize`; missing |
| 3 | Core ML, bundled | ~5 MB; missing |
| 4, Release | bundled 1.7B | ~1 GB; a size ruling is the owner's |
| 4, Debug | LM Studio (`SetsAskModel`) | today |

---

## 7. The event log

One append-only log per shoot. Undo, the state card and the eval data all come from it.

- **Where:** `<container>/shoots/<shoot>/ask-log.jsonl`, rotated at 5 MB, never synced and never uploaded.
- **What it holds:** handles plus a per-shoot table that maps each handle to a page id. No pixels and no paths in the
  events.

```jsonl
{"seq":41,"t":1790612400000,"kind":"ask","text":"crop her 4:5","card":"c9f2…"}
{"seq":42,"kind":"plan","of":41,"stage":4,"model":"qwen3-1.7b-lora@a1","ms":412,"program":{"v":1,"do":[…]}}
{"seq":43,"kind":"ask-back","of":42,"ask":"who: Priya or Arjun?","choices":["Priya","Arjun"]}
{"seq":44,"kind":"answer","of":43,"choice":"Priya"}
{"seq":45,"kind":"preview","of":42,"n":3,"say":"crop 4:5 · 3 photos"}
{"seq":46,"kind":"apply","of":42,"tx":"t17","label":"ask · crop 4:5 · 3","effects":[{"op":"crop","on":["p64","p66","p70"],"args":{"ratio":"4:5"}}],"inverse":[…]}
{"seq":47,"kind":"hand","what":"look","ids":["p66"],"keys":["crop"]}
{"seq":48,"kind":"undo","tx":"t17"}
{"seq":0,"kind":"card","hash":"c9f2…","text":"SCREEN\n…"}
```

**What reads it.**

- **Undo:** the page's undo list is a fold of `apply`, `undo` and `redo`. A reload rebuilds it from the log.
- **The state card:** a fold of the last `ask`, `plan`, `apply` and `answer` (the last result, the last person), plus the
  page's own state.
- **Eval rows:** each `ask` becomes one row: the card at that moment, the text, the program, and the outcome. The outcome
  is one of:
  - *kept*: applied, then no undo or hand edit of the same photos within 60 s;
  - *corrected*: a hand edit within 30 s;
  - *undone*;
  - *escaped*;
  - *answered*.

These rows measure the planner on real use. They are **test data**: the owner's rule is that shoots are test sets, not
training data. A row becomes training data only with the owner's yes, and then as text and handles only.

---

## 7b. Ask jobs: an ask never blocks the line

An ask becomes a **job** on ⏎ and the line is free at once. A job is one program (§4) with an id, a kind, a progress
fraction, a partial result and a state. The program's kinds are planned like this:

| kind | what it is | how jobs of this kind run together |
|---|---|---|
| **find** | a set, nothing changes (`view` of a `where`, `match`, `regions`) | in parallel with every other job |
| **view** | a temporary view (`tv`), a `count`, a `why` | in parallel |
| **layout** | the canvas arranged (`group`, `order`, `breaks`, `zoom`, `stacks`, `layout`) | the latest wins: a newer layout cancels an older one still running |
| **write** | a change (`keep`, `look`, `crop`, `move`, `join`, `split`, `export`…) | queued in the order asked; each is its own transaction, one ⌘Z each |

A program with a write is a write job. Its find and layout steps run inside the write job, in order. A find never waits
on a write. A write waits on the writes before it, so the second "keep the sharpest" sees the first one's keeps.

**The dock.**

- Each job is a chip in the dock (fable-dock-dnd's): the ask's words, then progress (`storefront · 40 %`). A write
  waiting its turn says `queued`.
- A click on the chip shows the job's result: a find's set, a view, or the photos a write touched. Esc on the chip
  cancels the job. A cancelled write has applied nothing.
- A finished job pulses its chip once. It replaces what the canvas shows only if that job is the one on screen (the last
  ask, or its chip was clicked). Otherwise the result waits on the chip.

**Partial results.**

- A find streams its set best first: SigLIP's scores as they come, then the checks that remove photos.
- The canvas shows the partial set, marked as partial (`so far`). The count settles when the job ends.
- A write applies only when its targets are settled, never on a partial set.

**Typing narrows.** Typing more while a find runs (the same words plus more) narrows that job: it filters the partial
set it already has instead of starting over. Different words start a new job, and the old one is cancelled only if it is
a layout.

**State and the log.** Every job is in the event log (§7): `job` (start, kind), `progress`, `partial` (the count only),
`done`, `cancel`, `fail`. A quit mid-job is found at the next open:

- an unfinished find or view is run again from the start;
- an unfinished write that applied nothing is offered again on its chip: `crop 4:5 · 3 photos · stopped · ⏎ runs it`;
- a Mac write that was cut short is reported as it was left, the way `SetsExportJournal` reports a cut-short export.

**The page side** lives in `lumina-canvas.js`: the queue (`jb*`: `jbAdd`, `jbKind`, `jbPump`, `jbCancel`, `jbResume`), the kind rule, the partial set and cancel.
`luminaCanvas.jobs()` lists the jobs, `.job(id)` shows one, and `.cancel(id)` cancels one. The dock draws the chips from
`jobs()`.

- The Save worker's exports (`wkJobs`) are in `jobs()` too, as `write` jobs labelled as the dock labels them (`save 3 ·
  Instagram`), so there is one row of chips. `cancel(id)` on one of them takes it off the queue (`wkCancel`) or stops it
  (`wkStop`).
- ⌘Z on a job that is queued or running does what its `cancel(id)` does, so Esc on a chip and ⌘Z agree.
- The chips are a row of their own under the top bar, apart from the Sort dock that appears only during a drag.

**As built (2026-12-03).** Only an ask that waits on the checked image match becomes a job; one answered at once runs
as before. Partial = the quick match's count (`partial`), because `lumina.match` has no progress stream yet. Job events
are a `luminaJobs` CustomEvent on window, not yet forwarded into plumbing's ask log. Unfinished jobs are kept per shoot
in `localStorage` (`lumina-ask-jobs:<shoot>`) and resumed when the shoot opens. A layout job is the signals pass of an
arranged step (`cvSigs`).

**Tests** (`Tests/web/canvas-jobs.mjs`):

- two finds at once both finish;
- a cancel leaves nothing changed;
- two layouts: the latest wins;
- two writes apply in order, and ⌘Z undoes the second, then the first;
- typing more narrows the running find, with no second job;
- a finished job that is not on screen doesn't take the canvas;
- ⌘Z on a running ask stops it; Save's queue is listed; unfinished jobs come back at the next open.

---

## 8. Worked programs

The scenarios run on the sample world. `Tools/askplan/examples.json` is the source: `node Tools/askplan/test.mjs` runs
every one and checks the result line. W1–W8 are the owner's scenarios.

### W1 · “storefronts, open their stacks”

```json
{"v":1,"do":[
  {"let": "s", "be": {"match": "storefront"}},
  {"op": "view", "on": "$s"},
  {"op": "stacks", "v": "open"}
]}
```

→ view 15 · stacks open. The image match finds the storefronts (found band); the canvas shows them, then every stack opens (ask-canvas-ops' `stacks`). One ⌘Z: both.

### W2 · “Priya in the gown, sharpest of each burst”

```json
{"v":1,"do":[
  {"let": "p", "be": {"where": {"all": [{"person": "Priya"}, {"looks": "gown"}]}}},
  {"op": "view", "on": "$p"},
  {"op": "keep", "on": {"best": "subject", "per": "stack", "in": {"where": {"is": "stacked"}, "in": "$p"}}}
]}
```

→ view 47 · keep 2. A named person and a look-alike phrase are two filters on one set. "Sharpest of each burst" keeps, as the grammar does today (`best` + `each`); singles are not bursts.

### W3 · “slideshow of these”

Context: `{"sel": ["p40", "p41", "p42", "p43", "p44", "p45"]}`

```json
{"v":1,"do":[
  {"op": "tv", "on": "@these", "kind": "strip"}
]}
```

→ strip of 6. A temp view (ask-temp-views' `tv`): the canvas stays as it was underneath; esc comes back to it. Not a change: no ⌘Z entry of its own.

### W4 · “crop 4:5 for Instagram”

Context: `{"sel": ["p40", "p41", "p42"]}`

```json
{"v":1,"do":[
  {"op": "crop", "on": "@these", "ratio": "4:5", "anchor": "subject"}
]}
```

→ crop 3. Crop is a look key (`crop:x,y,w,h/r`): the original is never touched. Anchor = the subject's mask (SetsMasks) so the crop keeps the person in frame.

### W5 · “heal the dust”

```json
{"v":1,"do":[
  {"op": "heal", "on": {"regions": "dust"}}
]}
```

→ heal 56 spots on 28 photos. Dust is a sensor's: LookDust finds it across the shoot, per body. 56 spots on 28 photos; under the Mac budget (200 photos), so no question first.

### W6 · “stitch these 3 into a panorama”

Context: `{"sel": "#pano"}` (the 3 upright frames of the rooftop run)

```json
{"v":1,"do":[
  {"if": {"count": "@these", "op": "=", "v": 3}, "then": [{"op": "stitch", "on": "@these", "proj": "auto"}], "else": [{"ask": "stitch which 3? select them, then ask again"}]}
]}
```

→ stitch 3 → n1. A guard in the program: three selected → stitch; anything else → one question. The result is a new item `n1` (made, linked to its 3 sources) placed after the last of them.

### W7 · “20 that tell the day, one per scene”

```json
{"v":1,"do":[
  {"let": "d", "be": {"spread": 20, "per": "scene", "key": "score", "in": {"where": {"not": {"focus": "behind"}}}}},
  {"op": "view", "on": "$d"},
  {"op": "set", "on": "$d", "name": "the day"}
]}
```

→ view 20 · set “the day” 20. `spread` takes one per scene first (9 scenes), then the next best of each in turn until 20. Focus-missed frames are left out first. A named set stays after the ask (`set`).

### W8 · “by the hour, only people”

```json
{"v":1,"do":[
  {"op": "view", "on": {"where": {"has": "people"}}},
  {"op": "breaks", "sec": 3600}
]}
```

→ view 63 · breaks 1 h. "By the hour" is the time axis (ask-canvas-ops' `breaks`, the page's ⌥− ⌥= steps), not a regroup: rows stay rows by time, an hour each.

### W9 · “keep the sharpest of each retake, warmer skyline, save”

```json
{"v":1,"do":[
  {"op": "keep", "on": {"best": "subject", "per": "stack", "in": {"where": {"is": "retake"}}}},
  {"op": "look", "on": {"match": "skyline"}, "key": "wb", "by": 400},
  {"op": "export", "on": "@kept", "as": "xmp"}
]}
```

→ keep 7 · wb +400 on 8 · export xmp 7. Three clauses, three steps, one transaction (compress-workflow D). "Save" = the Save step's sidecars for the keepers (export as xmp).

### W10 · “show me her best five”

Context: `{"cursor": "#person:Priya"}` (a photo of Priya alone)

```json
{"v":1,"do":[
  {"op": "view", "on": {"best": "score", "n": 5, "in": {"where": {"person": "@person"}}}}
]}
```

→ view 5. "Her" = the person in the cursor's photo (screen first). Never a guessed gender: names only.

### W11 · “compare the two sharpest of this burst”

Context: `{"cursor": "#stack:s2"}` (a closed 31-frame burst)

```json
{"v":1,"do":[
  {"op": "tv", "kind": "compare", "on": {"best": "sharp", "n": 2, "in": "@this"}}
]}
```

→ compare 2. `@this` on a closed stack is the whole stack. Compare takes 2–4.

### W12 · “crop these to a 50 mm look”

Context: `{"sel": ["p1", "p2", "p3"]}`

```json
{"v":1,"do":[
  {"op": "crop", "on": "@these", "fl": 50, "anchor": "subject"}
]}
```

→ crop 3. "mm" as a focal length: crop to the field of view of a 50 mm lens (24 → 50 = 0.48 of the width), centred on the subject. `can` refuses frames shot longer than 50 mm.

### W13 · “remove the cars”

```json
{"v":1,"do":[
  {"op": "remove", "on": {"regions": "object", "in": {"where": {"tag": "car"}}}}
]}
```

→ remove 3 cars (op missing: declines). Remove = generative fill on Vision's object masks: missing today (gap table). The program is valid; the op says it can't yet.

### W14 · “rescue the blown skies, tell me which are gone”

```json
{"v":1,"do":[
  {"let": "f", "be": {"where": {"all": [{"has": "sky"}, {"hi": "fixable"}]}}},
  {"let": "g", "be": {"where": {"all": [{"has": "sky"}, {"hi": "gone"}]}}},
  {"op": "look", "on": "$f", "key": "hl", "by": -60},
  {"op": "look", "on": "$f", "key": "dhz", "by": 15},
  {"if": {"empty": "$g"}, "then": [{"op": "say", "text": "none are gone"}], "else": [{"op": "view", "on": {"or": ["$f", "$g"]}}, {"op": "mark", "on": "$g", "word": "maybe"}]}
]}
```

→ hl −60, dhz +15 on 4 · view 7 · maybe 3. The owner's own rescue (Highlights −68 + Dehaze on DV, no sky mask): fixable skies get the global move; gone skies are shown beside them and marked maybe.

### W15 · “go through each scene and keep the best two, then a slideshow of the keepers”

```json
{"v":1,"do":[
  {"for": "r", "in": {"groups": "scene"}, "do": [{"op": "keep", "on": {"best": "score", "n": 2, "in": "$r"}}]},
  {"op": "tv", "kind": "strip", "on": "@kept"}
]}
```

→ keep 18 (2 × 9 scenes) · strip of 18. A loop over groups: the same as `best` with `per`, written the long way, which a small model may emit. Both give the same effects; the eval compares effects, not text.

### W16 · “lay out the people shots by person”

```json
{"v":1,"do":[
  {"op": "layout", "on": {"where": {"has": "people"}}, "by": "person", "lanes": true}
]}
```

→ layout 63 in 3 lanes. A layout op (missing): lanes, one per named person, time left to right; unnamed faces in a lane of their own.

### W17 · “crop her 4:5”

Context: `{"cursor": "#people:2"}` (a photo of Priya and Arjun)

```json
{"v":1,"do":[
  {"op": "crop", "on": {"where": {"person": "@person"}, "in": "@here"}, "ratio": "4:5"}
]}
```

→ asks “who: Priya or Arjun?”. Two named people on the cursor's photo: the program stops at `@person` and asks one line. Nothing applies until the answer.

---

### Jobs survive clicks (as built 2026-12-03)
Owner: "if i click any button while a prompt is running it stops the prompt". A running ask (the image match, the planner, the model's reading)
keeps running whatever the owner clicks or presses outside the line (a tile, a key-bar control, the dock, a step tab). Only Esc in the line or
the job chip's × cancels it; ⌘Z undoes and never cancels. When it finishes after such a click (`jbMoved`: a pointerdown or key outside the
line and the job chips since ⏎), its result does not take the view: the job is `parked` (jobs(): done, parked) and the line says "… · its chip
opens it"; `job(id)` goes back to Sort and shows it (a find's set, the planner's answer, the model's reading run as asked). With no click
meanwhile it shows itself as before. Test: `Tests/web/ask-click.mjs`.

### W18 · the owner's compound ask, one view (as built 2026-12-03)
“split by hour, separate out all mehendi or henna on hands from non and group them by similarity and rank by focus and overlay the focus squares and
subjects; I just wanna know what's in and out and the scores for each and just toggle them on and off”
- Read in `lumina-canvas.js` (`cpParse`, before the line's own parse) when two or more clauses are named: by the hour · separate / split / pull X
  (or Y) from the rest · group by similarity · rank by focus / sharpest first · overlay focus squares (AF point), subjects, scores.
- One canvas step: `arrange({groupBy:'hour', split:{ids,label}, alike:true, orderBy:'sharp', ov})`. Rows are each hour (the day leads on a
  shoot over several days), in before out; a stack goes where any of its frames goes; alike photos fold only inside one side of the split.
- The split is the image match, any of the words (one match per word, as `askMatchGo` does for "a, or b"). The view draws at once from what is
  known; the quick match fills the split in, the checked one corrects it (a `layout` job). Headless: first draw 20–37 ms, split filled
  57–256 ms with a 200 ms quick match on 240 photos (`~/LuminaEvidence/fable-canvas-planner/bench`).
- Overlays (`ovSet`, keys I / W / N, state `ov`, not saved): I the camera's AF point (Sony 0x2027 FocusLocation, 0x204A where missing, read by
  the core's `sonyMN`, carried by `readOne` as `af`), W the subject and face the Mac measured, N a score chip (focus, eyes). D was taken (finish row).
- The line's chip: “by hour · alike stacked · sharpest first · 4 mehendi / henna on hands · 5 not · AF point, subject, scores (I W N) · in place”.
- Test: `Tests/web/compound-view.mjs` (21 checks).

### Split or mark (as built 2026-12-03; replaces the temp-view rule)
Owner: "no query should hide what isn't relevant, just push to below and create divider so that the rails are separate, or if there are limited results
or results all over the place, then keep the main view and highlight". A find ends in one of two answers, `cvRule` (lumina-canvas.js) picking the first
rule that fires: 1 the words (on top / first / separate / split / below → split; mark / highlight / show me where → mark); 2 none → nothing; 3 at most one
screen of photos (`cvScreenN`) → mark; 4 ≥ 85 % of the shoot → mark; 5 ≥ 60 % of the time rows touched with ≤ 25 % of each → mark; 6 otherwise split.
The numbers are `CV_SCREEN`, `CV_MOST`, `CV_SPREAD_ROWS`, `CV_SPREAD_EACH`; current().rule and Debug's line name the rule.
- **Split** = `arrange({bands:[{name, ids, quiet}]})`: each band keeps the page's time rows for its photos (its rail starts again), a divider over each
  band with its name and count (a quiet band, "maybe", shows no count in Release), the rest as a last band, every photo once; a divider's click folds
  its band to bars and back; the cursor crosses bands in reading order. people-age's `groupBy:'tier', tiers:[{label, ids}]` is the same op.
- **Mark** = the main view as it was, the matches outlined (tile outline, gold), ⌘↓ / ⌘↑ jump between them, the count in the line.
- A ranked set ("best of this row", "sharpest first") keeps its ranked view and lands on the best. Explicit views ("one at a time", "side by side",
  bursts) are unchanged. Tests: `Tests/web/bands.mjs`, `compound-view.mjs` §3.

### Enter and leave (as built 2026-12-03)
An arrangement (bands, marks, the compound view) slides in one 220 ms ease-out move (`CV_MS`, the page's flipTake / flipPlay: rows and tiles
from where they were, new tiles fade in, gone ones fade out), the photo under the cursor stays at its height when the grid can scroll to keep it,
esc plays the same back; overlays an arrangement brings fade in after the slide (a stable delay, so a repaint never restarts them); reduced
motion swaps at once. The top band's divider says what it is and how many of the shoot ("people · 142 of 236"). Measured headless
(`~/LuminaEvidence/temp-view-polish/frames.json`): 408 photos enter / exit frame p95 16.7 / 16.8 ms; 5,000 photos 150 / 383 ms, the template
engine's whole-page resolve (support.js) and syncAx dominate, the same cost any 5k re-render pays (Sort speed's area). Open: tiles that slide in
before their thumbnail decodes show as gaps mid-slide; decode ahead of the move. Test: `Tests/web/view-motion.mjs`.

## 9. Data and eval

- **Seed set:** `~/LuminaEvidence/ask-planner/seeds.jsonl`. Asks written by hand, each with a program and the context it
  needs. Sources: the owner's real asks (`~/LuminaEvidence/ask-line/`, `Tools/loose-phrasing/eval.json` and
  `technical.json`), the `lumina-ask*.test.mjs` phrases, ask-phrasing's 43, and the scenarios above.
- **Expansion:** `node Tools/askplan/expand.mjs` grows the seeds to 3–5k with paraphrases, frames, typos, compounds and
  follow-ups.
- **Held out:** whole seed families are held out, so a paraphrase never leaks across. 300 rows carry `"split":"held"`.
- **Checker:** `node Tools/askplan/check.mjs` validates and runs each program on the sample world, and rejects invalid or
  empty results. With `--page` it also applies the programs the page can run today in headless Chromium, and compares
  what the canvas shows with the interpreter's count.
- **Eval:** `node Tools/askplan/eval.mjs --runner grammar|fm|lms|cmd|pred` gives step and program accuracy, validity, and
  unsafe changes. A Foundation Models baseline and a later Qwen3 LoRA (MLX) are compared on the same rows. See
  `Tools/askplan/README.md`.

---

## 10. Decisions this spec asks for

1. **One ⌘Z for view changes.** Today `cvApply` keeps view steps off ⌘Z (Esc walks back), while ask-canvas-ops' `cvRun`
   puts them on. Proposed: an ask's view changes are on ⌘Z as part of its transaction, and Esc still steps back. View
   changes made by hand keep today's rule.
2. **Names for people.** `person`, `@person` and `layout by person` need face prints and a "this is Priya" gesture. Vision
   has no face-identity API, so this means FeaturePrint on face crops, clustered: model work.
3. **The planner's size in Release.** A 1.7B model at 4-bit is ~1 GB in the app. The other option is Foundation Models
   only, with no download, which measured weaker and 4× slower in loose-phrasing.
4. **Made items** (`stitch`, `hdr`) are new photos in the shoot. They are written as files next to the sources (they are
   never originals) and shown in the source row, after the last frame used.
