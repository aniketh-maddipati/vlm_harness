# Gemini Argon in Cursor: the ask-line measurement track · 2026-12-02

Paste this whole file as the first message to a Gemini Argon agent in Cursor on the owner's Mac. It is
written for an agent with **no access to the Claude threads**. Read it, then `AGENTS.md` at the repo
root, then `Tools/vision-router/SHIPPING.md`, before you run anything. The earlier Argon briefs
(`docs/HANDOFF-GEMINI-ARGON-MODEL-EVAL.md`, `docs/masking/HANDOFF-GEMINI-ARGON-EVAL.md`) are a
different track (colour, masks); their standing rules apply here too.

Why you: Claude sessions carry the page, the bridge and the integration branch, and they are
token-expensive. The work below is measurement, tools and fine-tuning: self-contained, numbers in,
numbers out, nothing that touches the page bytes or the native bridge. It splits cleanly.

## 1. What Lumina is, in five lines

- A native macOS culling app for Sony ARW shooters. The UI is one HTML page
  (`design/handoff/lumina-cull/Lumina Sets v12.dc.html`) shipped byte for byte in a WKWebView;
  `Lumina/Sets/Web/plumbing.js` is the only app-side difference; native code in `Lumina/Sets/Core`.
- The **ask line**: plain words in, photos out. "the Bund at night, not the tower, only sharp ones"
  becomes chips with counts; nothing applied without ⏎; ⌘Z undoes. Grammar in
  `design/handoff/lumina-cull/lumina-ask.js`; unknown words go to a 4B text model for a rewrite and
  a plan; content words go to SigLIP 2 (image match) plus Vision labels plus a 4B caption index.
- Today all of that is **Debug only** over loopback: LM Studio on `127.0.0.1:1234`
  (`qwen3-4b-instruct-2507-mlx`, `qwen3-vl-4b-instruct-mlx`), a SigLIP 2 Python server on
  `127.0.0.1:1236` (`Tools/vision-router/siglip_server.py`). Release compiles none of it.
- Trust rules (`docs/release/TRUST.md`): nothing leaves the Mac, no network in the app, cards
  read-only, originals untouched. Measurement tools may download public weights and datasets; they
  never upload the owner's photos, captions or labels anywhere, to any API, Tinker included.
- Integration branch: **`hot/dev`** (local only, worktree `~/Library/Caches/com.lumina.dev/hot`).
  Claude merges into it, fast-forward only. You never merge, rebase or push; see §3.

## 2. Where the numbers stand (measured, 2026-12-02)

| What | Number | Where it comes from |
|---|---|---|
| Thing-word search, Shanghai card, 8B judge | P 0.87 · R 0.81 (target R 0.85) | `Tools/vision-router/thing_eval.py`, `ask_recall.mjs` |
| Planner on free phrasing, Qwen3-4B via LM Studio | 41 / 96 right, held-out 18 / 48, 655 ms | `Tools/loose-phrasing/eval.json`, `baseline.mjs` |
| Same weights, Q4_K_M GGUF through llama.cpp (grammar) | 38 / 96, 18 / 48, 0.55 s, 3.25 GB resident | `Tools/vision-router/SHIPPING.md` §2 |
| Same weights, MLX in-process | 37 / 96, 16 / 48, 510 ms, 3.3 GB peak | SHIPPING.md |
| Apple Foundation Models | 11–14 / 96, 2.3–3 s, service faults | SHIPPING.md (rejected) |
| SigLIP 2 base as Core ML, ANE | image 185 MB · 4.6 ms; text 565 MB (int8 283 MB) · 1.9 ms; kept sets 19/20 = server | SHIPPING.md §1 |
| Nonsense phrases that still return photos | 7 / 61 | `Tools/loose-phrasing/cantfilter.mjs` |
| Still missed by search | food, boats, hazy sunrise, scooters, the fox statue | the recall session's notes |
| Stacks: blurred retake guard, November (3,311 ARWs) | 457 → 446 cells, 14 joins, 14/15 right | `~/LuminaEvidence/fluid-canvas/stacks-2026-12-02/` |
| Stacks: panorama frames folded as retakes | 4 of 60 stacks, no signal found yet | same folder, `november-pan.json` |
| Culling eval (rows, stacks, auto keeps vs real keeps) | tool exists, one photographer's keeps | `Tools/culleval/README.md` |

Evidence, fixtures and anything with a photo in it live under `~/LuminaEvidence/` (never the repo,
which is public). Shoots: the Shanghai card copy (58 ARWs, `~/LuminaEvidence/vision-router/`),
November 2026 (`/Volumes/T7/november_2026/RAWS`, 3,311 ARWs, read-only), the T7 video fixtures.

## 3. How we work together (the linkage)

- **Your worktree:** `~/lumina-cursor/argon`, branch `cursor/argon`, cut from `hot/dev`. Claude made
  it. Commit there, on that branch, as often as you like. Do not create other worktrees from
  `~/vlm_harness` (that checkout holds the owner's uncommitted work) and never check out `hot/dev`
  or `main` yourself.
- **Inbox (Claude → you):** `docs/argon/QUEUE.md` on `hot/dev`. Claude owns it. Rows are
  `ready · taken · done · held · dropped`. Take the first `ready` row, top to bottom. When Claude
  adds rows it merges `hot/dev` into `cursor/argon` for you (or tells you to run
  `git merge hot/dev` in your worktree; that is the one git operation on another branch you run).
- **Outbox (you → Claude):** `docs/argon/reports/REPORT-<id>.md`, committed on `cursor/argon`, one per
  task: what was measured, on which shoot, the numbers as a table, what was not tested, what you
  propose next. Append one line per task to `docs/argon/reports/STATUS.md`:
  `<id> <short sha> done|blocked · <one sentence>`. Claude reads your worktree directly; you never
  need to push or merge for a report to be seen.
- **Landing:** when a report says `done`, a Claude session checks it and merges `cursor/argon`
  into `hot/dev`. Ask nothing of `main`; a separate landing session cuts PRs from `hot/dev`.
- **Questions:** a `## Question for Claude` section at the end of a REPORT, one question per
  line. The owner relays it. Do not block on it: finish what does not depend on the answer.
- **The owner's standing rules:** everything heavy on the T7 (`/Volumes/T7`: caches, weights,
  datasets, renders; set `HF_HOME`, `TORCH_HOME`, `PIP_CACHE_DIR`, `TMPDIR` there first and stop if
  it is not mounted); clean temp files after each run; only Apache-2.0 / MIT / BSD may ship;
  research-only data is for scoring only; never type into or click a running Lumina window; never
  start a screen-owning test (`Scripts/probe.sh`) without the owner's word; `~/LuminaEvidence/.tests-off`
  is the owner's kill switch, never remove it; `lms ps` before `lms load`; ask before downloading
  any model (name, source, size) except the ones a row below names.
- **What you do not touch:** the page files (`design/handoff/`, `Lumina/Sets/Web/`), `plumbing.js`,
  `Lumina/Sets/Core`, `docs/release/TRUST.md`, `.github/`. If a finding needs a change there, write
  it in the report as a proposal with the measured gain, and Claude makes the change.

## 4. The queue (also in `docs/argon/QUEUE.md`)

Each row: the task, what done looks like, the checks to run. Every number in a report is measured
on named hardware and a named shoot, never estimated; what was not measured says so.

### A1 · The memory budget: what runs on an 8 GB M1 and a MacBook Air
Owner's question: "what is the max we can have in the app to run smoothly on MacBook Airs and M1s".
Measure, do not reason. The M1 8 GB rig is reachable over ssh (`LUMINA_REMOTE=user@m1.local`,
see `Scripts/probe_remote.sh` for how the probe gets there; ask the owner for the host if that
variable is not set). On it and on this M4 Pro: the Core ML SigLIP pair (`Tools/vision-router/shipping/siglip_bench.swift`),
the llama.cpp GGUF (`Tools/vision-router/shipping/`, model already at
`~/LuminaEvidence/models/qwen3-4b-gguf/`, approved), and both together while the Edit canvas's
budget is held (bases ≤ 300 MB, region tiles 150 MB, export target 512 MB on 8 GB, from AGENTS.md).
Report: resident and peak memory, cold load, ms per ask and per photo, swap-ins, thermal state,
for 4B Q4_K_M, and for the smaller Qwen3 sizes (1.7B, 0.6B: same hub repo family, Apache-2.0,
name file and size in the report before downloading) with their 96-phrasing score from
`Tools/loose-phrasing/baseline.mjs`. Done when there is a table per machine and one sentence per
machine saying which set fits with 2 GB of headroom, and which does not.

### A2 · Planner fine-tune: Qwen3-4B on the 96 phrasings, held out honestly
The planner reads 41/96 free phrasings right. Fine-tune a LoRA on this Mac with MLX
(`mlx_lm.lora`), training data = the phrasings and their expected plans in
`Tools/loose-phrasing/` (no photos, no captions; if you need more examples, write them by hand
or generate them from the grammar in `lumina-ask.js`, never from the owner's shoots). Split by
phrasing family so the held-out 48 stay unseen. Report: before/after on the 96 and the 48, per
family, latency and size of the adapter, and whether the merged weights still score the same
through llama.cpp Q4_K_M (that is the shipping route). Tinker (Thinking Machines' hosted LoRA)
is allowed only if the training set is phrasings alone and the owner says yes first; write that as
a question. Done when the held-out 48 improve without the 96 regressing, or the report says the
ceiling and why.

### A3 · The thing-word eval set: the misses, and the nonsense phrases
Add the known misses to `Tools/vision-router/thing_eval.py`'s set: food, boats, hazy sunrise,
scooters, the fox statue, each with judge labels from the 8B (`thing_judge.py`) on the Shanghai
card, and ten more phrasings a photographer would type (people walking, reflections on water,
signs, night market, bridge). Add the 61 nonsense phrases from `Tools/loose-phrasing/cantfilter.mjs`
to the same harness and score "returns 0" as the right answer. Report P/R per word before any
change, then try, in the harness only: caption words as synonyms, a per-word floor from the
judge, SigLIP prompt templates ("a photo of X" vs bare X). Propose the one change with the best
held-out gain. Done when the set is committed (no photos, no file names; ids only) and the report
has the table.

### A4 · Per-user keeps as the answer key (`Tools/culleval`)
Extend `Tools/culleval` to read each user's keeps from XMP (ratings, picks; Lightroom's sidecars
are already merged by the app) and report per user: precision of the page's soft / blown / in
focus flags against what they kept, how often each flag is overruled, and stack agreement (did
they keep the stack's proposed pick). Add a timed first-pass log reader (the page logs decisions
with times in its session; look at `Tools/culleval/culleval-app.mjs` and the probe dumps) for
seconds per decision with and without stacking. Synthetic tests on Linux (`make culleval-test`).
Done when one real shoot (November, the owner's own keeps) is scored and the report lists which
flags to fix or remove, with numbers.

### A5 · A signal for panorama frames in stacks
4 of 60 November stacks are pans folded as retakes (`~/LuminaEvidence/fluid-canvas/stacks-2026-12-02/november-pan.json`
names them: 01548–53, 00772–76, 01048–50, 01241–43). FeaturePrint drift, Vision translational
registration and a column-profile shift all failed to separate them from retake runs. Try, on the
embedded previews only (exiftool `-b -PreviewImage`, read-only): a phase-correlation shift per
pair, horizon/vanishing-line angle drift, overlap ratio from ORB/SIFT matches (OpenCV, BSD).
Score: the 4 pans vs the other 56 stacks. Done when a report says which signal, if any, gets all
4 with at most one false stack, with the threshold, or that none does.

## 5. Checks you may run, and may not

May: anything under `Tools/` and `Tests/web` that runs headless (`node Tests/web/ask-*.mjs`,
`make culleval-test`, `make parity-test`, Python tests), `python3 Scripts/trust_check.py`,
`xcodebuild … -only-testing:LuminaLogicTests` with the guard
(`python3 Scripts/test_guard.py run --name argon --limit 900 -- <command>`; exit 75 means tests
are off or the screen is held: write it down and stop).
May not: `Scripts/probe.sh` in any mode, UI tests, `Scripts/release.sh`, `Scripts/install_app.sh`,
`dev.sh`, anything that opens a Lumina window, `sets_sync_design.sh`.

## 6. Report shape

```
# REPORT-A1 · <title> · <date> · <sha>
Hardware: … · Shoot: … · Models: name / file / size / sha
## Numbers
| … |
## Not measured
- …
## Proposal (optional)
- change, where, measured gain
## Question for Claude (optional)
- …
```
