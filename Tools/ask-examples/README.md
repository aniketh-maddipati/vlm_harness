# Tools/ask-examples: level 2 of the ask line (worked examples, 0 MB)

`SetsAskExamples` (bridge op `askExamples`, `lumina.askExamples(ask, {k})`): an ask the grammar can't run is matched in
meaning (NLEmbedding's English sentence embedding, shipped with macOS) against worked asks and their programs
(`docs/ask-canvas/SPEC.md` §4); the nearest one's program is reused with its slots filled from the ask (numbers, things,
times; never an op name). Also: a domain (find / layout / view / edit / export, a vote of the nearest asks) and the ops
the nearest asks use most (top 8, the planner's menu for level 4).

Examples: `Lumina/Resources/ask-examples.json` (1,553 asks, 252 KB, `build.py`: the planner's train split, no typo rows,
none of the owner's asks) plus the open shoot's kept asks that carry a program (`asks.jsonl`). Vectors are built in the
background on the first call (4.7 s); until then the answer says `ready: false`.

```bash
python3 Tools/ask-examples/build.py        # → Lumina/Resources/ask-examples.json
bash Tools/ask-examples/measure.sh         # held rows → ~/LuminaEvidence/ask-examples, scored by Tools/askplan/eval.mjs
```

## Measured 2026-12-03 (300 held rows, whole families held out)

| | program | intent | answered | precision (program) |
|---|---|---|---|---|
| grammar alone (level 1) | 7.7 % | 18.7 % | | |
| examples alone, limit 0.20 | 9.3 % | 12.3 % | 69 | 40.6 % (5 unsafe) |
| examples alone, limit 0.10 | | | 26 | 92.3 % |
| grammar → examples at 0.20 | **10.7 %** | **22.3 %** | | |
| grammar → examples, no limit | 11.3 % | 25.0 % | | |

- Domain router: 188 / 300 right (63 %). The gold program's ops are in the top-8 ops for 75 % of rows.
- Paraphrases (kind `para`, 49 rows): 11 answered at 0.20, 5 right programs, 7 right intents. Follow-ups gain most.
- Latency: p50 6.1 ms, p95 17.2 ms an ask (-O; vDSP dot products), after the 4.7 s background build.

`limit` (0.20, 1 − cosine) is where a reused program is offered; past it the answer still gives the domain and ops for a
later level. Whole families are held out, so the numbers are a floor: an ask the owner keeps joins the shoot's index.

## Levels 3–4: the small prompt and the planner (2026-12-03)

`SetsAskPrompt` (`askPrompt`): the ops the nearest worked asks use (top 8 + `view`, written as statements to copy from
`ask-ops.json`, which `ops.mjs` writes from `Tools/askplan/lang.mjs`), two worked asks, the page's state card
(`lumina.askCard()`, SPEC §5) and the ask. `SetsAskPlanner` (`askPlan`, off unless `defaults write <bundle id> askPlanner fm`):
Foundation Models' own answer → `extract` → the validator (`SetsAskLanguage.validate`, a port of lang.mjs) → invalid
top-level statements dropped (`repaired`) → else once more under a guided schema of the prompt's ops that change nothing.

```bash
bash Tools/ask-examples/parity.sh            # the Swift validator = lang.mjs (11,827 / 11,827 programs agree)
bash Tools/ask-examples/plan.sh prompt       # prompt sizes on the 300 held rows
bash Tools/ask-examples/plan.sh plan 100     # the planner on 100 held rows (macOS 26, Apple Intelligence on), scored by eval.mjs
```

- Prompt: p50 857 tokens, max 1,082 (the full prompt.mjs prompt: p50 1,750).
- Planner alone, scored by `eval.mjs` (held rows; each run's rows in `~/LuminaEvidence/ask-examples/plan-plan-2026-12-03*.jsonl`):

| | rows | program | intent | valid | unsafe | p50 / p95 |
|---|---|---|---|---|---|---|
| FM, full prompt, unguided (`eval.mjs --runner fm`) | 300 | 3.0 % | 4.3 % | 9.3 % | 12 | 3.3 s / 5.7 s |
| FM, small prompt, free + repair | 300 | 12.3 % | 14.3 % | 34 % | 14 | |
| + guided retry, every op | 300 | 15.7 % | 24.0 % | 78.3 % | 45 | 4.6 s / 11.0 s |
| grammar (level 1) | 300 | 11.7 % | 25.3 % | 100 % | 26 | 1 ms |
| + guided retry, every op | first 100 | 13 % | 26 % | 87 % | 16 | |
| **+ guided retry, ops that change nothing (shipped)** | first 100 | **13 %** | **29 %** | **89 %** | **6** | 4.6 s |
| grammar (level 1) | first 100 | 19 % | 39 % | 100 % | 6 | 1 ms |

Free answers: 88 / 300 valid as they came, 49 more after dropping bad steps; the guided retry answered the other 163. Limiting
the retry to ops that change nothing cut unsafe changes from 16 to 6 on the same 100 rows, and intent went up. The planner stays
off: alone it is below the grammar. The next measure is the cascade (grammar → examples → planner only where both fail).
