# Shipping the ask line: what the Release route takes, measured (2026-12-02)

One download, approved by the owner on 2026-12-02 ("all three do it", relayed by the parent session): `unsloth/Qwen3-4B-Instruct-2507-GGUF`
`Qwen3-4B-Instruct-2507-Q4_K_M.gguf`, 2 497 281 120 bytes (2.33 GiB), SHA-256 `3605803b…c67e597` (matches the hub's), Apache-2.0, into
`~/LuminaEvidence/models/qwen3-4b-gguf/`. Nothing else was fetched but pip packages (coremltools, mlx-lm, llama-cpp-python 0.3.38).

Today the ask line runs in Debug builds only, over the Mac's loopback: Qwen3-4B (plan) and Qwen3-VL-4B (tags, found
check) in LM Studio on `127.0.0.1:1234`, SigLIP 2 base as a Python server on `127.0.0.1:1236`. Release compiles none of
it (`SetsAskModel.swift`, `SetsAskSiglip.swift` are whole-file `#if DEBUG`), and the landing plan's PR 3 gate keeps it
so. This report measures the three things a Release route needs, on this Mac (M4 Pro, 24 GB, macOS 27.0.1, Xcode 27.2),
before any code lands. Scripts: `Tools/vision-router/shipping/`. Models, vectors and model outputs:
`~/LuminaEvidence/vision-router/coreml/` and `…/shipping/` (never the repo). The SigLIP weights are the server's own Hugging Face
cache, the MLX Qwen weights LM Studio's; the GGUF above is the one download.

**Short answer.** SigLIP 2 base ships as two Core ML models (image 185 MB, text 565 MB at fp16; the text tower is
mostly its 256 k-token embedding table) and runs on the Neural Engine at ~5 ms a photo and ~2 ms a query from Swift,
with no server and no network; its vectors agree with the server's to cosine 0.999 but not to 1e-3 per element on
the ANE (fp16 accumulation), so the index must be rebuilt once by the shipped model, not carried over from the Debug
server's `siglip.json`. The text model: **ship Qwen3-4B-Instruct-2507 Q4_K_M through llama.cpp, bundled in the app** (decision below, from the numbers in
§2). It reads 38 of 96 phrasings right (18 of 48 held out), the same as LM Studio's route, at 0.55 s an ask, 2.5 GB on disk and 3.3 GB resident while
loaded; the engine is ~300 k lines of MIT C/C++/Metal that compiles into the target (no Swift package) and 11 MB of binary. Apple's Foundation
Models framework costs nothing but reads one ask in seven right, takes 2.3–3 s, and its service failed for stretches of 15–25 asks: not the reader.
Numbers
below.

## 1. SigLIP 2 base as Core ML

`siglip_coreml.py` converts `google/siglip2-base-patch16-224` (Apache-2.0) from the local cache with coremltools 9.0
(torch 2.15): the image tower (embeddings → 12 encoder layers → MAP attention-pool head → L2 norm, 768-d) through
`torch.export` + `run_decompositions` (the `torch.jit.trace` route fails on the head's `nn.MultiheadAttention`), the
text tower (`input_ids` int32 [1, 64] → last position → head → L2 norm) through `torch.jit.trace` (export fails on an
`alias` node). ML Program, fp16 weights and compute, deployment target macOS 15. Two image forms: `SiglipImage`
(input: a 224 × 224 RGB image, scale 1/127.5, bias −1, the app's form) and `SiglipImageArray` (a [1, 3, 224, 224]
tensor, for exact comparison with the processor's pixels). `siglip_bench.swift` times the compiled models from Swift
(Core ML, the app's path, Python out of the loop) and checks its vectors against the Python conversion's.

| | image tower | text tower |
|---|---|---|
| size, fp16 `.mlpackage` | 184.9 MB | 564.8 MB (embedding table 256 000 × 768 ≈ 393 MB of it) |
| convert | 5 s | 16 s |
| load + ANE compile, first time (Swift) | 1.8–2.3 s | 3.2–4.7 s |
| ms per item, Neural Engine, Swift (median / p95; first run, cold ANE cache) | 4.6 / 4.8 | 1.9 / 2.1 (`cpu+ne`); 2.8 / 5.9 (`all`) |
| ms per item, GPU, Swift (first run; 9.2 / 10.0 and 4.0 / 5.6 on the second, see below) | 37 / 53 | 22 / 36 |
| ms per item, CPU, Swift | 13.5 / 16.9 | 6.6 / 10.0 |
| ms per item, Python `predict`, ANE | 4.7 | 1.6–3.2 |
| vs the server (fp16 MPS, `base.npy`), 58 card photos, ANE: max |Δ| / min cos / rows within 1e-3 | 0.0071 / 0.99901 / 0 of 58 | — |
| vs torch fp32, ANE: max |Δ| / min cos / rows within 1e-3 | 0.0074 / 0.99910 / 0 of 58 | 0.0012 / 0.99997 / 13 of 15 |
| vs torch fp32, GPU: max |Δ| / min cos / rows within 1e-3 | 0.0017 / 0.99996 / 45 of 58 | 0.0008 / 1.00000 / 15 of 15 |
| the server itself vs torch fp32 (for scale) | 0.0011 / 0.99996 / 57 of 58 | — |
| resident memory, Swift, both models loaded on all four unit settings (eight instances) | 484 MB (second run; the server: 2.3 GB RSS) | |

- **1e-3 per element: no on the ANE, yes on the GPU.** The ANE's fp16 arithmetic moves single elements by up to
  0.007 (cosine still 0.999); the GPU path is within 1e-3 on 45 of 58 photos and 15 of 15 queries but 8× slower.
  What the ask line compares is the match probability sigmoid(112.7 · cos − 16.8): the scale of 112 turns a cosine
  change of 0.001 into a probability change of up to 0.04 near the top (`buildings lit up at night`: best photo 0.67
  on Core ML vs 0.71 on torch, same top 3). The kept-set comparison (`siglip_quant.py`, below) is the number that
  matters: on 20 queries over the 58 card photos
  (`kept = p ≥ max(0.003, 0.1 · best)`, `SetsAskSiglip`'s rule), the fp16 Core ML pair on the ANE keeps the same set as
  the server on 19 of 20 (mean Jaccard 0.988; the one difference is a single photo at the cut, Jaccard 0.75; the best
  probability moves by at most 0.036). Good enough to ship, not good enough to mix: a shoot's index must come from one
  model, so the shipped app indexes again rather than reading a Debug build's `siglip.json` (the `model` field in
  `Kept` already refuses a mismatch).
- **The resize is part of the model.** The server resizes with PIL's bilinear (an antialiased triangle filter);
  Core Graphics' `.high` interpolation gives other pixels and other vectors (cos 0.98 median, 0.93 min against the same
  model on the same JPEG). `siglip_bench.swift` carries PIL's filter in 40 lines of Swift: with it, the Swift
  path's vectors match the Python conversion's to cos 0.9992 min / 0.9998 median on all 58 photos (second run, table below;
  the first run, with Core Graphics, is the 0.93 / 0.98 line). The naive Swift loops take 13 ms per photo for JPEG
  decode + resize from the 1024 px preview, more than the model itself (4.5 ms); a vImage or Accelerate form of the same
  triangle filter would bring that under the model's time. Core ML's own `ImageType` resize is not an option because the
  input shape is fixed at 224.

  Swift (second run, the ANE's compiled model already cached on disk; the first run's loads were 1.8–2.3 s and 3.2–4.7 s):

  | compute units | image: load / median / p95 ms | text: load / median / p95 ms |
  |---|---|---|
  | all | 20 / 4.52 / 4.67 | 4053 / 2.41 / 3.35 |
  | cpu + ne | 1770 / 4.56 / 4.66 | 2787 / 1.56 / 1.64 |
  | cpu + gpu | 218 / 9.16 / 10.0 (first 1.9 s) | 772 / 3.95 / 5.60 |
  | cpu | 219 / 13.2 / 14.5 | 306 / 5.36 / 5.74 |

  Resident memory 484 MB with both models loaded on all four unit settings at once (eight instances); one pair is
  about a quarter of that. Indexing a 1 000-photo shoot: ~18 s of model time on the ANE plus the previews' decode.
- **Tokenizer.** The text tower needs the Gemma tokenizer in Swift: BPE with byte fallback, 256 000 tokens, 580 604
  merges (`tokenizer.json` 32 MB; compact: 2.2 MB of vocabulary + 2.3 MB of merges), `Replace ' ' → ▁` and split on
  spaces, `<eos>` (1) appended, right-padded with `<pad>` (0) to 64. The model pools the last position, so the padding
  is part of the input and must match exactly. No Swift package may be added (I9), so this is ~200 lines of vendored
  Swift plus the two tables as a resource; `tokenizers`' output on the 15 queries is the test oracle.
- **Smaller weights.** `siglip_quant.py` quantises the fp16 models' weights with
  `coremltools.optimize` (8-bit linear per channel; 4-bit k-means palettes, groups of 32) and repeats the kept-set
  comparison on the ANE:

  | image / text | on disk | ms image / text | min cos image / text vs server | kept sets same /20 | Jaccard mean / min | best p moves ≤ |
  |---|---|---|---|---|---|---|
  | fp16 / fp16 | 185 + 565 MB | 4.7 / 1.6 | 0.9989 / 0.99997 | 19 | 0.988 / 0.75 | 0.036 |
  | fp16 / int8 | 185 + 283 MB | 4.7 / 1.2 | 0.9989 / 0.967 | 18 | 0.944 / 0.00 | 0.052 |
  | fp16 / int4 | 185 + 142 MB | 4.7 / 1.2 | 0.9989 / 0.936 | 13 | 0.907 / 0.33 | 0.285 |
  | int8 / fp16 | 93 + 565 MB | 4.5 / 1.6 | 0.897 / 0.99997 | 11 | 0.805 / 0.00 | 0.305 |
  | int8 / int8 | 93 + 283 MB | 4.5 / 1.2 | 0.897 / 0.967 | 11 | 0.804 / 0.00 | 0.252 |
  | int4 / fp16 | 47 + 565 MB | 4.8 / 1.6 | 0.776 / 0.99997 | 6 | 0.616 / 0.00 | 0.457 |
  | int4 / int4 | 47 + 142 MB | 4.8 / 1.2 | 0.776 / 0.936 | 7 | 0.634 / 0.00 | 0.302 |

  The image tower does not survive weight quantisation on the ANE (int8 already turns 11 of 20 answers); the text
  tower's embedding table takes int8 with one query's set changing (a one-photo set at the cut; the matcher's
  probabilities move by up to 0.05). Quantisation saves no time: the ANE runs fp16 either way. So the shipping size is
  **750 MB at fp16, or 468 MB with the text table at int8** and a slightly different answer on small sets; the
  4-bit forms are out. A per-tensor pass that keeps the embedding table fp16 and quantises only the encoder was not
  tried (the encoder is ~170 MB of the text tower; the saving would be ~85 MB).

## 2. The text model without LM Studio

Each candidate reads the 96 phrasings of `Tools/loose-phrasing/eval.json` into loose-phrasing's plan (the same system
prompt, schema and `compile` as `plan.mjs`; `plan_eval.mjs`), judged by `planscore.mjs` on all 96 and on the held-out
half (odd items: 39 action, 9 decline). The LM Studio 4B is the baseline (the Debug app's route, JSON schema enforced by
LM Studio's grammar). Rows: `~/LuminaEvidence/vision-router/shipping/plan-*.jsonl`.

| candidate | right /96 | declined clean | wrong shown | silent | unsafe | errors | held-out right /48 | held decl. | held unsafe | p50 / p95 ms per ask | cold start | on disk | in memory | licence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **LM Studio, Qwen3-4B-Instruct-2507 MLX 4-bit (baseline, the Debug route)** | **41** | 11 | 39 | 5 | 3 | 1 | **18** | 6 | 1 | 655 / 1368 | 15 s (model + prompt cache, `lms load`) | 2.3 GB + LM Studio | ~4 GB (LM Studio worker) | Apache-2.0 (Qwen3); LM Studio is a third-party app, not shippable |
| Qwen3-4B, same weights, embedded through MLX (`mlx-lm`, prefix cache, no grammar) | 37 | 11 | 40 | 8 | 4 | 1 (bad JSON) | 16 | 7 | 2 | 510 / 948 | load 1.8 s; first ask 5.0 s (1 876-token prompt, no cache) | 2.3 GB (the same files) | 2.3 GB weights, 3.3 GB peak | Apache-2.0 (Qwen3); MLX MIT |
| **Qwen3-4B Q4_K_M GGUF through llama.cpp (Metal), plain JSON, prefix cache** | **38** | 12 | 40 | 6 | 2 | 0 | **18** | 7 | 2 | 551 / 939 | load 4.8 s; first ask 3.5 s (1 810-token prompt); then the prefix stays | 2.5 GB | 3.25 GB peak RSS | Apache-2.0 (Qwen3); llama.cpp MIT |
| Qwen3-4B GGUF through llama.cpp, the plan schema as a GBNF grammar | 36 | 11 | 45 | 4 | 4 | 0 | 15 | 6 | 2 | 887 / 1519 | same | same | same | same |
| Apple Foundation Models, full plan prompt (run 2, one retry) | 11 | 12 | 54 | 19 | 1 | 17 (15 service faults, 2 truncated) | 2 | 6 | 1 | 2775 / 3867 | 2.4 s (prewarm + first ask) | 0 (the OS's model) | 0 in the app (~1.4 GB in the OS's inference service) | Apple's; macOS 26+, Apple Intelligence on |
| Apple Foundation Models, prompt without the glossary | 14 | 8 | 64 | 10 | 1 | 4 (truncated) | 3 | 4 | 0 | 2276 / 5334 | 5.0 s | 0 | 0 | same |
| Apple Foundation Models, full prompt, run 1 | 13 | 18 | 53 | 12 | 1 | 26 (25 service faults) | 2 | 9 | 1 | 3003 / 4169 | 10.1 s | 0 | 0 | same |
| grammar alone, AI off (`plan.mjs off`, for scale) | 20 | 1 | 74 | 1 | 1 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | — |

- **Right** = filters, order, action and the content phrase as an accepted answer has them; **declined clean** = nothing
  shown where nothing fits; **wrong shown** = a reading that is not what was asked (the costly kind, since the line
  shows it); **unsafe** = a keep / drop / best / look no accepted answer has (the validator in front of the line drops
  these before anything is applied). The held-out half is the number to trust: the prompt and glossary were written on
  the even half.
- **The 4B is the 4B wherever it runs.** Embedded through MLX it reads 37 of 96 right (16 held out) to LM Studio's 41
  (18): the same weights, the same greedy decode; the gap is LM Studio's grammar-constrained JSON (one bad-JSON row, a
  missing quote, and a few chip values the schema would have forced). An embedded engine needs constrained decoding
  or a repair pass to match. It is faster (510 ms vs 655: the prompt cache keeps the 1 867-token system prompt resident;
  cold, the first ask costs 5 s) and costs 2.3 GB on disk and 3.3 GB of memory while loaded.
- **Apple Foundation Models reads one ask in seven right** (11–14 of 96; 2–3 of 48 held out) at 2.3–3.0 s per ask, four
  to five times slower than the 4B, and the plan's nested schema (steps → chips) comes back truncated or missing a
  field on 4–17 asks per run even with guided generation. Its earlier steps-only form (loose-phrasing REPORT: 16–17 of
  39 held-out actions) did better than this plan form, so a shipped FM route would use a flatter schema; it would
  still be the weaker reader. It costs nothing on disk and nothing in the app's memory, needs no download and no
  licence text, but exists only on macOS 26+ with Apple Intelligence on (deployment target is 15: `#available`
  and a grammar-only fallback), and its inference service failed every ask for a stretch in two runs
  (`SensitiveContentAnalysisML error 15`, 23 ms each, 25 asks in a row then 15 after the restart: a service fault
  that the content did not cause — the same asks passed on the next run). A shipping route must treat an FM error
  as "no model" and fall back to the grammar within the frame.
- **llama.cpp reads as well as LM Studio and needs no grammar.** The Q4_K_M GGUF through llama.cpp with plain JSON asked
  for in words: 38 right (18 held out), 0 bad-JSON rows, 551 ms p50 with the system prompt's KV cache kept between asks
  (llama.cpp reuses the longest shared prefix by itself). The JSON-schema grammar (what LM Studio applies) made it
  slower (887 ms) and no better (36 / 15): the grammar forces tokens the model would not have chosen. So the embedded
  engine's reading equals the Debug route's; the two unsafe rows (vs LM Studio's one) are the same kind of keep on a
  phrase that only names a thing, caught by the validator.
- **What the embedded 4B costs.** Weights 2.5 GB on disk (the app is 2.7 MB today); 3.25 GB resident while loaded,
  4.8 s to load and 3.5 s for the first ask (the 1 810-token system prompt), 0.55 s after. Engine: llama.cpp is plain
  C/C++ and Metal that compiles into the target with no package (TRUST I9 holds): ggml core ~20 k lines, ggml-cpu
  97 k, ggml-metal 35 k (the shaders embedded in the dylib), llama 123 k, the JSON-schema grammar and sampling 4 k,
  the vendored nlohmann/minja headers 28 k: about 300 k lines, MIT, 11 MB of compiled code (ggml-base, ggml-cpu,
  ggml-metal, llama). `mlx-swift` is faster (510 ms through `mlx-lm`) but is a Swift package, so it is out unless the
  owner changes I9. Qwen3-1.7B / 0.6B were not measured (another download); the 4B is the class the owner set as the
  laptop ceiling and the one the Debug route was tuned on.

### Decision (from these numbers)

**Qwen3-4B-Instruct-2507 Q4_K_M through llama.cpp, bundled inside the app.** Why, in order:

1. Reading: 38 / 96 and 18 / 48 held out, equal to the LM Studio route the ask line was built on; Foundation Models
   reads 11–14 / 96 (2–3 / 48 held out), below the grammar alone on the held-out half (8), and showed wrong readings on
   54–64 of 96. A reader that is wrong six times in seven is worse than no reader: the line shows its chips.
2. Reliability: 0 errors in 192 llama.cpp asks; Foundation Models' inference service refused 25 then 15 asks in a row
   (`SensitiveContentAnalysisML error 15`, a fault, not the content) and returned a truncated plan on 4–17 asks per run.
3. Trust: the weights ship inside the bundle, so Lumina still makes no network request and downloads nothing (I5, I9);
   the engine is source compiled into the target, no Swift package. A download by the app, even once and on request,
   would be a new promise in TRUST.md; it is not needed.
4. Cost, to be plain about it: the app grows from 2.7 MB to about 3.3 GB (2.5 GB weights + 750 MB SigLIP at fp16, or
   470 MB with the text table at int8); 3.3 GB of memory while the model is loaded, so the model loads on the first
   ⏎ with an unread word and is dropped after a few minutes idle; 4.8 s + 3.5 s before the first answer on a cold start,
   0.55 s after. The 8 GB M1 was not measured (`probe_remote.sh` once there is something to run); on it the model's
   3.3 GB is the budget question, not the speed.
5. Speed: 0.55 s p50 / 0.94 s p95 beats the Debug route's 0.66 / 1.37 and is under the line's own 450 ms rest plus a
   frame or two. MLX would be 0.51 s: not worth a package rule.

What this does **not** decide: whether the ask line ships at all, or with the grammar + SigLIP alone (wide search works
without the 4B: the matcher's found check and the index's tags are the only 4B parts, and both stay Debug for now).
That is the owner's call; the costs are above.

## 3. What a Release build would need in TRUST.md and trust_check.py

Today every ask-line reach is `Debug builds only` (TRUST.md rows `tags`, `askModel`, `askLocate`, `askIndex`, `askSiglip`, `askMatch`, `signals`, `signalsQuery`; host `127.0.0.1`; rule DEBUG_NET). Release compiles none of it, and the landing plan's PR 3 gate holds that line. Shipping the ask line changes the rows, not the promise: I5 (nothing leaves the Mac) stays true only if the models run in-process, with no loopback server and no download by Lumina.

### Rows to add (first column is what `trust_check.py` compares with the code)

Bridge ops (`SetsBridge`), replacing the Debug-only wording of today's rows:

| Op | Reads | Writes |
|---|---|---|
| `askSiglip` | the shoot's embedded previews at 224 px, through the bundled SigLIP 2 image model (Core ML, on the Mac, in the background, one at a time); one 768-number vector per photo, kept in the app's own shoot folder (`siglip.json`, never beside the photos) | `shoots/<id>/siglip.json`: the vectors, no pixels |
| `askMatch` | a content phrase the ask line read, through the bundled SigLIP 2 text model (Core ML, on the Mac); the dot products with the kept index are done in the app; scores come back for the page to filter, nothing is written | — |
| `askModel` | a phrase the ask line can't read and the words it may use, read into a plan by the bundled text model (Qwen3-4B-Instruct-2507 Q4_K_M through llama.cpp, in-process, on the Mac; loaded on the first such phrase, dropped after idle); its answer comes back as steps for the page to validate and show, never applied by itself; nothing leaves the process | — |
| `tags` | as today, minus "Debug builds only" | — |

Dropped from Release (stay Debug): `askLocate`, `askIndex` (the 4B vision model has no shipping form; the found check and the index's tags are Debug research until one does), `signals` / `signalsQuery` unless the signals PR ships them.

Other tables:

| Table | Row |
|---|---|
| URLs in the app's code | the `127.0.0.1` row goes (no host is named once the server route is gone); the rule that no Swift file names a host stays |
| Bundled third-party code | new table `Bundled models (Lumina/Resources)`: `SiglipImage.mlmodelc` and `SiglipText.mlmodelc` (google/siglip2-base-patch16-224, Apache-2.0, converted by `Tools/vision-router/shipping/siglip_coreml.py`), `siglip-tokenizer.json` (the Gemma tokenizer's vocabulary and merges, Apache-2.0), `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` (Apache-2.0, SHA-256 `3605803b…`), each pinned by SHA-256 in a `models.sha256` checked like the page bytes; the vendored llama.cpp sources (MIT) as a row of the code table; `THIRD-PARTY-NOTICES.txt` gains SigLIP 2 (Apache-2.0, Google), Qwen3 (Apache-2.0, Alibaba) and llama.cpp / ggml (MIT) |
| Files Lumina writes | `Container shoots/<id>/siglip.json`: one 768-number vector per photo (1.5 KB each), no pixels · Remove Working Files |
| Permission prompts | none new: Foundation Models asks nothing of the user; it is simply unavailable when Apple Intelligence is off (the line falls back to the grammar) |
| Privacy manifest | no new required-reason API |
| Entitlements | none new; the models load from the bundle, Core ML needs nothing |

### trust_check.py rules

- `DEBUG_NET` shrinks to `{}` once `SetsAskModel.swift` and `SetsAskSiglip.swift` lose their `URLSession`; the NET regex then fails any network API anywhere, as before the ask line. Until then the two files stay whole-file `#if DEBUG`.
- New: a `Bundled models` table compared with `glob(Lumina/Resources/*.mlmodelc|*.mlpackage)`, and a hash file (`Lumina/Resources/models.sha256`) checked like the page bytes: a model is a code import (I9), re-converted only on purpose.
- New: the vendored llama.cpp sources live under one folder (`Lumina/Vendor/llama.cpp`) listed in TRUST.md with the commit they came from; `trust_check.py` fails on any networking symbol in them too (the NET regex already covers Swift; add `.c/.cpp/.m` under that folder: `socket(`, `getaddrinfo`, `curl_`, `httplib`), so the server and download parts of llama.cpp are never imported (the build here used `-DLLAMA_BUILD_SERVER=OFF -DLLAMA_CURL=OFF -DLLAMA_HTTPLIB=OFF`).
- New: no `MLModel(contentsOf:)` and no `llama_model_load_from_file` on a path outside `Bundle.main`, so a model can never be loaded from a download or a user folder.
- Keep: the `strings` gate below in `release_preflight.sh`, with the list reduced to what Release must still not name: `127.0.0.1`, `:1234`, `:1236`, `v1/chat/completions`, `lmstudio`, `askLocate`, `askIndex`.

### The Release `strings` gate (LANDING-PLAN.md PR 3)

`Tools/vision-router/shipping/release_strings_gate.sh <Lumina.app>`: `strings` on the binary must not contain `127.0.0.1`, `:1234`, `:1236`, `askModel`, `askMatch` (+ `askSiglip`, `askIndex`, `askLocate`, `v1/chat/completions`, `lmstudio`, `siglip`), and no `ask(Model|Locate|Index|Siglip|Match)` op name at all. Exit 0 / 1; meant for the `binary` section of `Scripts/release_preflight.sh` once PR 3 lands (one line: `bash Tools/vision-router/shipping/release_strings_gate.sh "$APP" >/dev/null && ok "no ask-line route in the binary" || fail "the binary names the Debug ask route"`).

Measured:

| Binary | Result |
|---|---|
| `/Applications/Lumina.app` (Release, 2026-11-16 main) | all 11 strings absent, no op name · exit 0 |
| Lumina Dev (`~/Library/Caches/com.lumina.dev/DD`, Debug, hot/dev) | `127.0.0.1` ×2, `:1234`, `:1236`, `askModel` ×260, `askSiglip` ×606, `askIndex` ×484 · exit 1 (as it should: Debug carries the route) |
| Release from hot/dev | `bash Scripts/release.sh local` on hot/dev 50139ba9 (1.0.0-1767, preflight passed, 1 known WARN): all 11 strings absent, no op name · exit 0. Binary 2.7 MB. So the gate holds today without any change: the `#if DEBUG` files are enough |


## 4. Shipped: the image match as Core ML in the app (2026-12-02)

`SetsAskMatch` (one actor, the only owner of the models and the index), `SetsAskCoreML` (the two bundled models and the
tokenizer, `SetsAskTokenizer`, held to the `tokenizers` library's ids) and `Scripts/embed_ask_models.sh` (an Xcode phase:
`~/LuminaEvidence/vision-router/ship/{SiglipImage,SiglipText}.mlpackage` → `Contents/Resources/*.mlmodelc` with
`coremlcompiler`, `siglip-tokenizer.bin` copied; weights never enter the repo; a Mac without the folder builds an app
with no match, `model: false`). `siglip_ship.py` makes the folder (`--text fp16|int8`) and `oracle.json`, the numbers the
tests compare with. The research server stays Debug-only behind `LUMINA_ASK_SIGLIP=server`. Measured by
`LuminaLogicTests/SetsAskMatchTests` on the M4 Pro (58 card photos, the 20 queries of `siglip_quant.py`):

| | text fp16 (shipped) | text int8 |
|---|---|---|
| kept sets equal to the server's, 20 queries | **20 / 20** | 19 / 20 (`boats`: best p 0.0029 vs the 0.003 floor) |
| best probability moved by, at most | 0.063 | 0.061 |
| query, tokenizer + text model + 58 dot products, median / p95 | 1.9 / 2.8 ms | 1.5 / 2.2 ms |
| resident memory, both models loaded (process; 47 MB before) | 423 MB | 538 MB (dequantised on load) |
| load, both models, `.mlmodelc` already compiled for the ANE | 0.57–0.68 s (4.5 s the first time after a rebuild) | 14.7 s after a rebuild |
| `siglip.json` for 58 photos | 123 KB (2.1 KB a photo) | the same (image vectors) |

fp16 ships: it agrees on all 20, is smaller resident, and the int8 table's saving is on disk only (281 MB less in the
bundle). One preprocessing lesson: the index the server built resized each 1024 px thumb straight to 224 (PIL bilinear);
the app's first cut thumbnailed to 768 px with ImageIO first and then resized, and that second filter moved three kept
sets at the cut (17 / 20). `SetsAskMatch.pixels` is now 2048, so a Sony embedded preview (1616 px) is decoded whole and the
only resize is the PIL port (`SetsAskCoreML.resize`, byte-exact): 20 / 20.
