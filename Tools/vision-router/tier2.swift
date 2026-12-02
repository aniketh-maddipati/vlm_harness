// Tier 2: Apple's on-device Foundation Model with the preview attached, guided generation.
// One call per photo writes the same index record tier 3 writes (caption, tags, subject, side, quality words).
//   swift tier2.swift <thumbs dir> <out.jsonl> [list.txt of file names | -] [limit]
import Foundation
import FoundationModels

@Generable struct PhotoIndex {
    @Guide(description: "One plain sentence saying what the photo shows and where, if a place is recognisable.")
    var caption: String
    @Guide(description: "Up to 12 short lowercase tags: objects, place, activity, food, vehicles, signs, weather, time of day.", .maximumCount(12))
    var tags: [String]
    @Guide(description: "The main subject in two to four words, or none.")
    var subject: String
    @Guide(description: "Where the main subject sits in the frame.", .anyOf(["left", "centre", "right", "none"]))
    var side: String
    @Guide(description: "How sharp the main subject looks.", .anyOf(["sharp", "a little soft", "soft", "can't tell"]))
    var sharp: String
    @Guide(description: "Where the focus landed.", .anyOf(["on the subject", "behind the subject", "nowhere", "can't tell"]))
    var focus: String
    @Guide(description: "Blown-out highlights (pure white areas without detail).", .anyOf(["fine", "blown, doesn't matter", "blown, hurts", "can't tell"]))
    var blown: String
}

let a = CommandLine.arguments
let dir = URL(fileURLWithPath: a[1]); let outURL = URL(fileURLWithPath: a[2])
var files = try! FileManager.default.contentsOfDirectory(atPath: dir.path).filter { $0.hasSuffix(".jpg") }.sorted()
if a.count > 3, a[3] != "-" { let want = Set(try! String(contentsOfFile: a[3], encoding: .utf8).split(separator: "\n").map(String.init)); files = files.filter { want.contains($0) } }
if a.count > 4 { files = Array(files.prefix(Int(a[4])!)) }
var done = Set<String>()
if let old = try? String(contentsOf: outURL, encoding: .utf8) { for l in old.split(separator: "\n") { if let r = try? JSONSerialization.jsonObject(with: Data(l.utf8)) as? [String: Any], let f = r["file"] as? String { done.insert(f) } } }
else { FileManager.default.createFile(atPath: outURL.path, contents: nil) }
let out = try! FileHandle(forWritingTo: outURL); out.seekToEndOfFile()
let ask = "You index a photographer's travel photos so they can find them later. Look at this photo and fill every field. Say can't tell when the photo doesn't show it."
var total = 0.0, n = 0, fails = 0
for f in files where !done.contains(f) {
    let t0 = Date()
    let session = LanguageModelSession(instructions: ask)
    do {
        let r = try await session.respond(to: Prompt { "Photo:"; Attachment(imageURL: dir.appendingPathComponent(f)) }, generating: PhotoIndex.self,
                                          options: GenerationOptions(sampling: .greedy))
        let p = r.content; let dt = Date().timeIntervalSince(t0); total += dt; n += 1
        let rec: [String: Any] = ["file": f, "caption": p.caption, "tags": p.tags, "subject": p.subject, "side": p.side, "sharp": p.sharp, "focus": p.focus, "blown": p.blown, "ms": Int(dt * 1000)]
        out.write(try! JSONSerialization.data(withJSONObject: rec)); out.write("\n".data(using: .utf8)!)
    } catch { fails += 1; let rec: [String: Any] = ["file": f, "error": "\(error)".prefix(200).description]; out.write(try! JSONSerialization.data(withJSONObject: rec)); out.write("\n".data(using: .utf8)!) }
}
print(n, "photos", fails, "failed", String(format: "%.2f s/photo", n > 0 ? total / Double(n) : 0))
