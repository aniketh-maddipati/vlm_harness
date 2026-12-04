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
| New | timeline: `add` `drop` `trim` `reorder` `speed`; branches: `branch` `use` `fold`; audio: `song` `sync` `mute`; look: `grade`; text: `caption`; preds `sound` `light` `says`, `is:log` · `is:used` · `is:unused` |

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
| `grade` | shots | `toward` word, or `delta` look string, or `like` a shot; `n` 1–6 | grade candidates: n look-string deltas side by side, ⏎ takes one |
| `look` | shots | `key`, `by` · `to` · `auto` | one look key, as on Stills (only when the ask gives a number) |
| `mask` | shots | `follow` shape, then `key`+`by` or `toward`+`n` | Skim's Follow (a shape followed through the clip) and a look inside it |
| `caption` | shots | `from` speech·text, `text`, `style` plain·title·lower | captions from the transcript, or a typed line |
| `export` | — | `as` fcpxml·mp4·stills, `name` branch | writes the statement shown |

`toward` words: warm · cool · bright · dark · punchy · flat · faded · filmic · natural · tealorange · bw · moody · clean.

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
   words (*the waves crashing* ≡ *waves crashing*). It inlines `let`. It compares `cant` and `ask` by kind, not wording.

## Not built yet

The page has no Statement (timeline) or grade panel yet. These ops are a contract with no interpreter. `vlang.mjs`
validates against them, and the eval measures planners against them. Wiring them into the page comes later, once the
timeline and grade panel exist and the Skim page is free (a page worker, then live testing).
