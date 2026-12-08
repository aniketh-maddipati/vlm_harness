import Foundation

/// Camera shake, from the frames the Mac reads itself (`SkimShakeReader`, Skim's `lumina.video.shake`, the bridge's
/// `skimShake`). The maths only, Foundation only, so it runs in the Linux sandbox and the tests.
///
/// Each frame's picture is lined up with the one before it (Vision's translational and homographic registration on a
/// small proxy): a shift, as a share of the frame's width, and a change of scale, counted as the shift it makes at the
/// picture's edge (`scaleEdge`), so driving forward through a windscreen is movement, not calm. The camera's own movement (a pan, a walk) is that shift averaged over half a
/// second around the frame; what is left is shake. Per second of the clip: the shake as an RMS of what is left, in % of
/// the frame width a frame, and the pan as the averaged shift's speed, in % of the width a second. The clip's shake is
/// the median of its calm seconds (a pan under `whipPan`, at most half its frames jumps), so a bump in one second does not
/// make a steady clip shaky and a whip pan is not read as shake; the worst calm second is kept beside it. A clip with no
/// calm second (a whip from end to end) has no shake number, only its pan.
/// Sharpness and brightness are measured on a few frames a second along the way, for the parts of a clip that are blurred
/// or dark (GROUPING.md 3 to 5).
///
/// Measured on the T7 clips, 2026-12-02 (`Tools/skimlab/run-shake.sh`, SKIM-SHAKE.md): see `shaky`.
nonisolated enum SkimShake {
    /// The long edge frames are read at: a sixteenth of 4K's width, enough for a shift of a hundredth of the frame,
    /// and small enough that a frame's registration costs about a millisecond.
    static let proxyEdge = 320
    /// The camera's own movement is the shift averaged over this many seconds around each frame; what is left is shake.
    static let panWindow = 0.5
    /// A shift past this share of the width between two neighbouring frames is a cut, a whip or a registration that
    /// failed, not shake: left out of the pan and the shake, counted as a jump.
    static let jumpMax = 0.2
    /// A second whose pan is this fast (% of the frame width a second: one and a half frames a second) is a whip, not a
    /// shot: its shake is measured but does not count toward the clip's.
    static let whipPan = 150.0
    /// A clip is called shaky from this much shake in its median calm second (RMS, % of the frame width a frame: at the
    /// 320 px proxy, three pixels a frame). Set on the 57 T7 clips (2026-12-02, SKIM-SHAKE.md): the a7 III day's handheld
    /// clips spread 0.10 … 5.12 with 10 of 50 at or over this line (the walks and the one-handed shots), five whips from end to
    /// end have no number, the six a7S III
    /// tripod clips sit at 0; the first line tried, 0.30, flagged 30 of 50 and told nothing apart.
    static let shaky = 1.0
    /// At most this long of a clip is measured (its start); a longer clip's measure says `capped`.
    static let maxSeconds = 600.0
    /// How many frames a second get their sharpness and brightness measured (every frame gets its shift).
    static let looksPerSecond = 4
    /// The page's own sharpness scale: the mean absolute Laplacian of the 0 … 1 luma, 0.05 and over is 1.
    static let sharpFull = 0.05
    /// A second with fewer frames than this (a clip's last fraction) has no shake of its own.
    static let minFrames = 3

    /// A log-scale change past this between two neighbouring frames (about 10 %) is a cut or a failed registration.
    static let jumpScale = 0.1
    /// A change of scale moves the picture most at its edges: half the width from the centre. A frame's log-scale change
    /// counts as that much shift (the camera moving forward, a car through its windscreen, a zoom, shake along the lens).
    static let scaleEdge = 0.5

    /// One frame's shift from the frame before it, as a share of the frame width (x and y both over the width), and its
    /// change of scale (natural log; 0 when not measured).
    struct Shift: Equatable, Sendable {
        var t: Double
        var dx: Double
        var dy: Double
        var ds: Double
        init(t: Double, dx: Double, dy: Double, ds: Double = 0) { self.t = t; self.dx = dx; self.dy = dy; self.ds = ds }
        var size: Double { (dx * dx + dy * dy).squareRoot() }
        var jump: Bool { !dx.isFinite || !dy.isFinite || !ds.isFinite || size > SkimShake.jumpMax || abs(ds) > SkimShake.jumpScale }
    }

    /// The change of scale in a registration's homography (row-major 3 × 3, any pixel units): half the log of its linear
    /// part's determinant. Nil when it is not a plausible picture-to-picture map (flipped, or past `jumpScale`).
    static func logScale(homography H: [Double]) -> Double? {
        guard H.count == 9, H[8].isFinite, abs(H[8]) > 1e-12 else { return nil }
        let det = (H[0] * H[4] - H[1] * H[3]) / (H[8] * H[8])
        guard det.isFinite, det > 0 else { return nil }
        let ds = 0.5 * log(det)
        return abs(ds) <= jumpScale ? ds : nil
    }

    /// One frame's sharpness (the page's scale, 0 … 1) and mean brightness (0 … 1).
    struct Look: Equatable, Sendable {
        var t: Double
        var sharp: Double
        var luma: Double
        init(t: Double, sharp: Double, luma: Double) { self.t = t; self.sharp = sharp; self.luma = luma }
    }

    /// One second of the clip.
    struct Second: Equatable, Sendable {
        /// Which second (0 is the first).
        var t: Int
        /// Frames with a shift in it (jumps left out).
        var n: Int
        /// Jumps in it: cuts, whips, failed registrations.
        var jumps: Int
        /// The camera's own speed: the averaged shift, % of the frame width a second.
        var pan: Double
        /// Shake: RMS of the shift once the pan is taken out, % of the frame width a frame. Nil under `minFrames`.
        var shake: Double?
        /// Mean sharpness and brightness of the frames looked at in it, nil when none were.
        var sharp: Double?
        var luma: Double?
        /// Whether the second counts toward the clip's shake: it has one, the camera was not whipping, and at most half
        /// its frames were jumps.
        var calm: Bool { shake != nil && pan < SkimShake.whipPan && jumps <= n }
    }

    /// The clip's measure.
    struct Measure: Equatable, Sendable {
        var fps: Double
        var dur: Double
        /// Frames read (the first has no shift).
        var frames: Int
        var capped: Bool
        var seconds: [Second]
        /// The clip's shake: the median of its calm seconds' (% of the frame width a frame); nil when no second is calm.
        var shake: Double?
        /// The worst calm second's shake, and the fastest second's pan.
        var worst: Double?
        var pan: Double
        /// Whether the clip is called shaky (`SkimShake.shaky`).
        var shaky: Bool { (shake ?? 0) >= SkimShake.shaky }

        /// For the page: compact, rounded, arrays per second. `sec.shake` holds null for a second too short to say.
        var json: [String: Any] {
            func r2(_ v: Double) -> Double { (v * 100).rounded() / 100 }
            func opt(_ v: Double?) -> Any { v.map { r2($0) } ?? NSNull() }
            return ["fps": r2(fps), "dur": r2(dur), "frames": frames, "capped": capped,
                    "shake": opt(shake), "worst": opt(worst), "pan": r2(pan), "shaky": shaky, "calm": seconds.filter(\.calm).count,
                    "sec": ["t": seconds.map(\.t), "n": seconds.map(\.n), "jumps": seconds.map(\.jumps), "pan": seconds.map { r2($0.pan) },
                            "shake": seconds.map { opt($0.shake) }, "sharp": seconds.map { opt($0.sharp) }, "luma": seconds.map { opt($0.luma) }]]
        }
    }

    /// The size a clip `width × height` is read at: its aspect, at most `proxyEdge` on the long edge, never larger than the
    /// clip, even sides. Nil for no picture.
    static func proxySize(width: Int, height: Int) -> (width: Int, height: Int)? {
        guard width > 0, height > 0, width <= 16_384, height <= 16_384 else { return nil }
        let s = min(1, Double(proxyEdge) / Double(max(width, height)))
        func even(_ v: Double) -> Int { max(2, Int((v / 2).rounded()) * 2) }
        return (even(Double(width) * s), even(Double(height) * s))
    }

    /// Whether frame `i` of `fps` gets its sharpness and brightness measured: `looksPerSecond` a second, spread out.
    static func looks(frame i: Int, fps: Double) -> Bool {
        let per = max(1, Int((max(1, fps) / Double(looksPerSecond)).rounded()))
        return i % per == 0
    }

    /// Whether each shift is part of a whip: its own speed (the scale term counted at the edge) at `whipPan` or over, with
    /// a neighbour that is too. A lone fast frame is a jolt and stays shake; a run of them is the camera swinging.
    static func whipping(_ shifts: [Shift], fps: Double) -> [Bool] {
        let n = shifts.count, line = whipPan / (max(1, fps) * 100)
        let fast = shifts.map { s -> Bool in
            !s.jump && (s.dx * s.dx + s.dy * s.dy + s.ds * scaleEdge * s.ds * scaleEdge).squareRoot() >= line
        }
        return (0..<n).map { i in fast[i] && ((i > 0 && fast[i - 1]) || (i + 1 < n && fast[i + 1])) }
    }

    /// The camera's own movement at each shift: the mean of the shifts within `window / 2` seconds of it, jumps left out
    /// (nil at a jump), and only shifts on the same side of a whip (`whipping`): a whip is averaged with itself and the
    /// steady frames beside it with themselves, so a swing does not spill into the calm seconds around it as shake.
    /// Shifts must be in time order.
    static func pan(of shifts: [Shift], fps: Double = 24, window: Double = panWindow) -> [(dx: Double, dy: Double, ds: Double)?] {
        let n = shifts.count
        guard n > 0 else { return [] }
        let half = window / 2, w = whipping(shifts, fps: fps)
        var out = [(dx: Double, dy: Double, ds: Double)?](repeating: nil, count: n)
        // running sums of the non-jumps in the window, one set per side (0 steady, 1 whipping)
        var a = 0, b = 0, sx = [0.0, 0.0], sy = [0.0, 0.0], ss = [0.0, 0.0], k = [0, 0]
        for i in 0..<n {
            while b < n, shifts[b].t <= shifts[i].t + half {
                if !shifts[b].jump { let c = w[b] ? 1 : 0; sx[c] += shifts[b].dx; sy[c] += shifts[b].dy; ss[c] += shifts[b].ds; k[c] += 1 }
                b += 1
            }
            while a < i, shifts[a].t < shifts[i].t - half {
                if !shifts[a].jump { let c = w[a] ? 1 : 0; sx[c] -= shifts[a].dx; sy[c] -= shifts[a].dy; ss[c] -= shifts[a].ds; k[c] -= 1 }
                a += 1
            }
            let c = w[i] ? 1 : 0
            if !shifts[i].jump, k[c] > 0 { out[i] = (sx[c] / Double(k[c]), sy[c] / Double(k[c]), ss[c] / Double(k[c])) }
        }
        return out
    }

    /// The measure of a clip from its shifts (time order) and looks.
    static func measure(shifts: [Shift], looks: [Look], fps: Double, dur: Double, frames: Int, capped: Bool) -> Measure {
        let P = pan(of: shifts, fps: fps)
        // a second exists when the clip reaches into it or a shift lies in it: never a sliver from rounding (a 2 s clip
        // read at 23.976 whose last shift sits a hair under 2 s has two seconds, not three)
        let span = max((dur - 1e-6).rounded(.up), (shifts.last?.t).map { $0.rounded(.down) + 1 } ?? 0)
        let nSec = max(0, min(Int(maxSeconds) + 1, Int(span)))
        var acc = [(n: Int, jumps: Int, pan: Double, sq: Double, sharp: Double, luma: Double, looks: Int)](repeating: (0, 0, 0, 0, 0, 0, 0), count: nSec)
        for (i, s) in shifts.enumerated() {
            let k = Int(s.t.rounded(.down))
            guard k >= 0, k < nSec else { continue }
            if s.jump || P[i] == nil { acc[k].jumps += 1; continue }
            // the scale term as edge motion: a car driving forward is camera movement, its bumps along the lens are shake
            let p = P[i]!, jx = s.dx - p.dx, jy = s.dy - p.dy, js = (s.ds - p.ds) * scaleEdge, ps = p.ds * scaleEdge
            acc[k].n += 1; acc[k].pan += (p.dx * p.dx + p.dy * p.dy + ps * ps).squareRoot(); acc[k].sq += jx * jx + jy * jy + js * js
        }
        for l in looks {
            let k = Int(l.t.rounded(.down))
            guard k >= 0, k < nSec else { continue }
            acc[k].sharp += l.sharp; acc[k].luma += l.luma; acc[k].looks += 1
        }
        let seconds = acc.enumerated().map { k, a -> Second in
            let n = Double(a.n)
            return Second(t: k, n: a.n, jumps: a.jumps,
                          pan: a.n > 0 ? a.pan / n * fps * 100 : 0,
                          shake: a.n >= minFrames ? (a.sq / n).squareRoot() * 100 : nil,
                          sharp: a.looks > 0 ? a.sharp / Double(a.looks) : nil,
                          luma: a.looks > 0 ? a.luma / Double(a.looks) : nil)
        }
        let shakes = seconds.filter(\.calm).compactMap(\.shake).sorted()
        let median: Double? = shakes.isEmpty ? nil : shakes.count % 2 == 1 ? shakes[shakes.count / 2] : (shakes[shakes.count / 2 - 1] + shakes[shakes.count / 2]) / 2
        return Measure(fps: fps, dur: dur, frames: frames, capped: capped, seconds: seconds, shake: median, worst: shakes.last, pan: seconds.map(\.pan).max() ?? 0)
    }

    /// The page's sharpness and brightness of one frame's luma plane (`w × h`, 0 … 1, row-major): the mean absolute Laplacian
    /// on every other pixel, over `sharpFull`, capped at 1, as the page's `pix` does on its 320 × 180 canvas, and the mean.
    static func look(luma Y: [Float], width w: Int, height h: Int, t: Double) -> Look? {
        guard w >= 3, h >= 3, Y.count >= w * h else { return nil }
        var sum = 0.0, lap = 0.0, ln = 0
        for v in Y.prefix(w * h) { sum += Double(v) }
        var y = 1
        while y < h - 1 {
            var x = 1
            while x < w - 1 {
                let j = y * w + x
                lap += Double(abs(4 * Y[j] - Y[j - 1] - Y[j + 1] - Y[j - w] - Y[j + w])); ln += 1
                x += 2
            }
            y += 2
        }
        return Look(t: t, sharp: min(1, (ln > 0 ? lap / Double(ln) : 0) / sharpFull), luma: sum / Double(w * h))
    }
}
