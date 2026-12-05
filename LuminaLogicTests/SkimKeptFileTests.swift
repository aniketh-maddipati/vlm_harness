import XCTest
@testable import Lumina

/// The Skim shoot kept across a relaunch (`SkimKeptFile`, I056): what the quit writes, the next launch reads back whole;
/// every refusal has its reason; a write the disk refuses through a temporary file goes in place. Foundation only.
final class SkimKeptFileTests: XCTestCase {
    private var dir: URL!
    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("skim-kept-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    override func tearDownWithError() throws {
        try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: dir.path)
        try? FileManager.default.removeItem(at: dir)
    }

    // A kept string as the page writes it: escaped emoji halves, a shoot name with non-ASCII, the steady and cut keys.
    private let kept = #"{"name":"Imported clips · día 1 \ud83c","marks":{"C0005.MP4@2026-10-03T09:00:00":"keep"},"step":"skim","lv":2,"fx":3,"vt":4.25,"rt":0,"sct":0,"sty":{},"rv":[]}"#

    func testWhatTheQuitWritesTheRelaunchReadsBack() throws {
        let s = SkimKeptFile.Shoot(kept: kept, bookmarks: ["Ym0x", "Ym0y"], added: ["YWRk"], noFolder: true, at: 1_000)
        let file = dir.appendingPathComponent("skim-kept.json")
        let r = SkimKeptFile.write(try SkimKeptFile.encode(s), to: file)
        XCTAssertTrue(r.ok); XCTAssertEqual(r.errors, [])
        XCTAssertEqual(SkimKeptFile.decode(try Data(contentsOf: file), now: 1_100), .success(s))
    }

    func testEveryRefusalSaysWhy() throws {
        let s = SkimKeptFile.Shoot(kept: kept, bookmarks: ["Ym0x"], at: 1_000)
        let data = try SkimKeptFile.encode(s)
        XCTAssertEqual(SkimKeptFile.decode(data, now: 1_000 + 601), .failure(.tooOld(601)))
        XCTAssertEqual(SkimKeptFile.decode(data, now: 1_000 + 9_999, maxAge: nil).map(\.kept), .success(kept))
        XCTAssertEqual(SkimKeptFile.decode(Data("not json".utf8), now: 0), .failure(.unreadable(8)))
        XCTAssertEqual(SkimKeptFile.decode(Data(#"{"at":1}"#.utf8), now: 1), .failure(.unreadable(8)))
        XCTAssertEqual(SkimKeptFile.Refusal.tooOld(601).description, "the kept shoot is too old (601 s)")
    }

    /// A shoot with no bookmarks key (a sample card) still reads; the relaunch decides what it can open.
    func testASampleCardWithNoClipsReads() throws {
        let data = Data(#"{"kept":"{\"sample\":\"fx5\"}","at":5}"#.utf8)
        XCTAssertEqual(SkimKeptFile.decode(data, now: 6), .success(.init(kept: #"{"sample":"fx5"}"#, bookmarks: [], at: 5)))
    }

    /// The folder takes no new file (the temporary file the atomic write needs): the file already there is written in place,
    /// and both steps are reported. Where nothing can be written, `ok` is false and the reasons are kept.
    func testARefusedWriteSaysSoAndFallsBackInPlace() throws {
        let file = dir.appendingPathComponent("skim-kept.json")
        try Data("old".utf8).write(to: file)
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: dir.path)
        let r = SkimKeptFile.write(Data("new".utf8), to: file)
        XCTAssertTrue(r.ok); XCTAssertEqual(r.errors.count, 1)
        XCTAssertEqual(try String(contentsOf: file, encoding: .utf8), "new")
        try FileManager.default.setAttributes([.posixPermissions: 0o444], ofItemAtPath: file.path)
        let r2 = SkimKeptFile.write(Data("newer".utf8), to: file)
        XCTAssertFalse(r2.ok); XCTAssertEqual(r2.errors.count, 2)
        try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path)
    }
}
