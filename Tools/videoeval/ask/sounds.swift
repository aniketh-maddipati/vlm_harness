// Sound labels per second for the moment-search sheet: Apple's built-in sound classifier (SoundAnalysis, on device) on each
// clip's 16 kHz mono audio, 1 s windows. Prints JSON lines {clip, sec, labels: [[label, confidence]…]} (confidence ≥ 0.3).
//   swift Tools/videoeval/ask/sounds.swift ~/LuminaEvidence/videoeval/ask/audio/*.wav > ~/LuminaEvidence/videoeval/ask/sounds.jsonl
import Foundation
import SoundAnalysis
import AVFoundation

final class Obs: NSObject, SNResultsObserving {
    let clip: String
    init(_ c: String) { clip = c }
    func request(_ request: SNRequest, didProduce result: SNResult) {
        guard let r = result as? SNClassificationResult else { return }
        let labs = r.classifications.filter { $0.confidence >= 0.3 }.prefix(5).map { [$0.identifier, String(format: "%.2f", $0.confidence)] }
        let sec = Int(r.timeRange.start.seconds.rounded())
        if let d = try? JSONSerialization.data(withJSONObject: ["clip": clip, "sec": sec, "labels": labs]), let s = String(data: d, encoding: .utf8) { print(s) }
    }
}

for path in CommandLine.arguments.dropFirst() {
    let url = URL(fileURLWithPath: path)
    let clip = url.deletingPathExtension().lastPathComponent
    do {
        let req = try SNClassifySoundRequest(classifierIdentifier: .version1)
        req.windowDuration = CMTime(seconds: 1.0, preferredTimescale: 48000)
        req.overlapFactor = 0
        let an = try SNAudioFileAnalyzer(url: url)
        let o = Obs(clip)
        try an.add(req, withObserver: o)
        an.analyze()
    } catch { FileHandle.standardError.write("\(clip): \(error)\n".data(using: .utf8)!) }
}
