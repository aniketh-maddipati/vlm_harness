#if DEBUG
import CryptoKit
import Foundation
import notify
import WebKit

/// The dev app's hot reload (Scripts/dev.sh, `LUMINA_HOT=1`). Debug builds only: the Release
/// build has none of this, and the probe and the tests never set the variable.
///
/// A build that changed only the page files or plumbing.js copies them into the running app's
/// bundle. This sees them change, swaps the plumbing user script, reloads the page, and opens the
/// shoot that was open again when the page says it is ready (a launch stays on Open, so a relaunch after a
/// Swift change lands in the same shoot). A build that changed Swift relaunches the app: dev.sh.
///
/// The files are compared by content, not by date: Scripts/dev-skim.sh copies a page edit straight
/// into the running app (a reload in under a second), and the build that follows copies the same
/// bytes again, which must not reload a second time. Skim has no plumbing (`plumbing` nil).
///
/// Refreshes said on screen: dev.sh --watch writes what each build did to `lumina-dev-update.json` beside the page files
/// (updated, nothing, skipped, failed, relaunched); this shows it as one line ("updated · <sha8> · <subject>"), after the
/// reload or, for a relaunch, once the new page is ready. Update Now (⇧⌘R) posts `com.lumina.dev.updateNow`, which the
/// watcher waits on: it builds at once, and "nothing changed" reloads the page here ("up to date · <sha8>").
@MainActor
final class SetsHotReload {
    static var isOn: Bool { ProcessInfo.processInfo.environment["LUMINA_HOT"] == "1" }

    static let files = SetsSchemeHandler.pageFiles + SetsSchemeHandler.vendorFiles + ["plumbing.js"]

    private let root: URL
    private weak var webView: WKWebView?
    private weak var bridge: SetsBridge?
    private var plumbing: String?
    /// The files as last looked at, and as the page on screen was loaded from.
    private var seen: String
    private var applied: String
    private var timer: Timer?
    /// Skim's reload, which keeps the open shoot (SetsWindowController.reloadSkimKeeping). Nil: a plain reload.
    var reloadPage: (@MainActor () -> Void)?
    /// One line on screen (the window: Pick's page notice, Skim's badge).
    var notify: (@MainActor (String) -> Void)?
    /// Skim's reload with its badge saying `note` (true); false: not on Skim, a plain reload with the note once ready.
    var reloadWithNote: (@MainActor (String) -> Bool)?
    /// The quiet "updating" line (the window's SetsDevBusyView): its text, or nil to take it away. Set once; it is told
    /// the state at once (a relaunched app shows it before its page is drawn).
    var busy: (@MainActor (String?) -> Void)? { didSet { shown = "-"; applyBusy() } }
    private var busyState = DevBusy()
    private var shown: String? = "-"
    private var pokeToken: Int32 = 0

    static let updateFile = "lumina-dev-update.json"
    static let updateNowName = "com.lumina.dev.updateNow"
    /// The last update record looked at, a line waiting for the next "ready", and when Update Now was asked for.
    private var updateSeen = ""
    private var pending: (text: String, until: Date)?
    private var pokedAt: Date?

    init(root: URL, webView: WKWebView, bridge: SetsBridge, plumbing: String?, resume: @escaping @MainActor () -> Void) {
        self.root = root
        self.webView = webView
        self.bridge = bridge
        self.plumbing = plumbing
        seen = Self.stamp(root)
        applied = seen
        // A relaunch by the watcher: its line waits for this page to be ready.
        if let u = Self.readUpdate(root) {
            updateSeen = u.id
            if Self.isRelaunch(u) {
                pending = (Self.line(u), Date().addingTimeInterval(60))
                busyState.relaunched(u, now: Date())
            }
        }
        // The next turn of the loop: "ready" is told from inside the page's own message, before its answer.
        bridge.onEvent = { [weak self] event in
            guard event == "ready" else { return }
            LuminaLog.app.notice("hot reload: the page is ready")
            DispatchQueue.main.async {
                resume()
                MainActor.assumeIsolated { self?.showPending(); self?.drawn() }
            }
        }
        // Update Now from anywhere (this app's ⇧⌘R posts it too; `notifyutil -p com.lumina.dev.updateNow` from a shell):
        // the line shows at once, before the watcher has answered.
        notify_register_dispatch(Self.updateNowName, &pokeToken, .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.poked() }
        }
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.look() } }
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    /// What every file the page is made of holds (a missing file reads as "-"). About 1 MB four
    /// times a second, Debug only.
    static func stamp(_ root: URL) -> String {
        files.map { name in
            guard let d = try? Data(contentsOf: root.appendingPathComponent(name)) else { return "-" }
            return SHA256.hash(data: d).description
        }.joined(separator: "|")
    }

    private func look() {
        lookUpdate()
        if busyState.tick(Date()) { applyBusy() }
        let now = Self.stamp(root)
        // A build is still copying: wait until two looks agree.
        guard now == seen else { seen = now; return }
        guard now != applied, let webView else { return }
        applied = now
        if let plumbing, let fresh = try? String(contentsOf: root.appendingPathComponent("plumbing.js"), encoding: .utf8), fresh != plumbing {
            // User scripts can't be replaced one at a time: the same list again, in order, with the new plumbing.
            let ucc = webView.configuration.userContentController
            // A copy of our own: WebKit hands out its live list, which removeAllUserScripts empties.
            let scripts = ucc.userScripts.map { $0 }
            ucc.removeAllUserScripts()
            for s in scripts {
                ucc.addUserScript(s.source == plumbing ? WKUserScript(source: fresh, injectionTime: s.injectionTime, forMainFrameOnly: s.isForMainFrameOnly) : s)
            }
            self.plumbing = fresh
        }
        LuminaLog.app.notice("hot reload: the page files changed")
        bridge?.canvas?.leave()
        if let reloadPage { reloadPage(); return }
        webView.reloadPageFresh()
    }

    // MARK: what the watcher did (lumina-dev-update.json)

    struct Update { let id, outcome, sha, subject, error: String; let poke: Bool; let at: Double }

    /// This app was started by the watcher's relaunch (a record younger than 2 minutes).
    static func isRelaunch(_ u: Update) -> Bool {
        (u.outcome == "relaunched" || u.outcome == "launched") && Date().timeIntervalSince1970 - u.at < DevBusy.limit
    }

    /// The line a relaunched window shows from its first frame, before its web view exists (WebKit's processes can take
    /// seconds to start): nil when this launch was not the watcher's.
    static func relaunchLine(_ root: URL) -> String? {
        guard isOn, let u = readUpdate(root), isRelaunch(u) else { return nil }
        var b = DevBusy(); b.relaunched(u, now: Date())
        return b.text
    }

    static func readUpdate(_ root: URL) -> Update? {
        guard let d = try? Data(contentsOf: root.appendingPathComponent(updateFile)),
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let id = j["id"] as? String else { return nil }
        return Update(id: id, outcome: j["outcome"] as? String ?? "", sha: j["sha"] as? String ?? "?",
                      subject: j["subject"] as? String ?? "", error: j["error"] as? String ?? "",
                      poke: !((j["poke"] as? String) ?? "").isEmpty, at: j["at"] as? Double ?? 0)
    }

    static func line(_ u: Update) -> String {
        switch u.outcome {
        case "failed": return "update failed · \(u.sha) · \(u.error.isEmpty ? "see build.log" : u.error)"
        case "nothing", "skipped": return "up to date · \(u.sha)"
        case "ready": return "update ready · \(u.sha) · ⇧⌘R"      // Skim's gate holds it while the owner works in front
        default: return "updated · \(u.sha) · \(u.subject)"
        }
    }

    private func lookUpdate() {
        guard let u = Self.readUpdate(root), u.id != updateSeen else { return }
        updateSeen = u.id
        let asked = pokedAt.map { Date().timeIntervalSince($0) < 180 } ?? false
        let text = Self.line(u)
        LuminaLog.app.notice("hot reload: watcher says \(u.outcome, privacy: .public) \(u.sha, privacy: .public)")
        busyState.record(u, asked: asked || u.poke, now: Date())
        applyBusy()
        switch u.outcome {
        case "building":
            pokedAt = nil                   // a watcher or gate answered: no fallback reload under a long build
        case "ready":
            notify?(text)                   // an update waits; ⇧⌘R applies it (no reload here)
        case "reloaded":
            // The page files changed too: the reload is under way or done. Said now, and again once the page is ready.
            pokedAt = nil
            pending = (text, Date().addingTimeInterval(8))
            notify?(text)
        case "nothing", "skipped":
            guard asked || u.poke else { return }
            pokedAt = nil
            reloadNow(saying: text)
        case "failed":
            pokedAt = nil
            notify?(text)
        default:
            break            // launched / relaunched: this app is about to be replaced; the new one says it
        }
    }

    /// The page again from the app's files, the open shoot back (Pick: `resume` on ready; Skim: its own reload).
    private func reloadNow(saying text: String) {
        bridge?.canvas?.leave()
        if reloadWithNote?(text) == true { return }
        pending = (text, Date().addingTimeInterval(20))
        if let reloadPage { reloadPage(); return }
        webView?.reloadPageFresh()
    }

    /// The page is drawn again (Pick: its "ready"; Skim: the navigation finished): the line goes.
    func drawn() {
        busyState.drawn()
        applyBusy()
    }

    private func applyBusy() {
        let text = busyState.text
        guard text != shown, let busy else { return }
        shown = text
        LuminaLog.app.notice("dev busy: \(text ?? "off", privacy: .public)")
        busy(text)
    }

    private func showPending() {
        guard let p = pending else { return }
        pending = nil
        if Date() < p.until { notify?(p.text) }
    }

    /// Update Now: the watcher builds hot/dev at once and says what it did (lookUpdate). With no watcher, after 20 s, the
    /// page reloads anyway.
    func updateNow() {
        poked()
        notify_post(Self.updateNowName)
    }

    /// Update Now asked for (here or by the notification): the line at once, and a reload if no watcher answers.
    private func poked() {
        if let p = pokedAt, Date().timeIntervalSince(p) < 1 { return }      // our own post coming back
        let asked = Date()
        pokedAt = asked
        busyState.poke(asked)
        applyBusy()
        LuminaLog.app.notice("hot reload: Update Now")
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
            MainActor.assumeIsolated {
                guard let self, self.pokedAt == asked else { return }
                self.pokedAt = nil
                self.reloadNow(saying: "no dev watcher answered · page reloaded")
            }
        }
    }
}

import AppKit
import QuartzCore

/// The dev app's quiet "updating" line (Debug only): a thin indeterminate bar along the top of the window and a small
/// "updating · <sha8>" under its right end. Pixels only: it takes no clicks and never covers the page's controls.
final class SetsDevBusyView: NSView {
    private let track = CALayer()
    private let run = CALayer()
    private let label = NSTextField(labelWithString: "")
    private var laidWidth: CGFloat = -1
    private var laidEdge: CGFloat = -1

    var text: String {
        get { label.stringValue }
        set { label.stringValue = newValue; needsLayout = true }
    }

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        let tint = NSColor(calibratedWhite: 1, alpha: 1)
        track.backgroundColor = tint.withAlphaComponent(0.08).cgColor
        run.backgroundColor = tint.withAlphaComponent(0.55).cgColor
        run.cornerRadius = 1
        layer?.addSublayer(track)
        layer?.addSublayer(run)
        label.font = .monospacedDigitSystemFont(ofSize: 10.5, weight: .regular)
        label.textColor = tint.withAlphaComponent(0.55)
        label.alignment = .right
        addSubview(label)
    }

    required init?(coder: NSCoder) { nil }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); needsLayout = true }

    override func layout() {
        super.layout()
        // The title bar's height over this view (the window's content runs under it): the line runs along its bottom
        // edge, just above the page, and the words sit in the title bar on the right.
        let topInset = window.map { max(0, bounds.height - $0.contentLayoutRect.height) } ?? 0
        let w = bounds.width, top = bounds.height, edge = top - topInset
        CATransaction.begin(); CATransaction.setDisableActions(true)
        track.frame = CGRect(x: 0, y: edge - 2, width: w, height: 2)
        let seg = max(80, w * 0.22)
        run.bounds = CGRect(x: 0, y: 0, width: seg, height: 2)
        run.position = CGPoint(x: -seg / 2, y: edge - 1)
        CATransaction.commit()
        label.sizeToFit()
        let h = label.frame.height
        label.frame.origin = CGPoint(x: w - label.frame.width - 14, y: topInset > h ? top - topInset / 2 - h / 2 : edge - h - 8)
        guard w != laidWidth || edge != laidEdge else { return }
        laidWidth = w; laidEdge = edge
        let a = CABasicAnimation(keyPath: "position.x")
        a.fromValue = -seg / 2
        a.toValue = w + seg / 2
        a.duration = 1.4
        a.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        a.repeatCount = .infinity
        run.add(a, forKey: "run")
    }
}

/// What the dev app's quiet "updating" line says, from Update Now or a build the watcher started until the page is
/// drawn again. Pure (SetsDevBusyTests); SetsHotReload feeds it and shows `text`.
struct DevBusy: Equatable {
    private(set) var text: String?
    private(set) var since: Date?
    /// Never longer than this: a watcher that died mid-build must not leave the line up.
    static let limit: TimeInterval = 120

    mutating func poke(_ now: Date) {
        if text == nil { text = "updating…" }
        since = now
    }

    /// A watcher record. building: the line, with the sha. reloaded / launched / relaunched: the page is coming back,
    /// the line stays as it is (it may be gone already, the page drawn first). nothing / skipped: asked for, the page
    /// reloads and the line stays; not asked for, it goes. failed: it goes (the notice says why).
    mutating func record(_ u: SetsHotReload.Update, asked: Bool, now: Date) {
        switch u.outcome {
        case "building":
            text = "updating · \(u.sha)"; since = now
        case "nothing", "skipped":
            if asked { text = "updating · \(u.sha)"; since = now } else { clear() }
        case "failed":
            clear()
        default:
            break
        }
    }

    /// A new app started by the watcher's relaunch: the line until its page is drawn.
    mutating func relaunched(_ u: SetsHotReload.Update, now: Date) {
        text = "updating · \(u.sha)"; since = now
    }

    mutating func drawn() { clear() }

    /// True when the line was taken away for being up too long.
    mutating func tick(_ now: Date) -> Bool {
        guard let s = since, now.timeIntervalSince(s) > Self.limit else { return false }
        clear()
        return true
    }

    mutating func clear() { text = nil; since = nil }
}
#endif
