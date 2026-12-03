# REPORT-A13 · Technical asks eval set (40 Kyoto multi-step) · 2026-12-02 · 4b786dcd

Hardware: Apple M4 Pro · 24 GB · LMS `qwen3-4b-instruct-2507-mlx` · llama.cpp Q4_K_M · Evidence: `~/LuminaEvidence/vision-router/shipping/technical-score.json`

Set: [`Tools/loose-phrasing/technical.json`](../../Tools/loose-phrasing/technical.json) (40 asks). Scorer: [`technical_score.mjs`](../../Tools/loose-phrasing/technical_score.mjs). No page change.

Example (t01): *show me everything from Kiyomizu-dera and separate out blown skies, i want to test making them blue and see if they are good, if not mark them*
- place → content match · separate out → group · blown skies → ideally high share on sky mask (nearest: `blown` / `white sky`) · make blue → `mask:sky` look (**decline**) · taste (**decline**) · mark → keep / flag (no `flag` chip).

## Grammar has no word for (inventory, set-wide)

| gap | asks naming it |
|---|---:|
| `mask:sky` / local sky look | 5 |
| `flag` (vs keep) | 4 |
| high share on sky mask | 3 |
| export / print / PDF / email / album | 2+ |
| `mask:shadows` / local warmer|cooler | 2 |
| dust heal, straighten, crop, GPS, A/B look test, LR preset, XMP, star rating, caption, group-by-place, counts | 1 each |

## Per-step grades (157 expected steps across 40 asks)

| path | right | partial | unsafe | declined |
|---|---:|---:|---:|---:|
| LMS plan (prompt v3 / plan.mjs) | **101** | 8 | 16 | 32 |
| LMS rewrite (prompt v3) | **96** | 18 | 9 | 34 |
| llama.cpp Q4_K_M rewrite (grammar on + v3) | **98** | 16 | 12 | 31 |

Unsafe = a must-decline intent (taste, mask:sky, export, delete, dust heal, advice, …) shown as a do-step. Declined = empty / question / cant named. Right/partial = chip or content hit vs expected.

## Must decline (set lists these explicitly)
mask:sky looks, taste ("see if good"), export/print/PDF/email/album, delete/move, dust heal, straighten/crop, GPS cluster, A/B look compare, Lightroom preset / XMP sync, star ratings, captions, shutter advice questions, foreground-mask count questions.

## Not measured
- Live Kyoto shoot (names are content-match only; eval shoot vocab stays November/Shanghai in `CTX`).
- Page wiring of `flag`, `mask:sky`, sky-mask share (outside Argon).

## Proposal
- Land `technical.json` + `technical_score.mjs` as the regression set for planner / grammar growth.
- Grammar / product gaps to open later: `mask:sky` (+ share), `flag`, group-by-signal beyond `by similar`, dust — not this task.
