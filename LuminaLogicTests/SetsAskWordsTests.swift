import XCTest
@testable import Lumina

/// The ask line's word fixes (SetsAskWords, `lumina.askWords`): Apple's NaturalLanguage only, on a fixed list of the ask
/// line's real misses (Tools/ask-words/misses.json, 2026-12-03). The lemma reads plurals and past forms in a sentence, the
/// spelling finds typos of known words and labels within SetsAskWords' limits, the nearest word is only a hint, junk and
/// names get nothing, and a word costs well under 5 ms once the embedding is loaded.
final class SetsAskWordsTests: XCTestCase {
    /// A slice of the grammar's words (LuminaAsk.WORDS) and of the owner's card's Vision labels.
    static let vocab = ["sharpest", "sharp", "blurry", "blurred", "soft", "people", "person", "keep", "keepers", "kept", "drop", "reject",
                        "warmer", "cooler", "brighter", "darker", "dark", "evening", "night", "morning", "noon", "midday", "afternoon",
                        "stack", "burst", "row", "group", "sort", "duplicates", "dupes", "underexposed", "overexposed", "portrait",
                        "skies", "sky", "blink", "blinking", "selection", "selected", "unfold", "expand", "open", "collapse", "look alike"]
    static let labels = ["storefront", "skyscraper", "night_sky", "sign", "street", "building", "food", "car"]

    func testLemmaReadsPluralsAndPastFormsInASentence() async {
        let w = SetsAskWords()
        let got = await w.lemma(["storefronts", "unfurled", "humans", "selects", "stacks", "Skyscrapers"])
        XCTAssertEqual(got, ["storefront", "unfurl", "human", "select", "stack", "skyscraper"])
    }

    func testLemmasOfAPhraseAreReadInThePhrase() async {
        let l = await SetsAskWords().lemmas(of: "Unfurled the stacks of storefronts")
        XCTAssertEqual(l["unfurled"], "unfurl"); XCTAssertEqual(l["stacks"], "stack"); XCTAssertEqual(l["storefronts"], "storefront")
        XCTAssertNil(l["the"], "only words whose lemma differs")
    }

    func testEditDistanceCountsASwapAsOne() {
        XCTAssertEqual(SetsAskWords.distance("sharpst", "sharpest"), 1)
        XCTAssertEqual(SetsAskWords.distance("peple", "people"), 1)
        XCTAssertEqual(SetsAskWords.distance("protrait", "portrait"), 1)   // a swap of neighbours
        XCTAssertEqual(SetsAskWords.distance("undereposed", "underexposed"), 1)
        XCTAssertEqual(SetsAskWords.distance("", "sky"), 3)
    }

    func testSpellingFindsTyposOfKnownWordsAndLabels() {
        let v = Self.vocab, l = Self.labels.map(SetsAskWords.label)
        XCTAssertEqual(SetsAskWords.spell("blury", vocab: v, labels: l).first?.to, "blurry")
        XCTAssertEqual(SetsAskWords.spell("sharpst", vocab: v, labels: l).first?.to, "sharpest")
        XCTAssertEqual(SetsAskWords.spell("storfront", vocab: v, labels: l).first?.to, "storefront")
        XCTAssertEqual(SetsAskWords.spell("skyscrapper", vocab: v, labels: l).first?.to, "skyscraper")
        XCTAssertEqual(SetsAskWords.spell("evenning", vocab: v, labels: l).first?.to, "evening")
        XCTAssertEqual(SetsAskWords.spell("nite sky", vocab: v, labels: l).first?.to, "night sky")   // a label as the page reads it
        // a word on purpose (the embedding knows it) moves one edit at most: warm is not warmer
        XCTAssertTrue(SetsAskWords.spell("warm", vocab: v, labels: l, real: true).isEmpty)
        // past one edit the first letter must match; under three letters, nothing
        XCTAssertTrue(SetsAskWords.spell("kyoto", vocab: v, labels: l).isEmpty)
        XCTAssertTrue(SetsAskWords.spell("ok", vocab: ["on"]).isEmpty)
    }

    func testNearIsTheEmbeddingsNearestKnownWord() async throws {
        let w = SetsAskWords()
        guard await w.isReal("warm") else { throw XCTSkip("no English word embedding on this Mac") }
        let warm = await w.near("warm", vocab: Self.vocab, k: 3)
        XCTAssertEqual(warm.first?.to, "warmer")
        XCTAssertLessThan(warm.first?.d ?? 9, SetsAskWords.nearLimit)
        XCTAssertTrue(warm.map(\.d) == warm.map(\.d).sorted(), "nearest first")
        let unfurl = await w.near("unfurl", vocab: Self.vocab, k: 3)
        XCTAssertEqual(unfurl.first?.to, "unfold")
        let asdf = await w.near("asdf", vocab: Self.vocab), kyoto = await w.near("kyoto", vocab: Self.vocab)
        XCTAssertTrue(asdf.isEmpty, "junk is not in the embedding: nothing")
        XCTAssertTrue(kyoto.isEmpty)
        let all = await w.near("warm", vocab: Self.vocab, k: 8)
        XCTAssertFalse(all.contains { $0.to.contains(" ") }, "phrases are not embedded")
    }

    func testAnswerFixesByLemmaAndSpellingAndOnlyHintsByMeaning() async throws {
        let w = SetsAskWords()
        guard await w.isReal("warm") else { throw XCTSkip("no English word embedding on this Mac") }
        let a = await w.answer(words: ["Storefronts", "blury", "warm", "crisp", "asdf", "people", "", "  "], vocab: Self.vocab, labels: Self.labels)
        let by = Dictionary(a.map { ($0.word, $0) }, uniquingKeysWith: { x, _ in x })
        XCTAssertEqual(a.count, 6, "empty words are dropped")
        XCTAssertEqual(by["storefronts"]?.fix, "storefront"); XCTAssertEqual(by["storefronts"]?.how, "lemma")
        XCTAssertEqual(by["blury"]?.fix, "blurry"); XCTAssertEqual(by["blury"]?.how, "spell")
        XCTAssertEqual(by["people"]?.how, "known")
        XCTAssertNil(by["warm"]?.fix); XCTAssertEqual(by["warm"]?.hint, "warmer")
        XCTAssertNil(by["crisp"]?.fix, "the embedding's nearest (soft, its opposite) is never a fix")
        XCTAssertNil(by["crisp"]?.hint, "and past the hint limit")
        XCTAssertNil(by["asdf"]?.fix); XCTAssertNil(by["asdf"]?.hint)
        let d = by["warm"]!.dictionary
        XCTAssertEqual(d["hint"] as? String, "warmer"); XCTAssertTrue(d["fix"] is NSNull)
        XCTAssertEqual((d["near"] as? [[String: Any]])?.first?["to"] as? String, "warmer")
    }

    func testBounds() async {
        let w = SetsAskWords()
        let many = (0..<100).map { "word\($0)" }
        let a = await w.answer(words: many, vocab: Self.vocab, labels: [], k: 99)
        XCTAssertEqual(a.count, SetsAskWords.maxWords)
        XCTAssertTrue(a.allSatisfy { $0.near.count <= SetsAskWords.maxK })
        let long = await w.answer(words: [String(repeating: "x", count: 500)], vocab: Self.vocab, labels: [])
        XCTAssertEqual(long.first?.word.count, SetsAskWords.maxLength)
    }

    /// Under 5 ms a word once the embedding is loaded (measured 1.5 ms p50 on an M-series Mac, Tools/ask-words).
    func testAWordTakesUnderFiveMilliseconds() async throws {
        let w = SetsAskWords()
        guard await w.isReal("warm") else { throw XCTSkip("no English word embedding on this Mac") }
        _ = await w.answer(words: ["warm"], vocab: Self.vocab, labels: Self.labels)
        var ms: [Double] = []
        for word in ["storefronts", "unfurled", "mushy", "crisp", "gloomy", "blury", "sharpst", "kyoto", "asdf", "humans", "delete", "dusk"] {
            let t = Date()
            _ = await w.answer(words: [word], vocab: Self.vocab, labels: Self.labels)
            ms.append(Date().timeIntervalSince(t) * 1000)
        }
        ms.sort()
        XCTAssertLessThan(ms[ms.count / 2], 5, "median \(ms)")
    }
}
