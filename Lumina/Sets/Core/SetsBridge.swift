import CryptoKit
import AppKit
import WebKit
import os

/// Where folders come from. The app asks the user (NSOpenPanel); the probe answers from a script.
@MainActor
protocol SetsChooser: AnyObject {
    /// The page asked to open a folder of ARWs (its `<input webkitdirectory>`).
    func chooseSource(allowsDirectories: Bool) async -> URL?
    /// Export needs a destination. `refusal` is set when the previous pick was refused.
    func chooseDestination(label: String, suggested: URL?, refusal: String?) async -> URL?
    /// "Cull this card" in the App Sandbox, the first time for this card (T10): the folder panel,
    /// opened `at` the card's DCIM (or its root), asking for the card named `name`. `refusal` is
    /// set when the previous pick was not on that card.
    func chooseCard(name: String, at: URL, refusal: String?) async -> URL?
    /// Skim's Export with no Save to folder: the save panel for one new file named `name`. An existing file is
    /// refused in the panel, so the pick is always a new file.
    func chooseSaveFile(name: String, suggested: URL?) async -> URL?
    /// Import's "Any SD card": the folder every disk shows up in, let in once. `refusal` as above.
    func chooseCards(at: URL, refusal: String?) async -> URL?
}

extension SetsChooser {
    /// A chooser with no panel of its own for cards (the probe's scripted one) answers from its
    /// source queue.
    func chooseCard(name: String, at: URL, refusal: String?) async -> URL? { await chooseSource(allowsDirectories: true) }
    /// A chooser with no save panel (the probe's, the tests') saves nothing.
    func chooseSaveFile(name: String, suggested: URL?) async -> URL? { nil }
    func chooseCards(at: URL, refusal: String?) async -> URL? { await chooseSource(allowsDirectories: true) }
}

/// Native side of the page's plumbing (see Web/plumbing.js). Owns the folders the user opened,
/// the card watcher and every export.
@MainActor
final class SetsBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var webView: WKWebView?
    let chooser: SetsChooser
    let supportDir: URL
    let cards = SetsCardWatcher()
    /// Reads the opened folders for the page (listing, heads, previews). It also holds the opened
    /// folders by name: the page knows files as "<folder>/<file>".
    let ingest = SetsIngest()
    /// How alike two photos' previews are, for the page's retake stacks (`lumina.near`).
    private(set) lazy var near = SetsNear(ingest: ingest)
    let auto = SetsAuto()
    /// What Vision says is in each photo's preview, for the ask line (`lumina.tags`): on the Mac, every build. Release reads
    /// "people", "with sky" and "says …" from it. The image match uses its labels as a second voice in Debug only.
    private(set) lazy var tags = SetsTags(ingest: ingest)
    /// Where the faces are in each photo's preview, with Vision's capture quality, for the burst pass's face close-ups
    /// (`lumina.faces`): on the Mac, every build, kept per shoot in `faces.json`.
    private(set) lazy var faces = SetsFaces(ingest: ingest)
    /// The shoot whose `faces.json` the next save writes, and whether a save is already waiting (main actor).
    private var facesSaveQueued = false
    /// The ask line's word fixes (`lumina.askWords`): lemma, spelling and nearest word, by NaturalLanguage on the Mac. Every build.
    let askWords = SetsAskWords()
    /// The ask line's examples (`lumina.askExamples`, level 2): the bundled asks with known programs and the shoot's kept ones.
    let askExamples = SetsAskExamples(examples: SetsAskExamples.bundled())
    /// Debug: the ask log's learn-at-once store beside `shoots/` (SetsAskLog.learned: worked asks and ⌥⌘/ notes from every
    /// shoot); nil in Release, which learns from the open shoot's own log only.
    var askLearned: URL? {
        #if DEBUG
        return shoots.root.deletingLastPathComponent().appendingPathComponent(SetsAskLog.learned)
        #else
        return nil
        #endif
    }
    /// The ask line's planner (level 4): off unless the `askPlanner` default (or LUMINA_ASK_PLANNER in Debug) is "fm".
    let askPlanner = SetsAskPlanner()
    #if DEBUG
    /// The ask line's model on the Mac's loopback (`lumina.askModel`, SetsAskModel). Debug builds only.
    let askModel = SetsAskModel()
    /// The ask line's fine-tuned planner on the Mac's loopback (`lumina.askPlanner`, SetsAskPlannerLM). Debug builds only.
    let askPlannerLM = SetsAskPlannerLM()
    let askWake = SetsAskWake()
    /// Better removal, through the helper on the Mac's loopback (`lumina.removal`, SetsRemoval). Debug builds only.
    let removal = SetsRemoval()
    /// The 4B's index of the shoot for the ask line's words (`lumina.askIndex`). Debug builds only.
    private(set) lazy var askIndex = SetsAskIndex(ingest: ingest)
    /// The most photos one `askIndex` call may name `first` (the rows on screen and an ask's candidates).
    static let maxFirst = 240
    /// Each face's age for asks that name people by age (`lumina.ages`). Debug builds only.
    private(set) lazy var askAges = SetsAskAges(ingest: ingest)
    /// Who is who (`lumina.people`): the people the photographer named, found across the shoot's faces. Debug builds only.
    private(set) lazy var askPeople = SetsAskPeople(ingest: ingest)
    /// HEIC and JPEG files that arrived by AirDrop while the Downloads watch was on: the only ones `askPeople` may read
    /// from the watched folder, by name (a reference photo of the bride sent from a phone).
    private var peopleArrivals: Set<String> = []
    #endif
    /// SigLIP 2's embedding of each photo, for wide search (`lumina.match`, `lumina.matchIndex`): the bundled Core ML models
    /// in every build; a Debug build with `LUMINA_ASK_SIGLIP=server` uses the research server on the loopback instead.
    private(set) lazy var askMatch: SetsAskMatch = {
        #if DEBUG
        return SetsAskMatch(ingest: ingest, source: ProcessInfo.processInfo.environment["LUMINA_ASK_SIGLIP"] == "server" ? .server : .coreML)
        #else
        return SetsAskMatch(ingest: ingest)
        #endif
    }()
    /// The selections found in a photo's preview, for Edit's automatic masks (`lumina.masks`).
    private(set) lazy var masks = SetsMasks(ingest: ingest)
    /// What each photo measures (sharpness, focus, exposure, per thing found), for ranking and filters
    /// (`lumina.signals`): Pick's first pass, tile words and S, every Lumina build (Release since 2026-12-03).
    private(set) lazy var signals = SetsSignals(ingest: ingest, masks: masks)
    /// Sensor dust across the frames the page names (`lumina.dust`).
    private(set) lazy var dust = SetsDust(ingest: ingest)
    /// Import's sources (`shelf`): what is on the one Import page, kept across launches.
    private(set) lazy var shelf: ImportShelf = {
        let s = ImportShelf(supportDir: supportDir, access: access)
        s.onDisks = { [weak self] in self?.webView?.evaluateJavaScript("window.__lumina && __lumina.shelfChanged && __lumina.shelfChanged()", completionHandler: nil) }
        s.air.onChange = { [weak self] n, jpeg, run in self?.push("window.__lumina && __lumina.shelfAirdrop && __lumina.shelfAirdrop(\(Self.json(["n": n, "jpeg": jpeg, "run": run] as [String: Any])))") }
        if phoneAirdropStore.read()?.bookmark.isEmpty != false { s.air.rest(in: airdropLanding) }
        return s
    }()
    /// Lumina Ingest's copy and library (Debug, `LUMINA_PAGE=ingest` only; `IngestHost`).
    private(set) lazy var ingestHost: IngestHost = {
        let h = IngestHost(supportDir: supportDir)
        h.webView = webView
        h.onEvent = { [weak self] in self?.onEvent?($0) }
        return h
    }()
    private var pendingSource: URL?
    /// The recent shoot `pendingSource` reopens: the folder keeps that shoot's id wherever its
    /// bookmark found it (renamed or moved), instead of becoming a second shoot.
    private var pendingShoot: String?
    /// The pending folder's photos were already chosen over its clips, so the page doesn't ask again.
    private var pendingAsked = false
    /// The part of `pendingSource` to read (Lumina Ingest's Open in Pick, Debug only); nil: all of it.
    private var pendingOnly: Set<String>?
    /// A part of a folder that grows and stays one shoot (the Import page's AirDrops): its id comes from this, not its files.
    private var pendingKey: String?
    /// Folders dropped on the window (`dropped`), each waiting for the page's `openFolder { drop }`.
    private var pendingDrops: [URL] = []
    /// Of those folders, the ones only some files were grabbed from (Import's tray): those files, by path inside the folder.
    private var dropParts: [URL: Set<String>] = [:]
    /// The part of the open folder the page reads (from `pendingOnly`): the listing is cut to it, and the shoot has
    /// an id of its own and no recent (`IngestHandoff`). Nil for every folder the user opened in Pick itself.
    private var openOnly: Set<String>?
    /// That part was grabbed in Import's tray: it keeps the folder's own id and session.
    private var openedPart = false
    private static let partKey = "import part"
    /// The cards, folders and files handed to the ingest page (its open panel and drops), Debug only: where its
    /// "<folder>/<file>" names are on disk.
    var ingestRoots: [URL] = []
    private var lastOpened: URL?
    /// When the open shoot was opened in this run: a `.lumina-bak` from before it is an earlier session's (`SetsCleanup`).
    private var openedAt = Date()
    /// The folder the user picked for the last export in this run: with the opened folders, the
    /// only places Show in Finder opens (`revealURL`).
    private var lastExport: URL?
    /// The files Skim's Export saved in this run: the only ones Show in Finder and Open in Final Cut take.
    private var skimSaved: Set<String> = []
    /// The workshop's folders this run is reading through their bookmarks (`SkimPlaces`), by path; access stays open
    /// while the app runs, and is let go when a folder is taken off the list.
    private var skimOpenPlaces: [String: URL] = [:]
    /// The open folder's shoot id, volume and place (`SetsShootStore.id(for:)`), taken while it was
    /// being opened. All come from the volume's UUID, which is gone once a card is pulled: asked
    /// again then, the same card would be another shoot and the decisions made while it was out
    /// would be filed under that one. `bookmark` is made then too, while the grant is fresh; nil
    /// for a reopen (the index keeps the one it came through).
    /// Sources added to the open shoot (`addSource`): each held readable until another shoot opens.
    private var mountHolds: [Int] = []
    /// The shoot open in this run, nil before any folder was opened (the hot build's reload returns to it).
    var openShootID: String? { lastOpenedKey?.id }
    private var lastOpenedKey: (id: String, volume: String?, place: String, bookmark: Data?)?
    /// Security-scoped access: the only caller of start / stop (T9).
    let access: SetsAccess
    /// The folder macOS last refused to list (SAFETY.md 5): checkAccess and reopen use it.
    private var deniedFolder: URL?
    /// The folder being listed now. Opening another one cancels it (threat model T5).
    private var listing: Task<(Bool, SetsIngest.Listing), Never>?
    /// The largest session the page may store (threat model T5). A session is a few maps keyed by
    /// path ("100MSDCF/DSC01234.ARW") plus a look string per edited photo: about 280 bytes a photo
    /// with every map set and a look on each, so 16 MB holds about 58,000 photos, more than the
    /// listing lets through as RAW + sidecar pairs (100,000 entries / 2).
    static let maxSessionBytes = 16 << 20
    /// What `shootOpened` takes as a shoot's bodies (T5): a camera's EXIF model name is under 32
    /// bytes, its RAW's path inside the folder under a path's limit, and a shoot has a handful.
    static let maxModelBytes = 64
    static let maxRelBytes = 4096
    static let maxBodies = 16

    /// Why the page's session can't be stored, or nil when it can.
    static func sessionRefusal(_ json: String) -> String? {
        let n = json.utf8.count
        return n > maxSessionBytes ? "session too big: \(n) bytes, the limit is \(maxSessionBytes)" : nil
    }
    let shoots: SetsShootStore
    private(set) var ready = false
    var onEvent: ((String) -> Void)?
    /// The page shows an error in place of its screen (its text), or no longer does (nil): `pageError`.
    var onPageError: ((String?) -> Void)?
    /// The recent-shoots list changed (File ▸ Open Recent).
    var onShootsChanged: (() -> Void)?
    /// Pick's page said it is ready (after plumbing's contract check), every time it loads.
    var onReady: (() -> Void)?
    /// The page's Photos / Video switch (`window.luminaSwitch.go`, Debug builds): the window loads the other page.
    var onSwitchPage: ((SetsPage) -> Void)?
    /// Video's Import step (`luminaSwitch.go('import')`): the window goes to the one Import page, Photos' Open, and the
    /// shoot held there stays closed. True: its folder panel opens too (⌘O in Video).
    var onImportPage: ((Bool) -> Void)?
    /// Video's Export step (`luminaSwitch.go('export')`): the window goes to the one Export page, on Photos' page.
    var onExportPage: (() -> Void)?
    /// What Video would save, held for the one Export (`sideOut`): the Final Cut file its page built and checked, the looks
    /// beside it, small pictures of the clips, and the folder the clips were read from. In memory only, the newest one.
    private var sideOut: SideOut?
    private var sideOutSaved: String?
    /// The folders opened on Import hold clips (`sideClips`): where they are, whether Video was chosen, and the folder
    /// whose photos then wait on Photos, unread (nil when there are none, or they joined the open shoot).
    var onSideClips: ((_ clips: [URL], _ video: Bool, _ photos: URL?) -> Void)?
    /// The folders of the last open (one, or the several of one drop) whose listing names a clip.
    private var clipFolders: [URL] = []
    /// Import was asked for, so the page stays on it when it is ready: no shoot reopens until one is asked for.
    var landOnImport = false
    /// Open's Folder tile: Lumina's folder panel beside its window (true), closed again (false), or toggled (nil).
    var onFolderBeside: ((Bool?) async -> [String: Any])?
    /// The folder the open shoot's folder is in: where the folder panel beside Lumina starts.
    var openFolderParent: String? { lastOpened?.deletingLastPathComponent().path }
    /// Lumina Ingest's Open in Pick (Debug only): the window goes to Pick and opens this folder, or part of it.
    var onIngestToPick: ((IngestHandoff.Plan) -> Void)?
    /// Skim's live AirDrop (SkimAirdrop): clips that settled in the watched folder, on the main thread. The window hands
    /// them to the page as Add clips (`SetsWindowController.skimAirdropArrived`).
    var onAirdrop: (([URL]) -> Void)?
    /// The watch stopped by itself (the folder moved, was deleted or can't be read): the new state, for the page.
    var onAirdropState: (([String: Any]) -> Void)?
    /// The Edit canvas (addendum §2): native pixels over the page's canvas rect, or the image
    /// fallback path when there is no Metal device. Made by `attachCanvas` once the web view is up.
    private(set) var canvas: LookCanvasController?
    private var canvasError: String?
    /// The open shoot's id and header (`Lumina.json`): the decoder map per body and the pin.
    private(set) var shootId: String?
    private(set) var header = LookShootHeader()
    private var probing: Set<String> = []
    /// The body of the photo on the Edit canvas ("?" when the page read no model), so a decoder
    /// map that lands after `canvasEnter` reaches it.
    private var canvasModel: String?
    /// Counts `canvasEnter`: one that waited on the decoder map never lands after a newer one.
    private var canvasEnters = 0
    /// ⌘R: Finder, with the file selected. The probe swaps this out so a fuzz run never brings
    /// Finder forward on the desktop of whoever is using the Mac.
    var reveal: (URL) -> Void = { NSWorkspace.shared.activateFileViewerSelecting([$0]) }
    /// The local failure report (roadmap P4, `SetsFailureReport`): one text file per launch under the
    /// container's `reports/`, read by the page's `report` op after a click, never sent anywhere.
    let report: SetsFailureReport
    /// The ops in flight, for the hang watchdog (which asks from its own thread while the main
    /// thread is stuck, so this is a lock, not the actor) and for the `slow` lines.
    nonisolated private let flightLock = NSLock()
    nonisolated(unsafe) private var inflight: [Int: (op: String, since: Date)] = [:]
    nonisolated(unsafe) private var flightSeq = 0
    private var watchdog: SetsHangWatchdog?
    /// The hand kit's detent tick (Edit's soft stops): a Force Touch trackpad's alignment haptic. The probe and
    /// the tests swap it out; a Mac without a Force Touch trackpad simply feels nothing.
    var haptic: () -> Void = { NSHapticFeedbackManager.defaultPerformer.perform(.alignment, performanceTime: .now) }
    /// Handoff's Show in Finder and Delete in Finder…: Finder, with these selected (swapped out by the probe and the tests too).
    var revealAll: ([URL]) -> Void = { NSWorkspace.shared.activateFileViewerSelecting($0) }
    /// Handoff's Open in Lightroom: hands folders or files to Lightroom or Lightroom Classic (swapped out by the tests).
    var openInApp: ([URL], URL) async -> Bool = { urls, app in (try? await NSWorkspace.shared.open(urls, withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())) != nil }

    /// After Lightroom has opened them: Lumina's window to the left half of its screen, Lightroom's to the right
    /// (`SetsSideBySide`; swapped out by the probe and the tests, which move no window).
    var sideBySide: ([String]) async -> SetsSideBySide.Outcome = { await SetsSideBySide.place(bundleIDs: $0) }

    init(chooser: SetsChooser, supportDir: URL, access: SetsAccess? = nil) {
        self.chooser = chooser
        self.supportDir = supportDir
        self.shoots = SetsShootStore(supportDir: supportDir)
        self.access = access ?? SetsAccess()
        self.report = SetsFailureReport(directory: supportDir.appendingPathComponent("reports", isDirectory: true))
        LookPatch.Store.shared.directory = supportDir.appendingPathComponent("removals", isDirectory: true)
        self.report.includePaths = Self.prefs?["reportPaths"] as? Bool == true
        super.init()
        SetsAccess.removeLegacyBookmarks(supportDir: supportDir)
        self.access.onLog = { [weak self] in self?.onEvent?("access: \($0)") }
        cards.onChange = { [weak self] card, removed in self?.cardChanged(card, removed: removed) }
        // A card the sandbox will not let the app list (T10): the grant kept for it, if any; and
        // its hold let go when it goes.
        cards.grant = { [weak self] uuid, volume in self?.cardGrant(uuid: uuid, volume: volume) }
        cards.release = { [weak self] uuid in self?.access.releaseCard(uuid) }
        cards.onWillUnmount = { [weak self] volume in
            guard let self else { return }
            let stopped = self.ingest.markGone(volume: volume)
            if !stopped.isEmpty { self.onEvent?("eject: stopped reading \(stopped.joined(separator: ", "))") }
        }
    }

    func install(in conf: WKWebViewConfiguration) {
        conf.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "lumina")
    }

    // MARK: The Edit canvas

    /// Lays the canvas overlay into `host` (above the web view). Nil host, no rules file or no
    /// Metal device → the image path, which plumbing drives through `lumina://render`.
    func attachCanvas(host: NSView?) {
        guard canvas == nil else { return }
        // LUMINA_CANVAS=image forces the image path (the probe measures both). Debug builds and
        // the probe only; the app's Release build has no such read (S4).
        #if DEBUG || LUMINA_TOOLS
        let host = ProcessInfo.processInfo.environment["LUMINA_CANVAS"] == "image" ? nil : host
        #endif
        do {
            let pipe = try LookPipeline(rules: LookRules.bundled())
            let c = LookCanvasController(pipeline: pipe, host: host)
            c.onFacts = { [weak self] facts in self?.push("__lumina.editFacts(\(Self.json(facts)))") }
            c.onStats = { [weak self] stats in self?.push("__lumina.editStats(\(Self.json(stats)))") }
            c.onPresented = { [weak self] seq in self?.push("__lumina.editPresented(\(seq))") }
            c.onDecoderFallback = { [weak self] rel, from, to in
                self?.onEvent?("raw \(from) failed for \(rel): using raw \(to)")
                self?.report.fallback(what: "Edit canvas · \((rel as NSString).lastPathComponent)", from: "raw \(from)", to: "raw \(to)", reason: nil, duration: nil)
            }
            // A look's `mask:` tokens and `showMask` draw the photo's masks: the page's own finding
            // (`lumina.masks`, cached), else found on the embedded preview the canvas was given.
            c.findMasks = { [weak self] rel, pv, done in
                guard let self else { done(nil); return }
                let p = pv.map { SetsIngest.Preview(rel: rel, offset: $0.offset, length: $0.length, orientation: $0.orientation) }
                let masks = self.masks
                Task { done(await masks.masks(rel: rel, preview: p)) }
            }
            canvas = c
            onEvent?("canvas: \(c.path.rawValue)")
        } catch {
            canvasError = "\(error)"
            onEvent?("canvas: image (\(error))")
        }
    }

    private func push(_ js: String) {
        guard ready else { return }
        webView?.evaluateJavaScript("window.__lumina && \(js)", completionHandler: nil)
    }

    static func json(_ v: Any) -> String {
        (try? JSONSerialization.data(withJSONObject: v, options: [.fragmentsAllowed])).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
    }

    private func preview(_ d: Any?) -> LookBases.PreviewFallback? {
        guard let p = d as? [String: Any] else { return nil }
        let o = SetsNumber.fileRange(p["o"]), l = SetsNumber.fileRange(p["l"])
        guard o > 0, l > 0 else { return nil }
        return LookBases.PreviewFallback(offset: o, length: l, orientation: SetsNumber.orientation(p["ori"]))
    }

    /// A photo's embedded preview as the page names it: `{p, o, l, ori}` (numbers or strings).
    nonisolated static func ingestPreview(_ d: Any?) -> SetsIngest.Preview? {
        guard let i = d as? [String: Any], let rel = i["p"] as? String else { return nil }
        return SetsIngest.Preview(rel: rel, offset: SetsNumber.fileRange(i["o"]), length: SetsNumber.fileRange(i["l"]),
                                  orientation: SetsNumber.orientation(i["ori"]))
    }

    private func roi(_ d: Any?) -> LookCanvasSchedule.ROI? {
        SetsNumber.roi(d).map { LookCanvasSchedule.ROI(x: $0.x, y: $0.y, w: $0.w, h: $0.h) }
    }

    /// A box in CSS px from the viewport's top-left (`canvasZoom`'s crop frame). Missing or not a
    /// positive size: nil, the canvas draws no dim.
    private static func viewportBox(_ v: Any?) -> CGRect? {
        guard let d = v as? [String: Any], d["w"] != nil, d["h"] != nil, let r = SetsNumber.canvasRect(d), r.width > 0, r.height > 0 else { return nil }
        return r
    }

    /// Writes the open shoot's `faces.json` a second after the last face measured, once.
    private func saveFacesSoon() {
        guard !facesSaveQueued, let id = shootId else { return }
        facesSaveQueued = true
        let faces = faces, shoots = shoots
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            self?.facesSaveQueued = false
            guard self?.shootId == id, let json = try? JSONEncoder().encode(faces.kept()) else { return }
            try? shoots.saveFaces(id, json)
        }
    }

    /// What the page's facts line and the probe read: the canvas path, the shoot's decoder map,
    /// the pin and whether an update is on offer.
    func editFacts() -> [String: Any] {
        let orNull = { (v: Int?) -> Any in v.map { $0 as Any } ?? NSNull() }
        var out: [String: Any] = ["canvas": canvas?.path.rawValue ?? "image", "raw9": header.raw9Active, "raw9Present": header.bodies.values.contains(where: \.raw9),
                                  "decoder": orNull(header.decoderVersion), "newest": orNull(header.newest), "offerUpdate": header.offersUpdate,
                                  "slowed": LookDecoderProbe.slowed,
                                  "bodies": header.bodies.mapValues { ["supported": $0.supported, "raw9": $0.raw9, "fastest": orNull($0.fastest), "developMs": $0.developMs] as [String: Any] }]
        if let e = canvasError { out["canvasError"] = e }
        return out
    }

    /// The decoder versions for one body: the canvas tier and the region / export tier.
    private func decoders(for model: String?) -> (canvas: Int?, region: Int?) {
        let body = model.flatMap { header.bodies[$0] }
        return (LookRawPolicy.version(for: .canvas, body: body, pinned: header.decoderVersion), LookRawPolicy.version(for: .region, body: body, pinned: header.decoderVersion))
    }

    /// Measures the decoder map for bodies not yet in the header, at `.utility`, one RAW per
    /// body; then pins the shoot (first open only) and tells the page.
    private func probeBodies(_ bodies: [String: String]) {
        guard let id = shootId else { return }
        let todo = bodies.filter { header.bodies[$0.key] == nil && !probing.contains($0.key) }.compactMap { m, rel in ingest.resolve(rel).map { (m, $0) } }
        guard !todo.isEmpty else { return }
        for (m, _) in todo { probing.insert(m) }
        let rules = canvas?.pipeline.rules ?? (try? LookRules.bundled()) ?? LookRules()
        Task.detached(priority: .utility) { [weak self] in
            var found: [(String, LookDecoderInfo)] = []
            for (m, url) in todo { found.append((m, LookDecoderProbe.probe(url: url, rules: rules))) }
            let done = found
            await MainActor.run {
                guard let self, self.shootId == id else { return }
                for (m, info) in done { self.header.bodies[m] = info; self.probing.remove(m) }
                if self.header.decoderVersion == nil, let pin = LookRawPolicy.pin(for: self.header.bodies) {
                    self.header.decoderVersion = pin
                    self.header.pinnedAt = Date()
                    self.header.pinnedOn = ProcessInfo.processInfo.operatingSystemVersionString
                }
                try? self.shoots.saveHeader(id, self.header)
                if let m = self.canvasModel, done.contains(where: { $0.0 == m }) {
                    let d = self.decoders(for: m)
                    self.canvas?.setDecoders(decoder: d.canvas, regionDecoder: d.region)
                }
                self.onEvent?("decoders: " + done.map { "\($0.0) \($0.1.supported) raw9=\($0.1.raw9) fastest=\($0.1.fastest ?? 0)" }.joined(separator: "; ") + " · pinned \(self.header.decoderVersion ?? 0)")
                self.push("__lumina.editHeader(\(Self.json(self.editFacts())))")
            }
        }
    }

    // MARK: Opening folders

    /// Skim's pick (the page's file input, `chooseClips`): the folder its clips are in becomes the open shoot's
    /// folder, which the storage line's drive and Trash ops read (`SkimTrash.folder(of:)`).
    func skimOpened(_ urls: [URL]) {
        lastOpened = SkimTrash.folder(of: urls)
    }

    /// Called from the web view's UI delegate for the page's folder input.
    func openPanel(allowsDirectories: Bool) async -> [URL]? {
        let url: URL?
        let reopening: String?
        let only = pendingOnly
        pendingOnly = nil
        let key = pendingKey
        pendingKey = nil
        if let pending = pendingSource { url = pending; reopening = pendingShoot; pendingSource = nil; pendingShoot = nil }
        else { url = await chooser.chooseSource(allowsDirectories: allowsDirectories); reopening = nil }
        guard let url else { return nil }
        openOnly = reopening == nil ? only : nil
        // The open shoot is this folder now. A reopen already started its access (scoped); a
        // panel's pick needs none, and the shoot open before is let go either way.
        if let old = lastOpened { ingest.unmount(under: old.lastPathComponent) }
        for token in mountHolds { access.release(token) }
        mountHolds = []
        access.openShoot(url, scoped: false)
        ingest.register(url)
        lastOpened = url
        openedAt = Date()
        let place = SetsShootStore.id(for: url), volume = SetsFileOps.volumeID(url)
        // A recent's own id; else the shoot that is at this place; else a recent renamed or moved
        // here since (its bookmark follows it); else a new shoot.
        openedPart = openOnly != nil && key == Self.partKey
        let id = reopening ?? (openedPart ? nil : openOnly).map { IngestHandoff.subsetID(place: place, only: key.map { [$0] } ?? $0) } ?? shoots.index().first(where: { $0.currentPlace == place })?.id
            ?? access.movedShoot(to: url, volume: volume, in: shoots)?.id ?? shoots.shootID(at: place)
        // The bookmark the index keeps, made while the grant is fresh. The only one: there is no
        // second copy elsewhere.
        lastOpenedKey = (id, volume, place, reopening == nil ? try? url.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) : nil)
        onEvent?("opened \(url.path)")      // exactly this: the probe's sandbox checks read the path from it
        if id != place { onEvent?("shoot \(id) is at a new place \(place)" + (reopening == nil ? " (picked)" : " (reopened)")) }
        return [url]
    }

    /// Opens a folder in the page as if the user picked it (menu, "Cull this card", a recent).
    /// `shoot`: the recent shoot this is, whatever its folder is called now.
    func open(_ url: URL, shoot: String? = nil, only: Set<String>? = nil, asked: Bool = false) {
        pendingAsked = asked || shoot != nil || only != nil
        pendingSource = url
        pendingShoot = shoot
        pendingOnly = only
        webView?.evaluateJavaScript("window.__lumina && __lumina.openFolder()", completionHandler: nil)
    }

    /// Folders dropped on Pick's window (`SetsDropWebView`): the page asks for each in turn (`openFolder { drop }`),
    /// and each joins the shoot that is open, or opens one. Read in place, as a folder picked in the panel is.
    func dropped(_ folders: [URL]) {
        pendingDrops = Array(folders.prefix(16)); dropParts = [:]
        onEvent?("dropped \(pendingDrops.count) folder(s)")
        webView?.evaluateJavaScript("window.__lumina && __lumina.dropped(\(pendingDrops.count))", completionHandler: nil)
        if let done = onFolderBeside { Task { @MainActor in _ = await done(false) } }   // the drop is in: the panel beside Lumina goes
    }

    /// Lumina Ingest's Open in Pick (`ingestToPick`, Debug only): the folder Pick opens for the page's files, or why
    /// not (`["refused": line]`). The window then goes to Pick and opens it (`onIngestToPick`).
    func ingestToPick(_ paths: [String], whole: Bool, keys: [String] = []) async -> Any {
        // Every photo shown already copied and checked: Pick opens the library's copies (one folder, whatever
        // the sources were, and the cards can go). Otherwise the sources themselves.
        let fromLibrary = ingestHost.libraryPaths(keys: keys)
        let planned = fromLibrary.map { IngestHandoff.plan(paths: $0.paths, whole: false, roots: [$0.root]) }
            ?? IngestHandoff.plan(paths: paths, whole: whole, roots: ingestRoots)
        switch planned {
        case .failure(let why): return ["refused": why.rawValue]
        case .success(var plan):
            let folder = plan.folder
            let (denied, all) = await Task.detached(priority: .userInitiated) { () -> (Bool, Set<String>?) in
                if SetsIngest.accessDenied(folder) { return (true, nil) }
                let l = SetsIngest.list(folder)
                return (false, l.stopped == nil ? Set(l.files.map { String($0.rel.dropFirst(l.name.count + 1)) }) : nil)
            }.value
            guard !denied else { return ["refused": IngestHandoff.Refusal.unknown.rawValue] }
            // Every RAW Pick would read there: that folder, opened as the user would open it.
            if let only = plan.only, let all, all.isSubset(of: only) { plan.only = nil }
            onEvent?("ingest → pick \(plan.folder.path)\(plan.only.map { " · \($0.count) files" } ?? "")")
            onIngestToPick?(plan)
            return true
        }
    }

    /// No shoot is open any more (File ▸ Close Shoot, or the page started over): its folder's
    /// access is stopped.
    func closeShoot() {
        access.closeShoot(); openOnly = nil
        // The sources added to it go with it.
        if let old = lastOpened { ingest.unmount(under: old.lastPathComponent) }
        for token in mountHolds { access.release(token) }
        mountHolds = []
    }

    /// The window is about to load the other page (the Photos / Video switch): Pick's page is no longer there to
    /// be told about cards, and the Edit canvas leaves the screen with it.
    func pageLeaving() {
        ready = false
        canvas?.leave()
    }

    func resolve(_ rel: String) -> URL? { ingest.resolve(rel) }      // no ../ escapes

    // MARK: Cards

    private func cardChanged(_ card: SetsCardWatcher.Card?, removed: SetsCardWatcher.Card?) {
        // Pulled: stop every read on it first, then tell the page what it has.
        let stopped = removed.map { ingest.markGone(volume: $0.volume) } ?? []
        if let removed { shelf.letGo(of: removed.volume) }          // pulled without an eject: its tile keeps its place, not its access
        if let card, !ingest.revive(volume: card.volume).isEmpty { onEvent?("card back: its folders read again") }
        if card != nil { _ = shelveCard() }
        let names = (try? JSONSerialization.data(withJSONObject: stopped)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
        // Whether the open shoot lives on the volume that came or went (SAFETY.md 3).
        let ours = { (volume: URL) -> Bool in
            guard let open = self.lastOpened else { return false }
            let v = SetsIngest.plainPath(volume), o = SetsIngest.plainPath(open)
            return o == v || o.hasPrefix(v + "/")
        }
        var js: String
        if let card {
            js = "window.__lumina && __lumina.card(true, \(cardJSON(card)))"
            if ours(card.volume) { js += "; window.__lumina && __lumina.cardBack()" }
        } else {
            js = "window.__lumina && __lumina.cardGone(\(names), \(removed.map { ours($0.volume) } ?? false))"
        }
        if ready { webView?.evaluateJavaScript(js, completionHandler: nil) }
        onEvent?(card.map { "card in \($0.uuid)" } ?? "card out \(removed?.uuid ?? "?")" + (stopped.isEmpty ? "" : " · stopped reading \(stopped.joined(separator: ", "))"))
    }

    /// The page's card: `{name, photos, bytes, sony, uuid, path}` as before, plus `known` and
    /// `grant`. A card the app may not read yet (sandbox, first time) has `known: false` and
    /// `photos`, `bytes`, `sony` null: they cannot be known before the user picks it.
    func cardJSON(_ c: SetsCardWatcher.Card) -> String {
        let none = NSNull()
        let o: [String: Any] = ["name": c.name, "photos": c.known ? c.arwCount : none, "bytes": c.known ? c.bytes : none, "sony": c.known ? c.sony : none,
                                "uuid": c.uuid, "path": c.volume.path, "known": c.known, "grant": c.grant ?? none]
        return (try? JSONSerialization.data(withJSONObject: o)).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
    }

    private var cardGrants: SetsCardGrants { SetsCardGrants(supportDir: supportDir) }

    /// A grant kept for this card, its access started and held while it is in: the bookmark made
    /// when it was picked for "Cull this card" (`cards.json`, by volume UUID), else a recent shoot
    /// opened at the card's root or DCIM (File ▸ Open on the card; its bookmark is in the index).
    /// How it was found, or nil.
    private func cardGrant(uuid: String, volume: URL) -> String? {
        if let data = cardGrants.bookmark(uuid) {
            if let r = access.holdCard(uuid, bookmark: data) {
                if r.stale, let renewed = access.makeBookmark(r.url) { try? cardGrants.save(uuid, bookmark: renewed, path: r.url.path) }
                onEvent?("card \(uuid): granted by its bookmark (\(r.url.lastPathComponent))")
                return "bookmark"
            }
        }
        let v = SetsIngest.plainPath(volume)
        for s in shoots.index() where s.volumeUUID == uuid {
            guard let data = s.bookmark, let at = access.peek(data) else { continue }
            let p = SetsIngest.plainPath(at)
            guard p == v || p.lowercased() == v.lowercased() + "/dcim", access.holdCard(uuid, bookmark: data) != nil else { continue }
            onEvent?("card \(uuid): granted by recent shoot \(s.id)")
            return "recent"
        }
        // Every card let in at once (Import's "Any SD card"). Where macOS still keeps this one back, it stays one to click.
        if let data = cardGrants.bookmark(Self.anyCard), access.holdCard(uuid, bookmark: data) != nil {
            let got = cards.access(volume.appendingPathComponent("DCIM"))
            onEvent?("card \(uuid): any card, \(got)")
            if got != .refused { return "any" }
            access.releaseCard(uuid)
        }
        return nil
    }

    static let anyCard = "any"
    /// Where disks show up; a test points it at its own folder.
    var volumes = URL(fileURLWithPath: "/Volumes", isDirectory: true)

    /// "Any SD card": the folder the Mac shows disks in, picked once and kept, so a card never seen before needs no click.
    /// Used for cards only (`cardGrant`): no other disk is looked into through it.
    private func grantCards() async -> [String: Any] {
        var refusal: String?
        while true {
            guard let picked = await chooser.chooseCards(at: volumes, refusal: refusal) else { return ["on": false] }
            guard SetsIngest.plainPath(picked) == SetsIngest.plainPath(volumes) else { refusal = "Don’t pick a disk. Leave the list as it opens and click Let In Any Card."; continue }
            guard let data = access.makeBookmark(picked) else { return ["on": false, "why": "macOS did not let Lumina keep that · click each card instead"] }
            do { try cardGrants.save(Self.anyCard, bookmark: data, path: picked.path) } catch { return ["on": false, "why": "Lumina could not remember that · \(error.localizedDescription)"] }
            break
        }
        var id: String?
        if let c = cards.current, !c.known {
            cards.mounted(c.volume)
            if cards.current?.known == true { id = shelveCard() }
            else if cards.current != nil { return ["on": true, "why": "macOS still wants a click for this card"] }
        }
        return ["on": true, "id": id as Any? ?? NSNull()]
    }

    /// Why a folder picked for "Cull this card" is refused (the panel asks again with it), or nil:
    /// only the card's own root or its DCIM folder will do.
    nonisolated static func cardPickRefusal(_ picked: URL, volume: URL, name: String) -> String? {
        let p = SetsIngest.plainPath(picked), v = SetsIngest.plainPath(volume)
        if p == v || p.lowercased() == v.lowercased() + "/dcim" { return nil }
        if p.hasPrefix(v + "/") { return "Choose the card \(name) itself, or its DCIM folder." }
        return "That folder is not on the card \(name). Choose the card."
    }

    /// "Cull this card": the card's DCIM folder, read in place. In the App Sandbox the first time
    /// for a card, the panel opens on it first; the pick is held while the card is in and kept as a
    /// bookmark by volume UUID, so the next time needs no panel. True when the page should not
    /// fall back to its own action (opened, or the user cancelled the panel).
    func cullCard() async -> Bool { await cullCard(add: false) as? Bool ?? true }

    /// `add` (Open's sources add up): with another shoot open, the card's folder joins it as an added source does
    /// (`addSource`: read in place, nothing written to the card) and the answer is that listing.
    func cullCard(add: Bool) async -> Any {
        guard cards.current != nil else { return false }
        switch await grantCard() {
        case .granted: break
        case .cancelled: return true
        case .none: return false
        }
        guard let now = cards.current, now.known, let dcim = now.folders.first?.deletingLastPathComponent() else { return false }
        if add, let shoot = lastOpened, ingest.root(named: shoot.lastPathComponent) != nil { return await addSource(dcim, to: shoot) }
        open(dcim)
        return true
    }

    /// The tiles the open shoot came from, and its id: after a visit to Video the same folders open again, not only the first.
    private var shelfShoot: (ids: [String], only: [String: [String]], id: String)?
    private var shelfAsked: (ids: [String], only: [String: [String]])?
    private var shelfVideo: Set<String> = []
    private var shelfVideoAir: Set<String> = []
    /// The clip clicked on Import: Video opens with it up (`SetsWindowController` hands it over once).
    var videoAt: String?
    /// Whether Video still has the clips it was opened with (the window knows).
    var videoHeld: (() -> Bool)?

    func reopenShelf(_ id: String) -> Bool {
        guard let s = shelfShoot, s.id == id else { return false }
        webView?.evaluateJavaScript("window.__lumina && __lumina.shelfOpen(\(Self.json(s.ids)), \(Self.json(s.only)))", completionHandler: nil)
        return true
    }

    /// Before macOS lets Lumina look inside: a disk macOS calls removable is a card in a slot or reader; an SSD on a cable is not.
    nonisolated static func looksLikeCard(_ volume: URL) -> Bool { (try? volume.resourceValues(forKeys: [.volumeIsRemovableKey]))?.volumeIsRemovable == true }

    private enum CardGrant { case granted, cancelled, none }

    /// The card in the slot made readable: at once when it is, else through the folder panel, the first time for this card.
    /// `other`: what to do with a disk that turned out to be no card (Import adds it as the drive it is).
    private func grantCard(other: ((URL) -> Void)? = nil) async -> CardGrant {
        guard let card = cards.current else { return .none }
        if !card.known {
            let dcim = card.volume.appendingPathComponent("DCIM")
            let at = FileManager.default.fileExists(atPath: dcim.path) ? dcim : card.volume
            var refusal: String?
            while true {
                onEvent?("card panel at \(at.path)" + (refusal == nil ? "" : " (again)"))
                guard let picked = await chooser.chooseCard(name: card.name, at: at, refusal: refusal) else { onEvent?("card panel cancelled"); return .cancelled }
                guard cards.current?.uuid == card.uuid else { onEvent?("card panel: the card went meanwhile"); return .cancelled }
                if let why = Self.cardPickRefusal(picked, volume: card.volume, name: card.name) { refusal = why; onEvent?("refused card pick \(picked.path)"); continue }
                access.holdCard(card.uuid, picked: picked)
                if let data = access.makeBookmark(picked) {
                    do { try cardGrants.save(card.uuid, bookmark: data, path: picked.path) } catch { onEvent?("card \(card.uuid): bookmark not saved (\(error))") }
                } else { onEvent?("card \(card.uuid): no bookmark for \(picked.path)") }
                onEvent?("card \(card.uuid): granted by panel (\(picked.lastPathComponent))")
                guard cards.granted(card.uuid) else { other?(picked); access.releaseCard(card.uuid); return .none }
                break
            }
        }
        return .granted
    }

    // MARK: Import's sources

    /// The card in the slot goes on the Import page by itself once Lumina may read it (its DCIM folder, under the card's name).
    private func shelveCard() -> String? {
        guard SetsPage.switchable, let c = cards.current, c.known, let dcim = c.folders.first?.deletingLastPathComponent() else { return nil }
        return shelf.add(dcim, name: c.name, card: true)
    }

    /// A folder dropped, chosen or opened anywhere in the app is on the Import page too.
    @discardableResult private func shelve(_ url: URL) -> String? {
        guard SetsPage.switchable else { return nil }
        let name = url.lastPathComponent == "DCIM" ? (try? url.resourceValues(forKeys: [.volumeNameKey]))?.volumeName : nil
        return shelf.add(url, name: name, card: SetsFileOps.isCard(url))
    }

    /// `shelf`: Import's list of folders and cards (`ImportShelf`). Lists names and makes a tile's few previews; opening is
    /// the page's own ask, as the folders of one drop (photos) or Video's (`onSideClips`).
    /// The one Export's hold on Video (`lumina.side`, `luminaSwitch.put`). Video's page puts; Photos' page asks what there is
    /// (never the file's text), has it saved to a place Lumina was let into, or beside the clips, and hands the saved file
    /// to Final Cut or shows it in Finder. Saving is SkimExport's: a new file, never over one, read back, never on a card.
    private func sideOutOp(_ body: [String: Any]) async -> Any {
        guard SetsPage.switchable else { return NSNull() }
        switch body["act"] as? String {
        case "put":
            guard SetsPage.current == .skim, let out = body["out"] as? [String: Any] else { return false }
            let next = SideOut(out, clips: lastOpened)
            if next?.at != sideOut?.at { sideOutSaved = nil }
            sideOut = next
            return true
        case "get":
            guard SetsPage.current == .pick, let o = sideOut else { return NSNull() }
            return o.json(card: o.clips.map(SetsFileOps.isCard) ?? false)
        case "save":
            guard SetsPage.current == .pick, let o = sideOut, o.ok else { return ["ok": false, "why": "There is no Final Cut file to save."] }
            let want = body["dir"] as? String ?? ""
            if !want.isEmpty, !pickGranted(want) { return ["ok": false, "why": "Lumina has no access to that folder. Add it again."] }
            guard let dir = want.isEmpty ? o.clips : URL(fileURLWithPath: want, isDirectory: true) else { return ["ok": false, "why": "The Mac did not say where the clips are. Choose a folder."] }
            if SetsFileOps.isCard(dir) { return ["ok": false, "why": Self.skimCardRefusal] }
            let scoped = dir.startAccessingSecurityScopedResource()
            let (saved, missed) = await Task.detached(priority: .userInitiated) { () -> (SkimExport.Saved, Int) in
                let saved = SkimExport.save(o.text, name: o.name, into: dir)
                return (saved, saved.ok ? o.luts.filter { !SkimExport.save($0.text, name: $0.file, into: dir).ok }.count : 0)
            }.value
            if scoped { dir.stopAccessingSecurityScopedResource() }
            guard saved.ok else { return saved.json }
            skimSaved.insert(saved.path)
            sideOutSaved = saved.path
            onEvent?("side export saved \(saved.path)")
            if let note = o.note, let kind = note["kind"] as? String, let shoot = note["shoot"] as? String {
                let bm = try? URL(fileURLWithPath: saved.path).bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil)
                skimLedger.record(path: saved.path, kind: kind, shoot: shoot, clips: note["clips"] as? [String: String] ?? [:], opts: note["opts"] as? [String: Bool] ?? [:], bookmark: bm)
            }
            var out = saved.json
            out["fc"] = Self.finalCut() != nil
            if missed > 0 { out["why"] = "\(missed) of \(o.luts.count) looks were not saved beside it." }
            // Final Cut reads a clip's look only from its own Custom LUTs folder.
            if !o.luts.isEmpty {
                if let root = skimLutsFolder() {
                    let items = o.luts.map { (rel: $0.rel, text: $0.text) }, open = root.startAccessingSecurityScopedResource()
                    let bad = await Task.detached(priority: .userInitiated) { items.filter { !SkimExport.installLUT($0.text, rel: $0.rel, into: root).ok }.count }.value
                    if open { root.stopAccessingSecurityScopedResource() }
                    if bad > 0 { out["why"] = "\(bad) of \(items.count) looks did not go into Final Cut. See Details." }
                } else { out["why"] = "Final Cut can’t see the looks yet. Give access in Details." }
            }
            return out
        case "open":
            guard let path = sideOutSaved, FileManager.default.fileExists(atPath: path) else { return ["ok": false, "why": "The Final Cut file is not where it was saved."] }
            guard let app = Self.finalCut() else { return ["ok": false, "why": "Final Cut Pro is not on this Mac."] }
            let ok = (try? await NSWorkspace.shared.open([URL(fileURLWithPath: path)], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())) != nil
            return ["ok": ok, "why": ok ? "" : "Final Cut Pro did not open it."] as [String: Any]
        case "reveal":
            guard let path = sideOutSaved, FileManager.default.fileExists(atPath: path) else { return false }
            reveal(URL(fileURLWithPath: path))
            return true
        default: return NSNull()
        }
    }

    private func shelfOp(_ body: [String: Any]) async -> Any {
        guard SetsPage.switchable, SetsPage.current == .pick else { return NSNull() }
        let id = body["id"] as? String ?? ""
        switch body["act"] as? String {
        case "list":
            let waiting = cards.current.flatMap { $0.known || shelf.has(volume: $0.volume) ? nil : $0 }
            return ["sources": shelf.list(), "card": waiting?.name as Any? ?? NSNull(), "drive": waiting.map { !Self.looksLikeCard($0.volume) } ?? false,
                    "cards": cardGrants.bookmark(Self.anyCard) != nil, "guests": shelf.air.guests] as [String: Any]
        case "take":            // the folders just dropped, or chosen in the panel
            let urls = pendingDrops
            pendingDrops = []
            return urls.compactMap { shelve($0) }
        case "card":            // the click on a card Lumina has not been let into yet
            var drive: String?
            guard await grantCard(other: { drive = self.shelve($0) }) == .granted else { return drive as Any? ?? NSNull() }
            return shelveCard() as Any? ?? NSNull()
        case "cards": return await grantCards()
        case "panel":           // full screen, where the panel can't stand beside the window
            guard let picked = await chooser.chooseSource(allowsDirectories: true), let id = shelve(picked) else { return [String]() }
            return [id]
        case "look": return await shelf.look(id, again: body["again"] as? Bool == true) as Any? ?? NSNull()
        case "facts":           // the days and cameras, read from a bounded number of heads; what the phone holds may fit now
            let f = await shelf.facts(id)
            await shelf.air.again()
            return f as Any? ?? NSNull()
        case "seen": shelf.seen(id); return true
        case "assign":          // a photo AirDrop brought, dragged to another tile
            shelf.air.assign((body["names"] as? [String] ?? []).map { $0.hasPrefix(ImportShelf.drop) ? String($0.dropFirst(ImportShelf.drop.count)) : $0 }, to: id); return true
        case "airUndo": if let r = body["run"] as? Int { shelf.air.undo(r) }; return true
        case "airRedo": if let r = body["run"] as? Int { shelf.air.redo(r) }; return true
        case "letIn": return await shelf.air.letIn()
        case "shutOut": shelf.air.shutOut(body["models"] as? [String] ?? []); return true
        case "arrivals": return await shelfArrivals(body)
        case "pic":
            guard let rel = body["rel"] as? String else { return NSNull() }
            return await shelf.pic(id, rel, large: body["large"] as? Bool == true) as Any? ?? NSNull()
        case "files": return await shelf.files(id) as Any? ?? NSNull()
        case "remove": shelf.remove(id); return true
        case "restore": shelf.restore(id); return true
        case "order": shelf.order(body["ids"] as? [String] ?? []); return true
        case "cover":
            guard let side = body["side"] as? String, ["photos", "video"].contains(side) else { return false }
            shelf.cover(id, side: side, rel: body["rel"] as? String)
            return true
        case "open":
            // The first folder is the shoot's own: the one longest on the page, whatever order the tiles are in now, so the
            // same folders always come back to the same decisions.
            // `only`: of these, just the files grabbed (paths inside them, `ImportShelf.files`); a source it leaves out goes whole.
            let ids = body["ids"] as? [String] ?? [], only = body["only"] as? [String: [String]] ?? [:]
            let from = shelf.sources.filter { ids.contains($0.id) }.sorted { $0.added < $1.added }
            var urls = from.compactMap { shelf.url($0.id) }
            if body["video"] as? Bool == true {
                videoAt = body["at"] as? String
                urls = []
                for s in from { if let part = only[s.id] { urls += shelf.clips(s.id, part) } else if let u = shelf.url(s.id) { urls.append(u) } }
                let drops = shelf.arrivals(ids, clips: true, only: only)
                if ids == [AirdropSort.phone] { urls = [] }
                urls += drops.compactMap { shelf.air.url($0) }
                guard !urls.isEmpty else { return 0 }
                if Set(drops) != shelfVideoAir { shelfVideo = [] }
                shelfVideoAir = Set(drops)
                // The same folders again: back to the clips as they were left, not opened afresh.
                let what = Set(ids.map { $0 + (only[$0].map { "|" + $0.sorted().joined(separator: "\n") } ?? "") })
                if shelfVideo == what, videoHeld?() == true { onSwitchPage?(.skim) } else { onSideClips?(urls, true, nil) }
                shelfVideo = what
                return urls.count
            }
            guard !urls.isEmpty else { return 0 }
            shelfAsked = (body["all"] as? [String] ?? ids, only)
            pendingDrops = Array(urls.prefix(64))
            dropParts = [:]
            for s in from { if let u = shelf.url(s.id), let part = only[s.id] { dropParts[u] = Set(part.filter { !$0.hasPrefix(ImportShelf.drop) }) } }
            return pendingDrops.count
        default: return NSNull()
        }
    }

    /// The photos AirDrop brought to the tiles being opened, where they are: joined to the shoot as an added source is
    /// (`addSource`), or, with nothing else open (`alone`), a shoot of their own that keeps its decisions as more arrive.
    private func shelfArrivals(_ body: [String: Any]) async -> Any {
        let ids = body["ids"] as? [String] ?? [], have = Set(body["have"] as? [String] ?? [])
        let names = shelf.arrivals(ids, clips: false, only: body["only"] as? [String: [String]] ?? [:]), only = Set(names)
        guard let folder = shelf.air.folder, !only.subtracting(have).isEmpty else { return NSNull() }
        shelfAsked = (ids, body["only"] as? [String: [String]] ?? [:])
        let sidecarBytes = SetsIngest.Limits().sidecarBytes, alone = body["alone"] as? Bool == true
        if alone {
            pendingSource = folder; pendingShoot = nil; pendingOnly = only; pendingKey = "import airdrops"
            guard await openPanel(allowsDirectories: true) != nil else { return NSNull() }
        }
        let listing = await Task.detached(priority: .userInitiated) { PhoneAirdrop.listing(folder: folder, only: only, sidecarBytes: sidecarBytes) }.value
        var d: [String: Any]
        if alone { d = listing.dictionary } else {
            guard let shoot = lastOpened, ingest.root(named: shoot.lastPathComponent) != nil else { return NSNull() }
            let root = shoot.lastPathComponent, name = ingest.mount(folder, under: root)
            d = Self.listing(listing, under: root, as: name).dictionary
            d["add"] = true; d["mount"] = name
        }
        d["source"] = "iPhone"; d["names"] = names; d["workers"] = ingest.workers
        onEvent?("import: \(listing.files.count) AirDropped photos opened with \(ids.count) tiles")
        return d
    }

    // MARK: Page → native

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return (nil, "bad message") }
        // Every op is timed for the failure report: over `SetsFailureReport.slowAfter` is a `slow` line,
        // and while it runs the hang watchdog can name it.
        let t0 = Date()
        let id = flightLock.withLock { flightSeq += 1; inflight[flightSeq] = (op, t0); return flightSeq }
        defer {
            flightLock.withLock { _ = inflight.removeValue(forKey: id) }
            report.slow(op: op, duration: Date().timeIntervalSince(t0), files: Self.fileCount(body))
        }
        return await serve(op: op, body: body)
    }

    /// The bridge ops the hang watchdog found in flight, oldest first. Called from its thread.
    nonisolated func busy() -> [String] {
        flightLock.withLock { inflight.values.sorted { $0.since < $1.since }.map(\.op) }
    }

    /// How many files an op named, for its `slow` line: the arrays the ops carry files in.
    nonisolated static func fileCount(_ body: [String: Any]) -> Int? {
        for k in ["files", "items", "paths", "rels", "list", "frames"] { if let a = body[k] as? [Any] { return a.count } }
        return nil
    }

    /// Starts the main-thread watchdog (`SetsHangWatchdog`): the app does, once its window is up;
    /// the tests and the probe's bridges don't.
    func startWatchdog() {
        guard watchdog == nil else { return }
        let w = SetsHangWatchdog(report: report) { [weak self] in self?.busy() ?? [] }
        watchdog = w
        w.start()
    }

    private func serve(op: String, body: [String: Any]) async -> (Any?, String?) {
        // Skim's ops answer the Skim page only (the Lumina app's Video side, the Lumina Skim app, or a Debug build run
        // with LUMINA_PAGE=skim): Pick's page never calls them, so it has no way to reach them (docs/release/TRUST.md).
        if op.hasPrefix("skim"), SetsPage.current != .skim { return (nil, "not served") }
        // Lumina Ingest's ops (copy into the library, its identities, Eject) answer the ingest page only (Debug, LUMINA_PAGE=ingest).
        if IngestHost.ops.contains(op) {
            guard SetsPage.isIngest else { return (nil, "not served") }
            ingestHost.webView = webView
            return (await ingestHost.handle(op, body), nil)
        }
        switch op {
        case "ready":
            if let gaps = body["missing"] as? [String], !gaps.isEmpty {
                // A design sync removed or renamed something the plumbing needs.
                onEvent?("plumbing contract broken: \(gaps.joined(separator: ", "))")
                LuminaLog.app.fault("plumbing contract broken: \(gaps.joined(separator: ", "), privacy: .public)")
                return (false, nil)
            }
            ready = true
            // A page that starts (a launch, a reload after its process stopped) has no shoot open.
            closeShoot()
            webView?.evaluateJavaScript("window.__lumina && __lumina.card(\(cards.current != nil), \(cards.current.map(cardJSON) ?? "null"))", completionHandler: nil)
            onEvent?("ready")
            onReady?()
            return (true, nil)
        case "ingestToPick":
            // Lumina Ingest (Debug only): what its page shows opens in Pick, in this window, as one shoot.
            guard SetsPage.isIngest, SetsPage.current == .skim else { return (nil, "not served") }
            let paths = (body["paths"] as? [String] ?? []).prefix(100_000).filter { $0.utf8.count <= Self.maxRelBytes }
            let keys = (body["keys"] as? [String] ?? []).prefix(100_000).map { String($0.prefix(64)) }
            return (await ingestToPick(Array(paths), whole: body["whole"] as? Bool ?? false, keys: Array(keys)), nil)
        case "folderBeside":
            // `no` (Skim, full screen, no window): the page falls back to the folder sheet.
            guard SetsPage.current == .pick, let hook = onFolderBeside else { return (["no": true], nil) }
            return (await hook(body["on"] as? Bool), nil)
        case "switchPage":
            if SetsPage.switchable, body["to"] as? String == "import" { onImportPage?(body["ask"] as? Bool == true); return (true, nil) }
            if SetsPage.switchable, body["to"] as? String == "export" { onExportPage?(); return (true, nil) }
            guard SetsPage.switchable, let side = body["to"] as? String, let page = SetsPage(side: side) else { return (false, nil) }
            onSwitchPage?(page)
            return (true, nil)
        case "sideClips":
            // Import found clips in what was just opened: Video takes those folders now (`video`), or they wait there.
            // The page names no path: the folders are the ones this bridge listed for it.
            guard SetsPage.switchable, SetsPage.current == .pick, !clipFolders.isEmpty, let hook = onSideClips else { return (false, nil) }
            let photos = body["photos"] as? Bool == true && body["add"] as? Bool != true ? lastOpened : nil
            hook(clipFolders, body["video"] as? Bool == true, photos)
            return (true, nil)
        case "sideOut":
            return (await sideOutOp(body), nil)
        case "shelf":
            return (await shelfOp(body), nil)
        case "haptic":
            haptic()
            return (true, nil)
        case "pageError":
            let text = (body["message"] as? String).map { String($0.prefix(300)) }
            onPageError?(text?.isEmpty == false ? text : nil)
            return (true, nil)
        case "cullCard":
            return (await cullCard(add: body["add"] as? Bool == true), nil)
        case "openFolder":
            // Native ingest: pick (or take the pending folder), then list it before reading anything.
            if body["more"] as? Bool != true { clipFolders = [] }        // `more`: the next folder of the same drop
            let asked = pendingAsked && pendingSource != nil
            pendingAsked = false
            // A tether's folder (`at`, Open): named in this same call after the user's click on it, taken only when it is
            // a folder Lumina may already look in. A folder it may not is refused; it never falls through to the panel.
            if let at = body["at"] as? String {
                var isDir: ObjCBool = false
                guard pickGranted(at), FileManager.default.fileExists(atPath: at, isDirectory: &isDir), isDir.boolValue else {
                    onEvent?("open at refused")
                    return (["refused": true], nil)
                }
                // `add`: into the shoot that is open, which stays open (its folder, its session); else it opens alone.
                if body["add"] as? Bool == true, let shoot = lastOpened {
                    return (await addSource(URL(fileURLWithPath: at, isDirectory: true), to: shoot), nil)
                }
                pendingSource = URL(fileURLWithPath: at, isDirectory: true)
                pendingShoot = nil
                pendingOnly = nil
            }
            // `add` with no `at` (Open's Folder tile, ⌘O, with a shoot open): the folder picked in the panel joins that
            // shoot. A folder the Mac itself opens (`open`: a recent, the card, a relaunch) is never added; a file
            // picked, not a folder, opens as before.
            // `drop`: the next folder dropped on the window, in place of the panel (none waiting answers as a cancel).
            if body["drop"] as? Bool == true, body["at"] == nil {
                guard !pendingDrops.isEmpty else { return (NSNull(), nil) }
                let url = pendingDrops.removeFirst(), part = dropParts.removeValue(forKey: url)
                if body["add"] as? Bool == true, let shoot = lastOpened, ingest.root(named: shoot.lastPathComponent) != nil {
                    return (await addSource(url, to: shoot, only: part), nil)
                }
                // Some of a folder's files are that folder's own shoot: decisions made on a part are there when the rest is opened,
                // and the session keeps those of the photos left out.
                pendingSource = url; pendingShoot = nil; pendingOnly = part
                if part != nil { pendingKey = Self.partKey }
            }
            if body["add"] as? Bool == true, body["at"] == nil, pendingSource == nil, let shoot = lastOpened, ingest.root(named: shoot.lastPathComponent) != nil {
                guard let picked = await chooser.chooseSource(allowsDirectories: true) else { return (NSNull(), nil) }
                var dir: ObjCBool = false
                if FileManager.default.fileExists(atPath: picked.path, isDirectory: &dir), dir.boolValue { return (await addSource(picked, to: shoot), nil) }
                pendingSource = picked; pendingShoot = nil; pendingOnly = nil
            }
            guard let url = await openPanel(allowsDirectories: true)?.first else { return (NSNull(), nil) }
            // "Opening <name>…" (CHANGES-v0.04 A1): the page shows it after 400 ms while the folder is
            // listed, and plumbing clears it when this call answers. Esc there sends openCancel (below).
            let removable = (try? url.resourceValues(forKeys: [.volumeIsRemovableKey]).volumeIsRemovable) ?? false
            push("window.luminaOpening && luminaOpening(\(Self.json(["name": url.lastPathComponent, "onCard": removable] as [String: Any])))")
            // The access check lists the folder too. On a disk that was just mounted, or is asleep, that
            // first directory read can take many seconds (13.9 s measured on a USB exFAT disk), so it runs
            // off the main thread with the listing, and the time reported covers both.
            let t0 = Date()
            // One listing at a time: a folder picked while another is still being listed stops that one,
            // whose call answers the page as a cancelled pick.
            self.listing?.cancel()
            let task = Task.detached(priority: .userInitiated) { () -> (Bool, SetsIngest.Listing) in
                if SetsIngest.accessDenied(url) { return (true, SetsIngest.Listing(name: url.lastPathComponent)) }
                return (false, SetsIngest.list(url))
            }
            self.listing = task
            var (denied, listing) = await task.value
            if self.listing == task { self.listing = nil }
            if task.isCancelled || listing.stopped == .cancelled {
                onEvent?("listing stopped: another folder opened · \(url.path)")
                return (NSNull(), nil)
            }
            if let stop = listing.stopped {
                // `/`, a home folder, a whole disk: refused whole rather than listed in part.
                let limits = SetsIngest.Limits()
                onEvent?("too big \(url.path): \(stop.rawValue)")
                return (["tooBig": ["name": listing.name, "why": stop.rawValue, "files": limits.entries, "depth": limits.depth]], nil)
            }
            if denied {
                deniedFolder = url
                onEvent?("access denied \(url.path)")
                return (["denied": Self.volumeName(url)], nil)
            }
            deniedFolder = nil
            onEvent?("listed \(listing.files.count) ARW + \(listing.xmp.count) xmp + \(listing.others.count) other\(listing.skippedXmp.isEmpty ? "" : " · \(listing.skippedXmp.count) xmp over 1 MB skipped")\(listing.onCard ? " (card)" : "") in \(Int(Date().timeIntervalSince(t0) * 1000)) ms · \(ingest.workers) readers")
            if let only = openOnly, url == lastOpened {
                // Lumina Ingest's Open in Pick for part of a folder, or Import's tray: only those files, their sidecars and twins.
                Self.cut(&listing, to: only)
                onEvent?("only \(listing.files.count) of the folder's files")
            }
            noteClips(url, listing)
            if openOnly == nil { shelve(url) }
            landOnImport = false
            var d = listing.dictionary
            d["workers"] = ingest.workers
            if asked { d["asked"] = true }
            return (d, nil)
        case "closeShoot":
            // Open's New shoot: the page has saved and forgotten the shoot (as File ▸ Close Shoot does); its folder's
            // access, and that of the sources added to it, is let go.
            closeShoot()
            onEvent?("shoot closed from the page")
            return (true, nil)
        case "openCancel":
            // Esc on the page's opening line: stop the listing, so its late answer can't open the folder.
            listing?.cancel()
            onEvent?("listing cancelled from the page")
            return (true, nil)
        case "notices":
            // Help ▸ Acknowledgements (Prompt 7): the bundled licence texts, shown by the page as they are.
            guard let url = Bundle.main.url(forResource: "THIRD-PARTY-NOTICES", withExtension: "txt"),
                  let text = try? String(contentsOf: url, encoding: .utf8) else { return (NSNull(), nil) }
            return (text, nil)
        case "prefetch":
            let items = (body["items"] as? [[String: Any]] ?? []).compactMap(Self.ingestPreview)
            ingest.prefetch(items)
            return (items.count, nil)
        case "near":
            // How alike two photos are (Prompt 2 C): the page stacks retakes on it. Null when either
            // preview can't be measured; the page then keeps its own rule.
            guard let a = Self.ingestPreview(body["a"]), let b = Self.ingestPreview(body["b"]), let d = await near.distance(a, b) else { return (NSNull(), nil) }
            return (d, nil)
        case "auto":
            // Edit's Auto from the RAW itself (SetsAuto): the owner's recipe on the Mac's own small
            // render of the photo. No white balance: it stays as shot. Null for anything but a RAW in
            // an opened folder, or one that can't be developed; the page then estimates from the preview.
            guard let rel = body["rel"] as? String, let url = resolve(rel), LookPipeline.isRAW(url) else { return (NSNull(), nil) }
            let rules = canvas?.pipeline.rules ?? (try? LookRules.bundled()) ?? LookRules()
            return (await auto.look(url, rules: rules) ?? NSNull(), nil)
        case "masks":
            // The subject, people, objects and background Vision finds in a photo's preview
            // (Prompt 28): each with its kind, score, box, share of the photo and outline. Null when
            // the preview can't be read; an empty list when there is nothing to select.
            guard let p = Self.ingestPreview(body["preview"]), let found = await masks.masks(p) else { return (NSNull(), nil) }
            return (found.map(\.dictionary), nil)
        case "faces":
            // The faces in one photo's preview, for the burst pass (every build): each face's box ([x, y, w, h], fractions of
            // the upright photo from its top left), Vision's capture quality (0 … 1, as Vision gives it), roll / yaw in
            // degrees, eyes (how open) and smile (0.6 and over: Core Image calls it a smile), largest first. An empty list for a photo with none; null when the preview can't be read. Nobody is
            // recognised, no pixels are kept; the boxes are kept with the shoot (`faces.json`).
            guard let p = Self.ingestPreview(body["preview"]), let found = await faces.faces(p) else { return (NSNull(), nil) }
            saveFacesSoon()
            return (found.map(\.dictionary), nil)
        #if DEBUG || LUMINA_TOOLS
        case "facesFill":
            // Faces and eyes for a whole shoot, ahead of the signals (Debug builds only; Release has no such op): with
            // `items`, every one of those previews not yet held is measured in the background, `SetsFaces.workers` at a
            // time (a new list takes over from the last); with `hold` (ms, ≤ 10 s) the fill waits that long (the page's
            // keys are being pressed); always answers how far it is and the photos taken in after `since` (its `seq`), by
            // rel, as `faces` gives them. Kept with the shoot (`faces.json`), as `faces` is.
            if let list = body["items"] as? [[String: Any]] {
                faces.fill(list.compactMap(Self.ingestPreview))
            }
            if let ms = (body["hold"] as? NSNumber)?.doubleValue, ms > 0 { faces.hold(ms / 1000) }
            let since = (body["since"] as? NSNumber)?.intValue ?? Int.max
            let (seq, rows) = faces.since(since)
            let prog = faces.progress
            if prog.running || !rows.isEmpty { saveFacesSoon() }
            var photos: [String: Any] = [:]
            for (p, f) in rows { photos[p.rel] = f.map(\.dictionary) }
            return (["measured": prog.measured, "total": prog.total, "running": prog.running, "seq": seq, "photos": photos], nil)
        #endif
        case "tags":
            // The ask line's Vision tags (every build): for each preview named, the scene's labels, the count of faces and
            // the words read in it, found on the Mac by Vision; null for one that can't be read. Nobody is recognised,
            // nothing is written, nothing leaves the Mac.
            let previews = (body["rels"] as? [Any] ?? []).compactMap(Self.ingestPreview)
            return (await tags.answer(previews), nil)
        case "askWords":
            // The ask line's word fixes (every build): for each word the grammar could not read, its lemma (NLTagger), the
            // known words and labels it is a misspelling of (edit distance) and the known words nearest it (NLEmbedding's
            // English word embedding, shipped with macOS), with `fix` (lemma or spelling) and `hint` (the nearest word, never
            // applied). Words in, words out: nothing is written, nothing leaves the process.
            let strings = { (k: String, n: Int) in (body[k] as? [Any] ?? []).prefix(n).compactMap { $0 as? String } }
            let t0 = Date()
            let found = await askWords.answer(words: strings("words", SetsAskWords.maxWords), vocab: strings("vocab", SetsAskWords.maxVocab),
                                              labels: strings("labels", SetsAskWords.maxLabels), k: SetsNumber.count(body["k"]) ?? 3)
            let out = Dictionary(found.map { ($0.word, $0.dictionary) }, uniquingKeysWith: { a, _ in a })
            return (["words": out, "ms": Int(Date().timeIntervalSince(t0) * 1000)] as [String: Any], nil)
        case "askExamples":
            // The ask line's level 2 (every build): the asks nearest this one by Apple's sentence embedding (NLEmbedding,
            // shipped with macOS) among the bundled examples (`ask-examples.json`) and the open shoot's kept asks, the nearest
            // one's program with its slots filled (at or under SetsAskExamples.limit), the ops the nearest use, and a domain.
            // The vectors are built on the first call, in the background (`ready` false until then). Text in, text out:
            // nothing is written, nothing leaves the process.
            let t0 = Date()
            let ask = String((body["ask"] as? String ?? "").prefix(SetsAskExamples.maxAsk))
            guard !ask.trimmingCharacters(in: .whitespaces).isEmpty else { return (NSNull(), nil) }
            await askExamples.useShoot(log: shootId.flatMap { shoots.folder($0) }.map { $0.appendingPathComponent(SetsAskLog.file) })
            await askExamples.useLearned(log: askLearned)
            var out = await askExamples.answer(ask, k: SetsNumber.count(body["k"]) ?? 5).dictionary
            out["ms"] = Int(Date().timeIntervalSince(t0) * 1000)
            return (out, nil)
        case "askPrompt":
            fallthrough
        case "askPlan":
            // Levels 3 and 4 (every build; the planner itself only behind its flag, off by default). askPrompt: the small prompt
            // for one ask (SetsAskPrompt: the ops the nearest worked asks use, two of them, the page's state card cut to 1,500
            // tokens), text only. askPlan: that prompt through the planner (SetsAskPlanner: Apple's on-device Foundation Models,
            // macOS 26 with Apple Intelligence on), its program checked by the language's validator; the page previews it and
            // ⏎ applies it. Nothing is written, nothing is downloaded, nothing leaves the Mac.
            let t0 = Date()
            let ask = String((body["ask"] as? String ?? "").prefix(SetsAskPrompt.maxAsk))
            guard !ask.trimmingCharacters(in: .whitespaces).isEmpty, let lang = SetsAskLanguage.bundled else { return (NSNull(), nil) }
            let card = String((body["card"] as? String ?? "").prefix(SetsAskPrompt.cardTokens * 4))
            await askExamples.useShoot(log: shootId.flatMap { shoots.folder($0) }.map { $0.appendingPathComponent(SetsAskLog.file) })
            await askExamples.useLearned(log: askLearned)
            let a = await askExamples.answer(ask, k: 5)
            let prompt = SetsAskPrompt.build(ask: ask, card: card, ops: a.ops, examples: a.hits.map { ($0.example.ask, $0.example.program) }, lang: lang)
            var out: [String: Any] = op == "askPrompt" ? prompt.dictionary : await askPlanner.plan(prompt, lang: lang)
            if op == "askPlan" { out["ops"] = prompt.ops; out["tokens"] = prompt.tokens }
            out["ms"] = Int(Date().timeIntervalSince(t0) * 1000)
            return (out, nil)
        case "askLog":
            // One ask the owner ran and what they did next (every build): the text, what it was read as, how many photos, the
            // next move. Appended to the open shoot's `asks.jsonl` in the app's container (SetsAskLog: known fields only, each
            // cut to size, rotated at 256 KB), never beside the photos, never sent anywhere. False with no shoot open.
            #if DEBUG
            let build = "debug"
            #else
            let build = "release"
            #endif
            var rec = body["rec"] as? [String: Any] ?? [:]
            // Debug: the ⏎ itself (outcome `open`), to the stream only (the unified log); its outcome line follows
            if body["ev"] as? Bool == true {
                if let id = shootId { rec["shoot"] = SHA256.hash(data: Data(id.utf8)).prefix(6).map { String(format: "%02x", $0) }.joined() }
                return (SetsAskLog.event(rec, build: build), nil)
            }
            guard let id = shootId, let folder = shoots.folder(id) else { return (false, nil) }
            if let q = rec["q"] as? String { rec["lemmas"] = await askWords.lemmas(of: String(q.prefix(SetsAskLog.maxText))) }
            // the shoot as a hash of its id (asks from one shoot group together; its name and folder stay out)
            rec["shoot"] = SHA256.hash(data: Data(id.utf8)).prefix(6).map { String(format: "%02x", $0) }.joined()
            return (SetsAskLog.store(rec, in: folder, build: build, learned: askLearned), nil)
        #if DEBUG
        case "askModel":
            // The ask line's rewrite of a phrase it can't read (Debug builds only; Release has no such
            // op): plumbing's prompt and the phrase go to a model on the Mac's loopback
            // (127.0.0.1:1234, LM Studio); its steps come back as words for the page to validate and
            // show. Null when no model answers. Nothing is applied and nothing leaves the Mac.
            // The 4B index fill starts no request while it answers (as for the planner): measured in probe.sh ask-dev 2026-12-03,
            // the rewrite took 3-5 s beside the fill against 0.2-1 s alone.
            let askT0 = Date()
            askModel.hold()
            defer { askModel.release() }
            // `warm` (Skim's line opening): the same ask with a load's wait, and no answer is no fallback to report
            let askWarm = body["warm"] as? Bool ?? false
            let answer = await askModel.ask(system: body["system"] as? String ?? "", user: body["user"] as? String ?? "", plan: body["plan"] as? Bool ?? false, warm: askWarm)
            if answer == nil, !askWarm { report.fallback(what: "ask line · askModel", from: "model on the loopback", to: "no answer", reason: "timeout, no model, or an answer of the wrong shape", duration: Date().timeIntervalSince(askT0)) }
            return (answer ?? NSNull(), nil)
        case "askLabels":
            // The owner's labels (Debug builds only): asks he marked wrong with ⌥⌘/ and a note of what he meant, from every
            // shoot's ask log in the app's own folder (SetsAskLog.learned), newest note per ask. Plumbing runs what he meant the
            // next time he asks the same words. Text only; nothing leaves the process.
            guard let url = askLearned else { return ([] as [Any], nil) }
            let (text, _) = SetsAskExamples.read([url.deletingLastPathComponent().appendingPathComponent(SetsAskLog.learnedOlder), url])
            return (SetsAskExamples.labels(text).suffix(500).map { ["q": $0.q, "meant": $0.meant] }, nil)
        case "askPlanLoRA":
            // The ask line's fine-tuned planner (Debug builds only; Release has no such op): plumbing's system line and planner
            // card with the ask go to the LoRA LM Studio serves on the Mac's loopback (127.0.0.1:1234, SetsAskPlannerLM); its
            // program is read out of the text and checked by the language's own validator (SetsAskLanguage, repaired when a
            // statement is wrong). Nothing is applied here: plumbing gates the program and the page applies it after ⏎.
            // the 4B index's fill starts no request while the planner answers (they share LM Studio's GPU; askLocate's rule)
            askModel.hold()
            defer { askModel.release() }
            guard let r = await askPlannerLM.plan(system: String((body["system"] as? String ?? "").prefix(SetsAskPlannerLM.maxSystem)),
                                                  user: String((body["user"] as? String ?? "").prefix(SetsAskPlannerLM.maxUser))) else { return (NSNull(), nil) }
            var out = r
            if let lang = SetsAskLanguage.bundled, var p = SetsAskPlanner.extract(r["text"] as? String ?? "") {
                if p["v"] == nil { p["v"] = lang.v }
                var errs = lang.validate(p)
                if !errs.isEmpty, let fixed = SetsAskPlanner.repair(p, lang: lang) { p = fixed; errs = []; out["repaired"] = true }
                out["program"] = p; out["valid"] = errs.isEmpty; out["errs"] = Array(errs.prefix(5))
            } else { out["program"] = NSNull(); out["valid"] = false; out["errs"] = ["no JSON"] }
            return (out, nil)
        case "askPlanWarm":
            // Ready the planner when a shoot opens (Debug builds only): use the copy LM Studio has loaded, or load it once
            // (just in time, at .utility), so the first ask doesn't wait 3–8 s. Never a second copy.
            // `ping`: the line was opened or typed in: one token through each ask model LM Studio already has loaded, so the
            // ask after it doesn't wait for weights paged out while unused (SetsAskWake: 5.3 s → 0.16 s, measured)
            if body["ping"] as? Bool == true { return (await askWake.ping(planner: askPlannerLM, model: askModel), nil) }
            return (await askPlannerLM.warm(), nil)
        case "askLocate":
            // Where a thing the ask line named is in one photo (Debug builds only; Release has no such
            // op): the photo's embedded preview at 768 px goes to a vision model on the Mac's loopback
            // (127.0.0.1:1234, LM Studio), which answers seen / box / main subject. Null when the
            // preview can't be read or no model answers. Nothing is written and nothing leaves the Mac.
            guard let p = Self.ingestPreview(body["preview"]), !ingest.isGone(p.rel), let jpeg = try? ingest.preview(p) else { return (NSNull(), nil) }
            return (await askModel.locate(jpeg: jpeg, thing: body["thing"] as? String ?? "") ?? NSNull(), nil)
        case "askSee":
            // A yes/no question about one photo (Debug builds only; Release has no such op): the photo's embedded preview
            // at 768 px and the question (≤ 120 characters) go to the vision model on the Mac's loopback (127.0.0.1:1234,
            // LM Studio, a model the developer loaded); it answers yes / no and why in a few words, which the page uses only
            // to refine a guess it made from the measures. Null when the preview can't be read or no model answers.
            guard let p = Self.ingestPreview(body["preview"]), !ingest.isGone(p.rel), let jpeg = try? ingest.preview(p) else { return (NSNull(), nil) }
            return (await askModel.see(jpeg: jpeg, question: body["question"] as? String ?? "") ?? NSNull(), nil)
        case "askIndex":
            // The 4B's index of the photos named, for the ask line's words (Debug builds only; Release
            // has no such op): answered at once with what has been indexed ({path: {tags, subject}});
            // with `fill` (the page sends it once SigLIP's index and the signals are done), the rest
            // is indexed in the background by a vision model on the Mac's loopback (127.0.0.1:1234,
            // LM Studio), `first` (the rows on screen, the next ones, an ask's candidates) before the
            // rest, at most two requests in flight and none while a found check or askLocate runs,
            // and kept with the shoot (`askindex.json`). `indexed`, `total`, `running`, `ahead` (of
            // `first`, still waiting) and `model` (false when no model answered) say how far it is.
            let items = (body["items"] as? [[String: Any]] ?? []).compactMap(Self.ingestPreview)
            if let id = shootId, body["fill"] as? Bool ?? true {
                let first = (body["first"] as? [[String: Any]] ?? []).prefix(Self.maxFirst).compactMap(Self.ingestPreview)
                let shoots = shoots, ix = askIndex
                askIndex.fill(items, first: first, model: askModel) { if let json = ix.kept(items) { try? shoots.saveAskIndex(id, json) } }
            }
            var out: [String: Any] = [:]
            let held = askIndex.held(items)
            for (p, e) in held { out[p.rel] = ["tags": e.tags, "subject": e.subject] }
            return (["photos": out, "indexed": held.count, "total": items.count, "running": askIndex.running > 0, "ahead": askIndex.ahead, "model": !askIndex.noModel], nil)
        case "askAges":
            // Each face's age in the photos named, for asks that name people by age ("aunts and uncles", "the kids";
            // Debug builds only, Release has no such op): answered at once with what is held ({path: [{box, age,
            // sure}]}); with `fill`, the rest is asked in the background: SetsFaces' boxes cropped from the embedded
            // preview, six faces to a request to the vision model on the Mac's loopback (127.0.0.1:1234, LM Studio),
            // two in flight, none while the line's own question runs, kept with the shoot (`ages.json`: boxes and
            // numbers, no names, no pixels). `measured`, `total`, `running` and `model` say how far it is.
            let items = (body["items"] as? [[String: Any]] ?? []).compactMap(Self.ingestPreview)
            if let id = shootId, body["fill"] as? Bool ?? true {
                let shoots = shoots, ag = askAges, fc = faces
                askAges.fill(items, faces: { p in await fc.faces(p)?.map(\.box) }, model: askModel) {
                    if let json = ag.kept(items) { try? shoots.saveAskAges(id, json) }
                }
            }
            var out: [String: Any] = [:]
            let held = askAges.held(items)
            for (p, f) in held { out[p.rel] = f.map { x -> [String: Any] in var d: [String: Any] = ["box": x.b]; if let a = x.a { d["age"] = a }; if let s = x.s { d["sure"] = s }; return d } }
            return (["photos": out, "measured": held.count, "total": items.count, "running": askAges.running, "model": !askAges.noModel], nil)
        case "askPeople":
            // Who is who (Debug builds only, Release has no such op; owner 2026-12-03: names + matching, kept in the app's own
            // shoot folder, one button deletes them). `do`: list, add (a picture's bytes `image`, a name that arrived by
            // AirDrop `airdrop`, or a face of the shoot `item` + `box`), remove, restore, rename, clear, match, peek. Kept in
            // `people.json` (names, roles, sides, one feature print and one small crop per person); the shoot's own faces'
            // prints are made in memory, nothing leaves the Mac, no model.
            return (await askPeopleOp(body), nil)
        #endif
        case "askSiglip":
            // Wide search's index of the photos named: each photo's embedded preview at 768 px goes through the bundled
            // SigLIP 2 image model (Core ML, on the Mac, in the background, four at a time, waiting while an ask runs), one
            // embedding per photo, kept with the shoot (`siglip.json`, never beside the photos). The models load on the
            // first call, never at launch. Answers at once with how far it is (`model` false: no model in this build, or
            // it did not load). A Debug build with `LUMINA_ASK_SIGLIP=server` posts the previews to the research server
            // on the loopback (127.0.0.1:1236) instead; Release has no such code.
            let items = (body["items"] as? [[String: Any]] ?? []).compactMap(Self.ingestPreview)
            // Read before the fill, which clears it to try the models again: a server that is down (Debug) or models that
            // did not load are said as `model: false` at once, so the line says "no image match running" (coordinator 2026-12-03).
            let noModel = await askMatch.noModel
            if let id = shootId, body["fill"] as? Bool ?? true, await !askMatch.running {
                let shoots = shoots, ix = askMatch
                await askMatch.fill(items) { Task { if let json = await ix.kept(items) { try? shoots.saveAskSiglip(id, json) } } }
            }
            // `loaded`: the models are in memory; an ask before that waits for them (the page says "loading…").
            return (["indexed": await askMatch.indexed(items), "total": items.count, "running": await askMatch.running,
                     "model": noModel ? false : await askMatch.modelName, "loaded": await askMatch.loaded], nil)
        case "askMatch":
            // A free-text content phrase matched to the photos named: the phrase (and its looks) go through the bundled
            // SigLIP 2 text model (Core ML, on the Mac); the dot products with the kept index are done here, before any
            // fill. A photo is kept at `rel` × the best probability (never under `floor`); the phrase is found when a
            // photo is strong (0.1) or, in Debug, a second voice agrees. Debug only: the found test asks the 4B
            // (127.0.0.1:1234) whether each of the four best photos (`checkTop`) shows the phrase (one at a time, best first, the answers
            // in by `checkWait` count): one yes finds it, and of the four only the yeses are kept (a no or a can't tell
            // drops the photo, one that didn't answer in time stays SigLIP's); without a vision model, a photo the 4B
            // index tags with a word of the phrase does. Null while nothing named is indexed. When nothing is found,
            // `nearest` names up to three things the 4B index says the closest photos show instead (Debug; empty in
            // Release). Nothing is written. Contract: ask-plan-format.md.
            let items = (body["items"] as? [[String: Any]] ?? []).compactMap(Self.ingestPreview)
            let content = String((body["content"] as? String ?? "").prefix(200)).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !content.isEmpty, await askMatch.indexed(items) > 0 else { return (NSNull(), nil) }
            let t0 = Date()
            var looks: [String] = []
            // What else speaks for a photo (Debug: the 4B index's tag words, and its caption's words too).
            var tagWords: [SetsIngest.Preview: Set<String>] = [:], indexWords: [SetsIngest.Preview: Set<String>] = [:]
            #if DEBUG
            let entries = askIndex.held(items)
            if let l = body["look"] as? String { looks = l == "index" ? SetsAskMatch.indexLooks(content, entries) : [l] }
            else if let l = body["look"] as? [String] { looks = l }
            for (p, e) in entries { tagWords[p] = SetsAskMatch.words(e.subject + " " + e.tags.joined(separator: " ")) }
            // The caption's words too, for the 4B's own source only (`sure` stays on tags): a tower behind a ship is in the caption,
            // not the tags. Beyond what the tags hold, 28 of 31 judged photos right (thing-word eval, 2026-12-02).
            indexWords = tagWords
            for (p, e) in entries { if let c = e.caption { indexWords[p, default: []].formUnion(SetsAskMatch.words(c)) } }
            #else
            if let l = body["look"] as? String, l != "index" { looks = [l] } else if let l = body["look"] as? [String] { looks = l }
            #endif
            looks = looks.map { String($0.prefix(200)) }.filter { !$0.isEmpty }.prefix(6).map { $0 }
            guard let sc = await askMatch.scores([content] + looks, items) else {
                report.fallback(what: "ask line · askMatch", from: "the image match", to: "no answer", reason: "no model in this build, or it did not load", duration: Date().timeIntervalSince(t0))
                return (NSNull(), nil)
            }
            let rel = SetsNumber.double(body["rel"], in: 0.001...1, clamp: true) ?? SetsAskMatch.rel
            let best = sc.values.max() ?? 0, cut = max(SetsAskMatch.floor, rel * best)
            var dropped: [String: Double] = [:], withoutCut: Double? = nil
            if let w = (body["without"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !w.isEmpty,
               let ws = await askMatch.scores([String(w.prefix(200))], items) {
                let c = max(SetsAskMatch.floor, rel * (ws.values.max() ?? 0)); withoutCut = c
                for (p, v) in ws where v >= c { dropped[p.rel] = (v * 1e4).rounded() / 1e4 }
            }
            let ranked = sc.sorted { $0.value > $1.value }
            let kept = ranked.filter { $0.value >= cut && dropped[$0.key.rel] == nil }
            let want = SetsAskMatch.words(content), also = SetsAskMatch.alsoCalled(want), wantAny = Set(also.values.joined())
            let sure = kept.filter { !(tagWords[$0.key] ?? []).isDisjoint(with: wantAny) }.map(\.key.rel)
            // Vision's labels (`tags`, every build) the phrase may mean, and whether they are read for this ask's photos (A18).
            var labels = SetsAskMatch.labels(for: content)
            if want.count == 1, let w = want.first { for s in SetsAskMatch.alsoCalled[w] ?? [] { labels.formUnion(SetsAskMatch.labels(for: s)) } }
            let labelsIn = items.contains { tags.held($0) != nil }
            let sureLabel = kept.contains { tags.held($0.key).map { !Set($0.sure).isDisjoint(with: labels) } ?? false }
            var found = SetsAskMatch.isFound(best: best, sure: !sure.isEmpty || sureLabel, labelsRead: labelsIn), check = "words"
            // The 4B's answer per photo of the checked window (the `checkTop` best): what answered by `checkWait`.
            var seen: [String: String] = [:]
            #if DEBUG
            if body["check"] as? Bool ?? true, SetsAskModel.thingName(content) != nil {
                seen = await SetsAskMatch.check(Array(kept.prefix(SetsAskMatch.checkTop).map(\.key)), content, model: askModel, ingest: ingest)
                if !seen.isEmpty { found = seen.values.contains("yes"); check = "4b" }
            }
            #endif
            let yes = Set(seen.filter { $0.value == "yes" }.map(\.key))
            var scores: [String: Double] = [:]
            for (p, v) in ranked where v >= SetsAskMatch.floor { scores[p.rel] = (v * 1e4).rounded() / 1e4 }
            if best < SetsAskMatch.found { found = false }   // the word's floor (isFound holds it too; the 4B's yes does not)
            // What else says the photo shows it: Vision's sure labels (0.6+) and the 4B index's tags (both Debug). SigLIP alone finds a
            // quarter of the photos with a car or a tree in the background; with these, 0.70 at the same precision (thing-word
            // eval, 2026-12-02). `keep` is what the page shows: SigLIP's kept when it was found and seconded, these, less the without.
            // "Can't tell" is a counted state, as it is for the quality words: `unsure` names the photos whose evidence stands alone.
            // A photo the image match keeps is shown only when a second voice agrees (a Vision label the word may mean, at any
            // confidence; a word of the phrase, or what the index may call it, in the 4B index; the 4B's own yes on it; or a strong
            // score): kept on SigLIP alone, 18 of 42 were right on the thing-word truth against 141 of 144 with a voice (2026-12-02).
            // Kept when the word was not found, or known only from a label under 0.6 (70 of 101 right), it is unsure too. Shown
            // precision 0.848 → 0.879, recall 0.731 → 0.706; the band itself 60 % right. The page counts them ("2 · 5 can't tell"),
            // never shows them, and a "not" never drops them. Caption words stay a match (15 of 17 right); SigLIP under the cut alone
            // is not counted (11 of 40). Of the checked window, a photo the 4B said no to is out, one it couldn't tell is unsure
            // (thing-word eval with the check on ten, Tools/vision-router/ask_recall.mjs: P 0.87 → 0.88 at the same recall).
            // Release has Vision's labels as its voice (A18), not the 4B: a label, a strong photo or, labels read, the A18 band.
            var by: [String: String] = [:], unsure = Set<String>()
            #if DEBUG
            // `covers`: every word of the phrase, or what the index may call it instead (`alsoCalled`), is among the words
            let covers = { (tw: Set<String>) in also.values.allSatisfy { !$0.isDisjoint(with: tw) } }
            #endif
            for (p, v) in kept {
                let held = tags.held(p)
                var voice = held.map { !Set($0.labels).isDisjoint(with: labels) } ?? false
                #if DEBUG
                voice = voice || !(indexWords[p] ?? []).isDisjoint(with: wantAny)
                #endif
                switch SetsAskMatch.place(score: v, best: best, isFound: found, voice: voice, labelsRead: held != nil, check: yes.contains(p.rel) ? "yes" : seen[p.rel]) {
                case .shown: by[p.rel] = "image"
                case .unsure: unsure.insert(p.rel)
                case nil: break
                }
            }
            if !want.isEmpty, want.count <= 3 {
                for p in items where by[p.rel] == nil && dropped[p.rel] == nil {
                    #if DEBUG
                    let indexed = indexWords[p].map(covers) ?? false
                    #else
                    let indexed = false
                    #endif
                    if let t = tags.held(p), !Set(t.sure).isDisjoint(with: labels) { by[p.rel] = "label" }
                    else if indexed { by[p.rel] = "tags" }
                    else if let t = tags.held(p), !Set(t.labels).isDisjoint(with: labels) { unsure.insert(p.rel) }
                }
            }
            unsure.subtract(by.keys)
            found = !by.isEmpty
            var out: [String: Any] = ["scores": scores, "cut": (cut * 1e4).rounded() / 1e4, "best": (best * 1e4).rounded() / 1e4,
                                      "found": found, "check": check, "sure": sure, "kept": kept.count, "checked": seen.count, "yes": yes.count,
                                      "keep": by.keys.sorted(), "by": by, "unsure": unsure.sorted(),
                                      "looks": looks, "rel": rel, "model": await askMatch.modelName, "ms": Int(Date().timeIntervalSince(t0) * 1000)]
            if let c = withoutCut { out["without"] = dropped; out["without_cut"] = (c * 1e4).rounded() / 1e4 }
            if !found || kept.isEmpty {
                #if DEBUG
                out["nearest"] = SetsAskMatch.nearest(ranked.map { ($0.key, $0.value) }, entries, total: items.count)
                #else
                out["nearest"] = [[String: Any]]()
                #endif
            }
            return (out, nil)
        case "signals":
            // What one photo measures, for ranking and fuzzy filters (every Lumina build since 2026-12-03): sharpness, where the sharp part is, exposure and clipping, for the frame
            // and inside each thing found in it (the masks above, animals by name, faces). Null
            // when the preview can't be read. Nothing is written.
            // With `box` ([x, y, w, h], fractions of the photo: where a vision model found a thing
            // the ask line named), the same numbers inside that box alone, and the frame edges it
            // runs into (`lumina.locate`: "the tower's lights blown", "cut off").
            guard let p = Self.ingestPreview(body["preview"]) else { return (NSNull(), nil) }
            if let b = (body["box"] as? [Any])?.compactMap({ ($0 as? NSNumber)?.doubleValue }), b.count == 4, b[2] > 0, b[3] > 0 {
                let box = LookMasks.Box(x: max(0, min(1, b[0])), y: max(0, min(1, b[1])), w: min(1, b[2]), h: min(1, b[3]))
                return (await signals.inside(p, box: box) ?? NSNull(), nil)
            }
            guard let found = await signals.signals(p) else { return (NSNull(), nil) }
            return (found.dictionary, nil)
        case "signalsQuery":
            // A question asked of the shoot's signals (`LookSignalQuery`; Debug builds only): which of
            // `items` pass, ranked. Answered at once from what has been measured, with how many
            // that is; the rest are measured in the background (previews, and the RAW's photosites
            // where a frame has white), so the same question asked again covers more. What is
            // measured is kept with the shoot (`signals.json`) and read back when it is opened.
            // Null for a question it can't read.
            guard let query = (body["query"] as? [String: Any]).flatMap(LookSignalQuery.parse) else { return (NSNull(), nil) }
            let items = (body["items"] as? [[String: Any]] ?? []).compactMap(Self.ingestPreview)
            if let id = shootId {
                let shoots = shoots
                signals.fill(items) { rows in
                    if let json = try? JSONEncoder().encode(SetsSignals.kept(rows)) { try? shoots.saveSignals(id, json) }
                }
            }
            let held = signals.held(items)
            var answer = LookSignalQuery.run(query, held.map { ($0.0.rel, $0.1) }).dictionary
            answer["measured"] = held.count; answer["total"] = items.count
            return (answer, nil)
        case "dust":
            // Sensor dust across a shoot: the spots in each group of frames (by stored size) and,
            // turned upright, on each photo. Previews only, never a RAW decode; nothing is written.
            let items = (body["items"] as? [[String: Any]] ?? []).compactMap(Self.ingestPreview)
            guard !items.isEmpty else { return (NSNull(), nil) }
            return (await dust.find(items), nil)
        case "ingestStats":
            return (ingest.snapshot.dictionary, nil)
        case "shootOpened":
            // The page finished reading a folder: remember it and hand back its saved session. Timed (the page's
            // decisions show only once this answers): queued = sent by the page → here, the rest = this case.
            let opened0 = Date()
            let queuedMs = (body["sent"] as? Double).map { Int(opened0.timeIntervalSince1970 * 1000 - $0) } ?? -1
            var seedMs = 0
            defer {
                LuminaLog.app.notice("shoot opened: queued \(queuedMs, privacy: .public) ms, answered in \(Int(Date().timeIntervalSince(opened0) * 1000), privacy: .public) ms (ask index seed \(seedMs, privacy: .public) ms)")
            }
            guard let url = lastOpened ?? ingest.root(named: body["name"] as? String ?? "") else { return (nil, nil) }
            let key = url == lastOpened ? lastOpenedKey : nil
            let place = key?.place ?? SetsShootStore.id(for: url)
            let id = key?.id ?? shoots.shootID(at: place)
            // The bookmark made at open (nil for a reopen: upsert keeps the one it came through).
            let shoot = SetsShootStore.Shoot(id: id, title: url.lastPathComponent == "DCIM" ? (cards.current?.name ?? "Card") : url.lastPathComponent,
                                             path: url.path, volumeUUID: key?.volume ?? SetsFileOps.volumeID(url), photos: SetsNumber.count(body["n"]) ?? 0,
                                             firstCapture: body["date"] as? String ?? "", opened: Date(),
                                             bookmark: key.map { $0.bookmark } ?? (try? url.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil)),
                                             place: place)
            // Part of a folder (Lumina Ingest) keeps its session under its own id but is no recent: a recent reopens a
            // whole folder.
            if openOnly == nil || url != lastOpened {
                try? shoots.upsert(shoot)
                onShootsChanged?()
            }
            onEvent?("shoot \(id) \(url.path)")
            let session = shoots.session(id).flatMap { String(data: $0, encoding: .utf8) }
            // The shoot header: the decoder map per body (measured once, at .utility) and the pin.
            shootId = id
            if let a = shelfAsked { shelfShoot = (a.ids, a.only, id); shelfAsked = nil } else if shelfShoot?.id != id { shelfShoot = nil }
            if let kept = shoots.signals(id).flatMap(SetsSignals.Kept.decode) { signals.seed(kept) }
            #if DEBUG
            if let kept = shoots.askIndex(id) { askIndex.seed(kept) }
            askAges.clear()
            if let kept = shoots.askAges(id) { askAges.seed(kept) }
            askPeople.clear()
            if let kept = shoots.askPeople(id) { askPeople.seed(kept) }
            #endif
            faces.clear()
            if let kept = shoots.faces(id).flatMap(SetsFaces.Kept.decode) { faces.seed(kept) }
            if let kept = shoots.askSiglip(id) { let t = Date(); await askMatch.seed(kept); seedMs = Int(Date().timeIntervalSince(t) * 1000) }
            header = shoots.header(id)
            canvas?.leave()
            // A body is keyed by its EXIF model ("ILCE-7RM5") and kept in the shoot's header: a name
            // no camera writes, or more bodies than a shoot has, is neither measured nor stored (T5).
            if let bodies = body["bodies"] as? [String: String] {
                let real = bodies.filter { $0.key.utf8.count <= Self.maxModelBytes && $0.value.utf8.count <= Self.maxRelBytes }
                probeBodies(Dictionary(uniqueKeysWithValues: real.sorted { $0.key < $1.key }.prefix(Self.maxBodies).map { ($0.key, $0.value) }))
            }
            #if DEBUG
            phoneTetherShootOpened()                         // Tether iPhone: shots that waited for a shoot come over
            #endif
            return (["id": id, "session": session ?? NSNull(), "header": editFacts()] as [String: Any], nil)
        case "shootHeader":
            return (editFacts(), nil)
        case "decoderUpdate":
            // The facts line's offer: move the pin to the newest decoder any body offers (§7).
            guard let id = shootId, let newest = header.newest else { return (false, nil) }
            header.decoderVersion = newest
            header.pinnedAt = Date()
            header.pinnedOn = ProcessInfo.processInfo.operatingSystemVersionString
            try? shoots.saveHeader(id, header)
            canvas?.tiles.drop()
            onEvent?("decoder pinned to \(newest)")
            return (editFacts(), nil)
        case "canvasEnter":
            // Entering Edit for a photo: bases for it now, its neighbours' at .utility.
            guard let rel = body["rel"] as? String, let url = resolve(rel) else { return (nil, "not in an opened folder") }
            // The page keys a body without a model "?" in shootOpened; the same here.
            let model = body["model"] as? String ?? "?"
            // The body's decoder map is measured right after the shoot opens: wait for it (briefly)
            // rather than build this photo's bases twice. A map that lands later still reaches the
            // canvas (probeBodies → setDecoders).
            canvasEnters += 1
            let mine = canvasEnters
            let deadline = Date().addingTimeInterval(2)
            while probing.contains(model), Date() < deadline { try? await Task.sleep(nanoseconds: 20_000_000) }
            // A newer photo was entered during the wait: this one is no longer the page's.
            guard mine == canvasEnters else { return (NSNull(), nil) }
            canvasModel = model
            let d = decoders(for: model)
            let neighbours: [LookCanvasController.Neighbour] = ["prev", "next"].compactMap { k in
                guard let r = body[k] as? String, let u = resolve(r) else { return nil }
                return LookCanvasController.Neighbour(rel: r, url: u, preview: preview(body[k + "Preview"]))
            }
            // The photo's as-shot white balance, for a temperature slider to rest on: in this answer
            // when the photo's base is already developed, else pushed through `__lumina.editHeader`
            // when the base lands. Read off the base the canvas builds anyway: no develop of its own,
            // nothing waited for. No key at all for the embedded JPEG standing in or a file without
            // a readable value.
            canvas?.onAsShot = { [weak self] rel, wb in self?.push("__lumina.editHeader(\(Self.json(LookCanvasController.asShotHeader(rel: rel, wb))))") }
            canvas?.enter(rel: rel, url: url, look: body["look"] as? String ?? "", decoder: d.canvas, regionDecoder: d.region, preview: preview(body["preview"]), neighbours: neighbours,
                          pageSeq: SetsNumber.seq(body["seq"]))
            var out = editFacts()
            out["decoderCanvas"] = d.canvas.map { $0 as Any } ?? NSNull(); out["decoderRegion"] = d.region.map { $0 as Any } ?? NSNull()
            if let a = canvas?.asShotForReply() { out.merge(LookCanvasController.asShotHeader(rel: a.rel, a.wb)) { $1 } }
            return (out, nil)
        case "canvasLeave":
            canvasEnters += 1
            canvasModel = nil
            canvas?.leave()
            return (true, nil)
        case "canvasLayout":
            // The page's canvas rect (CSS px, from the web view's top-left) and whether Edit shows.
            guard let c = canvas else { return (["path": "image"], nil) }
            // A rect that is not finite, or larger than any display (SetsNumber.canvasRect), is refused:
            // the canvas hides and keeps its size (`.null` is the rect LookCanvasController.layable refuses).
            let rect = SetsNumber.canvasRect(body)
            if rect == nil { onEvent?("canvasLayout refused: not a rect") }
            // `holes`: the page's chrome over the photo, at most 16, left see-through (LookCanvasHoles).
            // One with `r` or `sh` is a soft hole: rounded, and the photo fades under its shadow.
            let holes = rect.map { LookCanvasHoles.parse(body["holes"], in: $0) } ?? []
            let soft = rect.map { LookCanvasHoles.parseSoft(body["holes"], in: $0) } ?? []
            c.layout(rect: rect ?? .null, visible: rect != nil && (body["visible"] as? Bool ?? false), dpr: CGFloat(SetsNumber.dpr(body["dpr"])), holes: holes, soft: soft,
                     viewportHeight: SetsNumber.viewportHeight(body["vh"]).map { CGFloat($0) })
            return (["path": c.path.rawValue], nil)
        case "canvasLook":
            guard let c = canvas, let look = body["look"] as? String else { return (0, nil) }
            let seq = c.look(look, drag: body["drag"] as? Bool ?? false, key: body["key"] as? Bool ?? false, roi: roi(body["roi"]), at: SetsNumber.pageClock(body["t"]),
                             pageSeq: SetsNumber.seq(body["seq"]))
            return (seq, nil)
        case "canvasDrag":
            if body["start"] as? Bool ?? false { canvas?.dragStart() } else { canvas?.dragEnd() }
            return (true, nil)
        case "canvasZoom":
            // The part of the photo the page shows in its canvas box (its own zoom and pan); nil = fit.
            // While Crop is open the same message carries the draft the look does not have yet: `ang`
            // and `cover` (the image's straighten) and `frame` (the crop rect, so the photo outside it
            // dims). `rest`: the zoom stopped moving (one full-quality render, background work released).
            let raw = body["roi"] as? [String: Any]
            canvas?.zoom(to: roi(body["roi"]), angle: SetsNumber.double(raw?["ang"], in: -180...180) ?? 0,
                         cover: SetsNumber.double(raw?["cover"], in: 0.05...32) ?? 1, frame: Self.viewportBox(raw?["frame"]),
                         guides: LookCanvasController.Guide.parse(raw?["guides"]),
                         rest: body["rest"] as? Bool ?? false)
            return (true, nil)
        case "canvasLoupe":
            canvas?.loupe(on: body["on"] as? Bool ?? false, roi: roi(body["roi"]))
            return (true, nil)
        #if DEBUG
        case "removal":
            // Better removal (Debug builds only; Release has no such op): `do` is ready (the helper's state, null when it
            // isn't running), pick (the outline under the clicks, in the photo's preview), show (an outline on the canvas,
            // null hides it), run (takes it out: {id, how, left, tries, ms}, the id for the look's `fix:`) or stop.
            switch body["do"] as? String {
            case "ready":
                guard var h = await removal.health() else { return (NSNull(), nil) }
                h["pick"] = await SkimPrompt.status()
                return (h, nil)
            case "pick":
                guard let p = Self.ingestPreview(body["preview"]), let points = SkimFollow.promptPoints(body["points"]) else { return (NSNull(), nil) }
                let ingest = self.ingest
                guard let jpeg = await Task.detached(operation: { try? ingest.preview(p) }).value,
                      let found = await removal.pick(key: "\(p.rel)|\(p.offset)", jpeg: jpeg, points: points) else { return (NSNull(), nil) }
                return (found.dictionary, nil)
            case "show":
                return (canvas?.showOutline(SetsRemoval.outline(body["outline"])) ?? false, nil)
            case "run":
                guard let rel = body["rel"] as? String, let url = resolve(rel), let o = SetsRemoval.outline(body["outline"]), let job = SkimFollow.trackID(body["job"]) else { return (NSNull(), nil) }
                let removal = self.removal, look = body["look"] as? String ?? "", name = String((body["name"] as? String ?? "").prefix(80)), d = decoders(for: body["model"] as? String ?? "?").region
                let r = await Task.detached(priority: .userInitiated) { SetsRemoval.Answer(value: await removal.remove(url: url, look: look, outline: o, name: name, decoder: d, job: job)) }.value
                return (r.value, nil)
            case "stop":
                if let job = SkimFollow.trackID(body["job"]) { await removal.stop(job: job) }
                return (true, nil)
            default: return (NSNull(), nil)
            }
        #endif
        case "canvasMask":
            // `lumina.edit.showMask(id | null)` (DESIGN-ASKS Prompt 28 §3): the canvas draws that mask's
            // outline over the photo, a hairline with a faint tint inside, in its own coordinates
            // (crop, turn, zoom). Null or a missing id hides it. An id that is not one LookMasks names
            // (a-z, 0-9, -; at most 64) is refused. False when nothing can draw it (the image path).
            // `style` (prompt 14): "outline" (the default), "lift" or "overlay"; anything else is the default.
            let id = body["id"] as? String
            if let id, !Look.Local.isID(Substring(id)) { return (false, nil) }
            guard let c = canvas else { return (false, nil) }
            let style = (body["style"] as? String).flatMap(LookCanvasController.MaskStyle.init(rawValue:)) ?? .outline
            return (c.showMask(id, style: style), nil)
        case "canvasStats":
            var out = canvas?.snapshot() ?? ["path": "image"]
            out["facts"] = editFacts()
            if body["reset"] as? Bool ?? false { canvas?.resetMeasures() }
            return (out, nil)
        case "saveSession":
            guard let id = body["id"] as? String, let json = body["json"] as? String else { return (false, nil) }
            if let refusal = Self.sessionRefusal(json) {
                onEvent?("session refused: \(refusal)")
                return (false, refusal)
            }
            do {
                try shoots.saveSession(id, Data(json.utf8))
                if let sum = body["summary"] as? [String: Any] {
                    try shoots.saveSummary(id, photos: SetsNumber.count(sum["n"]), seen: SetsNumber.count(sum["dec"]), keepers: SetsNumber.count(sum["kp"]), last: sum["last"] as? String)
                }
                return (true, nil)
            } catch { return (false, "\(error)") }
        case "recents":
            return (shoots.index().map { recent($0) }, nil)
        case "reopen":
            return (reopen(id: body["id"] as? String ?? ""), nil)
        case "workingFiles":
            guard let id = body["id"] as? String else { return (0, nil) }
            return (shoots.bytes(id), nil)
        case "removeShoot":
            guard let id = body["id"] as? String, SetsShootStore.isID(id) else { return (false, nil) }
            try? shoots.remove(id)
            onShootsChanged?()
            return (true, nil)
        case "workingFilesScan":
            guard let id = body["id"] as? String, SetsShootStore.isID(id) else { return (NSNull(), nil) }
            return (SetsCleanup.scan(shootDir: shoots.folder(id), roots: cleanupRoots(), openedAt: openedAt, isCard: SetsFileOps.isCard).json, nil)
        case "workingFilesFree":
            guard let id = body["id"] as? String, SetsShootStore.isID(id) else { return (NSNull(), nil) }
            let r = SetsCleanup.free(shootDir: shoots.folder(id), roots: cleanupRoots(), openedAt: openedAt, isCard: SetsFileOps.isCard)
            onShootsChanged?()
            return (["freed": r.freed, "failed": r.failed], nil)
        case "writeInto":
            return (await writeInto(label: body["label"] as? String ?? "", files: body["files"] as? [[String: Any]] ?? [], dir: body["dir"] as? String), nil)
        case "readSidecars":
            return (await readSidecars(root: body["root"] as? String ?? "", files: body["files"] as? [String] ?? []), nil)
        case "writeSidecars":
            return (await writeSidecars(root: body["root"] as? String ?? "", files: body["files"] as? [[String: Any]] ?? [], dir: body["dir"] as? String, ask: body["ask"] as? Bool == true), nil)
        case "reveal":
            guard let url = revealURL(body["path"] as? String ?? "") else { return (false, nil) }
            reveal(url)
            onEvent?("reveal \(url.path)")
            return (true, nil)
        case "setPrefs":
            guard let prefs = body["prefs"] as? [String: Any] else { return (false, nil) }
            return (Self.savePrefs(prefs), nil)
        case "skimStore":
            // Skim's saved shoots (the Skim page only): every entry, so the page's
            // session store can match what was saved before a quit (SkimStore).
            return (SkimStore(dir: supportDir.appendingPathComponent("skim", isDirectory: true)).all(), nil)
        case "skimSave":
            // One Skim shoot's entry, or its removal when `value` is null.
            guard let key = body["key"] as? String else { return (false, nil) }
            return (SkimStore(dir: supportDir.appendingPathComponent("skim", isDirectory: true)).set(key, body["value"] as? String), nil)
        case "skimFrames": return (await skimFrames(body), nil)
        #if DEBUG
        // The video engine (Debug builds, the Skim page): the cut statement saved per shoot, ingest tiers 0–2, and a
        // statement played on the video canvas over the page (VideoEngine, VideoCanvasController). videoOp answers.
        case "skimCutGet": return (await videoOp(op, body), nil)
        case "skimCutPut": return (await videoOp(op, body), nil)
        case "skimIngest": return (await videoOp(op, body), nil)
        case "skimProxies": return (await videoOp(op, body), nil)
        case "skimEngine": return (await videoOp(op, body), nil)
        case "skimCanvas": return (await videoOp(op, body), nil)
        #endif
        case "skimCoverGet":
            // Skim's saved covers and first measures (SkimCovers, `skim/covers/` in the container), off the main thread.
            return (await skimCover(op, body), nil)
        case "skimCoverPut":
            return (await skimCover(op, body), nil)
        case "skimCoverTouch":
            return (await skimCover(op, body), nil)
        case "skimCoverStat":
            return (await skimCover(op, body), nil)
        case "skimCoverDrop":
            return (await skimCover(op, body), nil)
        case "skimDrive":
            // The drive the open Skim shoot was opened from: size, plain free, purgeable, card / read only, its Trash's size (SkimDrive). Read only.
            guard let folder = lastOpened else { return (NSNull(), nil) }
            let home = SkimDrive.realHome(), uid = getuid()
            return (await Task.detached(priority: .utility) { SkimDrive.read(folder: folder, home: home, uid: uid) }.value.json, nil)
        case "skimShowTrash":
            // Show in Finder: the Trash of the drive the open Skim shoot is on, after his click. Skim never empties it.
            guard let folder = lastOpened else { return (false, nil) }
            let volume = (try? folder.resourceValues(forKeys: [.volumeURLKey]))?.volume ?? URL(fileURLWithPath: "/")
            return (NSWorkspace.shared.open(SkimDrive.trashFolder(volume: volume, home: SkimDrive.realHome(), uid: getuid())), nil)
        case "skimTrashMove":
            // Move cut to Trash: the clips named (inside the opened folder) and their sidecars, to the system Trash,
            // after the page's two clicks. Refused on a card or a read-only drive. Never deletes, never empties (SkimTrash).
            guard let root = lastOpened, let shoot = body["shoot"] as? String, let rels = body["paths"] as? [String], rels.count <= 5000 else { return ([], nil) }
            let home = SkimDrive.realHome(), uid = getuid(), log = skimTrashLog
            return (await Task.detached(priority: .userInitiated) { () -> [SkimTrash.Answer] in
                let r = SkimDrive.read(folder: root, home: home, uid: uid)
                return SkimTrash(log: log).move(root: root, rels: rels, shoot: shoot, refusal: r.refusal)
            }.value.map(\.json), nil)
        case "skimTrashPutBack":
            // Put back: this shoot's files Skim moved, from the Trash to where they were, while they are still there.
            guard let shoot = body["shoot"] as? String else { return ([], nil) }
            let log = skimTrashLog
            return (await Task.detached(priority: .userInitiated) { SkimTrash(log: log).putBack(shoot: shoot) }.value.map(\.json), nil)
        case "skimTrashList":
            // What this shoot has in the Trash now, from Skim's own note of its moves.
            guard let shoot = body["shoot"] as? String else { return ([], nil) }
            let log = skimTrashLog
            return (await Task.detached(priority: .utility) { SkimTrash(log: log).listed(shoot: shoot) }.value.map(\.json), nil)
        case "skimShake":
            // Camera shake (SkimShakeReader): a clip in the opened folder read by the Mac at a 320 px proxy, each frame lined up
            // with the one before by Vision, in the background, one clip at a time; the measure is kept in memory for the session.
            guard let root = lastOpened, let rel = body["path"] as? String, rel.utf8.count <= 4096, let url = SkimTrash.resolve(root: root, rel: rel) else {
                return (["why": "the clip is not in the opened folder"], nil)
            }
            do { return (try await SkimShakeReader.shared.measure(url: url).json, nil) }
            catch { return (["why": (error as? SkimShakeReader.Failed)?.why ?? "the clip couldn’t be read"], nil) }
        case "skimSteady":
            // Steady (VideoSteady): a shot of a clip in the opened folder (its in `a` and length `len`, seconds) along a calm
            // camera path. The clip is read once in the background (VideoSteadyStore, kept in the app's caches); the answer
            // says how far that is, then the shot's crop and, with `frames`, its warp per frame (clip time, a, b, tx, ty: the
            // same numbers the canvas and the render draw through, the zoom in them).
            guard let root = lastOpened, let rel = body["path"] as? String, rel.utf8.count <= 4096, let url = SkimTrash.resolve(root: root, rel: rel) else {
                return (["state": "failed", "why": "the clip is not in the opened folder"], nil)
            }
            let mode = VideoSteady.Mode(token: body["mode"] as? String) ?? .off
            let a = max(0, (body["a"] as? NSNumber)?.doubleValue ?? 0), len = max(0, (body["len"] as? NSNumber)?.doubleValue ?? 0)
            let frames = body["frames"] as? Bool ?? false
            return (await Task.detached(priority: .userInitiated) { () -> [String: Any] in
                let store = VideoSteadyStore.shared
                guard mode != .off else { return ["state": "off"] }
                if store.track(url) == nil { store.want(url) }
                switch store.state(url) {
                case let .failed(w): return ["state": "failed", "why": w]
                case let .reading(f): return ["state": "reading", "done": (f * 100).rounded() / 100]
                case .queued: return ["state": "reading", "done": 0]
                default: break
                }
                guard let p = store.plan(url, from: a, to: a + len, mode: mode) else { return ["state": "short"] }
                var o: [String: Any] = ["state": "ready", "mode": mode.rawValue, "crop": (p.crop * 1000).rounded() / 1000, "unread": (p.unread * 100).rounded() / 100, "helps": p.helps,
                                        "before": (p.before * 100).rounded() / 100, "after": (p.after * 100).rounded() / 100,   // the shake as shot and as it would be seen steadied
                                        "source": store.track(url)?.source ?? "vision"]
                if frames {
                    var t: [Double] = [], m: [Double] = []
                    for (i, c) in p.corrections.enumerated() {
                        let w = VideoSteady.Sim(a: p.zoom) * c
                        t.append((p.times[i] * 1e5).rounded() / 1e5)
                        m += [w.a, w.b, w.tx, w.ty].map { ($0 * 1e6).rounded() / 1e6 }
                    }
                    o["t"] = t; o["m"] = m
                }
                return o
            }.value, nil)
        case "skimHealth":
            // Skim's pacing: heat, Low Power Mode, memory pressure, this app's footprint (SkimHealth).
            return (SkimHealth.shared.read(slowdown: (body["slowdown"] as? NSNumber)?.doubleValue ?? 1), nil)
        case "skimMasks":
            // The selections in the frame the Skim Viewer is on (SetsMasks, Vision on the Mac): a JPEG the page drew
            // from its own <video>, in and out of memory. Nothing is kept.
            let frame = body["frame"] as? String
            guard let found = await Task.detached(priority: .userInitiated, operation: { SetsMasks.masks(frame: frame) }).value else { return (NSNull(), nil) }
            return (found.map(\.dictionary), nil)
        case "skimPromptReady":
            // Whether this Mac outlines by clicks (SkimPrompt: Vision's prompted segmenter, macOS 27): ready, download, no.
            return (await SkimPrompt.status(), nil)
        case "skimPrompt":
            // Click to outline: the thing under the page's clicks on one frame it drew from its own <video>, as one shape
            // (SkimPrompt). Clicks on the same `key` add to the outline already made; one outline is held in memory.
            // A brush `stroke` over the thing seeds the outline in place of the first click.
            let stroke = body["stroke"].flatMap { $0 is NSNull ? nil : $0 }.map(SkimFollow.promptStroke)
            if let stroke, stroke == nil { return (NSNull(), nil) }
            guard let key = SkimFollow.trackID(body["key"]), let points = SkimFollow.promptPoints(body["points"], seeded: stroke != nil),
                  let frame = body["frame"] as? String, !frame.isEmpty else { return (NSNull(), nil) }
            // `quick`: the outline before its edge is snapped, marked so; the same call without it snaps that one.
            let quick = (body["quick"] as? Bool) == true
            guard let found = await SkimPrompt.outline(key: key, frame: frame, points: points, stroke: stroke ?? nil, quick: quick) else { return (NSNull(), nil) }
            var d = found.dictionary
            if quick { d["quick"] = true }
            return (d, nil)
        case "skimLayers":
            // Every layer in the frame the Skim Viewer is on, found without a click (SkimLayerFinder: Vision's prompted
            // segmenter asked about a spread of points, on the Mac). The first call for a `key` brings the frame and
            // starts the search; calls after it read the layers found since `from`. Outlines only, held in memory.
            guard let key = SkimFollow.trackID(body["key"]) else { return (SkimLayerFinder.none("no"), nil) }
            let from = (body["from"] as? NSNumber).map { $0.doubleValue.isFinite ? Int(max(0, min(1e6, $0.doubleValue))) : 0 } ?? 0
            // `at`: where the pointer is on the frame, [x, y] in fractions from the top left: what is there is asked about first.
            let at = (body["at"] as? [Any]).flatMap { a -> LookMasks.Point? in
                guard a.count == 2, let x = (a[0] as? NSNumber)?.doubleValue, let y = (a[1] as? NSNumber)?.doubleValue, x >= 0, x <= 1, y >= 0, y <= 1 else { return nil }
                return LookMasks.Point(x: x, y: y)
            }
            return (await SkimLayerFinder.layers(key: key, frame: body["frame"] as? String, from: from, near: at), nil)
        case "skimLayerNames":
            // Which of that frame's layers a word names ("the plant"): each layer cut from the frame and read by the ask
            // line's bundled image match against the word (SkimLayerNames), on the Mac. Vectors only, held in memory.
            guard let key = SkimFollow.trackID(body["key"]) else { return (SkimLayerNames.none("no"), nil) }
            let words = Array(((body["words"] as? [Any]) ?? []).prefix(SkimLayerNames.words).compactMap(SkimLayerNames.word))
            guard !words.isEmpty else { return (SkimLayerNames.none("no"), nil) }
            return (await SkimLayerNames.names(key: key, frame: body["frame"], words: words, match: askMatch), nil)
        case "skimSee":
            // Clips found by what is in them: the frames the Skim page already holds of each clip (JPEGs it drew from
            // its own <video>) read by the ask line's bundled image match, a few words matched against them (SkimSee),
            // on the Mac. Vectors only, in memory, for the folder on show; one batch at a time at `.utility`.
            return (await SkimSee.answer(body, reader: askMatch), nil)
        case "skimFollow":
            // Follow: one chosen shape followed through a clip (SkimFollower, Vision's object tracker on the Mac), one frame
            // the page drew from its own <video> at a time, in and out of memory. `end` lets the follow go; nothing is kept.
            guard let id = body["id"] as? String, !id.isEmpty, id.utf8.count <= 64 else { return (NSNull(), nil) }
            if (body["end"] as? Bool) == true { SkimFollower.shared.end(id); return (true, nil) }
            let frame = body["frame"] as? String, start = SkimFollow.start(kind: body["kind"], box: body["box"])
            if body["kind"] != nil || body["box"] != nil, start == nil { return (NSNull(), nil) }
            guard let step = await Task.detached(priority: .userInitiated, operation: { SkimFollower.shared.step(id: id, frame: frame, start: start) }).value else { return (NSNull(), nil) }
            return (step.json, nil)
        case "skimTrack":
            // Track: one chosen shape followed through every frame of a clip in the opened folder (SkimTracker: the Mac
            // reads the clip at a proxy, Vision's tracker and shapes, in the background). In memory only; nothing written.
            guard let id = SkimFollow.trackID(body["id"]) else { return (false, nil) }
            if (body["end"] as? Bool) == true { SkimTracker.shared.end(id); return (true, nil) }
            guard let root = lastOpened, let rel = body["path"] as? String, rel.utf8.count <= 4096, let url = SkimTrash.resolve(root: root, rel: rel),
                  let start = SkimFollow.start(kind: body["kind"], box: body["box"]), let t0 = SkimFollow.time(body["t"]) else { return (false, nil) }
            // A fix: the stretch `from … to` of the track `patch` followed again from the shape chosen at `t`; with `agree`,
            // each way only until it agrees with the track, and the poll's `span` says which frames it took the place of.
            var fix: (into: String, from: Double, to: Double)?
            if body["patch"] != nil {
                guard let into = SkimFollow.trackID(body["patch"]), let a = SkimFollow.time(body["from"]), let b = SkimFollow.time(body["to"]), a <= t0, t0 <= b else { return (false, nil) }
                fix = (into, a, b)
            }
            SkimTracker.shared.start(id: id, url: url, kind: start.kind, box: start.box, t0: t0, fix: fix, agree: fix != nil && (body["agree"] as? Bool) == true,
                                       prompted: (body["prompted"] as? Bool) == true)
            return (true, nil)
        case "skimSignals":
            // Signals: a clip in the opened folder read once at 256 px and as mono sound (SkimSignals), into its signal
            // tracks (detail, levels, pan, shake, loudness, the speech band) and the runs made from them, with the camera
            // it came from. `soft` is judged against the medians the page sends per camera (`median`: {key: value}).
            // In the background; nothing written, no frame kept.
            guard let root = lastOpened, let rel = body["path"] as? String, rel.utf8.count <= 4096,
                  let url = SkimTrash.resolve(root: root, rel: rel) else { return (NSNull(), nil) }
            let medians = (body["median"] as? [String: Any])?.compactMapValues { ($0 as? NSNumber).map { Float(truncating: $0) } } ?? [:]
            guard let t = try? await Task.detached(priority: .utility, operation: { try await SkimSignals.read(url) }).value else { return (NSNull(), nil) }
            let m = medians[t.camera.key] ?? SkimTracks.medianSharp([t])[t.camera.key]
            return (SkimTracks.json(t, picture: SkimTracks.picture(t, medianSharp: m), sound: SkimTracks.sound(t)), nil)
        case "skimSync":
            // Sound sync: two clips in the opened folder read as mono sound (SkimSignals.sound) and matched within
            // ± `reach` seconds (SkimSync.match): how long after clip `a` clip `b` started, their clocks' drift, and
            // whether to believe it (`sure`; otherwise refused, never guessed). In the background; nothing written.
            guard let root = lastOpened, let ra = body["a"] as? String, let rb = body["b"] as? String, ra.utf8.count <= 4096, rb.utf8.count <= 4096,
                  let ua = SkimTrash.resolve(root: root, rel: ra), let ub = SkimTrash.resolve(root: root, rel: rb) else { return (["ok": false], nil) }
            let reach = (body["reach"] as? NSNumber).map { max(1, min(1800, $0.doubleValue.isFinite ? $0.doubleValue : 300)) } ?? 300
            let m = await Task.detached(priority: .utility, operation: { () -> SkimSync.Match? in
                guard let a = try? await SkimSignals.sound(ua), let b = try? await SkimSignals.sound(ub) else { return nil }
                return SkimSync.match(a, b, reach: reach)
            }).value
            return (SkimSync.json(m), nil)
        case "skimSound":
            // The sound track: one file's beat rows, bars, phrases and loudness (SkimSoundWork, SkimSound): a clip or song
            // in the opened folder named by its path there, or a song the page picked, sent as bytes (`b64`, read from a
            // temporary copy removed after). Decoded once at 22 050 Hz, one file at a time at `.utility`; the answer is
            // kept in the app's own Caches (`skim-sound/`), the sound never.
            if let b64 = body["b64"] as? String {
                guard b64.utf8.count <= 128 << 20, let data = Data(base64Encoded: b64) else { return (["v": 1, "error": "The music couldn’t be read."], nil) }
                let name = (body["name"] as? String).map { String($0.prefix(255)) } ?? ""
                return (SkimSoundWork.object(await SkimSoundWork.shared.answer(bytes: data, name: name)), nil)
            }
            guard let root = lastOpened, let rel = body["path"] as? String, rel.utf8.count <= 4096,
                  let url = SkimTrash.resolve(root: root, rel: rel) else { return (["v": 1, "error": "The file is not in the opened folder."], nil) }
            return (SkimSoundWork.object(await SkimSoundWork.shared.answer(url), key: SkimSoundWork.key(url)), nil)
        case "skimRender":
            // Render: the Reel as one movie (SkimRender): the clips in the opened folder the page names, read only, each shot
            // through the colour cube the page made of its look, the clips' sound and the music mixed by the page's volumes,
            // written as a new HEVC file into the Save to folder, never over one and never on a card. The music comes from the
            // page (a file the user chose there) and is kept in the app's own temporary folder until the render ends.
            guard let id = SkimFollow.trackID(body["id"]) else { return (["ok": false, "why": "Nothing to render."], nil) }
            guard let plan = SkimRenderPlan.plan(body) else { return (["ok": false, "why": "Nothing to render."], nil) }
            guard let root = lastOpened else { return (["ok": false, "why": "Open the shoot again first."], nil) }
            var urls = [URL]()
            for s in plan.shots { guard let u = SkimTrash.resolve(root: root, rel: s.path) else { return (["ok": false, "why": "A clip in the reel is not in the opened folder."], nil) }; urls.append(u) }
            guard let dir = skimExportFolder() else { return (["ok": false, "why": "Choose a Save to folder in Export first: the reel goes there."], nil) }
            let scoped = dir.startAccessingSecurityScopedResource()
            if SetsFileOps.isCard(dir) { if scoped { dir.stopAccessingSecurityScopedResource() }; return (["ok": false, "why": Self.skimCardRefusal], nil) }
            // Inside the shape and healing (2026-12-02): a shot's inside look is mixed by the followed frames of the Mac's own
            // track it names (held by skimTrack); its Remove patch is read only from the Save to folder or a folder Skim was let into.
            var extras = [SkimRender.Extras]()
            for s in plan.shots {
                var x = SkimRender.Extras()
                if let id = s.matte {
                    guard let f = SkimTracker.shared.samples(id) else { if scoped { dir.stopAccessingSecurityScopedResource() }; return (["ok": false, "why": "The shape in \((s.path as NSString).lastPathComponent) isn’t followed any more. Open it in the Viewer, follow it again, then render."], nil) }
                    x.matte = f
                }
                if let pp = s.patch {
                    guard SkimPlaces.inside(pp, root: dir) || skimGranted(pp), FileManager.default.fileExists(atPath: pp) else { if scoped { dir.stopAccessingSecurityScopedResource() }; return (["ok": false, "why": "The patch for \((s.path as NSString).lastPathComponent) is not in the Save to folder any more."], nil) }
                    x.patch = URL(fileURLWithPath: pp)
                }
                extras.append(x)
            }
            var music: URL?
            if let m = body["music"] as? [String: Any], let b64 = m["b64"] as? String, b64.utf8.count <= 96 << 20, let data = Data(base64Encoded: b64) {
                let ext = ((m["name"] as? String ?? "") as NSString).pathExtension.lowercased()
                let u = FileManager.default.temporaryDirectory.appendingPathComponent("lumina-reel-\(UUID().uuidString).\(["mp3", "m4a", "wav", "aif", "aiff", "aac", "caf"].contains(ext) ? ext : "m4a")")
                do { try data.write(to: u, options: .atomic); music = u } catch { if scoped { dir.stopAccessingSecurityScopedResource() }; return (["ok": false, "why": "The music couldn’t be read."], nil) }
            }
            return (SkimRenders.shared.start(id: id, plan: plan, urls: urls, extras: extras, music: music, into: dir, scoped: scoped) { [weak self] path in self?.skimSaved.insert(path); self?.onEvent?("skim reel saved \(path)") }, nil)
        case "skimRenderPoll":
            guard let id = SkimFollow.trackID(body["id"]) else { return (NSNull(), nil) }
            return (SkimRenders.shared.poll(id) ?? NSNull(), nil)
        case "skimRenderStop":
            if let id = SkimFollow.trackID(body["id"]) { SkimRenders.shared.stop(id) }
            return (true, nil)
        case "skimTrackPoll":
            // How a track is going, and its followed frames from `from` (SkimTracker.poll).
            guard let id = SkimFollow.trackID(body["id"]) else { return (NSNull(), nil) }
            let from = (body["from"] as? NSNumber).map { $0.doubleValue.isFinite ? Int(max(0, min(1e9, $0.doubleValue))) : 0 } ?? 0
            return (SkimTracker.shared.poll(id, from: from) ?? NSNull(), nil)
        case "skimRemove":
            // Remove: the shape of a finished track taken out of its clip (in the opened folder) as a patch for Final Cut
            // (SkimPatch: the clip's own frames where the shape is not, still camera only; the shapes in `keep` are never
            // replaced, and what no frame shows is filled from the scene around it), written as a new file into the
            // folder the workshop names, else the Save to folder; never a card, never over a file, never the clip.
            guard let id = SkimFollow.trackID(body["track"]), let tracked = SkimTracker.shared.samples(id) else { return (["ok": false, "why": "The track is not there any more. Follow the shape again."], nil) }
            guard let root = lastOpened, let rel = body["path"] as? String, rel.utf8.count <= 4096, let clip = SkimTrash.resolve(root: root, rel: rel),
                  let req = SkimPatch.request(body, tracked: tracked) else { return (["ok": false, "why": "Nothing to remove."], nil) }
            let into: URL, scoped: Bool
            if let d = body["dir"] as? String, !d.isEmpty {
                guard skimGranted(d) else { return (["ok": false, "why": "Lumina has no access to that folder. Give it access in Export first."], nil) }
                into = URL(fileURLWithPath: d, isDirectory: true); scoped = false
            } else if let dir = skimExportFolder() {
                into = dir; scoped = dir.startAccessingSecurityScopedResource()
            } else {
                return (["ok": false, "why": "Choose a Save to folder in Export first: the patch goes next to the .fcpxml."], nil)
            }
            defer { if scoped { into.stopAccessingSecurityScopedResource() } }
            if SetsFileOps.isCard(into) { return (["ok": false, "why": Self.skimCardRefusal], nil) }
            let (saved, filled) = await Task.detached(priority: .userInitiated) { () -> (SkimExport.Saved, Double) in
                var filled = 0.0
                let saved = await SkimPatch.write(req, clip: clip, into: into, filled: &filled)
                return (saved, filled)
            }.value
            if saved.ok { skimSaved.insert(saved.path); onEvent?("skim patch saved \(saved.path)") }
            // `filled`: the share of the hole no frame showed, made from the scene around it (the page says so).
            var json = saved.json
            if saved.ok, filled > 0 { json["filled"] = (filled * 1000).rounded() / 1000 }
            return (json, nil)
        case "skimMatte":
            // A followed shape as a black-and-white movie for Final Cut (SkimMatte), written as a new file into the folder the
            // workshop names (one Skim was let into), else the Save to folder; never a card, never over a file, never the clip.
            // From the Mac's own track when the page names one (every frame), else the followed frames the page sends.
            let tracked = SkimFollow.trackID(body["track"]).flatMap { SkimTracker.shared.samples($0) }
            if body["track"] != nil, tracked == nil { return (["ok": false, "why": "The track is not there any more. Follow the shape again."], nil) }
            guard let req = SkimMatte.request(body, tracked: tracked) else { return (["ok": false, "why": "Nothing to save."], nil) }
            let into: URL, scoped: Bool
            if let d = body["dir"] as? String, !d.isEmpty {
                guard skimGranted(d) else { return (["ok": false, "why": "Lumina has no access to that folder. Give it access in Export first."], nil) }
                into = URL(fileURLWithPath: d, isDirectory: true); scoped = false
            } else if let dir = skimExportFolder() {
                into = dir; scoped = dir.startAccessingSecurityScopedResource()
            } else {
                return (["ok": false, "why": "Choose a Save to folder in Export first: the matte goes next to the .fcpxml."], nil)
            }
            defer { if scoped { into.stopAccessingSecurityScopedResource() } }
            if SetsFileOps.isCard(into) { return (["ok": false, "why": Self.skimCardRefusal], nil) }
            let saved = await Task.detached(priority: .userInitiated) { await SkimMatte.write(req, into: into) }.value
            if saved.ok { skimSaved.insert(saved.path); onEvent?("skim matte saved \(saved.path)") }
            return (saved.json, nil)
        case "skimExportPlace":
            // Export ▸ Save to: the folder Skim saves its Final Cut file and cut list into (none: ask each time), and the
            // folder the open shoot was read from, so the .fcpxml points Final Cut at the clips where they are.
            return (skimExportPlace(), nil)
        case "skimExportChoose":
            // Change…: the folder panel; the folder picked is kept as a bookmark in `skim/export.json`.
            // A camera card is refused in the panel's own words, and the panel asks again (Lumina never writes to a card).
            var refusal: String?, picked: URL?
            while picked == nil {
                guard let p = await chooser.chooseDestination(label: "skim", suggested: skimExportFolder() ?? lastOpened?.deletingLastPathComponent(), refusal: refusal) else { return (skimExportPlace(), nil) }
                if SetsFileOps.isCard(p) { refusal = Self.skimCardRefusal; continue }
                picked = p
            }
            guard let picked else { return (skimExportPlace(), nil) }
            if let bm = try? picked.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) { skimExports.set(.init(bookmark: bm, path: picked.path)) }
            return (skimExportPlace(), nil)
        case "skimLutsPlace":
            // Export's looks: Final Cut's Custom LUTs folder, if Lumina was given access to it (`skim/luts.json`), and where it is.
            return (skimLutsPlace(), nil)
        case "skimLutsChoose":
            // Give access: the folder panel, opened at Final Cut's Custom LUTs folder, after the user's click; only a folder
            // named "Custom LUTs" is taken (the panel asks again), kept as a security-scoped bookmark in `skim/luts.json`.
            var refusal: String?, picked: URL?
            let want = SkimExport.finalCutLUTs(home: SkimDrive.realHome())
            while picked == nil {
                guard let p = await chooser.chooseDestination(label: "skim-luts", suggested: skimLutsFolder() ?? want, refusal: refusal) else { return (skimLutsPlace(), nil) }
                if p.lastPathComponent != "Custom LUTs" { refusal = "That is not Final Cut's Custom LUTs folder. It is in your Library, under Application Support ▸ ProApps."; continue }
                picked = p
            }
            guard let picked else { return (skimLutsPlace(), nil) }
            if let bm = try? picked.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) { skimLuts.set(.init(bookmark: bm, path: picked.path)) }
            return (skimLutsPlace(), nil)
        case "skimLutsInstall":
            // Each clip's look as a .cube in Final Cut's Custom LUTs folder, under "Lumina Skim/<event>/", as a new file, read
            // back; a file already there is kept (the same bytes count as installed, other bytes are refused, never replaced).
            guard let list = body["items"] as? [[String: Any]], list.count <= 2000 else { return ([Any](), nil) }
            guard let root = skimLutsFolder() else { return (list.map { _ in ["ok": false, "why": "Lumina has no access to Final Cut's Custom LUTs folder."] as [String: Any] }, nil) }
            let items = list.map { (rel: $0["rel"] as? String ?? "", text: $0["text"] as? String ?? "") }
            let scoped = root.startAccessingSecurityScopedResource()
            let out = await Task.detached(priority: .userInitiated) { items.map { SkimExport.installLUT($0.text, rel: $0.rel, into: root).json } }.value
            if scoped { root.stopAccessingSecurityScopedResource() }
            return (out, nil)
        case "skimExportAsk":
            // Ask each time: the kept folder is forgotten; each save opens the save panel.
            skimExports.set(nil)
            return (skimExportPlace(), nil)
        case "skimPlaces":
            // Export's workshop: the drives mounted (name, free space, card / read only, whether Skim may look inside), the
            // folders let in (kept, the shoot's, Save to). Read only.
            return (await skimPlacesJSON(), nil)
        case "skimPlaceAdd":
            // Let Skim into a drive or folder: the folder panel, opened there, after the user's click; kept as a bookmark.
            let at = (body["at"] as? String).map { URL(fileURLWithPath: $0, isDirectory: true) }
            if let picked = await chooser.chooseDestination(label: "skim-place", suggested: at, refusal: nil),
               let bm = try? picked.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) {
                skimPlaces.add(.init(bookmark: bm, path: picked.path))
            }
            return (await skimPlacesJSON(), nil)
        case "phoneAirdrop":
            // AirDrop into Photos (the Phone photos page's Watch Downloads): on (AirDrop's own landing site, the real
            // ~/Downloads, read through com.apple.security.files.downloads.read-only: no panel; a folder the user
            // chose instead, kept as a security-scoped bookmark in `pick/airdrop.json`, wins), off (the choice
            // stays), `change` (the folder panel after the user's click on "change…"; the folder picked is watched
            // from then on), or, with `on: null`, the state, which also brings the watch back after a relaunch when
            // it was left on. RAWs that arrive are named to the page, never opened, moved or written.
            guard SetsPage.current != .skim else { return (nil, "not served") }
            let want = body["on"] as? Bool
            var why: String?
            if body["change"] as? Bool == true { why = await phoneAirdropChange() }
            else if want == false { phoneAirdropOff() }
            else if phoneAirdropFolder == nil, want == true || phoneAirdropStore.read()?.on == true { why = await phoneAirdropOn(ask: want == true) }
            return (phoneAirdropState(why: why), nil)
        case "phoneAirdropThumb":
            // One arrival's embedded preview, small and upright, for its tile on the Phone photos page.
            guard SetsPage.current != .skim, let name = body["name"] as? String else { return (NSNull(), nil) }
            return (await phoneAirdropThumb(name) ?? NSNull(), nil)
        case "phoneAirdropOpen":
            // The page's Open in Pick for arrivals: the listing Pick reads (those files, where they are), or why not.
            guard SetsPage.current != .skim else { return (nil, "not served") }
            return (await phoneAirdropOpen((body["names"] as? [String] ?? []).prefix(5000).map { $0 }, add: body["add"] as? Bool == true), nil)
        #if DEBUG
        case "phoneTether":
            // Tether iPhone (Debug builds only; PhoneTether, PhoneTetherDevice): on, off, or with `on: null` the state,
            // which also brings the tether back after a relaunch when it was left on (`pick/tether.json`). While on, an
            // iPhone on the USB cable is watched; each shot it adds is copied (verified) into the open shoot's folder,
            // under iPhone/, and named to the page to join the shoot; with no shoot open into a dated folder in the one chosen
            // for them (`choose: true` is its panel), which goes on Import. Nothing on the phone is written or deleted.
            guard SetsPage.current != .skim else { return (nil, "not served") }
            let want = body["on"] as? Bool
            if body["choose"] as? Bool == true { await phoneTetherChoose(); return (phoneTetherState(), nil) }
            if want == true || (want == nil && phoneTetherStore.on && !phoneTetherDevice.running) { phoneTetherOn() }
            else if want == false { phoneTetherOff() }
            else { phoneTetherShootOpened() }               // plumbing asks after each read: what waited comes over
            return (phoneTetherState(), nil)
        case "phoneBrowse":
            // What is on the iPhone on the cable, and verified copies of the files the page names (PhoneBrowseHost). Read only.
            guard SetsPage.current != .skim else { return (nil, "not served") }
            return (await phoneBrowse.phoneOp(body), nil)
        case "macPhotos":
            // The Photos library on this Mac, the same way; macOS asks once, after the page's `allow`. Read only, no network.
            guard SetsPage.current != .skim else { return (nil, "not served") }
            return (await phoneBrowse.photosOp(body), nil)
        #endif
        case "skimAirdrop":
            // Live AirDrop: on (AirDrop's own landing site, the real ~/Downloads, read through
            // com.apple.security.files.downloads.read-only: no panel; a folder chosen earlier, kept as a security-scoped
            // bookmark in `skim/airdrop.json`, wins), off (the choice stays), or, with `on: null`, the state. Arrivals
            // are only read, and only ever added as clips (`onAirdrop`).
            let want = body["on"] as? Bool
            if want == true, skimAirdropWatch == nil { await skimAirdropOn() }
            if want == false { skimAirdropOff(keep: true) }
            return (skimAirdropState(), nil)
        case "skimPlaceRemove":
            // Take a kept folder off the list (the folder itself is not touched).
            guard let path = body["path"] as? String else { return (await skimPlacesJSON(), nil) }
            skimPlaces.remove(path: path)
            if let u = skimOpenPlaces.removeValue(forKey: path) { u.stopAccessingSecurityScopedResource() }
            return (await skimPlacesJSON(), nil)
        case "skimDirList":
            // The folders (with `files`, also the files and their sizes) inside one folder of the tree, only inside a folder Skim was let into.
            guard let path = body["path"] as? String, skimGranted(path) else { return (NSNull(), nil) }
            let dir = URL(fileURLWithPath: path, isDirectory: true)
            if body["files"] as? Bool == true { return (await Task.detached(priority: .userInitiated) { SkimPlaces.entries(in: dir) }.value?.map(\.json) ?? NSNull(), nil) }
            return (await Task.detached(priority: .userInitiated) { SkimPlaces.folders(in: dir) }.value?.map(\.json) ?? NSNull(), nil)
        case "skimDirSize":
            // A folder's total size for the tree (every file under it added up, sizes only), only inside a folder Lumina has
            // access to, off the main thread. Read only.
            guard let path = body["path"] as? String, SkimArrange.plain(path), skimGranted(path) else { return (NSNull(), nil) }
            let dir = URL(fileURLWithPath: path, isDirectory: true)
            return (await Task.detached(priority: .utility) { SkimPlaces.size(of: dir) }.value?.json ?? NSNull(), nil)
        case "skimFind":
            // Export's search: folders whose name holds every word typed, under the folders Lumina has access to (names only,
            // nothing opened), off the main thread. A newer search cancels the one still running.
            guard let q = body["q"] as? String, q.count <= 200 else { return (["found": [Any](), "scanned": 0, "partial": false], nil) }
            let roots = skimRoots(), seq = (body["seq"] as? NSNumber)?.intValue ?? 0
            skimFindGen += 1
            let gen = skimFindGen, box = skimFindCancel
            box.set(gen)
            let r = await Task.detached(priority: .userInitiated) { SkimPlaces.find(q, in: roots, cancelled: { box.current != gen }) }.value
            return (["found": r.found.map(\.json), "scanned": r.scanned, "partial": r.partial, "seq": seq, "cancelled": box.current != gen], nil)
        case "skimDirMake":
            // New folder: one plain name inside a folder Skim was let into; never on a camera card, never over a folder.
            guard let parent = body["parent"] as? String, let name = body["name"] as? String, skimGranted(parent) else { return (["ok": false, "why": "Skim may not make a folder there."], nil) }
            let dir = URL(fileURLWithPath: parent, isDirectory: true)
            if SetsFileOps.isCard(dir) { return (["ok": false, "why": Self.skimCardRefusal], nil) }
            let r = SkimPlaces.make(name, in: dir)
            return (r.ok ? ["ok": true, "path": r.path] : ["ok": false, "why": r.why, "path": r.path], nil)
        case "skimArrangeApply":
            // Arrange: the clips the user dragged onto folders in the workshop, moved there after his Apply, with their Sony
            // sidecars, on the same drive only (a rename), inside the folders Skim was let into, never on a camera card or a
            // read-only drive, never over a file; the run is noted in `skim/arrange.json` before anything moves (SkimArrange).
            guard let shoot = body["shoot"] as? String, let list = body["moves"] as? [[String: Any]], list.count <= SkimArrange.maxMoves else { return (["run": NSNull(), "moves": [Any]()], nil) }
            let moves = list.map { SkimArrange.Move(from: $0["from"] as? String ?? "", dir: $0["dir"] as? String ?? "") }
            let roots = skimRoots(), log = skimArrangeLog
            let r = await Task.detached(priority: .userInitiated) {
                SkimArrange(log: log).apply(moves, shoot: shoot, allowed: { p in roots.contains { SkimPlaces.inside(p, root: $0) } }, refuse: SetsBridge.skimMoveRefusal)
            }.value
            if let id = r.run { onEvent?("skim arrange \(id)") }
            return (["run": r.run.map { $0 as Any } ?? NSNull(), "moves": r.answers.map(\.json)], nil)
        case "skimArrangeUndo":
            // Undo a run: each file put back only if it is still where Skim put it, unchanged, and its old place is free.
            guard let id = body["id"] as? String else { return ([], nil) }
            _ = skimRoots()   // the folders let in, opened for this run of the app
            let log = skimArrangeLog
            return (await Task.detached(priority: .userInitiated) { SkimArrange(log: log).undo(id: id) }.value.map(\.json), nil)
        case "skimArrangeList":
            // The runs Arrange kept (newest first), for Undo after a quit.
            return (skimArrangeLogRuns(), nil)
        case "skimExportDefault":
            // Make a folder of the tree the Save to folder.
            guard let path = body["path"] as? String, skimGranted(path), !SetsFileOps.isCard(URL(fileURLWithPath: path)),
                  let bm = try? URL(fileURLWithPath: path, isDirectory: true).bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) else { return (skimExportPlace(), nil) }
            skimExports.set(.init(bookmark: bm, path: path))
            return (skimExportPlace(), nil)
        case "skimExportSave":
            // The page's .fcpxml or cut list, saved as a new file (never over one) and read back: into the folder the
            // workshop names (one Skim was let into), else the Save to folder, else where the save panel puts it.
            guard let name = body["name"] as? String, let text = body["text"] as? String else { return (["ok": false, "why": "Nothing to save."], nil) }
            let saved: SkimExport.Saved
            if let d = body["dir"] as? String, !d.isEmpty {
                guard skimGranted(d) else { return (["ok": false, "why": "Lumina has no access to that folder. Give it access in Export first."], nil) }
                let dir = URL(fileURLWithPath: d, isDirectory: true)
                if SetsFileOps.isCard(dir) { return (["ok": false, "why": Self.skimCardRefusal], nil) }
                saved = await Task.detached(priority: .userInitiated) { SkimExport.save(text, name: name, into: dir) }.value
            } else if let dir = skimExportFolder() {
                let scoped = dir.startAccessingSecurityScopedResource()
                saved = await Task.detached(priority: .userInitiated) { SkimExport.save(text, name: name, into: dir) }.value
                if scoped { dir.stopAccessingSecurityScopedResource() }
            } else {
                guard let clean = SkimExport.safeName(name) else { return (["ok": false, "why": "That is not a file name Lumina saves."], nil) }
                guard let to = await chooser.chooseSaveFile(name: clean, suggested: lastOpened?.deletingLastPathComponent()) else { return (["ok": false, "cancelled": true, "why": "Not saved."], nil) }
                if SetsFileOps.isCard(to.deletingLastPathComponent()) { return (["ok": false, "why": Self.skimCardRefusal], nil) }
                saved = await Task.detached(priority: .userInitiated) { SkimExport.write(text, to: to) }.value
            }
            if saved.ok {
                skimSaved.insert(saved.path); onEvent?("skim export saved \(saved.path)")
                // the note of what was saved (SkimLedger): which clips the file holds, with their marks, and a bookmark to find it again
                if let note = body["note"] as? [String: Any], let kind = note["kind"] as? String, let shoot = note["shoot"] as? String {
                    let bm = try? URL(fileURLWithPath: saved.path).bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil)
                    skimLedger.record(path: saved.path, kind: kind, shoot: shoot, clips: note["clips"] as? [String: String] ?? [:], opts: note["opts"] as? [String: Bool] ?? [:], bookmark: bm)
                }
            }
            return (saved.json, nil)
        case "skimExportsList":
            // The files Export saved for this shoot (SkimLedger), each as it is on disk now: there, changed since, gone, in the Trash,
            // or where Lumina may not look. A file moved or renamed in Finder is found again through its bookmark.
            guard let shoot = body["shoot"] as? String else { return ([Any](), nil) }
            let ledger = skimLedger, roots = skimRoots()
            // off the main thread: each bookmark is resolved and each file looked at (a drive may be slow to answer)
            let found = await Task.detached(priority: .userInitiated) { () -> [(SkimLedger.Entry, SkimLedger.State)] in
                ledger.entries(shoot: shoot).map { e -> (SkimLedger.Entry, SkimLedger.State) in
                    let u = Self.skimLedgerOpen(e, roots: roots)
                    defer { if let u, u.scoped { u.url.stopAccessingSecurityScopedResource() } }
                    let st = SkimLedger.state(e, at: u?.url)
                    var f = e
                    if st == .here, let u, u.url.path != e.path { ledger.moved(e.id, to: u.url.path); f.path = u.url.path }
                    return (f, st)
                }
            }.value
            return (found.map { SkimLedger.json($0.0, state: $0.1) }, nil)
        case "skimExportsForget":
            // Take a saved file off Export's list. The file is not touched.
            guard let id = body["id"] as? String else { return (false, nil) }
            return (skimLedger.forget(id), nil)
        case "skimExportsTrash":
            // Move to Trash, after the user's click: a file Export saved and nothing changed since (SkimLedger); Put back returns it.
            guard let id = body["id"] as? String, let e = skimLedger.entry(id) else { return (["ok": false, "why": "Lumina has no note of that file."], nil) }
            let u = skimLedgerOpen(e)
            defer { if let u, u.scoped { u.url.stopAccessingSecurityScopedResource() } }
            if let u, SetsFileOps.isCard(u.url.deletingLastPathComponent()) { return (["ok": false, "why": Self.skimCardRefusal], nil) }
            let r = skimLedger.moveToTrash(id, at: u?.url)
            return (["ok": r.ok, "why": r.why], nil)
        case "skimExportsPutBack":
            // Put back: a file Export moved to the Trash, to where it was, while its old place is free.
            guard let id = body["id"] as? String, let e = skimLedger.entry(id) else { return (["ok": false, "why": "Lumina has no note of that file."], nil) }
            let dir = (e.path as NSString).deletingLastPathComponent, granted = skimGranted(dir)   // opens the folders Lumina has access to
            let u = skimLedgerOpen(e)
            defer { if let u, u.scoped { u.url.stopAccessingSecurityScopedResource() } }
            let r = skimLedger.putBack(id)
            return (["ok": r.ok, "why": r.ok || granted ? r.why : r.why + " Lumina may not write in " + (dir as NSString).lastPathComponent + "; give it access to that folder in Export."], nil)
        case "skimExportsReveal":
            fallthrough   // Show in Finder: a file on Export's list, found through its bookmark
        case "skimExportsOpen":
            // Show in Finder, or Open in Final Cut: a file on Export's list, found through its bookmark.
            guard let id = body["id"] as? String, let e = skimLedger.entry(id), e.trashed == nil, let u = skimLedgerOpen(e) else { return (["ok": false, "why": "That file is not there any more."], nil) }
            defer { if u.scoped { u.url.stopAccessingSecurityScopedResource() } }   // set before any check that can return
            guard SkimArrange.isFile(u.url.path) else { return (["ok": false, "why": "That file is not there any more."], nil) }
            if op == "skimExportsReveal" { reveal(u.url); return (["ok": true], nil) }
            guard e.kind == "fcpxml" else { return (["ok": false, "why": "Only a Final Cut file opens in Final Cut."], nil) }
            guard let app = Self.finalCut() else { return (["ok": false, "why": "Final Cut Pro is not on this Mac."], nil) }
            let ok = (try? await NSWorkspace.shared.open([u.url], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())) != nil
            return (ok ? ["ok": true, "app": app.deletingPathExtension().lastPathComponent] : ["ok": false, "why": "Final Cut Pro did not open it."], nil)
        case "skimExportsRead":
            // Preview: the text of a file on Export's list (at most 16 MB), found through its bookmark. Read only.
            guard let id = body["id"] as? String, let e = skimLedger.entry(id), e.trashed == nil, let u = skimLedgerOpen(e) else { return (NSNull(), nil) }
            defer { if u.scoped { u.url.stopAccessingSecurityScopedResource() } }
            guard SkimArrange.isFile(u.url.path), SkimArrange.size(u.url.path) <= Int64(SkimExport.maxBytes), let d = try? Data(contentsOf: u.url) else { return (NSNull(), nil) }
            return (String(decoding: d, as: UTF8.self), nil)
        case "skimShowClips":
            // Delete in Finder: the clips named (inside the opened folder, as the page knows them) selected in a Finder window,
            // after the user's click, so the user deletes them there. Lumina deletes nothing.
            guard let root = lastOpened, let rels = body["paths"] as? [String], rels.count <= 5000 else { return (0, nil) }
            let urls = rels.compactMap { SkimTrash.resolve(root: root, rel: $0) }
            if !urls.isEmpty { NSWorkspace.shared.activateFileViewerSelecting(urls) }
            return (urls.count, nil)
        case "skimShowInFinder":
            // Show in Finder: a folder or file of Export's tree, selected in a Finder window, after the user's click. Only inside
            // a drive or folder Lumina has access to.
            guard let path = body["path"] as? String, SkimArrange.plain(path), skimGranted(path), FileManager.default.fileExists(atPath: path) else { return (false, nil) }
            reveal(URL(fileURLWithPath: path))
            return (true, nil)
        case "skimExportCheck":
            // Export's background check: the clip files the .fcpxml points at that are not on disk (inside the opened folder
            // only), and the file against Final Cut's own DTD (read from Final Cut's app, when it is on this Mac).
            guard let text = body["text"] as? String, text.utf8.count <= SkimExport.maxBytes else { return (NSNull(), nil) }
            let inside = lastOpened, app = Self.finalCut()
            return (await Task.detached(priority: .utility) { () -> [String: Any] in
                let m = SkimExport.missing(SkimExport.mediaPaths(text), inside: inside), v = SkimExport.validate(text, finalCut: app)
                return SkimExport.Check(missing: m.missing, unchecked: m.unchecked, dtd: v.dtd, errors: v.errors).json
            }.value, nil)
        case "skimExportReveal":
            // Show in Finder: a file this run's Export saved, selected in its folder.
            guard let path = body["path"] as? String, skimSaved.contains(path), FileManager.default.fileExists(atPath: path) else { return (false, nil) }
            reveal(URL(fileURLWithPath: path))
            return (true, nil)
        case "skimOpenInFinalCut":
            // Open in Final Cut: a .fcpxml this run's Export saved, handed to Final Cut Pro, which asks where to import it.
            guard let path = body["path"] as? String, skimSaved.contains(path), path.lowercased().hasSuffix(".fcpxml"), FileManager.default.fileExists(atPath: path) else { return (["ok": false, "why": "That file is not one Skim saved."], nil) }
            guard let app = Self.finalCut() else { return (["ok": false, "why": "Final Cut Pro is not on this Mac."], nil) }
            let ok = (try? await NSWorkspace.shared.open([URL(fileURLWithPath: path)], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())) != nil
            return (ok ? ["ok": true, "app": app.deletingPathExtension().lastPathComponent] : ["ok": false, "why": "Final Cut Pro did not open it."], nil)
        case "filesPlaces": fallthrough        // Handoff's file view (`window.lumina.files`, Prompt 27): `filesOp`, below
        case "filesDirList": fallthrough
        case "filesPlaceAdd": fallthrough
        case "filesPlaceRemove": fallthrough
        case "filesDirMake": fallthrough
        case "filesSaveToChoose": fallthrough
        case "filesSaveToAsk": fallthrough
        case "filesSaveToSet": fallthrough
        case "filesReveal": fallthrough
        case "filesSavedCheck": fallthrough
        case "filesSavedText": fallthrough
        case "filesDirSearch": fallthrough
        case "filesRawSurvey": fallthrough
        case "filesCopyInto": fallthrough
        case "filesDirRename": fallthrough
        case "filesTrash": fallthrough
        case "filesPutBack": fallthrough
        case "filesOpenInLightroom":
            return (await filesOp(op, body), nil)
        case "openSettings":
            // Privacy & Security → Files and Folders. Opening System Settings is the user's own click.
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders") { NSWorkspace.shared.open(url) }
            return (true, nil)
        case "checkAccess":
            guard let folder = deniedFolder else { return (true, nil) }
            return (await Task.detached(priority: .userInitiated) { !SetsIngest.accessDenied(folder) }.value, nil)
        case "reopenDenied":
            guard let url = deniedFolder else { return (false, nil) }
            deniedFolder = nil
            open(url)
            return (true, nil)
        case "reopenCurrent":
            // The card with the open shoot came back after a read it cut short: read it again.
            guard let url = lastOpened, FileManager.default.fileExists(atPath: url.path) else { return (false, nil) }
            if openedPart { pendingKey = Self.partKey }
            open(url, only: openOnly)
            return (true, nil)
        case "report":
            // Settings ▸ Failure report (roadmap P4), after the user's click: `text` answers this launch's
            // report (led by the previous launch's when it did not exit cleanly) for the page to copy;
            // `reveal` shows the file in Finder through the same closure ⌘R uses. Nothing is sent.
            switch body["what"] as? String {
            case "reveal":
                guard FileManager.default.fileExists(atPath: report.url.path) else { return (false, nil) }
                reveal(report.url)
                onEvent?("reveal report")
                return (true, nil)
            case "text":
                return (report.text(), nil)
            default:
                return (NSNull(), nil)
            }
        case "reportNote":
            // The page's reader could not read a file (its grey `unread` tile): one line in the failure
            // report with the file's name, size, the error text and how long the attempt took. Only
            // `unreadable` is taken from the page; a path in `name` or `reason` is cut to its last part.
            guard body["kind"] as? String == "unreadable", let name = body["name"] as? String, !name.isEmpty else { return (false, nil) }
            let ms = SetsNumber.double(body["ms"], in: 0...1e9)
            report.unreadable(name: String(name.prefix(255)), bytes: SetsNumber.int(body["bytes"], in: 0...Int(Int64.max >> 1)),
                              reason: String((body["reason"] as? String ?? "").prefix(SetsFailureReport.detailCap)), duration: ms.map { $0 / 1000 })
            return (true, nil)
        default:
            return (nil, "unknown op \(op)")
        }
    }

    #if DEBUG
    // MARK: Who is who (askPeople)

    private func askPeopleOp(_ body: [String: Any]) async -> Any {
        let what = body["do"] as? String ?? "list", P = askPeople
        let save = { [shoots, shootId] in
            guard let id = shootId else { return }
            if let json = P.kept() { try? shoots.saveAskPeople(id, json) } else { shoots.removeAskPeople(id) }
        }
        switch what {
        case "add":
            guard shootId != nil else { return ["why": "open a shoot first"] }
            let role = body["role"] as? String ?? "other", name = SetsAskPeople.clean(body["name"])
            guard SetsAskPeople.roles.contains(role) else { return ["why": "bride, groom or someone else"] }
            let box = (body["box"] as? [Any])?.compactMap { ($0 as? NSNumber)?.doubleValue }
            var from = "file", image: CGImage?
            if let b64 = body["image"] as? String, let data = Data(base64Encoded: b64.components(separatedBy: ",").last ?? "") {
                image = await Task.detached(priority: .userInitiated) { SetsAskPeople.image(data) }.value
            } else if let n = body["airdrop"] as? String, peopleArrivals.contains(n), let folder = phoneAirdropFolder {
                from = "airdrop"; let url = folder.appendingPathComponent(n)
                image = await Task.detached(priority: .userInitiated) { SetsAskPeople.image(url: url) }.value
            } else if let p = Self.ingestPreview(body["item"]), !ingest.isGone(p.rel) {
                from = "shoot"; let ing = ingest
                image = await Task.detached(priority: .userInitiated) { (try? ing.preview(p)).flatMap(SetsAskPeople.image) }.value
            }
            guard let image else { return ["why": "that picture can’t be read"] }
            guard let ref = await Task.detached(priority: .userInitiated, operation: { SetsAskPeople.reference(image: image, box: box?.count == 4 ? box : nil) }).value else {
                return ["why": "no face found in that picture"]
            }
            guard let p = P.add(name: name, role: role, side: body["side"] as? String, print: ref.print, face: ref.face, from: from) else { return ["why": "too many people named"] }
            save(); LuminaLog.app.notice("ask people: one added (\(from, privacy: .public))")
            return ["person": SetsAskPeople.full(p), "people": P.list]
        case "remove":
            guard let id = body["id"] as? String, let p = P.remove(id) else { return ["people": P.list] }
            save(); return ["removed": SetsAskPeople.full(p), "people": P.list]
        case "restore":
            let back = (body["people"] as? [Any] ?? [body["person"] as Any]).compactMap(SetsAskPeople.person)
            for p in back { _ = P.restore(p) }
            save(); return ["people": P.list]
        case "rename":
            guard let id = body["id"] as? String else { return ["people": P.list] }
            let side: String?? = body.keys.contains("side") ? .some(body["side"] as? String) : .none
            let p = P.rename(id, name: body["name"] == nil ? nil : SetsAskPeople.clean(body["name"]), side: side)
            if p != nil { save() }
            return ["people": P.list]
        case "clear":
            let all = P.list.isEmpty ? [] : (try? JSONDecoder().decode(SetsAskPeople.Kept.self, from: P.kept() ?? Data()))?.people.map(SetsAskPeople.full) ?? []
            P.removeAll(); save(); LuminaLog.app.notice("ask people: all removed")
            return ["removed": all, "people": [] as [Any]]
        case "match":
            let items = (body["items"] as? [[String: Any]] ?? []).compactMap(Self.ingestPreview)
            if body["fill"] as? Bool ?? true {
                let fc = faces
                P.fill(items, faces: { p in await fc.faces(p)?.map(\.box) }, done: {})
            }
            let m = P.match(items, debug: body["debug"] as? Bool == true)
            return ["photos": m.photos, "measured": m.measured, "total": items.count, "running": P.running, "people": P.list]
        case "peek":
            guard let n = body["airdrop"] as? String, peopleArrivals.contains(n), let folder = phoneAirdropFolder else { return NSNull() }
            let url = folder.appendingPathComponent(n)
            return await Task.detached(priority: .utility) { () -> Any in
                guard let img = SetsAskPeople.image(url: url), let j = SetsAskPeople.jpeg(img, pixels: 240) else { return NSNull() }
                return "data:image/jpeg;base64," + j.base64EncodedString()
            }.value
        default:
            return ["people": P.list, "airdrop": phoneAirdropFolder != nil]
        }
    }
    #endif

    // MARK: Skim's live AirDrop (SkimAirdrop)

    /// The bridge, held weakly by the watch's callbacks (they run on the watch's queue).
    private final class SkimAirdropOwner: @unchecked Sendable {
        weak var bridge: SetsBridge?
        init(_ b: SetsBridge) { bridge = b }
    }

    private var skimAirdropStore: SkimAirdropStore { SkimAirdropStore(file: supportDir.appendingPathComponent("skim", isDirectory: true).appendingPathComponent("airdrop.json")) }
    private var skimAirdropWatch: SkimAirdropWatch?
    /// The watched folder, its security scope open while it is watched.
    private var skimAirdropScoped: URL?

    /// What the page is told: whether the folder is watched now, and the folder kept (watched or not; null when none).
    func skimAirdropState() -> [String: Any] {
        ["on": skimAirdropWatch != nil, "folder": skimAirdropWatch?.folder.path ?? skimAirdropStore.read()?.path ?? NSNull()]
    }

    /// At launch (Skim only): the watch comes back when the switch was left on.
    func skimAirdropResume() {
        guard skimAirdropWatch == nil, let saved = skimAirdropStore.read(), saved.on else { return }
        guard let url = skimAirdropResolve(saved), skimAirdropStart(url) else {
            LuminaLog.app.error("skim airdrop: the watched folder can't be read; the switch is off")
            var off = saved; off.on = false; skimAirdropStore.write(off)
            return
        }
    }

    private func skimAirdropOn() async {
        if let saved = skimAirdropStore.read(), let url = skimAirdropResolve(saved), skimAirdropStart(url) {
            var on = saved; on.on = true; on.path = url.path; skimAirdropStore.write(on)
            return
        }
        // No folder chosen: AirDrop's own landing site, no panel (an empty bookmark stands for it).
        let downloads = airdropLanding
        if skimAirdropStore.read().map({ $0.bookmark.isEmpty }) ?? true, skimAirdropStart(downloads) {
            skimAirdropStore.write(.init(bookmark: Data(), path: downloads.path, on: true))
            return
        }
        // The folder chosen can't be found any more: the panel, at the real Downloads folder.
        guard let picked = await chooser.chooseDestination(label: "skim-airdrop", suggested: downloads, refusal: nil),
              let bm = try? picked.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) else { return }
        // The panel's URL is open for this run already; the bookmark is what brings it back after a relaunch.
        guard skimAirdropStart(picked) else { LuminaLog.app.error("skim airdrop: the folder picked can't be read"); return }
        skimAirdropStore.write(.init(bookmark: bm, path: picked.path, on: true))
    }

    /// Stops watching; `keep` keeps the bookmark (and writes the switch off).
    private func skimAirdropOff(keep: Bool) {
        skimAirdropWatch?.stop(); skimAirdropWatch = nil
        skimAirdropScoped?.stopAccessingSecurityScopedResource(); skimAirdropScoped = nil
        if keep, var saved = skimAirdropStore.read(), saved.on { saved.on = false; skimAirdropStore.write(saved) }
    }

    private func skimAirdropResolve(_ saved: SkimAirdropStore.Saved) -> URL? {
        if saved.bookmark.isEmpty { return airdropLanding }      // AirDrop's own landing site, no scope to open
        var stale = false
        guard let url = try? URL(resolvingBookmarkData: saved.bookmark, options: [.withSecurityScope], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
        if url.startAccessingSecurityScopedResource() { skimAirdropScoped = url }
        if stale, let bm = try? url.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) {
            skimAirdropStore.write(.init(bookmark: bm, path: url.path, on: saved.on))
        }
        return url
    }

    private func skimAirdropStart(_ folder: URL) -> Bool {
        let me = SkimAirdropOwner(self)
        let watch = SkimAirdropWatch(folder: folder, onBatch: { urls in
            Task { @MainActor in
                guard let self = me.bridge, self.skimAirdropWatch?.folder == folder else { return }
                LuminaLog.app.notice("skim airdrop: \(urls.count, privacy: .public) clips arrived")
                self.onAirdrop?(urls)
            }
        }, onGone: {
            Task { @MainActor in
                guard let self = me.bridge, self.skimAirdropWatch?.folder == folder else { return }
                LuminaLog.app.error("skim airdrop: the watched folder went away; the switch is off")
                self.skimAirdropOff(keep: true)
                self.onAirdropState?(self.skimAirdropState())
            }
        })
        guard watch.start() else {
            skimAirdropScoped?.stopAccessingSecurityScopedResource(); skimAirdropScoped = nil
            return false
        }
        skimAirdropWatch = watch
        return true
    }

    // MARK: AirDrop into Photos (PhoneAirdrop, the Phone photos page)

    /// Photos' own switch and folder (`pick/airdrop.json`). With none yet, the folder Skim's live AirDrop was given
    /// in this container (`skim/airdrop.json`, a Debug build with both pages) is used, so the panel is not shown twice.
    private var phoneAirdropStore: SkimAirdropStore { SkimAirdropStore(file: supportDir.appendingPathComponent("pick", isDirectory: true).appendingPathComponent("airdrop.json")) }
    private let phoneAirdropWatch = SetsDownloadsWatcher()
    /// The watched folder, held through `access` while it is watched.
    private var phoneAirdropFolder: URL?
    private var phoneAirdropHold: Int?
    /// What waits is kept in `pick/airdrop-waiting.json` (names and sizes), so a relaunch offers it again.
    private var phoneAirdrop = PhoneAirdrop() { didSet { if phoneAirdrop.waiting != oldValue.waiting { phoneAirdropKeep() } } }
    private var phoneAirdropWaitingFile: URL { supportDir.appendingPathComponent("pick", isDirectory: true).appendingPathComponent("airdrop-waiting.json") }

    private func phoneAirdropKeep() {
        guard phoneAirdropFolder != nil else { return }
        try? FileManager.default.createDirectory(at: phoneAirdropWaitingFile.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? JSONEncoder().encode(phoneAirdrop.waiting).write(to: phoneAirdropWaitingFile, options: .atomic)
    }

    /// What the page is told: whether the folder is watched now, its name, the RAWs that arrived and wait, and, when
    /// turning it on did not work, why (the page shows the line).
    private func phoneAirdropState(why: String? = nil) -> [String: Any] {
        let folder = phoneAirdropFolder
        let waiting = folder.map { f in phoneAirdrop.waitingList { FileManager.default.fileExists(atPath: f.appendingPathComponent($0).path) } } ?? []
        let chosen = !(phoneAirdropStore.read()?.bookmark.isEmpty ?? true)
        return ["on": folder != nil, "folder": folder?.lastPathComponent ?? NSNull(), "chosen": chosen, "waiting": waiting, "why": why ?? NSNull()]
    }

    /// Starts the watch: through the folder chosen (its kept bookmark), else on AirDrop's landing site with no panel,
    /// else (only after the user's click, `ask`) the folder panel at the real Downloads folder. Answers nil when it is on or the panel was cancelled, else the line for the page.
    private func phoneAirdropOn(ask: Bool) async -> String? {
        let saved = phoneAirdropStore.read() ?? skimAirdropStore.read()
        // The kept bookmark, resolved without a dialog or a mount (`SetsAccess.peek`), its access started by `access`.
        if let saved, !saved.bookmark.isEmpty, let url = access.peek(saved.bookmark) {
            let hold = access.hold(url, scoped: true)
            if phoneAirdropStart(url) {
                phoneAirdropHold = hold
                phoneAirdropStore.write(.init(bookmark: access.makeBookmark(url) ?? saved.bookmark, path: url.path, on: true))
                return nil
            }
            access.release(hold)
        }
        // No folder chosen (an empty bookmark stands for this): AirDrop's own landing site, the real ~/Downloads, read
        // through com.apple.security.files.downloads.read-only. No panel, no bookmark.
        if saved.map({ $0.bookmark.isEmpty }) ?? true, phoneAirdropStart(airdropLanding) {
            phoneAirdropStore.write(.init(bookmark: Data(), path: airdropLanding.path, on: true))
            return nil
        }
        guard ask else {
            // Left on, and the folder can't be read any more: the switch goes off rather than ask without a click,
            // and the page says so.
            if var off = phoneAirdropStore.read(), off.on { off.on = false; phoneAirdropStore.write(off) }
            LuminaLog.app.error("phone airdrop: the watched folder can't be read; the switch is off")
            return Self.phoneAirdropLost
        }
        let downloads = SkimDrive.realHome().appendingPathComponent("Downloads", isDirectory: true)
        guard let picked = await chooser.chooseDestination(label: "phone-airdrop", suggested: downloads, refusal: nil) else { return nil }
        guard let bookmark = access.makeBookmark(picked) else { return "Lumina can’t keep access to that folder." }
        // The panel's URL is open for this run already; the bookmark is what brings it back after a relaunch.
        let hold = access.hold(picked, scoped: false)
        guard phoneAirdropStart(picked) else { access.release(hold); return "Lumina can’t read that folder." }
        phoneAirdropHold = hold
        phoneAirdropStore.write(.init(bookmark: bookmark, path: picked.path, on: true))
        return nil
    }

    /// AirDrop's landing site: the real ~/Downloads (not the container's), readable under the sandbox through
    /// com.apple.security.files.downloads.read-only. Only read: nothing in it is moved, renamed or written.
    static var airdropDownloads: URL { SkimDrive.realHome().appendingPathComponent("Downloads", isDirectory: true) }
    /// The landing site this bridge watches: `airdropDownloads`; the tests swap in a folder of their own, so they
    /// never watch the real Downloads.
    var airdropLanding: URL = SetsBridge.airdropDownloads

    /// "change…" on the Phone photos page: the folder panel (after the user's click), opened at the folder watched
    /// now; the folder picked is kept as a security-scoped bookmark and watched from then on. Cancel changes nothing.
    private func phoneAirdropChange() async -> String? {
        let now = phoneAirdropFolder ?? airdropLanding
        guard let picked = await chooser.chooseDestination(label: "phone-airdrop", suggested: now, refusal: nil) else { return nil }
        guard let bookmark = access.makeBookmark(picked) else { return "Lumina can’t keep access to that folder." }
        let hold = access.hold(picked, scoped: false)
        guard (try? FileManager.default.contentsOfDirectory(atPath: picked.path)) != nil else { access.release(hold); return "Lumina can’t read that folder." }
        phoneAirdropOff()
        guard phoneAirdropStart(picked) else { access.release(hold); return "Lumina can’t read that folder." }
        phoneAirdropHold = hold
        phoneAirdropStore.write(.init(bookmark: bookmark, path: picked.path, on: true))
        return nil
    }

    private func phoneAirdropStart(_ folder: URL) -> Bool {
        guard (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) != nil else { return false }
        phoneAirdropFolder = folder
        // What is in the folder now is the watcher's baseline, never an arrival; what waited at the last quit and
        // is still there as it was waits again.
        let saved = (try? Data(contentsOf: phoneAirdropWaitingFile)).flatMap { try? JSONDecoder().decode([String: Int64].self, from: $0) } ?? [:]
        phoneAirdrop = PhoneAirdrop(restoring: saved) { name in
            ((try? folder.appendingPathComponent(name).resourceValues(forKeys: [.fileSizeKey]))?.fileSize).map(Int64.init)
        }
        let me = SkimAirdropOwner(self)
        if SetsPage.switchable { shelf.air.start(folder) }          // the Import page sorts what AirDrop brings into its folders
        phoneAirdropWatch.start(folder: folder, onBatch: Self.phoneAirdropBatch(me, folder), onGone: Self.phoneAirdropGone(me, folder))
        return true
    }

    static let phoneAirdropLost = "Lumina can’t read the folder it was watching any more. Choose Watch Downloads again."

    private nonisolated static func phoneAirdropGone(_ me: SkimAirdropOwner, _ folder: URL) -> () -> Void {
        { Task { @MainActor in me.bridge?.phoneAirdropWentAway(folder) } }
    }

    /// The watched folder can no longer be listed (moved, deleted, its drive out, access taken away): the switch
    /// goes off and the page is told why.
    private func phoneAirdropWentAway(_ folder: URL) {
        guard phoneAirdropFolder == folder else { return }
        LuminaLog.app.error("phone airdrop: the watched folder went away; the switch is off")
        phoneAirdropOff()
        push("__lumina.phoneAirdropState && __lumina.phoneAirdropState(\(Self.json(phoneAirdropState(why: Self.phoneAirdropLost))))")
    }

    /// The watcher's callback (it runs on the watcher's queue, so it is made outside the main actor).
    private nonisolated static func phoneAirdropBatch(_ me: SkimAirdropOwner, _ folder: URL) -> (SetsDownloadsWatcher.Batch) -> Void {
        { batch in Task { @MainActor in me.bridge?.phoneAirdropArrived(batch, in: folder) } }
    }

    /// RAWs settled in the watched folder: noted (only these can be opened) and named to the page.
    private func phoneAirdropArrived(_ batch: SetsDownloadsWatcher.Batch, in folder: URL) {
        guard phoneAirdropFolder == folder else { return }
        phoneAirdrop.arrived(batch.raws)
        #if DEBUG
        peopleArrivals.formUnion(batch.lossyNames.filter { !$0.hasPrefix(".") && !$0.contains("/") })
        #endif
        LuminaLog.app.notice("phone airdrop: \(batch.raws.count, privacy: .public) RAW, \(batch.lossy, privacy: .public) HEIC or JPEG arrived")
        let told: [String: Any] = ["raws": batch.raws.map { ["name": $0.name, "size": $0.size] as [String: Any] }, "lossy": batch.lossyNames]
        push("__lumina.phoneAirdrop && __lumina.phoneAirdrop(\(Self.json(told)))")
    }

    /// Stops watching. The bookmark stays, with the switch off. A shoot opened from the folder keeps its own access.
    private func phoneAirdropOff() {
        phoneAirdropWatch.stop()
        if SetsPage.switchable { shelf.air.stop(forget: true) }
        if let hold = phoneAirdropHold { access.release(hold) }
        phoneAirdropHold = nil
        phoneAirdropFolder = nil
        phoneAirdrop = PhoneAirdrop()
        try? FileManager.default.removeItem(at: phoneAirdropWaitingFile)
        if var saved = phoneAirdropStore.read(), saved.on { saved.on = false; phoneAirdropStore.write(saved) }
    }

    /// A data URL of the embedded preview of one RAW that arrived (never a RAW decode: no preview, no picture).
    private func phoneAirdropThumb(_ name: String) async -> String? {
        guard let folder = phoneAirdropFolder, PhoneAirdrop.isName(name), phoneAirdrop.waiting[name] != nil else { return nil }
        let url = folder.appendingPathComponent(name)
        return await Task.detached(priority: .utility) { () -> String? in
            let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageIfAbsent: false, kCGImageSourceCreateThumbnailFromImageAlways: false,
                                         kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 360]
            guard let src = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
                  let image = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary),
                  let jpeg = NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.8]) else { return nil }
            return "data:image/jpeg;base64," + jpeg.base64EncodedString()
        }.value
    }

    /// Opens arrivals in Pick where they are: the watched folder becomes the open shoot's folder for these files
    /// only (a shoot id of its own, no recent, as Lumina Ingest's part of a folder). When the open shoot is already
    /// one of arrivals, the new ones join it and its decisions come along. Answers the listing, or `why`.
    /// `add` (Open's sources add up): with another shoot open, the arrivals join it as an added source does
    /// (`addSource`): the watched folder answers under "<shoot>/+<folder>/" and only the files named are listed.
    private func phoneAirdropOpen(_ names: [String], add: Bool = false) async -> Any {
        guard let folder = phoneAirdropFolder else { return ["why": "Lumina isn’t watching for AirDrop any more."] }
        let there = { (n: String) in FileManager.default.fileExists(atPath: folder.appendingPathComponent(n).path) }
        var only = phoneAirdrop.take(names, exists: there)
        guard !only.isEmpty else { return ["why": "Those photos aren’t in \(folder.lastPathComponent) any more."] }
        if add, let shoot = lastOpened, shoot != folder, ingest.root(named: shoot.lastPathComponent) != nil {
            let root = shoot.lastPathComponent, sidecarBytes = SetsIngest.Limits().sidecarBytes
            let listing = await Task.detached(priority: .userInitiated) { PhoneAirdrop.listing(folder: folder, only: only, sidecarBytes: sidecarBytes) }.value
            let name = ingest.mount(folder, under: root)
            var d = Self.listing(listing, under: root, as: name).dictionary
            d["add"] = true
            d["source"] = "AirDrop"
            d["mount"] = name
            d["workers"] = ingest.workers
            onEvent?("phone airdrop: \(listing.files.count) RAW added under \(name)")
            return d
        }
        var from: String?
        if lastOpened == folder, let open = openOnly, let key = lastOpenedKey {
            only.formUnion(open.filter(there))
            from = key.id
        }
        pendingSource = folder; pendingShoot = nil; pendingOnly = only
        guard await openPanel(allowsDirectories: true) != nil else { return ["why": "Lumina can’t open \(folder.lastPathComponent)."] }
        if let from, let to = lastOpenedKey?.id, to != from, shoots.session(to) == nil, let session = shoots.session(from) {
            try? shoots.saveSession(to, session)
        }
        let sidecarBytes = SetsIngest.Limits().sidecarBytes
        let listing = await Task.detached(priority: .userInitiated) { PhoneAirdrop.listing(folder: folder, only: only, sidecarBytes: sidecarBytes) }.value
        onEvent?("phone airdrop: \(listing.files.count) RAW opened from \(folder.path)")
        var d = listing.dictionary
        d["workers"] = ingest.workers
        return d
    }

    #if DEBUG
    // MARK: Tether iPhone (PhoneTether, PhoneTetherDevice; Debug builds only)

    /// The switch, kept across launches in `pick/tether.json`.
    private struct PhoneTetherStore {
        let file: URL
        private var all: [String: Any] { (try? Data(contentsOf: file)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:] }
        var on: Bool { all["on"] as? Bool == true }
        /// The folder chosen for the shots that come while no shoot is open (a security-scoped bookmark).
        var into: Data? { (all["into"] as? String).flatMap { Data(base64Encoded: $0) } }
        func set(_ on: Bool) { put("on", on) }
        func setInto(_ bookmark: Data) { put("into", bookmark.base64EncodedString()) }
        private func put(_ key: String, _ value: Any) {
            var a = all; a[key] = value
            try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? JSONSerialization.data(withJSONObject: a).write(to: file, options: .atomic)
        }
    }
    private var phoneTetherStore: PhoneTetherStore { PhoneTetherStore(file: supportDir.appendingPathComponent("pick", isDirectory: true).appendingPathComponent("tether.json")) }
    /// Downloads land here first (the app's own container), are checked whole, then copied verified into the shoot.
    private var phoneTetherStaging: URL { supportDir.appendingPathComponent("pick", isDirectory: true).appendingPathComponent("tether-staging", isDirectory: true) }
    private let phoneTetherDevice = PhoneTetherDevice()
    private var phoneTether = PhoneTether()
    private var phoneTetherBusy = false
    private var phoneTetherWhy: String?
    private var phoneTetherResolved: (bookmark: Data, url: URL)?

    /// Where shots go while no shoot is open: the folder chosen for them, else Handoff's Save to; nil until one is chosen.
    private func phoneTetherInto() -> URL? {
        guard let bm = phoneTetherStore.into else { return pickSaveToFolder() }
        if let r = phoneTetherResolved, r.bookmark == bm { return FileManager.default.fileExists(atPath: r.url.path) ? r.url : nil }
        var stale = false
        guard let u = try? URL(resolvingBookmarkData: bm, options: [.withSecurityScope], relativeTo: nil, bookmarkDataIsStale: &stale), FileManager.default.fileExists(atPath: u.path) else { return nil }
        if skimOpenPlaces[u.path] == nil, u.startAccessingSecurityScopedResource() { skimOpenPlaces[u.path] = u }
        phoneTetherResolved = (bm, u)
        return u
    }

    /// The folder panel for them; a card is refused in the panel's own words and the panel asks again.
    private func phoneTetherChoose() async {
        var refusal: String?
        while let p = await chooser.chooseDestination(label: "phone-tether", suggested: phoneTetherInto(), refusal: refusal) {
            if SetsFileOps.isCard(p) { refusal = Self.skimCardRefusal; continue }
            if let bm = try? p.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) { phoneTetherStore.setInto(bm); phoneTetherResolved = nil }
            break
        }
        phoneTetherShootOpened()
    }

    private func phoneTetherShoot() -> URL? { lastOpened.flatMap { ingest.root(named: $0.lastPathComponent) != nil ? $0 : nil } }

    private func phoneTetherState() -> [String: Any] {
        let d = phoneTetherDevice
        return ["on": d.running, "device": d.deviceName ?? NSNull(), "ready": d.ready, "line": phoneTether.line(device: d.deviceName),
                "arrived": phoneTether.arrived.count, "waiting": phoneTether.queued.count, "failed": phoneTether.failed.count,
                "needs": d.running && phoneTetherShoot() == nil && phoneTetherInto() == nil,
                "lastSec": phoneTether.lastSeconds ?? NSNull(), "medianSec": phoneTether.medianSeconds ?? NSNull(),
                "why": (d.running ? (d.why ?? phoneTetherWhy) : nil) ?? NSNull()]
    }

    private func phoneTetherSay() { push("__lumina.phoneTetherState && __lumina.phoneTetherState(\(Self.json(phoneTetherState())))") }

    /// The phone and Photos to browse (`phoneBrowse`, `macPhotos`). `var`: the tests put fakes behind it.
    lazy var phoneBrowse: PhoneBrowseHost = wire(PhoneBrowseHost(supportDir: supportDir))
    func wire(_ h: PhoneBrowseHost) -> PhoneBrowseHost {
        h.places.destination = { [weak self] shot in
            // always the dated folder: a shoot left open is not where a phone's day belongs
            let into = self?.phoneTetherInto()
            return PhoneTether.destination(shoot: nil, onCard: false, into: into, intoOnCard: into.map(SetsFileOps.isCard) ?? false, shot: shot)
        }
        h.places.choose = { [weak self] in await self?.phoneTetherChoose() }
        h.places.shelve = { [weak self] folder in
            guard let self, let id = self.shelve(folder) else { return nil }
            self.push("window.__lumina && __lumina.shelfChanged && __lumina.shelfChanged()")
            return id
        }
        h.places.folders = { [weak self] in
            guard let self, SetsPage.switchable else { return [] }
            return self.shelf.sources.filter { $0.gone != true && !$0.card }.compactMap { s in self.shelf.url(s.id).map { (s.id, $0) } }
        }
        h.places.tethering = { [weak self] in self?.phoneTetherDevice.running ?? false }
        h.places.say = { [weak self] what, state in
            let f = what == "phone" ? "phoneBrowseState" : "macPhotosState"
            self?.push("__lumina.\(f) && __lumina.\(f)(\(Self.json(state)))")
        }
        return h
    }

    private func phoneTetherOn() {
        phoneTetherStore.set(true)
        if !phoneTetherDevice.running { phoneBrowse.stop() }     // one of them holds the phone at a time
        guard !phoneTetherDevice.running else { return }
        phoneTether = PhoneTether()
        phoneTetherDevice.onChange = { [weak self] in self?.phoneTetherSay(); self?.phoneTetherPump() }
        phoneTetherDevice.onAdded = { [weak self] items in
            guard let self else { return }
            self.phoneTether.added(items)
            LuminaLog.app.notice("phone tether: \(items.count, privacy: .public) new on the phone")
            self.phoneTetherSay(); self.phoneTetherPump()
        }
        phoneTetherDevice.start()
        phoneBrowse.tetherChanged()
    }

    private func phoneTetherOff() {
        phoneTetherStore.set(false)
        phoneTetherDevice.stop()
        phoneTetherDevice.onChange = nil; phoneTetherDevice.onAdded = nil
        phoneTether = PhoneTether()
        phoneTetherWhy = nil
        phoneBrowse.tetherChanged()
    }

    /// Copies what the phone added, one file at a time, into the open shoot's iPhone/ folder; when the queue is
    /// empty, the copies made are named to the page in one listing (rels inside the shoot's own root).
    private func phoneTetherPump() {
        guard !phoneTetherBusy, phoneTetherDevice.ready, !phoneTether.queued.isEmpty else { return }
        phoneTetherBusy = true
        Task { @MainActor in
            var landed: [(rel: String, size: Int)] = [], landedIn: URL?
            while let it = phoneTether.next() {
                let shoot = phoneTetherShoot(), into = shoot == nil ? phoneTetherInto() : nil
                let to = PhoneTether.destination(shoot: shoot, onCard: shoot.map(SetsFileOps.isCard) ?? false, into: into, intoOnCard: into.map(SetsFileOps.isCard) ?? false, shot: it.shot)
                guard case .folder(let dest) = to else {
                    phoneTether.putBack(it)
                    if case .wait(let why) = to { phoneTetherWhy = why }
                    break
                }
                phoneTetherWhy = nil
                let staging = phoneTetherStaging
                try? FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
                let tmpName = UUID().uuidString + "." + (it.name as NSString).pathExtension
                let got: (URL?, String?) = await withCheckedContinuation { c in
                    phoneTetherDevice.download(it.key, into: staging, as: tmpName) { url, why in c.resume(returning: (url, why)) }
                }
                phoneTetherDevice.forget(it.key)
                guard let staged = got.0 else {
                    LuminaLog.app.error("phone tether: download failed: \(got.1 ?? "?", privacy: .public)")
                    phoneTether.failed(it); continue
                }
                let target = dest.appendingPathComponent(it.name), size = it.size
                let outcome: Result<URL, Error> = await Task.detached(priority: .userInitiated) {
                    defer { try? FileManager.default.removeItem(at: staged) }
                    guard PhoneTether.whole(staged, size: size) else { return .failure(SetsFileOps.Failure("the download of \(target.lastPathComponent) is not whole")) }
                    do {
                        switch try SetsFileOps.copyVerified(staged, to: target) {
                        case .copied(let u), .renamed(let u), .alreadyThere(let u): return .success(u)
                        }
                    } catch { return .failure(error) }
                }.value
                switch outcome {
                case .success(let url):
                    phoneTether.landed(it, at: Date())
                    if let shoot {
                        let rel = shoot.lastPathComponent + "/" + PhoneTether.folderName + "/" + url.lastPathComponent
                        if shoot != landedIn { landed = []; landedIn = shoot }
                        if !landed.contains(where: { $0.rel == rel }) { landed.append((rel, Int(size))) }
                    }
                    phoneTetherShelve(dest.deletingLastPathComponent())
                    LuminaLog.app.notice("phone tether: copied, shutter → shoot \(self.phoneTether.lastSeconds ?? -1, privacy: .public) s")
                case .failure(let e):
                    LuminaLog.app.error("phone tether: copy failed: \(String(describing: e), privacy: .public)")
                    phoneTether.failed(it)
                }
                phoneTetherSay()
            }
            phoneTetherBusy = false
            phoneTetherSay()
            if !landed.isEmpty, let shoot = landedIn, shoot == phoneTetherShoot() {
                var l = SetsIngest.Listing(name: shoot.lastPathComponent)
                l.files = landed
                var d = l.dictionary
                d["add"] = true
                d["source"] = "iPhone"
                d["workers"] = ingest.workers
                onEvent?("phone tether: \(landed.count) copied into \(shoot.lastPathComponent)/\(PhoneTether.folderName)")
                push("__lumina.phoneTetherArrived && __lumina.phoneTetherArrived(\(Self.json(d)))")
            }
            if !phoneTether.queued.isEmpty, phoneTetherWhy == nil { phoneTetherPump() }
        }
    }

    /// The folder the phone's shots went into is one of Import's, and its square says what came.
    private func phoneTetherShelve(_ folder: URL) {
        guard let id = shelve(folder) else { return }
        shelf.tether = id
        push("window.__lumina && __lumina.shelfChanged && __lumina.shelfChanged()")
    }

    /// A shoot was opened: what waited on the phone for one comes over now.
    func phoneTetherShootOpened() { if phoneTetherDevice.running { phoneTetherWhy = nil; phoneTetherPump() } }
    #endif

    /// The workshop's kept folders (`skim/places.json`, SkimPlaces).
    private var skimPlaces: SkimPlaces { SkimPlaces(file: supportDir.appendingPathComponent("skim", isDirectory: true).appendingPathComponent("places.json")) }

    /// The kept folders, resolved and opened for this run (their access stays open until taken off the list).
    private func skimPlaceRoots() -> [URL] {
        var out: [URL] = []
        for p in skimPlaces.all() {
            if let u = skimOpenPlaces[p.path] { out.append(u); continue }
            var stale = false
            guard let u = try? URL(resolvingBookmarkData: p.bookmark, options: [.withSecurityScope], relativeTo: nil, bookmarkDataIsStale: &stale) else { continue }
            if u.startAccessingSecurityScopedResource() { skimOpenPlaces[p.path] = u }
            out.append(u)
        }
        return out
    }

    /// Skim's frames for one clip inside the opened folder (`lumina.video.frames`): its length and upright size and a
    /// JPEG per fraction asked for (`at`, 0…1, at most 16), `edge` px on the long side (256…1920), decoded by
    /// `VideoFrames.strip` off the main thread. `why` instead when the clip is missing, has no video or can't be decoded.
    private func skimFrames(_ body: [String: Any]) async -> Any {
        guard let root = lastOpened, let rel = body["path"] as? String, rel.utf8.count <= 4096, let url = SkimTrash.resolve(root: root, rel: rel) else { return ["why": "missing"] }
        let at = (body["at"] as? [Any] ?? []).prefix(16).compactMap { ($0 as? NSNumber)?.doubleValue }.map { min(1, max(0, $0)) }
        let edge = min(1920, max(256, (body["edge"] as? NSNumber)?.intValue ?? 960))
        let q = min(0.95, max(0.5, (body["q"] as? NSNumber)?.doubleValue ?? 0.85))
        return await Task.detached(priority: .userInitiated) { () -> [String: Any] in
            do {
                let s = try await VideoFrames.strip(url, fractions: Array(at), edge: edge)
                let frames: [Any] = s.frames.map { f in
                    guard let f, let j = VideoFrames.jpeg(f.image, quality: q) else { return NSNull() }
                    return ["url": "data:image/jpeg;base64," + j.base64EncodedString(), "at": f.at, "ms": Int(f.ms)]
                }
                return ["dur": s.dur, "w": s.w, "h": s.h, "frames": frames, "ms": Int(s.ms)]
            } catch let e as VideoFrames.StripError { return ["why": e.description] }
            catch { return ["why": "unsupported"] }
        }.value
    }

    /// Every folder Skim may look inside from the workshop: the kept ones, the Save to folder, the shoot's folder.
    #if DEBUG
    // MARK: The video engine (Debug)

    private var videoHost: NSView?
    private var videoCanvas: VideoCanvasController?
    private var videoProxies: VideoProxyJobs?

    /// Where the video canvas goes: the window's host view, above the web view (SetsRootView, Skim's page).
    func attachVideoHost(_ host: NSView?) { videoHost = host }

    private func videoClip(_ rel: Any?) -> URL? {
        guard let root = lastOpened, let rel = rel as? String, rel.utf8.count <= 4096 else { return nil }
        return SkimTrash.resolve(root: root, rel: rel)
    }

    private func videoOp(_ op: String, _ body: [String: Any]) async -> Any {
        let dir = supportDir.appendingPathComponent("skim", isDirectory: true)
        switch op {
        case "skimCutGet":
            guard let key = body["key"] as? String else { return NSNull() }
            return CutStore(dir: dir).get(key, prev: body["prev"] as? Bool ?? false) ?? NSNull()
        case "skimCutPut":
            guard let key = body["key"] as? String, let text = body["cut"] as? String else { return ["ok": false, "why": "key and cut"] }
            switch CutStore(dir: dir).put(key, text) {
            case .success: return ["ok": true]
            case let .failure(f): return ["ok": false, "why": f.description]
            }
        case "skimIngest":
            guard let root = lastOpened else { return NSNull() }
            if (body["tier"] as? NSNumber)?.intValue ?? 0 == 0 {
                let t0 = Date()
                let es = await Task.detached(priority: .userInitiated) { VideoIngest.t0(root) }.value
                let list = (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(es))) ?? []
                return ["entries": list, "ms": Int(Date().timeIntervalSince(t0) * 1000)]
            }
            // Tier 1: first frames for the clips named (visible first), at `edge` px, as JPEG data URLs.
            let rels = (body["paths"] as? [String] ?? []).prefix(256)
            let urls = rels.compactMap { r in videoClip(r).map { (r, $0) } }
            let edge = min(1024, max(64, (body["edge"] as? NSNumber)?.intValue ?? VideoFrames.edge))
            let fs = await VideoFrames.firsts(urls.map(\.1), edge: edge)
            var out: [String: Any] = [:]
            for (i, f) in fs.enumerated() { if let f, let j = VideoFrames.jpeg(f.image) { out[urls[i].0] = "data:image/jpeg;base64," + j.base64EncodedString() } }
            return out
        case "skimProxies":
            let jobs = videoProxies ?? VideoProxyJobs()
            videoProxies = jobs
            if body["stop"] as? Bool == true { jobs.stop() }
            if let rels = body["paths"] as? [String] { jobs.add(rels.prefix(4096).compactMap { r in videoClip(r).map { (r, $0) } }) }
            return (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(jobs.states))) ?? [:]
        case "skimEngine":
            guard let c = videoCanvas ?? { let v = VideoCanvasController(host: videoHost); videoCanvas = v; return v }() else { return NSNull() }
            let t = (body["t"] as? NSNumber)?.doubleValue ?? 0
            switch body["do"] as? String ?? "" {
            case "load":
                guard let text = body["cut"] as? String, case let .success(cut) = CutStatement.parse(text) else { return ["ok": false, "why": "not a cut statement"] }
                let jobs = videoProxies ?? VideoProxyJobs()
                videoProxies = jobs
                do {
                    try await c.engine.load(cut, resolve: { [weak self] in self?.videoClip($0) }, proxyFor: { [weak self] rel in
                        self?.videoClip(rel).flatMap { jobs.proxy(rel: rel, url: $0) }
                    })
                } catch { return ["ok": false, "why": "\(error)"] }
                c.engine.seek(to: t)
                return ["ok": true, "film": c.engine.duration.seconds, "shots": c.engine.segments.count]
            case "play": c.engine.play(rate: Float((body["rate"] as? NSNumber)?.doubleValue ?? 1))
            case "pause": c.engine.pause()
            case "seek": c.engine.seek(to: t)
            case "scrub": c.engine.scrub(to: t)
            case "stop": c.stop()
            default: break
            }
            return c.snapshot()
        case "skimCanvas":
            let c = videoCanvas ?? VideoCanvasController(host: videoHost)
            videoCanvas = c
            guard let rect = SetsNumber.canvasRect(body) else { c.hide(); return c.snapshot() }
            c.layout(rect: rect, visible: body["visible"] as? Bool ?? false, dpr: CGFloat(SetsNumber.dpr(body["dpr"])),
                     viewportHeight: SetsNumber.viewportHeight(body["vh"]).map { CGFloat($0) })
            return c.snapshot()
        default:
            return NSNull()
        }
    }
    #endif

    private func skimRoots() -> [URL] {
        var roots = skimPlaceRoots()
        if let d = skimExportFolder() {
            if skimOpenPlaces[d.path] == nil, d.startAccessingSecurityScopedResource() { skimOpenPlaces[d.path] = d }
            roots.append(d)
        }
        if let f = lastOpened { roots.append(f) }
        return roots
    }

    private func skimGranted(_ path: String) -> Bool { skimRoots().contains { SkimPlaces.inside(path, root: $0) } }

    /// What the workshop's tree starts from. The bookmarks are resolved here; the folders' names and the drives (their
    /// names, sizes, card and read-only flags) are read off the main thread, so a slow or sleeping drive never holds the
    /// page or the menus.
    private func skimPlacesJSON() async -> [String: Any] {
        let roots = skimRoots(), save = skimExportFolder(), shoot = lastOpened, kept = skimPlaceRoots()
        let r = await Task.detached(priority: .userInitiated) { SkimPlacesRead.read(roots: roots, shoot: shoot, save: save, kept: kept) }.value
        return ["drives": r.drives.map(\.json), "places": r.places.map(\.json), "saveTo": save?.path ?? NSNull(), "home": SkimDrive.realHome().path]
    }

    /// Skim's Save to folder (`skim/export.json`, SkimExport).
    private var skimExports: SkimExport { SkimExport(file: supportDir.appendingPathComponent("skim", isDirectory: true).appendingPathComponent("export.json")) }

    /// The kept Save to folder, resolved; nil when none is kept or it can't be found any more.
    private func skimExportFolder() -> URL? {
        guard let p = skimExports.place() else { return nil }
        // resolved once per bookmark: the tree asks on every listing
        if let c = skimExportResolved, c.bookmark == p.bookmark { return c.url }
        var stale = false
        guard let url = try? URL(resolvingBookmarkData: p.bookmark, options: [.withSecurityScope], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
        if stale, let bm = try? url.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) { skimExports.set(.init(bookmark: bm, path: url.path)); return url }
        skimExportResolved = (p.bookmark, url)
        return url
    }
    private var skimExportResolved: (bookmark: Data, url: URL)?
    /// Export's search: the newest search's number, read by the one running so an older search stops.
    private var skimFindGen = 0
    private let skimFindCancel = SkimFindGeneration()
    /// Handoff's search (`filesDirSearch`): the one the page is paging through, by its cursor; a query without a
    /// cursor starts a new one and stops the older (`pickFindCancel`).
    private var pickSearch: (key: String, search: PickFiles.Search)?
    private var pickFindGen = 0
    private let pickFindCancel = SkimFindGeneration()
    /// A tether's survey (`filesRawSurvey`): the newest stops the one before it.
    private var pickSurveyGen = 0
    private let pickSurveyCancel = SkimFindGeneration()
    /// Handoff's Save to folder, resolved once per bookmark.
    private var pickSaveToResolved: (bookmark: Data, url: URL)?
    /// The files Handoff moved to the Trash in this run, by where they went: the only ones Put Back takes.
    private var pickTrashed: [String: String] = [:]

    /// Final Cut's Custom LUTs folder, once the user gave Lumina access to it (`skim/luts.json`, the same kind of bookmark as Save to).
    private var skimLuts: SkimExport { SkimExport(file: supportDir.appendingPathComponent("skim", isDirectory: true).appendingPathComponent("luts.json")) }
    private func skimLutsFolder() -> URL? {
        guard let p = skimLuts.place() else { return nil }
        var stale = false
        guard let url = try? URL(resolvingBookmarkData: p.bookmark, options: [.withSecurityScope], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
        if stale, let bm = try? url.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) { skimLuts.set(.init(bookmark: bm, path: url.path)) }
        return url
    }
    private func skimLutsPlace() -> [String: Any] {
        let want = SkimExport.finalCutLUTs(home: SkimDrive.realHome()).path
        if let u = skimLutsFolder() { return ["path": u.path, "want": want] }
        return ["path": NSNull(), "want": want]
    }

    /// What Export shows under Save to, and where the open shoot was read from.
    private func skimExportPlace() -> [String: Any] {
        var o: [String: Any] = ["ask": true, "finalCut": Self.finalCut() != nil]
        if let dir = skimExportFolder() { o["ask"] = false; o["path"] = dir.path; o["name"] = FileManager.default.displayName(atPath: dir.path) }
        else if let p = skimExports.place() { o["lost"] = p.path }
        if let f = lastOpened { o["clips"] = f.path }
        return o
    }

    static let skimCardRefusal = "That is a camera card. Lumina never writes to a card; pick a folder on a drive."

    /// Final Cut Pro's app, by its bundle id (the App Store build, the trial); nil when none is installed.
    static func finalCut() -> URL? {
        for id in ["com.apple.FinalCut", "com.apple.FinalCutTrial", "com.apple.FinalCutApp"] {
            if let u = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) { return u }
        }
        return nil
    }

    /// Export's note of the files it saved (SkimLedger), in the container.
    private var skimLedger: SkimLedger { SkimLedger(file: supportDir.appendingPathComponent("skim", isDirectory: true).appendingPathComponent("exports.json")) }

    /// Where a saved file is now: through its bookmark (access started; the caller stops it when `scoped`), else its path when
    /// it is inside a folder Lumina has access to; nil when Lumina may not look.
    private func skimLedgerOpen(_ e: SkimLedger.Entry) -> (url: URL, scoped: Bool)? { Self.skimLedgerOpen(e, roots: skimRoots()) }

    nonisolated static func skimLedgerOpen(_ e: SkimLedger.Entry, roots: [URL]) -> (url: URL, scoped: Bool)? {
        if let bm = e.bookmark {
            var stale = false
            if let u = try? URL(resolvingBookmarkData: bm, options: [.withSecurityScope], relativeTo: nil, bookmarkDataIsStale: &stale) {
                return (u, u.startAccessingSecurityScopedResource())
            }
        }
        return roots.contains(where: { SkimPlaces.inside(e.path, root: $0) }) ? (URL(fileURLWithPath: e.path), false) : nil
    }

    /// Arrange's note of its runs (SkimArrange), in the container.
    private var skimArrangeLog: URL { supportDir.appendingPathComponent("skim", isDirectory: true).appendingPathComponent("arrange.json") }
    private func skimArrangeLogRuns() -> [[String: Any]] { SkimArrange(log: skimArrangeLog).runs().reversed().prefix(20).map(\.json) }

    /// Why a clip may not be moved from or to `path`: a camera card (or a card's `PRIVATE/M4ROOT`) or a read-only drive.
    nonisolated static func skimMoveRefusal(_ path: String) -> String? {
        let u = URL(fileURLWithPath: path), ro = (try? u.resourceValues(forKeys: [.volumeIsReadOnlyKey]))?.volumeIsReadOnly ?? false
        return SkimDrive.refusal(path: path, readOnly: ro, card: SetsFileOps.isCard(u))
    }

    /// Skim's note of the files it moved to the Trash, in the container.
    private var skimTrashLog: URL { supportDir.appendingPathComponent("skim", isDirectory: true).appendingPathComponent("trash.json") }

    /// Skim's saved covers (SkimCovers): every file read and write runs off the main thread.
    private func skimCover(_ op: String, _ body: [String: Any]) async -> Any {
        let covers = SkimCovers(dir: supportDir.appendingPathComponent("skim", isDirectory: true).appendingPathComponent("covers", isDirectory: true))
        let shoot = body["shoot"] as? [String: Any] ?? [:], k = shoot["k"] as? String ?? "", name = shoot["name"] as? String ?? "", n = (shoot["n"] as? NSNumber)?.intValue ?? 0
        let keys = body["keys"] as? [String] ?? [], recs = body["recs"] as? [[String: String]] ?? []
        switch op {
        case "skimCoverGet":
            let got = await Task.detached(priority: .utility) { covers.get(keys) }.value
            // One line per clip the page will read again for want of a saved poster, so a re-ingest (a reload, a relaunch, a
            // hot build) can be counted from the log: `skim read <n> <reason>`. A poster saved for another page version is
            // found here and still read by the page (it checks the version itself).
            // Posters are `<key>`, the other frames of a clip's strip `<key>~<i>`: a missing poster is a clip read again.
            let posters = keys.filter { !$0.contains("~") }, miss = posters.filter { got[$0] == nil }
            let strip = keys.count - posters.count, stripMiss = keys.filter { $0.contains("~") && got[$0] == nil }.count
            for (i, key) in miss.enumerated() { LuminaLog.app.notice("skim read \(i + 1, privacy: .public) no saved poster \(key, privacy: .private)") }
            LuminaLog.app.notice("skim covers \(posters.count - miss.count, privacy: .public) saved of \(posters.count, privacy: .public) · \(miss.count, privacy: .public) to read · strip frames \(strip - stripMiss, privacy: .public) of \(strip, privacy: .public)")
            return got
        case "skimCoverPut": return await Task.detached(priority: .utility) { covers.put(k: k, name: name, n: n, recs: recs).rawValue }.value
        case "skimCoverTouch": return await Task.detached(priority: .utility) { covers.touch(k: k, name: name, n: n) }.value
        case "skimCoverDrop": return await Task.detached(priority: .utility) { covers.drop(keys) }.value
        default:
            let st = await Task.detached(priority: .utility) { covers.stat() }.value
            return ["bytes": st.bytes, "shoots": st.shoots.map { ["k": $0.k, "name": $0.name, "at": $0.at, "bytes": $0.bytes, "n": $0.n] as [String: Any] }] as [String: Any]
        }
    }

    /// Opens a recent shoot again through its security-scoped bookmark (`SetsAccess.reopen`: access
    /// started and held while it is the open shoot, a stale bookmark renewed). A folder renamed or
    /// moved on its volume is followed and stays the same shoot. False when the bookmark cannot be
    /// resolved or the folder is not there (card out, folder gone, a refusal): no fallback to the
    /// stored path, which is for display only.
    func reopen(id: String) -> Bool {
        guard let shoot = shoots.index().first(where: { $0.id == id }), let url = access.reopen(shoot, store: shoots) else { return false }
        open(url, shoot: shoot.id)
        return true
    }

    /// A recent shoot in the page's own SHOOTS shape: d, n, dec, kp, last, where (+ id, which the
    /// plumbing's libOpen reopens natively).
    private func recent(_ s: SetsShootStore.Shoot) -> [String: Any] {
        let day = s.firstCapture.split(separator: " ").first.map { $0.replacingOccurrences(of: ":", with: "-") } ?? ""
        return ["id": s.id, "d": day.isEmpty ? s.title : day, "n": s.photos, "dec": s.seen ?? 0, "kp": s.keepers ?? 0, "last": s.last ?? "", "where": s.path]
    }

    /// Show in Finder, only for what the user already pointed the app at (threat model T8, Q4
    /// finding F8): an opened folder's name, a page path inside one ("<folder>/sub/DSC.ARW", no
    /// links, as every native read), or an absolute path that is, links resolved, an opened folder,
    /// the folder of the last export, or something inside one of them (what Save and the export
    /// hand back to the page as `path` / `folder`). Anything else is nil and the op answers false:
    /// no other path, no fallback to the open folder.
    private func revealURL(_ path: String) -> URL? {
        let fm = FileManager.default
        guard !path.isEmpty else { return nil }
        guard path.hasPrefix("/") else {
            let url = path.contains("/") ? resolve(path) : ingest.root(named: path)
            return url.flatMap { fm.fileExists(atPath: $0.path) ? $0 : nil }
        }
        let url = URL(fileURLWithPath: path).standardizedFileURL
        guard fm.fileExists(atPath: url.path) else { return nil }
        let real = url.resolvingSymlinksInPath().path
        let folders = ingest.rootURLs + [lastOpened, lastExport].compactMap { $0 }
        let inside = folders.contains { folder in
            let f = folder.standardizedFileURL.resolvingSymlinksInPath().path
            return real == f || real.hasPrefix(f.hasSuffix("/") ? f : f + "/")
        }
        return inside ? url : nil
    }

    /// The volume's name for the access banner: "SONY-A7M4", or the folder's name on the startup disk.
    static func volumeName(_ url: URL) -> String {
        let v = try? url.resourceValues(forKeys: [.volumeNameKey, .volumeIsRootFileSystemKey])
        if v?.volumeIsRootFileSystem == true { return url.lastPathComponent }
        return v?.volumeName ?? url.lastPathComponent
    }

    // MARK: Settings (MENUS.md): stored per user

    static let prefsKey = "lumina-prefs"

    static var prefs: [String: Any]? {
        guard let text = UserDefaults.standard.string(forKey: prefsKey), let data = text.data(using: .utf8) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// False, and nothing stored, when the settings hold a number JSON has no form for (NaN,
    /// ±Infinity: the page can send either). `JSONSerialization` raises on one instead of throwing.
    @discardableResult
    static func savePrefs(_ prefs: [String: Any]) -> Bool {
        guard JSONSerialization.isValidJSONObject(prefs),
              let data = try? JSONSerialization.data(withJSONObject: prefs, options: [.sortedKeys]), let text = String(data: data, encoding: .utf8) else { return false }
        UserDefaults.standard.set(text, forKey: prefsKey)
        return true
    }

    // MARK: Sources added to the open shoot

    /// A second source read into the open shoot (Open's tiles, ruled 2026-11-30). The shoot stays the folder opened
    /// first: its name, its session, its place among the recents. This folder is listed as any opened folder is and
    /// its files answer under "<shoot>/+<name>/…" (`SetsIngest.mount`), held readable until another shoot opens.
    /// For this run only: the shoot reopened later reads its own folder, and decisions made on the added photos stay
    /// in its session for when the source is added again.
    /// A listing cut to `only`. It names files "<folder>/<path>"; `only`, by the path inside the folder.
    static func cut(_ listing: inout SetsIngest.Listing, to only: Set<String>) {
        let stems = IngestHandoff.stems(only), n = listing.name.count + 1
        let twin = { (r: String) in IngestHandoff.isTwin(String(r.dropFirst(n)), of: stems) }
        listing.files = listing.files.filter { only.contains(String($0.rel.dropFirst(n))) }
        listing.xmp = listing.xmp.filter { twin($0.rel) }
        listing.others = listing.others.filter(twin)
        listing.skippedXmp = listing.skippedXmp.filter(twin)
        listing.unreadableXmp = listing.unreadableXmp.filter(twin)
    }

    private func addSource(_ url: URL, to shoot: URL, only: Set<String>? = nil) async -> Any {
        let root = shoot.lastPathComponent
        if url.standardizedFileURL.path == shoot.standardizedFileURL.path { return ["refused": true, "why": "that folder is this shoot already"] as [String: Any] }
        var (denied, listing) = await Task.detached(priority: .userInitiated) { () -> (Bool, SetsIngest.Listing) in
            if SetsIngest.accessDenied(url) { return (true, SetsIngest.Listing(name: url.lastPathComponent)) }
            return (false, SetsIngest.list(url))
        }.value
        if let only { Self.cut(&listing, to: only) }
        if denied { return ["refused": true, "why": "Lumina can't read that folder"] as [String: Any] }
        if listing.stopped != nil { return ["refused": true, "why": "that folder is too big to add whole · add a folder inside it"] as [String: Any] }
        noteClips(url, listing)
        shelve(url)
        mountHolds.append(access.hold(url, scoped: false))
        let name = ingest.mount(url, under: root)
        var d = Self.listing(listing, under: root, as: name).dictionary
        d["add"] = true
        d["source"] = url.lastPathComponent
        d["mount"] = name
        d["workers"] = ingest.workers
        onEvent?("added a source: \(listing.files.count) RAW under \(name)")
        return d
    }

    /// Keeps `url` for Video when its listing names a clip (`sideClips`). Names only: no clip is opened here.
    private func noteClips(_ url: URL, _ listing: SetsIngest.Listing) {
        guard listing.others.contains(where: { SkimPickScan.isClip(($0 as NSString).lastPathComponent) }) else { return }
        clipFolders.append(url)
    }

    /// A source's listing as the open shoot `root` names it: every path under "<root>/<name>/" (`name` from `SetsIngest.mount`).
    private static func listing(_ listing: SetsIngest.Listing, under root: String, as name: String) -> SetsIngest.Listing {
        let cut = listing.name.count + 1
        let under = { (rel: String) in root + "/" + name + "/" + String(rel.dropFirst(cut)) }
        var out = SetsIngest.Listing(name: root)
        out.files = listing.files.map { (rel: under($0.rel), size: $0.size) }
        out.xmp = listing.xmp.map { (rel: under($0.rel), text: $0.text) }
        out.others = listing.others.map(under)
        out.skippedXmp = listing.skippedXmp.map(under)
        out.unreadableXmp = listing.unreadableXmp.map(under)
        out.onCard = listing.onCard
        return out
    }

    // MARK: Save (SAFETY.md 1)

    /// The sidecars Save is about to merge into, as they are on disk now: `{ name, text, base }`
    /// per name inside the shoot folder (`text` null when there is no file; an entry with only its
    /// name when it can't be read). The text the page holds is from the open, and another app
    /// (Lightroom) may have written the file since; `base` goes back with the write.
    private func readSidecars(root name: String, files: [String]) async -> [[String: Any]]? {
        guard let root = ingest.root(named: name) ?? lastOpened.flatMap({ $0.lastPathComponent == name ? $0 : nil }) else {
            onEvent?("readSidecars: \(name) is not an opened folder")
            return nil
        }
        let ingest = self.ingest
        return await Task.detached(priority: .userInitiated) { () -> [[String: Any]] in
            files.map { rel in
                let at = ingest.mounted(root: name, rel: rel)
                guard let s = try? SetsFileOps.readSidecar(rel: at?.rel ?? rel, root: at?.url ?? root) else { return ["name": rel] }
                return ["name": rel, "text": s.text ?? NSNull(), "base": s.base]
            }
        }.value
    }

    /// Save writes one .xmp sidecar per keeper INTO the shoot folder (`root`, an opened folder's
    /// name), next to its RAW. Every file goes through SetsFileOps.writeSidecar; nothing is retried
    /// silently. Refused wholesale when the folder is on a card. A file's `base` (from
    /// `readSidecars`) is what its bytes were merged from: when the sidecar on disk is no longer
    /// that, it is left alone and reported "changed on disk".
    ///
    /// Handoff's Save to (Prompt 27): with `dir`, a folder Lumina may look in, the sidecars go there instead (`rel` inside it,
    /// `.lumina-bak` first, read back; `PickFiles.writeSidecar`); with `ask`, into the folder the panel names (not the
    /// shoot's, not a card; Cancel writes nothing). The bytes are the page's own merge; nothing there is merged again.
    private func writeSidecars(root name: String, files: [[String: Any]], dir: String? = nil, ask: Bool = false) async -> [String: Any]? {
        guard let root = ingest.root(named: name) ?? lastOpened.flatMap({ $0.lastPathComponent == name ? $0 : nil }) else {
            onEvent?("writeSidecars: \(name) is not an opened folder")
            return nil
        }
        var away: URL?
        if let d = dir, !d.isEmpty {
            guard pickGranted(d), SkimArrange.isDir(d) else {
                return ["n": 0, "bak": 0, "folder": "", "path": d, "errors": files.map { ["name": (((($0["name"] as? String) ?? "") as NSString).lastPathComponent as NSString).deletingPathExtension, "reason": "missing"] }]
            }
            away = URL(fileURLWithPath: d, isDirectory: true)
        } else if ask {
            var refusal: String?
            while away == nil {
                guard let p = await chooser.chooseDestination(label: "xmp", suggested: root.deletingLastPathComponent(), refusal: refusal) else { return ["aborted": true] }
                if SetsFileOps.isCard(p) { refusal = Self.skimCardRefusal; continue }
                if let why = SetsFileOps.refusal(destination: p, sources: ingest.rootURLs + [root]) { refusal = why; continue }
                away = p
            }
        }
        onEvent?("writeSidecars \(files.count) → \((away ?? root).path)")
        let items: [(String, Data?, String?)] = files.map { ($0["name"] as? String ?? "", ($0["b64"] as? String).flatMap { Data(base64Encoded: $0) }, $0["base"] as? String) }
        let activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleSystemSleepDisabled], reason: "Lumina save")
        let ingest = self.ingest
        // AirDrop's landing site is read only (files.downloads.read-only) unless the user chose a folder through
        // "change…": a sidecar refused there says so, with the way out ("read-only Downloads": pick a folder with change…).
        let readOnlyDownloads: String? = (phoneAirdropStore.read()?.bookmark.isEmpty ?? true) ? airdropLanding.standardizedFileURL.path : nil
        let (n, bak, errors, wrote) = await Task.detached(priority: .userInitiated) { [away] () -> (Int, Int, [[String: String]], [String]) in
            var n = 0, bak = 0, errors: [[String: String]] = [], wrote: [String] = []
            let inDownloads: (String) -> Bool = { rel in
                guard away == nil, let ro = readOnlyDownloads else { return false }
                let dir = (ingest.mounted(root: name, rel: rel)?.url ?? root).standardizedFileURL.path
                return dir == ro || dir.hasPrefix(ro + "/")
            }
            let onCard = SetsFileOps.isCard(away ?? root)
            for (rel, data, base) in items {
                let stem = ((rel as NSString).lastPathComponent as NSString).deletingPathExtension
                guard let data else { errors.append(["name": stem, "reason": "failed"]); continue }
                if onCard { errors.append(["name": stem, "reason": "on the card"]); continue }
                do {
                    if let away {
                        if try PickFiles.writeSidecar(data, rel: rel, into: away).backedUp { bak += 1 }
                        wrote.append(away.appendingPathComponent(rel).standardizedFileURL.path)
                    } else if let at = ingest.mounted(root: name, rel: rel) {
                        // A photo of an added source: its sidecar goes next to it, in that source; never onto a card.
                        if SetsFileOps.isCard(at.url) { errors.append(["name": stem, "reason": "on the card"]); continue }
                        if try SetsFileOps.writeSidecar(data, rel: at.rel, root: at.url, base: base).backedUp { bak += 1 }
                        wrote.append(at.url.appendingPathComponent(at.rel).standardizedFileURL.path)
                    } else {
                        if try SetsFileOps.writeSidecar(data, rel: rel, root: root, base: base).backedUp { bak += 1 }
                        wrote.append(root.appendingPathComponent(rel).standardizedFileURL.path)
                    }
                    n += 1
                } catch let e as SetsFileOps.SidecarError {
                    errors.append(["name": e.name, "reason": ["read-only", "locked", "failed"].contains(e.reason) && inDownloads(rel) ? "read-only Downloads" : e.reason])
                } catch {
                    errors.append(["name": stem, "reason": inDownloads(rel) ? "read-only Downloads" : SetsFileOps.reason(error)])
                }
            }
            return (n, bak, errors, wrote)
        }.value
        ProcessInfo.processInfo.endActivity(activity)
        pickNoteWritten(wrote)
        let to = away ?? root
        onEvent?("sidecars → \(to.path): \(n) written, \(bak) bak, \(errors.count) failed\(errors.first.map { " — \($0["name"] ?? "") · \($0["reason"] ?? "")" } ?? "")")
        return ["n": n, "bak": bak, "folder": to.lastPathComponent, "path": to.path, "errors": errors]
    }

    /// What an export may write, by the name's extension (threat model T8, S4): bytes the page
    /// hands over are sidecars and nothing else; a look render is an image.
    static let bytesExtensions: Set<String> = ["xmp"]
    static let renderExtensions: Set<String> = ["jpg", "jpeg", "tif", "tiff", "png"]

    /// The page's export into a folder the user picks. v5 sends one kind of item, the Edit step's
    /// renders (plumbing's `writeInto(files, 'jpeg')`); Save goes through `writeSidecars`. Items:
    /// `{name, look: {src, look, px?, model?}}`, the name ending in .jpg / .jpeg / .tif / .tiff /
    /// .png, and `{name, b64}`, the name ending in .xmp. Anything else stops the export before a
    /// folder is asked for: v3's `src` (a RAW copied out) and `jpg` (the CSS look) are gone.
    private func writeInto(label: String, files: [[String: Any]], dir: String? = nil) async -> [String: Any] {
        onEvent?("writeInto \(label): \(files.count) files")
        var items: [SetsExportJob.Item] = []
        let sources: [URL] = ingest.rootURLs
        for f in files {
            // No NUL either: the file system would end the name there, before the extension checked below.
            guard let name = f["name"] as? String, !name.contains(".."), !name.hasPrefix("/"), !name.utf8.contains(0) else { return ["aborted": true, "say": "export stopped · bad file name"] }
            let ext = (name as NSString).pathExtension.lowercased()
            if let b = f["b64"] as? String, let data = Data(base64Encoded: b) {
                guard Self.bytesExtensions.contains(ext) else { return ["aborted": true, "say": "export stopped · bad file name"] }
                items.append(.bytes(name: name, data: data))
            } else if let l = f["look"] as? [String: Any], let rel = l["src"] as? String {
                // The Edit step's render: {name, look: {src, look: "<look string>", px?, model?}} → LookPipeline
                // at full size, with the decoder the shoot pins for that body (RAW 9 when it has it).
                guard Self.renderExtensions.contains(ext) else { return ["aborted": true, "say": "export stopped · bad file name"] }
                guard let src = resolve(rel) else { return ["aborted": true, "say": "export stopped · can't find \(rel)"] }
                let px = SetsNumber.exportEdge(l["px"])
                let decoder = LookRawPolicy.version(for: .export, body: (l["model"] as? String).flatMap { header.bodies[$0] }, pinned: header.decoderVersion)
                let look = l["look"] as? String ?? ""
                // A look with `mask:` tokens renders through the photo's masks: the ones the canvas and
                // the page used (cached), else found now on the embedded preview plumbing names
                // (`preview`). Without either the export renders the look without them, as the preview would.
                var found: [LookMasks.Found] = []
                if let parsed = try? Look.parse(look), !parsed.locals.isEmpty {
                    found = await masks.masks(rel: rel, preview: Self.ingestPreview(l["preview"])) ?? []
                }
                items.append(.look(name: name, source: src, look: look, px: px, decoder: decoder, masks: found))
            } else {
                // Not an item v5 has: nothing is written and no folder is asked for.
                onEvent?("writeInto \(label): an item that is neither a look render nor sidecar bytes, nothing written")
                return ["aborted": true]
            }
        }
        // Pick the destination; refuse the card and the source folder, and ask again. Handoff's Save to names a folder
        // Lumina may look in: that one, without the panel, when it is neither.
        var refusal: String?
        var dest: URL?
        if let d = dir, !d.isEmpty, pickGranted(d), SkimArrange.isDir(d) {
            let u = URL(fileURLWithPath: d, isDirectory: true)
            if SetsFileOps.refusal(destination: u, sources: sources) == nil, !SetsFileOps.isCard(u) { dest = u }
        }
        while dest == nil {
            guard let picked = await chooser.chooseDestination(label: label, suggested: ingest.rootURLs.first?.deletingLastPathComponent(), refusal: refusal) else {
                return ["aborted": true]
            }
            if let why = SetsFileOps.refusal(destination: picked, sources: sources) { refusal = why; onEvent?("refused \(picked.path)"); continue }
            dest = picked
        }
        lastExport = dest       // what Show in Finder may open after this export (`revealURL`)
        let job = SetsExportJob(label: label, destination: dest!, items: items)
        let journal = SetsExportJournal(directory: supportDir.appendingPathComponent("exports", isDirectory: true))
        // Keep the export at full speed when Lumina is in the background (App Nap) and the Mac awake.
        let activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleSystemSleepDisabled], reason: "Lumina export")
        // Look renders run at .utility (RAW 9 §4); copies and sidecars stay .userInitiated.
        let hasLooks = items.contains { if case .look = $0 { return true } else { return false } }
        // Each file the job finishes is told to the page (`luminaNotice('exportProgress', {done, total, label})`),
        // so Save shows a photo when its file exists, not on a timer.
        let labelJS = (try? JSONSerialization.data(withJSONObject: [label])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        let told: @Sendable (Int, Int) -> Void = { [weak self] done, total in
            Task { @MainActor in self?.push("__lumina.exportProgress(\(done), \(total), \(labelJS)[0])") }
        }
        let result = await Task.detached(priority: hasLooks ? .utility : .userInitiated) { [sources] in job.run(journal: journal, sources: sources, progress: told) }.value
        ProcessInfo.processInfo.endActivity(activity)
        onEvent?("export \(label) → \(dest!.path): \(result.n) written, \(result.bak) bak, \(result.failed.count) failed\(result.failed.first.map { " — " + $0 } ?? "")\(result.decoders.isEmpty ? "" : " · " + result.decoderSummary)")
        // RAW 9 → 8 per file (§2): each one is a `fallback` line in the failure report, with the render's time.
        let fell = zip(result.decoders, result.renderMs).filter { $0.0.contains("failed") }
        for (name, (label, ms)) in zip(result.fallbacks, fell) {
            report.fallback(what: "export · \(name)", from: label.contains("raw 9") ? "raw 9" : "raw", to: label.split(separator: " ").prefix(2).joined(separator: " "), reason: label, duration: ms / 1000)
        }
        if let first = result.failed.first {
            return ["aborted": true, "say": result.n > 0 ? "export stopped after \(result.n) · \(first)" : first]
        }
        pickNoteWritten(items.map { dest!.appendingPathComponent($0.name).standardizedFileURL.path }.filter { SkimArrange.isFile($0) })
        var out: [String: Any] = ["n": result.n, "bak": result.bak, "folder": result.folder, "path": dest!.path]
        if !result.decoders.isEmpty {
            // The result block names the decoder used (§2) and, when slowed, says so (§4).
            out["decoder"] = result.decoderSummary + (LookDecoderProbe.slowed ? " · slowed by thermal state" : "")
            out["decoders"] = result.decoders
            out["fallbacks"] = result.fallbacks
            out["renderMs"] = result.renderMs
        }
        return out
    }
}

// MARK: Handoff's file view (`window.lumina.files`, Prompt 27)

/// Pick's Handoff page lists the drives and the folders Lumina may look inside, searches folder names, copies photos into
/// a folder (never moves them), renames folders, keeps Save to, and checks or trashes only the files it saved. The drives
/// and kept folders are Skim's (`skim/places.json`, one list for the app); Save to and the note of what Handoff wrote are
/// Pick's (`pick/`). Every path the page names is checked here: plain, absolute, and inside a folder Lumina may look in.
extension SetsBridge {
    private var pickSaveTo: PickFiles.SaveToStore { .init(file: supportDir.appendingPathComponent("pick", isDirectory: true).appendingPathComponent("saveto.json")) }
    private var pickWritten: PickFiles.Written { .init(file: supportDir.appendingPathComponent("pick", isDirectory: true).appendingPathComponent("written.json")) }
    /// Lightroom (the Creative Cloud app: Mac App Store build, then Adobe's own) before Lightroom Classic.
    static let lightroomIDs = ["com.adobe.mas.lightroomCC", "com.adobe.lightroomCC", "com.adobe.LightroomClassicCC7", "com.adobe.LightroomClassic"]
    static let maxFilesItems = 5000

    /// Save to's folder, resolved once per bookmark and opened for this run; nil for next to each RAW or ask each time.
    func pickSaveToFolder() -> URL? {
        let s = pickSaveTo.get()
        guard !s.ask, let bm = s.bookmark else { return nil }
        if let c = pickSaveToResolved, c.bookmark == bm { return c.url }
        var stale = false
        guard let u = try? URL(resolvingBookmarkData: bm, options: [.withSecurityScope], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
        if skimOpenPlaces[u.path] == nil, u.startAccessingSecurityScopedResource() { skimOpenPlaces[u.path] = u }
        pickSaveToResolved = (bm, u)
        return u
    }

    /// Every folder Handoff may look inside: the kept ones, Save to, the open shoot's folder.
    private func pickRoots() -> [URL] { skimPlaceRoots() + [pickSaveToFolder(), lastOpened].compactMap { $0 } }
    /// Where Lumina left `.lumina-bak` files: the opened folders and Handoff's Save to. Never a kept place it only reads.
    private func cleanupRoots() -> [URL] { ingest.rootURLs + [lastOpened, pickSaveToFolder()].compactMap { $0 } }

    private func pickGranted(_ path: String, roots: [URL]? = nil) -> Bool {
        SkimArrange.plain(path) && (roots ?? pickRoots()).contains { SkimPlaces.inside(path, root: $0) }
    }

    private func pickPlacesJSON() async -> [String: Any] {
        let roots = pickRoots(), save = pickSaveToFolder(), shoot = lastOpened, kept = skimPlaceRoots(), ask = pickSaveTo.get().ask
        let (r, access) = await Task.detached(priority: .userInitiated) { () -> (SkimPlacesRead, [PickFiles.Access]) in
            let r = SkimPlacesRead.read(roots: roots, shoot: shoot, save: save, kept: kept)
            return (r, r.drives.map { PickFiles.access(drive: $0.path, roots: roots) })
        }.value
        let drives = zip(r.drives, access).map { d, a -> [String: Any] in var o = d.json; o["granted"] = a.json; return o }
        return ["drives": drives, "places": r.places.map(\.json), "saveTo": save?.path ?? NSNull(), "ask": ask, "home": SkimDrive.realHome().path]
    }

    private func pickStrings(_ v: Any?) -> [String]? {
        guard let a = v as? [Any], a.count <= Self.maxFilesItems else { return nil }
        let s = a.compactMap { $0 as? String }
        return s.count == a.count ? s : nil
    }

    func filesOp(_ op: String, _ body: [String: Any]) async -> Any {
        switch op {
        case "filesPlaces":
            // The drives mounted (whether Lumina may look inside all of one, some folders on it, or none) and the folders let in.
            return await pickPlacesJSON()
        case "filesDirList":
            // What is directly inside one folder Lumina may look in; for a drive let in only in part, the folders let in on it.
            guard let path = body["path"] as? String, SkimArrange.plain(path) else { return NSNull() }
            let roots = pickRoots(), dir = URL(fileURLWithPath: path, isDirectory: true)
            if pickGranted(path, roots: roots) {
                guard let l = await Task.detached(priority: .userInitiated, operation: { PickFiles.list(dir) }).value else { return NSNull() }
                return l.map(\.json)
            }
            let some = PickFiles.rootsOn(drive: path, roots: roots)
            if some.isEmpty { return NSNull() }
            return PickFiles.listSome(some)
        case "filesPlaceAdd":
            // Give access…: the folder panel, opened at the drive or folder named, after the user's click; kept as a bookmark.
            let at = (body["at"] as? String).flatMap { SkimArrange.plain($0) ? URL(fileURLWithPath: $0, isDirectory: true) : nil }
            let why = body["why"] as? String == "save" ? "pick-save-place" : "pick-place"   // the same panel, worded for where the click came from
            if let picked = await chooser.chooseDestination(label: why, suggested: at, refusal: nil),
               let bm = try? picked.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) {
                skimPlaces.add(.init(bookmark: bm, path: picked.path))
            }
            return await pickPlacesJSON()
        case "filesPlaceRemove":
            // Remove access: a kept folder off the list (nothing on disk changes); Save to there goes back to next to each RAW.
            if let path = body["path"] as? String {
                skimPlaces.remove(path: path)
                if let u = skimOpenPlaces.removeValue(forKey: path) { u.stopAccessingSecurityScopedResource() }
                if pickSaveTo.get().path == path { pickSaveTo.set(.init()); pickSaveToResolved = nil }
            }
            return await pickPlacesJSON()
        case "filesDirMake":
            // New folder: one plain name inside a folder Lumina may look in; never on a card, never over a folder.
            guard let parent = body["parent"] as? String, let name = body["name"] as? String, name.utf8.count <= 1024, pickGranted(parent) else { return ["ok": false, "why": "Lumina may not make a folder there."] }
            let dir = URL(fileURLWithPath: parent, isDirectory: true)
            if SetsFileOps.isCard(dir) { return ["ok": false, "why": "Lumina never writes to a card."] }
            let r = SkimPlaces.make(name, in: dir)
            return r.ok ? ["ok": true, "path": r.path] : ["ok": false, "why": r.why]
        case "filesSaveToChoose":
            // Save to ▸ Choose…: the folder panel; a card is refused in the panel's own words and the panel asks again.
            var refusal: String?
            while true {
                guard let p = await chooser.chooseDestination(label: "pick-saveto", suggested: pickSaveToFolder() ?? lastOpened?.deletingLastPathComponent(), refusal: refusal) else { break }
                if SetsFileOps.isCard(p) { refusal = Self.skimCardRefusal; continue }
                if let shoot = lastOpened, SkimPlaces.inside(p.path, root: shoot), SkimPlaces.inside(shoot.path, root: p) { pickSaveTo.set(.init(ask: false)); break }
                if let bm = try? p.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) { pickSaveTo.set(.init(ask: false, bookmark: bm, path: p.path)) }
                break
            }
            return await pickPlacesJSON()
        case "filesSaveToAsk":
            // Save to ▸ Ask each time: each save opens the folder panel.
            pickSaveTo.set(.init(ask: true)); pickSaveToResolved = nil
            return await pickPlacesJSON()
        case "filesSaveToSet":
            // Save to a folder of the tree; the shoot's own folder means next to each RAW (said explicitly: no choice yet asks).
            guard let path = body["path"] as? String, SkimArrange.plain(path) else { return await pickPlacesJSON() }
            if let shoot = lastOpened, SkimPlaces.inside(path, root: shoot), SkimPlaces.inside(shoot.path, root: URL(fileURLWithPath: path)) {
                pickSaveTo.set(.init(ask: false)); pickSaveToResolved = nil
            } else if pickGranted(path), !SetsFileOps.isCard(URL(fileURLWithPath: path)),
                      let bm = try? URL(fileURLWithPath: path, isDirectory: true).bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil) {
                pickSaveTo.set(.init(ask: false, bookmark: bm, path: path))
            }
            return await pickPlacesJSON()
        case "filesReveal":
            // Show in Finder (⌥⌘R) or Delete in Finder…: Finder, with these selected, only inside folders Lumina may look in.
            // Lumina deletes nothing.
            guard let paths = pickStrings(body["paths"]), !paths.isEmpty else { return ["ok": false, "why": "Nothing to show."] }
            let roots = pickRoots()
            let urls = paths.filter { pickGranted($0, roots: roots) && SkimArrange.exists($0) }.map { URL(fileURLWithPath: $0) }
            guard !urls.isEmpty else { return ["ok": false, "why": "Lumina has no access to that place."] }
            revealAll(urls)
            return ["ok": true, "n": urls.count]
        case "filesSavedCheck":
            // Saved files: each entry as it is on disk now (there, changed since it was saved, or gone). Read only.
            guard let list = body["list"] as? [[String: Any]], list.count <= 2000 else { return [String: String]() }
            let roots = pickRoots(), written = pickWritten.all()
            let items: [(String, Double, [String])] = list.compactMap { e -> (String, Double, [String])? in
                guard let id = e["id"] as? String, id.utf8.count <= 200, let paths = pickStrings(e["paths"]) else { return nil }
                let at = SetsNumber.pageClock(e["at"]) ?? 0
                return (id, at, paths.filter { p in SkimArrange.plain(p) && (written.contains(p) || roots.contains(where: { r in SkimPlaces.inside(p, root: r) })) })
            }
            return await Task.detached(priority: .utility) { () -> [String: String] in
                var out: [String: String] = [:]
                for (id, at, paths) in items { out[id] = PickFiles.check(paths, at: at) }
                return out
            }.value
        case "filesSavedText":
            // The text of a sidecar Handoff saved (at most 1 MB), for the preview. Read only.
            guard let path = body["path"] as? String, SkimArrange.plain(path), path.lowercased().hasSuffix(".xmp"), pickWritten.all().contains(path) else { return NSNull() }
            let text = await Task.detached(priority: .userInitiated) { () -> String? in
                guard SkimArrange.isFile(path), SkimArrange.size(path) <= Int64(SetsFileOps.sidecarMaxBytes), let d = FileManager.default.contents(atPath: path) else { return nil }
                return String(data: d, encoding: .utf8)
            }.value
            guard let text else { return NSNull() }
            return text
        case "filesDirSearch":
            // Folders whose name holds the query, under the folders Lumina may look in, a page at a time (`next` is the
            // cursor, nil when done). Names only; a query without a cursor stops the older one.
            guard let q = body["q"] as? String, q.utf8.count <= 200 else { return ["hits": [Any](), "next": NSNull(), "where": ""] }
            let o = body["opts"] as? [String: Any] ?? [:]
            let limit = SetsNumber.int(o["limit"], in: 1...200, clamp: true) ?? 50
            let after = o["after"] as? String
            let search: PickFiles.Search
            if let after, let cur = pickSearch, cur.key == after { search = cur.search }
            else {
                let roots = pickRoots(), asked = pickStrings(o["roots"]) ?? []
                var from: [URL] = []
                for p in asked where SkimArrange.plain(p) {
                    if pickGranted(p, roots: roots) { from.append(URL(fileURLWithPath: p, isDirectory: true)) }
                    else { from += PickFiles.rootsOn(drive: p, roots: roots) }
                }
                if asked.isEmpty { from = roots }
                pickFindGen += 1
                search = PickFiles.Search(q, roots: from)
                pickSearch = ("s\(pickFindGen)", search)
                pickFindCancel.set(pickFindGen)
            }
            let key = pickSearch?.key ?? "", gen = pickFindGen, box = pickFindCancel
            let r = await Task.detached(priority: .userInitiated) { search.next(limit: limit, budget: 6, cancelled: { box.current != gen }) }.value
            let next: Any = r.done ? NSNull() : key
            return ["hits": r.hits, "next": next, "where": r.at]
        case "filesRawSurvey":
            // A tether's survey (Open): the folders that hold RAWs on a drive or in a folder Lumina may look in, newest
            // first, with a count and the newest date each. Names and dates only; a new survey stops the older one.
            guard let path = body["path"] as? String, pickGranted(path) else { return NSNull() }
            let dir = URL(fileURLWithPath: path, isDirectory: true)
            pickSurveyGen += 1
            let gen = pickSurveyGen, box = pickSurveyCancel
            box.set(gen)
            let r = await Task.detached(priority: .userInitiated) { PickFiles.survey(dir, cancelled: { box.current != gen }) }.value
            return ["folders": r.folders.map(\.json), "more": r.more, "done": r.done, "volume": SetsFileOps.volumeID(dir) ?? ""]
        case "filesCopyInto":
            // Copies (never moves): each photo's RAW with its sidecar into a folder Lumina may look in, each read back and
            // compared; never over a file, never onto a card. What was made is noted, so Undo can send only that to the Trash.
            guard let list = body["items"] as? [[String: Any]], list.count <= Self.maxFilesItems else { return ["done": [Any](), "errs": [Any]()] }
            let roots = pickRoots()
            var jobs: [(String, String)] = [], errs: [[String: String]] = []
            for it in list {
                guard let from = it["from"] as? String, let to = it["to"] as? String else { continue }
                guard pickGranted(from, roots: roots), pickGranted(to, roots: roots) else { errs.append(["from": from, "why": "Lumina has no access to that folder."]); continue }
                jobs.append((from, to))
            }
            let activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleSystemSleepDisabled], reason: "Lumina copies")
            let r = await Task.detached(priority: .userInitiated) { [jobs] () -> ([[String: String]], [[String: String]], [String]) in
                var done: [[String: String]] = [], errs: [[String: String]] = [], made: [String] = []
                for (from, to) in jobs {
                    let c = PickFiles.copy(raw: URL(fileURLWithPath: from), into: URL(fileURLWithPath: to, isDirectory: true))
                    if let at = c.to { done.append(["from": from, "to": at]); made += c.made } else { errs.append(["from": from, "why": c.why]) }
                }
                return (done, errs, made)
            }.value
            ProcessInfo.processInfo.endActivity(activity)
            pickWritten.add(r.2)
            onEvent?("files copyInto \(r.0.count) copied, \(r.1.count + errs.count) not")
            return ["done": r.0, "errs": errs + r.1]
        case "filesDirRename":
            // A folder renamed in place (never a photo, a drive, a folder Lumina was let into, one on a card or one holding the shoot).
            guard let path = body["path"] as? String, let name = body["name"] as? String, name.utf8.count <= 1024, SkimArrange.plain(path) else { return ["ok": false, "why": "That folder can't be renamed."] }
            let r = PickFiles.rename(path, to: name, roots: pickRoots(), shoot: lastOpened)
            return r.ok ? ["ok": true, "path": r.path] : ["ok": false, "why": r.why]
        case "filesTrash":
            // Move to Trash: only files Handoff wrote (its note), each with the sidecar copy made with it. Put Back returns them.
            guard let paths = pickStrings(body["paths"]), !paths.isEmpty else { return ["ok": false, "why": "Nothing to move to the Trash."] }
            let written = pickWritten.all(), roots = pickRoots()
            var all: [String] = []
            for p in paths where written.contains(p) && pickGranted(p, roots: roots) {
                all.append(p)
                let u = URL(fileURLWithPath: p), stem = u.deletingPathExtension().path
                if u.pathExtension.lowercased() != "xmp" { for x in [stem + ".xmp", stem + ".XMP"] where written.contains(x) && !all.contains(x) { all.append(x) } }
            }
            guard !all.isEmpty else { return ["ok": false, "why": "Lumina moves to the Trash only files it saved."] }
            var items: [[String: String]] = []
            for p in all where SkimArrange.exists(p) {
                if let t = try? SkimTrash.systemTrash(URL(fileURLWithPath: p)) { items.append(["path": p, "trashed": t.path]); pickTrashed[t.path] = p }
            }
            return items.isEmpty ? ["ok": false, "why": "Nothing was moved to the Trash."] : ["ok": true, "items": items]
        case "filesPutBack":
            // Put Back: files this run moved to the Trash, to where they were, while their old place is free.
            guard let list = body["items"] as? [[String: Any]], list.count <= Self.maxFilesItems else { return ["ok": false, "why": "Nothing to put back."] }
            var n = 0, why = ""
            for it in list {
                guard let t = it["trashed"] as? String, let p = pickTrashed[t] else { continue }
                if SkimArrange.exists(p) { why = "A file is already where it was."; continue }
                do { try FileManager.default.moveItem(atPath: t, toPath: p); pickTrashed[t] = nil; n += 1 } catch { why = "It is not in the Trash any more." }
            }
            return n > 0 ? ["ok": true, "n": n] : ["ok": false, "why": why.isEmpty ? "Nothing to put back." : why]
        case "filesOpenInLightroom":
            // Open in Lightroom: a folder or the files Handoff saved, handed to Lightroom (or Lightroom Classic) after the
            // user's click or the Then option he turned on. Lightroom asks how to add them. Then the two windows sit side by
            // side: Lumina's on the left half of its screen, Lightroom's on the right when macOS lets Lumina place it.
            guard let paths = pickStrings(body["paths"]), !paths.isEmpty else { return ["ok": false, "why": "Nothing to open."] }
            let roots = pickRoots(), written = pickWritten.all()
            let urls = paths.filter { SkimArrange.plain($0) && (written.contains($0) || pickGranted($0, roots: roots)) && SkimArrange.exists($0) }.map { URL(fileURLWithPath: $0) }
            guard !urls.isEmpty else { return ["ok": false, "why": "Lumina has no access to that place."] }
            guard let app = Self.lightroomIDs.lazy.compactMap({ NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) }).first else { return ["ok": false, "why": "Lightroom is not on this Mac."] }
            guard await openInApp(urls, app) else { return ["ok": false, "why": "Lightroom did not open them."] }
            let placed = await sideBySide(Self.lightroomIDs)
            var out: [String: Any] = ["ok": true, "app": app.deletingPathExtension().lastPathComponent, "side": placed.side]
            if let note = placed.note { out["note"] = note }
            return out
        default:
            return NSNull()
        }
    }

    /// Notes files Handoff wrote, so only those can go to the Trash from the page.
    func pickNoteWritten(_ paths: [String]) { pickWritten.add(paths) }
}

/// The page's web view: bundled files only, network blocked, plumbing injected.
@MainActor
enum SetsWebView {
    static func make(pageRoot: URL, vendorRoot: URL, plumbing: String, bridge: SetsBridge?, standInPhotos: Bool,
                     config: [String: Any] = [:], extraScripts: [String] = [], frame: CGRect = .zero) async throws -> (WKWebView, SetsSchemeHandler) {
        let conf = WKWebViewConfiguration()
        conf.websiteDataStore = .nonPersistent()
        let scheme = SetsSchemeHandler(pageRoot: pageRoot, vendorRoot: vendorRoot, standInPhotos: standInPhotos, ingest: bridge?.ingest)
        // The image path renders a look's `mask:` tokens through the same masks the canvas and export use.
        scheme.masks = bridge?.masks
        // Sort's edited tiles are kept with the open shoot (`shoots/<id>/edited/`).
        scheme.shootFolder = { [weak bridge] in bridge?.openShootID.flatMap { bridge?.shoots.folder($0) } }
        conf.setURLSchemeHandler(scheme, forURLScheme: SetsSchemeHandler.scheme)
        let ucc = conf.userContentController
        // First, in every frame: no WebRTC (SetsOffline).
        ucc.addUserScript(WKUserScript(source: SetsOffline.pageScript, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        let res = String(data: try JSONSerialization.data(withJSONObject: SetsSchemeHandler.resources), encoding: .utf8)!
        ucc.addUserScript(WKUserScript(source: "window.__resources=Object.assign(window.__resources||{},\(res));", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        for s in extraScripts { ucc.addUserScript(WKUserScript(source: s, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        // The retake threshold belongs to the Mac's measure (SetsNear), so it reaches the page from here.
        var config = config
        if bridge != nil, config["nearLimit"] == nil, let limit = SetsNear.limit { config["nearLimit"] = limit }
        let cfg = String(data: try JSONSerialization.data(withJSONObject: config), encoding: .utf8)!
        ucc.addUserScript(WKUserScript(source: "window.__luminaConfig=\(cfg);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if bridge != nil { ucc.addUserScript(WKUserScript(source: plumbing, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        bridge?.install(in: conf)
        // Every load blocked but the page's own schemes (SetsOffline); the navigation policy and the
        // page's Content-Security-Policy hold the same line on their own.
        let rules = SetsOffline.contentRules
        // No rules, no page.
        guard let list = try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "lumina-offline", encodedContentRuleList: rules) else {
            throw SetsFileOps.Failure("the offline content rules did not compile")
        }
        ucc.add(list)
        #if DEBUG
        // Lumina Ingest: drops are read by the page, which sees names only; the window keeps where they are.
        let wv: WKWebView = SetsPage.isIngest ? IngestDropWebView(frame: frame, configuration: conf, bridge: bridge) : SetsDropWebView(frame: frame, configuration: conf, bridge: bridge)
        // Debug builds only: Safari's Develop menu can inspect the page (the live checks call lumina.* from its console).
        // A Release build is never inspectable.
        wv.isInspectable = true
        #else
        let wv = SetsDropWebView(frame: frame, configuration: conf, bridge: bridge)
        #endif
        bridge?.webView = wv
        return (wv, scheme)
    }
}

/// Pick's web view: folders dropped on the window are opened by the Mac where they are (`SetsBridge.dropped`), so
/// they join the open shoot as any other source does and their sidecars can be saved next to the RAWs. Anything else
/// dropped (single files), and every drop on Skim's page, is WebKit's and the page's, unchanged.
final class SetsDropWebView: WKWebView {
    private weak var bridge: SetsBridge?

    init(frame: CGRect, configuration: WKWebViewConfiguration, bridge: SetsBridge?) {
        self.bridge = bridge
        super.init(frame: frame, configuration: configuration)
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    /// While Lumina's folder panel is open beside the window (`folderBeside`), the panel has the keyboard and a
    /// click on the page would only bring the window forward: the tile's "click to close" took two clicks.
    var firstClickActs = false
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { firstClickActs || super.acceptsFirstMouse(for: event) }

    /// The drop when it is folders only (at least one); nil otherwise.
    static func folders(_ urls: [URL]) -> [URL]? {
        guard !urls.isEmpty, urls.allSatisfy({ (try? $0.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true }) else { return nil }
        return urls
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let urls = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        guard SetsPage.current == .pick, let bridge, let folders = Self.folders(urls) else { return super.performDragOperation(sender) }
        super.draggingExited(sender)        // the page sees the drag leave: its drop ring goes
        bridge.dropped(folders)
        return true
    }
}

#if DEBUG
/// Lumina Ingest's web view (Debug only): what is dropped on its page is also noted as `SetsBridge.ingestRoots`, so Open
/// in Pick finds the files the page read. The drop itself is WebKit's, unchanged.
final class IngestDropWebView: WKWebView {
    private weak var bridge: SetsBridge?

    init(frame: CGRect, configuration: WKWebViewConfiguration, bridge: SetsBridge?) {
        self.bridge = bridge
        super.init(frame: frame, configuration: configuration)
    }

    required init?(coder: NSCoder) { fatalError("not from a nib") }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let urls = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        bridge?.ingestRoots += urls
        bridge?.ingestHost.picked(urls)     // dropped files are copied like picked ones
        return super.performDragOperation(sender)
    }
}
#endif

// Read here, not in Look: Look is also compiled without Core (Tools/parity/lumina-render), and
// every number the page sends goes through SetsNumber.
extension LookCanvasController.Guide {
    /// `canvasZoom`'s `guides`: viewport CSS px. `k` is `axis`, `level` or `grid`. At most 24.
    static func parse(_ value: Any?) -> [LookCanvasController.Guide] {
        guard let list = value as? [Any] else { return [] }
        return list.prefix(24).compactMap { item in
            guard let d = item as? [String: Any],
                  let x0 = SetsNumber.double(d["x0"], in: -20_000...20_000),
                  let y0 = SetsNumber.double(d["y0"], in: -20_000...20_000),
                  let x1 = SetsNumber.double(d["x1"], in: -20_000...20_000),
                  let y1 = SetsNumber.double(d["y1"], in: -20_000...20_000) else { return nil }
            let kind: Kind
            switch d["k"] as? String {
            case "axis": kind = .axis
            case "level": kind = .level
            default: kind = .grid
            }
            return LookCanvasController.Guide(kind: kind, a: CGPoint(x: x0, y: y0), b: CGPoint(x: x1, y: y1))
        }
    }
}
