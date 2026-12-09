import XCTest
@testable import Lumina

/// Skim's clip search (SkimSee, the bridge's `skimSee`): what the page may send, the cut, and the session that keeps one
/// vector a frame in memory and reads one batch at a time at `.utility`, with a stand-in for the image match. The last
/// test is the measure on the T7 fixture's frames with the bundled models (docs/video/CLIP-SEARCH.md): it runs only when
/// `~/LuminaEvidence/skim-see/run` names what to measure, and skips otherwise.
final class SkimSeeTests: XCTestCase {
    /// A stand-in for the image match: a JPEG's vector is the one-hot of its third byte, a phrase's the one-hot of its
    /// first letter, so "b…" finds the frames whose third byte is "b". Scale 20, bias −10: a match is 0.99995, a miss 0.00005.
    actor Fake: SkimSeeReader {
        var present = true
        var slowed: Bool { false }
        var answers = true
        var gate: CheckedContinuation<Void, Never>?
        var hold = false
        private(set) var batches = 0, running = 0, most = 0, priorities: [TaskPriority] = []
        private(set) var waitingForGate = false

        func set(present p: Bool) { present = p }
        func set(answers a: Bool) { answers = a }
        func set(hold h: Bool) { hold = h }
        func open() { hold = false; gate?.resume(); gate = nil }

        nonisolated static func hot(_ k: UInt8) -> [Float] { var v = [Float](repeating: 0, count: 256); v[Int(k)] = 1; return v }

        func vectors(jpegs: [Data], priority: TaskPriority) async -> [[Float]?]? {
            batches += 1; running += 1; most = max(most, running); priorities.append(Task.currentPriority)
            defer { running -= 1 }
            if hold { waitingForGate = true; await withCheckedContinuation { gate = $0 }; waitingForGate = false }
            guard answers else { return nil }
            return jpegs.map { $0.count > 2 ? Self.hot($0[$0.startIndex + 2]) : nil }
        }

        func vectors(texts: [String]) async -> (vectors: [[Float]], scale: Double, bias: Double)? {
            guard answers else { return nil }
            return (texts.map { Self.hot($0.utf8.first ?? 0) }, 20, -10)
        }
    }

    /// A "JPEG" for the stand-in: the magic, then the letter its vector is.
    private func frame(_ id: String, _ t: Double, _ letter: Character) -> [String: Any] {
        ["id": id, "t": t, "frame": Data([0xFF, 0xD8, letter.asciiValue!, 0, 0]).base64EncodedString()]
    }

    private func settled(_ s: SkimSee.Session, file: StaticString = #filePath, line: UInt = #line) async {
        for _ in 0..<400 { if (await s.status("ok")["waiting"] as? Int) == 0 { return }; try? await Task.sleep(for: .milliseconds(5)) }
        XCTFail("the reading never finished", file: file, line: line)
    }

    // MARK: What the page may send

    func testWordsAreAFewPlainWords() {
        XCTAssertEqual(SkimSee.words("  The  Dog "), "the dog")
        XCTAssertEqual(SkimSee.words("kurthas"), "kurthas")
        XCTAssertEqual(SkimSee.words("the bride’s dress"), "the bride's dress")
        XCTAssertNil(SkimSee.words("a"))
        XCTAssertNil(SkimSee.words("12 34"))
        XCTAssertNil(SkimSee.words("<img src=x>"))
        XCTAssertNil(SkimSee.words(String(repeating: "a", count: SkimSee.letters + 1)))
        XCTAssertNil(SkimSee.words(7))
    }

    func testFramesThatAreNotJPEGsAreLeftOut() {
        let ok = frame("C1", 1.5, "a")
        let got = SkimSee.frames([ok, ["id": "C1", "t": 2.0, "frame": Data("GIF89a".utf8).base64EncodedString()], ["id": "", "t": 1.0, "frame": ok["frame"]!],
                                  ["id": "C2", "t": Double.nan, "frame": ok["frame"]!], ["id": "C2", "t": -1.0, "frame": ok["frame"]!], ["id": "C2", "t": 1.0, "frame": "not base64 !"], "junk"])
        XCTAssertEqual(got?.map(\.id), ["C1"])
        XCTAssertEqual(got?.first?.ms, 1500)
        XCTAssertNil(SkimSee.frames("frames"))
        XCTAssertNil(SkimSee.frames([Any]()))
        XCTAssertNil(SkimSee.frames(Array(repeating: ok, count: SkimSee.batch + 1)), "more than a batch is refused whole")
    }

    // MARK: The cut

    func testNothingIsFoundUnderTheFloor() {
        XCTAssertEqual(SkimSee.found([.init(id: "a", t: 0, p: SkimSee.floor * 0.99), .init(id: "b", t: 0, p: 0.001)]), [])
        XCTAssertEqual(SkimSee.found([]), [])
    }

    func testClipsNearTheBestAreShownBestFirst() {
        let top = 0.8
        let got = SkimSee.found([.init(id: "far", t: 0, p: top * SkimSee.rel * 0.9), .init(id: "near", t: 3, p: top * SkimSee.rel * 1.1), .init(id: "best", t: 7, p: top)])
        XCTAssertEqual(got.map(\.id), ["best", "near"])
        // The floor holds when the best is only just found: nothing under it rides along.
        let low = SkimSee.found([.init(id: "best", t: 0, p: SkimSee.floor * 1.2), .init(id: "under", t: 0, p: SkimSee.floor * 0.9)])
        XCTAssertEqual(low.map(\.id), ["best"])
    }

    // MARK: The session

    func testAClipIsFoundAtItsBestFrame() async {
        let fake = Fake(), s = SkimSee.Session()
        let a = await SkimSee.answer(["shoot": "day1", "frames": [frame("C1", 1, "a"), frame("C1", 5, "b"), frame("C2", 2, "a"), frame("C3", 4, "c")]], reader: fake, session: s)
        XCTAssertEqual(a["state"] as? String, "ok")
        await settled(s)
        let st = await SkimSee.answer(["shoot": "day1"], reader: fake, session: s)
        XCTAssertEqual(st["clips"] as? Int, 3); XCTAssertEqual(st["frames"] as? Int, 4); XCTAssertEqual(st["waiting"] as? Int, 0)
        let r = await SkimSee.answer(["shoot": "day1", "words": "bananas"], reader: fake, session: s)
        XCTAssertEqual(r["state"] as? String, "done")
        let found = r["found"] as? [[String: Any]]
        XCTAssertEqual(found?.count, 1)
        XCTAssertEqual(found?.first?["id"] as? String, "C1")
        XCTAssertEqual(found?.first?["t"] as? Double, 5)
        let none = await SkimSee.answer(["shoot": "day1", "words": "zebra"], reader: fake, session: s)
        XCTAssertEqual((none["found"] as? [[String: Any]])?.count, 0, "words no frame shows find nothing")
        XCTAssertEqual(none["state"] as? String, "done")
    }

    func testTheSameFrameSentAgainIsOneFrame() async {
        let fake = Fake(), s = SkimSee.Session()
        for _ in 0..<2 { _ = await SkimSee.answer(["shoot": "d", "frames": [frame("C1", 1, "a")]], reader: fake, session: s); await settled(s) }
        let st = await s.status("ok")
        XCTAssertEqual(st["frames"] as? Int, 1)
    }

    func testAnotherFolderLetsGoOfTheLast() async {
        let fake = Fake(), s = SkimSee.Session()
        _ = await SkimSee.answer(["shoot": "one", "frames": [frame("C1", 1, "a")]], reader: fake, session: s)
        await settled(s)
        let r = await SkimSee.answer(["shoot": "two", "words": "apple"], reader: fake, session: s)
        XCTAssertEqual(r["clips"] as? Int, 0)
        XCTAssertEqual((r["found"] as? [[String: Any]])?.count, 0)
    }

    func testOneBatchAtATimeAtUtility() async {
        let fake = Fake(), s = SkimSee.Session()
        await fake.set(hold: true)
        for k in 0..<3 { let a = await SkimSee.answer(["shoot": "d", "frames": [frame("C\(k)", 1, "a")]], reader: fake, session: s); XCTAssertEqual(a["state"] as? String, "ok") }
        for _ in 0..<400 { if await fake.waitingForGate { break }; try? await Task.sleep(for: .milliseconds(5)) }
        // One is being read, two wait: two more fit, the next is told to come back.
        for k in 3..<5 { let a = await SkimSee.answer(["shoot": "d", "frames": [frame("C\(k)", 1, "a")]], reader: fake, session: s); XCTAssertEqual(a["state"] as? String, "ok") }
        let busy = await SkimSee.answer(["shoot": "d", "frames": [frame("C9", 1, "a")]], reader: fake, session: s)
        XCTAssertEqual(busy["state"] as? String, "busy")
        await fake.open()
        await settled(s)
        let most = await fake.most, pr = await fake.priorities, batches = await fake.batches
        XCTAssertEqual(most, 1, "never two batches in the reader at once")
        XCTAssertEqual(batches, 5)
        XCTAssertTrue(pr.allSatisfy { $0 <= .utility }, "read at .utility: \(pr)")
        let st = await s.status("ok")
        XCTAssertEqual(st["clips"] as? Int, 5)
    }

    func testABuildWithoutTheModelsSaysNo() async {
        let fake = Fake(), s = SkimSee.Session()
        await fake.set(present: false)
        for body: [String: Any] in [["shoot": "d"], ["shoot": "d", "frames": [frame("C1", 1, "a")]], ["shoot": "d", "words": "apple"], [:]] {
            let a = await SkimSee.answer(body, reader: fake, session: s)
            XCTAssertEqual(a["state"] as? String, "no")
        }
        let batches = await fake.batches
        XCTAssertEqual(batches, 0, "nothing is read")
    }

    func testModelsThatCantLoadJustNowSayWait() async {
        let fake = Fake(), s = SkimSee.Session()
        await fake.set(answers: false)
        _ = await SkimSee.answer(["shoot": "d", "frames": [frame("C1", 1, "a")]], reader: fake, session: s)
        await settled(s)
        let st = await SkimSee.answer(["shoot": "d"], reader: fake, session: s)
        XCTAssertEqual(st["state"] as? String, "wait")
        XCTAssertEqual(st["frames"] as? Int, 0, "the frames sent were let go, nothing kept")
        await fake.set(answers: true)
        _ = await SkimSee.answer(["shoot": "d", "frames": [frame("C1", 1, "a")]], reader: fake, session: s)
        await settled(s)
        let again = await SkimSee.answer(["shoot": "d"], reader: fake, session: s)
        XCTAssertEqual(again["state"] as? String, "ok")
        XCTAssertEqual(again["frames"] as? Int, 1)
    }

    func testHostileBodiesReadNothing() async {
        let fake = Fake(), s = SkimSee.Session()
        for body: [String: Any] in [["shoot": 7, "frames": [frame("C1", 1, "a")]], ["shoot": "d", "frames": "x"], ["shoot": "d", "frames": [["id": "C1"]]], ["shoot": "d\u{0}", "words": "apple"],
                                    ["shoot": "d", "words": ["apple"]], ["shoot": "d", "words": "<script>"]] {
            let a = await SkimSee.answer(body, reader: fake, session: s)
            XCTAssertEqual((a["found"] as? [[String: Any]])?.count ?? 0, 0)
        }
        await settled(s)
        let batches = await fake.batches
        XCTAssertEqual(batches, 0)
    }

    // MARK: The measure (this Mac only)

    /// The user's own home, not the sandboxed test host's container.
    private static let evidence: URL = {
        let home = getpwuid(getuid()).flatMap { String(validatingCString: $0.pointee.pw_dir) } ?? NSHomeDirectory()
        return URL(fileURLWithPath: home).appendingPathComponent("LuminaEvidence/skim-see", isDirectory: true)
    }()

    struct Run: Decodable { var frames: String; var phrases: [String]; var out: String; var per: [Int]? }

    /// Tools/skim-see/README.md: `run` names a folder of `<clip>-<i>.jpg` frames, the phrases and where the numbers go.
    /// Every frame goes through the op as the page sends it (8 a call), with the bundled models; then every phrase is
    /// asked, and each frame's probability, the clips `found` keeps, the times and the memory are written as JSON.
    func testMeasureOnTheFixture() async throws {
        let runURL = Self.evidence.appendingPathComponent("run")
        guard let d = try? Data(contentsOf: runURL), let run = try? JSONDecoder().decode(Run.self, from: d) else { throw XCTSkip("no measure asked for (\(runURL.path))") }
        let match = SetsAskMatch(ingest: SetsIngest(workers: 1))
        guard await match.present else { throw XCTSkip("the test host carries no ask models") }
        let dir = URL(fileURLWithPath: run.frames, isDirectory: true)
        let names = try FileManager.default.contentsOfDirectory(atPath: dir.path).filter { $0.hasSuffix(".jpg") && !$0.hasPrefix(".") }.sorted()
        var byClip: [String: [(Int, URL)]] = [:]
        for n in names { let stem = String(n.dropLast(4)); guard let dash = stem.lastIndex(of: "-"), let i = Int(stem[stem.index(after: dash)...]) else { continue }
            byClip[String(stem[..<dash]), default: []].append((i, dir.appendingPathComponent(n))) }
        try XCTSkipIf(byClip.isEmpty, "no frames in \(dir.path)")
        let s = SkimSee.Session(), before = SetsAskMatch.footprintMB(), t0 = ContinuousClock.now
        var sent = 0
        for (clip, fs) in byClip.sorted(by: { $0.key < $1.key }) {
            let batch: [[String: Any]] = try fs.sorted { $0.0 < $1.0 }.filter { run.per?.contains($0.0) ?? true }.map { ["id": clip, "t": Double($0.0), "frame": try Data(contentsOf: $0.1).base64EncodedString()] }
            guard !batch.isEmpty else { continue }
            while true {
                let a = await SkimSee.answer(["shoot": "measure", "frames": batch], reader: match, session: s)
                if (a["state"] as? String) == "busy" { try await Task.sleep(for: .milliseconds(20)); continue }
                XCTAssertEqual(a["state"] as? String, "ok"); break
            }
            sent += batch.count
        }
        for _ in 0..<60_000 { if (await s.status("ok")["waiting"] as? Int) == 0 { break }; try await Task.sleep(for: .milliseconds(5)) }
        let indexMs = (ContinuousClock.now - t0) / .milliseconds(1), after = SetsAskMatch.footprintMB()
        let st = await s.status("ok"), stats = await match.stats
        XCTAssertEqual(st["frames"] as? Int, sent)
        var phrases: [String: Any] = [:], askMs: [Double] = []
        for ph in run.phrases {
            let q0 = ContinuousClock.now
            let r = await SkimSee.answer(["shoot": "measure", "words": ph], reader: match, session: s)
            askMs.append((ContinuousClock.now - q0) / .milliseconds(1))
            guard let w = SkimSee.words(ph), let all = await s.all(w, reader: match) else { continue }
            phrases[ph] = ["found": (r["found"] as? [[String: Any]]) ?? [], "best": r["best"] ?? 0,
                           "p": all.mapValues { fr in Dictionary(uniqueKeysWithValues: fr.map { (String($0.key / 1000), ($0.value * 100_000).rounded() / 100_000) }) }] as [String: Any]
        }
        let sorted = askMs.sorted()
        let out: [String: Any] = ["clips": st["clips"] ?? 0, "frames": sent, "indexMs": indexMs.rounded(), "modelLoadMs": stats.loadMs.rounded(), "readMs": (await s.readMs).rounded(),
                                  "askMs": ["first": askMs.first ?? 0, "median": sorted.isEmpty ? 0 : sorted[sorted.count / 2], "max": sorted.last ?? 0],
                                  "footprintMB": ["before": before.rounded(), "afterIndex": after.rounded(), "afterAsks": SetsAskMatch.footprintMB().rounded()],
                                  "floor": SkimSee.floor, "rel": SkimSee.rel, "model": await match.modelName, "phrases": phrases]
        let data = try JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
        let url = URL(fileURLWithPath: run.out)
        do { try data.write(to: url) } catch {
            // The sandboxed host may not write outside its container: the numbers go to its temporary folder, and the log says where.
            let alt = FileManager.default.temporaryDirectory.appendingPathComponent(url.lastPathComponent)
            try data.write(to: alt)
            print("SKIMSEE-MEASURE \(alt.path)")
        }
    }
}
