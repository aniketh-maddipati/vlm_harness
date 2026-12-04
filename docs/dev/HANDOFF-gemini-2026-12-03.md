# Gemini → Claude Handover: Grouping, Culleval & Model Evals (2026-12-03)

Branch `claude-handoff/gemini-grouping-evals` (cut from `4a29bac7`, ancestor of `origin/hot/dev`). Holds only the A15 `buildShoot` / `autoGroups` work + tests + this handover doc. Do not merge straight to `main`; rebase onto `hot/dev` (which since `4a29bac7` touched `lumina-core-v4.js` in `b15c74bc`, `e7c54c73`, `6e31c502`).

## Thresholds & Grouping Constants

| Parameter / Surface | Old → New | Measurement & Evidence (`~/LuminaEvidence/...`) | Status |
|---|---|---|---|
| `buildShoot` visual stack join (`lumina-core-v4.js`) | `dHash ≤ 6` → `dHash ≤ 10` (`gap ≤ 2 s`; hard split `dHash ≥ 28` kept) | 9 shoots / 505 hand groups (`culleval/report/20261203-033157/report.md` → `20261203-034222/report.md`): P `100% → 100%`, R `24.2% → 62%`, over-splits `427 → 192` | `on branch` |
| `buildShoot` focus-ratio join (`lumina-core-v4.js`) | none → `focusRatio ≥ 0.85` (`gap ≤ 2 s`, known `dHash < 28`) | Same 9-shoot A15 run above; A9 forced-cut estimate (`culleval/report/oversplit-2026-12-03T0040/`) predicted R `71.7%` / `145` over-splits | `on branch` |
| `buildShoot` `autoGroups` + bracket join | none → `autoGroups[]` (`id,rowId,kind,memberIds,joins,bestPick,suggestedKeepIds`), `releaseMode2 ∈ {2,3}` join | 12 A15 unit tests in `design/handoff/lumina-cull/lumina-core-v4.test.mjs`; rows unchanged (`0` bursts cut) | `on branch` |
| `buildShoot` gap ceiling | `≤ 2 s` kept (`≤ 3 s` rejected) | `culleval/report/oversplit-2026-12-03T0040/`: `gap ≤ 3 s` broke precision (`96.6%` at `dHash ≤ 6`, `85.0%` at `dHash ≤ 10`) | `proposal only` |
| Release Ask can't-tell band (A18, `SetsAskMatch`) | `strong ≥ 0.1` → `best ≥ 0.02 ∧ score ≥ 0.25 × best` | `vision-router/release-ask-words-2026-12-03.md`: SigLIP alone P `0.896`/R `0.074`; + Vision labels P `0.940`/R `0.272`, `0` absent hits | `proposal only` |
| Edit-look `outputTransform.mapper` | `clamp` → `sigmoid` (rejected) | `docs/masking/eval/2026-10-28-mapper-sigmoid.md` (109 edits/94 RAWs): median/p95 `2.38/8.10 → 2.40/8.13` (> `8.07` ceiling) | `proposal only` |
| Shipping planner llama.cpp v3 + validator (A12), HAVE-question/exact `without` (A14), Kyoto 40-ask set (A13), A9 tool | prompt v3 + grammar on (`b21355f6`), `plan.mjs` (`e01ef62c`), `technical.json` (`4b786dcd`), `oversplit.mjs` (`dfac8bde`) | `vision-router/shipping/{rewrite-a12-*,plan-a14-after.jsonl,technical-score.json}`, `culleval/report/oversplit-2026-12-03T0040/` | `landed` (on `hot/dev`) |

## Eval Runs (Exact Commands, Data Paths & Results)

- **Core + A15 unit tests:** `(cd design/handoff/lumina-cull && node lumina-core-v4.test.mjs)` — synthetic fixtures; all pass (incl. 12 A15 tests).
- **Culleval unit tests:** `make culleval-test` — synthetic; 19 Node + 3 Python pass.
- **A9 over-split sweep:** `node Tools/culleval/oversplit.mjs --out ~/LuminaEvidence/culleval` (data: `~/LuminaEvidence/culleval/shoots.json` → `report/oversplit-2026-12-03T0040/`) — P `100%`, R `24.2% → 71.7%`, over-splits `427 → 145`.
- **A15 full 9-shoot culleval:** `make culleval` (data: `~/LuminaEvidence/culleval/shoots.json` → before `report/20261203-033157/report.md`, after `report/20261203-034222/report.md`) — P `100% → 100%`, R `24.2% → 62%`, over-splits `427 → 192`; keeps recall `90% → 78%` (P `40% → 39%`, F1 `0.56 → 0.52`); Lumina-stack best-pick `53% → 42%` (fixed hand groups `50%`, tries `40%` unchanged).
- **A12 llama.cpp rewrite eval:** `GRAMMAR=1 GGUF=~/LuminaEvidence/models/qwen3-4b-gguf/Qwen3-4B-Instruct-2507-Q4_K_M.gguf node Tools/vision-router/shipping/rewrite_eval.mjs llama a12-llama-v3-g1` (`~/LuminaEvidence/vision-router/shipping/rewrite-a12-*.jsonl`) — `58/79` actions, `29/39` held-out, `0` unsafe, p95 `510 ms`, `3240 MB` RSS.
- **A13 Kyoto technical asks:** `PROMPT=v3 GRAMMAR=1 node Tools/loose-phrasing/technical_score.mjs llama` (`~/LuminaEvidence/vision-router/shipping/technical-score.json`) — 40 asks / 157 steps: LMS plan `101` right / `16` unsafe; llama rewrite `98` / `12`.
- **A14 live planner misses:** `Tools/loose-phrasing/plan.mjs` (`~/LuminaEvidence/vision-router/shipping/plan-a14-after.jsonl`) — plan right `35 → 38/96`, held-out `16/48`, `0` rewrite loss.
- **A18 Release band sweep:** `python3 ~/LuminaEvidence/vision-router/release-band/release_band.py` (`~/LuminaEvidence/vision-router/release-ask-words-2026-12-03.md`) — see candidate row above.

## Known Issues, Half-Done Items & Left Out of Branch

- **A15 keeps regression (`90% → 78%`):** Larger stacks emit 1 suggested keep per stack, dropping all-with-keeps recall `90% → 78%` (P `40% → 39%`, F1 `0.56 → 0.52`) and Lumina-stack best-pick agreement `53% → 42%`. Needs an owner decision before landing to `hot/dev` (accept stricter keeps vs decouple `sugKeep` from `autoGroups` or tighten `focusRatio`).
- **A9 vs A15 gap:** A9's forced-cut simulation (`71.7%` R / `145` over-splits) overstated the live integrated `buildShoot` predicate (`62%` R / `192` over-splits); treat `make culleval` as ground truth.
- **App wiring not done:** A14 `plan.mjs` prompt lines are not yet mirrored to `Lumina/Sets/Web/plumbing.js` (`psys`/`PEX`); A12 validator (`cf`+`gate`) is not wired into native `SetsAsk`; A18 constant is not wired into `SetsAskMatch`.
- **Left out of this branch:** 8 untracked scratch files in `~/lumina-cursor/argon/Tools/loose-phrasing/results/` (`a14-after{,2,3}-v3.jsonl` were rejected rewrite trials regressing `58 → 54/57`; A12/A13/A14 JSON/JSONL copies duplicate full evidence in `~/LuminaEvidence/vision-router/shipping/` for already-landed commits `b21355f6`/`4b786dcd`/`e01ef62c`), plus owner's pre-existing dirty wireframe/masking edits in `~/vlm_harness` (`~/lumina-cursor/neon` was clean at `b15c74bc`).

## Open Questions & Next Measurements

1. **A15 keep policy:** Confirm with owner whether `90% → 78%` keeps recall is acceptable or sweep `focusRatio` / multi-keep stacks on `make culleval`.
2. **Ask line (A16–A18):** Add scoped read-only question schema (`current`/`selected`/`row`/`shoot`) for `"which of these have boats"` (A16); preserve multi-word/landmark spans + true AND/OR/NOT clause scoring (A17); validate A18 Release threshold (`P ≥ 0.85`, `0` absent hits) on Shanghai + November (incl. `boats`, `skyscrapers`, storefronts).
3. **Hardware & queue gaps:** Measure A1/A6 on physical M1 8 GB (`LUMINA_REMOTE` unset); follow up A19 (more stacks) & A20 (eyes/expressions) on `hot/dev`.

## Cloudflare `pages.dev` Deploys Note

- `lumina-beta.pages.dev` was deployed manually via `Scripts/build-beta-preview.sh` + `wrangler pages deploy` (`STILLS_PAGES_PROJECT=lumina-beta`) using an owner-supplied token, never touching `lumina-still` or `lumina-skim`.
- Draft PR #389 (`cursor/beta-preview-ai-203d`) holds the preview bridge and `/api/plan` function; the 39 non-person MIT-Adobe FiveK JPEGs and recomputed `sample-ai.json` live outside git.
