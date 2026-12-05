import Foundation; import Vision; import CoreGraphics; import ImageIO
let dir = URL(fileURLWithPath: CommandLine.arguments[1]), tight = Double(CommandLine.arguments[2])!
let doc = try JSONSerialization.jsonObject(with: Data(contentsOf: dir.appendingPathComponent("faces.json"))) as! [String: Any]
let faces = doc["faces"] as! [[String: Any]]
var prints: [VNFeaturePrintObservation?] = []
let t0 = Date()
for f in faces {
  let u = dir.appendingPathComponent("crops").appendingPathComponent(f["crop"] as! String)
  guard let s = CGImageSourceCreateWithURL(u as CFURL, nil), var img = CGImageSourceCreateImageAtIndex(s, 0, nil) else { prints.append(nil); continue }
  if tight < 1 { let w = Double(img.width) * tight, h = Double(img.height) * tight; img = img.cropping(to: CGRect(x: (Double(img.width) - w)/2, y: (Double(img.height) - h)/2, width: w, height: h).integral)! }
  let r = VNGenerateImageFeaturePrintRequest(); r.revision = VNGenerateImageFeaturePrintRequestRevision2; r.imageCropAndScaleOption = .scaleFill
  try? VNImageRequestHandler(cgImage: img).perform([r]); prints.append(r.results?.first)
}
let n = prints.count; var D = [[Double]](repeating: [Double](repeating: -1, count: n), count: n)
for i in 0..<n { for j in 0..<n { if let a = prints[i], let b = prints[j] { var d: Float = 0; try? a.computeDistance(&d, to: b); D[i][j] = Double(d) } } }
FileHandle.standardError.write("\(n) prints \(Date().timeIntervalSince(t0)) s\n".data(using: .utf8)!)
print(String(data: try JSONSerialization.data(withJSONObject: D), encoding: .utf8)!)
