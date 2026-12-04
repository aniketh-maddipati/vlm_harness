import Accelerate
import Foundation
import NaturalLanguage

// The ask line's examples, level 2 of its cascade, in every build (`lumina.askExamples`): an ask the grammar can't read is
// matched against asks whose programs are known (docs/ask-canvas/SPEC.md §4), by Apple's sentence embedding
// (NLEmbedding.sentenceEmbedding, English, shipped with macOS: 0 MB in the app). The nearest example's program comes back
// with its slots filled from the ask ("the 3 sharpest storefronts" from "the 5 sharpest boats"), with the next nearest
// examples and the ops they use (the planner's small prompt, level 3), and a domain (find, layout, view, edit, export) by a
// vote of the nearest examples. Nothing is applied here: the page validates, previews and applies.
//
// The examples: `ask-examples.json` in the app's bundle (Tools/ask-examples/build.py, from the planner's training rows,
// written by hand and grown by paraphrase; the owner's own asks are left out of it), and the open shoot's own kept asks
// that carry a program (SetsAskLog), read from its `asks.jsonl`. One owner: this actor holds the embedding and the vectors,
// built on the first call at `.utility` (about 1 ms an example), never at launch. Nothing is written, nothing leaves the
// process. Measured: Tools/ask-examples/README.md.
actor SetsAskExamples {
    struct Example: Sendable, Equatable {
        let ask: String
        /// The program as JSON text (SPEC.md §4: {"v":1,"do":[…]}).
        let program: String
        let domain: String
        let src: String
    }
    struct Hit: Sendable { let example: Example; let d: Double }

    static let domains = ["find", "layout", "view", "edit", "export", "decline"]
    /// The domain each op belongs to; a program's domain is its last change op's, else its last op's.
    static let opDomain: [String: String] = {
        var m: [String: String] = [:]
        for o in ["view", "select", "count", "why", "say"] { m[o] = "find" }
        for o in ["group", "order", "breaks", "stacks", "layout", "lock", "mode", "join", "split", "move", "stack", "mark"] { m[o] = "layout" }
        for o in ["tv", "overlay", "zoom", "home", "back", "goto", "cursor"] { m[o] = "view" }
        for o in ["look", "crop", "heal", "remove", "mask", "straighten", "stitch", "hdr", "copylook", "variant", "keep", "unkeep", "set"] { m[o] = "edit" }
        m["export"] = "export"
        return m
    }()
    static let changeOps: Set<String> = ["keep", "unkeep", "set", "look", "crop", "heal", "remove", "mask", "straighten", "stitch", "hdr", "copylook", "variant", "export"]

    /// A slot-filled example is offered at or under this distance (1 − cosine). On the planner's 300 held rows (whole families
    /// held out, Tools/ask-examples/README.md, 2026-12-03): 69 answered, 41 % of those the right program, 5 unsafe; grammar then
    /// examples 10.7 % program / 22.3 % intent, against the grammar's 7.7 / 18.7.
    static let limit = 0.20
    static let maxAsk = 400, maxK = 10, maxExamples = 20_000, maxProgram = 4096

    private var embedding: NLEmbedding?
    private var tried = false
    private var base: [Example] = []
    private var baseVectors: [[Double]] = []
    private var shoot: [Example] = []
    private var shootVectors: [[Double]] = []
    private var shootKey: String?
    private var learned: [Example] = []
    private var learnedVectors: [[Double]] = []
    private var learnedKey: String?
    private var building: Task<Void, Never>?

    init(examples: [Example] = []) { base = Array(examples.prefix(Self.maxExamples)) }

    /// The examples bundled with the app (`ask-examples.json`: [{ask, program, src}]), or none.
    static func bundled(_ bundle: Bundle = .main) -> [Example] {
        guard let url = bundle.url(forResource: "ask-examples", withExtension: "json"), let d = try? Data(contentsOf: url) else { return [] }
        return decode(d)
    }

    /// Examples from JSON: a list of {ask, program (object or JSON text), src?}; anything else is left out.
    static func decode(_ data: Data) -> [Example] {
        guard let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return list.prefix(maxExamples).compactMap { o in
            guard let ask = o["ask"] as? String, !ask.isEmpty, let p = o["program"], let text = programText(p) else { return nil }
            return Example(ask: String(ask.prefix(maxAsk)), program: text, domain: domain(of: text), src: o["src"] as? String ?? "")
        }
    }

    static func programText(_ p: Any) -> String? {
        if let s = p as? String { return s.utf8.count <= maxProgram && (try? JSONSerialization.jsonObject(with: Data(s.utf8))) is [String: Any] ? s : nil }
        guard JSONSerialization.isValidJSONObject(p), let d = try? JSONSerialization.data(withJSONObject: p, options: [.sortedKeys]), d.count <= maxProgram else { return nil }
        return String(data: d, encoding: .utf8)
    }

    /// The ops a program calls, in order (loops and branches walked), and its `cant` / `ask` statements as "<cant>" / "<ask>".
    static func ops(of program: String) -> [String] {
        guard let o = try? JSONSerialization.jsonObject(with: Data(program.utf8)) as? [String: Any] else { return [] }
        var out: [String] = []
        func walk(_ s: Any?) {
            for st in (s as? [[String: Any]]) ?? [] {
                if let op = st["op"] as? String { out.append(op) }
                if st["cant"] != nil { out.append("<cant>") }
                if st["ask"] is String { out.append("<ask>") }
                walk(st["do"]); walk(st["then"]); walk(st["else"])
            }
        }
        walk(o["do"])
        return out
    }

    static func domain(of program: String) -> String {
        let os = ops(of: program).filter { opDomain[$0] != nil }
        guard let last = os.last(where: { changeOps.contains($0) }) ?? os.last else { return "decline" }
        return opDomain[last] ?? "find"
    }

    // MARK: Vectors

    private func emb() -> NLEmbedding? {
        if !tried { tried = true; embedding = NLEmbedding.sentenceEmbedding(for: .english) }
        return embedding
    }

    private func vector(_ s: String) -> [Double]? {
        guard let v = emb()?.vector(for: s.lowercased()) else { return nil }
        let n = v.reduce(0) { $0 + $1 * $1 }.squareRoot()
        return n > 0 ? v.map { $0 / n } : nil
    }

    /// Builds the bundled examples' vectors once (in the background on the first call); true when they are ready.
    func ready(wait: Bool = false) async -> Bool {
        if baseVectors.count == base.count, !base.isEmpty { return true }
        if building == nil {
            let todo = base.map(\.ask)
            building = Task(priority: .utility) { [weak self] in
                var vs: [[Double]] = []
                vs.reserveCapacity(todo.count)
                for a in todo { vs.append(await self?.vector(a) ?? []) }
                await self?.store(vs)
            }
        }
        if wait { await building?.value }
        return baseVectors.count == base.count && !base.isEmpty
    }

    private func store(_ vs: [[Double]]) { baseVectors = vs }

    /// Ask-log lines (SetsAskLog) → the asks that worked and carry a program: kept (every build), or Debug's acted / refined
    /// when applied; never one the owner marked wrong (⇧⌘/, on its own line or a later one naming its id) or took back.
    static func worked(_ text: String, src: String, last: Int = 2000) -> [Example] {
        let rows = text.split(separator: "\n").suffix(last).compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
        let wrong = Set(rows.filter { $0["outcome"] as? String == "wrong" || $0["flag"] as? String == "wrong" }.compactMap { $0["id"] as? String })
        var ex: [Example] = []
        for o in rows {
            let out = o["outcome"] as? String ?? "", applied = o["applied"] as? Bool ?? false
            guard out == "kept" || (["acted", "refined"].contains(out) && applied), o["flag"] == nil,
                  !((o["id"] as? String).map(wrong.contains) ?? false),
                  let q = o["q"] as? String, let p = o["program"], let t = programText(p) else { continue }
            ex.append(Example(ask: q, program: t, domain: domain(of: t), src: src))
        }
        return ex
    }

    /// Ask-log lines → the owner's labels: an ask he marked wrong (⇧⌘/) with a note of what he meant, the newest note per ask.
    static func labels(_ text: String, last: Int = 4000) -> [(q: String, meant: String)] {
        var out: [String: (q: String, meant: String)] = [:], order: [String] = []
        for l in text.split(separator: "\n").suffix(last) {
            guard let o = try? JSONSerialization.jsonObject(with: Data(l.utf8)) as? [String: Any], o["flag"] as? String == "wrong",
                  let q = o["q"] as? String, let n = o["note"] as? String, !n.isEmpty else { continue }
            let k = q.lowercased().trimmingCharacters(in: .whitespaces)
            if out[k] == nil { order.append(k) }
            out[k] = (String(q.prefix(maxAsk)), String(n.prefix(maxAsk)))
        }
        return order.compactMap { out[$0] }
    }

    /// A file's text with its older half before it (`asks-learned.1.jsonl` then `asks-learned.jsonl`), and a key that changes with either.
    static func read(_ urls: [URL]) -> (String, String) {
        var text = "", key = ""
        for u in urls {
            let a = try? u.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
            key += u.path + "|\(a?.contentModificationDate?.timeIntervalSince1970 ?? 0)|\(a?.fileSize ?? 0);"
            if let t = try? String(contentsOf: u, encoding: .utf8) { text += t + (t.hasSuffix("\n") || t.isEmpty ? "" : "\n") }
        }
        return (text, key)
    }

    /// The open shoot's kept asks that carry a program (its `asks.jsonl`), joined to the index; read again when the file changes.
    func useShoot(log url: URL?) {
        guard let url else { shoot = []; shootVectors = []; shootKey = nil; return }
        let (text, key) = Self.read([url])
        guard key != shootKey else { return }
        shootKey = key
        shoot = Self.worked(text, src: "shoot")
        shootVectors = shoot.map { vector($0.ask) ?? [] }
    }

    /// Debug: every shoot's worked asks (SetsAskLog.learned), so one that worked is an example in any shoot the moment its line
    /// is written; read again when the file changes.
    func useLearned(log url: URL?) {
        guard let url else { learned = []; learnedVectors = []; learnedKey = nil; return }
        let (text, key) = Self.read([url.deletingLastPathComponent().appendingPathComponent(SetsAskLog.learnedOlder), url])
        guard key != learnedKey else { return }
        learnedKey = key
        learned = Self.worked(text, src: "learned", last: 4000)
        learnedVectors = learned.map { vector($0.ask) ?? [] }
    }

    /// The `k` nearest examples to the ask, nearest first (an empty list until the vectors are ready).
    func nearest(_ ask: String, k: Int = 5) -> [Hit] {
        guard baseVectors.count == base.count, let q = vector(String(ask.prefix(Self.maxAsk))) else { return [] }
        var hits: [Hit] = []
        for (list, vs) in [(base, baseVectors), (shoot, shootVectors), (learned, learnedVectors)] {
            for (i, v) in vs.enumerated() where v.count == q.count {
                var dot = 0.0
                vDSP_dotprD(v, 1, q, 1, &dot, vDSP_Length(q.count))
                hits.append(Hit(example: list[i], d: 1 - dot))
            }
        }
        hits.sort { $0.d < $1.d }
        // one hit per example text: the same ask with two programs keeps the nearer (the first)
        var seen = Set<String>(), out: [Hit] = []
        for h in hits where seen.insert(h.example.ask.lowercased()).inserted { out.append(h); if out.count >= max(1, min(k, Self.maxK)) { break } }
        return out
    }

    /// The domain by a vote of the `k` nearest examples, weighted by closeness, and the vote's share.
    static func route(_ hits: [Hit]) -> (String, Double) {
        var w: [String: Double] = [:]
        for h in hits { w[h.example.domain, default: 0] += max(0, 1 - h.d) }
        let total = w.values.reduce(0, +)
        guard let best = w.max(by: { $0.value < $1.value }), total > 0 else { return ("find", 0) }
        return (best.key, best.value / total)
    }

    // MARK: Slots

    /// Words and numbers of an ask as the slot filler aligns them ("09:30", "4:5", "f/1.8" stay whole).
    static func tokens(_ s: String) -> [String] {
        s.lowercased().split(whereSeparator: { !($0.isLetter || $0.isNumber || $0 == ":" || $0 == "'" || $0 == "." || $0 == "/" || $0 == "-") })
            .map { String($0).trimmingCharacters(in: CharacterSet(charactersIn: ".-'")) }.filter { !$0.isEmpty }
    }

    static let numberWords = ["one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
                              "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30, "fifty": 50, "a dozen": 12, "dozen": 12]

    /// What changed between the example's ask and this one: each span of the example's words replaced by a span of the ask's
    /// (the longest common subsequence of words stays).
    static func changes(from a: [String], to b: [String]) -> [(String, String)] {
        let n = a.count, m = b.count
        var L = [[Int]](repeating: [Int](repeating: 0, count: m + 1), count: n + 1)
        if n > 0, m > 0 {
            for i in stride(from: n - 1, through: 0, by: -1) {
                for j in stride(from: m - 1, through: 0, by: -1) { L[i][j] = a[i] == b[j] ? L[i + 1][j + 1] + 1 : max(L[i + 1][j], L[i][j + 1]) }
            }
        }
        var out: [(String, String)] = [], i = 0, j = 0, da: [String] = [], db: [String] = []
        func flush() { if !da.isEmpty, !db.isEmpty { out.append((da.joined(separator: " "), db.joined(separator: " "))) }; da = []; db = [] }
        while i < n || j < m {
            if i < n, j < m, a[i] == b[j] { flush(); i += 1; j += 1 }
            else if j < m, i == n || L[i][j + 1] >= L[i + 1][j] { db.append(b[j]); j += 1 }
            else { da.append(a[i]); i += 1 }
        }
        flush()
        return out
    }

    private static func singular(_ s: String) -> String { s.count > 3 && s.hasSuffix("s") && !s.hasSuffix("ss") ? String(s.dropLast()) : s }

    /// The example's program with its slots filled from the ask: a value the example's ask said ("boats", 5, "09:30") becomes
    /// what this ask says in its place. Op names and keys never change; a value the ask doesn't replace stays.
    static func fill(_ program: String, example: String, ask: String) -> String {
        let ch = changes(from: tokens(example), to: tokens(ask))
        guard !ch.isEmpty, let root = try? JSONSerialization.jsonObject(with: Data(program.utf8)) else { return program }
        func number(_ s: String) -> Int? { Int(s) ?? numberWords[s] }
        func swap(_ v: Any, key: String?) -> Any {
            if key == "op" { return v }
            if let d = v as? [String: Any] { return Dictionary(uniqueKeysWithValues: d.map { ($0.key, swap($0.value, key: $0.key)) }) }
            if let a = v as? [Any] { return a.map { swap($0, key: key) } }
            if let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), key != "v" {
                for (x, y) in ch { if number(x) == n.intValue, let k = number(y) { return k } }
                return v
            }
            if let s = v as? String {
                let low = s.lowercased()
                for (x, y) in ch where low == x || singular(low) == singular(x) {
                    return low == x ? y : singular(y)
                }
                for (x, y) in ch where x.count > 2 && low.contains(x) { return low.replacingOccurrences(of: x, with: y) }
            }
            return v
        }
        let out = swap(root, key: nil)
        guard JSONSerialization.isValidJSONObject(out), let d = try? JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]) else { return program }
        return String(data: d, encoding: .utf8) ?? program
    }

    // MARK: The answer

    struct Answer: Sendable {
        let ready: Bool
        let hits: [Hit]
        /// The nearest example's program with its slots filled, when the nearest is at or under `limit`.
        let program: String?
        /// The distance the program was found at (a compound ask: its farthest clause's), whether or not it was offered.
        let d: Double?
        let domain: String, share: Double
        /// The ops the nearest examples use, most used first, at most 8: level 3's small prompt.
        let ops: [String]
        var dictionary: [String: Any] {
            func json(_ s: String) -> Any { (try? JSONSerialization.jsonObject(with: Data(s.utf8))) ?? NSNull() }
            return ["ready": ready, "program": program.map(json) ?? NSNull(), "d": d.map { ($0 * 1000).rounded() / 1000 } ?? NSNull(), "domain": domain, "share": (share * 100).rounded() / 100, "ops": ops,
                    "examples": hits.map { ["ask": $0.example.ask, "program": json($0.example.program), "d": ($0.d * 1000).rounded() / 1000, "domain": $0.example.domain, "src": $0.example.src] }]
        }
    }

    /// The clauses of a compound ask ("storefronts, then keep the sharpest"), or the ask alone.
    static func clauses(_ ask: String) -> [String] {
        let parts = ask.replacingOccurrences(of: #"\s*(?:[,;]\s*(?:and\s+)?(?:then\s+)?|\s+(?:and\s+)?then\s+)"#, with: "\u{1F}", options: .regularExpression)
            .split(separator: "\u{1F}").map { $0.trimmingCharacters(in: .whitespaces) }.filter { $0.count > 1 }
        return parts.count > 1 ? Array(parts.prefix(4)) : [ask]
    }

    /// The program for the ask and its distance: the nearest example's, slots filled; for a compound ask whose clauses are each
    /// nearer to an example than the whole is, the clauses' programs one after another (the distance: the farthest clause's).
    func program(for ask: String) -> (String, Double)? {
        guard let top = nearest(ask, k: 1).first else { return nil }
        var best = (Self.fill(top.example.program, example: top.example.ask, ask: ask), top.d)
        let cs = Self.clauses(ask)
        if cs.count > 1, top.d > 0.05 {
            var stmts: [Any] = [], far = 0.0
            for c in cs {
                guard let h = nearest(c, k: 1).first, let o = try? JSONSerialization.jsonObject(with: Data(Self.fill(h.example.program, example: h.example.ask, ask: c).utf8)) as? [String: Any],
                      let d = o["do"] as? [Any] else { return best.1 <= Self.limit ? best : nil }
                stmts += d; far = max(far, h.d)
            }
            if far < best.1, let text = Self.programText(["v": 1, "do": stmts]) { best = (text, far) }
        }
        return best
    }

    func answer(_ ask: String, k: Int = 5, wait: Bool = false) async -> Answer {
        let ok = await ready(wait: wait)
        let hits = ok ? nearest(ask, k: max(k, 8)) : []
        let (dom, share) = Self.route(Array(hits.prefix(8)))
        var count: [String: Int] = [:]
        for h in hits { for o in Set(Self.ops(of: h.example.program)) where !o.hasPrefix("<") { count[o, default: 0] += 1 } }
        let ops = count.sorted { ($0.value, $1.key) > ($1.value, $0.key) }.prefix(8).map(\.key)
        let found = ok ? program(for: ask) : nil
        return Answer(ready: ok, hits: Array(hits.prefix(max(1, min(k, Self.maxK)))), program: found.flatMap { $0.1 <= Self.limit ? $0.0 : nil },
                      d: found?.1, domain: dom, share: share, ops: Array(ops))
    }
}
