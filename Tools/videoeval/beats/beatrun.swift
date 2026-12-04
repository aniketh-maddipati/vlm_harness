import Foundation

// The beat runner: SkimBeats as the app runs it, on the songs in a manifest (songs.py).
//   beatrun MANIFEST [RATE] > results.jsonl     (songs: mono f32le at RATE, default 22050)

@main struct BeatRun {
    static func main() {
        let args = CommandLine.arguments
        guard args.count >= 2, let text = try? String(contentsOfFile: args[1], encoding: .utf8) else {
            FileHandle.standardError.write("usage: beatrun MANIFEST [RATE]\n".data(using: .utf8)!); exit(2)
        }
        let rate = args.count > 2 ? Double(args[2]) ?? 22050 : 22050
        for line in text.split(separator: "\n") {
            guard let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                  let id = o["id"] as? String, let path = o["path"] as? String,
                  let d = FileManager.default.contents(atPath: path) else { continue }
            let x = d.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
            let t0 = Date()
            let g = SkimBeats.find(x, rate: rate)
            var out: [String: Any] = ["id": id, "ms": (Date().timeIntervalSince(t0) * 10_000).rounded() / 10]
            for (k, v) in SkimBeats.json(g) { out[k] = v }
            let j = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
            print(String(data: j, encoding: .utf8)!)
        }
    }
}
