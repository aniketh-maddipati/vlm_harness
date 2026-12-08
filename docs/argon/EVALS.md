# Eval results, as measured · for Gemini Argon · 2026-12-02

Every number here was measured and is in a committed report or an evidence file; the source column
says where. Nothing is estimated. "Held-out" means scored on data the fit or the prompt never saw.
Hardware unless stated: the owner's M4 Pro, 24 GB, macOS 27. Photos and file names stay in
`~/LuminaEvidence` (never the repo).

## 1. Ask line: free phrasing → steps (the planner)

96 loose phrasings (79 should act, 17 traps must be declined); the held-out half (39 + 9) is the
number to trust. `Tools/loose-phrasing/REPORT.md`, `eval.json`, `results/*.jsonl`.

| Candidate | Action ok /79 | Declined ok /17 | Meaning /96 | Unsafe | Held-out action /39 | Held-out meaning /48 | p50 / p95 ms |
|---|---|---|---|---|---|---|---|
| grammar alone (AI off) | 16 | 17 | 33 | 0 | 6 | 15 | 0 |
| synonym list, no model | 38 | 10 | 57 | 0 | 8 | 21 | 0 |
| Apple Foundation Models + validator | 31–35 | 13 | 55–57 | 0 | 14–17 | 26–29 | 1074 / 1229 |
| Qwen3-4B (LM Studio, MLX) prompt v3 + validator | **58** | 13 | 73 | 0 | **27** | 34 | 267 / 371 |
| Qwen3-4B schema + repair + validator | 48 | 11 | 65 | 0 | 27 | **38** | 243 / 663 |
| Qwen3-4B Q4_K_M GGUF via llama.cpp, grammar-constrained | 38 right of 96 (shipping scoring) | | | | 18 / 48 | | 550 |
| Qwen3-4B MLX in-process | 37 / 96 | | | | 16 / 48 | | 510 |
| Apple FM in-process (shipping scoring) | 11–14 / 96 | | | | 2–3 / 48 | | 2300–3000 |

Per group, Qwen v3: owner 3/5, synonym 17/20, negation 5/7, time 8/11, count 3/5, scene 4/8,
canvas 9/9, look 4/5, chained 3/4, partial 2/5, traps 13/17. Unsafe = a keep, un-keep, best or
look nobody asked for; the validator (not the model) takes every candidate to 0.
Question / chat gate: 32 of 34 agreed readings right; wrong readings shown 15 → 2.

## 2. Ask line: content words → photos (the matcher)

Shanghai card, 58 ARWs, truth from the Qwen3-VL-8B judge, hand-checked on contact sheets.
`Tools/vision-router/` (`thing_eval.py`, `thing_judge.py`, `ask_recall.mjs`), evidence
`~/LuminaEvidence/vision-router/actions/`, session notes `vision-router.md`.

| Matcher | Precision | Recall | Note |
|---|---|---|---|
| SigLIP 2 base alone | 0.80 | 0.24 | first measure |
| + Vision sure labels (≥ 0.6) + 4B index tags | 0.80 | 0.70 | |
| + 4B caption words as index words | 0.94 → 0.95 | 0.55 → 0.63 | 4B source only; caption right on 28 of 31 judged |
| + 4B check on the ten best, synonyms as index words (today) | **0.87** | **0.81** | target R 0.85 not reached |

Actions on 30 real asks (hot/dev grammar): 14/21 right actions, 7/9 declines, 0 unsafe.
Qwen3-VL-4B as the finder: P 0.76 / R 0.86; with a live yes/no on candidates P 0.85 / R 0.85
(0.8 s a candidate). Subject naming on 50 "can't tell" frames: 4B 49/50 sensible, box right 46/50,
2.4 s a photo; 8B 48/50, 44/45, 4.2 s (`canttell-judged.md`).
SigLIP sizes: base 224 = 13 ms a photo, 7 ms a query, 2.3 GB RSS; SO400M = 118 ms, 6.6 GB. Place
names fail as names (Kyoto Tower 0.03) and work as visual rewrites (0.75–0.78).
Nonsense phrases that still return photos: 7 of 61 (`Tools/loose-phrasing/cantfilter.mjs`).
Known misses: food, boats, hazy sunrise, scooters, the fox statue.

Chain test, 2026-12-02 (`~/LuminaEvidence/ask-line/chain-2026-12-02/`): a stack of four follow-ups
holds (27 → +2 → −7 → 6 photos; 9.8 s an ask with the 4B check, 3.7 s without); the sixth part,
when unfound, zeroed every earlier chip; an unread follow-up replaced its base; a wh-question was
not declined. Fixed the same day in the page (per-word match memo, the grammar's not-words as
follow-ups, question-shaped asks go to the model).

## 3. Shipping the models (`Tools/vision-router/SHIPPING.md`)

| Piece | Size | Speed | Agreement |
|---|---|---|---|
| SigLIP 2 image tower, Core ML fp16, ANE | 185 MB | 4.6 / 4.8 ms (median / p95) | cos 0.999 to the server; kept sets same on 19 of 20 queries |
| SigLIP 2 text tower, Core ML fp16 | 565 MB (int8 283 MB OK) | 1.9 / 2.1 ms | cos 0.99997 |
| both loaded, Swift | 484 MB resident | load 1.8–2.3 s + 3.2–4.7 s | the server: 2.3 GB RSS |
| Qwen3-4B Q4_K_M, llama.cpp Metal | 2.5 GB disk, 3.25 GB resident, 11 MB engine | 0.55 s an ask | 38/96, 18/48 |
| Apple Foundation Models | 0 | 2.3–3 s | 11–14/96; service faulted 15–25 asks in a row |

Decision (2026-12-02): ship Qwen3-4B Q4_K_M through llama.cpp bundled; FM is not the reader.
Nothing in the app target yet. Not measured: any M1 or 8 GB Mac (Argon A1), smaller Qwen3 sizes.

## 4. Culling: rows, stacks, automatic keeps (`Tools/culleval`, report 2026-10-01)

Nine shoots, 4,838 frames, truth from the camera's own sequence data and the photographer's
exports. Grouping against "bursts by hand": precision 100 %, recall 7 %, 450 of 500 groups
over-split (the page splits what the camera joined). Automatic keeps on the shoots with keeps
(1,468 frames, 546 kept): precision 36 %, recall 59 %, F1 0.45. The page keeps too much.
Per-user flag precision and overrule rates: not measured (Argon A4).

Stacks, 2026-12-02 (`~/LuminaEvidence/fluid-canvas/stacks-2026-12-02/`): on November (3,311 ARWs)
the alike fold at 0.525 gives 457 cells; the blurred-retake guard 446 (14 joins, 14 of 15 labelled
right); 8+ stacks 10, all real retake runs; pans folded as retakes 4 of 60 stacks, no signal yet
(Argon A5).

## 5. Edit look vs Lightroom (`Tools/parity`, `docs/masking/eval/2026-10-28-parity-*.md`)

Criteria (tracked, not a gate): per slider median ΔE2000 ≤ 2.0, p95 ≤ 4.0. Tone stage baseline
2026-10-28 on 5 sweep ARWs: Highlights 1.58 / 7.00, Shadows 1.63 / 5.85, tone 1.61 / 6.42 (fails
p95). Held-out personal set (109 edits, 94 RAWs): median 2.37 / p95 7.93 (baseline 2026-10-01:
2.32 / 7.82; adoption rule: at most +0.05 / +0.10 per change). `make parity-check`: Metal ≡ Swift
≡ numpy, worst 0.0021. No stage locked.

## 6. Skim: Log → Rec.709 and masks (`docs/masking/eval/2026-10-28-*.md`)

- S-Log3 → Rec.709 vs Final Cut stills, leave-one-clip-out on 5 clips: held-out mean about 1.3–1.4
  / p95 2.3–3.0 ΔE2000 (Python path 1.44 / 2.97); the Safari canvas path 2.28 / 4.80, Chromium
  as Python.
- Tracking (DAVIS 2017 val, J&F / fps): Vision follow (ships) 0.435 / 14.6; skim-prompted (ships)
  0.609 / 12.0; EdgeTAM one click 0.755 / 9.0 (Core ML conversion failed on an `int` op);
  SAM 2.1 small 0.820 / 1.9. Target ≥ 0.75 at ≥ 15 fps not met.
- Sureness: no rule yet keeps a usable sure share with bad-sure ≤ 5 %.
- Camera shake in Skim: not measured (a session is on it, 2026-12-02).

## 7. What is not measured at all

An M1 or 8 GB Mac for any model; app size and cold start of a Release build with the models;
per-user keeps for the three users; a real crash in the failure report; the Skim takes / bins on a
real card; the planner after any fine-tune.
