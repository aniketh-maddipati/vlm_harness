# Skim polish: audit and direction (2026-12-04)

Audit of hot/dev 6714c27f, Skim web preview in headless Chrome, 1440 × 900, the 4 fixture clips
(`Tests/web/fixtures/skim-clips`), with the ask line and the Photos / Video switch on as the Debug app sets them.
Shots: `~/LuminaEvidence/skim-polish/before/` (15 screens) and `…/after/` (mocks). Photos (Sets v12) is the reference.

## 1. Controls per screen

**Top bar (every step)** · Lumina · Photos | Video · Import Sort Reel Export · shoot name + line · + Add clips ·
ask pill (`/ say which clips … ⌘K`) · Rec.709 switch.

**Import** · Drop (one big target) · AirDrop · Included row (folder cards) · Sort now ⏎. Amber 10-bit warning (browser only).

**Sort** · status bar (`4 clips ready · filling in detail 2 of 4`) · time rail (date, time, n clips, length per run;
a rod per run) · clip tiles · dock: `Keep 0` + Empty well · Export… ⌘E (96 × 95).

**Viewer** · picture · scrub band with ticks · ▶ (26 × 15) · name + timecode + in / length / out as text ·
strip of clips + `1 of 4` · rail: name, ×, tab row (`Color` alone; `Outline` only with native Follow) ·
This clip | All Sony clips | Film · Light Color Shadows Mids Highs · pad (Brighter / Darker / Less / More contrast) ·
`Exposure 0.00 · Contrast 0` · ▸ More · Copy look · as shot · `selected · K`.

**Ask line** · `/` opens a card over the picture: typed words, step chips (`kept ×`), the reading, `⏎ apply · esc clear`.

**Reel** · picture · ▶ · time / shot n of m / clip · No music · Music… · + Variant · `V makes a variant of this cut…` ·
lanes (one per cut). Empty: `No ranges yet. In the Viewer, I and O pick a range…` + `Back to Skim`.

**Export** · serif title · 1 Ready (count, `esc Back to Skim`, primary `⌘⏎ …`, check result) · 2 What Final Cut gets
(file card, ▸ Preview the file, Save to, Selected | + Maybes | Everything, Clear working memory switch) ·
3 Files (Open another folder…, SIZE sort, folder tree, Selected / Maybe / Cut buckets, Clear, Read an .fcpxml…,
▸ OPTIONS, ▸ SUMMARY, ▸ Details). 29 controls.

## 2. Duplicates, unused, hidden

| What | Why it's a problem | Do |
|---|---|---|
| One mark, three words: dock `Keep`, Viewer `selected · K`, Export `Selected` | ruling 1a8db4d4 says *selected*; the dock missed it | `Selected` everywhere, K on it |
| Maybe and Cut hidden (`html:not([data-full])` rules) but M and C still mark | a key with no visible control | show Selected · Maybe · Cut as one small toggle row in the dock and the rail, keycaps K M C |
| Light … Highs keys 1–5 only in a tooltip | hidden | digit under each word |
| I / O only in text after the fact | hidden until used | I and O keycaps beside the scrub |
| Ask pill shows `/` and `⌘K` | two keys for one thing | `/` only |
| `Export… ⌘E` in the dock and the Export step | same place twice; the dock button is 96 × 95 | keep the step; dock button → quiet `Export ⌘4` |
| `Back to Skim` (Reel empty, Export) | the step is called Sort | `Back to Sort` |
| Rail tab row with one tab (`Color`) | a tab bar with nothing to switch | no tab row; Outline is a toggle with its S keycap when Follow exists |
| Reel empty shows ▶, Music…, the V hint | controls that do nothing | hide until there is a range |
| `V makes a variant…` sentence + `+ Variant` button | said twice | `+ Variant  V` |
| Export: `Open another folder…`, Selected / Maybe / Cut buckets, Clear | Import and Sort already do these | fold Files away by default |
| Export: ▸ OPTIONS, ▸ SUMMARY, ▸ Details | three folds for one file | one `▸ Details` |
| Status bar under the top bar (Sort) | a 56 px bar for one line | the line moves into the dock |

Bugs seen: Export primary reads `Nothing selected yet` while the card says `1 clip to export`, then `The file did not
pass its check: holds 1 clip but the button says 0`; `. 4 clips are still undecided` (stray dot); the yellow focus ring
shows after a mouse click on a step (`style-focus` is `:focus`, not `:focus-visible`); ▶ in the Viewer is 26 × 15.

## 3. Spacing, type, colour

Measured on every visible control (15 screens):

- **Type:** 14 sizes in the CSS (10 11 12 13 14 15 16 18 19 20 21 22 26 30), controls at 12 / 13 / 14 / 15 / 18 / 20.
  Export runs at 15, Viewer rail 14, top bar 12–13. Weights 400 600 700 800.
- **Radius:** 12 values (1 2 3 4 5 6 7 8 9 10 12 14).
- **Control height:** 15 24 28 32 34 36 40 46 48.
- **Surfaces:** seven near-identical greys (#232220 #262523 #2A2826 #2A2927 #2E2C29 #2F2E2B #33312E).
- **Photos vs Skim:** the switch is 72 × 24 / 13 px text in Photos, 64 × 32 / 12 px pill in Skim; steps are a segmented
  control with ⌘ hints in Photos, underlined words in Skim; Photos' primary is cream (`Next ⏎`), Skim's Export primary is amber.

## 4. Animation (every one, as shipped)

A global `*{transition:none!important}` switches off every transition not marked `!important`, so the sides pill and
steps thumb (`transform 180ms`) jump, and the 80 ms button press snaps. `fade`, `rise`, `unfurl` are used 15 times
but never defined: they do nothing.

| What | Now |
|---|---|
| folds (export summary, preview, options, plan, find list) | lmFoldIn 160 ms, overridden to a 400 ms spring |
| menu (`ws-menu`) | lmPop 450 ms spring |
| memory / storage / progress panels | 170–200 ms, overridden to 400 ms spring |
| chevrons, switch knob, pressed `[data-press]` | 180 → 400 ms spring |
| strip frame hover (lift + 1.6×) | 450 ms spring (220 ms fallback) |
| cut tile slides in | cutIn 220 ms, staggered up to 600 ms |
| session bars / dot | width 320 ms, breathe 1.2 s |
| loading | lmBar 1.1 s, lmShimmer 1.1 s, lmDot 0.9 s, breathe 1.2 / 1.4 / 1.6 s |
| step change, grid ↔ Viewer, ask card | none (instant) |

15 durations (80 … 450 ms), 6 easings (ease, ease-out, linear, two béziers, two springs). Reduced motion: the springs
and folds respect it; cutIn, the strip lift and the inline animations do not check it.

## 5. Direction

**Tokens** (CSS custom properties at the top of the Skim page; the same values offered to Photos):

- space 4 8 12 16 24 32 · type 11 (caps, keycaps) 12 (meta) 13 (body, controls) 15 (section) 21 / 30 serif (titles)
- weight 400 / 600 · radius 4 (keycap, chip) 6 (control) 10 (card, tile) · control height 28, 32 (44 on touch)
- ink #EFECE6 / #B8B3AB / #9A958D / #5B5854 · surfaces #1E1D1B / #262523 / #2A2927 · line rgba(239,236,230,.08)
  · amber #FFD27A (focus, selection) · marks #A9D18E / #FFD27A / #FF8A7A
- buttons: **primary** cream fill, dark ink, 600 (one per screen); **quiet** 8 % ink fill; **toggle** segmented, on = #5B5854;
  keycap 11 px on 10 % ink. Focus ring only on `:focus-visible`.
- motion: `--t1 120ms` (hover, press, small fades), `--t2 180ms` (panels, folds, step change), `--t3 240ms` (Viewer open /
  close); one easing `cubic-bezier(.2,.8,.2,1)`, exits at `--t1`. No springs, no stagger. Nothing animates while a
  pointer is down (scrub, pad, sliders, drags). `prefers-reduced-motion`: all of it off, loading loops become a static dot.

**Screens:** the table in §2, then: Sort's status line into the dock; the Viewer rail 13 px with the scale above; Export
as one card (what goes, where, one primary `Save for Final Cut ⌘⏎`), Files and Details folded.

**Steps / views that keep their place:** step change is a 120 ms fade of the main area only (top bar steady); Viewer
open / close 180 ms, the tile it came from stays scrolled into view and outlined; Reel keeps its playhead per cut.

**Order of slices:** tokens + focus + motion (CSS only) → top bar → Sort + dock → Viewer rail → Reel → Export → Import.
Each slice: before / after shots, `page_bytes.py`, the Skim suites through the guard, WebKit frame times.
Panels owned by others (grade panel, timeline, track widget, ask referents): tokens only, after a word to the owner.

## 6. What landed (hot/dev 359df917, Batch B, 2026-12-04)

The owner's go: "Yes, segmented steps and show Maybe/Cut". Seven slices, landed together at 70d77ef4 on top of
salvage3 and timeline. Before / after per slice: `~/LuminaEvidence/skim-polish/s1…s7/pairs`.

| Slice | What changed |
|---|---|
| 1 tokens | `:root` spacing, type, radius, height, colour and motion variables (§5); `.lm-primary` / `.lm-quiet` / `.lm-toggle` / `.lm-key`; no focus ring after a click (`:focus:not(:focus-visible)`); the sides pill and steps thumb slide again at `--t2`; folds, menus, chevrons, knobs and presses on `--t2` / `--t1` with one easing, no springs; Reduce motion stops all of it |
| 2 top bar | Steps are one segmented control like Photos', 88 px each, the key drawn after the word (`::after{content:attr(data-key)}`, so the step still reads as its word), ⌘1–4 as before; the Photos / Video switch 72 × 28 at 13 px; the ask pill keeps one key (`/`) |
| 3 dock | Maybe and Cut shown again (compact while empty); one word for the mark (Selected); Export a 32 px row `Export… ⌘E N` |
| 4 Export | One text size (13 px; 21 / 15 for titles); Back to Sort; the download is the one cream primary; no stray full stop when nothing is listed |
| 5 Viewer | The rail's foot: `Selected K · Maybe M · Cut C`, each a click (same as its key); the one-tab Color row hidden until Outline adds a second tab; ▶ a 28 px button; `I in · O out` named beside the time |
| 6 Import, Reel | Sort now one 32 px row `Sort now ⏎`; the Reel's empty card on the tokens with Back to Sort |
| 7 motion | `fade` and `rise` were named 15 times and never defined: now defined (`--t1` / `--t2`); a step change fades the main area in at `--t1`, the top bar stays still; the Viewer opens at `--t2`. Measured: no animation restarts on a mark, an arrow, a scroll or a scrub drag (only screen mounts animate) |

Checks before the ready: `page_bytes.py` 16 / 16, `design_audit.py` clean, the 43 `Tests/web/skim-*.test.mjs` and 20
Skim browser suites. Frame times, Chromium (`requestAnimationFrame` during the animations): p95 16.7 ms for five step
changes, the Export folds, the strip lift and idle; WebKit not yet measured (the probe, when the screen is free).

**Not done:**
- the Reel bar while empty (hide ▶, the cut chips and the V sentence; `V ⌘D` keycaps on `+ Variant`), agreed with
  timeline, built after its I058 lands;
- the Viewer closing has no fade (the grid underneath was never unmounted, so nothing new mounts);
- Sort's status line into the dock, and Export as one card (§5) are not started;
- the grade panel's colour targets carried 1–5 only in tooltips; grade-panel replaced the pad, so they go with it.
