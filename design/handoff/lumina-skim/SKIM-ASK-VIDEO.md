# Skim: the video words on the ask line (roadmap P7.4, 2026-12-02)

The ask line (Debug builds and the web preview, where the host sets `window.luminaAsk`) reads
`design/handoff/lumina-cull/lumina-ask.js`'s Skim surface over the page's clip records (`askItems`). P7.4 asks for four
phrases; two more name the page's own bins (GROUPING.md 2 and 4, SKIM-TAKES.md). Each is a visible step as it is typed
(the count on the chip and in the corner), one step on ⏎ (⌘Z or esc takes it back), or a one-line decline.

| phrase | reads as | the step |
|---|---|---|
| cut everything under 2 seconds | `where:all` + `dur < 2` + `mark:cut` | the clips under 2 s cut, one undo |
| slow-mo only | `rate:high` (1.9 × the shoot's rate or more) + show | outlined in place, or on top with the rest below a line (LOCAL-CHANGES 343: no ask hides a clip); esc is the time grid |
| dark clips from the afternoon | `is:dark` (a stop or more under) + `part:afternoon` (15:00–18:00 by the clip's time) | outlined or on top |
| shaky ones | `motion:shake` (the Mac's SkimShake answer) | outlined or on top; in a browser, or before the Mac answers, the pill says `motion is not measured yet` and nothing changes |
| cut the accidental ones | `acc` (the page's bin: under 2 s, dark or blurred throughout) + cut | the bin cut, as ⌥C does; `junk`, `pocket shots`, `accidents` are the same word |
| keep the best take of each | `take:best` (the best of each group of takes) + keep | the best takes kept, as ⌥K does; `cut the other takes` cuts the rest, `takes` names every clip in a group |

New words: `accidental`, `probably accidental`, `accidents`, `pocket shot(s)`, `junk`, `mistakes` → `acc`;
`best take(s)`, `best take of each`, `best of each take` → `take:best`; `other takes`, `retakes`, `duplicates`,
`dupes`, `repeats`, `worse takes` → `take:other`; `takes`, `take groups`, `repeated shots`, `same view`, `same shot`
→ `take:any` (`takes` left the stop list; `long takes` is still a length). The records carry `accidental` (the
bin's word, `false` once measured and not, `null` before) and `take` (`{k, n, best}`, `false` for a clip on its own),
so `cut the accidental ones` on clips not measured yet declines with `brightness and sharpness has not been measured
for these clips yet`, a shoot with no takes with `no takes: no two clips in a row show the same view`, and one with
nothing in the bin with `no clip looks accidental: none under 2 s, dark or blurred throughout` (the ⌥ keys' own words).
The glimpse under the line says the rule (`accidental = under 2 s, dark (…) or blurred on every frame read: ⌥C cuts
them too`; `best take = the sharpest of clips in a row that show the same view, then the steadiest`). The empty line
offers `accidental` and `best take` as starts when the shoot has some.

## Measured

`Tests/web/skim-ask-video.mjs` (Google Chrome, nine clips made with ffmpeg: two of 1.5 s, one 60p in a 24p shoot, two
dark ones shot at 16:10 and 16:12, one handed SkimShake's real answer for the T7 clip C0014, two of one view 30 s
apart): 38 checks, all pass (2026-12-06, after LOCAL-CHANGES 343; 41 before it). Each phrase names the right clips as typed (2, 1, 2, 1, 3, 1, 1), ⏎ marks or arranges
exactly those, ⌘Z / esc puts them back; without the Mac, `shaky ones` ends in a few words (motion is not measured) and the bins still answer.
Evidence `~/LuminaEvidence/skimlab/ask/20261202/` (a screenshot per phrase, typed and applied; `ask-sheet.jpg`).
Reading: `design/handoff/lumina-cull/lumina-ask-skim.test.mjs` (117), `Tests/web/skim-ask.test.mjs` (16); the loose reading: `lumina-ask-skim-loose.test.mjs`.

Not measured: the running Lumina Skim app (the harness is the web preview with the Debug host's flag), WebKit
(`skim-engine.py webkitgtk` needs `gi`), and the four phrases over the 56 T7 clips themselves (their words are the
measures P7.1–P7.3 already report per clip; `cut everything under 2 seconds` names none of them: the shortest is 2.0 s).
