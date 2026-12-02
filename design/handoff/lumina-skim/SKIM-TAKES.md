# Skim: takes, the best take and the accidental bin, measured (roadmap P7.2, 2026-12-02)

GROUPING.md 2 and 4 in the page (`Lumina Skim v3.dc.html`: `TAKE`, `ACC`, `takeLike`, `takeMove`, `accidental`, `takeBest`,
`takes`, `takeBy`; `Tests/web/skim-takes.test.mjs`). Nothing is marked by itself: a chip and a Viewer line say what the
page thinks, the footer counts the accidental ones, and one key does the lot as one undo step. ⌥C cuts every clip in the
accidental bin; ⌥K keeps the best take of every group and leaves the other takes as they were. The numbers below are the
page run off-screen (headless Chrome, the web preview) over the 56 T7 clips, as 10 s copies with their dates and
`.XML` sidecars (`~/LuminaEvidence/skimlab/takes/20261202/`: `takes.jpg`, `bin-dark.jpg`, `rest.jpg`, `candidates.jpg`,
`neighbours.tsv`, `keys/`).

## A take

Two clips in a row are takes of one shot when they are within 120 s of each other, at the same rate and size, their
first frames' mean colour is within 0.11 (RGB distance over √3), their exposure within a stop when both are measured,
and their *view distance* is at most 0.10. The view distance is `serMove` (the mean-removed difference of two 16 × 9
brightness grids, the one the series already keeps per frame) between the two first frames, or the median over the
same frame slots when that is smaller (a retake that pans the same way), whichever is less. Not the closest pair of
frames across the two clips: on the T7 clips that grouped C0021 with C0022 (a lake under the Tetons and a sand flat;
the pan in C0021 passes a framing C0022 holds). A run of such clips is a group; the best take is the sharpest (0.1
ahead), else the steadiest (the Mac's shake, a clip with no number counted as 0.5 and a flagged one as 9), else the
best exposed, else the first, and its reason is on the Viewer line.

## The accidental bin

Under 2 s; dark (the first frames' exposure −3 stops or lower, or half the pixels crushed); blurred (no frame of the
8 reaches sharpness 0.15, from three frames on); a clip not measured yet is not judged, except by its length.

## On the T7 clips (50 ILCE-7M3 + 6 ILCE-7SM3)

| | clips | which |
|---|---|---|
| take groups | 2 (4 clips) | C0003 + C0004 (an elk among the aspens, 10 s apart; best C0003, as good as the next), C0019 + C0020 (the Teton range from the road, 24 s apart; best C0019, sharpest) |
| under 2 s | 0 | the shortest a7 III clip is 5.5 s (7 are under 5 s) |
| dark | 1 | C0047 (exposure −5 stops, 12.5 % crushed: trees against a dusk sky, shot at a run) |
| blurred | 0 | the lowest "sharpest frame" is C0048 at 0.26, a whip; the next 0.52 |
| the rest | 51 | `rest.jpg` |

By eye on `takes.jpg` both groups are the same view twice. The near misses (`candidates.jpg`, `neighbours.tsv`):
C0039 + C0040 (a peak over the pines, 4 s apart) is a take by eye and is missed (first frames 0.125, same slots 0.12);
C0002 + C0003 (a whip, then the elk) and C0043 + C0044 (dark trees, then a ridge at dusk) are close on their nearest
frames (0.04) and rightly apart on the first frames (0.18, 0.21). The closest-pair rule found 3 groups with one wrong;
the first-frame rule finds 2 with none wrong and one missed. Lowering the view line to 0.13 would take C0039 + C0040
and C0021 + C0022 (0.128) together, so it stays at 0.10.

The junk check (`keys/`): a folder of three real clips and five made from one of them (1.3 s; black with noise; blurred;
dark and blurred like a pocket; dim) puts the five in the bin (under 2 s, dark, blurred, dark, dark), the three real
ones out, ⌥C cuts the five with "cut 5 clips that looked accidental · ⌘Z puts them back", ⌘Z puts them back in one step,
and ⌥K says "no takes: no two clips in a row show the same view" (`keys-before.jpg`, `keys-after-cut.jpg`,
`keys-viewer-facts.png`).

## Not measured

The 401-clip a7 III card and the friend's clips GROUPING.md names are not on this Mac. The dark line (−3 stops) and
the blur line (0.15) were set on the junk clips and the T7 set alone: one real clip in the bin, no real one blurred.
The roadmap's 57 T7 clips are 56: SKIM-SHAKE.md's heading said 57 over a table of 56 rows (50 + 6), fixed with this. Durations are from the originals (`ffprobe`); everything else from the
10 s copies, whose first frames are the originals'.
