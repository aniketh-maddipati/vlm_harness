import Foundation

/// The Gemma tokenizer SigLIP 2's text tower reads (BPE with byte fallback: 256 000 tokens, 580 604 merges), from the
/// tables `siglip-tokenizer.bin` in the bundle (written by Tools/vision-router/shipping/siglip_ship.py from the model's
/// own tokenizer.json, Apache-2.0). The model pools the last position, so `<eos>` and the padding are part of its
/// input and must match the `tokenizers` library exactly: its ids for 37 strings are the oracle `SetsAskMatchTests`
/// holds this to. Spaces become `▁`, the whole phrase is one word (no other split), each character is itself or its
/// UTF-8 bytes as `<0xHH>`, the merges apply lowest rank first, then `<eos>` and `<pad>` to 64.
nonisolated struct SetsAskTokenizer: Sendable {
    /// One-scalar tokens by their scalar.
    private let singles: [UInt32: Int32]
    /// `<0xHH>` for each byte, −1 for a byte without one.
    private let bytes: [Int32]
    /// The merges, sorted by (left, right) packed in one key, with each one's rank and the token it makes.
    private let keys: [UInt64]
    private let ranks: [Int32]
    private let outs: [Int32]
    let pad: Int32, eos: Int32, unk: Int32
    /// The model's input length: the ids are cut and padded to it.
    let length: Int
    var merges: Int { keys.count }

    struct Failure: Error { let what: String }

    /// Reads the tables: `LTK1`, six Int32 (singles, merges, pad, eos, unk, length), the singles as (UInt32 scalar,
    /// Int32 id), 256 Int32 byte tokens, the merges in rank order as (Int32 left, Int32 right, Int32 result).
    init(data d: Data) throws {
        guard d.count >= 28, d[0] == 0x4C, d[1] == 0x54, d[2] == 0x4B, d[3] == 0x31 else { throw Failure(what: "not a tokenizer table") }
        func i32(_ at: Int) -> Int32 { d.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: at, as: Int32.self) } }
        let nSingles = Int(i32(4)), nMerges = Int(i32(8))
        pad = i32(12); eos = i32(16); unk = i32(20); length = Int(i32(24))
        guard nSingles > 0, nMerges > 0, length > 1, length <= 4096, d.count == 28 + nSingles * 8 + 256 * 4 + nMerges * 12 else { throw Failure(what: "tokenizer table of the wrong size") }
        var s: [UInt32: Int32] = [:]
        s.reserveCapacity(nSingles)
        var b = [Int32](repeating: -1, count: 256)
        var ks = [UInt64](repeating: 0, count: nMerges), os = [Int32](repeating: 0, count: nMerges)
        d.withUnsafeBytes { raw in
            var at = 28
            for _ in 0..<nSingles {
                s[raw.loadUnaligned(fromByteOffset: at, as: UInt32.self)] = raw.loadUnaligned(fromByteOffset: at + 4, as: Int32.self)
                at += 8
            }
            for i in 0..<256 { b[i] = raw.loadUnaligned(fromByteOffset: at, as: Int32.self); at += 4 }
            for i in 0..<nMerges {
                let l = raw.loadUnaligned(fromByteOffset: at, as: Int32.self), r = raw.loadUnaligned(fromByteOffset: at + 4, as: Int32.self)
                ks[i] = Self.key(l, r); os[i] = raw.loadUnaligned(fromByteOffset: at + 8, as: Int32.self)
                at += 12
            }
        }
        // Sorted by key for the binary search; the rank is the position in the file.
        let order = (0..<nMerges).sorted { ks[$0] < ks[$1] }
        keys = order.map { ks[$0] }
        ranks = order.map { Int32($0) }
        outs = order.map { os[$0] }
        singles = s
        bytes = b
    }

    init(contentsOf url: URL) throws { try self.init(data: Data(contentsOf: url)) }

    private static func key(_ l: Int32, _ r: Int32) -> UInt64 { UInt64(UInt32(bitPattern: l)) << 32 | UInt64(UInt32(bitPattern: r)) }

    /// The merge of two adjacent tokens, if there is one: its rank and the token it makes.
    private func merge(_ l: Int32, _ r: Int32) -> (rank: Int32, out: Int32)? {
        let k = Self.key(l, r)
        var lo = 0, hi = keys.count
        while lo < hi {
            let mid = (lo + hi) >> 1
            if keys[mid] < k { lo = mid + 1 } else { hi = mid }
        }
        return lo < keys.count && keys[lo] == k ? (ranks[lo], outs[lo]) : nil
    }

    /// The phrase's tokens before `<eos>` and the padding: what BPE makes of it.
    func tokens(_ text: String) -> [Int32] {
        var toks: [Int32] = []
        var lastUnk = false
        for sc in text.unicodeScalars {
            let v: UInt32 = sc == " " ? 0x2581 : sc.value          // the normalizer: ' ' → ▁
            if let id = singles[v] { toks.append(id); lastUnk = false; continue }
            var fallback: [Int32] = []
            for byte in String(UnicodeScalar(v)!).utf8 {
                let id = bytes[Int(byte)]
                if id < 0 { fallback = []; break }
                fallback.append(id)
            }
            if fallback.isEmpty {
                if !lastUnk { toks.append(unk) }                   // fuse_unk: one <unk> for a run
                lastUnk = true
            } else { toks += fallback; lastUnk = false }
        }
        while toks.count > 1 {
            var bestRank = Int32.max, bestAt = -1, bestOut: Int32 = 0
            for i in 0..<(toks.count - 1) {
                if let m = merge(toks[i], toks[i + 1]), m.rank < bestRank { bestRank = m.rank; bestAt = i; bestOut = m.out }
            }
            guard bestAt >= 0 else { break }
            toks[bestAt] = bestOut
            toks.remove(at: bestAt + 1)
        }
        return toks
    }

    /// The model's input: the tokens cut to `length − 1`, `<eos>`, then `<pad>` to `length`.
    func ids(_ text: String) -> [Int32] {
        var out = Array(tokens(text).prefix(length - 1))
        out.append(eos)
        while out.count < length { out.append(pad) }
        return out
    }
}
