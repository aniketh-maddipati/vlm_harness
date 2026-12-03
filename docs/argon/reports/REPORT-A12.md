# REPORT-A12 · Shipping planner prompt v3 + validator on llama.cpp · 2026-12-02 · b21355f6

Hardware: Apple M4 Pro · 24 GB · macOS 27.0.1 · Evidence: `~/LuminaEvidence/vision-router/shipping/rewrite-a12-*.jsonl` · Weights: `~/LuminaEvidence/models/qwen3-4b-gguf/Qwen3-4B-Instruct-2507-Q4_K_M.gguf` · LMS: `qwen3-4b-instruct-2507-mlx` on `:1234`

Tool change only: [`Tools/vision-router/shipping/rewrite_eval.mjs`](../../Tools/vision-router/shipping/rewrite_eval.mjs) — ports prompt v3 (`PROMPT=v3` from `Tools/loose-phrasing/prompt.mjs`), the validator (`validate` → cantfilter → gate), and the two-reading agree rule onto the llama.cpp path that already uses [`llama_plan.py`](../../Tools/vision-router/shipping/llama_plan.py). Prompt text only; no fine-tune. Schema `{steps, cant}` (rewrite path), not the plan schema.

## Numbers

| candidate | half | action exact | meaning | declined (traps) | p50 / p95 ms | peak RSS MB |
|---|---|---:|---:|---:|---:|---:|
| LMS v3 + schema (baseline) | all | **58 / 79** | 73 / 96 | 13 / 17 | 286 / 424 | — |
| LMS v3 + schema | held | **27 / 39** | 34 / 48 | 6 / 9 | 282 / 375 | — |
| llama.cpp Q4_K_M · grammar **on** + v3 + validator | all | **58 / 79** | **74 / 96** | 13 / 17 | 299 / **510** | **3240** |
| llama.cpp · grammar on | held | **29 / 39** | 37 / 48 | 7 / 9 | 299 / 479 | 3240 |
| llama.cpp · grammar **off** + v3 + validator | all | 57 / 79 | 73 / 96 | 14 / 17 | 200 / **314** | **3117** |
| llama.cpp · grammar off | held | 29 / 39 | 37 / 48 | 7 / 9 | 203 / 270 | 3117 |

Two-reading agree (grammar on + off, validated outs):

| half | shown_right | shown_wrong | pick_has_right | declined_clean | silent | unsafe_shown |
|---|---:|---:|---:|---:|---:|---:|
| all | 53 | 12 | 2 | 18 | 7 | 0 |
| held | 26 | 6 | 1 | 10 | 3 | 0 |

Targets met on grammar **on**: 58 / 79 actions, held-out ≥ 27 / 39 (measured 29 / 39), p95 **510 ms ≤ 1 s**, peak RSS **3240 MB ≤ 3.3 GB**. Grammar off is one action short (57 / 79) and faster / lighter; shipping default should keep grammar on.

A1's plan-schema path (38 / 96) is a different scorer; this report is the rewrite path that LM Studio already hit at 58 / 79.

## Not measured
- App wire of `rewrite_eval`'s validator into `plumbing.js` / SetsAsk (page + bridge outside Argon files).
- Agree UI ("did you mean…") when the two readings disagree — numbers only here.
- M1 8 GB resident with Q4_K_M + SigLIP + Edit (A1 tier; not re-run).

## Proposal
- Land `rewrite_eval.mjs`. Ship llama.cpp asks with **grammar on** + prompt v3 + validator; keep grammar-off as the second reading for the agree rule.
- Claude / app: call the rewrite schema through llama.cpp the same way LMS does today; drop the plain plan-schema prompt that scored 38 / 96.

## Question for Claude
- Wire the validator (cf + gate) in the Mac bridge before showing steps, or keep it Node-side until the page port?
