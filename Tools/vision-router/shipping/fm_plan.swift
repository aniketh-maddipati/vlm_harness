// Apple Foundation Models (on-device, macOS 26+) reading an ask into the plan (loose-phrasing's plan.mjs schema) with
// guided generation. JSONL {id, system, user} on stdin → JSONL {id, out, ms} on stdout; greedy, a new session per ask
// (the instructions are the plan prompt). Build: swiftc -O fm_plan.swift -o ~/LuminaEvidence/vision-router/shipping/fm_plan
import Foundation
import FoundationModels

@Generable struct Chip {
  @Guide(description: "the slot: says, day, part, after, before, around, camera, lens, card, quality, not quality, decided, kind, where, first, last, order, group, action or count")
  var slot: String
  @Guide(description: "exactly one of that slot's words, or HH:MM / N where the slot takes one")
  var value: String
}
@Generable struct Step {
  @Guide(description: "what the photos show, in the request's own words, minus what the chips cover; empty when nothing seen is named")
  var content: String
  @Guide(description: "what the photos must not show, in the request's words, or empty")
  var without: String
  var chips: [Chip]
}
@Generable struct Plan {
  @Guide(description: "do, question, chat or unclear")
  var request: String
  @Guide(description: "one step per thing to do in turn; only when request is do")
  var steps: [Step]
  @Guide(description: "each part asked for that is neither something seen nor a chip, 1-4 words")
  var cant: [String]
}

let model = SystemLanguageModel.default
guard case .available = model.availability else { FileHandle.standardError.write("unavailable: \(model.availability)\n".data(using: .utf8)!); exit(2) }
let opts = GenerationOptions(sampling: .greedy, maximumResponseTokens: 500)
var warmed = false
while let line = readLine() {
  guard let d = line.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let id = o["id"] as? String,
        let sys = o["system"] as? String, let say = o["user"] as? String else { continue }
  if !warmed { let w = LanguageModelSession(model: model, instructions: sys); w.prewarm(); _ = try? await w.respond(to: "hide the clips", generating: Plan.self, options: opts); warmed = true }
  let s = LanguageModelSession(model: model, instructions: sys)
  let t = ContinuousClock.now
  var out: Any = NSNull(), err: String? = nil
  // The inference service failed every ask after the 71st in one run (LanguageModelError −1, SensitiveContentAnalysisML
  // error 15, 23 ms each: a service fault, not the content). One retry after 2 s on a new session; `retried` says so.
  var retried = 0
  for attempt in 0..<2 {
    let sess = attempt == 0 ? s : LanguageModelSession(model: model, instructions: sys)
    do {
      let r = try await sess.respond(to: say, generating: Plan.self, options: opts)
      out = ["request": r.content.request, "steps": r.content.steps.map { ["content": $0.content, "without": $0.without, "chips": $0.chips.map { ["slot": $0.slot, "value": $0.value] }] }, "cant": r.content.cant]
      err = nil; break
    } catch { err = String(describing: error); if attempt == 0 && err!.contains("SensitiveContentAnalysisML") { retried = 1; try? await Task.sleep(for: .seconds(2)) } else { break } }
  }
  let el = ContinuousClock.now - t
  let ms = Double(el.components.seconds) * 1000 + Double(el.components.attoseconds) / 1e15
  var row: [String: Any] = ["id": id, "out": out, "ms": ms, "retried": retried]; if let err { row["err"] = String(err.prefix(300)) }
  print(String(data: try JSONSerialization.data(withJSONObject: row), encoding: .utf8)!); fflush(stdout)
}
