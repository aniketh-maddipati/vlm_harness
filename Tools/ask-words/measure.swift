// Runs SetsAskWords (the app's own file) on Tools/ask-words/misses.json and prints one JSON line per word: its lemma,
// spellings, nearest words and the fix. Built by measure.sh with the app's SetsAskWords.swift; nothing else of the app.
import Foundation
let dir = URL(fileURLWithPath: CommandLine.arguments[1])
func load(_ n: String) -> Any { try! JSONSerialization.jsonObject(with: Data(contentsOf: dir.appendingPathComponent(n))) }
let m = load("misses.json") as! [String: Any]
let vocab = (load("vocab-9ee71671.json") as! [String]) + (m["extraVocab"] as! [String])
let labels = load("labels-card58.json") as! [String]
let words = (m["items"] as! [String: [String]]).keys.sorted()
let w = SetsAskWords()
let t0 = Date()
_ = await w.answer(words: ["warm"], vocab: vocab, labels: labels, k: 5)
let first = Date().timeIntervalSince(t0) * 1000
var times: [Double] = []
for word in words {
    let t = Date()
    let a = await w.answer(words: [word], vocab: vocab, labels: labels, k: 5)[0]
    times.append(Date().timeIntervalSince(t) * 1000)
    let o: [String: Any] = ["word": word, "lemma": a.lemma, "fix": a.fix ?? NSNull(), "how": a.how ?? NSNull(), "hint": a.hint ?? NSNull(), "real": await w.isReal(word),
                            "spell": a.spell.map { [$0.to, $0.d] }, "near": a.near.map { [$0.to, ($0.d * 1000).rounded() / 1000] }]
    print(String(data: try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]), encoding: .utf8)!)
}
times.sort()
print(String(format: "{\"first_ms\": %.1f, \"p50_ms\": %.2f, \"p95_ms\": %.2f, \"max_ms\": %.2f, \"n\": %d}", first, times[times.count / 2], times[Int(Double(times.count) * 0.95)], times.last!, times.count))
