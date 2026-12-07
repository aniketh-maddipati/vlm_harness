import AppKit
import SwiftUI

/// Lumina is the Claude Design page (design/handoff/lumina-cull), shipped unchanged inside a native
/// window. See AGENTS.md: the design folder is the authority; this app only supplies the Mac plumbing.
@main
struct LuminaApp: App {
    @NSApplicationDelegateAdaptor(LuminaAppDelegate.self) private var delegate
    @ObservedObject private var menu = SetsMenuModel.shared

    var body: some Scene {
        WindowGroup {
            SetsRootView()
                .frame(minWidth: SetsWindowSize.minimum(for: menu.page).width, minHeight: SetsWindowSize.minimum(for: menu.page).height)
                .ignoresSafeArea()
        }
        .defaultSize(SetsWindowSize.initial)
        .commands { LuminaCommands(menu: menu) }
    }
}

/// The menu bar (design/handoff/lumina-cull/BRIDGE.md, "MENUS (v7)"). Every item reaches the page through
/// `window.luminaCommand(name)`, which presses the key the page already handles. Items whose
/// shortcut is a plain key (P, F, Space, Z, …) carry no key equivalent here: a menu would take
/// those keys before the page and break hold-to-show and key repeat. The page keeps handling them.
struct LuminaCommands: Commands {
    @ObservedObject var menu: SetsMenuModel

    private func send(_ name: String) { SetsMenuModel.command(name) }

    var body: some Commands {
        CommandGroup(replacing: .appInfo) {
            Button("About Lumina") { SetsMenuModel.showAbout() }
            #if DEBUG
            Button("Update Now (Dev)") { SetsMenuModel.updateNow() }
            #else
            // Testers update through TestFlight (owner 2026-12-03): this only opens the public link, after a click.
            if SetsPage.current != .skim, let updates = SetsExternalLinks.updates {
                Button("Check for Updates…") { SetsMenuModel.openLink(updates.absoluteString) }
            }
            #endif
        }
        CommandGroup(replacing: .appSettings) {
            Button("Settings…") { send("settings") }.keyboardShortcut(",", modifiers: .command)
            Button("Show Tour") { send("tour") }
        }
        CommandGroup(replacing: .newItem) {
            Button("Open…") { send("open") }.keyboardShortcut("o", modifiers: .command)
            Menu("Open Recent") {
                ForEach(menu.recents) { r in
                    Button(r.title) { SetsMenuModel.reopen(r.id) }
                }
            }
            .disabled(menu.recents.isEmpty)
        }
        CommandGroup(after: .newItem) {
            Button("Add from Phone…") { send("phone") }
        }
        CommandGroup(replacing: .saveItem) {
            Button("Close Shoot") { SetsMenuModel.closeShoot() }.keyboardShortcut("w", modifiers: .command)
            // ⌘S: Save where you are (the selection, the open stack or view, else the row): ratings and labels only.
            Button("Save") { send("save") }.keyboardShortcut("s", modifiers: .command)
            // ⌘R is Show in Finder on Pick; on Skim (the dev app) it reloads the page, after the latest shared branch.
            // While the page shows an error, ⌘R reloads it on either page (SetsWindowController.pageError).
            if menu.pageError {
                Button("Reload Page") { SetsMenuModel.reloadPage() }.keyboardShortcut("r", modifiers: .command)
            } else {
                Button(menu.page == .skim ? "Reload Page" : "Show in Finder") { send(menu.page == .skim ? "reload" : "finder") }.keyboardShortcut("r", modifiers: .command)
            }
            #if DEBUG
            // The dev app only, Photos and Video: the hot build's watcher builds hot/dev now, then the page reloads or the
            // app relaunches and says "updated · <sha8> · <subject>" ("up to date · <sha8>" when nothing changed), the open
            // shoot back on a reload (SetsHotReload.updateNow). ⌘R is Show in Finder on Pick, so this one is ⇧⌘R.
            if !menu.pageError {
                Button("Update Now") { SetsMenuModel.updateNow() }.keyboardShortcut("r", modifiers: [.command, .shift])
            }
            // The dev app only: what lumina.query answers about the open shoot (SetsQueryList), over the page's right edge.
            if menu.page != .skim && !menu.pageError {
                Button("Signals List") { send("signalsList") }.keyboardShortcut("l", modifiers: [.command, .control])
            }
            // The dev app only: the last ask was wrong (the ask log's one manual label, 2026-12-03); the page asks what was meant.
            if menu.page != .skim && !menu.pageError {
                Button("Last Ask Was Wrong…") { send("askWrong") }.keyboardShortcut("/", modifiers: [.command, .option])   // ⌥⌘/: macOS keeps ⇧⌘/ for Help (live loop on ccbb80ac)
            }
            // The dev app only: what lumina.query answers about the open shoot (SetsQueryList), over the page's right edge.
            if menu.page != .skim && !menu.pageError {
                Button("Signals List") { send("signalsList") }.keyboardShortcut("l", modifiers: [.command, .control])
            }
            #endif
            // ⌥⌘R: Handoff's file view shows the row selected there in Finder (Prompt 27); on the other steps, the same as ⌘R.
            if menu.page != .skim {
                Button("Show Selection in Finder") { send("finderSel") }.keyboardShortcut("r", modifiers: [.command, .option])
            }
            Divider()
            Button("Remove Working Files…") { SetsMenuModel.removeWorkingFiles() }
        }
        // Undo / Redo / Copy / Paste are Edit's own while Edit is the active step (plumbing routes them).
        CommandGroup(replacing: .undoRedo) {
            Button("Undo") { send("undo") }.keyboardShortcut("z", modifiers: .command)
            Button("Redo") { send("redo") }.keyboardShortcut("z", modifiers: [.command, .shift])
        }
        // No ⌘C / ⌘V key equivalents: a menu would take them from the shoot's name field. Edit
        // handles the keys itself; the items are for the mouse.
        CommandGroup(replacing: .pasteboard) {
            Button("Copy Settings  ⌘C") { send("copy") }
            Button("Paste Settings  ⌘V") { send("paste") }
        }
        CommandMenu("Sort") {
            Button("Keep  P") { send("keep") }
            Button("Select Row") { send("keepRow") }.keyboardShortcut("a", modifiers: .command)
            Button("Show Picks Only  ⇧P") { send("pass") }
            Divider()
            Button("Open Stack  ⏎") { send("openStack") }
            Button("Close Stack  esc") { send("closeStack") }
            Button("Next Unseen  ⇧U") { send("unseen") }
        }
        CommandGroup(before: .toolbar) {
            // The Lumina app holds Photos (Pick) and Video (Skim) in one window, as the switch beside the wordmark does.
            if SetsPage.switchable {
                Picker("Show", selection: Binding(get: { menu.page }, set: { SetsMenuModel.switchPage($0) })) {
                    Text("Photos").tag(SetsPage.pick)
                    Text("Video").tag(SetsPage.skim)
                }
                .pickerStyle(.inline)
                Divider()
            }
            Button("Open") { send("stepOpen") }.keyboardShortcut("1", modifiers: .command)
            Button("Sort") { send("stepCull") }.keyboardShortcut("2", modifiers: .command)
            Button("Edit") { send("stepEdit") }.keyboardShortcut("3", modifiers: .command)
            Button("Export") { send("stepSave") }.keyboardShortcut("4", modifiers: .command)
            Divider()
            Button("Large View  Space") { send("large") }
            Button("Zoom 100%  Z") { SetsMenuModel.zoom() }
            // Sort's edited tiles: the originals on every tile and in the large view (the page's \: a tap toggles, held while held).
            Button("Show Originals  \\") { send("originals") }
            Divider()
            Button("Smaller Tiles  −") { send("smaller") }
            Button("Larger Tiles  =") { send("larger") }
            Button("Show Key Bar  H") { send("keyBar") }
            Divider()
            #if DEBUG
            // The dev app only: the ask phrase runner (SetsAskRunner): the staged list, else a file picked here; results go to
            // the log, Tools/askrun/ask_run.py collects them.
            if menu.page != .skim {
                Button("Run Ask Phrases") { SetsAskRunner.shared.runFromMenu() }
                Divider()
            }
            #endif
        }
        CommandGroup(before: .windowArrangement) {
            // Lumina's own window into the free space beside Finder's, for a drag from Finder.
            Button("Fit Beside Finder") { SetsMenuModel.fitBesideFinder() }.keyboardShortcut("f", modifiers: [.control, .command])
        }
        CommandGroup(replacing: .help) {
            if SetsPage.current == .skim {
                // A file of what the page saw (build, timings, clips that didn't read, errors), for the tester to send.
                Button("Save a Report…") { send("report") }
            } else {
                Button("Keyboard Shortcuts  ?") { send("shortcuts") }
                Button("Learn the Keys") { send("grammar") }
                Button("Lumina FAQ") { send("faq") }
            }
            Button("Report a Bug…") { SetsMenuModel.openLink("mailto:anikethcov@gmail.com") }
        }
    }
}

/// What the menu bar needs from the window: recent shoots, and a way to reach the page.
@MainActor
final class SetsMenuModel: ObservableObject {
    struct Recent: Identifiable, Equatable { let id: String; let title: String }

    static let shared = SetsMenuModel()
    @Published var recents: [Recent] = []
    /// The page shows an error in place of its screen: ⌘R reloads it.
    @Published var pageError = false
    /// The page on screen: Photos (Pick) or Video (Skim, Debug builds).
    @Published var page: SetsPage = .current
    weak var controller: SetsWindowController?

    static func switchPage(_ page: SetsPage) { shared.controller?.switchPage(to: page) }

    static func command(_ name: String) { shared.controller?.command(name) }
    static func reopen(_ id: String) { shared.controller?.reopen(id) }
    static func closeShoot() { shared.controller?.closeShoot() }
    static func reloadPage() { shared.controller?.reloadPage() }
    #if DEBUG
    static func updateNow() { shared.controller?.updateNow() }
    #endif
    static func removeWorkingFiles() { shared.controller?.confirmRemoveWorkingFiles() }
    /// Z is a hold key in the page (100% while held): the menu toggles it on and off instead.
    static func zoom() { shared.controller?.toggleZoom() }
    static func fitBesideFinder() { shared.controller?.fitBesideFinder() }

    /// The menu's links go through the same allowlist as the page's (docs/release/TRUST.md I5).
    static func openLink(_ s: String) {
        if let url = URL(string: s), case .external(let safe) = SetsExternalLinks.verdict(for: url, userClicked: true) { NSWorkspace.shared.open(safe) }
    }

    static func showAbout() {
        let credits = NSAttributedString(string: "© 2026 Aniketh Maddipati\n" + (SetsPage.current == .skim ? "Help ▸ Save a Report…" : "Help ▸ Lumina FAQ"),
                                         attributes: [.font: NSFont.systemFont(ofSize: 11), .paragraphStyle: { let p = NSMutableParagraphStyle(); p.alignment = .center; return p }()])
        NSApp.orderFrontStandardAboutPanel(options: [.applicationName: SetsPage.current.appName, .credits: credits])
        NSApp.activate(ignoringOtherApps: true)
    }
}

/// Quit asks when there are keepers whose sidecars aren't written yet (MENUS.md). A page that is
/// hung or gone can't hold Quit up: `unsavedKeepers` answers 0 after 2 seconds, exactly once.
@MainActor
final class LuminaAppDelegate: NSObject, NSApplicationDelegate {
    private var asked = false
    /// The question is out and Quit is waiting (`.terminateLater`): a second Quit doesn't ask again.
    private var waiting = false

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if asked { return .terminateNow }
        if waiting { return .terminateLater }
        // No page to ask (not loaded yet, or it stopped and wasn't reloaded): nothing to wait for.
        guard let c = SetsMenuModel.shared.controller, c.pageCanAnswer else { return .terminateNow }
        waiting = true
        c.unsavedKeepers { n in
            self.waiting = false
            guard n > 0 else { sender.reply(toApplicationShouldTerminate: true); return }
            let alert = NSAlert()
            alert.messageText = n == 1 ? "1 keeper isn't saved yet" : "\(n) keepers aren't saved yet"
            alert.informativeText = "Their sidecars aren't written. Your decisions stay for next time."
            alert.addButton(withTitle: "Quit")
            alert.addButton(withTitle: "Cancel")
            let quit = alert.runModal() == .alertFirstButtonReturn
            self.asked = quit
            sender.reply(toApplicationShouldTerminate: quit)
        }
        return .terminateLater
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    /// A quit on purpose: the failure report's launch marker goes, so the next launch writes no crash line.
    func applicationWillTerminate(_ notification: Notification) {
        SetsMenuModel.shared.controller?.bridge?.report.cleanExit()
    }
}
