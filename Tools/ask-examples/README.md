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
