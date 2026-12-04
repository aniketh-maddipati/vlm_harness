// The video engine's bench: the app's own engine files compiled as they are (bench.sh), run on a folder of clips.
// Measures only; writes nothing but its report (stdout, JSON lines). Read only on the clips.
import Foundation

func now() -> Double { Double(DispatchTime.now().uptimeNanoseconds) / 1e9 }
func emit(_ o: [String: Any]) {
    let d = try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])
    print(String(data: d, encoding: .utf8)!)
}

let args = CommandLine.arguments.dropFirst()
guard let cmd = args.first else { print("usage: bench t0 <dir> | t0-one <file>"); exit(2) }
let rest = Array(args.dropFirst())

switch cmd {
case "t0":
    let dir = URL(fileURLWithPath: rest[0])
    let par = rest.count > 1 ? Int(rest[1]) ?? 8 : 8
    let t1 = now()
    let es = VideoIngest.t0(dir, parallel: par)
    let tAll = now() - t1
    let t0 = now()
    let files = VideoIngest.list(dir)
    let tList = now() - t0     // the listing again, warm: what the folder walk alone costs
    let clips = es.filter { $0.kind == "clip" }
    emit(["step": "t0", "dir": dir.path, "files": files.count, "clips": clips.count, "errors": clips.filter { $0.error != nil }.count,
          "listWarmMs": (tList * 1000).rounded(), "t0Ms": (tAll * 1000).rounded(), "parallel": par,
          "readBytes": clips.reduce(Int64(0)) { $0 + ($1.readBytes ?? 0) }, "mediaBytes": clips.reduce(Int64(0)) { $0 + $1.size }])
    for e in es.prefix(rest.count > 2 ? Int(rest[2]) ?? 3 : 3) {
        let d = try! JSONEncoder().encode(e); print(String(data: d, encoding: .utf8)!)
    }
    for e in es where e.error != nil { print("ERROR", e.rel, e.error!) }
case "t0-one":
    let u = URL(fileURLWithPath: rest[0])
    let a = try! FileManager.default.attributesOfItem(atPath: u.path)
    let e = VideoIngest.describe(u, rel: u.lastPathComponent, size: (a[.size] as! NSNumber).int64Value, modified: 0)
    let d = try! JSONEncoder().encode(e); print(String(data: d, encoding: .utf8)!)
    if let i = try? VideoBoxes.read(file: u) { for (k, v) in i.keys.sorted(by: { $0.key < $1.key }) { print("key", k, "=", v.prefix(80)) } }
case "t1":
    // t1 <dir> [visible=24] [parallel=4] [edge=384]: T0, then a first frame for the first `visible` clips.
    let dir = URL(fileURLWithPath: rest[0])
    let visible = rest.count > 1 ? Int(rest[1]) ?? 24 : 24, par = rest.count > 2 ? Int(rest[2]) ?? 4 : 4, edge = rest.count > 3 ? Int(rest[3]) ?? 384 : 384
    let ta = now()
    let es = VideoIngest.t0(dir).filter { $0.kind == "clip" && $0.error == nil }
    let t0ms = (now() - ta) * 1000
    let urls = es.prefix(visible).map { dir.appendingPathComponent($0.rel) }
    let tb = now()
    let sem = DispatchSemaphore(value: 0)
    nonisolated(unsafe) var frames: [VideoFrames.Frame?] = []
    Task.detached { frames = await VideoFrames.firsts(Array(urls), edge: edge, parallel: par); sem.signal() }
    sem.wait()
    let t1ms = (now() - tb) * 1000
    let per = frames.compactMap { $0?.ms }.sorted()
    emit(["step": "t1", "clips": urls.count, "ok": frames.compactMap { $0 }.count, "t0Ms": t0ms.rounded(), "t1Ms": t1ms.rounded(), "parallel": par, "edge": edge,
          "perClipP50Ms": per.isEmpty ? 0 : per[per.count / 2].rounded(), "perClipMaxMs": (per.last ?? 0).rounded(),
          "sizes": Array(Set(frames.compactMap { $0.map { "\($0.image.width)x\($0.image.height)" } })).sorted()])
    if let out = ProcessInfo.processInfo.environment["BENCH_OUT"], let f = frames.first ?? nil, let j = VideoFrames.jpeg(f.image) {
        try? j.write(to: URL(fileURLWithPath: out).appendingPathComponent("t1-first.jpg"))
    }
default:
    print("unknown \(cmd)"); exit(2)
}
