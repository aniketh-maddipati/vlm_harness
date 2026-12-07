#if canImport(Vision) && canImport(AVFoundation)
import Accelerate
import CoreML
import CoreVideo
import Foundation
import MaskLabCore

/// edgetam-coreml: EdgeTAM's video tracking with nothing but Core ML and Swift. The four networks are the
/// packages Tools/masklab/edgetam_export_swift.py writes (image encoder, mask decoder, memory encoder, memory
/// attention); the prompt encoder, the memory bank and the choice among the decoder's candidates are
/// `MaskLabCore/EdgeTAMBank.swift`. One object, forward from the prompt frame.
///
/// A frame: the encoder's features attend to the bank (the prompt frame, the six frames before, sixteen object
/// pointers), the decoder reads the result with no prompt and gives three candidates, the one with the best
/// predicted IoU is the mask, and the memory encoder turns features + mask into the 512 tokens the next frames
/// attend to. The prompt frame has no bank: "no memory" is added to its features, the decoder gets the box or the
/// click, and its mask goes into memory binarised.
///
/// `MASKLAB_EDGETAM_UNITS` = gpu (default) | all | ne | cpu picks Core ML's compute units.
final class EdgeTAMTracker: FrameTracker {
    private let encoder: MLModel, decoder: MLModel, memoryEncoder: MLModel, attention: MLModel
    private let t: EdgeTAMTables
    private var bank: EdgeTAMBank
    private let side: Int
    private let square: CVPixelBuffer
    private let memory: MLMultiArray, memoryMask: MLMultiArray, lowRes: MLMultiArray, hard: MLMultiArray
    private let trackTokens: MLMultiArray
    private let maskInput: MLMultiArray, hasMask: MLMultiArray
    /// A mask of the thing on the start frame: the clip is followed from it, not from the box or the click.
    var startMask: Mask?
    let unitsName: String
    private var parts: [String: [Double]] = [:]
    var confidence: Double? { nil }

    /// Mean ms per part over the tracked frames (the prompt frame left out: its calls also load each program).
    var partsMs: [String: Double] {
        parts.mapValues { v in v.count > 1 ? v.dropFirst().reduce(0, +) / Double(v.count - 1) : (v.first ?? 0) }
    }

    init(modelDir: URL) async throws {
        let config = MLModelConfiguration()
        switch ProcessInfo.processInfo.environment["MASKLAB_EDGETAM_UNITS"] ?? "gpu" {
        case "all": config.computeUnits = .all; unitsName = "all"
        case "ne": config.computeUnits = .cpuAndNeuralEngine; unitsName = "cpuAndNeuralEngine"
        case "cpu": config.computeUnits = .cpuOnly; unitsName = "cpuOnly"
        default: config.computeUnits = .cpuAndGPU; unitsName = "cpuAndGPU"
        }
        func load(_ name: String) async throws -> MLModel {
            let compiled = modelDir.appendingPathComponent("edgetam_swift_\(name).mlmodelc")
            let package = modelDir.appendingPathComponent("edgetam_swift_\(name).mlpackage")
            let fm = FileManager.default
            if fm.fileExists(atPath: compiled.path) { return try MLModel(contentsOf: compiled, configuration: config) }
            guard fm.fileExists(atPath: package.path) else {
                throw UsageError("edgetam-coreml: no edgetam_swift_\(name).mlpackage or .mlmodelc in \(modelDir.path) (Tools/masklab/edgetam_export_swift.py writes them)")
            }
            return try MLModel(contentsOf: try await MLModel.compileModel(at: package), configuration: config)
        }
        encoder = try await load("image_encoder")
        decoder = try await load("mask_decoder")
        memoryEncoder = try await load("memory_encoder")
        attention = try await load("memory_attention")
        let tables = modelDir.appendingPathComponent("edgetam_swift_tables.json")
        guard let data = try? Data(contentsOf: tables) else { throw UsageError("edgetam-coreml: no edgetam_swift_tables.json in \(modelDir.path)") }
        t = try JSONDecoder().decode(EdgeTAMTables.self, from: data)
        bank = EdgeTAMBank(t)
        side = t.imageSize

        var pb: CVPixelBuffer?
        CVPixelBufferCreate(nil, side, side, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary, &pb)
        guard let pb else { throw UsageError("edgetam-coreml: can't make the encoder's input buffer") }
        square = pb
        memory = try MLMultiArray(shape: [1, NSNumber(value: t.bankTokens), NSNumber(value: t.memoryDim)], dataType: .float32)
        memoryMask = try MLMultiArray(shape: [1, NSNumber(value: t.bankTokens)], dataType: .float32)
        lowRes = try MLMultiArray(shape: [1, 1, 256, 256], dataType: .float32)
        hard = try MLMultiArray(shape: [1], dataType: .float32)
        trackTokens = try EdgeTAMTracker.array(EdgeTAMPrompt.tokens([], t), shape: [1, 2, t.embedDim])
        maskInput = try EdgeTAMTracker.array([Float](repeating: 0, count: 256 * 256), shape: [1, 1, 256, 256])
        hasMask = try EdgeTAMTracker.array([0], shape: [1])
    }

    func first(_ frame: CVPixelBuffer, prompt: Prompt) throws -> Mask {
        let feats = try encode(frame)
        if let startMask { return try start(frame, feats: feats, from: startMask) }
        let points = EdgeTAMPrompt.points(prompt, side: Double(side))
        // no bank yet: "no memory" is added to every position of the features
        guard let vision = feats.featureValue(for: "vision_features")?.multiArrayValue else { throw UsageError("edgetam-coreml: the encoder gave no vision_features") }
        var v = EdgeTAMTracker.floats(vision)
        let plane = 64 * 64
        for c in 0..<t.noMemEmbed.count { for i in (c * plane)..<((c + 1) * plane) { v[i] += t.noMemEmbed[c] } }
        let embeddings = try EdgeTAMTracker.array(v, shape: [1, 256, 64, 64])
        let tokens = try EdgeTAMTracker.array(EdgeTAMPrompt.tokens(points, t), shape: [1, points.count + 1, t.embedDim])
        return try decode(frame, feats: feats, embeddings: embeddings, tokens: tokens,
                          multimask: EdgeTAMPrompt.multimask(points: points.count), prompt: true)
    }

    /// The prompt frame from a mask: the mask is the answer and the memory; the decoder, reading the mask as its
    /// dense prompt over the plain features, gives only the object pointer (candidate 0's).
    private func start(_ frame: CVPixelBuffer, feats: MLFeatureProvider, from given: Mask) throws -> Mask {
        let w = CVPixelBufferGetWidth(frame), h = CVPixelBufferGetHeight(frame)
        guard let prepared = timed("pick", { EdgeTAMMaskStart.prepare(given.resized(width: w, height: h), t) }) else {
            throw UsageError("edgetam-coreml: the start mask is empty, or the tables have no mask_downsample (export again)")
        }
        let decoded = try timed("decoder") {
            try decoder.prediction(from: MLDictionaryFeatureProvider(dictionary: [
                "image_embeddings": feats.featureValue(for: "vision_features")!, "sparse_prompt_embeddings": MLFeatureValue(multiArray: trackTokens),
                "high_res_feat_0": feats.featureValue(for: "high_res_feat_0")!, "high_res_feat_1": feats.featureValue(for: "high_res_feat_1")!,
                "mask_input": MLFeatureValue(multiArray: try EdgeTAMTracker.array(prepared.maskInput, shape: [1, 1, 256, 256])),
                "has_mask": MLFeatureValue(multiArray: try EdgeTAMTracker.array([1], shape: [1])),
            ]))
        }
        guard let ptrsArray = decoded.featureValue(for: "obj_ptrs")?.multiArrayValue else { throw UsageError("edgetam-coreml: the decoder gave no obj_ptrs") }
        let pointer = Array(EdgeTAMTracker.floats(ptrsArray)[0..<t.embedDim])
        lowRes.withUnsafeMutableBufferPointer(ofType: Float.self) { p, _ in _ = p.initialize(from: prepared.lowRes) }
        hard[0] = 1
        bank.setPrompt(memory: try remember(feats), pointer: pointer)
        return prepared.lowRes.withUnsafeBufferPointer { Mask.bilinear(logits: $0, width: 256, height: 256, outWidth: w, outHeight: h) }
    }

    /// The memory encoder on this frame's features and the mask in `lowRes` / `hard`.
    private func remember(_ feats: MLFeatureProvider) throws -> [Float] {
        let remembered = try timed("memory") {
            try memoryEncoder.prediction(from: MLDictionaryFeatureProvider(dictionary: [
                "pix_feat": feats.featureValue(for: "vision_features")!, "low_res_mask": MLFeatureValue(multiArray: lowRes),
                "hard": MLFeatureValue(multiArray: hard),
            ]))
        }
        guard let m = remembered.featureValue(for: "maskmem_features")?.multiArrayValue else { throw UsageError("edgetam-coreml: the memory encoder gave no maskmem_features") }
        return EdgeTAMTracker.floats(m)
    }

    func next(_ frame: CVPixelBuffer) throws -> Mask {
        guard !bank.isEmpty else { return Mask(width: CVPixelBufferGetWidth(frame), height: CVPixelBufferGetHeight(frame)) }
        let feats = try encode(frame)
        memory.withUnsafeMutableBufferPointer(ofType: Float.self) { m, _ in
            memoryMask.withUnsafeMutableBufferPointer(ofType: Float.self) { k, _ in bank.fill(memory: m, mask: k) }
        }
        let attended = try timed("attention") {
            try attention.prediction(from: MLDictionaryFeatureProvider(dictionary: [
                "vision_features": feats.featureValue(for: "vision_features")!, "memory": MLFeatureValue(multiArray: memory),
                "memory_mask": MLFeatureValue(multiArray: memoryMask),
            ]))
        }
        guard let embeddings = attended.featureValue(for: "pix_feat_with_mem")?.multiArrayValue else { throw UsageError("edgetam-coreml: the attention gave no pix_feat_with_mem") }
        return try decode(frame, feats: feats, embeddings: embeddings, tokens: trackTokens, multimask: true, prompt: false)
    }

    /// The frame stretched to the encoder's square (as the reference does) and encoded.
    private func encode(_ frame: CVPixelBuffer) throws -> MLFeatureProvider {
        try timed("scale") {
            CVPixelBufferLockBaseAddress(frame, .readOnly); CVPixelBufferLockBaseAddress(square, [])
            defer { CVPixelBufferUnlockBaseAddress(square, []); CVPixelBufferUnlockBaseAddress(frame, .readOnly) }
            var src = vImage_Buffer(data: CVPixelBufferGetBaseAddress(frame), height: vImagePixelCount(CVPixelBufferGetHeight(frame)),
                                    width: vImagePixelCount(CVPixelBufferGetWidth(frame)), rowBytes: CVPixelBufferGetBytesPerRow(frame))
            var dst = vImage_Buffer(data: CVPixelBufferGetBaseAddress(square), height: vImagePixelCount(side), width: vImagePixelCount(side),
                                    rowBytes: CVPixelBufferGetBytesPerRow(square))
            let e = vImageScale_ARGB8888(&src, &dst, nil, vImage_Flags(kvImageHighQualityResampling))
            if e != kvImageNoError { throw UsageError("edgetam-coreml: can't scale the frame (vImage \(e))") }
        }
        return try timed("encoder") {
            try encoder.prediction(from: MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: square)]))
        }
    }

    private func decode(_ frame: CVPixelBuffer, feats: MLFeatureProvider, embeddings: MLMultiArray, tokens: MLMultiArray,
                        multimask: Bool, prompt: Bool) throws -> Mask {
        let decoded = try timed("decoder") {
            try decoder.prediction(from: MLDictionaryFeatureProvider(dictionary: [
                "image_embeddings": MLFeatureValue(multiArray: embeddings), "sparse_prompt_embeddings": MLFeatureValue(multiArray: tokens),
                "high_res_feat_0": feats.featureValue(for: "high_res_feat_0")!, "high_res_feat_1": feats.featureValue(for: "high_res_feat_1")!,
                "mask_input": MLFeatureValue(multiArray: maskInput), "has_mask": MLFeatureValue(multiArray: hasMask),
            ]))
        }
        guard let masksArray = decoded.featureValue(for: "masks")?.multiArrayValue, let iousArray = decoded.featureValue(for: "ious")?.multiArrayValue,
              let ptrsArray = decoded.featureValue(for: "obj_ptrs")?.multiArrayValue else {
            throw UsageError("edgetam-coreml: the decoder's outputs are not masks, ious, obj_ptrs (have \(decoded.featureNames.sorted().joined(separator: ", ")))")
        }
        let w = CVPixelBufferGetWidth(frame), h = CVPixelBufferGetHeight(frame)
        let (mask, pointer): (Mask, [Float]) = timed("pick") {
            let masks = EdgeTAMTracker.floats(masksArray), ious = EdgeTAMTracker.floats(iousArray), ptrs = EdgeTAMTracker.floats(ptrsArray)
            let plane = 256 * 256
            let stability0 = masks.withUnsafeBufferPointer { EdgeTAMChoice.stability(UnsafeBufferPointer(rebasing: $0[0..<plane]), delta: t.stabilityDelta) }
            let pick = EdgeTAMChoice.pick(ious: ious, multimask: multimask, stability0: stability0, thresh: t.stabilityThresh)
            let chosen = Array(masks[(pick.mask * plane)..<((pick.mask + 1) * plane)])
            let mask = chosen.withUnsafeBufferPointer { Mask.bilinear(logits: $0, width: 256, height: 256, outWidth: w, outHeight: h) }
            lowRes.withUnsafeMutableBufferPointer(ofType: Float.self) { p, _ in _ = p.initialize(from: chosen) }
            hard[0] = prompt ? 1 : 0
            let d = t.embedDim
            return (mask, Array(ptrs[(pick.pointer * d)..<((pick.pointer + 1) * d)]))
        }
        let m = try remember(feats)
        if prompt { bank.setPrompt(memory: m, pointer: pointer) } else { bank.push(memory: m, pointer: pointer) }
        return mask
    }

    private func timed<T>(_ name: String, _ work: () throws -> T) rethrows -> T {
        let t0 = DispatchTime.now().uptimeNanoseconds
        defer { parts[name, default: []].append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6) }
        return try work()
    }

    /// An array's values in its own order (row major), whatever float type and strides Core ML gave it.
    static func floats(_ a: MLMultiArray) -> [Float] {
        let shape = a.shape.map(\.intValue), strides = a.strides.map(\.intValue)
        let last = shape.count - 1, run = shape[last], step = strides[last]
        var out = [Float](repeating: 0, count: a.count)
        // every run along the last axis, read through the array's own strides
        func rows<T>(_ p: UnsafeBufferPointer<T>, _ value: (T) -> Float) {
            var index = [Int](repeating: 0, count: last)
            var o = 0
            out.withUnsafeMutableBufferPointer { dst in
                while true {
                    var base = 0
                    for d in 0..<last { base += index[d] * strides[d] }
                    for i in 0..<run { dst[o + i] = value(p[base + i * step]) }
                    o += run
                    var d = last - 1
                    while d >= 0 { index[d] += 1; if index[d] < shape[d] { break }; index[d] = 0; d -= 1 }
                    if d < 0 { break }
                }
            }
        }
        switch a.dataType {
        case .float32: a.withUnsafeBufferPointer(ofType: Float.self) { rows($0) { $0 } }
        case .float16:
            if #available(macOS 15, *) { a.withUnsafeBufferPointer(ofType: Float16.self) { rows($0) { Float($0) } } }
            else { for i in 0..<a.count { out[i] = a[i].floatValue } }
        case .double: a.withUnsafeBufferPointer(ofType: Double.self) { rows($0) { Float($0) } }
        default: for i in 0..<a.count { out[i] = a[i].floatValue }
        }
        return out
    }

    static func array(_ v: [Float], shape: [Int]) throws -> MLMultiArray {
        let a = try MLMultiArray(shape: shape.map { NSNumber(value: $0) }, dataType: .float32)
        precondition(a.count == v.count, "array size")
        a.withUnsafeMutableBufferPointer(ofType: Float.self) { p, _ in _ = p.initialize(from: v) }
        return a
    }
}
#endif
