// Apple Foundation Models (on-device, macOS 26+) with guided generation: phrases on stdin (JSONL {id,say}),
// instructions in argv[1], results JSONL {id, out:{steps,cant}, ms} on stdout. Greedy, a new session per phrase.
import Foundation
import FoundationModels

@Generable struct AskSteps {
  @Guide(description: "Steps in order, each a short phrase made only of the allowed words. Empty if nothing fits.")
  var steps: [String]
  @Guide(description: "What was asked for that no allowed word covers, each named in 1-4 words. Empty if everything fits.")
  var cant: [String]
}

let instructions = try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
let model = SystemLanguageModel.default
guard case .available = model.availability else { FileHandle.standardError.write("unavailable: \(model.availability)\n".data(using: .utf8)!); exit(2) }
let opts = GenerationOptions(sampling: .greedy, maximumResponseTokens: 160)
let warm = LanguageModelSession(model: model, instructions: instructions); warm.prewarm()
_ = try? await warm.respond(to: "hide the clips", generating: AskSteps.self, options: opts) // first call pays the load
while let line = readLine() {
  guard let d = line.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: String], let id = o["id"], let say = o["say"] else { continue }
  let s = LanguageModelSession(model: model, instructions: instructions)
  let t = ContinuousClock.now
  var out: [String: Any] = ["steps": [], "cant": []], err: String? = nil
  do { let r = try await s.respond(to: say, generating: AskSteps.self, options: opts); out = ["steps": r.content.steps, "cant": r.content.cant] }
  catch { err = String(describing: error) }
  let ms = Double((ContinuousClock.now - t).components.attoseconds) / 1e15 + Double((ContinuousClock.now - t).components.seconds) * 1000
  var row: [String: Any] = ["id": id, "out": out, "ms": ms]; if let err { row["err"] = err }
  print(String(data: try JSONSerialization.data(withJSONObject: row), encoding: .utf8)!); fflush(stdout)
}
