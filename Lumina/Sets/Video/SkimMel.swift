import Foundation

/// The log-mel spectrogram the learned beat tracker reads (`SkimBeats.learned`, Beat This!'s front end, the same numbers
/// as torchaudio's `MelSpectrogram` there): 22 050 Hz mono, a 1024-sample periodic Hann window every 441 samples (50
/// frames a second), centred with mirrored ends, magnitude over √1024, 128 Slaney mel bands from 30 Hz to
/// 11 kHz (unnormalised triangles), log(1 + 1000 · band). Foundation only (tested on Linux).
nonisolated enum SkimMel {
    static let rate = 22_050.0, size = 1024, hop = 441, bands = 128, low = 30.0, high = 11_000.0
    static var fps: Double { rate / Double(hop) }

    /// Each band's (bin, weight) pairs.
    static let filters: [[(Int, Float)]] = {
        let bins = size / 2 + 1, nyq = rate / 2
        func mel(_ f: Double) -> Double { f < 1000 ? f / (200.0 / 3) : 15 + log(f / 1000) / (log(6.4) / 27) }
        func hz(_ m: Double) -> Double { m < 15 ? m * (200.0 / 3) : 1000 * exp((m - 15) * (log(6.4) / 27)) }
        let m0 = mel(low), m1 = mel(high)
        let pts = (0..<(bands + 2)).map { hz(m0 + (m1 - m0) * Double($0) / Double(bands + 1)) }
        return (0..<bands).map { m in
            (0..<bins).compactMap { i -> (Int, Float)? in
                let f = nyq * Double(i) / Double(bins - 1)
                let w = max(0, min((f - pts[m]) / (pts[m + 1] - pts[m]), (pts[m + 2] - f) / (pts[m + 2] - pts[m + 1])))
                return w > 0 ? (i, Float(w)) : nil
            }
        }
    }()

    /// Frames 1 + count / hop, row-major (frame, band).
    static func spect(_ x: [Float]) -> (values: [Float], frames: Int) {
        let half = size / 2, n = x.count
        guard n > half else { return ([], 0) }
        let frames = 1 + n / hop
        // centred: mirrored ends (the edge sample not repeated)
        var p = [Float](repeating: 0, count: n + 2 * half)
        for i in 0..<n { p[half + i] = x[i] }
        for i in 1...half { p[half - i] = x[min(n - 1, i)]; p[half + n - 1 + i] = x[max(0, n - 1 - i)] }
        let window = (0..<size).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(size))) }
        let norm = 1 / Float(size).squareRoot()
        let plan = SkimFFT.Plan(size), F = filters
        var out = [Float](repeating: 0, count: frames * bands)
        var re = [Float](repeating: 0, count: size), im = re, mag = [Float](repeating: 0, count: size / 2 + 1)
        p.withUnsafeBufferPointer { P in
            for f in 0..<frames {
                for k in 0..<size { re[k] = P[f * hop + k] * window[k]; im[k] = 0 }
                SkimFFT.transform(&re, &im, plan: plan)
                for k in 0...(size / 2) { mag[k] = (re[k] * re[k] + im[k] * im[k]).squareRoot() * norm }
                for b in 0..<bands {
                    var s: Float = 0
                    for (i, w) in F[b] { s += w * mag[i] }
                    out[f * bands + b] = log1p(1000 * s)
                }
            }
        }
        return (out, frames)
    }
}
