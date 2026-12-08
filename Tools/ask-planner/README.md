# Tools/ask-planner: the ask planner LoRA (level 4 of the ask line), trained on Tinker

The ask line's level 4 turns an ask the grammar, word fixes and worked examples couldn't run into a program over canvas ops
(`docs/ask-canvas/SPEC.md` §4). Here a small open model learns that language on Tinker (Thinking Machines' hosted LoRA
training) from the checked ask → program pairs in `~/LuminaEvidence/ask-planner/data.jsonl`: SFT, then RL with the data
set's checker as the reward. It is meant to run locally in the end through MLX: nothing leaves the Mac at run time.

- **Text only.** Training sends asks, the planner card (handles, counts, words: no paths, no file names, no pixels) and
  programs. No photo, no pixel, no owner shoot. `held` and `spare` rows are never trained on; the 300 held prompts
  (without their programs) are sent to Tinker's sampler to score checkpoints. Generated and hand-written rows within one
  word of a held or spare ask are dropped.
- **The key** is read from Keychain into the process's environment by the caller and never printed or written:
  `TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" …`.
- **Evidence** (data, runs, predictions, reports) lives in `~/LuminaEvidence/ask-planner/tinker/`, never in the repo.
- `~/LuminaEvidence/.tests-off` stops every script here before it starts (and train / RL between steps).
- **Models.** Tinker trains nothing smaller than Qwen3.5-4B (no Qwen3-1.7B / 4B there). A smaller student is trained
  locally with mlx-lm (`mlx_local.py` runs it) once the owner approves its download.

| File | What it does |
|---|---|
| `card.mjs` | `plannerCard(text)`: the state card (`Tools/askplan/card.mjs`) cut so the whole prompt stays ≤ 400 Qwen tokens (p50 ~365). The app's hook must make the same cut |
| `sys.json` | The system line, the same in training and at run time |
| `prepare.mjs` | `data.jsonl` (+ `--extra` generated rows) → `tinker/data/{train,val,held}.jsonl`; `--test rows` writes prompts only (`prompts.mjs`) |
| `train.py` | LoRA SFT: loss, val loss, tokens, est. USD per step; `--held-every N` scores the held asks and stops after `--patience` evals without a gain; refuses a run estimated over `--max-usd` |
| `rl.py` | GRPO-style RL from an SFT state: k samples per train prompt, `reward.mjs`, group-centred advantages, importance-sampling loss; held evals and early stop as above |
| `reward.mjs` | The reward, as a line server: exact program +1, partial = 0.5 × step F1 (+0.2 same intent), invalid −0.5, `can` refuses −0.3, a change the gold doesn't make −1. Runs the program with `Tools/askplan/lang.mjs` (the data set's checker, the op contract with `can`), which agrees with the page on every row the page can run (987/987); the page's `luminaCanvas.run` takes page ops, and the SPEC → page adapter isn't built yet |
| `heldeval.py` | Held-out program / intent / valid / unsafe from a run's own sampling client (~$0.05 a call) |
| `tinker_plan.py` | Any prompts through a Tinker sampler → `preds.jsonl` (`--alts n` also samples n answers for the consensus gate) |
| `eval_run.sh` | One checkpoint, raw + gated (+ `ALTS=5`: consensus) scores on the held asks |
| `gate.mjs` | What a program passes before the page may preview it: validate; a change op needs a word in the ask that calls for it; `--agree k`: and k of the extra samples must hold the same change; `--meaning`: run it on the world (`lang.mjs`, the reward's executor) and refuse a change the ask doesn't name (content words and "look"/"make" alone license nothing), a look by name ("like a Wes Anderson film"), or a keep / mark outside the bursts the ask names. `--gold --split train` measures false refusals (2.0 % train, 1.3 % held; unsafe on held 26 → 6 for the local 4-bit) |
| `expand_llm.py` | Rewordings of train asks by a large hosted model (Qwen3.6-35B-A3B), each verified by the same model against its source; `check_extra.mjs` runs them through the checker |
| `check_hard.mjs` | Hand-written programs for real phrasings (prosim's pro phrases, live-loop failures) through the checker and the held-out guard |
| `mlx_local.py` | The planner on this Mac through mlx-lm: latency, decode tokens/s, peak memory |
| `sft_local.py` | A small student (Qwen3.5-0.8B / 2B) trained on this Mac in ~4 GB: logits for the answer tokens only, every layer recomputed in the backward pass, batch 1 × accumulation, stops itself past `--max-gb` (mlx_lm lora needs 6–19 GB here: the 248k vocabulary and the linear-attention backward) |
| `round_rows.mjs` | The owner's asks (`export-log.mjs` / `stream_to_train.py` rows {ask, program, label[, card]}) → chat rows: kept / good / rephrase, and `wrong` on its `meant` program; programs validated, held / spare asks and their one-word neighbours dropped, rows an adopted round already trained (`rounds/trained.txt`: the ready files are rolling sets) dropped; a program outside the data set's own vocabulary (keys, ops, by / key / kind values of the train split) is refused (`noncanon`), and a keep / un-keep / mark only trains when the ask says keep, pick, unkeep or mark; the counts go into the ledger |
| `round.py` | One automatic round (owner, 2026-12-03): ≥ 50 rows, estimate ≤ $1, credit left ≥ $1, stops at $50 total (`rounds/ledger.jsonl`); SFT from the current state with replay; held 300 meaning-gated after; adopted only if better and not less safe; `--local` builds the 4-bit MLX (`mlx/current`) when the Mac has room, then `lms unload ask-planner` so the app's warm loads `ask-planner-current` |
| `round_watch.sh` | One pass over `~/LuminaEvidence/asks/ready-<n>.jsonl`: the oldest file no round took yet → `round.py --local`. The standing trigger is loop-infra's launchd agent (`com.lumina.loop.rounds`) |

## Run

```bash
EV=~/LuminaEvidence/ask-planner/tinker; PY=~/LuminaEvidence/venv-tinker/bin/python   # arm64 venv: tinker, tinker-cookbook
K='TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)"'
node Tools/ask-planner/prepare.mjs [--extra $EV/expand/x1.checked.jsonl]
eval $K $PY Tools/ask-planner/train.py --run s1 --rank 16 --epochs 3 --held-every 24
eval $K $PY Tools/ask-planner/rl.py --run rl1 --from-run s1 --steps 40 --held-every 10
ALTS=5 bash Tools/ask-planner/eval_run.sh s1-final "$(jq -r .sampler $EV/runs/s1/result.json)"
eval $K $PY Tools/ask-planner/expand_llm.py --cats chain,find --limit 600 --out $EV/expand/x1.jsonl
node Tools/ask-planner/check_extra.mjs --in $EV/expand/x1.jsonl --out $EV/expand/x1.checked.jsonl
```

## Plugging it into the app (not done here)

The app's planner hook (`SetsAskPlanner`, `askPlan`, off unless the `askPlanner` default is set) is model-agnostic: it
takes a prompt and gets text back, then runs the Swift port of the validator. A local LoRA planner plugs in as a third
backend beside `fm`: `askPlanner = mlx` → the merged 4-bit model loaded once in-process (mlx-swift) or a helper; prompt =
`sys.json` + `plannerCard(lumina.askCard())` + the ask; greedy, no thinking, ≤ 300 tokens; then the same validator, then
the gate (change ops need the ask's words), then preview, ⏎ applies. Numbers: see the session report in
`~/LuminaEvidence/ask-planner/tinker/REPORT.md`.

## Skim's planner

The same pipeline for Skim's ask line (a clause the reader can't read → the reader's steps, on the Mac's own model) lives in
`Tools/skim-planner/` with its own data set, scorer and guards: see its README.
