// lifteval's runner: the app's signals (SetsSignals, SetsMasks; no RAW clipping read) on a list of RAWs, with
// what EXIF says about the exposure, and a small copy of the embedded preview for the contact sheets.
//   measure <list.json> <out.jsonl> <img dir>     list: [{"id": …, "raw": …}]; one JSON line per photo out
// Built by Tools/lifteval/build.sh against the app's own sources, so the numbers are the app's.
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let a = CommandLine.arguments
guard a.count == 4, let list = try? JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: a[1]))) as? [[String: Any]] else {
    print("usage: measure <list.json> <out.jsonl> <img dir>"); exit(2)
}
func thumb(_ url: URL, _ px: Int) -> (CGImage, Int, [CFString: Any])? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    let props = (CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any]) ?? [:]
    let o = props[kCGImagePropertyOrientation] as? Int ?? 1
    let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageIfAbsent: true, kCGImageSourceThumbnailMaxPixelSize: px, kCGImageSourceCreateThumbnailWithTransform: true]
    return CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary).map { ($0, o, props) }
}
func scaled(_ img: CGImage, _ px: Int) -> CGImage? {
    let s = Double(px) / Double(max(img.width, img.height)); if s >= 1 { return img }
    let w = Int(Double(img.width) * s), h = Int(Double(img.height) * s)
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
    ctx.interpolationQuality = .high; ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h)); return ctx.makeImage()
}
func jpeg(_ img: CGImage, _ path: String) {
    guard let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return }
    CGImageDestinationAddImage(d, img, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary); CGImageDestinationFinalize(d)
}
FileManager.default.createFile(atPath: a[2], contents: nil)
let out = FileHandle(forWritingAtPath: a[2])!
let t0 = Date()
for (n, item) in list.enumerated() {
    autoreleasepool {
        guard let id = item["id"] as? String, let raw = item["raw"] as? String else { return }
        let url = URL(fileURLWithPath: raw)
        guard let (big, o, props) = thumb(url, SetsSignals.pixels), let small = scaled(big, SetsMasks.pixels) else { return }
        let masks = SetsMasks.masks(small) ?? []
        guard var s = SetsSignals.signals(big, masks: masks, orientation: o) else { return }
        let exif = props[kCGImagePropertyExifDictionary] as? [CFString: Any] ?? [:]
        // The app's own reading of ISO, from the file's first 256 KB (what SetsIngest.head hands over).
        if let fh = FileHandle(forReadingAtPath: raw) { s.iso = LookSignals.iso(head: fh.readData(ofLength: 256 * 1024)); try? fh.close() }
        var row: [String: Any] = ["id": id, "s": s.dictionary, "iso": s.iso ?? NSNull()]
        if let iso = (exif[kCGImagePropertyExifISOSpeedRatings] as? [NSNumber])?.first { row["isoImageIO"] = iso.doubleValue }
        if let t = exif[kCGImagePropertyExifExposureTime] as? NSNumber { row["t"] = t.doubleValue }
        if let f = exif[kCGImagePropertyExifFNumber] as? NSNumber { row["f"] = f.doubleValue }
        if let ev = exif[kCGImagePropertyExifExposureBiasValue] as? NSNumber { row["bias"] = ev.doubleValue }
        if let tiny = scaled(big, 512) { jpeg(tiny, "\(a[3])/\(id).jpg") }
        out.write(try! JSONSerialization.data(withJSONObject: row, options: [.sortedKeys])); out.write(Data("\n".utf8))
    }
    if n % 50 == 49 { FileHandle.standardError.write(Data("\(n + 1) of \(list.count), \(Int(Date().timeIntervalSince(t0))) s\n".utf8)) }
}
FileHandle.standardError.write(Data("done, \(list.count) in \(Int(Date().timeIntervalSince(t0))) s\n".utf8))
