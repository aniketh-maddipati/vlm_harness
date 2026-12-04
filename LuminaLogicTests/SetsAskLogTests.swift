import XCTest
@testable import Lumina

/// The ask line's real-ask log (SetsAskLog, bridge op `askLog`): only known fields, each cut to size, the time and build the
/// Mac's; appended one JSON line at a time to the shoot's `asks.jsonl`; rotated to `asks.1.jsonl` past the cap.
final class SetsAskLogTests: XCTestCase {
    private var dir: URL!
    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("asklog-\(UUID().uuidString)/0123456789abcdef", isDirectory: true)
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir.deletingLastPathComponent()) }

    func testARecordKeepsKnownFieldsCutToSize() throws {
        let r = try XCTUnwrap(SetsAskLog.record([
            "q": "  unfurl the stacks  ", "outcome": "retyped", "applied": false, "ok": false, "n": 0, "of": 58, "after": 3400,
            "why": String(repeating: "w", count: 900), "next": "open the stacks", "view": "cull", "surface": "pick",
            "parsed": ["verb": NSNull(), "scope": [], "arr": [:], "unknown": ["unfurl"]], "fixes": ["unfurled": "unfurl"],
            "path": "/Volumes/CARD/DCIM/DSC01234.ARW", "photos": ["a", "b"], "t": "1999-01-01", "build": "forged"
        ], now: Date(timeIntervalSince1970: 1_764_000_000), build: "release"))
        XCTAssertEqual(r["q"] as? String, "unfurl the stacks")
        XCTAssertEqual(r["outcome"] as? String, "retyped")
        XCTAssertEqual(r["applied"] as? Bool, false)
        XCTAssertEqual(r["n"] as? Int, 0); XCTAssertEqual(r["of"] as? Int, 58); XCTAssertEqual(r["after"] as? Int, 3400)
        XCTAssertEqual((r["why"] as? String)?.count, SetsAskLog.maxWhy)
        XCTAssertEqual(r["next"] as? String, "open the stacks")
        XCTAssertEqual(r["build"] as? String, "release", "the build is the Mac's")
        XCTAssertEqual(r["t"] as? String, "2025-11-24T16:00:00Z", "the time is the Mac's")
        XCTAssertEqual(r["v"] as? Int, SetsAskLog.version)
        XCTAssertNil(r["path"]); XCTAssertNil(r["photos"])
        XCTAssertEqual((r["fixes"] as? [String: String])?["unfurled"], "unfurl")
        XCTAssertNotNil(r["parsed"])
    }

    func testLevelOpsLooksAndLemmasAreKept() throws {
        let r = try XCTUnwrap(SetsAskLog.record(["q": "warmer skyline", "outcome": "kept", "level": "planner", "ms": 412,
                                                 "ops": [["op": "look", "key": "temp", "by": 10, "n": 2, "on": ["p3", "p9"]]],
                                                 "looks": [["h": "p3", "before": "", "after": "wb:/+10"]], "lemmas": ["skylines": "skyline"]], build: "debug"))
        XCTAssertEqual(r["level"] as? String, "planner"); XCTAssertEqual(r["ms"] as? Int, 412)
        XCTAssertEqual(((r["ops"] as? [[String: Any]])?.first)?["on"] as? [String], ["p3", "p9"])
        XCTAssertEqual(((r["looks"] as? [[String: Any]])?.first)?["after"] as? String, "wb:/+10")
        XCTAssertEqual((r["lemmas"] as? [String: String])?["skylines"], "skyline")
        let bad = try XCTUnwrap(SetsAskLog.record(["q": "x", "outcome": "kept", "level": "oracle", "ops": [String](repeating: String(repeating: "o", count: 100), count: 100)], build: "debug"))
        XCTAssertNil(bad["level"], "a level it doesn't know"); XCTAssertNil(bad["ops"], "ops past 4 KB are left out")
    }

    /// Debug's fuller record ("log everything i ask"): id, shoot hash, paths, stages, keys, how it showed, the owner's flag and note.
    func testTheDebugRecordsFieldsAreKeptAndBounded() throws {
        let r = try XCTUnwrap(SetsAskLog.record([
            "q": "first dance", "outcome": "wrong", "applied": true, "id": "k3x9a1b2", "shoot": "a1b2c3d4e5f6",
            "path": ["grammar", "match", "planner", "gate", "elsewhere", 7], "stages": ["type": 1800, "apply": 42, "planner": 790, "disk": 9, "line": -3],
            "keys": ["typed": 11, "deleted": 2, "ghost": 1, "ghostSeen": 4, "ms": 2100, "secret": 5], "shown": "split",
            "flag": "wrong", "note": "  the couple dancing  ", "label": "bad", "via": "flag"
        ], build: "debug"))
        XCTAssertEqual(r["outcome"] as? String, "wrong")
        XCTAssertEqual(r["id"] as? String, "k3x9a1b2"); XCTAssertEqual(r["shoot"] as? String, "a1b2c3d4e5f6")
        XCTAssertEqual(r["path"] as? [String], ["grammar", "match", "planner", "gate"], "known paths only")
        XCTAssertEqual(r["stages"] as? [String: Int], ["type": 1800, "apply": 42, "planner": 790], "known stages, counts only")
        XCTAssertEqual(r["keys"] as? [String: Int], ["typed": 11, "deleted": 2, "ghost": 1, "ghostSeen": 4, "ms": 2100])
        XCTAssertEqual(r["shown"] as? String, "split"); XCTAssertEqual(r["flag"] as? String, "wrong")
        XCTAssertEqual(r["note"] as? String, "the couple dancing"); XCTAssertEqual(r["label"] as? String, "bad"); XCTAssertEqual(r["via"] as? String, "flag")
        for o in ["acted", "refined", "undone", "ignored"] { XCTAssertNotNil(SetsAskLog.record(["q": "x", "outcome": o], build: "debug"), o) }
        let bad = try XCTUnwrap(SetsAskLog.record(["q": "x", "outcome": "acted", "id": "../../etc", "shoot": "not hex!", "shown": "everywhere", "flag": "meh"], build: "debug"))
        XCTAssertNil(bad["id"]); XCTAssertNil(bad["shoot"]); XCTAssertNil(bad["shown"]); XCTAssertNil(bad["flag"])
        // the unified log's parts: each at most 700 UTF-8 bytes, joined back to the line
        let long = String(repeating: "é ask ", count: 400)
        let parts = SetsAskLog.logParts(long)
        XCTAssertTrue(parts.count > 1 && parts.allSatisfy { $0.utf8.count <= 700 }); XCTAssertEqual(parts.joined(), long)
    }

    func testNotARecord() {
        XCTAssertNil(SetsAskLog.record(["outcome": "kept"], build: "debug"), "no text")
        XCTAssertNil(SetsAskLog.record(["q": "   ", "outcome": "kept"], build: "debug"))
        XCTAssertNil(SetsAskLog.record(["q": "people", "outcome": "deleted"], build: "debug"), "an outcome it doesn't know")
        XCTAssertNil(SetsAskLog.record(["q": "people"], build: "debug"))
    }

    func testNumbersAreCountsAndTooMuchIsDropped() throws {
        let big = (0..<2000).map { "w\($0)" }
        let r = try XCTUnwrap(SetsAskLog.record(["q": String(repeating: "q", count: 1000), "outcome": "kept", "n": true, "of": -3, "after": 1e12,
                                                 "parsed": ["unknown": big], "fixes": Dictionary(uniqueKeysWithValues: (0..<40).map { ("w\($0)", 5) })], build: "debug"))
        XCTAssertEqual((r["q"] as? String)?.count, SetsAskLog.maxText)
        XCTAssertNil(r["n"], "a bool is no count"); XCTAssertNil(r["of"]); XCTAssertNil(r["after"])
        XCTAssertNil(r["parsed"], "a reading over 4 KB is left out")
        XCTAssertNil(r["fixes"], "fixes that are not words are left out")
        let f = try XCTUnwrap(SetsAskLog.record(["q": "x", "outcome": "kept", "fixes": Dictionary(uniqueKeysWithValues: (0..<40).map { ("w\($0)", "x") })], build: "debug"))
        XCTAssertEqual((f["fixes"] as? [String: String])?.count, SetsAskLog.maxFixes)
    }

    func testAppendsOneLineEachAndRotatesPastTheCap() throws {
        let line = { (q: String) in SetsAskLog.line(SetsAskLog.record(["q": q, "outcome": "kept", "applied": true], build: "debug")!)! }
        try SetsAskLog.append(line("people"), in: dir, cap: 1000)
        try SetsAskLog.append(line("sharpest first"), in: dir, cap: 1000)
        let url = dir.appendingPathComponent(SetsAskLog.file)
        let rows = try String(contentsOf: url, encoding: .utf8).split(separator: "\n").map { try JSONSerialization.jsonObject(with: Data($0.utf8)) as! [String: Any] }
        XCTAssertEqual(rows.map { $0["q"] as? String }, ["people", "sharpest first"])
        for i in 0..<20 { try SetsAskLog.append(line("ask \(i)"), in: dir, cap: 1000) }
        let older = dir.appendingPathComponent(SetsAskLog.older)
        XCTAssertTrue(FileManager.default.fileExists(atPath: older.path), "rotated")
        let size = { (u: URL) in (try? u.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0 }
        XCTAssertLessThanOrEqual(size(url), 1000); XCTAssertLessThanOrEqual(size(older), 1000)
        let last = try String(contentsOf: url, encoding: .utf8).split(separator: "\n").last.map(String.init) ?? ""
        XCTAssertTrue(last.contains("\"ask 19\""), "the newest line is in the current file")
    }

    func testStoreWritesInTheBackground() throws {
        XCTAssertFalse(SetsAskLog.store(["q": "x", "outcome": "nope"], in: dir, build: "debug"))
        XCTAssertTrue(SetsAskLog.store(["q": "storefronts", "outcome": "undo", "applied": true, "n": 6], in: dir, build: "debug"))
        let url = dir.appendingPathComponent(SetsAskLog.file)
        let until = Date().addingTimeInterval(3)
        while !FileManager.default.fileExists(atPath: url.path), Date() < until { usleep(20_000) }
        let text = try String(contentsOf: url, encoding: .utf8)
        XCTAssertTrue(text.contains("\"q\":\"storefronts\"") && text.contains("\"outcome\":\"undo\""), text)
    }
}
