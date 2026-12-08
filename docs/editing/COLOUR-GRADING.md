# Colour grading from first principles (stills, shared with Skim)

2026-10-29. Goal: rebuild colour grading so it is more accurate than Lightroom's and RapidRAW's, easier to
use, works with your hands on the photo, and can be driven by an agent. Companions:
- `RAPIDRAW-PARITY.md`: what "better" is scored on
- `LEARNED-LOOKS.md`: repeating an edit across many photos

## 1. What grading is

A grade is a **colour shift that depends on how bright the pixel is**:

out = in + Σ_regions w_r(tone) · shift_r

There are four parts:
1. a **tone coordinate** (what "shadows" means)
2. **region weights** w_r over it (how shadows, midtones and highlights overlap)
3. a **shift** per region: a hue direction, an amount, a lightness move
4. the **space** the shift is added in

Every grading tool is one choice of each.

| Tool | Tone coordinate | Regions | Shift | Space |
|---|---|---|---|---|
| Lift / Gamma / Gain (telecine, Resolve) | the channel value itself | implicit: lift ∝ (1−x), gain ∝ x, gamma on mids | per-channel RGB | display, or log |
| ASC CDL (public interchange standard) | channel value | none: out = (x·slope + offset)^power, then saturation | per channel | whatever the pipeline gives it |
| Lightroom Color Grading (2020; replaced Split Toning) | luminance | 3 wheels + global; Blending = overlap, Balance = where the regions split | hue + sat per wheel, plus a luminance slider | **not published: must be measured** |
| RapidRAW (`shader.wgsl:791`, ideas only) | Rec.709 luma in linear | smoothstep at fixed 0.10 / 0.50, widened by blending; midtones = 1 − S − H | `(hsv(h,1,1) − 0.5)·s·k_r`, hand-picked k = 0.1 / 0.6 / 0.8 / 1.0; luminance = + constant | linear RGB, additive |
| Skim today (`Lumina Skim v3`, `LK_FS`) | display luma | power partition: (1−y)^p, y^p, with Balance as a gamma on y | tint minus its own luma (luma-neutral) × 0.15; luminance = + constant × 0.2 | display RGB, additive |

## 2. What goes wrong in the simple forms

1. **Additive offsets in RGB lift blacks into a colour.** A constant added to a near-black pixel is a huge
   relative change: black turns teal and clips. RapidRAW's luminance slider is also a constant offset,
   so it is a lift, not "shadow brightness".
2. **Hue-dependent brightness.** RapidRAW's `hsv − 0.5` for pure blue changes luma by about −0.43 per
   unit and for yellow by about +0.43. The same "amount" darkens with one hue and brightens with another.
   Skim fixes this by subtracting the tint's luma.
3. **The wheel is not perceptually even.** Equal angles in HSV are not equal perceived hue steps: the
   yellows are narrow and the blue/purple span is wide. Equal distances are not equal perceived chroma.
4. **Fixed tone splits ignore the photo.** In a dark night photo the "highlights" (above linear 0.5)
   barely exist; in a snow scene everything is a highlight. The same grade looks different on every
   photo. This is exactly what breaks **repeating a grade across a shoot**.
5. **RGB clamping shifts hue at the gamut edge.** Strong grades push colours out of gamut, and a
   per-channel clamp turns saturated orange toward yellow.
6. **Skin isn't treated specially.** Teal-and-orange turns skin green or grey in the shadows. Colourists
   protect the skin line by hand.

## 3. The form to build (proposal)

- **Space: Oklab, on the display-referred image after the tone stages** (Lumina's mixer already uses
  Oklab bands).
  - The shift is an (a, b) offset: hue = its angle, amount = its length.
  - L is untouched by hue and saturation, so a colour move never changes brightness (fixes 2).
  - Oklab is close to perceptually uniform, so a wheel in Oklab a/b is even (fixes 3).
- **Chroma envelope instead of plain addition.** The offset is scaled by e(L) = (L·(1−L)·4)^γ: full
  in the mids, zero at pure black and pure white (fixes 1).
  - "Coloured blacks", the matte film look, becomes an explicit, separate **lift** control, not an
    accident.
- **Tone coordinate = Oklab L. Region centres either absolute or photo-relative.**
  - *Absolute:* centres at fixed L. This is the Lightroom-parity mode, fitted to the sweep.
  - *Relative:* centres at the photo's own L percentiles (p10 / p50 / p90, the same family as
    `ToneAnchor`). This is the **default for repeat-across-photos**: shadows mean *this* photo's shadows
    (fixes 4).
  - Measure both against Lightroom; it may already be partly relative, as its Shadows slider is.
- **Regions: a smooth partition of unity** (weights sum to 1, so equal wheels = a global shift).
  - Balance moves the split.
  - Blending sets the overlap width.
  - Use raised-cosine or logistic bumps on L, not three hard smoothsteps.
- **Luminance per region = a move on the tone curve** (the same curve machinery as `cDark/cMid/cLight`),
  not an added constant.
- **Gamut: soft-compress chroma toward the L axis in Oklab** before output, keeping hue (fixes 5).
- **Skin protection, on by default for strong grades.** Reuse vibrance's skin band (`skinHue` /
  `skinWidth`): inside the band the offset is turned toward the skin line or scaled down (fixes 6).
  One switch; the agent can turn it off.
- **Order:** after white balance, tone, vibrance/saturation and the HSL mixer; before the output
  transform and the vignette. Inside masks it is the same stage with the mask as an extra weight.

The rules that already bite still apply:
- one maths in three copies (`LookMath`, `LookKernels`, `lookmath.py`), plus Skim's GLSL, ported from
  the same formulas
- every key at rest = identity
- L stays monotonic on a grey ramp
- with no hue amount set, greys stay grey

**Parity first, then better.** Fit the absolute mode to the Lightroom sweep (wheels × 4 hues × 2 sats,
luminance, blending, balance, plus 10 combos; listed in `RAPIDRAW-PARITY.md`). Check the form the way
Contrast was checked: apply it to Lightroom's own base export and compare. Then score the "better"
properties: hue stability, no lifted blacks, consistency across the 156 photos, skin hue drift.

**Look keys.** Same names as Skim's `grade.<sh|mid|hi|all>.<h|s|l>`, `grade.blend`, `grade.bal`, so
stills and video share one vocabulary. Add `grade.rel` (absolute | relative), `grade.lift` and
`grade.skin`. Ranges as in Lightroom: h 0–359°, s 0–100, l ±100, blend 0–100 (default 50), bal ±100.

## 4. A better UX than three wheels

Wheels hide the real idea, *colour as a function of tone*, behind three tiny dots and a separate
luminance slider. Build what the idea is:

- **Tone strip.** A bar from black to white showing the *graded* colour at every tone. Grab any point
  and drag:
  - the direction picks the hue, the distance picks the amount
  - where you grab sets Balance
  - pinch or scroll widens or narrows it (Blending)
  - three regions stay as the stored keys; the strip is their picture
- **On the photo** (the physical-print feel; same drag grammar: ⇧ fine, ⌥ finer, esc, double-click
  resets):
  - Press on any spot (a shadow under a tree) and Lumina reads that pixel's tone.
  - A small wheel appears **under your finger**, drawn in Oklab around the pixel's current colour.
  - Drag toward a colour: that tone and its neighbours move. Vertical with ⌥: lightness of that tone.
  - This mirrors today's ⌥-drag on a colour for HSL, so one gesture family covers "this colour" and
    "this tone".
- **Vectorscope overlay** (hold a key): the photo's colours as a cloud, coloured by region, with the
  skin line drawn. Drag the shadow cloud itself toward teal.
- **⇧ = complementary.** Dragging highlights toward orange mirrors the shadows toward the opposite hue.
- **Match a reference.** Drop any photo or film still. Lumina reads its colour-by-tone signature (§5)
  and proposes the grade that reproduces it; strength from 0 to 150 %.
- **Skin warning.** A tick on the skin line in the scope turns amber when skin leaves it.
- Presets are just stored grades with a strength drag. Repeat across a row uses relative mode by
  default.

## 5. The agent surface

The agent never "looks at colours and sets sliders". It works on a small, measurable signature, and a
deterministic solver turns targets into keys. Same rule as the blueprint: the planner gives intent,
never sliders.

**Signature** (per photo, measured on a 256 px rest render):
- 12 bands of Oklab L; per band: pixel share, mean a, mean b, mean chroma
- skin / sky / neutral means, from `SetsMasks` plus the skin band

That is about 60 numbers. A grade's effect is the change in signature.

**Tools** (all plan → preview → apply → undo; nothing lands until applied):

| Tool | Does |
|---|---|
| `grade.measure(photos)` | signatures, plus skin / sky / neutral stats |
| `grade.describe(look)` | in words: "teal shadows (s 25), warm highlights, slight lift, skin held" |
| `grade.solve(photo, target, keep)` | keys that move the signature to the target bands; keep = skin, neutrals, brightness |
| `grade.match(ref, photos, mode)` | reference signature → per-photo solved keys (relative mode); returns each photo's residual |
| `grade.suggest(intent, photo)` | 3 candidates from the vocabulary below, solved on this photo, with previews |
| `grade.apply(keys, photos, strength)` / `grade.undo()` | lands as ordinary look keys, editable by hand |
| `grade.consistency(photos)` | spread of the graded signatures across the set: the repeat-accuracy score |

**Intent vocabulary = target shapes on the signature**, not slider recipes:
- warm / cool: global b / −b
- teal-orange: low bands toward −a −b, high bands toward +a +b, skin held
- matte: lift L in the lowest bands
- pastel film: chroma down in the high bands, warm
- bleach bypass: chroma down in all bands, contrast up

Personal vocabulary: learn the owner's own grades from the Lightroom CC catalog (their Color Grading
values per shoot) as named targets. Fitting on their edits is the owner's call (`LEARNED-LOOKS.md`).

**Why the signature serves the main goal.** Repeating a grade across 300 photos = match every photo's
signature to the reference's, in relative mode, with skin held, then report the residual per photo,
so the outliers (a frame under different light) are flagged instead of silently wrong.

## 6. Build order

| Step | Days |
|---|---|
| 1. Stage, in three copies + tests (identity at rest, L monotonic, greys grey with s = 0, no lift with lift = 0) | 2 |
| 2. Lightroom sweep (owner) → fit the absolute mode; measure the relative mode | 1 + owner time |
| 3. Page: Grade section in Edit (tone strip + wheels for Lightroom users), keys through plumbing; port to Skim's GLSL | 2 |
| 4. On-photo press-and-drag wheel, vectorscope overlay, ⇧ complementary | 2 |
| 5. Signature + `grade.solve` / `match` / `consistency` (Swift; numpy mirror for evaluation); reference match in the UI | 3 |
| 6. Agent tools wired to the planner; vocabulary; scores on PPR10K groups (research only) and the owner's shoots | 2 |

Total about 12 days. Steps 1–3 alone give a Lightroom-compatible grade; 4–6 are what make it better.

## Status

**Step 1 is built (2026-12-06): the `grade` stage, after the mixer, in the three copies.** Nothing shows
it yet: the page has no Grade section, Skim's GLSL is not ported, and the numbers are first guesses
(`locked: false`), not a fit.

- Keys (`Look.Grade`, `LookString.swift`): `grade.<sh|mid|hi|all>.<h|s|l>`, `grade.blend` (50),
  `grade.bal`, `grade.rel:1`, `grade.lift`, `grade.skin:0`. Each is written only when off its reset. A
  hue with no amount, Blending, Balance and the two switches alone do not run the stage.
- Form (`LookMath.grade`, kernel `lookGrade`, numpy `grade`), in Oklab on the working space:
  - regions: w = (1 − s₁, s₁·(1 − s₂), s₁·s₂), each s a raised-cosine step between two centres; Blending is
    the steps' width, Balance a gamma on L before them. Sums to 1 for any centres.
  - colour: the wheels' (a, b) offsets by those weights, plus the global wheel, times the envelope
    (4L(1 − L))^γ. L is not touched.
  - wheel degrees are Lightroom's and Skim's (0 red … 300 magenta), mapped to Oklab's angles for those
    six colours (`hueAt0` … `hueAt300`).
  - lightness: one monotone curve through the three centres (`CurveSpline`), a and b following L.
  - `grade.lift`: L + lift·(1 − L)^p, the only thing that raises black.
  - skin: inside vibrance's skin band the offset keeps only its part along the skin line.
  - gamut: a colour carried toward the boundary rolls off before it, hue and L kept; never past it, so
    no channel is clamped.
  - `grade.rel:1`: the centres are the photo's 10th / 50th / 90th percentile of luma
    (`ToneAnchor.tones`, measured with the rest of the anchor) pushed through the look's stages before
    the grade. Off (the default until it is measured): fixed centres, the Lightroom-parity mode.
- Tests: `LookMathTests` (identity at rest, weights sum to 1, colour keeps L at every hue, L rises on a
  grey ramp for 40 seeded grades, greys grey with no amount, black lifted only by `grade.lift`, skin,
  relative regions, a numpy fixture to 1e-6), `LookPipelineTests` (Metal ≡ `LookMath`, 0.06 × tolerance),
  `LookStringTests`, `LookCanvasTests` (the warm plan), `Tools/parity/tests`, and `lumina-render ramp` →
  `lookmath.py --check` (170 grade rows).
- Not done: grade keys inside `mask:` tokens.
- The relative centres are recomputed on every graph build (three scalar passes). Measured, optimised
  build: 4 µs for a grade alone, 24 µs behind a busy look, 136 µs on a linear base with Exposure (through
  the profile). Not worth a cache.

**Step 2, the part that needs no export (2026-12-06).** There is no Lightroom Color Grading reference
yet: `~/LuminaEvidence/parity/sweeps/exports` is empty, and none of the 1,614 references or the 717
edited photos in the catalog index uses Color Grading. So the stage's numbers are still unfitted.
What is ready and what was measured without them:

- `parity.lr_to_look` reads Lightroom's Color Grading (`LR_GRADE`) into the grade keys, with fixed
  regions and the skin protection off (Lightroom has neither).
- `Tools/parity/grade_fit.py` fits the stage on Lightroom's own base export → its graded export, every
  5th photo held out, and writes nothing unless the held-out photos agree. Run on a made-up Lightroom
  (this stage with other numbers, sweep 6's 55 presets, 8-bit exports): held out 1.72 / 5.47 → 0.15 /
  0.46, which is the 8-bit floor. Sweep 6 pins 16 of the 19 coefficients. It does **not** pin
  `blendAt0` (Blending is only at 25 and 75) nor `hueAt180` / `hueAt240` (its hues, 30 / 120 / 210 /
  300, see only their mix); the report marks them `weak`. Tried on the same made-up Lightroom: with
  four more presets (Global hue 0, 180 and 240 at amount 40, and the split at Blending 0) every wheel
  angle comes back within 0.2° and `blendAt0` at 0.241 for 0.25 (0.192 without them; still marked
  `weak`, the mark is cautious). They are not in the sweep: adding them is the owner's call, cheapest
  before sweep 6 is exported.
  - That test says the procedure works **if Lightroom's form is this one**. It says nothing about
    whether it is. A different form will show as a held-out error well above the floor.
- One grade (teal shadows, orange highlights) on Lightroom's base exports, fixed regions against the
  photo's own (`grade_fit.py --consistency`, evidence in `~/LuminaEvidence/grade`):

  | Set | Regions | Shadows' share of the picture, median (5th … 95th pct) | Spread of the cast across photos |
  |---|---|---|---|
  | Death Valley, 156 | fixed | 0.21 (0.01 … 0.60) | 1.01 |
  | | relative | 0.30 (0.17 … 0.39) | 0.61 |
  | Portraits, 36 | fixed | 0.40 (0.26 … 0.76) | 0.86 |
  | | relative | 0.32 (0.26 … 0.37) | 0.34 |

  The same grade lands 40 % (landscapes) and 60 % (portraits) more alike with relative regions. That
  is the case for `grade.rel:1` when a grade is repeated across a row; the key's own default stays
  off until the fixed mode is fitted.
- Skin-hued pixels under that grade turn by 0.9° with the protection and 4.7° without (portraits, 31
  photos), 2.6° against 12.4° on Death Valley, where "skin-hued" is sand and rock: the band is a hue
  band, not a face, so the protection also holds a grade off warm ground. Whether that is wanted on a
  landscape is an owner call. These two numbers flatter the protection: the pixels were picked with
  the stage's own skin band, where it is strongest. The measure below picks them where skin is.

**Three measures with a published yardstick (2026-12-06, `grade_fit.py --quality <refs.json>`).**
Research has no one score for a grade; it has yardsticks for parts of it. Three of them, on the same
grade (teal shadows 60, orange highlights 50) and the same base exports:

1. *Skin against the preferred skin colour.* Zeng's thesis (Leeds 2011) puts real skin at one CIELAB
   hue for every lightness, 47.35°, and the skin people prefer at a*, b* about (21, 24) under D50: hue
   49°, C*ab 32, the same within 1.3° for African, Caucasian and Oriental skin and observers, with
   hue held far tighter than chroma. Pixels within 15° of real skin's hue:

   | | mean hue | C*ab | each pixel turned |
   |---|---|---|---|
   | Portraits (34 photos), before the grade | 48.3° | 18.1 | |
   | graded, protection on | 51.2° | 17.5 | 4.5° |
   | graded, protection off | 55.4° | 15.9 | 10.3° |
   | Death Valley (75 photos: sand and rock), before | 54.9° | 13.8 | |
   | graded, protection on | 58.5° | 17.7 | 4.7° |
   | graded, protection off | 61.7° | 18.4 | 9.8° |

   Lightroom's base export already has skin on the preferred hue (48.3° against 48.8°). This grade
   moves it 2.9° toward yellow with the protection and 7.1° without: the protection halves the
   damage, it does not remove it. The stage's skin line (Oklab 31.4°, borrowed from vibrance) is
   12° from real skin (43.8°) and preferred skin (45.3°), but moving it there was tried and buys
   0.5° (4.5° → 4.0°); full strength (`skinProtect` 1) gives 3.3°. So the strength, not the line,
   is what is left, and whether 3° on skin under a strong split is acceptable is for the A/B page.
2. *The lightness a tint is seen to add.* The stage holds Oklab L, but a colourful pixel looks
   brighter than a grey of the same luminance (Helmholtz–Kohlrausch), most in blue and red, least in
   yellow. With Nayatani's 1997 estimate (the constants as colour-science has them; its doctest
   values are in the tests), a global tint of 50 at the six wheel hues changes L* by −0.5 … +0.5
   and the lightness seen by +0.3 … +0.8 on the portraits, +0.4 … +1.1 on Death Valley (most at
   wheel 180° and 240°). About one L* unit at most: no compensation is worth building for it.
3. *The asked colour against the display, through an exposure sweep.* Hue held across exposure and
   no clipping at the gamut's edge are ACES 2's stated goals for an output rendering. For the six
   tints at −2 … +2 EV, the colour the tint asks for against what is shown:

   | Portraits | hue off | pixels off by > 2° | asked chroma shown |
   |---|---|---|---|
   | the stage's roll-off | 0.00° | 0 % | 96.5 … 98.3 % |
   | the offset added and clamped | 0.20 … 0.60° | 1.7 … 7.9 % | 98.2 … 99.3 % |

   The roll-off scales toward grey, so 0.00° is what its form promises; the measure shows that
   nothing after it (the clamp at 0, the display mapper) bends it on real pixels, and what it
   costs: under 2 % of the chroma asked. On Death Valley almost no pixel reaches the gamut's edge
   either way.

What this does not say: whether the grade is the one Lightroom makes (the sweep), and whether it
looks good (CIE 156:2004 judges gamut mapping by paired comparison for a reason).

**On the Edit canvas (2026-12-06, the probe on real ARWs).** The page had no Grade control, so nothing
on screen could reach the stage at the time (step 3, below, added it). What can
be measured is the app's own canvas, driven through `lumina.edit` the way the page's sliders will
drive it: `LUMINA_EDIT_DIR=<ARWs> bash Scripts/probe.sh scenarios edit-grade` (20 s; with
`LUMINA_KERNEL_SALT=<word>` every kernel is compiled fresh). On `card-clean-200` (ILCE-7M3), dev Mac,
other test runs busy on the machine at the time:

| Drag (1 s, 120 values/s) | p50 | p95 | dropped | rest |
|---|---|---|---|---|
| shadows' amount from 0 (the stage enters the graph) | 7.5 ms | 10.6 ms | 0 | 15 ms |
| highlights' amount | 7.1 ms | 11.2 ms | 0 | 17 ms |
| midtones' lightness | 7.5 ms | 10.5 ms | 0 | 11 ms |

- The first frame with the grade in the graph took 2.3 ms on the main thread, 1.6 ms with every
  kernel compiled fresh: `LookWarmPlan` had already compiled that set in the background (the gate is
  8 ms).
- Canvas against the export of the same look at the same size: ΔE2000 median 0.000, p95 0.000 for
  the split, relative regions with lift, a global tint with Balance, Blending and skin off over
  other stages, and the split on a second photo (largest single pixel 1.52).
- Canvas (RAW 8) against the full-size export (RAW 9), 3 photos: the grade looks 0.45 to 0.53
  median, the neutral look 0.54. The grade adds nothing to what the two decoders already differ by.
  The three grade looks are now in the consistency suite's own list.

This says the stage is fast enough to drag and that preview and export agree. It says nothing
about whether the picture is the one Lightroom makes: that is still the sweep.

**Step 3, the page control (2026-12-07): Edit's Grade section, Debug builds only.** The stage's
numbers are not fitted, so the section shows where the page's other unfinished work shows
(`gradeOn`: `lumina.debug`, `?debug`, or the ask host); with the gate off the page renders as before
and no pixel reference changes.

- **Tone strip.** Black to white, each point the graded grey (`LuminaCore.gradeStrip`: the stage's
  maths on greys, gamut roll-off included, skin protection left out because a grey has no chroma).
  The core's fixtures hold its numbers equal to `rules-v1.json` and its colours equal to the numpy
  copy (1e-4 per sRGB channel; measured 5.5e-7).
- **Drag on the strip.** The region with the largest weight under the press is the one edited; a
  wheel opens under the pointer; direction is the hue, distance the amount (0.8 px a unit). ⇧ fine,
  ⌥ finer, esc cancels, double-click resets the region, one undo step a drag.
- **Balance is its own marker** under the strip, and Blending is a scroll or pinch over it; both are
  slider rows too. §4's "where you grab sets Balance" was not built: a grab would have changed two
  things at once.
- **Behind `Wheels ▸`:** a disc for Shadows, Midtones, Highlights and Global, a lightness row each,
  Lift, and Keep skin tones (`grade.skin:0` when off).
- **Not built:** a control for `grade.rel` (the page does not know the photo's own tones, so the
  strip could not picture it; the key still round-trips), the on-photo wheel, the vectorscope,
  ⇧ = complementary (step 4), Skim's port. Off the native canvas (the web preview) the photo does not
  show the grade; the strip does.
- **Known limit:** the wheel under the pointer is drawn by the page, so in a window narrow enough
  for it to reach over the canvas the native view covers that part. It has room from 1100 px.

Checked headlessly by `node Tests/web/edit-grade.mjs` (Chromium; the strip, wheels, Balance,
Blending, Keep skin tones, esc, undo, reset, the look string each frame, the gate off) and on the
Mac by `probe.sh scenarios edit-grade-page`: the probe's mouse drags the strip in the real page over
the native canvas (`card-clean-200`). Two drags gave `grade.hi.h:40 grade.hi.s:40 grade.sh.h:210
grade.sh.s:40` in the page and on the Mac, canvas against export ΔE median 0.000 / p95 0.000, and two
undos took them off. Not checked: WebKit's own trackpad pinch (synthetic gesture events only), and
nobody has judged the control by hand yet.

## Not known yet

- How Lightroom computes Color Grading internally: its tone coordinate, region shapes, space, and
  whether it is relative. The sweep will show it.
- Whether display-referred Oklab or scene-referred (before the tone curve) matches Lightroom's look
  better. Try both on the sweep.
- Skin protection strength users accept: an owner judgement, through the A/B page.
