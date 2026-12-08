import Foundation

/// **Steady: a calm camera path per shot** (2026-12-04). The maths only, Foundation only (tested on Linux too); the
/// reading is `VideoSteadyReader`, the warp `VideoSteadyWarp` (one Core Image transform the canvas and the render share,
/// so the preview is the export).
///
/// 1. Each frame of a clip is lined up with the one before it (Vision's homographic registration on a small copy) and the
///    homography is fitted with a similarity: a shift, a turn and a scale (`Sim`), in units of the frame's width, centred,
///    y up. A registration that fails or jumps (a cut, a whip) counts as no motion. That is the clip's `Track`, read once
///    and kept per clip; a trim never reads it again.
/// 2. A shot (the clip between its in and out) chains those motions into the camera's path, frame by frame (`poses`).
/// 3. The path is smoothed by the shot's mode: **Calm** keeps the camera's own slow movement (a walk's drift, a pan) and
///    takes the shake out: a local straight line under a Gaussian a second wide (`calmSigma`), so a steady pan stays a pan
///    to the shot's ends. **Locked** holds the camera still: one pose for the shot (the mean).
/// 4. The crop budget (`Mode.maxZoom`): each frame's correction is cut back where the frame would need more zoom than the
///    budget allows, the cut-back eased in and out over half a second so it never jerks; the shot is then zoomed by what its
///    worst frame needs, no more. The page shows that as the crop %.
///
/// Nothing here is learned and nothing comes from gyro data (Gyroflow is GPL: none of its code or ideas' code here). The
/// metrics are the NUS ones (Liu et al. 2013, as DIFRINT/DUT compute them): cropping ratio, distortion, stability score.
nonisolated enum VideoSteady {
    static let version = 2  // the track's text form (v2: shift and turn from both registrations, no scale)

    enum Mode: String, CaseIterable, Sendable {
        case off, calm, locked
        /// The most a shot is zoomed to hide the moved edges: Calm 1.15 (13 % of the width cut), Locked 1.25 (20 %).
        /// Measured 2026-12-04 on the a7 III walks (C0013, C0014, C0020): at 1.10 Calm took 25 to 40 % of the shake out,
        /// at 1.15 35 to 46 %; a 4K frame cut by 13 % is still wider than 3,300 px.
        var maxZoom: Double { switch self { case .off: return 1; case .calm: return 1.15; case .locked: return 1.25 } }
        init?(token: String?) { guard let t = token, let m = Mode(rawValue: t) else { return nil }; self = m }
    }

    /// The width of Calm's smoothing: one Gaussian sigma, seconds. A walk's sway (one to two steps a second) and hand
    /// shake go; a turn of the head over a few seconds stays.
    static let calmSigma = 1.0
    /// The budget's cut-back is eased over this long (seconds) on each side, so it never shows as a jolt.
    static let easeSeconds = 0.5
    /// A frame-to-frame motion past these is a jump (a cut, a whip, a failed registration), counted as no motion.
    static let jumpShift = 0.2
    static let jumpTurn = 10 * Double.pi / 180
    static let jumpScale = 0.1

    // MARK: A similarity

    /// q = [a −b; b a] p + (tx, ty): a turn by atan2(b, a), a scale by hypot(a, b), then a shift. In units of the frame's
    /// width, the origin at the frame's centre, y up (Core Image's way round).
    struct Sim: Equatable, Sendable {
        var a = 1.0, b = 0.0, tx = 0.0, ty = 0.0
        static let identity = Sim()
        init(a: Double = 1, b: Double = 0, tx: Double = 0, ty: Double = 0) { self.a = a; self.b = b; self.tx = tx; self.ty = ty }
        /// From a pose's parameters: shift, turn (radians), log scale.
        init(x: Double, y: Double, turn: Double, logScale: Double) {
            let k = exp(logScale); a = k * cos(turn); b = k * sin(turn); tx = x; ty = y
        }
        var turn: Double { atan2(b, a) }
        var scale: Double { (a * a + b * b).squareRoot() }
        var logScale: Double { log(max(1e-9, scale)) }
        func apply(_ p: (x: Double, y: Double)) -> (x: Double, y: Double) { (a * p.x - b * p.y + tx, b * p.x + a * p.y + ty) }
        /// self ∘ o: o first, then self.
        func then(_ o: Sim) -> Sim { o * self }
        static func * (l: Sim, r: Sim) -> Sim {
            // l ∘ r
            Sim(a: l.a * r.a - l.b * r.b, b: l.a * r.b + l.b * r.a, tx: l.a * r.tx - l.b * r.ty + l.tx, ty: l.b * r.tx + l.a * r.ty + l.ty)
        }
        var inverse: Sim {
            let d = a * a + b * b
            guard d > 1e-12 else { return .identity }
            let ia = a / d, ib = -b / d
            return Sim(a: ia, b: ib, tx: -(ia * tx - ib * ty), ty: -(ib * tx + ia * ty))
        }
        var finite: Bool { a.isFinite && b.isFinite && tx.isFinite && ty.isFinite }
        var isJump: Bool {
            !finite || (tx * tx + ty * ty).squareRoot() > VideoSteady.jumpShift || abs(turn) > VideoSteady.jumpTurn || abs(scale - 1) > VideoSteady.jumpScale
        }
        /// The six numbers of the same map in pixels of a `w × h` frame whose origin is its bottom-left corner:
        /// (a, b, c, d, tx, ty) as CGAffineTransform reads them (x' = a·x + c·y + tx, y' = b·x + d·y + ty).
        func pixels(width w: Double, height h: Double) -> (a: Double, b: Double, c: Double, d: Double, tx: Double, ty: Double) {
            // p_px = W·u + centre  ⇒  q_px = W·(A·(p_px − centre)/W + t) + centre = A·p_px + (W·t + centre − A·centre)
            let cx = w / 2, cy = h / 2
            return (a, b, -b, a, w * tx + cx - (a * cx - b * cy), w * ty + cy - (b * cx + a * cy))
        }
    }

    /// The least-squares similarity taking each `from` point to its `to` point. Identity under two points.
    static func fit(from P: [(x: Double, y: Double)], to Q: [(x: Double, y: Double)]) -> Sim {
        let n = min(P.count, Q.count)
        guard n >= 2 else { return .identity }
        var mpx = 0.0, mpy = 0.0, mqx = 0.0, mqy = 0.0
        for i in 0..<n { mpx += P[i].x; mpy += P[i].y; mqx += Q[i].x; mqy += Q[i].y }
        mpx /= Double(n); mpy /= Double(n); mqx /= Double(n); mqy /= Double(n)
        var sa = 0.0, sb = 0.0, sp = 0.0
        for i in 0..<n {
            let px = P[i].x - mpx, py = P[i].y - mpy, qx = Q[i].x - mqx, qy = Q[i].y - mqy
            sa += px * qx + py * qy; sb += px * qy - py * qx; sp += px * px + py * py
        }
        guard sp > 1e-12 else { return Sim(tx: mqx - mpx, ty: mqy - mpy) }
        let a = sa / sp, b = sb / sp
        return Sim(a: a, b: b, tx: mqx - (a * mpx - b * mpy), ty: mqy - (b * mpx + a * mpy))
    }

    /// The similarity closest to a homography `H` (row-major 3 × 3, pixels of a `w × h` frame, origin bottom-left) over
    /// a 5 × 5 grid of the frame, in the centred width units. Nil when H sends a grid point to infinity.
    static func similarity(homography H: [Double], width w: Double, height h: Double) -> Sim? {
        guard H.count == 9, w > 0, h > 0 else { return nil }
        var P: [(x: Double, y: Double)] = [], Q: [(x: Double, y: Double)] = []
        for i in 0..<5 { for j in 0..<5 {
            let x = w * (0.1 + 0.2 * Double(i)), y = h * (0.1 + 0.2 * Double(j))
            let z = H[6] * x + H[7] * y + H[8]
            guard abs(z) > 1e-9 else { return nil }
            let qx = (H[0] * x + H[1] * y + H[2]) / z, qy = (H[3] * x + H[4] * y + H[5]) / z
            P.append(((x - w / 2) / w, (y - h / 2) / w)); Q.append(((qx - w / 2) / w, (qy - h / 2) / w))
        } }
        let s = fit(from: P, to: Q)
        return s.finite ? s : nil
    }

    /// A frame-to-frame turn or scale past these is the homography's misfit (a flat or moving area), not the camera: a
    /// walk turns the frame a degree or two between frames and barely scales it.
    static let plausibleTurn = 3 * Double.pi / 180
    static let plausibleScale = 0.03
    /// The homography's shift may differ from the translational registration's by this much (share of the width).
    static let shiftAgree = 0.01

    /// One frame's motion from the two registrations of the pair: the homography's similarity when it is plausible and its
    /// shift agrees with the translational one; else the translational shift alone (no turn); nil when neither is usable.
    /// The scale is never kept: Steady corrects shift and turn, and the camera's own zoom (a step forward) stays.
    static func choose(homography h: Sim?, shift t: (Double, Double)?) -> Sim? {
        let tsim = t.map { Sim(tx: $0.0, ty: $0.1) }.flatMap { $0.isJump ? nil : $0 }
        guard let h, h.finite, !h.isJump, abs(h.turn) <= plausibleTurn, abs(h.scale - 1) <= plausibleScale else { return tsim }
        if let t, ((h.tx - t.0) * (h.tx - t.0) + (h.ty - t.1) * (h.ty - t.1)).squareRoot() > shiftAgree { return tsim }
        return Sim(x: h.tx, y: h.ty, turn: h.turn, logScale: 0)
    }

    // MARK: A clip's track

    /// A clip's frames as read: their times (seconds of the clip) and each one's motion onto the frame before it (frame i's
    /// points to frame i − 1's; nil for the first frame, a failed registration or a jump).
    struct Track: Equatable, Sendable {
        var width: Int
        var height: Int
        var fps: Double
        var times: [Double]
        var motions: [Sim?]
        /// Where the motions came from: `vision` (registration of the frames) or `gyro` (the camera's own, `VideoGyro`).
        var source: String = "vision"
        var aspect: Double { width > 0 ? Double(height) / Double(width) : 9.0 / 16 }

        /// The frames in clip time [from, to): their indices.
        func frames(from: Double, to: Double) -> Range<Int> {
            let half = 0.5 / max(1, fps)
            let lo = times.firstIndex { $0 >= from - half } ?? times.count
            let hi = times.lastIndex { $0 < to - half }.map { $0 + 1 } ?? lo
            return lo..<max(lo, hi)
        }

        /// The text kept on disk: a header line, then one line per frame (`t a b tx ty`, or `t -` for none).
        var text: String {
            var lines = ["steady v:\(VideoSteady.version) w:\(width) h:\(height) fps:\(fps)" + (source == "vision" ? "" : " src:\(source)")]
            lines.reserveCapacity(times.count + 1)
            for (t, m) in zip(times, motions) {
                if let m { lines.append("\(t) \(m.a) \(m.b) \(m.tx) \(m.ty)") } else { lines.append("\(t) -") }
            }
            return lines.joined(separator: "\n") + "\n"
        }

        static func parse(_ s: String) -> Track? {
            var lines = s.split(separator: "\n", omittingEmptySubsequences: true)
            guard !lines.isEmpty else { return nil }
            let head = lines.removeFirst().split(separator: " ")
            guard head.first == "steady" else { return nil }
            var kv: [String: String] = [:]
            for t in head.dropFirst() { let p = t.split(separator: ":", maxSplits: 1); if p.count == 2 { kv[String(p[0])] = String(p[1]) } }
            guard kv["v"] == String(VideoSteady.version), let w = Int(kv["w"] ?? ""), let h = Int(kv["h"] ?? ""), let f = Double(kv["fps"] ?? ""), w > 0, h > 0, f > 0 else { return nil }
            var times: [Double] = [], motions: [Sim?] = []
            times.reserveCapacity(lines.count); motions.reserveCapacity(lines.count)
            for l in lines {
                let p = l.split(separator: " ")
                guard let t = Double(p.first ?? "") else { return nil }
                if p.count == 2, p[1] == "-" { times.append(t); motions.append(nil); continue }
                guard p.count == 5, let a = Double(p[1]), let b = Double(p[2]), let x = Double(p[3]), let y = Double(p[4]) else { return nil }
                times.append(t); motions.append(Sim(a: a, b: b, tx: x, ty: y))
            }
            return Track(width: w, height: h, fps: f, times: times, motions: motions, source: kv["src"] ?? "vision")
        }
    }

    // MARK: The path of a shot

    /// The camera's pose at each frame of `range`, the first frame's pose the identity: pose i takes frame i's points to the
    /// first frame's. A missing motion (a jump) is no motion.
    static func poses(_ track: Track, _ range: Range<Int>) -> [Sim] {
        var out: [Sim] = []
        out.reserveCapacity(range.count)
        var c = Sim.identity
        for i in range {
            if i != range.lowerBound, let m = track.motions[i], !m.isJump { c = c * m }
            out.append(c)
        }
        return out
    }

    struct Params: Equatable, Sendable {
        var x, y, turn, logScale: Double
        init(_ s: Sim) { x = s.tx; y = s.ty; turn = s.turn; logScale = s.logScale }
        init(x: Double, y: Double, turn: Double, logScale: Double) { self.x = x; self.y = y; self.turn = turn; self.logScale = logScale }
        var sim: Sim { Sim(x: x, y: y, turn: turn, logScale: logScale) }
        static func lerp(_ p: Params, _ q: Params, _ k: Double) -> Params {
            Params(x: p.x + k * (q.x - p.x), y: p.y + k * (q.y - p.y), turn: p.turn + k * (q.turn - p.turn), logScale: p.logScale + k * (q.logScale - p.logScale))
        }
    }

    /// Turns made continuous (no jump of 2π between neighbours).
    static func unwrap(_ v: [Double]) -> [Double] {
        guard var prev = v.first else { return [] }
        var out = [prev], off = 0.0
        for x in v.dropFirst() {
            var d = x + off - prev
            while d > .pi { off -= 2 * .pi; d -= 2 * .pi }
            while d < -.pi { off += 2 * .pi; d += 2 * .pi }
            prev = x + off; out.append(prev)
        }
        return out
    }

    /// Each value replaced by a straight line fitted to its neighbours under a Gaussian of `sigma` samples (local linear
    /// regression): a constant speed passes through unchanged, ends included; a wobble faster than the window goes.
    static func smoothLinear(_ v: [Double], sigma: Double) -> [Double] {
        let n = v.count
        guard n > 2, sigma > 0 else { return v }
        let r = Int((3 * sigma).rounded(.up))
        var w = [Double](repeating: 0, count: r + 1)
        for k in 0...r { w[k] = exp(-0.5 * Double(k * k) / (sigma * sigma)) }
        var out = v
        for i in 0..<n {
            var s0 = 0.0, s1 = 0.0, s2 = 0.0, t0 = 0.0, t1 = 0.0
            for j in max(0, i - r)...min(n - 1, i + r) {
                let d = Double(j - i), k = w[abs(j - i)]
                s0 += k; s1 += k * d; s2 += k * d * d; t0 += k * v[j]; t1 += k * d * v[j]
            }
            let det = s0 * s2 - s1 * s1
            out[i] = abs(det) > 1e-12 ? (t0 * s2 - t1 * s1) / det : t0 / s0
        }
        return out
    }

    /// A Gaussian of `sigma` samples, the window cut at the ends and the weights renormalised.
    static func smooth(_ v: [Double], sigma: Double) -> [Double] {
        let n = v.count
        guard n > 1, sigma > 0 else { return v }
        let r = Int((3 * sigma).rounded(.up))
        var out = v
        for i in 0..<n {
            var s = 0.0, k = 0.0
            for j in max(0, i - r)...min(n - 1, i + r) { let w = exp(-0.5 * Double((j - i) * (j - i)) / (sigma * sigma)); s += w * v[j]; k += w }
            out[i] = s / k
        }
        return out
    }

    /// The smallest of each value's neighbours within `radius` samples.
    static func erode(_ v: [Double], radius: Int) -> [Double] {
        guard radius > 0 else { return v }
        return v.indices.map { i in v[max(0, i - radius)...min(v.count - 1, i + radius)].min() ?? v[i] }
    }

    /// The zoom a frame needs for a correction `w` (frame points to the steady view's), `aspect` = height / width: the
    /// least z ≥ 1 such that the view's frame, shrunk by z and taken back through w, lies inside the frame. `cap` when even
    /// that does not fit.
    static func zoomNeeded(_ w: Sim, aspect r: Double, cap: Double = 3) -> Double {
        let inv = w.inverse, hx = 0.5, hy = r / 2, eps = 1e-9
        func fits(_ z: Double) -> Bool {
            for (cx, cy) in [(-hx, -hy), (hx, -hy), (hx, hy), (-hx, hy)] {
                let p = inv.apply((cx / z, cy / z))
                if abs(p.x) > hx + eps || abs(p.y) > hy + eps { return false }
            }
            return true
        }
        if fits(1) { return 1 }
        if !fits(cap) { return cap }
        var lo = 1.0, hi = cap
        for _ in 0..<40 { let m = (lo + hi) / 2; if fits(m) { hi = m } else { lo = m } }
        return hi
    }

    /// A shot's steady path: per frame, its clip time and its correction (frame points to the steady view's); the zoom
    /// the whole shot is drawn at.
    struct Plan: Equatable, Sendable {
        var mode: Mode
        var times: [Double]
        var corrections: [Sim]
        var zoom: Double
        var aspect: Double
        /// The share of the frame's width cut away, 0 … 1 (the page's crop %).
        var crop: Double { 1 - 1 / max(1, zoom) }
        /// How much of the correction the budget let through, at the frame that got least (1: all of it).
        var kept: Double
        /// The share of the shot's frames whose motion could not be read (whips, blur): drawn as they are.
        var unread: Double = 0
        /// False when steadying would not make the shot calmer as seen: the shake left, magnified by the zoom, is not
        /// clearly under the shake as shot (a run, a whip pan). Such a shot is drawn as it is, at no crop.
        var helps: Bool = true
        /// The shot's shake as shot and as it would be seen steadied (`shakeScore`: % of the width a frame plus degrees;
        /// the zoom is in `after`). Equal when `helps` is false: the shot is drawn as it is. The forecast the page shows
        /// before anyone turns Steady on; measured against the warped frames registered again on 11 shots it runs a
        /// little calm (Calm: 0.14 … 1.06 forecast, 0.28 … 1.13 measured) and was never wrong about `helps`.
        var before: Double = 0
        var after: Double = 0

        /// The correction for clip time `t`, zoom included: the frame nearest `t`.
        func warp(at t: Double) -> Sim {
            guard !times.isEmpty else { return .identity }
            var lo = 0, hi = times.count - 1
            while lo < hi { let m = (lo + hi) / 2; if times[m] < t { lo = m + 1 } else { hi = m } }
            if lo > 0, abs(times[lo - 1] - t) <= abs(times[lo] - t) { lo -= 1 }
            return Sim(a: zoom, b: 0, tx: 0, ty: 0) * corrections[lo]
        }
    }

    /// The plan of the shot from clip time `from` to `to` in `mode`. Nil for Off, or a shot under three frames.
    static func plan(_ track: Track, from: Double, to: Double, mode: Mode) -> Plan? {
        guard mode != .off else { return nil }
        let range = track.frames(from: from, to: to)
        guard range.count >= 3 else { return nil }
        let track = track.source == "gyro" ? debiased(track, range) : track
        let C = poses(track, range), fps = max(1, track.fps), n = C.count, r = track.aspect
        let P = C.map(Params.init)
        let turns = unwrap(P.map(\.turn))
        var Q: [Params]
        switch mode {
        case .calm:
            let s = calmSigma * fps
            let x = smoothLinear(P.map(\.x), sigma: s), y = smoothLinear(P.map(\.y), sigma: s)
            let a = smoothLinear(turns, sigma: s), k = smoothLinear(P.map(\.logScale), sigma: s)
            Q = (0..<n).map { Params(x: x[$0], y: y[$0], turn: a[$0], logScale: k[$0]) }
        case .locked:
            let m = Params(x: P.map(\.x).reduce(0, +) / Double(n), y: P.map(\.y).reduce(0, +) / Double(n),
                           turn: turns.reduce(0, +) / Double(n), logScale: P.map(\.logScale).reduce(0, +) / Double(n))
            Q = Array(repeating: m, count: n)
        case .off:
            return nil
        }
        let Pu = (0..<n).map { Params(x: P[$0].x, y: P[$0].y, turn: turns[$0], logScale: P[$0].logScale) }
        func correction(_ i: Int, _ k: Double) -> Sim { Params.lerp(Pu[i], Q[i], k).sim.inverse * C[i] }
        // The budget: per frame, how much of its correction fits under the shot's largest zoom.
        let zmax = mode.maxZoom
        // A frame whose motion was not read (a whip, a blur, a failed registration) is drawn as it is: the path there is a
        // guess, and correcting a guess would add a jolt that was never in the clip.
        let known = range.map { $0 == range.lowerBound || track.motions[$0] != nil }
        let allow: [Double] = (0..<n).map { i in
            if !known[i] { return 0 }
            if zoomNeeded(correction(i, 1), aspect: r) <= zmax { return 1 }
            var lo = 0.0, hi = 1.0
            for _ in 0..<24 { let m = (lo + hi) / 2; if zoomNeeded(correction(i, m), aspect: r) <= zmax { lo = m } else { hi = m } }
            return lo
        }
        // eased: the least within the ease window, smoothed, never above what the frame allows
        let ease = max(1, Int((easeSeconds * fps).rounded()))
        let eased = smooth(erode(allow, radius: ease), sigma: Double(ease) / 2)
        let k = (0..<n).map { min(allow[$0], eased[$0]) }
        let W = (0..<n).map { correction($0, k[$0]) }
        let zoom = min(zmax, W.map { zoomNeeded($0, aspect: r) }.max() ?? 1)
        let times = Array(track.times[range]), unread = Double(known.filter { !$0 }.count) / Double(n)
        // Does it help? The zoom magnifies whatever shake is left; when that is not clearly less than the shake as shot,
        // the crop buys nothing and the shot is drawn as it is (measured: C0009, a run, 3.1 → 4.0 % a frame at Calm).
        let m = range.map { track.motions[$0].flatMap { $0.isJump ? nil : $0 } ?? .identity }
        let seen = (1..<n).map { W[$0 - 1] * m[$0] * W[$0].inverse }
        let before = shakeScore(Array(m.dropFirst()), fps: fps), after = shakeScore(seen, fps: fps) * zoom
        guard after <= helpsBelow * before else {
            return Plan(mode: mode, times: times, corrections: Array(repeating: .identity, count: n), zoom: 1, aspect: r, kept: 0,
                        unread: unread, helps: false, before: before, after: before)
        }
        return Plan(mode: mode, times: times, corrections: W, zoom: zoom, aspect: r, kept: k.min() ?? 1, unread: unread, before: before, after: after)
    }

    /// A gyro track with its bias taken out over `range`: the shot's mean motion a frame. A gyro reads a little turn when
    /// there is none, and summed over a shot that is a drift Locked would follow (measured on C0094, a tripod shot: Locked
    /// on the raw gyro made it move, frame difference 0.27 → 0.61). A shot's steady pan goes with it; Calm keeps any
    /// constant movement anyway, and Locked is for shots meant to stand still.
    static func debiased(_ track: Track, _ range: Range<Int>) -> Track {
        let known = range.dropFirst().compactMap { track.motions[$0] }.filter { !$0.isJump }
        guard !known.isEmpty else { return track }
        let mx = known.map(\.tx).reduce(0, +) / Double(known.count), my = known.map(\.ty).reduce(0, +) / Double(known.count)
        var t = track
        for i in range { if let m = t.motions[i], !m.isJump { t.motions[i] = Sim(a: m.a, b: m.b, tx: m.tx - mx, ty: m.ty - my) } }
        return t
    }

    /// Steadying must leave at most this share of the shake as shot (seen through the zoom), or the shot is drawn as shot.
    static let helpsBelow = 0.85

    /// One number for shake: `jitter`'s shift (% of the width a frame) plus its turn in degrees (a degree moves a 16:9
    /// frame's corner about 1 % of the width).
    static func shakeScore(_ motions: [Sim], fps: Double) -> Double {
        let j = jitter(motions, fps: fps)
        return j.shift + j.turn
    }

    // MARK: Metrics (NUS: Liu et al. 2013, as DIFRINT / DUT compute them)

    struct Metrics: Equatable, Sendable {
        /// Mean of 1 / the warp's scale over the frames (1: nothing cut; the share of the width kept).
        var cropping: Double
        /// The least ratio of the warp's two singular values (1: no stretch).
        var distortion: Double
        /// The share of the path's energy in its five lowest frequencies (DC out), translation and turn, and their mean.
        var stabilityT: Double
        var stabilityR: Double
        var stability: Double { (stabilityT + stabilityR) / 2 }
    }

    /// Stability of a run of frame-to-frame motions (frame i onto frame i − 1, any units): the motions chained into a
    /// path, its shift's length and its turn taken as two signals, and for each the energy of frequencies 1 … 5 over
    /// all of them up to Nyquist.
    static func stability(_ motions: [Sim]) -> (t: Double, r: Double) {
        var c = Sim.identity, T: [Double] = [], R: [Double] = []
        for m in motions {
            c = m.inverse * c   // DIFRINT: Pt = Mp · Pt, with Mp taking frame i − 1 to frame i
            T.append((c.tx * c.tx + c.ty * c.ty).squareRoot()); R.append(c.turn)
        }
        func score(_ v: [Double]) -> Double {
            let n = v.count
            guard n >= 12 else { return 1 }
            var pw: [Double] = []
            for k in 1..<(n / 2 + 1) {
                var re = 0.0, im = 0.0
                for (j, x) in v.enumerated() { let a = -2 * Double.pi * Double(k * j) / Double(n); re += x * cos(a); im += x * sin(a) }
                pw.append(re * re + im * im)
            }
            let total = pw.reduce(0, +)
            return total > 0 ? pw.prefix(5).reduce(0, +) / total : 1
        }
        return (score(T), score(R))
    }

    /// Shake left in a run of frame-to-frame motions, the way `SkimShake` reads it: each motion less the mean of its
    /// neighbours within ±`window`/2 seconds; the shift's RMS in % of the frame width a frame, the turn's in degrees a frame.
    /// Unlike the stability score this does not go down when what is left is only a little noise.
    static func jitter(_ motions: [Sim], fps: Double, window: Double = 0.5) -> (shift: Double, turn: Double) {
        let n = motions.count
        guard n > 2 else { return (0, 0) }
        let r = max(1, Int((window / 2 * max(1, fps)).rounded()))
        var sq = 0.0, sr = 0.0
        for i in 0..<n {
            let lo = max(0, i - r), hi = min(n - 1, i + r), k = Double(hi - lo + 1)
            var mx = 0.0, my = 0.0, ma = 0.0
            for j in lo...hi { mx += motions[j].tx; my += motions[j].ty; ma += motions[j].turn }
            let dx = motions[i].tx - mx / k, dy = motions[i].ty - my / k, da = motions[i].turn - ma / k
            sq += dx * dx + dy * dy; sr += da * da
        }
        return ((sq / Double(n)).squareRoot() * 100, (sr / Double(n)).squareRoot() * 180 / .pi)
    }

    /// Cropping and distortion of a run of warps (frame to output), each as the output frame sees it.
    static func cropDistort(_ warps: [Sim]) -> (cropping: Double, distortion: Double) {
        guard !warps.isEmpty else { return (1, 1) }
        let crop = warps.map { 1 / max(1e-9, $0.scale) }.reduce(0, +) / Double(warps.count)
        // a similarity's two singular values are equal: its distortion is 1 by construction
        return (min(1, crop), 1)
    }

    /// The motions frame to frame as the steady view shows them: w(i−1) ∘ m(i) ∘ w(i)⁻¹.
    static func steadyMotions(_ track: Track, _ plan: Plan, from: Double, to: Double) -> [Sim] {
        let range = Array(track.frames(from: from, to: to))
        guard range.count == plan.corrections.count, range.count > 1 else { return [] }
        return (1..<range.count).map { j in
            let m = track.motions[range[j]].flatMap { $0.isJump ? nil : $0 } ?? .identity
            return plan.corrections[j - 1] * m * plan.corrections[j].inverse
        }
    }
}
