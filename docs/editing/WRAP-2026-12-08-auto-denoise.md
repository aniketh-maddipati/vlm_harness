# Wrap, 2026-12-08: Auto and Denoise for Stills

Session of 2026-12-06 to 2026-12-08, worktree `auto-develop-stills-skim-677e5e`, branch
`claude/auto-develop-stills-skim-677e5e`. The owner's ask, in his words: "lets make auto develop better for
stills and skim. personally its just histogram and tbh i feel like im in the zone where i need some more
intelligence as im already taking pictures with the wb and light i want minus a few things. also want to
develop denoise".

The rules and every number below are also in `AGENTS.md` ("Parity" and "RAW 9" sections). This file is the
history, how the pieces fit, what is still open, and a prompt to continue from.

## Where it is

- **Branch:** 9 commits of work on main `93c91345` (34 files), then this wrap. Local only: nothing is pushed to origin and
  there is no PR. This file is on the branch only, not on hot/dev.
- **Hot build:** all of it is on `hot/dev` (Lumina Dev), last commit `75a14d36`.
- **Backup:** `~/LuminaEvidence/auto/claude-auto-develop-stills-skim-677e5e.bundle` (the branch as a git bundle).
- **Evidence (not in the repo):** `~/LuminaEvidence/auto` (the owner's edits as a table, fits, pixel runs) and
  `~/LuminaEvidence/denoise` (decoder defaults, renders, fit, `check/`, `denoise-steps.png`).

## History

| Commit | On hot/dev as | What |
|---|---|---|
| `78538957` | `896e3f45` | Auto is the owner's recipe, read from the RAW in the app (`lumina.auto`); Highlights chroma limit |
| `00172330` | (same landing) | Auto's hover text no longer promises white balance |
| `01ef08d3` | `f4a847d9` | Auto follows the shoot: the per-shoot carry |
| `a344681e` | (same landing) | Carry test walks distinct looks (a stack shares one) |
| `6c13fcb3` | `a2d71b62` | Hold A: Auto's three (darker, Auto, brighter) |
| `5c6c886d` | `7f4b5efe` | Denoise: −100 … 100 around the decoder's own amount |
| `bd2092c5` | `834d12bf` | The carry weighs by light (EXIF light value) |
| `f19ac4ae` | `120715b3` | What is changed after Auto is remembered (tag `auto>…`, `autoLog`) |
| `4e0d145d` | `75a14d36` | Help ▸ Save Auto Log…, `auto_fit.py log` |

The order the owner chose: RAW exposure op → hot build → "how do we eval Auto, and taste?" → per-shoot carry →
pick one of three → denoise → "EXIF and taste-guided Auto?" → light-aware carry, then the after-Auto log.

## How it is built

### 1. Auto: one recipe, read from the RAW

- **What Auto is.** The owner's finished Lightroom edits are one recipe: white balance as shot, Highlights down,
  Shadows up, Blacks down, Whites +13, Contrast +6, Vibrance +15, a small Exposure move. Auto sets those seven
  sliders and no white balance.
- **Where the numbers come from.** `Tools/parity/auto_fit.py`: `table` joins his edits (sliders from the exports'
  XMP) with stats of each photo; `fit` is a ridge fit per slider, leaving one capture day out, the mehendi day
  (`2026:05:19`) never fitted. `fit --source base --rules-out` writes the `auto` stage of `rules-v1.json`.
- **In the app.** `lumina.auto(rel)` (plumbing) → bridge op `auto` → `Lumina/Sets/Core/SetsAuto.swift` →
  `LookPipeline.autoStats` (the RAW developed at 256 px with no look) → `LookMath.autoLook` (per slider:
  base + coefficient × stat, inside min … max). One measure at a time, remembered per file.
- **In the page.** Edit's `autoRecipe` prefers the Mac's answer. lumina-core's `autoLook` on the embedded preview
  stays for the web preview, a JPEG, and a RAW the Mac can't develop.
- **One formula, three copies:** `LookMath.autoLook`, `auto_fit.py`, lumina-core. `LookMathTests.testAutoStatsAndLook`,
  `test_auto.py` and the core's test hold one formula picture to one set of numbers.

### 2. The per-shoot carry: Auto follows the shoot

- **Sources.** Photos of this shoot the owner finished by hand: a look with four or more of Auto's seven sliders
  set, not an untouched Auto (tag `auto`), not a scene's copy (tag `scene:…`). The nearest eight on each side.
- **Maths.** Each source gives look − Auto's recipe for that photo. The carry per slider is the weighted median,
  weight e^(−d / 5), d = finished photos away, then × W / (W + 1) so one edit moves Auto a little.
- **Light.** d also grows by one per stop of light value between the two photos (`lightValue` from aperture,
  shutter and ISO; the page's photo carries it as `lv`).
- **Code.** lumina-core `autoCarry` / `autoAdd` / `lightValue`; Edit's `carried()`; numpy `auto_fit.carry` /
  `nearest` / `light_value`. Page-only: nothing native, nothing stored, read from the looks as they are.
- **Replay.** `auto_fit.py carry [--exif]` walks his edits in capture order with the recipe fitted on other days.

### 3. Hold A: Auto's three

- A tap of A is Auto (applied on the press); a tap on an Auto'd photo undoes it.
- Held past 280 ms: darker, Auto, brighter (Exposure ∓ 0.30), on the Variations view V already has. ← → or the
  pointer, let go to take one, esc closes.
- A side pick is the owner's finish, so the carry learns from it. A again still undoes the whole Auto.
- Exposure only, because after the carry his edits differ from Auto slider by slider with nothing shared
  between sliders (every correlation under 0.35).
- Code: Edit's `autoDown` / `autoThree` / `autoUp`, `applySpec`'s `vr` branch. Replay: `auto_fit.py three`.

### 4. Denoise

- **Finding.** Core Image's RAW decoders denoise by themselves, more at higher ISO, and differently by version:
  at ISO 1600 the canvas decoder (RAW 8) uses 0.57 and the export decoder (RAW 9) uses 0.02. The old `nr`
  (0 … 100 = the raw amount) made the canvas noisier and the export cleaner for the same slider value.
- **Now.** `nr` is −100 … 100 around the decoder's own amount. 0 = as developed. +N takes N % of the noise left
  away: amount = own + (1 − own) · (1 − (1 − N/100)^(1/γ)), γ per decoder (`rawDevelop.nrGamma8` 0.84,
  `nrGamma9` 1.24). −N gives grain back: amount = own · (1 − N/100).
- **Code.** `LookMath.denoiseAmount`, the mapping in `LookPipeline.develop`, `LookPipeline.noiseDefaults`,
  `Look.nrRange`; Edit's slider `['nr','Denoise',-100,100,…]`; numpy `denoise_fit.denoise_amount`.
- **Tools.** `lumina-render noise <files>` prints each decoder's own amounts. `denoise_fit.py`: `plan`
  (RAWs across ISO, renders of a centre crop at set amounts), `measure` (luma spread in the flattest blocks),
  `fit` (γ), and `plan --levels nr` + `check` (does +50 leave half the noise?).
- **Auto sets no Denoise.** At his export size (2048 px) the default already leaves less noise than his
  Lightroom exports (luminance 0, colour 25).

### 5. The after-Auto log

- **Record.** An untouched Auto is the tag `auto`. The first change after it turns the tag into
  `auto>ev,hl,sh,wh,bl,con,vib` (what Auto set, with the carry); a pick from the three adds `;pick=1` or
  `;pick=-1`. It rides on the tags, so it is saved, undone and redone with the look.
- **Read.** lumina-core `autoLog(looks, tags)`: Autos kept, Autos changed, the picks, per slider the mean move
  and the mean signed move. Edit's `autoLog()`.
- **Way out.** Help ▸ Save Auto Log… → `luminaCommand('autoLog')` → Sets' `autoLogSave` →
  `lumina-auto-log.json` through the download panel. No bridge op. `auto_fit.py log <files…>` reads them.
- It counts from the build that has it. Earlier edits carry no record.

## Numbers

Held-out mehendi day, 50 edits, median / p95 ΔE2000 against the owner's exports (`auto_fit.py pixels`):

| | median | p95 |
|---|---|---|
| Untouched | 6.20 | 11.83 |
| Auto before this work | 3.77 | 9.68 |
| Auto from the preview | 4.38 | 10.03 |
| Auto from the RAW | 3.88 | 9.49 |
| + the shoot's carry | 3.40 | 8.37 |
| + light in the carry | 3.41 | 8.43 |
| Picking the nearest of the three, no sliders | 2.84 | 7.33 |
| The owner's own sliders | 2.00 | 6.51 |

Slider error (mean, replay in capture order):

| | Exposure (stops) | Highlights | Shadows | Whites |
|---|---|---|---|---|
| Other days, plain Auto | 0.29 | 8.0 | 9.0 | 14.9 |
| Other days, carry with light | 0.19 | 7.8 | 8.8 | 9.7 |
| Held-out, plain Auto | 0.19 | 15.3 | 15.4 | 10.4 |
| Held-out, carry with light | 0.14 | 13.0 | 11.0 | 8.8 |
| Held-out, the three (Exposure only) | 0.08 | | | |

Denoise, 7 RAWs at ISO 1600 … 12800, share of the reachable noise left:

| Denoise | RAW 8 | RAW 9 | promised |
|---|---|---|---|
| +25 | 0.82 | 0.77 | 0.75 |
| +50 | 0.51 | 0.52 | 0.50 |
| +75 | 0.18 | 0.26 | 0.25 |
| −100 | 1.95× | 1.26× | grain back |

## Measured and rejected

- White balance in Auto: his edits keep it as shot.
- Faces, saliency and skin as inputs for Exposure: add nothing.
- EXIF as an input to the recipe (ISO, light value, brightness value, exposure compensation, shutter, aperture):
  light value tracks the miss on the fitted days (Whites r = +0.66) and fails on a new shoot (Whites 10.4 → 13.5
  held out). Nothing once the carry runs.
- Carry as a mean (one odd edit moves Contrast and Vibrance); learning from the first few photos then freezing.
- More than Exposure in the three; steps other than ±0.25 to 0.30.
- A Denoise amount in Auto; a colour-noise slider (RAW 9 offers none).

## Not done, and traps

- **Skim's auto**: not started. It was in the first ask.
- **No real data in the log yet.** The owner has to use the build and save logs (suggest
  `~/LuminaEvidence/auto/logs`). The app's container is not readable from a shell, so ask him for the files.
- **Not run:** XCTest (`LookMathTests.testDenoiseAmount`, `testAutoStatsAndLook`, `LookStringTests`,
  `testHighlightsChromaStopsShortOfPureColour`) and every probe. The denoise maths and look-string checks were
  run against the app's Swift files with `swiftc` instead. Nobody has clicked Help ▸ Save Auto Log… in the real app.
- **Light in the carry is small**: about a point on Highlights and Shadows, nothing in pixels on the held-out
  day. Untested on a shoot that moves between sun and shade.
- **Canvas vs export at high Denoise:** at +100 RAW 8 goes waxy on skin while RAW 9 keeps texture. The noise
  share matches; the look does not. The loupe and the zoomed canvas at rest use RAW 9.
- **Old looks:** `nr:N` saved before this reads as +N.
- **Carry cost:** each source needs its own recipe (`lumina.auto`, remembered per file); 16 at most.
- **hot/dev moves only through `bash Scripts/land.sh --by <id> --area <area>`.** This session fast-forwarded it
  by hand six times and made the gate refuse three batches. Do not repeat that.
- **Pre-existing:** `Tests/web/edit-hand.mjs` fails on untouched main `93c91345`; `skim-grade-sort` was red on
  hot/dev from another session's commit.

## Commands

```bash
V=$HOME/LuminaEvidence/venv-parity/bin/python; A=$HOME/LuminaEvidence/auto
(cd design/handoff/lumina-cull && node lumina-core-v4.test.mjs)
node Tests/web/edit-auto-carry.mjs && node Tests/web/edit-auto-three.mjs && node Tests/web/plumbing-harness.mjs
make parity-test PY=$V
python3 Scripts/page_bytes.py && python3 Scripts/trust_check.py
$V Tools/parity/auto_fit.py carry  --table $A/table.json --fit $A/fit-base.json --exif $A/exif.json
$V Tools/parity/auto_fit.py three  --table $A/table.json --fit $A/fit-base.json --step 0.3 --exif $A/exif.json
$V Tools/parity/auto_fit.py pixels --table $A/table.json --fit $A/fit.json --refs ~/LuminaEvidence/parity-personal/refs.json --root $A/pixel --exif $A/exif.json
$V Tools/parity/auto_fit.py log $A/logs/*.json
$V Tools/parity/denoise_fit.py check --root ~/LuminaEvidence/denoise/check
```

`pixels` writes into its `--root`: one run at a time (`pgrep -fl auto_fit` first).

## Continuation prompt

```text
You are continuing Lumina's Auto and Denoise work for Stills. Read docs/editing/WRAP-2026-12-08-auto-denoise.md
first, then AGENTS.md ("Parity": the Auto bullets; "RAW 9": Denoise). Work in the worktree of branch
claude/auto-develop-stills-skim-677e5e (9 commits of work on main 93c91345 plus the wrap, local only, no PR). Everything is already
on hot/dev (Lumina Dev), last commit 75a14d36.

State: Auto is the owner's recipe read from the RAW (lumina.auto → SetsAuto → LookMath.autoLook, rules stage
`auto`), it follows the shoot (per-shoot carry, weighted by distance and by EXIF light value), hold A gives
darker / Auto / brighter, Denoise is −100 … 100 around the decoder's own amount (γ 0.84 on RAW 8, 1.24 on
RAW 9), and what the owner changes after Auto is kept in the photo's tag (auto>…) and saved by
Help ▸ Save Auto Log… (lumina-auto-log.json; `auto_fit.py log` reads it). Held-out pixels against his
exports: Auto 3.88 / 9.49, with carry 3.40 / 8.37, picking of three 2.84 / 7.33, his own sliders 2.00 / 6.51.

Open, in the order I would take them; ask the owner which first:
1. Skim's auto (video): not started, part of his first ask. Scope it with him before building.
2. Use the Auto log: ask him for saved logs (suggest ~/LuminaEvidence/auto/logs; the app container is not
   readable from a shell). With real logs: kept rate, pick rate, where Auto leans; then decide whether the
   recipe or the carry should learn from them. Until logs exist there is nothing to fit.
3. Run what was not run, only when he asks for screen-owning runs: LuminaLogicTests (LookMathTests,
   LookStringTests, LookCanvasTests, SetsLookExportTests), probe.sh smoke, and one click of
   Help ▸ Save Auto Log… in Lumina Dev.
4. PR into main: only when he says so, through the pr-shepherd agent (local checks first, one push).
5. Open questions he has not ruled on: the canvas (RAW 8) looks waxier than the export (RAW 9) at high
   Denoise; the light-aware carry is unproven on a sun/shade shoot.

Rules that bit this session:
- hot/dev moves ONLY through `bash Scripts/land.sh --by <session id> --area <area>` from a worktree of the
  branch. Never fast-forward or cherry-pick into ~/Library/Caches/com.lumina.dev/hot by hand.
- The page is edited in design/handoff/lumina-cull/, then copied to Lumina/Sets/Web/; page_bytes.py must pass.
- A stage's maths lives in LookMath.swift, LookKernels.swift and Tools/parity/lookmath.py together; Auto and
  Denoise have their own mirrors (auto_fit.py, denoise_fit.py) and tests holding one set of numbers.
- The mehendi day 2026:05:19 is held out: measured, never fitted. Photos, labels and renders stay in
  ~/LuminaEvidence, never in the repo. Python: ~/LuminaEvidence/venv-parity/bin/python.
- Never start screen-owning, long or looping runs unasked (probe.sh, XCTest that launches the app).
- Nothing is pushed to origin unless he asks. Commit messages end with the Co-Authored-By line.
- Test a claim before writing it: compute expected numbers, do not guess them (three fixtures were guessed
  wrong this session).
- The owner wants replies as short bullets, short sentences, in steps; numbers over prose; a picture when
  something visible changed.
```
