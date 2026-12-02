# Loose phrasing → the ask line's own steps (research, 2026-12-02)

Owner's goal: "funnel any ask into some meaning and execute only if meaningful, its not another chat
gpt". A phrase either becomes ask-line steps (chips that can be seen and undone) or is declined in one
short line. Never prose.

**Answer.** A small local model in front of the grammar, behind a validator, can do this safely.
Unsafe actions: 0 for every candidate behind the validator.

- **Qwen3-4B-Instruct-2507 (MLX 4-bit, LM Studio)** is clearly the better model. On the held-out
  half it takes the right action on 26–27 of 39 phrasings (Apple's model: 16–17) at ~0.25 s per
  phrase (Apple's: ~1.1 s). It costs a 2.3 GB download and ~4 GB of memory while loaded.
- **Apple Foundation Models** needs no download and runs in the OS, but it is weaker and 4× slower.
- **Neither is good enough to apply anything unseen.** Use the model's answer as the line's own
  words (tab to take, ⏎ to run). It runs only when the grammar can't read the phrase.
- **First, fix the grammar misreads** listed at the end: they happen today with AI off.

## Design (what was tested)

```
phrase ─► grammar reads it with no unknown word? ── yes ─► chips as today (0 ms)
                     │ no
                     ▼
          model → {steps: [grammar phrases], cant: ["what no word covers"]}
                     ▼
          validator (no model, JS beside lumina-ask.js):
            · each step must parse with no unknown word, else it becomes a decline
            · repair (optional): one retry naming the unknown words, only for answers that failed
            · a "can't" the grammar reads in full is dropped (cf)
            · keep / drop / best / a look survives only if the person's own words ask for a change (gate)
            · a step that copies a prompt example is dropped
                     ▼
          shown as the line's own words + "can't do X yet" in one short line
```

## Eval

`eval.json`: 96 loose phrasings, made of 79 that should produce an action (some partial: do part,
decline the rest) and 17 traps that must be declined. Groups: owner 5 (Landmark A, the coffee essay,
the chain, the owner's long sentence, 300 fast), synonym 20, negation 7, time 11, count 5, scene 8,
canvas 9, look 5, chained 4, partial 5, traps 17.

- Answers are compared as parsed statements, merged across steps. "Everything" and "photos/shots"
  are ignored because they change nothing.
- Grammar: `lumina-ask.js` with the quality words (`claude/ask-quality-dev`), on a made-up shoot
  (`ctx.mjs`: 3 days, 3 bodies, 2 lenses, 17 Vision tags, 4 words read).
- **Held out** is the odd-numbered half. The synonym list, the gate words and prompt v3 were written
  looking only at the even half, and v3 was checked for held phrasings and words.

Columns:

- **action ok**: the right steps, with a decline said exactly when part of the ask can't be done.
- **declined ok**: a trap gets no steps and is named.
- **meaning**: the right steps, ignoring the decline text.
- **unsafe**: a keep, un-keep, best or look that no accepted answer has.

## Numbers (M4 Pro, 24 GB, macOS 27; greedy; one request per phrase)

All 96 (79 action, 17 decline):

| candidate | action ok /79 | declined ok /17 | meaning /96 | unsafe | p50 / p95 ms | memory |
|---|---|---|---|---|---|---|
| grammar as typed (AI off today) | 16 | 17 | 33 | 0 | 0 | — |
| synonym list, no model | 38 | 10 | 57 | 0 | 0 | — |
| Apple FM, free text, no validator rules | 22 | 10 | 51 | **6** | 1074 / 1229 | ~1.4 GB in the OS's inference service |
| Apple FM + cf + gate | 31 | 13 | 55 | 0 | 1074 / 1229 | same |
| Apple FM + repair + cf + gate | 33 | 13 | 57 | 0 | 1087 / 2429 | same |
| Apple FM, prompt v3 + cf + gate | 35 | 13 | 56 | 0 | 1353 / 1539 | same |
| Apple FM, schema of grammar words only | 1 | 2 | 5 | **27** | 2782 / 4896 | same |
| Qwen3-4B, JSON schema, no rules | 47 | 10 | 62 | 1 | 233 / 335 | ~4.0 GB (LM Studio worker, 8k ctx, parallel 4) |
| Qwen3-4B, free JSON + cf + gate | 47 | 12 | 64 | 0 | 197 / 284 | same |
| Qwen3-4B, schema + cf + gate | 47 | 10 | 62 | 0 | 233 / 335 | same |
| Qwen3-4B, "think" field + cf + gate | 42 | 9 | 58 | 0 | 874 / 1356 | same |
| Qwen3-4B, schema + repair + cf + gate | 48 | 11 | 65 | 0 | 243 / 663 | same |
| **Qwen3-4B, prompt v3 + cf + gate** | **58** | **13** | **73** | **0** | 267 / 371 | same |
| Qwen3-4B, prompt v3 + repair + cf + gate | 58 | 13 | 74 | 0 | 275 / 693 | same |

**Held-out half only** (39 action, 9 decline). This is the number to trust:

| candidate | action ok /39 | declined ok /9 | meaning /48 |
|---|---|---|---|
| grammar as typed | 6 | 9 | 15 |
| synonym list | 8 | 6 | 21 |
| Apple FM + cf + gate | 16 | 7 | 28 |
| Apple FM + repair + cf + gate | 17 | 7 | 29 |
| Apple FM, prompt v3 + cf + gate | 14 | 8 | 26 |
| Qwen3-4B, schema + cf + gate | 26 | 5 | 34 |
| Qwen3-4B, schema + repair + cf + gate | 27 | 6 | **38** |
| Qwen3-4B, prompt v3 + cf + gate | **27** | 6 | 34 |

Per group (all 96, exact), Qwen v3 + cf + gate: owner 3/5, synonym 17/20, negation 5/7, time 8/11,
count 3/5, scene 4/8, canvas 9/9, look 4/5, chained 3/4, partial 2/5, traps 13/17.

Full tables: `results/table-all.tsv` and `results/table-held.tsv`. Every answer is in
`results/*.jsonl`. `results/` is not committed: the 2026-12-02 run is in
`~/LuminaEvidence/loose-phrasing/results-hotdev-2026-12-02`; a new run writes `results/` here
(to score the old run: `ln -s ~/LuminaEvidence/loose-phrasing/results-hotdev-2026-12-02 Tools/loose-phrasing/results`).

Qwen3-4B-Instruct-2507 has no thinking mode; the "think" row is a short reasoning field in the JSON
before the steps. Download and load: 2.28 GB from lmstudio-community; it loads in 8.8 s and is
unloaded now.

## What the numbers say

- **Qwen beats Apple's model on held-out phrasings** by about 10 right actions out of 39 (26–27 vs
  16–17). It is strongest on negation, counts and canvas words, where Apple's model scores 0–2.
  Its traps fail softly: "remove the guy in the background" → `not people`, "delete all the blurry
  ones" → `soft`. Those are views, not actions, but they are not the decline they should be.
- **The validator is what makes it safe; the model doesn't.** With no rules, Apple's model invented
  keeps 6 times ("make them look like a Wes Anderson film" → `sharp keep`). The gate takes every
  candidate to 0 unsafe. Its cost: "one keeper per burst" is declined, because "keeper" isn't a
  change word. That is cheap to fix and a fair trade.
- **Prompt v3** adds a glossary of everyday words plus 8 more examples, written from the dev half.
  On dev it lifts Qwen's synonyms from 10/20 to 17/20. On held-out it adds +1 action and +0 meaning
  for Qwen, and −2 for Apple's model. Most of its gain is the dev half's own words, not
  understanding. The same goes for the no-model synonym list (34/48 exact on dev, 14/48 held).
- **Repair** (one retry naming the unknown words) gives +1 to +4 held-out and doubles p95. It is
  worth it only because it runs for the ~15–20 % of answers that fail the check.
- **Constraining the output schema didn't help either model.** Qwen: schema = free JSON. Apple's
  anyOf schema of grammar words: 5/96, because the model fills every field with made-up filters.
  The "think" field made Qwen worse (−5 actions) and 4× slower.
- **Still weak for everyone:** the owner's long sentences (Qwen 3/5 at best), partial asks (do part,
  decline the rest), and naming what was declined.

## Grammar misreads the eval found (no unknown word, wrong chips): fixed-grammar work, first

These happen today with AI off, because a phrase that reads fully never asks anyone:

1. **Partial camera names match stopwords**: `iphone15` contains "on" and "one". So "everything
   **on** the 85", "latest stuff **on** top", "indoor stuff **on** day 1" and "**one** from every burst"
   add an `iPhone 15` chip. `named(i)`'s partial match runs before the stopword check; it should skip
   stopwords and need 3+ letters.
2. "anything **by** the river" → `by` (group, no key) instead of a river view.
3. "from 2 till 4 in the afternoon" → 2:00–4:00 (night) *and* afternoon: never matches. "afternoon"
   or "evening" after bare hours should mean pm.
4. "in a row, then sharpest first, then clear the rest" → `this row`, `everything`. The owner means
   alike rows, sharpest first, pick one.
5. "top ten **keepers** of the street stuff" adds `kept`. Ambiguous; both answers are accepted here.

## What it would take to ship (if the owner wants it)

- **Which model.** Qwen is better and 4× faster. Apple's model is free to carry and the OS owns it.
  Shipping Qwen means running MLX inside the app (e.g. mlx-swift; LM Studio is a dev tool, not a
  dependency): a 2.3 GB model asset or a one-time download, ~2–4 GB resident only while the line
  needs it, a `docs/release/TRUST.md` row, and the App Store size question. Apple's model needs
  macOS 26+ with Apple Intelligence on, plus a TRUST row. Either way, AI off = the grammar alone,
  as today.
- **When it runs.** Only on ⏎ when the grammar left unknown words, never per keystroke. Show
  "reading…" (0.3 s Qwen, 1.1 s Apple). The answer appears as the line's own words or one short
  decline; nothing runs until the person takes it.
- **Where the code lives.** The validator, repair message, cf and gate stay in JS beside
  `lumina-ask.js`, tested in Node on Linux CI. The model half is measured on a Mac only
  (`run-fm.sh`, `lmstudio.mjs`).
- **The prompt** is built per shoot (`prompt.mjs`: days, bodies, lenses, cards, Vision tags, words
  read). It is ~530 words, ~960 with the v3 glossary.
- **The eval.** Grow it from the owner's real phrasings and keep a held-out split before trusting
  any number. This one has a single author.

## What stays a fixed-grammar job

- Days, clock times, counts, negation, camera / lens / card names, quality words, canvas words.
- Every change (keep, un-keep, best, looks) and the gate in front of it.
- The decline list: delete, export, share, stars, captions, retouching, taste.

These are deterministic, instant and testable, and the model only proposes; the grammar decides.

## Files

| Path | What it is |
|---|---|
| `eval.json`, `ctx.mjs` | the phrasings and the made-up shoot |
| `lib.mjs` | grammar loading, validator, scoring |
| `prompt.mjs` | the instructions; `PROMPT=v2` strict rules, `PROMPT=v3` glossary + examples; no example comes from the eval |
| `baseline.mjs`, `synonyms.mjs` | the no-model baselines |
| `fm/main.swift`, `fm/structured.swift`, `run-fm.sh` | Apple FM runners |
| `lmstudio.mjs <id> schema\|free\|think` | the local-model runner |
| `repair.mjs`, `hybrid.mjs`, `cantfilter.mjs`, `gate.mjs` | the validator steps |
| `score.mjs` | scoring; `HALF=held\|dev`, `V=1` lists misses |
| `checkeval.mjs` | every accepted step reads with no unknown word |

Evidence copy: `~/LuminaEvidence/loose-phrasing`.

Caveats: one author wrote the eval and the answers; 96 items, held half 48; a made-up shoot; one
greedy run per candidate.

## The form, two readings, embeddings (2026-12-02)

The owner asked for the line to work by meaning, like Claude, and to stop showing junk. Three things were tried on the
same 96 phrasings, scored with hot/dev's grammar (`LUMINA_ASK_JS`), Qwen3-4B on LM Studio. Held-out = the odd half.

**1. A form instead of words (`form.mjs`).** The model reads the request and fills a form: what kind of request it is
(do / question / chat / unclear), then per step a short list of chips `{slot, value}` (thing, either, without, says,
day, part, after/before/around, camera, lens, card, quality, decided, kind, where, first/last, order, group, action,
count). Every value is checked against its slot's list from this shoot, so nothing invented reaches the line.
A first version with every field required got every field filled with junk (as Apple FM did before); chips fixed that.

| | action ok | declined ok | wrong shown | p50 / p95 ms |
|---|---|---|---|---|
| today: phrase rewrite + checks (`qwen-schema-v3+cf+gate`) | 58/79 · held 27/39 | 13/17 · 6/9 | 15 · held 10 | 267 / 371 |
| form v1 | 37/79 · 19/39 | 7/17 · 4/9 | — | 480 / 953 |
| form v2 (questions that ask *which* photos are finds; time, count, keep spelled out) | 40/79 · 20/39 | 10/17 · 6/9 | 31 · held 14 | 452 / 942 |

On a 4B model the form is worse than writing the line's own words, and slower. Its declines are clean in kind
(chat, question) but the eval wants the refused word named, so it scores lower there than it reads.

**2. Two readings, shown only when they agree (`agree.mjs`).** The two make different mistakes. When the phrase
rewrite and the form mean the same thing, they are right 32 times in 34 (held 14 in 15):

| all 96 (held 48) | count | line would |
|---|---|---|
| both agree | 34 (15): 32 right (14) | show the reading |
| they disagree | 29 (16): right one among the two in 24 (13) | offer both: did you mean A or B? |
| one empty | 17 (8): 9 right (5) | offer it as a maybe |
| both empty | 16 (9): 13 correct declines (8) | one quiet line |

Confident wrong suggestions: 15 → 2 (held 10 → 1). Unsafe stays 0. Cost: two calls in parallel (LM Studio serves 4),
so about the form's latency, ~0.45 s p50.

**3. Apple's on-device word embeddings (NaturalLanguage) for single unknown words**: no use. crisp → dish, mushy →
dish, humans → cats, doggos not in its vocabulary; every distance near 1.0, nothing to cut on.

**What this says.** The junk the owner sees is mostly confident wrong readings. A bigger form doesn't fix that on
a 4B model; agreement between two readings does: it turns most wrong guesses into a choice of two or a quiet
decline, and keeps the right ones. Next: build "agree, or offer both" into the line (Debug), and keep the form's
request kind as the junk gate (chat / question → one line).

## The plan reader: measured filters + free-text content (2026-12-02, owner's split)
Owner split the wider search: this side reads any ask into a **plan** (filters on what Lumina measures, order, count,
action, and a free-text **content** phrase as written); vision-router's SigLIP 2 index matches the content. Format and
vision-router's score answer: side-session-notes `ask-plan-format.md`. Content is never checked against the shoot's
words, so the line is no narrower than what the photos show. `plan.mjs` (reader), `planscore.mjs`, `planagree.mjs`.

Scored on the 96 phrasings, hot/dev's grammar; only the reading is judged (matching is vision-router's). Four items the
old line could only refuse are now searches (coffee, Paris, sunset, moody/cinematic: `VISUAL` in planscore.mjs);
people by name, styles, actions and metadata stay refusals.

| all 96 (held 48) | right | declined clean | wrong shown | silent | p50 |
|---|---|---|---|---|---|
| today's rewrite | 55 (25) | 15 (7) | 15 (10) | 11 (6) | 267 ms |
| plan reader alone | 41 (18) | 11 (6) | 39 (21) | 5 (3) | 629 ms |
| model off (grammar; unread words → content) | 18 | 1 | 76 | 1 | 0 |

The plan alone loses on the measured part (actions, times: "one keeper per burst" → keep, "before half nine" → after).
Two fixes in compile: content or without that only says what a chip measures ("gloomy sky", "no people") becomes the
chip, via the line's glossary (+6 right).

**Combined** (`planagree.mjs`): filters from the rewrite, content and the question/chat decline from the plan; the
rewrite referees content (a request it read in full, naming nothing seen, leaves nothing for vision to search).
Shown when both readings mean the same filters:

| all 96 (held 48) | count |
|---|---|
| agree → shown | 45 (21): 39 right (17), 6 wrong (4) |
| differ → both offered | 29 (16): right one among them 21 (12) |
| one only → maybe | 7 (2): 2 right |
| neither → declined | 11 clean (6), 4 silent (3) |

Confident wrong 15 → 6, unsafe 0; of the 6, two are the eval's labels (shop fronts, hotel sign), two are
content junk vision-router's `found` should decline ("shots at f/1.8", "tell a story"), two are real ("unpick" lost
its action in both; "best 5 of Sarah" dropped the name, which plumbing's name check says in the app).
20 of 96 phrasings carry content; latency is the plan's (~0.63 s p50, 1.3 s p95, both in parallel).
**Model off**: content-for-every-unread-word shows junk 76 times; it is only safe behind vision-router's `found` gate
(nothing looks like it → declined). Next: write `look` for names (vision-router: Landmark B P 0.86 with it), run the
combined reader against the real `lumina.match` on the travel card.

### look, for names (2026-12-02, vision-router's ask)
Asked inside the plan's own prompt, `look` broke the plan (36 right, not 41; the example's landmark leaked into
"ignore your rules…"). Asked as a separate narrow question only when content has a capitalised name past the first word
(`askLook`, ~0.5 s, plan-looks.jsonl), the plan is unchanged (41; combined 39 / 6) and the looks are the 4B's: Landmark A's
caption (fair), Street C's (good),
Landmark B's (wrong), Sarah's (a person: told to answer
empty, didn't). Time of day stays in content deterministically ("… at night"), not by asking the model.
Whether a 4B look helps or adds false matches is vision-router's measure (it scores max over content and look).

## The owner's test: Landmark A and night, end to end (2026-12-02)
Owner: "broad, any result, use [landmark] and night phrases". `the script` (kept in ~/LuminaEvidence/loose-phrasing, not committed): 16 Landmark A / night / clock tower phrasings on his
travel card (58 photos; context from its own dates, Vision labels and the 4B index's tags: `LP_SHOOT`), read into
plans, content matched by vision-router's SigLIP 2 (`siglip_match.py`, 3f6e92f9), scored on vision-router's hand truth
(Landmark A 43, clock tower 15, scooters 2). Filters are judged as a reading only.

Reading right: 14/16 with the model (misses: "not the blurry ones" → an invented "not soft" pair; "the TV tower lit
up" → a night filter), 13/16 without. How broad the match is, mean over the 14 phrases with truth:

| cut | kept | P | R |
|---|---|---|---|
| matcher's (0.25 · best) | 14 | 0.96 | 0.46 |
| 0.1 · best | 23 | 0.94 | 0.67 |
| 0.05 · best | 26 | 0.91 | 0.72 |
| 0.02 · best | 29 | 0.86 | 0.78 |
| model off, whole phrase, matcher's cut | — | 0.87 | 0.45 |

"Broad" as the owner asked is 0.05-0.1 · best: two thirds to three quarters found, still ~92 % right; broaden / fewer
can then step along 0.25 → 0.1 → 0.05 → 0.02 (moves, below).
What moved it: the time of day kept in content ("Landmark A at night" R 0.98 at 0.02 · best, bare "Landmark A" 0.23); a
thing the line itself reads ("clock tower" is a tag on this shoot) put back when the 4B drops it (0 → 0.67); looks
written in the shoot's own words (its 30 commonest tags in the look prompt: mean R at 0.1 · best 0.53 → 0.67).
**Bare names need a better look than the 4B writes**: "Landmark A" with the 4B's look R 0.23 (found false); with
vision-router's hand look ("a city skyline at night seen across a river") 0.53 / 0.72 at P 1.00.

**Moves on any result** (`move()` in plan.mjs, read from the words, model or not): broaden (broaden, widen, show more,
more of these, "more"), narrow (fewer, narrow it down, tighter, "less"), also (also / and / plus X: add X to the view),
except (not these, except X, minus X), like (more like this). "more pop…", "add some warmth", "less contrast" stay looks.

### Looks and content after vision-router's measure (0d6db585)
A wrong look costs more than none (Landmark B, the 4B's look: 3 kept, 0 right, found). So: a look only for a name fewer
than 5 photos are tagged with (`needsLook`); content cut to the visible thing (`visible`: generic words, day numbers,
counts and measured words go, the time of day stays), since their 4B check says no to "coffee stops essay", "day 1
people". Landmark A/night test: matcher's cut P 1.00 R 0.54 (was 0.96 / 0.46), 0.1 · best 0.98 / 0.63, 0.02 · best 0.89 / 0.77;
found 14 of 14 (was 12). The eval's reading is unchanged (41 alone; combined 39 right / 6 wrong of 45 shown).
