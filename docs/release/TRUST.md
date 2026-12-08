# Lumina: trust model

This is the list of what Lumina promises the people who use it, how each promise is held, and
everything the app can reach. `python3 Scripts/trust_check.py` compares the inventory below with
the code on every pull request (the `design handoff` job). A change that adds anything the
inventory lists (a bridge op, an entitlement, a permission prompt, a place the app sends the user,
a URL in the code, a dependency) fails until a row is added here. That row is the review.

The README's "Trust, and how to check it" section and [PRIVACY.md](PRIVACY.md) are the versions for users. `THREAT-MODEL.md` keeps
the findings and how they were fixed.

## Who this is for

- **Professional photographers.** Client shoots under NDA, people who must not be identified,
  locations that must not be published, copyright that has to travel with the file. They need to
  know that nothing reaches the network, what stays on the Mac, and what an exported file says.
- **Everyone else.** Their photos are personal. They need the same promises in plainer words, and
  no surprises from a card someone handed them.

## Promises

Status: **holds** (enforced and tested on every pull request), **holds, Mac check in CI** (the
check runs on the macOS runner, not on Linux), or **open** (not yet true; the task is named).

| # | Promise | How it is held | Checked by | Status |
|---|---|---|---|---|
| I1 | Originals are never changed, moved or deleted. | The bridge has no op that writes a RAW. Sidecars only, `.xmp` inside the opened folder beside a RAW, never on a card or removable volume (`SetsFileOps.writeSidecar`). Stars (`xmp:Rating`) and colour labels (`xmp:Label`) go into that sidecar; the copy step's rename and credits (`CopyMeta`, creator, copyright, contact) touch only a copy's own sidecar and refuse a file inside a source or on a card. | `SetsSidecarTests`, `SetsTrustTests`, `CopyMetaTests`, `probe.sh fault` | holds |
| I2 | A sidecar is never lost or written from stale text. | `.lumina-bak` before any replace; atomic write, fsync, read back; the write carries the hash of the text it merged and is refused if the file changed (Lightroom wrote it). | `SetsSidecarTests`, `app-xmp-changed-since-open` | holds |
| I3 | An export never loses a file. | Exports go to a folder the user picks, never the card or the source folder; each file is written atomically and read back, a file already there is kept as `.lumina-bak` first, and a journal lets an interrupted export be cleaned up on the next launch. | `SetsFileOpsTests`, `fault-kill-mid-handoff` | holds |
| I4 | The app reaches only what the user picked, and reads AirDrop's landing site. | App Sandbox; `files.user-selected.read-write` and security-scoped bookmarks; `files.downloads.read-only` (the real ~/Downloads, read only, for Watch Downloads and Skim's live AirDrop); nothing else. | `probe.sh sandbox smoke`, preflight | holds, Mac check in CI |
| I5 | Nothing leaves the Mac. | No networking code in the app (checked below; Debug builds alone have seven loopback ops, `askModel`, `askLocate`, `askSee`, `askIndex`, `askAges`, `askPlanLoRA` and `askPlanWarm`, and `LUMINA_ASK_SIGLIP=server` sends `askSiglip` / `askMatch` to the research server instead of the bundled models). The ask line's image match runs in-process: SigLIP 2 as two Core ML models in the bundle (below), nothing downloaded, no model loaded at launch. The page: content rules block every load but `lumina:` `blob:` `data:` `about:`; a Content-Security-Policy on every page file; WebRTC removed in every frame (`SetsOffline`); navigation only to `lumina://`; a clicked link goes to the user's browser or mail app only if `SetsExternalLinks` names it. | `Tests/web/webkit.py offline` (32 ways out against a local listener), `app-offline` (WKWebView), `SetsOfflineTests`, `SetsExternalLinksTests`, `trust_check.py` | holds; the system does not enforce it while `network.client` is on (D2) |
| I6 | What Lumina keeps is listed and removable. | Files below; File ▸ Remove Working Files. Sessions are capped in size; a shoot id from the page can't name a folder outside the store. | `SetsShootStoreTests`, `SetsWorkingFilesTests` | holds |
| I7 | An exported file says only what the photographer would expect. | Rendered exports carry an allowlist from the RAW (capture time, camera, lens, exposure, artist, copyright, IPTC credit and caption); never location, serial numbers, maker notes or orientation (`SetsExportMetadata`). Looks are never written to XMP. | `SetsExportMetadataTests`, `SetsLookExportTests.testExportMetadataIsTheAllowlist` | holds, Mac check in CI |
| I8 | Logs carry no file names, folder names or paths in clear. | One log (`LuminaLog`, `os.Logger`); names, paths and error texts are private. `NSLog` and `print` are refused in app code. The local failure report (`reports/`, roadmap P4) names a file, never its folder, unless the user turns on `reportPaths`; it is copied or shown only after a click in Settings and never sent. | `trust_check.py`, `SetsFailureReportTests` | holds |
| I9 | What ships is what was reviewed. | Page files byte for byte; React and Babel vendored and pinned by hash; no Swift packages; Actions pinned by commit; a design sync prints every new network or bridge call; releases signed from one Mac. | CI page check, `SetsPageBytesTests`, `trust_check.py`, preflight | holds |
| I10 | A bad file can't crash the app or reach outside the opened folders. | Bounded inputs (sidecar size, listing size, session size, numbers clamped), links inside a shoot can't lead out, the page reloads at most three times. Apple's decoders run in the app process, inside the sandbox. | `SetsIngestBoundsTests`, `SetsIngestLinksTests`, `SetsBridgeOpsTests`, Q4 hostile-input runs | holds for the tested inputs; Q1 to Q5 stress runs open |

## What Lumina does not protect against

- Another program running as the same user. It can read the photos and the container already.
- Someone with the Mac unlocked. The container is not encrypted beyond FileVault.
- A compromised page using the bridge as designed: it could write sidecars into the opened
  folders, put an export where the user picks, or fill the bug-report draft with text. It can't
  write anything else, read outside the opened folders, delete outside the container, or send
  anything; the user still has to press Send on a mail draft.
- Apple's own channels: crash logs shared with developers if the user allows it, and a
  sysdiagnose the user sends (Lumina's names and paths are private there).
- While D2 is open, a WebKit bug that bypasses all three page layers. The native UI (no network
  entitlement) is the fix that makes the system enforce I5.

## Adding something

Each row of the inventory answers "what can this reach, and why". When you add:

- **a bridge op**: validate every field (`SetsNumber`, the shoot id rule, paths through
  `resolve`), bound its sizes, add a row and a `SetsBridgeOpsTests` case;
- **an entitlement or a permission prompt** (camera, Photos, USB for a phone import): a threat
  review in `THREAT-MODEL.md`, the README's section, the App Store privacy answers, and a row;
- **a place the app sends the user**: `SetsExternalLinks`, its tests, and a row;
- **a file the app writes**: the files table, and Remove Working Files if it is in the container;
- **a log line**: `LuminaLog`, with `privacy: .private` on anything a user named;
- **a dependency or vendored file**: pinned by hash, licence in `THIRD-PARTY-NOTICES.txt`, a row;
- **a model**: Core ML only, loaded from the bundle on first use and never at launch, dropped on memory pressure (or not held), its weights outside the repo unless the owner rules otherwise (Beat This! small, 4.6 MB, is vendored in `Models/`; `Scripts/embed_ask_models.sh` compiles each in), a row under Bundled models, its licence in `THIRD-PARTY-NOTICES.txt` and a test case (`SetsAskMatchTests`, `SkimBeatsTests`).

## Inventory

Checked by `Scripts/trust_check.py`: the first column of each table below must match the code
exactly (add or remove rows with the code).

### Entitlements

Keys in `Config/Lumina-Sets.entitlements` (what ships), `Config/Lumina-Sets-Debug.entitlements` (Debug builds: the same plus the USB key) and `Config/Lumina.entitlements`.

| Key | Why | Reaches |
|---|---|---|
| `com.apple.security.app-sandbox` | The sandbox. | Limits everything else to the rows here. |
| `com.apple.security.files.user-selected.read-write` | The folders the user picks: read RAWs, write sidecars and exports. | Only folders chosen in an Open or Save panel. |
| `com.apple.security.files.bookmarks.app-scope` | Open Recent. | The same folders, after a relaunch. |
| `com.apple.security.files.downloads.read-only` | AirDrop lands in ~/Downloads: Watch Downloads (Phone photos) and Skim's live AirDrop start there with no panel (ruled 2026-12-03). | The user's ~/Downloads, read only: listed and its arrivals read; nothing in it is moved, renamed or written (the system refuses a write). A folder chosen through "change…" is a user-selected folder and wins. Only in `Lumina-Sets.entitlements`. |
| `com.apple.security.network.client` | WebKit does not start in a sandboxed app without it (measured 2026-10-01). Only in `Lumina-Sets.entitlements`. | Outgoing connections. Lumina makes none; the page is held by I5. Decision D2. |
| `com.apple.security.device.usb` | Tether iPhone (`PhoneTetherDevice`, ImageCaptureCore): a sandboxed app sees no camera device without it (measured 2026-12-03: 0 devices without, 1 with). Only in `Lumina-Sets-Debug.entitlements` (Debug builds); Release has neither the key nor the code. | USB devices. Lumina opens only an iPhone or iPad (`productKind`) on USB, reads the files it adds after its catalog, and never writes to or deletes from it; a camera or card reader is never opened. |

### Permission prompts

`NS…UsageDescription` keys in the project or the xcconfig files.

| Key | Why |
|---|---|

### Bridge ops (`SetsBridge`, page → native)

Ops named `skim…` answer the Skim page only: `SetsBridge` refuses them ("not served") unless `SetsPage.current` is Skim,
so Pick's page has no way to reach them. "Skim only: the Video side" below means the Skim page: the Lumina app's Video
side (Photos / Video in one window, every build since 2026-12-03), the Lumina Skim app, or a Debug build run with
`LUMINA_PAGE=skim`. Both pages share the Lumina app's container; Lumina Skim keeps its own.

| Op | Reads | Writes |
|---|---|---|
| `ready` | — | — (closes any open shoot) |
| `cullCard` | the inserted card, after a folder panel; with `add` and another shoot open, the card's folder joins that shoot as `openFolder`'s `add` does (read in place, for this run, nothing written to the card) | — |
| `openFolder` | a folder the user picks: its listing; or, after the user's click on a tether or one of its survey's folders on Open, that folder (`at`), only inside folders Lumina has access to, refused otherwise and never the panel; with `add`, that folder's listing (or, with no `at`, the folder picked in the panel, or with `drop` the next folder the user dropped on the window) joins the shoot already open (its files are read as the shoot's own are, its sidecars are saved next to its RAWs, never onto a card), for this run | — |
| `openCancel` | — | — (stops a listing) |
| `closeShoot` | — | — (Open's New shoot: stops the access to the open shoot's folder and to the sources added to it, as File ▸ Close Shoot does) |
| `notices` | the bundled licence texts | — |
| `prefetch` | previews in the opened folders, into memory | — |
| `near` | two previews in the opened folders (Vision, on the Mac) | — |
| `auto` | one RAW in the opened folders, developed small on the Mac (Edit's Auto: its tone sliders, no white balance) | — |
| `masks` | one preview in the opened folders: the subject, people, objects and background (Vision, on the Mac) | — |
| `faces` | one preview in the opened folders: where each face is, Vision's capture quality for it and how open its eyes are (`VNDetectFaceRectanglesRequest`, `VNDetectFaceCaptureQualityRequest`, `VNDetectFaceLandmarksRequest`, on the Mac, one photo at a time at `.utility`; nobody is recognised, no face print is made, nothing leaves the Mac; every build, for the burst pass's face close-ups) | `shoots/<id>/faces.json`: boxes and numbers per photo, no pixels |
| `facesFill` | the opened shoot's previews: faces and how open their eyes are for every photo, in the background from the moment the shoot is read (`SetsFaces`: `VNDetectFaceRectanglesRequest`, `VNDetectFaceCaptureQualityRequest`, `VNDetectFaceLandmarksRequest` on the Mac, three photos at a time at `.utility`, held while keys are pressed; nobody is recognised, no face print is made, nothing leaves the Mac; Debug builds only: Release has no such op) | `shoots/<id>/faces.json` |
| `tags` | previews in the opened folders, at most 64 a call: the scene's labels, the count of faces and the words of text in each (Vision, on the Mac; nobody is recognised, nothing leaves the Mac; every build, for the ask line: asked once a shoot is read, one photo at a time at `.utility`, held in memory only) | — |
| `askWords` | at most 32 words the ask line could not read, the grammar's own words (at most 4,000) and the shoot's Vision labels (at most 1,000): each word's lemma (NLTagger), the known words it is a misspelling of (edit distance) and the known words nearest it in meaning (NLEmbedding's English word embedding, shipped with macOS; loaded on the first call, never at launch, held in memory), with a fix (lemma or spelling) and a hint (never applied); every build; words in, words out, nothing written, nothing leaves the process (`SetsAskWords`) | — |
| `askExamples` | one ask (at most 400 characters): the nearest worked asks in meaning (NLEmbedding's English sentence embedding, shipped with macOS; vectors built once in the background at `.utility`, held in memory), from the examples bundled with the app (`ask-examples.json`, about 1,500 asks and their programs, built from the planner's train rows by `Tools/ask-examples/build.py`; text only) and the open shoot's kept asks that carry a program (its `asks.jsonl`, read only), with the nearest program's slots filled from the ask (numbers, things, times), its domain and the ops most often used; every build; text in, text out, nothing written, nothing leaves the process (`SetsAskExamples`) | — |
| `askPrompt` | one ask (at most 400 characters) and the page's state card (docs/ask-canvas/SPEC.md §5: photos as handles `p12`, counts and words, the top 10 Vision labels and words read, the last three asks as op lines; no file name, no path; cut to 1,500 tokens): the small prompt a planner would get (the ops the nearest worked asks use, from `askExamples`, written out from the bundled `ask-ops.json`, the planner language's op table; two worked asks); every build; text in, text out, nothing written, nothing leaves the process (`SetsAskPrompt`) | — |
| `askPlan` | the same ask and card through the planner, only when the `askPlanner` default is `fm` (off unless someone sets it; Debug also reads `LUMINA_ASK_PLANNER`): Apple's on-device Foundation Models (macOS 26 with Apple Intelligence on; the framework is weak-linked, the app still runs on macOS 15), its answer, and once more under a schema of the prompt's ops that change nothing when that isn't a valid program; every program checked by the language's validator (`SetsAskLanguage.validate`, a port of `Tools/askplan/lang.mjs` held equal by `Tools/ask-examples/parity.sh`); nothing applied (the page previews, ⏎ applies), nothing downloaded, nothing written, nothing leaves the Mac (`SetsAskPlanner`) | — |
| `askLog` | one ask the owner ran in the ask line: its text, what the grammar read it as and the words' lemmas (NLTagger, on the Mac), which level answered (grammar, word fix, example, planner, image match), the program a later level made (SPEC.md §4: op names and arguments, at most 4 KB; a kept one becomes an example for `askExamples`), its ops with photos as handles (`p12`, never a file name), how many photos, how long it took, whether it was applied, a look step's look string before and after, the line's answer and the next move (kept, ⌘Z, Esc, another ask within 10 s and its text), a training label (kept, bad: ⌘Z within 10 s, rephrase: the plan kept after a rephrase, on the first wording), the planner's shadow answer in Debug (its program and whether it agreed; never run), the fixes `askWords` found; in Debug ("log everything i ask", 2026-12-03) also the ask's id, the shoot as a hash of its id, keystroke counts (typed, deleted, ghost offered and taken, pasted, ms), the paths that answered, ms per stage, how the result showed, the outcome 30 s on (acted, refined, undone, retyped, ignored) and ⌥⌘/'s "wrong" with the owner's note, and the same line to the unified log (`asklog …`, public, Debug only) for `Tools/ask-planner/collect-asks.py` to copy to `~/LuminaEvidence/asks` (`--follow`, the ask stream, run by `Scripts/asks_stream.sh` as the launchd agent `com.lumina.asks.stream`: the one tail), with the ⏎ itself first (outcome `open`, `ev`: the unified log only, no file), the words that ran in its place when the owner had labelled them (`meant`), and every shoot's lines also in `asks-learned.jsonl` beside `shoots/` (rotated at 1 MB; Debug only), whose worked asks are examples for `askExamples` in any shoot and whose ⌥⌘/ notes are `askLabels`; known fields only, each cut to size; every build; appended to the open shoot's `asks.jsonl` in the app's own folder, never beside the photos, never sent anywhere (`SetsAskLog`); read by hand on the Mac (`Tools/ask-log/export.py`) | `shoots/<id>/asks.jsonl` |
| `askModel` | a phrase the ask line can't read (Pick's, and Skim's through `lumina.video.askModel`) and the words it may use, posted to a model on the Mac's loopback (`127.0.0.1:1234`, LM Studio, a model the developer loaded); its answer comes back as steps for the page to validate and show, never applied by itself (Debug builds only: `SetsAskModel.swift` is all inside `#if DEBUG`, Release has no such op and no networking code) | — |
| `askPlanLoRA` | an ask the line couldn't wholly read (after ⏎ only), or one it did (in the background, to compare: never applied), with the planner card (counts, words and handles like `p12`, never a file name or a path) posted to the fine-tuned planner LM Studio serves on the Mac's loopback (`127.0.0.1:1234`, a Qwen3.5-4B LoRA trained on text only, `Tools/ask-planner`); its program comes back checked by the language's validator, plumbing gates it and the page applies it (Debug builds only: `SetsAskPlannerLM` is inside `SetsAskModel.swift`'s `#if DEBUG`) | — |
| `askLabels` | the owner's labels: asks he marked wrong with ⌥⌘/ and a note of what he meant, from `asks-learned.jsonl` in the app's own folder, the newest note per ask, at most 500; plumbing runs what he meant the next time he asks the same words; text only, nothing leaves the process (Debug builds only, `SetsAskExamples.labels`) | `asks-learned.jsonl` |
| `askPlanWarm` | when a shoot opens: asks LM Studio on the Mac's loopback which models it has loaded and, only if no planner copy is, loads one with a one-token request (just in time); never a second copy. With `ping` (the ask line opened or typed in, at most once in 20 s): one token, "hi" (and a grey 32 px image for the vision model), through each ask model LM Studio already has loaded, never one it hasn't, so weights paged out while unused are back before the ask (Debug builds only, `SetsAskPlannerLM`, `SetsAskWake`) | — |
| `askLocate` | one photo's embedded preview at 768 px and the name of a thing the ask line read ("clock tower"), posted to a vision model on the Mac's loopback (`127.0.0.1:1234`, LM Studio, a model the developer loaded); it answers seen / box / main subject, which the page uses only to rank the view by the detail inside the box and to say in how many the thing is the subject (Debug builds only: inside `SetsAskModel.swift`'s `#if DEBUG`, Release has no such op and no networking code) | — |
| `askSee` | one photo's embedded preview at 768 px and a yes/no question the ask line put (≤ 120 characters: "is the person laughing?", "is there a hotel sign?"), posted to a vision model on the Mac's loopback (`127.0.0.1:1234`, LM Studio, a model the developer loaded; never loaded by this op); it answers yes / no and why in a few words, which the page uses only to refine the view it already drew from the measures, never to keep or remove a photo by itself (Debug builds only: inside `SetsAskModel.swift`'s `#if DEBUG`, Release has no such op and no networking code) | — |
| `askIndex` | the shoot's embedded previews at 768 px, one at a time (at most two in flight while the rows on screen or an ask's candidates are waiting, one after, none while a found check or `askLocate` runs; started only once SigLIP's index and the signals are done), posted to a vision model on the Mac's loopback (`127.0.0.1:1234`, LM Studio, a model the developer loaded); its tags and subject come back as words the ask line reads, kept in the app's own shoot folder (`askindex.json`, never beside the photos) (Debug builds only: inside `SetsAskModel.swift`'s `#if DEBUG`, Release has no such op and no networking code) | — |
| `askAges` | each face's box in the photos named (SetsFaces, Vision, kept in `faces.json`) cropped from the embedded preview, a square of 1.8 × the face at 256 px, six faces to a request posted to a vision model on the Mac's loopback (`127.0.0.1:1234`, LM Studio, a model the developer loaded), two in flight, none while the ask line's own question runs; it answers an age in years and how sure it is, which the page reads relative to the shoot ("aunts and uncles", "the kids") to rearrange the canvas in tiers, never hiding a photo. Nobody is recognised: no names, no face prints; kept in the app's own shoot folder (`ages.json`: boxes and numbers, no pixels, never beside the photos) (Debug builds only: inside `SetsAskModel.swift`'s `#if DEBUG`, Release has no such op and no networking code) | `shoots/<id>/ages.json`: face boxes, ages, no pixels |
| `askPeople` | who is who (Debug builds only: inside `SetsAskPeople.swift`'s and `PeopleMatch.swift`'s `#if DEBUG`, Release has no such op): a photo of a person's face the photographer chose (dropped or picked on the page and sent as its bytes, an AirDrop arrival the Phone watcher reported in the Downloads folder already granted, or a face in one of the shoot's embedded previews) with a name, a role (bride, groom, other) and a side; Vision finds the face and makes one feature print of a 1.8 × crop (`VNGenerateImageFeaturePrintRequest`, on the Mac, no model download, no network); the shoot's faces (SetsFaces boxes) get the same print from the embedded previews at `.utility`, held in memory only; the prints are compared in the app (`PeopleMatch`: chained at 0.40, maybe within 0.50) and the page gets a name and sure / maybe per face, which it uses to rearrange the canvas in tiers ("the bride's family", "the couple"), never hiding a photo. Kept in the app's own shoot folder (`people.json`: names, roles, sides, one print and one 192 px face crop per person, never beside the photos), removed by the card's Delete all | `shoots/<id>/people.json`: per person a name, role, side, one 768-number print and one 192 px face crop |
| `askSiglip` | the shoot's embedded previews at 768 px, through the bundled SigLIP 2 image model (`SiglipImage.mlmodelc`, Core ML on the Mac's Neural Engine, in the background at `.utility`, four at a time, waiting while an ask runs; the models load on the first call, never at launch, and are dropped on memory pressure); one 768-number vector per photo, kept in the app's own shoot folder (`siglip.json`, never beside the photos); nothing leaves the process (`SetsAskMatch`, `SetsAskCoreML`). Debug with `LUMINA_ASK_SIGLIP=server`: the previews are posted to the research server on the loopback instead (`127.0.0.1:1236`, `Tools/vision-router/siglip_server.py`, inside `SetsAskSiglip.swift`'s `#if DEBUG`; Release has no such code) | `shoots/<id>/siglip.json`: the vectors, no pixels |
| `askMatch` | a content phrase the ask line read (and its looks or `without`), through the bundled SigLIP 2 text model (`SiglipText.mlmodelc`, Core ML on the Mac, with its tokenizer's tables `siglip-tokenizer.bin`); the dot products with the kept index are done in the app, before any fill; scores come back for the page to filter, nothing is written. Debug only: the found test sends the four best photos' embedded previews at 768 px to the vision model on `127.0.0.1:1234` (as `askLocate`, one at a time, cancelled after 3 s) and the 4B index's words second a photo; with `LUMINA_ASK_SIGLIP=server` the phrase is posted to the research server (`127.0.0.1:1236`). Release has neither | — |
| `signals` | one preview in the opened folders: sharpness, focus, exposure and clipping for the frame and each thing found in it (the masks, dogs and cats by name, faces; Vision, on the Mac; in Debug and probe builds, for a photo with white in it, the same file's RAW photosites are read too, as stored, to tell clipped from recoverable (a Release build reads the preview alone); nobody is recognised, nothing leaves the Mac; every Lumina build (Pick's first pass, since 2026-12-03), Vision only, no entitlement, no model download, at `.utility`, one photo at a time); with a `box` (where `askLocate` found a thing the ask line named) the same numbers inside that box alone and the frame edges it runs into | — |
| `signalsQuery` | the previews the page names in the opened folders, measured as `signals` does (in the background, one at a time), and a question about them: which pass, ranked (every Lumina build since 2026-12-03) | `shoots/<id>/signals.json`: the measured numbers, no pixels |
| `dust` | previews in the opened folders, as stored (sensor dust, on the Mac) | — |
| `ingestStats` | read counters | — |
| `shootOpened` | — | the shoot in `shoots/index.json` (name, path, volume, counts, bookmark) |
| `shootHeader` | the shoot's decoder facts | — |
| `decoderUpdate` | — | the shoot's `Lumina.json` |
| `canvasEnter` | a RAW in the opened folders | — (renders on screen) |
| `canvasLeave` | — | — |
| `canvasLayout` | — | — |
| `canvasLook` | — (a look with `mask:` tokens: the photo's preview, as `masks` does, when its masks were not found yet) | — |
| `canvasDrag` | — | — |
| `haptic` | — | — (a Force Touch trackpad tick, `NSHapticFeedbackManager` `.alignment`, on Edit's soft stops; nothing in the probe) |
| `canvasZoom` | — | — |
| `canvasLoupe` | the RAW's region at 100 % | — |
| `canvasMask` | the photo on the canvas's preview, as `masks` does, when its masks were not found yet | — (draws one mask's outline on screen) |
| `canvasStats` | render counters | — |
| `saveSession` | — | `shoots/<id>/session.json` (size capped, id checked) |
| `recents` | `shoots/index.json` | — |
| `reopen` | a recent shoot through its bookmark | — |
| `workingFiles` | sizes in the container | — |
| `removeShoot` | — | deletes `shoots/<id>/` in the container (id checked) |
| `workingFilesScan` | `shoots/<id>/` in the container (sizes; id checked) and, for `.lumina-bak` files older than this open, the names in the opened folders and Handoff's Save to folder; never a card | — |
| `workingFilesFree` | the same scan, made again (the page's list is never taken as the list to delete) | deletes `shoots/<id>/`'s files except `session.json` and `Lumina.json`; moves the `.lumina-bak` files found to the Trash (never a photo, a sidecar, the session, a file written since this open, anything through a symlink, anything on a card) |
| `writeInto` | RAWs in the opened folders (and, for a look with `mask:` tokens, the photo's preview, as `masks` does) | an export: `.xmp` bytes or rendered `.jpg` `.tif` `.png`, in a folder the user picks (not the card, not the source), or Handoff's Save to folder when it is one Lumina has access to and neither; the files written are noted in `pick/written.json` |
| `readSidecars` | `.xmp` files in the opened folder | — |
| `writeSidecars` | — | `.xmp` beside its RAW in the opened folder, `.lumina-bak` first; with Handoff's Save to, into that folder instead (one Lumina has access to, or one the folder panel names that is not the opened folder or a card), `.lumina-bak` first, read back; the files written are noted in `pick/written.json` in the container |
| `reveal` | — | — (shows a file in Finder, only inside the opened folders or the last export) |
| `report` | `reports/<launch>.txt` in the container: this launch's failure report (led by the launch before it when that one did not exit cleanly), as text for the page to copy after the user's click on Settings ▸ Copy report; with `reveal`, nothing is read | — (`reveal`: shows the report file in Finder after the click on Reveal report, through the same path as ⌘R; nothing is sent anywhere, by the app or the page) |
| `reportNote` | — | one line in `reports/<launch>.txt`: the name, size and error text of a file the page's reader could not read (its grey tile) and how long the attempt took; never its folder |
| `setPrefs` | — | the page's preferences in the app's defaults |
| `pageError` | — | — (the page shows an error in place of its screen, or no longer does: the window offers Reload Page, a button over the page and ⌘R) |
| `folderBeside` | the folders chosen in Lumina's own folder panel, as `openFolder` reads them (read in place) | Open's Folder tile: Lumina's window moves to the left of the screen and its folder panel (NSOpenPanel, several folders) opens on the right; a second call, a choice, Cancel or a drop closes the panel and puts the window back. The folders chosen go the way dropped ones do. No other app is told anything. Answers `no` on Skim, in full screen and with no window, and the page shows the folder sheet. |
| `switchPage` | — | — (the Lumina app, every build; not Lumina Skim: the window loads the other page, Photos or Video; the open shoot is closed first, saved as always) |
| `ingestToPick` | folders the user handed to the ingest prototype (its open panel or a drop), listed as Pick's Open does | — (Debug builds, `LUMINA_PAGE=ingest` only: the window goes to Pick and opens that folder, or only the files the page shows under a shoot id of its own that is no recent) |
| `skimStore` | Skim's saved shoots, `skim/store.json` in the container (Skim only: the Video side) | — |
| `skimSave` | — | one Skim shoot's marks, name and counts in `skim/store.json` in the container (Skim only: the Video side) |
| `skimCoverGet` | Skim's saved covers and first measures for the clips asked for, `skim/covers/` in the container (Skim only: the Video side) | — |
| `skimCoverPut` | — | covers (the page's own JPEGs) and first measures for one shoot in `skim/covers/<hash>/` in the container, capped at 200 MB, the shoot opened longest ago removed first (Skim only: the Video side) |
| `skimCoverTouch` | — | when a shoot was last opened, in its `skim/covers/<hash>/shoot.json` (Skim only: the Video side) |
| `skimCoverStat` | the sizes of `skim/covers/` per shoot (Skim only: the Video side) | — |
| `skimCoverDrop` | — | deletes `skim/covers/<hash>/` for the shoots named, nothing outside it (Skim only: the Video side) |
| `skimDrive` | the drive the open Skim shoot was opened from: name, size, free and purgeable space, read only or a card, and its Trash's size when the sandbox lets it be read (Skim only: the Video side) | — |
| `skimShowTrash` | — | — (opens that drive's Trash in Finder after a click; never empties it; Skim only: the Video side) |
| `skimTrashMove` | the opened folder's clips named, and their Sony sidecars | moves them to the system Trash after the user's two clicks (Put Back works), and notes each move in `skim/trash.json` in the container; refused on a camera card, a read-only drive or under `PRIVATE/M4ROOT`, and for any path outside the opened folder; never deletes, never empties the Trash (Skim only: the Video side) |
| `skimTrashPutBack` | `skim/trash.json` | moves this shoot's files from the Trash back to where they were, while they are still there (Skim only: the Video side) |
| `skimTrashList` | `skim/trash.json`, and whether each file is still in the Trash (Skim only: the Video side) | — |
| `skimHealth` | the Mac's thermal state, Low Power Mode, memory pressure and Lumina's own memory footprint (Skim only: the Video side) | — |
| `skimShake` | one clip inside the opened folder, named by its path there, read frame by frame at a 320 px proxy (AVAssetReader, the first 10 minutes at most): each frame lined up with the one before by Vision's translational registration, on the Mac, in the background, one clip at a time; camera shake, pan speed, sharpness and brightness per second come back, and are kept in memory for the session; nothing is written (Skim only: the Video side) | — |
| `skimSteady` | one clip inside the opened folder, named by its path there: first its camera's realtime metadata track if it has one (Sony `rtmd`, one sample a frame: the gyro's readings and the lens's focal length, read by our own parser, no frame decoded); otherwise read frame by frame at 480 px (AVAssetReader, the first 10 minutes at most): each frame lined up with the one before by Vision's homographic and translational registration, on the Mac, in the background, one clip at a time; then the shot's calm camera path, crop and per-frame warp worked out from what was read (VideoSteady) (Skim only: the Video side) | the clip's camera motion, one small text file per clip in the app's own caches, `Caches/video-steady/<key>.txt` in the container (the key from the clip's path, size and date), written as `.partial` and renamed; nothing beside the clips |
| `skimMasks` | one frame the Skim Viewer drew from its own video, sent as a JPEG: the subject, people, objects and background in it (Vision, on the Mac; held in memory for the call, nothing kept) (Skim only: the Video side) | — |
| `skimPromptReady` | whether this Mac has Vision's prompted segmenter (macOS 27) and its model (Skim only: the Video side) | — |
| `skimPrompt` | one frame the Skim Viewer drew from its own video, sent as a JPEG, and the clicks on it: the thing under them outlined by Vision's prompted segmenter, on the Mac; that frame, its clicks and the request are held in memory for the next click, until a new frame, an undo or two minutes idle; nothing is written. The first click on a Mac without the model asks macOS to download it (Apple's system download into its own storage, about 55 MB, as Photos' Clean Up does); Lumina sends nothing in it (Skim only: the Video side) | — |
| `skimLayers` | one frame the Skim Viewer drew from its own video, sent as a JPEG (and where the pointer is on it, two numbers, so what is under it is looked for first): every layer in it the Mac can tell apart, found without a click (Vision's human detector, then its prompted segmenter asked about each person's box and a spread of points, and its classifier to name a layer a person; all on the Mac, with the model `skimPrompt` uses, downloaded by macOS the same way). The outlines of the last 4 frames asked about are held in memory; nothing is written (Skim only: the Video side) | — |
| `skimLayerNames` | the same frame again, sent as a JPEG, with up to 4 words typed on the ask line ("plant"): which of the layers `skimLayers` listed for it each word names. Every layer is cut from the frame and read by the ask line's bundled image match (SigLIP 2, the Core ML models `askMatch` uses) against the word, on the Mac; each layer's vector is held in memory for the last 4 frames, nothing is written. A build without the models (Lumina Skim) answers that it can't (Skim only: the Video side) | — |
| `skimFollow` | one frame at a time of a clip the Skim Viewer drew from its own video, sent as a JPEG, with the kind and box of the shape chosen at the start: Vision's object tracker and the shapes in the frame, on the Mac; the tracker's last box is held in memory until the page ends the follow, a newer one replaces it, or two minutes pass; nothing is written (Skim only: the Video side) | — |
| `skimMatte` | the matte just written, opened again to check it is a movie of the frames asked for | one new `<clip> matte.mov` (a black-and-white H.264 movie of the followed outlines the page sends, or of the Mac's own track it names) in the folder Export saves into (the workshop's folder Skim was let into, else the Save to folder; never a card), never over a file that is there (Skim only: the Video side) |
| `skimTrack` | a clip inside the opened folder, named by its path there, read frame by frame at a 720 px proxy (AVAssetReader) with the kind and box of the shape chosen: Vision's object tracker, the shapes in each frame and their feature prints, on the Mac, in the background; the followed outlines are held in memory until the page ends the track, a newer one replaces the oldest of four, or 30 minutes pass; nothing is written (Skim only: the Video side) | — |
| `skimSignals` | a clip inside the opened folder, named by its path there, read once at 256 px as luma only and its sound as mono at 16 kHz (AVAssetReader), and its `M01.XML` sidecar beside it for the camera's name: the clip's detail, levels, motion and loudness as numbers, on the Mac, in the background; nothing is written and no frame is kept (Skim only: the Lumina Skim app, or Debug with `LUMINA_PAGE=skim`) | — |
| `skimSync` | two clips inside the opened folder, named by their paths there, their sound read once as mono at 16 kHz (AVAssetReader) and compared: how many seconds apart they started, as a number, on the Mac, in the background; nothing is written and no sound is kept (Skim only: the Lumina Skim app, or Debug with `LUMINA_PAGE=skim`) | — |
| `skimSound` | a clip or song inside the opened folder, named by its path there, or a song the page picked and sent as bytes (written to the app's temporary folder for the read and removed after), its sound decoded once at 22 050 Hz, at most two channels (AVAssetReader), and its bytes hashed (SHA-256, files up to 200 MB): its beat rows (`SkimBeats`, and the bundled `BeatThisSmall0` model through `SkimBeatModel`), bars, phrases and loudness (BS.1770, `SkimLoudness`) as numbers, on the Mac, one file at a time in the background; no sound is kept (Skim only: the Video side) | its answer as JSON in the app's own Caches folder (`skim-sound/<hash>.json`, by the file's path, size and date or its SHA-256; the oldest removed past 4 000) |
| `skimRender` | the clips of the Reel inside the opened folder, named by their paths there, read only (AVFoundation); the followed outlines of the Mac's own tracks the shots name, held in memory by `skimTrack`, for the look inside a shape; the Remove patches `skimRemove` wrote, named by their paths, read only and only inside the Save to folder or a folder Skim was let into; and the music the user chose on the page, sent by the page and kept in the app's own temporary folder until the render ends, then removed; the movie just written, opened again to check its length; for a shot with Steady on, its clip's camera motion as `skimSteady` reads and keeps it (Skim only: the Lumina Skim app, or Debug with `LUMINA_PAGE=skim`) | one new `<shoot> reel.mov` (HEVC, the Reel's shots through their looks, a second look inside each followed shape mixed by its outlines, each Remove patch over its clip, the clips' sound and the music mixed) in the Save to folder, never over a file, never on a card; the music's temporary copy in the app's own temporary folder, removed when the render ends |
| `skimCutGet` | one shoot's cut statement (the film as text: shots, audio lanes, layers, branches), `skim/cuts/<hash>.json` in the container, or the one before it (Debug builds only; Skim only: the Video side) | — |
| `skimCutPut` | — | one shoot's cut statement in `skim/cuts/<hash>.json` in the container, only when it reads as a statement; the one it replaces kept as `<hash>.prev.json` (CutStore; Debug builds only; Skim only: the Video side) |
| `skimIngest` | tier 0: the opened folder listed (names, sizes, dates) and each clip's container boxes only (a 64 KB read at its head and one where its `moov` sits, plus a Sony `M01.XML` sidecar beside it): length, rate, size, codec, colour, camera, sample table; no frame decoded. Tier 1: the first keyframe of each clip named inside the opened folder (AVFoundation), sent back as small JPEGs; nothing kept (Debug builds only; Skim only: the Video side) | — |
| `skimProxies` | clips named inside the opened folder, each read once front to back (bypassing the OS cache) into SHA-256 and VideoToolbox, one clip at a time in the background | one all-intra HEVC proxy per clip (960 px, no sound) in the app's own caches, `Caches/video-proxies/<key>.mov` in the container, written as `.partial` and renamed when finished, capped at 16 GB with the least recently used removed first (VideoProxyCache; only files it names); nothing beside the clips (Debug builds only; Skim only: the Video side) |
| `skimEngine` | a cut statement the page sends; the clips and photos it names inside the opened folder and their proxies in the app's caches, read only (AVFoundation, ImageIO), played on the video canvas; held in memory until the next load or stop (Debug builds only; Skim only: the Video side) | — |
| `skimCanvas` | — | — (lays the video canvas, a Metal view that takes no input, over the page's viewer rect, or hides it; Debug builds only; Skim only: the Video side) |
| `skimRenderPoll` | how a render is going, held in memory by `skimRender` | — |
| `skimRenderStop` | — | — (stops a render; its unfinished file is removed) |
| `skimTrackPoll` | a track's followed frames, held in memory by `skimTrack` | — |
| `skimRemove` | a clip inside the opened folder read at full size (AVAssetReader) for up to 48 of its frames, cropped around the shape of a finished `skimTrack`, that track's outlines, and the outlines of the layers the page says stay in front (`keep`); the patch just written, opened again to check it | one new `<clip> patch.mov` (ProRes 4444 with alpha: the clip's own pixels from frames where the shape is not, inside the shape only and never over a kept layer; where no frame shows the scene behind the shape, pixels copied from the same frames' scene around it, never from a kept layer, and the answer says how much) in the folder Export saves into (the workshop's folder Skim was let into, else the Save to folder; never a card), never over a file that is there; nothing when the camera moves or there is nothing around the shape to fill it from (Skim only: the Video side) |
| `skimExportPlace` | `skim/export.json` (the Save to folder's bookmark) and whether Final Cut Pro is installed; the open shoot's folder path, for the .fcpxml (Skim only: the Video side) | — |
| `skimExportChoose` | — | the folder panel after the user's click; the folder picked is kept as a security-scoped bookmark in `skim/export.json` in the container (Skim only: the Video side) |
| `skimLutsPlace` | `skim/luts.json` (the bookmark of Final Cut's Custom LUTs folder, if given) and that folder's usual path, `~/Library/Application Support/ProApps/Custom LUTs` (Skim only: the Video side) | — |
| `skimLutsChoose` | — | the folder panel after the user's click, opened at Final Cut's Custom LUTs folder; only a folder named "Custom LUTs" is taken; kept as a security-scoped bookmark in `skim/luts.json` in the container (Skim only: the Video side) |
| `skimLutsInstall` | each cube just written, read back; a cube already at that place, compared byte for byte | one new `.cube` per clip with a look (the page's 33-point LUT text) in Final Cut's Custom LUTs folder, only under `Lumina Skim/<event>/`, only once the user gave access to that folder; never over a file that is there (Final Cut's Custom LUT effect reads LUTs only from that folder; the .fcpxml names each by its place there) (Skim only: the Video side) |
| `skimExportAsk` | — | removes `skim/export.json`, so each save asks with the save panel (Skim only: the Video side) |
| `skimExportSave` | the file just written, read back | a note of it in `skim/exports.json` (its path, size and date, the clips it holds with their marks, a security-scoped bookmark); one new `.fcpxml`, `.txt` or `.cube` (the page's text, at most 16 MB; a `.cube` is one clip's look as a 33-point LUT) in the folder the workshop names (inside one Lumina has access to) or the Save to folder, under a free name, or where the user put it in the save panel; never over an existing file (Skim only: the Video side) |
| `skimExportCheck` | whether each clip file a .fcpxml points at is on disk (inside the opened folder only), and Final Cut Pro's own FCPXML DTD from its app bundle (Skim only: the Video side) | — |
| `skimPlaces` | the drives mounted (name, size, free space, card or read only) and `skim/places.json` (the drives and folders the user gave Lumina access to); nothing inside a drive (Skim only: the Video side) | — |
| `skimPlaceAdd` | — | the folder panel after the user's click, opened at the drive or folder named; the folder picked is kept as a security-scoped bookmark in `skim/places.json` (Skim only: the Video side) |
| `skimAirdrop` | — | live AirDrop on, off, or its state: it goes on with no panel on AirDrop's own landing site, the real ~/Downloads (`files.downloads.read-only`; `skim/airdrop.json` keeps the switch and an empty bookmark); a folder chosen earlier through a panel, kept as a security-scoped bookmark in `skim/airdrop.json`, wins, and when that folder can't be found any more the folder panel opens after the user's click, at the real Downloads folder. While on, that folder is watched (a file-system source and, while a file is arriving, its clips' names, sizes and times every 0.5 s); clips that arrive and settle are handed to the page's Add clips input with no panel. Read only: nothing in the folder is moved, renamed or written, and it never becomes the shoot's folder (Trash, Arrange, the drive line). Skim only |
| `phoneAirdrop` | `pick/airdrop.json` (the watched folder's bookmark and the switch; with none, the folder Skim's live AirDrop was given in the same container). While on: the names, sizes and kinds of the files directly inside that folder, every 1.5 s (nothing opened, no sub-folder) | AirDrop into Photos on, off, `change`, or its state: it goes on with no panel on AirDrop's own landing site, the real ~/Downloads (`files.downloads.read-only`; `pick/airdrop.json` keeps the switch and an empty bookmark); `change` ("change…" on the page, after the user's click) opens the folder panel at the folder watched now, and the folder picked is kept as a security-scoped bookmark with the switch in `pick/airdrop.json` and watched from then on (cancel changes nothing). A DNG or ARW that was not there when the watch began and has kept its size for 1 s is named to the page (its name and size; a HEIC or JPEG by its name alone, as not added; no other kind of file is named). The names and sizes of RAWs that arrived and were not opened yet are kept in `pick/airdrop-waiting.json`, so the next launch offers them again if they are still there at that size. Nothing in the folder is moved, renamed or written. Left on, the watch comes back at the next launch through the bookmark, with no panel; when the folder can no longer be listed (three looks in a row) the watch turns itself off and the page says why. Not served to the Skim page |
| `phoneTether` | Tether iPhone on, off, or its state (Debug builds only: Release has no such op). While on: an iPhone or iPad on the USB cable (ImageCaptureCore, `com.apple.security.device.usb`), the names, sizes and times of the files it adds after its catalog is complete (what was on the phone before is never read), and those JPEG (the phone's own conversion of a HEIC) and DNG files themselves, downloaded one at a time into the container's `pick/tether-staging/`, checked whole (size, header), then copied with `SetsFileOps.copyVerified` (SHA-256 of both) into the open shoot's folder under `iPhone/`, the staged file removed. Nothing on the phone is renamed, written or deleted. Only when the open shoot is a folder (not a card, not nothing): otherwise the shots wait on the phone. The copies are named to the page as a listing that joins the open shoot; Sort reads them with the native read (a JPEG's Exif block and the whole file as its preview) | `pick/tether.json` (the switch), the shoot's `iPhone/` folder (new copies, never over a file) |
| `phoneAirdropThumb` | the embedded preview of one RAW the watch reported and that still waits on the Phone photos page (ImageIO, at most 360 px, never a RAW decode); no other file | — |
| `phoneAirdropOpen` | the RAWs named, only ones the watch reported, where they are in the watched folder, and the `.xmp` sidecars and same-named files beside them (their names; a sidecar's text up to 1 MB); nothing else in the folder is listed and no sub-folder is opened; with `add` and another shoot open, those files join that shoot as `openFolder`'s `add` does (the watched folder answers under the shoot's name for this run; sidecars are saved next to the RAWs) | — (the watched folder becomes the open shoot's folder for those files only, under a shoot id of its own that is no recent, as `ingestToPick` does for part of a folder; when the open shoot is already one of arrivals the new ones join it and its saved session is copied to the larger shoot's id. Save then writes `.xmp` sidecars beside those RAWs, as in any opened folder) |
| `skimPlaceRemove` | — | takes a folder off `skim/places.json`; the folder is not touched (Skim only: the Video side) |
| `skimDirList` | the folder names, and with `files` the file names and sizes (nothing hidden, nothing opened), directly inside one folder, only inside a folder Lumina has access to (Skim only: the Video side) | — |
| `skimDirSize` | the sizes of the files under one folder, added up (names and sizes only, nothing opened), only inside a folder Lumina has access to, after Export's tree lists the folder or the user's Re-read sizes (Skim only: the Video side) | — |
| `skimFind` | Export's search: the names of the folders (no files, nothing hidden, no packages, nothing opened) under the folders Lumina has access to whose name holds every word typed; breadth first, at most 200 results, 20,000 folders, 8 levels and 2 s, off the main thread; a newer search stops the older (Skim only: the Video side) | — |
| `skimDirMake` | — | one new, empty folder with a plain name inside a folder Lumina has access to, after the user's click; never on a camera card, never over a folder (Skim only: the Video side) |
| `skimArrangeApply` | the clips the user dragged onto folders in Export's workshop, and their Sony sidecars | moves them into those folders after the user's Apply, only on the same drive (a rename, never a copy and delete), only inside folders Lumina has access to, never on a camera card, a read-only drive or under `PRIVATE/M4ROOT`, never over a file; makes the folders named if they are not there; notes the run in `skim/arrange.json` in the container before anything moves (Skim only: the Video side) |
| `skimArrangeUndo` | one run from `skim/arrange.json` | moves that run's files back, each only if it is still where Skim put it with the same size and date and its old place is free; removes the folders the run made only when they are empty (Skim only: the Video side) |
| `skimArrangeList` | `skim/arrange.json` in the container | the runs Arrange kept (when, how many clips, whether undone), read only (Skim only: the Video side) |
| `skimExportDefault` | — | `skim/export.json`: a folder of the workshop's tree becomes the Save to folder (Skim only: the Video side) |
| `skimExportReveal` | — | — (Finder, with a file this run's Export saved selected; Skim only: the Video side) |
| `skimOpenInFinalCut` | — | — (hands a `.fcpxml` this run's Export saved to Final Cut Pro, which asks where to import it, after the user's click or the Export option he turned on; Skim only: the Video side) |
| `skimExportsList` | `skim/exports.json` in the container (the files Export saved for this shoot: path, kind, size and date, the clips each holds with their marks, a security-scoped bookmark of each), and whether each file is there now, changed since, gone or in the Trash, found through its bookmark (Skim only: the Video side) | `skim/exports.json`: the path of a file moved or renamed in Finder |
| `skimExportsForget` | — | takes one file off `skim/exports.json`; the file is not touched (Skim only: the Video side) |
| `skimExportsTrash` | — | moves one file Export saved to the system Trash after the user's click, only when it is unchanged since it was saved and not on a camera card; notes where it went in `skim/exports.json` (Skim only: the Video side) |
| `skimExportsPutBack` | — | moves that file from the Trash back to where it was, while it is still there and its old place is free (Skim only: the Video side) |
| `skimExportsReveal` | — | — (Finder, with a file on Export's list selected, after the user's click; Skim only: the Video side) |
| `skimExportsOpen` | — | — (hands a `.fcpxml` on Export's list to Final Cut Pro, which asks where to import it, after the user's click; Skim only: the Video side) |
| `skimExportsRead` | the text of one file on Export's list (at most 16 MB), found through its bookmark, for its preview (Skim only: the Video side) | — |
| `skimShowClips` | — | — (Finder, with the clips named selected, inside the opened folder only, after the user's click on Delete in Finder… or on a mark's Show in Finder (Selected, Maybe, Cut, unmarked); the user moves or deletes them there, Lumina moves and deletes nothing; Skim only: the Video side) |
| `skimShowInFinder` | — | — (Finder, with a folder or file of Export's tree selected, only inside a drive or folder Lumina has access to, after the user's click; Skim only: the Video side) |
| `filesPlaces` | the drives mounted (name, size, free space, card or read only, whether Lumina may look inside all of one, some folders on it, or none), `skim/places.json` (the drives and folders the user gave Lumina access to) and `pick/saveto.json`; nothing inside a drive | — |
| `filesDirList` | the folder and file names and sizes directly inside one folder (nothing hidden, nothing opened, no sub-folder read), only inside a folder Lumina has access to; for a drive let in only in part, the folders let in on it | — |
| `filesPlaceAdd` | — | the folder panel after the user's click, opened at the drive or folder named; the folder picked is kept as a security-scoped bookmark in `skim/places.json` |
| `filesPlaceRemove` | — | takes a folder off `skim/places.json` (and Save to, when it was that folder); the folder is not touched |
| `filesDirMake` | — | one new, empty folder with a plain name inside a folder Lumina has access to, after the user's click; never on a camera card, never over a folder |
| `filesSaveToChoose` | — | the folder panel after the user's click (a camera card refused); the folder picked is kept as a security-scoped bookmark in `pick/saveto.json` |
| `filesSaveToAsk` | — | `pick/saveto.json`: each save asks with the folder panel |
| `filesSaveToSet` | — | `pick/saveto.json`: a folder of the file view (one Lumina has access to, not a card) becomes Save to; the shoot's own folder means next to each RAW |
| `filesReveal` | — | — (Finder, with the files or folders named selected, only inside folders Lumina has access to, after the user's click or ⌥⌘R; Delete in Finder… selects the rejected RAWs so the user deletes them there; Lumina deletes nothing) |
| `filesSavedCheck` | whether each file of Handoff's Saved files is there and its date, only for files Lumina noted writing or inside folders it has access to | — |
| `filesSavedText` | the text of one `.xmp` Handoff saved (noted in `pick/written.json`, at most 1 MB), for its preview | — |
| `filesDirSearch` | Handoff's search: the names of the folders (no files, nothing hidden, no packages or links, nothing opened) under the folders Lumina has access to whose name holds the query; breadth first, a page at a time (at most 200 results and 6 s a page, 10 levels, 50,000 folders), off the main thread; a new query stops the older | — |
| `filesRawSurvey` | Open's tethers: for a drive or folder Lumina has access to, the folders that hold ARW or DNG files, with how many and the newest file's date (names and dates only, nothing opened, nothing hidden, no packages or links); breadth first, at most 6 s, 8 levels and 20,000 folders, 12 folders answered, off the main thread; a new survey stops the older | — |
| `filesCopyInto` | the photos named (their RAW and `.xmp`), inside folders Lumina has access to | copies of them (never moves) into a folder Lumina has access to after the user's Apply: streamed with a running SHA-256 and read back before each counts; never over a file (a name already there gets " 2"), never onto a camera card, never into the photo's own folder; the copies are noted in `pick/written.json` in the container |
| `filesDirRename` | — | renames one folder in place after the user's typing, inside a folder Lumina has access to; never a photo, a drive, a folder Lumina was let into, a folder on a camera card or one holding the open shoot; never over a folder |
| `filesTrash` | — | moves files Handoff wrote (noted in `pick/written.json`: its sidecars, JPEGs and copies, a copy's sidecar with it) to the system Trash after the user's click; nothing else; never empties the Trash |
| `filesPutBack` | — | moves files this run of Handoff moved to the Trash back to where they were, while their old place is free |
| `filesOpenInLightroom` | — | — (hands a folder or files Lumina has access to or saved to Lightroom or Lightroom Classic, which asks how to add them, after the user's click or the Then option he turned on; then moves Lumina's own window to the left half of its screen and, only if the user has allowed Lumina under Accessibility, sets the position and size of Lightroom's first window to the right half: `SetsSideBySide`, which reads nothing from Lightroom and sends it no keys or clicks) |
| `openSettings` | — | — (opens System Settings ▸ Privacy & Security ▸ Files and Folders) |
| `checkAccess` | whether a refused folder is readable now | — |
| `reopenDenied` | the refused folder, again | — |
| `reopenCurrent` | the open shoot's folder, again | — |
| `ingestLibrary` | `ingest/library.json` in the container: the library folder's name and the identities kept (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) | — |
| `ingestHas` | the same identities, for the keys the page names (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) | — |
| `ingestForget` | — | forgets the identities in `ingest/library.json`; the library's files are not touched (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) |
| `ingestPickLibrary` | — | the library folder picked in a folder panel (refused inside a chosen source or on a card), its security-scoped bookmark in `ingest/library.json` (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) |
| `ingestSources` | the names of the mounted volumes that are cards (removable, or a `DCIM` at the root) and whether each folder chosen before is still there; nothing inside them is listed; from then on mount, unmount and rename notifications (`NSWorkspace`), no polling (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) | — |
| `ingestOpen` | one card or folder from that list: opened through the security-scoped bookmark kept when it was chosen, or, for a card never chosen, a folder panel opened at the card (one click, once per card); the page's file input is then answered with it, as a pick is (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) | the bookmark of what was chosen, in `ingest/library.json` (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) |
| `ingestSetPattern` | — | the owner's folder pattern (text, at most 200 characters), in `ingest/library.json`; empty clears it. It names the library sub-folders of later copies; each still goes through `IngestCopy.safeFolder` (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) |
| `ingestForgetPlaces` | — | forgets the folders remembered in `ingest/library.json` (cards keep their grant); no folder is touched (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) |
| `ingestCopy` | files inside the cards, folders or files chosen in Ingest's open panel or dropped on its window this run, named by their path there (two chosen folders of one name: the one whose bytes are the page's key; a file that isn't the one read is refused), and the files beside each with the same stem (RAW + JPEG, `.xmp`, Sony's `M01.XML`, …); a package (a Final Cut library, a Photos library) whole: every file, folder and link in it | copies of them into the library folder (`<day>/`, the owner's folder pattern, or `Other/<source>/`; a package under its own name, its links made again as links with the same target), each file SHA-256 verified (`SetsFileOps.copyVerified`), never moved, never over a different file (a numbered name), never inside the source or on a card; the copies' keys, paths and SHA-256 in `ingest/library.json`; opens the library panel when none is chosen (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) |
| `ingestEject` | — | — (unmounts and ejects one card, `NSWorkspace.unmountAndEjectDevice`, after the user's click, only when the card's root was chosen, every file sent from it was copied and verified, none is waiting, and a listing of the whole card finds no file other than system files without a verified copy, `IngestCopy.unaccounted`; reads the card's file list, writes nothing) (Lumina Ingest only: Debug with `LUMINA_PAGE=ingest`) |

### `lumina://` hosts (`SetsSchemeHandler`)

| Host | Serves |
|---|---|
| `app` | the page files (with the CSP), and photos from the opened folders by byte range (`media/`) |
| `render` | Edit previews rendered from a RAW in the opened folders (`lane=thumb`: small renders of a look on any photo of the shoot, for the filmstrip's carry previews, the fan and the contact sheet; `base=jpeg&lane=sort`: Sort's edited tiles, a photo's look on its embedded JPEG at tile size, never the RAW, kept in `shoots/<id>/edited/`) |
| `vendor` | React and Babel from the bundle |
| `photo` | flat stand-in images for the design's sample shoot |

### Other apps' windows

Window ▸ Fit Beside Finder (`SetsBesideFinder`) reads, from the system's window list, where Finder's front window is on this screen: its bounds and that Finder owns it. No titles, no contents, no screen recording, no other app. Lumina then moves its own window beside it and brings Finder forward; it cannot move Finder's window.

### Places the app sends the user

Every `NSWorkspace.shared.open` call site. Each hands a URL to another app, after a click.

| File | What |
|---|---|
| `Lumina/LuminaApp.swift` | Help ▸ Report a Bug…, and Lumina ▸ Check for Updates… (Release, Lumina only, shown once `SetsExternalLinks.testFlightCode` is set: the public TestFlight link), through `SetsExternalLinks` |
| `Lumina/Sets/SetsRootView.swift` | a link clicked in the page, through `SetsExternalLinks` (LinkedIn, X, the bug-report mail) |
| `Lumina/Sets/Core/SetsBridge.swift` | System Settings' Files and Folders pane (`openSettings`); the Trash of the drive Skim's shoot is on, in Finder (`skimShowTrash`); a .fcpxml Skim's Export saved, to Final Cut Pro (`skimOpenInFinalCut`); a folder or files Handoff saved, to Lightroom Classic (`filesOpenInLightroom`) |

### URLs in the app's code

Hosts named in Swift outside comments. None is fetched.

| Host | Why |
|---|---|
| `127.0.0.1` | Debug builds only: the ask line's model on the Mac's loopback (`SetsAskModel`, LM Studio's port 1234) and the research SigLIP 2 server wide search can be switched to (`SetsAskSiglip`, `siglip_server.py`'s port 1236, `LUMINA_ASK_SIGLIP=server`); Release compiles none of it |
| `iptc.org` | an XMP namespace name (`Iptc4xmpCore`) in `CopyMeta`'s sidecar text; never fetched |
| `ns.adobe.com` | XMP namespace names (`xmp`, `xmpRights`) in `CopyMeta`'s sidecar text; never fetched |
| `picsum.photos` | the design's sample photos, rewritten to `lumina://photo` |
| `purl.org` | the Dublin Core namespace name (`dc`) in `CopyMeta`'s sidecar text; never fetched |
| `unpkg.com` | support.js's names for React and Babel, mapped to `lumina://vendor` |
| `www.w3.org` | the RDF namespace name in `CopyMeta`'s fresh sidecar; never fetched |
| `www.linkedin.com` | a contact link in `SetsExternalLinks` |
| `x.com` | a contact link in `SetsExternalLinks` |
| `testflight.apple.com` | Lumina ▸ Check for Updates… in `SetsExternalLinks`: the public TestFlight link (`/join/<code>`), opened in the browser or TestFlight after a click; never fetched, and refused while the code is empty |

### Privacy manifest (`Lumina/Resources/PrivacyInfo.xcprivacy`)

No tracking, no tracking domains, no collected data types (checked). Required-reason APIs:

| Category | Why |
|---|---|
| `NSPrivacyAccessedAPICategoryUserDefaults` | the page's preferences |
| `NSPrivacyAccessedAPICategoryFileTimestamp` | sidecar and container file dates |
| `NSPrivacyAccessedAPICategorySystemBootTime` | timing (uptime clocks) |
| `NSPrivacyAccessedAPICategoryDiskSpace` | free space before an export |

### Bundled third-party code (`design/handoff/vendor`)

| File | Pinned by |
|---|---|
| `react.production.min.js` | SRI hash in `support.js`, byte check |
| `react-dom.production.min.js` | SRI hash in `support.js`, byte check |
| `babel.min.js` | SRI hash in `support.js`, byte check |

No Swift packages (checked: no package reference in the project).

### Bundled models (`Scripts/embed_ask_models.sh` → `Contents/Resources`)

SigLIP 2 base (`google/siglip2-base-patch16-224`, Apache-2.0, licence text in `THIRD-PARTY-NOTICES.txt`), converted to
Core ML by `Tools/vision-router/shipping/siglip_coreml.py` and shipped by `siglip_ship.py` from `~/LuminaEvidence/vision-router/ship`
(the weights never enter the repo: the build phase compiles them into the app from that folder, and a Mac without it builds an
app that says no image match is running). Loaded by `SetsAskCoreML` alone (checked: no other file names `MLModel` but Skim's beat model's own loader, `SkimBeatModel`, below), on the first
ask or the first fill, never at launch; dropped on memory pressure; run on the Neural Engine with the CPU as fallback; no
network. Core ML is not a required-reason API, so the privacy manifest gains nothing.

| File | What |
|---|---|
| `SiglipImage.mlmodelc` | the image tower, fp16 (185 MB): an embedded preview at 224 × 224 → one 768-number vector; its metadata names the index |
| `SiglipText.mlmodelc` | the text tower, fp16 (565 MB; mostly the 256 k-token embedding table): 64 token ids → one 768-number vector; its metadata carries the logit scale and bias and the prompt form |
| `siglip-tokenizer.bin` | the Gemma tokenizer's tables (7 MB: single-character tokens, byte tokens, 580 604 merges), read by `SetsAskTokenizer` |
| `BeatThisSmall0.mlmodelc` | Skim's beat tracker, in both apps: Beat This! small (CPJKU; code and weights MIT, licence in `THIRD-PARTY-NOTICES.txt` Part 6; some of its training audio is copyrighted or under limited Creative Commons licences, no audio ships; bundling approved by the owner 2026-12-04; checkpoint `small0.ckpt` sha256 `6074be2c4d490c5f6101fcc374a1ec72ae93456e23bb6019783b849f5dc7d47b`, converted at fp16 by `Tools/videoeval/beats/beatthis_coreml.py` with coremltools 9.0, 4.7 MB, its `weight.bin` sha256 `3adc9a5ecf24fa3992ef39c31ef36a4f5f0cd4bc1736e8892bfb6072158571a0`, vendored in the repo as `Models/BeatThisSmall0.mlpackage` (its `model.mlmodel` sha256 `66926c394529559db9b258e0d80c5ec19be4632b65bf034b2bbbc0d6058793eb`; `LUMINA_BEATS_DIR` names another folder to try a model), compiled in by `Scripts/embed_ask_models.sh`; Release's preflight fails without it): 30 s of 128-band log-mel (computed in the app, `SkimMel`) → each frame's beat and downbeat logits. Loaded by `SkimBeatModel` for one song and let go after it (nothing held), never at launch; GPU, CPU as fallback; music the user names, read in the process, nothing written but the grid. A Debug build without it, or a model that fails, finds the grid with `SkimBeats` alone |

### Files Lumina writes

Not checked by the script; keep it current by hand.

| Where | What | Removed by |
|---|---|---|
| Container `shoots/index.json` | recent shoots: name, path, volume UUID, counts, first capture time, last photo's name, bookmark | Remove Working Files (per shoot) |
| Container `shoots/<id>/session.json`, `Lumina.json` | decisions and looks; decoder facts | Remove Working Files |
| Container `shoots/<id>/siglip.json` | the ask line's image index: one 768-number vector per photo from the bundled SigLIP 2 model, with the model's name; no pixels | Remove Working Files |
| Container `shoots/<id>/asks.jsonl`, `asks.1.jsonl` | the ask line's real asks (`SetsAskLog`): per ask its text, what it was read as, lemmas, the level that answered, its ops with photo handles (`p12`), its count and time, whether it was applied, look strings before and after, the line's answer, the owner's next move and when (ms after), the build; no photo names, no pixels; at 256 KB the file becomes `asks.1.jsonl`, so at most 512 KB a shoot; never sent anywhere, read only by `Tools/ask-log/export.py` on the Mac | Remove Working Files |
| Container `shoots/<id>/edited/` | Sort's edited tiles: JPEGs of a photo's Edit look on its embedded preview at tile size (`SetsEditedTiles`), named by a hash of the photo's path, the look, the size and the rules file; no names, no metadata | Remove Working Files |
| Container `shoots/<id>/faces.json` | where the faces are in each photo the burst pass looked at (Debug builds: every photo of the shoot): boxes, Vision's capture quality, roll, yaw and how open the eyes are; no pixels, no face prints, no identity | Remove Working Files |
| Container `shoots/<id>/people.json` (Debug builds only) | who is who: per person the photographer named, a name, a role (bride, groom, other), a side, one 768-number Vision feature print and one 192 px JPEG crop of the face from the photo they chose; the shoot's own face prints are never written | Delete all from this Mac on the who's who card; Remove Working Files |
| Container `shoots/<id>/signals.json` | what each photo measures (sharpness, exposure, clipping, where things are in the frame): numbers and the labels `dog` / `cat`, no pixels, no faces' identity | Remove Working Files |
| Container `skim/store.json` (Skim only) | Skim's marks per shoot, with the folder's name, clip count, size and days | Forget marks in Skim's Working memory |
| Container `skim/covers/` (Skim only) | Skim's covers (the page's JPEGs of the clips' first frame) and first measures per shoot, capped at 200 MB | Clear for shoots not open, Re-measure this shoot, and the cap |
| Container `skim/export.json` (Skim only) | the bookmark of the folder Skim's Export saves into | Export ▸ Save to ▸ Ask each time |
| Container `skim/exports.json` (Skim only) | each file Export saved: its path, size and date, the clips it holds with their marks, a bookmark to find it again, at most 500 | Forget in Export's Saved files; the files themselves stay |
| Container `skim/places.json` (Skim only) | bookmarks of the drives and folders the user gave Lumina access to in Export, at most 24 | Remove access in Export's tree |
| A folder Lumina has access to (Skim only) | new empty folders made with New folder in Export's workshop | the user, in Finder |
| Folder chosen under Export ▸ Save to, or picked in the save panel (Skim only) | new `.fcpxml` and cut-list `.txt` files, and Follow's `<clip> matte.mov` and Remove's `<clip> patch.mov` files (Save to folder only), never over one that is there | the user, in Finder |
| Container `Library/Application Support/skim-last.json` (Skim only) | the last shoot's marks and view and bookmarks to its clips, written every 15 s and when the app leaves the front, for Open's "Pick up where you were" | written over by the next shoot opened |
| Folder picked in the save panel (Skim only) | Help ▸ Save a Report… / Open's Save a report: one `.txt` of what the page saw (build, timings, counts, names of clips that didn't read, page errors; no paths, no pictures), for the user to send themselves | the user, in Finder |
| Container `skim/trash.json` (Skim only) | where each clip Skim moved to the Trash came from and where it went, for Put back | Put back, and dropped from the list once a file is no longer in the Trash |
| Opened Skim folder (Skim only) | nothing written; cut clips and their sidecars moved to the system Trash after two clicks | the user, from the Trash (Put Back) |
| Container `ingest/library.json` (Lumina Ingest only, Debug) | the library folder's bookmark; per copied file its key (size + crc32 of the first and last 64 KB), path in the library, SHA-256 and size; up to 8 folders and cards chosen in Ingest (path, name, security-scoped bookmark, a card's volume UUID); the folder pattern | Forget in Ingest's Details; "Forget these" under Drop for the folders |
| Library folder picked in Lumina Ingest (Debug) | verified copies of what Ingest read, and the files beside them with the same stem; temp files while writing | the user, in Finder |
| Container `exports/` | one journal per export | after recovery |
| Container `reports/` | the failure report (roadmap P4, `SetsFailureReport`), one text file per launch: the launch's build, a crash (the launch before did not exit cleanly; an export the journal found cut short), main-thread hangs over 3 s with the bridge ops in flight, bridge ops over 2 s with their file count, files that could not be read (name, size, error), RAW 9 → 8 per file and, in Debug, the ask line's model not answering; a time and a duration on every line; file names only, never folders, unless the preference `reportPaths` is on; `running.txt` marks a launch until it quits; this launch's file stops at 512 KB and the folder stays under 1 MB | the oldest reports, as the folder passes 1 MB; deleting the app's container |
| Container preferences | the page's preferences | deleting the app's container |
| Opened folder | `.xmp` sidecars, `.lumina-bak` | the user |
| Opened folder's `iPhone/` sub-folder (Debug builds only) | Tether iPhone's verified copies of the shots an iPhone on the cable added (JPEG, DNG); a new name (`-2`) rather than over a file | the user |
| Container `pick/tether.json`, `pick/tether-staging/` (Debug builds only) | Tether iPhone's switch; a download while it is checked, removed once copied | Tether iPhone off; staging empties itself |
| Export folder | rendered images and `.xmp` copies; temp files while writing (journaled, removed on the next launch after a crash) | the user |

## Checked rules that are not tables

`trust_check.py` also fails on: a networking API in app code (`URLSession`, `NSURLConnection`,
`NWConnection`, `NWListener`, `CFSocket`, BSD sockets, `WKWebsiteDataStore.default()`; two Debug-only exceptions, `SetsAskModel.swift` and `SetsAskSiglip.swift`, each held to being all inside `#if DEBUG` and naming only `127.0.0.1`); `MLModel` or `import CoreML` outside the two files the Bundled models section names (`SetsAskCoreML` in `SetsAskMatch.swift`, `SkimBeatModel.swift`); a model file the build phase embeds that the Bundled models table does not list; `NSLog`
or `print` in app code; a network URL, `WebSocket`, `XMLHttpRequest`, `EventSource` or
`sendBeacon` in `plumbing.js`; an Action not pinned by commit; a Swift package reference.
