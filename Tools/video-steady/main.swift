// Steady's bench: the app's own VideoSteady + VideoSteadyReader compiled as they are (bench.sh), run on clips.
// Measures only; writes its tracks into LUMINA_STEADY_DIR and, for `side`, the side-by-side movies it is asked for.
// Read only on the clips.
//
//   read <clip>…                       read each clip's track (time, frames a second)
//   metrics <clip> [from to]           NUS metrics, Off / Calm / Locked: from the model and measured again by registering
//                                      the warped frames (the same Vision registration, on what the warp drew)
//   side <clip> <dir> [mode] [from to] Off | mode, side by side, 1920 × 540 H.264, into <dir>
//   render <clip> [canvasW] [frames]   the warp + fit at canvas size from source-size frames, GPU time per frame
@preconcurrency import AVFoundation
import CoreImage
import Foundation
import Metal
import Vision

func now() -> Double { Double(DispatchTime.now().uptimeNanoseconds) / 1e9 }
func emit(_ o: [String: Any]) {
    let d = try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])
    print(String(data: d, encoding: .utf8)!); fflush(stdout)
}
func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
func pct(_ a: [Double], _ p: Double) -> Double { let s = a.sorted(); return s.isEmpty ? -1 : (s[min(s.count - 1, Int(Double(s.count) * p))] * 100).rounded() / 100 }

let env = ProcessInfo.processInfo.environment
let storeDir = URL(fileURLWithPath: env["LUMINA_STEADY_DIR"] ?? (NSHomeDirectory() + "/LuminaEvidence/video/stabilize/tracks"))
let store = VideoSteadyStore(dir: storeDir)
let args = Array(CommandLine.arguments.dropFirst())
guard let cmd = args.first else { print("usage: bench read|metrics|side|render …"); exit(2) }
let rest = Array(args.dropFirst())

/// Which path: LUMINA_STEADY_SOURCE=gyro (the camera's own, never cached), vision (registration, cached in the store's
/// folder), or unset: gyro when the clip carries it, as the app does.
let source = env["LUMINA_STEADY_SOURCE"] ?? "auto"

func gyroTrack(_ u: URL) -> VideoSteady.Track? {
    let t0 = now()
    guard let t = try? VideoSteadyStore.readGyro(u) else { return nil }
    emit(["step": "read-gyro", "clip": u.lastPathComponent, "frames": t.times.count, "ms": ((now() - t0) * 1000).rounded()])
    return t
}

/// The clip's track: from the store's folder, or read now (and kept there).
func track(_ u: URL) -> VideoSteady.Track {
    if source != "vision", let g = gyroTrack(u) { return g }
    if source == "gyro" { print("no gyro in", u.lastPathComponent); exit(1) }
    if let t = store.track(u) { return t }
    let t0 = now()
    let t = try! VideoSteadyStore.read(u)
    let ms = (now() - t0) * 1000
    try? FileManager.default.createDirectory(at: storeDir, withIntermediateDirectories: true)
    try? t.text.write(to: storeDir.appendingPathComponent(VideoSteadyStore.key(u) + ".txt"), atomically: true, encoding: .utf8)
    emit(["step": "read", "clip": u.lastPathComponent, "frames": t.times.count, "ms": ms.rounded(), "fps": r3(Double(t.times.count) / (ms / 1000)),
          "failed": t.motions.dropFirst().filter { $0 == nil }.count, "size": "\(t.width)x\(t.height)"])
    return t
}

/// Frames of `u` from `from` to `to` at `w × h`, BGRA, each handed to `body` with its clip time.
func frames(_ u: URL, w: Int, h: Int, from: Double, to: Double, _ body: (CVPixelBuffer, Double) -> Void) {
    let asset = AVURLAsset(url: u)
    let sem = DispatchSemaphore(value: 0)
    nonisolated(unsafe) var tr: AVAssetTrack?
    Task.detached { tr = try? await asset.loadTracks(withMediaType: .video).first; sem.signal() }
    sem.wait()
    let r = try! AVAssetReader(asset: asset)
    let o = AVAssetReaderTrackOutput(track: tr!, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                                                                  kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h,
                                                                  kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any]()])
    r.add(o)
    r.timeRange = CMTimeRange(start: CMTime(seconds: max(0, from - 0.2), preferredTimescale: 600_000), end: CMTime(seconds: to, preferredTimescale: 600_000))
    r.startReading()
    while let s = o.copyNextSampleBuffer() {
        guard let b = CMSampleBufferGetImageBuffer(s) else { continue }
        let t = CMSampleBufferGetPresentationTimeStamp(s).seconds
        if t < from - 0.5 / 30 { continue }
        body(b, t)
    }
}

func range(_ t: VideoSteady.Track, _ a: [String], _ i: Int) -> (Double, Double) {
    let from = a.count > i ? Double(a[i]) ?? 0 : 0
    let to = a.count > i + 1 ? Double(a[i + 1]) ?? .infinity : .infinity
    return (from, min(to, (t.times.last ?? 0) + 1 / t.fps))
}

let ctx = CIContext(options: [.cacheIntermediates: false])
func buffer(_ w: Int, _ h: Int) -> CVPixelBuffer {
    var b: CVPixelBuffer?
    CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary, &b)
    return b!
}

switch cmd {
case "read":
    for p in rest { _ = track(URL(fileURLWithPath: p)) }

case "metrics":
    let u = URL(fileURLWithPath: rest[0]), t = track(u), (from, to) = range(t, rest, 1)
    let idx = Array(t.frames(from: from, to: to))
    let before = idx.dropFirst().map { t.motions[$0].flatMap { $0.isJump ? nil : $0 } ?? .identity }
    let sb = VideoSteady.stability(Array(before)), jb = VideoSteady.jitter(Array(before), fps: t.fps)
    // the warped frames registered again: what a viewer of the output sees
    func measured(_ plan: VideoSteady.Plan?) -> (t: Double, r: Double, failed: Int, ms: Double, shake: Double, turn: Double, diff: Double) {
        typealias Sim = VideoSteady.Sim
        var prev: CVPixelBuffer?, ms: [Sim] = [], failed = 0, diffs: [Double] = []
        let t0 = now()
        frames(u, w: t.width, h: t.height, from: from, to: to) { b, ct in
            var img = CIImage(cvPixelBuffer: b)
            if let plan { img = VideoSteadyWarp.apply(img, plan, at: ct) }
            let out = buffer(t.width, t.height)
            ctx.render(img, to: out)
            if let prev {
                let hr = VNHomographicImageRegistrationRequest(targetedCVPixelBuffer: out, options: [:])
                let tr = VNTranslationalImageRegistrationRequest(targetedCVPixelBuffer: out, options: [:])
                var m: Sim?
                if (try? VNImageRequestHandler(cvPixelBuffer: prev, options: [:]).perform([hr, tr])) != nil {
                    var sim: Sim?, shift: (Double, Double)?
                    if let o = hr.results?.first as? VNImageHomographicAlignmentObservation {
                        let H = o.warpTransform
                        let rm = [H.columns.0.x, H.columns.1.x, H.columns.2.x, H.columns.0.y, H.columns.1.y, H.columns.2.y, H.columns.0.z, H.columns.1.z, H.columns.2.z].map(Double.init)
                        sim = VideoSteady.similarity(homography: rm, width: Double(t.width), height: Double(t.height))
                    }
                    if let o = tr.results?.first as? VNImageTranslationAlignmentObservation { shift = (Double(o.alignmentTransform.tx) / Double(t.width), Double(o.alignmentTransform.ty) / Double(t.width)) }
                    m = VideoSteady.choose(homography: sim, shift: shift)
                }
                if m == nil { failed += 1 }
                ms.append(m ?? .identity)
                // registration-free: mean absolute difference of the green channel between this frame and the last, centre 80 %
                CVPixelBufferLockBaseAddress(out, .readOnly); CVPixelBufferLockBaseAddress(prev, .readOnly)
                let a = CVPixelBufferGetBaseAddress(out)!.assumingMemoryBound(to: UInt8.self), p = CVPixelBufferGetBaseAddress(prev)!.assumingMemoryBound(to: UInt8.self)
                let ra = CVPixelBufferGetBytesPerRow(out), rp = CVPixelBufferGetBytesPerRow(prev)
                var d = 0, n = 0
                for y in stride(from: t.height / 10, to: t.height * 9 / 10, by: 2) { for x in stride(from: t.width / 10, to: t.width * 9 / 10, by: 2) { d += abs(Int(a[y * ra + x * 4 + 1]) - Int(p[y * rp + x * 4 + 1])); n += 1 } }
                CVPixelBufferUnlockBaseAddress(out, .readOnly); CVPixelBufferUnlockBaseAddress(prev, .readOnly)
                diffs.append(Double(d) / Double(max(1, n)))
            }
            prev = out
        }
        let s = VideoSteady.stability(ms), j = VideoSteady.jitter(ms, fps: t.fps)
        return (s.t, s.r, failed, (now() - t0) * 1000, j.shift, j.turn, diffs.reduce(0, +) / Double(max(1, diffs.count)))
    }
    let mb = measured(nil)
    var row: [String: Any] = ["clip": u.lastPathComponent, "from": r3(from), "to": r3(to), "frames": idx.count,
                              "off": ["cropping": 1, "distortion": 1, "stabilityT": r3(sb.t), "stabilityR": r3(sb.r), "stability": r3((sb.t + sb.r) / 2),
                                      "measuredT": r3(mb.t), "measuredR": r3(mb.r), "measured": r3((mb.t + mb.r) / 2),
                                      "shake%": r3(mb.shake), "turnDeg": r3(mb.turn), "measureFailed": mb.failed, "modelShake%": r3(jb.shift), "modelTurnDeg": r3(jb.turn), "frameDiff": r3(mb.diff)]]
    for mode in [VideoSteady.Mode.calm, .locked] {
        let t0 = now()
        guard let plan = VideoSteady.plan(t, from: from, to: to, mode: mode) else { continue }
        let planMs = (now() - t0) * 1000
        let warps = plan.corrections.map { VideoSteady.Sim(a: plan.zoom) * $0 }
        let cd = VideoSteady.cropDistort(warps)
        let sm = VideoSteady.steadyMotions(t, plan, from: from, to: to)
        let sa = VideoSteady.stability(sm), sj = VideoSteady.jitter(sm, fps: t.fps)
        let ma = measured(plan)
        row[mode.rawValue] = ["crop%": r3(plan.crop * 100), "zoom": r3(plan.zoom), "kept": r3(plan.kept), "unread": r3(plan.unread), "helps": plan.helps, "planMs": r3(planMs),
                              "cropping": r3(cd.cropping), "distortion": r3(cd.distortion),
                              "stabilityT": r3(sa.t), "stabilityR": r3(sa.r), "stability": r3((sa.t + sa.r) / 2),
                              "measuredT": r3(ma.t), "measuredR": r3(ma.r), "measured": r3((ma.t + ma.r) / 2), "measureFailed": ma.failed,
                              "shake%": r3(ma.shake), "turnDeg": r3(ma.turn), "modelShake%": r3(sj.shift), "modelTurnDeg": r3(sj.turn), "frameDiff": r3(ma.diff)]
    }
    emit(row)

case "side":
    let u = URL(fileURLWithPath: rest[0]), dir = URL(fileURLWithPath: rest[1])
    let mode = VideoSteady.Mode(token: rest.count > 2 ? rest[2] : "calm") ?? .calm
    let t = track(u), (from, to) = range(t, rest, 3)
    guard let plan = VideoSteady.plan(t, from: from, to: to, mode: mode) else { print("no plan"); exit(1) }
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let pw = 960, ph = 540, W = pw * 2, H = ph
    let outURL = dir.appendingPathComponent("\(u.deletingPathExtension().lastPathComponent)-off-vs-\(mode.rawValue).mov")
    try? FileManager.default.removeItem(at: outURL)
    let wr = try! AVAssetWriter(outputURL: outURL, fileType: .mov)
    let inp = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H,
                                                                      AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 16_000_000]])
    inp.expectsMediaDataInRealTime = false
    let ad = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: inp, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                                                                                                        kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
    wr.add(inp); wr.startWriting(); wr.startSession(atSourceTime: .zero)
    func label(_ s: String) -> CIImage {
        let f = CIFilter(name: "CITextImageGenerator")!
        f.setValue(s, forKey: "inputText"); f.setValue("HelveticaNeue-Medium", forKey: "inputFontName"); f.setValue(22, forKey: "inputFontSize"); f.setValue(2, forKey: "inputScaleFactor")
        return f.outputImage!.transformed(by: CGAffineTransform(scaleX: 0.5, y: 0.5))
    }
    let la = label("Off"), lb = label("Steady: \(mode.rawValue.capitalized) · crop \(Int((plan.crop * 100).rounded())) %")
    var n = 0
    frames(u, w: pw, h: ph, from: from, to: to) { b, ct in
        let img = CIImage(cvPixelBuffer: b)
        let st = VideoSteadyWarp.apply(img, plan, at: ct)
        var out = img.composited(over: st.transformed(by: CGAffineTransform(translationX: CGFloat(pw), y: 0)))
        out = la.transformed(by: CGAffineTransform(translationX: 16, y: 14)).composited(over: out)
        out = lb.transformed(by: CGAffineTransform(translationX: CGFloat(pw + 16), y: 14)).composited(over: out)
        out = CIImage(color: CIColor(red: 0.12, green: 0.12, blue: 0.11)).cropped(to: CGRect(x: pw - 2, y: 0, width: 4, height: ph)).composited(over: out)
        var pb: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, ad.pixelBufferPool!, &pb)
        ctx.render(out.cropped(to: CGRect(x: 0, y: 0, width: W, height: H)), to: pb!)
        while !inp.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.002) }
        ad.append(pb!, withPresentationTime: CMTime(seconds: ct - from, preferredTimescale: 600_000))
        n += 1
    }
    inp.markAsFinished()
    let sem = DispatchSemaphore(value: 0)
    wr.finishWriting { sem.signal() }
    sem.wait()
    emit(["step": "side", "out": outURL.path, "frames": n, "mode": mode.rawValue, "crop%": r3(plan.crop * 100), "status": wr.status.rawValue])

case "render":
    // The warp and the fit at canvas size from source-size frames (what the canvas does at rest and while playing),
    // GPU-complete time per frame, Off against Calm.
    let u = URL(fileURLWithPath: rest[0]), t = track(u)
    let cw = rest.count > 1 ? Int(rest[1]) ?? 1920 : 1920, ch = cw * 9 / 16, nmax = rest.count > 2 ? Int(rest[2]) ?? 120 : 120
    let dev = MTLCreateSystemDefaultDevice()!, q = dev.makeCommandQueue()!
    let mctx = CIContext(mtlDevice: dev, options: [.cacheIntermediates: false, .workingFormat: CIFormat.RGBAh])
    let td = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: cw, height: ch, mipmapped: false)
    td.usage = [.renderTarget, .shaderWrite, .shaderRead]; td.storageMode = .private
    let tex = dev.makeTexture(descriptor: td)!
    let (from, to) = (0.0, min((t.times.last ?? 0), Double(nmax) / t.fps + 0.5))
    let plan = VideoSteady.plan(t, from: from, to: to, mode: .calm)!
    let asset = AVURLAsset(url: u)
    let sem = DispatchSemaphore(value: 0)
    nonisolated(unsafe) var tr: AVAssetTrack?, nat = CGSize.zero
    Task.detached { tr = try? await asset.loadTracks(withMediaType: .video).first; nat = (try? await tr?.load(.naturalSize)) ?? .zero; sem.signal() }
    sem.wait()
    // source-size frames, 10-bit 4:2:0 like the engine's lanes, held in memory
    var srcs: [(CVPixelBuffer, Double)] = []
    frames(u, w: Int(nat.width), h: Int(nat.height), from: from, to: to) { b, ct in if srcs.count < nmax, let c = VideoSteadyStore.copy(b) { srcs.append((c, ct)) } }
    var res: [String: Any] = ["clip": u.lastPathComponent, "canvas": "\(cw)x\(ch)", "source": "\(Int(nat.width))x\(Int(nat.height))", "frames": srcs.count]
    // off; calm as the app draws it; calm without the edge clamp; calm drawn after the fit (at canvas size)
    for variant in ["off", "calm", "calm-noclamp", "calm-fit"] {
        var cpu: [Double] = [], gpu: [Double] = []
        for (i, (b, ct)) in srcs.enumerated() {
            let t0 = now()
            var img = CIImage(cvPixelBuffer: b)
            if variant == "calm" { img = VideoSteadyWarp.apply(img, plan, at: ct) }
            if variant == "calm-noclamp" {
                let e = img.extent, p = plan.warp(at: ct).pixels(width: Double(e.width), height: Double(e.height))
                img = img.transformed(by: CGAffineTransform(a: p.a, b: p.b, c: p.c, d: p.d, tx: p.tx, ty: p.ty)).cropped(to: e)
            }
            let e = img.extent, s = min(Double(cw) / e.width, Double(ch) / e.height)
            img = img.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY).scaledBy(x: s, y: s))
            if variant == "calm-fit" { img = VideoSteadyWarp.apply(img, plan, at: ct) }
            let cb = q.makeCommandBuffer()!
            let dst = CIRenderDestination(mtlTexture: tex, commandBuffer: cb)
            _ = try? mctx.startTask(toRender: img, to: dst)
            cb.commit(); cb.waitUntilScheduled()
            let t1 = now()
            cb.waitUntilCompleted()
            if i >= 5 { cpu.append((t1 - t0) * 1000); gpu.append((now() - t0) * 1000) }
        }
        res[variant] = ["encodeP95Ms": pct(cpu, 0.95), "completeP50Ms": pct(gpu, 0.5), "completeP95Ms": pct(gpu, 0.95)]
    }
    emit(res)

case "path":
    // per frame: the camera's pose (shift % of width, turn °) and the zoom its full Calm correction would need
    let u = URL(fileURLWithPath: rest[0]), t = track(u), (from, to) = range(t, rest, 1)
    let r = t.frames(from: from, to: to), C = VideoSteady.poses(t, r)
    let s = VideoSteady.calmSigma * t.fps
    let X = VideoSteady.smoothLinear(C.map(\.tx), sigma: s), Y = VideoSteady.smoothLinear(C.map(\.ty), sigma: s), A = VideoSteady.smoothLinear(VideoSteady.unwrap(C.map(\.turn)), sigma: s)
    for i in stride(from: 0, to: C.count, by: 6) {
        let q = VideoSteady.Sim(x: X[i], y: Y[i], turn: A[i], logScale: C[i].logScale)
        let z = VideoSteady.zoomNeeded(q.inverse * C[i], aspect: t.aspect)
        print(String(format: "%6.2f  x %6.2f y %6.2f a %6.2f | sx %6.2f sy %6.2f sa %6.2f | z %.3f", t.times[r.lowerBound + i], C[i].tx * 100, C[i].ty * 100, C[i].turn * 180 / .pi, X[i] * 100, Y[i] * 100, A[i] * 180 / .pi, z))
    }

case "gyro":
    // gyro <clip>: the camera's turn per frame (gyro, its own x, y, z) against Vision's registration of the same frames;
    // per Vision term the gyro axis that explains it, its sign and gain (shift: the focal length in widths), at lags −1…1.
    let u = URL(fileURLWithPath: rest[0])
    guard let g = gyroTrack(u) else { print("no gyro"); exit(1) }
    // the raw turns, again (the track holds them as motions on the default axes)
    let fh = try! FileHandle(forReadingFrom: u)
    let smp = VideoGyro.samples(in: fh)!
    var fr: [VideoGyro.Frame] = []
    for i in smp.times.indices.prefix(g.times.count) {
        try! fh.seek(toOffset: smp.offsets[i]); fr.append(VideoGyro.parse([UInt8](try! fh.read(upToCount: smp.sizes[i])!))!)
    }
    let turns = VideoGyro.turns(fr), f35 = fr.first?.focal35 ?? 0
    var vs = store.track(u)
    if vs == nil {
        let t0 = now(); vs = try! VideoSteadyStore.read(u)
        try? FileManager.default.createDirectory(at: storeDir, withIntermediateDirectories: true)
        try? vs!.text.write(to: storeDir.appendingPathComponent(VideoSteadyStore.key(u) + ".txt"), atomically: true, encoding: .utf8)
        emit(["step": "read-vision", "frames": vs!.times.count, "ms": ((now() - t0) * 1000).rounded()])
    }
    let v = vs!, n = min(v.times.count, turns.count)
    let fw = VideoGyro.focalWidths(focal35: f35, aspect: v.aspect)
    var out: [String: Any] = ["clip": u.lastPathComponent, "frames": n, "focal35": f35, "focalWidths": r3(fw), "visionRead": v.motions.prefix(n).filter { $0 != nil }.count]
    for (name, get) in [("tx", { (m: VideoSteady.Sim) in m.tx }), ("ty", { (m: VideoSteady.Sim) in m.ty }), ("turn", { (m: VideoSteady.Sim) in m.turn })] {
        var best: [String: Any] = [:], bestR = 0.0
        for lag in -1...1 { for axis in 0..<3 {
            var xs: [Double] = [], ys: [Double] = []
            for i in 1..<n { let j = i + lag; guard j >= 0, j < n, let m = v.motions[i], !m.isJump else { continue }; xs.append(turns[j][axis]); ys.append(get(m)) }
            guard xs.count > 10 else { continue }
            let mx = xs.reduce(0, +) / Double(xs.count), my = ys.reduce(0, +) / Double(ys.count)
            var sxy = 0.0, sxx = 0.0, syy = 0.0
            for k in xs.indices { sxy += (xs[k] - mx) * (ys[k] - my); sxx += (xs[k] - mx) * (xs[k] - mx); syy += (ys[k] - my) * (ys[k] - my) }
            let r = sxy / max(1e-30, (sxx * syy).squareRoot())
            if abs(r) > abs(bestR) { bestR = r; best = ["axis": axis, "lag": lag, "r": r3(r), "gain": r3(sxy / max(1e-30, sxx)), "pairs": xs.count] }
        } }
        out[name] = best
        // every axis at lag 0: r, and the slope corrected for the gyro's own noise (OLS / |r|)
        var row: [String] = []
        for axis in 0..<3 {
            var xs: [Double] = [], ys: [Double] = []
            for i in 1..<n { guard let m = v.motions[i], !m.isJump else { continue }; xs.append(turns[i][axis]); ys.append(get(m)) }
            let mx = xs.reduce(0, +) / Double(max(1, xs.count)), my = ys.reduce(0, +) / Double(max(1, ys.count))
            var sxy = 0.0, sxx = 0.0, syy = 0.0
            for k in xs.indices { sxy += (xs[k] - mx) * (ys[k] - my); sxx += (xs[k] - mx) * (xs[k] - mx); syy += (ys[k] - my) * (ys[k] - my) }
            let r = sxy / max(1e-30, (sxx * syy).squareRoot())
            row.append("a\(axis) r \(r3(r)) slope \(r3(sxy / max(1e-30, sxx) / max(1e-9, abs(r))))")
        }
        out[name + "Lag0"] = row
    }
    emit(out)

case "selfcheck":
    // A frame warped by a known similarity through VideoSteadyWarp, registered back the reader's way: the motion found
    // must be the warp's inverse (frame i's points onto frame i − 1's, the warped frame being frame i).
    let u = URL(fileURLWithPath: rest[0])
    var got: CVPixelBuffer?
    frames(u, w: 480, h: 270, from: 2, to: 2.2) { b, _ in if got == nil { got = VideoSteadyStore.copy(b) } }
    let base = got!
    for (i, w) in [VideoSteady.Sim(x: 0.02, y: 0, turn: 0, logScale: 0), VideoSteady.Sim(x: 0, y: 0.015, turn: 0, logScale: 0),
                   VideoSteady.Sim(x: 0, y: 0, turn: 1.5 * .pi / 180, logScale: 0), VideoSteady.Sim(x: 0.01, y: -0.01, turn: -1 * .pi / 180, logScale: 0.03)].enumerated() {
        let plan = VideoSteady.Plan(mode: .calm, times: [0], corrections: [w], zoom: 1, aspect: 270.0 / 480, kept: 1)
        let out = buffer(480, 270)
        ctx.render(VideoSteadyWarp.apply(CIImage(cvPixelBuffer: base), plan, at: 0), to: out)
        let req = VNHomographicImageRegistrationRequest(targetedCVPixelBuffer: out, options: [:])
        try! VNImageRequestHandler(cvPixelBuffer: base, options: [:]).perform([req])
        let H = (req.results!.first as! VNImageHomographicAlignmentObservation).warpTransform
        let rm = [H.columns.0.x, H.columns.1.x, H.columns.2.x, H.columns.0.y, H.columns.1.y, H.columns.2.y, H.columns.0.z, H.columns.1.z, H.columns.2.z].map(Double.init)
        let m = VideoSteady.similarity(homography: rm, width: 480, height: 270)!
        let inv = w.inverse
        emit(["case": i, "want": [r3(inv.tx), r3(inv.ty), r3(inv.turn * 180 / .pi), r3(inv.logScale)], "got": [r3(m.tx), r3(m.ty), r3(m.turn * 180 / .pi), r3(m.logScale)]])
    }

default:
    print("unknown \(cmd)"); exit(2)
}
