import Foundation

// The ask line's small prompt (level 3, every build; bridge op `askPrompt`): what a planner model is shown for one ask. Only
// the ops the nearest worked asks use (SetsAskExamples' top 8, plus `view`) with their arguments, the two nearest worked
// asks and their programs, the page's state card (docs/ask-canvas/SPEC.md §5: handles, counts and words, never a file name;
// cut to 1,500 tokens) and the ask. The full language card with 14 worked rows (Tools/askplan/prompt.mjs) is about 2,000
// tokens before the state card; a model on the Mac has about 4,000. Text in, text out: nothing is written or sent.
enum SetsAskPrompt {
    /// The state card's most: 1,500 tokens at 3.6 characters a token (Tools/askplan/card.mjs, measured on Qwen3's tokenizer).
    static let cardTokens = 1500, charsPerToken = 3.6
    static let maxOps = 9, maxExamples = 2, maxAsk = 400

    static func tokens(_ s: String) -> Int { Int((Double(s.count) / charsPerToken).rounded(.up)) }

    struct Prompt: Sendable {
        let system: String, user: String
        /// The ops the prompt offers, in the language's order: the planner's guided schema allows these alone (and `cant`, `ask`).
        let ops: [String]
        let examples: [String]
        var tokens: Int { SetsAskPrompt.tokens(system) + SetsAskPrompt.tokens(user) }
        var dictionary: [String: Any] { ["system": system, "user": user, "ops": ops, "examples": examples, "tokens": tokens] }
    }

    /// The state card cut to `cardTokens` at a line's end.
    static func card(_ s: String) -> String {
        let max = Int(Double(cardTokens) * charsPerToken)
        guard s.count > max else { return s }
        var out = "", n = 0
        for line in s.split(separator: "\n", omittingEmptySubsequences: false) {
            let l = String(line.prefix(max))
            if n + l.count + 1 > max { break }
            out += (out.isEmpty ? "" : "\n") + l; n += l.count + 1
        }
        return out
    }

    /// The prompt for one ask: `ops` (most used first) narrowed to the language's, `examples` the nearest worked asks.
    static func build(ask: String, card stateCard: String, ops wanted: [String], examples: [(ask: String, program: String)], lang: SetsAskLanguage) -> Prompt {
        var pick = Array(wanted.filter { lang.byName[$0] != nil }.prefix(maxOps - 1))
        if !pick.contains("view"), lang.byName["view"] != nil { pick.append("view") }
        let ops = lang.ops.map(\.name).filter(pick.contains)
        var seen = Set<String>()
        let ex = examples.filter { seen.insert($0.ask.lowercased()).inserted }.prefix(maxExamples)
        let e = lang.enums, j = { (k: String) in (e[k] ?? []).joined(separator: "|") }
        let refs = lang.refs.filter { $0 != "@person" }
        var s = """
        You turn a photographer's ask about the photos in Lumina's Sort step into ONE program, as JSON, and nothing else.
        A program: {"v":1,"do":[statement,…]}. Statements: {"op":OP,"on":SET,…args} | {"let":"name","be":SET} | {"ask":"one short question","choices":["…","…"]} (only when it is truly unclear who or what) | {"cant":"what can't be done, ≤ 60 chars"} (for any part no op below does; never invent an op).
        SET: \(refs.joined(separator: " ")) | "$name" | {"where":PRED,"in":SET?} | {"match":"what it looks like","in":SET?} | {"best":KEY,"n":N,"per":BY?,"in":SET?} | {"edge":"first|last","n":N,"in":SET?} | {"and":[SET,SET]} | {"or":[SET,SET]} | {"minus":[SET,SET]}. Without "in", a SET reads what the canvas shows. @this = the cursor's photo, @these = the selection, else the last result, @here = the cursor's row, @last = the last turn's result.
        PRED: {"is":"\(j("is"))"} {"has":"\(j("has"))"} {"tag":"vision label"} {"text":"words read in the photo"} {"time":{"from":"hh:mm","to":"hh:mm"}} {"part":"\(j("part"))"} {"body":"…"} {"lens":"…"} {"not":PRED} {"all":[PRED,…]} {"any":[PRED,…]}
        BY: \(lang.by.joined(separator: "|")) | {"minutes":n}    KEY: \(lang.keys.joined(separator: "|"))
        OPS (a key with ? may be left out):
        \(ops.compactMap(lang.line).joined(separator: "\n"))
        """
        if ops.contains("look") || ops.contains("mask") { s += "\nlook: one of by, to, auto; wb in kelvin steps (warmer = +400)." }
        s += "\nWords for what a photo shows go in \"match\". Never keep, un-keep, change a look, crop, heal, remove, stitch or export unless the ask says so. Nothing leaves the Mac: email, upload, share, print orders = cant. Answer with the JSON program only."
        if !ex.isEmpty { s += "\nEXAMPLES\n" + ex.map { "ASK: " + $0.ask + "\n" + $0.program }.joined(separator: "\n\n") }
        let user = "STATE\n" + card(stateCard) + "\n\nASK: " + String(ask.prefix(maxAsk))
        return Prompt(system: s, user: user, ops: ops, examples: ex.map(\.ask))
    }
}
