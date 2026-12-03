# Storage moments (wireframe)

Open `tactile-storage-wf.html` in Safari or Chrome. Not the page, not shipped: a wireframe for the owner to feel and rule on.
Fake data only (grey tiles, numbers). Panes: `1` Card · `2` Video · `3` Rejects.

Storage shows up only where it hurts. One verb per moment, by direct manipulation; the count moves while you move,
release commits, `⌘Z` / `⇧⌘Z`, `Esc` cancels mid-gesture, Shift = the reverse. No confirm dialogs. Rare things go
through the ask line (`/`).

| Moment | Verb | Gesture | State as material |
|---|---|---|---|
| Card | eject | drag the slab off any edge (`E` stands in for `⏏`) | hatched = copied, solid grey = verified, the slab turns solid paper at 100 % ("412 · verified"); a partly filled slab rubber-bands back and says "100 not verified yet · 3 still copying" |
| Video | squeeze | pinch / `⌃`-wheel over a clip, or drag its two ends together; `−` / `⇧−` | marked ranges bright with an amber edge, the rest dim and folding like an accordion; live "−43.2 GB", "keep 3:17 · 9.2 GB  goes 15:23 · 43.2 GB"; snaps to the cuts, release keeps the marks only |
| Rejects | to Trash | swipe the dim layer down (drag or two fingers); `⇧`-swipe / `⌘Z` back; tap = peek, pull a photo up = keep it | one dim layer "146 · 6.2 GB" sinks under the edge, leaves a sliver "in Trash · recoverable" |

Haptic ticks (native `NSHapticFeedbackManager`, the page can't): slab hits 100 % (`.levelChange`), squeeze snaps to
the cuts and spread snaps back to the whole clip (`.alignment`), the layer crosses the trash line either way
(`.generic`). The wireframe shows an amber ring + "tick" and logs it bottom right.

Needs the owner's ruling before any of it is built (trust rules: never change originals, never write to the card):
trimming a clip to its marks and moving rejects to the Trash both act on originals. Eject only unmounts.

Evidence (screens, GIFs, MP4s of a headless run): `~/LuminaEvidence/wireframes/tactile-storage-2026-12-03/`.
