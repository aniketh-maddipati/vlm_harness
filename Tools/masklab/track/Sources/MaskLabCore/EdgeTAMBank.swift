import Foundation

// EdgeTAM's bookkeeping, the part of the model that is not a network: how a click or a box becomes prompt
// tokens, which remembered frames and object pointers a frame attends to and where each sits in the bank, which
// of the decoder's candidate masks is kept, and how its low-resolution logits become the frame's mask. The four
// networks around it are Core ML packages (Tools/masklab/edgetam_export_swift.py); this file is Foundation only
// and follows EdgeTAM's reference (facebookresearch/EdgeTAM, Apache-2.0: sam2_base.py, prompt_encoder.py,
// mask_decoder.py), read for what it computes, with none of its code.

/// The small tables the export writes beside the packages (`edgetam_swift_tables.json`).
public struct EdgeTAMTables: Decodable, Sendable {
    public var imageSize: Int
    public var slots: Int, tokens: Int, pointers: Int, pointerTokens: Int, memoryDim: Int
    /// The value of the attention's mask for an empty place in the bank.
    public var empty: Float
    /// 2 × 128: the prompt encoder's random Fourier matrix.
    public var gaussian: [[Float]]
    /// The embedding added for a point's label: 0 off the object, 1 on it, 2 / 3 a box's corners.
    public var pointEmbeddings: [[Float]]
    public var notAPoint: [Float]
    /// Added to the prompt frame's features in place of attention to a memory that does not exist yet.
    public var noMemEmbed: [Float]
    public var stabilityDelta: Float, stabilityThresh: Float
    /// A start mask (0 / 1 at `imageSize`) to the mask prompt's 256 × 256: one 4 × 4 convolution, stride 4.
    public var maskDownsampleWeight: [Float]?
    public var maskDownsampleBias: Float?

    enum CodingKeys: String, CodingKey {
        case imageSize = "image_size", slots, tokens, pointers, pointerTokens = "pointer_tokens", memoryDim = "memory_dim"
        case empty, gaussian, pointEmbeddings = "point_embeddings", notAPoint = "not_a_point", noMemEmbed = "no_mem_embed"
        case stabilityDelta = "stability_delta", stabilityThresh = "stability_thresh"
        case maskDownsampleWeight = "mask_downsample_weight", maskDownsampleBias = "mask_downsample_bias"
    }

    public var bankTokens: Int { slots * tokens + pointers * pointerTokens }
    public var embedDim: Int { notAPoint.count }
}

public enum EdgeTAMPrompt {
    /// The prompt's points in the encoder's 1024 × 1024 space with SAM's labels, without the padding point.
    public static func points(_ prompt: Prompt, side: Double) -> [(x: Double, y: Double, label: Int)] {
        switch prompt {
        case .point(let p): return [(p.x * side, p.y * side, 1)]
        case .box(let b): return [(b.x * side, b.y * side, 2), (b.maxX * side, b.maxY * side, 3)]
        }
    }

    /// The sparse prompt tokens, row major, one row of `embedDim` per point plus the padding point SAM always adds
    /// (label −1). No points at all (a tracked frame) is two "not a point" tokens.
    public static func tokens(_ points: [(x: Double, y: Double, label: Int)], _ t: EdgeTAMTables) -> [Float] {
        let pts = points.isEmpty ? [(x: 0.0, y: 0.0, label: -1)] : points
        let d = t.embedDim, half = d / 2
        var out = [Float](repeating: 0, count: (pts.count + 1) * d)
        for (i, p) in pts.enumerated() where p.label >= 0 {
            // the pixel's centre, as −1 … 1, through the Fourier matrix: [sin, cos]
            let cx = Float(2 * (p.x + 0.5) / Double(t.imageSize) - 1), cy = Float(2 * (p.y + 0.5) / Double(t.imageSize) - 1)
            let e = t.pointEmbeddings[p.label]
            for j in 0..<half {
                let a = 2 * Float.pi * (cx * t.gaussian[0][j] + cy * t.gaussian[1][j])
                out[i * d + j] = sin(a) + e[j]
                out[i * d + half + j] = cos(a) + e[half + j]
            }
        }
        for i in 0...pts.count where i == pts.count || pts[i].label < 0 {
            for j in 0..<d { out[i * d + j] = t.notAPoint[j] }
        }
        return out
    }

    /// Whether the decoder's three-candidate answer is used: a tracked frame (no points) or one click.
    /// Two points or more (a box is two) take the single-mask answer.
    public static func multimask(points: Int) -> Bool { points <= 1 }
}

/// A start from a mask instead of a box or a click (Vision's pick handed to EdgeTAM): the mask itself is the prompt
/// frame's answer and goes into memory, and the decoder is asked only for the object pointer, reading the mask as
/// its dense prompt.
public enum EdgeTAMMaskStart {
    /// Bilinear resampling with the filter widened when reducing (the reference's `antialias`): each output pixel is
    /// a triangle-weighted mean of the input around its centre, the triangle `max(1, in / out)` pixels to each side.
    /// Enlarging, this is plain bilinear with the edge repeated. Row major, one channel.
    public static func resample(_ v: [Float], width: Int, height: Int, outWidth: Int, outHeight: Int) -> [Float] {
        precondition(v.count == width * height, "resample size")
        func taps(_ n: Int, _ out: Int) -> [(first: Int, weights: [Float])] {
            let scale = Double(n) / Double(out), support = max(scale, 1), inv = scale >= 1 ? 1 / scale : 1
            return (0..<out).map { i in
                let centre = scale * (Double(i) + 0.5)
                let first = max(0, Int(centre - support + 0.5)), end = min(n, Int(centre + support + 0.5))
                var w = (first..<end).map { j in Float(max(0, 1 - abs((Double(j) - centre + 0.5) * inv))) }
                let sum = w.reduce(0, +)
                if sum > 0 { for k in w.indices { w[k] /= sum } }
                return (first, w)
            }
        }
        let xs = taps(width, outWidth), ys = taps(height, outHeight)
        var rows = [Float](repeating: 0, count: height * outWidth)
        v.withUnsafeBufferPointer { src in
            for y in 0..<height {
                for x in 0..<outWidth {
                    var a: Float = 0
                    let base = y * width + xs[x].first
                    for (k, w) in xs[x].weights.enumerated() { a += src[base + k] * w }
                    rows[y * outWidth + x] = a
                }
            }
        }
        var out = [Float](repeating: 0, count: outHeight * outWidth)
        rows.withUnsafeBufferPointer { src in
            for y in 0..<outHeight {
                for (k, w) in ys[y].weights.enumerated() {
                    let r = (ys[y].first + k) * outWidth
                    for x in 0..<outWidth { out[y * outWidth + x] += src[r + x] * w }
                }
            }
        }
        return out
    }

    /// From the start mask at the frame's size: `lowRes`, the 256 × 256 logits (±10, softened at the edge) that are
    /// the prompt frame's answer and its memory, and `maskInput`, the 256 × 256 mask prompt for the decoder.
    /// nil when the tables carry no mask convolution or the mask has nothing in it.
    public static func prepare(_ mask: Mask, _ t: EdgeTAMTables) -> (lowRes: [Float], maskInput: [Float])? {
        guard let weight = t.maskDownsampleWeight, weight.count == 16, let bias = t.maskDownsampleBias, !mask.isEmpty else { return nil }
        let side = t.imageSize, low = side / 4
        // to the model's square, in or out again at one half
        var square = resample(mask.pixels.map { $0 >= 128 ? 1 : 0 }, width: mask.width, height: mask.height, outWidth: side, outHeight: side)
        for i in square.indices { square[i] = square[i] >= 0.5 ? 1 : 0 }
        var input = [Float](repeating: bias, count: low * low)
        for y in 0..<low {
            for x in 0..<low {
                var a: Float = 0
                for j in 0..<4 { for i in 0..<4 { a += square[(y * 4 + j) * side + x * 4 + i] * weight[j * 4 + i] } }
                input[y * low + x] += a
            }
        }
        let logits = resample(square.map { $0 * 20 - 10 }, width: side, height: side, outWidth: low, outHeight: low)
        return (logits, input)
    }
}

public enum EdgeTAMChoice {
    /// The share of the mask that survives moving the threshold by `delta` either way; 1 for a mask with nothing in it.
    public static func stability(_ logits: UnsafeBufferPointer<Float>, delta: Float) -> Float {
        var inner = 0, outer = 0
        for v in logits {
            if v > delta { inner += 1 }
            if v > -delta { outer += 1 }
        }
        return outer > 0 ? Float(inner) / Float(outer) : 1
    }

    /// Which of the four candidates is the mask and which gives the object pointer. With `multimask` the best of
    /// candidates 1 … 3 by predicted IoU gives both. Without it candidate 0 does, unless it is unstable: then the
    /// best of 1 … 3 is the mask and candidate 0 still gives the pointer.
    public static func pick(ious: [Float], multimask: Bool, stability0: Float, thresh: Float) -> (mask: Int, pointer: Int) {
        let best = (1..<ious.count).max { ious[$0] < ious[$1] } ?? 0
        if multimask { return (best, best) }
        return (stability0 >= thresh ? 0 : best, 0)
    }
}

/// What the tracker remembers of a clip: the prompt frame's memory and pointer, the six frames before this one and
/// the fifteen pointers before this one. `fill` lays them out in the attention package's fixed bank.
public struct EdgeTAMBank: Sendable {
    public let t: EdgeTAMTables
    public private(set) var prompt: (memory: [Float], pointer: [Float])?
    /// Newest last.
    public private(set) var frames: [[Float]] = []
    public private(set) var pointerList: [[Float]] = []

    public init(_ t: EdgeTAMTables) { self.t = t }

    public var isEmpty: Bool { prompt == nil }

    public mutating func setPrompt(memory: [Float], pointer: [Float]) {
        precondition(memory.count == t.tokens * t.memoryDim && pointer.count == t.pointerTokens * t.memoryDim, "bank sizes")
        prompt = (memory, pointer)
        frames = []; pointerList = []
    }

    public mutating func push(memory: [Float], pointer: [Float]) {
        precondition(memory.count == t.tokens * t.memoryDim && pointer.count == t.pointerTokens * t.memoryDim, "bank sizes")
        frames.append(memory)
        if frames.count > t.slots - 1 { frames.removeFirst() }
        pointerList.append(pointer)
        if pointerList.count > t.pointers - 1 { pointerList.removeFirst() }
    }

    /// The slot of the frame `back` frames before this one (1 = the one just before): slot `slots − back`.
    /// Slot 0 is the prompt frame. Each slot has its own temporal position code inside the package.
    public func slot(back: Int) -> Int { t.slots - back }

    /// Writes the bank (`bankTokens × memoryDim`) and its mask (`bankTokens`: 0 there, `empty` not).
    public func fill(memory: UnsafeMutableBufferPointer<Float>, mask: UnsafeMutableBufferPointer<Float>) {
        precondition(memory.count == t.bankTokens * t.memoryDim && mask.count == t.bankTokens, "bank buffers")
        for i in 0..<mask.count { mask[i] = t.empty }
        // An empty place is masked out of the attention, but only a finite number times nothing is nothing: memory
        // left as it was allocated can hold anything (measured 2026-12-07: a start frame now and then read back as
        // empty), so empty places are zeros.
        memory.update(repeating: 0)
        func put(_ v: [Float], token: Int) {
            let n = v.count / t.memoryDim
            v.withUnsafeBufferPointer { src in
                UnsafeMutableRawPointer(memory.baseAddress! + token * t.memoryDim)
                    .copyMemory(from: src.baseAddress!, byteCount: v.count * MemoryLayout<Float>.stride)
            }
            for i in token..<(token + n) { mask[i] = 0 }
        }
        guard let prompt else { return }
        put(prompt.memory, token: 0)
        for (i, f) in frames.reversed().enumerated() { put(f, token: slot(back: i + 1) * t.tokens) }
        // pointers carry no position: the prompt frame's first, then the frames before this one, nearest first
        let base = t.slots * t.tokens
        put(prompt.pointer, token: base)
        for (i, p) in pointerList.reversed().enumerated() { put(p, token: base + (i + 1) * t.pointerTokens) }
    }
}

public extension Mask {
    /// Low-resolution logits brought to `outWidth × outHeight` the way the reference does (bilinear, pixel centres
    /// aligned, the edge repeated) and cut at 0.
    static func bilinear(logits: UnsafeBufferPointer<Float>, width: Int, height: Int, outWidth: Int, outHeight: Int) -> Mask {
        precondition(logits.count == width * height, "logits size")
        var m = Mask(width: outWidth, height: outHeight)
        func taps(_ n: Int, _ out: Int) -> [(Int, Int, Float)] {
            (0..<out).map { i in
                let s = max(0, (Float(i) + 0.5) * Float(n) / Float(out) - 0.5)
                let a = min(n - 1, Int(s))
                return (a, min(n - 1, a + 1), s - Float(a))
            }
        }
        let xs = taps(width, outWidth), ys = taps(height, outHeight)
        m.pixels.withUnsafeMutableBufferPointer { px in
            for y in 0..<outHeight {
                let (y0, y1, wy) = ys[y]
                let r0 = y0 * width, r1 = y1 * width
                for x in 0..<outWidth {
                    let (x0, x1, wx) = xs[x]
                    let top = logits[r0 + x0] + (logits[r0 + x1] - logits[r0 + x0]) * wx
                    let bottom = logits[r1 + x0] + (logits[r1 + x1] - logits[r1 + x0]) * wx
                    if top + (bottom - top) * wy > 0 { px[y * outWidth + x] = 255 }
                }
            }
        }
        return m
    }
}
