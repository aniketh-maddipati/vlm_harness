import Foundation

/// Following one chosen shape through a clip (Skim ▸ Viewer ▸ Follow) and the matte Final Cut gets from it, the parts
/// that are plain maths: which shape in a frame is the one being followed, what the page may send, and which of the
/// followed frames each frame of the matte is made from. Vision's tracker is `SkimFollower`, the matte's file
/// `SkimMatte`. Foundation only: it runs in the Linux Swift sandbox too.
///
/// A person or an object is followed by its box (Vision's object tracker, the mask lab's `vision-box`, which scored the
/// same as following by shape on the clips run so far), and in each frame the shape Vision finds that overlaps the box
/// most is the shape there. The sky and the background are not things that move: in each frame they are that frame's
/// sky or background.
nonisolated enum SkimFollow {
    typealias Box = LookMasks.Box
    typealias Point = LookMasks.Point
    typealias Kind = LookMasks.Kind

    /// The tracker's own figure (0 … 1) under which it has lost the object; the box then stays where it was last held.
    static let hold = 0.3
    /// The least overlap (intersection over union) between the followed box and a shape found in the same frame for
    /// that shape to be the one followed.
    static let overlap = 0.2
    /// Follows open at once (a newer one lets the oldest go), and how long one is kept without a frame.
    static let open = 4
    static let idle: TimeInterval = 120

    // MARK: The followed shape

    static func iou(_ a: Box, _ b: Box) -> Double {
        let x0 = max(a.x, b.x), y0 = max(a.y, b.y), x1 = min(a.x + a.w, b.x + b.w), y1 = min(a.y + a.h, b.y + b.h)
        let inter = max(0, x1 - x0) * max(0, y1 - y0), uni = a.w * a.h + b.w * b.h - inter
        return uni > 0 ? inter / uni : 0
    }

    /// The kinds followed by a box; the others are found again in each frame.
    static func boxed(_ k: Kind) -> Bool { k != .sky && k != .background }

    /// The shape in `found` that is the one followed: the frame's own sky or background, or for anything else the shape
    /// (never the sky or the background) whose box overlaps `box` most, at least `overlap`. Nil: not in this frame.
    static func match(kind: Kind, box: Box?, in found: [LookMasks.Found]) -> LookMasks.Found? {
        guard boxed(kind) else { return found.first { $0.kind == kind } }
        guard let box else { return nil }
        var best: LookMasks.Found?, bestO = overlap
        for f in found where boxed(f.kind) {
            let o = iou(f.box, box)
            // the same overlap: the shape of the kind chosen (the subject over the person it also is)
            if o > bestO || (o == bestO && best != nil && f.kind == kind && best?.kind != kind) { best = f; bestO = o }
        }
        return best
    }

    /// Vision's boxes run from the bottom left, the page's from the top left; the same flip goes both ways.
    static func flipped(_ b: Box) -> Box { Box(x: b.x, y: 1 - b.y - b.h, w: b.w, h: b.h) }

    /// A start as the page sends it: the kind of the shape chosen and its box, `[x, y, w, h]` in fractions of the
    /// frame from the top left. Nil for anything else, or a box with nothing in it.
    static func start(kind: Any?, box: Any?) -> (kind: Kind, box: Box)? {
        guard let s = kind as? String, let k = Kind(rawValue: s), let b = Self.box(box) else { return nil }
        return (k, b)
    }

    static func box(_ any: Any?) -> Box? {
        guard let a = any as? [Any], a.count == 4 else { return nil }
        let v = a.compactMap { ($0 as? NSNumber)?.doubleValue }
        guard v.count == 4, v.allSatisfy(\.isFinite) else { return nil }
        let x = min(1, max(0, v[0])), y = min(1, max(0, v[1])), w = min(1 - x, max(0, v[2])), h = min(1 - y, max(0, v[3]))
        return w > 0.001 && h > 0.001 ? Box(x: x, y: y, w: w, h: h) : nil
    }

    /// One frame of a follow: where the box is, whether the shape is there, and its outline when it is.
    struct Step: Equatable, Sendable {
        var box: Box?
        var held: Bool
        var shape: LookMasks.Found?

        var json: [String: Any] {
            func r(_ v: Double) -> Double { (v * 10_000).rounded() / 10_000 }
            var o: [String: Any] = ["held": held]
            o["box"] = box.map { [r($0.x), r($0.y), r($0.w), r($0.h)] } ?? NSNull()
            o["shape"] = shape?.dictionary ?? NSNull()
            return o
        }
    }

    // MARK: The matte

    /// The matte's long edge at most: Final Cut scales a mask to the frame, and a feathered edge needs no more.
    static let matteEdge = 1920
    /// Followed frames a matte may be made from (about 40 minutes at the page's 8 a second), and points in one.
    static let maxSamples = 20_000
    static let maxPoints = 4_000
    /// Frames in a matte at most: two hours at 60p.
    static let maxFrames = 432_000

    /// The matte's size for a clip `width × height`: the clip's aspect, at most `matteEdge` on the long edge, even
    /// (H.264 wants even sides).
    static func matteSize(width: Int, height: Int) -> (width: Int, height: Int)? {
        guard width > 0, height > 0, width <= 16_384, height <= 16_384 else { return nil }
        let s = min(1, Double(matteEdge) / Double(max(width, height)))
        func even(_ v: Double) -> Int { max(2, Int((v / 2).rounded()) * 2) }
        return (even(Double(width) * s), even(Double(height) * s))
    }

    /// One followed frame: its time in the clip (seconds) and the shape's outline there (empty: not there).
    struct Sample: Equatable, Sendable {
        var t: Double
        var outline: [[Point]]
    }

    /// The page's followed frames, in time order: `[{t, outline: [[[x, y], …], …]}]`. Nil when it is not that, or holds
    /// more than `maxSamples`; a loop with more than `maxPoints` points or a point that is not two finite numbers is
    /// left out of its frame.
    static func samples(_ any: Any?) -> [Sample]? {
        guard let a = any as? [Any], !a.isEmpty, a.count <= maxSamples else { return nil }
        var out: [Sample] = []
        out.reserveCapacity(a.count)
        for e in a {
            guard let d = e as? [String: Any], let t = (d["t"] as? NSNumber)?.doubleValue, t.isFinite, t >= 0 else { return nil }
            var loops: [[Point]] = []
            for l in d["outline"] as? [Any] ?? [] {
                guard let pts = l as? [Any], pts.count >= 3, pts.count <= maxPoints else { continue }
                let loop = pts.compactMap { p -> Point? in
                    guard let xy = p as? [Any], xy.count == 2, let x = (xy[0] as? NSNumber)?.doubleValue, let y = (xy[1] as? NSNumber)?.doubleValue,
                          x.isFinite, y.isFinite else { return nil }
                    return Point(x: x, y: y)
                }
                if loop.count == pts.count { loops.append(loop) }
            }
            out.append(Sample(t: t, outline: loops))
        }
        return out.sorted { $0.t < $1.t }
    }

    /// The followed frames a matte frame at `t` is made from: the one before and the one after, and how much of the
    /// later one (0 … 1). Before the first or after the last, that one alone.
    static func around(_ t: Double, in s: [Sample]) -> (before: Int, after: Int, weight: Double)? {
        guard !s.isEmpty else { return nil }
        if t <= s[0].t { return (0, 0, 0) }
        if t >= s[s.count - 1].t { return (s.count - 1, s.count - 1, 0) }
        var lo = 0, hi = s.count - 1                      // s[lo].t < t < s[hi].t
        while hi - lo > 1 { let m = (lo + hi) / 2; if s[m].t <= t { lo = m } else { hi = m } }
        let span = s[hi].t - s[lo].t
        return (lo, hi, span > 0 ? (t - s[lo].t) / span : 0)
    }

    /// A frame length as the page sends it, `[n, d]` (n/d seconds, Final Cut's `frameDuration`): 1 to 240 frames a second.
    static func frameLength(_ any: Any?) -> (n: Int, d: Int)? {
        guard let a = any as? [Any], a.count == 2, let n = (a[0] as? NSNumber)?.intValue, let d = (a[1] as? NSNumber)?.intValue,
              n > 0, d > 0, d <= 1_000_000, Double(d) / Double(n) >= 1, Double(d) / Double(n) <= 240 else { return nil }
        return (n, d)
    }

    /// The matte frame `k` (of frames `frameLength` long) is made from: the followed frames around its middle, mixed by
    /// time (`around`). When the follow has every frame (the Mac's own track, `SkimTracker`), the two around a frame are
    /// at most a frame and a half apart, and the frame is the one followed frame nearest its start alone: mixing two
    /// outlines a frame apart is what draws a fast arm as two faint ones.
    static func matteFrame(_ k: Int, frameLength fl: (n: Int, d: Int), in s: [Sample]) -> (before: Int, after: Int, weight: Double)? {
        let step = Double(fl.n) / Double(fl.d)
        guard let a = around((Double(k) + 0.5) * step, in: s) else { return nil }
        guard a.before != a.after, s[a.after].t - s[a.before].t <= step * 1.5 else { return a }
        let t = Double(k) * step + step * 0.25
        let i = abs(s[a.before].t - t) <= abs(s[a.after].t - t) ? a.before : a.after
        return (i, i, 0)
    }

    // MARK: The edge (scroll and ⇧-scroll on the chosen shape)

    /// How far the page may grow or shrink the edge, and soften it, as a fraction of the frame's long edge.
    static let maxGrow = 0.05
    static let maxSoft = 0.05

    /// The edge as the page sends it: grow (negative shrinks) and soften, fractions of the long edge, cut to their
    /// limits. Missing or not a number: 0.
    static func edge(grow: Any?, soft: Any?) -> (grow: Double, soft: Double) {
        func v(_ a: Any?) -> Double { (a as? NSNumber).map(\.doubleValue).flatMap { $0.isFinite ? $0 : nil } ?? 0 }
        return (min(maxGrow, max(-maxGrow, v(grow))), min(maxSoft, max(0, v(soft))))
    }

    /// A mask with its edge moved out by `grow` pixels (in by a negative one) and softened over `soft` pixels: a
    /// tent blur as wide as the move, cut near its foot (so the edge moves about that far, a little rounder at corners),
    /// then a tent blur as wide as the softening.
    static func edged(_ p: LookMasks.Plane, grow: Int, soft: Int) -> LookMasks.Plane {
        var m = p
        if grow != 0 {
            let r = max(1, (abs(grow) + 1) / 2), b = LookMasks.boxMean(LookMasks.boxMean(p, radius: r), radius: r)
            let cut: Float = grow > 0 ? 0.04 : 0.96
            for i in m.values.indices { m.values[i] = b.values[i] > cut ? 1 : 0 }
            if grow < 0 { for i in m.values.indices where p.values[i] < m.values[i] { m.values[i] = p.values[i] } }
        }
        if soft > 0 { let r = max(1, (soft + 1) / 2); m = LookMasks.boxMean(LookMasks.boxMean(m, radius: r), radius: r) }
        return m
    }

    // MARK: The Mac's own track (SkimTracker)

    // The window: Vision looks only around the followed shape. Its finders scale any picture to their own input, so a
    // window around the box gives a small subject more of that input, and the frame's scene label, sky and saliency
    // (which a track never uses) are skipped. The whole frame is looked at again on the first frame, every
    // `fullEvery` frames, while the shape is lost, after the tracker wavered, and when the shape runs into the window's
    // edge, so a shape that grows or a second one coming in is not missed.

    /// How many times the box's side the window is, around the box's centre.
    static let windowScale = 3.0
    /// The window's side at least, as a share of the frame's.
    static let windowMin = 0.3
    /// A window over this share of the frame is the whole frame.
    static let windowMax = 0.6
    /// Frames in a row looked at through the window before the whole frame is looked at again.
    static let fullEvery = 12

    /// The window to look through around `box` (fractions from the top left), inside the frame. Nil: look at the whole
    /// frame (the window would cover most of it, or the box is empty).
    static func window(around box: Box) -> Box? {
        guard box.w > 0, box.h > 0, box.w.isFinite, box.h.isFinite else { return nil }
        let w = min(1, max(windowMin, box.w * windowScale)), h = min(1, max(windowMin, box.h * windowScale))
        guard w * h <= windowMax else { return nil }
        let cx = box.x + box.w / 2, cy = box.y + box.h / 2
        return Box(x: min(1 - w, max(0, cx - w / 2)), y: min(1 - h, max(0, cy - h / 2)), w: w, h: h)
    }

    /// A shape found inside `window` (its fractions are the window's) in the frame's fractions.
    static func placed(_ f: LookMasks.Found, in window: Box) -> LookMasks.Found {
        var o = f
        o.box = Box(x: window.x + f.box.x * window.w, y: window.y + f.box.y * window.h, w: f.box.w * window.w, h: f.box.h * window.h)
        o.area = f.area * window.w * window.h
        o.outline = f.outline.map { $0.map { LookMasks.Point(x: window.x + $0.x * window.w, y: window.y + $0.y * window.h) } }
        return o
    }

    /// Whether `box` (the frame's fractions) runs into an edge of `window` that is not the frame's own: the shape may
    /// go on past it, so the frame is looked at whole.
    static func cut(_ box: Box, by window: Box, margin: Double = 0.01) -> Bool {
        let e = 1e-9
        return (window.x > e && box.x <= window.x + margin)
            || (window.y > e && box.y <= window.y + margin)
            || (window.x + window.w < 1 - e && box.x + box.w >= window.x + window.w - margin)
            || (window.y + window.h < 1 - e && box.y + box.h >= window.y + window.h - margin)
    }


    /// The long edge of the frames the Mac reads a clip at to follow a shape: the mask lab's proxy, where Vision's
    /// tracker and its instance masks were measured. The matte is drawn from the outline at its own size.
    static let proxyEdge = 720
    /// Tracks open at once (a newer one lets the oldest go), how long a finished one is kept for the page and its matte,
    /// and frames in one at most (two hours at 60p, as the matte).
    static let tracks = 4
    static let kept: TimeInterval = 30 * 60
    static let maxTracked = maxFrames
    /// Followed frames handed to the page in one answer.
    static let page = 240

    /// The size a clip `width × height` is read at: its aspect, at most `proxyEdge` on the long edge, never larger
    /// than the clip, even sides.
    static func proxySize(width: Int, height: Int) -> (width: Int, height: Int)? {
        guard width > 0, height > 0, width <= 16_384, height <= 16_384 else { return nil }
        let s = min(1, Double(proxyEdge) / Double(max(width, height)))
        func even(_ v: Double) -> Int { max(2, Int((v / 2).rounded()) * 2) }
        return (even(Double(width) * s), even(Double(height) * s))
    }

    /// The stretches the clip is read in going back from `t0` to its start (a reader only goes forward): `chunk`
    /// seconds each, latest first, each from its start to its end. Empty when `t0` is the start.
    static func backChunks(from t0: Double, chunk: Double) -> [(from: Double, to: Double)] {
        guard t0 > 0, chunk > 0, t0.isFinite else { return [] }
        var out: [(from: Double, to: Double)] = [], end = t0
        while end > 1e-9, out.count < 100_000 {
            let start = max(0, end - chunk)
            out.append((start, end)); end = start
        }
        return out
    }

    /// How sure a followed frame is, for the strip under the scrub bar: sure, shaky (worth a look), or lost.
    enum Sure: String, Sendable { case sure, shaky, lost }

    /// The tracker's figure under which a frame it held is only shaky.
    static let steady = 0.5
    /// The shape's area from one followed frame to the next, as a ratio, past which the frame is shaky (a limb lost or
    /// a second person taken in).
    static let jump = 1.35

    /// A followed frame's sureness: lost when the shape is not found and the tracker did not hold it; shaky when only
    /// the tracker held it, when the shape was found again after being lost (`refound`), when the tracker was unsure,
    /// or when the shape's area jumped; sure otherwise. The sky and the background have no tracker (`tracker` nil).
    static func sureness(tracker: Double?, found: Bool, area: Double?, last: Double?, refound: Bool) -> Sure {
        if !found { return (tracker ?? 0) >= hold ? .shaky : .lost }
        if refound { return .shaky }
        if let tracker, tracker < steady { return .shaky }
        if let area, let last, area > 0, last > 0, max(area / last, last / area) > jump { return .shaky }
        return .sure
    }

    /// How sure a frame EdgeTAM followed is, from the decoder's own fit (its predicted IoU) and the shape's area: sure
    /// only when the fit is at least `tamSteady`, the area is within `tamStart` times the start frame's either way and
    /// within `tamJump` of the last frame's, and it was not just found again. Fitted on DAVIS 2017 val (3,984 labelled
    /// frames, `Tools/masklab/calibrate.py`, 2026-12-08): sure 93 % → 49 %, IoU when sure 0.818 → 0.878, sure frames
    /// under IoU 0.5 10.5 % → 5.0 %; held out on VOST (60 objects, 6,365 frames, shapes that change): IoU when sure
    /// 0.475 → 0.679, under 0.5 41.6 % → 17.6 %, sure 59 % → 16 % (OUTLINING.md). A frame with no shape is as `sureness`.
    static let tamSteady = 0.9
    static let tamJump = 1.2
    static let tamStart = 2.0

    static func tamSureness(fit: Double?, found: Bool, area: Double?, last: Double?, start: Double?, refound: Bool) -> Sure {
        if !found { return (fit ?? 0) >= hold ? .shaky : .lost }
        if refound { return .shaky }
        if let fit, fit < tamSteady { return .shaky }
        if let area, area > 0 {
            if let last, last > 0, max(area / last, last / area) > tamJump { return .shaky }
            if let start, start > 0, max(area / start, start / area) > tamStart { return .shaky }
        }
        return .sure
    }

    /// One stretch of the strip: from the first followed frame's time to the last's, all equally sure.
    struct Run: Equatable, Sendable {
        var t0: Double, t1: Double, sure: Sure
        var json: [String: Any] { ["t0": (t0 * 1000).rounded() / 1000, "t1": (t1 * 1000).rounded() / 1000, "sure": sure.rawValue] }
    }

    /// The strip: followed frames in time order, consecutive equal ones as one stretch.
    static func strip(_ frames: [(t: Double, sure: Sure)]) -> [Run] {
        var out: [Run] = []
        for f in frames.sorted(by: { $0.t < $1.t }) {
            if let l = out.last, l.sure == f.sure { out[out.count - 1].t1 = f.t } else { out.append(Run(t0: f.t, t1: f.t, sure: f.sure)) }
        }
        return out
    }

    /// A track with a fixed stretch in place: the frames of `base` outside `from … to`, and those of `patch` inside it,
    /// in time order.
    static func merged(_ base: [Tracked], patch: [Tracked], from: Double, to: Double) -> [Tracked] {
        let inside = { (f: Tracked) in f.t >= from - 1e-6 && f.t <= to + 1e-6 }
        return (base.filter { !inside($0) } + patch.filter(inside)).sorted { $0.t < $1.t }
    }

    // MARK: A fix until it agrees

    /// A fix (the shape chosen again on a later frame) is followed both ways from that frame until its outline agrees
    /// with the track's own on a frame, or it is no longer sure of a frame, and only the frames before that are
    /// replaced. Measured with a click on the worst non-sure frame (OUTLINING.md, the correction click), J&F against
    /// the track as it was / the strip's stretch only (the rule before) / until it agrees alone / this: DAVIS 2017 val
    /// (11 things) 0.664 / 0.670 / 0.712 / 0.707; VOST (28 objects that change shape, held out) 0.524 / 0.546 / 0.474 /
    /// 0.549. Until it agrees alone ran a poorly outlined click through the whole clip (VOST peel onion 0.66 → 0.06).
    static let fixAgree = 0.8
    /// Whether two followed frames hold the same shape: both outlined and their outlines' IoU at least `fixAgree`, on a
    /// plane of `width × height` (the track's proxy: on a coarser plane a small shape never reaches 0.8, measured on
    /// DAVIS's pigs at 160 px, and the fix ran on to the clip's end).
    static func agrees(_ a: Tracked, _ b: Tracked, width: Int, height: Int) -> Bool {
        // no box test first: a small island in one outline widens its box while the masks still agree (DAVIS pigs: IoU
        // 0.81, its boxes apart), and the masks are rastered as the matte and the mask lab raster them
        guard let s = a.step.shape, let r = b.step.shape, !s.outline.isEmpty, !r.outline.isEmpty, width > 0, height > 0 else { return false }
        let pa = LookMasks.raster(s.outline, width: width, height: height), pb = LookMasks.raster(r.outline, width: width, height: height)
        return LookMasks.iou(pa, pb) >= fixAgree
    }

    /// Whether a fix's way ends at `f` because it is not sure of it (the track's own frame stays there).
    static func fixEnds(_ f: Tracked) -> Bool { f.sure != .sure }

    /// The frame of `frames` (in time order) nearest `t`, if one is within `within` seconds.
    static func nearest(_ frames: [Tracked], t: Double, within: Double) -> Tracked? {
        var lo = 0, hi = frames.count
        while lo < hi { let m = (lo + hi) / 2; if frames[m].t < t { lo = m + 1 } else { hi = m } }
        let c = [lo - 1, lo].filter { frames.indices.contains($0) }.min { abs(frames[$0].t - t) < abs(frames[$1].t - t) }
        return c.flatMap { abs(frames[$0].t - t) <= within ? frames[$0] : nil }
    }

    /// The largest distance between the chosen shape's feature print and a shape's in a later frame for that shape to be
    /// it, found again after it was lost (behind a pillar, out of the frame). To set from the mask lab's V2 run.
    static let refind = 0.6
    /// Frames lost before the shapes in a frame are compared to the chosen one (each comparison is a feature print).
    static let lostFor = 3

    /// The kinds a shape lost as `kind` may be found again as: a person as a person or the subject, an object as an
    /// object or the subject, the subject as any of them.
    static func refindable(_ kind: Kind, as other: Kind) -> Bool {
        switch kind {
        case .person: return other == .person || other == .subject
        case .object: return other == .object || other == .subject
        case .subject: return boxed(other)
        case .sky, .background: return false
        }
    }

    /// The shape found again: of the shapes in a frame and their feature-print distance to the chosen one, the nearest
    /// of a kind it may be (`refindable`), under `refind`. Nil: none is it.
    static func refound(_ kind: Kind, among c: [(id: String, kind: Kind, distance: Double)]) -> String? {
        c.filter { refindable(kind, as: $0.kind) && $0.distance.isFinite && $0.distance <= refind }.min { $0.distance < $1.distance }?.id
    }

    /// What a followed frame's sureness is judged from, kept so the mask lab can check the judgement against the truth:
    /// the tracker's figure (nil: no tracker, the first frame, or found again), the IoU of the tracker's box with the
    /// shape put on it, the shape's area and the last frame's, whether it was found again by its feature print, Vision's
    /// score for the shape, how many shapes overlapped the tracker's box (more than one: look-alikes or a crowd), and
    /// how many frames in a row it had been lost, and (mask lab only, `SkimTracker.logsLook`) the feature-print distance
    /// from what is in the shape's box to what was in it on the start frame.
    struct Cues: Equatable, Sendable {
        var tracker: Double?
        var agree: Double?
        var area: Double?
        var last: Double?
        var refound: Bool
        var score: Double?
        var rivals: Int
        var lost: Int
        var look: Double? = nil

        var json: [String: Any] {
            func r(_ v: Double?) -> Any { v.map { ($0 * 10_000).rounded() / 10_000 } ?? NSNull() }
            return ["tracker": r(tracker), "agree": r(agree), "area": r(area), "last": r(last), "refound": refound,
                    "score": r(score), "rivals": rivals, "lost": lost, "look": r(look)]
        }
    }

    /// One frame of the Mac's track as the page gets it: its time, the box, whether it is held, how sure, and the outline.
    struct Tracked: Equatable, Sendable {
        var t: Double
        var step: Step
        var sure: Sure
        /// What the sureness was judged from (the Mac's own track only; not sent to the page).
        var cues: Cues? = nil
        var area: Double? { step.shape?.area }

        var json: [String: Any] {
            var o = step.json
            o["t"] = (t * 10_000).rounded() / 10_000
            o["sure"] = sure.rawValue
            o["outline"] = step.shape.map { s in s.outline.map { l in l.map { [($0.x * 10_000).rounded() / 10_000, ($0.y * 10_000).rounded() / 10_000] } } } ?? NSNull()
            o.removeValue(forKey: "shape")
            return o
        }
    }

    /// A track's id as the page sends it: 1 to 64 characters.
    static func trackID(_ any: Any?) -> String? {
        guard let s = any as? String, !s.isEmpty, s.utf8.count <= 64 else { return nil }
        return s
    }

    /// A time as the page sends it: seconds into the clip, at least 0.
    static func time(_ any: Any?) -> Double? {
        guard let v = (any as? NSNumber)?.doubleValue, v.isFinite, v >= 0, v < 1e7 else { return nil }
        return v
    }

    /// The matte's file name for a clip: the clip's name (without its extension) and " matte.mov", as one plain name.
    static func matteName(clip: String) -> String? {
        let stem = ((clip.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? "") as NSString).deletingPathExtension
        return SkimExport.safeName(stem + " matte.mov", allowed: ["mov"])
    }

    // MARK: Click to outline (SkimPrompt, macOS 27)

    /// One click on the frame: where (fractions from the top left) and whether it adds what's under it or takes it away.
    struct PromptPoint: Equatable, Sendable {
        var x: Double, y: Double
        var include: Bool
    }

    /// How much the followed box is grown on each side (a share of its own size) to prompt the next frame's outline,
    /// so a shape that moved a little since is still inside it.
    static let promptGrow = 0.15

    /// `b` grown by `f` of its width and height on each side, kept inside the frame.
    static func grown(_ b: Box, by f: Double) -> Box {
        let x0 = max(0, b.x - b.w * f), y0 = max(0, b.y - b.h * f)
        let x1 = min(1, b.x + b.w * (1 + f)), y1 = min(1, b.y + b.h * (1 + f))
        return Box(x: x0, y: y0, w: max(0, x1 - x0), h: max(0, y1 - y0))
    }

    /// How far a followed outline may grow past the one clicked (by area) before it is taken for a runaway: the box
    /// growing frame by frame until the outline fills the picture (`docs/masking/checkpoints/08`, gold-fish_1).
    static let promptCap = 2.0

    /// Whether the prompted segmenter's outline on a frame is the shape followed so far: not a jump in area from the
    /// last frame's (more than `jump` either way, as when it spreads across a pig walking in front), and not grown past
    /// `promptCap` times the clicked outline. When it isn't, the frame is marked shaky.
    static func promptHolds(area: Double, last: Double?, start: Double?) -> Bool {
        guard area > 0 else { return false }
        if let last, last > 0, max(area / last, last / area) > jump { return false }
        if let start, start > 0, area > start * promptCap { return false }
        return true
    }

    /// Why the prompted segmenter failed, for the Follow line: the model's state when it isn't ready, else the error,
    /// one line, at most 80 characters.
    static func promptWhy(error: String, model: String) -> String {
        let e = error.split(whereSeparator: \.isNewline).first.map(String.init)?.trimmingCharacters(in: .whitespaces) ?? ""
        let why = model == "ready" || model.isEmpty ? (e.isEmpty ? "the outline model failed" : e)
            : model.hasPrefix("downloading") ? "the outline model is still downloading" : "the outline model isn’t ready on this Mac"
        return why.count > 80 ? String(why.prefix(79)) + "…" : why
    }

    /// The Follow line's note when the prompted segmenter failed on some of the `frames` followed so far (those took
    /// Vision's own shapes, marked shaky): "can’t outline · <why> · 12 of 300 frames followed without it". Nil when it failed on none.
    static func promptNote(missed: Int, of frames: Int, why: String?) -> String? {
        guard missed > 0 else { return nil }
        let w = (why?.isEmpty == false ? why! : "the outline model failed")
        return "can’t outline · \(w) · \(missed) of \(max(missed, frames)) frames followed without it"
    }

    /// A brush stroke over the thing meant (Lightroom's Brush select): the cursor's path, fractions from the top left,
    /// drawn `strokeWidth` of the frame's long edge wide as the model's seed. On DAVIS's merged objects a stroke
    /// outlines better than a click: 0.92 IoU against 0.86 (OUTLINING.md, the scribble row).
    static let strokeMax = 512
    static let strokeWidth = 0.02

    /// The stroke as the page sends it, `[{x, y}]`: 2 to `strokeMax` points inside the frame. Nil for anything else.
    static func promptStroke(_ any: Any?) -> [Point]? {
        guard let a = any as? [Any], a.count >= 2, a.count <= strokeMax else { return nil }
        var out: [Point] = []
        for e in a {
            guard let d = e as? [String: Any], let x = (d["x"] as? NSNumber)?.doubleValue, let y = (d["y"] as? NSNumber)?.doubleValue,
                  x.isFinite, y.isFinite, (0...1).contains(x), (0...1).contains(y) else { return nil }
            out.append(Point(x: x, y: y))
        }
        return out
    }

    /// The most clicks one outline takes; past that the page starts again.
    /// (Vision takes at most 13 points on one request seeded with a point or a stroke.)
    static let promptMax = 12

    /// The clicks as the page sends them, oldest first: `[{x, y, in}]`, at most `promptMax`, each inside the frame.
    /// Without a brush stroke there is at least one, and the first starts the outline, so it always adds; `seeded`
    /// (a stroke started it) allows none, and each click adds or takes away as it says. Nil for anything else.
    static func promptPoints(_ any: Any?, seeded: Bool = false) -> [PromptPoint]? {
        guard let a = any as? [Any], seeded || !a.isEmpty, a.count <= promptMax else { return nil }
        var out: [PromptPoint] = []
        for e in a {
            guard let d = e as? [String: Any], let x = (d["x"] as? NSNumber)?.doubleValue, let y = (d["y"] as? NSNumber)?.doubleValue,
                  x.isFinite, y.isFinite, (0...1).contains(x), (0...1).contains(y) else { return nil }
            let include = (d["in"] as? Bool) ?? true
            out.append(PromptPoint(x: x, y: y, include: out.isEmpty && !seeded ? true : include))
        }
        return out
    }

    /// The clicks to add to the outline already made from `old` to reach `new`: the new ones at the end when `new` only
    /// adds to `old` (the model keeps the frame's encoding, so a click costs milliseconds), nil when `new` is not `old`
    /// and more (an undo, or another frame), which starts again from `new`'s first click.
    static func promptAdded(_ old: [PromptPoint], _ new: [PromptPoint], seeded: Bool = false) -> [PromptPoint]? {
        guard seeded || !old.isEmpty, new.count >= old.count, Array(new.prefix(old.count)) == old else { return nil }
        return Array(new.dropFirst(old.count))
    }

    // MARK: Outlining every few frames (outline UX, 2026-12-04)

    /// The Mac's track (SkimTracker) outlines the shape on every `stride`-th frame only, and carries that outline by
    /// Vision's tracker in between (`carried`), so a follow keeps up with the clip: the stride is the fewest frames that
    /// bring the outline's cost under the clip's frame time with the rest of each frame's work, at most `maxStride`. A
    /// frame where the tracker wavers, loses the box or finds it grown or shrunk by more than `carryJump` since the last
    /// outline is outlined anyway. `maxStride` 1 outlines every frame (the track before 2026-12-04). Measured at 6
    /// (docs/masking/OUTLINING.md, "Latency"): a follow on C0005 (4K, 24p, prompted) 6.1 → 24.8 fps, 1080p 6.1 → 25.5;
    /// on the labelled clips J 0.868 → 0.879 prompted, 0.865 → 0.861 by Vision's shapes.
    nonisolated(unsafe) static var maxStride = 6
    static let carryJump = 0.15

    /// Frames per outline: the fewest that fit one outline (`outlineMs`) and every frame's own work (`otherMs`: decode
    /// and the tracker) into the clip's frame time `frameMs`, between 1 and `cap`.
    static func stride(outlineMs: Double, frameMs: Double, otherMs: Double, cap: Int = maxStride) -> Int {
        guard cap > 1, outlineMs > 0, frameMs > 0 else { return 1 }
        let room = frameMs - otherMs
        guard room > 1 else { return cap }
        return min(cap, max(1, Int(((outlineMs + otherMs) / room).rounded(.up))))
    }

    /// An outline drawn round `from`, moved and scaled with its box onto `to` (fractions from the top left).
    static func carried(_ outline: [[Point]], from a: Box, to b: Box) -> [[Point]] {
        guard a.w > 0, a.h > 0 else { return outline }
        let sx = b.w / a.w, sy = b.h / a.h
        return outline.map { $0.map { Point(x: b.x + ($0.x - a.x) * sx, y: b.y + ($0.y - a.y) * sy) } }
    }

    /// The shape outlined last, carried onto the tracker's box `to`; nil when the box grew or shrank too much for the
    /// old outline to stand for it (then the frame is outlined).
    static func carried(_ s: LookMasks.Found, to b: Box) -> LookMasks.Found? {
        let a = s.box, r = a.w * a.h > 0 ? (b.w * b.h) / (a.w * a.h) : 0
        guard r > 0, max(r, 1 / r) <= 1 + carryJump else { return nil }
        var f = s
        f.outline = carried(s.outline, from: a, to: b); f.box = b; f.area = s.area * r
        return f
    }
}
