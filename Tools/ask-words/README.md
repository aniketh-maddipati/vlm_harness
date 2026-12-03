# Ask words: the ask line's word fixes, measured

`SetsAskWords` (bridge op `askWords`, `lumina.askWords`) turns a word the grammar can't read into one it can, with Apple's
NaturalLanguage only (built into macOS, no download, no network): the lemma (NLTagger in a "show the …" frame), the spelling
(edit distance with a swap counted as one, against the grammar's words and the shoot's Vision labels) and the nearest word in
meaning (NLEmbedding's English word embedding). This folder measures it on the ask line's real misses.

    bash Tools/ask-words/measure.sh [--limit 0.5]     # macOS: builds measure.swift with the app's SetsAskWords.swift, scores it

- `misses.json`: 70 words, 2026-12-03. 46 have a right fix: words the grammar on hot/dev 9ee71671 left unknown in
  `Tools/loose-phrasing` (eval + technical: 302 unknown words, most of them places and names), the owner's own
  ("unfurl the stacks", storefronts) and ten typos of words it knows. 24 have none (places, names, apps, junk): any fix there is wrong.
- `vocab-9ee71671.json`: the grammar's words as plumbing sends them (LuminaAsk.WORDS, joining words left out), plus the stack
  words ask-phrasing adds. `labels-card58.json`: Vision's labels at 0.3 or more on the owner's 58-photo card.
- `score.py`: precision (right fixes / fixes given) and recall (right fixes / the 46), per way found, the hint threshold swept.

## Result (2026-12-03, M-series Mac, macOS 27)

| | right / given | P | R (of 46) |
|---|---|---|---|
| lemma + spelling (`fix`) | 16 / 17 | 0.94 | 0.35 |
| + nearest word at d ≤ 0.50 (`hint`) | 19 / 26 | 0.73 | 0.41 |
| + nearest word at any distance | 27 / 55 | 0.49 | 0.59 |

- The one wrong fix: "bunch" → bench (a real word one edit from a label).
- Nearest word alone, on the 38 words lemma and spelling leave: right on 11 at any cut. No threshold separates right from wrong:
  right answers sit at 0.35–0.66 (warm → warmer 0.345, unfurl → unfold 0.625), wrong ones from 0.23 (captions → photos). The
  embedding is a general one: antonyms sit close (crisp → soft, gloomy → brighter), names and junk aren't in it (no answer).
  With Vision's labels as candidates too it got worse (crisp → spaghetti, mushy → soup), so `near` takes the grammar's words only.
- So `fix` is lemma and spelling, `hint` (never applied) the nearest word at d ≤ 0.50 (`SetsAskWords.nearLimit`). Synonyms
  past that ("delete" → drop, "separate" → by …) are the cascade's next step (intent model / planner), not this one.
- Latency: first call 15–24 ms (loading the embedding and the vocabulary's vectors), then 1.5 ms a word p50, 2.4 ms p95.
- d is 1 − cosine on the unit vectors (0 … 2).

Every word (fix: `~` = hint only; near: the best grammar word and its d):

| word | lemma | how | fix | near | right fixes | |
|---|---|---|---|---|---|---|
| stacks | stack | lemma | stack | row 0.503 | stack | right |
| storefronts | storefront | lemma | storefront | row 0.604 | storefront | right |
| keeper | keeper | spell | keepers | keepers 0.261 | keepers | right |
| brighten | brighten | spell | brighter | brighter 0.381 | brighter, lighter, lift, bright | right |
| clouds | cloud | spell | cloudy | sky 0.399 | cloudy, overcast | right |
| bunch | bunch | spell | bench | stuff 0.475 | group, stack, burst | WRONG |
| lookalikes | lookalike | spell | look alike | show 0.589 | alike, look alike, similar, dupes, duplicates | right |
| blury | blury | spell | blurry | — | blurry | right |
| duplcates | duplcates | spell | duplicates | — | duplicates | right |
| evenning | evenning | spell | evening | — | evening | right |
| peple | peple | spell | people | — | people | right |
| portait | portait | spell | portrait | — | portrait | right |
| sharpst | sharpst | spell | sharpest | — | sharpest | right |
| skys | skys | spell | sky | — | skies, sky | right |
| skyscrapper | skyscrapper | spell | skyscraper | — | skyscraper | right |
| storfront | storfront | spell | storefront | — | storefront | right |
| undereposed | undereposed | spell | underexposed | — | underexposed | right |
| captions | caption | hint | ~photos | photos 0.225 | (none) | WRONG |
| essay | essay | hint | ~writing | writing 0.345 | (none) | WRONG |
| warm | warm | hint | ~warmer | warmer 0.345 | warmer | right |
| tomorrow | tomorrow | hint | ~here | here 0.349 | (none) | WRONG |
| shutter | shutter | hint | ~frames | frames 0.468 | (none) | WRONG |
| sunset | sunset | hint | ~evening | evening 0.476 | sunset sky, evening, sunset sunrise | right |
| mom | mom | hint | ~stuff | stuff 0.480 | (none) | WRONG |
| daytime | daytime | hint | ~evening | evening 0.490 | midday, noon, afternoon, morning | WRONG |
| dusk | dusk | hint | ~night | night 0.494 | evening, sunset sky, night | right |
| trip | trip | — | — | night 0.505 | (none) |  |
| blinkers | blinker | — | — | blinking 0.508 | blink, blinks, blinking |  |
| gloomy | gloomy | — | — | brighter 0.517 | dark, darker, overcast |  |
| weather | weather | — | — | colder 0.520 | (none) |  |
| separate | separate | — | — | similar 0.521 | split by, group, group by |  |
| grab | grab | — | — | keep 0.541 | keep, picks |  |
| upload | upload | — | — | jpg 0.542 | (none) |  |
| crisp | crisp | — | — | soft 0.558 | sharp, sharpest, clear |  |
| choose | choose | — | — | selection 0.559 | picks, selected, selection, find |  |
| hotel | hotel | — | — | night 0.562 | (none) |  |
| strongest | strong | — | — | new 0.564 | best, sharpest |  |
| mushy | mushy | — | — | soft 0.566 | soft, blurry, blurred |  |
| humans | human | — | — | people 0.568 | people, person |  |
| torched | torch | — | — | lighter 0.579 | blown, blown out, blowout |  |
| bin | bin | — | — | stack 0.582 | drop, reject |  |
| recover | recover | — | — | kept 0.583 | recoverable, rescuable, lift, can be saved |  |
| delete | delete | — | — | duplicates 0.590 | drop, reject |  |
| moody | moody | — | — | sort 0.592 | dark, darker |  |
| rate | rate | — | — | drop 0.607 | rank |  |
| lanterns | lantern | — | — | sky 0.611 | lamp, light, lamppost |  |
| rescue | rescue | — | — | collapse 0.623 | rescuable, recoverable, can be saved |  |
| unfurl | unfurl | — | — | unfold 0.625 | expand, open, unfold, open up |  |
| unfurled | unfurl | — | — | unfold 0.625 | expand, open, unfold, open up |  |
| cluster | cluster | — | — | row 0.628 | group, stack, burst |  |
| email | email | — | — | video 0.638 | (none) |  |
| remove | remove | — | — | fold 0.653 | drop, reject |  |
| client | client | — | — | focused 0.660 | (none) |  |
| selects | select | — | — | selection 0.661 | selected, selection, picks, kept |  |
| unpick | unpick | — | — | sort 0.668 | unkeep, un-keep, drop, unkept |  |
| anderson | anderson | — | — | — | (none) |  |
| asdf | asdf | — | — | — | (none) |  |
| doggos | doggos | — | — | — | animal |  |
| flurb | flurb | — | — | — | (none) |  |
| fushimi | fushimi | — | — | — | (none) |  |
| gion | gion | — | — | — | (none) |  |
| instagram | instagram | — | — | — | (none) |  |
| iso | iso | — | — | — | (none) |  |
| kyoto | kyoto | — | — | — | (none) |  |
| lightroom | lightroom | — | — | — | (none) |  |
| organise | organise | — | — | — | sort, group, order |  |
| paris | paris | — | — | — | (none) |  |
| pdf | pdf | — | — | — | (none) |  |
| qwerty | qwerty | — | — | — | (none) |  |
| sarah | sarah | — | — | — | (none) |  |