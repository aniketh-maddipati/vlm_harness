import CoreGraphics
import CoreML
import CoreVideo
import Foundation
import Metal

/// EdgeTAM as the engine behind Skim's track (`SkimTracker`, docs/masking/OUTLINING.md): the thing chosen on one frame
/// is followed through the clip by the model's own memory of it, not by a box tracker and a new outline each frame.
/// EdgeTAM (facebookresearch/EdgeTAM, Apache-2.0, TRUST.md "Bundled models") as four Core ML models that
/// `Scripts/embed_ask_models.sh` compiles into the app from a folder outside the repo, and one small table file:
/// image encoder, mask decoder, memory encoder, memory attention. What is not a network is `SkimEdgeTAMBank.swift`.
///
/// A followed frame: the encoder's features attend to the bank (the start frame, the six frames before, sixteen object
/// pointers), the decoder reads the result with no prompt and gives three candidates, the one with the best predicted
/// IoU is the mask, and the memory encoder turns features and mask into the tokens the next frames attend to. The
/// start frame has no bank: the pick's own outline is its answer and its memory (`start(_:mask:)`), or, when nothing
/// was outlined there, the decoder reads the box (`start(_:box:)`).
///
/// Loaded for a follow and let go when no follow is running or waiting (`Hall`), never at launch; one follow at a time;
/// run on the GPU with the CPU for what the GPU can't take. Never on the CPU alone (the same masks at about 3 frames a
/// second, measured 2026-12-07): a Mac with no GPU for Core ML, or a build without the models, keeps the follow it had
/// (`SkimTracker`). Nothing leaves the process.
nonisolated enum SkimEdgeTAM {
    static let models = ["edgetam_swift_image_encoder", "edgetam_swift_mask_decoder", "edgetam_swift_memory_encoder", "edgetam_swift_memory_attention"]
    static let tables = "edgetam_swift_tables"

    /// The mask lab's folder of models, in place of the bundle's (`masklab-skim --model`); never set in the app.
    nonisolated(unsafe) static var folder: URL?
    /// Off: the track runs as it did before EdgeTAM (the mask lab's `--engine vision`, and the tests of that path).
    nonisolated(unsafe) static var enabled = true
    /// The mask lab's comparison: start from the found shape's box, not its outline (`masklab-skim --start-from box`).
    nonisolated(unsafe) static var boxStart = false

    /// Where the four models and the tables are, when all five are there: the lab's folder, or the app's resources.
    static func home(_ bundle: Bundle = .main) -> URL? {
        guard let dir = folder ?? bundle.resourceURL else { return nil }
        let fm = FileManager.default
        guard models.allSatisfy({ fm.fileExists(atPath: dir.appendingPathComponent($0 + ".mlmodelc").path) }),
              fm.fileExists(atPath: dir.appendingPathComponent(tables + ".json").path) else { return nil }
        return dir
    }

    /// Whether Core ML has a GPU on this Mac (a virtual machine may have none).
    static var hasGPU: Bool {
        guard MTLCreateSystemDefaultDevice() != nil else { return false }
        return MLComputeDevice.allComputeDevices.contains { if case .gpu = $0 { true } else { false } }
    }

    /// Whether a follow can run on EdgeTAM here: on, the models in place, a GPU for them.
    static var ready: Bool { enabled && home() != nil && hasGPU }

    struct Failed: Error { var why: String }

    /// The four models, loaded.
    final class Models: @unchecked Sendable {   // MLModel predictions are thread-safe; one follow uses them at a time anyway
        let encoder: MLModel, decoder: MLModel, memoryEncoder: MLModel, attention: MLModel
        let t: SkimEdgeTAMTables

        init(_ dir: URL) throws {
            let config = MLModelConfiguration()
            config.computeUnits = .cpuAndGPU
            func load(_ name: String) throws -> MLModel { try MLModel(contentsOf: dir.appendingPathComponent(name + ".mlmodelc"), configuration: config) }
            let t = try JSONDecoder().decode(SkimEdgeTAMTables.self, from: Data(contentsOf: dir.appendingPathComponent(SkimEdgeTAM.tables + ".json")))
            guard t.usable else { throw Failed(why: "the tables are not this build's") }
            self.t = t
            encoder = try load(SkimEdgeTAM.models[0]); decoder = try load(SkimEdgeTAM.models[1])
            memoryEncoder = try load(SkimEdgeTAM.models[2]); attention = try load(SkimEdgeTAM.models[3])
        }
    }

    /// One follow at a time, and the models held only while one runs or waits.
    actor Hall {
        static let shared = Hall()
        private var held: Models?
        private var busy = false
        private var waiting: [CheckedContinuation<Void, Never>] = []
        /// How many times the models were loaded and let go (the tests and the mask lab read these).
        private(set) var loads = 0, drops = 0

        /// Waits for the turn and gives the models, loaded if they were not. nil: there are none to run here (no turn
        /// is held then, and the caller follows as it did before).
        func enter() async -> Models? {
            guard SkimEdgeTAM.ready, let dir = SkimEdgeTAM.home() else { return nil }
            if busy { await withCheckedContinuation { waiting.append($0) } }
            busy = true
            if held == nil {
                held = try? Models(dir)
                if held != nil { loads += 1 }
            }
            guard let held else { leave(); return nil }
            return held
        }

        /// The turn given up: to the next follow waiting, or, with none, the models let go.
        func leave() {
            if waiting.isEmpty {
                busy = false
                if held != nil { drops += 1 }
                held = nil
            } else { waiting.removeFirst().resume() }
        }

        var holding: Bool { held != nil }
    }

    /// One frame's answer: the mask at the frame's size (nil: the thing is not in this frame), the decoder's own
    /// estimate of how well the mask fits (0 … 1) and how sure it is the thing is there at all (0 … 1).
    struct Answer {
        var mask: LookMasks.Plane?
        var fit: Double
        var there: Double
    }

    /// One thing followed through one clip, one direction at a time. Not thread-safe: one caller.
    final class Session {
        private let m: Models
        private var t: SkimEdgeTAMTables { m.t }
        private var bank: SkimEdgeTAMBank
        private let side: Int, low: Int
        private let square: CVPixelBuffer
        private let memory: MLMultiArray, memoryMask: MLMultiArray, lowRes: MLMultiArray, hard: MLMultiArray
        private let trackTokens: MLMultiArray, noMask: MLMultiArray, hasNoMask: MLMultiArray
        /// Mean ms a followed frame took in each part (the mask lab reads it).
        private(set) var partsMs: [String: Double] = [:]
        private var partsN: [String: Int] = [:]

        init(_ models: Models) throws {
            m = models
            let t = models.t
            bank = SkimEdgeTAMBank(t)
            side = t.imageSize; low = t.lowSide
            var pb: CVPixelBuffer?
            CVPixelBufferCreate(nil, side, side, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary, &pb)
            guard let pb else { throw Failed(why: "no buffer for the frame") }
            square = pb
            memory = try MLMultiArray(shape: [1, NSNumber(value: t.bankTokens), NSNumber(value: t.memoryDim)], dataType: .float32)
            memoryMask = try MLMultiArray(shape: [1, NSNumber(value: t.bankTokens)], dataType: .float32)
            lowRes = try MLMultiArray(shape: [1, 1, NSNumber(value: low), NSNumber(value: low)], dataType: .float32)
            hard = try MLMultiArray(shape: [1], dataType: .float32)
            trackTokens = try Session.array(SkimEdgeTAMMaths.trackTokens(t), shape: [1, 2, t.embedDim])
            noMask = try Session.array([Float](repeating: 0, count: low * low), shape: [1, 1, low, low])
            hasNoMask = try Session.array([0], shape: [1])
        }

        var started: Bool { !bank.isEmpty }

        /// The start frame from the pick's own mask (at the frame's size): the mask is the answer and the memory; the
        /// decoder, reading it as its dense prompt over the plain features, gives only the object pointer (candidate
        /// 0's). False when the mask has nothing in it.
        func start(_ image: CGImage, mask: LookMasks.Plane) throws -> Bool {
            guard let prepared = SkimEdgeTAMMaths.start(mask, t) else { return false }
            let feats = try encode(image)
            let decoded = try timed("decoder") {
                try m.decoder.prediction(from: MLDictionaryFeatureProvider(dictionary: [
                    "image_embeddings": try value(feats, "vision_features"), "sparse_prompt_embeddings": MLFeatureValue(multiArray: trackTokens),
                    "high_res_feat_0": try value(feats, "high_res_feat_0"), "high_res_feat_1": try value(feats, "high_res_feat_1"),
                    "mask_input": MLFeatureValue(multiArray: try Session.array(prepared.maskInput, shape: [1, 1, low, low])),
                    "has_mask": MLFeatureValue(multiArray: try Session.array([1], shape: [1])),
                ]))
            }
            let ptrs = Session.floats(try array(decoded, "obj_ptrs"))
            guard ptrs.count >= t.embedDim else { throw Failed(why: "the decoder gave no pointer") }
            lowRes.withUnsafeMutableBufferPointer(ofType: Float.self) { p, _ in _ = p.initialize(from: prepared.lowRes) }
            hard[0] = 1
            guard bank.setPrompt(memory: try remember(feats), pointer: Array(ptrs[0..<t.embedDim])) else { throw Failed(why: "the memory is not the tables' size") }
            return true
        }

        /// The start frame from a box (fractions from the top left), when nothing was outlined there: the decoder's own
        /// mask for the box is the answer and the memory.
        func start(_ image: CGImage, box: LookMasks.Box) throws -> Answer {
            let feats = try encode(image)
            // no bank yet: "no memory" is added to every position of the features
            var v = Session.floats(try array(feats, "vision_features"))
            let plane = v.count / max(1, t.noMemEmbed.count)
            guard plane * t.noMemEmbed.count == v.count else { throw Failed(why: "the encoder's features are not the tables' size") }
            for c in 0..<t.noMemEmbed.count { for i in (c * plane)..<((c + 1) * plane) { v[i] += t.noMemEmbed[c] } }
            let grid = Int(Double(plane).squareRoot().rounded())
            let embeddings = try Session.array(v, shape: [1, t.noMemEmbed.count, grid, grid])
            let tokens = try Session.array(SkimEdgeTAMMaths.tokens(box: box, t), shape: [1, 3, t.embedDim])
            return try decode(image, feats: feats, embeddings: embeddings, tokens: tokens, multimask: false, prompt: true, keep: true)
        }

        /// The next frame in the direction being followed.
        func next(_ image: CGImage) throws -> Answer { try follow(image, keep: true) }

        /// The start frame read back through its own memory, nothing remembered: a model that runs right finds the
        /// thing it was just shown. False is a compute path gone wrong, not a thing lost (it caught the bank's empty
        /// places holding unzeroed memory, 2026-12-07), and the trail follows.
        func finds(_ image: CGImage) throws -> Bool { try follow(image, keep: false).mask != nil }

        /// Back to the start frame alone, to follow the other way.
        func rewind() { bank = bank.rewound }

        private func follow(_ image: CGImage, keep: Bool) throws -> Answer {
            guard started else { throw Failed(why: "not started") }
            let feats = try encode(image)
            memory.withUnsafeMutableBufferPointer(ofType: Float.self) { mem, _ in
                memoryMask.withUnsafeMutableBufferPointer(ofType: Float.self) { k, _ in bank.fill(memory: mem, mask: k) }
            }
            let attended = try timed("attention") {
                try m.attention.prediction(from: MLDictionaryFeatureProvider(dictionary: [
                    "vision_features": try value(feats, "vision_features"), "memory": MLFeatureValue(multiArray: memory),
                    "memory_mask": MLFeatureValue(multiArray: memoryMask),
                ]))
            }
            return try decode(image, feats: feats, embeddings: try array(attended, "pix_feat_with_mem"), tokens: trackTokens,
                              multimask: true, prompt: false, keep: keep)
        }

        /// The frame stretched to the encoder's square (as the reference does) and encoded.
        private func encode(_ image: CGImage) throws -> MLFeatureProvider {
            try timed("scale") {
                CVPixelBufferLockBaseAddress(square, [])
                defer { CVPixelBufferUnlockBaseAddress(square, []) }
                // In the frame's own colour space where a bitmap can be made in it, so its numbers go in as decoded.
                let info = CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
                func context(_ space: CGColorSpace) -> CGContext? {
                    CGContext(data: CVPixelBufferGetBaseAddress(square), width: side, height: side, bitsPerComponent: 8,
                              bytesPerRow: CVPixelBufferGetBytesPerRow(square), space: space, bitmapInfo: info)
                }
                guard let ctx = image.colorSpace.flatMap(context) ?? context(CGColorSpaceCreateDeviceRGB()) else { throw Failed(why: "the frame couldn’t be drawn") }
                ctx.interpolationQuality = .high
                ctx.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
            }
            return try timed("encoder") {
                try m.encoder.prediction(from: MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: square)]))
            }
        }

        private func decode(_ image: CGImage, feats: MLFeatureProvider, embeddings: MLMultiArray, tokens: MLMultiArray,
                            multimask: Bool, prompt: Bool, keep: Bool) throws -> Answer {
            let decoded = try timed("decoder") {
                try m.decoder.prediction(from: MLDictionaryFeatureProvider(dictionary: [
                    "image_embeddings": MLFeatureValue(multiArray: embeddings), "sparse_prompt_embeddings": MLFeatureValue(multiArray: tokens),
                    "high_res_feat_0": try value(feats, "high_res_feat_0"), "high_res_feat_1": try value(feats, "high_res_feat_1"),
                    "mask_input": MLFeatureValue(multiArray: noMask), "has_mask": MLFeatureValue(multiArray: hasNoMask),
                ]))
            }
            let masks = Session.floats(try array(decoded, "masks")), ious = Session.floats(try array(decoded, "ious"))
            let ptrs = Session.floats(try array(decoded, "obj_ptrs")), score = Session.floats(try array(decoded, "object_score_logits"))
            let plane = low * low, d = t.embedDim
            guard ious.count >= 2, masks.count == ious.count * plane, ptrs.count == ious.count * d else { throw Failed(why: "the decoder’s answer is not the tables’ size") }
            let (answer, pointer): (Answer, [Float]) = timed("pick") {
                let stability0 = masks.withUnsafeBufferPointer { SkimEdgeTAMMaths.stability(UnsafeBufferPointer(rebasing: $0[0..<plane]), delta: t.stabilityDelta) }
                let pick = SkimEdgeTAMMaths.pick(ious: ious, multimask: multimask, stability0: stability0, thresh: t.stabilityThresh)
                let chosen = Array(masks[(pick.mask * plane)..<((pick.mask + 1) * plane)])
                let mask = chosen.withUnsafeBufferPointer {
                    SkimEdgeTAMMaths.plane(logits: $0, width: low, height: low, outWidth: image.width, outHeight: image.height)
                }
                if keep {
                    lowRes.withUnsafeMutableBufferPointer(ofType: Float.self) { p, _ in _ = p.initialize(from: chosen) }
                    hard[0] = prompt ? 1 : 0
                }
                let there = 1 / (1 + exp(-Double(score.first ?? 0)))
                return (Answer(mask: mask, fit: Double(min(1, max(0, ious[pick.mask]))), there: there), Array(ptrs[(pick.pointer * d)..<((pick.pointer + 1) * d)]))
            }
            if keep {
                let mem = try remember(feats)
                guard prompt ? bank.setPrompt(memory: mem, pointer: pointer) : bank.push(memory: mem, pointer: pointer) else { throw Failed(why: "the memory is not the tables' size") }
            }
            return answer
        }

        /// The memory encoder on this frame's features and the mask in `lowRes` / `hard`.
        private func remember(_ feats: MLFeatureProvider) throws -> [Float] {
            let remembered = try timed("memory") {
                try m.memoryEncoder.prediction(from: MLDictionaryFeatureProvider(dictionary: [
                    "pix_feat": try value(feats, "vision_features"), "low_res_mask": MLFeatureValue(multiArray: lowRes),
                    "hard": MLFeatureValue(multiArray: hard),
                ]))
            }
            return Session.floats(try array(remembered, "maskmem_features"))
        }

        private func value(_ f: MLFeatureProvider, _ name: String) throws -> MLFeatureValue {
            guard let v = f.featureValue(for: name) else { throw Failed(why: "a model gave no \(name)") }
            return v
        }

        private func array(_ f: MLFeatureProvider, _ name: String) throws -> MLMultiArray {
            guard let a = f.featureValue(for: name)?.multiArrayValue else { throw Failed(why: "a model gave no \(name)") }
            return a
        }

        private func timed<T>(_ name: String, _ work: () throws -> T) rethrows -> T {
            let t0 = DispatchTime.now().uptimeNanoseconds
            defer {
                let ms = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6
                // a part's first call also loads its program, so it is left out of the mean
                let n = partsN[name, default: -1]
                if n >= 0 { partsMs[name] = (partsMs[name, default: 0] * Double(n) + ms) / Double(n + 1) }
                partsN[name] = n + 1
            }
            return try work()
        }

        /// An array's values in its own order (row major), whatever strides and float size Core ML gave it (the GPU
        /// hands back 16-bit floats for outputs the model declares as 32-bit).
        static func floats(_ a: MLMultiArray) -> [Float] {
            let shape = a.shape.map(\.intValue), strides = a.strides.map(\.intValue)
            var out = [Float](repeating: 0, count: a.count)
            let width = a.dataType == .float32 ? 4 : a.dataType == .float16 ? 2 : 0
            guard width > 0, !shape.isEmpty, a.count > 0 else {
                for i in 0..<a.count { out[i] = a[i].floatValue }
                return out
            }
            let last = shape.count - 1, run = shape[last], step = strides[last]
            a.withUnsafeBytes { raw in
                // every run along the last axis, read through the array's own strides
                var index = [Int](repeating: 0, count: last)
                var o = 0
                out.withUnsafeMutableBufferPointer { dst in
                    while true {
                        var base = 0
                        for d in 0..<last { base += index[d] * strides[d] }
                        if width == 4 {
                            for i in 0..<run { dst[o + i] = raw.loadUnaligned(fromByteOffset: (base + i * step) * 4, as: Float.self) }
                        } else {
                            for i in 0..<run { dst[o + i] = SkimEdgeTAMMaths.half(raw.loadUnaligned(fromByteOffset: (base + i * step) * 2, as: UInt16.self)) }
                        }
                        o += run
                        var d = last - 1
                        while d >= 0 { index[d] += 1; if index[d] < shape[d] { break }; index[d] = 0; d -= 1 }
                        if d < 0 { break }
                    }
                }
            }
            return out
        }

        static func array(_ v: [Float], shape: [Int]) throws -> MLMultiArray {
            let a = try MLMultiArray(shape: shape.map { NSNumber(value: $0) }, dataType: .float32)
            guard a.count == v.count else { throw Failed(why: "an array is not its shape") }
            a.withUnsafeMutableBufferPointer(ofType: Float.self) { p, _ in _ = p.initialize(from: v) }
            return a
        }
    }
}
