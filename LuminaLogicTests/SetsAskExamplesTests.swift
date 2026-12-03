import XCTest
@testable import Lumina

/// The ask line's level 2 (SetsAskExamples, `lumina.askExamples`): the nearest known ask by Apple's sentence embedding, its
/// program with the slots filled from the ask, compound asks clause by clause, a domain by the nearest examples' vote, and the
/// bundled examples (Tools/ask-examples/build.py). Measured on the planner's held rows: Tools/ask-examples/README.md.
final class SetsAskExamplesTests: XCTestCase {
    private func json(_ s: String) -> [String: Any] { (try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any]) ?? [:] }

    func testSlotsAreFilledFromTheAsk() throws {
        let p = #"{"do":[{"on":{"best":"score","in":{"match":"street"},"n":10},"op":"keep"}],"v":1}"#
        let f = json(SetsAskExamples.fill(p, example: "top ten keepers of the street stuff", ask: "top 3 keepers of the boat stuff"))
        let on = try XCTUnwrap(((f["do"] as? [[String: Any]])?.first)?["on"] as? [String: Any])
        XCTAssertEqual(on["n"] as? Int, 3, "ten → 3")
        XCTAssertEqual((on["in"] as? [String: Any])?["match"] as? String, "boat", "street → boat")
        XCTAssertEqual(((f["do"] as? [[String: Any]])?.first)?["op"] as? String, "keep", "op names never change")
        XCTAssertEqual(f["v"] as? Int, 1, "nor the program's version")
        // plural to singular: the example's ask says "storefronts", its program "storefront"
        let s = json(SetsAskExamples.fill(#"{"do":[{"on":{"match":"storefront"},"op":"view"}],"v":1}"#, example: "show the storefronts", ask: "show the boats"))
        XCTAssertEqual(((((s["do"] as? [[String: Any]])?.first)?["on"]) as? [String: Any])?["match"] as? String, "boat")
        // times
        let t = json(SetsAskExamples.fill(#"{"do":[{"on":{"where":{"time":{"from":"09:30","to":"10:00"}}},"op":"view"}],"v":1}"#, example: "between 09:30 and 10:00", ask: "between 14:00 and 15:30"))
        XCTAssertTrue(String(describing: t).contains("14:00") && String(describing: t).contains("15:30"), "\(t)")
        // nothing changed: the same program
        XCTAssertEqual(SetsAskExamples.fill(p, example: "stitch these", ask: "stitch these"), p)
    }

    func testCompoundAsksSplitIntoClauses() {
        XCTAssertEqual(SetsAskExamples.clauses("storefronts, then open their stacks"), ["storefronts", "open their stacks"])
        XCTAssertEqual(SetsAskExamples.clauses("keep the sharpest and then warmer; save"), ["keep the sharpest", "warmer", "save"])
        XCTAssertEqual(SetsAskExamples.clauses("people and dogs"), ["people and dogs"], "and alone joins things, not steps")
    }

    func testDomainIsTheLastChangeOpsElseTheLastOps() {
        XCTAssertEqual(SetsAskExamples.domain(of: #"{"v":1,"do":[{"op":"view","on":{"match":"x"}},{"op":"keep","on":"@screen"}]}"#), "edit")
        XCTAssertEqual(SetsAskExamples.domain(of: #"{"v":1,"do":[{"op":"view","on":{"match":"x"}},{"op":"group","by":"scene"}]}"#), "layout")
        XCTAssertEqual(SetsAskExamples.domain(of: #"{"v":1,"do":[{"op":"tv","on":"@these"}]}"#), "view")
        XCTAssertEqual(SetsAskExamples.domain(of: #"{"v":1,"do":[{"op":"export","on":"@kept","as":"jpeg"}]}"#), "export")
        XCTAssertEqual(SetsAskExamples.domain(of: #"{"v":1,"do":[{"cant":"print"}]}"#), "decline")
        XCTAssertEqual(SetsAskExamples.ops(of: #"{"v":1,"do":[{"for":"r","in":{"groups":"scene"},"do":[{"op":"keep","on":{"best":"sharp","n":2,"in":"$r"}}]},{"ask":"which?"}]}"#), ["keep", "<ask>"])
    }

    func testDecodeKeepsOnlyExamplesWithAProgram() {
        let d = Data(#"[{"ask":"stitch these","program":{"v":1,"do":[{"op":"stitch","on":"@these"}]},"src":"spec"},{"ask":"x"},{"program":{}},{"ask":"y","program":"not json"}]"#.utf8)
        let e = SetsAskExamples.decode(d)
        XCTAssertEqual(e.map(\.ask), ["stitch these"])
        XCTAssertEqual(e.first?.domain, "edit")
    }

    func testTheBundledExamplesAnswerAParaphrase() async throws {
        let ex = SetsAskExamples.bundled()
        guard !ex.isEmpty else { throw XCTSkip("no ask-examples.json in the test host's bundle") }
        XCTAssertGreaterThan(ex.count, 1000)
        XCTAssertFalse(ex.contains { $0.src == "owner" }, "the owner's own asks stay in ~/LuminaEvidence")
        let s = SetsAskExamples(examples: ex)
        let first = await s.answer("stitch these 3 into a panorama")
        XCTAssertFalse(first.ready, "the vectors are built in the background on the first call")
        let built = await s.ready(wait: true)
        XCTAssertTrue(built)
        let t = Date()
        let a = await s.answer("stitch these into one panorama")
        let ms = Date().timeIntervalSince(t) * 1000
        XCTAssertTrue(a.hits.first.map { SetsAskExamples.ops(of: $0.example.program).contains("stitch") } ?? false, "\(a.hits.first?.example.ask ?? "")")
        XCTAssertNotNil(a.program); XCTAssertLessThanOrEqual(a.d ?? 9, SetsAskExamples.limit)
        XCTAssertEqual(a.domain, "edit")
        XCTAssertTrue(a.ops.contains("stitch") && a.ops.count <= 8)
        XCTAssertLessThan(ms, 50, "an ask once the vectors are built")
        let far = await s.answer("what is the capital of peru")
        XCTAssertNil(far.program, "nothing near enough: no program")
    }

    func testTheShootsKeptAsksJoinTheIndex() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("askex-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        for (q, o, p) in [("zebra crossings at dusk please", "kept", #"{"v":1,"do":[{"op":"view","on":{"match":"zebra crossing"}}]}"#),
                          ("undone one", "undo", #"{"v":1,"do":[{"op":"view","on":{"match":"u"}}]}"#)] {
            let r = SetsAskLog.record(["q": q, "outcome": o, "program": try JSONSerialization.jsonObject(with: Data(p.utf8))], build: "debug")!
            try SetsAskLog.append(SetsAskLog.line(r)!, in: dir)
        }
        let s = SetsAskExamples(examples: SetsAskExamples.decode(Data(#"[{"ask":"stitch these","program":{"v":1,"do":[{"op":"stitch","on":"@these"}]}}]"#.utf8)))
        _ = await s.ready(wait: true)
        await s.useShoot(log: dir.appendingPathComponent(SetsAskLog.file))
        let h = await s.nearest("zebra crossings at dusk", k: 3)
        XCTAssertEqual(h.first?.example.src, "shoot")
        XCTAssertFalse(h.contains { $0.example.ask == "undone one" }, "only kept asks")
    }
}
