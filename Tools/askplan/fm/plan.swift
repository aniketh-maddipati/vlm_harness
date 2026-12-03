// The planner eval's Foundation Models runner (Tools/askplan/eval.mjs --runner fm builds it with swiftc).
// stdin: JSONL {id, system, user} (the same prompt every runner gets); stdout: JSONL {id, text, ms[, err]}.
// Plain text out (the eval extracts and validates the JSON itself), greedy, a new session per row, nothing kept between rows.
// The system prompt is about 1.5k tokens with 14 worked rows; the model's window is about 4k, so --shots in eval.mjs trims it.
import Foundation
import FoundationModels

let model = SystemLanguageModel.default
guard case .available = model.availability else { FileHandle.standardError.write("unavailable: \(model.availability)\n".data(using: .utf8)!); exit(2) }
let opts = GenerationOptions(samplingMode: .greedy, maximumResponseTokens: 400)
var warmed = false
while let line = readLine() {
  guard let d = line.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: String],
        let id = o["id"], let system = o["system"], let user = o["user"] else { continue }
  if !warmed { warmed = true; let w = LanguageModelSession(model: model, instructions: system); _ = try? await w.respond(to: user, options: opts) } // the first call pays the load
  let s = LanguageModelSession(model: model, instructions: system)
  let t = ContinuousClock.now
  var text = "", err: String? = nil
  do { text = try await s.respond(to: user, options: opts).content } catch { err = String(describing: error) }
  let dt = ContinuousClock.now - t
  let ms = Double(dt.components.seconds) * 1000 + Double(dt.components.attoseconds) / 1e15
  var row: [String: Any] = ["id": id, "text": text, "ms": ms]; if let err { row["err"] = err }
  print(String(data: try JSONSerialization.data(withJSONObject: row), encoding: .utf8)!); fflush(stdout)
}
