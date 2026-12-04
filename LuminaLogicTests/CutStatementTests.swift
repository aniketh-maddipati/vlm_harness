import XCTest
@testable import Lumina

/// The cut statement (`CutStatement`, `CutStore`): every case in `design/handoff/lumina-skim/lumina-cut.cases.json`,
/// the file the page's twin (`lumina-cut.test.mjs`) runs too, so both read, print and place a film alike; and a
/// statement saved per shoot reads back exactly after a relaunch. Foundation only.
final class CutStatementTests: XCTestCase {
    private struct Cases: Decodable {
        struct Norm: Decodable { var `in`: String; var out: String }
        struct Refuse: Decodable { var text: String; var error: String }
        struct Line: Decodable { var text: String; var shots: [[Item]]; var length: Int64 }
        struct Frames: Decodable { var fps: [Int64]; var us: Int64; var frames: Int64 }
        enum Item: Decodable, Equatable {
            case s(String), n(Int64)
            init(from d: Decoder) throws {
                let c = try d.singleValueContainer()
                if let v = try? c.decode(Int64.self) { self = .n(v) } else { self = .s(try c.decode(String.self)) }
            }
        }
        var roundtrip: [String]
        var normalize: [Norm]
        var refuse: [Refuse]
        var timeline: [Line]
        var frames: [Frames]
        var micros: [[Double]]
    }

    private func cases() throws -> Cases {
        var d = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        for _ in 0..<4 {
            let u = d.appendingPathComponent("design/handoff/lumina-skim/lumina-cut.cases.json")
            if let data = try? Data(contentsOf: u) { return try JSONDecoder().decode(Cases.self, from: data) }
            d = d.deletingLastPathComponent()
        }
        throw XCTSkip("lumina-cut.cases.json not found")
    }

    private func read(_ t: String) -> CutStatement? { if case let .success(c) = CutStatement.parse(t) { return c }; return nil }

    func testTheSharedCasesReadPrintAndPlaceAsInThePage() throws {
        let fx = try cases()
        for t in fx.roundtrip {
            guard let c = read(t) else { XCTFail("does not read: \(t) \(CutStatement.parse(t))"); continue }
            XCTAssertEqual(c.text, t, "prints back exactly")
            XCTAssertEqual(read(c.text), c)
        }
        for t in fx.normalize { XCTAssertEqual(read(t.in)?.text, t.out, t.in) }
        for t in fx.refuse {
            switch CutStatement.parse(t.text) {
            case .success: XCTFail("read: \(t.text)")
            case let .failure(f): XCTAssertEqual(f.description, t.error, t.text)
            }
        }
        for t in fx.timeline {
            let c = try XCTUnwrap(read(t.text))
            XCTAssertEqual(c.timeline().map { [Cases.Item.s($0.shot.id), .n($0.start), .n($0.frames)] }, t.shots)
            XCTAssertEqual(c.length, t.length)
        }
        for t in fx.frames {
            var c = CutStatement(); c.fps = .init(num: t.fps[0], den: t.fps[1])
            XCTAssertEqual(c.frames(t.us), t.frames, "\(t.us) µs")
        }
        for m in fx.micros { XCTAssertEqual(CutStatement.micros(m[0]), Int64(m[1]), "\(m[0]) s") }
    }

    func testAFramesTimeIsThatFrame() {
        for (num, den) in [(24000, 1001), (30000, 1001), (60000, 1001), (25, 1), (50, 1), (120000, 1001)] as [(Int64, Int64)] {
            var c = CutStatement(); c.fps = .init(num: num, den: den)
            for f in [0, 1, 2, 23, 24, 1000, 86313, 431568] as [Int64] { XCTAssertEqual(c.frames(c.micros(frame: f)), f, "\(num)/\(den) frame \(f)") }
        }
    }

    func testABuiltStatementPrintsWhatReadsBack() throws {
        var c = CutStatement()
        c.shots = [
            .init(id: "s1", source: .clip(path: "CLIP/C0001.MP4", inUs: CutStatement.micros(1.25), outUs: CutStatement.micros(4)), look: "ev:+0.30"),
            .init(id: "p1", source: .photo(path: "DSC0001.ARW", frames: 72)),
        ]
        c.audio = [.init(id: "m", pin: .song(path: "song.m4a", inUs: 0, atUs: 0, bpm: 120_000_000, beatUs: 512_000), gain: -6_000_000)]
        c.layers = [.init(id: "t", ref: "title:Day one", from: "s1", to: "p1")]
        XCTAssertNil(c.problem())
        XCTAssertEqual(read(c.text), c)
        XCTAssertEqual(c.length, 66 + 72, "2.75 s at 23.976 is 66 frames, the photo 72")
    }

    func testAStatementSavedForAShootReadsBackAfterARelaunch() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("cut-store-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let key = "lumina-skim:A7M3-day1-50", a = "cut v:1 fps:24000/1001\nshot id:s1 clip:C0001.MP4 in:0 out:2\n"
        let b = a + "shot id:s2 clip:C0002.MP4 in:1 out:3\n"
        XCTAssertNil(CutStore(dir: dir).get(key))
        XCTAssertNoThrow(try CutStore(dir: dir).put(key, a).get())
        XCTAssertNoThrow(try CutStore(dir: dir).put(key, b).get())
        XCTAssertEqual(CutStore(dir: dir).get(key), b, "a new store reads the last statement, byte for byte")
        XCTAssertEqual(CutStore(dir: dir).get(key, prev: true), a, "and keeps the one before")
        if case .success = CutStore(dir: dir).put(key, "cut v:9\n") { XCTFail("a statement that does not read is refused") }
        if case .success = CutStore(dir: dir).put("not-skim", a) { XCTFail("only Skim's keys") }
        XCTAssertEqual(CutStore(dir: dir).get(key), b, "nothing refused was written")
        XCTAssertNil(CutStore(dir: dir).get("lumina-skim:other"))
    }
}
