import XCTest
@testable import Lumina

/// The ask line's image match as it ships (SetsAskMatch, SetsAskCoreML, SetsAskTokenizer): the bundled SigLIP 2 models,
/// loaded on first use and never at launch, the tokenizer held to the `tokenizers` library's ids, the scale and bias
/// read from the model, the kept sets equal to the research server's on the 58 card photos, a live ask before the fill,
/// and a query after an unload loading the models again. The models come from the test host's bundle
/// (Scripts/embed_ask_models.sh), the oracle and the photos from ~/LuminaEvidence (personal data, never the repo):
/// without them the tests that need them skip and say so.
final class SetsAskMatchTests: XCTestCase {
    /// The user's own home, not the sandboxed test host's container (`LUMINA_EVIDENCE` names another evidence root).
    private static let evidence: URL = {
        if let p = ProcessInfo.processInfo.environment["LUMINA_EVIDENCE"], !p.isEmpty { return URL(fileURLWithPath: p).appendingPathComponent("vision-router", isDirectory: true) }
        let home = getpwuid(getuid()).flatMap { String(validatingCString: $0.pointee.pw_dir) } ?? NSHomeDirectory()
        return URL(fileURLWithPath: home).appendingPathComponent("LuminaEvidence/vision-router", isDirectory: true)
    }()
    private static let oracleURL = evidence.appendingPathComponent("ship/oracle.json")
    private static let thumbs = evidence.appendingPathComponent("thumbs", isDirectory: true)
    private static let shipping = evidence.appendingPathComponent("shipping", isDirectory: true)

    struct Oracle: Decodable {
        struct Tokens: Decodable { let text: String; let ids: [Int32] }
        struct Server: Decodable { let best: Double; let cut: Double; let kept: [String]; let p: [String: Double] }
        let model: String, scale: Double, bias: Double, prompt: String
        let tokens: [Tokens]
        let files: [String]
        let server: [String: Server]
    }

    private var dir: URL!
    private var ingest: SetsIngest!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("askmatch-\(UUID().uuidString)/Shoot", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        ingest = SetsIngest(workers: 2)
        ingest.register(dir)
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir.deletingLastPathComponent()) }

    private func oracle() throws -> Oracle {
        guard let d = try? Data(contentsOf: Self.oracleURL) else { throw XCTSkip("no oracle at \(Self.oracleURL.path) (Tools/vision-router/shipping/siglip_ship.py writes it)") }
        return try JSONDecoder().decode(Oracle.self, from: d)
    }

    private func bundled() throws {
        guard SetsAskCoreML.bundled("SiglipImage", in: .main) != nil, SetsAskCoreML.bundled("SiglipText", in: .main) != nil,
              Bundle.main.url(forResource: "siglip-tokenizer", withExtension: "bin") != nil else {
            throw XCTSkip("the test host carries no ask models (Scripts/embed_ask_models.sh found none at ~/LuminaEvidence/vision-router/ship)")
        }
    }

    /// The 58 card photos as files of a shoot: eight bytes of head, then the JPEG (a preview's range starts past 0).
    private func photos(_ o: Oracle) throws -> [(String, SetsIngest.Preview)] {
        guard FileManager.default.fileExists(atPath: Self.thumbs.appendingPathComponent(o.files[0]).path) else { throw XCTSkip("no card thumbs at \(Self.thumbs.path)") }
        return try o.files.map { f in
            let j = try Data(contentsOf: Self.thumbs.appendingPathComponent(f))
            try (Data(count: 8) + j).write(to: dir.appendingPathComponent(f))
            return (f, SetsIngest.Preview(rel: "Shoot/\(f)", offset: 8, length: j.count, orientation: 1))
        }
    }

    private func wait(_ s: Double, until ok: @Sendable () async -> Bool) async {
        let t0 = ContinuousClock.now
        while await !ok(), ContinuousClock.now - t0 < .seconds(s) { try? await Task.sleep(for: .milliseconds(25)) }
    }

    private static func kept(_ sc: [SetsIngest.Preview: Double]) -> Set<String> {
        let best = sc.values.max() ?? 0, cut = max(SetsAskMatch.floor, SetsAskMatch.rel * best)
        return Set(sc.filter { $0.value >= cut }.map { String($0.key.rel.dropFirst("Shoot/".count)) })
    }

    // MARK: Labels

    /// "tower" is its own label: a "not the tower" never drops the clock towers or the skyscrapers (owner, 2026-12-03).
    func testTowerIsTheTowerLabelAlone() {
        XCTAssertEqual(SetsAskMatch.labels(for: "tower"), ["tower"])
        XCTAssertEqual(SetsAskMatch.labels(for: "towers"), ["towers", "tower"])
        XCTAssertFalse(SetsAskMatch.labels(for: "the tower").contains("clock tower"))
        XCTAssertEqual(SetsAskMatch.labels(for: "clock tower"), ["clock tower"])
        XCTAssertEqual(SetsAskMatch.labels(for: "car"), ["car", "automobile"])
    }

    // MARK: A18, the band with Vision's labels

    /// Owner, 2026-12-03: the A18 band only together with Vision's labels, never on SigLIP alone.
    func testTheBandNeedsLabels() {
        typealias M = SetsAskMatch
        // Found: a best of 0.03 is found once labels are read, not on SigLIP alone; nothing under the word's floor.
        XCTAssertTrue(M.isFound(best: 0.03, sure: false, labelsRead: true))
        XCTAssertFalse(M.isFound(best: 0.03, sure: false, labelsRead: false))
        XCTAssertTrue(M.isFound(best: 0.12, sure: false, labelsRead: false))
        XCTAssertTrue(M.isFound(best: 0.01, sure: true, labelsRead: false))
        XCTAssertFalse(M.isFound(best: 0.005, sure: true, labelsRead: true))
        // A kept photo at 0.3 × the best: shown when its labels are read, can't tell without them.
        XCTAssertEqual(M.place(score: 0.012, best: 0.04, isFound: true, voice: false, labelsRead: true, check: nil), .shown)
        XCTAssertEqual(M.place(score: 0.012, best: 0.04, isFound: true, voice: false, labelsRead: false, check: nil), .unsure)
        // Under the band, labels read: can't tell; a label it may mean (voice) shows it.
        XCTAssertEqual(M.place(score: 0.008, best: 0.04, isFound: true, voice: false, labelsRead: true, check: nil), .unsure)
        XCTAssertEqual(M.place(score: 0.008, best: 0.04, isFound: true, voice: true, labelsRead: false, check: nil), .shown)
        // Not found: nothing is shown, whatever the band; under the floor, nothing is even unsure.
        XCTAssertEqual(M.place(score: 0.03, best: 0.03, isFound: false, voice: false, labelsRead: true, check: nil), .unsure)
        XCTAssertNil(M.place(score: 0.005, best: 0.005, isFound: false, voice: true, labelsRead: true, check: nil))
        // The 4B's answer wins: no is out, can't tell is unsure, yes is shown.
        XCTAssertNil(M.place(score: 0.2, best: 0.2, isFound: true, voice: true, labelsRead: true, check: "no"))
        XCTAssertEqual(M.place(score: 0.2, best: 0.2, isFound: true, voice: true, labelsRead: true, check: "can't tell"), .unsure)
        XCTAssertEqual(M.place(score: 0.009, best: 0.2, isFound: true, voice: false, labelsRead: false, check: "yes"), .shown)
        // A strong photo stands alone, labels or not (Release before A18).
        XCTAssertEqual(M.place(score: 0.11, best: 0.5, isFound: true, voice: false, labelsRead: false, check: nil), .shown)
    }

    // MARK: Tokenizer

    func testTheTokenizerGivesTheLibrarysIds() throws {
        try bundled()
        let o = try oracle()
        let tok = try SetsAskTokenizer(contentsOf: Bundle.main.url(forResource: "siglip-tokenizer", withExtension: "bin")!)
        XCTAssertEqual(tok.length, 64); XCTAssertEqual(tok.eos, 1); XCTAssertEqual(tok.pad, 0)
        XCTAssertGreaterThan(tok.merges, 500_000)
        var wrong: [String] = []
        for t in o.tokens {
            let ids = tok.ids(o.prompt.replacingOccurrences(of: "{}", with: t.text))
            if ids != t.ids { wrong.append("\(t.text.prefix(30)) → \(ids.prefix(12)) ≠ \(t.ids.prefix(12))") }
        }
        XCTAssertEqual(wrong, [], "\(wrong.count) of \(o.tokens.count) strings tokenize differently from the tokenizers library")
        // A phrase longer than the model takes is cut to 63 tokens and still ends in <eos>.
        let long = tok.ids(String(repeating: "word ", count: 100))
        XCTAssertEqual(long.count, 64); XCTAssertEqual(long[63], 1); XCTAssertFalse(long.contains(0))
    }

    func testTheTablesRefuseAnotherFile() {
        XCTAssertThrowsError(try SetsAskTokenizer(data: Data("not a table".utf8)))
        XCTAssertThrowsError(try SetsAskTokenizer(data: Data("LTK1".utf8) + Data(count: 24)))
    }

    // MARK: The models

    func testScaleAndBiasAreReadFromTheModel() throws {
        try bundled()
        let o = try oracle()
        let m = try SetsAskCoreML()
        XCTAssertEqual(m.scale, o.scale, accuracy: 1e-4, "the logit scale (exp) the model was converted with")
        XCTAssertEqual(m.bias, o.bias, accuracy: 1e-4)
        XCTAssertEqual(m.dim, 768)
        XCTAssertEqual(m.prompt, o.prompt)
        XCTAssertFalse(m.name.isEmpty)
        XCTAssertNotEqual(m.name, o.model, "the index's name tells the Core ML vectors from the server's: the two are never mixed")
    }

    func testNothingLoadsUntilAsked() async throws {
        try bundled()
        let m = SetsAskMatch(ingest: ingest)
        let loaded = await m.loaded, stats = await m.stats
        XCTAssertFalse(loaded); XCTAssertEqual(stats.loads, 0)
        let n0 = await m.indexed([]), k0 = await m.kept([])
        XCTAssertEqual(n0, 0); XCTAssertNil(k0)
    }

    /// The kept sets on the 58 card photos for the 20 queries, against the research server's (the oracle), and the numbers
    /// the shipping report asks for: load time, footprint, ms per photo, ms per query. Written to
    /// ~/LuminaEvidence/vision-router/shipping/xctest-match.json.
    func testKeptSetsEqualTheServers() async throws {
        try bundled()
        let o = try oracle()
        let ps = try photos(o)
        let items = ps.map(\.1)
        let m = SetsAskMatch(ingest: ingest)
        let saves = Saves()
        await m.fill(items) { saves.add() }
        await wait(120) { let n = await m.indexed(items), nm = await m.noModel; return n == items.count || nm }
        let noModel = await m.noModel
        XCTAssertFalse(noModel, "the models did not load")
        let filled = await m.indexed(items)
        XCTAssertEqual(filled, items.count)
        await wait(2) { let r = await m.running; return !r }
        XCTAssertGreaterThanOrEqual(saves.count, 1, "the index is saved at the end of a fill")
        let queries = o.server.keys.sorted()
        var same = 0, diffs: [String] = [], bestMoves: [Double] = []
        var mine: [String: [String]] = [:]
        for q in queries {
            guard let sc = await m.scores([q], items) else { XCTFail("no scores for \(q)"); continue }
            let k = Self.kept(sc), ref = Set(o.server[q]!.kept)
            mine[q] = k.sorted()
            bestMoves.append(abs((sc.values.max() ?? 0) - o.server[q]!.best))
            if k == ref { same += 1 } else { diffs.append("\(q): kept \(k.sorted()) vs the server's \(ref.sorted())") }
        }
        // The three phrases named in the brief must agree exactly; across the 20, the Python measure gave 19 (SHIPPING.md §1).
        for q in ["buildings lit up at night", "the Bund", "a red car"] {
            XCTAssertEqual(Set(mine[q] ?? []), Set(o.server[q]!.kept), "kept set for “\(q)” differs from the server's")
        }
        XCTAssertGreaterThanOrEqual(same, 18, "kept sets equal to the server's on \(same) of \(queries.count); differences: \(diffs)")
        // A second query from the same phrase: the text model answers in the ms the brief asks for (< 10 ms a query).
        var queryMs: [Double] = []
        for q in queries {
            let t0 = ContinuousClock.now
            _ = await m.scores([q], items)
            queryMs.append((ContinuousClock.now - t0) / .milliseconds(1))
        }
        queryMs.sort()
        XCTAssertLessThan(queryMs[queryMs.count / 2], 10, "a query (tokenizer + text model + 58 dot products) takes \(queryMs[queryMs.count / 2]) ms median")
        let st = await m.stats
        let kept = await m.kept(items)
        XCTAssertNotNil(kept)
        let bytes = kept?.count ?? 0
        let report: [String: Any] = [
            "date": ISO8601DateFormatter().string(from: Date()), "model": await m.modelName, "photos": items.count, "queries": queries.count,
            "kept_same": same, "kept_diffs": diffs, "best_p_moves_max": bestMoves.max() ?? 0,
            "load_ms": st.loadMs, "footprint_before_mb": st.footprintBeforeMB, "footprint_after_mb": st.footprintAfterMB, "footprint_now_mb": SetsAskMatch.footprintMB(),
            "photo_model_ms_mean": st.photos > 0 ? st.photoMs / Double(st.photos) : 0, "photos_embedded": st.photos,
            "query_ms_median": queryMs[queryMs.count / 2], "query_ms_p95": queryMs[min(queryMs.count - 1, Int(Double(queryMs.count) * 0.95))],
            "query_ms_first": st.queries > 0 ? st.queryMs / Double(st.queries) : 0, "fill_waited_chunks": st.waited, "siglip_json_bytes": bytes,
        ]
        // The sandboxed test host may not write to the user's home: the line in the log is the copy that always lands.
        if let d = try? JSONSerialization.data(withJSONObject: report, options: [.sortedKeys]), let line = String(data: d, encoding: .utf8) {
            print("xctest-match.json " + line)
            try? FileManager.default.createDirectory(at: Self.shipping, withIntermediateDirectories: true)
            try? d.write(to: Self.shipping.appendingPathComponent("xctest-match.json"))
        }
        // The index survives a round trip through siglip.json and refuses another model's file.
        let again = SetsAskMatch(ingest: ingest)
        await again.seed(kept!)
        let againN = await again.indexed(items)
        XCTAssertEqual(againN, items.count)
        let other = SetsAskMatch(ingest: ingest)
        var k = try JSONDecoder().decode(SetsAskMatch.Kept.self, from: kept!); k.model = o.model
        await other.seed(try JSONEncoder().encode(k))
        let otherN = await other.indexed(items)
        XCTAssertEqual(otherN, items.count, "an empty index takes any one file")
        await other.seed(kept!)
        let otherModel = await other.modelName
        XCTAssertEqual(otherModel, o.model, "a second file from another model is refused")
    }

    /// A live ask runs before the fill: while one is in flight the fill embeds nothing, and goes on once it is answered.
    func testALiveAskRunsBeforeTheFill() async throws {
        try bundled()
        let o = try oracle()
        let items = try photos(o).map(\.1)
        let m = SetsAskMatch(ingest: ingest)
        await m.enter()                                   // what `scores` does on its way in
        await m.fill(items) {}
        await wait(60) { await m.loaded }
        let loaded = await m.loaded
        XCTAssertTrue(loaded, "the fill loads the models")
        try? await Task.sleep(for: .milliseconds(400))
        let during = await m.indexed(items), waited = await m.stats.waited
        XCTAssertEqual(during, 0, "nothing is embedded while an ask is in flight")
        XCTAssertGreaterThan(waited, 0, "the fill waited at its gate")
        await m.leave()
        await wait(60) { let n = await m.indexed(items); return n == items.count }
        let after = await m.indexed(items)
        XCTAssertEqual(after, items.count, "the fill goes on once the ask is answered")
    }

    /// Memory pressure drops the models; the next ask loads them again (here without the minute's cool-down a real
    /// pressure event adds), and the index is still there.
    func testAQueryWithTheModelsUnloadedLoadsThem() async throws {
        try bundled()
        let o = try oracle()
        let items = try photos(o).prefix(4).map(\.1)
        let m = SetsAskMatch(ingest: ingest)
        await m.fill(items) {}
        await wait(60) { let n = await m.indexed(items); return n == items.count }
        let filled = await m.indexed(items)
        XCTAssertEqual(filled, items.count)
        await m.unload(cool: false)
        let loaded1 = await m.loaded, unloads = await m.stats.unloads, still = await m.indexed(items)
        XCTAssertFalse(loaded1)
        XCTAssertEqual(unloads, 1)
        XCTAssertEqual(still, items.count, "the index stays")
        let sc = await m.scores(["a red car"], items)
        XCTAssertEqual(sc?.count, items.count, "the ask loads the models again and answers")
        let loaded2 = await m.loaded, loads = await m.stats.loads
        XCTAssertTrue(loaded2)
        XCTAssertEqual(loads, 2)
        // With the cool-down, nothing loads for a minute: the ask answers nil, the page says so, and nothing is thrashed.
        await m.unload()
        let cooled = await m.scores(["a red car"], items), loaded3 = await m.loaded
        XCTAssertNil(cooled)
        XCTAssertFalse(loaded3)
    }

    /// Two asks while the models load (the first ask after launch, and the preview typed before it): both wait for the
    /// one load and both answer. Before, the one that resumed first could read the models before they were stored and
    /// answer nil ("image match not answering", Release 1896).
    func testAsksDuringTheLoadAllAnswer() async throws {
        try bundled()
        let o = try oracle()
        let items = try photos(o).prefix(4).map(\.1)
        let m = SetsAskMatch(ingest: ingest)
        await m.fill(items) {}
        await wait(60) { let n = await m.indexed(items); return n == items.count }
        for _ in 0..<3 {
            await m.unload(cool: false)
            async let a = m.scores(["boats"], items)
            async let b = m.scores(["a red car"], items)
            async let c = m.scores(["night"], items)
            let (ra, rb, rc) = await (a, b, c)
            XCTAssertEqual(ra?.count, items.count, "the ask that started the load answers")
            XCTAssertEqual(rb?.count, items.count, "an ask that waited on the load answers too")
            XCTAssertEqual(rc?.count, items.count, "an ask that waited on the load answers too")
        }
    }

    /// A shoot whose index is whole starts no fill, so before the warm-up nothing loaded the models until the first ask,
    /// which then sat through the cold load (over 8 s, live-loop 47cd9865). A fill call warms them at .utility: loaded, the
    /// text model run once, and the first ask after it neither loads again nor waits.
    func testAWholeIndexStillWarmsTheModelsForTheFirstAsk() async throws {
        try bundled()
        let o = try oracle()
        let items = try photos(o).prefix(4).map(\.1)
        let m = SetsAskMatch(ingest: ingest)
        await m.fill(items) {}
        await wait(60) { let n = await m.indexed(items); return n == items.count }
        await wait(60) { await m.stats.warms >= 1 }   // the fill's own warm (it runs the text model the fill doesn't)
        await m.unload(cool: false)
        await m.fill(items) {}                       // the index is whole: no fill runs, the warm still does
        let running = await m.running
        XCTAssertFalse(running)
        await wait(60) { await m.stats.warms >= 2 }
        let loaded = await m.loaded, loads = await m.stats.loads
        XCTAssertTrue(loaded, "warmed without an ask")
        XCTAssertEqual(loads, 2)
        let t0 = ContinuousClock.now
        let sc = await m.scores(["a red car"], items)
        let ms = (ContinuousClock.now - t0) / .milliseconds(1)
        XCTAssertEqual(sc?.count, items.count)
        let loads2 = await m.stats.loads
        XCTAssertEqual(loads2, 2, "the first ask finds the models loaded")
        XCTAssertLessThan(ms, 1000, "the first ask after the warm answers in well under a second")
        await m.unload()                             // memory pressure: no warm within the cool-down
        await m.warm(after: .zero)
        try? await Task.sleep(for: .milliseconds(300))
        let cooled = await m.loaded
        XCTAssertFalse(cooled)
    }

    private nonisolated final class Saves: @unchecked Sendable {
        private let lock = NSLock(); private var n = 0
        func add() { lock.withLock { n += 1 } }
        var count: Int { lock.withLock { n } }
    }
}
