import AppKit
import UniformTypeIdentifiers
import SwiftUI
import WebKit
import os

/// The whole app window: one WKWebView showing the design's page, full window, no browser chrome.
struct SetsRootView: NSViewRepresentable {
    func makeCoordinator() -> SetsWindowController { SetsWindowController() }

    func makeNSView(context: Context) -> SetsHostView {
        let host = SetsHostView()
        context.coordinator.attach(to: host)
        return host
    }

    /// The window offers its content size. Taking that offer is what makes the page grow when the
    /// window does. Left to the default, a representable answers with its current fitting size, so
    /// the page stays at the size it first laid out and the rest of a larger window is empty.
    func sizeThatFits(_ proposal: ProposedViewSize, nsView: SetsHostView, context: Context) -> CGSize? {
        SetsWindowSize.filled(width: proposal.width, height: proposal.height)
    }

    func updateNSView(_ nsView: SetsHostView, context: Context) {
        nsView.stretchWebView()
    }
}

/// Owns the bridge and the web view (and, through the bridge, the Edit canvas overlay); answers
/// the page's folder input and downloads; takes the menu bar's items (LuminaApp.swift) to the page.
@MainActor
final class SetsWindowController: NSObject, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate, NSOpenSavePanelDelegate, SetsChooser {
    private(set) var bridge: SetsBridge!
    private(set) var webView: WKWebView?
    /// The trackpad's smart zoom and a mouse's back button, which the page can't see (SetsInputMonitor).
    private var inputMonitor: SetsInputMonitor?
    #if DEBUG
    /// Scripts/dev.sh (`LUMINA_HOT=1`): the page reloads when a build changes its files.
    private var hotReload: SetsHotReload?
    #endif

    /// Whether the page gets `lumina.signals` / `lumina.query` (SetsBridge's `signals` / `signalsQuery`): every build of the
    /// Lumina app (Pick's first pass, graduated 2026-12-03), not Lumina Skim, which has no Pick.
    static var hasSignals: Bool {
        #if LUMINA_SKIM_APP
        return false
        #else
        return true
        #endif
    }

    static var isDebug: Bool {
        #if DEBUG
        return true
        #else
        return false
        #endif
    }

    #if DEBUG
    /// A test's own data folder (`OneImportTests`), so a window it drives never writes the app's shoots or last video.
    nonisolated(unsafe) static var testSupportDir: URL?
    #endif

    private static var underTest: Bool {
        #if DEBUG
        return testSupportDir != nil
        #else
        return false
        #endif
    }

    static var supportDir: URL {
        #if DEBUG
        if let d = testSupportDir { return d }
        #endif
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Lumina", isDirectory: true)
    }

    func attach(to host: SetsHostView) {
        bridge = SetsBridge(chooser: self, supportDir: Self.supportDir)
        SetsMenuModel.shared.controller = self
        bridge.onShootsChanged = { [weak self] in self?.refreshRecents() }
        bridge.onPageError = { [weak self] text in self?.pageError(text) }
        refreshRecents()
        #if DEBUG
        // Started by the dev watcher's relaunch: the "updating" line from the first frame, not a blank window while
        // WebKit's processes start (seconds on a busy Mac). SetsHotReload takes it over and ends it when the page is drawn.
        busyHost = host
        if let text = SetsHotReload.relaunchLine(Bundle.main.resourceURL!) {
            LuminaLog.app.notice("dev busy: \(text, privacy: .public) (before the web view)")
            devBusy(text)
            // A page that never comes (setup failed): the line does not stay.
            DispatchQueue.main.asyncAfter(deadline: .now() + DevBusy.limit) { [weak self] in
                MainActor.assumeIsolated { if self?.hotReload == nil { self?.devBusy(nil) } }
            }
        }
        #endif
        // An export cut short last time (crash, kill, power): clear its temp files, keep its journal.
        // The destination is reached through the journal's bookmark (the panel's grant died with
        // the last process); when that fails the files stay and the journal says why.
        // The page says so once on Open (CHANGES-v0.04 D3: `lumina.cutShort`), so this runs before it loads;
        // with no export cut short it is one directory listing.
        let exports = Self.supportDir.appendingPathComponent("exports", isDirectory: true)
        let res = Bundle.main.resourceURL!
        // Skim has no plumbing yet: the page runs on its own. The Lumina app holds both pages in one window
        // (`SetsPage.switchable`): every script goes in, and each one does nothing on the other page. Lumina Skim is Skim alone.
        let page = SetsPage.current, both = SetsPage.switchable
        let plumbing = page == .pick || both ? ((try? String(contentsOf: res.appendingPathComponent("plumbing.js"), encoding: .utf8)) ?? "") : ""
        Task { @MainActor in
            let cut = await Task.detached(priority: .userInitiated) { () -> [(folder: String, done: Int, planned: Int, cleaned: Bool)] in
                SetsExportJournal.recover(in: exports).map { e in
                    if let why = e.recoveryRefused {
                        LuminaLog.export.error("export \(e.id, privacy: .public) was cut short: \(e.done.count, privacy: .public) of \(e.planned.count, privacy: .public) done, temp files left: \(why, privacy: .private)")
                    } else {
                        LuminaLog.export.notice("export \(e.id, privacy: .public) was cut short: \(e.done.count, privacy: .public) of \(e.planned.count, privacy: .public) done, \(e.tempsRemoved ?? 0, privacy: .public) temp files removed")
                    }
                    return (URL(fileURLWithPath: e.destination).lastPathComponent, e.done.count, e.planned.count, e.recoveryRefused == nil)
                }
            }.value.map { ["folder": $0.folder, "done": $0.done, "planned": $0.planned, "cleaned": $0.cleaned] as [String: Any] }
            // The failure report (roadmap P4): an export the crash journal found cut short is a `crash` line;
            // from here the main thread is watched for hangs.
            for c in cut { bridge.report.note(.crash, "export cut short · \(c["done"] ?? 0) of \(c["planned"] ?? 0) written" + (c["cleaned"] as? Bool == true ? " · temp files removed" : " · temp files left")) }
            bridge.startWatchdog()
            do {
                let (wv, _) = try await SetsWebView.make(pageRoot: res, vendorRoot: res, plumbing: plumbing, bridge: bridge,
                                                         standInPhotos: true, config: ["debug": Self.isDebug, "loopback": Self.isDebug, "signals": Self.hasSignals, "prefs": SetsBridge.prefs.map { $0 as Any } ?? NSNull(), "cutShort": cut],
                                                         extraScripts: (both ? [SetsPage.skimHostScript, SetsPage.switchScript, SetsPage.askScript, Self.skimBuildScript] : page == .skim ? [SetsPage.skimHostScript, SetsPage.askScript, Self.skimBuildScript] : [SetsPage.askScript]) + [SetsPage.errorWatchScript] + Self.debugScripts,
                                                         frame: host.bounds)
                wv.autoresizingMask = [.width, .height]
                wv.uiDelegate = self
                wv.navigationDelegate = self
                host.addSubview(wv)
                host.webView = wv
                host.stretchWebView()
                webView = wv
                inputMonitor = SetsInputMonitor(webView: wv)
                // The Edit canvas: the one native view over the page (AGENTS.md), above the web view.
                if page == .pick || both { bridge.attachCanvas(host: host) }
                #if DEBUG
                if page == .skim || both { bridge.attachVideoHost(host) }   // the video canvas (skimCanvas), Debug only
                #endif
                bridge.videoHeld = { [weak self] in self?.skimAway != nil }
                bridge.onSwitchPage = { [weak self] in self?.switchPage(to: $0) }
                bridge.onImportPage = { [weak self] in self?.importPage(ask: $0) }
                bridge.onExportPage = { [weak self] in self?.exportPage() }
                bridge.onSideClips = { [weak self] in self?.sideClips($0, video: $1, photos: $2) }
                bridge.onFolderBeside = { [weak self] on in await self?.folderBeside(on) ?? ["no": true] }
                #if DEBUG
                bridge.onIngestToPick = { [weak self] plan in
                    guard let self else { return }
                    self.ingestHandoff = plan
                    self.switchPage(to: .pick)
                }
                #endif
                bridge.onAirdrop = { [weak self] in self?.skimAirdropArrived($0) }
                bridge.onAirdropState = { [weak self] st in
                    self?.webView?.evaluateJavaScript("window.luminaSkimAirdrop && luminaSkimAirdrop.changed && luminaSkimAirdrop.changed(\(Self.json(st)))", completionHandler: nil)
                }
                bridge.onReady = { [weak self] in
                    // Back on Photos: the shoot that was open when the window went to Video opens again.
                    guard let self else { return }
                    self.tellSideWork()
                    #if DEBUG
                    // The hot build's resume (below) takes what Import left; nothing here may spend it first.
                    if self.hotReload != nil, self.bridge.landOnImport || self.pickWaiting != nil { return }
                    if self.hotReload == nil, self.takeImport() { return }
                    #else
                    if self.takeImport() { return }
                    #endif
                    #if DEBUG
                    // The hot build's own resume takes Lumina Ingest's hand-off (below), after this.
                    if self.hotReload == nil, self.takeIngestHandoff() { self.pickArrived(reopened: false); return }
                    #endif
                    guard let id = self.pickReturn else {
                        #if DEBUG
                        // The hot build reopens the shoot it had (its resume, below), and slides the page in then.
                        if self.hotReload != nil, self.bridge.openShootID != nil { return }
                        #endif
                        self.pickArrived(reopened: false); return
                    }
                    self.pickReturn = nil
                    #if DEBUG
                    // The hot build reopens the most recent shoot on every ready, this one.
                    if self.hotReload != nil { return }
                    #endif
                    DispatchQueue.main.async { MainActor.assumeIsolated { self.reopen(id); self.tellSideWork(); self.pickArrived(reopened: true) } }
                }
                wv.load(URLRequest(url: SetsSchemeHandler.pageURL))
                host.window?.makeFirstResponder(wv)
                if page == .pick || both, !Self.underTest { bridge.cards.start() }       // a test never looks at a real card
                if page == .pick { offerEarlierSessions() }
                #if DEBUG
                // The ask phrase runner (View ▸ Run Ask Phrases, notifyutil, LUMINA_ASK_PHRASES): Pick's page only.
                if page == .pick || both { SetsAskRunner.shared.attach(wv) }
                if SetsHotReload.isOn {
                    hotReload = SetsHotReload(root: res, webView: wv, bridge: bridge, plumbing: page == .pick || both ? plumbing : nil) { [weak self] in
                        guard let self else { return }
                        if self.takeIngestHandoff() || self.takeImport() { return }
                        // A launch stays on Open (ruled 2026-11-30). A page reload returns to the shoot that was
                        // open when it reloaded, so a build landing mid-cull does not drop the user out of it.
                        guard let open = self.bridge.openShootID else { return }
                        self.pickReturn = nil
                        self.reopen(open)
                        self.tellSideWork()
                        self.pickArrived(reopened: true)
                    }
                    // Skim reloads in place: the open shoot comes back after the page does. Pick reloads plainly.
                    if page == .skim || both {
                        hotReload?.reloadPage = { [weak self] in
                            guard let self else { return }
                            if SetsPage.current == .skim { self.reloadSkimKeeping(note: "Updated to the latest"); return }
                            self.webView?.load(URLRequest(url: SetsSchemeHandler.pageURL, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData))
                        }
                        keepSkimAcrossRelaunch()
                    }
                    // The watcher's line (SetsHotReload.lookUpdate): Pick's page notice, Skim's badge.
                    hotReload?.notify = { [weak self] text in
                        guard let self else { return }
                        if SetsPage.current == .skim { self.showSkimBadge(text, ok: !text.hasPrefix("update failed")); return }
                        self.webView?.evaluateJavaScript("window.luminaNotice && window.luminaNotice('devUpdate', \(Self.json(["text": text])))", completionHandler: nil)
                    }
                    hotReload?.reloadWithNote = { [weak self] text in
                        guard let self, SetsPage.current == .skim else { return false }
                        self.reloadSkimKeeping(note: text)
                        return true
                    }
                    // The quiet "updating" line, from Update Now or a watcher build until the page is drawn again.
                    hotReload?.busy = { [weak self] text in self?.devBusy(text) }
                }
                // The in-app tour (notifyutil -p <bundle id>.tour, Tools/askrun/tour_run.py): Pick's page only.
                if page == .pick || both { SetsTourRunner.shared.attach(wv) }
                #endif
                if page == .skim || both { keepSkimLast(); bridge.skimAirdropResume() }
            } catch {
                LuminaLog.app.fault("web view setup failed: \(String(describing: error), privacy: .private)")
            }
        }
    }

    // MARK: The page's error screen

    /// The bar over the page while it shows an error: what went wrong, and Reload Page.
    private var errorBar: NSView?

    /// The page shows an error in place of its screen (`text`), or no longer does (nil). A build that broke the
    /// page, or files from different builds, must not leave the window stuck: Reload Page is offered, here and as ⌘R.
    func pageError(_ text: String?) {
        SetsMenuModel.shared.pageError = text != nil
        errorBar?.removeFromSuperview()
        errorBar = nil
        guard let text, let webView, let host = webView.superview else { return }
        LuminaLog.app.error("page error: \(text, privacy: .private)")
        let label = NSTextField(labelWithString: text)
        label.font = .systemFont(ofSize: 12, weight: .medium)
        label.textColor = .white
        label.lineBreakMode = .byTruncatingTail
        let button = NSButton(title: "Reload Page  ⌘R", target: self, action: #selector(reloadPageClicked))
        button.bezelStyle = .rounded
        button.keyEquivalent = ""
        let stack = NSStackView(views: [label, button])
        stack.orientation = .horizontal
        stack.spacing = 12
        stack.edgeInsets = NSEdgeInsets(top: 6, left: 14, bottom: 6, right: 8)
        stack.wantsLayer = true
        stack.layer?.backgroundColor = NSColor(calibratedRed: 0.55, green: 0.16, blue: 0.14, alpha: 0.95).cgColor
        stack.layer?.cornerRadius = 10
        stack.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(stack, positioned: .above, relativeTo: nil)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: host.centerXAnchor),
            stack.topAnchor.constraint(equalTo: host.topAnchor, constant: 34),
            stack.widthAnchor.constraint(lessThanOrEqualTo: host.widthAnchor, constant: -32),
        ])
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        errorBar = stack
    }

    @objc private func reloadPageClicked() { reloadPage() }

    /// Reload Page (the error bar and ⌘R while it shows): the page and every file it loads, read again.
    /// Skim keeps its open clips (`reloadSkim`); Pick's decisions are saved as always and the shoot is on Open Recent.
    #if DEBUG
    private var devBusyView: SetsDevBusyView?
    /// The window's view before its web view exists (a relaunch shows the line from the first frame).
    private weak var busyHost: NSView?

    /// The quiet "updating" line over the window (nil: gone). Kept above the page and its own overlays.
    func devBusy(_ text: String?) {
        guard let text else { devBusyView?.removeFromSuperview(); devBusyView = nil; return }
        guard let host = webView?.superview ?? busyHost else { return }
        let v = devBusyView ?? SetsDevBusyView(frame: host.bounds)
        v.autoresizingMask = [.width, .height]
        // Kept the top view: the web view is added after a relaunch's line is already up.
        if host.subviews.last !== v { host.addSubview(v, positioned: .above, relativeTo: nil) }
        v.text = text
        devBusyView = v
    }
    #endif

    #if DEBUG
    /// Update Now (⇧⌘R and the app menu, the dev app only): the hot build's watcher builds hot/dev at once and the
    /// window says what came of it (SetsHotReload.updateNow). Without a hot build: Reload Page.
    func updateNow() {
        guard let hotReload else { reloadPage(); return }
        hotReload.updateNow()
    }
    #endif

    func reloadPage() {
        pageError(nil)
        if SetsPage.current == .skim { command("reload"); return }
        bridge.canvas?.leave()
        webView?.reloadPageFresh()
    }

    /// The app's version for Skim's report (`window.luminaBuild`, which the web preview gets from its build script).
    private static var skimBuildScript: String {
        let info = Bundle.main.infoDictionary ?? [:]
        let stamp = "\(SetsPage.current.appName) \(info["CFBundleShortVersionString"] as? String ?? "?") (\(info["CFBundleVersion"] as? String ?? "?"))\(SetsWindowController.isDebug ? " Debug" : "")"
        let lit = (try? JSONSerialization.data(withJSONObject: [stamp])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        return "window.luminaBuild = window.luminaBuild || \(lit)[0];"
    }

    // MARK: Photos / Video (the Lumina app: both pages in one window)

    /// The Pick shoot that was open when the window went to Video; it opens again on the way back.
    private var pickReturn: String?
    #if DEBUG
    /// Lumina Ingest's Open in Pick: the folder (or part of it) Pick opens once its page is ready.
    private var ingestHandoff: IngestHandoff.Plan?

    /// Opens Lumina Ingest's hand-off in Pick, as if the user had picked that folder; false when there is none.
    private func takeIngestHandoff() -> Bool {
        guard let plan = ingestHandoff else { return false }
        ingestHandoff = nil
        pickReturn = nil
        bridge.open(plan.folder, only: plan.only)
        return true
    }
    #endif
    /// Skim's open shoot (`luminaSkimKeep.take()`) when the window went to Photos; it comes back on the way back,
    /// the same clips with no panel, as ⌘R's reload does.
    private var skimAway: String?

    /// The pages' Photos / Video switch and the View menu: the window loads the other page. What is open on the
    /// page being left is kept and opens again on the way back: Pick's shoot through its recent (saved first, as
    /// Close Shoot does), Skim's clips, marks and view through `luminaSkimKeep`.
    ///
    /// Import is Photos' Open for both (ruled 2026-12-11), so each side is only its work: with none to go to, the window
    /// stays on Import, and Photos asked for on Photos' page opens what is held there.
    func switchPage(to page: SetsPage) {
        guard SetsPage.switchable, webView != nil else { return }
        if page == SetsPage.current { if page == .pick { openHeldPhotos() }; return }
        if page == .skim, !hasVideoWork {
            webView?.evaluateJavaScript("window.luminaSideNone && luminaSideNone('video')", completionHandler: nil)
            return
        }
        bridge.landOnImport = false
        leavePage(for: page)
    }

    // MARK: One Import for both sides (owner 2026-12-11: "we should have one import")

    /// Clips of a folder opened on Import, waiting: Video opens them when it is chosen, nothing of them is read before.
    private var skimHandoff: [URL]?
    /// The folder whose photos wait the same way while its clips are open in Video.
    private var pickWaiting: URL?
    /// ⌘O in Video: Import's folder panel opens once the page is there.
    private var askOnImport = false

    private var hasVideoWork: Bool { SetsPage.isIngest || skimHandoff != nil || skimAway != nil || (skimLastKept != nil && skimLastURLs != nil) }

    /// What Import found in the folders just opened. Video chosen: the window goes there with them, and the photos beside
    /// them wait. Photos chosen: the clips wait, unless Video already has work open.
    private func sideClips(_ clips: [URL], video: Bool, photos: URL?) {
        if video {
            skimHandoff = clips
            skimAway = nil
            pickWaiting = photos
            switchPage(to: .skim)
        } else {
            if skimAway == nil { skimHandoff = clips }
            tellSideWork()
        }
    }

    /// Video's Import step: the window goes to Photos' Open, and what is open on either side stays where it is.
    func importPage(ask: Bool) {
        guard SetsPage.switchable, SetsPage.current == .skim, !SetsPage.isIngest else { return }
        bridge.landOnImport = true
        askOnImport = ask
        leavePage(for: .pick)
    }

    /// Video's Export step: the window goes to Photos' page, which opens on the one Export. The photos that were open come
    /// back with it; photos still waiting, unread, go on waiting.
    func exportPage() {
        guard SetsPage.switchable, SetsPage.current == .skim, !SetsPage.isIngest else { return }
        bridge.landOnImport = false
        landOnExport = true
        leavePage(for: .pick)
    }
    private var landOnExport = false

    /// Photos' page is ready: stays on Import when that was asked for, or opens the photos that waited. False: neither.
    private func takeImport() -> Bool {
        if bridge.landOnImport {
            pickArrived(reopened: false)
            if askOnImport { askOnImport = false; webView?.evaluateJavaScript("window.__lumina && __lumina.command('open')", completionHandler: nil) }
            return true
        }
        if landOnExport {
            landOnExport = false
            if pickReturn == nil, pickWaiting != nil { pickArrived(reopened: false); return true }
            return false
        }
        guard let url = pickWaiting else { return false }
        pickWaiting = nil
        pickReturn = nil
        DispatchQueue.main.async { MainActor.assumeIsolated { self.bridge.open(url, asked: true); self.tellSideWork(); self.pickArrived(reopened: false) } }
        return true
    }

    /// Photos chosen on Import: the photos that waited, else the shoot that was open before the window went to Video.
    private func openHeldPhotos() {
        bridge.landOnImport = false
        if let url = pickWaiting { pickWaiting = nil; pickReturn = nil; bridge.open(url, asked: true) }
        else if let id = pickReturn { pickReturn = nil; reopen(id) }
        tellSideWork()
    }

    /// Tells Import which sides have work to go to, by name, for its Photos / Video switch.
    private func tellSideWork() {
        let shoot = pickWaiting?.lastPathComponent ?? pickReturn.flatMap { id in bridge.shoots.index().first(where: { $0.id == id })?.title }
        let kept = (skimAway ?? skimLastKept).flatMap { $0.data(using: .utf8) }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let video = skimHandoff.map { $0.count == 1 ? $0[0].lastPathComponent : "\($0.count) folders" } ?? (hasVideoWork ? (kept?["name"] as? String ?? "Your clips") : nil)
        let work: [String: Any] = ["photos": shoot ?? NSNull(), "video": video ?? NSNull()]
        webView?.evaluateJavaScript("window.luminaWork && luminaWork(\(Self.json(work)))", completionHandler: nil)
    }

    /// Asks Video's page to open the folders that waited (`luminaSkimOpen` clicks its file input, which `runOpenPanelWith`
    /// answers with them, no panel), looking every 100 ms until it has mounted.
    private func openSkimHandoff(tries: Int) {
        guard let webView, skimHandoff != nil else { return }
        webView.evaluateJavaScript("window.luminaSkimOpen ? luminaSkimOpen() : 'wait'") { [weak self] r, _ in
            MainActor.assumeIsolated {
                guard let self, (r as? Bool) != true, tries < Self.skimHookTries else { return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { MainActor.assumeIsolated { self.openSkimHandoff(tries: tries + 1) } }
            }
        }
    }

    /// The clip clicked on Import, up in the Viewer. The picture of Import, the clip large on it, stays over the window until
    /// the page has it (`luminaSkimAt`: 'wait', then 'done'), then fades: nothing slides or blinks between the two.
    private func showSkimClip(_ rel: String, tries: Int, asked: Bool = false) {
        guard let webView, SetsPage.current == .skim else { return }
        let arg = asked ? "" : "\(Self.json([rel]))[0]"
        webView.evaluateJavaScript("window.luminaSkimAt ? luminaSkimAt(\(arg)) : 'none'") { [weak self] r, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                let s = r as? String
                guard s == "done" || tries >= Self.skimHookTries else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { MainActor.assumeIsolated { self.showSkimClip(rel, tries: tries + 1, asked: asked || s == "wait") } }
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in MainActor.assumeIsolated { self?.fadeSlide() } }
            }
        }
    }

    private func fadeSlide() {
        guard let picture = slideCurtain else { return }
        slideCurtain = nil
        slideToken += 1
        NSAnimationContext.runAnimationGroup({ $0.duration = 0.16; picture.animator().alphaValue = 0 }, completionHandler: { picture.removeFromSuperview() })
    }

    private func leavePage(for page: SetsPage) {
        guard let webView else { return }
        if SetsPage.current == .skim {
            skimTake { [weak self] kept in
                guard let self else { return }
                // Clips dropped on the page have no file locations: they can't be handed back.
                self.skimAway = kept.flatMap { (self.skimURLs == nil && !Self.skimSample($0)) || $0.contains("\"dropped\":true") ? nil : $0 }
                self.showPage(page)
            }
            return
        }
        let shoot = bridge.shootId
        // keepView: the step, photo, large view, stack and scroll come back with the shoot (plumbing's switchBack).
        webView.evaluateJavaScript("window.__lumina && __lumina.closeShoot({ keepView: true })") { [weak self] had, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.bridge.closeShoot()
                // Only Import was showing: what was held before is still what Photos comes back to.
                if (had as? Bool) == true { self.pickReturn = shoot }
                self.showPage(page)
            }
        }
    }

    private func showPage(_ page: SetsPage) {
        guard let webView else { return }
        LuminaLog.app.notice("switch: \(page.side, privacy: .public)")
        bridge.pageLeaving()
        SetsPage.choose(page)
        SetsMenuModel.shared.page = page
        let url = URLRequest(url: SetsSchemeHandler.pageURL)
        // Back to Video with a shoot to put back: the picture of the page stays over the window until it is back.
        if page == .skim, let kept = skimAway {
            skimAway = nil
            skimKept = kept
            skimNote = "Back to video"
            webView.takeSnapshot(with: nil) { [weak self] image, _ in
                MainActor.assumeIsolated {
                    self?.raiseSkimCurtain(image)
                    self?.curtainSlides = true
                    self?.webView?.load(url)
                }
            }
            return
        }
        raiseSlide(toVideo: page == .skim) { [weak self] in self?.webView?.load(url) }
    }

    // MARK: The Photos / Video slide (owner 2026-12-03: "slide to open if its opening")

    /// The picture of the page being left, over the window until the other page is back, then slid off the way the switch
    /// points (to Video: left, to Photos: right), as the steps' pill slides. Pixels only; at most 8 s.
    private var slideCurtain: NSView?
    private var slideToken = 0
    private var slideLeft = true
    /// The Skim curtain (a shoot coming back to Video) slides away instead of fading when a switch raised it.
    private var curtainSlides = false

    private func raiseSlide(toVideo: Bool, then: @escaping @MainActor () -> Void) {
        guard let webView, let host = webView.superview else { then(); return }
        webView.takeSnapshot(with: nil) { [weak self] image, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.slideCurtain?.removeFromSuperview()
                let picture = NSImageView(frame: host.bounds)
                picture.autoresizingMask = [.width, .height]
                picture.imageScaling = .scaleAxesIndependently
                picture.wantsLayer = true
                picture.layer?.backgroundColor = NSColor(calibratedRed: 0.118, green: 0.114, blue: 0.106, alpha: 1).cgColor
                picture.image = image
                host.addSubview(picture, positioned: .above, relativeTo: nil)
                self.slideCurtain = picture
                self.slideLeft = toVideo
                self.slideToken += 1
                let token = self.slideToken
                DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
                    MainActor.assumeIsolated { if let self, self.slideToken == token { self.lowerSlide() } }
                }
                then()
            }
        }
    }

    private func lowerSlide() {
        guard let picture = slideCurtain else { return }
        slideCurtain = nil
        slideToken += 1
        slideOff(picture, left: slideLeft)
    }

    private func slideOff(_ view: NSView, left: Bool) {
        let dx = (view.superview?.bounds.width ?? view.frame.width) * (left ? -1 : 1)
        NSAnimationContext.runAnimationGroup({ ctx in
            ctx.duration = 0.28
            ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0.8, 0.2, 1)
            view.animator().frame = view.frame.offsetBy(dx: dx, dy: 0)
        }, completionHandler: { view.removeFromSuperview() })
    }

    /// Pick is ready after the switch: slid in at once, or, when its shoot is reopening, once plumbing has put the kept view
    /// back (`__lumina.switchBack()`: 'waiting' → 'done'; 'idle' when nothing was kept).
    private func pickArrived(reopened: Bool, tries: Int = 0) {
        guard slideCurtain != nil else { return }
        guard reopened, tries < 80 else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in MainActor.assumeIsolated { self?.lowerSlide() } }
            return
        }
        webView?.evaluateJavaScript("window.__lumina && __lumina.switchBack ? __lumina.switchBack() : 'idle'") { [weak self] state, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                if (state as? String) == "waiting" {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in MainActor.assumeIsolated { self?.pickArrived(reopened: true, tries: tries + 1) } }
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in MainActor.assumeIsolated { self?.lowerSlide() } }
            }
        }
    }

    // MARK: Menu bar (MENUS.md)

    /// What a menu command does while a sheet is open: nil, no sheet, it goes to the page; else the sheet's own action, or none.
    static func behindSheet(_ name: String, sheet: Bool) -> Selector?? {
        guard sheet else { return nil }
        switch name {
        case "keepRow": return .some(#selector(NSResponder.selectAll(_:)))
        case "undo": return .some(Selector(("undo:")))
        case "redo": return .some(Selector(("redo:")))
        default: return .some(nil)
        }
    }

    /// A menu item: the page presses the key it already handles.
    func command(_ name: String) {
        guard name.allSatisfy({ $0.isLetter }) else { return }
        // A folder picker is open on the window: its text field gets ⌘A and ⌘Z, never the page behind it.
        if let own = Self.behindSheet(name, sheet: webView?.window?.attachedSheet != nil) {
            if let own { NSApp.sendAction(own, to: nil, from: nil) }
            return
        }
        if SetsPage.current == .skim {
            if name == "reload" { reloadSkim(); return }
            // Help ▸ Save a Report…: the page's own report, saved through the download panel like any of its files.
            if name == "report" { webView?.evaluateJavaScript("window.luminaSkimReport && luminaSkimReport.save()", completionHandler: nil); return }
            if let js = SetsPage.skimKeyScript(for: name) { webView?.evaluateJavaScript(js, completionHandler: nil) }
            return
        }
        #if DEBUG
        // View ▸ Signals List (the dev app only): the developer's list of what lumina.query answers.
        if name == "signalsList" { webView?.evaluateJavaScript("window.luminaQueryList && luminaQueryList.toggle()", completionHandler: nil); return }
        #endif
        webView?.evaluateJavaScript("window.__lumina && __lumina.command('\(name)')", completionHandler: nil)
    }

    /// Scripts only a Debug build adds to the page: the developer's signals list (`SetsQueryList`).
    private static var debugScripts: [String] {
        #if DEBUG
        return [SetsQueryList.script]
        #else
        return []
        #endif
    }

    /// ⌘R on Skim: reloads the page now, keeping the open shoot (`reloadSkimKeeping`). A Debug build also leaves a
    /// note in this app's container that the hot build's follower watches (`Library/Caches/skim-refresh`: it pulls the
    /// shared branch at once, and a newer page then reloads again the same way).
    private func reloadSkim() {
        #if DEBUG
        if let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first {
            try? Data(ISO8601DateFormatter().string(from: Date()).utf8).write(to: caches.appendingPathComponent("skim-refresh"), options: .atomic)
        }
        #endif
        LuminaLog.app.notice("skim: reload from the menu")
        reloadSkimKeeping()
    }

    // MARK: Skim's reload in place (⌘R and the hot build; Debug only, LOCAL-CHANGES 257)

    /// What the page's file input was last answered with. The panel's grant lasts as long as the app, so a
    /// reload can hand the same clips back without asking. Clips dropped on the page have no URLs and don't come back.
    private var skimURLs: [URL]?
    /// What Add clips brought into the open shoot since (LOCAL-CHANGES 282): handed back with `skimURLs` on a reload, never
    /// the shoot's folder (`skimOpened` stays on the folder it was opened from, so Trash and Arrange keep to it).
    private var skimAddedURLs: [URL] = []
    /// The open shoot was started by AirDrop (`skimAirdropAdd` with no shoot open): it has no folder, so Trash, Arrange,
    /// the drive line and Follow never act in the watched folder (Downloads). Kept with the shoot across ⌘R and a relaunch.
    private var skimNoFolder = false
    /// Set while a reload reopens the shoot: the page's file input is answered with these, with no panel.
    private var skimReopenURLs: [URL]?
    /// A pick too big for one go (`SkimPickScan`): the first clips by path, handed over when the page's card asks for them.
    private var skimBigHeld: SkimPickScan.Result?
    private var skimPickStop: SkimPickScan.Stop?
    /// The held clips are for Add clips (the shoot's room), not for a new shoot.
    private var skimBigForAdd = false
    /// The page's marks and view by clip (`luminaSkimKeep.take()`), waiting for the reloaded page.
    private var skimKept: String?
    /// The picture of the page as it was, over the reloading page until the shoot is back, then faded out.
    private var skimCurtain: NSView?
    private var skimCurtainToken = 0
    /// What the badge says once the reload is done ("Refreshed", or "Updated to the latest" from the hot build).
    private var skimNote = "Refreshed"
    private var skimBadge: NSView?

    /// `luminaSkimKeep.take()` once the page has saved the posters it still holds (`flush`, at most 0.6 s), so the shoot
    /// that comes back reads none of its clips again.
    private func skimTake(_ done: @escaping @MainActor (String?) -> Void) {
        guard let webView else { done(nil); return }
        let js = "const k = window.luminaSkimKeep; if (!k) return null; if (k.flush) { try { await k.flush(); } catch (e) {} } return k.take();"
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            MainActor.assumeIsolated { done((try? result.get()) as? String) }
        }
    }

    /// Reloads the page from the app's files and puts the open shoot back: the same clips, marks and view.
    /// The old picture stays over the window, dims to half while the page reloads, and fades out once the
    /// shoot is back (or after 8 s, whatever the page says). Clips dropped on the page have no file locations, so then
    /// it doesn't reload at all.
    func reloadSkimKeeping(note: String = "Refreshed") {
        skimTake { [weak self] kept in
            guard let self, let webView = self.webView else { return }
            let fresh = kept.flatMap { self.skimURLs == nil && !Self.skimSample($0) ? nil : $0 }
            // Clips dropped on the page can't be handed back: no reload, the work stays.
            if let fresh, fresh.contains("\"dropped\":true") {
                LuminaLog.app.notice("skim: no reload, the open clips were dropped on the page")
                self.showSkimBadge("Not refreshed · dropped clips can't be reopened", ok: false)
                return
            }
            self.skimNote = note
            // A reload while the last one is still coming back, before the page holds the kept shoot: keep that one.
            if fresh != nil || self.skimCurtain == nil { self.skimKept = fresh }
            webView.takeSnapshot(with: nil) { image, _ in
                MainActor.assumeIsolated {
                    self.raiseSkimCurtain(image)
                    webView.reloadPageFresh()
                }
            }
        }
    }

    private func raiseSkimCurtain(_ image: NSImage?) {
        guard let webView, let host = webView.superview else { return }
        skimCurtain?.removeFromSuperview()
        let curtain = NSView(frame: host.bounds)
        curtain.autoresizingMask = [.width, .height]
        curtain.wantsLayer = true
        curtain.layer?.backgroundColor = NSColor.black.cgColor
        let picture = NSImageView(frame: curtain.bounds)
        picture.autoresizingMask = [.width, .height]
        picture.imageScaling = .scaleAxesIndependently
        picture.image = image
        curtain.addSubview(picture)
        host.addSubview(curtain, positioned: .above, relativeTo: webView)
        skimCurtain = curtain
        skimCurtainToken += 1
        let token = skimCurtainToken
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.22
            picture.animator().alphaValue = 0.5
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
            MainActor.assumeIsolated {
                guard let self, self.skimCurtainToken == token else { return }
                self.lowerSkimCurtain()
            }
        }
        #if DEBUG
        if let v = devBusyView { host.addSubview(v, positioned: .above, relativeTo: nil) }   // the "updating" line stays on top
        #endif
    }

    private func lowerSkimCurtain() {
        guard let curtain = skimCurtain else { return }
        skimCurtain = nil
        skimCurtainToken += 1
        if curtainSlides {
            curtainSlides = false
            curtain.subviews.forEach { $0.alphaValue = 1 }
            slideOff(curtain, left: true)
            showSkimBadge(skimNote, ok: true)
            return
        }
        NSAnimationContext.runAnimationGroup({ ctx in
            ctx.duration = 0.3
            ctx.timingFunction = CAMediaTimingFunction(name: .easeOut)
            curtain.animator().alphaValue = 0
        }, completionHandler: { curtain.removeFromSuperview() })
        showSkimBadge(skimNote, ok: true)
    }

    /// A small pill at the top of the window for 1.6 s: "✓ Refreshed", then it fades. Pixels only, takes no clicks.
    func showSkimBadge(_ text: String, ok: Bool) {
        guard let webView, let host = webView.superview else { return }
        skimBadge?.removeFromSuperview()
        let label = NSTextField(labelWithString: (ok ? "✓  " : "") + text)
        label.font = .systemFont(ofSize: 13, weight: .semibold)
        label.textColor = .white
        label.sizeToFit()
        let pad = NSSize(width: 16, height: 7)
        let size = NSSize(width: ceil(label.frame.width) + pad.width * 2, height: ceil(label.frame.height) + pad.height * 2)
        let badge = SkimBadgeView(frame: NSRect(x: (host.bounds.width - size.width) / 2, y: host.bounds.height - size.height - 18, width: size.width, height: size.height))
        badge.autoresizingMask = [.minXMargin, .maxXMargin, .minYMargin]
        badge.wantsLayer = true
        badge.layer?.backgroundColor = (ok ? NSColor(calibratedRed: 0.12, green: 0.55, blue: 0.32, alpha: 0.92) : NSColor(calibratedWhite: 0.15, alpha: 0.92)).cgColor
        badge.layer?.cornerRadius = size.height / 2
        label.frame.origin = NSPoint(x: pad.width, y: pad.height)
        badge.addSubview(label)
        badge.alphaValue = 0
        host.addSubview(badge, positioned: .above, relativeTo: nil)
        skimBadge = badge
        NSAnimationContext.runAnimationGroup { ctx in ctx.duration = 0.18; badge.animator().alphaValue = 1 }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
            MainActor.assumeIsolated {
                NSAnimationContext.runAnimationGroup({ ctx in ctx.duration = 0.4; badge.animator().alphaValue = 0 },
                                                     completionHandler: { badge.removeFromSuperview() })
                if self?.skimBadge === badge { self?.skimBadge = nil }
            }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        #if DEBUG
        // Skim's page has no "ready": drawn a moment after its load, the "updating" line goes.
        if SetsPage.current == .skim, devBusyView != nil {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in MainActor.assumeIsolated { self?.hotReload?.drawn() } }
        }
        // Lumina Ingest after the window was on Pick, or a hot reload: what it read this run is read again.
        if SetsPage.isIngest, SetsPage.current == .skim, !bridge.ingestRoots.isEmpty { resumeIngest(tries: 0); return }
        #endif
        if skimRestoring { skimRestoring = false; raiseSkimCurtain(nil) }
        let at = SetsPage.current == .skim ? bridge.videoAt : nil
        if let at { bridge.videoAt = nil; showSkimClip(at, tries: 0) }
        // Video with nothing to put back: its page slides in once it has drawn (it mounts a moment after the load).
        if SetsPage.current == .skim, slideCurtain != nil, at == nil {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in MainActor.assumeIsolated { self?.lowerSlide() } }
        }
        if SetsPage.current == .skim, skimCurtain == nil, skimKept == nil {
            if skimHandoff != nil { openSkimHandoff(tries: 0); return }
            if skimLastKept != nil { offerSkimLast(tries: 0) }
            // Both pages in one window and nothing for Video to show (a relaunch that remembered Video): Import is Photos' Open.
            else if SetsPage.switchable, !SetsPage.isIngest { importPage(ask: false); return }
        }
        // A kept shoot is put back even when the curtain has already faded (it gives up after 8 s; a loaded Mac takes longer).
        guard SetsPage.current == .skim, skimCurtain != nil || skimKept != nil else { return }
        guard let kept = skimKept, skimURLs != nil || Self.skimSample(kept) else { lowerSkimCurtain(); return }
        reopenSkimShoot(tries: 0)
    }

    /// A kept Skim shoot that is one of the page's sample cards: no clips to hand back, the page opens the card again (I056).
    private static func skimSample(_ kept: String?) -> Bool { kept?.contains("\"sample\":\"") == true }

    /// How long the app looks for the page's hooks, every 100 ms: 45 s.
    private static let skimHookTries = 450

    /// The page mounts after its scripts are compiled, a moment after the load finishes: looks every 100 ms
    /// for its hook, then hands it the kept shoot. Run from the app, the reopen counts as the person's click:
    /// the page's file input opens and is answered with the same clips (`skimReopenURLs`).
    private func reopenSkimShoot(tries: Int) {
        guard let webView, let kept = skimKept, let urls = skimURLs ?? (Self.skimSample(kept) ? [] : nil),
              let arg = try? JSONSerialization.data(withJSONObject: [kept]), let list = String(data: arg, encoding: .utf8) else { lowerSkimCurtain(); return }
        webView.evaluateJavaScript("window.luminaSkimKeep ? luminaSkimKeep.reopen(\(list)[0]) : 'wait'") { [weak self] opened, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                if (opened as? String) == "wait" {
                    // The page compiles its own scripts before it mounts: seconds on a loaded Mac (I056 gave up at 6 s
                    // and showed Open with a Resume card). The curtain holds the old picture meanwhile.
                    guard tries < Self.skimHookTries else {
                        LuminaLog.app.notice("skim: the page never mounted, the kept shoot is offered on Open")
                        self.skimKept = nil; self.lowerSkimCurtain(); return
                    }
                    self.skimReopenURLs = nil
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { MainActor.assumeIsolated { self.reopenSkimShoot(tries: tries + 1) } }
                    return
                }
                self.skimKept = nil
                guard (opened as? Bool) == true else { self.skimReopenURLs = nil; self.lowerSkimCurtain(); return }
                self.waitForSkimShoot(tries: 0)
            }
        }
        skimReopenURLs = urls + skimAddedURLs
    }

    /// Set at launch when the last run left its shoot behind (`keepSkimAcrossRelaunch`, the hot build only): the first load reopens it.
    private var skimRestoring = false
    #if DEBUG
    private var skimTermSource: DispatchSourceSignal?
    private static var skimKeptFile: URL? {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("skim-kept.json")
    }

    /// The hot build relaunches the app with SIGTERM after a Swift change (Scripts/dev.sh). The open shoot is
    /// written down first (the kept marks and view, and bookmarks to the clips chosen), and the next launch, within
    /// 10 minutes, opens the same clips and puts it back, as ⌘R does. A Quit from the menu starts clean.
    private func keepSkimAcrossRelaunch() {
        signal(SIGTERM, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        source.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.saveSkimAndExit() } }
        source.resume()
        skimTermSource = source
        // Every way out says why in the log (I056: a relaunch came up on Open and nothing said which step let go).
        guard let file = Self.skimKeptFile else { LuminaLog.app.notice("skim relaunch: no caches folder"); return }
        guard let data = try? Data(contentsOf: file) else {
            // said by the app showing Video only: the Photos+Video app relaunching on Photos has nothing to say here
            if SetsPage.current == .skim { LuminaLog.app.notice("skim relaunch: no shoot kept by the last run") }
            return
        }
        try? FileManager.default.removeItem(at: file)
        // Relaunched on Photos (both pages in one window): Video's shoot is offered on its Open card instead.
        guard SetsPage.current == .skim else { LuminaLog.app.notice("skim relaunch: on Photos, the kept shoot is left"); return }
        let saved: SkimKeptFile.Shoot
        switch SkimKeptFile.decode(data, now: Date().timeIntervalSince1970) {
        case .failure(let why): LuminaLog.app.notice("skim relaunch: \(why.description, privacy: .public)"); return
        case .success(let s): saved = s
        }
        let kept = saved.kept, marks = saved.bookmarks
        let urls = Self.resolveBookmarks(marks)
        guard !urls.isEmpty || Self.skimSample(kept) else {
            LuminaLog.app.notice("skim relaunch: none of the \(marks.count) clips' bookmarks resolve"); return
        }
        LuminaLog.app.notice("skim: reopening the shoot the last run left (\(urls.count) of \(marks.count) clips)")
        skimURLs = urls.isEmpty ? nil : urls
        skimAddedURLs = Self.resolveBookmarks(saved.added)
        skimNoFolder = saved.noFolder
        skimKept = kept
        skimNote = "Picked up where you were"
        skimRestoring = true
    }
    #endif

    /// The kept shoot to disk (`SkimKeptFile`), saying why when it can't be. `quiet` logs only failures (the 15 s save).
    private static func writeSkimShoot(_ shoot: SkimKeptFile.Shoot, to file: URL, what: String, quiet: Bool) -> Bool {
        let data: Data
        do { data = try SkimKeptFile.encode(shoot) } catch {
            LuminaLog.app.error("skim: the \(what, privacy: .public) can't be written as JSON: \(error.localizedDescription, privacy: .public)"); return false
        }
        let r = SkimKeptFile.write(data, to: file)
        for e in r.errors { LuminaLog.app.error("skim: writing the \(what, privacy: .public) (\(data.count) bytes) was refused: \(e, privacy: .public)") }
        if r.ok, !quiet || !r.errors.isEmpty { LuminaLog.app.notice("skim: the \(what, privacy: .public) is kept (\(data.count) bytes, \(shoot.bookmarks.count) clips)") }
        return r.ok
    }

    nonisolated private static func resolveBookmarks(_ marks: [String]) -> [URL] {
        marks.compactMap { b in
            var stale = false
            guard let d = Data(base64Encoded: b), let u = try? URL(resolvingBookmarkData: d, options: .withSecurityScope, relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
            _ = u.startAccessingSecurityScopedResource()
            return u
        }
    }

    // MARK: The last shoot, offered on Open (LOCAL-CHANGES 288)

    /// The last shoot's marks and view and bookmarks to its clips, kept across a Quit. Open offers it ("Pick up where you
    /// were"); Resume answers the page's file input with these, no panel (`window.luminaSkimResuming`).
    private var skimLastKept: String?
    private var skimLastURLs: [URL]?
    private var skimLastAdded: [URL] = []
    private var skimLastNoFolder = false
    private var skimLastTimer: Timer?
    private var skimLastSaved: String?
    private var skimResignObserver: NSObjectProtocol?
    private static var skimLastFile: URL? {
        #if DEBUG
        if let d = testSupportDir { return d.appendingPathComponent("skim-last.json") }
        #endif
        guard let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("skim-last.json")
    }

    /// At launch: reads the last shoot (unless the hot build is reopening one), then writes it down every 15 s and when the
    /// app leaves the front, whenever it changed.
    private func keepSkimLast() {
        if !skimRestoring, let file = Self.skimLastFile, let data = try? Data(contentsOf: file),
           let saved = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let kept = saved["kept"] as? String,
           let marks = saved["bookmarks"] as? [String] {
            let urls = Self.resolveBookmarks(marks)
            if !urls.isEmpty {
                skimLastKept = kept; skimLastURLs = urls; skimLastAdded = Self.resolveBookmarks((saved["added"] as? [String]) ?? [])
                skimLastNoFolder = (saved["noFolder"] as? Bool) ?? false
                skimLastSaved = kept
            }
        }
        skimLastTimer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.saveSkimLast() } }
        skimResignObserver = NotificationCenter.default.addObserver(forName: NSApplication.didResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.saveSkimLast() }
        }
    }

    private func saveSkimLast() {
        guard let webView, let urls = skimURLs, skimCurtain == nil, let file = Self.skimLastFile else { return }
        webView.evaluateJavaScript("window.luminaSkimKeep ? luminaSkimKeep.take() : null") { [weak self] kept, _ in
            MainActor.assumeIsolated {
                guard let self, let kept = kept as? String, !kept.contains("\"dropped\":true"), kept != self.skimLastSaved else { return }
                let mark = { (u: URL) in try? u.bookmarkData(options: .withSecurityScope, includingResourceValuesForKeys: nil, relativeTo: nil).base64EncodedString() }
                let marks = urls.compactMap(mark), added = self.skimAddedURLs.compactMap(mark)
                guard !marks.isEmpty, Self.writeSkimShoot(.init(kept: kept, bookmarks: marks, added: added, noFolder: self.skimNoFolder, at: Date().timeIntervalSince1970), to: file, what: "last shoot", quiet: true) else { return }
                self.skimLastSaved = kept; self.skimLastKept = kept; self.skimLastURLs = urls; self.skimLastAdded = self.skimAddedURLs; self.skimLastNoFolder = self.skimNoFolder
            }
        }
    }

    /// After a load with nothing reopening: hands the page the last shoot for its Open card (looks every 100 ms for the hook).
    private func offerSkimLast(tries: Int) {
        guard let webView, let kept = skimLastKept, skimLastURLs != nil,
              let arg = try? JSONSerialization.data(withJSONObject: [kept]), let list = String(data: arg, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.luminaSkimKeep && luminaSkimKeep.offer ? luminaSkimKeep.offer(\(list)[0]) : 'wait'") { [weak self] r, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                // Both pages in one window: Video was chosen on Import, so its last shoot opens, with no card to click.
                if (r as? Bool) == true, SetsPage.switchable { self.webView?.evaluateJavaScript("window.luminaSkimKeep && luminaSkimKeep.resume && luminaSkimKeep.resume()", completionHandler: nil); return }
                guard (r as? String) == "wait", tries < Self.skimHookTries else { return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { MainActor.assumeIsolated { self.offerSkimLast(tries: tries + 1) } }
            }
        }
    }

    #if DEBUG
    /// SIGTERM: the open shoot to disk, then exit. At most 4 s; dev.sh waits 5 s before a kill -9. A page that doesn't
    /// answer in time (busy on a loaded Mac) leaves the last shoot written down (`saveSkimLast`, every 15 s) instead.
    private func saveSkimAndExit() {
        guard SetsPage.current == .skim, webView != nil, let file = Self.skimKeptFile else { exit(0) }
        let urls = skimURLs ?? []
        let write = { (kept: String) in
            guard !urls.isEmpty || Self.skimSample(kept) else { LuminaLog.app.notice("skim quit: no clips to keep for the relaunch"); return }
            let mark = { (u: URL) in try? u.bookmarkData(options: .withSecurityScope, includingResourceValuesForKeys: nil, relativeTo: nil).base64EncodedString() }
            let marks = urls.compactMap(mark), added = self.skimAddedURLs.compactMap(mark)
            if marks.count < urls.count { LuminaLog.app.notice("skim quit: \(urls.count - marks.count) of \(urls.count) clips gave no bookmark") }
            _ = Self.writeSkimShoot(.init(kept: kept, bookmarks: marks, added: added, noFolder: self.skimNoFolder, at: Date().timeIntervalSince1970), to: file, what: "shoot for the relaunch", quiet: false)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
            MainActor.assumeIsolated {
                LuminaLog.app.notice("skim: the page did not answer on quit, the last kept shoot goes instead")
                if let last = self.skimLastKept, !last.contains("\"dropped\":true") { write(last) }
                exit(0)
            }
        }
        // The posters the page still holds are saved first (at most 0.6 s), so the relaunched app reads none of them again.
        skimTake { kept in
            if let kept, !kept.contains("\"dropped\":true") { write(kept) }
            else { LuminaLog.app.notice("skim quit: \(kept == nil ? "no shoot open" : "dropped clips", privacy: .public), nothing kept for the relaunch") }
            exit(0)
        }
    }
    #endif

    /// Looks every 100 ms until the page says the shoot is back.
    private func waitForSkimShoot(tries: Int) {
        guard let webView else { return }
        webView.evaluateJavaScript("window.luminaSkimKeep ? luminaSkimKeep.state() : 'done'") { [weak self] state, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                if (state as? String) == "done" || tries > Self.skimHookTries { self.skimReopenURLs = nil; self.lowerSkimCurtain(); return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { MainActor.assumeIsolated { self.waitForSkimShoot(tries: tries + 1) } }
            }
        }
    }

    func toggleZoom() { webView?.evaluateJavaScript("window.__lumina && __lumina.zoom()", completionHandler: nil) }

    /// Window ▸ Fit Beside Finder (⌃⌘F): this window moves into the free space beside Finder's front window and
    /// Finder comes forward, so a drag from Finder has Lumina next to it. Lumina moves only its own window: it reads
    /// where Finder's window is (`SetsBesideFinder`) and cannot move it. With no Finder window on this desktop, or
    /// one that leaves no room, it takes the left of the screen.
    func fitBesideFinder() {
        guard let window = webView?.window, let screen = window.screen ?? NSScreen.main else { return }
        if window.styleMask.contains(.fullScreen) {
            // Out of full screen first; the window is arranged once it is a window again.
            window.toggleFullScreen(nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in MainActor.assumeIsolated { self?.fitBesideFinder() } }
            return
        }
        let visible = screen.visibleFrame
        let frame = SetsBesideFinder.frame(visible: visible, finder: SetsBesideFinder.finderWindow(on: screen))
        window.setFrame(frame, display: true, animate: true)
        NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder").first?.activate()
    }

    /// The folder panel the Folder tile opened beside Lumina, and where Lumina's own window was before.
    private var besidePanel: (panel: NSOpenPanel, frame: NSRect)?

    /// Open's Folder tile (`folderBeside`): `on` true puts Lumina on the left of the screen and its folder panel on
    /// the right, false closes that panel and puts the window back, nil toggles. The folders chosen go the way
    /// dropped ones do (`SetsBridge.dropped`): each joins the open shoot, or opens one. Answers `on`.
    func folderBeside(_ on: Bool?) async -> [String: Any] {
        let want = on ?? (besidePanel == nil)
        if !want {
            besidePanel?.panel.cancel(nil)          // its completion puts the window back
            return ["on": false]
        }
        if besidePanel != nil { return ["on": true] }
        guard let window = webView?.window, let screen = window.screen ?? NSScreen.main else { return ["no": true] }
        guard !window.styleMask.contains(.fullScreen) else { return ["no": true] }      // full screen: the sheet, as before
        let least = max(window.minSize.width, window.contentMinSize.width, SetsWindowSize.minimum(for: .current).width)
        let halves = SetsBesideFinder.halves(visible: screen.visibleFrame, least: least), was = window.frame
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = true
        panel.prompt = "Add"
        panel.message = "Choose folders of photos, video or both. Lumina only reads them."
        panel.directoryURL = bridge.openFolderParent.map { URL(fileURLWithPath: $0) }
        besidePanel = (panel, was)
        (webView as? SetsDropWebView)?.firstClickActs = true
        window.setFrame(halves.lumina, display: true, animate: true)
        panel.begin { [weak self] answer in
            guard let self, let open = self.besidePanel, open.panel === panel else { return }
            self.besidePanel = nil
            (self.webView as? SetsDropWebView)?.firstClickActs = false
            self.webView?.window?.setFrame(open.frame, display: true, animate: true)
            // Lumina keeps the front when its panel goes (the app, not only the window: another app took it).
            NSApp.activate(ignoringOtherApps: true)
            self.webView?.window?.makeKeyAndOrderFront(nil)
            self.webView?.evaluateJavaScript("window.__lumina && __lumina.folderBeside && __lumina.folderBeside(false)", completionHandler: nil)
            if answer == .OK, !panel.urls.isEmpty { self.bridge.dropped(panel.urls) }
        }
        // The panel sizes itself as it opens (its last size, its own minimum): placed now and once it has, and where
        // it will not be as narrow as its place, its right edge stays on the screen.
        let place = { [weak self] in
            guard let self, self.besidePanel?.panel === panel else { return }
            panel.setFrame(halves.panel, display: true)
            if panel.frame.width > halves.panel.width + 1 {
                panel.setFrameOrigin(NSPoint(x: halves.panel.maxX - panel.frame.width, y: halves.panel.minY))
            }
        }
        place()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { place() }
        return ["on": true]
    }

    func reopen(_ id: String) {
        guard !bridge.reopenShelf(id), !bridge.reopen(id: id) else { return }
        // A recent brought over from before the sandbox has no bookmark until its folder is opened once (R1e).
        let imported = bridge.shoots.index().first(where: { $0.id == id }).map { $0.bookmark == nil } ?? false
        say(imported ? SetsEarlierSessions.recentNeedsFolder : "not available · card out or folder moved")
    }

    /// One line in the page's status line.
    private func say(_ line: String) {
        guard let data = try? JSONEncoder().encode(line), let js = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.__lumina && __lumina.say(\(js))", completionHandler: nil)
    }

    /// The page saves and forgets the shoot; then its folder's access is stopped (SetsAccess).
    func closeShoot() {
        // Skim: ⌘W is the page's own Close (it asks first, then goes back to Open).
        if SetsPage.current == .skim {
            if let js = SetsPage.skimKeyScript(for: "closeShoot") { webView?.evaluateJavaScript(js, completionHandler: nil) }
            return
        }
        guard let webView else { bridge.closeShoot(); return }
        webView.evaluateJavaScript("window.__lumina && __lumina.closeShoot()") { [weak self] _, _ in self?.bridge.closeShoot() }
    }

    /// File ▸ Remove Working Files…: Lumina's own session files for the open shoot. Never photos or sidecars.
    func confirmRemoveWorkingFiles() {
        let alert = NSAlert()
        alert.messageText = "Remove Lumina's working files for this shoot?"
        alert.informativeText = "Your decisions for it are forgotten. Photos and sidecars stay where they are."
        alert.addButton(withTitle: "Remove")
        alert.addButton(withTitle: "Cancel")
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        webView?.evaluateJavaScript("window.__lumina && __lumina.removeWorkingFiles()", completionHandler: nil)
    }

    /// How long Quit waits for the page before going ahead without its answer.
    static let unsavedKeepersTimeout: TimeInterval = 2

    /// False when there is no page to ask: no web view yet, or it stopped and was not reloaded.
    var pageCanAnswer: Bool { webView != nil && !pageStopped }

    /// Keepers whose sidecars aren't written yet (Quit asks). 0 when the page doesn't answer
    /// within 2 seconds (hung or dead). `done` is called exactly once, whichever comes first.
    func unsavedKeepers(_ done: @escaping @MainActor (Int) -> Void) {
        guard let webView, !pageStopped else { return done(0) }
        SetsFirstAnswer<Int>.ask(timeout: Self.unsavedKeepersTimeout, fallback: 0, schedule: { after, fire in
            // Common modes: while Quit waits (.terminateLater) the app runs its loop in the modal panel mode.
            RunLoop.main.add(Timer(timeInterval: after, repeats: false) { _ in MainActor.assumeIsolated { fire() } }, forMode: .common)
        }, question: { answer in
            webView.evaluateJavaScript("window.__lumina ? __lumina.unsaved() : 0") { value, _ in
                MainActor.assumeIsolated { answer((value as? NSNumber)?.intValue ?? 0) }
            }
        }, done: done)
    }

    func refreshRecents() {
        SetsMenuModel.shared.recents = bridge.shoots.index().prefix(10).map { SetsMenuModel.Recent(id: $0.id, title: $0.path.hasPrefix("/Volumes/") ? $0.path : ($0.path as NSString).abbreviatingWithTildeInPath) }
    }

    // MARK: SetsChooser (NSOpenPanel)

    func chooseSource(allowsDirectories: Bool) async -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.prompt = "Open"
        panel.message = "Choose a folder of photos, video or both. Lumina only reads it."
        return await run(panel)
    }

    /// Skim's panel: a card, folders, or clips picked one by one. Sony's sidecars come with a folder or a card.
    func chooseClips() async -> [URL]? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = true
        // Clips and their sidecars (Sony writes C0001M01.XML beside C0001.MP4): ⌘A in a clip folder takes both;
        // the page keeps the clips and reads the sidecars, and ignores anything else.
        panel.allowedContentTypes = [.movie, .mpeg4Movie, .quickTimeMovie, .xml] + [UTType(filenameExtension: "mxf"), UTType(filenameExtension: "m4v")].compactMap { $0 }
        panel.prompt = "Open"
        panel.message = "Choose a card, a folder or clips: MP4, MOV, MXF, M4V. Read only."
        guard let window = webView?.window else { return panel.runModal() == .OK ? panel.urls : nil }
        return await withCheckedContinuation { c in
            panel.beginSheetModal(for: window) { c.resume(returning: $0 == .OK ? panel.urls : nil) }
        }
    }

    func chooseDestination(label: String, suggested: URL?, refusal: String?) async -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = "Export here"
        panel.message = refusal ?? (label == "xmp" ? "Choose the folder for the .xmp sidecars." : label == "skim" ? "Choose the folder Skim saves its Final Cut files and cut lists in." : label == "skim-place" ? "Give Lumina access to this drive or folder. Export then shows what is in it and can save there; Lumina only adds the files you save and moves the clips you ask it to." : "Choose where the export goes.")
        if label == "skim" { panel.prompt = "Save Here" }
        if label == "skim-place" { panel.prompt = "Give Access" }
        // Open's drive and folder tiles (filesPlaceAdd): access to read, nothing written. The Save-to dock's Choose… (why: save): a folder kept in Save to.
        if label == "pick-place" { panel.prompt = "Give Access"; panel.message = refusal ?? "Give Lumina access to this drive or folder. It reads the photos in it; nothing is written there unless you save there." }
        if label == "pick-save-place" { panel.prompt = "Save Here"; panel.message = refusal ?? "Choose a folder to save into. Lumina keeps it in Save to." }
        if label == "phone-tether" { panel.prompt = "Copy Here"; panel.message = refusal ?? "Choose the folder for photos copied from the iPhone and from Photos. Each day gets its own folder in it." }
        if label == "skim-luts" {
            panel.prompt = "Give Access"
            panel.message = refusal ?? "Final Cut reads custom LUTs only from its Custom LUTs folder. Give Lumina access to it, and Export puts each clip's look there (under Lumina Skim) for the Custom LUT effect the .fcpxml names."
        }
        if label == "skim-airdrop" {
            panel.prompt = "Watch This Folder"
            panel.message = "Choose the folder AirDrop saves to (Downloads). Clips that arrive there while AirDrop is on join Skim. Lumina only reads them."
        }
        if label == "phone-airdrop" {
            panel.prompt = "Watch This Folder"
            panel.message = "Choose the folder AirDrop saves to (Downloads). RAW photos that arrive there while Lumina is listening show up on the Phone photos page. They stay where they are."
        }
        panel.directoryURL = suggested
        return await run(panel)
    }

    /// Skim's Export with no Save to folder: the save panel, opened beside the shoot. A name already there is
    /// refused in the panel (`panel(_:validate:)`), so the file Skim writes is always a new one.
    func chooseSaveFile(name: String, suggested: URL?) async -> URL? {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        panel.directoryURL = suggested
        panel.prompt = "Save"
        panel.message = name.lowercased().hasSuffix(".fcpxml") ? "Save the Final Cut file. Then File ▸ Import ▸ XML… in Final Cut, or Open in Final Cut in Export." : "Save the list of cut clips."
        panel.delegate = self
        guard let window = webView?.window else { return panel.runModal() == .OK ? panel.url : nil }
        return await withCheckedContinuation { c in
            panel.beginSheetModal(for: window) { c.resume(returning: $0 == .OK ? panel.url : nil) }
        }
    }

    func chooseCard(name: String, at: URL, refusal: String?) async -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = false
        panel.allowsMultipleSelection = false
        panel.prompt = "Sort This Card"
        panel.message = refusal ?? "Choose the card \(name) to let Lumina read it. Lumina only reads it, and remembers this card."
        panel.directoryURL = at
        return await run(panel)
    }

    func chooseCards(at: URL, refusal: String?) async -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = false
        panel.allowsMultipleSelection = false
        panel.prompt = "Let In Any Card"
        panel.message = refusal ?? "Click Let In Any Card. From then on Lumina reads every SD card you put in, without asking. It never writes to one."
        panel.directoryURL = at
        return await run(panel)
    }

    private func run(_ panel: NSOpenPanel) async -> URL? {
        guard let window = webView?.window else { return panel.runModal() == .OK ? panel.url : nil }
        return await withCheckedContinuation { c in
            panel.beginSheetModal(for: window) { c.resume(returning: $0 == .OK ? panel.url : nil) }
        }
    }

    /// Skim's pick (LOCAL-CHANGES 280). After the too-big card's "Open the first 1,500" (`luminaSkimBig.want()`), the
    /// clips kept from the last count, with no panel. Otherwise the panel, then a count of what was picked before WebKit
    /// lists it: a whole drive or a firehose shows the page's card and answers the input with nothing. What WebKit gets is
    /// the clips and their sidecars, never the folder (`skimHand`, LOCAL-CHANGES 298).
    /// `given`: the folders that came from Import (`skimHandoff`), counted the same way with no panel.
    private func skimPick(_ given: [URL]? = nil) async -> [URL]? {
        if given == nil, let held = skimBigHeld, !skimBigForAdd {
            skimBigHeld = nil
            if await skimEval("window.luminaSkimBig ? luminaSkimBig.want() : false") as? Bool == true { skimURLs = held.first; skimAddedURLs = []; skimNoFolder = false; skimOpenedHere(held.first); return await skimHand(held) }
        }
        skimBigHeld = nil
        var chosen = given
        if chosen == nil { chosen = await chooseClips() }
        guard let urls = chosen else { return nil }
        guard let r = await skimCount(urls, room: SkimPickScan.clips) else { return nil }
        if r.tooBig {
            skimBigHeld = r; skimBigForAdd = false
            await skimEval("window.luminaSkimBig && luminaSkimBig.show(\(Self.json(r.json)))")
            return nil
        }
        await skimEval("window.luminaSkimBig && luminaSkimBig.looking(null)")
        skimURLs = urls; skimAddedURLs = []; skimNoFolder = false; skimOpenedHere(urls)
        return r.clips > 0 ? await skimHand(r) : urls
    }

    /// Add clips (LOCAL-CHANGES 297): the same count, against the room the open shoot has left (`luminaSkimBig.room()`).
    /// Past it, the page's card over Skim (`showAdd`); "Add the first N" is answered with the clips that fit, no panel.
    private func skimPickAdd() async -> [URL]? {
        if let held = skimBigHeld, skimBigForAdd {
            skimBigHeld = nil
            if await skimEval("window.luminaSkimBig ? luminaSkimBig.want() : false") as? Bool == true { return await skimAdded(held.picked, held) }
        }
        skimBigHeld = nil
        guard let urls = await chooseClips() else { return nil }
        let room = (await skimEval("window.luminaSkimBig && luminaSkimBig.room ? luminaSkimBig.room() : \(SkimPickScan.clips)") as? Int) ?? SkimPickScan.clips
        guard var r = await skimCount(urls, room: room) else { return nil }
        r.picked = urls
        if r.cut || r.clips > room {
            skimBigHeld = r; skimBigForAdd = true
            await skimEval("window.luminaSkimBig && luminaSkimBig.showAdd && luminaSkimBig.showAdd(\(Self.json(r.json)))")
            return nil
        }
        await skimEval("window.luminaSkimBig && luminaSkimBig.looking(null)")
        return await skimAdded(urls, r)
    }

    /// The shoot's folder for the bridge (Trash, Arrange, the drive line), none for a shoot AirDrop started.
    private func skimOpenedHere(_ urls: [URL]) { bridge.skimOpened(skimNoFolder ? [] : urls) }

    // MARK: Live AirDrop (SkimAirdrop)

    /// Clips that arrived and are waiting for the page's add click (`runOpenPanelWith`), in the order they came.
    private var skimAirdropBatch: [URL] = []
    /// The delivery loop is running.
    private var skimAirdropDelivering = false
    /// When the page last said 'ok': its click is on its way, so it isn't asked again for a few seconds.
    private var skimAirdropAsked: Date?

    /// A batch settled in the watched folder (`bridge.onAirdrop`). It becomes the answer to the page's next add click
    /// first, then the page is asked (its click can reach `runOpenPanelWith` before the ask's completion runs).
    func skimAirdropArrived(_ urls: [URL]) {
        let have = Set(skimAirdropBatch.map(\.path))
        skimAirdropBatch += urls.filter { !have.contains($0.path) }
        guard !skimAirdropDelivering else { return }
        deliverSkimAirdrop(tries: 0)
    }

    /// Asks the page (`luminaSkimAirdrop.arrived(n)`) every 0.5 s while it says 'wait' (opening, a card up, busy) or isn't
    /// there yet; after a minute the clips stay for the next arrival. On 'ok' the page clicks its Add clips input.
    private func deliverSkimAirdrop(tries: Int) {
        guard !skimAirdropBatch.isEmpty, tries < 120 else { skimAirdropDelivering = false; return }
        skimAirdropDelivering = true
        let again = { [weak self] in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { MainActor.assumeIsolated { self?.deliverSkimAirdrop(tries: tries + 1) } }
        }
        // Not on Skim (both pages in one window), or the last 'ok' is still on its way: later.
        if SetsPage.current != .skim || webView == nil || skimCurtain != nil || (skimAirdropAsked.map { Date().timeIntervalSince($0) < 5 } ?? false) { again(); return }
        webView?.evaluateJavaScript("window.luminaSkimAirdrop ? window.luminaSkimAirdrop.arrived(\(skimAirdropBatch.count)) : 'wait'") { [weak self] r, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                switch r as? String {
                case "ok": self.skimAirdropAsked = Date(); self.skimAirdropDelivering = false
                case "wait": again()
                default:
                    // The page turned them down (AirDrop off on its side): they are not offered again.
                    self.skimAirdropBatch = []; self.skimAirdropDelivering = false
                }
            }
        }
    }

    /// The page's add click after an arrival: what Add clips does with picked clips (`skimPickAdd`), with no panel. With no
    /// shoot open the page imports them as a new shoot; that shoot has no folder (`skimNoFolder`), so the watched folder
    /// never becomes the folder Trash, Arrange or the drive line act in.
    private func skimAirdropAdd(_ urls: [URL]) async -> [URL]? {
        let open = (await skimEval("window.luminaSkimKeep ? !!luminaSkimKeep.take() : false") as? Bool) == true
        if open {
            let room = (await skimEval("window.luminaSkimBig && luminaSkimBig.room ? luminaSkimBig.room() : \(SkimPickScan.clips)") as? Int) ?? SkimPickScan.clips
            guard var r = await skimCount(urls, room: room) else { return nil }
            r.picked = urls
            if r.cut || r.clips > room {
                skimBigHeld = r; skimBigForAdd = true
                await skimEval("window.luminaSkimBig && luminaSkimBig.showAdd && luminaSkimBig.showAdd(\(Self.json(r.json)))")
                return nil
            }
            await skimEval("window.luminaSkimBig && luminaSkimBig.looking(null)")
            return await skimAdded(urls, r)
        }
        guard let r = await skimCount(urls, room: SkimPickScan.clips) else { return nil }
        await skimEval("window.luminaSkimBig && luminaSkimBig.looking(null)")
        // more than a shoot holds: the first clips by path, as "Open the first 1,500" would
        let given = r.tooBig ? r.first : urls
        skimURLs = given; skimAddedURLs = []; skimNoFolder = true; skimOpenedHere(given)
        return r.clips > 0 ? await skimHand(r) : given
    }

    /// Clips joining the open shoot: kept for ⌘R, and their places told to the page (window.luminaSkimPicked, what was
    /// picked) so the Final Cut file points at them.
    private func skimAdded(_ picked: [URL], _ r: SkimPickScan.Result) async -> [URL] {
        skimAddedURLs += picked
        _ = await skimPageFlag("(window.luminaSkimPicked = \(Self.json(picked.map(\.path))), true)")
        return r.clips > 0 ? await skimHand(r) : picked
    }

    /// The page is handed the clips and their sidecars, not the folder they are in. Given a folder, WebKit makes a File for
    /// every file inside it on the page's own thread before the page hears anything: 31,000 files held a page still for
    /// 5 s (Chromium, Tests/web/skim-freeze.mjs), and nothing on screen can move meanwhile. Each file's place inside the
    /// folder, which the folder input would have given as webkitRelativePath, goes ahead of it (window.luminaSkimRel).
    private func skimHand(_ r: SkimPickScan.Result) async -> [URL] {
        let list: [[Any]] = zip(r.first, r.rels).map { u, rel in [u.lastPathComponent, (try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0, rel] }
        _ = await skimPageFlag("(window.luminaSkimRel = \(Self.json(list)), true)")
        return r.first
    }

    /// What was picked, counted off the main thread with the page's "Looking through…" line; nil when a newer pick took over.
    private func skimCount(_ urls: [URL], room: Int) async -> SkimPickScan.Result? {
        skimPickStop?.set(); let stop = SkimPickScan.Stop(); skimPickStop = stop
        let name = Self.jsString(SkimPickScan.name(of: urls))
        await skimEval("window.luminaSkimBig && luminaSkimBig.looking(\(name), 0, 0)")
        let wv = webView
        let r = await Task.detached(priority: .userInitiated) {
            SkimPickScan.scan(urls, maxClips: room, progress: { n, c in
                Task { @MainActor in if !stop.isSet { wv?.evaluateJavaScript("window.luminaSkimBig && luminaSkimBig.looking(\(name), \(n), \(c))", completionHandler: nil) } }
            }, stop: { stop.isSet })
        }.value
        return stop.isSet ? nil : r
    }

    nonisolated private static func json(_ o: Any) -> String {
        (try? JSONSerialization.data(withJSONObject: o)).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
    }

    @discardableResult private func skimEval(_ js: String) async -> Any? {
        guard let webView else { return nil }
        return await withCheckedContinuation { c in webView.evaluateJavaScript(js) { v, _ in c.resume(returning: v) } }
    }

    nonisolated private static func jsString(_ s: String) -> String {
        (try? JSONSerialization.data(withJSONObject: [s])).flatMap { String(data: $0, encoding: .utf8) }.map { String($0.dropFirst().dropLast()) } ?? "''"
    }

    // MARK: WKUIDelegate

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        // Skim reads clips through the page's own file input: a card, folders or clips, nothing else of Pick's.
        // The ingest prototype (Debug, LUMINA_PAGE=ingest) takes every file: cards, folders or files, any kind.
        if SetsPage.isIngest {
            Task { @MainActor in
                // The resume (`resumeIngest`): what this run already handed over, no panel.
                if await skimPageFlag("window.luminaIngestResuming === true ? (window.luminaIngestResuming = false, true) : false") {
                    var seen = Set<String>()
                    completionHandler(bridge.ingestRoots.filter { seen.insert($0.standardizedFileURL.path).inserted && FileManager.default.fileExists(atPath: $0.path) })
                    return
                }
                // A card or usual folder opened from the page's own list (`ingestOpen`): already resolved, no panel.
                if let urls = bridge.ingestHost.takeOpening() { bridge.ingestRoots += urls; completionHandler(urls); return }
                let panel = NSOpenPanel()
                panel.canChooseDirectories = true
                panel.canChooseFiles = true
                panel.allowsMultipleSelection = true
                panel.prompt = "Add"
                panel.message = "Choose cards, folders or files. Lumina only reads them."
                // What was chosen is held for Ingest's copy (IngestHost) and for Open in Pick (`ingestRoots`):
                // the page knows files by their relative path only.
                let done: (Bool) -> Void = { [weak self] ok in
                    if ok { self?.bridge.ingestHost.picked(panel.urls); self?.bridge.ingestRoots += panel.urls }
                    completionHandler(ok ? panel.urls : nil)
                }
                guard let window = webView.window else { done(panel.runModal() == .OK); return }
                panel.beginSheetModal(for: window) { done($0 == .OK) }
            }
            return
        }
        if SetsPage.current == .skim {
            // The folder the clips are in is the open shoot's folder for the storage line (drive, Trash).
            // A reload in place answers with the clips that were open, with no panel (reloadSkimKeeping).
            if let urls = skimReopenURLs { skimReopenURLs = nil; skimOpenedHere(skimURLs ?? urls); completionHandler(urls); return }
            if let urls = skimHandoff { skimHandoff = nil; Task { @MainActor in completionHandler(await skimPick(urls)) }; return }
            Task { @MainActor in
                // Resume on Open's card (LOCAL-CHANGES 288): the last shoot's clips from their bookmarks, no panel.
                if await skimPageFlag("window.luminaSkimResuming === true ? (window.luminaSkimResuming = false, true) : false"), let last = skimLastURLs {
                    skimURLs = last; skimAddedURLs = skimLastAdded; skimNoFolder = skimLastNoFolder; skimOpenedHere(last)
                    // counted and handed over as clips, as a pick is (skimHand), so a big folder never holds the page
                    let all = last + skimLastAdded
                    if let r = await skimCount(all, room: SkimPickScan.clips) {
                        await skimEval("window.luminaSkimBig && luminaSkimBig.looking(null)")
                        if r.clips > 0, !r.tooBig { completionHandler(await skimHand(r)); return }
                    }
                    completionHandler(all); return
                }
                // Live AirDrop (the page sets window.luminaSkimAirdropping just before it clicks its Add clips input, after
                // `luminaSkimAirdrop.arrived` said 'ok'): the clips that arrived, no panel, as Add clips takes them.
                if await skimPageFlag("(() => { const a = window.luminaSkimAirdropping; if (!a) return false; window.luminaSkimAirdropping = null; window.luminaSkimAdding = false; return true; })()") {
                    let batch = skimAirdropBatch.filter { FileManager.default.fileExists(atPath: $0.path) }
                    skimAirdropBatch = []; skimAirdropAsked = nil
                    completionHandler(batch.isEmpty ? nil : await skimAirdropAdd(batch)); return
                }
                // Add clips (the page sets window.luminaSkimAdding just before its click): more clips for the open shoot. The
                // page is told where they are (window.luminaSkimPicked, set before it gets the files) so the Final Cut file
                // points at them; the shoot's folder stays as it was.
                if await skimPageFlag("window.luminaSkimAdding === true ? (window.luminaSkimAdding = false, true) : false") {
                    completionHandler(await skimPickAdd()); return
                }
                completionHandler(await skimPick())
            }
            return
        }
        Task { @MainActor in completionHandler(await bridge.openPanel(allowsDirectories: parameters.allowsDirectories)) }
    }

    #if DEBUG
    /// Asks the ingest page to read again what this run handed it (`luminaIngestResume`); its file input is then
    /// answered with those URLs (`runOpenPanelWith`). Run from the app, it counts as the person's click.
    private func resumeIngest(tries: Int) {
        guard let webView else { return }
        webView.evaluateJavaScript("window.luminaIngestResume ? luminaIngestResume() : 'wait'") { [weak self] r, _ in
            MainActor.assumeIsolated {
                guard (r as? String) == "wait", tries < 40 else { return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { MainActor.assumeIsolated { self?.resumeIngest(tries: tries + 1) } }
            }
        }
    }
    #endif

    /// Runs a line of the page's script that answers true or false (false when the page doesn't answer).
    private func skimPageFlag(_ script: String) async -> Bool {
        guard let webView else { return false }
        return await withCheckedContinuation { c in
            webView.evaluateJavaScript(script) { result, _ in c.resume(returning: (result as? Bool) == true) }
        }
    }

    // MARK: Navigation: only our own scheme; downloads go through a save panel

    /// The page is only ever `lumina://`; frames it makes may be about:blank (the CSP allows no
    /// others). Anything else is never loaded here: a link the user clicked to one of the three
    /// destinations `SetsExternalLinks` names (Report a bug, LinkedIn, X) is rebuilt and handed to
    /// their mail app or browser; every other URL is refused (docs/release/TRUST.md I5).
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences) async -> (WKNavigationActionPolicy, WKWebpagePreferences) {
        if action.shouldPerformDownload { return (.download, preferences) }
        guard let url = action.request.url else { return (.cancel, preferences) }
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == SetsSchemeHandler.scheme || scheme == "about" { return (.allow, preferences) }
        if ["blob", "data"].contains(scheme), let frame = action.targetFrame, !frame.isMainFrame { return (.allow, preferences) }
        switch SetsExternalLinks.verdict(for: url, userClicked: action.navigationType == .linkActivated) {
        case .external(let safe):
            NSWorkspace.shared.open(safe)
        case .refuse(let why):
            LuminaLog.app.error("navigation refused (\(why, privacy: .public)): \(url.absoluteString, privacy: .private)")
        case .inPage:
            break
        }
        return (.cancel, preferences)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    /// The page's downloads (its debug "lumina-golden.json"; the browser-only xmp zip never runs in
    /// the app) go where the user puts them in a save panel, never straight into ~/Downloads: the
    /// sandboxed app has no Downloads entitlement, and the page doesn't get to pick a place (R1d,
    /// THREAT-MODEL T11). The panel's grant covers exactly the file chosen. A file already there is
    /// not replaced (no room for a .lumina-bak beside it in the sandbox): the panel asks for another name.
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = Self.safeDownloadName(suggestedFilename)
        panel.canCreateDirectories = true
        panel.delegate = self
        guard let window = webView?.window else { return panel.runModal() == .OK ? panel.url : nil }
        return await withCheckedContinuation { c in
            panel.beginSheetModal(for: window) { c.resume(returning: $0 == .OK ? panel.url : nil) }
        }
    }

    /// The page's suggested name as one plain file name: no folders, no leading dot, no control
    /// characters, at most 128 characters.
    nonisolated static func safeDownloadName(_ suggested: String) -> String {
        let last = suggested.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? ""
        var name = String(String.UnicodeScalarView(last.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) && $0 != ":" }))
        while let f = name.first, f == "." || f.isWhitespace { name.removeFirst() }
        name = String(name.prefix(128)).trimmingCharacters(in: .whitespaces)
        return name.isEmpty ? "lumina-download" : name
    }

    /// The download's save panel: an existing file is refused (WKDownload would fail on it, and
    /// replacing it would leave no .lumina-bak).
    func panel(_ sender: Any, validate url: URL) throws {
        guard FileManager.default.fileExists(atPath: url.path) else { return }
        throw NSError(domain: NSCocoaErrorDomain, code: NSFileWriteFileExistsError, userInfo: [NSFilePathErrorKey: url.path, NSURLErrorKey: url])
    }

    // MARK: Sessions from before the sandbox (R1e)

    /// Launch, once: while this store has never been used and the question was never answered,
    /// offer to bring over the sessions of the build before the sandbox. Never under XCTest (the
    /// logic tests are hosted in the app). A sheet on the window, so nothing blocks the launch; no
    /// window within 10 s means no question this time.
    private func offerEarlierSessions() {
        guard !SetsEarlierSessions.underTest, bridge.shoots.offersImport else { return }
        Task { @MainActor in
            for _ in 0..<40 {
                if let window = webView?.window { askAboutEarlierSessions(on: window); return }
                try? await Task.sleep(nanoseconds: 250_000_000)
            }
        }
    }

    private func askAboutEarlierSessions(on window: NSWindow) {
        let alert = NSAlert()
        alert.messageText = SetsEarlierSessions.message
        alert.informativeText = SetsEarlierSessions.detail
        alert.addButton(withTitle: SetsEarlierSessions.choose)
        alert.addButton(withTitle: SetsEarlierSessions.notNow)
        alert.beginSheetModal(for: window) { [weak self] response in
            MainActor.assumeIsolated {
                guard let self else { return }
                if response == .alertFirstButtonReturn { self.bringOverEarlierSessions() }
                else { try? self.bridge.shoots.markImportAsked() }      // Not Now: never asked again by itself
            }
        }
    }

    /// The folder panel on the earlier build's support folder, then the import
    /// (`SetsShootStore.importStore`, which only reads that folder). A pick without
    /// `shoots/index.json` is refused in the panel's own message and the panel asks again; Cancel
    /// leaves everything as it was (the launch question comes back next time). The panel's grant
    /// is all the access there is: no bookmark to that folder is kept.
    func bringOverEarlierSessions() {
        Task { @MainActor in
            var refusal: String?
            while true {
                let panel = NSOpenPanel()
                panel.canChooseDirectories = true
                panel.canChooseFiles = false
                panel.canCreateDirectories = false
                panel.allowsMultipleSelection = false
                panel.prompt = SetsEarlierSessions.panelPrompt
                panel.message = refusal ?? SetsEarlierSessions.panelMessage
                panel.directoryURL = SetsEarlierSessions.earlierSupportDir
                guard let picked = await run(panel) else { return }
                let store = bridge.shoots
                // Off the main thread: a store can hold many sessions of several megabytes.
                let (imported, failure) = await Task.detached(priority: .userInitiated) { () -> (SetsShootStore.ImportResult?, String?) in
                    guard let old = SetsShootStore.earlierStore(in: picked) else { return (nil, nil) }
                    do { return (try store.importStore(from: old), nil) } catch { return (nil, "\(error)") }
                }.value
                if let failure {
                    LuminaLog.app.error("earlier sessions not brought over: \(failure, privacy: .private)")
                    say(SetsEarlierSessions.failed(failure))
                    return
                }
                guard let result = imported else { refusal = SetsEarlierSessions.panelRefusal; continue }
                let skipped = result.skipped.map { "\($0.key.rawValue) \($0.value)" }.sorted().joined(separator: ", ")
                LuminaLog.app.notice("earlier sessions: \(result.sessions, privacy: .public) sessions, \(result.headers, privacy: .public) headers, \(result.recents, privacy: .public) recents brought over; \(result.alreadyHere, privacy: .public) already here, \(result.keptNewer, privacy: .public) kept as they are here; skipped \(skipped, privacy: .public)")
                try? bridge.shoots.markImportAsked()
                refreshRecents()
                webView?.evaluateJavaScript("window.__lumina && __lumina.recents()", completionHandler: nil)
                say(result.statusLine)
                return
            }
        }
    }

    // MARK: The page stopped (crash or memory)

    private var reloadPolicy = SetsReloadPolicy()
    /// The page stopped and was not reloaded: the alert is up, or was answered with Quit.
    private(set) var pageStopped = false

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard !pageStopped else { return }
        switch reloadPolicy.pageStopped() {
        case .reload:
            // Reload so the window never stays blank.
            webView.load(URLRequest(url: SetsSchemeHandler.pageURL))
        case .ask:
            // It keeps stopping (a file that kills the page would loop forever): ask, once.
            let (limit, secs) = (reloadPolicy.limit, reloadPolicy.window)
            LuminaLog.app.fault("the page stopped again after \(limit, privacy: .public) reloads in \(secs, format: .fixed(precision: 0), privacy: .public) s; not reloading")
            pageStopped = true
            askAboutStoppedPage(webView)
        }
    }

    /// Decisions are already on disk (the bridge's `saveSession`), so both answers are safe.
    private func askAboutStoppedPage(_ webView: WKWebView) {
        let alert = NSAlert()
        alert.messageText = SetsPageStoppedAlert.message
        alert.informativeText = SetsPageStoppedAlert.detail(limit: reloadPolicy.limit)
        alert.addButton(withTitle: SetsPageStoppedAlert.tryAgain)
        alert.addButton(withTitle: SetsPageStoppedAlert.quit)
        let answered: (NSApplication.ModalResponse) -> Void = { [weak self, weak webView] response in
            MainActor.assumeIsolated {
                guard response == .alertFirstButtonReturn else { NSApp.terminate(nil); return }
                guard let self else { return }
                self.reloadPolicy.reset()
                self.pageStopped = false
                webView?.load(URLRequest(url: SetsSchemeHandler.pageURL))
            }
        }
        // Not a modal loop inside WebKit's callback: a sheet on the window, or the next turn of the loop.
        if let window = webView.window {
            alert.beginSheetModal(for: window, completionHandler: answered)
        } else {
            DispatchQueue.main.async { answered(alert.runModal()) }
        }
    }
}

extension WKWebView {
    /// The Lumina page again, and every file it loads read again too, not only the page itself
    /// (`reloadFromOrigin`): a new page must never run with a script left over from the page before.
    func reloadPageFresh() {
        if url == SetsSchemeHandler.pageURL { reloadFromOrigin(); return }
        load(URLRequest(url: SetsSchemeHandler.pageURL, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData))
    }
}

/// The view SwiftUI sizes to the window. The web view is added after the first layout, so it is
/// pinned to these bounds whenever they change. The Edit canvas is a sibling and keeps the frame
/// the page measured for it.
final class SetsHostView: NSView {
    weak var webView: NSView?

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        stretchWebView()
    }

    override func layout() {
        super.layout()
        stretchWebView()
    }

    func stretchWebView() {
        guard let webView, webView.frame != bounds else { return }
        webView.frame = bounds
    }

    // Esc the page did not take (nothing left to close in it) comes up the responder chain from the web view.
    // Left to the window, it closes it, and the last window closed quits the app. Esc stops here.
    override func keyDown(with event: NSEvent) {
        if event.keyCode == 53 { return }
        super.keyDown(with: event)
    }

    override func cancelOperation(_ sender: Any?) {}
}

/// What the page can't see of a trackpad or a mouse (AGENTS.md: native only where the page can't): the
/// trackpad's smart zoom (two-finger double tap), which WebKit keeps for its own zoom (off here), and a
/// mouse's back and forward buttons (buttons 3 and 4), which WebKit hands the page as a middle click.
/// Each goes to the page's `luminaGesture`: 'smart' is a double-click where the pointer is, 'back' is esc;
/// forward does nothing. Only events in the web view's window, over the web view, are taken.
final class SetsInputMonitor {
    private let token: Any?

    @MainActor init(webView: WKWebView) {
        token = NSEvent.addLocalMonitorForEvents(matching: [.smartMagnify, .otherMouseDown, .otherMouseUp]) { [weak webView] event in
            let type = event.type, button = event.buttonNumber, at = event.locationInWindow, win = event.window
            let take = MainActor.assumeIsolated { () -> Bool in
                guard let webView, let window = webView.window, win === window,
                      webView.bounds.contains(webView.convert(at, from: nil)) else { return false }
                if type == .smartMagnify {
                    webView.evaluateJavaScript("window.luminaGesture && luminaGesture('smart')", completionHandler: nil)
                    return true
                }
                guard button == 3 || button == 4 else { return false }
                if type == .otherMouseUp, button == 3 { webView.evaluateJavaScript("window.luminaGesture && luminaGesture('back')", completionHandler: nil) }
                return true
            }
            return take ? nil : event
        }
    }

    deinit { if let token { NSEvent.removeMonitor(token) } }
}

/// The Skim dev app's refresh badge: shown over the page, never in the way of a click on it.
final class SkimBadgeView: NSView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

/// Window sizes: opens at the reference size (1440×900, PARITY.md); minimum 1024×700 (ADDENDUM-1 §4).
/// Skim narrows to a phone's width (360×560): its page lays itself out for a phone below 640 px.
enum SetsWindowSize {
    static let initial = CGSize(width: 1440, height: 900)
    static let minimum = CGSize(width: 1024, height: 700)
    static let phone = CGSize(width: 360, height: 560)

    /// The smallest window for a page.
    static func minimum(for page: SetsPage) -> CGSize { page == .skim ? phone : minimum }

    /// What the page answers for a window offer. A finite offer is the window's content size, so
    /// enlarging the window enlarges the page, and it is never below the page's minimum. No offer,
    /// or an unbounded one, is the size the window opens at.
    static func filled(width: CGFloat?, height: CGFloat?, page: SetsPage = .current) -> CGSize {
        let floor = minimum(for: page)
        return CGSize(width: axis(width, ideal: initial.width, minimum: floor.width),
                      height: axis(height, ideal: initial.height, minimum: floor.height))
    }

    private static func axis(_ proposed: CGFloat?, ideal: CGFloat, minimum: CGFloat) -> CGFloat {
        guard let proposed, proposed.isFinite else { return ideal }
        return max(proposed, minimum)
    }
}

