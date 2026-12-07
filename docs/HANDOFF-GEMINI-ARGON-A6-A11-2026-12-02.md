# Gemini Argon in Cursor: six more measurement tasks (A6 to A11) · 2026-12-02

Paste this whole file as a message to the Gemini Argon agent in Cursor on the owner's Mac, in the same
conversation as `docs/HANDOFF-GEMINI-ARGON-ASK-2026-12-02.md` (its rules §3, §5 and §6 apply unchanged:
worktree `~/lumina-cursor/argon`, branch `cursor/argon`, reports in `docs/argon/reports/`, nothing into
`hot/dev` yourself, never type into a Lumina window, nothing leaves the Mac, personal data only in
`~/LuminaEvidence`, `~/LuminaEvidence/.tests-off` is the kill switch, every download asked for first with
name, source and size, never estimate a number). If that file is not in your context, read it first,
then `AGENTS.md`.

New since the first brief, read before taking a task:
- `docs/argon/EVALS.md`: every measured number so far, one place.
- `docs/argon/MODEL-PROCESSES-2026-12-02.md`: what the app does today for the model processes, with
  file:line; it is the ground for A6 and A7.
- `docs/argon/QUEUE.md` now lists A1 to A11. Take the first `ready` row you can do; A6 and A7 come
  first because the owner's next app change (each model in its own process with a timeout and a
  watchdog) needs their before numbers.

## A6 · Model stall, the before number

Question: when a model stalls, how long does the ask line wait, and does the rest of the page keep
answering keys?

- Stall knobs, each its own case: (a) a stand-in server on 127.0.0.1:1234 that accepts the connection
  and never answers; (b) the same on :1236; (c) both; (d) `lms unload` of the loaded model (likely a fast
  failure, measure it anyway); (e) the SigLIP server busy with an `/image` batch of 16 when the `/text`
  arrives (ties to A7). Start the stand-in only when LM Studio / the SigLIP server is not listening on
  that port (`lsof -i :1234`), and stop it when done.
- Headless, works anywhere: `Tests/web/lib.mjs` `open(browser, bridge, {ask:true})` with
  `bridge.slowOps.askModel` / `bridge.slowOps.askMatch` set to 5 s, 30 s, 120 s (see how
  `Tests/web/ask-plan.mjs` and `ask-chips.mjs` open the page and press keys). Do not make the
  stub return a never-resolving promise: `Object.assign` at `lib.mjs:250` swallows it. Time, with
  `performance.now()` in the page: ⏎ → the first footer text, ⏎ → the result or the decline, and the
  time a key (↓, Esc, a letter) takes to be reflected in state during the stall. This measures the
  page alone; the Swift timeouts (8 / 10, 30 / 40, 30 / 60 s) are not in play.
- The Mac app (Debug build): `bash Scripts/dev.sh` is another session's; do not start a second one.
  Use the running "Lumina Dev" only through its own report file
  (`~/Library/Containers/com.lumina.app.dev/Data/Library/Application Support/Lumina/reports/report-*.txt`,
  confirm the path from `SetsReport.swift`): `slow` lines (over 2 s), `fallback` lines with durations,
  `hang` lines (main thread over 3 s). The ask itself must be sent by the owner or by a Claude session
  through the page's harness; you never click or type in the window. If no one can send it, report
  the headless numbers only and say so.
- Report: a table of case × (⏎ → footer, ⏎ → result, key latency during stall, what the footer said,
  whether the app's report file shows `hang`). Evidence to `~/LuminaEvidence/model-stall/`.

## A7 · SigLIP server: one request at a time

`Tools/vision-router/siglip_server.py:55` is `HTTPServer(...).serve_forever()`: single-threaded, image
batch 16 (`:18`), no per-request timeout. A live `/text` waits behind a fill.

- Before: with the server loaded, run an `/image` fill on November (or 200 of the card's previews,
  repeated) and measure `/text` latency p50 / p95 during it and at rest. Also measure one `/image`
  batch of 16 alone.
- Change (a tool, not the app): `ThreadingHTTPServer`, or two listeners (live `/text` on :1236, fills
  on :1237) with the model behind one lock that `/text` takes first; add a per-request deadline
  (`socket.settimeout`) and a `/health` that reports queue depth. Keep `/health`, `/text`, `/image`
  request and response shapes exactly as `SetsAskSiglip.swift` sends and reads them (quote the
  lines you checked). Measure the same numbers after. Memory (RSS) before and after, same load.
- Report: the before / after table, the diff of `siglip_server.py`, and whether a Swift change would be
  needed for the two-port form (then the owner decides; do not touch Swift).

## A8 · Smaller readers (held: each download needs the owner's yes)

Same grammar, validator and scoring as `Tools/loose-phrasing` (96 phrasings, held-out 48; the shipping
scoring that gave Qwen3-4B Q4_K_M 38 / 96 and 18 / 48 at 0.55 s, 3.25 GB). Candidates: Qwen3-1.7B,
Qwen3-0.6B, Qwen2.5-3B-Instruct, each as a Q4_K_M GGUF through llama.cpp with the same grammar
constraint. For each: right / 96, held-out / 48, unsafe count (must be 0 after the validator), p50 / p95
ms, resident memory. Before any download, write the exact file name, source URL and size into your
report's "Waiting for the owner" and stop until told yes.

## A9 · culleval over-split

`Tools/culleval` report 2026-10-01: grouping precision 100 %, recall 7 %, 450 of 500 camera bursts
over-split. Read the eval's data (`~/LuminaEvidence/culleval/shoots.json`, the sequence data it uses as
truth) and, for every over-split boundary, record the gap in seconds, the focus-distance change, the
exposure change, the frame count on each side, and the body. Find what separates a boundary the page
should have joined from one it rightly left. Propose one join rule as a function over those fields,
score it with the eval's own scorer before / after (grouping precision must stay 100 %; report recall,
and the keeps F1 unchanged or better). No page change: the rule goes in the report as code the page's
`lumina-core-v4.js` could take, with the numbers.

## A10 · EdgeTAM to Core ML

`docs/masking/eval/` records EdgeTAM at J&F 0.755 / 9.0 fps in PyTorch (DAVIS 2017 val) and a Core ML
conversion that failed on an `int` op; the shipped tracker is 0.609 / 12.0. Find the failing op
(coremltools trace), patch the model trace or the converter op (a `torch.int` → `int32` cast, a
`torch.div` rounding mode, a dynamic shape) and convert. Measure J&F and fps with
`Tools/masklab/score.py` on DAVIS val (in `~/LuminaEvidence`), fp16 and int8, ANE on and off, memory.
Target ≥ 0.75 at ≥ 15 fps; report whatever you get. The `.mlpackage` stays in `~/LuminaEvidence`.

## A11 · Nonsense asks that still return photos

`Tools/loose-phrasing/cantfilter.mjs`: 7 of 61 nonsense phrases return photos. Grow the set to 150
(gibberish, other scripts, numbers, code, keyboard mash, real words that name nothing visible), split
75 / 75, and search for a rule on the matcher's outputs (`best`, `cut`, the score spread, the 4B found
check, `kept` count) that returns nothing on the nonsense half while keeping every one of the 96 real
asks that returns photos today. Report the rule, its held-out numbers, and the real asks it would
lose (must be 0, or list them).

## Report shape (unchanged)

`docs/argon/reports/REPORT-A<n>.md`: Numbers (tables), Not measured, Proposal (optional), Question for
Claude (optional); one line in `docs/argon/reports/STATUS.md`. Commit on `cursor/argon`; a Claude
session reviews and lands into `hot/dev`.
