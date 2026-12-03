# REPORT-A9 · Culleval over-split join rule · 2026-12-02 · dfac8bde

Hardware: Apple M4 Pro · Evidence: `~/LuminaEvidence/culleval/report/oversplit-2026-12-03T0040/` · Tool: [`Tools/culleval/oversplit.mjs`](../../Tools/culleval/oversplit.mjs) · Nine shoots from `shoots.json` (card-session now 58 frames on `/Volumes/Untitled`; Oct report had 775 — pooled counts differ, precision still 100 %)

## What distinguishes the over-splits

Against **bursts by hand** (same framing, ≤ 2 s), consecutive truth edges the page failed to join (n = 516):

| feature | split edges | joined edges (contrast) |
|---|---|---|
| gap (s) p50 / mean | **2 / 1.54** | 0 / 0.36 |
| dHash ham p50 / mean | **12 / 11.95** | **6 / 6.77** |
| focus ratio p50 | 0.94 | 0.98 |
| exp ratio p50 | 1.0 | 1.0 |
| seq+1 | 8 / 516 | 136 / 185 |
| gap ≤ 2 s and dHash > 6 | **488 / 516** | 90 / 185 |

Almost all over-splits are **within the 2 s window** but fail the page's `dHash ≤ 6` join. Exposure barely moves. Focus is usually similar (ratio ~0.94). Camera sequence numbers are rarely present on the split edges (8), so the seq shortcut does not save them. Widening the gap alone (→ 3 s) **breaks precision** (96.6 % / 85 %).

Page predicate today (`lumina-core-v4.js` stack `start`): seq+1 ∧ gap≤2 → join; else gap≤2 ∧ dHash≤6 → join; dHash≥28 → always split.

## Before / after (precision must stay 100 %)

| rule | precision | recall | F1 | over-split | forced joins |
|---|---:|---:|---:|---:|---:|
| baseline dHash≤6, gap≤2s | **100 %** | 24.2 % | 0.39 | 427 | 0 |
| dHash≤8, gap≤2s | 100 % | 28.1 % | 0.44 | 393 | 46 |
| dHash≤10, gap≤2s | 100 % | 33.8 % | 0.50 | 343 | 109 |
| dHash≤12, gap≤2s | 100 % | 44.9 % | 0.62 | 247 | 224 |
| dHash≤6, gap≤3s | 96.6 % | 24.2 % | 0.39 | 427 | 7 |
| dHash≤10, gap≤3s | 85.0 % | 33.8 % | 0.48 | 343 | 161 |
| **dHash≤10 ∨ focusRatio≥0.85, gap≤2s** | **100 %** | **71.7 %** | **0.84** | **145** | 356 |

## Proposal
**Join when gap ≤ 2 s and (dHash ≤ 10 or focus ratio ≥ 0.85), hard-split still at dHash ≥ 28; seq+1 within 2 s unchanged.**

- Over-split 427 → **145**; recall 24 % → **72 %**; precision **100 %**.
- Simpler fallback if focus is unavailable: dHash ≤ 12 only (recall 45 %, still P 100 %).
- Do **not** raise the gap ceiling; that mixes truth groups.

Page change (Claude / outside Argon): one predicate edit in `design/handoff/lumina-cull/lumina-core-v4.js` (and the shipped Web copy via sync). Argon only measured via `cuts` force-joins.

## Not measured
- Re-run of full `make culleval` markdown after a page land (this script is the gate).
- Drive-mode (camera burst) level — A9 targets bursts-by-hand over-split.
- M1 / other machines.
