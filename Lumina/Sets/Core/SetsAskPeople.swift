#if DEBUG
import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Who is who (Debug builds, bridge op `askPeople`; owner 2026-12-03: "names + matching", kept in the app's own shoot
/// folder, one button deletes it). The photographer names the bride, the groom and anyone important, each from one
/// photo of their face: a file dropped or chosen on the page, a HEIC or JPEG that arrived by AirDrop, or a face in the
/// shoot itself. Each reference keeps its name, its role (bride, groom or other), its side (the bride's or the groom's
/// family), its face's Vision feature print and a small crop to show on the page, in `shoots/<id>/people.json` (the
/// app's container, never beside the photos), until the photographer removes it or deletes them all.
///
/// The shoot's own faces (SetsFaces' boxes, cropped from the embedded preview as SetsAskAges crops them) get a print
/// each, in memory only, one photo at a time at `.utility`; `PeopleMatch` finds each named person among them.
/// Everything happens on the Mac: no model, no network. Nothing is hidden on the page: a match only orders the canvas.
nonisolated final class SetsAskPeople: @unchecked Sendable {
    struct Person: Codable, Equatable {
        var id: String
        var name: String
        /// bride, groom or other
        var role: String
        /// bride, groom or nil: whose family (for "the bride's family")
        var side: String?
        var print: [Float]
        /// The face as the page shows it: a data URL of a JPEG crop of at most `thumbPixels`.
        var face: String
        /// file, airdrop or shoot
        var from: String

        var page: [String: Any] {
            var d: [String: Any] = ["id": id, "name": name, "role": role, "face": face, "from": from]
            d["side"] = side ?? NSNull()
            return d
        }
    }
    struct Kept: Codable { var v: Int; var people: [Person] }
    static let version = 1
    static let roles: Set<String> = ["bride", "groom", "other"]
    static let maxPeople = 24, maxName = 60, maxImageBytes = 40_000_000, thumbPixels = 192

    private let ingest: SetsIngest
    private let lock = NSLock()
    private(set) var people: [Person] = []
    /// Each face's print, by photo, in SetsFaces' order (nil: no print could be made for that face).
    private var prints: [SetsIngest.Preview: [[Float]?]] = [:]
    private var queue: [SetsIngest.Preview] = []
    private var live = 0

    init(ingest: SetsIngest) { self.ingest = ingest }

    var running: Bool { lock.withLock { live > 0 } }

    func seed(_ data: Data) {
        guard let k = try? JSONDecoder().decode(Kept.self, from: data), k.v == Self.version else { return }
        lock.withLock { people = Array(k.people.filter { Self.roles.contains($0.role) && $0.print.count > 0 }.prefix(Self.maxPeople)) }
    }

    /// Another shoot: its people come from its own file; the prints are made again.
    func clear() { lock.withLock { people = []; prints = [:]; queue = [] } }

    func kept() -> Data? { lock.withLock { people.isEmpty ? nil : try? JSONEncoder().encode(Kept(v: Self.version, people: people)) } }

    var list: [[String: Any]] { lock.withLock { people.map(\.page) } }

    // MARK: the people

    /// A reference from a picture: the largest face in it (or, with `box`, the face the page pointed at), its print and
    /// its crop. Nil with why when there is no face.
    static func reference(image: CGImage, box: [Double]?) -> (print: [Float], face: String)? {
        let boxes: [[Double]]
        if let box, box.count == 4 { boxes = [box] } else {
            guard let faces = SetsFaces.find(image), let first = faces.first else { return nil }
            boxes = [first.box]
        }
        guard let crop = cropImage(image, box: boxes[0]), let print = featurePrint(crop),
              let thumb = jpeg(crop, pixels: thumbPixels) else { return nil }
        return (print, "data:image/jpeg;base64," + thumb.base64EncodedString())
    }

    /// The picture in a file's bytes (JPEG, HEIC, PNG, a RAW's embedded preview), upright, at most 2048 px.
    static func image(_ data: Data) -> CGImage? {
        guard data.count <= maxImageBytes,
              let src = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                  kCGImageSourceThumbnailMaxPixelSize: 2048]
        return CGImageSourceCreateThumbnailAtIndex(src, 0, o as CFDictionary)
    }

    static func image(url: URL) -> CGImage? {
        guard let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize, size <= maxImageBytes,
              let src = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                  kCGImageSourceThumbnailMaxPixelSize: 2048]
        return CGImageSourceCreateThumbnailAtIndex(src, 0, o as CFDictionary)
    }

    /// A name as kept: trimmed, one line, at most `maxName` characters.
    static func clean(_ name: Any?) -> String {
        let s = (name as? String ?? "").components(separatedBy: .newlines).joined(separator: " ").trimmingCharacters(in: .whitespaces)
        return String(s.prefix(maxName))
    }

    /// Adds (or, for a bride or groom already named, replaces) a person. Answers the person kept.
    func add(name: String, role: String, side: String?, print: [Float], face: String, from: String) -> Person? {
        guard Self.roles.contains(role), !print.isEmpty else { return nil }
        let side = role == "other" ? (side == "bride" || side == "groom" ? side : nil) : role
        let p = Person(id: UUID().uuidString.prefix(8).lowercased(), name: name, role: role, side: side, print: print, face: face, from: from)
        return lock.withLock {
            if role != "other" { people.removeAll { $0.role == role } }
            guard people.count < Self.maxPeople else { return nil }
            people.append(p); return p
        }
    }

    /// Puts back a person removed (the page's ⌘Z): only one this app made (a print of the right length).
    func restore(_ p: Person) -> Bool {
        guard Self.roles.contains(p.role), p.print.count == 768, p.face.hasPrefix("data:image/jpeg;base64,") else { return false }
        return lock.withLock {
            guard people.count < Self.maxPeople, !people.contains(where: { $0.id == p.id }) else { return false }
            if p.role != "other" { people.removeAll { $0.role == p.role } }
            people.append(p); return true
        }
    }

    func remove(_ id: String) -> Person? {
        lock.withLock { guard let i = people.firstIndex(where: { $0.id == id }) else { return nil }; return people.remove(at: i) }
    }

    func rename(_ id: String, name: String?, side: String??) -> Person? {
        lock.withLock {
            guard let i = people.firstIndex(where: { $0.id == id }) else { return nil }
            if let name { people[i].name = name }
            if let side, people[i].role == "other" { people[i].side = side == "bride" || side == "groom" ? side : nil }
            return people[i]
        }
    }

    func removeAll() { lock.withLock { people = [] } }

    /// A person as the page sent it back for ⌘Z (a dictionary with every field).
    static func person(_ d: Any?) -> Person? {
        guard let d = d as? [String: Any], let data = try? JSONSerialization.data(withJSONObject: d) else { return nil }
        return try? JSONDecoder().decode(Person.self, from: data)
    }

    static func full(_ p: Person) -> [String: Any] {
        var d = p.page; d["print"] = p.print.map { Double($0) }; return d
    }

    // MARK: the shoot's faces

    /// Makes the print of every face of `items` not made yet, one photo at a time at `.utility`; `faces` gives a
    /// photo's boxes (SetsFaces). `done` runs once when the queue is empty.
    func fill(_ items: [SetsIngest.Preview], faces: @escaping @Sendable (SetsIngest.Preview) async -> [[Double]]?, done: @escaping @Sendable () -> Void) {
        let go: Bool = lock.withLock {
            var seen = Set<SetsIngest.Preview>()
            queue = items.filter { prints[$0] == nil && seen.insert($0).inserted }
            guard !queue.isEmpty, live == 0 else { return false }
            live = 1; return true
        }
        guard go else { return }
        Task.detached(priority: .utility) { [weak self] in
            guard let self else { return }
            defer { self.lock.withLock { self.live = 0 }; done() }
            while let p = self.lock.withLock({ self.queue.isEmpty ? nil : self.queue.removeFirst() }) {
                guard !self.ingest.isGone(p.rel), let boxes = await faces(p), let jpeg = try? self.ingest.preview(p) else {
                    self.lock.withLock { self.prints[p] = [] }; continue
                }
                let made = Self.prints(jpeg: jpeg, boxes: boxes)
                self.lock.withLock { self.prints[p] = made }
            }
        }
    }

    /// Who each face of `items` is: per photo, one entry per face in SetsFaces' order, `{who: id, tier: 1|2}` or null.
    /// With `debug`, each match's distance too. `measured` counts the photos whose faces have prints.
    func match(_ items: [SetsIngest.Preview], debug: Bool) -> (photos: [String: [Any]], measured: Int) {
        let (ppl, held): ([Person], [(SetsIngest.Preview, [[Float]?])]) = lock.withLock { (people, items.compactMap { p in prints[p].map { (p, $0) } }) }
        var flat: [(photo: Int, print: [Float])] = [], at: [(Int, Int)] = []
        for (k, (_, f)) in held.enumerated() { for (i, pr) in f.enumerated() { if let pr { flat.append((k, pr)); at.append((k, i)) } } }
        let hits = PeopleMatch.assign(refs: ppl.map { [$0.print] }, faces: flat)
        var rows: [[Any]] = held.map { Array(repeating: NSNull(), count: $0.1.count) }
        for (n, h) in hits.enumerated() {
            guard let h else { continue }
            var d: [String: Any] = ["who": ppl[h.person].id, "tier": h.tier.rawValue]
            if debug { d["d"] = (Double(h.distance) * 1000).rounded() / 1000 }
            rows[at[n].0][at[n].1] = d
        }
        var out: [String: [Any]] = [:]
        for (k, (p, _)) in held.enumerated() { out[p.rel] = rows[k] }
        return (out, held.count)
    }

    // MARK: Vision

    static func prints(jpeg: Data, boxes: [[Double]]) -> [[Float]?] {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return boxes.map { _ in nil } }
        let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                  kCGImageSourceThumbnailMaxPixelSize: SetsFaces.pixels]
        guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, o as CFDictionary) else { return boxes.map { _ in nil } }
        return boxes.map { b in cropImage(img, box: b).flatMap(featurePrint) }
    }

    /// The face's square (SetsAskAges.cropRect: 1.8 × the box) at `SetsAskAges.cropPixels`, as the measure was made.
    static func cropImage(_ img: CGImage, box: [Double]) -> CGImage? {
        guard let r = SetsAskAges.cropRect(box, w: img.width, h: img.height), let cut = img.cropping(to: r) else { return nil }
        let k = min(1, Double(SetsAskAges.cropPixels) / Double(max(cut.width, cut.height)))
        let W = max(1, Int(Double(cut.width) * k)), H = max(1, Int(Double(cut.height) * k))
        guard let cs = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        ctx.draw(cut, in: CGRect(x: 0, y: 0, width: W, height: H))
        return ctx.makeImage()
    }

    static func featurePrint(_ img: CGImage) -> [Float]? {
        let r = VNGenerateImageFeaturePrintRequest()
        r.revision = VNGenerateImageFeaturePrintRequestRevision2
        r.imageCropAndScaleOption = .scaleFill
        guard (try? VNImageRequestHandler(cgImage: img, options: [:]).perform([r])) != nil,
              let o = r.results?.first, o.elementType == .float else { return nil }
        let v: [Float] = o.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        return v.count == o.elementCount && !v.isEmpty ? v : nil
    }

    static func jpeg(_ img: CGImage, pixels: Int) -> Data? {
        let k = min(1, Double(pixels) / Double(max(img.width, img.height)))
        let W = max(1, Int(Double(img.width) * k)), H = max(1, Int(Double(img.height) * k))
        guard let cs = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
        guard let small = ctx.makeImage() else { return nil }
        let out = NSMutableData()
        guard let d = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(d, small, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(d) ? out as Data : nil
    }
}
#endif
