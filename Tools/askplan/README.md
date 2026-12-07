# Tools/askplan: the ask planner's language, data and eval

`docs/ask-canvas/SPEC.md` is the design: an ask becomes a small program over canvas primitives. These tools are that
design in runnable form. `docs/ask-canvas/GAPS.md` shows what the app has today.

- the language: a validator and an interpreter;
- a simulated op contract (can / apply / undo);
- a world built from the page's own sample shoot;
- the data set checker;
- the planner eval.

Measures only: nothing here ships, trains or downloads. The data and every result live in `~/LuminaEvidence/ask-planner/`,
never in the repo. Text only: no photo goes into a prompt.

| File | What it does |
|---|---|
| `lang.mjs` | The program language (SPEC §4): `validate`, `run` (one transaction: all steps or none, `undo()`), the 39 ops with their `can` rules and argument schemas, the budgets, `@person` resolution (never by gender) |
| `world.mjs` | The sample world. `snapshot` reads the page's built-in shoot in headless Chromium. `build` adds the signals the page doesn't have (fixture names, regions, dust, match scores: 9 scenes, one per row). `synthetic()` is a world with no page |
| `card.mjs` | The state card (SPEC §5), at most 1.5k tokens |
| `rows.mjs` | Prepares a row's context (or a follow-up's turn before) and checks it: ok, ask, decline or reject |
| `snap.mjs` | Writes `world-sample.json` from the page and prints the card |
| `check.mjs` | Checks the data set. `--page` applies the rows the page can run today (view / group / order, plus `luminaCanvas.do` once it lands) on the page and compares what shows |
| `expand.mjs` | Builds `data.jsonl` from the seeds: paraphrases, frames, typos, compounds, follow-ups; the held-out split by family |
| `prompt.mjs` | One prompt for every runner: the language card, 14 worked train rows, the state card, the ask; `extract` reads the JSON back |
| `grammar.mjs` | Today's `lumina-ask.js` (read only) as an eval runner: stage 1 of the cascade |
| `eval.mjs` | Program, intent and step P/R/F1, validity, unsafe changes, latency; broken down by category, kind and source |
| `fm/plan.swift` | The Foundation Models runner (built by `eval.mjs --runner fm`) |
| `mlx_plan.py` | The MLX runner for a local model with an optional LoRA adapter (a Tinker-trained Qwen3, exported). Local folders only |
| `examples.json` | The worked programs W1–W17 of SPEC §8 |
| `signals.mjs` | The signal catalogue (SPEC §1b): every per-photo number, its unit, source and words; `read` / `reason` turn attribute words ("least grainy", "dark and cleanest", "the 5 widest") into band / order / count steps over those numbers, never "none"; `card` is the planner's view of each signal's range on the shoot. Re-exports `LuminaAsk.SIG` from the page's `lumina-ask.js` (one copy since 2026-12-04): edit the reasoner there |
| `signals.test.mjs` | Its tests on a synthetic shoot (Linux) |
| `turns.mjs` | Typed turns (new / refine / replace / adjust / back) over base sets; loop-proof (a seq already applied returns the same state). Tests: `turns.test.mjs` |
| `reason-eval.mjs` | The attribute-ask eval: 35 fixed asks, expected (signal, direction, form), one scorer for every runner (local, gloss, program), results in `~/LuminaEvidence/ask-reason/` |
| `one.mjs` | One model call per ask: `--gloss` (the call only maps words the table lacks to a signal and direction; the local reasoner composes) and the whole-program form it was measured against. LM Studio `json_schema`; never loads a model |
| `test.mjs` | The tools' own tests. Linux: the language on `synthetic()`. With `world-sample.json` also: W1–W17 against their result lines |

## Run

```bash
node Tools/askplan/test.mjs                                   # the tools' own tests
node Tools/askplan/snap.mjs                                   # world-sample.json from the page (headless Chromium)
node ~/LuminaEvidence/ask-planner/seeds.src.mjs > ~/LuminaEvidence/ask-planner/seeds.jsonl
node Tools/askplan/check.mjs --strict                         # seeds: every row valid, non-empty
node Tools/askplan/expand.mjs                                 # → data.jsonl (seeds, para, frame, typo, compound, followup; held / train / spare)
node Tools/askplan/check.mjs ~/LuminaEvidence/ask-planner/data.jsonl --page --quiet
node Tools/askplan/eval.mjs --runner gold                     # the harness checks itself: 100 %
node Tools/askplan/eval.mjs --runner grammar                  # stage 1 today
node Tools/askplan/eval.mjs --runner fm --shots 8             # Foundation Models (~3 s a row; its window is ~4k tokens)
lms ps                                                        # LM Studio: see what is loaded first; the eval never loads a model
node Tools/askplan/eval.mjs --runner lms --model <id>
node Tools/askplan/eval.mjs --runner cmd --model qwen3-1.7b-lora --cmd "python3 Tools/askplan/mlx_plan.py --model <dir> --adapter <dir> --no-think"
node Tools/askplan/eval.mjs --runner pred --file preds.jsonl  # {id, text|program} made anywhere
```

Reports go to `~/LuminaEvidence/ask-planner/eval/<runner>[-model]-<split>-<date>.json`, with one line per row in
`.rows.jsonl`.

## The data

`data.jsonl` has one row per ask:

```
{id, family, cat, kind, src, ask, ctx?, turns?, program, split}
```

- `cat` is one of find / arrange / canvas / decide / view / transform / compose / create / query / chain / followup /
  clarify / decline.
- `kind` is one of seed / para / frame / typo / compound / followup.
- `split`:
  - `held` is the 300 eval rows.
  - `spare` is the rest of the held families: never trained on.
  - `train` is everything else.

Context tokens (`#pano`, `#person:Priya`, `#people:2`, `#stack:s2`, `#row:r3`, `#match:…`, `#first:N`) resolve on the
world, so a row stays valid when the sample shoot is rebuilt.

For training (Tinker, or MLX LoRA), use only `split: train`. The input is `prompt.mjs`'s `messages(row, card(W))`, and the
target is `JSON.stringify(row.program)`.

The owner's shoots are test sets only, never training data.
