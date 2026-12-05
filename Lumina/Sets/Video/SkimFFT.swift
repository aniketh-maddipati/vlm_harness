import Foundation

/// A plain radix-2 FFT for Skim's sound work (sound sync, beats). Foundation only (tested on Linux), Float data with
/// Double twiddles, split real and imaginary arrays. Sizes are powers of two.
nonisolated enum SkimFFT {
    /// The smallest power of two ≥ n.
    static func size(_ n: Int) -> Int { var s = 1; while s < n { s <<= 1 }; return s }

    /// The twiddles of one size, made once and reused (`Plan(n)`).
    struct Plan: Sendable {
        let n: Int
        let wr: [Float], wi: [Float]
        init(_ n: Int) {
            precondition(n > 0 && n & (n - 1) == 0, "SkimFFT: size must be a power of two")
            self.n = n
            wr = (0..<max(1, n / 2)).map { Float(cos(-2 * Double.pi * Double($0) / Double(n))) }
            wi = (0..<max(1, n / 2)).map { Float(sin(-2 * Double.pi * Double($0) / Double(n))) }
        }
    }

    /// In place: `re`/`im` (count n, a power of two) become their DFT; `inverse` computes the unscaled inverse.
    static func transform(_ re: inout [Float], _ im: inout [Float], inverse: Bool = false, plan: Plan? = nil) {
        let n = re.count
        precondition(n == im.count && n > 0 && n & (n - 1) == 0, "SkimFFT: size must be a power of two")
        if n == 1 { return }
        let p = plan?.n == n ? plan! : Plan(n)
        let sign: Float = inverse ? -1 : 1
        re.withUnsafeMutableBufferPointer { R in
            im.withUnsafeMutableBufferPointer { I in
                p.wr.withUnsafeBufferPointer { WR in
                    p.wi.withUnsafeBufferPointer { WI in
                        let r = R.baseAddress!, i = I.baseAddress!, wr = WR.baseAddress!, wi = WI.baseAddress!
                        var j = 0
                        for k in 0..<(n - 1) {
                            if k < j { swap(&r[k], &r[j]); swap(&i[k], &i[j]) }
                            var m = n >> 1
                            while m >= 1 && j & m != 0 { j ^= m; m >>= 1 }
                            j |= m
                        }
                        var len = 2
                        while len <= n {
                            let half = len >> 1, stride = n / len
                            var s = 0
                            while s < n {
                                var t = 0
                                for k in 0..<half {
                                    let c = wr[t], sn = sign * wi[t]
                                    let pp = s + k, q = pp + half
                                    let tr = r[q] * c - i[q] * sn, ti = r[q] * sn + i[q] * c
                                    r[q] = r[pp] - tr; i[q] = i[pp] - ti
                                    r[pp] += tr; i[pp] += ti
                                    t += stride
                                }
                                s += len
                            }
                            len <<= 1
                        }
                    }
                }
            }
        }
    }

    /// The spectra of two real signals of one size n (zero-padded), from one complex transform: (Xre, Xim, Yre, Yim),
    /// each of n bins.
    static func two(_ x: UnsafeBufferPointer<Float>, _ y: UnsafeBufferPointer<Float>, n: Int) -> (xr: [Float], xi: [Float], yr: [Float], yi: [Float]) {
        var re = [Float](repeating: 0, count: n), im = [Float](repeating: 0, count: n)
        for k in 0..<min(n, x.count) { re[k] = x[k] }
        for k in 0..<min(n, y.count) { im[k] = y[k] }
        transform(&re, &im)
        var xr = [Float](repeating: 0, count: n), xi = xr, yr = xr, yi = xr
        for k in 0..<n {
            let m = (n - k) & (n - 1)
            // X = (Z[k] + conj Z[n−k]) / 2, Y = (Z[k] − conj Z[n−k]) / 2i
            xr[k] = 0.5 * (re[k] + re[m]); xi[k] = 0.5 * (im[k] - im[m])
            yr[k] = 0.5 * (im[k] + im[m]); yi[k] = -0.5 * (re[k] - re[m])
        }
        return (xr, xi, yr, yi)
    }

    /// The real signal whose spectrum is (re, im) (n bins, Hermitian), inverse-transformed at `up` × the size (the
    /// spectrum zero-padded: the signal at `up` × the rate), scaled so `up` = 1 gives back what `two` was given.
    static func real(_ re: [Float], _ im: [Float], up: Int = 1) -> [Float] {
        let n = re.count, N = n * up
        var r = [Float](repeating: 0, count: N), i = [Float](repeating: 0, count: N)
        let h = n / 2
        for k in 0..<h { r[k] = re[k]; i[k] = im[k] }
        for k in (h + 1)..<n { r[N - (n - k)] = re[k]; i[N - (n - k)] = im[k] }
        if up > 1 { r[h] = re[h] / 2; i[h] = im[h] / 2; r[N - h] = re[h] / 2; i[N - h] = -im[h] / 2 } else { r[h] = re[h]; i[h] = im[h] }
        transform(&r, &i, inverse: true)
        let s = Float(up) / Float(N)
        for k in 0..<N { r[k] *= s }
        return r
    }
}
