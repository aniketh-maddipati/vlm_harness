# REPORT-A1 · Ask-line memory budget (SigLIP Core ML + Qwen3 GGUF) · 2026-12-02 · (sha at commit)

Hardware: Apple M4 Pro · 24 GB · macOS 27.0.1 · Shoot: Shanghai card (58 ARW previews at `~/LuminaEvidence/vision-router/thumbs`) · Evidence: `~/LuminaEvidence/vision-router/shipping/mem-budget-a1.json`, `plan-llama-qwen3-*.jsonl`

Models (Apache-2.0):

| model | file | bytes | sha256 |
|---|---|---:|---|
| Qwen3-4B-Instruct-2507 Q4_K_M | `~/LuminaEvidence/models/qwen3-4b-gguf/Qwen3-4B-Instruct-2507-Q4_K_M.gguf` | 2 497 281 120 | `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597` |
| Qwen3-1.7B Q4_K_M | `/Volumes/T7/Lumina/models/qwen3-1.7b-gguf/Qwen3-1.7B-Q4_K_M.gguf` | 1 107 409 472 | `b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897` |
| Qwen3-0.6B Q4_K_M | `/Volumes/T7/Lumina/models/qwen3-0.6b-gguf/Qwen3-0.6B-Q4_K_M.gguf` | 396 705 472 | `ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a` |
| SigLIP 2 image fp16 | `~/LuminaEvidence/vision-router/coreml/SiglipImage.mlpackage` | ~185 MB | (converted 2026-12-02; see SHIPPING.md) |
| SigLIP 2 text fp16 / int8 | `SiglipText.mlpackage` / `SiglipText-int8.mlpackage` | ~565 / ~283 MB | same |

Harness: `Tools/vision-router/shipping/mem_budget_bench.py` + `siglip_mem.swift` (single `cpu+ne` pair). Planner scores: `plan_eval.mjs` + `llama_plan.py` (`NO_THINK=1` for 1.7B/0.6B). Edit canvas budget held as live Metal shared buffers: 450 MB (bases+tiles) or 962 MB (bases+tiles+export).

## Numbers

### Planner quality (96 phrasings; held-out = odd half /48)

| candidate | right /96 | held-out /48 | declined clean | wrong shown | silent | unsafe | errors | p50 / p95 ms | peak RSS MB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Qwen3-4B Q4_K_M, plain JSON (`GRAMMAR=0`) | **38** | **18** | 12 | 40 | 6 | 2 | 0 | 551 / 939 | 3 061 |
| Qwen3-4B Q4_K_M, grammar | 36 | 15 | 11 | 45 | 4 | 4 | 0 | 887 / 1519 | ~3 050 |
| Qwen3-1.7B Q4_K_M, plain JSON + `/no_think` | 16 | 8 | 7 | 65 | 8 | 11 | 0 | 347 / 588 | 1 710 |
| Qwen3-1.7B Q4_K_M, grammar + `/no_think` | 14 | 7 | 6 | 71 | 5 | 12 | 1 | 706 / 1667 | 1 802 |
| Qwen3-0.6B Q4_K_M, plain JSON + `/no_think` | 16 | 4 | 3 | 73 | 4 | 0 | 1 | 271 / 326 | 1 052 |
| Qwen3-0.6B Q4_K_M, grammar + `/no_think` | 11 | 1 | 0 | 83 | 2 | 2 | 0 | 499 / 743 | 1 087 |

1.7B and 0.6B are below grammar-alone held-out meaning on the shipping plan schema (see EVALS.md / SHIPPING.md). They are not substitutes for 4B on planner quality.

### M4 Pro memory & latency (measured)

`phys` = `task_vm_info.phys_footprint`. `rss` = process resident. llama.cpp default `use_mmap=True` keeps GGUF file-backed; RSS ≈ wired weights, phys is lower. Thermal stayed **nominal** on every row.

| scenario | phys MB | peak phys MB | rss MB | cold load | ms/photo p50 | ms/ask p50 | swapins Δ |
|---|---:|---:|---:|---|---:|---:|---:|
| SigLIP fp16 alone (`cpu+ne`, 1 pair) | 30.8 | 34.8 | 46.8 | img load 2.5 s · txt 3.8 s | 4.65 | 1.71 (text) | 357 |
| SigLIP fp16+int8 text alone | 407.1 | 1 151 | 419.9 | txt load 16.7 s | 4.48 | 1.19 | 1 240 |
| Edit 450 MB alone | 454.6 | 454.6 | 461.6 | — | — | — | 0 |
| Edit 962 MB alone | 966.9 | 966.9 | 973.6 | — | — | — | 12 |
| Qwen3-4B alone | 828.3 | 828.4 | **3 049.6** | 1.5 s | — | 539 | 331 |
| Qwen3-1.7B alone | 693.3 | 693.3 | **1 639.7** | 28.0 s (T7) | — | 400 | 2 290 |
| Qwen3-0.6B alone | 692.4 | 692.5 | **1 024.7** | 10.0 s (T7) | — | 258 | 2 204 |
| SigLIP fp16 + 4B | 841.7 | 867.7 | 3 091.6 | — | 4.4 | 533 | 180 |
| SigLIP fp16 + 1.7B | 707.9 | 728.8 | 1 723.4 | — | 4.5 | 365 | 1 591 |
| SigLIP fp16 + 0.6B | 727.9 | 732.0 | 1 009.9 | — | 4.5 | 246 | 1 607 |
| SigLIP fp16 + 4B + Edit 450 | 1 313.9 | 1 318.7 | 3 057.4 | — | 4.4 | 535 | 4 981 |
| SigLIP fp16 + 4B + Edit 962 | 1 827.4 | 1 831.6 | **3 157.4** | — | 4.4 | 444 | 508 |
| SigLIP fp16 + 1.7B + Edit 962 | 1 697.8 | 1 701.9 | 1 693.4 | — | 4.5 | 341 | 602 |
| SigLIP fp16 + 0.6B + Edit 962 | 1 692.9 | 1 697.4 | 1 012.9 | — | 4.5 | 248 | 3 038 |
| SigLIP fp16 + Edit 962, **no LLM** | 1 000.9 | 1 004.9 | 1 014.5 | — | 4.4 | — | 48 |

Extra mmap check (4B, after asks): `use_mmap=True n_ctx=4096` → phys 794 / rss 3 027; `use_mmap=False` → phys **3 473** / rss 3 061. Shipping should keep mmap on.

ANE caveat: `footprint` on the SigLIP Swift process after a full 58-photo pass shows ~38 MB dirty; the Neural Engine holds most of the 750 MB fp16 weights outside the app’s dirty footprint. Treat **on-disk SigLIP (750 MB fp16 / 468 MB int8 text) + LLM RSS + Edit buffers** as the packing budget, not SigLIP process phys alone.

### Hardware-tier fit (2 GB headroom rule)

Packing budget used = **LLM peak RSS** + **Edit peak Metal (962 MB)** + **SigLIP on-disk (750 MB fp16)** + **2 GB headroom**. (WKWebView / app chrome not included — see Not measured.)

| machine envelope | budget ceiling (RAM − 2 GB) | SigLIP fp16 + 4B + Edit 962 | SigLIP fp16 + 1.7B + Edit 962 | SigLIP fp16 + 0.6B + Edit 962 | SigLIP + Edit, LLM unloaded |
|---|---:|---:|---:|---:|---:|
| **8 GB** (legacy Air) | 6 144 MB | 3 050+962+750 = **4 762** | 1 640+962+750 = **3 352** | 1 025+962+750 = **2 737** | 962+750 = **1 712** |
| **16 GB** (mainstream creator) | 14 336 MB | same 4 762 | 3 352 | 2 737 | 1 712 |
| **24 GB** (this M4 Pro, measured) | 22 528 MB | same; measured combined rss ≈ 3 157 | measured ≈ 1 693 | measured ≈ 1 013 | measured ≈ 1 015 |

**8 GB (legacy Air):** SigLIP + Edit with the LLM unloaded fits inside 6 GB with 2 GB headroom; SigLIP + 0.6B + Edit 962 also fits on paper (2.7 GB of models+Edit), but 0.6B / 1.7B fail the planner held-out bar (4 / 8 of 48), so they are not a quality substitute — for 8 GB ship SigLIP + unload-4B-on-Edit (or SigLIP-only Cull) rather than a smaller reader. **4B + SigLIP + Edit 962 (4.8 GB) also fits the 6 GB ceiling on paper**, but leaves almost no room for macOS + WKWebView once those are counted (not measured here), so treat concurrent 4B+Edit on 8 GB as **does not fit smoothly**.

**16 GB (mainstream creator):** SigLIP fp16 + Qwen3-4B + Edit 962 **fits** with 2 GB headroom (and room for OS/WebView). Smaller readers are unnecessary for memory.

**24 GB (M4 Pro, measured):** every combination measured here **fits**; thermal stayed nominal; concurrent SigLIP+4B+Edit 962 peaked at 3.2 GB RSS / 1.8 GB phys_footprint for the harness processes.

## Not measured
- No physical M1 / 8 GB Mac (no `LUMINA_REMOTE`); M1 swap-ins, M1 ANE latency, and fanless Air thermal throttling were not measured.
- WKWebView + Lumina chrome + session/index RAM (the harness is models + Metal Edit buffers only).
- Release-bundle cold start with models inside the app target.
- MacBook Air fanless sustained load under the same scenarios.
- Qwen2.5-3B (A8; needs a separate download yes).

## Proposal
- Ship **Qwen3-4B Q4_K_M via llama.cpp with mmap**, load on first unread ⏎, **drop the LLM when entering Edit** (measured: SigLIP+Edit 962 ≈ 1.0 GB RSS without LLM vs 3.2 GB with 4B).
- Do **not** ship 1.7B or 0.6B as the planner: held-out 8/48 and 4/48 vs 4B’s 18/48.
- Keep SigLIP text at **fp16** for quality; int8 text alone peaked at 1 151 MB phys during compile/load and did not shrink steady-state Cull+Ask vs fp16 in a useful way once the LLM dominated RSS.
- On ≤8 GB: gate the 4B behind free RAM (or offer SigLIP-only search) — a Claude/page change if that UX lands.

## Question for Claude
- Confirm unload-on-Edit (and reload on next unread ask) as the 8 GB / Air policy, vs a hard “no 4B below 16 GB” gate.
- A1 M1 ssh host still unset — skip, or provide `user@host` for a follow-up measure?
