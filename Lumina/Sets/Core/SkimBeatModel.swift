import CoreML
import Foundation

/// The learned beat tracker on the Mac (`SkimBeats.learned`): Beat This! small (CPJKU 2024; code and weights MIT, TRUST.md
/// "Bundled models"), compiled into the app as `BeatThisSmall0.mlmodelc` by `Scripts/embed_ask_models.sh` from the package
/// vendored at `Models/BeatThisSmall0.mlpackage`. Loaded for each song and let go after it (nothing held, so nothing to drop on memory pressure),
/// never at launch; run on the GPU with the CPU as fallback (not the Neural Engine: its first compile of this model took
/// over 11 minutes on a busy Mac, 2026-12-04), from the caller's `.utility` task (`SkimSoundWork`); nothing leaves the process. Without the file, or when it fails, the grid is `SkimBeats`' own.
nonisolated final class SkimBeatModel: @unchecked Sendable {   // MLModel predictions are thread-safe; the rest is immutable
    static let name = "BeatThisSmall0"
    let model: MLModel

    init(url: URL, units: MLComputeUnits = .cpuAndGPU) throws {
        let cfg = MLModelConfiguration()
        cfg.computeUnits = units
        model = try MLModel(contentsOf: url, configuration: cfg)
    }

    /// The bundled model, loaded now; nil when the build has none or it can't load.
    static func bundled(_ bundle: Bundle = .main) -> SkimBeatModel? {
        guard let url = bundle.url(forResource: name, withExtension: "mlmodelc") else { return nil }
        return try? SkimBeatModel(url: url)
    }

    /// One chunk (`SkimBeats.chunk` frames × `SkimMel.bands`, row-major) → its beat and downbeat logits.
    func run(_ spect: [Float]) -> (beat: [Float], downbeat: [Float])? {
        let T = SkimBeats.chunk, B = SkimMel.bands
        guard spect.count == T * B,
              let a = try? MLMultiArray(shape: [1, NSNumber(value: T), NSNumber(value: B)], dataType: .float32) else { return nil }
        let p = a.dataPointer.bindMemory(to: Float.self, capacity: T * B)
        spect.withUnsafeBufferPointer { s in p.update(from: s.baseAddress!, count: T * B) }
        guard let input = try? MLDictionaryFeatureProvider(dictionary: ["spect": a]),
              let out = try? model.prediction(from: input),
              let beat = out.featureValue(for: "beat")?.multiArrayValue,
              let down = out.featureValue(for: "downbeat")?.multiArrayValue,
              beat.count == T, down.count == T else { return nil }
        func floats(_ m: MLMultiArray) -> [Float] {
            if m.dataType == .float32 {
                return Array(UnsafeBufferPointer(start: m.dataPointer.bindMemory(to: Float.self, capacity: T), count: T))
            }
            return (0..<T).map { m[$0].floatValue }
        }
        return (floats(beat), floats(down))
    }
}
