import Foundation
import NaturalLanguage

// The ask line's word fixes, in every build (`lumina.askWords`): a word the grammar can't read ("storefronts",
// "unfurled", "blury", "mushy") is turned into one it can, by Apple's NaturalLanguage only: the lemma (NLTagger,
// in a "show the …" frame, where a bare plural or past form is read as one), the spelling (edit distance against the
// page's vocabulary and the shoot's Vision labels) and the nearest known word (NLEmbedding's English word embedding,
// 300 numbers a word, shipped with macOS). Nothing is downloaded, nothing is written, nothing leaves the process:
// words in, words and distances out. The page decides what to do with an answer: a `lemma` or `spell` fix can be read
// as the word; the nearest word is only a `hint` (the static embedding puts antonyms close: crisp → soft).
//
// One owner: this actor holds the embedding (loaded on the first call, about 25 ms, never at launch) and the vectors
// of the last vocabulary it was given (plumbing sends the same one every time). Measured on the ask line's real misses
// (Tools/ask-words/README.md, 2026-12-03): about 25 ms for the first call (the embedding), then 1.5 ms a word.
actor SetsAskWords {
    /// Bounds on what the page may send (T5): one ask's words, the grammar's vocabulary and a shoot's labels.
    static let maxWords = 32, maxVocab = 4000, maxLabels = 1000, maxLength = 64, maxK = 8
    /// The nearest word is offered as a `hint` (never a fix) at or under this distance (1 − cosine, 0 … 2). Measured on the
    /// ask line's 70 real misses (Tools/ask-words/README.md, 2026-12-03): the embedding's best word is right for 11 of 38 that
    /// lemma and spelling leave, at any cut (crisp → soft, gloomy → brighter: antonyms sit close), so it is never applied;
    /// at 0.5 lemma + spelling + hint are right on 19 of 26 (P 0.73, R 0.41), lemma + spelling alone 16 of 17 (P 0.94, R 0.35).
    static let nearLimit = 0.50

    struct Hit: Sendable, Equatable { let to: String; let d: Double }
    struct Answer: Sendable, Equatable {
        let word: String, lemma: String
        let spell: [Hit], near: [Hit]
        /// The word the grammar may read instead, and how it was found: "known", "lemma" or "spell"; nil: none.
        let fix: String?, how: String?
        /// The nearest known word at or under `nearLimit`, when there is no fix: a suggestion to show, never to apply.
        let hint: String?
        var dictionary: [String: Any] {
            ["lemma": lemma, "fix": fix ?? NSNull(), "how": how ?? NSNull(), "hint": hint ?? NSNull(),
             "spell": spell.map { ["to": $0.to, "d": $0.d] }, "near": near.map { ["to": $0.to, "d": ($0.d * 1000).rounded() / 1000] }]
        }
    }

    private var embedding: NLEmbedding?
    private var triedEmbedding = false
    private let tagger = NLTagger(tagSchemes: [.lemma])
    /// The unit vectors of the last vocabulary's single words, and the key it was built for.
    private var vectors: [(String, [Double])] = []
    private var vectorsKey: Int?

    /// The embedding, loaded once (nil on a Mac without the English asset: `near` then answers nothing).
    private func emb() -> NLEmbedding? {
        if !triedEmbedding { triedEmbedding = true; embedding = NLEmbedding.wordEmbedding(for: .english) }
        return embedding
    }

    /// Lowercase, trimmed, punctuation at the ends dropped, at most `maxLength` characters; "" for nothing.
    static func clean(_ s: String) -> String {
        let t = s.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters).subtracting(CharacterSet(charactersIn: "'-")))
        return String(t.prefix(maxLength))
    }

    /// A label as the page reads it ("night_sky" → "night sky").
    static func label(_ s: String) -> String { clean(s.replacingOccurrences(of: "_", with: " ")) }

    // MARK: Lemma

    /// Each word's lemma, read in a short sentence ("show the storefronts"): a word alone is often left as typed.
    func lemma(_ words: [String]) -> [String] { words.map(lemmaOf) }

    /// The lemma of each word of a phrase that differs from the word, read in the phrase itself ("unfurled the stacks" →
    /// unfurled: unfurl, stacks: stack), at most `maxWords`.
    func lemmas(of phrase: String) -> [String: String] {
        let s = phrase.lowercased()
        tagger.string = s
        var out: [String: String] = [:]
        tagger.enumerateTags(in: s.startIndex..<s.endIndex, unit: .word, scheme: .lemma, options: [.omitPunctuation, .omitWhitespace]) { tag, r in
            let w = String(s[r])
            if let l = tag?.rawValue.lowercased(), !l.isEmpty, l != w { out[String(w.prefix(Self.maxLength))] = String(l.prefix(Self.maxLength)) }
            return out.count < Self.maxWords
        }
        return out
    }

    private func lemmaOf(_ word: String) -> String {
        let w = Self.clean(word)
        guard !w.isEmpty, !w.contains(" ") else { return w }
        let s = "show the " + w
        tagger.string = s
        let (tag, _) = tagger.tag(at: s.index(s.startIndex, offsetBy: 9), unit: .word, scheme: .lemma)
        let l = tag?.rawValue.lowercased() ?? w
        return l.isEmpty ? w : l
    }

    // MARK: Spell

    /// Edit distance with one swap of neighbours counted as one edit (optimal string alignment): "sharpst" → "sharpest" 1.
    static func distance(_ a: String, _ b: String) -> Int {
        let x = Array(a), y = Array(b)
        if x.isEmpty { return y.count }
        if y.isEmpty { return x.count }
        var d = [[Int]](repeating: [Int](repeating: 0, count: y.count + 1), count: x.count + 1)
        for i in 0...x.count { d[i][0] = i }
        for j in 0...y.count { d[0][j] = j }
        for i in 1...x.count {
            for j in 1...y.count {
                let c = x[i - 1] == y[j - 1] ? 0 : 1
                d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
                if i > 1, j > 1, x[i - 1] == y[j - 2], x[i - 2] == y[j - 1] { d[i][j] = min(d[i][j], d[i - 2][j - 2] + 1) }
            }
        }
        return d[x.count][y.count]
    }

    /// The most edits a word of this length may be from what it meant: 1 up to 4 letters, 2 up to 7, then 3. A word the
    /// embedding knows (a real English word: "rate", "warm") is a word on purpose, so only 1.
    static func spellLimit(_ word: String, real: Bool) -> Int { real ? 1 : word.count <= 4 ? 1 : word.count <= 7 ? 2 : 3 }

    /// The known words and labels within the limit, nearest first (a label before a vocabulary word at the same
    /// distance). Past one edit the first letter must match: typos rarely start wrong.
    static func spell(_ word: String, vocab: [String], labels: [String] = [], real: Bool = false, k: Int = 3) -> [Hit] {
        let w = clean(word)
        guard w.count >= 3 else { return [] }
        let lim = spellLimit(w, real: real)
        var seen = Set<String>(), out: [(Hit, Int)] = []
        for (rank, list) in [labels, vocab].enumerated() {
            for v in list where seen.insert(v).inserted && v != w && abs(v.count - w.count) <= lim {
                let d = distance(w, v)
                if d <= lim, d <= 1 || v.first == w.first { out.append((Hit(to: v, d: Double(d)), rank)) }
            }
        }
        return out.sorted { ($0.0.d, $0.1) < ($1.0.d, $1.1) }.prefix(k).map(\.0)
    }

    // MARK: Near

    /// The `k` known single words nearest the word in the embedding, with their cosine distances (0 … 2); empty when
    /// the embedding doesn't know the word (a name, a typo, junk: "kyoto", "flurb").
    func near(_ word: String, vocab: [String], k: Int = 3) -> [Hit] {
        let w = Self.clean(word)
        guard let e = emb(), !w.isEmpty, let q = e.vector(for: w).map(Self.unit) else { return [] }
        let key = vocab.hashValue
        if key != vectorsKey {
            vectorsKey = key
            vectors = vocab.filter { !$0.contains(" ") }.compactMap { v in e.vector(for: v).map { (v, Self.unit($0)) } }
        }
        var hits: [Hit] = []
        hits.reserveCapacity(vectors.count)
        for (v, u) in vectors where v != w {
            var dot = 0.0
            for i in 0..<min(u.count, q.count) { dot += u[i] * q[i] }
            hits.append(Hit(to: v, d: 1 - dot))
        }
        return Array(hits.sorted { $0.d < $1.d }.prefix(max(1, min(k, Self.maxK))))
    }

    /// Whether the embedding knows the word (a real English word).
    func isReal(_ word: String) -> Bool { emb()?.contains(Self.clean(word)) ?? false }

    private static func unit(_ v: [Double]) -> [Double] {
        let n = v.reduce(0) { $0 + $1 * $1 }.squareRoot()
        return n > 0 ? v.map { $0 / n } : v
    }

    // MARK: All three

    /// Each word's lemma, spellings and nearest words; the fix: the word itself or its lemma when known, else the nearest
    /// spelling within the limit; with no fix, the hint: the nearest word at or under `nearLimit`.
    func answer(words: [String], vocab: [String], labels: [String], k: Int = 3) -> [Answer] {
        let vocab = Array(vocab.prefix(Self.maxVocab).map(Self.clean).filter { !$0.isEmpty })
        let labels = Array(labels.prefix(Self.maxLabels).map(Self.label).filter { !$0.isEmpty })
        let known = Set(vocab).union(labels)
        let k = max(1, min(k, Self.maxK))
        return words.prefix(Self.maxWords).map(Self.clean).filter { !$0.isEmpty }.map { w in
            let l = lemmaOf(w), real = isReal(w)
            var sp = Self.spell(w, vocab: vocab, labels: labels, real: real, k: k)
            if sp.isEmpty, l != w { sp = Self.spell(l, vocab: vocab, labels: labels, real: isReal(l), k: k) }
            let nr = near(l, vocab: vocab, k: k)
            let fix: (String, String)? =
                known.contains(w) ? (w, "known") :
                known.contains(l) ? (l, "lemma") :
                sp.first.map { ($0.to, "spell") }
            let hint = fix == nil ? nr.first.flatMap { $0.d <= Self.nearLimit ? $0.to : nil } : nil
            return Answer(word: w, lemma: l, spell: sp, near: nr, fix: fix?.0, how: fix?.1, hint: hint)
        }
    }
}
