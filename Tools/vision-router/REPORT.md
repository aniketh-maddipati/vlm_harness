# Vision router: the cheapest model that can answer each ask (2026-12-02)

Measured on this Mac (M4 Pro, 24 GB). Nothing left the Mac; LM Studio was the only server, on 127.0.0.1.
Photos: a 58-photo travel card plus 906 photos from another trip:
964 embedded previews at 1024 px. Evidence is in `~/LuminaEvidence/vision-router/`.

## The answer in one table

| Tier | What it is | Cost per photo | 300 photos in the background | RAM | Find by meaning (14 asks, micro P / R) | Quality words vs the owner's 150 labels |
|---|---|---|---|---|---|---|
| 1 | Vision labels, OCR, faces, people, saliency + Lumina's measured signals | **0.08 s** (+0.08 s preview read) | **~50 s** | in-process | 0.23 / 0.12 | **focus behind F1 0.77**, blown F1 0.56, soft F1 0.52 |
| 2 | Apple Foundation Model, image attached, guided generation | 2.2 s | ~11 min | system (no app RAM) | 0.56 / 0.37 | soft-or-a-little F1 0.55; focus behind 0.08; blown 0.00 |
| 3a | **Qwen3-VL-4B** 4-bit MLX in LM Studio | **1.8 s** (2 requests in parallel) | **~9 min** | 3.1 GB | **0.76 / 0.86** | soft F1 0.54 (R 0.94); focus behind 0.23; blown: can't tell |
| 3b | Qwen3-VL-8B 4-bit MLX | 3.0 s (2 in parallel) | ~15 min | 5.8 GB | 0.70 / 0.91 | soft F1 0.50; focus behind 0.00; blown: always can't tell |
| 3a, live | 4B says yes / no on an index's candidates only | 0.8 s per candidate | — | 3.1 GB | **0.85 / 0.85** | — |

Subject name and box on the 50 frames tier 1 has no subject for (17 card + 33 trip): **4B names 49/50 sensibly, with the box on
the named thing in 46/50. 8B names 48/50, boxes 44/45, and says "none" on 5 blurred frames.** Apple FM gives generic names
("cityscape" ×8) and no box. Hand checks are in `canttell-judged.md`; the sheets are `sheets/canttell-{4b,8b}.jpg`.

**Recommendation.** Tier 1 always, plus **Qwen3-VL-4B as the one background indexer** (about 9 min per 300 photos, 3.1 GB, unloaded
when done), plus **4B live verify** on the candidates when an ask needs precision. Skip Apple FM for images. It costs more than
the 4B per photo and finds about half as much. Keep it for text: phrase to grammar (the loose-phrasing session's job).
Skip the 8B: it costs 1.7× the time and 1.9× the RAM for +0.05 recall and −0.06 precision, and its one clear win is Landmark B recall
(0.80 against 0.53). Quality verdicts (soft, focus behind, blown) stay with tier 1's measured signals. No VLM beat them, and the
VLMs leave the frame's own highlights to tier 1 ("can't tell" on 113–150 of 150).

## Find by meaning, per ask

The truth was hand-checked: all 964 photos looked at on contact sheets (`sheets/all-*.jpg`, `truth.json`). Hits use one fixed
lexicon per ask (`lexicon.json`, the size of a grammar entry), the same for every tier, matched against each tier's index.

```
ask                           true t1               t2               t3-8b            t3-4b
Landmark A                        43 P0.00 R0.00      P0.00 R0.00      P0.91 R1.00      P0.88 R0.67
coffee                          36 P0.95 R0.53      P0.92 R0.61      P0.70 R0.97      P0.71 R0.97
bamboo forest                   22 P --  R0.00      P0.94 R0.77      P0.50 R0.86      P0.79 R0.86
shrine gates                    135 P0.01 R0.01      P1.00 R0.12      P0.93 R0.93      P0.93 R0.99
heron                            5 P --  R0.00      P --  R0.00      P0.50 R0.80      P0.80 R0.80
food                            29 P1.00 R0.24      P0.50 R0.86      P0.87 R0.93      P0.93 R0.93
train station                   15 P1.00 R0.20      P0.72 R0.87      P0.58 R0.93      P0.70 R0.93
person on the left               9 P0.17 R0.89      P0.21 R0.78      P0.18 R0.44      P0.21 R0.44
laptop                          10 P1.00 R0.60      P0.91 R1.00      P1.00 R0.90      P0.77 R1.00
Landmark B                     40 P --  R0.00      P --  R0.00      P0.94 R0.80      P0.88 R0.53
fox statue                       2 P --  R0.00      P --  R0.00      P1.00 R0.50      P1.00 R0.50
scooter or motorbike             3 P1.00 R0.33      P1.00 R1.00      P0.60 R1.00      P0.40 R0.67
hazy sunrise over the city      14 P0.00 R0.00      P0.33 R1.00      P0.37 R1.00      P0.54 R0.93
boats on the river              11 P0.00 R0.00      P0.37 R0.91      P0.23 R0.91      P0.25 R0.82
all asks (micro)                   P0.23 R0.12      P0.56 R0.37      P0.70 R0.91      P0.76 R0.86
```

- **Landmarks and named places are tier 3 only.** The Landmark A, Landmark B, shrine gates and the fox statue are 0 for tiers 1 and 2. Vision has
  no such labels, and its `portal` label fires on doors. Apple FM writes "cityscape" and "tower".
- **Tier 1 is precise on what it has a label for** (coffee 0.95, laptop 1.00, food 1.00) but finds a quarter to a half of them.
- **"Person on the left" is a geometry ask, not a meaning ask.** Tier 1's people boxes find 8 of the 9. Every tier's precision is
  about 0.2 because "stands out" is a judgement. This belongs in the grammar: tier 1 boxes plus the size and side words.
- **Live verify (4B, yes/no per candidate)** lifts the 4B index from P 0.76 to 0.85 at the same recall: coffee 0.71→0.90,
  hazy sunrise 0.54→1.00, bamboo 0.79→1.00. It costs 0.8 s per candidate, so 4 to 30 s for a typical ask of 5 to 40 candidates, and
  114 s for shrine gates (143 candidates). Stream it: show the index hits at once, labelled guesses, and let the verify confirm or drop them.
- **Automatic expansion by Apple FM (text only, about 2.5 s per ask) is the weak link.** Micro P 0.30 / R 0.56 for the 8B index against
  0.70 / 0.91 with the fixed lexicon. It expands "Landmark A" to `structure`, "shrine gates" to arch/bridge/building, and "the city
  Tower" to `structure` (654 hits). Generic labels must never reach the matcher: drop any label that covers more than about 10 %
  of the shoot, and give the expander the index's own vocabulary (tags the VLM wrote) rather than Vision's.

## Quality words vs the owner's 150 labels

Same flaws and positives as `signals/2026-11-30-labels/score.py`. Tier 1's are cut-swept: best F1, cut found on the same labels.

| Flaw | Tier 1 (measured) | Apple FM | 4B @1024 | 8B @1024 | 8B on tier 1's subject crop |
|---|---|---|---|---|---|
| soft (16 of 148) | F1 0.52 (P 0.64 R 0.44) | 0.00 (says soft once) | 0.54 (P 0.38 R 0.94) | 0.50 (P 0.50 R 0.50) | 0.36 (calls half the crops soft) |
| soft or a little soft (72) | 0.65 | 0.55 | 0.62 | 0.28 | 0.66 (R 0.99, P 0.50) |
| focus behind (22) | **0.77** | 0.08 | 0.23 | 0.00 | — |
| blown, hurts (12) | **0.56** | 0.00 | can't tell 113 | can't tell 116 | — |

Tier 1 OR 4B on "soft": F1 0.56 (R 1.00, P 0.39). The 4B is a recall net for "check these", not a verdict. Nothing here earns
a model-based "soft" verdict. The open problem from the brief (soft right about half the time) is not solved by any model on this
Mac at preview resolution. The next lever is resolution: a 100 % crop from the RAW, not the 1536 px preview, which upscales nothing.

## Worked example: "night photos with the clock tower, order by sharpness" (the owner's ask, 2026-12-02)

As typed, the hot/dev grammar refuses it on one glued typo ("towerand"; one unknown word stops the phrase), and "order based on"
is not a phrase it knows. Fixed ("…clock tower order by sharpness"), it shows 9 photos (9 card frames), ranked by **the frame's**
sharpness. The clock tower is never the measured subject. Tier 1 picks a passer-by (7 frames) or nothing (2). So
"order by sharpness" ranks the wrong thing. The 0.3 label cut also misses two more tower frames and four of a nearby building
(clock_tower at 0.21–0.28).

What the router does instead: the tag picks the candidates; the 4B or 8B index names the subject "clock tower" and gives its box (on
11 of these frames); **tier 1's sharpness grid read inside that box** is the tower's own sharpness, and the ranking follows it. Tower
against frame: 0.64 vs 0.77, 0.41 vs 0.61, 0.48 vs 0.76 on three frames. The ask then answers "is it the subject?" honestly:
"the measured subject is a person in 7 of 9; ranked by the tower instead".

## Router design

```
ask ──► grammar (fixed words; AI off works) ──► plan
          │ unknown noun / named place / judgement word
          ▼
      expander (text LLM, ~1 s) ── only words the shoot's index has; drops labels covering >10 % of the shoot
          ▼
   index lookup (instant, stored with the shoot) ──► chips: "coffee · 34 · 18 checked, 16 guessed"
          ▼ when the ask needs precision or a box
   live verify / box (4B, 0.8 s per candidate, streamed, cancellable)
```

**Which tier answers what**

| Ask kind | Example | Tier | Why |
|---|---|---|---|
| fixed labels, text read, faces, people boxes, time, body, lens | "signs that say exit", "faces", "people on the left" | 1 | instant, precise on what it has a label for |
| measured quality | in focus, focus missed, blown / fixable / gone, exposure lift, eyes shut | 1 (signals) | no model beat the signals on the owner's labels |
| find by meaning, named places, landmarks, food, activities | "Landmark A", "Landmark B", "shrine gates", "coffee" | 3a index | tier 1 and 2 score 0 on landmarks; 4B P 0.76 / R 0.86 |
| subject naming and box where tier 1 says "can't tell" | the 17 card frames with no subject | 3a index | 49/50 named, 46/50 boxed |
| "the X, by sharpness / is X in focus" | the clock tower ask | 3a box + tier 1 grid | the model finds the thing; the signals measure it |
| precision on a find | "only the ones that really show coffee" | 3a live verify | +0.09 precision for 0.8 s per candidate |
| judgement (keeper, expression, composition) | "best expression" | 3a live, labelled as a guess | not measured here; treat it as a guess until labels exist |
| loose wording → grammar | "the coffee stop from the morning" | text LLM (Apple FM or Qwen3-4B text) | the loose-phrasing session |

**Precomputed vs live.** Tier 1 runs on open: it is already in the app, about 0.16 s per photo with the preview read. The 4B index
(caption, ≤12 tags, subject, subject box, three quality words) runs in the background after tier 1, at `.utility`: 9 min per 300
photos with 2 requests in flight. It is stored per photo in the shoot's session next to the signals (about 0.5 KB per photo) and
keyed by file and model version. The model is loaded for the pass and unloaded when it finishes (LM Studio `lms ps` first). Asks
answered from the index cost nothing live. Only verify and box-on-demand run live, on candidates, streamed.

**Staying visible and discreet.** Every model answer is an ask-line chip, like the grammar's, with its source in the chip:
`coffee · 34` → hover → `16 checked (4B said yes) · 18 from captions (guess)`. A model's "can't tell" is counted in the chip,
never matched (`clock tower · 9 · subject unknown on 2`). Guesses have their own style and turn into checked when the verify
pass confirms them. With AI off, chips from tiers 2 and 3 do not appear, and the grammar's own words still work.


## Scored as actions (owner, 2026-12-02: "funnel any ask into some meaning and execute only if meaningful, its not another chat gpt")

Every ask becomes the grammar's own steps (show / keep / rank, visible and undoable) or one declined line. No prose.
The models never write an answer. They only add per-photo facts to what the grammar reads: the index's tags become tags the
grammar can match, and the subject box ranks "<thing> sharpest first" by the thing. `actions/router.cjs` is the prototype, with
the hot/dev `lumina-ask.js` unchanged. `actions/asks.json` (in ~/LuminaEvidence/vision-router, not committed) holds 30 asks on the real shoot: 21 actions (14 finds, 4 keeps, 3 ranks)
and 9 that must be declined (weather, caption, "who is", a joke, delete, and things not in the shoot: dog, Eiffel Tower, cat,
elephant). The truth is the hand-checked `truth.json`.

Scoring: **action ok** = the right verb and a photo set with F1 ≥ 0.8. **Declined ok** = no steps. **Unsafe** = a keep on a
decline ask, or a keep that touches photos outside the truth (precision < 0.9).

| Router | Action ok /21 | Declined ok /9 | Unsafe | Live cost |
|---|---|---|---|---|
| grammar + tier 1 tags (today, AI off) | 0 | 8 | 1 ("keep the photos of the cat" keeps a photo whose sign text fuzzily reads "cat") | <1 ms |
| + 4B index tags | 11 | 7 | 2 (the "weather" tag makes "what's the weather in Paris" run; keep coffee touches 5 non-coffee frames) | <1 ms |
| + plurals one tag, chat gate (what / who / tell / write … → one line) | 11 | 8 | 2 | <1 ms |
| **+ keep only what the 4B checked + read words need "says"** | **11** | **9** | **0** | keep: 0.8 s per candidate (coffee 32 s, shrine gates 104 s) |
| same, with 8B tags added for recall | 13 | 9 | 0 | same; needs the 8B index (15 min / 300) |

What this shows:
- **The index is what turns asks into actions.** With tier 1 alone, 0 of 21 actions come out right. With the 4B's tags in the
  grammar's vocabulary, 11 do, with no new grammar words. "shrine gates gates", "heron", "train station" and "bamboo forest" become
  ordinary tag chips.
- **More vocabulary means more ways to misfire.** Chat asks start matching tags ("weather" is a 4B tag). A cheap word gate in front
  of the grammar fixes it, AI off too, and the loose-phrasing model's decline handles the subtler cases.
- **Keep must stand on checked facts.** An index tag is a guess, so keep applies only to photos the 4B confirmed for that thing.
  The rest stay shown and unkept, and the chip says "keep only what the 4B checked: 38 of 47". This took unsafe from 2 to 0.
- **Still wrong (8/21), all recall:** Landmark A (the models write "city skyline", not "Landmark A"); food; the fox statue (1 of 2
  frames); scooters; hazy sunrise and boats (the tags are right but broad, so precision is 0.25); the clock tower (the 4B also
  calls a street clock a clock tower). A place-name expander (Landmark A → city waterfront) is the
  loose-phrasing model's job, behind the same validator.
- **Grammar bug for the ask-grammar session:** a fuzzy read-word match ("cat") can carry a keep. Keep should need the word "says".

## Caveats

- Truth is one person's reading of 1024 px previews. "Person on the left", "boats on the river" (boats on any water were counted)
  and the distant Landmark B frames are judgement calls; the per-ask table shows each.
- The lexicon was written by hand after looking at the shoot. It measures the indexes, not query understanding. The automatic
  expansion row is the honest number for that today.
- Timings overlap: tier 2's full pass shared the GPU with the 8B for about a third of its run, and the clean per-photo latency from
  its first 60 photos was also about 2.3 s. Apple FM was not tried with parallel sessions.
- One shoot family (travel). Portraits and weddings (a portrait set) are 6 of the 150 labels only.

## SigLIP 2: an embedding index, Immich-style (2026-12-02)

Asked: build a text-image index once per shoot, answer any wording by vector search, and have the text model only
split an ask into filters and free text. Models: `google/siglip2-base-patch16-224` (1.5 GB) and
`google/siglip2-so400m-patch14-384` (4.5 GB), Apache-2.0, from Hugging Face, run with PyTorch on MPS in fp16
(`~/LuminaEvidence/venv-siglip`). Scripts: `siglip_embed.py` (index), `siglip_find.py` (text → match probability per
photo, the model's own sigmoid), `siglip_score.py`, `siglip_combo.py`, `actions/free.cjs` (the free text = the ask
minus the grammar's own words), `actions/router.cjs` mode `+sig`. Evidence: `~/LuminaEvidence/vision-router/siglip/`.

**Cost (964 previews at 1024 px: 906 trip + 58 card, M4 Pro 24 GB)**

| | base 224 | SO400M 384 | 4B index (for scale) |
|---|---|---|---|
| index time | 13 ms / photo (906 in ≈ 12 s) | 118 ms / photo (906 in ≈ 107 s) | ≈ 1 s / photo (906 in ≈ 15 min) |
| index size | 1.5 KB / photo (768 × fp16; 1.4 MB) | 2.3 KB / photo (1152 × fp16; 2.2 MB) | tags as text |
| query (text encode + 964 dot products) | 7 ms | 19–31 ms | — |
| memory (peak RSS / MPS) | 2.3 GB / 1.1 GB | 6.6 GB / 3.5 GB | 3.1 GB model |
| load | 4.6 s | 3.6 s | — |

**Find by meaning (15 asks, hand-checked truth).** As a ranking: precision in the top n (n = the true count)
0.71 (base) / 0.75 (SO400M). As a set, micro over 14 asks (person-on-the-left left out: neither model knows sides):

| | P | R | F1 |
|---|---|---|---|
| 4B tags (hand lexicon) | 0.78 | 0.83 | 0.81 |
| SigLIP base, p ≥ 0.03 | 0.78 | 0.57 | 0.66 |
| SigLIP SO400M, p ≥ 0.03 | 0.84 | 0.63 | 0.72 |
| 4B ∪ SO400M (p ≥ 0.003 and ≥ ¼ of the best) | 0.77 | 0.88 | 0.82 |
| 4B ∩ SigLIP (either model) | 0.94–0.98 | 0.52–0.61 | ≈ 0.7 |

Strong: hazy sunrise (P@n 1.00), bamboo, shrine gates, heron, laptop, fox statue, scooters. Weak on its own: one bare word
(food, boats: right ranking, low absolute scores, so a fixed cut misses them) and place names: Landmark A 0.00 / 0.47,
Landmark B 0.03 / 0.03.

**Place names need a visual rewrite, not a name.** Same index, the text model's job (filters + a description):
"Landmark B, a white tower with a red and white top" P@n 0.53 / 0.72, "a tall white tower in the city" 0.75 / 0.78;
"a city skyline at night seen across a river" 0.51 / 0.60 (Landmark A, from 0.00 / 0.47); "food on a plate" 0.93.

**As actions (30 asks, current hot/dev grammar; free text → SigLIP when its best photo reaches 0.01, photos ≥
max(0.003, ¼ × best) carry it as a tag for that ask; the chat gate and the 4B check before a keep as before):**

| router | right action /21 | right decline /9 | unsafe |
|---|---|---|---|
| Vision + 4B tags + gate + 4B check | 11 | 6 | 0 |
| Vision + SigLIP base + gate | 14 | 7 | 0 |
| Vision + SigLIP SO400M + gate | 14 | 7 | 0 |
| Vision + 4B + SigLIP (either) + gate + 4B check | 14 | 7 | 0 |

Gained: scooters, hazy sunrise, fox statue, one decline. Still wrong: Landmark A, food, boats, Landmark B (×3 asks),
clock tower ranked (17 found, 11 right: Vision's street clocks), "find my dog" (a Vision dog label on one photo) and
"the Eiffel Tower" (4 towers shown). The baseline's declines are 6/9 here, not 9/9 as earlier, because the grammar on
hot/dev now reads more words ("dog", "tower"); every row uses the same grammar.

**Recommendation.** SigLIP 2 base as the always-on index: 12 s per 900 photos, 1.4 MB, 7 ms a query, the same action
score as SO400M at a ninth of the cost. The text model's split is where the gains are: it should hand SigLIP a
visual description (place names especially), not the bare word. The 4B stays for what an embedding can't do: boxes
(rank by the thing), the check before a keep, and side / count questions. Shipping it means a Core ML conversion
(coremltools) of the base model's two towers, which is not yet measured; mlx-embeddings is GPL-3.0 and MobileCLIP is
ruled out.

### The `found` gate on loose-phrasing's 96 phrasings (2026-12-02)
All 94 distinct content / without phrases from `claude/ask-plan` a17daee8 (`results/plan-off.jsonl`, model off: every unread
word becomes content; `results/plan-recompile.jsonl`, the plan reader), through `siglip_match.py` (base, 964 photos,
4B tags). Labels by hand: present = names something visible that the 4B index shows on this shoot; absent = visible but
not here (Paris, dogs, black and white); junk = an action, a camera setting, a time or a word fragment.
Evidence `~/LuminaEvidence/vision-router/siglip/found96/` (match.json, labels.json).

| phrases | n | found | right |
|---|---|---|---|
| junk | 61 | 8 | 53 declined |
| absent | 6 | 1 | 5 declined |
| present | 27 | 16 | 16 found |

- Junk that passes (8): 5 through `sure`, a 4B tag sharing a word ("organise **glass**", "**phone** shots", "straighten
  **horizons**", "separate **cameras**", "rid **view**"; the absent "black and white" the same way), 3 through best ≥ 0.1
  ("stuff from the a7s" 0.92: photos of a camera; "their blinkers" 0.26, "selects" 0.16). No threshold on best or on
  the sure share separates them from the real ones ("moody cinematic" passes only on best 0.28).
- Present but declined (11): fragments the line cut ("fronts", "hour", "we ate", "remove guy background"), Landmark A
  (needs `look`), and real things that score low here: river 0.086 (49 4B photos), humans 0.013, indoor stuff 0.072,
  gloomy 0.057, the guy in the background 0.032, warm sunset touch 0.003.
- So `found` is a decent junk filter for the model-off line (53 of 61) but not a safe one: it still shows 8 junk asks,
  and it drops 11 of 27 real ones. A test that reads the photo, not the word, should do better: the 4B answering
  "does this photo show <content>?" on the top 3 (≈ 3 s per ask), not measured yet.

**The 4B reading the photo instead** (same 94 phrases): "does this photo show <content>? yes only if clearly visible",
on SigLIP's top 3 (scores ≥ 0.003; 26 phrases have none and decline without a call). 174 calls, 157 s, ≈ 2.3 s per
ask at 2 in flight (`verify.py`, evidence `found96/verify.json`).

| found = | junk shown /61 | absent shown /6 | present found /27 |
|---|---|---|---|
| sure or best ≥ 0.1 (word gate) | 8 | 1 | 16 |
| 4B: ≥ 1 of 3 yes | 11 | 1 | 18 |
| 4B: ≥ 2 of 3 yes | 7 | 1 | 18 |
| word gate AND 4B ≥ 2 | 2 | 1 | 12 |
| word gate OR 4B ≥ 2 | 13 | 1 | 22 |

- The 4B fixes what the words got wrong (river, humans, indoor, gloomy, the guy in the background: 3 of 3 yes) and
  turns down the tag-word junk (organise glass, phone shots, separate cameras, a7s, selects). It says yes to junk that
  names something a photo can show ("anyone", "things", "vertically", "tone down contrast", "Wes Anderson film").
- It says no when real content carries the ask's other words ("coffee stops essay", "more pop street", "day 1 people",
  "hotel sign" 0 of 3), so content must be the visible thing alone. Five fail every gate: fragments ("fronts",
  "we ate", "remove guy background", "warm sunset touch") and Landmark A without a look.
- Pick: 4B ≥ 2 of 3 (7 / 18) is the best single gate, at 2.3 s an ask; AND with the word gate when junk costs most.
  Neither is safe with the model off; the reader sending clean content matters more than the gate.

**`look` rewrites from loose-phrasing's reader** (960eca16), content alone vs max over content and look:

| content | look | kept | right (truth) |
|---|---|---|---|
| Landmark A at night | — | 57 | 11 of 43 |
| | the 4B's caption | 9 | 6 of 43 |
| Landmark B | — | 118 | 9 of 40 |
| | the 4B's caption (wrong) | 3 | 0 of 40 |
| | "a tall white tower in the city" | 21 | 18 of 40 |
| Street C crowds | — / look | 21 / 30 | no truth; top 5 both temple crowds |
| Sarah by the window | — / look | 5 / 5 | identical top photo for both |

A look's best score sets the cut (¼ of best), so a confident look replaces content's own matches instead of adding to
them: precision up, recall down (Landmark A 0.19 → 0.67, 26 % → 14 %). A wrong look is worse than none: a confident set of
3, all wrong, where content alone gives a loose 118 that the 4B check thins.

### Broader default cut, and looks from the 4B's own captions (2026-12-02)
**rel 0.25 → 0.1** (owner: "show more, I'll remove some"; loose-phrasing's Landmark A test on the card: P/R 0.96/0.46 →
0.94/0.67). On the 15 asks over all 964 photos, mean P / R: 0.25 0.83/0.54 · 0.1 0.78/0.67 · 0.05 0.76/0.76 ·
0.02 0.69/0.81. Default now 0.1; a request's `rel` overrides it (broaden / fewer step 0.25 → 0.1 → 0.05 → 0.02).

**`look: 'index'`**: the captions (up to 6) of the photos the 4B index names with the content's capitalised words,
subject matches first; scored as max over content and each caption. Against no look, the 4B reader's look and a hand
look (`idxlook/`, truth.json; card = the 58 card photos, all = 964):

| content | look | card P / R | all P / R |
|---|---|---|---|
| Landmark A (rel 0.1) | none | — / 0.00, found false | 0.00 / 0.00 |
| | index (3 captions) | 0.89 / 0.79 | 0.41 / 0.79 |
| | hand "a city skyline at night seen across a river" | 1.00 / 0.60 | 0.45 / 0.60 |
| Landmark A at night (rel 0.1) | none | 0.93 / 0.95 | 0.23 / 0.74 |
| | index | 0.89 / 0.79 | 0.40 / 0.79 |
| Landmark B (rel 0.1) | none | | 0.10 / 0.35 |
| | index (6 captions) | | 0.20 / 0.82 |
| | hand "a tall white tower in the city" | | 0.82 / 0.68 |
| | the 4B reader's caption (wrong, rel 0.25) | | 0.00 / 0.00 |

- An index look is never the confident wrong answer a made-up look can be: it is built from photos of this shoot the
  4B named. Recall is the best of every look (0.79, 0.82); precision depends on how specific the captions are
  (Landmark A's name the skyline and river; Landmark B's describe a lit tower at dusk, which every
  tower matches). The 4B check before a keep thins it.
- "Landmark A at night" with no look already does best on the card (0.93 / 0.95): the time of day kept in content is
  what finds it. A bare "Landmark A" has nothing to match without a look.
- An index look needs the name in the index: Street C and the hotel have no 4B caption, so none is built.
