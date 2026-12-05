import AppKit
import CoreGraphics
import Foundation
import ImageIO
import Vision

// The sky on a clip (Tools/masklab/README.md, "Sky on a clip"): the app's own stills finder (SetsMasks + LookMasks) on
// every frame, then held steady through the clip (SkimSky, Lumina/Sets/Video). Frames come in as images already in the
// clip's display rendition (Tools/skyeval/video_sky.py writes them: S-Log3 through the look's video base, Rec.709 as
// recorded), so the finder sees what a viewer sees.
//
//   masklab-skyclip <frames dir> <out dir>
//
// Writes, per frame n (the frames' own sort order): <out>/raw/<n>.png, the finder as the app runs it today (found again
// in each frame, only where that frame's label gate passes; black otherwise), <out>/open/<n>.png, the finder with the
// gate open, <out>/steady/<n>.png, SkimSky's steady mask (sky present per half second, then held steady); and <out>/clip.json: per frame the gate score, the shift
// from the previous frame (Vision's translational registration), the finder's area, and the times taken.

func image(_ url: URL) -> CGImage? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

func png(_ p: LookMasks.Plane, to url: URL) {
    let w = p.width, h = p.height
    var px = [UInt8](repeating: 0, count: w * h)
    for i in 0..<(w * h) { px[i] = UInt8(min(255, max(0, (p.values[i] * 255).rounded()))) }
    guard let prov = CGDataProvider(data: Data(px) as CFData),
          let img = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(),
                            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue), provider: prov, decode: nil,
                            shouldInterpolate: false, intent: .defaultIntent),
          let d = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil) else { return }
    CGImageDestinationAddImage(d, img, nil)
    CGImageDestinationFinalize(d)
}

/// Content at (x, y) in `previous` is at (x + dx, y + dy) in `current`, in pixels, origin top left.
func shift(from previous: CGImage, to current: CGImage) -> SkimSky.Shift? {
    let req = VNTranslationalImageRegistrationRequest(targetedCGImage: previous, options: [:])
    guard (try? VNImageRequestHandler(cgImage: current, options: [:]).perform([req])) != nil,
          let obs = req.results?.first as? VNImageTranslationAlignmentObservation else { return nil }
    // Vision's transform moves the targeted (previous) image onto the request's (current) one, in Core Graphics'
    // bottom-left coordinates: y flips for the top-left planes.
    let t = obs.alignmentTransform
    return SkimSky.Shift(dx: Double(t.tx), dy: -Double(t.ty))
}

let args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 2 else { FileHandle.standardError.write("usage: masklab-skyclip <frames dir> <out dir>\n".data(using: .utf8)!); exit(2) }
let framesDir = URL(fileURLWithPath: args[0], isDirectory: true), out = URL(fileURLWithPath: args[1], isDirectory: true)
let fm = FileManager.default
for sub in ["raw", "open", "steady"] { try fm.createDirectory(at: out.appendingPathComponent(sub), withIntermediateDirectories: true) }
let names = try fm.contentsOfDirectory(atPath: framesDir.path).filter { !$0.hasPrefix(".") && ($0.hasSuffix(".jpg") || $0.hasSuffix(".png")) }.sorted()
guard !names.isEmpty else { FileHandle.standardError.write("masklab-skyclip: no frames in \(framesDir.path)\n".data(using: .utf8)!); exit(3) }

var open: [LookMasks.Plane?] = [], gates: [Double?] = [], shifts: [SkimSky.Shift] = [], rows: [[String: Any]] = []
var prev: CGImage?, size: (Int, Int)?
let t0 = Date()
for (n, name) in names.enumerated() {
    let tf = Date()
    guard let img = image(framesDir.appendingPathComponent(name)) else { FileHandle.standardError.write("unreadable \(name)\n".data(using: .utf8)!); exit(4) }
    size = size ?? (img.width, img.height)
    let labels = SetsMasks.scene(img) ?? [:]
    let gate = LookMasks.skyScore(labels)
    let c = SetsMasks.rgb(img)
    let found = c.flatMap { LookMasks.sky(red: $0.red, green: $0.green, blue: $0.blue) }
    let tFind = Date().timeIntervalSince(tf)
    let tr = Date()
    let s = n == 0 ? SkimSky.Shift.zero : (prev.flatMap { shift(from: $0, to: img) } ?? .zero)
    let tReg = Date().timeIntervalSince(tr)
    prev = img
    open.append(found); gates.append(gate); shifts.append(s)
    let blank = LookMasks.Plane(width: img.width, height: img.height)
    png(gate != nil ? (found ?? blank) : blank, to: out.appendingPathComponent("raw/\(String(format: "%06d", n)).png"))
    png(found ?? blank, to: out.appendingPathComponent("open/\(String(format: "%06d", n)).png"))
    rows.append(["n": n, "frame": name, "gate": gate ?? NSNull(), "skyLabel": labels.filter { LookMasks.skyLabels.contains($0.key) }.values.max() ?? 0,
                 "openArea": found.map { LookMasks.area($0) } ?? 0, "dx": s.dx, "dy": s.dy, "findS": tFind, "registerS": tReg])
    if n % 50 == 0 { print("frame \(n)/\(names.count) gate \(gate.map { String(format: "%.2f", $0) } ?? "–") open \(found.map { String(format: "%.0f%%", LookMasks.area($0) * 100) } ?? "none")") }
}
let tFrames = Date().timeIntervalSince(t0)
let (w, h) = size!
let present = SkimSky.present(gates: gates, found: open.map { $0 != nil })
let has = present.contains(true)
let ts = Date()
let steady = has ? (SkimSky.steady(SkimSky.inputs(found: open, present: present, gates: gates, shifts: shifts, width: w, height: h), shifts: shifts) ?? []) : []
let tSteady = Date().timeIntervalSince(ts)
for n in 0..<names.count {
    png(n < steady.count ? steady[n] : LookMasks.Plane(width: w, height: h), to: out.appendingPathComponent("steady/\(String(format: "%06d", n)).png"))
}
let report: [String: Any] = ["frames": names.count, "width": w, "height": h, "hasSky": has, "present": present.map { $0 ? 1 : 0 }, "framesS": tFrames, "steadyS": tSteady,
                             "steadyMsPerFrame": steady.isEmpty ? 0 : tSteady / Double(steady.count) * 1000, "rows": rows]
try JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys]).write(to: out.appendingPathComponent("clip.json"))
print("clip \(names.count) frames · sky \(has) · finder+register \(String(format: "%.1f", tFrames)) s · steady \(String(format: "%.1f", tSteady)) s → \(out.path)")
