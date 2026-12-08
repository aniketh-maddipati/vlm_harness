import CoreGraphics
import CoreVideo
import Foundation
import ImageIO
import Vision

/// The selections Lumina finds in a photo by itself (`lumina.masks`, DESIGN-ASKS Prompt 28): the
/// subject, each person, each other object and the background, so Edit can offer them before
/// anyone draws. Vision finds them on the embedded preview, never a RAW decode, as `SetsNear`
/// measures: the bytes are the preview `SetsIngest` already reads, so a pulled card stops this
/// as it stops every other read. The maths around Vision's answer (edge refinement against the
/// photo, outlines, naming) is `LookMasks`.
///
/// Finders (macOS 14+, all on the Mac): `VNGeneratePersonInstanceMaskRequest` (up to four people),
/// `VNGenerateForegroundInstanceMaskRequest` (the salient objects, people included),
/// `VNGenerateAttentionBasedSaliencyImageRequest` (which of them stands out) and
/// `VNClassifyImageRequest` (the scene's labels: when one is a sky label, `LookMasks.sky` finds
/// the sky from the picture's own colour and texture, Lightroom's Select Sky without a model;
/// Vision segments no sky in an arbitrary photo and nothing is downloaded). Only the masks are
/// kept, never the labels. The other landscape classes (water, mountains, vegetation) come later.
///
/// Thread-safe. One photo at a time at `.utility`, one finding per photo however many ask.
nonisolated final class SetsMasks: @unchecked Sendable {
    /// The preview's long edge when masks are found: Vision's masks come back at this size, and
    /// the outline's precision is one pixel of it.
    static let pixels = 1024

    private let ingest: SetsIngest
    private let capacity: Int
    private let lock = NSLock()
    private var found: [SetsIngest.Preview: [LookMasks.Found]] = [:]
    private var order: [SetsIngest.Preview] = []                     // oldest first
    private var waiting: [SetsIngest.Preview: [([LookMasks.Found]?) -> Void]] = [:]
    private let queue = OperationQueue()
    private(set) var measured = 0

    /// `capacity`: photos whose masks are kept (outlines only, a few KB each).
    init(ingest: SetsIngest, capacity: Int = 4000) {
        self.ingest = ingest
        self.capacity = max(1, capacity)
        queue.name = "lumina.masks"
        queue.maxConcurrentOperationCount = 1
        queue.qualityOfService = .utility
    }

    var count: Int { lock.withLock { found.count } }

    /// The masks found in a photo, nil when it can't be read (no preview, the card is out, Vision
    /// refuses). An empty list is a photo with nothing to select.
    func masks(_ p: SetsIngest.Preview) async -> [LookMasks.Found]? {
        await withCheckedContinuation { (c: CheckedContinuation<[LookMasks.Found]?, Never>) in
            let start: Bool = lock.withLock {
                if let hit = found[p] { c.resume(returning: hit); return false }
                let first = waiting[p] == nil
                waiting[p, default: []].append { c.resume(returning: $0) }
                return first
            }
            guard start else { return }
            queue.addOperation { [weak self] in
                guard let self else { return }
                let f = self.measure(p)
                let callbacks: [([LookMasks.Found]?) -> Void] = self.lock.withLock {
                    if let f { self.store(p, f); self.measured += 1 }
                    return self.waiting.removeValue(forKey: p) ?? []
                }
                for cb in callbacks { cb(f) }
            }
        }
    }

    private func store(_ p: SetsIngest.Preview, _ f: [LookMasks.Found]) {
        if found.updateValue(f, forKey: p) == nil { order.append(p) }
        while order.count > capacity { found.removeValue(forKey: order.removeFirst()) }
    }

    private func measure(_ p: SetsIngest.Preview) -> [LookMasks.Found]? {
        guard !ingest.isGone(p.rel), let jpeg = try? ingest.preview(p) else { return nil }
        return Self.masks(jpeg: jpeg)
    }

    /// The masks in an upright JPEG, found at `pixels` on the long edge.
    static func masks(jpeg: Data) -> [LookMasks.Found]? {
        image(jpeg: jpeg).flatMap { masks($0) }
    }

    /// An upright JPEG as a picture at most `pixels` on the long edge.
    static func image(jpeg: Data) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: pixels]
        return CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary)
    }

    /// The longest frame Skim may hand over, as base64 (`skimMasks`): a frame at `pixels` is a few hundred KB.
    static let frameLimit = 8 << 20

    /// Skim's `lumina.video.masks(frame)`: the masks in one frame of a clip, which the page draws from its
    /// own `<video>` and sends as a base64 JPEG. Nil for anything that is not one, or is larger than `frameLimit`.
    static func masks(frame: Any?) -> [LookMasks.Found]? {
        image(frame: frame).flatMap { masks($0) }
    }

    /// A frame the Skim page sent (a base64 JPEG, at most `frameLimit`) as a picture; nil for anything else.
    static func image(frame: Any?) -> CGImage? {
        guard let s = frame as? String, !s.isEmpty, s.utf8.count <= frameLimit, let jpeg = Data(base64Encoded: s) else { return nil }
        return image(jpeg: jpeg)
    }

    /// The masks in a picture. `refine`: snap each mask's edge to the picture's own edges
    /// (`LookMasks.guided`) before outlining it.
    static func masks(_ image: CGImage, refine: Bool = true) -> [LookMasks.Found]? {
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        let people = VNGeneratePersonInstanceMaskRequest()
        let objects = VNGenerateForegroundInstanceMaskRequest()
        let saliency = VNGenerateAttentionBasedSaliencyImageRequest()
        let scene = VNClassifyImageRequest()
        // Each on its own: one finder failing (or unsupported on this Mac) leaves the others.
        let peopleRan = (try? handler.perform([people])) != nil
        let objectsRan = (try? handler.perform([objects])) != nil
        let sceneRan = (try? handler.perform([scene])) != nil
        guard peopleRan || objectsRan || sceneRan else { return nil }
        _ = try? handler.perform([saliency])

        let w = image.width, h = image.height
        guard w > 0, h > 0 else { return nil }
        let guide = refine ? luminance(image) : nil
        let salient = saliency.results?.first.flatMap { plane($0.pixelBuffer) }.map { LookMasks.resized($0, width: w, height: h) }

        func regions(_ obs: VNInstanceMaskObservation?) -> [LookMasks.Region] {
            guard let obs else { return [] }
            return obs.allInstances.compactMap { i -> LookMasks.Region? in
                guard let buffer = try? obs.generateScaledMaskForImage(forInstances: IndexSet(integer: i), from: handler),
                      var mask = plane(buffer) else { return nil }
                if mask.width != w || mask.height != h { mask = LookMasks.resized(mask, width: w, height: h) }
                if let guide { mask = LookMasks.guided(mask, guide: guide, radius: max(2, max(w, h) / 128)) }
                return LookMasks.Region(mask: mask, score: Double(obs.confidence), saliency: salient.map { LookMasks.mean($0, inside: mask) })
            }
        }
        return LookMasks.name(people: regions(peopleRan ? people.results?.first : nil),
                              objects: regions(objectsRan ? objects.results?.first : nil),
                              sky: sceneRan ? sky(image, labels: labels(scene), refine: refine) : nil)
    }

    /// The people and objects inside `window` (fractions from the top left) of a frame, in the frame's fractions: what
    /// Skim's track looks at between whole frames (`SkimFollow.window`). Only the two instance finders run; the scene
    /// label, the sky and saliency are left out (a track never follows the sky through a window), and so is the
    /// background, which is the window's, not the frame's. Nil when the window is empty or the finders can't run.
    static func near(_ image: CGImage, window: LookMasks.Box, refine: Bool = true) -> [LookMasks.Found]? {
        let r = CGRect(x: (window.x * Double(image.width)).rounded(.down), y: (window.y * Double(image.height)).rounded(.down),
                       width: (window.w * Double(image.width)).rounded(.up), height: (window.h * Double(image.height)).rounded(.up))
            .intersection(CGRect(x: 0, y: 0, width: image.width, height: image.height))
        guard r.width >= 16, r.height >= 16, let crop = image.cropping(to: r) else { return nil }
        // the window as cropped, whole pixels, so the shapes land where they are
        let placedIn = LookMasks.Box(x: Double(r.minX) / Double(image.width), y: Double(r.minY) / Double(image.height),
                                     w: Double(r.width) / Double(image.width), h: Double(r.height) / Double(image.height))
        let handler = VNImageRequestHandler(cgImage: crop, options: [:])
        let people = VNGeneratePersonInstanceMaskRequest()
        let objects = VNGenerateForegroundInstanceMaskRequest()
        let peopleRan = (try? handler.perform([people])) != nil
        let objectsRan = (try? handler.perform([objects])) != nil
        guard peopleRan || objectsRan else { return nil }
        let w = crop.width, h = crop.height
        let guide = refine ? luminance(crop) : nil
        func regions(_ obs: VNInstanceMaskObservation?) -> [LookMasks.Region] {
            guard let obs else { return [] }
            return obs.allInstances.compactMap { i -> LookMasks.Region? in
                guard let buffer = try? obs.generateScaledMaskForImage(forInstances: IndexSet(integer: i), from: handler),
                      var mask = plane(buffer) else { return nil }
                if mask.width != w || mask.height != h { mask = LookMasks.resized(mask, width: w, height: h) }
                if let guide { mask = LookMasks.guided(mask, guide: guide, radius: max(2, max(w, h) / 128)) }
                return LookMasks.Region(mask: mask, score: Double(obs.confidence), saliency: nil)
            }
        }
        return LookMasks.name(people: regions(peopleRan ? people.results?.first : nil),
                              objects: regions(objectsRan ? objects.results?.first : nil))
            .filter { SkimFollow.boxed($0.kind) }
            .map { SkimFollow.placed($0, in: placedIn) }
    }

    /// The classifier's labels, identifier → confidence (each label's own, 0 … 1).
    private static func labels(_ request: VNClassifyImageRequest) -> [String: Float] {
        var out: [String: Float] = [:]
        for o in request.results ?? [] { out[o.identifier] = max(out[o.identifier] ?? 0, o.confidence) }
        return out
    }

    /// The scene labels Vision gives a picture (`VNClassifyImageRequest`, on device), nil when
    /// the classifier can't run here. The gate `masks(_:)` passes them through.
    static func scene(_ image: CGImage) -> [String: Float]? {
        let request = VNClassifyImageRequest()
        guard (try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])) != nil else { return nil }
        return labels(request)
    }

    /// The sky in a picture whose labels pass the gate (`LookMasks.skyScore`), scored by that
    /// label's confidence; nil when no sky label passes or `LookMasks.sky` finds too little.
    static func sky(_ image: CGImage, labels: [String: Float], refine: Bool = true) -> LookMasks.Region? {
        guard let score = LookMasks.skyScore(labels), let c = rgb(image),
              let mask = LookMasks.sky(red: c.red, green: c.green, blue: c.blue, refine: refine) else { return nil }
        return LookMasks.Region(mask: mask, score: score, saliency: nil)
    }

    /// A one-channel pixel buffer (Vision's masks are 32-bit float, 0 … 1; 8-bit read as /255).
    static func plane(_ buffer: CVPixelBuffer) -> LookMasks.Plane? {
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
        let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer), row = CVPixelBufferGetBytesPerRow(buffer)
        guard w > 0, h > 0 else { return nil }
        var p = LookMasks.Plane(width: w, height: h)
        switch CVPixelBufferGetPixelFormatType(buffer) {
        case kCVPixelFormatType_OneComponent32Float:
            for y in 0..<h {
                let r = base.advanced(by: y * row).assumingMemoryBound(to: Float.self)
                for x in 0..<w { p.values[y * w + x] = min(1, max(0, r[x])) }
            }
        case kCVPixelFormatType_OneComponent8:
            for y in 0..<h {
                let r = base.advanced(by: y * row).assumingMemoryBound(to: UInt8.self)
                for x in 0..<w { p.values[y * w + x] = Float(r[x]) / 255 }
            }
        default:
            return nil
        }
        return p
    }

    /// The picture's luminance, 0 … 1, at its own size: the guide the masks' edges snap to.
    static func luminance(_ image: CGImage) -> LookMasks.Plane? {
        let w = image.width, h = image.height
        guard w > 0, h > 0,
              let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard let data = ctx.data else { return nil }
        let bytes = data.assumingMemoryBound(to: UInt8.self), row = ctx.bytesPerRow
        var p = LookMasks.Plane(width: w, height: h)
        for y in 0..<h { for x in 0..<w { p.values[y * w + x] = Float(bytes[y * row + x]) / 255 } }
        return p
    }

    /// `luminance` of the part of the picture inside `c` only.
    static func luminance(_ image: CGImage, in c: SkimLayers.Crop) -> LookMasks.Plane? {
        guard c.x >= 0, c.y >= 0, c.w > 0, c.h > 0, c.x + c.w <= image.width, c.y + c.h <= image.height,
              let part = image.cropping(to: CGRect(x: c.x, y: c.y, width: c.w, height: c.h)) else { return nil }
        return luminance(part)
    }

    /// The picture's colour as three planes, 0 … 1, sRGB encoded, at its own size: what
    /// `LookMasks.sky` reads.
    static func rgb(_ image: CGImage) -> (red: LookMasks.Plane, green: LookMasks.Plane, blue: LookMasks.Plane)? {
        let w = image.width, h = image.height
        guard w > 0, h > 0, let space = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard let data = ctx.data else { return nil }
        let bytes = data.assumingMemoryBound(to: UInt8.self), row = ctx.bytesPerRow
        var r = LookMasks.Plane(width: w, height: h), g = r, b = r
        for y in 0..<h {
            for x in 0..<w {
                let o = y * row + 4 * x, i = y * w + x                  // R, G, B, then the skipped byte
                r.values[i] = Float(bytes[o]) / 255; g.values[i] = Float(bytes[o + 1]) / 255; b.values[i] = Float(bytes[o + 2]) / 255
            }
        }
        return (r, g, b)
    }
}

// MARK: Masks at render time (adjustments inside a mask, DESIGN-ASKS Prompt 29)

/// A look's `mask:` tokens render through the masks found here: the canvas, the image path
/// (`lumina://render`) and the export all take the photo's cached finding, the one the page drew
/// its outlines from, so the three line up and an export renders what the preview showed.
nonisolated extension SetsMasks {
    /// The masks already found for `rel` (the newest finding when its preview was read twice),
    /// without finding anything. Nil when it has not been measured.
    func cached(rel: String) -> [LookMasks.Found]? {
        lock.withLock { order.last(where: { $0.rel == rel }).flatMap { found[$0] } }
    }

    /// The masks for `rel`: cached, else found on `preview` (the embedded JPEG's range, as the page
    /// gives it) when there is one. Nil when neither works; the render then leaves the masks out.
    func masks(rel: String, preview: SetsIngest.Preview?) async -> [LookMasks.Found]? {
        if let hit = cached(rel: rel) { return hit }
        guard let p = preview, p.rel == rel, p.length > 0 else { return nil }
        return await masks(p)
    }

    /// `masks(rel:preview:)` for a caller on a render queue that can wait (the image path's
    /// renderer, one render at a time): blocks at most `timeout`. Never on the main thread.
    func waiting(rel: String, preview: SetsIngest.Preview?, timeout: TimeInterval = 15) -> [LookMasks.Found]? {
        if let hit = cached(rel: rel) { return hit }
        guard preview != nil, !Thread.isMainThread else { return nil }
        let box = FoundBox(), done = DispatchSemaphore(value: 0)
        Task.detached(priority: .userInitiated) {
            box.set(await self.masks(rel: rel, preview: preview))
            done.signal()
        }
        return done.wait(timeout: .now() + timeout) == .success ? box.get() : nil
    }

    private final class FoundBox: @unchecked Sendable {
        private let lock = NSLock()
        private var value: [LookMasks.Found]?
        func set(_ v: [LookMasks.Found]?) { lock.withLock { value = v } }
        func get() -> [LookMasks.Found]? { lock.withLock { value } }
    }
}
