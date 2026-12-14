#if DEBUG
import CoreImage
import Foundation
import ImageIO

// Better removal, to try on real photos (Debug builds only; Release has no such code and no networking code): Edit's
// Retouch outlines an object under a click (Vision, as Skim does), the area around it goes to Tools/removal/removal_server.py
// on the Mac's loopback (127.0.0.1:1237, FLUX.2 klein from a folder on this Mac), and what comes back is kept as a patch
// under the sliders (`LookPatch`, the look's `fix:<id>`). Nothing leaves the Mac and the photo is only read. Measured
// 2026-12-14: about 50 s a try, 100 s when the first try left some of the object and it is asked again painted out.
nonisolated final class SetsRemoval: @unchecked Sendable {
    static let base = URL(string: "http://127.0.0.1:1237")!
    /// The area sent: the object's box and this much of its longer side around it, at least `least` pixels a side.
    static let around = 0.45, least = 1024.0
    static let pickPixels = 2048

    /// An answer for the page, carried off the task that made it.
    struct Answer: @unchecked Sendable { let value: [String: Any] }

    private let lock = NSLock()
    private var running: Set<String> = []
    private var picture: (key: String, frame: String)?

    static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 900
        c.timeoutIntervalForResource = 900
        c.waitsForConnectivity = false
        c.urlCache = nil
        c.httpCookieStorage = nil
        c.connectionProxyDictionary = [:]
        return URLSession(configuration: c)
    }()

    /// The helper's `/health`, or nil when it isn't running.
    func health() async -> [String: Any]? {
        var req = URLRequest(url: Self.base.appendingPathComponent("health"))
        req.timeoutInterval = 1
        guard let (d, r) = try? await Self.session.data(for: req), (r as? HTTPURLResponse)?.statusCode == 200, d.count < 65_536 else { return nil }
        return (try? JSONSerialization.jsonObject(with: d)) as? [String: Any]
    }

    /// The outline of what is under the clicks on `jpeg` (the photo's upright preview), as one shape.
    func pick(key: String, jpeg: Data, points: [SkimFollow.PromptPoint]) async -> LookMasks.Found? {
        var frame = lock.withLock { picture?.key == key ? picture?.frame : nil }
        if frame == nil, let f = Self.small(jpeg: jpeg)?.base64EncodedString() { frame = f; lock.withLock { picture = (key, f) } }
        guard let frame else { return nil }
        return await SkimPrompt.outline(key: "removal:" + key, frame: frame, points: points)
    }

    static func small(jpeg: Data) -> Data? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let img = CGImageSourceCreateThumbnailAtIndex(src, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                                                    kCGImageSourceThumbnailMaxPixelSize: pickPixels] as CFDictionary) else { return nil }
        let out = NSMutableData()
        guard let d = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(d, img, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
        return CGImageDestinationFinalize(d) ? out as Data : nil
    }

    /// The area around an outline in a `width` × `height` photo, whole pixels from the top left.
    static func area(_ outline: [[LookMasks.Point]], width: Int, height: Int) -> (x: Int, y: Int, w: Int, h: Int)? {
        let p = outline.joined()
        guard width > 64, height > 64, let x0 = p.map(\.x).min(), let x1 = p.map(\.x).max(), let y0 = p.map(\.y).min(), let y1 = p.map(\.y).max(),
              [x0, x1, y0, y1].allSatisfy(\.isFinite), x1 > x0, y1 > y0 else { return nil }
        let W = Double(width), H = Double(height)
        let pad = max((x1 - x0) * W, (y1 - y0) * H) * around
        func side(_ a: Double, _ b: Double, _ n: Double) -> (Int, Int) {
            let mid = (a + b) / 2 * n, len = min(n, max(least, (b - a) * n + 2 * pad))
            let from = max(0, min(n - len, mid - len / 2)).rounded(.down)
            return (Int(from), Int(min(n - from, len.rounded(.up))))
        }
        let (x, w) = side(x0, x1, W), (y, h) = side(y0, y1, H)
        return (x, y, w, h)
    }

    /// Takes the outlined object out of `url`, with the look's earlier removals already in. Answers the patch's id and
    /// what was done, or `error` in words for the page.
    func remove(url: URL, look text: String, outline: [[LookMasks.Point]], name: String, decoder: Int?, job: String) async -> [String: Any] {
        guard Look.isFix(job), lock.withLock({ running.insert(job).inserted }) else { return ["error": "already running"] }
        defer { lock.withLock { _ = running.remove(job) } }
        do {
            let look = try Look.parse(text)
            guard look.fixes.count < Look.maxFixes else { return ["error": "this photo has as many removals as it can hold"] }
            guard let file = LookPatch.size(of: url) else { return ["error": "the photo can't be read"] }
            let pipe = try SetsLookExport.pipeline(), space = pipe.rules.workingSpace
            let dev = LookPatch.apply(look.fixes, to: try LookPipeline.developAny(url: url, longEdge: nil, rules: pipe.rules, decoderVersion: decoder, nr: look.nr, dust: look.dust), url: url, rules: pipe.rules)
            let W = Int(dev.extent.width.rounded(.down)), H = Int(dev.extent.height.rounded(.down))
            guard let a = Self.area(outline, width: W, height: H) else { return ["error": "nothing is outlined"] }
            var px = Data(count: a.w * a.h * 8)
            px.withUnsafeMutableBytes { b in
                pipe.context.render(dev.image, toBitmap: b.baseAddress!, rowBytes: a.w * 8, bounds: CGRect(x: Double(a.x) + dev.extent.minX, y: dev.extent.maxY - Double(a.y + a.h), width: Double(a.w), height: Double(a.h)),
                                    format: .RGBAh, colorSpace: pipe.workingSpace)
            }
            // The object's cover over the area, in the alpha.
            let local = outline.map { $0.map { LookMasks.Point(x: ($0.x * Double(W) - Double(a.x)) / Double(a.w), y: ($0.y * Double(H) - Double(a.y)) / Double(a.h)) } }
            let cover = LookMasks.raster(local, width: a.w, height: a.h)
            px.withUnsafeMutableBytes { b in
                let half = b.bindMemory(to: Float16.self)
                for i in cover.values.indices { half[4 * i + 3] = Float16(cover.values[i]) }
            }
            let (code, head, body) = try await Self.post("remove", ["job": job, "w": a.w, "h": a.h, "name": name], px)
            guard code == 200 else { return code == 409 ? ["stopped": true] : ["error": head["error"] as? String ?? "the helper failed"] }
            guard let box = head["box"] as? [Int], box.count == 4, box[2] > 0, box[3] > 0, box[0] >= 0, box[1] >= 0, box[0] + box[2] <= a.w, box[1] + box[3] <= a.h,
                  body.count == box[2] * box[3] * 8 else { return ["error": "the helper's answer makes no sense"] }
            let id = job, how = head["how"] as? String ?? ""
            let header = LookPatch.Header(id: id, file: url.lastPathComponent, bytes: file, x: Double(a.x + box[0]) / Double(W), y: Double(a.y + box[1]) / Double(H),
                                          w: Double(box[2]) / Double(W), h: Double(box[3]) / Double(H), width: box[2], height: box[3], linear: dev.linear, space: space, name: name, how: how)
            try LookPatch.Store.shared.save(header, pixels: body)
            var out: [String: Any] = ["id": id, "how": how]
            for k in ["left", "first", "tries", "ms"] { if let v = head[k] as? NSNumber { out[k] = v } }
            return out
        } catch let e as URLError {
            return ["error": e.code == .cannotConnectToHost ? "the removal helper isn't running" : "the removal helper stopped answering"]
        } catch {
            LuminaLog.app.error("removal: \(String(describing: error), privacy: .private)")
            return ["error": "the photo can't be developed"]
        }
    }

    func stop(job: String) async { _ = try? await Self.post("stop", ["job": job], Data()) }

    /// The header both ways is base64 JSON in `X-Lumina`; the body is pixels.
    private static func post(_ path: String, _ head: [String: Any], _ body: Data) async throws -> (Int, [String: Any], Data) {
        var req = URLRequest(url: base.appendingPathComponent(path))
        req.httpMethod = "POST"
        req.setValue(try JSONSerialization.data(withJSONObject: head).base64EncodedString(), forHTTPHeaderField: "X-Lumina")
        let (d, r) = try await session.upload(for: req, from: body)
        guard let h = r as? HTTPURLResponse else { return (0, [:], d) }
        let back = h.value(forHTTPHeaderField: "X-Lumina").flatMap { Data(base64Encoded: $0) }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        return (h.statusCode, back, d)
    }

    /// The page's outline: loops of [x, y], fractions of the upright photo. Nil for anything else.
    static func outline(_ any: Any?) -> [[LookMasks.Point]]? {
        guard let loops = any as? [[[NSNumber]]], !loops.isEmpty, loops.count <= 256, loops.reduce(0, { $0 + $1.count }) <= 20_000 else { return nil }
        let out = loops.map { $0.compactMap { p -> LookMasks.Point? in
            guard p.count == 2, p[0].doubleValue.isFinite, p[1].doubleValue.isFinite else { return nil }
            return LookMasks.Point(x: min(1, max(0, p[0].doubleValue)), y: min(1, max(0, p[1].doubleValue)))
        } }.filter { $0.count >= 3 }
        return out.isEmpty ? nil : out
    }
}
#endif
