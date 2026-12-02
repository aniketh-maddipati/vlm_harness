// The text half of every find: the on-device model turns a loose noun phrase into what each index can match.
// Text only, once per ask, no photo is looked at.
//   swift expand.swift <queries.json> <vision vocabulary, one per line> <out.json>
import Foundation
import FoundationModels
@Generable struct Expansion {
    @Guide(description: "Labels from the given list that mean the asked thing itself (not things often near it). Empty if none fits.")
    var labels: [String]
    @Guide(description: "Up to 8 lowercase words or short phrases, each of which alone means the asked thing in a caption: synonyms, the specific names or landmarks it is known by. Never generic context words like city, sky, light or water.", .maximumCount(8))
    var words: [String]
    @Guide(description: "Up to 6 strings that could be written on a sign in such a photo, in English, Chinese or Japanese. Empty if none.", .maximumCount(6))
    var signs: [String]
}
let a = CommandLine.arguments
let qs = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: a[1]))) as! [String]
let vocab = try! String(contentsOfFile: a[2], encoding: .utf8).split(separator: "\n").joined(separator: ", ")
var out: [String: Any] = [:]
for q in qs {
    let noun = q.replacingOccurrences(of: " on the left", with: "")
    let t0 = Date()
    let s = LanguageModelSession(instructions: "You help search a photographer's travel photos. Vision labels available: \(vocab)")
    let r = try await s.respond(to: "Find photos of: \(noun)", generating: Expansion.self, options: GenerationOptions(sampling: .greedy))
    let ok = Set(vocab.components(separatedBy: ", "))
    out[q] = ["labels": r.content.labels.filter { ok.contains($0) }, "words": r.content.words, "signs": r.content.signs, "ms": Int(Date().timeIntervalSince(t0) * 1000)]
    print(q, out[q]!)
}
try! JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: a[3]))
