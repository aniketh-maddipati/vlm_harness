import Foundation

// EdgeTAM's bookkeeping for Skim's follow (`SkimEdgeTAM`, docs/masking/OUTLINING.md): the part of the model that is not
// a network. How a box becomes prompt tokens, how the pick's outline becomes the start frame's answer and the decoder's
// mask prompt, which remembered frames and object pointers a frame attends to and where each sits in the bank, which of
// the decoder's candidate masks is kept, and how its low-resolution logits become the frame's mask. The four networks
// around it are Core ML models (Tools/masklab/edgetam_export_swift.py). Foundation only; it follows EdgeTAM's reference
// (facebookresearch/EdgeTAM, Apache-2.0: sam2_base.py, prompt_encoder.py, mask_decoder.py), read for what it computes,
// with none of its code. The mask lab's copy is Tools/masklab/track/Sources/MaskLabCore/EdgeTAMBank.swift.

/// The small tables the export writes beside the models (`edgetam_swift_tables.json`).
nonisolated struct SkimEdgeTAMTables: Decodable, Sendable {
    var imageSize: Int
    var slots: Int, tokens: Int, pointers: Int, pointerTokens: Int, memoryDim: Int
    /// The value of the attention's mask for an empty place in the bank.
    var empty: Float
    /// 2 × 128: the prompt encoder's random Fourier matrix.
    var gaussian: [[Float]]
    /// The embedding added for a point's label: 0 off the object, 1 on it, 2 / 3 a box's corners.
    var pointEmbeddings: [[Float]]
    var notAPoint: [Float]
    /// Added to the prompt frame's features in place of attention to a memory that does not exist yet.
    var noMemEmbed: [Float]
    var stabilityDelta: Float, stabilityThresh: Float
    /// A start mask (0 / 1 at `imageSize`) to the mask prompt's quarter size: one 4 × 4 convolution, stride 4.
    var maskDownsampleWeight: [Float]
    var maskDownsampleBias: Float

    enum CodingKeys: String, CodingKey {
        case imageSize = "image_size", slots, tokens, pointers, pointerTokens = "pointer_tokens", memoryDim = "memory_dim"
        case empty, gaussian, pointEmbeddings = "point_embeddings", notAPoint = "not_a_point", noMemEmbed = "no_mem_embed"
        case stabilityDelta = "stability_delta", stabilityThresh = "stability_thresh"
        case maskDownsampleWeight = "mask_downsample_weight", maskDownsampleBias = "mask_downsample_bias"
    }

    var bankTokens: Int { slots * tokens + pointers * pointerTokens }
    var embedDim: Int { notAPoint.count }
    /// The side of the decoder's masks and of the mask prompt.
    var lowSide: Int { imageSize / 4 }

    /// Whether the tables are ones this code can run on (a file from another export is refused, not trusted).
    var usable: Bool {
        let d = embedDim
        return imageSize == 1024 && slots >= 2 && tokens > 0 && pointers >= 2 && pointerTokens > 0 && memoryDim > 0
            && d > 0 && d % 2 == 0 && gaussian.count == 2 && gaussian.allSatisfy { $0.count == d / 2 }
            && pointEmbeddings.count == 4 && pointEmbeddings.allSatisfy { $0.count == d } && noMemEmbed.count == d
            && maskDownsampleWeight.count == 16 && pointerTokens * memoryDim == d
    }
}

nonisolated enum SkimEdgeTAMMaths {
    /// The sparse prompt tokens of a box (fractions from the top left), row major: its two corners (labels 2 and 3)
    /// and the padding point SAM always adds. Three rows of `embedDim`.
    static func tokens(box b: LookMasks.Box, _ t: SkimEdgeTAMTables) -> [Float] {
        let side = Double(t.imageSize)
        return tokens([(b.x * side, b.y * side, 2), ((b.x + b.w) * side, (b.y + b.h) * side, 3)], t)
    }

    /// A tracked frame's tokens (no prompt at all): two "not a point" rows.
    static func trackTokens(_ t: SkimEdgeTAMTables) -> [Float] { tokens([], t) }

    /// One row of `embedDim` per point (in the encoder's square, with SAM's label) plus the padding point.
    static func tokens(_ points: [(x: Double, y: Double, label: Int)], _ t: SkimEdgeTAMTables) -> [Float] {
        let pts = points.isEmpty ? [(x: 0.0, y: 0.0, label: -1)] : points
        let d = t.embedDim, half = d / 2
        var out = [Float](repeating: 0, count: (pts.count + 1) * d)
        for (i, p) in pts.enumerated() where p.label >= 0 && p.label < t.pointEmbeddings.count {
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

    /// Bilinear resampling with the filter widened when reducing (the reference's `antialias`): each output pixel is
    /// a triangle-weighted mean of the input around its centre, the triangle `max(1, in / out)` pixels to each side.
    /// Enlarging, this is plain bilinear with the edge repeated. Row major, one channel.
    static func resample(_ v: [Float], width: Int, height: Int, outWidth: Int, outHeight: Int) -> [Float] {
        guard width > 0, height > 0, outWidth > 0, outHeight > 0, v.count == width * height else { return [] }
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

    /// A start from the pick's own mask (at the frame's size, in at 0.5): `lowRes`, the quarter-size logits (±10,
    /// softened at the edge) that are the start frame's answer and its memory, and `maskInput`, the mask prompt the
    /// decoder reads for the object pointer. nil when the mask has nothing in it.
    static func start(_ mask: LookMasks.Plane, _ t: SkimEdgeTAMTables) -> (lowRes: [Float], maskInput: [Float])? {
        guard !mask.isEmpty, mask.values.contains(where: { $0 >= 0.5 }), t.maskDownsampleWeight.count == 16 else { return nil }
        let side = t.imageSize, low = t.lowSide, weight = t.maskDownsampleWeight
        // to the model's square, in or out again at one half
        var square = resample(mask.values.map { $0 >= 0.5 ? 1 : 0 }, width: mask.width, height: mask.height, outWidth: side, outHeight: side)
        for i in square.indices { square[i] = square[i] >= 0.5 ? 1 : 0 }
        var input = [Float](repeating: t.maskDownsampleBias, count: low * low)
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

    /// A 16-bit float's value from its bits (IEEE 754 half precision), on any processor.
    static func half(_ h: UInt16) -> Float {
        let sign = UInt32(h & 0x8000) << 16, e = UInt32((h >> 10) & 0x1f), m = UInt32(h & 0x3ff)
        if e == 0 { return (sign == 0 ? 1 : -1) * Float(m) * 0x1p-24 }               // zero and the subnormals
        if e == 31 { return Float(bitPattern: sign | 0x7f80_0000 | (m << 13)) }      // infinity and not-a-number
        return Float(bitPattern: sign | ((e + 112) << 23) | (m << 13))
    }

    /// The share of the mask that survives moving the threshold by `delta` either way; 1 for a mask with nothing in it.
    static func stability(_ logits: UnsafeBufferPointer<Float>, delta: Float) -> Float {
        var inner = 0, outer = 0
        for v in logits {
            if v > delta { inner += 1 }
            if v > -delta { outer += 1 }
        }
        return outer > 0 ? Float(inner) / Float(outer) : 1
    }

    /// Which of the four candidates is the mask and which gives the object pointer. With `multimask` (a tracked frame)
    /// the best of candidates 1 … 3 by predicted IoU gives both. Without it (a box) candidate 0 does, unless it is
    /// unstable: then the best of 1 … 3 is the mask and candidate 0 still gives the pointer.
    static func pick(ious: [Float], multimask: Bool, stability0: Float, thresh: Float) -> (mask: Int, pointer: Int) {
        let best = (1..<ious.count).max { ious[$0] < ious[$1] } ?? 0
        if multimask { return (best, best) }
        return (stability0 >= thresh ? 0 : best, 0)
    }

    /// Low-resolution logits brought to `outWidth × outHeight` the way the reference does (bilinear, pixel centres
    /// aligned, the edge repeated) and cut at 0: 1 in, 0 out. nil when nothing is in.
    static func plane(logits: UnsafeBufferPointer<Float>, width: Int, height: Int, outWidth: Int, outHeight: Int) -> LookMasks.Plane? {
        guard width > 0, height > 0, outWidth > 0, outHeight > 0, logits.count == width * height else { return nil }
        var values = [Float](repeating: 0, count: outWidth * outHeight)
        func taps(_ n: Int, _ out: Int) -> [(Int, Int, Float)] {
            (0..<out).map { i in
                let s = max(0, (Float(i) + 0.5) * Float(n) / Float(out) - 0.5)
                let a = min(n - 1, Int(s))
                return (a, min(n - 1, a + 1), s - Float(a))
            }
        }
        let xs = taps(width, outWidth), ys = taps(height, outHeight)
        var any = false
        values.withUnsafeMutableBufferPointer { px in
            for y in 0..<outHeight {
                let (y0, y1, wy) = ys[y]
                let r0 = y0 * width, r1 = y1 * width
                for x in 0..<outWidth {
                    let (x0, x1, wx) = xs[x]
                    let top = logits[r0 + x0] + (logits[r0 + x1] - logits[r0 + x0]) * wx
                    let bottom = logits[r1 + x0] + (logits[r1 + x1] - logits[r1 + x0]) * wx
                    if top + (bottom - top) * wy > 0 { px[y * outWidth + x] = 1; any = true }
                }
            }
        }
        return any ? LookMasks.Plane(width: outWidth, height: outHeight, values: values) : nil
    }
}

/// What the follow remembers of a clip: the start frame's memory and pointer, the six frames before this one and the
/// fifteen pointers before this one. `fill` lays them out in the attention model's fixed bank. Going back through the
/// clip is the same bank started again from the start frame (`rewound`), the frames then fed in reverse.
nonisolated struct SkimEdgeTAMBank: Sendable {
    let t: SkimEdgeTAMTables
    private(set) var prompt: (memory: [Float], pointer: [Float])?
    /// Newest last.
    private(set) var frames: [[Float]] = []
    private(set) var pointerList: [[Float]] = []

    init(_ t: SkimEdgeTAMTables) { self.t = t }

    var isEmpty: Bool { prompt == nil }

    private func fits(_ memory: [Float], _ pointer: [Float]) -> Bool {
        memory.count == t.tokens * t.memoryDim && pointer.count == t.pointerTokens * t.memoryDim
    }

    /// The start frame; everything remembered before it is forgotten. False when the sizes are not the tables'.
    @discardableResult mutating func setPrompt(memory: [Float], pointer: [Float]) -> Bool {
        guard fits(memory, pointer) else { return false }
        prompt = (memory, pointer)
        frames = []; pointerList = []
        return true
    }

    @discardableResult mutating func push(memory: [Float], pointer: [Float]) -> Bool {
        guard fits(memory, pointer) else { return false }
        frames.append(memory)
        if frames.count > t.slots - 1 { frames.removeFirst() }
        pointerList.append(pointer)
        if pointerList.count > t.pointers - 1 { pointerList.removeFirst() }
        return true
    }

    /// The bank with only its start frame, for the other direction.
    var rewound: SkimEdgeTAMBank {
        var b = SkimEdgeTAMBank(t)
        if let prompt { b.setPrompt(memory: prompt.memory, pointer: prompt.pointer) }
        return b
    }

    /// The slot of the frame `back` frames before this one (1 = the one just before): slot `slots − back`.
    /// Slot 0 is the start frame. Each slot has its own temporal position code inside the model.
    func slot(back: Int) -> Int { t.slots - back }

    /// Writes the bank (`bankTokens × memoryDim`) and its mask (`bankTokens`: 0 there, `empty` not).
    func fill(memory: UnsafeMutableBufferPointer<Float>, mask: UnsafeMutableBufferPointer<Float>) {
        guard memory.count == t.bankTokens * t.memoryDim, mask.count == t.bankTokens, let base = memory.baseAddress else { return }
        for i in 0..<mask.count { mask[i] = t.empty }
        // An empty place is masked out of the attention, but only a finite number times nothing is nothing: memory
        // left as it was allocated can hold anything (measured 2026-12-07: a start frame now and then read back as
        // empty), so empty places are zeros.
        memory.update(repeating: 0)
        func put(_ v: [Float], token: Int) {
            let n = v.count / t.memoryDim
            v.withUnsafeBufferPointer { src in
                guard let s = src.baseAddress else { return }
                UnsafeMutableRawPointer(base + token * t.memoryDim).copyMemory(from: s, byteCount: v.count * MemoryLayout<Float>.stride)
            }
            for i in token..<(token + n) { mask[i] = 0 }
        }
        guard let prompt else { return }
        put(prompt.memory, token: 0)
        for (i, f) in frames.reversed().enumerated() { put(f, token: slot(back: i + 1) * t.tokens) }
        // pointers carry no position: the start frame's first, then the frames before this one, nearest first
        let first = t.slots * t.tokens
        put(prompt.pointer, token: first)
        for (i, p) in pointerList.reversed().enumerated() { put(p, token: first + (i + 1) * t.pointerTokens) }
    }
}
