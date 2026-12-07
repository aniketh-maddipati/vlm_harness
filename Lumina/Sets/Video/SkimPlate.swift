import Foundation

/// Removing a followed shape from a still-camera clip (Skim ▸ Viewer ▸ Remove), the parts that are plain maths: the
/// **clean plate**. For each pixel, the median of the clip's own frames where the shape does not cover it, so what
/// fills the hole is the scene as the camera saw it, with its own grain, and nothing is invented. It holds only when
/// the camera did not move (the pixels outside the shape agree from frame to frame: `shake`); otherwise the removal
/// says so and is not made. What no frame shows behind the shape (`unseen`: someone who never moves) is filled from the
/// scene around it (`fill`), and the answer says how much was. The patch file is `SkimPatch`
/// (Mac). Foundation only: it runs in the Linux Swift sandbox too.
nonisolated enum SkimPlate {
    typealias Box = LookMasks.Box
    typealias Point = LookMasks.Point

    /// Frames the plate is made from at most (evenly across the clip), and the most pixels a crop may hold (a 4K
    /// frame's worth), which bounds the memory: frames × pixels × 3 bytes.
    static let maxFrames = 48
    static let maxPixels = 3840 * 2160
    /// The area around the shape's union box that goes into the plate, as a fraction of the frame's long edge.
    static let pad = 0.03
    /// The most the frames may differ outside the shape (mean of |difference| on 0 … 255) for the camera to count as
    /// still, and the most of the hole that may show in no frame.
    static let steadyMax = 6.0
    static let unseenMax = 0.02
    /// Pixels the hole is grown by before the plate is taken, so the shape's own edge is never in it.
    static let margin = 3

    /// A crop of the frame, in pixels.
    struct Crop: Equatable, Sendable { var x: Int, y: Int, w: Int, h: Int }

    /// The crop that holds every box (fractions from the top left) and `pad` around them, in a frame `width × height`;
    /// nil when there is no box.
    static func crop(_ boxes: [Box], width: Int, height: Int, pad: Double = pad) -> Crop? {
        guard width > 0, height > 0, let f = boxes.first else { return nil }
        var x0 = f.x, y0 = f.y, x1 = f.x + f.w, y1 = f.y + f.h
        for b in boxes.dropFirst() { x0 = min(x0, b.x); y0 = min(y0, b.y); x1 = max(x1, b.x + b.w); y1 = max(y1, b.y + b.h) }
        let long = Double(max(width, height)), px = pad * long
        let l = max(0, Int((x0 * Double(width) - px).rounded(.down))), t = max(0, Int((y0 * Double(height) - px).rounded(.down)))
        let r = min(width, Int((x1 * Double(width) + px).rounded(.up))), b = min(height, Int((y1 * Double(height) + px).rounded(.up)))
        guard r > l, b > t else { return nil }
        return Crop(x: l, y: t, w: r - l, h: b - t)
    }

    /// `n` frame numbers spread evenly over `frames` (all of them when there are fewer).
    static func picks(frames: Int, n: Int = maxFrames) -> [Int] {
        guard frames > 0, n > 0 else { return [] }
        if frames <= n { return Array(0..<frames) }
        return (0..<n).map { Int((Double($0) + 0.5) * Double(frames) / Double(n)) }
    }

    /// An outline in fractions of the whole frame, as fractions of `crop`.
    static func inCrop(_ outline: [[Point]], crop c: Crop, width: Int, height: Int) -> [[Point]] {
        outline.map { l in l.map { Point(x: ($0.x * Double(width) - Double(c.x)) / Double(c.w), y: ($0.y * Double(height) - Double(c.y)) / Double(c.h)) } }
    }

    /// The plate of a crop: RGB, 3 bytes a pixel; for each pixel how many frames showed it; and the share of the hole
    /// (pixels some frame's mask covers) that no frame showed.
    struct Plate: Equatable, Sendable {
        var rgb: [UInt8]
        var seen: [UInt16]
        var unseen: Double
    }

    /// The clean plate from frames of one crop (`width × height`, RGB, 3 bytes a pixel) and the shape's mask in each
    /// (0 … 1, the crop's size): per pixel and channel, the median of the frames where the mask is under 0.5. A pixel
    /// no frame shows takes the median of all of them (and counts in `unseen`). Nil when the sizes do not agree.
    static func plate(frames: [[UInt8]], masks: [LookMasks.Plane], width: Int, height: Int) -> Plate? {
        let n = width * height
        guard n > 0, !frames.isEmpty, frames.count == masks.count, frames.allSatisfy({ $0.count == n * 3 }),
              masks.allSatisfy({ $0.width == width && $0.height == height }) else { return nil }
        var rgb = [UInt8](repeating: 0, count: n * 3), seen = [UInt16](repeating: 0, count: n)
        var hole = 0, never = 0
        var showing: [Int] = [], v: [UInt8] = []
        showing.reserveCapacity(frames.count); v.reserveCapacity(frames.count)
        for i in 0..<n {
            showing.removeAll(keepingCapacity: true)
            for k in frames.indices where masks[k].values[i] < 0.5 { showing.append(k) }
            if showing.count < frames.count { hole += 1; if showing.isEmpty { never += 1 } }
            seen[i] = UInt16(min(Int(UInt16.max), showing.count))
            if showing.isEmpty { showing.append(contentsOf: frames.indices) }
            for ch in 0..<3 {
                v.removeAll(keepingCapacity: true)
                for k in showing { v.append(frames[k][i * 3 + ch]) }
                v.sort()
                rgb[i * 3 + ch] = v[v.count / 2]
            }
        }
        return Plate(rgb: rgb, seen: seen, unseen: hole > 0 ? Double(never) / Double(hole) : 0)
    }

    /// How much the camera moved: for each frame, the mean |difference| (0 … 255) from the plate over the pixels no
    /// mask ever covers (every `step`-th one), and the median of those. 0 for a still camera on a still scene.
    static func shake(frames: [[UInt8]], masks: [LookMasks.Plane], plate: Plate, width: Int, height: Int, step: Int = 3) -> Double {
        let n = width * height
        guard n > 0, !frames.isEmpty, frames.count == masks.count, plate.rgb.count == n * 3 else { return 0 }
        // the pixels no mask ever covers
        var clear = [Bool](repeating: true, count: n)
        for m in masks { for i in 0..<n where m.values[i] >= 0.5 { clear[i] = false } }
        var per: [Double] = []
        for k in frames.indices where frames[k].count == n * 3 {
            var sum = 0, count = 0
            for i in stride(from: 0, to: n, by: max(1, step)) where clear[i] {
                for ch in 0..<3 { sum += abs(Int(frames[k][i * 3 + ch]) - Int(plate.rgb[i * 3 + ch])) }
                count += 3
            }
            if count > 0 { per.append(Double(sum) / Double(count)) }
        }
        guard !per.isEmpty else { return 0 }
        per.sort()
        return per[per.count / 2]
    }

    /// Why a removal is not made, in the user's words; nil when it can be. `unseen`: the share of the hole no frame
    /// shows that could not be filled from around it either (0 when `fill` made it).
    static func refusal(shake: Double, unseen: Double) -> String? {
        if shake > steadyMax { return "The camera moves in this clip. Removing from the clip's own frames needs a still camera." }
        if unseen > unseenMax { return "Not enough of the scene shows behind it: \(Int((unseen * 100).rounded()))% of it is never seen. Save the matte instead." }
        return nil
    }

    // MARK: Filling what no frame shows

    // Someone who stands in one place the whole clip hides the same scene in every frame, so the plate has nothing
    // there. Those pixels are filled from the scene around them: for each, the place elsewhere in the plate whose
    // surroundings look most like its own, found coarse to fine (the idea of Wexler, Shechtman and Irani, "Space-time
    // video completion", 2004, searched as Barnes et al., "PatchMatch", 2009; written from the papers). Nothing is
    // taken from a kept shape (the plant in front of the person taken out), so it is the scene behind that grows in,
    // not the plant. It is a fill, not the scene: the answer says how much of the hole was made this way.

    /// Half the side of the square of surroundings compared (7 × 7 pixels), and the most pixels searched at one size
    /// (finer sizes take their places from the coarser one).
    static let fillRadius = 3
    static let fillSearch = 20_000

    private struct FillLevel { var w: Int, h: Int; var rgb: [UInt8]; var hole: [Bool]; var avoid: [Bool] }

    /// Fills `rgb` (`width × height`, 3 bytes a pixel) where `hole` is on from the picture where it is off, never from
    /// where `avoid` is on. False, with `rgb` as it was, when the sizes do not agree or there is nowhere to take from.
    static func fill(rgb: inout [UInt8], hole: [Bool], avoid: [Bool]? = nil, width: Int, height: Int) -> Bool {
        let n = width * height
        guard n > 0, rgb.count == n * 3, hole.count == n, avoid.map({ $0.count == n }) ?? true else { return false }
        guard hole.contains(true) else { return true }
        var levels = [FillLevel(w: width, h: height, rgb: rgb, hole: hole, avoid: avoid ?? [Bool](repeating: false, count: n))]
        // Halve until the hole is a few pixels deep, so the coarsest guess is near the scene around it.
        var depth = fillDepth(hole, width, height)
        while depth > 4, min(levels[levels.count - 1].w, levels[levels.count - 1].h) >= 48, levels.count < 8 {
            levels.append(fillHalf(levels[levels.count - 1])); depth = (depth + 1) / 2
        }
        var rng: UInt64 = 0x9E3779B97F4A7C15
        var nnf: [Int32] = []
        for k in stride(from: levels.count - 1, through: 0, by: -1) {
            let coarser: (nnf: [Int32], w: Int, h: Int)? = k < levels.count - 1 ? (nnf, levels[k + 1].w, levels[k + 1].h) : nil
            guard fillSolve(&levels[k], from: coarser, nnf: &nnf, last: k == 0, rng: &rng) else { return false }
        }
        rgb = levels[0].rgb
        return true
    }

    /// How deep the hole is: the most steps (left, right, up, down) from one of its pixels to a pixel outside it.
    private static func fillDepth(_ hole: [Bool], _ w: Int, _ h: Int) -> Int {
        var d = [Int32](repeating: 0, count: w * h)
        let far = Int32(w + h)
        for y in 0..<h { for x in 0..<w where hole[y * w + x] {
            let i = y * w + x
            d[i] = min(x > 0 ? d[i - 1] + 1 : far, y > 0 ? d[i - w] + 1 : far)
        } }
        var most: Int32 = 0
        for y in stride(from: h - 1, through: 0, by: -1) { for x in stride(from: w - 1, through: 0, by: -1) where hole[y * w + x] {
            let i = y * w + x
            d[i] = min(d[i], x < w - 1 ? d[i + 1] + 1 : far, y < h - 1 ? d[i + w] + 1 : far)
            most = max(most, d[i])
        } }
        return Int(most)
    }

    /// The level at half the size: a pixel is hole (or avoided) when any of its four is; its colour is the mean of the
    /// ones outside the hole.
    private static func fillHalf(_ f: FillLevel) -> FillLevel {
        let w = (f.w + 1) / 2, h = (f.h + 1) / 2
        var c = FillLevel(w: w, h: h, rgb: [UInt8](repeating: 0, count: w * h * 3), hole: [Bool](repeating: false, count: w * h), avoid: [Bool](repeating: false, count: w * h))
        for y in 0..<h { for x in 0..<w {
            var sum = [0, 0, 0], count = 0, all = [0, 0, 0], total = 0
            for dy in 0..<2 { for dx in 0..<2 {
                let fx = 2 * x + dx, fy = 2 * y + dy
                guard fx < f.w, fy < f.h else { continue }
                let i = fy * f.w + fx
                if f.hole[i] { c.hole[y * w + x] = true }
                if f.avoid[i] { c.avoid[y * w + x] = true }
                for ch in 0..<3 { let v = Int(f.rgb[i * 3 + ch]); all[ch] += v; if !f.hole[i] { sum[ch] += v } }
                total += 1; if !f.hole[i] { count += 1 }
            } }
            for ch in 0..<3 { c.rgb[(y * w + x) * 3 + ch] = UInt8(count > 0 ? sum[ch] / count : all[ch] / max(1, total)) }
        } }
        return c
    }

    private static func fillRandom(_ rng: inout UInt64, _ below: Int) -> Int {
        rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17
        return Int(rng % UInt64(max(1, below)))
    }

    /// One size: every hole pixel gets the place its surroundings match best (`nnf`, started from the coarser size's,
    /// or from a first guess grown in from the hole's edge) and takes its colour from there.
    private static func fillSolve(_ f: inout FillLevel, from coarser: (nnf: [Int32], w: Int, h: Int)?, nnf: inout [Int32], last: Bool, rng: inout UInt64) -> Bool {
        let w = f.w, h = f.h, n = w * h, r = fillRadius
        // Places a colour may come from: the whole square in the picture, none of it hole or avoided.
        var bad = [Int32](repeating: 0, count: (w + 1) * (h + 1))
        for y in 0..<h { for x in 0..<w {
            bad[(y + 1) * (w + 1) + x + 1] = (f.hole[y * w + x] || f.avoid[y * w + x] ? 1 : 0) + bad[y * (w + 1) + x + 1] + bad[(y + 1) * (w + 1) + x] - bad[y * (w + 1) + x]
        } }
        var ok = [Bool](repeating: false, count: n), sources: [Int32] = []
        if w > 2 * r, h > 2 * r {
            for y in r..<(h - r) { for x in r..<(w - r) {
                let a = (y - r) * (w + 1) + x - r, b = (y + r + 1) * (w + 1) + x - r
                if bad[b + 2 * r + 1] - bad[b] - bad[a + 2 * r + 1] + bad[a] == 0 { ok[y * w + x] = true; sources.append(Int32(y * w + x)) }
            } }
        }
        guard !sources.isEmpty else { return false }
        let targets = (0..<n).filter { f.hole[$0] }
        var field = [Int32](repeating: -1, count: n)
        if let coarser {
            // The coarser size's places, twice as far, and their colours as the first guess.
            for p in targets {
                let x = p % w, y = p / w, c = coarser.nnf[min(coarser.h - 1, y / 2) * coarser.w + min(coarser.w - 1, x / 2)]
                var q = -1
                if c >= 0 { let qx = min(w - 1, 2 * (Int(c) % coarser.w) + x % 2), qy = min(h - 1, 2 * (Int(c) / coarser.w) + y % 2); if ok[qy * w + qx] { q = qy * w + qx } }
                if q < 0 { q = Int(sources[fillRandom(&rng, sources.count)]) }
                field[p] = Int32(q)
                for ch in 0..<3 { f.rgb[p * 3 + ch] = f.rgb[q * 3 + ch] }
            }
        } else {
            // The first guess: colours grown in from the hole's edge, a ring at a time (the kept shapes last).
            var known = f.hole.map { !$0 }, left = targets, strict = true
            while !left.isEmpty {
                var ring: [(Int, [Int])] = [], rest: [Int] = []
                for p in left {
                    let x = p % w, y = p / w
                    var sum = [0, 0, 0], count = 0
                    for (dx, dy) in [(-1, 0), (1, 0), (0, -1), (0, 1)] {
                        let qx = x + dx, qy = y + dy
                        guard qx >= 0, qy >= 0, qx < w, qy < h else { continue }
                        let q = qy * w + qx
                        guard known[q], !(strict && f.avoid[q]) else { continue }
                        for ch in 0..<3 { sum[ch] += Int(f.rgb[q * 3 + ch]) }
                        count += 1
                    }
                    if count > 0 { ring.append((p, sum.map { $0 / count })) } else { rest.append(p) }
                }
                if ring.isEmpty { if strict { strict = false; continue } else { break } }
                for (p, c) in ring { known[p] = true; for ch in 0..<3 { f.rgb[p * 3 + ch] = UInt8(c[ch]) } }
                left = rest
            }
            for p in targets { field[p] = sources[fillRandom(&rng, sources.count)] }
        }
        let search = targets.count <= fillSearch
        let rounds = search ? (coarser == nil ? 4 : 2) : 1
        var cost = [Int32](repeating: Int32.max, count: n)
        for round in 0..<rounds {
            f.rgb.withUnsafeBufferPointer { px in
                // How unlike the surroundings of `p` and `q` are: the mean squared difference over the square, leaving
                // out what is past the picture's edge and what is avoided (a kept shape never steers the match).
                func unlike(_ p: Int, _ q: Int, under limit: Int32) -> Int32 {
                    let x = p % w, y = p / w, shift = q - p
                    var sum = 0, count = 0
                    for dy in -r...r {
                        let py = y + dy
                        guard py >= 0, py < h else { continue }
                        for dx in -r...r {
                            let qx = x + dx
                            guard qx >= 0, qx < w else { continue }
                            let i = py * w + qx
                            if f.avoid[i] { continue }
                            let a = i * 3, b = (i + shift) * 3
                            let d0 = Int(px[a]) - Int(px[b]), d1 = Int(px[a + 1]) - Int(px[b + 1]), d2 = Int(px[a + 2]) - Int(px[b + 2])
                            sum += d0 * d0 + d1 * d1 + d2 * d2; count += 1
                        }
                        if limit < Int32.max, count > 0, sum > Int(limit) * (2 * r + 1) * (2 * r + 1) { return Int32.max }
                    }
                    return count > 0 ? Int32(min(Int(Int32.max) - 1, sum / count)) : Int32.max - 1
                }
                for p in targets { cost[p] = unlike(p, Int(field[p]), under: Int32.max) }
                guard search else { return }
                for pass in 0..<4 {
                    let forward = pass % 2 == 0, step = forward ? -1 : 1
                    for k in (forward ? targets : Array(targets.reversed())) {
                        let x = k % w, y = k / w
                        func attempt(_ q: Int) {
                            guard q >= 0, q < n, ok[q], q != Int(field[k]) else { return }
                            let c = unlike(k, q, under: cost[k])
                            if c < cost[k] { cost[k] = c; field[k] = Int32(q) }
                        }
                        // The neighbours' places, one step on: what is beside a good match is likely a good match.
                        if x + step >= 0, x + step < w, field[k + step] >= 0 { attempt(Int(field[k + step]) - step) }
                        if y + step >= 0, y + step < h, field[k + step * w] >= 0 { attempt(Int(field[k + step * w]) - step * w) }
                        // Then anywhere, nearer each time.
                        var reach = max(w, h)
                        while reach >= 1 {
                            let bx = Int(field[k]) % w, by = Int(field[k]) / w
                            let qx = bx + fillRandom(&rng, 2 * reach + 1) - reach, qy = by + fillRandom(&rng, 2 * reach + 1) - reach
                            if qx >= 0, qy >= 0, qx < w, qy < h { attempt(qy * w + qx) }
                            reach /= 2
                        }
                    }
                }
            }
            // Each hole pixel's colour from the squares that cover it: their mean while still searching; at the end,
            // on the picture's own size, the one from the best-matching square, so the grain is the scene's own.
            let sharp = last && round == rounds - 1
            var sum = [Int](repeating: 0, count: sharp ? 0 : n * 3), count = [Int32](repeating: 0, count: sharp ? 0 : n)
            var best = [Int32](repeating: Int32.max, count: sharp ? n : 0), out = f.rgb
            for p in targets {
                let x = p % w, y = p / w, q = Int(field[p])
                for dy in -r...r { for dx in -r...r {
                    let tx = x + dx, ty = y + dy
                    guard tx >= 0, ty >= 0, tx < w, ty < h else { continue }
                    let t = ty * w + tx
                    guard f.hole[t] else { continue }
                    let s = (q + dy * w + dx) * 3
                    if sharp {
                        if cost[p] < best[t] { best[t] = cost[p]; out[t * 3] = f.rgb[s]; out[t * 3 + 1] = f.rgb[s + 1]; out[t * 3 + 2] = f.rgb[s + 2] }
                    } else {
                        sum[t * 3] += Int(f.rgb[s]); sum[t * 3 + 1] += Int(f.rgb[s + 1]); sum[t * 3 + 2] += Int(f.rgb[s + 2]); count[t] += 1
                    }
                } }
            }
            if !sharp { for t in targets where count[t] > 0 { for ch in 0..<3 { out[t * 3 + ch] = UInt8(sum[t * 3 + ch] / Int(count[t])) } } }
            f.rgb = out
        }
        nnf = field
        return true
    }

    /// The patch's file name for a clip: the clip's name (without its extension) and " patch.mov".
    static func patchName(clip: String) -> String? {
        let stem = ((clip.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? "") as NSString).deletingPathExtension
        return SkimExport.safeName(stem + " patch.mov", allowed: ["mov"])
    }
}
