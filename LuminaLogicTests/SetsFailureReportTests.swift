import XCTest
@testable import Lumina

/// The local failure report (roadmap P4, `SetsFailureReport`): one line per event with its time and
/// duration; a file is named, its folder never (unless `includePaths`); the launch before this one
/// is noticed when it did not quit; a main-thread hang is measured by `SetsHangWatchdog`; the folder
/// stays under 1 MB. Temp folders only; nothing is copied or revealed.
final class SetsFailureReportTests: XCTestCase {
    private var dir: URL!
    private let fm = FileManager.default

    override func setUpWithError() throws {
        dir = fm.temporaryDirectory.appendingPathComponent("sets-report-\(UUID().uuidString)/reports", isDirectory: true)
    }

    override func tearDownWithError() throws { try? fm.removeItem(at: dir.deletingLastPathComponent()) }

    private func lines(_ r: SetsFailureReport) -> [String] {
        ((try? String(contentsOf: r.url, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
    }

    private let timePrefix = #"^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}  "#

    private func matches(_ line: String, _ pattern: String) -> Bool { line.range(of: pattern, options: .regularExpression) != nil }

    /// A line without its time: `kind` in 10 columns, two spaces, the duration in 8, two spaces, the detail.
    private func body(_ line: String) -> String { String(line.dropFirst(25)) }
    private func row(_ kind: String, _ dur: String, _ detail: String) -> String {
        kind.padding(toLength: 10, withPad: " ", startingAt: 0) + "  " + dur.padding(toLength: 8, withPad: " ", startingAt: 0) + "  " + detail
    }

    // MARK: The writer

    func testEveryLineCarriesTimeKindDurationAndDetail() {
        let r = SetsFailureReport(directory: dir, build: "Lumina 0.1 (7) · Debug · macOS 27.0.0")
        r.slow(op: "openFolder", duration: 2.34, files: 412)
        r.slow(op: "near", duration: 0.5, files: nil)                   // under 2 s: not a line
        r.unreadable(name: "DSC01003.ARW", bytes: 14, reason: "unreadable", duration: 0.012)
        r.hang(duration: 3.6, during: ["openFolder", "prefetch"])
        r.fallback(what: "export · DSC00118.ARW", from: "raw 9", to: "raw 8", reason: "took more than 8 s", duration: 8.2)
        r.fallback(what: "ask line · askModel", from: "model on the loopback", to: "no answer", reason: "timeout", duration: 30)
        let l = lines(r)
        XCTAssertEqual(l.count, 6, "launch + 5 events, the fast op left out: \(l)")
        for line in l { XCTAssertTrue(matches(line, timePrefix), "every line starts with its time: \(line)") }
        XCTAssertEqual(body(l[0]), row("launch", "", "Lumina 0.1 (7) · Debug · macOS 27.0.0"))
        XCTAssertEqual(body(l[1]), row("slow", "2.3 s", "bridge op openFolder · 412 files"))
        XCTAssertEqual(body(l[2]), row("unreadable", "12 ms", "DSC01003.ARW · 14 B · unreadable"))
        XCTAssertEqual(body(l[3]), row("hang", "3.6 s", "main thread · during openFolder, prefetch"))
        XCTAssertEqual(body(l[4]), row("fallback", "8.2 s", "export · DSC00118.ARW · raw 9 → raw 8 · took more than 8 s"))
        XCTAssertEqual(body(l[5]), row("fallback", "30.0 s", "ask line · askModel · model on the loopback → no answer · timeout"))
        XCTAssertEqual(r.text(), l.joined(separator: "\n") + "\n", "text() is this launch's file when the last launch quit")
        XCTAssertTrue(fm.fileExists(atPath: dir.appendingPathComponent(SetsFailureReport.marker).path), "the launch marker is there while the app runs")
    }

    // MARK: Redaction

    func testAFileIsNamedAndItsFolderIsNot() {
        XCTAssertEqual(SetsFailureReport.redact("can't read /Volumes/Card/DCIM/100MSDCF/DSC01003.ARW (Shoot/DSC01003.ARW): no permission"),
                       "can't read DSC01003.ARW (DSC01003.ARW): no permission")
        XCTAssertEqual(SetsFailureReport.redact("The file “/Volumes/My Card/DCIM/100 MSDCF/DSC01003.ARW” couldn’t be opened"), "The file “DSC01003.ARW” couldn’t be opened",
                       "a quoted path keeps its spaces inside the quotes: only its last part stays")
        XCTAssertEqual(SetsFailureReport.redact("~/Pictures/x/y.jpg and a/b/c.xmp, then \"/tmp/z\""), "y.jpg and c.xmp, then \"z\"")
        XCTAssertEqual(SetsFailureReport.redact("raw 9 → raw 8 · 2.3 s · 412 files · 1/250 s"), "raw 9 → raw 8 · 2.3 s · 412 files · 1/250 s", "numbers with a slash are a shutter speed, not a path")
        XCTAssertEqual(SetsFailureReport.redact("nothing here"), "nothing here")

        let r = SetsFailureReport(directory: dir, build: "b")
        r.unreadable(name: "Shoot/DSC01003.ARW", bytes: 2048, reason: "not in an opened folder: /Volumes/Card/DCIM/DSC01003.ARW", duration: nil)
        r.note(.note, "export to /Users/me/Pictures/Picks stopped")
        var l = lines(r)
        XCTAssertEqual(body(l[1]), row("unreadable", "", "DSC01003.ARW · 2 KB · not in an opened folder: DSC01003.ARW"))
        XCTAssertTrue(l[2].hasSuffix("  export to Picks stopped"), l[2])
        XCTAssertFalse(lines(r).joined().contains("/"), "no path separator anywhere in the report")

        // The user chose paths: kept as they are.
        r.includePaths = true
        r.note(.note, "export to /Users/me/Pictures/Picks stopped")
        l = lines(r)
        XCTAssertTrue(l[3].hasSuffix("  export to /Users/me/Pictures/Picks stopped"), l[3])
    }

    func testHostileDetailIsCapped() {
        let r = SetsFailureReport(directory: dir, build: "b")
        r.unreadable(name: String(repeating: "N", count: 300) + ".ARW", bytes: nil, reason: String(repeating: "x\ny", count: 100_000), duration: 0)
        let l = lines(r)
        XCTAssertEqual(l.count, 2, "one line, the newlines in the reason folded")
        XCTAssertLessThan(l[1].count, SetsFailureReport.detailCap + 60)
    }

    // MARK: The launch before

    func testALaunchThatDidNotQuitIsACrashLineOnTheNext() {
        let a = SetsFailureReport(directory: dir, build: "first")
        a.slow(op: "openFolder", duration: 5, files: 3)
        // No cleanExit: the process died.
        let b = SetsFailureReport(directory: dir, build: "second")
        let lb = lines(b)
        XCTAssertEqual(lb.count, 2)
        XCTAssertEqual(body(lb[1]), row("crash", "", "the launch before this one did not exit cleanly · its report: \(a.url.lastPathComponent)"))
        XCTAssertEqual(b.uncleanPrevious, a.url)
        let t = b.text()
        XCTAssertTrue(t.hasPrefix("— the launch before this one, which did not exit cleanly (\(a.url.lastPathComponent)) —\n"), t)
        XCTAssertTrue(t.contains("bridge op openFolder · 3 files") && t.contains("— this launch (\(b.url.lastPathComponent)) —\n"), "the previous launch's lines lead, then this launch's")
        b.cleanExit()
        XCTAssertEqual(body(lines(b).last!), row("quit", "", "quit"))
        XCTAssertFalse(fm.fileExists(atPath: dir.appendingPathComponent(SetsFailureReport.marker).path), "quit removes the marker")
        let c = SetsFailureReport(directory: dir, build: "third")
        XCTAssertEqual(lines(c).count, 1, "after a quit the next launch has no crash line: \(lines(c))")
        XCTAssertNil(c.uncleanPrevious)
        XCTAssertEqual(c.text(), lines(c).joined(separator: "\n") + "\n")
    }

    // MARK: Size

    func testTheFolderStaysUnderOneMBOldestFirstAndThisLaunchStops() throws {
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let old = ["report-20260101-000000.txt", "report-20260102-000000.txt", "report-20260103-000000.txt"]
        for n in old { try Data(repeating: 0x61, count: 400 << 10).write(to: dir.appendingPathComponent(n)) }
        let r = SetsFailureReport(directory: dir, build: "b")
        var names = r.files().map(\.lastPathComponent)
        XCTAssertEqual(names, [old[1], old[2], r.url.lastPathComponent], "the oldest went; the two that fit (800 KB) and this launch stay: \(names)")

        // This launch's file stops at fileCap with one last line; the folder is rotated down to it.
        let detail = String(repeating: "d", count: 300)
        for _ in 0..<2500 { r.note(.note, detail) }
        let size = (try fm.attributesOfItem(atPath: r.url.path)[.size] as? Int) ?? 0
        XCTAssertLessThanOrEqual(size, SetsFailureReport.fileCap + 200, "stops near the cap")
        XCTAssertGreaterThan(size, SetsFailureReport.fileCap - 400)
        XCTAssertTrue(lines(r).last!.hasSuffix("  report full · nothing more is written this launch"), lines(r).last!)
        r.note(.note, "after full")
        XCTAssertFalse(lines(r).last!.contains("after full"), "nothing after full")
        r.rotate()
        names = r.files().map(\.lastPathComponent)
        let total = r.files().reduce(0) { $0 + ((try? $1.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) }
        XCTAssertLessThanOrEqual(total, SetsFailureReport.folderCap)
        XCTAssertEqual(names, [old[2], r.url.lastPathComponent], "one more old report out to stay under 1 MB; this launch's file always stays: \(names)")
    }

    // MARK: The hang watchdog

    func testAForcedMainThreadHangIsOneLineWithItsLengthAndTheOpInFlight() {
        let r = SetsFailureReport(directory: dir, build: "b")
        let w = SetsHangWatchdog(report: r, threshold: 0.2, period: 0.05) { ["openFolder"] }
        w.start()
        defer { w.stop() }
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))     // a tick posted and answered: no hang yet
        XCTAssertEqual(lines(r).count, 1, "an answering main thread writes nothing: \(lines(r))")
        Thread.sleep(forTimeInterval: 1.0)                           // the forced hang
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))     // the late answer lands
        let l = lines(r)
        XCTAssertEqual(l.count, 2, "one hang, one line: \(l)")
        XCTAssertTrue(matches(body(l[1]), #"^hang        (\d{3} ms|1\.\d s) +main thread · during openFolder$"#), l[1])
        let num = body(l[1]).dropFirst(12).prefix(8).trimmingCharacters(in: .whitespaces)
        let ms = num.hasSuffix(" s") ? Int((Double(num.dropLast(2)) ?? 0) * 1000) : Int(num.dropLast(3)) ?? 0
        // The tick before the hang came up to one period (and a late timer) earlier: the measure is the hang's, not the threshold's.
        XCTAssertGreaterThanOrEqual(ms, 750, "the hang's length, not the threshold: \(l[1])")
        XCTAssertLessThanOrEqual(ms, 1400, l[1])
        XCTAssertEqual(w.hangs, 1)
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        XCTAssertEqual(lines(r).count, 2, "nothing more while the thread answers")
    }

    /// A short block (under the threshold) is nothing.
    func testAShortBlockIsNotAHang() {
        let r = SetsFailureReport(directory: dir, build: "b")
        let w = SetsHangWatchdog(report: r, threshold: 0.5, period: 0.05) { [] }
        w.start()
        defer { w.stop() }
        RunLoop.main.run(until: Date().addingTimeInterval(0.1))
        Thread.sleep(forTimeInterval: 0.2)
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        XCTAssertEqual(lines(r).count, 1, lines(r).joined(separator: "\n"))
    }
}
