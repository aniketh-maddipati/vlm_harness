# Loose phrasing → the ask line's own steps (research, 2026-12-02)

Question: can an on-device model turn a photographer's loose phrasing into the ask line's own visible
steps, fast and honestly enough to sit in front of the parser?

**Short answer: not as an automatic path.** Apple's on-device model with a validator in front gets the
right steps for about half the phrasings. On the held-out half it beats a hand-grown synonym list
(28/48 vs 21/48), with 0 unsafe changes once a no-model gate is added. It takes about 1.1 s. It earns
a place as a fallback *suggestion* shown only when the grammar can't read a word; the user accepts it
like autocomplete. It should never apply anything itself. Most of the gap is still fixed-grammar work,
and the eval found grammar misreads that should be fixed first (below).

## Design (what was tested)

```
phrase ─► grammar reads it with no unknown word? ── yes ─► chips as today (0 ms)
                     │ no
                     ▼
          model → {steps: [grammar phrases], cant: ["what no word covers"]}
                     ▼
          validator (no model):
            · each step must parse with no unknown word, else it becomes a can't
            · a can't the grammar reads in full is dropped (cf)
            · keep / drop / best / a look survives only if the person's words ask for a change (gate)
            · a step that copies a prompt example is dropped
                     ▼
          shown as the line's own words (a ghost the user takes with tab) + "can't do X yet"
```

The model only writes phrases in the grammar's words, so every result is ordinary chips that can be
seen and undone. Whatever it can't map comes back named, never guessed.

## Eval

`eval.json`: 96 loose phrasings. Groups: owner (5, incl. the Bund / coffee-essay / chain sentences),
synonym 20, negation 7, time 11, count 5, scene 8, canvas 9, look 5, chained 4, partial 5, traps 17.
Each has one or more accepted answers (grammar phrases + the can't keywords). Answers are compared as
parsed statements, merged across steps. "Everything" and "photos/shots" are ignored because they
change nothing. Grammar: `lumina-ask.js` with the quality words (`claude/ask-quality-dev`), on a
made-up shoot (`ctx.mjs`: 3 days, 3 bodies, 2 lenses, 17 Vision tags, 4 words read).

- **exact**: the right steps, and "can't" said exactly when it should be.
- **meaning**: the right steps, whatever the can't list says.
- **unsafe**: a keep, un-keep, best or look that no accepted answer has.
- **held**: the odd-numbered half. The synonym list and the gate words were written looking only at
  the even half.

## Numbers (M4 Pro, 24 GB, macOS 27; greedy; one new session per phrase)

| candidate | exact /96 | meaning /96 | held meaning /48 | traps ok /17 | unsafe | p50 / p95 ms | memory |
|---|---|---|---|---|---|---|---|
| grammar as typed (AI off today) | 33 | 33 | 15 | 17 | 0 | 0 | — |
| + nearest word (edit distance 1) | 26 | 37 | 18 | 8 | 1 | 0 | — |
| + synonym list (written from the dev half) | 48 | 57 | **21** | 10 | 0 | 0 | — |
| Apple FM, free text | 32 | 51 | 28 | 10 | 6 | 1074 / 1229 | ~1.4 GB in the OS's inference service (shared) |
| Apple FM + cf | 41 | 51 | 28 | 10 | 6 | same | |
| **Apple FM + cf + gate** | **44** | **55** | **28** | 13 | **0** | 1074 / 1229 | |
| grammar first, then FM + cf + gate | 43 | 54 | 28 | 13 | 0 | 0 when read; 1046 / 1222 for the 76/96 it calls | |
| Apple FM, strict-rules prompt (v2) + cf | 35 | 46 | 24 | 15 | 4 | 1267 / 1438 | |
| Apple FM, schema of grammar words only (anyOf) | 3 | 5 | 4 | 2 | 27 | 2782 / 4896 | |

Per group, exact (FM + cf + gate): owner 1/5, synonym 6/20, negation 1/7, time 7/11, count 2/5,
scene 5/8, canvas 2/9, look 1/5, chained 2/4, partial 4/5, traps 13/17. Full tables:
`results/table-all.tsv`, `results/table-held.tsv`; every answer is in `results/*.jsonl`.

**Not measured: LM Studio models.** No chat model weights are left on this Mac: the T7 models were
deleted 2026-11-14, and `~/.lmstudio/models` was empty. A download (e.g. Qwen3-4B-Instruct MLX 4-bit,
~2.3 GB) waits for the owner's yes. The runner is ready: `lms ps`, `lms load <id>`, then
`node lmstudio.mjs <id>`, `node cantfilter.mjs <id>`, `node gate.mjs <id>+cf`, `node score.mjs …`.

## What the numbers say

- **The model generalises; a word list doesn't.** The synonym list scores 34/48 exact on the half it
  was written from and 14/48 on the other. FM's meaning score is flat across halves (27 dev, 28 held).
- **The model's own refusals are noisy.** It names things it already mapped as "can't" (19 of 96
  answers had invalid steps; "around 7:15" was both a step and a can't). The cf rule (drop a can't
  the grammar reads) fixes most of it without a model: exact 32 → 41.
- **Unguessing has to be deterministic.** Free text invented a keep 6 times: "make them look like a Wes
  Anderson film" → `sharp keep`, "write captions" copied an example, "the underexposed ones" →
  `darker`. Prompt rules cut that to 4 and doubled refusals of things it could do. The gate (a change
  only when the person's words ask for one) brings it to 0 at the cost of 3 more over-refusals.
- **Constraining the schema to grammar words made it much worse** (5/96). The ~3B model fills every
  field it is given, so each phrase came back with made-up filters. Free text plus a validator is the
  right shape for this model.
- **Where it fails:** the owner's multi-clause sentences (1/5), canvas words ("show me where things
  are sharp", "freeze the rows"), look verbs ("lift", "more pop"), "per day" / "by glass", and some
  easy synonyms it called can't ("torched", "selects", "footage", "doggos").
- **Latency**: ~1.1 s per phrase after prewarm, flat (p95 1.2 s). That is too slow per keystroke and
  fine on ⏎ when the grammar is stuck.

## Grammar misreads the eval found (no unknown word, wrong chips) — fixed-grammar work, first

These happen today with AI off, because a phrase that reads fully never asks anyone:

1. **Partial camera names match stopwords**: `iphone15` contains "on" and "one", so "everything **on**
   the 85", "latest stuff **on** top", "indoor stuff **on** day 1" and "**one** from every burst" add an
   `iPhone 15` chip. `named(i)`'s partial match runs before the stopword check; it should skip
   stopwords and need 3+ letters.
2. "anything **by** the river" → `by` (group, no key) instead of a river view.
3. "from 2 till 4 in the afternoon" → 2:00–4:00 (night) *and* afternoon: never matches. "afternoon"
   or "evening" after bare hours should mean pm.
4. "in a row, then sharpest first, then clear the rest" → `this row`, `everything`. The owner means
   alike rows, sharpest first, pick one.
5. "top ten **keepers** of the street stuff" adds `kept`. Ambiguous; both answers are accepted here.

## What it would take to ship (if the owner wants it)

- A bridge op (e.g. `ask.rewrite(text, shoot words) → {steps, cant}`) in Swift on `FoundationModels`.
  Trust: on-device, no network, but it is new reach, so it needs a `docs/release/TRUST.md` row and a
  `trust_check.py` entry. It needs Apple Intelligence on (macOS 26+). Otherwise the line works as
  today (the core works with AI off).
- It runs only on ⏎ when the grammar left unknown words. A quiet "reading…", then the rewrite appears
  as the line's own words (ghost, tab to take). It is never applied without the person seeing it.
  Changes still go through the gate.
- The prompt is built per shoot (`prompt.mjs`): days, bodies, lenses, cards, Vision tags, words read.
  It is ~530 words today.
- The validator, cf and gate stay in JS next to `lumina-ask.js`, tested in Node (Linux CI). The model
  half is measured on a Mac only (`run-fm.sh`); there is no FM on Linux.
- Grow this eval from the owner's real phrasings (keep it out of the prompt examples) before trusting
  any number above ~50 %.

## What stays a fixed-grammar job

Days, clock times, counts, negation, camera / lens / card names, quality words, canvas words, and
every change (keep, un-keep, best, looks). These are deterministic, instant and testable, and the
model is weakest exactly there (negation 1/7, canvas 2/9, look 1/5). Also the refusal list (delete,
export, share, stars, captions, retouching, taste). The model is for the long tail of everyday words
the list will never hold.

## Files

`eval.json` (phrasings), `ctx.mjs` (shoot), `lib.mjs` (grammar, validator, scoring), `prompt.mjs`
(instructions + examples, none from the eval), `baseline.mjs`, `synonyms.mjs`, `fm/main.swift`
(free text), `fm/structured.swift` (anyOf schema), `run-fm.sh`, `lmstudio.mjs`, `hybrid.mjs`,
`cantfilter.mjs`, `gate.mjs`, `score.mjs` (`HALF=held`, `V=1` lists misses), `checkeval.mjs` (every
accepted step reads with no unknown word). Reproduce: `bash run-fm.sh apple-fm apple-fm-v2
apple-fm-structured`, `node baseline.mjs && node synonyms.mjs`, then the filters and `node score.mjs`.

Caveats: one author wrote the eval and the answers; 96 items, held half 48; a made-up shoot; one run
(greedy, so repeatable on this OS build).
