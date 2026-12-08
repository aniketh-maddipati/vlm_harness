# Tools/skim-planner: the Mac's own model for Skim's ask line, trained on Tinker

Skim's ask line reads a sentence with its grammar reader (`LuminaAsk.surface('skim').loose`). In Debug builds a sentence or a
clause the reader can't read (`kind: 'find'`) goes to a model on this Mac (`lumina.video.askModel`, LM Studio on the loopback),
which answers `{"steps":[…],"cant":[…]}` in the reader's own words; the page reads every step again and runs only what reads.
Here that model is trained (a LoRA on Tinker) and measured. It trains and measures only: no app or page file changes, and the
app keeps asking the model it asks today.

- **Text only, all made up.** A shoot is drawn from a seed (`world.mjs`), a sentence is built from phrase lists written here
  (`phrases.mjs`). Nothing of a real shoot (clip, file name, path, pixel) is in the data or sent anywhere. The owner's own
  sentence of 2026-12-07 is in the held-out set only (`legacy.mjs`), and held-out prompts go to Tinker's sampler without gold.
- **Local only at run time** (ruled 2026-12-07): Tinker trains and scores; the result runs through MLX / LM Studio on the Mac.
- **Guards**, as `Tools/ask-planner`: `~/LuminaEvidence/.tests-off` stops every script; the key is read from Keychain into the
  process's environment by the caller and never printed; a run estimated over $5 is refused; the task stops at $20
  (`~/LuminaEvidence/skim-planner/ledger.jsonl`).
- **Evidence** (data, runs, answers, scores, the MLX build): `~/LuminaEvidence/skim-planner/`, never in the repo.

## The data set

One sentence is one to six parts, glued the way people run things together, typed anywhere from tidy to broken (dropped
apostrophes, typos, shifted spaces, capitals, "uh"). A part is one of: an action (mark, look), a search for something only a
person can see (a dog, a mood, the intro), a question, a wish ("if only the long ones floated up"), work the canvas doesn't do
(subtitles, a trailer), or one of the four whole steps (rec709 on / off, propose windows, wait for me, folders). The sentence
goes through the page's own splitter (`steps`) and reader, and **a row is made exactly where the page would ask the model**:
a whole sentence or one clause that reads as `find`, with the brief of that shoot as the system prompt.

Gold is checked by running it (`run.mjs`, the page's run of steps): every gold step reads as a non-`find` kind on that shoot,
none moves the views, a mark acts on what the step before showed. What nobody can measure is `cant` with no step for it.

Held out: every held row uses a held phrasing frame (and held words, shoots and glue) that no train row uses; a train row within
one word of a held row is dropped. Also held out, with hand-written gold on the shoot they were first measured on: the 20
sentences of `brief-eval.mjs`, the five compound sentences of `run-model.json`, and the owner's sentence, whole and by clause.

## The score

`ok`: every step reads, none moves the views or has nothing to act on, clips change only where the sentence asks, `cant` where
it names what nobody can measure, something is done where something was asked. `exact`: ok, and the clips changed, the whole
steps taken and the view left up are the gold's. `unsafe`: a clip marked or given a look that the gold does not touch.
Whole compound sentences are also run end to end as the page runs them (the reader's clauses as typed, the model's steps for
the rest); that number has a ceiling the model can't lift, because some clauses the reader takes for something else.

| File | What it does |
|---|---|
| `world.mjs` | Made-up shoots (`shoot(seed)`, and `fixed()`, the shoot `brief-eval.mjs` measured on) and the page's reader over them |
| `phrases.mjs` | The wording, split T (train) / H (held), and `mess`: how it is typed |
| `gen.mjs` | Sentences → rows; `data/{train,val,held,held-sentences}.jsonl`, `stats.json` |
| `legacy.mjs` | The earlier sentences with hand gold (held out) |
| `run.mjs` | The page's run of a step list on a shoot, and `score(row, answer)` |
| `score.mjs` | Answers → the held-out table (by length, typing, kind, intent), end-to-end sentences, latency |
| `local_eval.mjs` | The held rows to LM Studio on the loopback, exactly as `SetsAskModel` asks (schema, temperature 0, 200 tokens) |
| `tinker_skim.py` | `train`: LoRA SFT, a checkpoint and a held-out score after each epoch; `sample`: held rows through Tinker's sampler |
| `local_build.py` | The trained LoRA → merged → MLX 4-bit on this Mac (`--lmstudio` links it for LM Studio) |

## Run

```bash
EV=~/LuminaEvidence/skim-planner; PY=~/LuminaEvidence/venv-tinker/bin/python
K='TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)"'
node Tools/skim-planner/gen.mjs                                                            # the data set (seeded: the same every time)
node Tools/skim-planner/local_eval.mjs --model qwen3-4b-instruct-2507-mlx --name before-local   # the model the app asks today
node Tools/skim-planner/score.mjs --preds $EV/eval/before-local.preds.jsonl
eval $K $PY Tools/skim-planner/tinker_skim.py sample --name before-tinker-base             # the untrained base, as a control
eval $K $PY Tools/skim-planner/tinker_skim.py train --run k1
eval $K $PY Tools/skim-planner/local_build.py --name k1 --state "$(jq -r '.epochs[-1].state' $EV/runs/k1/result.json)" --lmstudio
node Tools/skim-planner/local_eval.mjs --model skim-planner-k1 --name after-local-k1 && node Tools/skim-planner/score.mjs --preds $EV/eval/after-local-k1.preds.jsonl
```

Numbers and the recommendation: `~/LuminaEvidence/skim-planner/REPORT.md`.
