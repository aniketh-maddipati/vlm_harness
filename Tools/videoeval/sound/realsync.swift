import Foundation

// Real pairs, measured in place: each clip's sound read as the app reads it (SkimSignals.sound: AVAssetReader, mono,
// SkimTracks.audioRate, fed to SkimSync.Sound as it arrives), then SkimSync.match, as the bridge's skimSync does.
// Nothing is written but the results; no sound is kept.
//   realsync MANIFEST [REACH] > results.jsonl
// MANIFEST lines: {"id", "a": path, "b": path[, "reach": s][, "expect": s (b's start after a's, from a clap)]}.
// Each result: decode time per clip (a clip decoded once, kept in memory for the run's other pairs), match time,
// and SkimSync's answer (ok, sure, offset, drift, z).

@main struct RealSync {
    static func main() async {
        let args = CommandLine.arguments
        guard args.count >= 2, let text = try? String(contentsOfFile: args[1], encoding: .utf8) else {
            FileHandle.standardError.write("usage: realsync MANIFEST [REACH]\n".data(using: .utf8)!); exit(2)
        }
        let reach = args.count > 2 ? Double(args[2]) ?? 300 : 300
        var sounds = [String: (SkimSync.Sound, Double)]()
        func sound(_ p: String) async -> (SkimSync.Sound, Double)? {
            if let s = sounds[p] { return (s.0, 0) }
            let t0 = Date()
            guard let s = try? await SkimSignals.sound(URL(fileURLWithPath: p)) else { return nil }
            let ms = Date().timeIntervalSince(t0) * 1000
            if sounds.count > 24 { sounds.removeAll() }
            sounds[p] = (s, ms)
            return (s, ms)
        }
        for line in text.split(separator: "\n") {
            guard let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                  let id = o["id"] as? String, let pa = o["a"] as? String, let pb = o["b"] as? String else { continue }
            var out: [String: Any] = ["id": id]
            if let e = o["expect"] { out["expect"] = e }
            guard let a = await sound(pa), let b = await sound(pb) else {
                out["error"] = "no sound"; emit(out); continue
            }
            let r = (o["reach"] as? NSNumber)?.doubleValue ?? reach
            let t0 = Date()
            let m = SkimSync.match(a.0, b.0, reach: r)
            out["reach"] = r
            out["decodeMsA"] = (a.1 * 10).rounded() / 10
            out["decodeMsB"] = (b.1 * 10).rounded() / 10
            out["matchMs"] = (Date().timeIntervalSince(t0) * 10_000).rounded() / 10
            for (k, v) in SkimSync.json(m) { out[k] = v }
            emit(out)
        }
    }

    static func emit(_ o: [String: Any]) {
        let d = try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])
        print(String(data: d, encoding: .utf8)!)
    }
}
