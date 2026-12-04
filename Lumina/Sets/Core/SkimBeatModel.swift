import AVFoundation
import CoreML
import Foundation

/// The learned beat tracker on the Mac (`SkimBeats.learned`): Beat This! small (CPJKU 2024; code and weights MIT, TRUST.md
/// "Bundled models"), compiled into the app as `BeatThisSmall0.mlmodelc` by `Scripts/embed_ask_models.sh` from the package
/// vendored at `Models/BeatThisSmall0.mlpackage`. Loaded for each song and let go after it (nothing held, so nothing to drop on memory pressure),
/// never at launch; run on the GPU with the CPU as fallback (not the Neural Engine: its first compile of this model took
/// over 11 minutes on a busy Mac, 2026-12-04), from the caller's `.utility` task; nothing leaves the process. Without the file, or when it fails, the grid is `SkimBeats`' own.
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

    /// The beat and bar grid of a music file: its sound at 22 050 Hz mono through the learned tracker when it can
    /// run, else `SkimBeats`' own. Call from a `.utility` task. Throws when the file has no sound.
    static func grid(_ url: URL, bundle: Bundle = .main) async throws -> SkimBeats.Grid? {
        let x = try await sound(url)
        let model = bundled(bundle)
        return SkimBeats.learned(x, rate: SkimMel.rate, model: model.map { m in { m.run($0) } })
    }

    /// A file's sound, mixed to one channel at 22 050 Hz.
    static func sound(_ url: URL) async throws -> [Float] {
        struct Failed: Error, CustomStringConvertible { let description: String }
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .audio).first else { throw Failed(description: "the file has no sound") }
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMIsFloatKey: true, AVLinearPCMBitDepthKey: 32,
            AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false,
            AVNumberOfChannelsKey: 1, AVSampleRateKey: SkimMel.rate,
        ])
        guard reader.canAdd(output) else { throw Failed(description: "the sound couldn’t be decoded") }
        reader.add(output)
        guard reader.startReading() else { throw Failed(description: "the file couldn’t be read") }
        defer { reader.cancelReading() }
        var x = [Float]()
        while let sample = output.copyNextSampleBuffer() {
            guard let block = CMSampleBufferGetDataBuffer(sample) else { continue }
            let bytes = CMBlockBufferGetDataLength(block)
            var chunk = [Float](repeating: 0, count: bytes / 4)
            chunk.withUnsafeMutableBytes { _ = CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: bytes, destination: $0.baseAddress!) }
            x.append(contentsOf: chunk)
        }
        if reader.status == .failed { throw Failed(description: "the sound couldn’t be decoded") }
        return x
    }
}
