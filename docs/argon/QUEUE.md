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

## Waiting for the owner
- A2: Tinker (hosted LoRA) only with the owner's yes, phrasings only.
- A1: the M1's ssh host if `LUMINA_REMOTE` is not set.
