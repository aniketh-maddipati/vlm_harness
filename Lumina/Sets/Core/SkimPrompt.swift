import CoreGraphics
import CoreVideo
import Foundation
import Vision

/// Click to outline in the Skim Viewer (`lumina.video.prompt`, docs/masking/OUTLINING.md): the thing under a click,
/// outlined by Vision's prompted segmenter (`GenerateIterativeSegmentationRequest`, macOS 27). The first click starts
/// the outline; each click after it adds what's under it or takes it away. Vision keeps the encoding of the frame it
/// was last asked about: on DAVIS frames a first click costs about 65 ms and an ask with more clicks about 15 ms
/// (`Gate` has what that costs in correctness, and the cure). Where Vision's own finders merge touching things (the people in a group, a dog and
/// its owner), one click gives just the one meant: 0.27 IoU against 0.86 on the frames Vision merges
/// (`docs/masking/checkpoints/06-prompts-on-merged.jpg`).
///
/// The model is Apple's, downloaded by macOS the first time it is asked for (`DownloadableAssetsRequest`) into the
/// system's own storage, about 55 MB; Lumina sends nothing and reads nothing back but the model. One outline is held in
/// memory, for the page's frame and its clicks so far; a new frame, an undo or two minutes idle let it go.
nonisolated enum SkimPrompt {
    /// Whether this Mac can outline by clicks: "ready", "download" (macOS fetches the model at the first click),
    /// or "no" (before macOS 27, or the model can't be had).
    static func status() async -> String {
        #if compiler(>=6.4)
        guard #available(macOS 27.0, *) else { return "no" }
        return await Session.shared.status()
        #else
        return "no"
        #endif
    }

    /// The outline for `points` on `frame` (a base64 JPEG the page drew from its own video), as one shape the page
    /// chooses like Vision's own (`LookMasks.Found`, id "pick"); nil when the frame or the clicks are not ones, or the
    /// model can't run. `key` names the frame: clicks on the same key add to the outline already made. `stroke`: a
    /// brush stroke over the thing (SkimFollow.promptStroke) seeds the outline in place of the first click.
    /// `quick`: the request's mask as it comes, without the edge snap (about 120 ms sooner on a cold click, measured
    /// 2026-12-04); the same call again without `quick` snaps that mask's edge and asks Vision nothing.
    static func outline(key: String, frame: Any?, points: [SkimFollow.PromptPoint], stroke: [LookMasks.Point]? = nil, quick: Bool = false) async -> LookMasks.Found? {
        #if compiler(>=6.4)
        guard #available(macOS 27.0, *) else { return nil }
        return await Session.shared.outline(key: key, frame: frame, points: points, stroke: stroke, quick: quick)
        #else
        return nil
        #endif
    }

    /// The stroke as Vision's scribble seed: one byte a pixel, 255 under the stroke and 0 elsewhere, from the top left
    /// (measured: a stroke flipped upside down outlines nothing), at half the frame's size (Vision scales it).
    static func scribble(_ stroke: [LookMasks.Point], width: Int, height: Int) -> CVPixelBuffer? {
        let w = max(2, width / 2), h = max(2, height / 2)
        var buf: CVPixelBuffer?
        guard CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_OneComponent8, [kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any]()] as CFDictionary, &buf) == kCVReturnSuccess,
              let buf else { return nil }
        CVPixelBufferLockBaseAddress(buf, [])
        defer { CVPixelBufferUnlockBaseAddress(buf, []) }
        guard let base = CVPixelBufferGetBaseAddress(buf),
              let cg = CGContext(data: base, width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buf),
                                 space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
        cg.setFillColor(gray: 0, alpha: 1); cg.fill(CGRect(x: 0, y: 0, width: w, height: h))
        // A bitmap's first row is its top; its drawing space runs up from the bottom.
        let pts = stroke.map { CGPoint(x: $0.x * Double(w), y: (1 - $0.y) * Double(h)) }
        cg.setStrokeColor(gray: 1, alpha: 1); cg.setLineWidth(max(1, SkimFollow.strokeWidth * Double(max(w, h))))
        cg.setLineCap(.round); cg.setLineJoin(.round)
        cg.addLines(between: pts); cg.strokePath()
        return buf
    }

    /// While following a shape outlined by clicks (SkimTracker): the thing in `box` (fractions from the top left) of
    /// `image`, prompted by the box alone, as one shape. `found` nil and `why` nil: nothing is there. `why` set: the
    /// segmenter could not answer (before macOS 27, the model not on this Mac, or the request failed), never silently.
    /// Blocks its thread (the track's own, in the background) for the request, about 150 ms.
    static func outlineSync(_ image: CGImage, box: LookMasks.Box) -> (found: LookMasks.Found?, why: String?) {
        #if compiler(>=6.4)
        guard #available(macOS 27.0, *) else { return (nil, "it needs macOS 27") }
        let done = DispatchSemaphore(value: 0), held = Held(image)
        Task.detached(priority: .utility) {
            let r = GenerateIterativeSegmentationRequest(seedBox: NormalizedRect(x: box.x, y: 1 - box.y - box.h, width: box.w, height: box.h))
            r.qualityLevel = .balanced
            // notReady is not a refusal: the request still answers then (measured 2026-12-04), so it is only named
            // when the request fails.
            do { held.out = try await Session.found(r, held.image, seedOnly: true) } catch {
                let status = await Session.assetState(r)
                held.why = SkimFollow.promptWhy(error: (error as NSError).localizedDescription, model: status)
            }
            done.signal()
        }
        done.wait()
        return (held.out, held.why)
        #else
        return (nil, "this build has no outline model")
        #endif
    }

    /// The frame handed to the request's task and its answer handed back (written once, read after the wait).
    private final class Held: @unchecked Sendable {
        let image: CGImage
        var out: LookMasks.Found?
        var why: String?
        init(_ image: CGImage) { self.image = image }
    }

    // Vision's prompted segmenter is in the macOS 27 SDK only (Xcode 27, Swift 6.4). Older toolchains, such as CI's
    // Xcode 16, build without it, and click to outline then reports "no" as it does before macOS 27.
    #if compiler(>=6.4)
    /// Every ask of Vision's prompted segmenter goes through here, one at a time (a click, the frame's layers and a
    /// follow all ask). Measured 2026-12-06 on DAVIS (docs/masking/OUTLINING.md): an ask that holds more than its seed
    /// (a second click, a box and a click) is answered from the frame Vision was asked about just before, when that
    /// was another frame: IoU against the hand labels 0.95 → 0.45, and a follow asks about other frames all the time.
    /// An ask with its seed alone always reads its own frame, and the frame's other asks are right after one. So an
    /// ask with more than its seed, about another frame than the last, is preceded by a seed-only ask of its own
    /// frame, thrown away (about 60 ms).
    @available(macOS 27.0, *)
    actor Gate {
        static let shared = Gate()
        private var busy = false
        private var waiting: [CheckedContinuation<Void, Never>] = []
        /// The frame last asked about (held, so nothing else can take its place in memory and pass for it).
        private var last: CGImage?
        /// How many asks were preceded by a seed-only one (the mask lab reads it).
        private(set) var prepared = 0

        private func enter() async {
            if busy { await withCheckedContinuation { waiting.append($0) } } else { busy = true }
        }
        /// The next in line goes on with `busy` still set: nobody slips in between.
        private func leave() { if waiting.isEmpty { busy = false } else { waiting.removeFirst().resume() } }

        /// Vision's answer to `r` about `image` (through `handler`, the frame's own, when the caller keeps one).
        func answer(_ r: GenerateIterativeSegmentationRequest, on image: CGImage, handler: ImageRequestHandler? = nil, seedOnly: Bool) async throws -> CGImage? {
            await enter()
            defer { leave() }
            if !seedOnly, last !== image {
                let first = GenerateIterativeSegmentationRequest(seedPoint: NormalizedPoint(x: 0.5, y: 0.5))
                first.qualityLevel = r.qualityLevel
                _ = try? await first.perform(on: image)
                prepared += 1
            }
            last = image
            if let handler { return try await handler.perform(r)?.cgImage }
            return try await r.perform(on: image)?.cgImage
        }
    }

    @available(macOS 27.0, *)
    actor Session {
        static let shared = Session()

        private var key: String?
        private var image: CGImage?
        private var points: [SkimFollow.PromptPoint] = []
        private var stroke: [LookMasks.Point]?
        /// The last quick answer's mask, before the edge snap, for the call that snaps it.
        private var raw: LookMasks.Plane?
        private var used = Date.distantPast
        /// Counts the calls: a call a newer one has overtaken (the page points or clicks again while Vision is busy;
        /// the actor lets the newer one in at the await) neither starts its request nor leaves its state behind.
        private var gen = 0
        /// How long an outline is held with no click.
        static let idle: TimeInterval = 120

        func status() async -> String {
            let s = await Self.assets(GenerateIterativeSegmentationRequest(seedPoint: NormalizedPoint(x: 0.5, y: 0.5)))
            if s == "ready" { warm() }
            return s == "ready" ? "ready" : s.hasPrefix("notReady") || s.hasPrefix("downloading") ? "download" : "no"
        }

        private var warmed = false
        /// The model loaded before the first pointing: a process's first request takes up to 3.3 s (measured 2026-12-06,
        /// 0.06 s after), so the page's question whether outlining is there (asked when the Viewer opens) starts one on a
        /// blank picture, once, in the background.
        private func warm() {
            guard !warmed else { return }
            warmed = true
            Task.detached(priority: .utility) {
                guard let ctx = CGContext(data: nil, width: 64, height: 64, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue), let blank = ctx.makeImage() else { return }
                let r = GenerateIterativeSegmentationRequest(seedPoint: NormalizedPoint(x: 0.5, y: 0.5)); r.qualityLevel = .balanced
                _ = try? await r.perform(on: blank)
            }
        }

        /// The model's state as Vision names it, for a failure's reason.
        static func assetState(_ r: GenerateIterativeSegmentationRequest) async -> String { await assets(r) }

        /// The model's state as Vision names it (ready, notReady, downloading, …), its case name only.
        private static func assets(_ r: GenerateIterativeSegmentationRequest) async -> String {
            String(describing: await r.assetStatus).split(separator: "(").first.map(String.init) ?? ""
        }

        func outline(key k: String, frame: Any?, points p: [SkimFollow.PromptPoint], stroke st: [LookMasks.Point]? = nil, quick: Bool = false) async -> LookMasks.Found? {
            if Date().timeIntervalSince(used) > Self.idle { drop() }
            used = Date()
            gen &+= 1
            let g = gen
            // The quick answer to these very clicks, now with its edge snapped: Vision is not asked again.
            if !quick, k == key, st == stroke, p == points, let image, let m = raw { raw = nil; return Self.shape(m, image, refine: true) }
            raw = nil
            // Every ask is a new request holding the stroke or the first click and every click since. A request kept
            // and added to answers no better on its own frame (IoU 0.825 against 0.824, DAVIS, 2026-12-06), and from
            // the wrong frame once Vision has been asked about another (0.34): `Gate` can't cure a request that has
            // already answered. The frame, once read, is kept for its next clicks.
            let cg: CGImage
            if k == key, let image { cg = image } else {
                drop()
                guard let read = SetsMasks.image(frame: frame) else { return nil }
                cg = read
            }
            let r: GenerateIterativeSegmentationRequest, rest: ArraySlice<SkimFollow.PromptPoint>
            if let st {
                guard let buf = SkimPrompt.scribble(st, width: cg.width, height: cg.height) else { return nil }
                r = GenerateIterativeSegmentationRequest(seedScribbleBuffer: CVReadOnlyPixelBuffer(unsafeBuffer: buf)); rest = p[...]
            } else {
                guard let first = p.first else { return nil }
                r = GenerateIterativeSegmentationRequest(seedPoint: Self.vision(first)); rest = p.dropFirst()
            }
            r.qualityLevel = .balanced
            do {
                if await Self.assets(r) != "ready" { try await r.downloadAssets() }
                guard g == gen else { return nil }
                for q in rest { try q.include ? r.addIncludedPoint(Self.vision(q)) : r.addExcludedPoint(Self.vision(q)) }
                guard let m = try await Self.mask(r, cg, seedOnly: st == nil && rest.isEmpty) else { return nil }
                if g == gen { key = k; image = cg; points = p; stroke = st; if quick { raw = m } }
                return Self.shape(m, cg, refine: !quick)
            } catch { return nil }
        }

        private func drop() { key = nil; image = nil; points = []; stroke = nil; raw = nil }

        /// Vision's points are from the bottom left; the page's from the top left.
        private static func vision(_ q: SkimFollow.PromptPoint) -> NormalizedPoint { NormalizedPoint(x: q.x, y: 1 - q.y) }

        /// The request's mask on `image`, at the frame's size, its edge snapped to the frame's own edges, as one shape.
        static func found(_ r: GenerateIterativeSegmentationRequest, _ image: CGImage, seedOnly: Bool = false) async throws -> LookMasks.Found? {
            guard let m = try await mask(r, image, seedOnly: seedOnly) else { return nil }
            return shape(m, image, refine: true)
        }

        /// The request's mask on `image`, at the frame's size. `seedOnly`: the request holds its seed and nothing more
        /// (one click, or one box), which `Gate` need not prepare the frame for.
        static func mask(_ r: GenerateIterativeSegmentationRequest, _ image: CGImage, seedOnly: Bool = false) async throws -> LookMasks.Plane? {
            guard let answer = try await Gate.shared.answer(r, on: image, seedOnly: seedOnly), var mask = SetsMasks.luminance(answer) else { return nil }
            let w = image.width, h = image.height
            if mask.width != w || mask.height != h { mask = LookMasks.resized(mask, width: w, height: h) }
            return mask
        }

        /// A mask as one shape, its edge snapped to the frame's own edges when `refine` (and `SkimLayers.snaps`, off).
        static func shape(_ m: LookMasks.Plane, _ image: CGImage, refine: Bool) -> LookMasks.Found? {
            let w = image.width, h = image.height, radius = max(2, max(w, h) / 128)
            // Inside the mask's own box (SkimLayers.crop): the same sums over a few percent of the frame.
            if m.width == w, m.height == h, let small = SkimLayers.small(m), let c = SkimLayers.crop(small, width: w, height: h, pad: 2 * radius + 2), var part = SkimLayers.part(m, c) {
                if refine, SkimLayers.snaps, let guide = SetsMasks.luminance(image, in: c) { part = LookMasks.guided(part, guide: guide, radius: radius) }
                guard let at = SkimLayers.placed(part, in: c, width: w, height: h) else { return nil }
                return LookMasks.Found(id: "pick", kind: .object, score: 1, box: at.box, area: at.area, outline: at.outline)
            }
            var mask = m
            if refine, SkimLayers.snaps, let guide = SetsMasks.luminance(image) { mask = LookMasks.guided(mask, guide: guide, radius: radius) }
            guard let box = LookMasks.box(mask) else { return nil }
            return LookMasks.Found(id: "pick", kind: .object, score: 1, box: box, area: LookMasks.area(mask), outline: LookMasks.outline(mask))
        }
    }
    #endif
}
