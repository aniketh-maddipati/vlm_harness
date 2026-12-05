import CoreGraphics
import CoreImage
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
/// quality is the model's raw number, shown as it is. Each face also carries `eyes`, how open its
/// eyes are (`SetsSignals.eyeOpen`, the same number `lumina.signals` gives: the less open of the
/// two, height over width, about 0.3 open, under 0.15 shut); the page judges it. And `smile`, 0 … 1:
/// at 0.6 and over when Core Image's face detector says the face smiles (`CIFaceFeature.hasSmile`,
/// Apple's own on-device classifier: a mouth talking is not a smile), ordered within each side by
/// how far the mouth's corners sit above its middle (Vision's outer-lip outline). Absent when Core
/// Image did not find that face (most faces under a five-hundredth of the frame). Measured on 36
/// portraits (2026-12-03): 48 of 51 Vision faces matched, about 15 ms a photo at `pixels`.
///
/// A whole shoot (`fill`, Debug builds): every photo in the background from the moment it is read,
/// a few at a time, ahead of the full signals (faces and eyes alone are about 25 ms a photo; the
/// signals' masks and sensor read are 300 ms and more), held while the page's keys are pressed
/// (`hold`), and handed to the page as they land (`since`).
///
/// Kept per shoot in `shoots/<id>/faces.json` (`Kept`), keyed by each preview's place in its file,
/// so a burst seen once opens at once the next time.
///
/// Thread-safe. Up to `workers` photos at a time at `.utility` (a photo asked for on its own goes
/// ahead of the fill), one measure per photo however many ask.
nonisolated final class SetsFaces: @unchecked Sendable {
    /// The preview's long edge when it is measured: a face a fiftieth of the frame is still found.
    static let pixels = 1536
    /// The version of what is kept; another version's file is measured again.
    static let version = 3
    /// Photos measured at once by `fill` (and the queue's width).
    static let workers = 3

    /// One face: `box` [x, y, w, h], fractions of the upright photo from its top left; `quality`
    /// Vision's capture quality (absent when Vision gave none); `roll` and `yaw` in degrees; `eyes`
    /// how open the less open eye is (absent when Vision found no eye outline: a face too small or turned away);
    /// `smile` as above.
    struct Face: Codable, Equatable, Sendable {
        var box: [Double]
        var quality: Double?
        var roll: Double?
        var yaw: Double?
        var eyes: Double?
        var smile: Double?

        var dictionary: [String: Any] {
            var d: [String: Any] = ["box": box]
            if let quality { d["quality"] = quality }
            if let roll { d["roll"] = roll }
            if let yaw { d["yaw"] = yaw }
            if let eyes { d["eyes"] = eyes }
            if let smile { d["smile"] = smile }
            return d
        }
    }

    private let ingest: SetsIngest
    private let capacity: Int
    private let lock = NSLock()
    private var found: [SetsIngest.Preview: [Face]] = [:]
    private var order: [SetsIngest.Preview] = []                     // oldest first
    private var waiting: [SetsIngest.Preview: [([Face]?) -> Void]] = [:]
    /// When each photo was taken in (seeded or measured), counting up, for the page's `since`.
    private var seqOf: [SetsIngest.Preview: Int] = [:]
    private var seq = 0
    private let queue = OperationQueue()
    private(set) var measured = 0
    /// Called (on the measuring queue) after each new photo, to keep the shoot's file current.
    var onMeasured: (@Sendable () -> Void)?

    /// `capacity`: photos whose faces are kept in memory (a few hundred bytes each).
    init(ingest: SetsIngest, capacity: Int = 20000) {
        self.ingest = ingest
        self.capacity = max(1, capacity)
        queue.name = "lumina.faces"
        queue.maxConcurrentOperationCount = Self.workers
        queue.qualityOfService = .utility
    }

    var count: Int { lock.withLock { found.count } }

    /// The faces in one photo, largest first; an empty list for a photo with none; nil when it
    /// can't be read (no preview, the card is out) or Vision refuses. `background`: the fill's
    /// own ask, which waits behind a photo asked for on its own.
    func faces(_ p: SetsIngest.Preview, background: Bool = false) async -> [Face]? {
        await withCheckedContinuation { (c: CheckedContinuation<[Face]?, Never>) in
            let start: Bool = lock.withLock {
                if let hit = found[p] { c.resume(returning: hit); return false }
                let first = waiting[p] == nil
                waiting[p, default: []].append { c.resume(returning: $0) }
                return first
            }
            guard start else { return }
            let op = BlockOperation { [weak self] in
                guard let self else { return }
                let f = self.measure(p)
                let callbacks: [([Face]?) -> Void] = self.lock.withLock {
                    if let f { self.store(p, f); self.measured += 1 }
                    return self.waiting.removeValue(forKey: p) ?? []
                }
                for cb in callbacks { cb(f) }
                if f != nil { self.onMeasured?() }
            }
            op.queuePriority = background ? .low : .high
            queue.addOperation(op)
        }
    }

    // MARK: A whole shoot

    private var fillTurn = 0
    private var fillItems: [SetsIngest.Preview] = []
    private var fillNext = 0
    private var fillLanes = 0
    private var holdUntil = Date.distantPast
    /// Photos the last `fill` has measured or found held, of how many, and whether it still runs.
    var progress: (measured: Int, total: Int, running: Bool) {
        lock.withLock { (fillItems.reduce(0) { $0 + (found[$1] == nil ? 0 : 1) }, fillItems.count, fillLanes > 0) }
    }

    /// Measures every photo of `items` not yet held, in their order, `workers` at a time in the
    /// background. One fill at a time: a new call takes over from the last (its photos already
    /// asked for finish). A photo that can't be read is skipped.
    func fill(_ items: [SetsIngest.Preview], workers: Int = SetsFaces.workers) {
        let turn: Int = lock.withLock {
            fillTurn += 1
            fillItems = items
            fillNext = 0
            return fillTurn
        }
        for _ in 0..<max(1, workers) {
            lock.withLock { fillLanes += 1 }
            Task.detached(priority: .utility) { [weak self] in
                while let self {
                    // Held while the page's keys are pressed: the lane waits, then goes on where it was.
                    let wait = self.lock.withLock { self.holdUntil.timeIntervalSinceNow }
                    if wait > 0 { try? await Task.sleep(nanoseconds: UInt64(min(wait, 1) * 1e9)); continue }
                    let next: SetsIngest.Preview? = self.lock.withLock {
                        guard self.fillTurn == turn else { return nil }
                        while self.fillNext < self.fillItems.count {
                            let p = self.fillItems[self.fillNext]; self.fillNext += 1
                            if self.found[p] == nil { return p }
                        }
                        return nil
                    }
                    guard let p = next, !self.ingest.isGone(p.rel) else { break }
                    _ = await self.faces(p, background: true)
                }
                self?.lock.withLock { self?.fillLanes -= 1 }
            }
        }
    }

    /// Holds the fill for `seconds` from now (a later hold that ends sooner changes nothing).
    func hold(_ seconds: Double) {
        let until = Date().addingTimeInterval(max(0, min(seconds, 10)))
        lock.withLock { if until > holdUntil { holdUntil = until } }
    }

    /// The photos taken in after `since` (a number this answers as `seq`), by their rel: what the
    /// page has not seen yet. Seeded photos count, so `since` 0 is everything held.
    func since(_ since: Int) -> (seq: Int, photos: [(SetsIngest.Preview, [Face])]) {
        lock.withLock {
            (seq, order.compactMap { p in (seqOf[p] ?? 0) > since ? found[p].map { (p, $0) } : nil })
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
    func clear() { lock.withLock { found = [:]; order = []; seqOf = [:]; fillTurn += 1; fillItems = [] } }

    private func store(_ p: SetsIngest.Preview, _ f: [Face]) {
        if found.updateValue(f, forKey: p) == nil { order.append(p) }
        seq += 1
        seqOf[p] = seq
        while order.count > capacity { let gone = order.removeFirst(); found.removeValue(forKey: gone); seqOf.removeValue(forKey: gone) }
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

    /// The faces in a picture, largest first. Rectangles first, then the capture quality and the
    /// landmarks on those same faces, so each face keeps its own numbers. Nil when the rectangles
    /// request fails.
    static func find(_ image: CGImage) -> [Face]? {
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        let rects = VNDetectFaceRectanglesRequest()
        guard (try? handler.perform([rects])) != nil else { return nil }
        let seen = rects.results ?? []
        guard !seen.isEmpty else { return [] }
        let quality = VNDetectFaceCaptureQualityRequest()
        quality.inputFaceObservations = seen
        let marks = VNDetectFaceLandmarksRequest()
        marks.inputFaceObservations = seen
        let rated = (try? handler.perform([quality])) == nil ? [] : (quality.results ?? [])
        let marked = (try? handler.perform([marks])) == nil ? [] : (marks.results ?? [])
        let size = CGSize(width: image.width, height: image.height)
        let smiles = smiling(image)
        let faces = seen.map { f -> Face in
            let q = rated.first { $0.uuid == f.uuid } ?? rated.max { overlap($0.boundingBox, f.boundingBox) < overlap($1.boundingBox, f.boundingBox) }
            let m = marked.first { $0.uuid == f.uuid } ?? marked.max { overlap($0.boundingBox, f.boundingBox) < overlap($1.boundingBox, f.boundingBox) }
            let open = [m?.landmarks?.leftEye, m?.landmarks?.rightEye].compactMap { SetsSignals.eyeOpen($0, face: m?.boundingBox ?? f.boundingBox, image: size) }.min()
            let b = SetsSignals.box(f.boundingBox)
            let centre = CGPoint(x: f.boundingBox.midX * size.width, y: f.boundingBox.midY * size.height)
            let ci = smiles.first { $0.bounds.contains(centre) }
            return Face(box: [b.x, b.y, b.w, b.h].map(round4), quality: (q?.faceCaptureQuality).map { round4(Double($0)) },
                        roll: f.roll.map { round4(Double(truncating: $0) * 180 / .pi) }, yaw: f.yaw.map { round4(Double(truncating: $0) * 180 / .pi) },
                        eyes: open.map(round4), smile: ci.map { round4(smile(hasSmile: $0.smiles, lift: lift(m?.landmarks?.outerLips))) })
        }
        return faces.sorted { $0.box[2] * $0.box[3] > $1.box[2] * $1.box[3] }
    }

    // MARK: Smiles

    /// 0.6 … 1 for a face Core Image calls smiling, 0 … 0.5 for one it does not; `lift` orders within each side.
    static func smile(hasSmile: Bool, lift: Double?) -> Double {
        let l = min(1, max(0, (lift ?? 0) / 0.25))
        return hasSmile ? 0.6 + 0.4 * l : 0.5 * l
    }

    /// How far the mouth's corners sit above the middle of its outline, over its width (about 0 for a
    /// straight mouth, 0.1 to 0.3 for a smile). Nil without an outline.
    static func lift(_ lips: VNFaceLandmarkRegion2D?) -> Double? {
        guard let pts = lips?.normalizedPoints, pts.count > 4 else { return nil }
        return lift(pts.map { (Double($0.x), Double($0.y)) })
    }

    static func lift(_ pts: [(x: Double, y: Double)]) -> Double? {
        guard pts.count > 4, let l = pts.min(by: { $0.x < $1.x }), let r = pts.max(by: { $0.x < $1.x }), r.x > l.x,
              let lo = pts.map(\.y).min(), let hi = pts.map(\.y).max() else { return nil }
        return ((l.y + r.y) / 2 - (lo + hi) / 2) / (r.x - l.x)
    }

    /// Core Image's faces with its smile flag, bottom-left pixel bounds like Vision's boxes.
    private static func smiling(_ image: CGImage) -> [(bounds: CGRect, smiles: Bool)] {
        let det = detectors.take() ?? CIDetector(ofType: CIDetectorTypeFace, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])
        defer { if let det { detectors.give(det) } }
        let found = det?.features(in: CIImage(cgImage: image), options: [CIDetectorSmile: true]) ?? []
        return found.compactMap { $0 as? CIFaceFeature }.map { ($0.bounds, $0.hasSmile) }
    }

    /// Core Image's detectors, one per worker at most (one is not safe on two threads; making one loads its model).
    private static let detectors = Detectors()
    private final class Detectors: @unchecked Sendable {
        private let lock = NSLock()
        private var idle: [CIDetector] = []
        func take() -> CIDetector? { lock.withLock { idle.popLast() } }
        func give(_ d: CIDetector) { lock.withLock { if idle.count < SetsFaces.workers + 1 { idle.append(d) } } }
    }

    private static func overlap(_ a: CGRect, _ b: CGRect) -> Double {
        let i = a.intersection(b)
        guard !i.isNull, i.width > 0, i.height > 0 else { return 0 }
        let u = a.width * a.height + b.width * b.height - i.width * i.height
        return u > 0 ? Double(i.width * i.height / u) : 0
    }

    private static func round4(_ v: Double) -> Double { (v * 10000).rounded() / 10000 }
}
