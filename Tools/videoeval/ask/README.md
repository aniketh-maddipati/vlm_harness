# Tools/videoeval/ask: the video ask line, measured headlessly

The video vocabulary for the ask line (`docs/video/ask-ops.md`). It comes with an eval set, three planners scored
against it, and moment search on the T7 clips. Measures only: nothing here ships or touches the page. It is ready to
wire in once the Skim page has a timeline and a grade panel.

Text only leaves the Mac (Tinker gets asks, a state card with names, and programs). Frames and audio go to 127.0.0.1
only: the SigLIP dev server and LM Studio. Data, results and frames live in `~/LuminaEvidence/videoeval/ask/`, never in
the repo. That includes the eval set itself, so held-out asks never sit where a training script could pick them up.

| File | What it does |
|---|---|
| `ops.json` | The op vocabulary. It extends `Tools/askplan/lang.mjs` (Stills) and Skim's ask words. `from` marks where each entry comes from. `cat: layer` (2026-12-07) is the Viewer's Outline: `outline` `follow` `erase` `front` `matte`, on the frame shown, no `on` |
| `vlang.mjs` | `validate` against ops.json. `canon` gives the form exact-program scoring compares: defaults filled, keys sorted, `let` inlined, `@last` resolved, `match` / `follow` phrases reduced to sorted content words, `cant` / `ask` compared by kind |
| `build.mjs` | `seeds.mjs` (hand-written families in the evidence folder) → `data.jsonl`. Holds out 20 % of families, stratified by category |
| `rules.mjs` | The rules fast path (keywords and patterns, < 1 ms), written against train rows only. `plan(ask, ctx)`: `ctx` holds the page's own names and `surface`; with `surface: 'timeline'` (the Reel) the layer phrases are not read and it plans as it did before them. What the page needs to run its programs: `docs/video/ask-ops.md`, "Wiring the rules path" |
| `build-browser.mjs` | `rules.mjs` → `lumina-video-ask.js`, one browser file (`window.LuminaVideoAsk.plan(ask, ctx)`); `--check` compares it with rules.mjs on every eval phrase. The page's two copies (`design/handoff/lumina-skim/`, `Lumina/Sets/Web/`) are this file, byte for byte |
| `layer.test.mjs` | The layer ops' own tests: the schema, validate, canon and the rules' reading (and that the Reel's surface reads none of it). No eval data |
| `prompt.mjs` | The generated language card plus 24 worked train rows, for an untuned local model |
| `eval.mjs` | Runners `gold` · `rules` · `lms` (LM Studio) · `pred` (a preds file). Reports exact program, intent (op sequence), valid, latency p50 / p95 and per-category counts |
| `prepare.mjs` | Train / held chat rows for the planner (the Stills shape: a system line, then `STATE … ASK:`). The card ends with `VIEW` (2026-12-07): `Edit · one clip, its frame on show` for a layer ask or a mask, either view for any other ask (one in four in Edit, by a hash of the row's id), so "erase it" can be told from "drop it" |
| `tinker_round.py` | One video round on Tinker. It starts from the Stills planner's current state with a Stills replay mix, scores both held-out sets, adopts only if video improves and Stills doesn't drop, and writes the Stills ledger |
| `phrases.mjs` | The eval set as a live checklist: phrase → program → what should be visible (`--json`; `page_now` marks phrases Skim's grid can show today) |
| `moments.py` | Moment search. `embed` (SigLIP 2 frame embeddings), `describe` (Qwen3-VL-4B per frame), `propose` / `queries` (query proposals with ranges, unverified), `search` (SigLIP top-k + VLM verify, `--expand`: the rest of each clip with a yes), `score` (smoothing + merging fixed by cross-validation, moment P/R ±2 s), `sheet` (the owner's verify page) |
| `sounds.swift` | Apple's on-device sound classifier, 1 s windows, used for the sound queries on the sheet |

## Run

```bash
node Tools/videoeval/ask/build.mjs                                    # seeds → data.jsonl (fails on an invalid program)
node Tools/videoeval/ask/eval.mjs --runner gold --split all           # the harness checks itself: 100 %
node Tools/videoeval/ask/eval.mjs --runner rules --split held
node --test Tools/videoeval/ask/layer.test.mjs                        # the layer ops: schema, validate, canon, rules
node Tools/videoeval/ask/build-browser.mjs --check                    # rules.mjs → lumina-video-ask.js, then: cp it to design/handoff/lumina-skim/ and Lumina/Sets/Web/ (python3 Scripts/page_bytes.py)
lms ps                                                                # load once, never twice
node Tools/videoeval/ask/eval.mjs --runner lms --model qwen3-4b-instruct-2507-mlx --split held
TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" ~/LuminaEvidence/venv-tinker/bin/python Tools/videoeval/ask/tinker_round.py --dry-run [--replay 1500 --replay-multi]
# the video planner as its own adapter (2026-12-07): no stills replay, stills neither scored nor changed, its own current.json
TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" ~/LuminaEvidence/venv-tinker/bin/python Tools/videoeval/ask/tinker_round.py --own --dry-run
ffmpeg … -vf fps=1,scale=448:-2 → ~/LuminaEvidence/videoeval/ask/frames/<clip>/%04d.jpg (+ 16 kHz mono wav)
~/LuminaEvidence/venv-siglip/bin/python Tools/videoeval/ask/moments.py embed      # needs the SigLIP server on :1236
python3 Tools/videoeval/ask/moments.py describe                       # Qwen3-VL-4B loaded in LM Studio
python3 Tools/videoeval/ask/moments.py queries                        # queries.src.json → queries.json (ranges, unverified)
~/LuminaEvidence/venv-siglip/bin/python Tools/videoeval/ask/moments.py search --expand   # answers cached in verify-cache.jsonl
~/LuminaEvidence/venv-siglip/bin/python Tools/videoeval/ask/moments.py score    # vs the VLM labels, and the owner's marks once verify.json exists
python3 Tools/videoeval/ask/moments.py sheet                          # → verify-sheet.html
```

Results, cost and the verify sheet: `~/LuminaEvidence/videoeval/ask/REPORT.md`.

## video-r3 (2026-12-07): the layer rows, one shared adapter

2,877 rows (459 video × 3, 109 of them layer rows, + 1,500 stills replay), from video-r2, $0.73, 24 min. Not adopted.

| held-out | before | after |
|---|---|---|
| video program / intent / valid (121 asks) | 41.3 / 71.1 / 77.7 % | 48.8 / 80.2 / 80.2 % |
| layer asks (20) | 0 | 11 (14 with `canon.alias`) |
| stills program / intent / unsafe | 51.7 / 57.3 % / 5 | 49.0 / 52.3 % / 13 |

The nine layer misses: `where: center` for `middle` (3; now an alias, read before validating), "erase it" as `drop` (4;
the card did not say the line was typed in Edit: `VIEW`), `front` lost after an erase (2). Stills fell because both
planners are one adapter: `--own` gives Video its own. The rules path reads the same 20 layer asks 20 / 20, but the
same hand wrote those asks and the rules, so that is not an independent number.
