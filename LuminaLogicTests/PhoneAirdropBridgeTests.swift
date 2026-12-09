import WebKit
import XCTest
@testable import Lumina

/// AirDrop into Photos through the bridge, as the page calls it (`phoneAirdrop`, `phoneAirdropOpen`): the folder
/// panel once, a RAW copied into the watched folder is reported and opens with no panel, a second one joins the
/// shoot with its decisions, only reported names open, and the watch comes back on the next launch from the bookmark.
/// A temporary folder stands in for Downloads; the real watcher runs on it (its own 1.5 s look), so this takes a
/// few seconds.
@MainActor
final class PhoneAirdropBridgeTests: XCTestCase {
    private let fm = FileManager.default
    private var root: URL!
    private var support: URL!
    private var downloads: URL!

    @MainActor final class Chooser: SetsChooser {
        var dest: URL?
        var source: URL?
        var sourceAsks = 0, destinationAsks = 0
        var labels: [String] = []
        func chooseSource(allowsDirectories: Bool) async -> URL? { sourceAsks += 1; return source }
        func chooseDestination(label: String, suggested: URL?, refusal: String?) async -> URL? { destinationAsks += 1; labels.append(label); return dest }
        func chooseCard(name: String, at: URL, refusal: String?) async -> URL? { nil }
    }

    final class Message: WKScriptMessage {
        private let payload: Any
        init(_ payload: Any) { self.payload = payload; super.init() }
        override var body: Any { payload }
        override var name: String { "lumina" }
    }

    override func setUpWithError() throws {
        root = fm.temporaryDirectory.appendingPathComponent("phone-airdrop-bridge-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
        support = root.appendingPathComponent("support", isDirectory: true)
        downloads = root.appendingPathComponent("Downloads", isDirectory: true)
        for d in [support!, downloads!] { try fm.createDirectory(at: d, withIntermediateDirectories: true) }
        try Data("before".utf8).write(to: downloads.appendingPathComponent("before.DNG"))
        try Data("x".utf8).write(to: downloads.appendingPathComponent("invoice.pdf"))
    }
    override func tearDownWithError() throws { try? fm.removeItem(at: root) }

    private func access() -> SetsAccess {
        SetsAccess(calls: SetsAccess.Calls(start: { _ in true }, stop: { _ in },
                                           resolve: { data in (URL(fileURLWithPath: String(decoding: data, as: UTF8.self), isDirectory: true), false) },
                                           bookmark: { Data($0.path.utf8) },
                                           exists: { u in var d: ObjCBool = false; return FileManager.default.fileExists(atPath: u.path, isDirectory: &d) && d.boolValue }))
    }
    /// A bridge whose landing site (the real ~/Downloads in the app) is a folder that does not exist, so turning the
    /// watch on goes to the panel and nothing here reads the real Downloads.
    private func bridge(_ chooser: Chooser) -> SetsBridge {
        let b = SetsBridge(chooser: chooser, supportDir: support, access: access())
        b.airdropLanding = root.appendingPathComponent("no-landing", isDirectory: true)
        return b
    }
    private func call(_ b: SetsBridge, _ body: [String: Any]) async -> [String: Any] {
        let (r, e) = await b.userContentController(WKUserContentController(), didReceive: Message(body))
        XCTAssertNil(e, "\(body["op"] ?? "")")
        return r as? [String: Any] ?? [:]
    }
    private func waiting(_ st: [String: Any]) -> [String] { (st["waiting"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String } }
    /// Asks for the state until `name` waits (the watcher's look is every 1.5 s, and a file must hold its size for 1 s).
    private func waitFor(_ name: String, _ b: SetsBridge) async throws -> [String] {
        for _ in 0 ..< 60 {
            let names = waiting(await call(b, ["op": "phoneAirdrop"]))
            if names.contains(name) { return names }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        XCTFail("\(name) was never reported")
        return []
    }
    private func files(_ listing: [String: Any]) -> [String] { (listing["files"] as? [[String: Any]] ?? []).compactMap { $0["rel"] as? String } }

    func testAnArrivalOpensWithNoPanelAndTheNextJoinsWithItsDecisions() async throws {
        let chooser = Chooser()
        let b = bridge(chooser)

        // Not on, nothing kept: the state, and no panel for asking.
        var st = await call(b, ["op": "phoneAirdrop"])
        XCTAssertEqual(st["on"] as? Bool, false)
        XCTAssertEqual(chooser.destinationAsks, 0)
        // Opening before anything is watched is refused with a line.
        let early = await call(b, ["op": "phoneAirdropOpen", "names": ["before.DNG"]])
        XCTAssertNotNil(early["why"] as? String)

        // On, the panel cancelled: still off.
        st = await call(b, ["op": "phoneAirdrop", "on": true])
        XCTAssertEqual(st["on"] as? Bool, false)
        XCTAssertEqual(chooser.labels, ["phone-airdrop"])

        // On, the folder picked: watched, the bookmark and the switch kept.
        chooser.dest = downloads
        st = await call(b, ["op": "phoneAirdrop", "on": true])
        XCTAssertEqual(st["on"] as? Bool, true)
        XCTAssertEqual(st["folder"] as? String, "Downloads")
        XCTAssertEqual(waiting(st), [], "what was in the folder is never an arrival")
        let store = SkimAirdropStore(file: support.appendingPathComponent("pick/airdrop.json"))
        XCTAssertEqual(store.read()?.on, true)
        XCTAssertEqual(store.read()?.path, downloads.path)

        // A RAW arrives.
        try await Task.sleep(nanoseconds: 300_000_000)                      // the watcher's baseline look
        try Data("first".utf8).write(to: downloads.appendingPathComponent("IMG_1.DNG"))
        try Data("heic".utf8).write(to: downloads.appendingPathComponent("IMG_1.HEIC"))
        let one = try await waitFor("IMG_1.DNG", b)
        XCTAssertEqual(one, ["IMG_1.DNG"])
        let (thumb, _) = await b.userContentController(WKUserContentController(), didReceive: Message(["op": "phoneAirdropThumb", "name": "before.DNG"]))
        XCTAssertTrue(thumb is NSNull, "no picture of a file that did not arrive")

        // Only what arrived opens: not the file that was there, not a path.
        var listing = await call(b, ["op": "phoneAirdropOpen", "names": ["IMG_1.DNG", "before.DNG", "../support/x.DNG", "invoice.pdf"]])
        XCTAssertEqual(files(listing), ["Downloads/IMG_1.DNG"])
        XCTAssertEqual(listing["others"] as? [String], ["Downloads/IMG_1.HEIC"])
        XCTAssertNotNil(listing["workers"])
        XCTAssertEqual(chooser.sourceAsks, 0, "no folder panel")
        let first = await call(b, ["op": "shootOpened", "name": "Downloads", "n": 1, "date": "2026:11:30 10:00:00"])
        let idA = try XCTUnwrap(first["id"] as? String)
        XCTAssertTrue(first["session"] is NSNull)
        XCTAssertTrue(b.shoots.index().isEmpty, "a shoot of arrivals is no recent: a recent reopens a whole folder")
        let session = #"{"v":2,"marks":{"IMG_1.DNG":"keep"}}"#
        _ = await b.userContentController(WKUserContentController(), didReceive: Message(["op": "saveSession", "id": idA, "json": session]))

        // A second RAW arrives and joins: the shoot is both, and the decisions come along under its new id.
        try Data("second".utf8).write(to: downloads.appendingPathComponent("IMG_2.DNG"))
        let two = try await waitFor("IMG_2.DNG", b)
        XCTAssertEqual(two, ["IMG_2.DNG"])
        listing = await call(b, ["op": "phoneAirdropOpen", "names": ["IMG_2.DNG"]])
        XCTAssertEqual(files(listing), ["Downloads/IMG_1.DNG", "Downloads/IMG_2.DNG"])
        let second = await call(b, ["op": "shootOpened", "name": "Downloads", "n": 2, "date": "2026:11:30 10:00:00"])
        let idB = try XCTUnwrap(second["id"] as? String)
        XCTAssertNotEqual(idA, idB)
        XCTAssertEqual(second["session"] as? String, session)

        // Nothing in the folder was changed or added.
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: downloads.path).sorted(), ["IMG_1.DNG", "IMG_1.HEIC", "IMG_2.DNG", "before.DNG", "invoice.pdf"])
        XCTAssertEqual(try String(contentsOf: downloads.appendingPathComponent("IMG_1.DNG"), encoding: .utf8), "first")

        // Off: the switch is kept off, and nothing opens.
        st = await call(b, ["op": "phoneAirdrop", "on": false])
        XCTAssertEqual(st["on"] as? Bool, false)
        XCTAssertEqual(store.read()?.on, false)
        let late = await call(b, ["op": "phoneAirdropOpen", "names": ["IMG_2.DNG"]])
        XCTAssertNotNil(late["why"] as? String)
    }

    /// No folder chosen: the watch starts on AirDrop's landing site with no panel and no bookmark, and an arrival there
    /// is reported.
    func testTheLandingSiteIsWatchedWithNoPanel() async throws {
        let chooser = Chooser()
        let b = bridge(chooser)
        b.airdropLanding = downloads
        let st = await call(b, ["op": "phoneAirdrop", "on": true])
        XCTAssertEqual(st["on"] as? Bool, true)
        XCTAssertEqual(st["folder"] as? String, "Downloads")
        XCTAssertEqual(st["chosen"] as? Bool, false)
        XCTAssertEqual(chooser.destinationAsks, 0, "no panel")
        let store = SkimAirdropStore(file: support.appendingPathComponent("pick/airdrop.json"))
        XCTAssertEqual(store.read()?.bookmark.isEmpty, true)
        XCTAssertEqual(store.read()?.path, downloads.path)
        try await Task.sleep(nanoseconds: 300_000_000)
        try Data("first".utf8).write(to: downloads.appendingPathComponent("IMG_1.DNG"))
        let one = try await waitFor("IMG_1.DNG", b)
        XCTAssertEqual(one, ["IMG_1.DNG"])
        _ = await call(b, ["op": "phoneAirdrop", "on": false])
    }

    /// An arrival not opened before a quit is offered again at the next launch; one opened, or changed since, is not.
    /// Open's sources add up: with a folder's shoot open, `add` lists the arrivals under that shoot and the Mac
    /// reads them from the watched folder; the shoot that is open stays the open one.
    func testAnArrivalAddedJoinsTheShootThatIsOpen() async throws {
        let chooser = Chooser()
        let b = bridge(chooser)
        let trip = root.appendingPathComponent("trip", isDirectory: true)
        try fm.createDirectory(at: trip, withIntermediateDirectories: true)
        try Data("a".utf8).write(to: trip.appendingPathComponent("DSC1.ARW"))
        chooser.source = trip
        let opened = await call(b, ["op": "openFolder"])
        XCTAssertEqual(files(opened), ["trip/DSC1.ARW"])
        chooser.dest = downloads
        _ = await call(b, ["op": "phoneAirdrop", "on": true])
        try await Task.sleep(nanoseconds: 300_000_000)
        try Data("first".utf8).write(to: downloads.appendingPathComponent("IMG_1.DNG"))
        _ = try await waitFor("IMG_1.DNG", b)

        let added = await call(b, ["op": "phoneAirdropOpen", "names": ["IMG_1.DNG", "before.DNG"], "add": true])
        XCTAssertEqual(added["add"] as? Bool, true)
        XCTAssertEqual(added["name"] as? String, "trip")
        XCTAssertEqual(added["source"] as? String, "AirDrop")
        XCTAssertEqual(files(added), ["trip/+Downloads/IMG_1.DNG"], "only what arrived, named under the open shoot")
        XCTAssertEqual(chooser.sourceAsks, 1, "no panel for the arrivals")
        let at = b.ingest.mounted(root: "trip", rel: "+Downloads/IMG_1.DNG")
        XCTAssertEqual(at?.url.path, downloads.path)
        XCTAssertEqual(at?.rel, "IMG_1.DNG")
        XCTAssertEqual(b.ingest.root(named: "trip")?.path, trip.path, "the open shoot is still the trip folder")

        // A second arrival joins the same source, not a "+Downloads 2".
        try Data("second".utf8).write(to: downloads.appendingPathComponent("IMG_2.DNG"))
        _ = try await waitFor("IMG_2.DNG", b)
        let more = await call(b, ["op": "phoneAirdropOpen", "names": ["IMG_2.DNG"], "add": true])
        XCTAssertEqual(files(more), ["trip/+Downloads/IMG_2.DNG"])
    }

    /// Open's Folder tile and ⌘O with a shoot open: the folder picked in the panel joins it. A folder the Mac itself
    /// opens (a recent, the card, a relaunch) still opens alone.
    func testAFolderPickedWithAShootOpenJoinsIt() async throws {
        let chooser = Chooser()
        let b = bridge(chooser)
        let trip = root.appendingPathComponent("trip", isDirectory: true), more = root.appendingPathComponent("more", isDirectory: true)
        for d in [trip, more] { try fm.createDirectory(at: d, withIntermediateDirectories: true) }
        try Data("a".utf8).write(to: trip.appendingPathComponent("DSC1.ARW"))
        try Data("b".utf8).write(to: more.appendingPathComponent("DSC1.ARW"))
        // No shoot open: `add` opens the pick alone.
        chooser.source = trip
        let first = await call(b, ["op": "openFolder", "add": true])
        XCTAssertNil(first["add"])
        XCTAssertEqual(files(first), ["trip/DSC1.ARW"])
        // A shoot open: the pick joins it.
        chooser.source = more
        let added = await call(b, ["op": "openFolder", "add": true])
        XCTAssertEqual(added["add"] as? Bool, true)
        XCTAssertEqual(added["name"] as? String, "trip")
        XCTAssertEqual(files(added), ["trip/+more/DSC1.ARW"], "the same file name stays apart")
        XCTAssertEqual(b.ingest.root(named: "trip")?.path, trip.path)
        // The panel cancelled: nothing.
        chooser.source = nil
        let (none, _) = await b.userContentController(WKUserContentController(), didReceive: Message(["op": "openFolder", "add": true]))
        XCTAssertTrue(none is NSNull)
        XCTAssertNotNil(b.ingest.mounted(root: "trip", rel: "+more/DSC1.ARW"), "the shoot and its sources are as they were")
        // A folder dropped on the window joins too, with no panel; with none waiting the answer is a cancel.
        let dropFolder = root.appendingPathComponent("dropped", isDirectory: true)
        try fm.createDirectory(at: dropFolder, withIntermediateDirectories: true)
        try Data("c".utf8).write(to: dropFolder.appendingPathComponent("DSC9.ARW"))
        let asks = chooser.sourceAsks
        b.dropped([dropFolder])
        let dropped = await call(b, ["op": "openFolder", "add": true, "drop": true])
        XCTAssertEqual(dropped["add"] as? Bool, true)
        XCTAssertEqual(files(dropped), ["trip/+dropped/DSC9.ARW"])
        let (empty, _) = await b.userContentController(WKUserContentController(), didReceive: Message(["op": "openFolder", "add": true, "drop": true]))
        XCTAssertTrue(empty is NSNull)
        XCTAssertEqual(chooser.sourceAsks, asks, "a drop never asks for the panel")
        XCTAssertEqual(SetsDropWebView.folders([dropFolder])?.count, 1)
        XCTAssertNil(SetsDropWebView.folders([dropFolder, dropFolder.appendingPathComponent("DSC9.ARW")]), "files in the drop: the page reads it, as before")
        XCTAssertNil(SetsDropWebView.folders([]))
        // A folder the Mac opens itself is not added.
        b.open(more)
        let alone = await call(b, ["op": "openFolder", "add": true])
        XCTAssertNil(alone["add"])
        XCTAssertEqual(files(alone), ["more/DSC1.ARW"])
    }

    func testWhatWaitedIsOfferedAgainAfterARelaunch() async throws {
        let chooser = Chooser()
        chooser.dest = downloads
        let b = bridge(chooser)
        _ = await call(b, ["op": "phoneAirdrop", "on": true])
        try await Task.sleep(nanoseconds: 300_000_000)
        for name in ["IMG_1.DNG", "IMG_2.DNG", "IMG_3.DNG"] { try Data(name.utf8).write(to: downloads.appendingPathComponent(name)) }
        let all = try await waitFor("IMG_3.DNG", b)
        XCTAssertEqual(all, ["IMG_1.DNG", "IMG_2.DNG", "IMG_3.DNG"])
        _ = await call(b, ["op": "phoneAirdropOpen", "names": ["IMG_1.DNG"]])                 // opened: no longer waiting
        let kept = try JSONDecoder().decode([String: Int64].self, from: Data(contentsOf: support.appendingPathComponent("pick/airdrop-waiting.json")))
        XCTAssertEqual(kept.keys.sorted(), ["IMG_2.DNG", "IMG_3.DNG"])
        try Data("replaced by something longer".utf8).write(to: downloads.appendingPathComponent("IMG_3.DNG"))   // changed while the app was closed

        // The app quit without turning the watch off: a new bridge on the same container.
        let again = Chooser()
        let st = await call(bridge(again), ["op": "phoneAirdrop"])
        XCTAssertEqual(st["on"] as? Bool, true)
        XCTAssertEqual(waiting(st), ["IMG_2.DNG"])
        XCTAssertEqual(again.destinationAsks, 0)
    }

    /// The watched folder goes away while the app is open: the watch turns itself off, with the bookmark's switch.
    func testTheWatchedFolderGoingAwayTurnsTheWatchOff() async throws {
        let chooser = Chooser()
        chooser.dest = downloads
        let b = bridge(chooser)
        var st = await call(b, ["op": "phoneAirdrop", "on": true])
        XCTAssertEqual(st["on"] as? Bool, true)
        try fm.removeItem(at: downloads)
        for _ in 0 ..< 60 {                                     // three failed looks, 1.5 s apart
            st = await call(b, ["op": "phoneAirdrop"])
            if st["on"] as? Bool == false { break }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        XCTAssertEqual(st["on"] as? Bool, false)
        XCTAssertEqual(SkimAirdropStore(file: support.appendingPathComponent("pick/airdrop.json")).read()?.on, false)
        XCTAssertEqual(chooser.destinationAsks, 1, "it never asks again by itself")
    }

    func testLeftOnTheWatchComesBackFromTheBookmarkWithNoPanel() async throws {
        let chooser = Chooser()
        chooser.dest = downloads
        let before = bridge(chooser)
        var st = await call(before, ["op": "phoneAirdrop", "on": true])
        XCTAssertEqual(st["on"] as? Bool, true)
        XCTAssertEqual(chooser.destinationAsks, 1)

        // The next launch: the page's first question brings the watch back.
        let again = Chooser()
        let after = bridge(again)
        st = await call(after, ["op": "phoneAirdrop"])
        XCTAssertEqual(st["on"] as? Bool, true)
        XCTAssertEqual(st["folder"] as? String, "Downloads")
        XCTAssertEqual(again.destinationAsks, 0)
        _ = await call(after, ["op": "phoneAirdrop", "on": false])
        _ = await call(before, ["op": "phoneAirdrop", "on": false])

        // The folder gone while the switch was left on: off, without asking.
        chooser.destinationAsks = 0
        st = await call(before, ["op": "phoneAirdrop", "on": true])
        XCTAssertEqual(st["on"] as? Bool, true)
        XCTAssertEqual(chooser.destinationAsks, 0, "the kept folder, no panel")
        _ = await call(before, ["op": "phoneAirdrop", "on": false])
        let store = SkimAirdropStore(file: support.appendingPathComponent("pick/airdrop.json"))
        var saved = try XCTUnwrap(store.read()); saved.on = true; store.write(saved)
        try fm.removeItem(at: downloads)
        let gone = Chooser()
        st = await call(bridge(gone), ["op": "phoneAirdrop"])
        XCTAssertEqual(st["on"] as? Bool, false)
        XCTAssertEqual(st["why"] as? String, SetsBridge.phoneAirdropLost, "the page is told why it is not listening")
        XCTAssertEqual(gone.destinationAsks, 0)
        XCTAssertEqual(store.read()?.on, false)
    }
}
