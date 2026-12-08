import AVFoundation
import Foundation

// Camera shake (SkimShake + SkimShakeReader from Lumina/Sets, compiled in) measured over clips without the app, so the
// numbers the Skim page shows can be read for a whole folder and set against the clips by eye.
//
//   skimlab-shake [--out DIR] <clip or folder>...
//
// One line per clip: name · length · rate · frames · seconds measured · the clip's shake (median second, % of the
// frame width a frame) · its worst second · its fastest pan (% of the width a second) · shaky? · time taken. With --out, every
// clip's measure as JSON (DIR/<stem>.json, the page's own shape) and the table as DIR/shake.tsv. Reads only.

final class Holder<T>: @unchecked Sendable { var value: T? }

var out: String?, paths: [String] = []
var i = 1
let a = CommandLine.arguments
while i < a.count {
    if a[i] == "--out", i + 1 < a.count { out = a[i + 1]; i += 2; continue }
    paths.append(a[i]); i += 1
}
guard !paths.isEmpty else { FileHandle.standardError.write("usage: skimlab-shake [--out DIR] <clip or folder>...\n".data(using: .utf8)!); exit(2) }
if let out { try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true) }

let exts: Set<String> = ["mp4", "mov", "mxf", "m4v"]
var clips: [URL] = []
for p in paths {
    var dir: ObjCBool = false
    guard FileManager.default.fileExists(atPath: p, isDirectory: &dir) else { FileHandle.standardError.write("not found: \(p)\n".data(using: .utf8)!); continue }
    if dir.boolValue {
        let e = FileManager.default.enumerator(atPath: p) ?? FileManager.default.enumerator(atPath: ".")!
        for case let rel as String in e where exts.contains((rel as NSString).pathExtension.lowercased()) && !(rel as NSString).lastPathComponent.hasPrefix("._") {
            clips.append(URL(fileURLWithPath: p).appendingPathComponent(rel))
        }
    } else { clips.append(URL(fileURLWithPath: p)) }
}
clips.sort { $0.path < $1.path }

func f2(_ v: Double?) -> String { v.map { String(format: "%.2f", $0) } ?? "—" }
var tsv = ["clip\tdur_s\tfps\tframes\tseconds\tshake\tworst\tpan\tshaky\tms"]
print("clip\tdur\tfps\tframes\tsec\tshake\tworst\tpan\tshaky\tms")
for url in clips {
    let t0 = Date()
    let h = Holder<Result<SkimShake.Measure, Error>>(), sem = DispatchSemaphore(value: 0)
    Task.detached { do { h.value = .success(try await SkimShakeReader.shared.measure(url: url)) } catch { h.value = .failure(error) }; sem.signal() }
    sem.wait()
    let ms = Int(Date().timeIntervalSince(t0) * 1000)
    let name = url.lastPathComponent
    switch h.value! {
    case .success(let m):
        let row = [name, f2(m.dur), f2(m.fps), String(m.frames), String(m.seconds.count), f2(m.shake), f2(m.worst), f2(m.pan), m.shaky ? "shaky" : "", String(ms)].joined(separator: "\t")
        print(row); tsv.append(row)
        if let out, let data = try? JSONSerialization.data(withJSONObject: m.json, options: [.sortedKeys]) {
            try? data.write(to: URL(fileURLWithPath: out).appendingPathComponent((name as NSString).deletingPathExtension + ".json"))
        }
    case .failure(let e):
        let why = (e as? SkimShakeReader.Failed)?.why ?? String(describing: e)
        print("\(name)\tFAILED\t\(why)"); tsv.append("\(name)\tFAILED\t\(why)")
    }
}
if let out { try? (tsv.joined(separator: "\n") + "\n").write(toFile: out + "/shake.tsv", atomically: true, encoding: .utf8) }
