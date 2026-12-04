# Lumina Pick grammar (v0.02)

Generated from `lumina-v4-data.js` → `GRAMMAR`, which the ? sheet shows word for word. If the two ever differ, the data file wins.

```
LUMINA PICK GRAMMAR
Rule: a photo is kept or not. ⏎ keeps, R un-keeps, both move on. ⇧ does the same going back. Arrows just pass. The cursor acts on the unit under it. ⇧ works inside a stack.
Unit = a photo, or a closed stack (burst/bracket). Two states: kept or not. Nothing is deleted; Save lists what wasn't kept and offers another pass, as many as you like. Every decision is one undo step and reports in the footer.

MOVE
←→            next / previous photo · on a stack: through its frames, then on · hold repeats
⇧←→           same, and stops at the ends of a stack
↑↓            row above / below, same column · on a stack: ↓ opens, ↑ closes
⌥←→           skip a whole stack or run of singles
⌘←→           previous / next row
J L           previous / next time gap on the rail · ⇧J ⇧L previous / next lens change
⌥↑↓           previous / next group in a row not yet seen
⏎             photo: keep, next · closed stack: open · open frame: keep, next frame · after the last frame the stack closes
⏎ hold        keep and move on, repeating · a closed stack keeps its best frame · Space opens the large view
⌥↓            next row not yet seen
⌘↓ ⌘↑         an ask's marked photos: next / previous
esc           back out one level: a sheet, the large view, a stack, a mode · never decides

DECIDE (the unit under the cursor)
K             same as ⏎
R             not kept, next · closed stack: un-keeps every frame
⌫             same as R (a selection, the tray's picks: all of them) · not kept, never a delete · while typing words it edits them
⇧⏎ / ⇧R       back one, and keep it / un-keep it
K R           in an open stack or large view: the frame shown
⌘A            keep every photo in this row · 600 ms preview · esc cancels · one undo
⇧K            stack (open or closed): keep every frame
Q / ⌘Z        undo · ⇧Q / ⇧⌘Z redo · the key bar shows how many steps each way
⌥⌘⌫          start over · press twice · clears every keep for this shoot · one undo step
1–5           stars on the photo or the selection · a star keeps an undecided photo · the same digit again takes them off (the keep stays) · one undo
Y / ⇧Y        colour label: red → yellow → green → blue → purple → none, ⇧Y back · keeps and removes nothing · one undo
U G           not used · the footer names the right key

SEEN · PASSES
a row is marked seen when the cursor leaves it
⇧U            rows not yet seen only
⇧P            start the next pass: only what you kept · ⏎ keeps, R drops · rows reset to not seen · ⌘Z undoes it
              later ⇧P just shows this pass's photos or all photos · Save lists every pass: All → Pass 1 → Pass 2 …
⇧P again      all photos, picks tray hidden · ⇧P once more shows the tray · esc: all photos with the tray
picks tray  along the bottom · every pick in time order · click one to jump

VIEW
Space         hold: large view while held · tap: toggle · a stack opens at its first frame · ←→ within the stack, else the row
Z hold        100% · in a stack the same region on every frame · drag moves it
E             edit this photo where it is (the large view too): the sliders open over the grid, the filmstrip is its row · ← → the keepers · a keeper with no look of its own is offered the last one: ⏎ takes it and moves on, → passes · E or esc brings the grid back, the look on the tile
time axis     large view and open stacks · capture time per frame · gold: most detail · ≈: estimated
− +           tile size: columns that fill the row · = at one per row opens the photo · smaller than the usual size, rows merge toward the whole day as the tiles shrink (20 min · 1 h · 3 h gaps), = brings them back by scene · 0 resets both
              large view: zoom in / out · − at Fit goes back to the grid
⌥− ⌥=         time breaks: coarser / finer rows (3 h · 1 h · 20 min · by scene · 5 min · 2 min · 1 min · 30 s · 10 s) · ⌥0 back to following the zoom
              the − / + chip under the time axis does the same · stacks never split · B / ⇧B still win
B / ⇧B        split / merge here (row or stack)
I W N         the camera's AF point / the subject the Mac found / the scores (focus, eyes) on every tile · each key turns its own on and off
H             hide key bar · ?  all keys
Tab           move between buttons · ⏎ or Space presses the focused one · esc returns to the grid

CLICK
click                         focus · the Keep button on the focused photo keeps / un-keeps
click row header              focus the row
double-click photo or stack   large view · double-click again closes
double-click stack badge      open the stack
double-click row header       focus the row · ⌘A keeps every photo in it

DRAG
hold P or R + drag    paint keep across tiles · esc cancels · one step
row header ↑↓         move the boundary a group at a time · onto the previous header merges
stack edge → / ←      open / close the stack

DROP
tiles → row header    move those photos to that row · onto a stack merges · between rows splits
tiles → outside       drags the RAW files (copies) to Finder, Lightroom, Capture One, Mail

TRACKPAD
two-finger ↕          scroll
two-finger ↔          in an open stack or large view: scrub frames
pinch                 tile size, centred on the cursor
⌥ pinch, or pinch over the time axis   time breaks: out finer, in coarser
force click / 3-tap   large view while held
⌥ + two-finger ↔      previous / next group
(no decisions by gesture · rotate and pinch in large view ignored)

SETTINGS
⌘,            pick rating (1–5★, default 3) · arrows enter stacks

STEPS
⌘1 Open · ⌘2 Pick · ⌘3 Edit · ⌘4 Save · ⌘O open a folder or card · ⌘R Show in Finder (Pick: the photo · Save: the folder)
Open: ↑↓ choose · ⏎ open · esc back to the shoot
Edit: E or esc with nothing open goes back to the grid, on the photo you were editing · leaving a step keeps where you were
Save: ⌘⏎ save · one sidecar per photo that made a pass: rating = the photo's own stars (1–5, or the sidecar's), else last pass made, keyword “Lumina pass N” (one pass: the Settings rating) · xmp:Label = its colour label · read by Lightroom Classic and Capture One
Guards: with undecided photos left, ⌘⏎ asks once · opening another card with unsaved picks asks once · esc stays
```
