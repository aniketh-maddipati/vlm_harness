import Foundation

/// Sound sync (Skim's Reel, `lumina.video.sync`): how far apart two clips of the same moment started, from their sound.
/// A phone and a camera hear the same claps, steps and words at the same instants, at different levels and through
/// different microphones, so each clip's sound is reduced to where it gets suddenly louder (the onsets of its log
/// energy, 100 a second) and the two are slid over each other: first at a tenth of that over the whole reach, then at
/// full rate around the best place, then to a fraction of a frame. Foundation only (tested on Linux).
nonisolated enum SkimSync {
    /// Onsets a second.
    static let rate = 100.0
    /// The coarse search keeps one value in `coarse` (the loudest onset of each tenth of a second).
    static let coarse = 10
    /// Less than this much shared sound says nothing.
    static let minOverlap = 3.0
    /// A match is believed when it correlates at least this well and stands this far above the next best place
    /// (half a second or more away).
    static let sure = (r: 0.3, margin: 0.08)

    /// Mono samples at `audioRate` in, onsets out (`rate` a second), fed in pieces of any size.
    struct Envelope {
        let hop: Int
        private var last: Float = 0, sum: Double = 0, n = 0, prevDB: Double?
        private(set) var onsets: [Float] = []

        init(audioRate: Double) { hop = max(1, Int((audioRate / SkimSync.rate).rounded())) }

        mutating func feed(_ x: UnsafeBufferPointer<Float>) {
            for v in x {
                // a first difference: the low rumble one microphone hears and the other doesn't counts for little
                let d = Double(v - last); last = v
                sum += d * d; n += 1
                if n == hop {
                    let db = 10 * log10(sum / Double(hop) + 1e-10)
                    onsets.append(prevDB.map { Float(max(0, db - $0)) } ?? 0)
                    prevDB = db; sum = 0; n = 0
                }
            }
        }
    }

    struct Match: Equatable {
        /// Seconds clip B started after clip A (negative: before). A's time t is B's time t − offset.
        var offset: Double
        /// The correlation at the match (−1…1) and how far it stands above the next best place.
        var r: Double, margin: Double
        var sure: Bool { r >= SkimSync.sure.r && margin >= SkimSync.sure.margin }
    }

    /// The loudest onset of each `k` in a row.
    static func pool(_ x: [Float], _ k: Int) -> [Float] {
        guard k > 1 else { return x }
        return stride(from: 0, to: x.count, by: k).map { i in x[i..<min(x.count, i + k)].max() ?? 0 }
    }

    /// The Pearson correlation of a[i + lag] with b[i] over where both exist; nil under `minN` shared values.
    static func corr(_ a: [Float], _ b: [Float], lag: Int, minN: Int) -> Double? {
        let i0 = max(0, -lag), i1 = min(b.count, a.count - lag)
        let n = i1 - i0; guard n >= max(2, minN) else { return nil }
        var sa = 0.0, sb = 0.0, saa = 0.0, sbb = 0.0, sab = 0.0
        a.withUnsafeBufferPointer { A in
            b.withUnsafeBufferPointer { B in
                for i in i0..<i1 {
                    let x = Double(A[i + lag]), y = Double(B[i])
                    sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y
                }
            }
        }
        let N = Double(n), va = saa - sa * sa / N, vb = sbb - sb * sb / N
        guard va > 1e-9, vb > 1e-9 else { return nil }
        return (sab - sa * sb / N) / (va * vb).squareRoot()
    }

    /// Where B's onsets sit inside A's, searched over ± `reach` seconds of offset. Nil when they share too little sound.
    static func match(_ a: [Float], _ b: [Float], reach: Double) -> Match? {
        let k = coarse, ca = pool(a, k), cb = pool(b, k), cr = rate / Double(k)
        let R = Int((reach * cr).rounded()), minN = Int(minOverlap * cr)
        var scores = [(lag: Int, r: Double)]()
        for lag in -R...R { if let r = corr(ca, cb, lag: lag, minN: minN) { scores.append((lag, r)) } }
        guard let best = scores.max(by: { $0.r < $1.r }) else { return nil }
        let away = Int((0.5 * cr).rounded())
        let second = scores.filter { abs($0.lag - best.lag) > away }.map(\.r).max() ?? -1
        // full rate, a tenth of a second either side of the coarse place (and a little more)
        let c = best.lag * k, fineMin = Int(minOverlap * rate)
        var fine = [(lag: Int, r: Double)]()
        for lag in (c - 2 * k)...(c + 2 * k) { if let r = corr(a, b, lag: lag, minN: fineMin) { fine.append((lag, r)) } }
        guard let fb = fine.max(by: { $0.r < $1.r }) else { return nil }
        // a parabola through the best and its neighbours, for a fraction of a hundredth
        var lag = Double(fb.lag)
        if let l = fine.first(where: { $0.lag == fb.lag - 1 })?.r, let h = fine.first(where: { $0.lag == fb.lag + 1 })?.r {
            let den = l - 2 * fb.r + h
            if den < -1e-12 { lag += max(-0.5, min(0.5, 0.5 * (l - h) / den)) }
        }
        return Match(offset: lag / rate, r: fb.r, margin: best.r - second)
    }

    /// What the page gets.
    static func json(_ m: Match?) -> [String: Any] {
        guard let m else { return ["ok": false] }
        return ["ok": true, "offset": m.offset, "r": m.r, "margin": m.margin, "sure": m.sure]
    }
}
