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

## Who is who (names the photographer gives, Debug)

The photographer names the bride, the groom and anyone important from one photo each (drop, choose, a frame of the shoot,
AirDrop); `lumina.people` → `SetsAskPeople` finds them across the shoot. A face is Vision's general feature print
(`VNGenerateImageFeaturePrintRequest` rev 2, 768 floats) of its 1.8 × crop: about 7 ms a face, no model to fetch, nothing
leaves the Mac. Labels: who is who on mehendi by eye (188 faces, the bride 138, 36 others in five named people and loose
faces; by Claude, not the owner, in `~/LuminaEvidence/people-age/mehendi/who-labels.json`). Numbers:
`Tools/peopleage/who_prints.swift` + `who_score.py`.

- One photo against the rest is weak: AUC 0.79–0.85 (three photos together 0.83). Not enough to name a face on its own.
- The shoot is what works: the same person a moment apart is very close, so the match grows one close face at a time.

| chain | the bride found (from any one of 4 seeds) | anyone else's faces |
|---|---|---|
| 0.35 | 12–23 / 137 | 0 |
| **0.40** | **86 / 137, the same 86 from every seed** | **0** |
| 0.45 | 107 / 137 | 4, and a friend's seed pulls in 108 of the bride's |

At 0.40 no other person's seed reaches the bride or anyone else. Maybe = within 0.50 of a found face: +20 of hers, 2 of
other people's. 31 of her 138 stay in the rest (still shown). `PeopleMatch` ships 0.40 / 0.50; a reference no face is
within 0.40 of (a phone photo in other light, untested) seeds only a maybe from its nearest face within 0.55.

The couple's sure faces anchor `LuminaAsk.cohort` (their ages' median, their spread when 3 or more): "aunts and uncles"
is read against the couple instead of the largest young cluster. On mehendi the bride is that cluster already, so it
changes little there; it matters where the young guests outnumber the couple (`Tests/web/people-who.mjs`: friends at
37–38 had made relatives at 44 only maybe; anchored on the couple at 33–34 they are sure).

## Faster: a small Core ML age model (not fetched: needs the owner's yes)

36 s / 100 faces is a background job (mehendi: 67 s, kept after in `ages.json`). A dedicated age regressor on the Neural Engine
would be well under a second for a shoot, and needs no LM Studio:
- SSR-Net (IJCAI 2018): about 0.3 MB, trained on IMDB-WIKI / MORPH; small enough to convert with coremltools.
- A FairFace ResNet-34 age head: about 85 MB, trained on a race-balanced set (better on this shoot's faces).
Neither is measured here; size, licence and accuracy on these 60 labels would be checked before either ships.
