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
        return Small(width: w, height: h, on: on, count: n)
    }

    /// How much two masks of one size overlap: intersection over union, 0 … 1 (0 when the sizes differ).
    static func iou(_ a: Small, _ b: Small) -> Double {
        guard a.width == b.width, a.height == b.height else { return 0 }
        var both = 0
        for i in a.on.indices where a.on[i] && b.on[i] { both += 1 }
        let either = a.count + b.count - both
        return either > 0 ? Double(both) / Double(either) : 0
    }

    /// Whether an answer is a new layer: a thing's size, and not one already listed.
    static func keeps(_ m: Small, among listed: [Small]) -> Bool {
        let a = m.area
        guard a >= minArea, a <= maxArea else { return false }
        return !listed.contains { iou($0, m) >= sameAs }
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
