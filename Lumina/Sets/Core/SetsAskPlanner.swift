import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

// The ask line's planner (level 4, bridge op `askPlan`): behind a flag, off unless set (`defaults write <bundle id> askPlanner fm`,
// or LUMINA_ASK_PLANNER=fm in a Debug run). A model turns the small prompt (SetsAskPrompt) into a program (docs/ask-canvas/SPEC.md
// §4), decoded under a schema built from the ops the prompt offers, so it can name no other op, key or word; every program is then
// checked by the language's validator (SetsAskLanguage.validate) before the page sees it. The page previews it and ⏎ applies it,
// as for any ask. Model-agnostic: `SetsAskPlanModel` is the hook; Apple's on-device Foundation Models is the one built in (macOS
// 26 with Apple Intelligence on); a later local model (a LoRA-tuned Qwen through MLX) is another conformance. Nothing is
// downloaded; nothing leaves the Mac. When the model is unavailable the answer says why and the line keeps levels 1–2.
protocol SetsAskPlanModel: Sendable {
    var name: String { get }
    /// Why the model can't run now (nil: it can).
    func unavailable() async -> String?
    /// The model's text for the prompt; `guided`: held to a schema of the prompt's ops (a model that can't: its plain answer).
    func plan(_ prompt: SetsAskPrompt.Prompt, lang: SetsAskLanguage, guided: Bool) async throws -> String
}

actor SetsAskPlanner {
    /// The flag's value: "fm" turns the planner on; anything else (or nothing) leaves it off.
    /// `env` nil: the process environment, read in Debug builds only (a Release binary never reads it, TASKS S4).
    static func flag(_ env: [String: String]? = nil, defaults: UserDefaults = .standard) -> String? {
        #if DEBUG
        if let e = (env ?? ProcessInfo.processInfo.environment)["LUMINA_ASK_PLANNER"], !e.isEmpty { return e }
        #endif
        let d = defaults.string(forKey: "askPlanner")
        return d?.isEmpty == false ? d : nil
    }

    /// The built-in model for a flag value, or nil.
    static func model(for flag: String?) -> SetsAskPlanModel? {
        guard flag == "fm" else { return nil }
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) { return SetsAskFMModel() }
        #endif
        return nil
    }

    private let model: SetsAskPlanModel?
    private let reason: String?
    init(model: SetsAskPlanModel?, off reason: String? = nil) { self.model = model; self.reason = reason }
    init() {
        let f = Self.flag()
        self.init(model: Self.model(for: f), off: f == nil ? "off" : "unavailable: no planner for this macOS")
    }

    /// Null fields removed (a model leaves an optional out as null), so the validator reads what a person would write.
    static func clean(_ v: Any) -> Any? {
        if v is NSNull { return nil }
        if let d = v as? [String: Any] { return d.compactMapValues(clean) }
        if let a = v as? [Any] { return a.compactMap(clean) }
        return v
    }

    /// The program without its invalid top-level statements (a small model often adds a wrong second step to a right first one),
    /// checked again; nil when nothing valid is left.
    static func repair(_ p: [String: Any], lang: SetsAskLanguage) -> [String: Any]? {
        var p = p
        for _ in 0..<3 {
            let errs = lang.validate(p)
            if errs.isEmpty { return p }
            guard var list = p["do"] as? [Any] else { return nil }
            let bad = Set(errs.compactMap { e -> Int? in
                guard e.hasPrefix("do["), let close = e.firstIndex(of: "]") else { return nil }
                return Int(e[e.index(e.startIndex, offsetBy: 3)..<close])
            })
            if bad.isEmpty { return nil }
            list = list.enumerated().filter { !bad.contains($0.offset) }.map(\.element)
            if list.isEmpty { return nil }
            p["do"] = list
        }
        return lang.validate(p).isEmpty ? p : nil
    }

    /// The first whole JSON object in a model's text (fences, prose and thinking around it dropped), as Tools/askplan/prompt.mjs reads it.
    static func extract(_ text: String) -> [String: Any]? {
        var t = text
        while let a = t.range(of: "<think>"), let b = t.range(of: "</think>", range: a.upperBound..<t.endIndex) { t.removeSubrange(a.lowerBound..<b.upperBound) }
        let c = Array(t.utf8)
        guard let i = c.firstIndex(of: UInt8(ascii: "{")) else { return nil }
        var depth = 0, inStr = false, esc = false
        for j in i..<c.count {
            let ch = c[j]
            if inStr { if esc { esc = false } else if ch == UInt8(ascii: "\\") { esc = true } else if ch == UInt8(ascii: "\"") { inStr = false }; continue }
            if ch == UInt8(ascii: "\"") { inStr = true } else if ch == UInt8(ascii: "{") { depth += 1 }
            else if ch == UInt8(ascii: "}") { depth -= 1; if depth == 0 { return (try? JSONSerialization.jsonObject(with: Data(c[i...j]))).flatMap(clean) as? [String: Any] } }
        }
        return nil
    }

    /// The model's program for the prompt, checked: { available, why?, model, program, valid, errs, ms }.
    func plan(_ prompt: SetsAskPrompt.Prompt, lang: SetsAskLanguage) async -> [String: Any] {
        guard let m = model else { return ["available": false, "why": reason ?? "off"] }
        if let why = await m.unavailable() { return ["available": false, "why": why, "model": m.name] }
        let t0 = Date()
        var out: [String: Any] = ["available": true, "model": m.name]
        // the model's own answer first; when it isn't a valid program, once more held to the schema of the prompt's ops
        var errs = ["no JSON"], how = "free"
        for guided in [false, true] {
            do {
                let text = try await m.plan(prompt, lang: lang, guided: guided)
                if var p = Self.extract(text) {
                    if p["v"] == nil { p["v"] = lang.v }
                    errs = lang.validate(p); out["program"] = p
                    if !errs.isEmpty, let r = Self.repair(p, lang: lang) { errs = []; out["program"] = r; how = "repaired"; out["dropped"] = ((p["do"] as? [Any])?.count ?? 0) - ((r["do"] as? [Any])?.count ?? 0) }
                } else { errs = ["no JSON"]; out["program"] = NSNull(); out["text"] = String(text.prefix(300)) }
            } catch { errs = [String(String(describing: error).prefix(200))]; out["program"] = NSNull() }
            if how != "repaired" { how = guided ? "guided" : "free" }
            if errs.isEmpty { out["text"] = nil; break }
        }
        out["valid"] = errs.isEmpty; out["errs"] = Array(errs.prefix(5)); out["how"] = how
        out["ms"] = Int(Date().timeIntervalSince(t0) * 1000)
        return out
    }
}

#if canImport(FoundationModels)
/// Apple's on-device model. Its plain answer first (measured: the schema alone picks the first alternative it allows, `@these`);
/// when that isn't a valid program, guided generation under a schema of the prompt's ops that change nothing: a program that parses, names only
/// the offered ops, and uses only the language's words. Greedy, a fresh session per ask, nothing kept between asks.
@available(macOS 26.0, *)
struct SetsAskFMModel: SetsAskPlanModel {
    let name = "fm"

    func unavailable() async -> String? {
        switch SystemLanguageModel.default.availability {
        case .available: return nil
        case .unavailable(let r): return "unavailable: \(r)"
        @unknown default: return "unavailable"
        }
    }

    func plan(_ prompt: SetsAskPrompt.Prompt, lang: SetsAskLanguage, guided: Bool) async throws -> String {
        let s = LanguageModelSession(model: .default, instructions: prompt.system)
        let opts = GenerationOptions(samplingMode: .greedy, maximumResponseTokens: 400)
        guard guided else { return try await s.respond(to: prompt.user, options: opts).content }
        // the retry offers only the prompt's ops that change nothing (views, arrangements, finds): measured on 231 held asks, a
        // retry with every op turned 27 wrong answers into changes (keep, join, look on @these)
        let safe = prompt.ops.filter { lang.byName[$0]?.change == false }
        let r = try await s.respond(to: prompt.user, schema: try Self.schema(ops: safe, lang: lang), includeSchemaInPrompt: true, options: opts)
        return r.content.jsonString
    }

    /// The program's schema: {"do": [statement, 1…6]}, a statement one of the offered ops (its `on` and arguments typed), a
    /// `cant` or an `ask`; sets and predicates recursive, as SPEC.md §4 writes them.
    static func schema(ops: [String], lang: SetsAskLanguage) throws -> GenerationSchema {
        typealias S = DynamicGenerationSchema
        typealias P = DynamicGenerationSchema.Property
        let str = S(type: String.self), int = S(type: Int.self), num = S(type: Double.self), bool = S(type: Bool.self)
        let set = S(referenceTo: "Set"), pred = S(referenceTo: "Pred")
        func words(_ name: String, _ w: [String]) -> S { S(name: name, anyOf: w) }
        var deps: [S] = [
            words("Ref", lang.refs.filter { $0 != "@person" }), words("Key", lang.keys), words("By", lang.by),
            words("Region", lang.region), words("Edge", ["first", "last"]), words("Look", lang.look),
        ]
        // predicates: one key each
        var preds: [S] = lang.enums.keys.sorted().map { k in S(name: "P_" + k, properties: [P(name: k, schema: words("E_" + k, lang.enums[k]!))]) }
        for k in ["tag", "text", "body", "lens"] { preds.append(S(name: "P_" + k, properties: [P(name: k, schema: str)])) }
        preds.append(S(name: "P_time", properties: [P(name: "time", schema: S(name: "Clock", properties: [P(name: "from", schema: str, isOptional: true), P(name: "to", schema: str, isOptional: true)]))]))
        preds.append(S(name: "P_not", properties: [P(name: "not", schema: pred)]))
        preds.append(S(name: "P_all", properties: [P(name: "all", schema: S(arrayOf: pred, minimumElements: 2, maximumElements: 4))]))
        preds.append(S(name: "P_any", properties: [P(name: "any", schema: S(arrayOf: pred, minimumElements: 2, maximumElements: 4))]))
        deps.append(S(name: "Pred", anyOf: preds))
        // sets
        let inn = P(name: "in", schema: set, isOptional: true)
        deps.append(S(name: "Set", anyOf: [
            S(referenceTo: "Ref"),
            S(name: "X_where", properties: [P(name: "where", schema: pred), inn]),
            S(name: "X_match", properties: [P(name: "match", schema: str), inn]),
            S(name: "X_best", properties: [P(name: "best", schema: S(referenceTo: "Key")), P(name: "n", schema: int, isOptional: true), P(name: "per", schema: S(referenceTo: "By"), isOptional: true), inn]),
            S(name: "X_edge", properties: [P(name: "edge", schema: S(referenceTo: "Edge")), P(name: "n", schema: int, isOptional: true), inn]),
            S(name: "X_regions", properties: [P(name: "regions", schema: S(referenceTo: "Region")), inn]),
            S(name: "X_and", properties: [P(name: "and", schema: S(arrayOf: set, minimumElements: 2, maximumElements: 3))]),
            S(name: "X_or", properties: [P(name: "or", schema: S(arrayOf: set, minimumElements: 2, maximumElements: 3))]),
            S(name: "X_minus", properties: [P(name: "minus", schema: S(arrayOf: set, minimumElements: 2, maximumElements: 2))]),
        ]))
        // statements: the offered ops, then cant and ask
        func argSchema(_ op: String, _ a: SetsAskLanguage.Arg) -> S {
            let parts = a.t.split(separator: ":", maxSplits: 1).map(String.init), spec = parts.count > 1 ? parts[1] : ""
            switch parts[0] {
            case "enum": return words("A_\(op)_\(a.name)", spec.components(separatedBy: "|"))
            case "int": return int
            case "num": return num
            case "bool": return bool
            case "by": return S(referenceTo: "By")
            case "key": return S(referenceTo: "Key")
            case "look": return S(referenceTo: "Look")
            case "ref": return set
            default: return str
            }
        }
        var stmts: [S] = ops.compactMap { lang.byName[$0] }.map { o in
            var ps = [P(name: "op", schema: words("Op_" + o.name, [o.name]))]
            if o.target != nil { ps.append(P(name: "on", schema: set)) }
            ps += o.args.map { P(name: $0.name, schema: argSchema(o.name, $0), isOptional: !$0.req) }
            return S(name: "S_" + o.name, properties: ps)
        }
        stmts.append(S(name: "S_cant", properties: [P(name: "cant", schema: str)]))
        stmts.append(S(name: "S_ask", properties: [P(name: "ask", schema: str), P(name: "choices", schema: S(arrayOf: str, minimumElements: 2, maximumElements: 4), isOptional: true)]))
        deps.append(S(name: "Statement", anyOf: stmts))
        let root = S(name: "Program", properties: [P(name: "do", schema: S(arrayOf: S(referenceTo: "Statement"), minimumElements: 1, maximumElements: 6))])
        return try GenerationSchema(root: root, dependencies: deps)
    }
}
#endif
