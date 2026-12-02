// Apple Foundation Models, structured: the schema itself can only name the grammar's words (anyOf), so a step can't be
// misspelt or invented; the step is written back as the grammar's phrase. argv[1] instructions, argv[2] words.json.
import Foundation
import FoundationModels

let words = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))) as! [String: [String]]
let instructions = try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
  + "\n\nAnswer as structured steps: who (filters), not (filters removed), clock (before/after/between/around a time, or first/last N, else empty), what, count (for best N, else 0), how."

func schema() throws -> GenerationSchema {
  let who = DynamicGenerationSchema(name: "Who", anyOf: words["who"]!)
  let verb = DynamicGenerationSchema(name: "What", anyOf: words["verb"]!)
  let how = DynamicGenerationSchema(name: "How", anyOf: words["how"]!)
  let step = DynamicGenerationSchema(name: "Step", properties: [
    .init(name: "who", description: "only filters the request names", schema: .init(arrayOf: .init(referenceTo: "Who")), isOptional: true),
    .init(name: "not", description: "only filters the request removes", schema: .init(arrayOf: .init(referenceTo: "Who")), isOptional: true),
    .init(name: "clock", description: "only if a time was said: before 9:30, after 18:00, between 14:00 and 16:00, around 7:15, first 3, last 2", schema: .init(type: String.self), isOptional: true),
    .init(name: "what", schema: .init(referenceTo: "What")),
    .init(name: "count", description: "only for best N", schema: .init(type: Int.self), isOptional: true),
    .init(name: "how", description: "only canvas words the request asks for", schema: .init(arrayOf: .init(referenceTo: "How")), isOptional: true)])
  let root = DynamicGenerationSchema(name: "Answer", properties: [
    .init(name: "steps", schema: .init(arrayOf: .init(referenceTo: "Step"))),
    .init(name: "cant", description: "what was asked for that no word covers, 1-4 words each", schema: .init(arrayOf: .init(type: String.self)))])
  return try GenerationSchema(root: root, dependencies: [who, verb, how, step])
}
func phrase(_ s: GeneratedContent) throws -> String {
  var p: [String] = []
  p += (try? s.value([String].self, forProperty: "who")) ?? []
  p += ((try? s.value([String].self, forProperty: "not")) ?? []).map { "not " + $0 }
  let clock = ((try? s.value(String.self, forProperty: "clock")) ?? "").trimmingCharacters(in: .whitespaces); if !clock.isEmpty { p.append(clock) }
  let what = try s.value(String.self, forProperty: "what"), n = (try? s.value(Int.self, forProperty: "count")) ?? 0
  if what == "best" { p.append(n > 0 ? "best \(n)" : "best of each burst") } else if what != "show" || p.isEmpty { p.append(what) }
  p += (try? s.value([String].self, forProperty: "how")) ?? []
  return p.joined(separator: " ")
}
let sch = try schema(), model = SystemLanguageModel.default, opts = GenerationOptions(sampling: .greedy, maximumResponseTokens: 160)
let warm = LanguageModelSession(model: model, instructions: instructions); warm.prewarm()
_ = try? await warm.respond(to: "hide the clips", schema: sch, options: opts)
while let line = readLine() {
  guard let d = line.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: String], let id = o["id"], let say = o["say"] else { continue }
  let s = LanguageModelSession(model: model, instructions: instructions), t = ContinuousClock.now
  var out: [String: Any] = ["steps": [], "cant": []], err: String? = nil
  do { let r = try await s.respond(to: say, schema: sch, options: opts).content
    let steps = try r.value([GeneratedContent].self, forProperty: "steps").map(phrase).filter { !$0.isEmpty && $0 != "show" }
    out = ["steps": steps, "cant": try r.value([String].self, forProperty: "cant")] }
  catch { err = String(describing: error) }
  let e = ContinuousClock.now - t, ms = Double(e.components.seconds) * 1000 + Double(e.components.attoseconds) / 1e15
  var row: [String: Any] = ["id": id, "out": out, "ms": ms]; if let err { row["err"] = err }
  print(String(data: try JSONSerialization.data(withJSONObject: row), encoding: .utf8)!); fflush(stdout)
}
