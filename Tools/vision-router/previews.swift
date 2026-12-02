// Embedded previews, upright, at N px: the pixels every tier sees. Reads only.
//   swift previews.swift <out dir> <px> <prefix>=<folder of ARWs> ...
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers
let a = CommandLine.arguments
let out = URL(fileURLWithPath: a[1]); let px = Int(a[2])!
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
var done = 0; let t0 = Date()
for spec in a.dropFirst(3) {
    let parts = spec.split(separator: "=", maxSplits: 1).map(String.init)
    let files = (try? FileManager.default.contentsOfDirectory(atPath: parts[1])) ?? []
    for f in files.sorted() where f.uppercased().hasSuffix(".ARW") && !f.hasPrefix("._") {
        autoreleasepool {
            let dst = out.appendingPathComponent(parts[0] + "-" + f.dropLast(4) + ".jpg")
            if FileManager.default.fileExists(atPath: dst.path) { done += 1; return }
            let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageIfAbsent: true, kCGImageSourceThumbnailMaxPixelSize: px, kCGImageSourceCreateThumbnailWithTransform: true]
            guard let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: parts[1]).appendingPathComponent(f) as CFURL, nil),
                  let img = CGImageSourceCreateThumbnailAtIndex(s, 0, opts as CFDictionary),
                  let d = CGImageDestinationCreateWithURL(dst as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { print("failed", f); return }
            CGImageDestinationAddImage(d, img, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
            if CGImageDestinationFinalize(d) { done += 1 }
        }
    }
}
print(done, "previews,", String(format: "%.1f s", Date().timeIntervalSince(t0)))
