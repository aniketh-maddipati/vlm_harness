# AGENTS.md

Guidance for AI agents and developers working on **Lumina**, a native macOS photo culling app for
Sony ARW shooters.

## The rule

**The page is the product, and it is edited here** (ruled 2026-10-14: "no more design asks, just make
the ui"). Lumina's UI is the page in `design/handoff/lumina-cull/` (`Lumina Sets v12.dc.html`, with
`Lumina Edit v23.dc.html` mounted inside it, + `support.js` + `lumina-core-v4.js` + `lumina-v4-data.js` +
`lumina-measure.js` + `lumina-motion.js` (the canvas's springs: `window.LuminaMotion`) + `lumina-canvas.js` (the canvas ops: `window.luminaCanvas`, the op table, drag and drop) +
`lumina-import.js` and `lumina-export.js` (the one Import and the one Export) + `lumina-files.js` (the files inside one of Import's sources, and its tray) + `lumina-selftest.js`; the names live in `Scripts/page_files.sh`). The app ships
those files **byte for byte** inside a native window.

- Something visible is wrong or missing (layout, copy, keys, empty states)? Fix it in the page.
  Stills: edit `design/handoff/lumina-cull/`, then copy the changed files to `Lumina/Sets/Web/`
  (`bash Scripts/sets_sync_ui.sh`, or `cp`); `python3 Scripts/page_bytes.py` must print every copy identical (22 / 22).
  Skim: edit `design/handoff/lumina-skim/` (`dev-skim.sh --watch` copies it in). Then the checks below
  (the node fixtures, `node Tests/web/plumbing-harness.mjs`). The project agent `page-ui-editor`
  (`.claude/agents/`) does this.
- `design/handoff/DESIGN-ASKS.md` is history: no new prompts are written there.
- Project agents (`.claude/agents/`): `page-ui-editor` (a page change, checked headlessly),
  `hot-build-pusher` (a branch into Lumina Dev, Lumina Skim or Safari :8765 without stopping another
  session's watcher), `pr-shepherd` (local checks CI will run, one push, one PR, merges only when told),
  `canvas-debugger` (the native Edit canvas, measured first), `dmg-publisher` (notarised DMGs of Lumina and/or
  Lumina Skim for the owner to send by hand, Gatekeeper-checked from quarantine, into `~/LuminaEvidence/release/<date>/`;
  `bash Scripts/publish_dmg.sh [lumina|skim|both]`; uploads and sends nothing).
- **No Claude Design zip sync without the owner's say-so.** `bash Scripts/sets_sync_design.sh "<zip>"`
  installs a whole handoff over the page files and would overwrite every in-repo page edit. When the
  owner asks for one, it runs the fixtures, audits the wording and demo layer, installs the files,
  checks the plumbing contract, compares every screen pixel for pixel and runs the robustness suites.
  It never commits. Step 2b prints every line the new page files add that names network or bridge
  surface (`fetch(`, `postMessage`, `new Function`, a URL, …): a zip is a code import, so read them.
- Pixel references (`Tests/probe/reference`) are re-recorded with `bash Scripts/probe.sh reference --record`
  (or `sets_sync_design.sh --record`) once the owner approves a page change, not before.
- Authority order: `design/handoff/lumina-cull` (its `README.md` sets the order inside it: README, CHANGES-v0.05 / v0.04 / v0.03,
  BRIDGE-v0.03, REMAINING-v0.03, then CHANGES-v0.02, BRIDGE-v0.02, NATIVE-EDIT → the Sets v11 and Edit v22 pages → BRIDGE, TEST-PLAN, ROADMAP → `reference/`)
  → `Lumina/Sets` (plumbing) → tests. The handoff's `reference/plumbing.js` is an older reference; the app's is
  `Lumina/Sets/Web/plumbing.js`.

## What the app is

| Path | What it does |
|---|---|
| `Lumina/LuminaApp.swift` | One window and the menu bar from BRIDGE.md "MENUS (v7)": every item calls `window.luminaCommand(name)` (Undo, Redo, Copy, Paste go to `window.luminaEdit` while Edit is the step); Quit asks about unsaved keepers |
| `Lumina/Sets/SetsRootView.swift` | The WKWebView, the native folder pickers, downloads, and the Edit canvas overlay laid above the web view |
| `Lumina/Sets/Web/` | The design's files, copied unchanged by `Scripts/sets_sync_ui.sh`, plus `plumbing.js` |
| `Lumina/Sets/Web/plumbing.js` | **The only app-side difference.** It swaps the page's browser I/O (`openFolder` + `onDir`/`readOne`, `writeInto`, `impStart`, `libOpen`) for native calls, provides `window.lumina` (the data contract: `card`, `readingCard`, `reveal`, `setPrefs`, `openSettings`, `checkAccess`, `near` / `nearLimit` (how alike two photos are and the threshold for a retake, DESIGN-ASKS Prompt 2 C), …, and the Edit step's `preview` / `canvasRect` / `drag` / `roi` from DESIGN-ASKS Prompt 1 §3, plus `edit`, the superset the probe drives), persists sessions (a decision is saved on the next 150 ms tick and when the window leaves the front; writes debounce 500 ms after the last Edit change), makes the grid thumbnails (720 × 480; measures stay on the page's 360 px bitmap) and decodes the ones the page asks for (`lumina.prefetch`), reads a folder the way v11's `onDir` does (unreadable files as grey `unread` tiles, the reader's place kept through `scrollAnchor` and `readEnd`, shifted clocks saved with the session and replayed through `reshift`), runs the keys still queued in the page before a menu shortcut (`flushKeys`, so ⌘Z after fast keys undoes the last one), and drives the page's hooks (`luminaCardGone`, `luminaAccess`, `luminaCommand`, `luminaStep`, `luminaOpening`, `luminaNotice`; Edit's `luminaPresented`, `luminaHistogram`, `luminaFacts`, `luminaEditStats`). Design v0.05 (BRIDGE-v0.03) adds `lumina.cutShort` (exports a crash cut short, from the journal before the page loads), `lumina.notices()` (`THIRD-PARTY-NOTICES.txt`) and `lumina.emit(type, detail)` (`openCancel` stops the listing). Since v0.05 the page itself keys Cull rows, warms thumbnails ahead and leads the scroll, so plumbing no longer does |
| `Lumina/Sets/Core/` | The native bridge: `SetsIngest` (reads opened folders: listing, 256 KB heads, byte-range previews that reuse the part the head already holds, prefetch, stops when the card goes), `SetsFileOps` (`writeSidecar`: v5's Save, one `.xmp` into the shoot folder with `.lumina-bak`, atomic, read back, refused on a card; SHA-256 copies), `SetsExport` (+ crash journal; RAW copies, v3's CSS-look JPEGs, and the Edit step's `look` renders through `SetsLookExport`, which names the RAW decoder used and falls back per file), `SetsEditLook` (v3's Edit look, unused by v5), `SetsCardWatcher`, `SetsDust` (`lumina.dust`: sensor dust across the frames the page names, `LookDust` on the embedded previews as stored, one search at a time at `.utility`; spots per stored size and, turned upright, per photo), `SetsAuto` (`lumina.auto`: Edit's Auto from the RAW itself, the owner's recipe on a 256 px develop with no look, one measure at a time, remembered per file; no white balance), `SetsNear` (`lumina.near`: the distance between Vision feature prints of two embedded previews, read through `SetsIngest`, one measure per photo at `.utility`; revision 2 is pinned and `limit` belongs to it), `SetsMasks` (`lumina.masks`, DESIGN-ASKS Prompt 28: Vision's person and foreground instance masks and saliency on one embedded preview at 1024 px, plus a sky when Vision's scene classifier gives a sky label (`LookMasks.skyLabels`/`skyThreshold`), refined and named by `LookMasks`, outlines cached per photo, one photo at a time at `.utility`; the same cache answers the canvas, the image path and Export when a look has `mask:` tokens, found off the main thread if needed, so Export renders what the preview showed), `SkimFollower` and `SkimMatte` (Skim's Follow, `lumina.video.follow`/`matte`: one chosen shape followed through a clip with Vision's object tracker on the frames the page sends, its outline found again in each frame, and written as a black-and-white H.264 matte the clip's length into the Save to folder for the .fcpxml; the maths is `Video/SkimFollow.swift`), `SkimTracker` and `SkimEdgeTAM` (`lumina.video.track`: the Mac reads the clip itself and follows the shape through every frame, both ways from the frame it was chosen on; with the EdgeTAM models in the bundle (Apache-2.0, TRUST.md "Bundled models", `Scripts/embed_ask_models.sh` from `~/LuminaEvidence/edgetam/ship`) and a GPU, a person or object is followed by EdgeTAM from the chosen shape's outline, one follow at a time, the models loaded for it and let go after it, never on the CPU alone; without them, for the sky and the background, and after a model call fails, by Vision's tracker as before; the bookkeeping that is not a network is `Video/SkimEdgeTAMBank.swift`, measured in `docs/masking/OUTLINING.md`), `SetsShootStore` (per-shoot sessions and the `Lumina.json` header), `CopyMeta` (the copy step's rename template `{date}_{seq}_{orig}` and the creator / copyright / contact it stamps into a copy's own sidecar, never an original's or a card's; Foundation only, not yet called: the copy step calls `name(template:facts:)` before `copyVerified` and `stampCopy` after it), `SetsSchemeHandler` (`lumina://`, no network; `lumina://render/<rel>?look=&px=&seq=[&tier=small]` is the Edit preview on the image fallback path), `SetsBridge` (the page's ops, the canvas ops `canvasEnter/Layout/Look/Drag/Loupe/Stats/Mask`, the decoder map, and Handoff's `files*` ops), `PickFiles` (Handoff's file view, `window.lumina.files`: drives let in whole or in part, listings that open no sub-folder, the folder search a page at a time, verified copies of a photo and its sidecar (never moves), folder renames, Save to in `pick/saveto.json`, and `pick/written.json`, the files Handoff wrote, the only ones its Trash takes) |
| `Lumina/Sets/Look/` | The Edit look pipeline (roadmap Prompt 2): `LookString` (the look string, the Edit step's only state), `LookRules` + `rules-v1.json` (stage order, working space, fitted coefficients, `locked` flags), `LookMasks` (Edit's automatic masks without Vision: mask algebra, the guided-filter edge refinement, outlines, which mask is the subject, and the sky found from colour, smoothness and connection to the top edge, no model, and `raster`: an outline to an antialiased even-odd coverage plane for the render; Foundation only), `LookMath` (every stage's maths in scalar form), `LookKernels` (the same maths as Metal, compiled at first use), `LookPipeline` (the one Core Image graph previews, export and `lumina-render` share; `develop` takes the decoder version and `nr`; the look's `mask:` locals run the same stages and blend through the mask after the global ones, which `PhotoMasks` keeps aligned through crop, turn, straighten and every scale; an unknown mask renders without its local)), `LookRenderer` (developed RAW cached per (rel, px, decoder) under a byte cap, sequence numbers drop stale requests). The Edit canvas (addendum): `LookCanvasSchedule` (two tiers, latest wins, sequence numbers; Foundation only), `LookWarmPlan` (which stage graphs to compile ahead of a drag; Foundation only), `LookByteCache` (byte-capped LRU), `LookBases` (`base` + `small` rgba16Float textures per photo, prefetch), `LookRegionTiles` (RAW 9 512 px tiles for the loupe), `LookCanvas` (the MTKView overlay, CIRenderDestination, display link), `LookRawPolicy` + `LookDecoderProbe` (the RAW tiers, the pin rule, the capability map). `LookDust` (Foundation only): dust found across a shoot (each frame over its own blur, averaged on smooth areas; a spot must sit on backgrounds that change) and healed per photo (the shadow divided out where light got through, a gradient-domain clone where it didn't). Also compiled into the probe and `Tools/parity/lumina-render` through symlinks |
| `Tools/parity/` | The Lightroom parity harness: the sweep plug-in, `import_refs.py`, `lumina-render`, `delta_e.py`, `parity.py` (`make parity`), `fit.py`, `loop.sh`, `criteria.json`, `golden.json`. See its README and "Parity" below |
| `Tools/culleval/` | The culling eval: the page's own `lumina-core` run on real shoots, scored against camera bursts and the photographer's keeps (`make culleval`, report in `~/LuminaEvidence/culleval`; `make culleval-test` on Linux), the same keeps question through the app (`culleval-app.mjs` on a probe dump, one matcher and one set of scores for both), and candidate ranking signals (`signals/`). Measures only. See its README |
| `Tools/removal/` | Better removal, Lumina Dev only: `removal_server.py`, the loopback helper (127.0.0.1:1237, FLUX.2 klein 4B in MLX on this Mac, about a minute an object) that Edit's Remove an object asks through `SetsRemoval` (Debug). Words first, a check of what is left, a second try with the object (and its reflection, when it has one) painted over, colour held to what is around the hole (`removal.py`; measured with `~/LuminaEvidence/object-removal/quality/bin`). Answers a patch in linear light, kept in the container's `removals/` and drawn under the sliders by `LookPatch` (the look's `fix:<id>,…`; the photo's own, never carried by a copied look). `dev.sh` starts it |
| `Tools/masklab/` | The mask lab: automatic masks scored against sparse hand labels (IoU, drift, boundary F, flicker, fps; `score.py`, `make masklab-test` on Linux), and `masklab-track` (SwiftPM, AVAssetReader + Vision; `sam2-coreml` experimental), which holds a selected object through a clip: `bash Tools/masklab/run-tracker-test.sh` on the T7 clips, evidence in `~/LuminaEvidence/masklab`. Measures only. See its README |
| `design/handoff/vendor/` | React / Babel pinned to the SRI hashes in `support.js` (see `VENDOR.md`) |

**The Edit canvas is the one place native draws pixels over the page.** `LookCanvasView` (an
MTKView, `Lumina/Sets/Look/LookCanvas.swift`) sits above the web view exactly on the rect the
page reports for its Edit canvas; the look stages render straight into its drawable, so a slider
move never goes through a JPEG, a readback or the web view's image decode. It is pixels only: it
takes no input, draws nothing of its own (no chrome, no text), and is hidden whenever Edit isn't
the active step. The page keeps drawing the filmstrip, sliders and facts. Without a Metal device
the same schedule runs on `lumina://render` images the page shows itself (`canvas: image` in the
facts line). Everything else the app shows is the page's.

Trust rules, from the ROADMAP; the tests enforce them (the full list, and everything the app can
reach, is `docs/release/TRUST.md`; `python3 Scripts/trust_check.py` fails CI when the code reaches
something it doesn't list):
- never write to the card or change originals (v5 writes only `.xmp` sidecars, into the shoot folder);
- copy, never move, and verify every copy;
- keep a `.lumina-bak` before replacing any file;
- nothing leaves the Mac, and the page has no network access.

## Checks

**Iterate with `bash Scripts/web_suites.sh`, land with `bash Scripts/web_suites.sh --all`.** It runs the headless
page checks (the `*.test.mjs` fixtures and every `Tests/web` suite) your change touches: the files changed against
hot/dev (else origin/main), plus uncommitted and new files, mapped to suites (`lumina-canvas.js` → canvas-ops,
ask-canvas, ask-views, grid-zoom, …; a helper such as `ask-lib.mjs` → every suite that imports it; `--dry-run`
shows the pick, `--only a,b` names suites). Four at a time (`-j N`); the timing-sensitive ask-speed runs alone at the
end. It is one guarded run (`web-suites`), logs in `~/LuminaEvidence/web-suites/`. Measured 2026-12-03 on a Mac other sessions were also testing on: every suite one after another 32 min (1918 s), `--all -j4` 8 min (467–522 s), a `lumina-canvas.js` change 13 suites in 3 min (186 s).

```bash
# Design logic fixtures
(cd design/handoff/lumina-cull && node lumina-core-v4.test.mjs)

# Linux too: the real page in headless Chromium with plumbing.js and a Node stand-in for SetsBridge
node Tests/web/plumbing-harness.mjs          # contract, native read, sessions, sidecars, card, access
node Tests/web/speed.mjs --sizes 400           # the speed bar (Photo Mechanic): key → photo drawn, Z → 100 %, scroll, open, memory per shoot size (reported); Mac: probe.sh scenarios speed-keys
node Tests/web/grid-zoom.mjs                 # Cull grid zoom: finer steps up to one photo per row, a pinch past it opens the photo, 0 / Reset zoom
node Tests/web/inputs.mjs                    # input devices: letters follow the printed key (AZERTY, QWERTZ, Dvorak), IME ⏎ is the input method's, pinch = ⌃-wheel (coarse notch = one step), swipe / force / smart zoom / back button in the app, pen ≠ long press, pixel ratio change
node Tests/web/stack-spring.mjs             # Stills: stacks on the spring (lumina-motion.js): open in place in a tray, fan 25 ms apart, fold back into the cover, an edge pulled like a rubber band, pinch, interrupted moves keep their speed, reduced motion; --big 5000 frame p95
node Tests/web/stack-keys.mjs               # Stills: stacks by key and hand: the next photos show behind a folded one; ⏎ keeps its best, ⏎⏎ opens / folds it (the first press's keep taken back), held it fans over the grid: slide, let go = kept and on top; esc, ⌘Z
node Tests/web/chrome-hide.mjs              # Stills: the bottom chrome while culling: compact Picks dock, the wheel down hides it on the settle spring, up / bottom edge / a keep bring it back, key hints first 3 minutes or ⌘ held
node Tests/web/canvas-ops.mjs               # Stills: window.luminaCanvas (the ask line's view / group ops on Pick's own rows): inert at home, slides, esc steps back, ⇧esc home, home is the page as it was
node Tests/web/ask-canvas.mjs               # Stills: typed asks drive the canvas as the click / key does (stacks open / fold, zoom, N per row, time breaks, go to a time, moves, group / ungroup, select, back): same state, one ⌘Z
node Tests/web/burst-compare.mjs            # Stills: the burst pass (V, or "go through the bursts, eyes open first"): best three side by side, the pick marked, faces close up (lumina.faces → SetsFaces), K / R / ⏎ / ⇧⏎ / esc, one ⌘Z each, ⏎ → next burst drawn p50 / p95 ≤ 100 ms
node Tests/web/people-age.mjs               # Stills (Debug): people by age (lumina.ages → SetsAskAges, Qwen3-VL on the loopback): "aunts and uncles", "grandparents", "the kids" read against the shoot's own young cohort (LuminaAsk.cohort), the canvas in tiers (sure, maybe, the rest), nothing hidden, one ⌘Z; numbers: Tools/peopleage/REPORT.md
node Tests/web/people-who.mjs               # Stills (Debug): who's who (lumina.people → SetsAskPeople, Vision feature prints, PeopleMatch): the card asks for the bride, the groom and anyone important (drop, choose, this photo, AirDrop), names kept in shoots/<id>/people.json, "the bride's family" / "the couple" in tiers, "aunts and uncles" read against the couple's own ages, nothing hidden, esc, one ⌘Z each
node Tests/web/series-eyes.mjs              # Stills (Debug): Sort opens folded (neighbours ≤ 10 s that look alike to lumina.near, the pick on top), every photo's eyes from the read on (lumina.facesFill → SetsFaces.fill, held while keys are pressed), eyes shut never on top; Release unchanged
node Tests/web/signals-release.mjs          # Stills (Release): lumina.signals / query ship (signals: true from the host), first pass measures every photo on the Mac, tiles carry its words, S ranks by its focus; no Debug-only op
node Tests/web/faces-pick.mjs               # Stills (Debug): the eyes pass's faces go on the shoot's list and the shoot is built again: a burst's pick leaves eyes shut for the best face (the core's ranking), rows and ids stay, an open stack waits until closed, the cursor follows to the new cover
node Tests/web/group-stable.mjs             # Stills (Debug): groups are stable per shoot: the home fold settles once (every pair it needs measured), late pairs and faces never split or merge a group, 3 reloads give the same group ids
node Tests/web/stills-reversible.mjs        # Stills: every move has an inverse (= / −, Space / Esc, stack open / fold, ⇧P / ⌘Z) and Esc backs out of Open and Edit
node Tests/web/import-pinch.mjs              # a pinch on Import: the picture under the fingers grows, filled edge to edge, past the largest it opens in Sort
node Tests/web/sort-pinch.mjs                # a pinch in Photos' Sort: under the fingers, no jumps, held at rest, past the smallest Import is named and letting go goes there; Video's half: skim-pinch-browser.mjs
node Tests/web/one-import.mjs                # one Import for photos and video: photos open, clips go to Video, both = two doors with nothing read, the other side waits; Video's ⌘1 / ⌘O come here
node Tests/web/import-page.mjs                # the Import page (lumina-import.js, window.lumina.shelf → ImportShelf): squares and their lines, two parts by count, pick, keys, undo, a card out and in, AirDrops flying out of the phone with undo, the cable, a picture opening itself in Sort with no blank frame; nothing read early (set-up shared in import-lib.mjs)
node Tests/web/import-files.mjs               # what is inside a source (lumina-files.js): a click shows it, all grabbed; drag, ⇧, folders, keys, pinch; the tray opens exactly what is in it, from several sources; 4,000 files; folder names: lumina-files.test.mjs
node Tests/web/import-standing.mjs            # standing sources: Any SD card beside Folder on the dotted tile (one permission), a drive that is no card, "+3" for what came since a source was shown, live (the Mac's half: ImportShelfTests, SetsCardAccessTests)
node Tests/web/import-phone.mjs               # the iPhone on its cable and Mac Photos on Import (Debug, `phoneBrowse` / `macPhotos`): one permission each, by day, what is on this Mac dim, copied from the tray then opened, esc stops, locked, unplugged
node Tests/web/import-edges.mjs               # the same page going wrong: slow cards, unreadable photos, a card pulled, AirDropped names that match a folder's, double clicks, leaving half way
node Tests/web/skim-at-clip-browser.mjs       # a clip clicked on Import comes up in Video's Viewer and stays up while the rest is read
node Tests/web/import-skew.mjs                # the same page with 27 lopsided imports at five window sizes: margins, equal squares whose words fit, filled collages, no slivers or overlaps
node Tests/web/one-export.mjs                # the one Export (lumina-export.js): keeps and selected clips on one page, one place for both, one ⏎; places by click / ← →, kinds on and off, Done, what fails, five window sizes, from Video with no photos open
node Tests/web/skim-one-export-browser.mjs   # Video's half: the Final Cut file handed to the Mac before the window leaves, ⌘4 to the one Export, Details opens its own sheet
node Tests/web/ingest-sources.mjs            # Lumina Ingest (Debug): cards and usual folders under Drop, the C key, other kinds of file still copied, a lost library said; a stand-in for IngestHost
node Tests/web/ingest-shoots.mjs             # Lumina Ingest (Debug): shoots proposed from gaps, split here / merge with next and undo, a shoot named, the folder pattern, the folders listed before the copy and copied as listed
node Tests/web/phone-airdrop.mjs            # AirDrop into Photos: Watch Downloads in the app, arrivals on the Phone tile and page, one click into Pick, more join the shoot (the Mac's half: PhoneAirdropTests, PhoneAirdropBridgeTests)
node Tests/web/phone-tether.mjs            # photos taken while the iPhone is on the cable (Debug): no switch, "iPhone · N arrived" in the key bar, the Mac's copies (shoot/iPhone/) joining the shoot in time order (the Mac's half: PhoneBrowseTests, PhoneTetherTests)
node Tests/web/edit-auto-carry.mjs          # Edit: Auto follows the shoot (per-shoot carry): hand-finished photos move the next Auto, the nearest most; A again and reset undo it
node Tests/web/edit-auto-three.mjs          # Edit: hold A opens Auto's three (darker, Auto, brighter), ← → and let go takes one, a tap is Auto / undo as before, a side pick feeds the carry
node Tests/web/edit-remove.mjs              # Edit (Debug): Retouch ▸ Remove an object: click, outline, name, ⏎, runs while you carry on, lands as one edit on its own photo; undo, Put back, Stop; the helper's own tests: Tools/removal/test_removal.py
node Tests/web/edit-grade.mjs               # Edit's Grade section (Debug builds): the tone strip, wheels, Balance, Blending and Keep skin tones down to the look string; absent with the gate off
python3 Scripts/trust_check.py               # docs/release/TRUST.md's inventory against the code (CI: design handoff)
node Tests/web/parity.mjs                    # screens-* in prototype vs app parity mode, every snapshot diffed
node Tests/web/stills-preview.mjs             # the Stills web preview (Scripts/build-stills-preview.sh → lumina-still.pages.dev) built and opened: draws, Edit mounts, no other host, its content policy refuses nothing; main deploys it (.github/workflows/previews.yml)
node Tests/web/skim-sort-browser.mjs        # Video's Sort, the same as Photos' (LOCAL-CHANGES 372): full rows, the time rail, nothing over a clip at rest, stacks of takes (⏎ keep + next, ⏎⏎ open / fold, held it fans out), R on a stack, ⌘ / ⇧ click, E in and out, one ⌘Z each; the layout alone: skim-flow.test.mjs
node Tests/web/skim-live.mjs                 # lumina-skim.pages.dev as a visitor gets it (Google Chrome): clips read, one marked, the Final Cut file built, no other host, stamp = version.txt; CI: .github/workflows/skim-live.yml every 6 h and after a deploy from previews.yml
node Scripts/skim-screenshots.mjs <clips>    # the README's three Skim screenshots from the web preview (--out dir --scale 2: the App Store size); Tests/web/skim-visitor-brief.md is the by-hand first-visitor review
# WebKit sandbox (WebKitGTK + JavaScriptCore, real script-message handler): contract, selftest, app flow, screens
xvfb-run -a -s "-screen 0 2000x1300x24" /usr/bin/python3.12 Tests/web/webkit.py   # apt: gir1.2-webkit2-4.1 python3-gi python3-gi-cairo xvfb; runs under the app's offline layers, ends with the escape test (offline)
# The Skim web preview built and used in Safari's engine (CI: "Skim in WebKit" every PR, "Skim in Safari" on PRs into main + nightly)
xvfb-run -a -s "-screen 0 1600x1000x24" /usr/bin/python3.12 Tests/web/skim-engine.py webkitgtk   # apt: + gstreamer1.0-libav gstreamer1.0-plugins-good gstreamer1.0-plugins-bad
python3 Tests/web/skim-engine.py safari      # macOS, once: sudo safaridriver --enable
# Fast scrolling over 400 synthetic ARWs at a Retina pixel ratio (numbers reported, not gated)
GDK_SCALE=2 xvfb-run -a -s "-screen 0 5200x3000x24" /usr/bin/python3.12 Tests/web/webkit.py scroll
# The Foundation-only Swift (SetsFileOps, SetsShootStore, SetsExport, SetsIngest, LookString/LookRules/LookMath) + its tests, Swift 6.1 in Docker
bash Tests/linux-swift/run.sh   # local only: CI runs the same tests in LuminaLogicTests on macOS
# The parity tools' own tests (ΔE2000, the numpy mirror of LookMath, refs indexing, the report), Linux too
make parity-test
# The culling eval's scoring tests (synthetic data) + the guard on the page's readOne, Linux too
make culleval-test
# The mask lab's scoring tests (synthetic data) and masklab-track's Foundation-only half, Linux too
make masklab-test && swift test --package-path Tools/masklab/track

# Build + logic tests (SetsFileOpsTests, SetsSidecarTests, SetsPageBytesTests, SetsNearTests, LookStringTests, LookMathTests,
# LookPipelineTests: every stage monotonic + grey-preserving on synthetic ramps, the Metal graph equal to LookMath,
# the bases upright on GPU textures; LookCanvasTests: the canvas schedule, byte cache, RAW tiers; SetsLookExportTests)
xcodebuild -project Lumina.xcodeproj -scheme Lumina -configuration Debug -derivedDataPath DD \
  -destination 'platform=macOS,arch=arm64' -only-testing:LuminaLogicTests test
# The app is sandboxed in every configuration (CODE_SIGN_ENTITLEMENTS = Config/Lumina-Sets.entitlements, R3),
# so the test host is too; Xcode adds its testing exceptions to a test build only. Check: codesign -d --entitlements - DD/Build/Products/Debug/Lumina.app

# What ships (docs/release/APP-STORE.md): Release archive with Config/Release.xcconfig, sandboxed, ad hoc, then the preflight
bash Scripts/release.sh local                                 # preflight passes; open items print WARN [task]
PREFLIGHT_ALLOW=D2 bash Scripts/release.sh local --strict   # what CI runs: any WARN outside the open items fails; drop a tag when its task lands

# Lightroom parity (Tools/parity/README.md): renders + ΔE report, the three copies of the stage maths agree
make parity                # needs refs.json from the Lightroom sweep and the golden ARWs in ~/LuminaEvidence/parity
make parity-check          # lumina-render ramp → lookmath.py --check (Metal ≡ Swift ≡ numpy on flat patches)

# Culling eval (Tools/culleval/README.md): grouping + auto keeps vs real bursts and real keeps, numbers only
make culleval              # needs ~/LuminaEvidence/culleval/shoots.json, exiftool, Playwright's Chromium

# Probe: drives the real page + bridge in WKWebView (Tools/LuminaProbe). Evidence → ~/LuminaEvidence/probe
bash Scripts/probe.sh reference     # every screen, prototype and app, byte-compared to Tests/probe/reference/manifest.json
bash Scripts/probe.sh screens       # every screen rendered once, the app twins equal to the prototype (what CI runs)
LUMINA_LONG=1 bash Scripts/probe.sh scenarios fuzz-sample-2 scroll-read   # just these scenarios (LUMINA_LONG: a fuzz storm is a long run)
bash Scripts/probe.sh contract      # plumbing.js still fits the page
LUMINA_FIXTURE_ROOT=~/LuminaEvidence/fixtures bash Scripts/probe.sh sandbox smoke   # any mode inside the App Sandbox with Config/Lumina-Sets.entitlements as shipped: per scenario PASS / FAIL / FAILED-BY-SANDBOX + each denial (Sandbox.swift)
bash Scripts/probe.sh sandbox smoke # the same without fixtures (what CI runs)
bash Scripts/probe.sh smoke         # page runs, ?selftest passes, app reads / keeps / saves sidecars / reopens, the empty app
bash Scripts/probe.sh selftest      # the design's own ?selftest (25 checks + timing)
LUMINA_LONG=1 bash Scripts/probe.sh fuzz          # seeded key + mouse storms (with LUMINA_FIXTURE_ROOT: also over a card image pulled at random)
LUMINA_FIXTURE_ROOT=~/LuminaEvidence/fixtures bash Scripts/probe.sh scroll  # fast Cull scrolling: frames, blank tiles, thumbnail upscale, memory
LUMINA_FIXTURE_ROOT=~/LuminaEvidence/fixtures bash Scripts/probe.sh app     # contract + the app on folders: sidecars, .lumina-bak, Lightroom's sidecars merged, sessions across a relaunch, keepers renamed mid-cull, the empty app
LUMINA_LONG=1 LUMINA_DISK_IMAGES=1 LUMINA_FIXTURE_ROOT=~/LuminaEvidence/fixtures bash Scripts/probe.sh fault   # disk images: kill -9 mid-write, disk full mid-copy and for a sidecar, read-only card, card pulled mid-read and on Save, .xmp + .XMP on a case-sensitive disk
LUMINA_READ_DIR=~/Pictures/shoot-3000 bash Scripts/probe.sh slowdisk        # a disk whose first directory read takes 12 s (LUMINA_SLOW_DIR_MS): the app still answers the page while the folder is listed
LUMINA_FIXTURE_ROOT=~/LuminaEvidence/fixtures bash Scripts/probe.sh edge    # camera-data cases (design gaps show as FAIL)
LUMINA_FIXTURE_ROOT=~/LuminaEvidence/fixtures bash Scripts/probe.sh ingest  # the same cases through the native reader
LUMINA_CARD_DIR=/Volumes/…/DCIM/101MSDCF bash Scripts/probe.sh card         # golden card + page vs native read
LUMINA_LONG=1 LUMINA_CARD_DIR=/Volumes/…/DCIM/101MSDCF bash Scripts/probe.sh stress       # a whole card: scroll frame budget, 3,000-input storm, memory; page read, then native read
LUMINA_EDIT_DIR=~/Pictures/shoot-3000 bash Scripts/probe.sh edit           # Edit canvas: 2 s drags, latency p95 ≤ 16 ms (LUMINA_EDIT_P95), 0 dropped, rest ≤ 120 ms, ≤ 3 photos / 300 MB, canvas vs export ΔE; then with nothing compiled (edit-cold); then the image path
LUMINA_EDIT_DIR=~/Pictures/shoot-3000 bash Scripts/probe.sh edit-cold      # the first launch after a kernel change (LUMINA_KERNEL_SALT, new per run): first drags on stages the canvas has not rendered, gated like edit + first render of a new set of stages ≤ 8 ms on the main thread; LUMINA_CANVAS_WARM=0 = no warm-up (fails, the "before" measure)
LUMINA_READ_DIR=~/Pictures/shoot-3000 bash Scripts/probe.sh readspeed       # read speed: Open → first rows, first thumbnail, 100 / 500 / 1000 / 2000 photos, done; photos per second (reported, not gated)
LUMINA_EDIT_DIR=~/Pictures/shoot-3000 bash Scripts/probe.sh raw9           # RAW 9: decoder map, first tile / full region, export time + memory per version, forced fallback, tiles vs export ΔE
LUMINA_EDIT_DIR=/Volumes/T7/Lumina/fixtures/lumina-fixtures/card-clean-200 bash Scripts/probe.sh zoom   # Edit pinch to 2× / 4× and a pan: frame latency (p95 ≤ 16 ms, 0 missed), rest → sharp (≤ 2.5 s), Laplacian variance vs the export (≥ 0.8)
LUMINA_LONG=1 LUMINA_EDIT_DIR=~/Pictures/shoot-3000 bash Scripts/probe.sh consistency    # canvas vs full-size export per stage of the look on 12 distinct ARWs: median ΔE ≤ 1.0 for every photo and look (p95 reported); also a canvas one decoder behind the export, and the drag preview
LUMINA_REMOTE=user@m1.local bash Scripts/probe_remote.sh edit               # the same on the M1 8 GB over ssh (p95 ≤ 33 ms), evidence pulled back
```

Day-to-day app: `bash Scripts/install_app.sh` builds this checkout (Release, sandboxed) into `/Applications/Lumina.app`,
the copy the Dock and Spotlight open, and removes older builds from Launch Services. Its data lives in
`~/Library/Containers/com.lumina.app/`; sessions an unsandboxed build left in `~/Library/Application Support/Lumina`
are not seen (R1e).

Trying a change or a branch: `bash Scripts/dev.sh [--watch] [branch | path]` keeps one "Lumina Dev" app
(bundle id `com.lumina.app.dev`: its own container, sessions and folder grants) built incrementally in
`~/Library/Caches/com.lumina.dev` (Debug, 1 to 4 s). A build that changed only `Lumina/Sets/Web` reloads the page
in the running app (`SetsHotReload`, `LUMINA_HOT=1`, compiled into Debug builds only); anything else relaunches
it; a page reload returns to the open shoot, a relaunch starts on Open. A branch is built from its worktree when it has one, uncommitted
work included; one `dev.sh` at a time (a second is refused, exit 75). It is not what ships: Edit latency, the
sandbox and the release settings are judged on the Release app or the probe.

**Photos and Video in one window (the Lumina app, Debug and Release, and the Stills web preview).** Ruled
2026-12-03: "fuse the apps but keep the workflows separate". Both pages carry a Photos / Video switch beside the
wordmark, shown only when the host sets `window.luminaSwitch` (every build of the Lumina app does; Lumina Skim sets
none). The Lumina app injects every script (plumbing and Skim's host each do nothing on the other page) and serves
both pages' files; the switch, or View ▸ Photos / Video, loads the other page in the same window
(`SetsWindowController.switchPage`, bridge op `switchPage`): Pick's shoot is closed and saved first and reopens on
the way back; Skim's clips, marks and view come back as ⌘R's reload brings them. **Import is one page for both**
(ruled 2026-12-11: "we should have one import", "it should be the one used for stills"; `luminaSwitch.shared`, the Lumina
app only): Photos' Open. Its listing names every file and reads none: photos alone open there, clips alone go to Video, and
a folder with both shows two doors (`luminaSides`; bridge op `sideClips`). The side not chosen waits, unread, until it is
clicked. Neither side is lit on Import, and Video's Import step (⌘1, ⌘O) goes there. The web preview and Lumina Skim keep
their own Open. In the Lumina app (`luminaSwitch.shelf`, 2026-12-12) Import is
`lumina-import.js`, the only Import for photos and video alike (owner, 2026-12-14): one equal square per source along the top, the phone first,
then the last added, then Add folder with its dotted edge, kept in `import/shelf.json` (`ImportShelf`: names, counts and a few pictures made in memory);
past what fits they scroll sideways between the phone and Add. Below, Photos and Video are two parts that share the window by count: days, times, kinds of
file and cameras over a collage filled edge to edge. Two lines join them, one for Photos and
one for Video, however many squares there are: every square drops into them, and pointing at one lights its own way (the phone's stays lit). A pinch sizes the pictures
under the fingers, and past the largest opens the one they are on. In both Sorts a pinch moves the grid with the fingers (`gzPinch`, Video's `cvPinch`); past the smallest, Import is
named over the dimmed grid and letting go there goes to it. A picture opens itself: Sort comes up on that photo with the picture held until it is drawn (`luminaSkimAt` for a clip in Video's Viewer); a
title opens every folder on that side; a click on a square or a picture shows what is inside, in place, with all of it grabbed (owner 2026-12-30), and opens nothing: the tray along the bottom does (⌘⏎), with files of as many sources as were grabbed from. Camera folders are named by their layout (`describe` in lumina-files.js), proxies are never grabbed by themselves; a part of a folder keeps the folder's own session. Sources stand (2026-12-30): "+12" on a square is what came since its contents were last shown (`ImportKnown`), a source is watched while Lumina is open (`ImportWatch`, FSEvents), and "Any SD card" on the dotted tile lets every card in with one pick of `/Volumes` (`SetsBridge.grantCards`). The iPhone on its cable and Photos on this Mac (`shelf.far` in plumbing.js; no such ops: nothing shows) are asked for on the dotted tile and get a square each, not counted into Photos and Video below: files by day, the last day with anything new grabbed, what is on this Mac dim, and the tray copies (verified, into `iPhone <day>/`) before it opens. ⌘-click picks squares, ⏎ then opens them and asks which side when there are both. A square says where its folder is
(SD card, drive, phone, this Mac, server: `ImportFacts.storage`) and the days it was shot on (`ImportFacts.survey`: at most 160 heads, closing in where the
day changes). In Lumina Dev one iPhone square does the whole cable (2026-12-31; no Tether switch): it lists the phone, and
once the phone is let in each photo taken while it is plugged in is copied by itself (`PhoneBrowseHost.watch`), into the open shoot, or with none open into
`iPhone 2026-12-14/iPhone/` in the folder chosen for them, which becomes a square of its own (`PhoneTether.destination`; until one is chosen the shots wait on the phone). Clips wait to be chosen; ⌫ on the square ends it.
**AirDrops sort themselves** (`AirdropSort` decides, `ImportAirdrop` watches, told apart by macOS's `sharingd` stamp): one goes to the
only folder shot on its day, anything else stays on the phone's tile with the folders it could be; one ⌘Z takes a whole AirDrop back, files never move,
a phone not seen before waits as a small mark. The two doors remain where the shelf is off.
**Export is one page for both** (`luminaSwitch.out`, 2026-12-14; `lumina-export.js`, the Lumina app only): Import upside down. The keeps and
the clips selected in Video on top, sharing the window by count, what each is saved as under its title (RAW, JPEG, sidecar; Final Cut);
a line from each down to the one place both go to; the last square is Export (⏎), then Done with the ways on. Video's page builds and checks its
.fcpxml and hands it to the Mac (`sideOut`, `SideOut`, in memory); nothing is written until Export, and the photos side is saved by the same
Handoff code as before (`hoSave`). With no place set it starts beside the originals: sidecars and the
Final Cut file go there, JPEGs and RAW copies never do (the Mac asks where, and the square says so before ⏎). Rows not looked at
are said in the square (⏎ again saves anyway). `OneImportTests.testRealFilesThroughTheOneExport` runs it on real files when
`TEST_RUNNER_LUMINA_REAL_DIR` names a folder in the test host's temp folder (a hidden window: check results, not pictures). Video's own sheet is Details. The web preview, Lumina Skim and the probe keep the two old Exports.
An iPhone's HEIC is a photo (`SetsIngest.heic`: the page gets a JPEG with its EXIF; the file is only read). Tests: `Tests/web/one-import.mjs` (the pages), `OneImportTests` (the window). The app starts on Photos; both sides share its container. The Stills
preview builds `skim.html` beside its `index.html`, under the same content policy (`build-skim-preview.py --beside-stills`).

**Skim, the video step.** It ships as its own app, "Lumina Skim" (`LUMINA_APP=skim bash Scripts/release.sh local|dmg`:
`Config/Skim.xcconfig` on the same target, bundle id `com.aniketh.lumina.skim`, `LUMINA_SKIM_APP` shows Skim only;
Pick's page never reaches `skim…` ops), and as the Lumina app's Video side. `bash Scripts/dev-skim.sh --watch` keeps a
second dev app, "Lumina Skim" (bundle id `com.lumina.app.skim`, its own container, build folder and lock), beside
"Lumina Dev". It shows `Lumina Skim v3.dc.html` instead of Pick (`SetsPage`, `LUMINA_PAGE=skim`): no plumbing, no
Edit canvas, no card watcher; the menu's ⌘-keys come back to the page as its own keys. Edit the page in
`design/handoff/lumina-skim/`; `--watch` copies each change to `Lumina/Sets/Web` and into the running app, which
reloads in under a second (`SetsHotReload` compares contents, so the build after it doesn't reload again).
`SetsPageBytesTests` holds the two copies equal. The page reads clips through WebKit's `<video>`; the policy the
native decode will follow is `Lumina/Sets/Video/VideoPolicy.swift`, its gate `probe.sh video`. Fixtures:
`/Volumes/T7/Lumina/fixtures/video/` (`a7m3-day1`: 50 ILCE-7M3 clips with sidecars; `slog3-reexport`: two S-Log3
clips with no camera metadata), and at the T7's root seven ILCE-7SM3 4K clips (`yvid-a7siii-C00*.mp4`: 23.98 / 29.97 /
59.94p, 10-bit 4:2:2 and 8-bit 4:2:0, Rec.709, no sidecars; read only, `LUMINA_VIDEO_DIR=/Volumes/T7`).

Build fixtures once with `LUMINA_CARD_DIR=… bash Tests/probe/forge_fixtures.sh`. It only reads the card.
`Tests/probe/EDGE-CASES.md` maps the beta checklist to scenarios and their status.

CI (`.github/workflows/lumina.yml`) runs a readiness gate on every pull request: the fixtures, the byte-for-byte
page check, the wording audit and the parity tools (one Linux job), and the probe's smoke on macOS. The rest runs
only when its area changed (`python3 Scripts/ci_changes.py FILE…` prints which): the Chromium plumbing harness and
the WebKitGTK sandbox (two jobs side by side) for the page, `plumbing.js` or `Tests/web`, with the Skim preview
in WebKitGTK and, on a Mac, in Safari (`Tests/web/skim-engine.py`); the build + logic tests for anything Xcode builds
except the page's byte copies in `Lumina/Sets/Web` (`Scripts/page_bytes.py` checks those on Linux from
SetsPageBytesTests' own list), with lumina-render for the look and the Release build +
strict preflight for signing, entitlements and settings; the probe's screens for the page or the probe; its
smoke inside the sandbox, in place of the plain smoke, for native code and entitlements. The macOS jobs (build + tests,
the probe, Skim in Safari) run only on pull requests into main that are not drafts: a draft, or a PR into a shared branch, gets the
Linux jobs, and the Mac checks run on that branch's own PR into main. On a pull request the offline test skips its
per-layer report (`LUMINA_OFFLINE_LAYERS=0`). A change to CI itself, and every push to main, runs all of it. The
long probe shards (fuzz-sample-2 + scroll-quick-2560; scroll-read + scroll-quick + edit on a 24-photo folder) run
nightly and when the workflow is run by hand on a branch. The other storms, the full scroll sweep and raw9 (real
ARWs, macOS 27) run on a Mac.

**Before you push, run what CI will run, then push once.** Each push restarts a macOS run of several
minutes (a newer push cancels the older one, so a series of quick pushes keeps the runners busy and
the PR waiting). `git diff -z --name-only origin/main... | xargs -0 python3 Scripts/ci_changes.py` prints which
areas your change sets and the XCTest classes CI will pick (`xctest=`); run the matching local checks
above (Linux: the node fixtures, `Tests/web`, `make parity-test`, `Tests/linux-swift`; Mac: those
classes with `-only-testing`, `probe.sh smoke`), fix what fails, and push the finished change in one go.
CI's per-class pick follows names (a test file that names a type the change declares); main runs the
whole target, so a break that reaches a class only indirectly still shows there.
`bash Scripts/ci_local.sh` does all of that in one command (`--dry-run` lists the steps, `--probe` adds
the screen-owning probe smoke / screens and Skim in Safari), every step through `test_guard.py`, and
ends in one PASS / FAIL line. Who does what (Claude Code, Cursor, Grok through `Tools/agentloop`):
`docs/dev/WORK-SPLIT.md`.

## Running tests without disturbing the Mac

The probe's window and a UI test take the screen and the keyboard, disk images show in Finder, and
a loop that restarts its test never ends. So every run is bounded, alone, and cleans up; the
harness enforces it (`Scripts/test_guard.py`, `Tools/LuminaProbe/…/Guard.swift`), not the test.

- **Default runs are short and end.** `bash Scripts/probe.sh smoke` takes under a minute. Every
  suite has a wall-clock limit several times what it needs (120 to 600 s; `LUMINA_PROBE_LIMIT=<s>`
  changes it) and every scenario one of its own (180 s, or the `"deadline"` in its JSON;
  `LUMINA_SCENARIO_LIMIT=<s>` raises it). At a limit the run prints `FAIL … reached its limit`,
  stops and exits 3 (the probe) or 124 (the guard). The Node and WebKitGTK harnesses in `Tests/web`
  have theirs too (`LUMINA_WEB_LIMIT`).
- **Long runs are asked for by name.** `LUMINA_LONG=1` for `fuzz`, `fault`, `stress`, `consistency`,
  `all` and any scenario whose deadline is over 300 s; without it `probe.sh` says so and exits 2.
  `LUMINA_DISK_IMAGES=1` for scenarios that mount disk images (`fault`, `fuzz-app-card`,
  `card-sandbox-*`, `app-xmp-both`); without it they SKIP. Never start either for someone who did
  not ask for that run.
- **One screen-owning run at a time.** `~/LuminaEvidence/.screen.lock` (an `flock`, so a dead holder
  never keeps it). `probe.sh` takes it through the guard, `lumina-probe run` takes it itself when
  called directly, and a second run is refused at once with who holds it (exit 75;
  `LUMINA_LOCK_WAIT=<s>` waits instead). Never from parallel agents; never retried in a loop.
- **Nothing is left behind.** The guard runs the suite in its own process group and, however it
  ends (finished, limit, Ctrl-C, SIGTERM, the terminal closed), stops the group and detaches the
  disk images under the run's evidence folder. The probe does the same from inside: on its
  deadline, on a signal, or when the process that started it is gone, it kills its export worker,
  detaches the images it attached and exits. A guard that was itself killed -9 is cleaned up by
  the next guarded run.
- **No silent restarts.** A driver around the probe (a kill loop, a list of scenarios) runs under
  `python3 Scripts/test_guard.py run --name <name> --limit <seconds> [--screen] -- <command>`: a
  second copy with the same name is refused, the limit covers the whole loop, and a failed run is
  reported, not started again. No `while true`, no "wait until quiet, then run again".
- **Quiet.** The probe's window is invisible, never active, and swallows keys the page did not take
  (no alert sound). Disk images are off unless asked for.
- **The kill switch:** `bash Scripts/stop_tests.sh --off` stops everything and leaves
  `~/LuminaEvidence/.tests-off`. While that file exists nothing test-related starts: the guard, the
  probe and the UI tests refuse (exit 75). It is the user's: an agent never removes it, never works
  around it, and never starts a test by another route; it says what it wanted to run and stops.
  `--on` turns tests back on. `python3 Scripts/test_guard.py hook` is the same rule as a Claude Code
  PreToolUse hook for Bash.
- **Stop everything:** `bash Scripts/stop_tests.sh` (`--dry-run` lists; `python3 Scripts/test_guard.py
  status`). It freezes the drivers first, so nothing respawns, then stops probes, UI test runners,
  test builds of the app and listening test servers, detaches the probe's disk images (chosen by
  where the image file is, never by a mount point: a real card cannot match) and removes the
  tests' temp folders. It leaves `/Applications/Lumina.app` and `~/LuminaEvidence` alone and lists
  the Claude sessions open in a checkout: those can start tests again and only you can close them.

## The loop

hot/dev (`~/Library/Caches/com.lumina.dev/hot`, what Lumina Dev hot-reloads) moves only through the gate. Land first, verify
after: the gate is fast, the full checks run right after and revert what they break. Files: `~/LuminaEvidence/loop/`.
- **Show a page edit before it lands:** `bash Scripts/peek.sh` (2026-12-11) puts this checkout's page files, uncommitted ones too, into
  the running Lumina Dev in a second or two (syntax checked, nothing else); `--back` puts hot/dev's back. hot/dev does not move.
  Small changes: peek each one, land them together.
- **Land:** from your branch's worktree, all committed: `bash Scripts/land.sh --by <session id> --area <area>` (ask-line
  canvas dock-dnd bursts-faces pro-basics speed native; remembered per branch; hot/dev's own land.sh decides). Merges hot/dev
  in, then `page_bytes.py`, `trust_check.py`, `web_suites.sh --fixtures` (the suites the change selects + the design fixtures;
  only reds not in `loop/baseline.json` refuse, ask-speed never), fast-forwards hot/dev and pushes. Red: one `land: REFUSED <why>`.
  Others waiting in line land with it through one gate (`land_batch.py`; a red batch runs each member alone through just its red suites, refuses the ones red alone and lands the rest through one more gate; halves only when no member is red alone).
- **The gate runs what is new** (2026-12-14; `Scripts/gate_fresh.py`, `loop/gate/passed.json`): a suite that passed at an earlier commit
  (a gate's, refused ones too, or verify's) is not run again while no file changed since reaches it, so landing again after a
  refusal runs the fix's suites, not all of them. A suite red in `baseline.json` is left to verify. Design fixtures always run.
  Six browsers at once on a quiet Mac. `python3 Scripts/gate_fresh.py skip` in a worktree says what would be left out.
  Tests: `Tests/loop/gate_fresh_test.py`.
- **Verify's turn** (2026-12-08): after 5 landings or 2 h with no verified tip, the next free slot is verify's and landings
  wait for it (`verify/turn.json`, 50 min at most, one turn an hour). A run that spans a sleep is void, a dead run's record is
  cleared, and an unfinished tip is tried again by the heartbeat (twice). A Skim page change selects `stills-preview` at the gate.
- **Verify runs at normal priority, and its wait is not its time** (2026-12-14): its launchd agents are `Interactive`; any other
  `ProcessType` clamps all they start to a lower QoS, which nothing started can leave or see in its Darwin priority (`low_qos()`
  reads it from the CPU time). Clamped, ten timing suites were red twice at a commit whose own gate had passed them; a run that still
  finds itself clamped is unfinished instead of blaming a landing. Waiting for the suite lock is left out of its limit, and a run
  with no time left for its reruns or bisect is unfinished, nobody blamed.
- **Verify runs what is stale** (2026-12-08: the whole set is ~5,150 suite-seconds; one landing's files reach ~110 of
  213 suites, five landings' 157 to 202; `--all` at -j2 under a load of 12 never finished). A suite that passed at an earlier
  tip is not run again while no file changed since reaches it (the same map blame uses); a red, a new suite and a pass over
  36 h old run. A run cut short keeps its passes (`verify/fresh.json`), so the next try runs the rest (up to 6 tries while
  each proves suites). The whole set runs once a night from the heartbeat (01:00 to 06:00, `verify/whole.json`).
  `verify.py status` shows both; `verify.py seed SHA LOG` keeps an older run's passes. Tests: `Tests/loop/verify_rules_test.py` (`Fresh`).
- **Verify yields to landings** (2026-12-04): it takes the land slot only when no landing waits, and stops at once (back in its
  queue) when one starts waiting. Every guarded run holds `caffeinate -i` (no idle sleep) until its guard exits: the Mac's
  overnight sleep stretched every limit 3 to 15 times (`LUMINA_GUARD_AWAKE=0` leaves sleep alone).
- **One suite set on the Mac at a time** (2026-12-04): `web_suites.sh` runs under `test_guard --suites`, one shared lock for
  land gates, verify and every worker's own run; a second set waits (`LUMINA_SUITES_WAIT`, default 1 h; a gate 15 min), and
  at a 1-min load of 20 or more a set runs two browsers at once. Land batches have two lanes (`land_batch.lane`): video (land/…, branches naming video) and the rest. A landing holds the slot 30 min (more with others in its batch or a busy Mac), at most 45, a waiter waits 60.
  A gate red that ran out of time again alone is reported, never blamed on a branch.
- **Verify, then revert:** every hot/dev move runs `Scripts/verify.py` (`web_suites.sh --all`, the XCTest classes the range
  picks). A new red is re-run once (a flake only reported), bisected over hot/dev's tips to its landing, and that landing is
  reverted on hot/dev (`Lumina-Revert-Branch:` trailer), with a `revert` issue to the lander and `inbox/reverted-<sha8>.json`.
  A red an owner is already fixing goes into `baseline.json`'s `known` by hand (`{suite: {owner, since}}`): red to every gate,
  kept by verify, taken out by hand when the fix lands.
  Fix on your branch and land again: land.sh keeps your change over the revert by itself.
- **Pull work:** `python3 Scripts/issue.py list --area <area> --open` → `take ID --by <session>` → fix with a headless test
  → land → `issue.py done ID --sha <sha> --test <test>`. Found something: `issue.py add --area … --title … --steps …`.
- **On every hot/dev move:** launchd `com.lumina.loop.validator` (WatchPaths on the ref, no polling) queues one run (a newer
  push replaces a queued one): `test_guard --name validator --screen`, 60 min limit, own checkout
  (`~/Library/Caches/com.lumina.dev/validate`): `probe.sh smoke` + `screens` (invisible window; never Release Lumina, Skim
  or LUMINA_LONG), each `Tools/loop/metrics/*.sh OUTDIR` (writes `OUTDIR/<name>.json`: `prosim`, `speed`), the planner's
  newest held-out eval. Then a `scoreboard.jsonl` row (`python3 Scripts/scoreboard.py`), a `regression` issue per number
  worse than the last row beyond `scoreboard.TOLERANCE`, and `inbox/<sha8>.json` (verdict, lander, changes) for live-loop.
- **The agents follow hot/dev by themselves:** after every push (land.sh, a batch, verify.py's revert), on every kick and in the
  5-min heartbeat, `validator.py ensure` copies `loop/bin` from the hot checkout and reloads any launchd plist hot/dev's
  `validator.py` writes differently (`inbox/agents-reloaded-<time>-<who>.json`). Nobody runs `install` after a loop change.
- **Tinker rounds** (`com.lumina.loop.rounds`, owner-approved 2026-12-03; the dev Mac only, text only, never app users' asks):
  each change in `~/LuminaEvidence/asks` runs hot/dev's `Tools/ask-planner/round_watch.sh` once (≥ 50 rows, ≤ $5 a round,
  held-out asks refused, stops for good at $50 with `rounds/STOPPED`; log `loop/rounds.log`, notes in `loop/inbox`).
  Off: `touch ~/LuminaEvidence/loop/rounds.off` (or `.tests-off`).
- **SigLIP for Dev's image asks** (`com.lumina.siglip`, dev Mac only, never the app or the Release Core ML path): hot/dev's
  `Tools/vision-router/siglip_server.py` on 127.0.0.1:1236 from `~/LuminaEvidence/venv-siglip`, offline Hugging Face cache,
  KeepAlive, nice 10; log `loop/siglip.log`. The heartbeat asks `/health`; two misses restart it and leave
  `inbox/siglip-down-*` (once per 30 min). `python3 Scripts/validator.py siglip` checks it by hand.
- **Updating line (Lumina Dev):** from Update Now (⇧⌘R, or `notifyutil -p com.lumina.dev.updateNow`) or a watcher build
  until the page is drawn again, a thin moving line along the top and "updating · <sha8>" (`SetsDevBusyView`, `DevBusy`;
  a relaunched app shows it before its page draws); then the "updated" / "up to date" notice. Checked headlessly on the
  running app: `python3 Scripts/dev_busy_check.py` (on ≤ 100 ms after the poke, off after the reload, window shots in
  `~/LuminaEvidence/dev-busy/`; `--relaunch` for the next Swift landing).
- **Stop:** `bash Scripts/stop_tests.sh` stops a run and clears both queues; `--off` stops everything (nothing is queued while
  `.tests-off` exists). `python3 Scripts/validator.py status | uninstall | install`, `python3 Scripts/verify.py status`.

## Rules that bite

- **New reach needs a row in `docs/release/TRUST.md`.** A bridge op, entitlement, permission prompt, `NSWorkspace.shared.open`, URL in Swift, privacy-manifest reason or vendored file that the inventory doesn't list fails `Scripts/trust_check.py` (CI's `design handoff` job). It also fails on a networking API in app code, `NSLog` or `print` (log through `LuminaLog`, names and paths `.private`), a network call in `plumbing.js`, an unpinned Action and a Swift package.
- **The page's offline layers live in `SetsOffline.swift`** (content rules, the page's CSP, the no-WebRTC script). `Tests/web/webkit.py offline` reads them from that file and tries 32 ways out against a local listener; `app-offline` (in `probe.sh smoke`) checks them in WKWebView. A design that needs a new source (a font, a worker) is a change there, reviewed like an entitlement.

- **Don't edit `Lumina/Sets/Web/*.html|support.js|lumina-core-v4.js|lumina-v4-data.js|lumina-selftest.js|vendor` directly.** Edit the page in `design/handoff/`, then copy it over. `SetsPageBytesTests` and CI fail on drift.
- **`plumbing.js` supplies behaviour and data, never UI.** If the page can't show something, change the page.
- **The native read repeats the page's `onDir` and `readOne`.** `probe.sh contract` fails (`__lumina.drift()`) when a sync changes either: review the read in `plumbing.js`, then update `ONDIR` (`node Tests/web/plumbing-harness.mjs --hash` prints it). Parity with the page's own read is checked with `card-clock.json` in both modes.
- **Plumbing never replaces the page's `onScroll`.** The page's handler moves the time axis (`syncAx`), notes the scroll time its read uses to hold rebuilds, and narrows the window at rest; v8 broke when plumbing skipped it. `node Tests/web/plumbing-harness.mjs` checks the axis every frame, no rebuild under a moving scroll, tiles keeping the page's fade, and menu Undo after queued keys; `probe.sh scroll` reports the same on the Mac (`time axis off`, `grid rebuilt`, `tiles without their fade`, and `keys-spam`).
- **Cull rows are keyed by the page** (v0.05, CHANGES-v0.03 ask 11). `probe.sh scroll` still reports `rows out of place`; a sync that brings it back above 0 % on a Mac is a page change, not a plumbing patch.
- **Pixel parity is 0 px.** App-mode screens (`screens-*-app`, plumbing's test-only parity mode: the design's sample shoot and card) must match the prototype reference byte for byte. Both twins run with `"storageWrites": false`, because the page's "saved" label is browser-only. CSS tricks that change anti-aliasing are out; content-visibility was tried and rejected.
- **Ingest never reads a whole RAW, with one labelled exemption.** A head or a preview only (`largestRead` ≤ 16 MB, checked after every probe step). `SetsIngest.bytes` (the RAW's photosites for `LookSensor`, about 24 MB, read by the Debug-only `signals` pass when a preview has white) is counted apart as `sensorReads` / `largestSensorRead` (≤ `LookSensor.maxSites`). `SetsFaces` (faces, eyes, the fill) reads previews only; `SetsFacesTests` holds it.
- **The probe never touches a real card.** Fault tests use disk images, and the probe's card watcher only accepts its own images.
- **A disk image is a card to the app** (`volumeIsRemovable`), with or without DCIM: Save on one is refused "on the card". A scenario that needs the write itself on an image (case-sensitive, full) uses the probe's `nativeSidecar` step with `"guard": false`.
- **The probe refuses the page's `dragstart`.** A synthetic drag over a tile would start a real system drag: a drag image on the user's screen and a session that follows the real pointer.
- **ExFAT volume labels are at most 11 characters.** `hdiutil` reports a longer one as "Operation not permitted".
- **Probe runs need an awake display.** The probe holds the display awake itself. If runs stall for minutes, macOS is throttling the page process.
- **Personal data stays out of the repo:** golden data, fixtures and evidence live in `~/LuminaEvidence`.
- **macOS only** (Xcode 16.4+, Apple silicon, macOS 15+). Linux agents can run the node fixtures, `design_audit.py`, `Tests/web` (Chromium and the WebKitGTK sandbox: plumbing.js against the real page, not Cocoa or WKWebView) and `Tests/linux-swift` (the Foundation-only Swift; on Linux `FileManager.replaceItemAt` is broken, so the sandbox copy uses `rename(2)`).

## Parity (the Edit look vs Lightroom Classic)

The Edit step ships with the app (ruled 2026-10-01). `Tools/parity/criteria.json` (singles: per-slider
median ΔE2000 ≤ 2.0, p95 ≤ 4.0; combos ≤ 3.0 / 5.0 on the golden set) is a tracked target, not a
release gate: the numbers are reported, and nothing shipped says Edit matches Lightroom until they
hold. A change to the look is adopted only if it improves the unseen halves of the development
albums and the held-out set stays within a small tolerance (ruled 2026-10-01): per change at most
+0.05 median and +0.10 p95 ΔE2000 on the held-out set, and never more than +0.10 / +0.25 in total
above the 2026-10-01 baseline (2.32 / 7.82). A change that needs more than that is rejected; the
tolerance is the owner's to change. The full procedure is `Tools/parity/README.md`; the rules that bite:

- **The look string is the only Edit state** (`ev:+0.70 wb:5200/+3 con:+12 … crop:x,y,w,h/r`,
  `Lumina/Sets/Look/LookString.swift`). Edit v22 sends the core's `lookString` form (`cDark`,
  `vMid`, `hue_red`, `curve:~[[x,y],…]`, `wb:/+5`, `cropRatio`); `Look.parse` reads both and
  `LookStringTests.testThePagesLookStrings` holds strings copied from the core. Plumbing adds two things the
  page means but does not write (`macLook`): `wbref:K/T`, the as-shot pair the page's white balance
  rests on (its `wbK` / `wbTint`; the Mac applies the page's move to the decoder's own pair,
  `Look.WhiteBalance.resolved`), and `shp:40` when the look has no `shp` (the page's Sharpening rests
  at Lightroom's 40; the Mac's 0 is none). It also sends the page's chrome over the canvas box as
  `holes` (`canvasLayout`), which the canvas leaves see-through. Previews are `lumina://render/<rel>?look=&px=&seq=`, exports
  go through `SetsExport` `.look` items, sessions keep `look` per photo and `rowLook` per row. Looks
  are **never written to XMP**; handoff stays ratings only.
- **One maths, three copies.** A stage's transfer function lives in `LookMath.swift` (reference),
  `LookKernels.swift` (Metal, what renders) and `Tools/parity/lookmath.py` (numpy, what `fit.py`
  optimises). Change all three together; `LookPipelineTests` and `make parity-check` fail otherwise.
  Every stage stays monotonic on a grey ramp and keeps grey grey (white balance excepted); the ramp
  tests enforce it, so a coefficient the fit proposes can't break it silently.
- **Coefficients live in `rules-v1.json`, forms live in code.** `loop.sh` / `fit.py` edit only
  `coefficients` and `locked`. A locked stage is not touched to compensate for another.
- **Two kinds of Lightroom data, two uses.** The *sweep* (one slider from a neutral base) is the
  development set the fit may use. Lightroom Classic's plug-in makes it; Lightroom CC has none, so
  `Tools/parity/lr_cc_sweep.py presets` writes click-to-apply presets and `… ingest <exports>`
  names the JPEG exports from their embedded XMP (`presets --sweep 2` adds ten seeded three-slider
  combos, `--sweep 3` white balance per photo, because Lightroom CC ignores a preset that sets only
  Temperature or only Tint; the ingest also writes `<stem>__asshot.json` and the combos' JSON;
  `presets --sweep batch` is sweeps 4–13, one feature each, `ingest-sweeps` reads them back, the
  owner's steps are `docs/editing/prompts/SWEEPS-OWNER.md`). A CC preset resets neither crop, masks
  nor healing: the ingest refuses an export that carries one (sweep 13's own AI mask aside).
  Someone's *own edits* (`make parity-personal`,
  JPEG exports with "All metadata" + their RAWs) are a held-out acceptance set: measured, never
  fitted (ruled 2026-09-30). Both live in `~/LuminaEvidence`, never in the repo.
- **rawDevelop undoes lens shading with the camera's own numbers** (`LookLensShading`: Sony's
  `VignettingCorrParams`, applied in the decoder's linear space; coefficient `lensShading`).
  Lightroom's lens profile does the same from Adobe's tables; Core Image's decoder leaves it in.
- **rawDevelop ends with the camera profile** (`stages.profile`, `LookMath.profile`, kernel
  `lookProfile`, numpy `Tools/parity/profile_math.py`): the decoder runs with `boostAmount` 0 (Apple's
  linear output, none of its look) and the profile makes it Lightroom's Adobe Color in the form of
  an Adobe DCP: a baseline exposure, a 3×3 mix whose rows sum to 1, a hue/sat/val table in linear
  ProPhoto HSV (30 × 8 × 4, trilinear, hue wrapping, `valScale` 1 where sat is 0 so grey stays
  grey) and a 33-node monotone tone curve applied through RGBTone (the largest and smallest channel
  through the curve, the middle one keeps its place). Fitted 2026-11-12 by `profile_fit.py` from
  linear decodes to Lightroom's base exports (Death Valley tone set, portraits, the golden set; bad
  labels in `~/LuminaEvidence/profile/bad-refs.json` excluded; smoothness and a ridge toward the
  identity table; every 5th photo held out). Held-out mehendi 2.35 / 8.00 → 2.22 / 8.10, DV base
  1.05 / 3.13 → 0.76 / 2.88, portraits 1.28 / 5.29 → 0.92 / 4.87, sweep 1.43 / 5.02 → 1.25 / 5.02,
  DV unseen 1.54 / 5.53 → 1.32 / 5.44. The old base match (`LookMath.baseMatch`, `base*`) runs only
  when a rules file has no `profile` stage. Every slider stage sits on this base: when it changes,
  refit the stages, and adopt a stage's refit only if the held-out set agrees, within the tolerance
  above (a fit that helps the sweep and hurts the held-out set overfitted; that has happened three
  times, the last a tone refit on the profile base: DV unseen 1.32 → 1.23 but p95 5.44 → 5.60 and
  mehendi 8.12). Open: the `camera` stage (`prof:camera`, Creative Styles) was fitted on the old
  base and needs a refit on the profile (`camera_fit.py`); DSC06707's highlight hue.
- **White balance uses the same curve**: per-channel scene gains (Temperature moves red and blue and
  holds green, as Lightroom does; Tint has its own red and blue strengths), each channel through the
  tone curve, so a cast is full strength in the shadows and fades toward white.
- **Highlights and Shadows are relative to the photo.** Tone is a local exposure through the same
  curve, with masks and strengths read from the photo's anchor (`LookMath.ToneAnchor`: log-mean
  luma, spread of log2 luma, share of pixels above L* 80, and `high`, the 95th percentile of luma;
  measured once per file on a 256 px develop by `LookPipeline.toneAnchor`, pushed through exposure,
  and carried by every `Developed`, base, tile region and export so the tiers stay identical). On
  156 photos Lightroom moves the same pixel value by +3 to +58 L* at Shadows +100 depending on the
  photo; those numbers explain most of it. The Shadows mask is placed against the photo's bright
  end (`shadowsHighAdapt`, `highCentre`), the Highlights mask against its mean: fitted on landscapes
  and people together (2026-10-01), where the mean alone failed on dark, high-contrast photos.
  A synthetic image or flat patch gets `ToneAnchor.reference`.
  Measured on all six positions (±50 included, 156 photos): Lightroom is linear in the slider
  (fitted powers 0.97 / 1.09), and one brightness curve per photo explains its Shadows almost
  entirely (0.14 stops rms left); a blurred base adds nothing, so `radiusFraction` stays near 0.
  What is left is predicting that curve from the photo.
- **Contrast's form is right; only its numbers were fitted.** Applied to Lightroom's own base
  export, the two-sided power curve reproduces its Contrast ±25 / ±50 at 0.86 / 2.81, the same as
  a scene-referred or a two-lobe form (leave-one-photo-out 0.91 / 3.88 for all three), per channel
  (`lumaMix` 0). What is left of Contrast's error in a render comes from the base it is applied to.
- **Colour grading is the `grade` stage, after the mixer** (2026-12-06, `docs/editing/COLOUR-GRADING.md`
  step 1; keys `grade.<sh|mid|hi|all>.<h|s|l>`, `grade.blend`, `grade.bal`, `grade.rel`, `grade.lift`,
  `grade.skin`, Skim's names). In Oklab: the wheels' (a, b) offsets by three region weights that sum
  to 1, times an envelope that is 0 at black and white, so hue and amount never change L and black
  is raised only by `grade.lift`; lightness is one monotone curve through the regions' centres; skin
  hues keep to their line; a colour carried to the gamut's edge rolls off before it and is never
  clamped. `grade.rel:1` puts the regions at the photo's own tones (`ToneAnchor.tones`, carried with
  the anchor by every `Developed`). Unfitted first numbers, not inside masks. Its page control is Edit's Grade
  section, in Debug builds only until the stage is fitted (`gradeOn`): a tone strip that pictures the
  grade (`LuminaCore.gradeStrip`, the stage's maths on greys, a fourth copy the core's fixtures hold
  equal to `rules-v1.json` and to the numpy copy), a drag on it toward a colour, wheels behind one line.
  Its fit is `Tools/parity/grade_fit.py` on sweep 6 (Lightroom's base export → its graded export,
  held-out photos decide; `--consistency` measures fixed against relative regions on any shoot,
  `--quality` skin against the preferred skin colour, the lightness a tint is seen to add, and hue
  held through an exposure sweep).
  Its canvas probe is `probe.sh scenarios edit-grade` (drags, the first frame with the stage in the
  graph, canvas against export); `edit-grade-page` drags the page's own strip with the mouse.
- **Vibrance is not Saturation with a mask.** Measured on Lightroom's own exports: above 0 it adds
  most to dull colours, still a share (`vibranceFloor`) to vivid ones, and about a fifth as much to
  skin hues (a narrow band, `skinHue` / `skinWidth` / `skinProtect`); below 0 it takes colour away
  on every hue, faster than it adds it (`vibranceDownPerUnit`). The stage is fitted on Lightroom's
  base export → Lightroom's slider export, so it does not depend on Lumina's base.
- **Exposure is a gain on the sensor data, through the camera profile** (2026-11-12). With a
  `profile` stage the RAW develops linear (`Developed.linear`) and the profile runs first in the
  look, with the look's Exposure added to its own exposure: one stop per unit, nothing fitted
  (sweep 1: 1.31 / 5.23 → 0.99 / 4.76; `Tools/parity/exposure_fit.py`). Every place that rebuilds a
  `Developed` from cached parts (canvas bases, region tiles, the settled zoom, lumina-render's
  cache) must carry `linear`, or that frame renders without the profile. A JPEG stand-in, a
  synthetic image and a mask's look keep the toned form (`LookMath.exposure`: per channel
  G·y / (1 + (G − 1)·y/white), G = 2^(ev · stopsPerUnit)).
- **Past white the hue stays** (`outputTransform.mapper: hueClamp`, 2026-11-13). Exposure on the sensor
  data pushes bright colours past 1; the per-channel clamp turned them toward orange and yellow in
  hard bands. `LookMath.hueClamp` (kernel `lookHueClamp`, numpy `hue_clamp`) is the clamp inside
  white and, past it, the profile's RGBTone rule in perceptual space (largest channel to 1, smallest
  to min(itself, 1), middle kept between them). Lightroom's Exposure sweep, pixels past white: +1
  1.33 / 4.11 → 0.46 / 2.04, +2 1.09 / 3.97 → 0.93 / 2.10; held-out mehendi 2.18 / 7.51 → 2.18 / 7.47.
  Roll-offs on the gain itself all lost to the plain gain (they dim the midtones), so the gain stays.
- **Highlights gives colour back, up to a limit** (`tone.highlightsChromaSatMax` 0.5, 2026-12-06). The chroma term of
  2026-11-12 was capped only at a channel reaching 0, so Highlights −70 took a bright pale green (a dress in window
  light) to pure green. The cap is now the lowest channel at half the luma; a colour already past it is left alone.
  Against the owner's exports (`auto_fit.py`'s subsets, not the full `parity-personal` run): 51 held-out edits with
  basic sliders 1.97 / 6.50 → 1.97 / 6.50, 85 edits of ten other shoots 2.95 / 7.47 → 2.95 / 7.42, photos with neon
  patches 3 → 0.
- **Auto is the owner's recipe, read from the preview** (`autoLook` in lumina-core, `Tools/parity/auto_fit.py`,
  2026-12-06). Their finished edits are one recipe: white balance as shot, Highlights down, Shadows up, Blacks down,
  Whites +13, Contrast +6, Vibrance +15, a small Exposure move. Auto sets no white balance; Highlights, Shadows, Blacks
  and Exposure each follow one percentile of the preview (fitted leaving one capture day out; the mehendi day is never
  fitted). With the owner's Exposure the recipe is within 0.3 to 0.5 ΔE of their own sliders; Exposure is what is left
  (about a quarter stop; faces, saliency and skin were measured and add nothing). Evidence: `~/LuminaEvidence/auto`.
- **In the app Auto reads the RAW, not the camera's JPEG** (`lumina.auto`, bridge op `auto`, `SetsAuto`, 2026-12-07).
  The photo is developed at 256 px with no look (`LookPipeline.autoStats`) and the rules' `auto` stage
  (`LookMath.autoLook`: per slider a base + coefficient × stat, inside min … max) gives the same seven sliders, still
  no white balance. Lightroom's Auto reads its render of the RAW too. Against the owner's exports: ten shoots, leave one
  day out, 3.96 / 10.66 → 3.96 / 9.54 with the spread of mean ΔL* 7.1 → 5.4; held-out 4.38 / 10.03 → 3.88 / 9.49. The
  page's `autoRecipe` prefers it; lumina-core's `autoLook` on the preview stays for the web preview, a JPEG, and a RAW
  the Mac can't develop. `auto` is not in `order` and no render reads it; `fit.py` / `loop.sh` leave it alone;
  `auto_fit.py fit --source base --rules-out` writes it, `lumina-render auto` runs the app's code on files, and
  `LookMathTests.testAutoStatsAndLook`, `test_auto.py` and lumina-core's test hold one formula picture to one set of numbers.
- **Auto follows the shoot** (per-shoot carry, 2026-12-07; lumina-core `autoCarry` / `autoAdd`, Edit's `carried`). The photos of
  the shoot the owner finished by hand (a look with four or more of Auto's seven sliders set, not an untouched Auto, not a
  scene's copy; the nearest eight on each side) each give look − Auto's recipe for that photo; the next Auto adds their weighted
  median (weight e^(−d / 5), d = finished photos away) × W / (W + 1). It is the page's: nothing native, nothing stored, read
  from the looks as they are; the footer says `follows N edits here`. Replayed on the owner's edits in capture order
  (`auto_fit.py carry`, recipe fitted on the other days): Exposure off by 0.29 → 0.19 stops, Whites 14.9 → 9.7, Blacks
  5.6 → 5.3, Contrast 1.6 → 1.7, the rest unchanged; held-out day Exposure 0.19 → 0.14, Highlights 15.3 → 13.8, Shadows
  15.4 → 11.4, and in pixels against the owner's exports there (`auto_fit.py pixels`, 50 edits) 3.88 / 9.49 → 3.40 / 8.37
  (their own sliders: 2.00 / 6.51). A mean instead of the median let one odd edit move Contrast and Vibrance; learning from the first few
  photos only and then freezing lost to carrying from every finished photo.
- **The carry weighs by light** (2026-12-07; lumina-core `lightValue`, `CARRY_LIGHT` 1; `auto_fit.py carry|three|pixels --exif`). A
  finished photo taken in other light counts as further away: one photo per stop of light value (aperture, shutter and ISO
  from the file, exiftool's LightValue; the page's photo carries it as `lv`), so in a shoot that moves between sun and shade
  the edits made in this light lead. Small: the same replay gives Highlights 8.0 → 7.8, Shadows 8.9 → 8.8 on the other days
  and 13.8 → 13.0, 11.4 → 11.0, Whites 9.0 → 8.8 on the held-out day; Exposure, the three's replay and the held-out pixels do
  not move (3.40 / 8.37 → 3.41 / 8.43; the three 2.84 / 7.33 → 2.76 / 7.41). Measured and rejected: EXIF as an input to the
  recipe (ISO, light value, brightness value, exposure compensation, shutter, aperture, one at a time and together). Light
  value tracks what Auto misses within the fitted days (Whites r = +0.66, Exposure +0.48) but not on a new shoot: Whites
  14.9 → 12.2 on the other days, 10.4 → 13.5 held out, and nothing once the carry runs. Exposure compensation: r = +0.01
  within a day.
- **Hold A is Auto's three** (2026-12-07; Edit's `autoDown` / `autoThree` / `autoUp`, on the Variations view V already has). A tap
  is Auto as before (applied on the press; on a photo Auto already set, the tap undoes it on the way up). Held past 280 ms: darker,
  Auto, brighter (Exposure ∓ 0.30 on Auto with the carry), ← → or the pointer, let go to take one, esc closes. A side pick is the
  owner's finish (no tag), so the carry learns from it; A again still undoes the whole Auto. Why Exposure only: after the carry the
  owner's edits differ from Auto slider by slider with nothing shared between sliders (every correlation under 0.35), and Exposure
  is the one that shows. Replayed as a workflow where no slider is ever touched, only the nearest of the three taken
  (`auto_fit.py three`): Exposure off by 0.28 → 0.10 stops on the other shoots (0.25 and 0.30 tie, wider or narrower loses), 0.19
  → 0.08 held out, Auto itself the pick about half the time; held-out pixels 3.88 / 9.49 → 2.84 / 7.33.
- **What is changed after Auto is remembered** (2026-12-07; lumina-core `autoWas` / `autoWasOf` / `autoLog`, Edit's `setLook` and
  `autoLog()`). An untouched Auto is the tag `auto`. The first change after it turns the tag into `auto>ev,hl,sh,wh,bl,con,vib`
  (what Auto set, with the carry) and a pick from Auto's three adds `;pick=1` or `;pick=-1`; later changes keep it; reset, a
  scene's copy and an explicit tag replace it. It rides on the tags, so it is saved, undone and redone with the look, and
  nothing new is stored or sent. `autoLog(looks, tags)` reads a shoot: Autos kept as set, Autos changed, the three's picks,
  and per slider the mean move and the mean signed move from what Auto set. Its way out is Help ▸ Save Auto Log…
  (`luminaCommand('autoLog')`, Sets' `autoLogSave`): one `lumina-auto-log.json` through the download panel the page's other
  files use (per row: the file inside the opened folder, the camera's ISO, shutter and aperture, what Auto set, the seven
  sliders now, the pick); nothing is sent and no bridge op was added. `python3 Tools/parity/auto_fit.py log <files…>` reads
  them: kept rate, the three's picks, per slider how far and which way Auto was moved. The carry is unchanged: an `auto>`
  photo is a finished photo, as an untagged one was. It counts from the build that has it; earlier edits carry no record.
- **Criteria are edited only by a human.** `criteria.json` and `golden.json` never change inside the
  loop. Changing the golden set means a new sweep and every stage unlocked.
- **Add a golden image:** copy the ARW to `~/LuminaEvidence/parity/golden/`, run
  `python3 Tools/parity/golden.py add <arw> --tag <category>`, re-run the Lightroom sweep for it (the
  plug-in skips files that exist), `python3 Tools/parity/import_refs.py ~/LuminaEvidence/parity/refs`.
- **Re-run a stage:** `make parity STAGE=<id>` (report in `Tools/parity/report/<date>-<id>/`, heatmaps
  in `~/LuminaEvidence/parity/report/`); `bash Tools/parity/loop.sh <id>` to fit, verify and lock.
- **Photos stay out of the repo:** references, renders and heatmaps live in `~/LuminaEvidence/parity`;
  only `golden.json` (metadata), `rules-v1.json` and the numbers-only reports are committed.
- **Structure only from RapidRAW / darktable** (AGPL/GPL): ideas, cited in a comment, never code.
- **The Edit canvas schedule is `LookCanvasSchedule`** (Foundation only, tested on Linux): two tiers
  (`small`, a quarter of the canvas on each edge, while a slider is dragged; `base` at full quality on
  drag end, a keystroke, or 120 ms idle; during a drag idle means max(120 ms, 1.5 × the gap between
  the drag's last two looks), at most 360 ms, so a slow drag on a whole-number slider (looks about
  110 ms apart) gets no rest render in the middle while a real pause still does), latest wins (one render in flight, the next display refresh
  takes the newest value), and a sequence number per render (presented only if newer than the last
  presented). Histogram and clipping are computed on rest renders only. Session writes debounce at
  500 ms after the last change. Bases are keyed by (rel, decoder version, crop, rotation, canvas size,
  `nr`), pinned for the photo on the canvas, at most 3 photos and 300 MB resident, LRU-evicted.
  Bases, prefetch, region tiles and the rest histogram render on their own CIContext (same Metal
  device), never on the drawable's; the neighbours' prefetch waits until the current photo's base
  is on screen and holds during a drag or a loupe refinement. "Dropped" in `probe.sh edit` counts
  missed presents: refreshes that passed while a look had been waiting since before them, i.e.
  vsyncs skipped between display-link ticks (≥ 1.75 frames apart) with a look waiting, plus ticks
  where a waiting look sat behind a render still in flight. A ProMotion panel stretching a frame
  with nothing new to show is its cadence, not a miss (traced as an idle gap). A look the page
  emitted before a skipped refresh but that arrived only after the gap (the main thread was held,
  so its message waited too) counts the refreshes after it was emitted. `lumina.edit.stats().trace` (`LookTrace`) ties a miss to what ran then.
  Region requests take their numbers from `LookRegionTiles.nextSeq()`, so callers can't starve
  each other.

- **A photo opens on its embedded JPEG, then the RAW.** `canvasEnter` carries the photo, its look
  and the page's `seq` for it; plumbing holds later looks (`ed.late`) until the Mac has answered, so
  none lands without a photo. The canvas asks for the embedded JPEG as bases (`LookBases` with
  `previewOnly`, on the warm context's queue) together with the RAW's, draws the stand-in at once,
  and draws the same look again on the RAW base when it lands (`LookCanvasSchedule.again`: the
  newest look and its page `seq` stay). `luminaPresented(seq)` is sent for the RAW frame, not the
  stand-in's, so the footer's "rendering…" means the RAW is still coming. Only a photo's first base
  gets a stand-in; a new size or crop waits on its own base. A RAW that fails keeps the JPEG on the
  canvas, is tried again after 1 s and 4 s, and the facts line says `can't develop <file> (<why>)`
  (`· retrying` until the last try). A photo the Mac can't enter is answered at once with
  `can't show <file> · <why>`. The page never draws its own preview on the native path:
  `lumina.preview` answers null there, never false. `probe.sh edit` starts with
  `edit-first-entry.json` (the page's own ⌘3, the first entry after launch).

- **Stage programs are compiled before the drag that needs them (`LookWarmPlan`).** `LookPipeline.apply`
  leaves a stage at reset out of the graph (`Look.runs`), and Core Image fuses the stages that run
  into one Metal program per *set* of stages, compiled on the rendering thread the first time the set
  renders: 11 to 47 ms on the main thread with Metal's on-disk cache cold (the first launch after an
  update that changed a kernel, or a set never rendered on this Mac), about 1 ms after. Measured: the
  cost is per set of stages, not per kernel or slider value; compiled programs are shared by every
  CIContext on the device; a 16 px corner of the graph does not warm the blur stages; an intermediate
  between stages does not make programs independent of the set and costs 1 to 3 ms per `base` frame.
  So once the photo's base is on screen and the canvas is idle (the prefetch's condition), the
  controller renders, on its own queue and its own CIContext, into an offscreen texture of the
  drawable's size and format, the look on the canvas and that look with each stage switched (on if
  at reset, off if it runs): every set one slider can reach, both tiers, `small` first. It repeats
  when the look at rest runs another set, holds during a drag, and never touches the drawable's
  context. The canvas's graph is built in one place (`LookCanvasController.compose`) for both. A look
  two stages away (a pasted look) compiles on its first frame as before. `stats().warm` and
  `stats().firstRenders` (the main-thread time of the drawable's first render of each set) report it;
  `LUMINA_CANVAS_WARM=0` turns it off and `LUMINA_KERNEL_SALT=<word>` compiles every kernel under a
  salted name so nothing is cached (both for `probe.sh edit-cold`, never set in the app).

## RAW 9

Apple's RAW decoder version 9 (`CIRAWFilter`, macOS 27: a tiled Core ML demosaic + denoise, per
body, on the Neural Engine) is the best development Lumina can run for Sony files and the only
model besides Vision and the fitted slider stages. It is used wherever it improves the picture and
never where the user is waiting. The rules live in `LookRawPolicy` (tiers, gating, memory) and
`LookDecoderProbe` (the capability map); the tests hold them:

- **Capability map.** On each shoot open, `plumbing.js` names one RAW per body; the bridge measures
  `supportedDecoderVersions`, whether 9 is present and the fastest version (a 512 px proof per
  version, at `.utility`) and keeps it in the shoot's `Lumina.json` header (`LookShootHeader`, next
  to `session.json`). The facts line shows `raw 9: yes/no`. RAW 9 is found by number, so the app
  builds against the macOS 15 SDK and simply reports `no` there.
- **Tiers, by what the user is doing.** Cull: the embedded JPEG only, never a RAW decode. Edit
  canvas: the fastest version (RAW 8) at canvas size for `base` and `small`, so sliders stay under a
  frame. Loupe (100 % with G held): the pinned version (RAW 9 when present) on the visible region
  only, as 512 × 512 tiles covering the region plus one tile of margin, cached per (rel, region,
  look-independent) so panning reuses them; `raw 9 · region` in the facts line, `refining…` only if
  the first tile takes more than 150 ms. Zoomed canvas at rest (sharp at rest, `ensureDetail`): once a
  pinch or pan rests where `base` would be magnified past 1.1×, the visible part is developed again
  as region tiles with the pinned version at the smallest develop scale that gives the zoom's detail
  (100 %, ½ or ¼, `LookRawPolicy.detailScale`; the pan margin dropped, then the scale, when the tiles
  would take over 80 % of the tile cache), deferred and held like the loupe and superseded by the
  next zoom. The rest render draws it wherever it covers the view; the stages see the whole
  picture (`Developed.frame`), so its blurs and vignette match `base` and the export. The frames of
  the next pinch or pan resample the look on it, rendered once into a texture (`detail`), over the
  settled look. `stats()`: `lastSharpMs`, `detailScale`, `detailFrames`; `probe.sh zoom` measures it.
  Export: the pinned version at full size, `cacheIntermediates`
  off, a 512 MB memory target on 8 GB, serial; the result block names the decoder used.
- **Fallback per file, not per shoot.** A RAW 9 error, or more than 8 s at export size, re-renders
  that file once with the previous version, silently, and logs it (`SetsLookExport.Outcome`,
  `LookCanvasController.onDecoderFallback`).
- **Facts from the model.** When a RAW 9 region exists, its sharpness (Laplacian variance) and
  clipping come from the tiles, not the JPEG: `facts.source: "raw9-region" | "jpeg"` through
  `luminaEditStats`; the page updates the tile's flag words (the page's job; DESIGN-ASKS Prompt 1's addendum has the spec).
- **Thermal and battery.** Region tiles run at `.userInitiated`, export at `.utility`. At
  `thermalState == .serious` or in Low Power Mode, region refinement waits 400 ms of stillness and
  export adds the footer fact `raw 9 · slowed by thermal state`. Never disabled, only deferred.
- **Memory.** Region tiles have their own 150 MB cache, evicted before any base texture. Under memory
  pressure: tiles first, then the neighbours' bases, never the current photo's base.
- **Denoise.** One look key, `nr` (Detail ▸ Denoise), −100 … 100 around what the decoder itself does for the
  file, which follows the ISO (2026-12-07; `LookMath.denoiseAmount`, `Tools/parity/denoise_fit.py`). 0 or unset is the
  decoder's own amount. +N takes N % of the noise still there away: amount = own + (1 − own) · (1 − (1 − N/100)^(1/γ)),
  γ per decoder in `rules-v1.json` (`rawDevelop.nrGamma8` 0.84, `nrGamma9` 1.24; `nrGamma` for any other). −N gives
  grain back: amount = own · (1 − N/100). Applied identically to `base`, region tiles and export, so the canvas
  (RAW 8) and the export (RAW 9) move by the same share. Why: the decoders' own amounts differ (α7 III, RAW 8: 0 below
  ISO 640, 0.33 at 800, 0.57 at 1600, 0.72 at 12800; RAW 9: 0.02 to ISO 1600, 0.10 at 3200, 0.33 at 12800;
  `lumina-render noise`), so the old meaning (0 … 100 = the raw amount) made 1 … 56 at ISO 1600 noisier than 0 on the
  canvas and cleaner on the export. Measured on 7 RAWs at ISO 1600 … 12800 (`plan --levels nr`, `check`; noise = luma
  spread in the flattest blocks at 100 %, the floor at full taken out): +25 / +50 / +75 leave 0.82 / 0.51 / 0.18 on
  RAW 8 and 0.77 / 0.52 / 0.26 on RAW 9; −100 is 1.95× and 1.26× the noise; the busiest blocks keep 97 % of their
  spread at +100. Auto sets none: at the owner's export size (2048 px) the decoders' own amounts already leave less
  noise than their Lightroom exports (0.72× on RAW 8, 0.88× on RAW 9 at ISO ≥ 1600; Lightroom: luminance 0, colour 25).
  A look saved before this with `nr:N` reads as +N. Colour noise reduction has no key (RAW 9 offers none; RAW 8 runs
  its own 0.5). The three copies: `LookMath.denoiseAmount`, `denoise_fit.denoise_amount`, and the tests
  `LookMathTests.testDenoiseAmount` / `test_denoise.py` hold the same numbers. The page hides colour NR, detail and
  moiré while RAW 9 is active (they have no effect) and shows them when it isn't (`lumina.edit.facts().raw9`).
- **The pin rule.** The decoder version is pinned per shoot in `Lumina.json` on first open (the newest
  any body offers). Reopening renders with the pinned version even after a macOS update adds a newer
  one; the facts line offers `decoder N pinned · update shoot` (`luminaFacts.note`) and
  `lumina.edit.updateDecoder()` moves the pin on purpose. The parity run happens once per decoder version present
  (`make parity DECODER=9`, labels `-raw9`), and `probe.sh raw9` reports region tiles vs the export
  at the same region per version (median ΔE ≤ 0.5).

## History

Everything before the Sets rebuild (the P0/Elastic SwiftUI UI, its harness and lints, the Swift
`CullCore` port, AutoDevelop) was removed in the Phase 6 cleanup and lives in git history before it.
Auto for the beta is `lumina-core`'s own; the Swift AutoDevelop is parked, to be revisited after beta.
