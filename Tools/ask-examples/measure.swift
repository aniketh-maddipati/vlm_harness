// Runs SetsAskExamples (the app's own file) with the planner's train rows as the index and its held rows as asks; one JSON
// line per held row: {id, d, program (slots filled), domain, gold_domain, ms}. measure.sh builds it and scores it.
import Foundation
let rows = try! String(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]), encoding: .utf8).split(separator: "\n")
    .compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
let train = rows.filter { $0["split"] as? String == "train" }, held = rows.filter { $0["split"] as? String == "held" }
// the index: the bundled examples when named (what ships), else every train row
let ex = CommandLine.arguments.count > 2 ? try! Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))
    : try! JSONSerialization.data(withJSONObject: train.map { ["ask": $0["ask"]!, "program": $0["program"]!, "src": $0["src"] ?? ""] })
let s = SetsAskExamples(examples: SetsAskExamples.decode(ex))
let t0 = Date()
_ = await s.ready(wait: true)
FileHandle.standardError.write("index: \(SetsAskExamples.decode(ex).count) examples in \(Int(Date().timeIntervalSince(t0) * 1000)) ms\n".data(using: .utf8)!)
for r in held {
    let t = Date()
    let a = await s.answer(r["ask"] as! String, k: 5)
    let ms = Date().timeIntervalSince(t) * 1000
    let top = a.hits.first
    let found = await s.program(for: r["ask"] as! String)
    let filled = found?.0
    let gold = SetsAskExamples.programText(r["program"]!)!
    let o: [String: Any] = ["id": r["id"]!, "ask": r["ask"]!, "d": found?.1 ?? 9, "d1": top?.d ?? 9, "near": top?.example.ask ?? "", "program": filled.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) } ?? NSNull(),
                            "domain": a.domain, "share": a.share, "gold_domain": SetsAskExamples.domain(of: gold), "cat": r["cat"]!, "kind": r["kind"]!, "ms": ms, "ops": a.ops,
                            "gold_ops": Array(Set(SetsAskExamples.ops(of: gold)))]
    print(String(data: try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]), encoding: .utf8)!)
}
