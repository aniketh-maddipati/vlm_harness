# Argon queue (owned by the Claude sessions; Argon reads it, never edits it)

Brief: `docs/HANDOFF-GEMINI-ARGON-ASK-2026-12-02.md`. Worktree `~/lumina-cursor/argon`, branch `cursor/argon`, cut from `hot/dev`.
Status words: ready · taken · done (merged into hot/dev) · held · dropped. Take the first `ready` row, top to bottom.
Reports go to `docs/argon/reports/REPORT-<id>.md`, one line per task in `docs/argon/reports/STATUS.md`.

| id | task | shoot / hardware | status |
|---|---|---|---|
| A1 | Memory budget: SigLIP Core ML + Qwen3 GGUF (4B, 1.7B, 0.6B) on the M1 8 GB and the M4 Pro, with the Edit canvas's budget held | Shanghai card · M1 8 GB over ssh, M4 Pro | ready |
| A2 | Planner LoRA on the 96 phrasings with MLX, held-out 48 unseen, re-scored through llama.cpp Q4_K_M | phrasings only, no photos | ready |
| A3 | Thing-word eval set: the misses (food, boats, hazy sunrise, scooters, fox) + 10 new phrasings + the 61 nonsense phrases; one proposed matcher change with held-out gain | Shanghai card, 8B judge | ready |
| A4 | culleval per user: flag precision vs their keeps, overrule rate, stack agreement, timed first pass | November, the owner's keeps | ready |
| A5 | A signal for panorama frames in stacks (phase correlation, horizon drift, ORB overlap) scored on the 4 pans vs 56 stacks | November previews, read-only | ready |
| A6 | Model stall, the before number: a stand-in on 127.0.0.1:1234 / :1236 that accepts and never answers; time ⏎ → first footer text, ⏎ → result, and a key / Esc during the stall, in headless Chromium (`Tests/web/lib.mjs` `open` with `bridge.slowOps.askModel` / `.askMatch`) and in the Debug app from its own `reports/report-*.txt` (`slow`, `fallback`, `hang` lines). Also `lms unload` as its own case. Numbers only, no fix | Shanghai card · M4 Pro, then M1 | ready |
| A7 | SigLIP server one request at a time (`Tools/vision-router/siglip_server.py:55` `HTTPServer`, batch 16): measure a live `/text` behind an `/image` batch; switch to `ThreadingHTTPServer` or two ports (live / fill), measure again. A tool change, not the app | Shanghai card, November | ready |
| A8 | Smaller readers on the 96 phrasings through llama.cpp Q4_K_M, same grammar and validator as `Tools/loose-phrasing`: Qwen3-1.7B, Qwen3-0.6B, Qwen2.5-3B-Instruct; held-out 48 the number that counts; memory and p50 / p95 each. Downloads need the owner's yes first (name, source, size) | phrasings only | held: owner's yes on each download |
| A9 | culleval over-split: of the 450 of 500 groups the page splits that the camera joined, what distinguishes them (gap in s, focus change, exposure change, count); one join rule proposed and scored before / after on `Tools/culleval` (grouping precision must stay 100 %) | the nine culleval shoots | ready |
| A10 | EdgeTAM to Core ML: the conversion fails on an `int` op (`docs/masking/eval`); find the op, patch the trace or the converter, measure J&F / fps on DAVIS val against 0.755 / 9.0 (PyTorch) and the shipped 0.609 / 12.0 | DAVIS 2017 val in ~/LuminaEvidence, T7 clips | ready |
| A11 | Nonsense asks that still return photos (7 of 61, `Tools/loose-phrasing/cantfilter.mjs`): grow the set to 150 phrases (gibberish, other-language, numbers, code), find a floor or a check rule with held-out gain, no loss on the 96 real asks | Shanghai card | ready |

## Waiting for the owner
- A8: every model download (name, source, size) is asked for first; nothing is pulled on Argon's own.
- A6 on the M1: the ssh host.
- A2: Tinker (hosted LoRA) only with the owner's yes, phrasings only.
- A1: the M1's ssh host if `LUMINA_REMOTE` is not set.
