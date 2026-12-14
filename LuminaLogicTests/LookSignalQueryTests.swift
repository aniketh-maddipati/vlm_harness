import XCTest
@testable import Lumina

/// A question asked of a shoot's signals (`LookSignalQuery`): what is judged in each photo, the
/// ranges and verdicts that filter it, the order, and what happens to a photo that can't be judged.
/// Foundation only: these also run in the Linux Swift sandbox.
final class LookSignalQueryTests: XCTestCase {
    typealias Q = LookSignalQuery
    typealias S = LookSignals

    private func measure(sharp: Double? = 0.7, peak: Double? = 0.5, high: Double = 0, area: Double = 1, blown: S.Blown? = nil) -> S.Measure {
        S.Measure(sharp: sharp, lead: nil, peak: peak, detail: 0.1, exposure: 0, high: high, hot: 0, low: 0, headroom: 0, streak: 0, angle: 0, area: area, blown: blown)
    }
    private func thing(_ id: String, _ kind: String, _ m: S.Measure, eyes: Double? = nil) -> S.Thing {
        S.Thing(id: id, kind: kind, box: .init(x: 0, y: 0, w: 1, h: 1), measure: m, placement: nil, eyes: eyes)
    }
    private func photo(_ frame: S.Measure? = nil, _ things: [S.Thing] = []) -> S.Signals {
        S.Signals(size: [1536, 1024], frame: frame ?? measure(), grid: [], columns: 0, rows: 0, things: things, focusOn: nil)
    }
    private func subject(sharp: Double? = 0.7, peak: Double? = 0.5, area: Double = 0.3) -> S.Thing { thing("subject", "subject", measure(sharp: sharp, peak: peak, area: area)) }
    private func ask(_ d: [String: Any], _ photos: [(String, S.Signals)]) throws -> Q.Answer { Q.run(try XCTUnwrap(Q.parse(d)), photos.map { (rel: $0.0, signals: $0.1) }) }

    // MARK: Reading a question

    func testAQuestionIsReadAsThePageWritesIt() throws {
        let q = try XCTUnwrap(Q.parse(["of": "face", "where": [["key": "sharp", "min": 0.5], ["key": "highlights", "is": ["none", "there"]], ["key": "frame.high", "max": "0.1"]],
                                       "rank": ["-sharp", "eyes"], "limit": 12]))
        XCTAssertEqual(q, Q.Query(of: "face", conditions: [.init(key: "sharp", min: 0.5), .init(key: "highlights", equals: ["none", "there"]), .init(key: "frame.high", max: 0.1)],
                                  rank: ["-sharp", "eyes"], limit: 12))
        XCTAssertEqual(try XCTUnwrap(Q.parse([:])), Q.Query(), "an empty question: every photo, its subject, the shoot's order")
        XCTAssertEqual(try XCTUnwrap(Q.parse(["rank": "-sharp", "limit": 999_999])).limit, Q.maxLimit)
    }

    func testAQuestionItDoesNotKnowIsRefusedNotGuessed() {
        XCTAssertNil(Q.parse(["of": "dog"]), "not a kind")
        XCTAssertNil(Q.parse(["where": [["key": "sharpness", "min": 0.5]]]), "a misspelt number")
        XCTAssertNil(Q.parse(["where": [["key": "sharp"]]]), "a number with no range")
        XCTAssertNil(Q.parse(["where": [["key": "sharp", "is": "soft"]]]), "a number is not matched by word")
        XCTAssertNil(Q.parse(["where": [["key": "focus", "min": 1]]]), "a verdict is not a range")
        XCTAssertNil(Q.parse(["rank": "highlights"]), "a verdict has no order")
        XCTAssertNil(Q.parse(["rank": ["-sharp", "-nonsense"]]))
    }

    // MARK: What is judged

    func testThePhotoIsJudgedOnItsSubjectOrTheFrameWithoutOne() throws {
        let photos = [("a", photo(measure(sharp: 0.4), [subject(sharp: 0.9)])),
                      ("b", photo(measure(sharp: 0.6))),
                      ("c", photo(measure(sharp: 0.8), [subject(sharp: 0.2, area: 0.01)]))]
        let a = try ask(["rank": "-sharp"], photos)
        XCTAssertEqual(a.rows.map(\.rel), ["a", "c", "b"]); XCTAssertEqual(a.rows.map(\.judged), ["subject", "frame", "frame"], "a subject under 3 % is not judged")
        XCTAssertEqual(a.rows[0].values["sharp"], 0.9)
        let frame = try ask(["of": "frame", "rank": "-sharp"], photos)
        XCTAssertEqual(frame.rows.map(\.rel), ["c", "b", "a"])
    }

    func testAKindTakesItsLargestAndLeavesOutPhotosWithoutOne() throws {
        let faces = [thing("face-1", "face", measure(sharp: 0.3, area: 0.02), eyes: 0.1), thing("face-2", "face", measure(sharp: 0.9, area: 0.08), eyes: 0.3)]
        let a = try ask(["of": "face", "where": [["key": "eyes", "min": 0.15]]], [("a", photo(nil, faces)), ("b", photo())])
        XCTAssertEqual(a.rows.map(\.judged), ["face-2"]); XCTAssertEqual(a.without, 1); XCTAssertEqual(a.rows[0].values, ["eyes": 0.3, "sharp": 0.9])
    }

    // MARK: Filters and order

    func testRangesFilterAndTiesKeepTheShootsOrder() throws {
        let photos = [0.3, 0.7, 0.5, 0.7, 0.9].enumerated().map { ("p\($0.offset)", photo(measure(sharp: $0.element))) }
        let a = try ask(["where": [["key": "sharp", "min": 0.5, "max": 0.8]], "rank": "-sharp"], photos)
        XCTAssertEqual(a.rows.map(\.rel), ["p1", "p3", "p2"]); XCTAssertEqual(a.passed, 3); XCTAssertEqual(a.failed, 2)
        let limited = try ask(["rank": "sharp", "limit": 2], photos)
        XCTAssertEqual(limited.rows.map(\.rel), ["p0", "p2"]); XCTAssertEqual(limited.passed, 5, "the limit cuts the rows, not the count")
    }

    func testWhatCannotBeMeasuredIsUnknownNotPassedOrFailed() throws {
        // a flat frame has no sharpness; a photo with white whose RAW was not read has no verdict
        let photos = [("flat", photo(measure(sharp: nil))), ("fine", photo(measure(sharp: 0.8))), ("white", photo(measure(sharp: 0.8, high: 0.2)))]
        let sharp = try ask(["where": [["key": "sharp", "min": 0.5]]], photos)
        XCTAssertEqual(sharp.rows.map(\.rel), ["fine", "white"]); XCTAssertEqual(sharp.unknown, 1); XCTAssertEqual(sharp.failed, 0)
        let kept = try ask(["where": [["key": "highlights", "is": ["none", "there"]]]], photos)
        XCTAssertEqual(kept.rows.map(\.rel), ["flat", "fine"]); XCTAssertEqual(kept.unknown, 1, "white, and nobody read the sensor")
        let ranked = try ask(["rank": "-sharp"], photos)
        XCTAssertEqual(ranked.rows.map(\.rel), ["fine", "white"]); XCTAssertEqual(ranked.unknown, 1, "nothing to rank the flat one by")
    }

    // MARK: Verdicts

    func testFocusBehindIsASubjectHoldingNoneOfTheCrispDetail() throws {
        XCTAssertEqual(Q.focus(photo(nil, [subject(sharp: 0.69, peak: 0.01)])), "behind")
        XCTAssertEqual(Q.focus(photo(nil, [subject(sharp: 0.7, peak: 0.01)])), "on", "a subject this sharp itself is never a missed focus")
        XCTAssertEqual(Q.focus(photo(nil, [subject(sharp: 0.5, peak: 0.02)])), "on", "at the cut is not behind")
        XCTAssertNil(Q.focus(photo()), "no subject")
        XCTAssertNil(Q.focus(photo(nil, [subject(peak: nil)])), "no crisp detail anywhere to place")
        XCTAssertNil(Q.focus(photo(nil, [subject(peak: 0, area: 0.01)])), "a subject too small to judge")
        let a = try ask(["where": [["key": "focus", "is": "behind"]]], [("a", photo(nil, [subject(sharp: 0.5, peak: 0.01)])), ("b", photo(nil, [subject(peak: 0.6)])), ("c", photo())])
        XCTAssertEqual(a.rows.map(\.rel), ["a"]); XCTAssertEqual(a.rows[0].focus, "behind"); XCTAssertEqual(a.failed, 1); XCTAssertEqual(a.unknown, 1)
    }

    func testHighlightsAreJudgedByWhatTheSensorHolds() {
        func h(_ high: Double, _ b: S.Blown?) -> String? { Q.highlights(photo(measure(high: high, blown: b))) }
        XCTAssertEqual(h(0.005, nil), "none", "under 1 % white nothing is blown, read or not")
        XCTAssertNil(h(0.2, nil), "white, and the RAW was not read")
        XCTAssertEqual(h(0.2, .init(there: 0.19, rebuild: 0.01, gone: 0)), "there")
        XCTAssertEqual(h(0.2, .init(there: 0.02, rebuild: 0.18, gone: 0)), "rebuild")
        XCTAssertEqual(h(0.2, .init(there: 0.02, rebuild: 0.155, gone: 0.025)), "gone", "2 % of the frame lost")
        XCTAssertEqual(h(0.02, .init(there: 0.005, rebuild: 0.003, gone: 0.012)), "gone", "most of a small white lost")
        XCTAssertEqual(h(0.2, .init(there: 0.1, rebuild: 0.09, gone: 0.01)), "rebuild", "half there is not enough to call it there")
    }

    func testTheAnswerIsJSON() throws {
        let a = try ask(["where": [["key": "frame.blown.gone", "max": 0.01]], "rank": "-sharp"], [("a", photo(measure(high: 0.2, blown: .init(there: 0.2, rebuild: 0, gone: 0)), [subject()]))])
        XCTAssertTrue(JSONSerialization.isValidJSONObject(a.dictionary))
        let row = try XCTUnwrap((a.dictionary["rows"] as? [[String: Any]])?.first)
        XCTAssertEqual(row["path"] as? String, "a"); XCTAssertEqual(row["of"] as? String, "subject"); XCTAssertEqual(row["highlights"] as? String, "there"); XCTAssertEqual(row["focus"] as? String, "on")
        XCTAssertEqual(a.unknown, 0)
    }

    // MARK: Colour

    func testTheSkyVerdict() throws {
        func sky(area: Double = 0.3, high: Double = 0, exposure: Double = 1, blue: Double = 0, warmth: Double = 0, colour: Double = 0.05) -> S.Signals {
            var m = measure(sharp: nil, peak: nil, high: high, area: area)
            m.exposure = exposure; m.blue = blue; m.warmth = warmth; m.colour = colour
            return photo(nil, [thing("sky", "sky", m)])
        }
        XCTAssertEqual(Q.sky(photo()), "none")
        XCTAssertEqual(Q.sky(sky(area: 0.01, blue: 1)), "none", "a sliver of sky is not judged")
        XCTAssertEqual(Q.sky(sky(high: 0.6, blue: 0.4)), "white", "blown comes first")
        XCTAssertEqual(Q.sky(sky(exposure: -4)), "dark")
        XCTAssertEqual(Q.sky(sky(blue: 0.7, warmth: -0.2, colour: 0.2)), "blue")
        XCTAssertEqual(Q.sky(sky(warmth: 0.2, colour: 0.25)), "warm")
        XCTAssertEqual(Q.sky(sky(blue: 0.1, warmth: 0.02)), "grey")

        let shoot = [("blue.ARW", sky(blue: 0.7)), ("grey.ARW", sky()), ("white.ARW", sky(high: 0.9)), ("room.ARW", photo())]
        let a = try ask(["where": [["key": "sky", "is": ["grey", "white"]]]], shoot)
        XCTAssertEqual(a.rows.map(\.rel), ["grey.ARW", "white.ARW"]); XCTAssertEqual(a.failed, 2); XCTAssertEqual(a.unknown, 0)
        XCTAssertEqual(a.rows[0].sky, "grey"); XCTAssertEqual(a.rows[0].dictionary["sky"] as? String, "grey")
    }

    func testColourIsRankedAndFiltered() throws {
        func lit(_ warmth: Double) -> S.Signals { var m = measure(); m.warmth = warmth; m.colour = abs(warmth); return photo(m) }
        let shoot = [("shade.ARW", lit(-0.2)), ("lamp.ARW", lit(0.35)), ("noon.ARW", lit(0.02)), ("dusk.ARW", lit(0.15))]
        let a = try ask(["of": "frame", "where": [["key": "warmth", "min": 0.1]], "rank": "-warmth"], shoot)
        XCTAssertEqual(a.rows.map(\.rel), ["lamp.ARW", "dusk.ARW"])
        XCTAssertEqual(a.rows[0].values["warmth"], 0.35)
        let sky = try ask(["of": "sky", "rank": "blue"], shoot)
        XCTAssertEqual(sky.without, 4, "no sky in any of them")
        XCTAssertNil(Q.parse(["rank": "sky"]), "a verdict has no order")
    }

    // MARK: Exposure

    private func lit(exposure: Double, headroom: Double, iso: Double?) -> S.Signals {
        var m = measure(); m.exposure = exposure; m.headroom = headroom
        var p = photo(m); p.iso = iso
        return p
    }

    func testTheExposureVerdict() {
        XCTAssertEqual(Q.exposure(lit(exposure: 0, headroom: 0, iso: nil)), "ok", "nothing to lift needs no ISO")
        XCTAssertEqual(Q.exposure(lit(exposure: -2, headroom: 1.5, iso: 400)), "lift", "1.15 stops at ISO 400: about ISO 890")
        XCTAssertEqual(Q.exposure(lit(exposure: -2, headroom: 1.5, iso: 1000)), "lift", "1.15 stops at ISO 1000: about ISO 2200")
        XCTAssertEqual(Q.exposure(lit(exposure: -2, headroom: 1.5, iso: 3200)), "grain", "1.15 stops at ISO 3200: about ISO 7100")
        XCTAssertNil(Q.exposure(lit(exposure: -2, headroom: 1.5, iso: nil)), "a lift is wanted and how clean it is can't be told")
        XCTAssertEqual(Q.exposure(lit(exposure: -2.5, headroom: 0, iso: 12800)), "ok", "dark around a light: lift 0.45, under the edge")
    }

    func testExposureIsFilteredAndLiftRanked() throws {
        let photos = [("dark", lit(exposure: -2, headroom: 1.5, iso: 400)), ("fine", lit(exposure: 0, headroom: 0, iso: 400)),
                      ("darker", lit(exposure: -3, headroom: 2, iso: 200)), ("night", lit(exposure: -2, headroom: 1.5, iso: 6400)),
                      ("unknown", lit(exposure: -2, headroom: 1.5, iso: nil))]
        let a = try ask(["where": [["key": "exposure", "is": "lift"]], "rank": "-lift"], photos)
        XCTAssertEqual(a.rows.map(\.rel), ["darker", "dark"]); XCTAssertEqual(a.unknown, 1); XCTAssertEqual(a.failed, 2)
        XCTAssertEqual(a.rows[1].exposure, "lift"); XCTAssertEqual(a.rows[1].lift, 1.15); XCTAssertEqual(a.rows[1].values["lift"], 1.15)
        let d = a.dictionary["rows"] as? [[String: Any]]
        XCTAssertEqual(d?[1]["exposure"] as? String, "lift"); XCTAssertEqual(d?[1]["lift"] as? Double, 1.15)
        let grain = try ask(["where": [["key": "exposure", "is": "grain"]]], photos)
        XCTAssertEqual(grain.rows.map(\.rel), ["night"])
        let clean = try ask(["where": [["key": "liftIso", "max": 6400], ["key": "lift", "min": 0.5]]], photos)
        XCTAssertEqual(clean.rows.map(\.rel), ["dark", "darker"])
        XCTAssertNotNil(Q.parse(["where": [["key": "iso", "min": 3200]], "rank": "liftIso"]))
        XCTAssertNil(Q.parse(["where": [["key": "exposure", "min": 1]]]), "a verdict is not a range")
    }
}
