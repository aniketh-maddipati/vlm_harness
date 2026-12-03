# Tools/ask-planner: the ask planner LoRA (level 4 of the ask line), trained on Tinker

The ask line's level 4 turns an ask the grammar, word fixes and worked examples couldn't run into a program over canvas ops
(`docs/ask-canvas/SPEC.md` §4). Here a small open model learns that language by LoRA fine-tuning on Tinker (Thinking
Machines' hosted training) from the checked ask → program pairs in `~/LuminaEvidence/ask-planner/data.jsonl`. It is meant
to run locally in the end, through MLX: nothing leaves the Mac at run time.

- **Text only.** Training uploads the asks, the planner card (handles, counts, words: no paths, no file names, no pixels) and
  the programs. No photo, no pixel, no owner shoot. `held` and `spare` rows are never uploaded for training; `held` prompts
  (without their programs) are sent to Tinker's sampler to measure.
- **The key** is read from Keychain into the process's environment by the caller and never printed or written:
  `TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" …`.
- **Evidence** (data, runs, predictions, reports) lives in `~/LuminaEvidence/ask-planner/tinker/`, never in the repo.
- `~/LuminaEvidence/.tests-off` stops `train.py` and `tinker_plan.py` before they start (and `train.py` between steps).

| File | What it does |
|---|---|
| `card.mjs` | `plannerCard(text)`: the state card (`Tools/askplan/card.mjs`) cut so the whole prompt stays ≤ 400 Qwen tokens (p50 ~365) |
| `sys.json` | The system line, the same in training and at run time |
| `prepare.mjs` | `data.jsonl` → `tinker/data/{train,val,held}.jsonl`: chats (system, user = card + ask, assistant = the program). Val = every 20th train family, whole |
| `train.py` | LoRA SFT on Tinker: loss, val loss, tokens and estimated USD per step; refuses a run whose estimate is over `--max-usd`; saves sampler weights |
| `tinker_plan.py` | The held prompts through Tinker's hosted sampler (greedy, no thinking) → `preds.jsonl` for `eval.mjs --runner pred` |
| `gate.mjs` | The safety gate a program passes before the page may preview it: validate, then drop change ops the ask's words don't call for, then `can` |

## Run

```bash
EV=~/LuminaEvidence/ask-planner/tinker; PY=~/LuminaEvidence/venv-tinker/bin/python   # arm64 venv: tinker, tinker-cookbook
node Tools/ask-planner/prepare.mjs
TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" $PY Tools/ask-planner/train.py --run r1 --model Qwen/Qwen3.5-4B --epochs 3
TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" $PY Tools/ask-planner/tinker_plan.py --sampler "$(jq -r .sampler $EV/runs/r1/result.json)" --out $EV/eval/r1.jsonl
node Tools/ask-planner/gate.mjs --in $EV/eval/r1.jsonl --out $EV/eval/r1-gated.jsonl
node Tools/askplan/eval.mjs --runner pred --file $EV/eval/r1.jsonl --model r1 --out $EV/eval
node Tools/askplan/eval.mjs --runner pred --file $EV/eval/r1-gated.jsonl --model r1-gated --out $EV/eval
```
