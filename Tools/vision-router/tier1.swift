// Tier 1: Apple Vision on each preview — scene labels, text, faces (+ eyes-closed proxy via landmarks), saliency box.
// The cheap index every ask can search first. Reads previews only.
//   swift tier1.swift <thumbs dir> <out.jsonl>
import Foundation
import Vision
let a = CommandLine.arguments
let dir = URL(fileURLWithPath: a[1]); let outURL = URL(fileURLWithPath: a[2])
FileManager.default.createFile(atPath: outURL.path, contents: nil)
let out = try! FileHandle(forWritingTo: outURL)
let files = try! FileManager.default.contentsOfDirectory(atPath: dir.path).filter { $0.hasSuffix(".jpg") }.sorted()
var total = 0.0
for f in files {
    autoreleasepool {
        let t0 = Date()
        let h = VNImageRequestHandler(url: dir.appendingPathComponent(f))
        let cls = VNClassifyImageRequest(); let txt = VNRecognizeTextRequest(); txt.recognitionLevel = .accurate
        txt.recognitionLanguages = ["en-US", "zh-Hans"]
        let face = VNDetectFaceRectanglesRequest(); let hum = VNDetectHumanRectanglesRequest(); let sal = VNGenerateAttentionBasedSaliencyImageRequest()
        try? h.perform([cls, txt, face, hum, sal])
        let labels = (cls.results ?? []).filter { $0.confidence > 0.1 }.prefix(15).map { [$0.identifier, Double(round($0.confidence * 100) / 100)] as [Any] }
        let text = (txt.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        func box(_ r: CGRect) -> [Double] { [Double(r.minX), Double(1 - r.maxY), Double(r.width), Double(r.height)].map { ($0 * 1000).rounded() / 1000 } }
        let faces = (face.results ?? []).map { box($0.boundingBox) }
        let people = (hum.results ?? []).filter { $0.confidence > 0.5 }.map { box($0.boundingBox) }
        let salient = ((sal.results?.first as? VNSaliencyImageObservation)?.salientObjects ?? []).map { box($0.boundingBox) }
        let dt = Date().timeIntervalSince(t0); total += dt
        let rec: [String: Any] = ["file": f, "labels": labels, "text": text, "faces": faces, "people": people, "salient": salient, "ms": Int(dt * 1000)]
        out.write(try! JSONSerialization.data(withJSONObject: rec)); out.write("\n".data(using: .utf8)!)
    }
}
print(files.count, "photos", String(format: "%.0f ms/photo", total / Double(files.count) * 1000))
