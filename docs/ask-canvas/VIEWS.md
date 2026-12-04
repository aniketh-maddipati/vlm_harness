# Canvas views: the view spec

Status: phase 1, 2026-12-04. Code: `design/handoff/lumina-cull/lumina-views.js`. Tests: `lumina-views.test.mjs` (the
checker, the nearest valid view, compile, the rule table), `Tests/web/canvas-views-gallery.mjs` (≈40 views on a real shoot,
screenshots and a contact sheet in `~/LuminaEvidence/canvas-views/gallery/`). Spec: [SPEC.md](SPEC.md). Gaps: [GAPS.md](GAPS.md).

**What it is.** A temporary view the ask line composes on the Sort canvas, chosen for the question the way a chat picks a chart
or a diagram for an answer:

| ask | view |
|---|---|
| which is sharpest? | 2–4 side by side, sharpest first, focus peaks, the focus number on each |
| did I get every aunt? | clusters by person, a count on each |
| what's blown? | a grid of the blown ones, most clipped first, the clipping map, the % on each |

**Rules it keeps.**

- The model (phase 2) emits a **typed view spec**: JSON checked against the grammar below. Never HTML, never code. Every
  string a spec carries (a caption, a section name) is shown as text (`textContent`), cut to its length, angle brackets
  dropped. Nothing is fetched; nothing is evaluated.
- A view is **temporary**: one crumb, one ⌘Z (the arrangement, the elements, stacks open or not and the selection as they
  were), esc takes it away in one press, and a hand edit wins (a new arrangement by hand drops the view's overlays).
- It works **with AI off**: a small rule table (`fromText`) turns typed phrases into the same specs. Nothing is labelled AI.
- Motion: lumina-motion.js's springs (snap for overlay words, staggered; the arrangement's own slide), a short fade without it.
  No timings of its own.

---

## 1. The grammar

```
View      := { "v":1, "layout":Layout, "on"?:On, "only"?:Only, "group"?:Group, "order"?:Order, "dir"?:"asc"|"desc",
               "n"?:1..500, "overlays"?:[Overlay…], "caption"?:"≤ 60 chars", "sections"?:[Section…] }
Layout    := grid | strip | compare | pairs | timeline | clusters | big
On        := shown | all | these | kept | unkept | here | {"ids":[id…]}       default: shown (compare: these when 2+)
Only      := blown | soft | sharp | people | eyes-shut | kept | unkept | stacked
Group     := moment | burst | person | lens | hour | place
Order     := time | sharpness | faces | score | clipped                        default: time (compare: score, only blown: clipped)
Overlay   := flaws | peaks | clipping | count | caption | histogram | why
Section   := {"name":"≤ 40 chars", "ids":[id…], "fold"?:bool}                 1 to 8; named, collapsible (the band divider folds)
```

`LuminaViews.SCHEMA` is the same as a JSON schema (`additionalProperties: false` everywhere), for constrained decoding.

### Primitives

| primitive | what it is on the canvas | carried by |
|---|---|---|
| layout **grid** | the set as Sort's grid, in the view's order (one row) or by time | `cvArrange({ids, groupBy:'none', orderBy})` + the step's own order (`_vwOrd`, read by `cvOrd`) |
| layout **strip** | at most 12 in one row, in order | as grid, `n ≤ 12` |
| layout **compare** | 2–4 large, side by side, on the right half; the canvas narrows | the `compare` element (`CV_ELEMS.compare`) |
| layout **pairs** | the best two of each burst (or moment), one band per pair, ≤ 8 | `cvArrange({bands})` |
| layout **timeline** | bands by hour (or moment), in time order | `cvArrange({bands})` |
| layout **clusters** | one band per group, ≤ 8 (the smallest join "the rest") | `cvArrange({bands})` |
| layout **big** | one large photo with a filmstrip beside | the page's temporary view (`tvOpen('strip')`) |
| group **moment** | photos in one row, each ≤ 30 s from the one before (lumina-core's `MOMENT.gap`; no FeaturePrint here) | compile |
| group **burst** | the camera's stacks (`data.G`) | compile |
| group **person** | **by faces seen** (no one · one · two · 3+) until names exist; the line says "no names yet: by faces" | compile (SetsTags `faces`) |
| group **lens** · **hour** · **place** | the lens; the hour; the page's scene rows (no GPS: "places by scene") | compile |
| order **sharpness** · **faces** · **score** · **clipped** · **time** | the page's measure (`sharp`), Vision's face count, `LuminaAsk.pickScore` (the first pass's score), lumina-measure's clipped % | compile |
| overlay **peaks** | where the photo is sharp, painted on it (lumina-measure's peak mask, cyan) | the `view` element |
| overlay **clipping** | highlights at 250+ red, shadows blue (lumina-measure's clip mask) | the `view` element |
| overlay **histogram** | a 32-bin luminance histogram, bottom left | the `view` element |
| overlay **why** | one word for the photo's place in the order ("focus 95", "8.4 % clipped", "3 faces", "14:41") | the `view` element |
| overlay **flaws** | the judged words that are faults (focus missed, eyes shut, blown), else the page's (clipped %, soft) | the `view` element |
| overlay **count** | a pill on each band's divider ("12 photos") | `pill` elements at `band:k` |
| overlay **caption** | one line on the first band or photo | a `caption` element |
| **sections** | named bands, each folds on its divider's click | `cvArrange({bands})` |

Pixel overlays (peaks, clipping, histogram, why, flaws) go on the first 24 photos of the view (`LIMIT.draw`); each is measured
once from the photo's own preview (`LuminaMeasure.measure(img, 360, {masks: true})`), two at a time, cached per photo.

### Composition: what goes with what

| rule | invalid example | nearest valid view |
|---|---|---|
| unknown key, layout, group, order, only, overlay | `{layout:'mosaic', html:'…'}` | dropped; layout → grid |
| group **or** sections, not both | `{group:'hour', sections:[…]}` | sections win |
| compare / strip / big take no groups | `{layout:'compare', group:'lens'}` | clusters by lens (sections: joined into one set) |
| clusters need a group or sections | `{layout:'clusters'}` | group moment |
| compare takes 2–4 | `n:9` / `n:1` | the first 4 / one large |
| a strip takes ≤ 12 | `n:40` | 12 |
| a timeline is in time order, by hour or moment | `order:'sharpness'` / `group:'lens'` | grid by hour, sharpest first / clusters by lens |
| pairs come from bursts or moments, in time order | `group:'lens'` / `order:'score'` | clusters by lens / order dropped |
| big shows words only | `overlays:['peaks']` | peaks dropped |
| a count goes on groups | `{layout:'grid', overlays:['count']}` | count dropped |
| the caption overlay needs caption text | `overlays:['caption']` with no caption | dropped |
| ≤ 8 sections | 9 | the 8th and later join "the rest" |
| n 1–500, caption ≤ 60, names ≤ 40, ids ≤ 2,000 | | clamped / cut |

`validate(spec)` refuses and says why in a few words; it changes nothing. `nearest(spec)` repairs in the order of the table and
lists each repair (`fixed`); it always returns a valid view, `{v:1, layout:'grid'}` at worst (not an object, an array, a
string of HTML). The gallery's last two views show it.

An empty view (nothing blown, no eyes shut) changes nothing and says so: "no photos blown · nothing changed".

---

## 2. How a view maps onto the program and the elements

A view is **one canvas op**, `{op:'vw', spec}` in `CV_OPS` (target none, `change:false`, `cost:'view'`), so a SPEC.md program
carries it like any op and `cvRun` puts it in the ask's one ⌘Z:

```json
{"v":1,"do":[ {"op":"vw","spec":{"v":1,"layout":"compare","on":"these","order":"sharpness","overlays":["peaks","why"]}} ]}
```

- It overlaps SPEC's `tv` and `overlay` ops and replaces neither: `tv` stays the page's own temporary views; `vw` composes the
  page's arrangement (`cvArrange`: bands, ids, order), its elements (`compare`, `pill`, `caption`) and one new element kind,
  `view` (the pixel overlays).
- `on` reuses SPEC's references: `these` = the selection, else the cursor's stack; `here` = the cursor's row; `shown` = what
  the canvas shows (`@screen`); `kept` = `@kept`; `{ids}` = a set the program found (`$name` resolved to ids).
- `only` is a small fixed subset of SPEC's `Pred` (`is:soft`, `hi:blown`, `has:people`, `eyes:shut`, `is:kept`, `is:stacked`).
  A program that needs a richer set finds it first and passes `{ids}`.
- `group` adds **person**, **moment** and **place** to `cvArrange`'s groupings through bands; `order` adds **faces**, **score**
  and **clipped** (GAPS: `group` hour/person/place, `order` score/faces were missing).
- The `el` elements (`docs/ask-canvas/CATALOGUE.html`) are untouched: a view's elements have ids `vw-…`, so esc and ⌘Z on a
  view leave the asker's other elements where they are.

**One undo entry** per view: `{els, cv, unf, sel}` as they were. ⌘Z restores all four (`cvRestore` rebuilds the rows).
**Esc** (`vwEsc`, first in `escBack`): the view's elements go, its arrangement steps back, stacks and the selection come back.
**A hand edit wins:** each frame the `view` element checks that the arrangement on screen is still the view's step (`_vw`); a
new arrangement by hand (a group, a move, a find) drops the overlays and leaves the hand's arrangement.

### The hook (lines outside lumina-views.js)

| file | lines | what |
|---|---|---|
| `Lumina Sets v12.dc.html` | 2 | `<script src="./lumina-views.js">` after lumina-canvas.js; `vwGo(a)` before `cpGo(a)` in `askGo` |
| `lumina-canvas.js` | 4 | `escBack`: `vwEsc` first · `elNode`: a kind with `node()` draws itself · `elPlaceAll`: a kind with `place()` places itself · `cvOrd`: a step with `_vwOrd` keeps its ids' order |

lumina-views.js installs itself by wrapping `LuminaCanvas.install`: it adds `CV_OPS.vw`, `CV_ELEMS.view` and five methods
(`vwRender`, `vwGo`, `vwEsc`, `vwCur`, `vwWorld`), refusing a name the page already has.

---

## 3. Choosing the view (phase 1: a rule table; phase 2: the planner)

`fromText(text, {these, last})` reads only asks that **name a view**; everything else (finds, keeps, the time axis, "slideshow
of these", "the bursts") is the line's and returns null. Light spelling first (wich, sharpst, whats, blwon, side-by-side).

| the ask names | view |
|---|---|
| which … sharpest / in focus / crispest | compare · sharpness · peaks, why |
| which … best / keeper | compare · score · why, flaws |
| blown / clipped / overexposed (no keep / fix / remove) | grid (clusters with "by …") · only blown · clipped · clipping, why |
| did I get every … / everyone …? / who's in / by person | clusters · person · count |
| eyes shut / blinks (a question) | grid · only eyes-shut · flaws |
| which / what's soft / blurry / out of focus | grid · only soft · sharpness asc · peaks, why |
| most faces / group shots | grid · faces · why |
| pairs / near duplicates / retakes side by side | pairs · burst · why |
| side by side / compare | compare (with nothing chosen: **a question**, "side by side: which ones?" · the best 4 here · the sharpest 4 here) |
| timeline / over the day / hour by hour / how the day went | timeline · hour · count |
| big frame / filmstrip | big |
| show … by lens / person / moment / place / burst / hour | clusters · that group · count ("by the hour" alone stays the time axis) |
| focus peaks / clipping / histograms (show, with, add) | grid · those overlays |

Modifiers in the same ask: these / the keepers / everything / this row → `on`; top N, N best, just N → `n`; with peaks /
clipping / histograms / flaws / scores / counts → `overlays`.

**Follow-ups** change the last view and keep the rest: "add histograms too", "now by lens", "as a grid", "side by side
instead", "one at a time", "more" / "less", "just 2", "sharpest first instead", "reverse", "no overlays".

**The reply line** is compile's `say`, numbers first: "4 photos · side by side · sharpest first · DSC08256 sharpest · focus 95";
"22 photos blown · a grid · most clipped first · DSC08188 most clipped · 8.4 %"; "4 groups by faces · 236 photos · no names
yet: by faces".

**Phase 2** (after P1's one-call planner): the planner returns `{program, reply, view?}`; `view` goes through `nearest` before
anything draws, so a planner that emits a bad view still draws the nearest good one and the eval counts the repair.

---

## 4. Open

- **Names.** `group: person` is by face count until face prints and naming exist (SPEC §10.2). The spec does not change when
  they do: `person` becomes one cluster per name, with the unnamed in their own.
- **Moments** here are by time gap only; the core's moments also need the FeaturePrint distance (`lumina.near`).
- **Place** is the scene row: no GPS or place names yet.
- **Overlays in the one-at-a-time view** (big): the page's temporary views hide the element layer; words only there.
- **The hand path.** A view is reached by typed phrases with AI off; no key opens one yet (V is the burst pass).
