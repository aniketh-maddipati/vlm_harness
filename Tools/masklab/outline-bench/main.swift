import AVFoundation
import CoreGraphics
import CoreVideo
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision
import VideoToolbox

// masklab-outline-bench: where the time goes between a click on Skim's Viewer and its outline, and in Follow, with the
// app's own code (SkimPrompt, SetsMasks, LookMasks, SkimFollow, SkimFollower compiled in). Numbers only; nothing written
// but the JSON.
//
//   masklab-outline-bench click CLIP… [--frames 5] [--points 3] --out FILE.json
//       Per frame (spread over each clip): the frame decoded at the page's 1024 px, its JPEG made and read back (the
//       bridge's hop), Vision's shapes (SetsMasks.masks, what hover can show at no extra cost), and per click point:
//       the prompted segmenter's request on a new frame (cold), on a frame it has seen with a new seed (is the frame's
//       encoding kept across requests?), an added point (the refine click), each split into Vision's perform, the edge
//       refinement (guided filter at the frame's size) and the outline; the same request at quality .fast and on a
//       512 px frame, with their IoU against .balanced at 1024 (what a cheaper first outline would cost in quality);
//       and the app's own call end to end (SkimPrompt.outline with the JPEG, as the page sends it).
//
//   masklab-outline-bench follow CLIP [--seconds 10] --out FILE.json
//       One clip's Follow split: decode alone at SkimFollow's proxy, Vision's tracker per frame, Vision's shapes in the
//       window and in the whole frame, and the prompted segmenter per frame (sampled), in ms a frame.
//
//   swiftc -O -swift-version 5 -o masklab-outline-bench Lumina/Sets/Look/LookMasks.swift Lumina/Sets/Core/SetsMasks.swift \
//     Lumina/Sets/Video/SkimFollow.swift Lumina/Sets/Core/SkimFollower.swift Lumina/Sets/Core/SkimPrompt.swift \
//     Tools/masklab/skim/Stub.swift Tools/masklab/outline-bench/main.swift

struct Usage: Error, CustomStringConvertible { var description: String }
final class Box<T>: @unchecked Sendable { var v: T?; init() {} }

func ms(_ t0: ContinuousClock.Instant) -> Double {
    let d = ContinuousClock.now - t0
    return Double(d.components.seconds) * 1000 + Double(d.components.attoseconds) / 1e15
}

func wait<T>(_ f: @escaping @Sendable () async throws -> T) throws -> T {
    let s = DispatchSemaphore(value: 0), out = Box<Result<T, Error>>()
    Task.detached(priority: .userInitiated) { do { out.v = .success(try await f()) } catch { out.v = .failure(error) }; s.signal() }
    s.wait()
    return try out.v!.get()
}

func pct(_ v: [Double], _ p: Double) -> Double {
    guard !v.isEmpty else { return .nan }
    let s = v.sorted(); return s[min(s.count - 1, Int((Double(s.count - 1) * p).rounded()))]
}

func summary(_ v: [Double], fine: Bool = false) -> [String: Any] {
    // times to 0.1 ms; an IoU (`fine`) to 0.001, with its worst 5 % (p05) and its least
    let q = fine ? 1000.0 : 10.0, r = { ($0 * q).rounded() / q }
    var s: [String: Any] = ["n": v.count, "p50": r(pct(v, 0.5)), "p95": r(pct(v, 0.95)), "mean": v.isEmpty ? 0 : r(v.reduce(0, +) / Double(v.count))]
    if fine { s["p05"] = r(pct(v, 0.05)); s["min"] = r(v.min() ?? .nan) }
    return s
}

func load(_ path: String) throws -> (AVURLAsset, AVAssetTrack, CGSize, Double, Double) {
    let asset = AVURLAsset(url: URL(fileURLWithPath: path))
    let r = try wait { () -> (AVAssetTrack, CGSize, Double, Double) in
        guard let t = try await asset.loadTracks(withMediaType: .video).first else { throw Usage(description: "\(path): no picture") }
        return (t, try await t.load(.naturalSize), try await asset.load(.duration).seconds, Double(try await t.load(.nominalFrameRate)))
    }
    return (asset, r.0, r.1, r.2, r.3)
}

func fit(_ natural: CGSize, _ edge: Int) -> (width: Int, height: Int) {
    let s = min(1, Double(edge) / Double(max(natural.width, natural.height)))
    return (max(2, Int((Double(natural.width) * s).rounded())) & ~1, max(2, Int((Double(natural.height) * s).rounded())) & ~1)
}

/// Frames from `from` to `to` seconds decoded at `size`, each handed to `each` (false stops).
func read(_ asset: AVAsset, _ track: AVAssetTrack, size: (width: Int, height: Int), from: Double, to: Double, each: (Double, CGImage) throws -> Bool) throws {
    let r = try AVAssetReader(asset: asset)
    let o = AVAssetReaderTrackOutput(track: track, outputSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: size.width, kCVPixelBufferHeightKey as String: size.height,
        kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
    ])
    o.alwaysCopiesSampleData = false
    r.add(o)
    r.timeRange = CMTimeRange(start: CMTime(seconds: from, preferredTimescale: 600_000), end: CMTime(seconds: to, preferredTimescale: 600_000))
    guard r.startReading() else { throw Usage(description: "can't read") }
    defer { r.cancelReading() }
    while let s = o.copyNextSampleBuffer() {
        let t = CMSampleBufferGetPresentationTimeStamp(s).seconds
        guard t >= from - 1e-4, let b = CMSampleBufferGetImageBuffer(s) else { continue }
        var img: CGImage?
        VTCreateCGImageFromCVPixelBuffer(b, options: nil, imageOut: &img)
        if let img, try !each(t, img) { return }
    }
}

func copied(_ image: CGImage, width: Int? = nil, height: Int? = nil) -> CGImage {
    let w = width ?? image.width, h = height ?? image.height
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                        bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    ctx.interpolationQuality = .high
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    return ctx.makeImage()!
}

func jpeg(_ image: CGImage) -> Data {
    let d = NSMutableData()
    let dst = CGImageDestinationCreateWithData(d, UTType.jpeg.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(dst, image, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
    CGImageDestinationFinalize(dst)
    return d as Data
}

func planeIoU(_ a: LookMasks.Plane, _ b: LookMasks.Plane) -> Double {
    let b2 = (a.width == b.width && a.height == b.height) ? b : LookMasks.resized(b, width: a.width, height: a.height)
    var i = 0, u = 0
    for k in 0..<a.values.count { let x = a.values[k] >= 0.5, y = b2.values[k] >= 0.5; if x && y { i += 1 }; if x || y { u += 1 } }
    return u > 0 ? Double(i) / Double(u) : 1
}

@available(macOS 27.0, *)
struct Seg {
    var perform = 0.0, refine = 0.0, outline = 0.0
    var mask: LookMasks.Plane?
    var request: GenerateIterativeSegmentationRequest?
}

/// One prompted request on `image` as SkimPrompt.Session.found runs it, timed in its three parts.
@available(macOS 27.0, *)
func segment(_ image: CGImage, seed: LookMasks.Point, quality: GenerateIterativeSegmentationRequest.QualityLevel = .balanced,
             reuse: GenerateIterativeSegmentationRequest? = nil, add: LookMasks.Point? = nil, refine: Bool = true) throws -> Seg {
    let img = image
    return try wait { () -> Seg in
        var s = Seg()
        let r = reuse ?? GenerateIterativeSegmentationRequest(seedPoint: NormalizedPoint(x: seed.x, y: 1 - seed.y))
        r.qualityLevel = quality
        if let add { try r.addIncludedPoint(NormalizedPoint(x: add.x, y: 1 - add.y)) }
        var t = ContinuousClock.now
        guard let obs = try await r.perform(on: img), var mask = SetsMasks.luminance(try obs.cgImage) else { return s }
        s.perform = ms(t); s.request = r
        t = ContinuousClock.now
        let w = img.width, h = img.height
        if mask.width != w || mask.height != h { mask = LookMasks.resized(mask, width: w, height: h) }
        if refine, let guide = SetsMasks.luminance(img) { mask = LookMasks.guided(mask, guide: guide, radius: max(2, max(w, h) / 128)) }
        s.refine = ms(t)
        t = ContinuousClock.now
        _ = LookMasks.outline(mask)
        s.outline = ms(t)
        s.mask = mask
        return s
    }
}

func flag(_ a: [String], _ k: String) -> String? { a.firstIndex(of: k).flatMap { $0 + 1 < a.count ? a[$0 + 1] : nil } }

func click(_ a: [String]) throws {
    guard #available(macOS 27.0, *) else { throw Usage(description: "the prompted segmenter needs macOS 27") }
    let frames = Int(flag(a, "--frames") ?? "5") ?? 5, npts = Int(flag(a, "--points") ?? "3") ?? 3
    guard let out = flag(a, "--out") else { throw Usage(description: "--out FILE.json") }
    let clips = a.dropFirst().filter { !$0.hasPrefix("--") && $0 != flag(a, "--frames") && $0 != flag(a, "--points") && $0 != out }
    var col: [String: [Double]] = [:]
    func put(_ k: String, _ v: Double) { col[k, default: []].append(v) }
    var rows: [[String: Any]] = []
    for path in clips {
        let (asset, track, natural, dur, _) = try load(path)
        let size = fit(natural, 1024)
        for i in 0..<frames {
            let t = dur * (0.1 + 0.8 * Double(i) / Double(max(1, frames - 1)))
            var t0 = ContinuousClock.now
            var frame: CGImage?
            try read(asset, track, size: size, from: t, to: min(dur, t + 1)) { _, img in frame = copied(img); return false }
            guard let frame else { continue }
            put("decode1024", ms(t0))
            t0 = ContinuousClock.now; let j = jpeg(frame); put("jpegEncode", ms(t0))
            let b64 = j.base64EncodedString()
            t0 = ContinuousClock.now; let back = SetsMasks.image(frame: b64); put("jpegDecode", ms(t0))
            guard let img = back else { continue }
            t0 = ContinuousClock.now; let shapes = SetsMasks.masks(img) ?? []; put("visionShapes", ms(t0))
            var pts = shapes.filter { SkimFollow.boxed($0.kind) }.prefix(npts).map { LookMasks.Point(x: $0.box.x + $0.box.w / 2, y: $0.box.y + $0.box.h / 2) }
            if pts.isEmpty { pts = [LookMasks.Point(x: 0.5, y: 0.6)] }
            for (k, p) in pts.enumerated() {
                let s = try segment(img, seed: p)
                guard let ref = s.mask else { continue }
                put(k == 0 ? "promptCold.perform" : "promptNewSeed.perform", s.perform)
                put(k == 0 ? "promptCold.total" : "promptNewSeed.total", s.perform + s.refine + s.outline)
                put("refine", s.refine); put("outline", s.outline)
                let raw = try segment(img, seed: p, refine: false)
                put("noRefine.total", raw.perform + raw.outline)
                if let m = raw.mask { put("noRefine.iou", planeIoU(ref, m)) }
                let fast = try segment(img, seed: p, quality: .fast)
                put("fast.perform", fast.perform); put("fast.total", fast.perform + fast.refine + fast.outline)
                if let m = fast.mask { put("fast.iou", planeIoU(ref, m)) }
                let small = copied(img, width: max(2, img.width / 2), height: max(2, img.height / 2))
                let half = try segment(small, seed: p)
                put("half.perform", half.perform); put("half.total", half.perform + half.refine + half.outline)
                if let m = half.mask { put("half.iou", planeIoU(ref, m)) }
                if let r = s.request {
                    let q = LookMasks.Point(x: min(1, p.x + 0.02), y: min(1, p.y + 0.02))
                    let more = try segment(img, seed: p, reuse: r, add: q)
                    put("addPoint.perform", more.perform); put("addPoint.total", more.perform + more.refine + more.outline)
                }
                rows.append(["clip": URL(fileURLWithPath: path).lastPathComponent, "t": t, "point": [p.x, p.y], "cold": k == 0,
                             "perform": s.perform, "refine": s.refine, "outline": s.outline])
            }
            // The app's call, as the page makes it: a new frame key, the JPEG, one click.
            let key = "bench-\(i)-\(UUID().uuidString.prefix(6))", p = pts[0]
            t0 = ContinuousClock.now
            let f = try wait { await SkimPrompt.outline(key: key, frame: b64, points: [SkimFollow.PromptPoint(x: p.x, y: p.y, include: true)]) }
            put("app.firstClick", ms(t0)); if f == nil { put("app.nil", 1) }
            t0 = ContinuousClock.now
            _ = try wait { await SkimPrompt.outline(key: key, frame: b64, points: [SkimFollow.PromptPoint(x: p.x, y: p.y, include: true),
                                                                                   SkimFollow.PromptPoint(x: min(1, p.x + 0.02), y: min(1, p.y + 0.02), include: true)]) }
            put("app.secondClick", ms(t0))
            // The click as the page now asks it: quick (no edge snap), then the same clicks again to snap that one.
            let key2 = "bench-q-\(i)-\(UUID().uuidString.prefix(6))", one = [SkimFollow.PromptPoint(x: p.x, y: p.y, include: true)]
            t0 = ContinuousClock.now
            _ = try wait { await SkimPrompt.outline(key: key2, frame: b64, points: one, quick: true) }
            put("app.quickClick", ms(t0))
            t0 = ContinuousClock.now
            _ = try wait { await SkimPrompt.outline(key: key2, frame: b64, points: one) }
            put("app.snapAfterQuick", ms(t0))
            let two = one + [SkimFollow.PromptPoint(x: min(1, p.x + 0.02), y: min(1, p.y + 0.02), include: true)]
            t0 = ContinuousClock.now
            _ = try wait { await SkimPrompt.outline(key: key2, frame: b64, points: two, quick: true) }
            put("app.secondQuick", ms(t0))
            t0 = ContinuousClock.now
            _ = try wait { await SkimPrompt.outline(key: key2, frame: b64, points: two) }
            put("app.secondSnap", ms(t0))
            FileHandle.standardError.write(Data("\(URL(fileURLWithPath: path).lastPathComponent) t=\(String(format: "%.1f", t)) done\n".utf8))
        }
    }
    var sum: [String: Any] = [:]
    for (k, v) in col { sum[k] = summary(v, fine: k.hasSuffix("iou")) }
    try JSONSerialization.data(withJSONObject: ["summary": sum, "rows": rows, "clips": clips], options: [.prettyPrinted, .sortedKeys])
        .write(to: URL(fileURLWithPath: out))
    for k in col.keys.sorted() {
        let f = k.hasSuffix("iou"), s = summary(col[k]!, fine: f)
        print(String(format: f ? "%-24@ p50 %7.3f  p95 %7.3f  n %d  p05 %.3f  min %.3f" : "%-24@ p50 %7.1f  p95 %7.1f  n %d", k as NSString, s["p50"] as! Double, s["p95"] as! Double, s["n"] as! Int,
                     (s["p05"] as? Double) ?? 0, (s["min"] as? Double) ?? 0))
    }
}

func follow(_ a: [String]) throws {
    guard let path = a.dropFirst().first(where: { !$0.hasPrefix("--") }), let out = flag(a, "--out") else { throw Usage(description: "follow CLIP --out FILE.json") }
    let secs = Double(flag(a, "--seconds") ?? "10") ?? 10
    let (asset, track, natural, dur, fps) = try load(path)
    guard let size = SkimFollow.proxySize(width: Int(natural.width), height: Int(natural.height)) else { throw Usage(description: "no size") }
    let to = min(dur, secs)
    var col: [String: [Double]] = [:]
    func put(_ k: String, _ v: Double) { col[k, default: []].append(v) }
    // decode alone
    var n = 0, t0 = ContinuousClock.now
    var frames: [CGImage] = []
    try read(asset, track, size: size, from: 0, to: to) { _, img in n += 1; if frames.count < 240 { frames.append(copied(img)) }; return true }
    let decodeMs = ms(t0); put("decode.perFrame", decodeMs / Double(max(1, n)))
    // the shape: Vision's biggest boxed shape on the first frame
    let first = frames[0]
    let shapes = (SetsMasks.masks(first) ?? []).filter { SkimFollow.boxed($0.kind) }
    let pick = shapes.max { $0.area < $1.area }
    let box = pick?.box ?? LookMasks.Box(x: 0.4, y: 0.4, w: 0.2, h: 0.2)
    let trail = SkimFollower.Trail(kind: pick?.kind ?? .object, box: box)
    for (i, img) in frames.enumerated() {
        t0 = ContinuousClock.now; _ = trail.step(img, found: [], first: i == 0); if i > 0 { put("tracker.perFrame", ms(t0)) }
        guard i % 4 == 0 else { continue }
        let b = trail.box ?? box
        if let w = SkimFollow.window(around: b) { t0 = ContinuousClock.now; _ = SetsMasks.near(img, window: w); put("shapesWindow.perFrame", ms(t0)) }
        if i % 16 == 0 { t0 = ContinuousClock.now; _ = SetsMasks.masks(img); put("shapesWhole.perFrame", ms(t0)) }
        if i % 8 == 0 { t0 = ContinuousClock.now; _ = SkimPrompt.outlineSync(img, box: SkimFollow.grown(b, by: SkimFollow.promptGrow)); put("prompted.perFrame", ms(t0)) }
    }
    var sum: [String: Any] = ["frames": n, "fps": fps, "seconds": to, "source": [natural.width, natural.height], "proxy": [size.width, size.height],
                              "decode.fpsAlone": Double(n) / max(1e-6, decodeMs / 1000)]
    for (k, v) in col { sum[k] = summary(v) }
    try JSONSerialization.data(withJSONObject: sum, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: out))
    print(String(format: "%@ %dx%d @ %.2f: %d frames decoded at %dx%d in %.0f ms (%.0f fps alone)", URL(fileURLWithPath: path).lastPathComponent,
                 Int(natural.width), Int(natural.height), fps, n, size.width, size.height, decodeMs, Double(n) / max(1e-6, decodeMs / 1000)))
    for k in col.keys.sorted() { let s = summary(col[k]!); print(String(format: "%-24@ p50 %7.1f  p95 %7.1f  n %d", k as NSString, s["p50"] as! Double, s["p95"] as! Double, s["n"] as! Int)) }
}

do {
    let a = Array(CommandLine.arguments.dropFirst())
    switch a.first {
    case "click": try click(a)
    case "follow": try follow(a)
    default: throw Usage(description: "masklab-outline-bench click CLIP… --out F | follow CLIP --out F")
    }
} catch {
    FileHandle.standardError.write(Data("masklab-outline-bench: \(error)\n".utf8))
    exit(2)
}
