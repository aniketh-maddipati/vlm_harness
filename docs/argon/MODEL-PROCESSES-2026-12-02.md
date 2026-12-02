# Models in processes: what the code does today · hot/dev · 2026-12-02

Read-only audit of `~/Library/Caches/com.lumina.dev/hot` (branch hot/dev). Code facts with file:line; "not
found" where a thing is absent. No number here is estimated. Argon task A6 measures the stall.

## 1. Separate processes

- `Lumina.xcodeproj/project.pbxproj`: two targets, `Lumina` (application, :97) and `LuminaLogicTests` (:120).
  `NSExtension`, `XPCService`, `MachServices`, `.xpc`, `.appex`, helper bundles: not found in the project or `Config/`.
- `Lumina/Info.plist` does not exist (`GENERATE_INFOPLIST_FILE = YES`, :279, :309).
- `Config/Lumina-Sets.entitlements` has `com.apple.security.network.client` (comment: for WebKit); `Config/Lumina.entitlements` has no network key.
- `Process()` / `posix_spawn` / `NSTask` in `Lumina/`: not found. Only the probe launches processes (`Tools/LuminaProbe` Sandbox.swift:281, :314; Runner.swift:573; Guard.swift:121).
- Core ML, llama.cpp, XPC in the app: not found.
- Where each model runs: LM Studio (Qwen3-4B text, Qwen3-VL-4B) and the Python SigLIP server are processes the developer starts by hand (`SetsAskModel.swift:5`: `lms load qwen3-4b-instruct-2507-mlx`). Apple Vision runs in-process (`SetsTags.swift:107-120`).

## 2. How the app talks to the servers

| Call | Endpoint | Session | Request / resource timeout |
|---|---|---|---|
| `askModel` | `http://127.0.0.1:1234/v1/chat/completions` (`SetsAskModel.swift:13`) | its own ephemeral session | 8 s / 10 s (:18-19) |
| `askLocate`, `askIndex` | same host | one shared `locateSession` (:95; index at :271) | 30 s / 40 s (:97-98, "a first answer waits for the model to load") |
| SigLIP `scores`, images | `http://127.0.0.1:1236` (`SetsAskSiglip.swift:14`) | one static session | 30 s / 60 s (:106-107) |
| SigLIP `health()` | `/health` | | `timeoutInterval = 3` (:214) |

- Retries: not found (Swift or JS).
- Cancellation: only the found test: `checkWait: UInt64 = 8_000_000_000` (:58) then `work.cancel()` (:93). `withTaskCancellationHandler`, `URLSessionTask.cancel`: not found.
- Page side: `plumbing.js:10` `native = (op,args) => …postMessage(…)` with no timeout; `match` (:433), `matchIndex` (:422), `askModel` (:536, :579, :718) all go through it. `AbortController`: not found. The page's only 8 s race (`Lumina Sets v12.dc.html:1901`) belongs to `hoCall` (Handoff's file places), not the ask.
- SigLIP server: `Tools/vision-router/siglip_server.py:55` `HTTPServer(('127.0.0.1', port), H).serve_forever()`, one request at a time, no per-request timeout, default port 1236 (:16), image batch 16 (:18).

## 3. A model that hangs or crashes

Call path for ⏎: `askGo` (page :2289, :2408) → with quoted content `askMatchGo` → `L.match` → bridge `askMatch` → `askSiglip.scores` → `post("text")`; a `without` phrase adds a second `scores` call (`SetsBridge.swift:802, :810`); then the found test (`check`, 8 s cap, :830). Otherwise `askModelGo` → `L.askModel` (page :2303) → `matchIndex` (plumbing :605) → the `places` model (:579) → `general` (:597) alongside `planned` (:718); then `askMatchGo` (page :2309).

- Main thread: `SetsBridge` is `@MainActor` (:31; `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor`, pbxproj :289); the network awaits suspend, so the main thread is not held. `SetsHangWatchdog.threshold = 3` s only writes a report line; nothing is restarted.
- Where work waits in line: the SigLIP server is single-threaded, so a live `/text` waits behind a 16-photo `/image` batch; LM Studio is one endpoint for the text ask, locate, indexing and the found test (locate, check and index share `locateSession`); `SetsTags` `maxConcurrentOperationCount = 1` at `.utility` (:44-45); the page does not resend while in flight (`if(this._amQ===q) return true;` :2301; `if(M) return !!M.busy` :2355).
- Paths to a 60 s+ freeze of the ask (the page waits, the app stays responsive): two sequential `scores` calls at 30 / 60 s each plus 8 s check; the model path `places` then `general` at 10 s each before `askMatchGo` starts; nothing on the page ends an op that never returns; a stale request is never cancelled, its result is dropped by `a.q!==q`.

## 4. Priority between a live ask and indexing

None. Fills run `Task.detached(priority: .utility)` (`SetsAskModel.swift:224`, `SetsAskSiglip.swift:155`); live ops have no explicit priority; nothing pauses a fill when an ask arrives ("One fill at a time", :218: a new fill replaces the last). Fills and live asks share the endpoints and the sessions. `noModel` stops a fill after one failed answer (:232, :176) until the page asks again.

## 5. Release vs Debug

All of it is Debug only: `SetsAskModel.swift:1`, `SetsAskSiglip.swift:1` are `#if DEBUG` throughout; `SetsBridge.swift` :42-51, :733-874, :944-947; `window.luminaAsk = true` only under DEBUG (`SetsSchemeHandler.swift:352-357`); `lumina-ask.js` served under `DEBUG || LUMINA_TOOLS` (:47). Flags `LUMINA_ASK_MODEL`, `LUMINA_ASK_VISION_MODEL`. `Component.dbg()` (page :735) gates `luminaCanvas` (:929) and `apvOk` (:2483), not the ask. TRUST rows: I5 (:31), `askModel` / `askLocate` / `askIndex` / `askSiglip` / `askMatch` (:104-108), `127.0.0.1` (:260), check list (:318); `Scripts/trust_check.py:109` `DEBUG_NET`.

## Exists vs missing for "each model in its own process with a timeout and watchdog"

| Piece | Today |
|---|---|
| Process isolation | the models already run outside the app (LM Studio, the Python server); the app starts, owns or restarts none of them |
| Per-request timeout | Swift yes (8/10, 30/40, 30/60, health 3 s); page none; SigLIP server none |
| Cancel a stale request | only the 8 s found test |
| Health check / restart | SigLIP `health()` when a fill starts; no restart anywhere |
| Live asks before indexing | missing |
| Failure shown to the user | a null answer reads "nothing to apply"; `report.fallback` lines go to the log only (`SetsBridge.swift:747, :803`) |

## Measuring the before number (not run)

- Headless Chromium (Linux too): `Tests/web/lib.mjs` `open(browser, bridge, {ask:true})` (:373, :410) with `bridge.slowOps.askModel` / `.askMatch` set to a long delay (:154, :167); not a never-resolving promise from `askModel` itself (`Object.assign` at :250 swallows it). Time ⏎ → first footer text, ⏎ → result, and a key / Esc during the stall. Page only: the Swift timeouts are not in play.
- The Mac: a Debug app build (the probe builds with `LUMINA_TOOLS` only, `Package.swift:27`, so it has no ask ops). Stall knob: a stand-in on 127.0.0.1:1234 and / or :1236 that accepts and never answers; `lms unload` as its own case (likely fails fast). Numbers from the app's `reports/report-*.txt`: `slow` lines (over 2 s), `fallback` lines with durations, `hang` lines (main thread over 3 s). Never type into the app window: the ask is sent through the page's own harness.
- Evidence to `~/LuminaEvidence/model-stall/`.
