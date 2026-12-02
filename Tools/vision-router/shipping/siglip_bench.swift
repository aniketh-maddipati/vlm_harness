// The SigLIP 2 Core ML models timed the way the app would run them (Core ML from Swift, no Python in the loop):
// compile each .mlpackage, load it per compute unit, run the 58 card previews (CGImage → 224 px → CVPixelBuffer) through
// SiglipImage and the plan's queries (token ids from vectors.json) through SiglipText; median / p95 ms, load ms, and the
// cosine of each vector against the Python conversion's (vectors.json), so the Swift path is known to give the same numbers.
//   swiftc -O siglip_bench.swift -o ~/LuminaEvidence/vision-router/shipping/siglip_bench
//   ~/LuminaEvidence/vision-router/shipping/siglip_bench <coreml dir> <thumbs dir>
import Foundation
import CoreML
import CoreGraphics
import ImageIO
import Accelerate

struct V: Decodable { var files: [String]; var image: [[Double]]; var text_ids: [[Int]]; var text: [[Double]]; var queries: [String] }
let args = CommandLine.arguments
let dir = URL(fileURLWithPath: args.count > 1 ? args[1] : NSString(string: "~/LuminaEvidence/vision-router/coreml").expandingTildeInPath)
let thumbs = URL(fileURLWithPath: args.count > 2 ? args[2] : NSString(string: "~/LuminaEvidence/vision-router/thumbs").expandingTildeInPath)
let vec = try JSONDecoder().decode(V.self, from: Data(contentsOf: dir.appendingPathComponent("vectors.json")))

func now() -> Double { CFAbsoluteTimeGetCurrent() * 1000 }
func stats(_ xs: [Double]) -> String { let s = xs.sorted(); let q: (Double) -> Double = { s[min(s.count - 1, Int(Double(s.count) * $0))] }
  return String(format: "median %.2f ms · p95 %.2f ms · mean %.2f ms", q(0.5), q(0.95), xs.reduce(0, +) / Double(xs.count)) }
func cos(_ a: [Float], _ b: [Double]) -> Double { var d = 0.0, na = 0.0, nb = 0.0; for i in 0..<a.count { d += Double(a[i]) * b[i]; na += Double(a[i] * a[i]); nb += b[i] * b[i] }; return d / (na.sqrt() * nb.sqrt()) }
extension Double { func sqrt() -> Double { Foundation.sqrt(self) } }
func floats(_ m: MLMultiArray) -> [Float] { var out = [Float](repeating: 0, count: m.count); for i in 0..<m.count { out[i] = Float(truncating: m[i]) }; return out }

// 224 × 224 RGB pixel buffer from a JPEG, resized with Core Graphics (the app's resize; the server resized with PIL bilinear)
func pixels(_ url: URL) -> CVPixelBuffer? {
  guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
  var pb: CVPixelBuffer?
  CVPixelBufferCreate(nil, 224, 224, kCVPixelFormatType_32BGRA, [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &pb)
  guard let p = pb else { return nil }
  CVPixelBufferLockBaseAddress(p, []); defer { CVPixelBufferUnlockBaseAddress(p, []) }
  guard let ctx = CGContext(data: CVPixelBufferGetBaseAddress(p), width: 224, height: 224, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(p), space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
  ctx.interpolationQuality = .high; ctx.draw(img, in: CGRect(x: 0, y: 0, width: 224, height: 224)); return p
}
// The server resized with PIL's bilinear (a triangle filter whose support grows with the scale, rounded to 8 bits after
// each pass: Pillow's ImagingResample). Core Graphics' own resize gives other pixels and another vector (cos 0.98 median,
// 0.93 min, measured here), so the app has to resize the way PIL does. This is that filter.
func pilBilinear(_ img: CGImage) -> CVPixelBuffer? {
  let W = img.width, H = img.height
  guard let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
  ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
  guard let src = ctx.data else { return nil }
  let sp = src.assumingMemoryBound(to: UInt8.self), srcRow = ctx.bytesPerRow
  func weights(_ inSize: Int, _ outSize: Int) -> [(Int, [Float])] {
    let scale = Float(inSize) / Float(outSize), fs = max(scale, 1), support = 1 * fs, ss = 1 / fs
    return (0..<outSize).map { xx in
      let center = (Float(xx) + 0.5) * scale
      let xmin = max(0, Int(center - support + 0.5)), xmax = min(inSize, Int(center + support + 0.5))
      var w = (xmin..<xmax).map { x -> Float in let v = abs((Float(x) - center + 0.5) * ss); return v < 1 ? 1 - v : 0 }
      let sum = w.reduce(0, +); if sum > 0 { w = w.map { $0 / sum } }
      return (xmin, w) }
  }
  let wx = weights(W, 224), wy = weights(H, 224)
  var tmp = [UInt8](repeating: 0, count: 224 * H * 3)   // horizontal pass, rounded to 8 bits as PIL does
  for y in 0..<H { for (xx, (x0, w)) in wx.enumerated() { for c in 0..<3 {
    var a: Float = 0; for (i, wv) in w.enumerated() { a += wv * Float(sp[y * srcRow + (x0 + i) * 4 + c]) }
    tmp[(y * 224 + xx) * 3 + c] = UInt8(max(0, min(255, (a + 0.5).rounded(.down)))) } } }
  var pb: CVPixelBuffer?
  CVPixelBufferCreate(nil, 224, 224, kCVPixelFormatType_32BGRA, [kCVPixelBufferCGImageCompatibilityKey: true] as CFDictionary, &pb)
  guard let p = pb else { return nil }
  CVPixelBufferLockBaseAddress(p, []); defer { CVPixelBufferUnlockBaseAddress(p, []) }
  let dp = CVPixelBufferGetBaseAddress(p)!.assumingMemoryBound(to: UInt8.self), dstRow = CVPixelBufferGetBytesPerRow(p)
  for (yy, (y0, w)) in wy.enumerated() { for x in 0..<224 { for c in 0..<3 {
    var a: Float = 0; for (i, wv) in w.enumerated() { a += wv * Float(tmp[((y0 + i) * 224 + x) * 3 + c]) }
    dp[yy * dstRow + x * 4 + (2 - c)] = UInt8(max(0, min(255, (a + 0.5).rounded(.down)))) }   // BGRA
    dp[yy * dstRow + x * 4 + 3] = 255 } }
  return p
}
func cgImage(_ url: URL) -> CGImage? { guard let s = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }; return CGImageSourceCreateImageAtIndex(s, 0, nil) }
func compile(_ name: String) throws -> URL { try MLModel.compileModel(at: dir.appendingPathComponent(name + ".mlpackage")) }
let units: [(String, MLComputeUnits)] = [("all", .all), ("cpu+ne", .cpuAndNeuralEngine), ("cpu+gpu", .cpuAndGPU), ("cpu", .cpuOnly)]

let imgC = try compile("SiglipImage"), txtC = try compile("SiglipText")
let pbsCG = vec.files.compactMap { pixels(thumbs.appendingPathComponent($0)) }
var tR = now(); let pbs = vec.files.compactMap { cgImage(thumbs.appendingPathComponent($0)).flatMap(pilBilinear) }; let resizeMs = (now() - tR) / Double(pbs.count)
print(String(format: "image: %d previews · PIL-style resize %.1f ms each (1024 px JPEG → 224, decode included)", pbs.count, resizeMs))
// Core Graphics' resize first, for the record: the vectors it gives are not the server's
do { let cfg = MLModelConfiguration(); cfg.computeUnits = .all; let m = try MLModel(contentsOf: imgC, configuration: cfg); var cs: [Double] = []
  for (i, pb) in pbsCG.enumerated() { let out = try m.prediction(from: MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: pb)])); cs.append(cos(floats(out.featureValue(for: "embedding")!.multiArrayValue!), vec.image[i])) }
  print(String(format: "  CGContext .high resize: cos vs python min %.4f median %.4f (not the server's pixels)", cs.min()!, cs.sorted()[cs.count / 2])) }
for (n, u) in units {
  let cfg = MLModelConfiguration(); cfg.computeUnits = u
  let t0 = now(); let m = try MLModel(contentsOf: imgC, configuration: cfg); let load = now() - t0
  var first = 0.0, ts: [Double] = [], cs: [Double] = []
  for (i, pb) in pbs.enumerated() {
    let inp = try MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: pb)])
    let t = now(); let out = try m.prediction(from: inp); let dt = now() - t
    if i == 0 { first = dt } else { ts.append(dt) }
    cs.append(cos(floats(out.featureValue(for: "embedding")!.multiArrayValue!), vec.image[i]))
  }
  print(String(format: "  %-8@ load %.0f ms · first %.1f ms · %@ · cos vs python min %.4f median %.4f", n as NSString, load, first, stats(ts) as NSString, cs.min()!, cs.sorted()[cs.count / 2]))
}
print("text: \(vec.text_ids.count) queries")
for (n, u) in units {
  let cfg = MLModelConfiguration(); cfg.computeUnits = u
  let t0 = now(); let m = try MLModel(contentsOf: txtC, configuration: cfg); let load = now() - t0
  var first = 0.0, ts: [Double] = [], cs: [Double] = []
  for rep in 0..<4 { for (i, ids) in vec.text_ids.enumerated() {
    let a = try MLMultiArray(shape: [1, 64], dataType: .int32); for (j, v) in ids.enumerated() { a[j] = NSNumber(value: v) }
    let inp = try MLDictionaryFeatureProvider(dictionary: ["input_ids": MLFeatureValue(multiArray: a)])
    let t = now(); let out = try m.prediction(from: inp); let dt = now() - t
    if rep == 0 && i == 0 { first = dt } else { ts.append(dt) }
    if rep == 0 { cs.append(cos(floats(out.featureValue(for: "embedding")!.multiArrayValue!), vec.text[i])) }
  } }
  print(String(format: "  %-8@ load %.0f ms · first %.1f ms · %@ · cos vs python min %.4f", n as NSString, load, first, stats(ts) as NSString, cs.min()!))
}
var info = mach_task_basic_info(); var cnt = mach_msg_type_number_t(MemoryLayout<mach_task_basic_info>.size / MemoryLayout<natural_t>.size)
_ = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(cnt)) { task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &cnt) } }
print(String(format: "resident %.0f MB after both models on every unit", Double(info.resident_size) / 1e6))
