// Faces of a folder of RAWs, as the app finds them (SetsSignals.tags: VNDetectFaceCaptureQualityRequest on the
// embedded preview at 1536 px), each cropped with a margin for the age bands. Measures only, nothing leaves the Mac.
// swift Tools/peopleage/faces.swift <folder> <outdir>   → <outdir>/crops/<file>-<i>.jpg + <outdir>/faces.json
import CoreGraphics
import Foundation
import ImageIO
import Vision

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: faces.swift <folder> <outdir>"); exit(2) }
let folder = URL(fileURLWithPath: args[1]), out = URL(fileURLWithPath: args[2])
let crops = out.appendingPathComponent("crops")
try? FileManager.default.createDirectory(at: crops, withIntermediateDirectories: true)

/// The face box, grown to take in the head and a little of the shoulders (`margin` × its size), square, inside the frame.
func grown(_ r: CGRect, _ size: CGSize, margin: CGFloat = 1.8) -> CGRect {
    let s = max(r.width * size.width, r.height * size.height) * margin
    let cx = r.midX * size.width, cy = (1 - r.midY) * size.height
    var c = CGRect(x: cx - s / 2, y: cy - s / 2, width: s, height: s)
    c = c.intersection(CGRect(origin: .zero, size: size))
    return c.integral
}

func jpeg(_ img: CGImage, _ url: URL, px: Int = 256) {
    let w = img.width, h = img.height, k = min(1, CGFloat(px) / CGFloat(max(w, h)))
    let W = max(1, Int(CGFloat(w) * k)), H = max(1, Int(CGFloat(h) * k))
    guard let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return }
    ctx.interpolationQuality = .high
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
    guard let small = ctx.makeImage(), let d = CGImageDestinationCreateWithURL(url as CFURL, "public.jpeg" as CFString, 1, nil) else { return }
    CGImageDestinationAddImage(d, small, [kCGImageDestinationLossyCompressionQuality: 0.88] as CFDictionary)
    CGImageDestinationFinalize(d)
}

var rows: [[String: Any]] = []
let files = (try FileManager.default.contentsOfDirectory(atPath: folder.path)).filter { !$0.hasPrefix(".") && $0.uppercased().hasSuffix(".ARW") }.sorted()
let t0 = Date()
for f in files {
    guard let src = CGImageSourceCreateWithURL(folder.appendingPathComponent(f) as CFURL, nil) else { continue }
    let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageIfAbsent: true, kCGImageSourceCreateThumbnailWithTransform: true,
                              kCGImageSourceThumbnailMaxPixelSize: 1536]
    guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, o as CFDictionary) else { continue }
    let req = VNDetectFaceCaptureQualityRequest()
    try? VNImageRequestHandler(cgImage: img, options: [:]).perform([req])
    let size = CGSize(width: img.width, height: img.height)
    let faces = (req.results ?? []).sorted { $0.boundingBox.width * $0.boundingBox.height > $1.boundingBox.width * $1.boundingBox.height }
    for (i, face) in faces.enumerated() {
        let b = face.boundingBox
        let c = grown(b, size)
        guard let cut = img.cropping(to: c) else { continue }
        let name = "\(f.replacingOccurrences(of: ".ARW", with: ""))-\(i + 1).jpg"
        jpeg(cut, crops.appendingPathComponent(name))
        rows.append(["file": f, "i": i + 1, "crop": name,
                     "box": [b.minX, 1 - b.maxY, b.width, b.height].map { ($0 * 1000).rounded() / 1000 },
                     "px": Int(max(b.width * size.width, b.height * size.height)),
                     "quality": face.faceCaptureQuality.map { Double($0) } ?? -1])
    }
}
let doc: [String: Any] = ["folder": folder.lastPathComponent, "photos": files.count, "faces": rows, "seconds": Date().timeIntervalSince(t0)]
try JSONSerialization.data(withJSONObject: doc, options: [.prettyPrinted, .sortedKeys]).write(to: out.appendingPathComponent("faces.json"))
print("photos \(files.count) faces \(rows.count) in \(String(format: "%.1f", Date().timeIntervalSince(t0))) s")
