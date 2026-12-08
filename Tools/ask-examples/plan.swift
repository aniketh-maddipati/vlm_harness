// plan.sh's Mac half: for each {id, ask, card} line, the app's own levels 2–4 (SetsAskExamples on the bundled index,
// SetsAskPrompt, SetsAskPlanner with Foundation Models): {id, program, level, tokens, ms, valid, errs}. Args: ask-ops.json,
// ask-examples.json, mode (prompt = sizes only | plan = the planner on every row | cascade = example at its limit, else planner).
import Foundation
let a = CommandLine.arguments, mode = a.count > 3 ? a[3] : "plan"
let lang = SetsAskLanguage.decode(try! Data(contentsOf: URL(fileURLWithPath: a[1])))!
let ex = SetsAskExamples(examples: SetsAskExamples.decode(try! Data(contentsOf: URL(fileURLWithPath: a[2]))))
_ = await ex.ready(wait: true)
let planner = SetsAskPlanner(model: SetsAskPlanner.model(for: "fm"))
while let line = readLine() {
    guard let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any], let id = o["id"] as? String, let ask = o["ask"] as? String else { continue }
    let t0 = Date()
    let ans = await ex.answer(ask, k: 5)
    let p = SetsAskPrompt.build(ask: ask, card: o["card"] as? String ?? "", ops: ans.ops,
                                examples: ans.hits.map { ($0.example.ask, $0.example.program) }, lang: lang)
    var out: [String: Any] = ["id": id, "tokens": p.tokens, "ops": p.ops, "system": SetsAskPrompt.tokens(p.system)]
    if mode == "cascade", let prog = ans.program, let j = try? JSONSerialization.jsonObject(with: Data(prog.utf8)) {
        out["program"] = j; out["level"] = "example"
    } else if mode != "prompt" {
        let r = await planner.plan(p, lang: lang)
        out["program"] = r["program"] ?? NSNull(); out["level"] = "planner"; out["valid"] = r["valid"] ?? false; out["errs"] = r["errs"] ?? []
        for k in ["why", "how", "text", "dropped"] { if let w = r[k] { out[k] = w } }
    }
    out["ms"] = Int(Date().timeIntervalSince(t0) * 1000)
    print(String(data: try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]), encoding: .utf8)!); fflush(stdout)
}
