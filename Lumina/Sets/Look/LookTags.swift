import Foundation

/// What a photo's tags keep of Vision's answers (`lumina.tags`, the ask line): which scene labels,
/// which words of the text read in the photo, and how many of each. No Vision here, so the rules
/// are tested everywhere; `SetsTags` runs the requests and hands their raw answers over.
nonisolated enum LookTags {
    /// A label is kept from this confidence up.
    static let confidence = 0.25
    /// A label is "sure" from this confidence up: wide search trusts it without the image match
    /// (thing-word eval 2026-12-02: labels at 0.6+ beside SigLIP and the 4B tags, P 0.80 / R 0.70
    /// on 24 words, against 0.25+ letting a street's parked car call a clock tower "automobile").
    static let sureConfidence = 0.6
    /// At most this many labels per photo, the surest first.
    static let maxLabels = 12
    /// A word read in the photo is kept from this many letters up.
    static let minLetters = 3
    /// At most this many words per photo, in reading order.
    static let maxWords = 24

    /// One photo's tags, as the page gets them: `{labels, faces, text}`.
    struct Tags: Equatable, Sendable {
        var labels: [String] = []
        var faces = 0
        var text: [String] = []
        /// The labels at `sureConfidence` or more (a subset of `labels`).
        var sure: [String] = []

        var dictionary: [String: Any] { ["labels": labels, "faces": faces, "text": text, "sure": sure] }
    }

    /// A classifier identifier as a word the ask line can match: lowercased, `_` as a space.
    static func name(_ identifier: String) -> String {
        identifier.lowercased().split(whereSeparator: { $0 == "_" || $0 == " " }).joined(separator: " ")
    }

    /// The labels kept from a classifier's answer: `confidence` or more, the surest first (ties by
    /// name, so the same answer gives the same list), no label twice, at most `maxLabels`.
    static func labels(_ found: [(identifier: String, confidence: Double)], from floor: Double = confidence) -> [String] {
        var seen = Set<String>(), out: [String] = []
        let sure = found.filter { $0.confidence.isFinite && $0.confidence >= floor }
            .map { (name: name($0.identifier), confidence: $0.confidence) }
            .sorted { $0.confidence != $1.confidence ? $0.confidence > $1.confidence : $0.name < $1.name }
        for l in sure where !l.name.isEmpty && seen.insert(l.name).inserted {
            out.append(l.name)
            if out.count == maxLabels { break }
        }
        return out
    }

    /// The words kept from the lines of text read in a photo: lowercased, split at anything that
    /// is not a letter or a digit, `minLetters` letters or more, no word twice, in reading order,
    /// at most `maxWords`.
    static func words(_ lines: [String]) -> [String] {
        var seen = Set<String>(), out: [String] = []
        for line in lines {
            for part in line.lowercased().split(whereSeparator: { !($0.isLetter || $0.isNumber) }) {
                let word = String(part)
                guard word.filter(\.isLetter).count >= minLetters, seen.insert(word).inserted else { continue }
                out.append(word)
                if out.count == maxWords { return out }
            }
        }
        return out
    }

    /// The count of faces as the page gets it: never negative.
    static func faces(_ count: Int) -> Int { max(0, count) }
}
