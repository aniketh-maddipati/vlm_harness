import Foundation

/// Sound sync (Skim's Reel, `lumina.video.sync`): how far apart two clips of the same moment started, from their sound.
/// A phone and a camera hear the same scene at different levels, through different microphones and different rooms,
/// with their own noise and wind, on clocks that run a little apart. Each clip's sound is kept two ways while it is
/// read (`Sound`): the 300–1900 Hz band at 4 kHz (where both microphones hear well), and how 24 bands' loudness rises,
/// 200 times a second. Matching (`match`) runs in two stages:
///
/// 1. Places: the band rises slid over each other (a few milliseconds' resolution, blind to clock drift), and the
///    sounds themselves cross-correlated with their spectra whitened (GCC-PHAT, β 0.7; sharp, but blurred by drift
///    over a long overlap). The best three of each are kept.
/// 2. Each place is tried closely: the overlap (its middle 120 s at most) cut into 2 s pieces, each piece
///    cross-correlated within ± a few milliseconds, and the pieces summed for every clock drift up to ± 300 ppm, so a
///    drifting pair adds up as if it didn't. The best sum gives the offset (at the middle of the overlap) and the drift.
///    The same is done at 16 places drawn at random; the answer is believed only when it stands `sureZ` deviations
///    above them and the other places. Otherwise the answer is "not sure", never a guess.
///
/// Measured on synthetic phone/camera pairs from real clips (`Tools/videoeval/sound`). Foundation only (tested on Linux).
nonisolated enum SkimSync {
    /// The compared sound: samples a second, and its band.
    static let rate = 4000.0
    static let band = (low: 300.0, high: 1900.0)
    /// Band rises a second, how many bands, and their span.
    static let envRate = 200.0
    static let bands = 24
    static let bandSpan = (low: 200.0, high: 6000.0)
    /// Less than this much shared sound says nothing.
    static let minOverlap = 3.0
    /// Clock drift searched (either way).
    static let maxDrift = 300e-6
    /// The close look: pieces, how many at most, over how much of the overlap.
    static let piece = 2.0, maxPieces = 40, span = 120.0
    /// Random places the answer is measured against.
    static let controls = 16
    /// A match is believed this many standard deviations above the random places and the other candidates.
    static let sureZ = 8.0
    /// Whitening strength (1 = full PHAT).
    static let beta: Float = 0.7

    // MARK: Reading

    /// One clip's sound, fed in pieces of any size as the reader hands them (mono, `audioRate`).
    struct Sound: Sendable {
        let audioRate: Double
        /// The 300–1900 Hz band at `rate`.
        private(set) var x: [Float] = []
        /// Log loudness of each band, `bands` a frame, `envRate` frames a second.
        private(set) var env: [Float] = []
        private let down: Int, hop: Int, win: Int
        private var lp: [Biquad], hp: [Biquad], phase = 0
        /// Samples not yet framed (the next frame starts at `pendAt`).
        private var pend: [Float] = [], pendAt = 0
        private let window: [Float], bins: [(Int, Int)], plan: SkimFFT.Plan
        private var fre: [Float], fim: [Float]

        init(audioRate: Double) {
            self.audioRate = audioRate
            let dn = max(1, Int((audioRate / SkimSync.rate).rounded())), w = SkimFFT.size(Int(audioRate * 0.032))
            down = dn
            hop = max(1, Int((audioRate / SkimSync.envRate).rounded()))
            win = w
            // anti-alias: 8th-order Butterworth low-pass under the new Nyquist; then a 4th-order high-pass at 4 kHz
            let lq = [0.5098, 0.6013, 0.9000, 2.5629], hq = [0.5412, 1.3066]
            lp = lq.map { Biquad.lowpass(SkimSync.band.high * 0.92, rate: audioRate, q: $0) }
            hp = hq.map { Biquad.highpass(SkimSync.band.low, rate: audioRate / Double(dn), q: $0) }
            plan = SkimFFT.Plan(w); fre = [Float](repeating: 0, count: w); fim = fre
            window = (0..<w).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(w - 1))) }
            let edges = (0...SkimSync.bands).map { SkimSync.bandSpan.low * pow(SkimSync.bandSpan.high / SkimSync.bandSpan.low, Double($0) / Double(SkimSync.bands)) }
            let hz = audioRate / Double(w)
            bins = (0..<SkimSync.bands).map { b in (Int((edges[b] / hz).rounded(.up)), min(w / 2, Int((edges[b + 1] / hz).rounded(.up)))) }
        }

        var seconds: Double { Double(x.count) / SkimSync.rate }

        mutating func feed(_ p: UnsafeBufferPointer<Float>) {
            let n = p.count
            guard n > 0 else { return }
            // the compared band: the low-pass over the block, every `down`-th sample kept, then the high-pass
            var y = [Double](repeating: 0, count: n)
            y.withUnsafeMutableBufferPointer { Y in
                for i in 0..<n { Y[i] = Double(p[i]) }
                for k in lp.indices { lp[k].run(Y) }
            }
            var d = [Double]()
            d.reserveCapacity(n / down + 1)
            for i in 0..<n { phase += 1; if phase == down { phase = 0; d.append(y[i]) } }
            d.withUnsafeMutableBufferPointer { D in for k in hp.indices { hp[k].run(D) } }
            x.append(contentsOf: d.map { Float($0) })
            // the band rises: a frame every `hop` samples
            pend.append(contentsOf: p)
            while pend.count - pendAt >= win { frame(); pendAt += hop }
            if pendAt > 1 << 15 { pend.removeFirst(pendAt); pendAt = 0 }
        }

        private mutating func frame() {
            pend.withUnsafeBufferPointer { P in
                window.withUnsafeBufferPointer { W in
                    fre.withUnsafeMutableBufferPointer { R in
                        fim.withUnsafeMutableBufferPointer { I in
                            for k in 0..<win { R[k] = P[pendAt + k] * W[k]; I[k] = 0 }
                        }
                    }
                }
            }
            SkimFFT.transform(&fre, &fim, plan: plan)
            fre.withUnsafeBufferPointer { R in
                fim.withUnsafeBufferPointer { I in
                    for (a, b) in bins {
                        var e: Float = 0
                        if a < b { for k in a..<b { e += R[k] * R[k] + I[k] * I[k] } }
                        env.append(log(e + 1e-10))
                    }
                }
            }
        }
    }

    struct Biquad: Sendable {
        var b0, b1, b2, a1, a2: Double
        var x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0
        static func highpass(_ f: Double, rate: Double, q: Double) -> Biquad {
            let w = 2 * Double.pi * f / rate, c = cos(w), al = sin(w) / (2 * q), a0 = 1 + al
            return Biquad(b0: (1 + c) / 2 / a0, b1: -(1 + c) / a0, b2: (1 + c) / 2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0)
        }
        static func lowpass(_ f: Double, rate: Double, q: Double) -> Biquad {
            let w = 2 * Double.pi * f / rate, c = cos(w), al = sin(w) / (2 * q), a0 = 1 + al
            return Biquad(b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0)
        }
        /// Filters `v` in place, carrying the state on.
        mutating func run(_ v: UnsafeMutableBufferPointer<Double>) {
            var x1 = x1, x2 = x2, y1 = y1, y2 = y2
            let b0 = b0, b1 = b1, b2 = b2, a1 = a1, a2 = a2
            for i in 0..<v.count {
                let x = v[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
                x2 = x1; x1 = x; y2 = y1; y1 = y; v[i] = y
            }
            self.x1 = x1; self.x2 = x2; self.y1 = y1; self.y2 = y2
        }
    }

    // MARK: Matching

    struct Match: Equatable {
        /// Seconds clip B started after clip A (negative: before), at the middle of their overlap. A's time t is B's
        /// time t − offset.
        var offset: Double
        /// B's clock against A's, parts per million (A seconds per B second − 1).
        var drift: Double
        /// How far the match stands above random places and the other candidates (standard deviations), and the
        /// best other candidate on the same scale.
        var z: Double, second: Double
        var sure: Bool { z >= SkimSync.sureZ }
    }

    /// Where B's sound sits inside A's, searched over ± `reach` seconds of offset. Nil when they can't share
    /// `minOverlap` seconds or one is silent.
    static func match(_ a: Sound, _ b: Sound, reach: Double) -> Match? {
        let lo = max(-reach, -(b.seconds - minOverlap)), hi = min(reach, a.seconds - minOverlap)
        guard lo <= hi, a.x.count > Int(rate), b.x.count > Int(rate) else { return nil }
        let xa = tapered(a.x, Int(0.5 * rate)), xb = tapered(b.x, Int(0.5 * rate))
        guard energy(xa) > 1e-12, energy(xb) > 1e-12 else { return nil }
        // 1. places
        var cands = [Double]()
        func add(_ t: [Double]) { for c in t.prefix(3) where !cands.contains(where: { abs($0 - c) <= 0.03 }) { cands.append(c) } }
        add(rises(a, b, lo: lo, hi: hi))
        if xa.count + xb.count <= 1 << 21 { add(whole(xa, xb, lo: lo, hi: hi)) }
        // 2. a close look at each, and at random places
        var tried = cands.compactMap { c in close(xa, xb, lag: c).map { (c, $0) } }
        guard !tried.isEmpty else { return nil }
        tried.sort { $0.1.peak > $1.1.peak }
        var rng = Lcg(seed: UInt64(a.x.count) &* 31 &+ UInt64(b.x.count))
        var others = tried.dropFirst().map(\.1.peak)
        var tries = 0, n = 0
        while n < controls && tries < 200 {
            tries += 1
            let l = lo + (hi - lo) * rng.next()
            guard !cands.contains(where: { abs($0 - l) < 0.5 }), let r = close(xa, xb, lag: l) else { continue }
            others.append(r.peak); n += 1
        }
        let best = tried[0].1
        guard others.count >= 4 else { return Match(offset: best.offset, drift: best.drift * 1e6, z: 0, second: 0) }
        let mu = others.reduce(0, +) / Double(others.count)
        let sd = (others.map { ($0 - mu) * ($0 - mu) }.reduce(0, +) / Double(others.count)).squareRoot() + 1e-9
        let second = tried.count > 1 ? (tried[1].1.peak - mu) / sd : 0
        return Match(offset: best.offset, drift: best.drift * 1e6, z: (best.peak - mu) / sd, second: second)
    }

    /// Stage 1a: the band rises slid over each other; the best places, seconds, best first.
    static func rises(_ a: Sound, _ b: Sound, lo: Double, hi: Double) -> [Double] {
        let A = prepared(a.env), B = prepared(b.env)
        let na = A.count / bands, nb = B.count / bands
        guard na > 0, nb > 0 else { return [] }
        let n = SkimFFT.size(na + nb)
        var sr = [Float](repeating: 0, count: n), si = sr
        var ca = [Float](repeating: 0, count: na), cb = [Float](repeating: 0, count: nb)
        for k in 0..<bands {
            for t in 0..<na { ca[t] = A[t * bands + k] }
            for t in 0..<nb { cb[t] = B[t * bands + k] }
            let s = ca.withUnsafeBufferPointer { pa in cb.withUnsafeBufferPointer { pb in SkimFFT.two(pa, pb, n: n) } }
            for f in 0..<n { sr[f] += s.xr[f] * s.yr[f] + s.xi[f] * s.yi[f]; si[f] += s.xi[f] * s.yr[f] - s.xr[f] * s.yi[f] }
        }
        let c = SkimFFT.real(sr, si)
        let fr = envRate, minN = Int(minOverlap * fr)
        let l0 = Int((lo * fr).rounded(.up)), l1 = Int((hi * fr).rounded(.down))
        guard l0 <= l1 else { return [] }
        var v = [Double](repeating: -.infinity, count: l1 - l0 + 1)
        for L in l0...l1 {
            let ov = min(na, L + nb) - max(0, L)
            guard ov >= minN else { continue }
            v[L - l0] = Double(c[(L % n + n) % n]) / Double(ov).squareRoot()
        }
        return peaks(v, apart: Int(0.05 * fr), count: 3).map { Double($0 + l0) / fr }
    }

    /// Stage 1b: the sounds cross-correlated whole, spectra whitened; the best places, seconds, best first.
    static func whole(_ xa: [Float], _ xb: [Float], lo: Double, hi: Double) -> [Double] {
        let n = SkimFFT.size(xa.count + xb.count)
        let c = gcc(xa, xb, n: n, up: 1)
        let l0 = Int((lo * rate).rounded(.up)), l1 = Int((hi * rate).rounded(.down))
        guard l0 <= l1 else { return [] }
        let v = (l0...l1).map { Double(c[($0 % n + n) % n]) }
        return peaks(v, apart: Int(0.05 * rate), count: 3).map { Double($0 + l0) / rate }
    }

    struct Close { var peak: Double, offset: Double, drift: Double }

    /// Stage 2: B's overlap with A at `lag` (seconds), in pieces, each cross-correlated within ± a few milliseconds,
    /// summed for every drift; the best sum, and the offset and drift it was found at. Nil without enough overlap.
    static func close(_ a: [Float], _ b: [Float], lag: Double) -> Close? {
        let Ls = lag * rate
        var b0 = max(0, Int((-Ls).rounded(.up))), b1 = min(b.count, Int((Double(a.count) - Ls).rounded(.down)))
        guard Double(b1 - b0) >= minOverlap * rate else { return nil }
        let most = Int(span * rate)
        if b1 - b0 > most { let m = (b0 + b1) / 2; b0 = m - most / 2; b1 = b0 + most }
        let T = Double(b1 - b0) / rate
        let keep = 0.006                                  // the place may be this far off (s)
        let reachShift = maxDrift * T / 2                 // a piece's drift from the middle (s)
        let w = Int(((reachShift + keep) * rate).rounded(.up))
        var cn = Int(piece * rate)
        var starts = Array(stride(from: b0, through: b1 - cn, by: cn))
        if starts.isEmpty { starts = [b0]; cn = b1 - b0 }
        if starts.count > maxPieces { let s = starts; starts = (0..<maxPieces).map { s[Int((Double($0) * Double(s.count - 1) / Double(maxPieces - 1)).rounded())] } }
        let up = 2, half = w * up, rows = 2 * half + 1
        let tmid = Double(b0 + b1) / 2 / rate
        var R = [Float](), ts = [Double]()
        for s in starts {
            let a0 = Int((Double(s) + Ls).rounded(.down)) - w
            var pa = [Float](repeating: 0, count: cn + 2 * w)
            let from = max(0, a0), to = min(a.count, a0 + pa.count)
            if from < to { for k in from..<to { pa[k - a0] = a[k] } }
            let pb = Array(b[s..<(s + cn)])
            // circular is exact for the lags wanted (pb inside pa: 0 … 2w)
            let n = SkimFFT.size(pa.count)
            let c = gcc(pa, pb, n: n, up: up)
            // absolute lag of pa index j against pb: a0 + j − s; relative to Ls: rel = a0 + j − s − Ls
            let base = Ls + Double(s - a0)               // = rel 0 in pa's lags
            let N = n * up, j00 = Int((base * Double(up)).rounded()) - half
            c.withUnsafeBufferPointer { C in for r in 0..<rows { R.append(C[((j00 + r) % N + N) % N]) } }
            ts.append((Double(s) + Double(cn) / 2) / rate - tmid)
        }
        // every drift: piece k's peak sits at rel = drift · t_k
        let step = 0.2 / (band.high * max(T, 1))
        let steps = ts.count > 1 ? Int((maxDrift / step).rounded(.up)) : 0
        let maxSh = Int((reachShift * rate * Double(up)).rounded(.up)) + 1
        let j0 = maxSh, j1 = rows - 1 - maxSh
        guard j0 <= j1 else { return nil }
        let norm = 1 / Double(ts.count).squareRoot()
        var best = (v: -Double.infinity, j: 0, e: 0.0)
        var S = [Float](repeating: 0, count: rows)
        let K = ts.count, scale = rate * Double(up)
        R.withUnsafeBufferPointer { P in
            S.withUnsafeMutableBufferPointer { Sp in
                for si in -steps...steps {
                    let e = Double(si) * step
                    for j in j0...j1 { Sp[j] = 0 }
                    for k in 0..<K {
                        let o = k * rows + Int((e * ts[k] * scale).rounded())
                        for j in j0...j1 { Sp[j] += P[o + j] }
                    }
                    for j in j0...j1 where Double(Sp[j]) > best.v { best = (Double(Sp[j]), j, e) }
                }
            }
        }
        // a parabola through the best and its neighbours at that drift
        var j = Double(best.j)
        if best.j > j0, best.j < j1 {
            var s3 = [0.0, 0.0, 0.0]
            for (q, jj) in [best.j - 1, best.j, best.j + 1].enumerated() {
                for k in 0..<K { s3[q] += Double(R[k * rows + jj + Int((best.e * ts[k] * scale).rounded())]) }
            }
            let den = s3[0] - 2 * s3[1] + s3[2]
            if den < -1e-12 { j += max(-0.5, min(0.5, 0.5 * (s3[0] - s3[2]) / den)) }
        }
        let rel = (j - Double(half)) / Double(up)
        return Close(peak: best.v * norm, offset: (Ls + rel) / rate, drift: best.e)
    }

    /// Whitened cross-correlation of a against b (a[i + L] ~ b[i] at index L, negative L wrapped), at `up` × the rate.
    static func gcc(_ a: [Float], _ b: [Float], n: Int, up: Int) -> [Float] {
        let s = a.withUnsafeBufferPointer { pa in b.withUnsafeBufferPointer { pb in SkimFFT.two(pa, pb, n: n) } }
        var gr = [Float](repeating: 0, count: n), gi = gr
        var top: Float = 0
        for f in 0..<n {
            gr[f] = s.xr[f] * s.yr[f] + s.xi[f] * s.yi[f]; gi[f] = s.xi[f] * s.yr[f] - s.xr[f] * s.yi[f]
            top = max(top, (gr[f] * gr[f] + gi[f] * gi[f]).squareRoot())
        }
        let floor = 1e-9 * top + 1e-30
        for f in 0..<n {
            let m = (gr[f] * gr[f] + gi[f] * gi[f]).squareRoot() + floor
            let k = 1 / pow(m, beta)
            gr[f] *= k; gi[f] *= k
        }
        return SkimFFT.real(gr, gi, up: up)
    }

    /// The band rises from the log loudness: each band's local contrast (less its 1 s mean), its rises only, scaled
    /// to unit spread, tapered at the ends.
    static func prepared(_ env: [Float]) -> [Float] {
        let nf = env.count / bands
        guard nf > 2 else { return [] }
        var out = [Float](repeating: 0, count: nf * bands)
        let m = Int(envRate), h = m / 2
        let t = min(nf / 4, Int(0.3 * envRate))
        for k in 0..<bands {
            var e = (0..<nf).map { Double(env[$0 * bands + k]) }
            // centred moving mean over m frames, ends held
            var pre = [Double](repeating: 0, count: nf + 1)
            for i in 0..<nf { pre[i + 1] = pre[i] + e[i] }
            var c = [Double](repeating: 0, count: nf)
            for i in 0..<nf {
                let a = i - h, z = i - h + m
                var s = pre[min(nf, max(0, z))] - pre[min(nf, max(0, a))]
                if a < 0 { s += Double(-a) * e[0] }
                if z > nf { s += Double(z - nf) * e[nf - 1] }
                c[i] = e[i] - s / Double(m)
            }
            e = c
            var r = [Double](repeating: 0, count: nf)
            for i in 1..<nf { r[i] = max(0, e[i] - e[i - 1]) }
            let mean = r.reduce(0, +) / Double(nf)
            let sd = (r.map { ($0 - mean) * ($0 - mean) }.reduce(0, +) / Double(nf)).squareRoot() + 1e-9
            for i in 0..<nf {
                var v = (r[i] - mean) / sd
                if t > 0 {
                    if i < t { v *= 0.5 - 0.5 * cos(Double.pi * Double(i) / Double(t)) }
                    if i >= nf - t { v *= 0.5 - 0.5 * cos(Double.pi * Double(nf - 1 - i) / Double(t)) }
                }
                out[i * bands + k] = Float(v)
            }
        }
        return out
    }

    /// The `count` highest values at least `apart` from each other (indices, highest first); -inf never counts.
    static func peaks(_ v: [Double], apart: Int, count: Int) -> [Int] {
        var w = v, out = [Int]()
        while out.count < count {
            guard let i = w.indices.max(by: { w[$0] < w[$1] }), w[i] > -.infinity else { break }
            out.append(i)
            for k in max(0, i - apart)...min(w.count - 1, i + apart) { w[k] = -.infinity }
        }
        return out
    }

    static func tapered(_ x: [Float], _ n: Int) -> [Float] {
        var y = x
        let t = min(n, x.count / 4)
        guard t > 0 else { return y }
        for i in 0..<t {
            let w = Float(0.5 - 0.5 * cos(Double.pi * Double(i) / Double(t)))
            y[i] *= w; y[x.count - 1 - i] *= w
        }
        return y
    }

    static func energy(_ x: [Float]) -> Double { x.reduce(0.0) { $0 + Double($1 * $1) } / Double(max(1, x.count)) }

    /// A small fixed generator, so the same two clips always give the same answer.
    struct Lcg {
        var s: UInt64
        init(seed: UInt64) { s = seed | 1 }
        mutating func next() -> Double { s = s &* 6364136223846793005 &+ 1442695040888963407; return Double(s >> 11) / Double(1 << 53) }
    }

    /// What the page gets.
    static func json(_ m: Match?) -> [String: Any] {
        guard let m else { return ["ok": false] }
        return ["ok": true, "offset": m.offset, "drift": m.drift, "z": m.z, "second": m.second, "sure": m.sure]
    }
}
