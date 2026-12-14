import CoreImage
import Foundation

/// A part of a photo replaced for good under the sliders: an object removed (`fix:<id>` in the look, Edit's Retouch).
/// The patch is in the develop's own linear light, so every slider, the canvas, the loupe and the export treat it as
/// part of the photo; taking the id out of the look takes the removal back. The file never goes near the photo: it is
/// kept in the app's own container (`removals/<id>.lpatch`), and a patch made for another photo is not drawn.
///
/// A file is `LUMFIX1\n`, the header's length (UInt32, little endian), the header as JSON, then the pixels: RGBA half
/// floats, top row first, the colour not multiplied by the alpha, compressed with LZFSE.
nonisolated struct LookPatch: @unchecked Sendable {
    struct Header: Codable, Equatable, Sendable {
        var id: String
        /// The photo it was made for: its file name and size in bytes.
        var file: String
        var bytes: Int
        /// Where it goes: fractions of the whole upright photo from its top left, before crop and turn.
        var x: Double, y: Double, w: Double, h: Double
        /// Its own pixels.
        var width: Int, height: Int
        /// The pixels are the linear develop, the camera profile still to come (`LookPipeline.Developed.linear`).
        var linear: Bool
        /// The working space they are in (`LookRules.workingSpace`).
        var space: String
        /// What was typed for it, and how it was made ("words", "paint"): for the list in Edit, not for drawing.
        var name: String = ""
        var how: String = ""

        var isValid: Bool {
            Look.isFix(id) && width > 0 && height > 0 && width <= 16384 && height <= 16384
                && [x, y, w, h].allSatisfy { $0.isFinite } && w > 0 && h > 0 && x > -0.01 && y > -0.01 && x + w < 1.01 && y + h < 1.01
        }
    }

    let header: Header
    /// The colour, opaque, and how much of it to use (0 … 1 in all three channels), both `width` × `height` at the origin.
    let colour: CIImage
    let cover: CIImage

    static let magic = Data("LUMFIX1\n".utf8)
    static let ext = "lpatch"

    /// `pixels`: RGBA half floats, top row first, straight alpha.
    init(header: Header, pixels: Data) throws {
        let n = header.width * header.height
        guard header.isValid, pixels.count == n * 8 else { throw LookPipeline.Failure("not a removal: \(header.id)") }
        guard let space = LookPipeline.colorSpace(named: header.space) else { throw LookPipeline.Failure("a removal in an unknown colour space") }
        var rgb = [UInt16](repeating: 0, count: n * 4), a = [UInt16](repeating: 0, count: n * 4)
        let one = UInt16(0x3C00)          // 1 as a half float
        pixels.withUnsafeBytes { raw in
            let src = raw.bindMemory(to: UInt16.self)
            for i in 0..<n {
                let j = 4 * i, v = UInt16(littleEndian: src[j + 3])
                rgb[j] = UInt16(littleEndian: src[j]); rgb[j + 1] = UInt16(littleEndian: src[j + 1]); rgb[j + 2] = UInt16(littleEndian: src[j + 2]); rgb[j + 3] = one
                a[j] = v; a[j + 1] = v; a[j + 2] = v; a[j + 3] = one
            }
        }
        let size = CGSize(width: header.width, height: header.height)
        self.header = header
        colour = CIImage(bitmapData: rgb.withUnsafeBufferPointer { Data(buffer: $0) }, bytesPerRow: header.width * 8, size: size, format: .RGBAh, colorSpace: space)
        cover = CIImage(bitmapData: a.withUnsafeBufferPointer { Data(buffer: $0) }, bytesPerRow: header.width * 8, size: size, format: .RGBAh, colorSpace: nil)
    }

    // MARK: Files

    static func encode(_ header: Header, pixels: Data) throws -> Data {
        guard header.isValid, pixels.count == header.width * header.height * 8 else { throw LookPipeline.Failure("not a removal: \(header.id)") }
        let h = try JSONEncoder().encode(header)
        var out = magic
        withUnsafeBytes(of: UInt32(h.count).littleEndian) { out.append(contentsOf: $0) }
        out.append(h)
        out.append(try (pixels as NSData).compressed(using: .lzfse) as Data)
        return out
    }

    static func decode(_ data: Data) throws -> LookPatch {
        let data = Data(data)             // indices from 0
        guard data.count > 12, data.prefix(8) == magic else { throw LookPipeline.Failure("not a removal file") }
        let n = data[8..<12].enumerated().reduce(0) { $0 + Int($1.element) << (8 * $1.offset) }
        guard n > 0, n < 65_536, data.count > 12 + n else { throw LookPipeline.Failure("a removal file cut short") }
        let header = try JSONDecoder().decode(Header.self, from: data[12..<(12 + n)])
        guard header.isValid else { throw LookPipeline.Failure("a removal file that makes no sense") }
        return try LookPatch(header: header, pixels: (data[(12 + n)...] as NSData).decompressed(using: .lzfse) as Data)
    }

    /// The file's size now: read from the disk each time (a URL remembers what it was told before).
    static func size(of url: URL) -> Int? {
        ((try? FileManager.default.attributesOfItem(atPath: url.resolvingSymlinksInPath().path))?[.size] as? NSNumber)?.intValue
    }

    // MARK: Drawing

    /// `dev` (the whole upright photo, at any size) with the look's removals in it, in order. One that is not on this Mac,
    /// or was made for another photo, is left out: the render is the photo without it, never a failure.
    static func apply(_ ids: [String], to dev: LookPipeline.Developed, url: URL, rules: LookRules, store: Store = .shared) -> LookPipeline.Developed {
        guard !ids.isEmpty else { return dev }
        let name = url.lastPathComponent, bytes = size(of: url)
        var img = dev.image
        for id in ids {
            guard let p = store.patch(id), p.header.file == name, bytes == nil || p.header.bytes == bytes else { continue }
            img = p.drawn(over: img, linear: dev.linear, rules: rules) ?? img
        }
        var out = LookPipeline.Developed(image: img, asShot: dev.asShot, anchor: dev.anchor, style: dev.style, linear: dev.linear, frame: dev.frame)
        out.masks = dev.masks
        return out
    }

    /// The patch over `img`, the whole upright photo. `linear` false: `img` is a finished picture (the embedded JPEG
    /// standing in), so a linear patch gets the camera profile first.
    func drawn(over img: CIImage, linear: Bool, rules: LookRules) -> CIImage? {
        let e = img.extent
        guard !e.isInfinite, e.width > 0, e.height > 0, !(linear && !header.linear) else { return nil }
        let box = CGRect(x: header.x, y: header.y, width: header.w, height: header.h).applying(LookPipeline.frameTransform(e))
        guard box.width >= 1, box.height >= 1 else { return nil }
        let tone = header.linear && !linear ? ((try? LookPipeline.matched(colour, rules: rules)) ?? colour) : colour
        let t = LookPipeline.mapping(from: colour.extent, to: box)
        let smaller = t.a < 0.75 || t.d < 0.75
        let into = box.integral.intersection(e)
        let place = { (i: CIImage) in i.clampedToExtent().transformed(by: t, highQualityDownsample: smaller).cropped(to: into) }
        let under = img.cropped(to: into)
        return place(tone).applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: under, kCIInputMaskImageKey: place(cover)])
            .cropped(to: into).composited(over: img).cropped(to: e)
    }

    // MARK: The store

    /// The removals kept on this Mac. `directory` is set once, by the app (its container's `removals`); without one, as in
    /// the command-line tools, there are none.
    final class Store: @unchecked Sendable {
        static let shared = Store()
        private let lock = NSLock()
        private var _directory: URL?
        private var cache = LookByteCache<String, LookPatch>(cap: 256 << 20)

        var directory: URL? {
            get { lock.withLock { _directory } }
            set { lock.withLock { _directory = newValue; _ = cache.removeAll() } }
        }

        func url(_ id: String) -> URL? { Look.isFix(id) ? directory?.appendingPathComponent(id).appendingPathExtension(LookPatch.ext) : nil }

        func patch(_ id: String) -> LookPatch? {
            if let p = lock.withLock({ cache.get(id) }) { return p }
            guard let u = url(id), let d = try? Data(contentsOf: u, options: .mappedIfSafe), let p = try? LookPatch.decode(d), p.header.id == id else { return nil }
            lock.withLock { _ = cache.set(id, p, bytes: p.header.width * p.header.height * 16) }
            return p
        }

        /// Written whole or not at all; an id is used once.
        func save(_ header: Header, pixels: Data) throws {
            guard let u = url(header.id), let dir = directory else { throw LookPipeline.Failure("nowhere to keep the removal") }
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try LookPatch.encode(header, pixels: pixels).write(to: u, options: .atomic)
        }
    }
}
