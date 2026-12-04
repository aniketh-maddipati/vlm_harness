import AVFoundation
import CoreGraphics
import Foundation
import ImageIO

// masklab-render: a whole clip graded inside and outside a followed shape, through the app's own render
// (SkimRender.compose / write, SkimReelCompositor's CIBlendWithMask), from a mask lab run's PNGs.
//
//   masklab-render CLIP MASKS_DIR OUT.mov [--from s] [--length s] [--inside warm|none] [--outside mute|none]
//                  [--grow f] [--soft f] [--patch patch.mov] [--every n]
//
// MASKS_DIR holds <frame:06d>.png, one per clip frame (frame n at n / the clip's rate), as the mask lab writes them.
// Each becomes an outline (LookMasks.outline, fractions of the frame), the samples the bridge would hand SkimRender
// from SkimTracker. The look outside is the shot's cube, the look inside the shape the inside cube: masks as layers.
// Measures only; the clip is only read.

func arg(_ name: String) -> String? {
    let a = CommandLine.arguments
    guard let i = a.firstIndex(of: name), i + 1 < a.count else { return nil }
    return a[i + 1]
}

func cube(_ f: (Float, Float, Float) -> (Float, Float, Float), n: Int = 17) -> SkimRenderPlan.Cube {
    var d = [Float](); d.reserveCapacity(n * n * n * 3)
    for b in 0..<n { for g in 0..<n { for r in 0..<n {
        let x = f(Float(r) / Float(n - 1), Float(g) / Float(n - 1), Float(b) / Float(n - 1))
        d += [x.0, x.1, x.2].map { max(0, min(1, $0)) }
    } } }
    return SkimRenderPlan.Cube(size: n, data: d)
}

// warm: a little lift and warmth; mute: two thirds of the colour gone and a stop and a half darker.
let looks: [String: (Float, Float, Float) -> (Float, Float, Float)] = [
    "warm": { r, g, b in (r * 1.06 + 0.04, g * 1.02 + 0.02, b * 0.92) },
    "mute": { r, g, b in let y = 0.2126 * r + 0.7152 * g + 0.0722 * b, k: Float = 0.35, d: Float = 0.55
        return ((y + (r - y) * k) * d, (y + (g - y) * k) * d, (y + (b - y) * k) * d) },
]

func plane(_ url: URL) -> LookMasks.Plane? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
    let w = img.width, h = img.height
    var px = [UInt8](repeating: 0, count: w * h)
    guard let ctx = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0) else { return nil }
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    return LookMasks.Plane(width: w, height: h, values: px.map { Float($0) / 255 })
}

let a = CommandLine.arguments
guard a.count >= 4 else { FileHandle.standardError.write("usage: masklab-render CLIP MASKS_DIR OUT.mov [--from s] [--length s] [--inside warm|none] [--outside mute|none]\n".data(using: .utf8)!); exit(2) }
let clip = URL(fileURLWithPath: a[1]), masks = URL(fileURLWithPath: a[2]), out = URL(fileURLWithPath: a[3])
let from = Double(arg("--from") ?? "0") ?? 0
let asset = AVURLAsset(url: clip)
let sem = DispatchSemaphore(value: 0)
nonisolated(unsafe) var status: Int32 = 0
Task {
    defer { sem.signal() }
    do {
        guard let v = try await asset.loadTracks(withMediaType: .video).first else { throw SkimRender.Failed(why: "no picture") }
        let (fps, dur) = try await (v.load(.nominalFrameRate), asset.load(.duration))
        let length = min(Double(arg("--length") ?? "5") ?? 5, dur.seconds - from)
        let every = max(1, Int(arg("--every") ?? "1") ?? 1)
        var samples = [SkimFollow.Sample](), t0 = Date()
        let first = Int((from * Double(fps)).rounded(.down)), last = Int(((from + length) * Double(fps)).rounded(.up))
        for n in stride(from: first, through: last, by: every) {
            let u = masks.appendingPathComponent(String(format: "%06d.png", n))
            guard let p = plane(u) else { continue }
            samples.append(SkimFollow.Sample(t: Double(n) / Double(fps), outline: LookMasks.outline(p)))
        }
        guard !samples.isEmpty else { throw SkimRender.Failed(why: "no masks between \(first) and \(last) in \(masks.path)") }
        let outlineMs = Date().timeIntervalSince(t0) * 1000 / Double(samples.count)
        var cubes = [SkimRenderPlan.Cube](), outIdx: Int?, inIdx: Int?
        if let o = looks[arg("--outside") ?? "mute"] { outIdx = cubes.count; cubes.append(cube(o)) }
        if let i = looks[arg("--inside") ?? "warm"] { inIdx = cubes.count; cubes.append(cube(i)) }
        else { inIdx = cubes.count; cubes.append(cube({ ($0, $1, $2) })) }
        let shot = SkimRenderPlan.Shot(path: clip.path, from: from, length: length, cube: outIdx, inside: inIdx, matte: "lab",
                                       grow: Double(arg("--grow") ?? "0") ?? 0, soft: Double(arg("--soft") ?? "0") ?? 0,
                                       patch: arg("--patch"))
        let plan = SkimRenderPlan.Plan(name: out.lastPathComponent, shots: [shot], cubes: cubes, clipGain: [], musicGain: [], musicFrom: 0)
        try? FileManager.default.removeItem(at: out)
        t0 = Date()
        try await SkimRender.write(plan, urls: [clip], extras: [SkimRender.Extras(matte: samples, patch: arg("--patch").map { URL(fileURLWithPath: $0) })],
                                   music: nil, to: out, progress: { _ in }, session: { _ in })
        let secs = Date().timeIntervalSince(t0)
        print(String(format: "%@: %d outlines (%.1f ms each), %.1f s rendered in %.1f s (%.1f fps)", out.lastPathComponent, samples.count, outlineMs, length, secs, length * Double(fps) / secs))
    } catch {
        FileHandle.standardError.write("masklab-render: \(error)\n".data(using: .utf8)!); status = 1
    }
}
sem.wait()
exit(status)
