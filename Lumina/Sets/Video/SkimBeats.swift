import Foundation

/// The beat and bar grid of a piece of music (Skim's Reel: shots cut on the beat, a song re-edited at bar or phrase
/// lines). Foundation only (tested on Linux); measured on songs with a known grid by `Tools/videoeval/beats`.
///
/// 1. Onsets: 24 bands' log loudness 100 times a second; how much each rises, summed (and the bass bands alone).
/// 2. Tempo: the beat whose bar of four repeats, with its half bar and the beat itself (autocorrelation of the onsets
///    on a quarter-frame grid), leaning toward 110 bpm. Music built on loops repeats most strongly at the bar, which
///    keeps a dotted rhythm from passing for the beat; a beat twice or half the right one remains possible.
/// 3. Beats: the run of onsets one beat apart that scores best (dynamic programming, after Ellis 2007: the idea only),
///    each beat moved onto its onset's peak and steadied against its neighbours.
/// 4. Downbeats (4/4): of the four places a bar can start, the one where the bass lands and where the sound changes
///    most from the 4 beats before to the 4 after, the biggest changes (an instrument coming in) voting most.
/// 5. Phrases: bar lines where the sound of a bar differs most from the bar before.
///
/// With a learned tracker (`learned`: Beat This!, small, MIT, CPJKU 2024, run by `SkimBeatModel` on the GPU)
/// the beats and downbeats are its own (on 128-band log-mel, `SkimMel`), moved onto the onsets found here when within
/// 35 ms, and the phrases are found here on its bar lines; when its beats come at twice this file's tempo (a click
/// track's eighths) the half on the onsets is kept. Measured on songs it was not trained on: downbeats within a frame
/// 41 % → 63 %. Without the model (not bundled, no GPU, an error) the grid is this file's own.
nonisolated enum SkimBeats {
    /// Frames a second (a hop of 10 ms), the frame, the bands and their span, the tempo range and lean.
    static let frameRate = 100.0
    static let bands = 24
    static let bandSpan = (low: 40.0, high: 10_000.0)
    static let bassTop = 200.0
    static let tempo = (low: 50.0, high: 200.0, lean: 110.0, octaves: 1.0)
    /// How strictly beats keep one tempo (the dynamic programme's penalty).
    static let tight = 100.0

    struct Grid: Equatable {
        var bpm: Double
        /// Seconds from the start of the music.
        var beats: [Double], downbeats: [Double], phrases: [Double]
        /// From the learned tracker (else this file's own).
        var learned = false
    }

    /// The bands' log loudness the grid was found on (for phrases on another grid's bar lines).
    struct Loudness {
        let L: [Double], n: Int, fr: Double, lead: Double
        func frame(_ t: Double) -> Int { min(n - 1, max(0, Int((t * fr - lead).rounded()))) }
    }

    /// The grid of `x` (mono, `rate` samples a second). Nil for under 4 s or silence.
    static func find(_ x: [Float], rate: Double) -> Grid? { analysed(x, rate: rate)?.grid }

    static func analysed(_ x: [Float], rate: Double) -> (grid: Grid, loud: Loudness)? {
        let hop = max(1, Int(rate / frameRate)), win = SkimFFT.size(Int(rate * 0.046))
        let fr = rate / Double(hop)
        guard x.count >= win, Double(x.count) / rate >= 4 else { return nil }
        let n = (x.count - win) / hop + 1
        // 1. band loudness, rises
        let edges = (0...bands).map { bandSpan.low * pow(bandSpan.high / bandSpan.low, Double($0) / Double(bands)) }
        let hz = rate / Double(win)
        let bins = (0..<bands).map { b in (Int((edges[b] / hz).rounded(.up)), min(win / 2, Int((edges[b + 1] / hz).rounded(.up)))) }
        let bass = (0..<bands).map { edges[$0 + 1] <= bassTop }
        let plan = SkimFFT.Plan(win)
        let window = (0..<win).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(win - 1))) }
        var E = [Double](repeating: 0, count: n * bands)
        var re = [Float](repeating: 0, count: win), im = re
        x.withUnsafeBufferPointer { X in
            for f in 0..<n {
                for k in 0..<win { re[k] = X[f * hop + k] * window[k]; im[k] = 0 }
                SkimFFT.transform(&re, &im, plan: plan)
                for (b, (a, z)) in bins.enumerated() {
                    var e = 0.0
                    if a < z { for k in a..<z { e += Double(re[k] * re[k] + im[k] * im[k]) } }
                    E[f * bands + b] = e
                }
            }
        }
        let meanE = E.reduce(0, +) / Double(E.count)
        guard meanE > 1e-20 else { return nil }
        let L = E.map { log1p($0 / meanE * 100) }
        let loud = Loudness(L: L, n: n, fr: fr, lead: Double(win) / 2 / Double(hop))
        var on = [Double](repeating: 0, count: n), bassOn = on
        for f in 1..<n {
            for b in 0..<bands {
                let d = max(0, L[f * bands + b] - L[(f - 1) * bands + b])
                on[f] += d; if bass[b] { bassOn[f] += d }
            }
        }
        let trend = movingMean(on, Int(fr * 0.5))
        on = scaled(zip(on, trend).map { max(0, $0 - $1) })
        // 2. tempo
        let ac = maxFiltered(autocorrelation(on), 1)
        func acv(_ l: Double) -> Double {
            let i = Int(l), f = l - Double(i)
            guard i + 1 < ac.count else { return 0 }
            return ac[i] * (1 - f) + ac[i + 1] * f
        }
        let lags = Array(stride(from: Double(Int(fr * 60 / tempo.high)), to: Double(Int(fr * 60 / tempo.low) + 1), by: 0.25))
        let sc = lags.map { l -> Double in
            let bpm = 60 * fr / l, w = exp(-0.5 * pow(log2(bpm / tempo.lean) / tempo.octaves, 2))
            return (acv(4 * l) + acv(2 * l) + acv(l)) * w
        }
        guard let bi = sc.indices.max(by: { sc[$0] < sc[$1] }), sc[bi] > 0 else { return nil }
        var P = lags[bi]
        if bi > 0, bi < sc.count - 1 {
            let den = sc[bi - 1] - 2 * sc[bi] + sc[bi + 1]
            if den < 0 { P += 0.25 * max(-0.5, min(0.5, 0.5 * (sc[bi - 1] - sc[bi + 1]) / den)) }
        }
        // 3. beats
        var score = on, back = [Int](repeating: -1, count: n)
        for t in 0..<n {
            let lo = max(0, Int((Double(t) - 2 * P).rounded())), hi = Int((Double(t) - P / 2).rounded())
            guard hi > lo else { continue }
            var best = -Double.infinity, bj = -1
            for j in lo..<hi {
                let v = score[j] - tight * pow(log(Double(t - j) / P), 2)
                if v > best { best = v; bj = j }
            }
            score[t] = on[t] + best; back[t] = bj
        }
        var t = max(0, n - Int(P))
        for i in t..<n where score[i] > score[t] { t = i }
        var frames = [Int]()
        while t >= 0 { frames.append(t); t = back[t] }
        frames.reverse()
        let snap = Int((0.02 * fr).rounded())
        var bt = frames.map { b -> Double in
            let a0 = max(0, b - snap), a1 = min(n - 1, b + snap)
            var j = a0
            for i in a0...a1 where on[i] > on[j] { j = i }
            var v = Double(j)
            if j > 0, j < n - 1 {
                let den = on[j - 1] - 2 * on[j] + on[j + 1]
                if den < 0 { v += 0.5 * (on[j - 1] - on[j + 1]) / den }
            }
            return (v + Double(win) / 2 / Double(hop)) / fr
        }
        if bt.count > 8 {
            let raw = bt
            for k in raw.indices {
                let a0 = max(0, k - 4), a1 = min(raw.count - 1, k + 4)
                var sx = 0.0, sy = 0.0, sxx = 0.0, sxy = 0.0
                for i in a0...a1 { let xi = Double(i); sx += xi; sy += raw[i]; sxx += xi * xi; sxy += xi * raw[i] }
                let m = Double(a1 - a0 + 1), slope = (m * sxy - sx * sy) / (m * sxx - sx * sx), icp = (sy - slope * sx) / m
                bt[k] = 0.5 * raw[k] + 0.5 * (slope * Double(k) + icp)
            }
        }
        // 4. downbeats
        let nb = bt.count
        guard nb >= 4 else { return (Grid(bpm: 60 * fr / P, beats: bt, downbeats: [], phrases: []), loud) }
        let fb = bt.map { min(n - 1, max(0, Int(($0 * fr - Double(win) / 2 / Double(hop)).rounded()))) }
        var low = fb.map { f in (max(0, f - 2)...min(n - 1, f + 2)).map { bassOn[$0] }.max() ?? 0 }
        low = scaled(low)
        let C = 4
        var nov = [Double](repeating: 0, count: nb)
        if nb > 2 * C {
            for k in C..<(nb - C) {
                let a = meanRows(L, fb[k - C], fb[k], keep: bass, keepBass: false), b = meanRows(L, fb[k], fb[k + C], keep: bass, keepBass: false)
                nov[k] = zip(a, b).map { ($0 - $1) * ($0 - $1) }.reduce(0, +).squareRoot()
            }
        }
        nov = scaled(nov)
        var ph = (0..<4).map { p -> Double in
            let s = Array(stride(from: p, to: nb, by: 4))
            return (s.map { low[$0] }.reduce(0, +) + s.map { nov[$0] }.reduce(0, +)) / Double(max(1, s.count))
        }
        let K = max(2, Int(Double(nb) / 4 * 0.15))
        var vote = [Double](repeating: 0, count: 4)
        for i in nov.indices.sorted(by: { nov[$0] > nov[$1] }).prefix(K) { vote[i % 4] += nov[i] }
        ph = (0..<4).map { vote[$0] + 0.25 * ph[$0] }
        let p = ph.indices.max { ph[$0] < ph[$1] } ?? 0
        let downs = stride(from: p, to: nb, by: 4).map { bt[$0] }
        let bars = Array(stride(from: p, to: nb - 1, by: 4))
        return (Grid(bpm: 60 * fr / P, beats: bt, downbeats: downs, phrases: phrases(loud, beats: bt, bars: bars)), loud)
    }

    /// 5. Bar lines (indices into `bt`, each but the last followed by the next) where the bar's sound differs most from
    /// the bar before; the first bar line always.
    static func phrases(_ s: Loudness, beats bt: [Double], bars: [Int]) -> [Double] {
        let nb = bt.count
        guard !bars.isEmpty else { return [] }
        let all = [Bool](repeating: false, count: bands)
        let bs = bars.indices.map { i -> [Double] in
            let k = bars[i], end = i + 1 < bars.count ? bars[i + 1] : min(k + 4, nb - 1)
            return meanRows(s.L, s.frame(bt[k]), s.frame(bt[end]), keep: all, keepBass: false)
        }
        var bn = [Double](repeating: 0, count: bars.count)
        for k in 1..<max(1, bars.count) { bn[k] = zip(bs[k], bs[k - 1]).map { ($0 - $1) * ($0 - $1) }.reduce(0, +).squareRoot() }
        let med = median(bn), mad = median(bn.map { abs($0 - med) }) * 1.4826 + 1e-9
        var out = [bt[bars[0]]]
        for k in 1..<bars.count where bn[k] > med + mad && bn[k] >= bn[k - 1] && (k + 1 >= bn.count || bn[k] >= bn[k + 1]) { out.append(bt[bars[k]]) }
        return out
    }

    // MARK: the learned tracker

    /// One chunk through the learned tracker: `chunk` frames × `SkimMel.bands` of log-mel in (row-major, frame then
    /// band), each frame's beat and downbeat logits out. Nil when it can't run.
    typealias Model = (_ spect: [Float]) -> (beat: [Float], downbeat: [Float])?
    static let chunk = 1500, border = 6
    /// A learned beat moves onto this file's onset-snapped beat when one is this near (seconds).
    static let snapTo = 0.035

    /// The grid of `x` (mono, 22 050 Hz) from the learned tracker, on this file's onsets, with its phrases; this file's
    /// own grid when `model` is nil or fails. Nil for under 4 s or silence.
    static func learned(_ x: [Float], rate: Double, model: Model?) -> Grid? { rows(x, rate: rate, model: model)?.grid }

    /// Every beat row of one song, so the page can show where they disagree: this file's own grid (`skim`), the learned
    /// tracker's own beats and downbeats as it gives them (`beatthis`: not snapped, no tempo guard; nil when it didn't
    /// run) and the grid made of both (`grid`, what `learned` answers).
    struct Rows {
        var skim: Grid
        var beatthis: (beats: [Double], downbeats: [Double])?
        var grid: Grid
    }

    static func rows(_ x: [Float], rate: Double, model: Model?) -> Rows? {
        guard let dsp = analysed(x, rate: rate) else { return nil }
        let own = Rows(skim: dsp.grid, beatthis: nil, grid: dsp.grid)
        guard let model, rate == SkimMel.rate else { return own }
        let s = SkimMel.spect(x)
        guard s.frames > 2 * border, let lg = logits(s.values, frames: s.frames, model: model) else { return own }
        let raw = peaks(lg.beat)
        guard raw.count >= 4 else { return own }
        let onsets = dsp.grid.beats
        func snap(_ t: Double) -> Double {
            guard let j = onsets.indices.min(by: { abs(onsets[$0] - t) < abs(onsets[$1] - t) }) else { return t }
            return abs(onsets[j] - t) <= snapTo ? onsets[j] : t
        }
        let beats = raw.map(snap)
        // a downbeat is the beat nearest it
        var downIdx = Set<Int>()
        for d in peaks(lg.downbeat) { if let j = raw.indices.min(by: { abs(raw[$0] - d) < abs(raw[$1] - d) }) { downIdx.insert(j) } }
        let bars = downIdx.sorted()
        let phr = phrases(dsp.loud, beats: beats, bars: bars.filter { $0 < beats.count - 1 })
        var kept = beats
        // At twice this file's tempo (a click track's eighths), keep the half of the beats that lands on its onsets.
        func period(_ b: [Double]) -> Double { median(zip(b.dropFirst(), b).map { $0 - $1 }.filter { $0 > 0 }) }
        let q = period(beats) * dsp.grid.bpm / 60
        if beats.count > 8, q > 0.465, q < 0.535 {
            func on(_ half: Int) -> Int {
                stride(from: half, to: beats.count, by: 2).filter { i in onsets.contains { abs($0 - beats[i]) <= snapTo } }.count
            }
            let half = on(1) > on(0) ? 1 : 0
            kept = stride(from: half, to: beats.count, by: 2).map { beats[$0] }
        }
        return Rows(skim: dsp.grid, beatthis: (raw, bars.map { raw[$0] }),
                    grid: Grid(bpm: 60 / max(1e-3, period(kept)), beats: kept, downbeats: bars.map { beats[$0] }, phrases: phr, learned: true))
    }

    /// The song's logits, chunked as Beat This! does: chunks overlapping by `border`, the first and last padded with
    /// silence, the last moved back to end at the song's end, each frame from the first chunk that keeps it.
    static func logits(_ spect: [Float], frames n: Int, model: Model) -> (beat: [Float], downbeat: [Float])? {
        let B = SkimMel.bands
        var starts = Array(stride(from: -border, to: n - border, by: chunk - 2 * border))
        if n > chunk - 2 * border { starts[starts.count - 1] = n - (chunk - border) }
        var beat = [Float](repeating: -1000, count: n), down = beat
        var input = [Float](repeating: 0, count: chunk * B)
        for s in starts.reversed() {
            for f in 0..<chunk {
                let g = s + f
                for b in 0..<B { input[f * B + b] = g >= 0 && g < n ? spect[g * B + b] : 0 }
            }
            guard let out = model(input), out.beat.count == chunk, out.downbeat.count == chunk else { return nil }
            for f in border..<(chunk - border) where s + f >= 0 && s + f < n { beat[s + f] = out.beat[f]; down[s + f] = out.downbeat[f] }
        }
        return (beat, down)
    }

    /// Seconds of the frames whose logit is above 0 and the most within 3 frames, neighbours merged (Beat This!'s
    /// minimal post-processing).
    static func peaks(_ v: [Float]) -> [Double] {
        let n = v.count
        var frames = [Int]()
        for i in 0..<n where v[i] > 0 {
            var top = true
            for j in max(0, i - 3)...min(n - 1, i + 3) where v[j] > v[i] { top = false; break }
            if top { frames.append(i) }
        }
        var out = [Double]()
        guard var p = frames.first.map(Double.init) else { return out }
        var c = 1.0
        for f in frames.dropFirst() {
            if Double(f) - p <= 1 { c += 1; p += (Double(f) - p) / c } else { out.append(p); p = Double(f); c = 1 }
        }
        out.append(p)
        return out.map { $0 / SkimMel.fps }
    }

    /// The JSON the page gets.
    static func json(_ g: Grid?) -> [String: Any] {
        guard let g else { return ["ok": false] }
        func r(_ v: [Double]) -> [Double] { v.map { ($0 * 1000).rounded() / 1000 } }
        return ["ok": true, "bpm": (g.bpm * 100).rounded() / 100, "beats": r(g.beats), "downbeats": r(g.downbeats), "phrases": r(g.phrases), "learned": g.learned]
    }

    // MARK: helpers

    static func movingMean(_ v: [Double], _ m: Int) -> [Double] {
        let n = v.count, h = m / 2
        guard n > 0, m > 1 else { return v }
        var pre = [Double](repeating: 0, count: n + 1)
        for i in 0..<n { pre[i + 1] = pre[i] + v[i] }
        return (0..<n).map { i in
            let a = i - h, z = i - h + m
            var s = pre[min(n, max(0, z))] - pre[min(n, max(0, a))]
            if a < 0 { s += Double(-a) * v[0] }
            if z > n { s += Double(z - n) * v[n - 1] }
            return s / Double(m)
        }
    }

    /// Divided by its spread (not centred).
    static func scaled(_ v: [Double]) -> [Double] {
        let mean = v.reduce(0, +) / Double(max(1, v.count))
        let sd = (v.map { ($0 - mean) * ($0 - mean) }.reduce(0, +) / Double(max(1, v.count))).squareRoot()
        return v.map { $0 / (sd + 1e-9) }
    }

    /// ac[l] = Σ v[i] v[i + l] / (n − l), by FFT.
    static func autocorrelation(_ v: [Double]) -> [Double] {
        let n = v.count, N = SkimFFT.size(2 * n)
        let f = v.map { Float($0) }
        let s = f.withUnsafeBufferPointer { p in SkimFFT.two(p, p, n: N) }
        let pr = s.xr.indices.map { s.xr[$0] * s.xr[$0] + s.xi[$0] * s.xi[$0] }
        let c = SkimFFT.real(pr, [Float](repeating: 0, count: N))
        return (0..<n).map { Double(c[$0]) / Double(n - $0) }
    }

    static func maxFiltered(_ v: [Double], _ r: Int) -> [Double] {
        v.indices.map { i in (max(0, i - r)...min(v.count - 1, i + r)).map { v[$0] }.max() ?? v[i] }
    }

    /// The mean over frames f0 ..< f1 of each band whose `keep` is `keepBass` (all bands when none match).
    static func meanRows(_ L: [Double], _ f0: Int, _ f1: Int, keep: [Bool], keepBass: Bool) -> [Double] {
        let cols = (0..<bands).filter { keep[$0] == keepBass }
        guard f1 > f0 else { return cols.map { L[f0 * bands + $0] } }
        return cols.map { b in (f0..<f1).map { L[$0 * bands + b] }.reduce(0, +) / Double(f1 - f0) }
    }

    static func median(_ v: [Double]) -> Double {
        guard !v.isEmpty else { return 0 }
        let s = v.sorted(); return s.count % 2 == 1 ? s[s.count / 2] : (s[s.count / 2 - 1] + s[s.count / 2]) / 2
    }
}
