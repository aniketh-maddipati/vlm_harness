import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Where the faces are in a photo, for the burst pass's face close-ups (`lumina.faces`): Vision's
/// face rectangles (`VNDetectFaceRectanglesRequest`) and, on those same faces, its capture quality
/// (`VNDetectFaceCaptureQualityRequest`, 0 … 1: how well each face is caught, sharp, lit and
/// facing). Read from the embedded preview, never a RAW decode, through `SetsIngest`, so a pulled
/// card stops this as it stops every read.
///
/// Only boxes and numbers are kept: nobody is recognised, no face print is made, no pixels are
/// stored. The page crops its own preview to each box. No threshold and no blink rule here: the
/// quality is the model's raw number, shown as it is; judging eyes is another model's job.
///
/// Kept per shoot in `shoots/<id>/faces.json` (`Kept`), keyed by each preview's place in its file,
/// so a burst seen once opens at once the next time.
///
/// Thread-safe. One photo at a time at `.utility`, one measure per photo however many ask.
nonisolated final class SetsFaces: @unchecked Sendable {
    /// The preview's long edge when it is measured: a face a fiftieth of the frame is still found.
    static let pixels = 1536
    /// The version of what is kept; another version's file is measured again.
    static let version = 1

    /// One face: `box` [x, y, w, h], fractions of the upright photo from its top left; `quality`
    /// Vision's capture quality (absent when Vision gave none); `roll` and `yaw` in degrees.
    struct Face: Codable, Equatable, Sendable {
        var box: [Double]
        var quality: Double?
        var roll: Double?
        var yaw: Double?

        var dictionary: [String: Any] {
            var d: [String: Any] = ["box": box]
            if let quality { d["quality"] = quality }
            if let roll { d["roll"] = roll }
            if let yaw { d["yaw"] = yaw }
            return d
        }
    }

    private let ingest: SetsIngest
    private let capacity: Int
    private let lock = NSLock()
    private var found: [SetsIngest.Preview: [Face]] = [:]
    private var order: [SetsIngest.Preview] = []                     // oldest first
    private var waiting: [SetsIngest.Preview: [([Face]?) -> Void]] = [:]
    private let queue = OperationQueue()
    private(set) var measured = 0
    /// Called (on the measuring queue) after each new photo, to keep the shoot's file current.
    var onMeasured: (@Sendable () -> Void)?

    /// `capacity`: photos whose faces are kept in memory (a few hundred bytes each).
    init(ingest: SetsIngest, capacity: Int = 20000) {
        self.ingest = ingest
        self.capacity = max(1, capacity)
        queue.name = "lumina.faces"
        queue.maxConcurrentOperationCount = 1
        queue.qualityOfService = .utility
    }

    var count: Int { lock.withLock { found.count } }

    /// The faces in one photo, largest first; an empty list for a photo with none; nil when it
    /// can't be read (no preview, the card is out) or Vision refuses.
    func faces(_ p: SetsIngest.Preview) async -> [Face]? {
        await withCheckedContinuation { (c: CheckedContinuation<[Face]?, Never>) in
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
                let callbacks: [([Face]?) -> Void] = self.lock.withLock {
                    if let f { self.store(p, f); self.measured += 1 }
                    return self.waiting.removeValue(forKey: p) ?? []
                }
                for cb in callbacks { cb(f) }
                if f != nil { self.onMeasured?() }
            }
        }
    }

    /// What is held, for `faces.json`.
    func kept() -> Kept {
        lock.withLock { Kept(photos: order.compactMap { p in found[p].map { Kept.Photo(p: p.rel, o: p.offset, l: p.length, r: p.orientation, f: $0) } }) }
    }

    /// Faces found earlier, taken as found; a photo already measured here keeps its own.
    func seed(_ kept: Kept) {
        lock.withLock {
            for k in kept.photos {
                let p = SetsIngest.Preview(rel: k.p, offset: k.o, length: k.l, orientation: k.r)
                if found[p] == nil { store(p, k.f) }
            }
        }
    }

    /// Forgets every photo (a new shoot opened).
    func clear() { lock.withLock { found = [:]; order = [] } }

    private func store(_ p: SetsIngest.Preview, _ f: [Face]) {
        if found.updateValue(f, forKey: p) == nil { order.append(p) }
        while order.count > capacity { found.removeValue(forKey: order.removeFirst()) }
    }

    private func measure(_ p: SetsIngest.Preview) -> [Face]? {
        guard !ingest.isGone(p.rel), let jpeg = try? ingest.preview(p) else { return nil }
        return Self.find(jpeg: jpeg)
    }

    // MARK: Kept between launches

    struct Kept: Codable {
        struct Photo: Codable { var p: String, o: Int, l: Int, r: Int; var f: [Face] }
        var v = SetsFaces.version
        var photos: [Photo]

        /// Nil for another version's file or anything that does not decode.
        static func decode(_ data: Data) -> Kept? {
            guard let k = try? JSONDecoder().decode(Kept.self, from: data), k.v == SetsFaces.version else { return nil }
            return k
        }
    }

    // MARK: Vision

    /// The faces in an upright JPEG, measured at `pixels` on the long edge (EXIF orientation applied).
    static func find(jpeg: Data) -> [Face]? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: pixels]
        guard let image = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
        return find(image)
    }

    /// The faces in a picture, largest first. Rectangles first, then the capture quality on those
    /// same faces, so each face keeps its own number. Nil when the rectangles request fails.
    static func find(_ image: CGImage) -> [Face]? {
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        let rects = VNDetectFaceRectanglesRequest()
        guard (try? handler.perform([rects])) != nil else { return nil }
        let seen = rects.results ?? []
        guard !seen.isEmpty else { return [] }
        let quality = VNDetectFaceCaptureQualityRequest()
        quality.inputFaceObservations = seen
        let rated = (try? handler.perform([quality])) == nil ? [] : (quality.results ?? [])
        let faces = seen.map { f -> Face in
            let q = rated.first { $0.uuid == f.uuid } ?? rated.max { overlap($0.boundingBox, f.boundingBox) < overlap($1.boundingBox, f.boundingBox) }
            let b = SetsSignals.box(f.boundingBox)
            return Face(box: [b.x, b.y, b.w, b.h].map(round4), quality: (q?.faceCaptureQuality).map { round4(Double($0)) },
                        roll: f.roll.map { round4(Double(truncating: $0) * 180 / .pi) }, yaw: f.yaw.map { round4(Double(truncating: $0) * 180 / .pi) })
        }
        return faces.sorted { $0.box[2] * $0.box[3] > $1.box[2] * $1.box[3] }
    }

    private static func overlap(_ a: CGRect, _ b: CGRect) -> Double {
        let i = a.intersection(b)
        guard !i.isNull, i.width > 0, i.height > 0 else { return 0 }
        let u = a.width * a.height + b.width * b.height - i.width * i.height
        return u > 0 ? Double(i.width * i.height / u) : 0
    }

    private static func round4(_ v: Double) -> Double { (v * 10000).rounded() / 10000 }
}
