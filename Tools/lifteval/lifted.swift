// lifteval's lifted renders, for labelling how clean a lift is: each RAW through Apple's decoder (CIRAWFilter, its own
// default noise reduction) with the exposure raised by the photo's `lift`, written as a 1600 px whole frame and a
// 100 % crop of 700 × 700 where the lifted picture is darkest-but-not-black (where noise shows first).
//   swift Tools/lifteval/lifted.swift <pick.json> <out dir>      pick: [{id, raw, lift}]
// An approximation of what Lumina's Edit would show (it develops linear through its fitted profile); the noise is
// the sensor's either way, the noise reduction is Apple's.
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers

let a = CommandLine.arguments
guard a.count == 3, let pick = try? JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: a[1]))) as? [[String: Any]] else {
    print("usage: lifted <pick.json> <out dir>"); exit(2)
}
let ctx = CIContext(options: [.workingColorSpace: CGColorSpace(name: CGColorSpace.extendedLinearSRGB)!])
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
func save(_ img: CIImage, _ path: String) {
    guard let cg = ctx.createCGImage(img, from: img.extent, format: .RGBA8, colorSpace: srgb),
          let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return }
    CGImageDestinationAddImage(d, cg, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary); CGImageDestinationFinalize(d)
}
for item in pick {
    guard let id = item["id"] as? String, let raw = item["raw"] as? String, let lift = item["lift"] as? Double,
          let f = CIRAWFilter(imageURL: URL(fileURLWithPath: raw)) else { continue }
    f.exposure = Float(lift)
    guard let img = f.outputImage else { continue }
    let e = img.extent
    // Mean brightness per 700 px cell, read on a small copy; the cell nearest 0.12 (sRGB) is cropped.
    let side = 700.0, small = 64.0 / max(e.width, e.height)
    let tiny = img.transformed(by: CGAffineTransform(scaleX: small, y: small))
    guard let cg = ctx.createCGImage(tiny, from: tiny.extent, format: .RGBA8, colorSpace: srgb), let px = cg.dataProvider?.data as Data? else { continue }
    let bpr = cg.bytesPerRow, tw = cg.width, th = cg.height
    var best = (d: 9.0, x: 0.0, y: 0.0)
    let cell = Int((side * small).rounded(.up))
    for cy in stride(from: 0, through: max(0, th - cell), by: max(1, cell / 2)) {
        for cx in stride(from: 0, through: max(0, tw - cell), by: max(1, cell / 2)) {
            var sum = 0.0, n = 0.0
            for y in cy..<min(th, cy + cell) { for x in cx..<min(tw, cx + cell) {
                let o = y * bpr + x * 4
                sum += (0.2126 * Double(px[o]) + 0.7152 * Double(px[o + 1]) + 0.0722 * Double(px[o + 2])) / 255; n += 1
            } }
            let m = sum / n
            if m > 0.03, abs(m - 0.12) < best.d { best = (abs(m - 0.12), Double(cx) / small, Double(cy) / small) }
        }
    }
    // tiny's rows run top down; Core Image's from the bottom.
    let r = CGRect(x: e.minX + best.x, y: e.maxY - best.y - side, width: side, height: side).intersection(e)
    save(img.cropped(to: r).transformed(by: CGAffineTransform(translationX: -r.minX, y: -r.minY)), "\(a[2])/\(id)-crop.jpg")
    let s = 1600 / max(e.width, e.height)
    save(img.transformed(by: CGAffineTransform(scaleX: s, y: s)), "\(a[2])/\(id)-whole.jpg")
    FileHandle.standardError.write(Data("\(id) lift \(lift)\n".utf8))
}
