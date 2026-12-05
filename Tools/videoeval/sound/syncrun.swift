import Foundation

// The sound-sync runner: SkimSync as the app runs it, on the pairs in a manifest (pairs.py).
//   syncrun MANIFEST [REACH] > results.jsonl
// Each pair's two f32 files (16 kHz mono) go through the same steps as the bridge's skimSync: the sound fed in
// pieces of the reader's size, then matched within ± REACH seconds (default 300, what the page asks at least).

@main struct SyncRun {
    static func read(_ path: String) -> [Float] {
        guard let d = FileManager.default.contents(atPath: path) else { return [] }
        return d.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    }

    static func main() {
        let args = CommandLine.arguments
        guard args.count >= 2, let text = try? String(contentsOfFile: args[1], encoding: .utf8) else {
            FileHandle.standardError.write("usage: syncrun MANIFEST [REACH]\n".data(using: .utf8)!); exit(2)
        }
        let reach = args.count > 2 ? Double(args[2]) ?? 300 : 300
        for line in text.split(separator: "\n") {
            guard let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                  let id = o["id"] as? String, let pa = o["a"] as? String, let pb = o["b"] as? String else { continue }
            let xa = read(pa), xb = read(pb)
            let t0 = Date()
            let m = SyncAdapter.match(xa, xb, reach: reach)
            let ms = Date().timeIntervalSince(t0) * 1000
            var out: [String: Any] = ["id": id, "ms": (ms * 10).rounded() / 10]
            for (k, v) in SkimSync.json(m) { out[k] = v }
            let d = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
            print(String(data: d, encoding: .utf8)!)
        }
    }
}
