# Argon queue (owned by the Claude sessions; Argon reads it, never edits it)

Brief: `docs/HANDOFF-GEMINI-ARGON-ASK-2026-12-02.md`. Worktree `~/lumina-cursor/argon`, branch `cursor/argon`, cut from `hot/dev`.
Status words: ready · taken · done (merged into hot/dev) · held · dropped. Take the first `ready` row, top to bottom.
Reports go to `docs/argon/reports/REPORT-<id>.md`, one line per task in `docs/argon/reports/STATUS.md`.

| id | task | shoot / hardware | status |
|---|---|---|---|
| A1 | Memory budget: SigLIP Core ML + Qwen3 GGUF (4B, 1.7B, 0.6B) on the M1 8 GB and the M4 Pro, with the Edit canvas's budget held | Shanghai card · M1 8 GB over ssh, M4 Pro | done |
| A2 | Planner LoRA on the 96 phrasings with MLX, held-out 48 unseen, re-scored through llama.cpp Q4_K_M | phrasings only, no photos | ready |
| A3 | Thing-word eval set: the misses (food, boats, hazy sunrise, scooters, fox) + 10 new phrasings + the 61 nonsense phrases; one proposed matcher change with held-out gain | Shanghai card, 8B judge | ready |
| A4 | culleval per user: flag precision vs their keeps, overrule rate, stack agreement, timed first pass | November, the owner's keeps | ready |
| A5 | A signal for panorama frames in stacks (phase correlation, horizon drift, ORB overlap) scored on the 4 pans vs 56 stacks | November previews, read-only | ready |
| A6 | Model stall, the before number: a stand-in on 127.0.0.1:1234 / :1236 that accepts and never answers; time ⏎ → first footer text, ⏎ → result, and a key / Esc during the stall, in headless Chromium (`Tests/web/lib.mjs` `open` with `bridge.slowOps.askModel` / `.askMatch`) and in the Debug app from its own `reports/report-*.txt` (`slow`, `fallback`, `hang` lines). Also `lms unload` as its own case. Numbers only, no fix | Shanghai card · M4 Pro, then M1 | done |
| A7 | SigLIP server one request at a time (`Tools/vision-router/siglip_server.py:55` `HTTPServer`, batch 16): measure a live `/text` behind an `/image` batch; switch to `ThreadingHTTPServer` or two ports (live / fill), measure again. A tool change, not the app | Shanghai card, November | done |
| A8 | Smaller readers on the 96 phrasings through llama.cpp Q4_K_M, same grammar and validator as `Tools/loose-phrasing`: Qwen3-1.7B, Qwen3-0.6B, Qwen2.5-3B-Instruct; held-out 48 the number that counts; memory and p50 / p95 each. Downloads need the owner's yes first (name, source, size) | phrasings only | held: owner's yes on each download |
| A9 | culleval over-split: of the 450 of 500 groups the page splits that the camera joined, what distinguishes them (gap in s, focus change, exposure change, count); one join rule proposed and scored before / after on `Tools/culleval` (grouping precision must stay 100 %) | the nine culleval shoots | done |
| A10 | EdgeTAM to Core ML: the conversion fails on an `int` op (`docs/masking/eval`); find the op, patch the trace or the converter, measure J&F / fps on DAVIS val against 0.755 / 9.0 (PyTorch) and the shipped 0.609 / 12.0 | DAVIS 2017 val in ~/LuminaEvidence, T7 clips | ready |
| A12 | The shipping planner prompt: LM Studio prompt v3 + validator scores 58 / 79 actions, 73 / 96 meaning; the llama.cpp Q4_K_M path scores 38 / 96 with its own plain-JSON prompt (A1). Port prompt v3, the two-reading agree rule and the validator to the llama.cpp path (`Tools/loose-phrasing`, `Tools/vision-router/shipping/llama_plan.py`), grammar on and off; target the same 58 / 79 and 27 / 39 held-out at ≤ 1 s p95 and ≤ 3.3 GB. Prompt text only; no fine-tune (that is A2) | phrasings only | done |
| A13 | Technical asks for photographers, an eval set: 40 multi-step asks a working shooter would type (e.g. "show me everything from Kiyomizu-dera and separate out blown skies, i want to test making them blue and see if they are good, if not mark them"), each with its expected steps in the ask plan schema (place → match; separate out → group by a signal; blown skies → `high` share on the sky mask; make them blue → a `mask:sky` look; mark → keep / flag) and what today's grammar + planner must decline. Score the current planner (LM Studio prompt v3 and the llama.cpp path) per step: right / partial / unsafe / declined; list the steps the grammar has no word for. No page change; the set goes in `Tools/loose-phrasing/technical.json` | phrasings only, Kyoto shoot names | done |
| A14 | Two live planner misses from 2026-12-02 (`~/LuminaEvidence/ask-line/live-2026-12-02/NOTES.md`): (1) "which of these have boats" was read as a plan ("night sky, then not tower, then not soft"), not a question; (2) "not the tower" was widened to "not tower, or not clock tower, or not skyscraper" against the owner's ruling. Reproduce both with `Tools/loose-phrasing` against LM Studio, find the prompt lines responsible, propose the smallest prompt change, re-score the full 96 + held-out 48 before / after (no loss allowed) | phrasings only | done |
| A11 | Nonsense asks that still return photos (7 of 61, `Tools/loose-phrasing/cantfilter.mjs`): grow the set to 150 phrases (gibberish, other-language, numbers, code), find a floor or a check rule with held-out gain, no loss on the 96 real asks | Shanghai card | ready |
| A15 | **Owner's go, 2026-12-03.** Burst grouping in the page: `buildShoot` in `design/handoff/lumina-cull/lumina-core-v4.js` joins at gap ≤ 2 s ∧ (camera sequence ∨ dHash ≤ 10 ∨ focusRatio ≥ 0.85), hard split dHash ≥ 28 kept (A9's rule); expose `buildShoot().autoGroups` (`{id, rowId, kind, memberIds, joins, bestPick, suggestedKeepIds}`). Allowed files for this row: `lumina-core-v4.js` (buildShoot and what it needs), `lumina-core-v4.test.mjs`, `Tools/culleval/**`, then `bash Scripts/sets_sync_ui.sh`. Ready to land = `make culleval` before / after on the nine shoots (grouping precision 100 %, over-split and recall in the report), `make culleval-test`, page fixtures, `node Tests/web/plumbing-harness.mjs`, every `Tests/web/ask-*.mjs` + `canvas-ops.mjs`, `page_bytes.py` 13 / 13, `trust_check.py`. Claude runs the probe | the nine culleval shoots | ready |
| A16 | Live miss 2026-12-03: "which of these have boats" after a find searched the whole shoot (4), not the 9 shown, and gave no yes / no. Planner + grammar: "of these" scopes to the current set, "which / have" is a question. Score before / after on the 96 + held-out 48 | Shanghai card | ready |
| A17 | Live miss 2026-12-03: "neon signs" split to "neon AND signs" → 1 (missed the Goodfellas sign); compound nouns stay one phrase. "the oriental pearl tower" → 11, 3 of 7 visible were Shanghai Tower: landmark names as one phrase, measured on SigLIP scores | Shanghai card | ready |
| A18 | Release has no verifier for the image match's can't-tell band (Debug uses the 4B model): "skyscrapers" → 0 · 17 can't tell on a card that is mostly skylines (Release 1888 check, `~/LuminaEvidence/releases/check-2026-12-03/`). From SigLIP scores on the can't-tell items vs the Debug verifier's decisions, propose a Release rule (threshold, margin or per-phrase calibration) at P ≥ 0.85; report P / R before / after on the Shanghai card and the November set. Numbers + the proposed constant; Claude wires it into the app. Start from Claude's offline numbers (`~/LuminaEvidence/vision-router/release-ask-words-2026-12-03.md`): candidate best ≥ 0.02 ∧ photo ≥ 0.25 × best → SigLIP alone P 0.896 / R 0.074, + Vision labels P 0.940 / R 0.272 (Debug 4B: 0.89 / 0.76); boats best 0.0028 shows nothing though the 8B judge finds 7. Release routing landed 9850bc29 (`Tests/web/ask-release.mjs`). **Owner's case, top priority (2026-12-03):** "storefront" on the Shanghai card → 0 found · 6 can't tell, and all 6 are storefronts (`~/LuminaEvidence/ask-line/owner-2026-12-03/storefront-6-cant-tell.webp`); Release 1900 live: boats / red car / skyscrapers also 0. Claude is meanwhile showing the band as a "maybe" set (worker ask-maybe-set) | Shanghai card, November | ready |
| A19 | More stacks (owner 2026-12-03: "we need more stacks"). The Shanghai card makes 0 stacks from 58 photos: single shots of one framing seconds apart (09:27:41–09:28:17, 6 skyline frames). Claude's proposal: chain consecutive singles ≤ 15 s apart at the same focal length when Vision rates them alike (A~B, B~C → one stack). Score with `make culleval` against A15's rule (grouping precision stays 100 %); report stacks per shoot before / after incl. the Shanghai card. Same allowed files as A15 | the nine culleval shoots + Shanghai card | ready |
| A20 | Eyes and expressions for the wedding pass (owner 2026-12-03: "keep the core narrative select like app"). Claude's burst-faces worker ships Vision face rectangles + `VNDetectFaceCaptureQualityRequest` per photo (`lumina.faces`, `SetsFaces.swift`, cached per shoot) and a face close-ups panel with a slot for a blink flag. Argon: an eyes-closed / blink signal per face (Vision landmarks eye openness or a small Core ML model; ask first for any download) and its threshold at P ≥ 0.85 on hand labels from the graduation sample + a wedding-like set; then fold eyes-open and face quality into the proposed pick per burst, scored with `make culleval`. Later: face grouping into people (chips). Files: a new `Lumina/Sets/Core/SetsEyes.swift` (or extend `SetsFaces.swift` after it lands), `Tools/culleval/**`, `lumina-core-v4.js` pick ranking | graduation sample (107) + culleval shoots | ready |

## Waiting for the owner
- A8: every model download (name, source, size) is asked for first; nothing is pulled on Argon's own.
- A6 on the M1: the ssh host.
- A2: Tinker (hosted LoRA) only with the owner's yes, phrasings only.
- A1: the M1's ssh host if `LUMINA_REMOTE` is not set.

## Landing into hot/dev (the protocol, 2026-12-02)

- Argon commits on `cursor/argon` only, small commits, each report with its code. It never checks out, merges into or
  pushes `hot/dev`, and never pushes to GitHub.
- Argon may change: `docs/argon/**`, `Tools/vision-router/shipping/**`, `Tools/vision-router/siglip_server.py`,
  `Tools/loose-phrasing/**` (new files; `REPORT.md` appended, never rewritten), `Tools/culleval/**`, `Tools/masklab/**`.
  Never: the page (`design/handoff/**`, `Lumina/Sets/Web/**`), `plumbing.js`, anything under `Lumina/`,
  `Tools/parity/rules-v1.json`, `criteria.json`, `golden.json`, `docs/release/**`, CI workflows.
- Before starting a task: `git -C ~/lumina-cursor/argon merge hot/dev` (a conflict outside Argon's files is not
  resolved by Argon: it stops and writes the file names in STATUS.md).
- When a task is done: the STATUS.md line reads `A<n> · done on cursor/argon <sha> · ready to land`. A Claude
  session (this one or the landing session) then runs `python3 Scripts/trust_check.py`, `python3 Scripts/page_bytes.py`,
  `make parity-test culleval-test masklab-test` as the touched areas need, merges `cursor/argon` into `hot/dev`
  (`git -C ~/Library/Caches/com.lumina.dev/hot merge cursor/argon`), merges `hot/dev` back into `cursor/argon`, sets
  the queue row to `done`, and pushes `hot/dev` to GitHub as the branch `hot/dev` (a backup, never main).
- A task that needs a change outside Argon's files ends with a Proposal in its report; a Claude session makes it.

### App work by Argon (owner ruled 2026-12-02 evening)

**Split ruled 2026-12-03: UI work by Claude, model work by Gemini.** Model work = models, evals, thresholds,
signals, grouping rules, the look's maths (blown skies stays Argon's). UI work = the page's layout, keys, input
handling, copy (device inputs moves to Claude). A model result that needs a UI change ends with a Proposal; Claude
makes it.

The owner may hand Argon app work directly (first two: fixing blown skies; handling all common device inputs).
For those prompts the file list above does not apply: Argon may edit `design/handoff/lumina-cull/`,
`Lumina/Sets/Web/plumbing.js`, `Lumina/Sets/**` and `Lumina/Sets/Look/**`. The rest of the protocol holds:
commits on `cursor/argon`, never into `hot/dev` itself, a REPORT and a STATUS line per prompt, and before the
STATUS line says `ready to land`: `(cd design/handoff/lumina-cull && node lumina-core-v4.test.mjs)`,
`node Tests/web/plumbing-harness.mjs`, `python3 Scripts/page_bytes.py` (13 / 13), `python3 Scripts/trust_check.py`;
for a look change also `make parity-check` and the held-out tolerance in AGENTS.md "Parity" (all three copies of
the maths together); for an input change the probe's key / scroll scenarios (a Claude session runs `probe.sh`,
Argon never types into a Lumina window). Claude reviews the diff and lands as before.
