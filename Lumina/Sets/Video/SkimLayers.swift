import Foundation

/// Skim ▸ Viewer ▸ Outline: **every layer in a frame**, found without a click, the parts that are plain maths.
/// Vision's own finders give one shape for things that touch (a plant and the person behind it); its prompted
/// segmenter gives just the one under a point. So the Mac asks it about a spread of points over the frame
/// (`seeds`, the middle first), and each answer that is not one already listed (`keeps`) is a layer the page offers:
/// point at it, click it, no drawing. Measured 2026-12-06 on 1280 px frames of the owner's clips: 60 points, about
/// 70 ms each, 23 to 33 layers a frame (a fence as one layer, each person behind it another, single trees, each
/// bottle on a table). Layers may lie inside one another (a person and the bag they carry); the page takes the
/// smallest under the pointer. The requests are `SkimLayerFinder` (Mac). Foundation only: it runs in the Linux Swift
/// sandbox too.
nonisolated enum SkimLayers {
    typealias Plane = LookMasks.Plane
    typealias Point = LookMasks.Point

    /// Points asked about in one frame, and the layers listed at most.
    static let seedCount = 60
    static let most = 40
    /// Two answers that overlap this much (IoU) are one layer.
    static let sameAs = 0.8
    /// A layer is at least this much of the frame and at most this much (the rest is the scene, not a thing in it).
    static let minArea = 0.002
    static let maxArea = 0.6
    /// The holes between layers asked about after the spread of points (`gaps`): from this many cells of the small
    /// mask on, and this many at most. Measured 2026-12-06 on DAVIS (30 frames, 60 hand-labelled things): 23.4 → 29.6
    /// layers a frame, and the layer that best fits each thing 0.694 → 0.702 IoU. A smaller `minArea` (0.0008,
    /// 0.0004) lists more layers still and fits the things no better, so it stays.
    static let gapCells = 6
    static let gapMost = 24
    /// The long side masks are compared at.
    static let side = 256
    /// The longest one frame's search may take.
    static let budget: TimeInterval = 30
    /// Frames whose layers stay in memory.
    static let frames = 4
    /// Vision's classifier names a layer a person from this score on its "people" label (measured: people 0.71 to
    /// 0.86, everything else under 0.35; its other labels do not name layers well enough to show).
    static let personScore = 0.6
    /// People asked about by their own box first (Vision's human detector), at most, and from this confidence on.
    static let maxPeople = 12
    static let humanScore = 0.5

    /// Whether an answer's edge is moved onto the frame's own edges (a guided filter on the frame's luminance) before
    /// it is outlined. Off since 2026-12-06: against DAVIS's hand labels (60 objects, 854 × 480, one click each) the
    /// snap as the app ran it lowered IoU 0.794 → 0.785 and boundary F at 3 px 0.794 → 0.778, and at a radius of 2 px
    /// it changed nothing (0.795 / 0.791). Vision's own edge is the better one, and the snap was most of a click's
    /// time in a Debug build (docs/masking/OUTLINING.md).
    static let snaps = false

    /// The points asked about, as fractions from the top left: a grid of about `count` in the frame's own proportions,
    /// the middle of the frame first, so what the shot is of is listed first.
    static func seeds(width: Int, height: Int, count: Int = seedCount) -> [Point] {
        guard width > 0, height > 0, count > 0 else { return [] }
        let aspect = Double(width) / Double(height)
        let cols = max(1, min(count, Int((Double(count) * aspect).squareRoot().rounded())))
        let rows = max(1, min(count, Int((Double(count) / Double(cols)).rounded())))
        var pts: [Point] = []
        for r in 0..<rows { for c in 0..<cols { pts.append(Point(x: (Double(c) + 0.5) / Double(cols), y: (Double(r) + 0.5) / Double(rows))) } }
        func far(_ p: Point) -> Double { let dx = (p.x - 0.5) * aspect, dy = p.y - 0.5; return dx * dx + dy * dy }
        return pts.enumerated().sorted { a, b in let x = far(a.element), y = far(b.element); return x != y ? x < y : a.offset < b.offset }.map(\.element)
    }

    /// A mask made small and on / off, for comparing.
    struct Small: Equatable, Sendable {
        var width: Int, height: Int
        var on: [Bool]
        var count: Int
        /// The cells its on cells lie within, ends included (the whole mask when not worked out): `iou` reads no
        /// further, so two layers apart cost nothing to compare.
        var x0 = 0, y0 = 0, x1 = Int.max, y1 = Int.max
        /// The share of the frame it covers.
        var area: Double { width * height > 0 ? Double(count) / Double(width * height) : 0 }
    }

    /// `p` at `side` on its long edge (its pixel centres sampled), on where it is at least a half.
    static func small(_ p: Plane, side: Int = side) -> Small? {
        guard !p.isEmpty, side > 0 else { return nil }
        let s = Double(side) / Double(max(p.width, p.height))
        let w = max(1, Int((Double(p.width) * s).rounded())), h = max(1, Int((Double(p.height) * s).rounded()))
        var on = [Bool](repeating: false, count: w * h), n = 0
        for y in 0..<h {
            let sy = min(p.height - 1, Int((Double(y) + 0.5) * Double(p.height) / Double(h)))
            for x in 0..<w {
                let sx = min(p.width - 1, Int((Double(x) + 0.5) * Double(p.width) / Double(w)))
                if p.values[sy * p.width + sx] >= 0.5 { on[y * w + x] = true; n += 1 }
            }
        }
        return boxed(Small(width: w, height: h, on: on, count: n))
    }

    /// A mask already drawn small, a byte a cell (on from 128): what the Mac makes of Vision's answer without ever
    /// holding it at full size.
    static func small(bytes: UnsafePointer<UInt8>, rowBytes: Int, width w: Int, height h: Int) -> Small? {
        guard w > 0, h > 0, rowBytes >= w else { return nil }
        var on = [Bool](repeating: false, count: w * h), n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1
        on.withUnsafeMutableBufferPointer { o in
            var y = 0
            while y < h {
                let row = bytes + y * rowBytes; var x = 0
                while x < w {
                    if row[x] >= 128 { o[y * w + x] = true; n += 1; if x < x0 { x0 = x }; if x > x1 { x1 = x }; if y < y0 { y0 = y }; y1 = y }
                    x += 1
                }
                y += 1
            }
        }
        var s = Small(width: w, height: h, on: on, count: n)
        if n > 0 { s.x0 = x0; s.y0 = y0; s.x1 = x1; s.y1 = y1 } else { s.x1 = -1; s.y1 = -1 }
        return s
    }

    /// `s` with the box of its on cells worked out.
    static func boxed(_ s: Small) -> Small {
        var x0 = s.width, y0 = s.height, x1 = -1, y1 = -1
        for y in 0..<s.height { for x in 0..<s.width where s.on[y * s.width + x] { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) } }
        var o = s
        if x1 >= 0 { o.x0 = x0; o.y0 = y0; o.x1 = x1; o.y1 = y1 } else { o.x0 = 0; o.y0 = 0; o.x1 = -1; o.y1 = -1 }
        return o
    }

    /// Whether the point (fractions from the top left) is on the mask.
    static func has(_ s: Small, _ p: Point) -> Bool {
        guard s.width > 0, s.height > 0, p.x >= 0, p.y >= 0, p.x <= 1, p.y <= 1 else { return false }
        return s.on[min(s.height - 1, Int(p.y * Double(s.height))) * s.width + min(s.width - 1, Int(p.x * Double(s.width)))]
    }

    /// How much two masks of one size overlap: intersection over union, 0 … 1 (0 when the sizes differ).
    static func iou(_ a: Small, _ b: Small) -> Double {
        guard a.width == b.width, a.height == b.height else { return 0 }
        // Only where both boxes lie: most layers are apart, and then there is nothing to count.
        let x0 = max(0, a.x0, b.x0), y0 = max(0, a.y0, b.y0), x1 = min(a.width - 1, a.x1, b.x1), y1 = min(a.height - 1, a.y1, b.y1)
        var both = 0
        if x0 <= x1, y0 <= y1 {
            a.on.withUnsafeBufferPointer { A in b.on.withUnsafeBufferPointer { B in
                var y = y0
                while y <= y1 { var i = y * a.width + x0; let e = y * a.width + x1; while i <= e { if A[i] && B[i] { both += 1 }; i += 1 }; y += 1 }
            } }
        }
        let either = a.count + b.count - both
        return either > 0 ? Double(both) / Double(either) : 0
    }

    /// Whether an answer is a new layer: a thing's size, and not one already listed.
    static func keeps(_ m: Small, among listed: [Small]) -> Bool {
        let a = m.area
        guard a >= minArea, a <= maxArea else { return false }
        return !listed.contains { iou($0, m) >= sameAs }
    }

    // MARK: Which point next, and where a layer is worked out

    /// The point to ask about next, as an index into `left`; nil when none is left. Points no listed layer covers go
    /// first: on the owner's frames they give 62 % of a frame's layers in a third of the asks, the points inside a
    /// layer the rest (what lies on or in it: a bag, a bottle on a table), and skipping those loses 38 % of the layers
    /// (measured 2026-12-06, 8 frames). Within each kind the point nearest `near` (where the pointer is) goes first,
    /// else the first in `left`'s own order (the middle of the frame first).
    static func next(_ left: [Point], listed: [Small], near: Point? = nil, aspect: Double = 1) -> Int? {
        guard !left.isEmpty else { return nil }
        var best: (i: Int, covered: Bool, far: Double)?
        for (i, p) in left.enumerated() {
            let covered = listed.contains { has($0, p) }
            let far: Double
            if let near { let dx = (p.x - near.x) * aspect, dy = p.y - near.y; far = dx * dx + dy * dy } else { far = 0 }
            if let b = best, (b.covered ? 1 : 0, b.far) <= (covered ? 1 : 0, far) { continue }
            best = (i, covered, far)
            if !covered && near == nil { break }
        }
        return best?.i
    }

    // MARK: Which layer a word names (SkimLayerNames)

    /// A word names no layer whose match (SigLIP's sigmoid for its cut-out against the word) is under this: on DAVIS
    /// 2017 val's first frames, 86 of 90 words for things not in the frame stayed under it, and every right answer was
    /// over it (the lowest 0.011).
    static let namedFloor = 0.006
    /// A layer over this share of the frame is a region more than a thing (the water around the swan, the lawn around
    /// the dog): its cut-out matches the word because the thing is in it. It gives way to a layer inside it whose own
    /// match is at least `namedInto` of its: 11 → 13 right of 23 asks (of the 16 a fitting layer was listed for), the
    /// same for every share from 0.4 to 0.6.
    static let namedBig = 0.25, namedInto = 0.5
    /// Two layers that match within this of each other are a tie, and the bigger one is the thing (the other a speck
    /// or a part of it). No change on the 23 asks from 0.8 up; it is here because a match moves by a few percent with
    /// the cut-out's pixels.
    static let namedTie = 0.85
    /// One layer lies inside another when this share of it does.
    static let namedInside = 0.9
    /// The other layers offered with the pick ("the plant on the left" chooses among them): a match within this of the pick's.
    static let namedAlso = 0.5

    /// The layers a word names, the pick first: the best match (of a near-tie, the bigger); from a big region, the best
    /// layer inside it that still matches; then the others that match nearly as well, best first. Empty when nothing reaches `namedFloor`.
    /// `p`: each layer's match; `areas`: its share of the frame; `holds[i]`: the layers inside layer i; `skip`: layers
    /// never offered (people: the page names those itself).
    static func named(_ p: [Double], areas: [Double], holds: [[Int]], skip: [Bool] = []) -> [Int] {
        let idx = p.indices.filter { !(skip.indices.contains($0) && skip[$0]) && areas.indices.contains($0) && holds.indices.contains($0) }
        guard let best = idx.max(by: { p[$0] < p[$1] }), p[best] >= namedFloor else { return [] }
        var pick = idx.filter { p[$0] >= namedTie * p[best] }.max(by: { areas[$0] < areas[$1] }) ?? best
        var steps = 0
        while areas[pick] >= namedBig, steps < 3, let kid = holds[pick].filter({ idx.contains($0) && p[$0] >= namedInto * p[pick] }).max(by: { p[$0] < p[$1] }) { pick = kid; steps += 1 }
        let also = idx.filter { $0 != pick && p[$0] >= max(namedFloor, namedAlso * p[pick]) }.sorted { p[$0] > p[$1] }
        return [pick] + also
    }

    /// Points in what no listed layer covers: the deepest cell of each patch of uncovered cells (joined by their
    /// sides, at the small size), the largest patch first; patches under `least` cells are left, `most` points at
    /// most. The spread of points is about 110 px apart on a 1280 px frame, so a small thing (a kite against the sky,
    /// a ball on the grass) gets none of them; the layers around it leave it as a hole, and a hole is asked about
    /// here. Asked after the spread, once.
    static func gaps(_ listed: [Small], least: Int = gapCells, most: Int = gapMost) -> [Point] {
        guard let f = listed.first, f.width > 0, f.height > 0 else { return [] }
        let w = f.width, h = f.height
        var open = [Bool](repeating: true, count: w * h)
        for s in listed where s.width == w && s.height == h && s.x1 >= s.x0 && s.y1 >= s.y0 {
            for y in max(0, s.y0)...min(h - 1, s.y1) { for x in max(0, s.x0)...min(w - 1, s.x1) where s.on[y * w + x] { open[y * w + x] = false } }
        }
        // How deep each open cell lies in its patch: steps to the nearest covered cell or the frame's edge.
        var deep = [Int](repeating: 0, count: w * h)
        for y in 0..<h { for x in 0..<w where open[y * w + x] { deep[y * w + x] = min(x > 0 ? deep[y * w + x - 1] : 0, y > 0 ? deep[(y - 1) * w + x] : 0) + 1 } }
        for y in stride(from: h - 1, through: 0, by: -1) { for x in stride(from: w - 1, through: 0, by: -1) where open[y * w + x] {
            deep[y * w + x] = min(deep[y * w + x], min(x < w - 1 ? deep[y * w + x + 1] : 0, y < h - 1 ? deep[(y + 1) * w + x] : 0) + 1)
        } }
        var seen = [Bool](repeating: false, count: w * h), patches: [(cells: Int, at: Int)] = [], stack: [Int] = []
        for start in 0..<(w * h) where open[start] && !seen[start] {
            var cells = 0, best = start
            seen[start] = true; stack.append(start)
            while let i = stack.popLast() {
                cells += 1
                if deep[i] > deep[best] || (deep[i] == deep[best] && i < best) { best = i }
                let x = i % w, y = i / w
                if x > 0, open[i - 1], !seen[i - 1] { seen[i - 1] = true; stack.append(i - 1) }
                if x < w - 1, open[i + 1], !seen[i + 1] { seen[i + 1] = true; stack.append(i + 1) }
                if y > 0, open[i - w], !seen[i - w] { seen[i - w] = true; stack.append(i - w) }
                if y < h - 1, open[i + w], !seen[i + w] { seen[i + w] = true; stack.append(i + w) }
            }
            if cells >= least { patches.append((cells, best)) }
        }
        return patches.sorted { $0.cells != $1.cells ? $0.cells > $1.cells : $0.at < $1.at }.prefix(most)
            .map { Point(x: (Double($0.at % w) + 0.5) / Double(w), y: (Double($0.at / w) + 0.5) / Double(h)) }
    }

    /// A rectangle of pixels in the frame.
    struct Crop: Equatable, Sendable { var x: Int, y: Int, w: Int, h: Int }

    /// Where in a `width` × `height` frame a layer is worked out: the box of its small mask, a cell more each way (the
    /// small mask samples), and `pad` pixels beyond for the edge snap's reach. A layer is a few percent of the frame, so
    /// its edge snap, box and outline read that much and not the frame: per layer 8 ms → about 1 ms, and without the
    /// optimiser (the Debug build Lumina Dev and Lumina Skim's hot builds are) 1.4 s → a few tens of ms.
    static func crop(_ s: Small, width: Int, height: Int, pad: Int) -> Crop? {
        guard s.count > 0, s.x1 >= s.x0, s.y1 >= s.y0, s.width > 0, s.height > 0, width > 0, height > 0 else { return nil }
        let fx = Double(width) / Double(s.width), fy = Double(height) / Double(s.height)
        let x0 = max(0, Int((Double(max(0, s.x0) - 1) * fx).rounded(.down)) - pad), y0 = max(0, Int((Double(max(0, s.y0) - 1) * fy).rounded(.down)) - pad)
        let x1 = min(width, Int((Double(min(s.width - 1, s.x1) + 2) * fx).rounded(.up)) + pad), y1 = min(height, Int((Double(min(s.height - 1, s.y1) + 2) * fy).rounded(.up)) + pad)
        guard x1 > x0, y1 > y0 else { return nil }
        return Crop(x: x0, y: y0, w: x1 - x0, h: y1 - y0)
    }

    /// `p`'s pixels inside `c`.
    static func part(_ p: Plane, _ c: Crop) -> Plane? {
        guard c.x >= 0, c.y >= 0, c.w > 0, c.h > 0, c.x + c.w <= p.width, c.y + c.h <= p.height else { return nil }
        var out = Plane(width: c.w, height: c.h)
        p.values.withUnsafeBufferPointer { src in out.values.withUnsafeMutableBufferPointer { dst in
            for y in 0..<c.h { dst.baseAddress!.advanced(by: y * c.w).update(from: src.baseAddress!.advanced(by: (c.y + y) * p.width + c.x), count: c.w) }
        } }
        return out
    }

    /// A layer worked out inside `c` (its mask there, edge snapped), as it lies in the whole frame: box, share of the
    /// frame, outline. nil when nothing of it is on.
    static func placed(_ mask: Plane, in c: Crop, width: Int, height: Int) -> (box: LookMasks.Box, area: Double, outline: [[Point]])? {
        guard mask.width == c.w, mask.height == c.h, width > 0, height > 0, let b = LookMasks.box(mask) else { return nil }
        let W = Double(width), H = Double(height), cw = Double(c.w), ch = Double(c.h), cx = Double(c.x), cy = Double(c.y)
        let box = LookMasks.Box(x: (cx + b.x * cw) / W, y: (cy + b.y * ch) / H, w: b.w * cw / W, h: b.h * ch / H)
        let outline = LookMasks.outline(mask).map { loop in loop.map { Point(x: (cx + $0.x * cw) / W, y: (cy + $0.y * ch) / H) } }
        return (box, LookMasks.area(mask) * cw * ch / (W * H), outline)
    }

    /// A layer's name to the page: "layer-1", "layer-2", … in the order found.
    static func id(_ n: Int) -> String { "layer-\(n)" }

    // MARK: Remove, keeping what is in front

    /// Shapes Remove leaves alone at most (the plant in front of the person taken out).
    static let maxKeep = 16

    /// The shapes to keep as the page sends them: `[outline, …]`, each `[[[x, y], …], …]` in fractions of the frame.
    /// Empty when there are none; nil when it is not that, or holds more than `maxKeep`. A loop with too many points
    /// or a point that is not two finite numbers is left out.
    static func keep(_ any: Any?) -> [[[Point]]]? {
        guard let any, !(any is NSNull) else { return [] }
        guard let a = any as? [Any], a.count <= maxKeep else { return nil }
        var out: [[[Point]]] = []
        for e in a {
            guard let ls = e as? [Any], ls.count <= 64 else { return nil }
            var loops: [[Point]] = []
            for l in ls {
                guard let pts = l as? [Any], pts.count >= 3, pts.count <= SkimFollow.maxPoints else { continue }
                let loop = pts.compactMap { p -> Point? in
                    guard let xy = p as? [Any], xy.count == 2, let x = (xy[0] as? NSNumber)?.doubleValue, let y = (xy[1] as? NSNumber)?.doubleValue,
                          x.isFinite, y.isFinite, abs(x) <= 4, abs(y) <= 4 else { return nil }
                    return Point(x: x, y: y)
                }
                if loop.count == pts.count { loops.append(loop) }
            }
            if !loops.isEmpty { out.append(loops) }
        }
        return out
    }

    /// `hole` with the kept shapes cut out of it: nothing of them is ever replaced.
    static func cut(_ hole: Plane, keep: Plane?) -> Plane {
        guard let keep, keep.width == hole.width, keep.height == hole.height else { return hole }
        var m = hole
        for i in m.values.indices where keep.values[i] >= 0.5 { m.values[i] = 0 }
        return m
    }
}
