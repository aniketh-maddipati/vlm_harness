import Foundation

/// A clip's **signal tracks** and the **spans** made from them, the parts that are plain maths. The Mac reads a clip
/// once (`SkimSignals`: the picture at `edge` px, the sound at `audioRate` Hz) and hands each decoded frame and each
/// block of sound to a `Builder`; the result is a few small arrays at `rate` samples a second that the page can draw
/// under a clip at any zoom, and the runs (steady, pan, shake, soft; voice) that in and out points are picked from.
///
/// Every number is a measurement, never a verdict. Units do not depend on the picture's size (motion is in frame widths
/// a second), and every clip carries the camera it came from, because a phone and a Sony body measure differently: the
/// phone sharpens and stabilises in the camera, so `soft` is judged against that camera's own median, never the
/// shoot's. Foundation only: it runs in the Linux Swift sandbox too.
nonisolated enum SkimTracks {
    /// Samples per second in every track, the long edge the picture is read at, and the sound's rate.
    static let rate = 8.0
    static let edge = 256
    static let audioRate = 16_000.0
    /// The coarse picture motion is searched on (its width), how far in its pixels each way, and the fine one the
    /// search is refined on (a whole multiple of the coarse width).
    static let coarseWidth = 64
    static let coarseReach = 6
    static let fineWidth = 128
    /// Bumped when a measure changes, so tracks saved by an older build are read again.
    static let version = 1

    // MARK: The camera

    struct Camera: Codable, Equatable, Hashable, Sendable {
        enum Kind: String, Codable, Sendable { case phone, sony, other }
        var make: String
        var model: String
        var kind: Kind

        /// From the file's make and model (QuickTime metadata, or a Sony sidecar's `modelName`). Sony bodies name
        /// themselves `ILCE-…`, `ILME-…`, `DSC-…` or `ZV-…` and often leave the make out.
        static func from(make: String?, model: String?) -> Camera {
            let mk = (make ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let md = (model ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let m = mk.lowercased(), d = md.uppercased()
            let kind: Kind
            if m.hasPrefix("apple") || d.hasPrefix("IPHONE") || m.hasPrefix("google") || m.hasPrefix("samsung") { kind = .phone }
            else if m.hasPrefix("sony") || ["ILCE-", "ILME-", "DSC-", "ZV-", "FX"].contains(where: { d.hasPrefix($0) }) { kind = .sony }
            else { kind = .other }
            return Camera(make: mk.isEmpty && kind == .sony ? "Sony" : mk, model: md, kind: kind)
        }

        /// What the measures are grouped by: one body, so two phones or two Sonys are judged apart.
        var key: String { "\(kind.rawValue):\(model)" }
    }

    /// The body named in a Sony `M01.XML` sidecar (`<Device manufacturer="Sony" modelName="ILCE-7M3" …/>`), at most
    /// 64 characters of letters, digits, spaces and dashes.
    static func sidecarModel(_ xml: String) -> String? {
        guard let r = xml.range(of: #"modelName\s*=\s*"([A-Za-z0-9 \-]{1,64})""#, options: .regularExpression) else { return nil }
        let m = xml[r], q = m.firstIndex(of: "\"")!
        return String(m[m.index(after: q)..<m.index(before: m.endIndex)])
    }

    // MARK: The tracks

    /// One clip's tracks, all `rate` samples a second from the clip's start; a sample with nothing measured is nil.
    struct Tracks: Codable, Equatable, Sendable {
        var v = SkimTracks.version
        var camera: Camera
        var rate = SkimTracks.rate
        /// The clip's length, seconds, and its frame rate as read.
        var dur: Double
        var fps: Double
        /// Detail: the variance of the Laplacian in the sharpest of the frame's 4 × 4 regions (a subject sharp
        /// against a soft background still reads sharp), on 0 … 255 code values at `edge` px.
        var sharp: [Float?] = []
        /// Mean code value 0 … 1, the share at the top (≥ 250 of 255) and at the bottom (≤ 5). Code values, not scene
        /// light: a log or HLG clip reads lifted, so compare a clip with itself or with its own camera.
        var luma: [Float?] = []
        var clip: [Float?] = []
        var crush: [Float?] = []
        /// Camera motion, frame widths a second: `pan` the smooth part, `shake` the jitter around it.
        var pan: [Float?] = []
        var shake: [Float?] = []
        /// Sound level, dBFS (RMS), and the level in the speech band (300 – 3,400 Hz) alone.
        var loud: [Float?] = []
        var voice: [Float?] = []

        var count: Int { sharp.count }
    }

    // MARK: Measures on one picture

    /// The sharpest region's Laplacian variance, in a `w × h` luma plane (one byte a pixel, `stride` bytes a row).
    static func sharpness(_ y: UnsafeBufferPointer<UInt8>, w: Int, h: Int, stride: Int, grid: Int = 4) -> Float? {
        guard w >= 3 * grid, h >= 3 * grid else { return nil }
        var sum = [Double](repeating: 0, count: grid * grid), sq = sum, n = sum
        for r in 1..<(h - 1) {
            let gy = min(grid - 1, r * grid / h), row = r * stride
            for c in 1..<(w - 1) {
                let i = row + c
                let l = 4 * Int(y[i]) - Int(y[i - 1]) - Int(y[i + 1]) - Int(y[i - stride]) - Int(y[i + stride])
                let g = gy * grid + min(grid - 1, c * grid / w), v = Double(l)
                sum[g] += v; sq[g] += v * v; n[g] += 1
            }
        }
        var best = 0.0
        for g in 0..<(grid * grid) where n[g] > 0 {
            let m = sum[g] / n[g]
            best = max(best, sq[g] / n[g] - m * m)
        }
        return Float(best)
    }

    /// Mean code value 0 … 1 and the shares at the top and the bottom.
    static func levels(_ y: UnsafeBufferPointer<UInt8>, w: Int, h: Int, stride: Int) -> (luma: Float, clip: Float, crush: Float)? {
        guard w > 0, h > 0 else { return nil }
        var sum = 0, hi = 0, lo = 0
        for r in 0..<h {
            let row = r * stride
            for c in 0..<w {
                let v = Int(y[row + c]); sum += v
                if v >= 250 { hi += 1 } else if v <= 5 { lo += 1 }
            }
        }
        let n = Float(w * h)
        return (Float(sum) / n / 255, Float(hi) / n, Float(lo) / n)
    }

    /// A small grey picture: the luma plane averaged down to `width` columns (rows keep the aspect).
    struct Small: Equatable, Sendable {
        var w: Int, h: Int
        var px: [Float]
    }

    static func small(_ y: UnsafeBufferPointer<UInt8>, w: Int, h: Int, stride: Int, width: Int = coarseWidth) -> Small? {
        guard w >= width, h > 0 else { return nil }
        let sw = width, sh = max(1, Int((Double(h) * Double(width) / Double(w)).rounded()))
        var px = [Float](repeating: 0, count: sw * sh), n = [Float](repeating: 0, count: sw * sh)
        for r in 0..<h {
            let sr = min(sh - 1, r * sh / h), row = r * stride
            for c in 0..<w {
                let i = sr * sw + min(sw - 1, c * sw / w)
                px[i] += Float(y[row + c]); n[i] += 1
            }
        }
        for i in px.indices where n[i] > 0 { px[i] /= n[i] }
        return Small(w: sw, h: sh, px: px)
    }

    /// The mean absolute difference between `a` and `b` moved by (`dx`, `dy`), over their overlap.
    static func error(_ a: Small, _ b: Small, dx: Int, dy: Int) -> Float? {
        var e: Float = 0, n = 0
        let r0 = max(0, -dy), r1 = min(a.h, a.h - dy), c0 = max(0, -dx), c1 = min(a.w, a.w - dx)
        guard r0 < r1, c0 < c1 else { return nil }
        for r in r0..<r1 {
            let ra = r * a.w, rb = (r + dy) * b.w + dx
            for c in c0..<c1 { e += abs(a.px[ra + c] - b.px[rb + c]) }
            n += c1 - c0
        }
        return n > 0 ? e / Float(n) : nil
    }

    /// The whole-pixel shift around (`cx`, `cy`), `reach` each way, with the least error, and the errors around it.
    static func search(_ a: Small, _ b: Small, cx: Int, cy: Int, reach: Int) -> (dx: Int, dy: Int, e: Float, still: Float?, grid: [Int: Float])? {
        var best: (Int, Int, Float)?, grid: [Int: Float] = [:]
        for dy in (cy - reach)...(cy + reach) {
            for dx in (cx - reach)...(cx + reach) {
                guard abs(dx) < a.w / 3, abs(dy) < a.h / 3, let e = error(a, b, dx: dx, dy: dy) else { continue }
                grid[dy * 10_000 + dx] = e
                if best == nil || e < best!.2 { best = (dx, dy, e) }
            }
        }
        guard let best else { return nil }
        return (best.0, best.1, best.2, grid[0], grid)
    }

    /// How far the picture moved from one frame to the next, in pixels of the fine picture, to a tenth of a pixel or
    /// so: searched on the coarse pictures (`coarseReach` each way), refined on the fine ones, then a parabola
    /// through the error on each side of the best shift. Nil when the pictures differ in size or are flat (a sky, a
    /// wall: nothing to hold on to).
    static func shift(coarse a: Small, _ b: Small, fine fa: Small, _ fb: Small, reach: Int = coarseReach) -> (dx: Double, dy: Double)? {
        guard a.w == b.w, a.h == b.h, fa.w == fb.w, fa.h == fb.h, a.w > 2 * reach, a.h > 2 * reach, fa.w >= a.w else { return nil }
        let spread = deviation(a.px)
        guard spread >= 2, let c = search(a, b, cx: 0, cy: 0, reach: reach) else { return nil }
        let k = fa.w / a.w
        guard let f = search(fa, fb, cx: c.dx * k, cy: c.dy * k, reach: k) else { return nil }
        func vertex(_ l: Float?, _ m: Float, _ r: Float?) -> Double {
            guard let l, let r else { return 0 }
            let d = l - 2 * m + r
            return d > 1e-6 ? Double(max(-0.5, min(0.5, (l - r) / (2 * d)))) : 0
        }
        let x = Double(f.dx) + vertex(f.grid[f.dy * 10_000 + f.dx - 1], f.e, f.grid[f.dy * 10_000 + f.dx + 1])
        let y = Double(f.dy) + vertex(f.grid[(f.dy - 1) * 10_000 + f.dx], f.e, f.grid[(f.dy + 1) * 10_000 + f.dx])
        return (x, y)
    }

    /// A small picture halved (box filter) until it is `width` wide; nil unless `width` divides into it by a power of two.
    static func down(_ s: Small, to width: Int) -> Small? {
        var cur = s
        while cur.w > width {
            guard cur.w % 2 == 0 else { return nil }
            let w = cur.w / 2, h = max(1, cur.h / 2)
            var px = [Float](repeating: 0, count: w * h)
            for r in 0..<h { for c in 0..<w {
                let r2 = min(cur.h - 1, 2 * r + 1)
                px[r * w + c] = (cur.px[2 * r * cur.w + 2 * c] + cur.px[2 * r * cur.w + 2 * c + 1] + cur.px[r2 * cur.w + 2 * c] + cur.px[r2 * cur.w + 2 * c + 1]) / 4
            } }
            cur = Small(w: w, h: h, px: px)
        }
        return cur.w == width ? cur : nil
    }

    static func deviation(_ v: [Float]) -> Float {
        guard !v.isEmpty else { return 0 }
        let m = v.reduce(0, +) / Float(v.count)
        return (v.reduce(0) { $0 + ($1 - m) * ($1 - m) } / Float(v.count)).squareRoot()
    }

    // MARK: Pan and shake

    /// Per-frame velocities (frame widths a second, nil where none was read) into `pan` (the speed of the motion
    /// smoothed over `smooth` seconds) and `shake` (the RMS of what the smoothing leaves), per bin of `perBin` frames.
    static func panShake(vx: [Double?], vy: [Double?], fps: Double, perBin: Double, bins: Int, smooth: Double = 0.5) -> (pan: [Float?], shake: [Float?]) {
        let n = min(vx.count, vy.count)
        guard n > 0, fps > 0, perBin > 0, bins > 0 else { return (Array(repeating: nil, count: max(0, bins)), Array(repeating: nil, count: max(0, bins))) }
        let half = max(1, Int((smooth * fps / 2).rounded()))
        var sx = [Double?](repeating: nil, count: n), sy = sx
        for i in 0..<n {
            var ax = 0.0, ay = 0.0, k = 0.0
            for j in max(0, i - half)...min(n - 1, i + half) { if let x = vx[j], let y = vy[j] { ax += x; ay += y; k += 1 } }
            if k > 0 { sx[i] = ax / k; sy[i] = ay / k }
        }
        var pan = [Float?](repeating: nil, count: bins), shake = pan
        for b in 0..<bins {
            let lo = Int((Double(b) * perBin).rounded()), hi = min(n, Int((Double(b + 1) * perBin).rounded()))
            guard lo < hi else { continue }
            var p = 0.0, s = 0.0, k = 0.0
            for i in lo..<hi {
                guard let x = vx[i], let y = vy[i], let mx = sx[i], let my = sy[i] else { continue }
                p += (mx * mx + my * my).squareRoot()
                s += (x - mx) * (x - mx) + (y - my) * (y - my)
                k += 1
            }
            if k > 0 { pan[b] = Float(p / k); shake[b] = Float((s / k).squareRoot()) }
        }
        return (pan, shake)
    }

    // MARK: Sound

    /// A two-pole filter (RBJ cookbook), run sample by sample.
    struct Biquad: Sendable {
        var b0, b1, b2, a1, a2: Double
        var x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0
        static func highpass(_ f: Double, rate: Double, q: Double = 0.707) -> Biquad {
            let w = 2 * Double.pi * f / rate, c = cos(w), al = sin(w) / (2 * q), a0 = 1 + al
            return Biquad(b0: (1 + c) / 2 / a0, b1: -(1 + c) / a0, b2: (1 + c) / 2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0)
        }
        static func lowpass(_ f: Double, rate: Double, q: Double = 0.707) -> Biquad {
            let w = 2 * Double.pi * f / rate, c = cos(w), al = sin(w) / (2 * q), a0 = 1 + al
            return Biquad(b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0)
        }
        mutating func step(_ x: Double) -> Double {
            let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
            x2 = x1; x1 = x; y2 = y1; y1 = y
            return y
        }
    }

    static func dB(_ meanSquare: Double) -> Float { Float(max(-100, 10 * log10(max(meanSquare, 1e-10)))) }

    // MARK: Building a clip's tracks

    /// Fed by the reader, frame by frame and block by block of sound, then `finish`ed. Holds only the last small
    /// picture and the per-frame motion, never frames.
    struct Builder: Sendable {
        let camera: Camera
        let fps: Double
        let dur: Double
        let bins: Int
        private var sharp: [Float?], luma: [Float?], clip: [Float?], crush: [Float?], loud: [Float?], voice: [Float?]
        private var vx: [Double?] = [], vy: [Double?] = []
        private var last: (coarse: Small, fine: Small)?
        private var lastT: Double?
        private var hp = Biquad.highpass(300, rate: SkimTracks.audioRate), lp = Biquad.lowpass(3400, rate: SkimTracks.audioRate)
        private var audioAt = 0, sq = [Double](), vsq = [Double](), sn = [Double]()

        init(camera: Camera, fps: Double, dur: Double) {
            self.camera = camera; self.fps = fps > 0 ? fps : 30; self.dur = max(0, dur)
            bins = max(1, Int((self.dur * SkimTracks.rate).rounded(.up)))
            sharp = Array(repeating: nil, count: bins); luma = sharp; clip = sharp; crush = sharp; loud = sharp; voice = sharp
            sq = Array(repeating: 0, count: bins); vsq = sq; sn = sq
        }

        func bin(_ t: Double) -> Int { min(bins - 1, max(0, Int(t * SkimTracks.rate))) }

        /// Whether a frame at `t` is the first of its bin, so the full measures are worth taking on it.
        func wantsFull(at t: Double) -> Bool { sharp[bin(t)] == nil }

        /// One decoded frame at `t` seconds: its luma plane. Motion on every frame, the rest once a bin.
        mutating func frame(at t: Double, y: UnsafeBufferPointer<UInt8>, w: Int, h: Int, stride: Int) {
            let b = bin(t)
            if sharp[b] == nil {
                sharp[b] = SkimTracks.sharpness(y, w: w, h: h, stride: stride)
                if let l = SkimTracks.levels(y, w: w, h: h, stride: stride) { luma[b] = l.luma; clip[b] = l.clip; crush[b] = l.crush }
            }
            let fine = SkimTracks.small(y, w: w, h: h, stride: stride, width: SkimTracks.fineWidth)
            let pair = fine.flatMap { f in SkimTracks.down(f, to: SkimTracks.coarseWidth).map { (coarse: $0, fine: f) } }
            var mx: Double?, my: Double?
            if let p = pair, let a = last, let lt = lastT, t > lt, let d = SkimTracks.shift(coarse: a.coarse, p.coarse, fine: a.fine, p.fine) {
                let dt = t - lt
                mx = d.dx / Double(p.fine.w) / dt
                my = d.dy / Double(p.fine.w) / dt
            }
            // The first frame has no motion of its own.
            if last != nil { vx.append(mx); vy.append(my) }
            last = pair; lastT = t
        }

        /// Mono samples at `audioRate`, in order from the clip's start.
        mutating func sound(_ s: UnsafeBufferPointer<Float>) {
            for x in s {
                let b = min(bins - 1, Int(Double(audioAt) / SkimTracks.audioRate * SkimTracks.rate))
                let v = Double(x), f = lp.step(hp.step(v))
                sq[b] += v * v; vsq[b] += f * f; sn[b] += 1
                audioAt += 1
            }
        }

        func finish() -> Tracks {
            let perBin = fps / SkimTracks.rate
            let ps = SkimTracks.panShake(vx: vx, vy: vy, fps: fps, perBin: perBin, bins: bins)
            var loud = self.loud, voice = self.voice
            for b in 0..<bins where sn[b] > 0 { loud[b] = SkimTracks.dB(sq[b] / sn[b]); voice[b] = SkimTracks.dB(vsq[b] / sn[b]) }
            return Tracks(camera: camera, dur: dur, fps: fps, sharp: sharp, luma: luma, clip: clip, crush: crush,
                          pan: ps.pan, shake: ps.shake, loud: loud, voice: voice)
        }
    }

    // MARK: Spans

    struct Span: Codable, Equatable, Sendable {
        enum Kind: String, Codable, Sendable { case steady, pan, shake, soft, voice }
        var kind: Kind
        /// Seconds from the clip's start.
        var from: Double
        var to: Double
        var length: Double { to - from }
    }

    /// The lines a sample must pass to count as one kind. Starting values, to be tuned on real shoots the way
    /// `VideoPolicy.Lines` is.
    struct Lines: Equatable, Sendable {
        /// Jitter at or past this, frame widths a second.
        var shake = 0.15
        /// Smooth motion at or past this (a frame's width in four seconds), when the jitter is under its line.
        var pan = 0.25
        /// Detail under this share of the camera's own median.
        var softBelowMedian = 0.35
        /// The speech band this many dB over the clip's own quiet (its 20th percentile).
        var voiceOverFloor: Float = 12
        /// Runs shorter than this are folded into a neighbour.
        var shortest = 0.5
    }
    static let lines = Lines()

    /// The detail `soft` is judged against, per camera: the median of each clip's own median, so one long clip
    /// (a camera left running in a bag) has one vote, not one per sample.
    static func medianSharp(_ clips: [Tracks]) -> [String: Float] {
        var by: [String: [Float]] = [:]
        for t in clips {
            let v = t.sharp.compactMap { $0 }
            if !v.isEmpty { by[t.camera.key, default: []].append(median(v)) }
        }
        return by.compactMapValues { v in v.isEmpty ? nil : median(v) }
    }

    static func median(_ v: [Float]) -> Float {
        let s = v.sorted(), n = s.count
        return n % 2 == 1 ? s[n / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
    }

    /// The picture runs of a clip: each sample is soft, shake, pan or steady (in that order of precedence), a lone
    /// sample unlike both neighbours takes theirs, and runs shorter than `shortest` join the longer neighbour.
    /// Samples with nothing measured carry the run before them. `medianSharp` nil: soft is not judged.
    static func picture(_ t: Tracks, medianSharp: Float?, lines: Lines = lines) -> [Span] {
        let n = t.count
        guard n > 0 else { return [] }
        var kinds = [Span.Kind?](repeating: nil, count: n)
        for i in 0..<n {
            if let s = at(t.sharp, i), let m = medianSharp, m > 0, s < m * Float(lines.softBelowMedian) { kinds[i] = .soft }
            else if let s = at(t.shake, i), Double(s) >= lines.shake { kinds[i] = .shake }
            else if let p = at(t.pan, i), Double(p) >= lines.pan { kinds[i] = .pan }
            else if at(t.sharp, i) != nil || at(t.pan, i) != nil { kinds[i] = .steady }
        }
        return runs(fill(kinds), rate: t.rate, dur: t.dur, shortest: lines.shortest)
    }

    /// The runs where the speech band stands clear of the clip's own quiet.
    static func sound(_ t: Tracks, lines: Lines = lines) -> [Span] {
        let v = t.voice.compactMap { $0 }
        guard v.count >= 4 else { return [] }
        let s = v.sorted(), floor = s[Int(Double(s.count - 1) * 0.2)]
        let on: [Span.Kind?] = t.voice.map { x in x.map { $0 >= floor + lines.voiceOverFloor ? .voice : .steady } ?? nil }
        return runs(fill(on), rate: t.rate, dur: t.dur, shortest: lines.shortest).filter { $0.kind == .voice }
    }

    static func at(_ a: [Float?], _ i: Int) -> Float? { i < a.count ? a[i] : nil }

    /// Gaps take the kind before them (the first ones the first kind found); a lone sample between two of the same
    /// kind takes theirs.
    static func fill(_ k: [Span.Kind?]) -> [Span.Kind] {
        guard let first = k.first(where: { $0 != nil }) ?? nil else { return [] }
        var out: [Span.Kind] = [], cur = first
        for x in k { if let x { cur = x }; out.append(cur) }
        if out.count >= 3 { for i in 1..<(out.count - 1) where out[i - 1] == out[i + 1] && out[i] != out[i - 1] { out[i] = out[i - 1] } }
        return out
    }

    static func runs(_ k: [Span.Kind], rate: Double, dur: Double, shortest: Double) -> [Span] {
        guard !k.isEmpty else { return [] }
        var spans: [Span] = []
        var start = 0
        for i in 1...k.count where i == k.count || k[i] != k[start] {
            spans.append(Span(kind: k[start], from: Double(start) / rate, to: min(dur, Double(i) / rate)))
            start = i
        }
        // Fold short runs into the longer neighbour, shortest first, until none is left or one run remains.
        while spans.count > 1, let i = spans.indices.filter({ spans[$0].length < shortest }).min(by: { spans[$0].length < spans[$1].length }) {
            let left = i > 0 ? spans[i - 1].length : -1, right = i < spans.count - 1 ? spans[i + 1].length : -1
            if left >= right { spans[i - 1].to = spans[i].to } else { spans[i + 1].from = spans[i].from }
            spans.remove(at: i)
            // Neighbours that now share a kind become one run.
            var j = 1
            while j < spans.count { if spans[j].kind == spans[j - 1].kind { spans[j - 1].to = spans[j].to; spans.remove(at: j) } else { j += 1 } }
        }
        return spans
    }

    // MARK: To the page

    /// The tracks and spans as the page reads them: numbers rounded to what a strip can show, nil as null.
    static func json(_ t: Tracks, picture: [Span], sound: [Span]) -> [String: Any] {
        func arr(_ a: [Float?], _ digits: Double) -> [Any] { a.map { $0.map { (Double($0) * digits).rounded() / digits } ?? NSNull() } }
        func spans(_ s: [Span]) -> [[String: Any]] { s.map { ["kind": $0.kind.rawValue, "from": ($0.from * 1000).rounded() / 1000, "to": ($0.to * 1000).rounded() / 1000] } }
        return [
            "v": t.v, "camera": ["make": t.camera.make, "model": t.camera.model, "kind": t.camera.kind.rawValue, "key": t.camera.key],
            "rate": t.rate, "dur": t.dur, "fps": t.fps,
            "sharp": arr(t.sharp, 10), "luma": arr(t.luma, 1000), "clip": arr(t.clip, 1000), "crush": arr(t.crush, 1000),
            "pan": arr(t.pan, 1000), "shake": arr(t.shake, 1000), "loud": arr(t.loud, 10), "voice": arr(t.voice, 10),
            "spans": spans(picture), "sound": spans(sound),
        ]
    }
}
