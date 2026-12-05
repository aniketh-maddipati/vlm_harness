import Foundation

/// The sky held steady through a whole clip: the parts that are plain maths. The stills finder (`LookMasks.sky`, gated by
/// Vision's scene label, `SetsMasks.sky`) is found again in each frame; on its own that mask flickers (a frame's gate
/// falls under the threshold and the sky vanishes for a frame, a cloud's edge joins one frame and not the next) and its
/// edge wanders. Here the frames' findings become one mask per frame that holds still:
///
/// 1. One decision per half second, not per frame (`present`): a frame has sky when enough of the frames around it
///    pass the label gate with a sky found, so one frame whose gate failed keeps its sky, and a clip that pans down
///    from the sky onto water loses it (the colour finder alone takes water and snow for sky; the label does not).
///    Frames without sky get an empty mask, so the sky fades out over the steady step's few frames instead of jumping.
/// 2. Each frame's mask is the weighted mean of its neighbours' findings (±`radius` frames, a Gaussian in time) moved
///    into its own place by the camera's motion between them (`Shift`, measured by the caller: Vision's translational
///    registration in the app and in `masklab-skyclip`). A frame where the finder found nothing is left out of the mean,
///    not counted as "no sky".
/// 3. The mean is made firm again around one half (`firm`), so a pixel that is sky in most neighbours is sky, and the
///    edge keeps the finder's own softness.
///
/// It is a whole-clip pass (about 80 ms a frame at 960 px for the finder and registration, measured in `masklab-skyclip`):
/// the app runs it in the background per clip content key and caches the result, never on scrub, play or a slider drag.
/// No model beyond Vision's scene label, the same as stills; with Vision off (`gate` nil everywhere) the clip's sky is
/// what the colour finder sees, decided the same way. Measured in `Tools/masklab` (`sky/clip`, README "Sky on a
/// clip"). Foundation only: it runs in the Linux Swift sandbox too.
nonisolated enum SkimSky {
    typealias Plane = LookMasks.Plane

    /// Camera motion from the previous frame to this one, in the plane's pixels: content at (x, y) in the previous frame
    /// is at (x + dx, y + dy) in this one. The first frame's is zero.
    struct Shift: Equatable, Sendable {
        var dx: Double
        var dy: Double
        static let zero = Shift(dx: 0, dy: 0)
    }

    /// The share of the frames around a frame (±`presenceWindow`) whose own label gate must pass, with a sky found, for
    /// that frame to have sky.
    static let presenceShare = 0.4
    static let presenceWindow = 12
    /// Frames each side that a frame's mask is made from (at 24 to 30 fps about a third of a second each way), and the
    /// Gaussian's width in frames.
    static let radius = 8
    static let sigma = 4.0
    /// The mean is made firm between these: under `firmLow` none, over `firmHigh` all, a smooth step between.
    static let firmLow: Float = 0.3
    static let firmHigh: Float = 0.7

    /// Which frames have sky, from each frame's gate score (`LookMasks.skyScore`, nil where the label failed) and whether
    /// the colour finder found a sky there. Vision not run at all (`visionRan` false): the finder's own findings decide,
    /// at the same share.
    static func present(gates: [Double?], found: [Bool], visionRan: Bool = true, window: Int = presenceWindow, share: Double = presenceShare) -> [Bool] {
        let n = max(gates.count, found.count)
        guard n > 0 else { return [] }
        let pass = (0..<n).map { i -> Int in
            let f = i < found.count ? found[i] : false
            let g = i < gates.count ? gates[i] != nil : false
            return f && (g || !visionRan) ? 1 : 0
        }
        var prefix = [0]
        for p in pass { prefix.append(prefix.last! + p) }
        return (0..<n).map { t in
            let a = max(0, t - window), b = min(n - 1, t + window)
            return Double(prefix[b + 1] - prefix[a]) / Double(b - a + 1) >= share
        }
    }

    /// A frame whose own label failed keeps its finding only if it overlaps the nearest labelled frame's this much.
    static let agreeIoU = 0.5

    /// What `steady` takes: a frame's finding where it has sky (nil where the finder found none there, to be filled from its
    /// neighbours), an empty mask where it has none. Inside a half second with sky, a frame whose own label failed and whose
    /// finding does not overlap the nearest frame that passed (moved by the camera's motion; `agreeIoU`) counts as no sky:
    /// a pan that ends on water a few frames before the clip does, where the colour finder takes the water.
    static func inputs(found: [Plane?], present: [Bool], gates: [Double?] = [], shifts: [Shift] = [], width: Int, height: Int) -> [Plane?] {
        let empty = Plane(width: width, height: height)
        let pos = positions(shifts.count == found.count ? shifts : [Shift](repeating: .zero, count: found.count))
        let labelled = found.indices.filter { $0 < gates.count && gates[$0] != nil && found[$0] != nil }
        return found.indices.map { i in
            guard i < present.count, present[i] else { return empty }
            guard let f = found[i], i < gates.count, gates[i] == nil,
                  let j = labelled.min(by: { abs($0 - i) < abs($1 - i) }), let g = found[j] else { return found[i] }
            return overlap(g, f, offsetX: pos[i].dx - pos[j].dx, offsetY: pos[i].dy - pos[j].dy) >= agreeIoU ? f : empty
        }
    }

    /// IoU of `a` moved by (ox, oy) with `b`, at one half, over the pixels `a` covers once moved.
    static func overlap(_ a: Plane, _ b: Plane, offsetX ox: Double = 0, offsetY oy: Double = 0) -> Double {
        guard a.width == b.width, a.height == b.height else { return 0 }
        let w = a.width, h = a.height
        var both = 0, either = 0
        for y in 0..<h {
            let sy = Int((Double(y) - oy).rounded())
            guard sy >= 0, sy < h else { continue }
            for x in 0..<w {
                let sx = Int((Double(x) - ox).rounded())
                guard sx >= 0, sx < w else { continue }
                let p = a.values[sy * w + sx] >= 0.5, q = b.values[y * w + x] >= 0.5
                if p && q { both += 1 }
                if p || q { either += 1 }
            }
        }
        return either > 0 ? Double(both) / Double(either) : 1
    }

    /// Where each frame sits relative to the first: the running sum of the shifts.
    static func positions(_ shifts: [Shift]) -> [Shift] {
        var x = 0.0, y = 0.0
        return shifts.enumerated().map { i, s in
            if i > 0 { x += s.dx; y += s.dy }
            return Shift(dx: x, dy: y)
        }
    }

    /// The smooth step that makes the mean firm again.
    static func firm(_ v: Float, low: Float = firmLow, high: Float = firmHigh) -> Float {
        let t = min(1, max(0, (v - low) / (high - low)))
        return t * t * (3 - 2 * t)
    }

    /// One steady mask per frame from the frames' own findings (`found[i]` nil: nothing found in frame i) and the camera
    /// motion between frames. All found planes must share one size. Nil when nothing was found anywhere. A frame with no
    /// finding within `radius` takes the nearest finding before or after it, moved into place.
    static func steady(_ found: [Plane?], shifts: [Shift], radius: Int = radius, sigma: Double = sigma) -> [Plane]? {
        guard let first = found.compactMap({ $0 }).first else { return nil }
        let w = first.width, h = first.height, n = found.count
        guard found.allSatisfy({ $0 == nil || ($0!.width == w && $0!.height == h) }) else { return nil }
        let pos = positions(shifts.count == n ? shifts : [Shift](repeating: .zero, count: n))
        let have = found.indices.filter { found[$0] != nil }
        var out: [Plane] = []
        out.reserveCapacity(n)
        for t in 0..<n {
            var near = have.filter { abs($0 - t) <= radius }
            if near.isEmpty, let c = have.min(by: { abs($0 - t) < abs($1 - t) }) { near = [c] }
            var sum = [Float](repeating: 0, count: w * h), weight = [Float](repeating: 0, count: w * h)
            for s in near {
                guard let m = found[s] else { continue }
                let wt = Float(exp(-Double((s - t) * (s - t)) / (2 * sigma * sigma)))
                // Frame s's content at (x, y) sits at (x + ox, y + oy) in frame t.
                let ox = pos[t].dx - pos[s].dx, oy = pos[t].dy - pos[s].dy
                accumulate(m, offsetX: ox, offsetY: oy, weight: wt, into: &sum, &weight, width: w, height: h)
            }
            var p = Plane(width: w, height: h)
            // A pixel no neighbour covers (moved in from outside the frame) takes the nearest covered value in its row,
            // then column; sky does not end at the frame's edge.
            for i in 0..<(w * h) { p.values[i] = weight[i] > 0 ? firm(sum[i] / weight[i]) : -1 }
            fillUncovered(&p)
            out.append(p)
        }
        return out
    }

    /// Adds `m`, moved by (ox, oy) with bilinear sampling, into the running sums; pixels it does not cover add nothing.
    private static func accumulate(_ m: Plane, offsetX ox: Double, offsetY oy: Double, weight wt: Float,
                                   into sum: inout [Float], _ weight: inout [Float], width w: Int, height h: Int) {
        if abs(ox) < 1e-6 && abs(oy) < 1e-6 {
            for i in 0..<(w * h) { sum[i] += wt * m.values[i]; weight[i] += wt }
            return
        }
        for y in 0..<h {
            let sy = Double(y) - oy
            guard sy >= 0, sy <= Double(h - 1) else { continue }
            let y0 = min(h - 2, Int(sy.rounded(.down))), fy = Float(sy - Double(y0))
            for x in 0..<w {
                let sx = Double(x) - ox
                guard sx >= 0, sx <= Double(w - 1) else { continue }
                let x0 = min(w - 2, Int(sx.rounded(.down))), fx = Float(sx - Double(x0))
                let a = m.values[y0 * w + x0], b = m.values[y0 * w + x0 + 1], c = m.values[(y0 + 1) * w + x0], d = m.values[(y0 + 1) * w + x0 + 1]
                let v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
                sum[y * w + x] += wt * v; weight[y * w + x] += wt
            }
        }
    }

    /// Values of -1 (uncovered) take the nearest covered value along their row, then along their column, else 0.
    private static func fillUncovered(_ p: inout Plane) {
        let w = p.width, h = p.height
        guard p.values.contains(where: { $0 < 0 }) else { return }
        // Along a line of `count` values starting at `start`, `step` apart: each uncovered value takes the nearest covered one.
        func line(_ start: Int, _ step: Int, _ count: Int) {
            var prev = -1, k = 0
            var nextCovered = [Int](repeating: -1, count: count)
            var nxt = -1
            for j in stride(from: count - 1, through: 0, by: -1) { if p.values[start + j * step] >= 0 { nxt = j }; nextCovered[j] = nxt }
            while k < count {
                let i = start + k * step
                if p.values[i] >= 0 { prev = k } else {
                    let n = nextCovered[k]
                    let pick = prev < 0 ? n : (n < 0 ? prev : (k - prev <= n - k ? prev : n))
                    if pick >= 0 { p.values[i] = p.values[start + pick * step] }
                }
                k += 1
            }
        }
        for y in 0..<h { line(y * w, 1, w) }
        for x in 0..<w { line(x, w, h) }
        for i in 0..<(w * h) where p.values[i] < 0 { p.values[i] = 0 }
    }

    // MARK: Measures (the mask lab's, repeated here so the app's tests hold the same numbers)

    /// Flicker between two consecutive frames' masks: the share of pixels whose side of one half changes, after moving
    /// the previous mask by the camera's motion. Zero for a mask that holds still on the scene.
    static func flicker(_ a: Plane, _ b: Plane, shift: Shift = .zero) -> Double {
        guard a.width == b.width, a.height == b.height, a.width > 0 else { return 0 }
        let w = a.width, h = a.height
        var changed = 0, counted = 0
        for y in 0..<h {
            let sy = Int((Double(y) - shift.dy).rounded())
            guard sy >= 0, sy < h else { continue }
            for x in 0..<w {
                let sx = Int((Double(x) - shift.dx).rounded())
                guard sx >= 0, sx < w else { continue }
                counted += 1
                if (a.values[sy * w + sx] >= 0.5) != (b.values[y * w + x] >= 0.5) { changed += 1 }
            }
        }
        return counted > 0 ? Double(changed) / Double(counted) : 0
    }
}
