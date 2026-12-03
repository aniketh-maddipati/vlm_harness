# People by age: measured 2026-12-03

The ask "aunts and uncles" (owner, mehendi shoot) needs the age of each face. Measures only; the app's copy is `SetsAskAges`
(`Lumina/Sets/Core/SetsAskModel.swift`, Debug) and `LuminaAsk.cohort` (`design/handoff/lumina-cull/lumina-ask.js`).
Crops, labels and answers stay in `~/LuminaEvidence/people-age/mehendi/` (personal photos: never in the repo).

## Run

```bash
swift Tools/peopleage/faces.swift ~/LuminaEvidence/prosim/shoots/mehendi-copy ~/LuminaEvidence/people-age/mehendi   # Vision faces → crops, 8 s
lms ps    # load only if qwen3-vl-4b-instruct-mlx is not listed: lms load qwen3-vl-4b-instruct-mlx --identifier qwen3-vl-4b-instruct-mlx
node Tools/peopleage/classify.mjs ~/LuminaEvidence/people-age/mehendi --batch 6 --lanes 2 --out ages-b6.json
python3 Tools/peopleage/score.py ~/LuminaEvidence/people-age/mehendi ages-b6.json
```

## Data

- mehendi-copy: 236 photos, 164 with a face, 188 faces (Vision face capture quality on the embedded preview at 1536 px).
- Labels: all 188 crops banded by eye by Claude (not the owner): 162 young (≤ 34, the bride in most), 24 middle-aged (35–59),
  2 older (a garlanded framed portrait, 75+), 0 children. 10 marked hard (blurred, turned away).
- "The 60": every non-young face (26) plus 34 young spread evenly. An even spread over all 188 gave 54 crops of the bride.

## Results (Qwen3-VL-4B MLX, LM Studio, M-series 24 GB)

| batch | s / 100 faces | 4-band, 60 | child/adult/senior, 60 | AUC young vs middle |
|---|---|---|---|---|
| 1 | 52.3 | — | — | 0.80 |
| 6 | **35.7** | 42/60 = 70 % | 60/60 = 100 % | **0.87** |
| 12 | 34.8 | — | — | 0.86 |

Six faces to a request is faster and separates better: the model compares the faces it sees together.

Confusion on the 60, fixed bands (batch 6):

| truth \ model | young | middle | older |
|---|---|---|---|
| young (34) | 19 | 15 | 0 |
| middle (24) | 3 | 21 | 0 |
| older (2) | 0 | 0 | 2 |

The model's ages run high and narrow on young adults: it puts the bride at 34–35 (young faces median 34, range 26–42;
middle-aged median 48, range 34–58). So fixed bands are wrong at the young/middle line, and the app never uses them.

## Relative to the shoot (what ships in Debug)

`LuminaAsk.cohort`: 2-means on all ages → split 45.3; the young cohort is the lower cluster (median 34, spread 1.5).
Older relatives: sure past the split, maybe past median + 3 spreads (38.5). Grandparents: against the median of every face
past 3 spreads (48): sure ≥ 63, maybe ≥ 56.

On the 60 (26 older, 34 young), per face:

| "aunts and uncles" | older truth | young truth |
|---|---|---|
| sure | **14** | **0** |
| maybe | 4 | 3 |
| rest (still shown) | 8 | 31 |

Sure: precision 14/14, recall 14/26. Sure + maybe: 18/26 found, 3 young among 21. The 8 missed are faces the model aged 34–38;
they stay visible in the rest. "Grandparents": the two portrait faces sure, the three faces at 58 maybe.

Per photo on the whole shoot: older relatives 14 sure, 11 maybe; grandparents 2 sure, 3 maybe; the kids none (there are none).

## Faster: a small Core ML age model (not fetched: needs the owner's yes)

36 s / 100 faces is a background job (mehendi: 67 s, kept after in `ages.json`). A dedicated age regressor on the Neural Engine
would be well under a second for a shoot, and needs no LM Studio:
- SSR-Net (IJCAI 2018): about 0.3 MB, trained on IMDB-WIKI / MORPH; small enough to convert with coremltools.
- A FairFace ResNet-34 age head: about 85 MB, trained on a race-balanced set (better on this shoot's faces).
Neither is measured here; size, licence and accuracy on these 60 labels would be checked before either ships.
