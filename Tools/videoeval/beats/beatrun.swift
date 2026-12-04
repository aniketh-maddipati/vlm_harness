import CoreML
import Foundation

// The beat runner: SkimBeats as the app runs it, on the songs in a manifest (songs.py).
//   beatrun MANIFEST [RATE] [MODEL.mlmodelc [cpu|ane|gpu|all]] > results.jsonl     (songs: mono f32le at RATE, default 22050)
// With a model: SkimBeats.learned through SkimBeatModel (the learned tracker), as the app runs it.

@main struct BeatRun {
    static func main() {
        let args = CommandLine.arguments
        guard args.count >= 2, let text = try? String(contentsOfFile: args[1], encoding: .utf8) else {
            FileHandle.standardError.write("usage: beatrun MANIFEST [RATE]\n".data(using: .utf8)!); exit(2)
        }
        let rate = args.count > 2 ? Double(args[2]) ?? 22050 : 22050
        let units: MLComputeUnits = args.count > 4 ? (args[4] == "cpu" ? .cpuOnly : args[4] == "ane" ? .cpuAndNeuralEngine : args[4] == "gpu" ? .cpuAndGPU : .all) : .cpuAndGPU
        let model = args.count > 3 ? try! SkimBeatModel(url: URL(fileURLWithPath: args[3]), units: units) : nil
        if let model { _ = model.run([Float](repeating: 0, count: SkimBeats.chunk * SkimMel.bands)) }   // load + first-run compile, not timed
        for line in text.split(separator: "\n") {
            guard let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                  let id = o["id"] as? String, let path = o["path"] as? String,
                  let d = FileManager.default.contents(atPath: path) else { continue }
            let x = d.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
            let t0 = Date()
            let g = model.map { m in SkimBeats.learned(x, rate: rate, model: { m.run($0) }) } ?? SkimBeats.find(x, rate: rate)
            var out: [String: Any] = ["id": id, "ms": (Date().timeIntervalSince(t0) * 10_000).rounded() / 10]
            for (k, v) in SkimBeats.json(g) { out[k] = v }
            let j = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
            print(String(data: j, encoding: .utf8)!)
        }
    }
}
