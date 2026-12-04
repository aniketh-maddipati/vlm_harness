import Foundation

/// Loudness as ITU-R BS.1770-4 / EBU R 128 measure it, fed a buffer at a time (a clip's sound is never held whole):
/// each channel through the K-weighting (a high shelf at 1.68 kHz, +4 dB, then a high-pass at 38 Hz, designed for the
/// rate at hand as libebur128 does), the channels' mean squares summed (left and right count once each), kept per
/// 100 ms. Short-term loudness is the 3 s around each 100 ms step (centred, so it lines up with the waveform under it);
/// integrated loudness is the 400 ms blocks (75 % overlap) above −70 LUFS and above 10 LU under their own mean.
/// Foundation only (tested on Linux).
nonisolated struct SkimLoudness {
    static let step = 0.1, window = 3.0, floor = -70.0

    private struct Biquad {
        var b0, b1, b2, a1, a2: Double
        var z1 = 0.0, z2 = 0.0
        mutating func run(_ x: Double) -> Double {
            let y = b0 * x + z1
            z1 = b1 * x - a1 * y + z2
            z2 = b2 * x - a2 * y
            return y
        }
    }

    let rate: Double, channels: Int
    private var shelf: [Biquad], pass: [Biquad]
    private let per: Int
    /// Per 100 ms block: the K-weighted squares summed over its frames and channels, and its frames.
    private(set) var sums: [Double] = [], counts: [Int] = []
    private var acc = 0.0, n = 0

    init(rate: Double, channels: Int) {
        self.rate = rate
        self.channels = max(1, channels)
        per = max(1, Int((rate * Self.step).rounded()))
        // the pre-filter: f0 1681.97 Hz, gain 4.0 dB, Q 0.7072
        var K = tan(Double.pi * 1681.974450955533 / rate)
        let Vh = pow(10, 3.999843853973347 / 20), Vb = pow(Vh, 0.4996667741545416), Q1 = 0.7071752369554196
        var a0 = 1 + K / Q1 + K * K
        let s = Biquad(b0: (Vh + Vb * K / Q1 + K * K) / a0, b1: 2 * (K * K - Vh) / a0, b2: (Vh - Vb * K / Q1 + K * K) / a0,
                       a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q1 + K * K) / a0)
        // the RLB high-pass: f0 38.14 Hz, Q 0.5003
        K = tan(Double.pi * 38.13547087602444 / rate)
        let Q2 = 0.5003270373238773
        a0 = 1 + K / Q2 + K * K
        let h = Biquad(b0: 1, b1: -2, b2: 1, a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q2 + K * K) / a0)
        shelf = Array(repeating: s, count: self.channels)
        pass = Array(repeating: h, count: self.channels)
    }

    /// Interleaved frames, `channels` samples each.
    mutating func add(_ x: UnsafeBufferPointer<Float>) {
        let c = channels, frames = x.count / c
        for f in 0..<frames {
            var sq = 0.0
            for k in 0..<c {
                let y = pass[k].run(shelf[k].run(Double(x[f * c + k])))
                sq += y * y
            }
            acc += sq; n += 1
            if n == per { sums.append(acc); counts.append(n); acc = 0; n = 0 }
        }
    }

    mutating func add(_ x: [Float]) { x.withUnsafeBufferPointer { add($0) } }

    /// The partial last block counted too.
    mutating func finish() {
        if n > 0 { sums.append(acc); counts.append(n); acc = 0; n = 0 }
    }

    static func lufs(_ meanSquare: Double) -> Double {
        meanSquare > 0 ? max(floor, -0.691 + 10 * log10(meanSquare)) : floor
    }

    /// Short-term loudness at 0, 0.1, 0.2 … s (each the 3 s centred there, cut at the ends), to 0.1 LU, −70 for silence.
    var short: [Double] {
        let m = sums.count, h = Int((Self.window / Self.step / 2).rounded())
        var ps = [Double](repeating: 0, count: m + 1), pc = [Int](repeating: 0, count: m + 1)
        for i in 0..<m { ps[i + 1] = ps[i] + sums[i]; pc[i + 1] = pc[i] + counts[i] }
        return (0..<m).map { i in
            let a = max(0, i - h), z = min(m, i + h)
            let c = pc[z] - pc[a]
            return c > 0 ? (Self.lufs((ps[z] - ps[a]) / Double(c)) * 10).rounded() / 10 : Self.floor
        }
    }

    /// Integrated loudness, gated; nil for silence or under 400 ms.
    var integrated: Double? {
        guard sums.count >= 4 else { return nil }
        var blocks = [Double]()
        for i in 0...(sums.count - 4) {
            let c = counts[i..<(i + 4)].reduce(0, +)
            if c > 0 { blocks.append(sums[i..<(i + 4)].reduce(0, +) / Double(c)) }
        }
        let loud = blocks.filter { Self.lufs($0) > Self.floor }
        guard !loud.isEmpty else { return nil }
        let rel = Self.lufs(loud.reduce(0, +) / Double(loud.count)) - 10
        let kept = loud.filter { Self.lufs($0) > rel }
        guard !kept.isEmpty else { return nil }
        return (Self.lufs(kept.reduce(0, +) / Double(kept.count)) * 10).rounded() / 10
    }
}
