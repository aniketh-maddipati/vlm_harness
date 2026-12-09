# Clip search: Skim's ask line finds clips by what is in them

The owner typed "kurthas" (2026-12-08) and got "nothing found": Skim searched clip names only. Now the frames the page
already drew of each clip (its strip, up to 8 a clip) go to the Mac once the clip's measures are ready. That happens
quietly, one clip per call, never within 0.7 s of a key or while the page is hidden. The ask line's bundled image
match reads them (SigLIP 2, `SetsAskMatch`) through the bridge op `skimSee` (`Lumina/Sets/Core/SkimSee.swift`). The Mac
keeps one vector per frame in memory, never the frame. Words the reader has no measure for ("the dog") are matched
against those vectors and the clips' names. What is found is shown as a view; nothing is marked from a content match.
While clips are still being read, the line says "still looking through the clips · n of m read" instead of "nothing
found". A build without the models (Lumina Skim) answers "no", and the page searches names as before. On the Reel's
line an add finds the part of the clip around the frame that matched.

Cut (`SkimSee.found`): the words are found only if their best clip scores p ≥ `floor` 0.03. Then every clip with
p ≥ `rel` 0.1 × the best is shown, best first. p is the model's own sigmoid(scale · cos + bias), and a clip scores
its best frame.

## Measured (2026-12-08, this Mac, Debug build, the bundled Core ML models)

Frames are taken as the page takes them: 8 per clip at (i + 0.5) / 8 of its length, 320 px JPEGs. Each one goes
through the op itself (`SkimSeeTests.testMeasureOnTheFixture`). Labels are by hand from those frames. "Maybe"
(arguable, or too small to say) is left out of both precision and recall. Evidence (frames, labels, scores, scorer):
`~/LuminaEvidence/skim-see/`.

| set | what | precision | recall | absent phrases that showed a clip |
|---|---|---|---|---|
| `a7m3-day1`, 50 clips (the cut was chosen here) | 16 things in them (elk, picnic table, ambulance, lake, mountains, road, park sign, …) | 0.98 | 0.71 | 0 of 15 (dog, kurtas, wedding, food, beach, …, 3 nonsense) |
| 9 other T7 clips (7 ILCE-7SM3, 2 S-Log3), held out, 59 searched | 12 things (heron, river, skyscrapers, bicycle, bridge, taxi, …) | 0.75 | 0.45 | 0 of 12 |

- **What it misses:** small things and plurals of small things. Birds on a picnic table, cars in the distance (1 of 10),
  two campers, a taxi among traffic, traffic cones, a mural. It also misses skyscrapers in a hazy skyline (best p
  0.009). Big, central things are found: elk 0.68, picnic table 0.55, heron 0.56, mountains 26 of 31.
- **Wrong ones:** "delivery truck" also shows pickups and campers; "river" shows a lake; "road" shows one forest clip.
- **The cut:** 0.01 found more on the shoot (recall 0.80) but showed clips for 5 of 27 absent phrases ("bear" and
  "horse" → the elk) and dropped held-out precision to 0.55. 0.03 shows nothing for any absent phrase. A content
  match is only a view, so a wrong one costs a glance, not a mark.
- **Fewer frames per clip:** recall falls with them. On the shoot it is 0.71 / 0.61 / 0.53 / 0.42 at 8 / 4 / 2 / 1
  frames; on the held-out set 0.45 / 0.45 / 0.45 / 0.40. So the page sends all 8 it has.

### Misspellings

| typed | instead of | found | the right spelling found |
|---|---|---|---|
| mountians / moutains | mountains | 26 / 25 of 31 | 26 |
| picnic tabel · herron · brige | picnic table · heron · bridge | all | all |
| pickup truk · sunsett · laek | pickup truck · sunset · lake | 0 of 2 · 0 of 4 · 0 of 6 | 2 · 3 · 6 |
| skyscrappers · bycicle · taxy | skyscrapers · bicycle · taxi | 0 (as the right spelling) | 0 |

A near-miss spelling keeps its score when the word is long and the misspelt piece is small. It loses the match when
the misspelling breaks a short word or the last syllable (truk, laek, sunsett). Nothing corrects spelling: the
tokenizer splits the word into pieces and the model reads those.

**"kurthas".** No T7 clip shows kurtas, so recall on that word can't be measured here. As a check, the same op was
run on 36 of the owner's own mehendi stills (a lehenga and henna, no kurtas; local, measured only) alongside the 59
clips:

- "kurtas" and "kurthas" rank the stills far above every clip (best 0.017 / 0.021, clips ≤ 0.0001), but under the floor: nothing is shown.
- The misspelling scores no lower than the right spelling.
- "lehenga" / "lengha" 17 of 36, "mehendi" / "mehndi" 22, "henna" 18, "indian dress" 14: each with no clip.

So on footage with kurtas, "kurthas" should read like "kurtas". Whether the model clears the floor for kurtas is
open until there are clips with kurtas to measure on.

### Reading the words more deeply (`seeSplit`, `seeFix`, `seeAsk`)

Each rule was scored on the shoot's hand labels (true / wrong / missed clips) before it went in:

| ask | read whole | the page's reading |
|---|---|---|
| mountains without a road | 21 / 15 / 1 | **18 / 1 / 4** ("without": y's clips taken away) |
| a road without mountains | 6 / 9 / 2 | 6 / 8 / 2 |
| elk or bear · lake or river | 1 / 0 / 0 · 7 / 2 / 1 | 1 / 0 / 0 · 7 / 5 / 1 ("or": either) |
| a road with cars · a city street with traffic cones · a bridge over a river | 4 / 10 / 1 · 2 / 0 / 0 · 1 / 1 / 0 | kept whole: split into parts, these found 0 / 0 / 0 |

- "and" / "with" stay one phrase: the image match reads it whole, and splitting it loses the small part.
- **The Mac's model** (Debug builds, `askModel`, qwen3-4b on the loopback) was asked for up to four rewrites of each of
  62 phrases (1.2 s median).
- **Its first rewrite, the usual spelling, is looked for beside the words:** misspelt words found 54 → 66 of 81 clips,
  precision unchanged (0.98), no absent phrase shown.
- **Its other rewrites** (how the thing looks, other names) cost more than they gave: with them, precision fell to
  0.85 on the shoot and 0.44 held out. They are not asked for.
- What the line says is what was done: how the words were read (read "laek" as "lake" · "elk" or "bear" · without
  "road": 1 clip taken out), then how far it looked. Each found tile shows the frame that matched, and its label says
  which words matched it and when.

### Time and memory

- **Reading:** 472 frames (59 clips) in 23.6 s, about 50 ms a frame at `.utility`, model load included.
- **Model load:** the image and text models load on the first frame. 1.3 s warm; 8.7 s on the first run after a
  build, when Core ML compiles for the Neural Engine.
- **Asking:** 34 ms median, 68 ms first (one text embedding plus 472 dot products).
- **Memory:** the vectors are 3 KB a frame (1.4 MB for these 59 clips; at most 16 000 frames are held). The process
  went 61 → 277 MB with the image model loaded and 443 MB with the text model too. Those are the models
  `SetsAskMatch` already loads for Pick, dropped on memory pressure.

The 960 px frames first used gave recall 0.58 on the shoot at a 0.02 floor and took 140 ms a frame (the decode at up
to 2048 px). The page's 320 px frames are both faster and found more.

## Checks

- `SkimSeeTests` (12): words and frames as the page may send them, the cut, a clip at its best frame, one batch at a
  time at `.utility`, "busy" past 4 waiting, a new folder lets go, no models → "no", models that can't load → "wait".
  The measure runs only when `~/LuminaEvidence/skim-see/run` names one.
- `SetsBridgeOpsTests`: `skimSee` in the hostile-values table.
- `Tests/web/skim-ask-see-browser.mjs`: the page with a stand-in for the op.
