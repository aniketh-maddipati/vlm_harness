import XCTest
@testable import Lumina

/// AirDrop into Photos, the arrival scenarios (owner's list, 2026-11-30), on the watcher's decision half
/// (`SetsDownloadsWatcher.Core`, simulated time) and `PhoneAirdrop`: batches, files still being written, what is not
/// a RAW, repeated names, what was there before, odd files, Android names, a folder that goes away, a relaunch.
/// No AirDrop is sent: files "arrive" as entries in a scan, or as copies in a temporary folder.
final class PhoneAirdropScenarioTests: XCTestCase {
    private typealias Watcher = SetsDownloadsWatcher
    private func file(_ name: String, _ size: Int64 = 10) -> Watcher.Entry { .init(name: name, size: size, isDirectory: false) }
    private func dir(_ name: String) -> Watcher.Entry { .init(name: name, size: 0, isDirectory: true) }

    /// Scans `entries` every 0.5 s from `from` for `seconds`, returning everything reported.
    private func run(_ core: inout Watcher.Core, _ entries: [Watcher.Entry], from: TimeInterval, seconds: TimeInterval = 3) -> (raws: [String], lossy: [String]) {
        var raws: [String] = [], lossy: [String] = []
        var t = from
        while t <= from + seconds {
            let b = core.scan(entries: entries, now: t)
            raws += b.raws.map(\.name); lossy += b.lossyNames
            XCTAssertEqual(b.lossy, b.lossyNames.count)
            t += 0.5
        }
        return (raws, lossy)
    }

    // 2. A batch of 20 arriving over a few seconds: every one reported, none twice.
    func testTwentyArrivingOverSecondsAreEachReportedOnce() {
        var core = Watcher.Core()
        _ = core.scan(entries: [file("old.DNG")], now: 0)
        var there = [file("old.DNG")], seen: [String] = []
        var t = 0.0
        for i in 1 ... 20 {                                   // one more file every 0.2 s, a look every 0.2 s
            there.append(file(String(format: "IMG_%04d.DNG", i), Int64(1000 + i)))
            t += 0.2
            seen += core.scan(entries: there, now: t).raws.map(\.name)
        }
        while t < 10 { t += 0.5; seen += core.scan(entries: there, now: t).raws.map(\.name) }
        XCTAssertEqual(seen.count, 20)
        XCTAssertEqual(Set(seen).count, 20, "no name twice")
        XCTAssertFalse(seen.contains("old.DNG"))
        // And in PhoneAirdrop they are 20 waiting, whatever the number of batches.
        var a = PhoneAirdrop()
        for name in seen { a.arrived([.init(name: name, size: 1)]) }
        a.arrived(seen.prefix(5).map { .init(name: $0, size: 1) })      // told again: still 20
        XCTAssertEqual(a.waiting.count, 20)
    }

    // 3. Still being written: growing, or under an in-progress name, or beside its .download.
    func testAFileStillArrivingIsNotTaken() {
        var core = Watcher.Core()
        _ = core.scan(entries: [], now: 0)
        // Growing every look: never reported while it grows.
        for (i, size) in [100, 200, 300, 400, 500].enumerated() {
            XCTAssertTrue(core.scan(entries: [file("BIG.DNG", Int64(size))], now: 0.5 * Double(i + 1)).isEmpty)
        }
        XCTAssertTrue(core.scan(entries: [file("BIG.DNG", 500)], now: 3.0).isEmpty, "0.5 s the same is not done")
        XCTAssertEqual(core.scan(entries: [file("BIG.DNG", 500)], now: 3.6).raws, [.init(name: "BIG.DNG", size: 500)])
        // In-progress names are never candidates, however long they sit.
        let partial = ["A.DNG.download", "B.dng.crdownload", "C.DNG.part", "D.DNG.partial", "E.DNG.tmp", ".F.DNG", "._G.DNG", ".H.DNG.icloud"].map { file($0) }
        var c2 = Watcher.Core()
        _ = c2.scan(entries: [], now: 0)
        XCTAssertEqual(run(&c2, partial, from: 0.5).raws, [])
        // Safari's bundle beside the final name holds it back until the bundle goes.
        var c3 = Watcher.Core()
        _ = c3.scan(entries: [], now: 0)
        XCTAssertEqual(run(&c3, [file("S.DNG"), dir("S.DNG.download")], from: 0.5).raws, [])
        XCTAssertEqual(run(&c3, [file("S.DNG")], from: 4).raws, ["S.DNG"])
    }

    // 4, 5. What is not a RAW: HEIC and JPEG are named as not added, clips and documents are not this watcher's.
    func testAMixedBatchTakesOnlyTheRAWsAndNamesTheLossy() {
        var core = Watcher.Core()
        _ = core.scan(entries: [], now: 0)
        let batch = [file("IMG_1.DNG"), file("IMG_2.HEIC"), file("IMG_3.jpg"), file("IMG_4.MOV"), file("clip.mp4"), file("ticket.pdf"), file("IMG_5.PNG"), dir("Folder.DNG")]
        let got = run(&core, batch, from: 0.5)
        XCTAssertEqual(got.raws, ["IMG_1.DNG"])
        XCTAssertEqual(got.lossy.sorted(), ["IMG_2.HEIC", "IMG_3.jpg"])
        // Clips are Skim's live AirDrop's to take, and a RAW is not a clip to it.
        XCTAssertTrue(SkimAirdrop.isArrival("IMG_4.MOV"))
        XCTAssertTrue(SkimAirdrop.isArrival("clip.mp4"))
        XCTAssertFalse(SkimAirdrop.isArrival("IMG_1.DNG"))
        XCTAssertFalse(PhoneAirdrop.isName("IMG_4.MOV"))
    }

    // 6. The same name twice.
    func testRepeatedNames() {
        var core = Watcher.Core()
        _ = core.scan(entries: [], now: 0)
        // macOS renames the second copy: two files, two arrivals.
        XCTAssertEqual(run(&core, [file("IMG_0001.DNG", 50)], from: 0.5).raws, ["IMG_0001.DNG"])
        XCTAssertEqual(run(&core, [file("IMG_0001.DNG", 50), file("IMG_0001 2.DNG", 50)], from: 5).raws, ["IMG_0001 2.DNG"])
        // Removed and sent again: an arrival again.
        _ = core.scan(entries: [file("IMG_0001 2.DNG", 50)], now: 10)
        XCTAssertEqual(run(&core, [file("IMG_0001.DNG", 50), file("IMG_0001 2.DNG", 50)], from: 10.5).raws, ["IMG_0001.DNG"])
        // Replaced in place at another size: not reported again (the watcher goes by name while the name stays).
        XCTAssertEqual(run(&core, [file("IMG_0001.DNG", 70), file("IMG_0001 2.DNG", 50)], from: 15).raws, [])
        // PhoneAirdrop: the two names are two photos; the same name told twice is one.
        var a = PhoneAirdrop()
        a.arrived([.init(name: "IMG_0001.DNG", size: 50), .init(name: "IMG_0001 2.DNG", size: 50), .init(name: "IMG_0001.DNG", size: 50)])
        XCTAssertEqual(a.waiting.keys.sorted(), ["IMG_0001 2.DNG", "IMG_0001.DNG"])
    }

    // 8. What was in the folder before the watch began is never new, however long it is watched.
    func testWhatWasThereBeforeIsNotNew() {
        var core = Watcher.Core()
        let there = [file("yesterday.DNG"), file("last-week.ARW"), file("old.HEIC")]
        _ = core.scan(entries: there, now: 0)
        let got = run(&core, there, from: 0.5, seconds: 20)
        XCTAssertEqual(got.raws, [])
        XCTAssertEqual(got.lossy, [])
    }

    // 10. Odd files: empty, a RAW only by its name, very large.
    func testOddFiles() {
        var core = Watcher.Core()
        _ = core.scan(entries: [], now: 0)
        let big: Int64 = 9 << 30                                  // 9 GB: past 32 bits
        let got = core.scan(entries: [file("empty.DNG", 0), file("notes.DNG", 12), file("huge.DNG", big)], now: 0.5)
        XCTAssertTrue(got.isEmpty)
        let done = core.scan(entries: [file("empty.DNG", 0), file("notes.DNG", 12), file("huge.DNG", big)], now: 2)
        // An empty file is never taken. One that is a RAW only by its extension is: the watcher opens nothing, so
        // the read in Pick is what finds it unreadable.
        XCTAssertEqual(done.raws, [.init(name: "notes.DNG", size: 12), .init(name: "huge.DNG", size: big)])
        var a = PhoneAirdrop()
        a.arrived(done.raws)
        XCTAssertEqual(a.waiting["huge.DNG"], big)
    }

    // 11. A browser's download of a RAW into the same folder is an arrival like any other: the watcher sees names and
    // sizes only and cannot tell who put a file there.
    func testABrowserDownloadIsNotToldApart() {
        var core = Watcher.Core()
        _ = core.scan(entries: [], now: 0)
        XCTAssertEqual(run(&core, [file("sample.dng.crdownload", 400)], from: 0.5).raws, [])
        XCTAssertEqual(run(&core, [file("sample.dng", 900)], from: 4).raws, ["sample.dng"])
    }

    // 13. Android names and shapes.
    func testAndroidNames() throws {
        let pixel = "PXL_20261129_123456789.RAW-01.COVER.dng", pixelJPG = "PXL_20261129_123456789.RAW-02.ORIGINAL.jpg"
        let samsung = "20261129_123456.dng", generic = "IMG_20261129_123456.dng"
        for name in [pixel, samsung, generic] { XCTAssertTrue(PhoneAirdrop.isName(name), name) }
        var core = Watcher.Core()
        _ = core.scan(entries: [], now: 0)
        let got = run(&core, [file(pixel), file(pixelJPG), file(samsung), file(generic), file("20261129_123456.jpg")], from: 0.5)
        XCTAssertEqual(got.raws.sorted(), [samsung, generic, pixel].sorted())
        XCTAssertEqual(got.lossy.sorted(), ["20261129_123456.jpg", pixelJPG].sorted())
        // The listing Pick reads: the RAWs; Samsung's same-named JPEG is named beside its RAW (never read), the
        // Pixel's differently named JPEG is not in it at all.
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("phone-android-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tmp) }
        for name in [pixel, pixelJPG, samsung, generic, "20261129_123456.jpg"] { try Data("x".utf8).write(to: tmp.appendingPathComponent(name)) }
        let l = PhoneAirdrop.listing(folder: tmp, only: [pixel, samsung, generic])
        let n = tmp.lastPathComponent
        XCTAssertEqual(l.files.map(\.rel), [samsung, generic, pixel].sorted().map { "\(n)/\($0)" })
        XCTAssertEqual(l.others, ["\(n)/20261129_123456.jpg"])
    }

    // 9. The watched folder goes away: the watch says so once and stops.
    func testAFolderThatGoesAwayIsReportedOnce() throws {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("phone-gone-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
        let gone = expectation(description: "the folder went away")
        let watcher = Watcher(stabilityInterval: 0.1)
        let lock = NSLock()
        var calls = 0
        watcher.start(folder: tmp, every: 0.05, onBatch: { _ in }, onGone: {
            lock.lock(); calls += 1; lock.unlock()
            gone.fulfill()
        })
        Thread.sleep(forTimeInterval: 0.2)
        try FileManager.default.removeItem(at: tmp)
        wait(for: [gone], timeout: 5)
        Thread.sleep(forTimeInterval: 0.4)                      // it stopped: no second call
        lock.lock(); XCTAssertEqual(calls, 1); lock.unlock()
        watcher.stop()
    }

    // 12. A relaunch: what waited and is still there as it was waits again; anything else does not.
    func testWhatWaitedIsRememberedAcrossARelaunch() {
        let sizes: [String: Int64] = ["same.DNG": 100, "changed.DNG": 999]
        let a = PhoneAirdrop(restoring: ["same.DNG": 100, "changed.DNG": 100, "gone.DNG": 100, "../x.DNG": 1, "note.txt": 1]) { sizes[$0] }
        XCTAssertEqual(a.waiting, ["same.DNG": 100])
        XCTAssertTrue(a.opened.isEmpty)
    }
}
