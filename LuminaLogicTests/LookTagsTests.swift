import XCTest
@testable import Lumina

/// What `lumina.tags` keeps of Vision's answers (the ask line): the rules, no Vision. The requests
/// themselves are SetsTagsTests.
final class LookTagsTests: XCTestCase {
    func testALabelIsLowercasedWithSpaces() {
        XCTAssertEqual(LookTags.name("Hot_Dog"), "hot dog")
        XCTAssertEqual(LookTags.name("beach"), "beach")
        XCTAssertEqual(LookTags.name("__water__sport_"), "water sport")
        XCTAssertEqual(LookTags.name(""), "")
    }

    func testLabelsAreTheSureOnesSurestFirst() {
        let got = LookTags.labels([(identifier: "outdoor", confidence: 0.6), (identifier: "Dog", confidence: 0.92), (identifier: "cat", confidence: 0.249),
                                   (identifier: "sky", confidence: 0.25), (identifier: "blue_sky", confidence: 0.6), (identifier: "nan", confidence: .nan)])
        XCTAssertEqual(got, ["dog", "blue sky", "outdoor", "sky"], "0.25 or more, by confidence, ties by name")
        XCTAssertEqual(LookTags.labels([]), [])
        XCTAssertEqual(LookTags.labels([(identifier: "dog", confidence: 0.9), (identifier: "DOG", confidence: 0.8), (identifier: "_", confidence: 0.9)]), ["dog"], "no label twice, none empty")
    }

    func testAtMostTwelveLabels() {
        let many = (0..<40).map { (identifier: "label_\($0)", confidence: 0.99 - Double($0) * 0.01) }
        let got = LookTags.labels(many)
        XCTAssertEqual(got.count, LookTags.maxLabels)
        XCTAssertEqual(got.count, 12)
        XCTAssertEqual(got.first, "label 0")
        XCTAssertEqual(got.last, "label 11")
    }

    func testWordsAreLowercasedLongEnoughAndOnce() {
        let got = LookTags.words(["EXIT 12 to the Café", "exit, No-Entry!", "A1 b2c ok"])
        XCTAssertEqual(got, ["exit", "the", "café", "entry"], "3+ letters, split at punctuation, no word twice; 12, to, no, a1, b2c and ok are too short")
        XCTAssertEqual(LookTags.words(["route66 2026"]), ["route66"], "digits stay in a word but do not count as letters")
        XCTAssertEqual(LookTags.words([]), [])
        XCTAssertEqual(LookTags.words(["", "  ", "…"]), [])
    }

    func testAtMostTwentyFourWordsInReadingOrder() {
        let lines = (0..<10).map { l in (0..<5).map { "word\(Character(UnicodeScalar(UInt8(97 + l))))\(Character(UnicodeScalar(UInt8(97 + $0))))" }.joined(separator: " ") }
        let got = LookTags.words(lines)
        XCTAssertEqual(got.count, LookTags.maxWords)
        XCTAssertEqual(got.count, 24)
        XCTAssertEqual(got.first, "wordaa")
        XCTAssertEqual(got.last, "worded")
    }

    func testSureLabelsAreTheConfidentOnes() {
        let found = [(identifier: "automobile", confidence: 0.31), (identifier: "clock_tower", confidence: 0.82), (identifier: "street", confidence: 0.6)]
        XCTAssertEqual(LookTags.labels(found), ["clock tower", "street", "automobile"])
        XCTAssertEqual(LookTags.labels(found, from: LookTags.sureConfidence), ["clock tower", "street"])
    }

    func testTheAnswerShape() {
        let t = LookTags.Tags(labels: ["dog"], faces: LookTags.faces(-3), text: ["exit"])
        XCTAssertEqual(t.faces, 0)
        let d = t.dictionary
        XCTAssertEqual(Set(d.keys), ["labels", "faces", "text", "sure"])
        XCTAssertEqual(d["labels"] as? [String], ["dog"])
        XCTAssertEqual(d["faces"] as? Int, 0)
        XCTAssertEqual(d["text"] as? [String], ["exit"])
        XCTAssertEqual(LookTags.Tags(), LookTags.Tags(labels: [], faces: 0, text: []))
    }
}
