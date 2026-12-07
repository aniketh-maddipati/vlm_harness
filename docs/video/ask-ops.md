# The video ask line: ops

A typed phrase becomes one short program, the same way it does on Stills (`docs/ask-canvas/SPEC.md` §4). The video
vocabulary extends that language instead of forking it. It keeps the same grammar (`let`, `for`, `ask`, `cant`, the
expression heads), the same budgets and the same rule that one ask is one transaction with one ⌘Z.

- Schema: `Tools/videoeval/ask/ops.json` (machine-readable, the source of truth).
- Validator and canonical form: `vlang.mjs`.
- Measured: `Tools/videoeval/ask/README.md`.

## Three nouns

- **Moment**: a clip, or a range of one: (clip, in, out). Every find returns moments. A search that hits part of a clip
  returns that part, not the whole clip.
- **Statement**: the timeline. It holds shots on lane 0, layers on lanes 1 and up, songs on audio lanes, and branches.
  `@timeline` is the statement being shown.
- **View**: what the grid shows (query, arrangement). `view`, `order`, `group` and `tv` change only the view.

## What comes from where

| | ops / words |
|---|---|
| Stills, unchanged | `view` `order` `group` `tv` `keep` `look` `copylook` `count` `say`; exprs `where` `match` `best` `spread` `edge` `and` `or` `minus`; preds `is` `has` `part` `time` `day` `person` `place` `tag` `body` `num` |
| Stills, extended | `match` + `aspect` (frame · sound · speech · motion · any); `mark` + `cut`; `mask` + `follow` (a followed shape instead of photo regions); `export` as `fcpxml` · `mp4` |
| Skim's ask words | `mark` (maybe / cut / none), preds `take` (best · other · any), `motion` (shake · pan, now + steady · walk · fast · still · drive), `is:accidental` · `is:slowmo` · `num dur` |
| New | timeline: `add` `drop` `trim` `reorder` `speed`; branches: `branch` `use` `fold`; audio: `song` `sync` `mute`; look: `grade`; text: `caption`; layers (the Viewer's Outline): `outline` `follow` `erase` `front` `matte`; preds `sound` `light` `says`, `is:log` · `is:used` · `is:unused` |

## The ops

| op | on | args | does |
|---|---|---|---|
| `add` | moments | `at` end·start·here, `lane` 0–8, `to` branch | puts the found moments on the statement (lane 0 = the story) |
| `drop` | shots | | takes shots off the timeline; clips stay |
| `trim` | shots | `to` moments·beats, or `sec` + `keep` head·middle·tail·best | trim to the candidates (the found moments), to the beat, or to N s |
| `reorder` | shots | `by` key, `dir` | reorders shots on the timeline |
| `speed` | shots | `x` | 0.5 = half speed |
| `branch` | — | `name`, `from` | a parallel statement copied from the one shown (or from `from`), then shown |
| `use` | — | `name` | shows main or a branch |
| `fold` | — | `name`, `v` adopt·drop | folds a branch away: it becomes main, or it is dropped |
| `song` | — | `name`, `lane` 1–8, `pin` bars·shots, `to` branch | song X on audio lane N; `bars` = cuts follow the music, `shots` = music follows the cuts |
| `sync` | clips | `by` sound·time | lines up their audio (waveform, or clock) |
| `mute` | shots | `v` | mutes (or unmutes) a shot's own sound |
| `grade` | shots | `toward` word or up to 3 words, or `away` word, or `delta` look string, or `like` a shot; `zone` sh·mid·hi; `n` 1–6 | grade candidates: n look-string deltas side by side, ⏎ takes one. *less teal in the shadows* → `away: tealorange, zone: sh`; *match the first shot* → `like: {edge: first, in: @timeline}` |
| `look` | shots | `key`, `by` · `to` · `auto` | one look key, as on Stills (only when the ask gives a number) |
| `mask` | shots | `follow` shape, then `key`+`by` or `toward`+`n` | Skim's Follow (a shape followed through the clip) and a look inside it |
| `outline` | the frame shown | `what` person·thing·subject·sky·background·people·none, `n` 1–40, `where` left·right·middle·top·bottom·biggest·smallest, `match` | picks a layer of the frame in the Viewer: the nth of that kind in the list, the one at that place or of that size, or the thing of that name (*the plant* → `what: thing, match: plant`). `none` lets go of the pick. Changes nothing |
| `follow` | the pick | `v` (default true) | follows the pick through the clip; `v: false` stops. Changes nothing |
| `erase` | the pick | | removes the picked thing through the clip (the Viewer's Remove) |
| `front` | a layer that touches the pick | `what`, `n`, `where`, `match` as `outline`; `v` (default true) | that layer stays in front of the removal; `v: false`: it goes too. Changes nothing by itself |
| `matte` | the followed pick | | saves its matte |
| `caption` | shots | `from` speech·text, `text`, `style` plain·title·lower | captions from the transcript, or a typed line |
| `export` | — | `as` fcpxml·mp4·stills, `name` branch | writes the statement shown |

`toward` / `away` words: warm · cool · bright · dark · punchy · flat · faded · filmic · natural · tealorange · bw · moody · clean ·
golden · calm · soft · crisp. A list (*golden and calm*) is a set: canon sorts it. The grade panel (Skim) turns each op into
candidates with `Component.gsCands(op, look)`; the word → slider table is the grade panel's.

## Choosing between two right answers

Exact-program scoring needs one gold form per ask. These rules pick it, and they are the planner's rules too:

1. A word that names a predicate value is that predicate: *walking* → `motion:walk`, *hear the waves* → `sound:water`,
   *golden hour* → `light:golden`. Anything else goes into `match` (*waves*, *the boat*); with *hear* or *sound* it is
   `aspect: sound`, and with *talk about* it is `aspect: speech`. A quoted phrase someone says is `says`.
2. Vague look words (*warmer*, *moodier*, *a film look*) are `grade toward`. `look key/by` is used only when the ask
   gives a number.
3. After `add`, a step without its own target (*then trim them*, *and caption them*) acts on `@last`, which is what was
   added.
4. With no target, a timeline step (`trim`, `grade`, `caption`, `mute`) acts on `@timeline`. `sync` with no target acts
   on `@all`.
5. Branch names are written only when the ask names one. A song is named only from the library. With no song named,
   the program asks.
6. Canon (`vlang.canon`) fills defaults and sorts keys. It reduces a `match` or `follow` phrase to its sorted content
   words (*the waves crashing* ≡ *waves crashing*), `outline` / `front`'s `match` too. It inlines `let`. It compares
   `cant` and `ask` by kind, not wording. A model's near-miss for an enum word is read as the enum's own before it is
   validated or compared (`ops.json` `canon.alias`, `vlang.alias`: `where` *center* → *middle*, *largest* → *biggest*).
7. The state card ends with `VIEW`: `Edit · one clip, its frame on show` or `Reel · the clips and the timeline`
   (`prepare.mjs`). In Edit a bare *erase it* is the picked thing (`erase`); in the Reel it is clips (`drop`). The page's
   hook must write the same two lines.

### Layers (the Viewer's Outline)

The five layer ops take no `on`: they act on the frame the Viewer shows. A thing in the frame is a layer; shots and
clips are still the timeline's and the grid's.

- **L1. Remove a thing.** *Remove / erase / take out / get rid of / heal out* + a thing in the frame is `outline` then
  `erase`: *remove the guy on the left* → `[{op: outline, what: person, where: left}, {op: erase}]`. The same verbs +
  shots / clips / *this one* / *from the timeline* stay the timeline's `drop` (*remove the dog clips from the edit*,
  *take this one off*). The same verbs + *it* / *that* alone, with nothing named and said of the frame, are
  `[{op: erase}]`: the pick. (On the Reel, `surface: 'timeline'`, *it* / *that* is the shot under the playhead: `drop`.)
- **L2. Keep it in front.** *Keep X in front*, *but keep the plant*, *not the plant* after a removal is `front`
  (`v` true); *take the bag too* is `front v: false`. Without *but*, *in front* or a removal before it, *keep the plant
  clips* is still `keep`.
- **L3. Pick a thing.** *Outline / select / pick / grab / mask* + a thing is `outline` alone. *Let go* / *deselect* /
  *clear the outline* is `outline what: none`. *Find / show me the plant* is still `view`.
- **L4. Follow.** *Follow / track it* is `follow`; *stop following* is `follow v: false`. `outline` + *through the
  clip* is `outline` then `follow`, and so is *follow / track* + a thing (*follow the dog* →
  `[{op: outline, what: thing, match: dog}, {op: follow}]`).
- **L5. A look on a thing is `mask`.** A look word or number said of a thing (*warmer on the person*, *lift the sky by
  0.3*, *follow the dog and warm it up*) stays `mask`, as rule 2 has it; `follow` there is the thing as said.
- **L6. Which layer.** People words (*person, guy, man, woman, girl, boy, kid, someone, him, her*) → `what: person`;
  *everyone* / *the people* → `people`; *the subject* / *the main thing* → `subject`; *the sky* → `sky`; *the
  background* → `background`; any other noun → `what: thing` with `match`. Ordinals (*the second person*, *person 2*)
  → `n`; *on the left / right / top / bottom*, *in the middle* → `where`; *the big one* / *biggest* → `biggest`; *the
  small one* → `smallest` (*the big one*, with no noun, is `what: thing, where: biggest` and no `match`). *It / that*
  is the pick and names no layer; *him / her* after an `outline` in the same ask is that pick too (*select the guy and
  follow him* → `outline`, `follow`).
- **L7. The matte.** *Save the matte* / *export the mask* → `matte`.

## Wiring the rules path (for the timeline and grade workers)

The rules planner ships first: `Tools/videoeval/ask/rules.mjs` `plan(ask, ctx)` → a program, or null. It takes under
1 ms and gets 81.0 % of the 121 held-out asks exactly right (2026-12-07, with the layer families: 20 / 20 of the layer
asks and 7 / 7 of the asks that only sound like one; the 94 older held-out asks are unchanged at 75.5 %). The layer
phrases are read unless `ctx.surface` is `'timeline'`: the Reel's line plans exactly as it did, and the Viewer's line
calls `plan(ask, {surface: 'viewer', …names})` (any surface but `'timeline'`, or none). By what the 94 older asks need:

| needs | held-out asks | rules exact |
|---|---|---|
| the grid (today's Skim) | 51 | 38 |
| a timeline | 31 | 26 |
| a grade target | 12 | 7 |

26 of the 94 use `match` (moment search).

The page interprets the program; the planner never touches page state. Rules and models emit the same programs, so a
model can replace the planner behind `plan` later without touching the interpreter.

**1. Names.** Before planning, the page calls `setCard({people, places, songs, branches, bodies})` with its own names:
tags, the song library and the branch names. `rules.mjs` holds the eval's card until then. Song names are also
clause breaks ("…, lofi on lane 2"), so the song list must be complete.

**2. Clip records.** Predicates read fields on records the page already builds for the ask line (`askItems` in
`Lumina Skim v3.dc.html`). A field that is `null` means "not measured", and the step declines in one line, as Skim's
words do today.

| predicate | field | status |
|---|---|---|
| `num dur` / `fps`, `is:slowmo`, `is:accidental`, `take`, `motion` (shake · pan), `mark`, `day` / `time` / `part` | `dur` `fps` `accidental` `take` `motion` `pan` `mark` `date` | in askItems today |
| `light`, `num sharp` | `ev`, `sharp` | measured today; light needs a word mapping (`ev` + clock → golden / blue / night) |
| `is:log` | `gamma` | in askItems today |
| `is:used` · `is:unused` | `used`: the clip has a shot on the Statement shown | new, from the timeline |
| `motion` steady · walk · fast · still · drive | SkimShake's track | new words over an existing measure |
| `sound`, `num loud` | the sound classifier's labels per second, loudness | new (`sounds.swift` is the eval's version) |
| `says` | the transcript | new (on-device speech) |
| `person`, `place`, `tag`, `body`, `num faces` | tags, metadata body name, face count | partly new |

**3. The Statement.** The minimum the ops need:

```
{ name, shots: [{id, clip, in, out, lane, speed, mute, look}],
  songs: [{name, lane, pin: 'bars'|'shots', at}],
  branches: {name → Statement}, shown }
```

- `@timeline` is the shots of the Statement shown.
- `@last` is what the step before touched, so `add` must return the shot ids it made.
- `@here` is the playhead.
- `@these` is the selection.
- `@this` is the clip under the cursor.

**4. Each op, and what it needs from the page:**

| op | needs |
|---|---|
| `view` `order` `group` `tv` `keep` `mark` `count` `say` | today's grid (Skim's ask line already does view and mark) |
| `add` `drop` `trim` `reorder` `speed` `mute` | shot edits on lane 0+. `trim to: moments` needs the match's ranges kept on the shot; `to: beats` needs the song's beat grid |
| `branch` `use` `fold` | a Statement copy per branch, a switch, and adopt / drop |
| `song` `sync` | audio lanes and a song library; `sync by: sound` needs waveform alignment |
| `grade` `look` `copylook` | the grade panel. `grade` shows n look-string candidates side by side, and ⏎ takes one. The `toward` word → look-string table belongs to the grade worker (slider maths is not this doc's) |
| `mask` | Skim's Follow (`lumina.video.follow` / `matte`, built), then a look inside the matte |
| `outline` `follow` `erase` `front` `matte` | `window.luminaCanvas.outline` on the Skim page (`do / can / run / state / program`): the op table with these names runs a program's layer steps on the Viewer's layers; `state()` → `{layers: [{id, name, kind, n, box, area, picked, front}], picked, follow}` is what `n` and `where` are resolved against; `match` is the layer the Mac says the word names (`lumina.video.layerNames`, the bridge's `skimLayerNames`: the bundled image match on each layer cut from the frame; docs/masking/OUTLINING.md "Names" has the numbers), and a build without the match models asks for a place or a number. `can` declines a step in one line (no such layer, nothing picked, nothing followed); the ask line waits for the layers and the name before it declines |
| `caption` | `from: text` needs a text layer; `from: speech` needs the transcript |
| `export` | `fcpxml` is Skim's Final Cut file (built); `mp4` needs a render |
| `match` (any op's target) | a host call that returns moments (clip, in, out) for (phrase, aspect). Until it exists, the step declines: "moment search isn't on this Mac yet". `moments.py` measures SigLIP 2 + VLM verify for it |

**5. One ask is one transaction.** Snapshot the Statement, the marks and the view before the first step; one ⌘Z
restores all three. A step that declines stops the program, and the steps before it are undone.

**6. Checks.**

- `node Tools/videoeval/ask/phrases.mjs --split held` lists phrase → program → what should be visible (`page_now` =
  runs on today's grid). This is the live checklist.
- Once the interpreter exists, score execution match: the program run on fixture Statements and compared by the
  Statement that results, not by program text.
