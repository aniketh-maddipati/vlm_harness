# Skim: the usable range of a clip, to Final Cut (roadmap P7.3, 2026-12-02)

GROUPING.md 5 in the page (`Lumina Skim v3.dc.html`: `USE`, `useRuns`, `useSamples`, `usable`, `usableCut`, `usableSay`;
`Tests/web/skim-usable.test.mjs`). The part of a clip worth cutting in, `[in, out]` in seconds, said on the Viewer's
`usable` line (tooltip `USE_TIP`), as the tile chip `use 2.5–9.5 s`, as a faint band under the Viewer's bar, and written
into the Final Cut file: on the sorted timeline the clip's `start` is the stretch's first frame and its `duration` the
stretch's frames (whole frames of the clip's own rate); the event's clip stays the whole clip, so the rest is one click
away in Final Cut. A part the user marked (I / O) wins over it, a cut clip is not trimmed, and the Export screen's
"Usable ranges" switch (`ex.usable`, on by default, beside Sorted timeline) writes every clip whole when off. Nothing
is marked by it.

## The rule

From the Mac's seconds (`SkimShake`, SKIM-SHAKE.md: shake, pan, sharpness and brightness per second) when the clip
has them, else from the 8 frames (sharpness per frame, the bump; a frame speaks for its slot up to the next frame
measured). A second is usable when its shake is under 1.5 % of the frame a frame (the clip line is 1.0, a median; one
second is skipped only when it is clearly worse), its pan under 60 % of the frame a second (the ask line's "pans": a
second that moves that fast is blurred on a 4K frame, well short of the 150 % whip line), its sharpness at least half
the clip's own sharpest second (an absolute line read a wide view at the proxy size as soft all through: 273 of 700
a7 III seconds under 0.35), and its brightness at least 0.08. The range is the longest run of usable seconds, pulled
in by half a second at an edge where the next second failed (a whip that starts mid-second leaves that second's mean
under the line), the first 7 s of it when the run is longer; under 1 s is no range.

## On the 56 T7 clips (`~/LuminaEvidence/skimlab/usable/20261202/`: `usable.tsv`, `usable-1..4.jpg`, `shots/`)

| | clips | which |
|---|---|---|
| the whole clip | 6 | C0001, C0003, C0015, C0035, C0039, C0048 (3.5 to 6 s each) |
| the first 7 s of a longer stretch | 28 | the six a7S III tripod clips among them (26 to 78 s, 0 shake) |
| trimmed | 8 | C0005 2.5–9.5 (a car passes, blurred, then the road), C0012 0–3.5, C0014 2.5–4.5, C0020 0–1.5, C0029 2.5–4.5, C0030 0–5.5, C0037 0–4.5, C0043 0–6.5 |
| no usable stretch | 14 | the five whips (C0002, C0006, C0008, C0010, C0011), the seven shaky clips (C0007, C0009, C0018, C0019, C0024, C0034, C0047), C0004 and C0027 (under 1 s left) |

By eye on the sheets (half a second before `in`, at `in`, at `out`, half a second after): the heads skipped are a
passing car (C0005), a whip (C0014, C0029) or a tilt; the tails skipped start a pan (C0012, C0020, C0030, C0037). Two
misses: C0043's `out` (6.5 s) lands in the first blur of a pan whose second's mean stayed under 60 %, and C0037's head
is a soft road at dawn the relative soft line lets through. The earlier absolute rule (pan 150, soft 0.35, pad 0.25)
left 23 of 56 with nothing usable, most of them steady wide views; the pad of 0.25 s left C0027's `out` inside a whip.

The web preview (`shots/`, headless Chrome with the Mac's measures stubbed into `lumina.video.shake`): the Viewer line
reads "2.5 to 9.5 s · the first 2.5 s skipped · the longest of 2 stretches · the first 7 s of a 8 s stretch · Final
Cut's timeline clip is cut to it, the whole clip stays in the event", the tile chip "use 2.5–9.5 s", the band's tooltip
"usable 00:02.5 to 00:09.5 of 10 s"; with C0003 and C0005 kept, the file preview's timeline holds `C0005` at
`start="59059/24000s" duration="168168/24000s"` (frame 59 = 2.46 s, 168 frames = 7.0 s) and its event clip at
`240240/24000s` (the whole 10 s). The Export screen's switches (Ratings, Sorted timeline, Usable ranges) are not drawn
in the browser preview, so the new switch is checked in the tests only.

## Not done

Final Cut itself has not opened the file (needs the owner); the DTD check and `checkX` pass in the tests. The
10 s copies of the clips were used for the page's frames, the originals for the seconds and the sheets. The a7S III
clips' ranges are from their seconds, all 0 shake, so "first 7 s".
