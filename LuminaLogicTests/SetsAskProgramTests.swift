import XCTest
@testable import Lumina

/// The ask line's levels 3–4 on the Mac: the planner language (ask-ops.json, the validator), the small prompt and the planner's
/// checks, with a stand-in model (the real one, Foundation Models, is measured by Tools/ask-examples/plan.sh, never in a test).
final class SetsAskProgramTests: XCTestCase {
    private func lang() throws -> SetsAskLanguage { try XCTUnwrap(SetsAskLanguage.bundled, "ask-ops.json is bundled") }
    private func json(_ s: String) -> Any { try! JSONSerialization.jsonObject(with: Data(s.utf8)) }

    func testTheBundledLanguageIsLangMjs() throws {
        let l = try lang()
        XCTAssertEqual(l.v, 1)
        XCTAssertEqual(l.ops.count, 39)
        XCTAssertEqual(l.ops.first?.name, "view")
        XCTAssertTrue(l.refs.contains("@these") && l.by.contains("scene") && l.look.contains("wb"))
        XCTAssertEqual(l.line("look"), #"{"op":"look","on":SET,"key":"ev|wb|tint|con|hl|sh|wh|bl|vib|sat|clr|dhz|shp|nr|vig","by"?:n -10000..10000,"to"?:n -10000..10000,"auto"?:true|false}"#)
        XCTAssertEqual(l.line("stacks"), #"{"op":"stacks","v":"open|fold"}"#)
        XCTAssertNil(l.line("email"))
    }

    func testValidPrograms() throws {
        let l = try lang()
        for p in [#"{"v":1,"do":[{"op":"view","on":{"match":"storefront"}}]}"#,
                  #"{"v":1,"do":[{"op":"stacks","v":"open"}]}"#,
                  #"{"v":1,"do":[{"let":"s","be":{"where":{"tag":"boat"}}},{"op":"keep","on":{"best":"sharp","n":3,"in":"$s"}}]}"#,
                  #"{"v":1,"do":[{"op":"look","on":"@these","key":"wb","by":400}]}"#,
                  #"{"v":1,"do":[{"if":{"count":"@these","op":">","v":3},"then":[{"op":"tv","on":"@these","kind":"compare"}]}]}"#,
                  #"{"v":1,"do":[{"cant":"email is not something Lumina does"}]}"#] {
            XCTAssertEqual(l.validate(json(p)), [], p)
        }
    }

    func testInvalidPrograms() throws {
        let l = try lang()
        let cases: [(String, String)] = [
            (#"{"v":1,"do":[{"op":"view on","on":"@these"}]}"#, "unknown op"),
            (#"{"v":1,"do":[{"op":"group","on":"@these","by":"row"}]}"#, "takes no on"),
            (#"{"v":1,"do":[{"op":"view","on":{"where":{"is":"blown"}}}]}"#, "one of sharp"),
            (#"{"v":1,"do":[{"op":"view","on":"$nobody"}]}"#, "unknown variable"),
            (#"{"v":1,"do":[{"op":"look","on":"@these","key":"wb","by":400,"to":5000}]}"#, "one of by, to, auto"),
            (#"{"v":1,"do":[{"op":"keep","on":{"best":"sharp","n":9999}}]}"#, "an integer"),
            (#"{"v":2,"do":[{"op":"home"}]}"#, "must be 1"),
            (#"{"v":1,"do":[]}"#, "non-empty"),
            (#"[1]"#, "not an object"),
        ]
        for (p, want) in cases {
            let e = l.validate(json(p))
            XCTAssertTrue(e.contains { $0.contains(want) }, "\(p): \(e)")
        }
    }

    func testTheSmallPrompt() throws {
        let l = try lang()
        let long = (0..<2000).map { "rows: r\($0) 09:12 street 11" }.joined(separator: "\n")
        let p = SetsAskPrompt.build(ask: "unfurl the stacks", card: "SCREEN\nstep: pick\n" + long,
                                    ops: ["stacks", "stack", "email", "zoom", "group", "home", "back", "goto", "tv", "order", "count"],
                                    examples: [("open the stacks", #"{"v":1,"do":[{"op":"stacks","v":"open"}]}"#), ("Open the stacks", "{}"),
                                               ("fold them", #"{"v":1,"do":[{"op":"stacks","v":"fold"}]}"#), ("third", "{}")], lang: l)
        XCTAssertEqual(p.ops.count, SetsAskPrompt.maxOps, "eight wanted ops the language has, plus view")
        XCTAssertTrue(p.ops.contains("view") && p.ops.contains("stacks") && !p.ops.contains("email"))
        XCTAssertEqual(p.ops.first, "view", "in the language's order")
        XCTAssertEqual(p.examples, ["open the stacks", "fold them"], "two, one per ask text")
        XCTAssertTrue(p.system.contains(#"{"op":"stacks","v":"open|fold"}"#) && !p.system.contains(#"{"op":"count""#))
        XCTAssertTrue(p.user.hasSuffix("ASK: unfurl the stacks"))
        XCTAssertLessThanOrEqual(SetsAskPrompt.tokens(SetsAskPrompt.card(long)), SetsAskPrompt.cardTokens, "the card is cut to 1,500 tokens")
        XCTAssertLessThan(p.tokens, 2400)
    }

    func testExtractCleanAndRepair() throws {
        let l = try lang()
        let text = "Here it is:\n```json\n{\"v\":1,\"do\":[{\"op\":\"view\",\"on\":{\"match\":\"a } brace\"},\"x\":null}]}\n```"
        let p = try XCTUnwrap(SetsAskPlanner.extract(text))
        XCTAssertEqual(l.validate(p), [], "fences dropped, a brace in a string kept, nulls removed")
        let bad = json(#"{"v":1,"do":[{"op":"select","on":{"match":"storefront"}},{"op":"group","by":"row","on":"@these"},{"op":"view on"}]}"#) as! [String: Any]
        let r = try XCTUnwrap(SetsAskPlanner.repair(bad, lang: l))
        XCTAssertEqual((r["do"] as? [Any])?.count, 1, "the wrong steps dropped, the right one kept")
        XCTAssertNil(SetsAskPlanner.repair(json(#"{"v":1,"do":[{"op":"view on"}]}"#) as! [String: Any], lang: l), "nothing valid left: nil")
        XCTAssertNil(SetsAskPlanner.extract("no program here"))
    }

    private struct Stub: SetsAskPlanModel {
        let name = "stub"
        let free: String, guided: String, why: String?
        func unavailable() async -> String? { why }
        func plan(_ prompt: SetsAskPrompt.Prompt, lang: SetsAskLanguage, guided g: Bool) async throws -> String { g ? guided : free }
    }

    func testThePlannerIsOffByDefaultAndChecksWhatItGets() async throws {
        let l = try lang()
        let suite = try XCTUnwrap(UserDefaults(suiteName: "SetsAskProgramTests"))
        suite.removePersistentDomain(forName: "SetsAskProgramTests")
        XCTAssertNil(SetsAskPlanner.flag([:], defaults: suite), "off unless set")
        suite.set("fm", forKey: "askPlanner")
        XCTAssertEqual(SetsAskPlanner.flag([:], defaults: suite), "fm")
        suite.removePersistentDomain(forName: "SetsAskProgramTests")
        XCTAssertNil(SetsAskPlanner.model(for: nil))
        XCTAssertNil(SetsAskPlanner.model(for: "qwen"), "no other built-in model")

        let p = SetsAskPrompt.build(ask: "open the stacks", card: "", ops: ["stacks"], examples: [], lang: l)
        let off = await SetsAskPlanner(model: nil, off: "off").plan(p, lang: l)
        XCTAssertEqual(off["available"] as? Bool, false); XCTAssertEqual(off["why"] as? String, "off")
        let gone = await SetsAskPlanner(model: Stub(free: "", guided: "", why: "unavailable: appleIntelligenceNotEnabled")).plan(p, lang: l)
        XCTAssertEqual(gone["available"] as? Bool, false)

        let free = await SetsAskPlanner(model: Stub(free: #"{"do":[{"op":"stacks","v":"open"}]}"#, guided: "", why: nil)).plan(p, lang: l)
        XCTAssertEqual(free["valid"] as? Bool, true); XCTAssertEqual(free["how"] as? String, "free")
        XCTAssertEqual((free["program"] as? [String: Any])?["v"] as? Int, 1, "v added")

        let fixed = await SetsAskPlanner(model: Stub(free: #"{"v":1,"do":[{"op":"stacks","v":"open"},{"op":"stacks","v":"wide"}]}"#, guided: "", why: nil)).plan(p, lang: l)
        XCTAssertEqual(fixed["how"] as? String, "repaired"); XCTAssertEqual(fixed["dropped"] as? Int, 1)

        let guided = await SetsAskPlanner(model: Stub(free: "I can't", guided: #"{"do":[{"op":"stacks","v":"open"}]}"#, why: nil)).plan(p, lang: l)
        XCTAssertEqual(guided["how"] as? String, "guided"); XCTAssertEqual(guided["valid"] as? Bool, true)

        let neither = await SetsAskPlanner(model: Stub(free: "no", guided: #"{"do":[{"op":"nope"}]}"#, why: nil)).plan(p, lang: l)
        XCTAssertEqual(neither["valid"] as? Bool, false); XCTAssertFalse((neither["errs"] as? [String] ?? []).isEmpty)
    }

    #if canImport(FoundationModels)
    func testTheGuidedSchemaBuilds() throws {
        guard #available(macOS 26.0, *) else { throw XCTSkip("macOS 26") }
        let l = try lang()
        XCTAssertNoThrow(try SetsAskFMModel.schema(ops: l.ops.map(\.name), lang: l), "every op's schema, names unique")
        XCTAssertNoThrow(try SetsAskFMModel.schema(ops: ["view"], lang: l))
    }
    #endif

    #if DEBUG
    /// The flat answer (askModel's `flat`): the format's keys only, words cut short, at most 8 parts; no `act`, no answer.
    func testTheFlatAnswerKeepsOnlyItsKeys() throws {
        let o = try XCTUnwrap(SetsAskPlanner.extract(#"{"act":"arrange","parts":[{"find":"penguins","by":"sharp","separate":true},{"same_day_as":"penguins"},{"rest":true,"small":true}]}"#))
        let f = try XCTUnwrap(SetsAskModel.flat(o)), parts = try XCTUnwrap(f["parts"] as? [[String: Any]])
        XCTAssertEqual(f["act"] as? String, "arrange")
        XCTAssertEqual(parts.map { $0.keys.sorted() }, [["by", "find"], ["same_day_as"], ["rest", "small"]])
        XCTAssertNil(SetsAskModel.flat(["parts": [Any]()]))
        let many = SetsAskModel.flat(["act": "arrange", "parts": Array(repeating: ["find": String(repeating: "x", count: 200)], count: 20)])
        XCTAssertEqual((many?["parts"] as? [[String: Any]])?.count, 8)
        XCTAssertEqual(((many?["parts"] as? [[String: Any]])?.first?["find"] as? String)?.count, 60)
    }
    #endif
}
