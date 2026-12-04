import CoreGraphics
import Foundation
import ImageIO
import Vision

/// What a photo measures, for ranking and fuzzy filters (`lumina.signals`): sharpness, where the
/// sharp part is, how the blur runs, exposure and clipping, for the whole frame and inside each
/// thing found in it. The things are `SetsMasks`' own finding (the subject, each person, each
/// object, the sky, the background: the same cache Edit's masks use, so a photo is found once),
/// plus what Vision names and where it sees faces. Everything is read from the embedded preview,
/// never a RAW decode, through `SetsIngest`, so a pulled card stops this as it stops every read.
/// The maths is `LookSignals`.
///
/// One thing more is read for a photo with white in it (`LookSignals.sensorFrom`): the RAW's own
/// photosites, as stored (`LookSensor`: no decode, no demosaic), so each blown area is told apart
/// as still there, to be rebuilt or gone. That is the file's sensor data, about 24 MB, read once.
///
/// Finders added here (all on the Mac): `VNRecognizeAnimalsRequest` (dogs and cats; the label goes
/// on the mask it overlaps, so "where my dog is in focus" is that mask's `focus`),
/// `VNDetectFaceCaptureQualityRequest` and `VNDetectFaceLandmarksRequest` (each face's quality
/// and how open its eyes are). Only numbers and the labels `dog` / `cat` are kept.
///
/// Thread-safe. One photo at a time at `.utility`, one measure per photo however many ask.
nonisolated final class SetsSignals: @unchecked Sendable {
    /// The preview's long edge when it is measured. Larger than the masks' 1024: sharpness is the
    /// one number a smaller picture hides.
    static let pixels = 1536
    /// An animal box and a mask's box are the same thing at or over this overlap.
    static let sameBox = 0.3

    private let ingest: SetsIngest
    private let masks: SetsMasks
    private let capacity: Int
    private let lock = NSLock()
    private var found: [SetsIngest.Preview: LookSignals.Signals] = [:]
    private var order: [SetsIngest.Preview] = []                     // oldest first
    private var waiting: [SetsIngest.Preview: [(LookSignals.Signals?) -> Void]] = [:]
    private let queue = OperationQueue()
    private(set) var measured = 0

    /// `capacity`: photos whose signals are kept (about 2 KB each).
    init(ingest: SetsIngest, masks: SetsMasks, capacity: Int = 8000) {
        self.ingest = ingest
        self.masks = masks
        self.capacity = max(1, capacity)
        queue.name = "lumina.signals"
        queue.maxConcurrentOperationCount = 1
        queue.qualityOfService = .utility
    }

    var count: Int { lock.withLock { found.count } }

    // MARK: A whole shoot

    /// Signals as they are kept between launches: each photo by its preview's place in its file,
    /// so a file that changed is measured again, under the version that measured them.
    struct Kept: Codable {
        struct Photo: Codable { var p: String, o: Int, l: Int, r: Int; var s: LookSignals.Signals }
        var v = LookSignals.Signals.version
        var photos: [Photo]

        /// Nil for another version's numbers or anything that does not decode.
        static func decode(_ data: Data) -> Kept? {
            guard let k = try? JSONDecoder().decode(Kept.self, from: data), k.v == LookSignals.Signals.version else { return nil }
            return k
        }
    }

    /// Signals measured earlier, taken as found; a photo already measured here keeps its own.
    func seed(_ kept: Kept) {
        lock.withLock {
            for k in kept.photos {
                let p = SetsIngest.Preview(rel: k.p, offset: k.o, length: k.l, orientation: k.r)
                if found[p] == nil { store(p, k.s) }
            }
        }
    }

    /// What is held of `items`, in their order.
    func held(_ items: [SetsIngest.Preview]) -> [(SetsIngest.Preview, LookSignals.Signals)] {
        lock.withLock { items.compactMap { p in found[p].map { (p, $0) } } }
    }

    static func kept(_ rows: [(SetsIngest.Preview, LookSignals.Signals)]) -> Kept {
        Kept(photos: rows.map { Kept.Photo(p: $0.0.rel, o: $0.0.offset, l: $0.0.length, r: $0.0.orientation, s: $0.1) })
    }

    private var filling = 0

    /// Measures every photo of `items` not yet held, one after another in the background, and
    /// hands what is held of them to `save` every `every` photos and at the end. One fill at a
    /// time: a new call takes over from the last, and a fill with nothing to measure saves nothing.
    func fill(_ items: [SetsIngest.Preview], every: Int = 100, save: @escaping @Sendable ([(SetsIngest.Preview, LookSignals.Signals)]) -> Void) {
        let (todo, turn): ([SetsIngest.Preview], Int) = lock.withLock {
            filling += 1
            return (items.filter { found[$0] == nil }, filling)
        }
        guard !todo.isEmpty else { return }
        Task.detached(priority: .utility) { [weak self] in
            var since = 0
            for p in todo {
                guard let self, self.lock.withLock({ self.filling == turn }), !self.ingest.isGone(p.rel) else { break }
                if await self.signals(p) != nil { since += 1 }
                if since >= every { since = 0; save(self.held(items)) }
            }
            if since > 0, let self { save(self.held(items)) }
        }
    }

    /// A photo's signals, nil when it can't be read (no preview, the card is out).
    func signals(_ p: SetsIngest.Preview) async -> LookSignals.Signals? {
        await withCheckedContinuation { (c: CheckedContinuation<LookSignals.Signals?, Never>) in
            let start: Bool = lock.withLock {
                if let hit = found[p] { c.resume(returning: hit); return false }
                let first = waiting[p] == nil
                waiting[p, default: []].append { c.resume(returning: $0) }
                return first
            }
            guard start else { return }
            Task.detached(priority: .utility) { [weak self] in
                guard let self else { return }
                // The photo's masks first, from the cache Edit shares; without them (Vision
                // refused) the frame, the animals and the faces are still measured.
                let things = await self.masks.masks(p) ?? []
                self.queue.addOperation { [weak self] in
                    guard let self else { return }
                    let s = self.measure(p, masks: things)
                    let callbacks: [(LookSignals.Signals?) -> Void] = self.lock.withLock {
                        if let s { self.store(p, s); self.measured += 1 }
                        return self.waiting.removeValue(forKey: p) ?? []
                    }
                    for cb in callbacks { cb(s) }
                }
            }
        }
    }

    /// The numbers inside one box of a photo (a thing the ask line named, where a vision model
    /// found it; `lumina.locate`): `LookSignals.measure` inside the box, where the box sits in
    /// the frame (`edges`, `cut`) and, when the box has white in it and the file is a RAW the
    /// sensor read covers, its white split as the frame's is. Measured on the same queue as the
    /// photo's signals, one at a time; nil when the preview can't be read.
    func inside(_ p: SetsIngest.Preview, box: LookMasks.Box) async -> [String: Any]? {
        await withCheckedContinuation { (c: CheckedContinuation<[String: Any]?, Never>) in
            queue.addOperation { [weak self] in
                guard let self, !self.ingest.isGone(p.rel), let jpeg = try? self.ingest.preview(p), let image = Self.image(jpeg: jpeg),
                      let rgb = SetsMasks.rgb(image), let field = LookSignals.field(red: rgb.red, green: rgb.green, blue: rgb.blue) else { return c.resume(returning: nil) }
                let plane = LookSignals.plane(box, width: field.width, height: field.height)
                guard var m = LookSignals.measure(field, inside: plane) else { return c.resume(returning: nil) }
                #if DEBUG || LUMINA_TOOLS
                if m.high >= LookSignals.sensorFrom, let head = try? self.ingest.head(p.rel), let header = LookSensor.header(head),
                   let sites = try? self.ingest.bytes(p.rel, offset: header.offset, length: header.length), let clip = LookSensor.clip(sites, header) {
                    m.blown = LookSignals.blown(field, inside: plane, sensor: clip, orientation: p.orientation)
                }
                #endif
                var d = m.dictionary
                if let pl = LookSignals.placement(plane) { d.merge(pl.dictionary) { a, _ in a } }
                c.resume(returning: d)
            }
        }
    }

    private func store(_ p: SetsIngest.Preview, _ s: LookSignals.Signals) {
        if found.updateValue(s, forKey: p) == nil { order.append(p) }
        while order.count > capacity { found.removeValue(forKey: order.removeFirst()) }
    }

    private func measure(_ p: SetsIngest.Preview, masks: [LookMasks.Found]) -> LookSignals.Signals? {
        guard !ingest.isGone(p.rel), let jpeg = try? ingest.preview(p), let image = Self.image(jpeg: jpeg) else { return nil }
        // The preview handed over is already upright, so the sensor's map is turned to meet it.
        // The RAW's photosites (about 24 MB, `SetsIngest.bytes`, labelled `sensorReads`) tell a clipped highlight from a
        // recoverable one. Debug and the probe only: a Release cull reads previews alone (graduated 2026-12-03), so blown
        // there is the preview's own measure.
        #if DEBUG || LUMINA_TOOLS
        let sensor: (() -> LookSensor.Clip?)? = { [ingest] in
            guard let head = try? ingest.head(p.rel), let header = LookSensor.header(head),
                  let sites = try? ingest.bytes(p.rel, offset: header.offset, length: header.length) else { return nil }
            return LookSensor.clip(sites, header)
        }
        #else
        let sensor: (() -> LookSensor.Clip?)? = nil
        #endif
        var s = Self.signals(image, masks: masks, orientation: p.orientation, sensor: sensor)
        // The ISO, for how clean a lift would be: from the head the reader already holds.
        s?.iso = (try? ingest.head(p.rel)).flatMap(LookSignals.iso(head:))
        return s
    }

    /// An upright JPEG as a picture at most `pixels` on the long edge.
    static func image(jpeg: Data) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: pixels]
        return CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary)
    }

    /// An animal Vision named, and a face it found, boxes in fractions from the top left.
    struct Animal: Equatable, Sendable { var label: String; var box: LookMasks.Box; var score: Double }
    struct Face: Equatable, Sendable { var box: LookMasks.Box; var quality: Double?; var eyes: Double? }

    /// A picture's signals, with `masks` as `SetsMasks` found them (outlines in fractions of the
    /// photo, so the two may be measured at different sizes). Nil when the picture can't be drawn.
    /// `sensor` reads the RAW's clipping; it is asked only for a photo with white in it.
    static func signals(_ image: CGImage, masks: [LookMasks.Found], orientation: Int = 1, sensor: (() -> LookSensor.Clip?)? = nil) -> LookSignals.Signals? {
        guard let c = SetsMasks.rgb(image) else { return nil }
        let seen = tags(image)
        return signals(red: c.red, green: c.green, blue: c.blue, masks: masks, animals: seen.animals, faces: seen.faces, orientation: orientation, sensor: sensor)
    }

    /// The join, without Vision: the frame, each mask, each animal (its label on the mask it
    /// overlaps, a thing of its own when it overlaps none) and each face (with the person or
    /// animal it sits in). A thing too small to measure is left out.
    static func signals(red: LookMasks.Plane, green: LookMasks.Plane, blue: LookMasks.Plane, masks: [LookMasks.Found],
                        animals: [Animal], faces: [Face], orientation: Int = 1, sensor: (() -> LookSensor.Clip?)? = nil) -> LookSignals.Signals? {
        guard let field = LookSignals.field(red: red, green: green, blue: blue), var frame = LookSignals.frame(field) else { return nil }
        let w = field.width, h = field.height
        var things: [LookSignals.Thing] = []
        // The RAW is read only when the frame has white to split; each region then gets its own split.
        let clip = frame.high >= LookSignals.sensorFrom ? sensor?() : nil
        func blown(_ plane: LookMasks.Plane?) -> LookSignals.Blown? {
            clip.flatMap { LookSignals.blown(field, inside: plane, sensor: $0, orientation: orientation) }
        }
        frame.blown = blown(nil)
        for m in masks {
            let plane = LookMasks.raster(m.outline, width: w, height: h, samples: 2)
            guard var measure = LookSignals.measure(field, inside: plane) else { continue }
            measure.blown = blown(plane)
            things.append(LookSignals.Thing(id: m.id, kind: m.kind.rawValue, box: m.box, measure: measure,
                                            placement: m.kind == .background ? nil : LookSignals.placement(plane)))
        }
        // An animal names the object it overlaps most (and the subject, when that is the same
        // object); one no mask matches is measured in its box.
        var loose = 0
        for a in animals.sorted(by: { $0.score > $1.score }) {
            let hits = things.indices.filter { (things[$0].kind == "object" || things[$0].kind == "subject") && things[$0].label == nil
                && LookSignals.iou(things[$0].box, a.box) >= sameBox }
            if hits.isEmpty {
                let plane = LookSignals.plane(a.box, width: w, height: h)
                guard var measure = LookSignals.measure(field, inside: plane) else { continue }
                measure.blown = blown(plane)
                loose += 1
                things.append(LookSignals.Thing(id: "animal-\(loose)", kind: "animal", label: a.label, box: a.box, measure: measure,
                                                placement: LookSignals.placement(plane)))
            } else {
                for i in hits { things[i].label = a.label }
            }
        }
        // Faces, largest first: the box is measured, and the face belongs to the person or
        // animal whose box holds its centre (the smallest such, so a face in a crowd finds its own).
        let owners = things.filter { $0.kind == "person" || $0.kind == "animal" || ($0.kind == "object" && $0.label != nil) }
        for (i, f) in faces.sorted(by: { $0.box.w * $0.box.h > $1.box.w * $1.box.h }).enumerated() {
            let plane = LookSignals.plane(f.box, width: w, height: h)
            guard var measure = LookSignals.measure(field, inside: plane) else { continue }
            measure.blown = blown(plane)
            let cx = f.box.x + f.box.w / 2, cy = f.box.y + f.box.h / 2
            let owner = owners.filter { cx >= $0.box.x && cx <= $0.box.x + $0.box.w && cy >= $0.box.y && cy <= $0.box.y + $0.box.h }
                .min { $0.box.w * $0.box.h < $1.box.w * $1.box.h }
            things.append(LookSignals.Thing(id: "face-\(i + 1)", kind: "face", box: f.box, measure: measure, placement: nil,
                                            of: owner?.id, quality: f.quality, eyes: f.eyes))
        }
        let grid = LookSignals.grid(field)
        return LookSignals.Signals(size: [w, h], frame: frame, grid: grid.values, columns: grid.columns, rows: grid.rows,
                                   things: things, focusOn: LookSignals.focusOn(things),
                                   sensor: clip.map { [$0.red, $0.green, $0.blue] })
    }

    // MARK: Vision

    /// The animals Vision names and the faces it finds in a picture. Each finder on its own: one
    /// failing (or unsupported on this Mac) leaves the others, and none of them leaves two empty lists.
    static func tags(_ image: CGImage) -> (animals: [Animal], faces: [Face]) {
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        let animalsRequest = VNRecognizeAnimalsRequest()
        let quality = VNDetectFaceCaptureQualityRequest()
        let animals: [Animal] = (try? handler.perform([animalsRequest])) == nil ? [] : (animalsRequest.results ?? []).compactMap { o in
            guard let name = o.labels.first?.identifier.lowercased(), !name.isEmpty else { return nil }
            return Animal(label: name, box: box(o.boundingBox), score: Double(o.confidence))
        }
        guard (try? handler.perform([quality])) != nil, let seen = quality.results, !seen.isEmpty else { return (animals, []) }
        // Landmarks on the faces the quality request found, so each face keeps its quality.
        let marks = VNDetectFaceLandmarksRequest()
        marks.inputFaceObservations = seen
        let marked = (try? handler.perform([marks])) == nil ? [] : (marks.results ?? [])
        let size = CGSize(width: image.width, height: image.height)
        let faces = seen.map { f -> Face in
            let m = marked.first { $0.uuid == f.uuid } ?? marked.max { LookSignals.iou(box($0.boundingBox), box(f.boundingBox)) < LookSignals.iou(box($1.boundingBox), box(f.boundingBox)) }
            let open = [m?.landmarks?.leftEye, m?.landmarks?.rightEye].compactMap { eyeOpen($0, face: f.boundingBox, image: size) }.min()
            return Face(box: box(f.boundingBox), quality: f.faceCaptureQuality.map(Double.init), eyes: open)
        }
        return (animals, faces)
    }

    /// Vision's box (fractions from the bottom left) from the top left, held inside the photo.
    static func box(_ r: CGRect) -> LookMasks.Box {
        let x0 = max(0, min(1, Double(r.minX))), x1 = max(0, min(1, Double(r.maxX)))
        let y0 = max(0, min(1, 1 - Double(r.maxY))), y1 = max(0, min(1, 1 - Double(r.minY)))
        return LookMasks.Box(x: x0, y: y0, w: max(0, x1 - x0), h: max(0, y1 - y0))
    }

    /// An eye's outline, height over width in pixels: about 0.3 open, under 0.15 shut. Nil without
    /// enough points (a face too small or turned away).
    static func eyeOpen(_ region: VNFaceLandmarkRegion2D?, face: CGRect, image: CGSize) -> Double? {
        guard let pts = region?.normalizedPoints, pts.count >= 4 else { return nil }
        let xs = pts.map { Double($0.x) * Double(face.width * image.width) }, ys = pts.map { Double($0.y) * Double(face.height * image.height) }
        guard let x0 = xs.min(), let x1 = xs.max(), let y0 = ys.min(), let y1 = ys.max(), x1 > x0 else { return nil }
        return (y1 - y0) / (x1 - x0)
    }
}
