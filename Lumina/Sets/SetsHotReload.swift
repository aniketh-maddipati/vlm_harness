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
            if (u.outcome == "relaunched" || u.outcome == "launched") && Date().timeIntervalSince1970 - u.at < 120 {
                pending = (Self.line(u), Date().addingTimeInterval(60))
            }
        }
        // The next turn of the loop: "ready" is told from inside the page's own message, before its answer.
        bridge.onEvent = { [weak self] event in
            guard event == "ready" else { return }
            LuminaLog.app.notice("hot reload: the page is ready")
            DispatchQueue.main.async {
                resume()
                MainActor.assumeIsolated { self?.showPending() }
            }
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
        default: return "updated · \(u.sha) · \(u.subject)"
        }
    }

    private func lookUpdate() {
        guard let u = Self.readUpdate(root), u.id != updateSeen else { return }
        updateSeen = u.id
        let asked = pokedAt.map { Date().timeIntervalSince($0) < 180 } ?? false
        let text = Self.line(u)
        LuminaLog.app.notice("hot reload: watcher says \(u.outcome, privacy: .public) \(u.sha, privacy: .public)")
        switch u.outcome {
        case "reloaded":
            // The page files changed too: the reload is under way or done. Said now, and again once the page is ready.
            pokedAt = nil
            pending = (text, Date().addingTimeInterval(8))
            notify?(text)
        case "nothing", "skipped":
            guard asked else { return }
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

    private func showPending() {
        guard let p = pending else { return }
        pending = nil
        if Date() < p.until { notify?(p.text) }
    }

    /// Update Now: the watcher builds hot/dev at once and says what it did (lookUpdate). With no watcher, after 20 s, the
    /// page reloads anyway.
    func updateNow() {
        let asked = Date()
        pokedAt = asked
        notify_post(Self.updateNowName)
        notify?("updating…")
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
#endif
