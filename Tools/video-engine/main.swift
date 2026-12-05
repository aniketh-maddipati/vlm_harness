// The video engine's bench: the app's own engine files compiled as they are (bench.sh), run on a folder of clips.
// Measures only; writes nothing but its report (stdout, JSON lines). Read only on the clips.
import AVFoundation
import CoreImage
import Foundation
import Metal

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
case "times":
    let i = try! VideoBoxes.read(file: URL(fileURLWithPath: rest[0]))
    let v = i.video!
    print("stts", v.stts.map { "\($0.count)x\($0.delta)" }, "ctts runs", v.ctts.count, "first", v.ctts.prefix(8).map { "\($0.count)x\($0.offset)" }, "edit", v.editStart, "sync", v.sync ?? [])
    print(v.times().prefix(16).map { "\($0.dts)/\($0.pts)" })
case "check":
    // check <src> <proxy> [outdir]: the proxy's track times against the source's, and the picture at three times (PSNR, luma, at proxy size).
    let su = URL(fileURLWithPath: rest[0]), pu = URL(fileURLWithPath: rest[1])
    let sem = DispatchSemaphore(value: 0)
    Task.detached {
        func info(_ u: URL) async throws -> (CMTimeRange, Int, Double) {
            let a = AVURLAsset(url: u), t = try await a.loadTracks(withMediaType: .video)[0]
            let r = try await t.load(.timeRange), fps = try await t.load(.nominalFrameRate)
            let rd = try AVAssetReader(asset: a); let o = AVAssetReaderTrackOutput(track: t, outputSettings: nil); rd.add(o); rd.startReading()
            var n = 0; while o.copyNextSampleBuffer() != nil { n += 1 }
            return (r, n, Double(fps))
        }
        func luma(_ u: URL, _ t: Double, _ w: Int) async throws -> [Float] {
            let g = AVAssetImageGenerator(asset: AVURLAsset(url: u)); g.appliesPreferredTrackTransform = true
            g.requestedTimeToleranceBefore = .zero; g.requestedTimeToleranceAfter = .zero; g.maximumSize = CGSize(width: w, height: w)
            let (img, _) = try await g.image(at: CMTime(seconds: t, preferredTimescale: 24000))
            if let out = rest.count > 2 ? rest[2] : nil, let j = VideoFrames.jpeg(img) { try? j.write(to: URL(fileURLWithPath: out).appendingPathComponent("check-\(u.lastPathComponent)-\(t).jpg")) }
            let W = img.width, H = img.height
            var px = [UInt8](repeating: 0, count: W * H)
            let ctx = CGContext(data: &px, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0)!
            ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
            return px.map { Float($0) }
        }
        do {
            let (sr, sn, sf) = try await info(su), (pr, pn, pf) = try await info(pu)
            var psnr: [Double] = []
            for t in [0.5, sr.duration.seconds / 2, max(0, sr.duration.seconds - 0.5)] {
                let a = try await luma(su, t, 960), b = try await luma(pu, t, 960)
                guard a.count == b.count else { psnr.append(-1); continue }
                var se = 0.0; for i in a.indices { let d = Double(a[i] - b[i]); se += d * d }
                let mse = se / Double(a.count); psnr.append(mse == 0 ? 99 : (10 * log10(255 * 255 / mse) * 10).rounded() / 10)
            }
            emit(["step": "check", "src": su.lastPathComponent, "srcStart": sr.start.seconds, "srcDur": sr.duration.seconds, "srcFrames": sn, "srcFps": sf,
                  "proxyStart": pr.start.seconds, "proxyDur": pr.duration.seconds, "proxyFrames": pn, "proxyFps": pf, "psnr": psnr])
        } catch { print("ERROR", error) }
        sem.signal()
    }
    sem.wait()
case "frames":
    // frames <src> <proxy>: every frame of both decoded at 240 px grey; PSNR per proxy frame against the source frame at offsets −3…3.
    func grey(_ u: URL) throws -> ([[Float]], [Double]) {
        let a = AVURLAsset(url: u)
        let sem = DispatchSemaphore(value: 0); nonisolated(unsafe) var tr: AVAssetTrack?
        Task.detached { tr = try? await a.loadTracks(withMediaType: .video).first; sem.signal() }; sem.wait()
        let rd = try AVAssetReader(asset: a)
        let o = AVAssetReaderTrackOutput(track: tr!, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: 240, kCVPixelBufferHeightKey as String: 136])
        rd.add(o); rd.startReading()
        var fs: [[Float]] = [], ts: [Double] = []
        while let sb = o.copyNextSampleBuffer() {
            guard let pb = sb.imageBuffer else { continue }
            CVPixelBufferLockBaseAddress(pb, .readOnly)
            let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb), bpr = CVPixelBufferGetBytesPerRow(pb)
            let p = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self)
            var f = [Float](repeating: 0, count: w * h)
            for y in 0..<h { for x in 0..<w { let q = p + y * bpr + x * 4; f[y * w + x] = 0.114 * Float(q[0]) + 0.587 * Float(q[1]) + 0.299 * Float(q[2]) } }
            CVPixelBufferUnlockBaseAddress(pb, .readOnly)
            fs.append(f); ts.append(sb.presentationTimeStamp.seconds)
        }
        return (fs, ts)
    }
    let (a, at) = try! grey(URL(fileURLWithPath: rest[0])), (b, bt) = try! grey(URL(fileURLWithPath: rest[1]))
    func psnr(_ x: [Float], _ y: [Float]) -> Double { var se = 0.0; for i in x.indices { let d = Double(x[i] - y[i]); se += d * d }; return 10 * log10(255 * 255 / max(1e-9, se / Double(x.count))) }
    print("src", a.count, "proxy", b.count, "src t", at.prefix(5), "proxy t", bt.prefix(5))
    for i in stride(from: 0, to: b.count, by: max(1, b.count / 12)) {
        var row: [String] = []
        for off in -3...3 where i + off >= 0 && i + off < a.count { row.append("\(off):\(Int(psnr(a[i + off], b[i]).rounded()))") }
        print("proxy", i, row.joined(separator: " "))
    }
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
case "t2":
    // t2 <dir> [clips=all] [cacheDir] [capGB=16]: T0, then one pass per clip into the proxy cache.
    let dir = URL(fileURLWithPath: rest[0])
    let limit = rest.count > 1 ? Int(rest[1]) ?? Int.max : Int.max
    let cdir = rest.count > 2 ? URL(fileURLWithPath: rest[2]) : URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("video-proxies-bench")
    let cap = Int64((rest.count > 3 ? Double(rest[3]) ?? 16 : 16) * Double(1 << 30))
    let cache = VideoProxyCache(dir: cdir, cap: cap)
    let es = VideoIngest.t0(dir).filter { $0.kind == "clip" && $0.error == nil }.prefix(limit)
    var srcBytes: Int64 = 0, outBytes: Int64 = 0, clipSec = 0.0, ms = 0.0
    for e in es {
        let u = dir.appendingPathComponent(e.rel)
        guard let info = try? VideoBoxes.read(file: u) else { print("ERROR t0", e.rel); continue }
        let key = VideoProxyCache.key(rel: e.rel, size: e.size, modified: e.modified)
        do {
            let p = try cache.begin(key, expect: e.size / 8)
            let r = try VideoProxyMaker.make(src: u, info: info, to: p, quality: Double(ProcessInfo.processInfo.environment["PROXY_QUALITY"] ?? "") ?? VideoProxyMaker.quality)
            try cache.finish(key)
            srcBytes += e.size; outBytes += r.outBytes; clipSec += r.clipSeconds; ms += r.ms
            emit(["step": "t2-clip", "rel": e.rel, "ms": r.ms.rounded(), "clipS": r.clipSeconds, "xRealtime": (r.clipSeconds / (r.ms / 1000) * 100).rounded() / 100,
                  "frames": r.frames, "srcFrames": e.frames ?? 0, "outOfOrder": r.outOfOrder, "readMB": Double(r.bytesRead) / 1e6, "srcMB": Double(e.size) / 1e6,
                  "outMB": Double(r.outBytes) / 1e6, "share": (Double(r.outBytes) / Double(e.size) * 1000).rounded() / 1000, "size": "\(r.width)x\(r.height)",
                  "tenBit": r.tenBit, "sha": String(r.sha256.prefix(16))])
        } catch {
            cache.abandon(key); print("ERROR", e.rel, error)
        }
    }
    emit(["step": "t2", "clips": es.count, "srcGB": Double(srcBytes) / 1e9, "outGB": Double(outBytes) / 1e9, "share": srcBytes > 0 ? (Double(outBytes) / Double(srcBytes) * 1000).rounded() / 1000 : 0,
          "xRealtime": ms > 0 ? (clipSec / (ms / 1000) * 100).rounded() / 100 : 0, "cacheGB": Double(cache.total) / 1e9, "cacheDir": cdir.path])
case "t2f":
    // t2f <cacheDir> <file>…: proxies for single files, named by their absolute path.
    let cache = VideoProxyCache(dir: URL(fileURLWithPath: rest[0]))
    for path in rest.dropFirst() {
        let u = URL(fileURLWithPath: path)
        let a = try! FileManager.default.attributesOfItem(atPath: path)
        let size = (a[.size] as! NSNumber).int64Value, mod = (a[.modificationDate] as! Date).timeIntervalSince1970
        let key = VideoProxyCache.key(rel: path, size: size, modified: mod)
        do {
            let info = try VideoBoxes.read(file: u)
            let r = try VideoProxyMaker.make(src: u, info: info, to: try cache.begin(key, expect: size / 8))
            try cache.finish(key)
            emit(["step": "t2-clip", "rel": u.lastPathComponent, "ms": r.ms.rounded(), "clipS": r.clipSeconds, "xRealtime": (r.clipSeconds / (r.ms / 1000) * 100).rounded() / 100,
                  "frames": r.frames, "srcFrames": info.video?.sampleCount ?? 0, "share": (Double(r.outBytes) / Double(size) * 1000).rounded() / 1000, "tenBit": r.tenBit, "codec": info.video?.format ?? "?"])
        } catch { cache.abandon(key); print("ERROR", path, error) }
    }
case "play":
    // play <statement.cut> <proxyDir> <proxyRoot> [canvasW=1920] [scrubS=3] [playS=12]: the statement scrubbed across its
    // length at 60 Hz, left to rest, then played; every frame rendered to a canvas-sized Metal texture (fit, no look).
    let text = try! String(contentsOfFile: rest[0], encoding: .utf8)
    guard case let .success(c) = CutStatement.parse(text) else { print("statement:", CutStatement.parse(text)); exit(1) }
    let cache = VideoProxyCache(dir: URL(fileURLWithPath: rest[1])), proot = rest[2]
    let cw = rest.count > 3 ? Int(rest[3]) ?? 1920 : 1920, scrubS = rest.count > 4 ? Double(rest[4]) ?? 3 : 3, playS = rest.count > 5 ? Double(rest[5]) ?? 12 : 12
    let ch = cw * 9 / 16
    MainActor.assumeIsolated {
        let eng = VideoEngine()
        eng.playProxy = ProcessInfo.processInfo.environment["PLAY_PROXY"] == "1"
        let dev = MTLCreateSystemDefaultDevice()!
        let ctx = CIContext(mtlDevice: dev, options: [.cacheIntermediates: false, .workingFormat: CIFormat.RGBAh])
        let td = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: cw, height: ch, mipmapped: false)
        td.usage = [.renderTarget, .shaderWrite, .shaderRead]; td.storageMode = .private
        let tex = dev.makeTexture(descriptor: td)!
        let q = dev.makeCommandQueue()!
        var renderMs: [Double] = []
        func render(_ f: VideoEngine.Frame) {
            let t0 = now()
            let e = f.image.extent, s = min(Double(cw) / e.width, Double(ch) / e.height)
            var img = f.image.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY).scaledBy(x: s, y: s))
            if let m = f.steady { img = VideoSteadyWarp.apply(img, VideoSteadyWarp.scaled(m, by: s)) }
            let cb = q.makeCommandBuffer()!
            let dst = CIRenderDestination(mtlTexture: tex, commandBuffer: cb)
            _ = try? ctx.startTask(toRender: img, to: dst)
            cb.commit(); cb.waitUntilScheduled()
            renderMs.append((now() - t0) * 1000)
        }
        func spin(_ s: Double) { RunLoop.main.run(until: Date(timeIntervalSinceNow: s)) }
        func footprint() -> Double {
            var info = task_vm_info_data_t(); var n = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
            _ = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(n)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &n) } }
            return Double(info.phys_footprint) / 1e6
        }
        let m0 = footprint()
        let tl = now()
        nonisolated(unsafe) var loaded = false
        Task { @MainActor in
            do {
                try await eng.load(c, resolve: { URL(fileURLWithPath: $0) }, proxyFor: { p in
                    guard let a = try? FileManager.default.attributesOfItem(atPath: p) else { return nil }
                    let rel = p.hasPrefix(proot + "/") ? String(p.dropFirst(proot.count + 1)) : p
                    return cache.get(VideoProxyCache.key(rel: rel, size: (a[.size] as! NSNumber).int64Value, modified: (a[.modificationDate] as! Date).timeIntervalSince1970))
                })
            } catch { print("load", error) }
            loaded = true
        }
        while !loaded { spin(0.005) }
        let loadMs = (now() - tl) * 1000
        // Steady: the shots' camera paths read (or found in LUMINA_STEADY_DIR) and planned before anything is measured
        var steadyMs = 0.0
        if c.shots.contains(where: { $0.steady != nil }) {
            if let d = ProcessInfo.processInfo.environment["LUMINA_STEADY_DIR"] { eng.steady = VideoSteadyStore(dir: URL(fileURLWithPath: d)) }
            for s in eng.segments where s.steady != .off { if let u = s.url { eng.steady.want(u) } }
            let ts = now(); nonisolated(unsafe) var ready: Bool?
            Task { @MainActor in ready = await eng.steadyReady(timeout: 900) }
            while ready == nil { spin(0.01) }
            steadyMs = (now() - ts) * 1000
            if ready != true { print("steady: not ready") }
        }
        let dur = eng.duration.seconds
        // first picture
        eng.seek(to: 0); var tf = now(); while eng.frame() == nil, now() - tf < 5 { spin(0.004) }
        let firstMs = (now() - tf) * 1000
        // scrub: across the whole film in scrubS seconds, a target per 60 Hz tick
        let ticks = Int(scrubS * 60)
        for i in 0...ticks {
            let tick = now()
            eng.scrub(to: dur * 0.95 * Double(i) / Double(ticks))
            if let f = eng.frame() { render(f) }
            spin(max(0, 1.0 / 60 - (now() - tick)))
        }
        // rest
        tf = now(); while now() - tf < 1.0 { if let f = eng.frame() { render(f) }; spin(1.0 / 60) }
        // play from a third in
        let scrubRender = renderMs; renderMs = []
        eng.seek(to: dur / 3); tf = now(); while now() - tf < 0.5 { _ = eng.frame(); spin(1.0 / 60) }
        eng.play()
        tf = now(); while now() - tf < playS { let tick = now(); if let f = eng.frame() { render(f) }; spin(max(0, 1.0 / 120 - (now() - tick))) }
        eng.pause()
        let m1 = footprint()
        func pct(_ a: [Double], _ p: Double) -> Double { let s = a.sorted(); return s.isEmpty ? -1 : (s[min(s.count - 1, Int(Double(s.count) * p))] * 10).rounded() / 10 }
        let st = eng.stats
        emit(["step": "play", "shots": c.timeline().count, "filmS": dur, "segments": eng.segments.map { "\($0.id):\($0.photo != nil ? "photo" : ($0.proxy != nil ? "proxy" : "src"))@\(Int($0.fps.rounded()))r\($0.rotation)" },
              "loadMs": loadMs.rounded(), "firstFrameMs": firstMs.rounded(),
              "scrubTicks": ticks, "scrubBehindP50": pct(st.scrubBehind, 0.5), "scrubBehindP95": pct(st.scrubBehind, 0.95), "scrubBehindMax": pct(st.scrubBehind, 1),
              "scrubLatencyP50Ms": pct(st.scrubLatencyMs, 0.5), "scrubLatencyP95Ms": pct(st.scrubLatencyMs, 0.95), "restMs": st.restMs.map { $0.rounded() }, "scrubTicksBehindP50": pct(st.scrubTicksBehind.map(Double.init), 0.5), "scrubTicksBehindP95": pct(st.scrubTicksBehind.map(Double.init), 0.95), "droppedBy": st.droppedBy, "lateTicks": st.lateTicks, "playProxy": eng.playProxy,
              "played": st.played, "dropped": st.dropped, "renderScrubP95Ms": pct(scrubRender, 0.95), "renderPlayP95Ms": pct(renderMs, 0.95),
              "canvas": "\(cw)x\(ch)", "memMB0": m0.rounded(), "memMB1": m1.rounded(), "steadyReadyMs": steadyMs.rounded(), "steady": eng.steadyFacts().map { "\($0["id"] ?? "?"):\($0["mode"] ?? "?") crop \($0["crop"] ?? "-")" }])
        eng.stop()
    }
default:
    print("unknown \(cmd)"); exit(2)
}
