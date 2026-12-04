# Tools/videoeval/ask: the video ask line, measured headlessly

The video vocabulary for the ask line (`docs/video/ask-ops.md`). It comes with an eval set, three planners scored
against it, and moment search on the T7 clips. Measures only: nothing here ships or touches the page. It is ready to
wire in once the Skim page has a timeline and a grade panel.

Text only leaves the Mac (Tinker gets asks, a state card with names, and programs). Frames and audio go to 127.0.0.1
only: the SigLIP dev server and LM Studio. Data, results and frames live in `~/LuminaEvidence/videoeval/ask/`, never in
the repo. That includes the eval set itself, so held-out asks never sit where a training script could pick them up.

| File | What it does |
|---|---|
| `ops.json` | The op vocabulary. It extends `Tools/askplan/lang.mjs` (Stills) and Skim's ask words. `from` marks where each entry comes from |
| `vlang.mjs` | `validate` against ops.json. `canon` gives the form exact-program scoring compares: defaults filled, keys sorted, `let` inlined, `@last` resolved, `match` / `follow` phrases reduced to sorted content words, `cant` / `ask` compared by kind |
| `build.mjs` | `seeds.mjs` (hand-written families in the evidence folder) → `data.jsonl`. Holds out 20 % of families, stratified by category |
| `rules.mjs` | The rules fast path (keywords and patterns, < 1 ms), written against train rows only. `setCard` takes the page's own names. What the page needs to run its programs: `docs/video/ask-ops.md`, "Wiring the rules path" |
| `prompt.mjs` | The generated language card plus 24 worked train rows, for an untuned local model |
| `eval.mjs` | Runners `gold` · `rules` · `lms` (LM Studio) · `pred` (a preds file). Reports exact program, intent (op sequence), valid, latency p50 / p95 and per-category counts |
| `prepare.mjs` | Train / held chat rows for the shared planner (the Stills shape: a system line, then `STATE … ASK:`) |
| `tinker_round.py` | One video round on Tinker. It starts from the Stills planner's current state with a Stills replay mix, scores both held-out sets, adopts only if video improves and Stills doesn't drop, and writes the Stills ledger |
| `phrases.mjs` | The eval set as a live checklist: phrase → program → what should be visible (`--json`; `page_now` marks phrases Skim's grid can show today) |
| `moments.py` | Moment search. `embed` (SigLIP 2 frame embeddings), `describe` (Qwen3-VL-4B per frame), `propose` / `queries` (query proposals with ranges, unverified), `search` (SigLIP top-k + VLM verify, `--expand`: the rest of each clip with a yes), `score` (smoothing + merging fixed by cross-validation, moment P/R ±2 s), `sheet` (the owner's verify page) |
| `sounds.swift` | Apple's on-device sound classifier, 1 s windows, used for the sound queries on the sheet |

## Run

```bash
node Tools/videoeval/ask/build.mjs                                    # seeds → data.jsonl (fails on an invalid program)
node Tools/videoeval/ask/eval.mjs --runner gold --split all           # the harness checks itself: 100 %
node Tools/videoeval/ask/eval.mjs --runner rules --split held
lms ps                                                                # load once, never twice
node Tools/videoeval/ask/eval.mjs --runner lms --model qwen3-4b-instruct-2507-mlx --split held
TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" ~/LuminaEvidence/venv-tinker/bin/python Tools/videoeval/ask/tinker_round.py --dry-run [--replay 1500 --replay-multi]
ffmpeg … -vf fps=1,scale=448:-2 → ~/LuminaEvidence/videoeval/ask/frames/<clip>/%04d.jpg (+ 16 kHz mono wav)
~/LuminaEvidence/venv-siglip/bin/python Tools/videoeval/ask/moments.py embed      # needs the SigLIP server on :1236
python3 Tools/videoeval/ask/moments.py describe                       # Qwen3-VL-4B loaded in LM Studio
python3 Tools/videoeval/ask/moments.py queries                        # queries.src.json → queries.json (ranges, unverified)
~/LuminaEvidence/venv-siglip/bin/python Tools/videoeval/ask/moments.py search --expand   # answers cached in verify-cache.jsonl
~/LuminaEvidence/venv-siglip/bin/python Tools/videoeval/ask/moments.py score    # vs the VLM labels, and the owner's marks once verify.json exists
python3 Tools/videoeval/ask/moments.py sheet                          # → verify-sheet.html
```

Results, cost and the verify sheet: `~/LuminaEvidence/videoeval/ask/REPORT.md`.
