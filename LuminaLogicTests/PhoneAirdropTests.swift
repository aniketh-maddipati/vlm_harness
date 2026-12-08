import XCTest
@testable import Lumina

/// AirDrop into Photos (`PhoneAirdrop`): only RAWs the watcher reported can be opened, by name, and the listing Pick
/// reads is those files and their sidecars at the top of the watched folder, never the rest of it. Then the watcher
/// and the listing together on a temporary folder (copies only). Foundation only.
final class PhoneAirdropTests: XCTestCase {
    private var tmp: URL!
    override func setUpWithError() throws {
        tmp = FileManager.default.temporaryDirectory.appendingPathComponent("phone-airdrop-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: tmp) }

    private func put(_ name: String, _ text: String = "x") throws {
        let url = tmp.appendingPathComponent(name)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: url)
    }
    private func there(_ name: String) -> Bool { FileManager.default.fileExists(atPath: tmp.appendingPathComponent(name).path) }

    func testNamesAreRAWFileNamesNeverPaths() {
        XCTAssertTrue(PhoneAirdrop.isName("IMG_0042.DNG"))
        XCTAssertTrue(PhoneAirdrop.isName("DSC00001.arw"))
        XCTAssertFalse(PhoneAirdrop.isName("../IMG_0042.DNG"))
        XCTAssertFalse(PhoneAirdrop.isName("sub/IMG_0042.DNG"))
        XCTAssertFalse(PhoneAirdrop.isName(".IMG_0042.DNG"))
        XCTAssertFalse(PhoneAirdrop.isName("IMG_0042.HEIC"))
        XCTAssertFalse(PhoneAirdrop.isName("IMG_0042.MOV"))
        XCTAssertFalse(PhoneAirdrop.isName(""))
    }

    func testOnlyArrivalsCanBeTakenAndOnlyWhileTheyAreThere() throws {
        try put("IMG_1.DNG"); try put("IMG_2.DNG"); try put("old.DNG")
        var a = PhoneAirdrop()
        a.arrived([.init(name: "IMG_1.DNG", size: 1), .init(name: "IMG_2.DNG", size: 1), .init(name: "IMG_3.DNG", size: 1), .init(name: "../x.DNG", size: 1)])
        XCTAssertEqual(a.waitingList(exists: there).compactMap { $0["name"] as? String }, ["IMG_1.DNG", "IMG_2.DNG"], "a file gone since it arrived is forgotten")
        // A file that was in the folder before the watch, and a path, are not the page's to open.
        XCTAssertEqual(a.take(["IMG_1.DNG", "old.DNG", "../x.DNG", "IMG_3.DNG"], exists: there), ["IMG_1.DNG"])
        XCTAssertEqual(a.waiting.keys.sorted(), ["IMG_2.DNG"])
        // Opened once, it can be opened again (the shoot of arrivals read again with more in it).
        XCTAssertEqual(a.take(["IMG_1.DNG", "IMG_2.DNG"], exists: there), ["IMG_1.DNG", "IMG_2.DNG"])
        XCTAssertTrue(a.waiting.isEmpty)
        // The same name arriving again is another file: it waits again.
        a.arrived([.init(name: "IMG_1.DNG", size: 9)])
        XCTAssertEqual(a.waiting["IMG_1.DNG"], 9)
        XCTAssertFalse(a.opened.contains("IMG_1.DNG"))
    }

    func testListingIsTheFilesNamedAndTheirSidecarsNothingElse() throws {
        try put("IMG_1.DNG", "raw-one"); try put("IMG_2.DNG", "raw-two")
        try put("IMG_1.xmp", "<x/>"); try put("IMG_1.JPG"); try put("IMG_1.DNG.lumina-bak")
        try put("other.DNG"); try put("other.xmp", "<y/>"); try put("invoice.pdf"); try put(".hidden.DNG")
        try put("sub/IMG_1.DNG"); try put("sub/deep/more.DNG")
        try Data([0xFF, 0xFE, 0x00]).write(to: tmp.appendingPathComponent("IMG_2.xmp"))
        let l = PhoneAirdrop.listing(folder: tmp, only: ["IMG_1.DNG", "IMG_2.DNG", "missing.DNG"])
        let n = tmp.lastPathComponent
        XCTAssertEqual(l.name, n)
        XCTAssertEqual(l.files.map(\.rel), ["\(n)/IMG_1.DNG", "\(n)/IMG_2.DNG"])
        XCTAssertEqual(l.files.map(\.size), [7, 7])
        XCTAssertEqual(l.xmp.map(\.rel), ["\(n)/IMG_1.xmp"])
        XCTAssertEqual(l.xmp.first?.text, "<x/>")
        XCTAssertEqual(l.unreadableXmp, ["\(n)/IMG_2.xmp"], "a sidecar that is not text is named, so Save leaves it alone")
        XCTAssertEqual(l.others, ["\(n)/IMG_1.JPG"])
        XCTAssertNil(l.stopped)
        XCTAssertFalse(l.onCard)
    }

    func testAnOversizedSidecarIsNamedNotRead() throws {
        try put("IMG_1.DNG"); try put("IMG_1.xmp", String(repeating: "a", count: 64))
        let l = PhoneAirdrop.listing(folder: tmp, only: ["IMG_1.DNG"], sidecarBytes: 16)
        XCTAssertTrue(l.xmp.isEmpty)
        XCTAssertEqual(l.skippedXmp, ["\(tmp.lastPathComponent)/IMG_1.xmp"])
    }

    /// The watcher on a real folder: what was there is never an arrival, a RAW copied in is, and the listing for it
    /// names it alone.
    func testAWatchedFolderReportsACopiedRAWAndListsOnlyIt() throws {
        try put("before.DNG"); try put("notes.txt")
        let watcher = SetsDownloadsWatcher(stabilityInterval: 0.2)
        let got = expectation(description: "the RAW that arrived")
        let lock = NSLock()
        var state = PhoneAirdrop()
        var done = false
        watcher.start(folder: tmp, every: 0.1) { batch in
            lock.lock(); defer { lock.unlock() }
            state.arrived(batch.raws)
            if !done, state.waiting["IMG_9.DNG"] != nil { done = true; got.fulfill() }
        }
        defer { watcher.stop() }
        Thread.sleep(forTimeInterval: 0.3)                      // the baseline scan
        try put("IMG_9.DNG", "arrived"); try put("IMG_9.HEIC")
        wait(for: [got], timeout: 10)
        lock.lock()
        XCTAssertNil(state.waiting["before.DNG"])
        let only = state.take(["IMG_9.DNG", "before.DNG"], exists: there)
        lock.unlock()
        XCTAssertEqual(only, ["IMG_9.DNG"])
        let l = PhoneAirdrop.listing(folder: tmp, only: only)
        XCTAssertEqual(l.files.map(\.rel), ["\(tmp.lastPathComponent)/IMG_9.DNG"])
        XCTAssertEqual(l.others, ["\(tmp.lastPathComponent)/IMG_9.HEIC"])
        XCTAssertEqual(try String(contentsOf: tmp.appendingPathComponent("IMG_9.DNG"), encoding: .utf8), "arrived", "nothing in the folder is changed")
    }
}
