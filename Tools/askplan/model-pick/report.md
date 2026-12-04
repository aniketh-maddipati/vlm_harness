# P2 model pick for the Stills ask line (2026-12-04)

Measures only. LM Studio on localhost, MLX 4-bit, temperature 0, LM Studio `response_format` json_schema on every call,
`nice -n 10`, one candidate loaded at a time, no screen, no suite sets. Mac: 24 GB, swap 14–17 GB of 18 GB in use throughout.

## Pick

**Qwen3-4B-Instruct-2507 (already installed), behind ask-reason's local reasoner as a word glossary.** The 8B is not worth
loading; the 30B-A3B does not fit on this Mac.

- Rule: best held-out score with settled p50 ≤ 1 s. Held-out (loose-eval attr, split held, 17 asks): 4B gloss 88.2 % at
  0.42 s p50 (VL loaded, idle); the 8B gloss ties at 88.2 % but takes 0.72 s. No whole-program planner reaches the bar:
  the best one, the 8B, gets 58.8 % at 1.58 s.
- When VL-4B is busy (ask-see indexing), no configuration settles under 1 s. The 4B gloss path comes closest: 1.23 s p50.
- The gloss held score barely tests the model: the table reads 16 of the 17 asks and the model is called once. Between the
  4B and the 8B the gloss path differs only in latency.

## Whole-program planning (the "reason freely" path): the frontier

| | held program right | held direction | flips (held / reason dev) | settled p50, VL idle | settled p50, VL busy |
|---|---|---|---|---|---|
| 4B program (ask-reason's prompt) | 41.2 % | 52.9 % | 3 / 8 | 1142 ms | 3070 ms |
| 4B program · compact | 52.9 % | 64.7 % | 2 / 5 | **699 ms** | 1789 ms |
| 8B program | **58.8 %** | **82.4 %** | **1** / 8 | 1584 ms | 3598 ms |
| 8B program · compact | 47.1 % | 70.6 % | 3 / 8 | 1260 ms | 2905 ms |
| 30B-A3B | not measured (memory, below) | | | | |

- "compact" is a measurement, not a ship: the same prompt with no `say` string (the reply line is computed anyway) and "top
  only when the ask names a count". It cuts output from 84 to 53 tokens. On the 4B it cuts latency 1.14 s → 0.70 s and lifts
  held 41 → 53 %. On the 8B it lowers held 59 → 47 %: the `say` string, which the model writes before the steps, seems to act
  as a scratchpad for it.
- The 8B adds an unasked "top N" to 31 of 35 dev asks and 17 of 17 held asks, even when told not to. That accounts for most
  of its form errors. Dropping an unasked top on the page lifts reason dev 5.7 → 31.4 %.
- Direction flips ("least" read as "most") are the P1 failure. The 8B cuts them on held asks (1 vs 3) but not on reason dev
  (8 vs 8).

## What ≤ 1 s for a whole program would take

1. **Fewer output tokens, not a bigger model.** Settled time ≈ first token + output tokens ÷ decode speed. Decode speed with
   VL idle: 4B 82–92 tok/s, 8B 50–55 tok/s. With VL busy: 4B 30–32, 8B 22–26. A program of about 25 tokens (op codes,
   positional fields, no `say`) would settle around 0.4 s (4B) or 0.7 s (8B) with VL idle. That is a change in the prompt
   and schema (ask-reason's file), and accuracy has to be measured again after it.
2. **Keep VL quiet while an ask runs.** VL indexing at the same time makes every model 2.3–2.9× slower. The ≤ 1 s bar holds
   only if Debug pauses or deprioritises VL work while the user types (ask-see's area). No model choice gets around this.
3. **30B-A3B (the frontier, not measured; coordinator 2026-12-04: "skip the 30B").**
   - RAM:
     - 4-bit (lmstudio-community Qwen3-30B-A3B-Instruct-2507-MLX-4bit): weights 17.19 GB, plus under 1 GB of KV cache at
       8k context.
     - 3-bit: about 13.4 GB (estimated from 3.5 vs 4.5 bits per weight; the Hub listing needs a login).
     - 8-bit: 32.46 GB.
   - **Owner's Mac (24 GB):** Metal's default working set is about two thirds of RAM (`iogpu.wired_limit_mb` 0), about
     16 GB.
     - The 4-bit doesn't fit in that even alone, unless the wired limit is raised (`sudo sysctl`, the owner's call).
     - The 3-bit fits alone but not beside VL-4B (3.1 GB) and the planner (2.4 GB).
     - The Mac had about 5.8 GB free and 12.6 of 13.3 GB of swap in use when checked.
   - **M1 8 GB:** holds neither. Nothing above the 4B class fits beside VL.
   - **One model at a time** (planner, then vision check; unload / reload each switch): the 3-bit could fit alone on the
     24 GB Mac.
     - A reload from the T7 at 37 MB/s takes about 6 min (13.4 GB), or about 8 min for the 4-bit.
     - From the internal disk it would take tens of seconds (2.3 GB took 6–40 s here).
     - So a switch per ask can never meet 1 s. It only works as a mode (a planning session, then a vision pass), at minutes
       per switch from the T7.
   - Speed: with about 3.3B active parameters its decode should be close to the 4B's. This is a projection, not a
     measurement. It would not be faster than the 4B, only possibly more accurate.
4. **Release:** every number here is Debug through LM Studio on localhost. Shipping a model needs a separate owner ruling, a
   `docs/release/TRUST.md` row (localhost reach or bundled weights, about 2.3 GB for the 4B) and `trust_check.py` green.

## Tables (newest run per configuration; `node Tools/askplan/model-pick/report.mjs`)

Sets:
- reason dev: ask-reason's `reason-eval.mjs` CASES, 35 asks on shanghai-copy, scored by its own `score()`.
- loose held / loose dev: loose-eval's 48 attr items, split as in `items.jsonl`. Follow-ups pass the earlier turns as LAST.
  Signals map through `KMAP` in bench.mjs. The "none" family is right on its honest signal (tilt, busy, worth).

Columns:
- program right = lead signal + direction + form.
- flips = right signal, wrong direction.
- nothing = no step, or a reply starting "none".
- reply line right = the canvas's first 10 ids and the reply's count and range equal those of the expected program.
- Latency is settled time in ms per ask, warm, 35 asks × 2 passes.
- VL "busy" = `vl-busy.mjs` sending one image request at a time to Qwen3-VL-4B during the whole run (1.45–1.72 s each, the
  Debug setup when ask-see indexes). The "other model busy" sampler confirms each call's condition.

### Accuracy (temperature 0; pass 1)

| model | path | set | n | program right | + unasked top dropped | signal | direction | flips | extra top | nothing | reply line right |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 4B | gloss | loose held | 17 | 88.2 % | 88.2 % | 94.1 % | 88.2 % | 1 | 0 | 0 | 73.3 % |
| 4B | gloss | loose dev | 33 | 81.8 % | 81.8 % | 87.9 % | 84.8 % | 1 | 0 | 1 | 79.3 % |
| 4B | gloss | reason dev | 35 | 100 % | 100 % | 100 % | 100 % | 0 | 0 | 0 | 100 % |
| 4B | program | loose held | 17 | 41.2 % | 41.2 % | 70.6 % | 52.9 % | 3 | 8 | 1 | 13.3 % |
| 4B | program | loose dev | 33 | 42.4 % | 42.4 % | 72.7 % | 54.5 % | 6 | 13 | 0 | 17.2 % |
| 4B | program | reason dev | 35 | 22.9 % | 28.6 % | 68.6 % | 45.7 % | 8 | 14 | 0 | 5.7 % |
| 4B | program · compact | loose held | 17 | 52.9 % | 52.9 % | 76.5 % | 64.7 % | 2 | 8 | 0 | 20 % |
| 4B | program · compact | loose dev | 33 | 45.5 % | 45.5 % | 66.7 % | 51.5 % | 5 | 12 | 0 | 27.6 % |
| 4B | program · compact | reason dev | 35 | 22.9 % | 54.3 % | 77.1 % | 62.9 % | 5 | 16 | 0 | 11.4 % |
| 8B | gloss | loose held | 17 | 88.2 % | 88.2 % | 88.2 % | 88.2 % | 0 | 0 | 1 | 73.3 % |
| 8B | gloss | loose dev | 33 | 84.8 % | 84.8 % | 90.9 % | 87.9 % | 1 | 0 | 0 | 82.8 % |
| 8B | gloss | reason dev | 35 | 100 % | 100 % | 100 % | 100 % | 0 | 0 | 0 | 100 % |
| 8B | program | loose held | 17 | 58.8 % | 58.8 % | 88.2 % | 82.4 % | 1 | 17 | 0 | 0 % |
| 8B | program | loose dev | 33 | 42.4 % | 45.5 % | 87.9 % | 69.7 % | 6 | 33 | 0 | 0 % |
| 8B | program | reason dev | 35 | 5.7 % | 31.4 % | 77.1 % | 54.3 % | 8 | 31 | 0 | 2.9 % |
| 8B | program · compact | loose held | 17 | 47.1 % | 47.1 % | 88.2 % | 70.6 % | 3 | 17 | 0 | 0 % |
| 8B | program · compact | loose dev | 33 | 39.4 % | 42.4 % | 87.9 % | 66.7 % | 7 | 33 | 0 | 0 % |
| 8B | program · compact | reason dev | 35 | 5.7 % | 31.4 % | 77.1 % | 54.3 % | 8 | 31 | 0 | 2.9 % |

The 4B reproduces ask-reason's own run exactly (signal 69 / direction 46 / form 37 on reason dev). The 8B with `/no_think`
gives the same held numbers (58.8 / 82.4 %); its latency was not sampled for VL state, so it is left out.

### Latency, ms per ask (reason dev, warm; settled = model done + the local run)

| model | path | VL-4B | calls | first token p50 | settled p50 | settled p95 | output tokens p50 |
|---|---|---|---|---|---|---|---|
| 4B | gloss (every ask) | loaded, idle | 70 | 107 | **424** | 685 | 30 |
| 4B | gloss (every ask) | loaded, busy | 70 | 177 | 1229 | 1739 | 30 |
| 4B | program | loaded, idle | 70 | 117 | 1142 | 1392 | 84 |
| 4B | program | loaded, busy | 70 | 205 | 3070 | 3911 | 86 |
| 4B | program · compact | loaded, idle | 70 | 106 | 699 | 745 | 53 |
| 4B | program · compact | loaded, busy | 70 | 221 | 1789 | 2384 | 53 |
| 8B | gloss (every ask) | loaded, idle | 70 | 176 | 715 | 1096 | 31 |
| 8B | gloss (every ask) | loaded, busy | 70 | 511 | 1652 | 2628 | 31 |
| 8B | program | not loaded | 70 | 180 | 1596 | 1944 | 71 |
| 8B | program | loaded, idle | 70 | 179 | 1584 | 1900 | 71 |
| 8B | program | loaded, busy | 70 | 297 | 3598 | 4631 | 71 |
| 8B | program · compact | loaded, idle | 70 | 186 | 1260 | 1343 | 53 |
| 8B | program · compact | loaded, busy | 70 | 329 | 2905 | 3656 | 53 |

- "gloss (every ask)" forces the gloss call even where the local table reads the ask, so its latency has n = 70. In the real
  path the model is called on 6 of 50 loose asks; the rest settle in about 2 ms.
- VL loaded but idle costs nothing: 8B program 1596 ms with VL not loaded, 1584 ms with it loaded.
- **Caveat:** land gates were running during part of the window (14:23–15:16 PST), with no `test_guard.py status` check
  before each run (the coordinator's rule came after). Absolute latencies may be inflated. Each 4B / 8B pair ran back to
  back, so the comparisons hold; re-measure the absolute numbers on a quiet Mac before quoting them as a budget.
- The "none" items (tilted, regret deleting) score the same under loose-eval's looser rule (an honest reply or a question):
  no held answer was a question card.

### Load times (separate from per-ask latency)

- 8B from the T7: 124 s and 125 s (4.6 GB, about 37 MB/s, the USB 2 link). Download to the T7: about 5 min.
- 4B from the internal disk: 40 s the first time (memory pressure), 6 s after. VL-4B: 7 s.

## Reproduce

```bash
lms ps    # load one candidate by hand: lms load <id> -c 8192 --parallel 4 --ttl 1800 -y
bash Tools/askplan/model-pick/run-model.sh <id> vl-loaded                    # program + gloss, reason dev + loose attr
bash Tools/askplan/model-pick/latency.sh <id> vl-busy ~/LuminaEvidence/ask-ranges/C0024-5.jpg
node Tools/askplan/model-pick/bench.mjs --model <id> --runner program --set attr --variant compact
node Tools/askplan/model-pick/report.mjs
```

- Scorer source: ask-reason's `one.mjs` / `signals.mjs` / `reason-eval.mjs` at claude/ask-reason-5fff09 3e8aa365, copied
  unchanged to `~/LuminaEvidence/model-pick/src` (shasums in PROVENANCE.txt).
- Runs: `~/LuminaEvidence/model-pick/runs/`. Cleanup evidence: `~/LuminaEvidence/model-pick/cleanup.txt`.

## Cleanup

- Unloaded: every candidate I loaded (4B, 8B).
- Left loaded:
  - Qwen3-VL-4B: ask-see's model, which the brief says never to unload. It had been unloaded mid-run (not by me); I loaded it
    once (`lms ps` first, no copy was loaded) for the VL runs, and ask-see is using it.
  - ask-planner-current: not mine.
- Deleted: Qwen3-8B (4.3 G) from `/Volumes/T7/Lumina/models/lmstudio/`, its symlink in `~/.lmstudio/models/lmstudio-community/`,
  and the download cache. The pick, the 4B, was already on the internal disk and is untouched.
- Disk: the T7 holds only the two gguf folders that were there before. Internal disk: `~/.lmstudio/models` 5.0 G → 5.0 G,
  `~/.cache/huggingface` 1.4 G → 1.4 G.
