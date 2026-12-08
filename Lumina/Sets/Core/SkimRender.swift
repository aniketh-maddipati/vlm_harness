import AVFoundation
import CoreImage
import Foundation

/// Skim's `lumina.video.render`: the Reel rendered by the Mac into one movie, the master. The shots are laid end to end
/// on one picture track and one sound track (AVMutableComposition), each drawn through the colour cube of its look
/// (the page's lkCube: camera base, film, the clip's own, and the log preview) by `SkimReelCompositor`, upright and
/// fitted into the reel's frame; the clips' sound and the music are mixed by the volumes the page worked out
/// (`SkimRenderPlan.Key`, straight lines between them). HEVC at the size of the largest clip, at the rate most of the
/// reel was shot at, written as a new file into the Save to folder, never over one and never on a card, then opened again
/// to check it is the reel's length. The clips are only read.
nonisolated enum SkimRender {
    struct Failed: Error { var why: String }

    /// What a shot carries besides its clip (2026-12-02): the followed frames of the track that is its inside look's shape
    /// (the bridge reads them out of `SkimTracker` by the plan's id), and the Remove patch over it.
    struct Extras: Sendable {
        var matte: [SkimFollow.Sample]?
        var patch: URL?
    }

    /// One composition for the plan: the clips at `urls` (one per shot), their extras, the music at `music`.
    static func compose(_ p: SkimRenderPlan.Plan, urls: [URL], extras: [Extras] = [], music: URL?) async throws -> (AVMutableComposition, AVMutableVideoComposition, AVMutableAudioMix) {
        let comp = AVMutableComposition(), ts: CMTimeScale = 60000
        guard let vt = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
              let at = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) else { throw Failed(why: "The reel couldn’t be put together.") }
        var assets = [URL: AVURLAsset](), cursor = CMTime.zero, made = [SkimReelInstruction](), sizes = [(w: Double, h: Double)](), rates = [(fps: Double, length: Double)]()
        // the patches' own picture track, made when the first shot has one; empty where a shot has none
        var pt: AVMutableCompositionTrack?
        for (i, (s, url)) in zip(p.shots, urls).enumerated() {
            let asset = assets[url] ?? AVURLAsset(url: url); assets[url] = asset
            guard let v = try await asset.loadTracks(withMediaType: .video).first else { throw Failed(why: "\(url.lastPathComponent) has no picture.") }
            let (nat, tf, fps, range) = try await v.load(.naturalSize, .preferredTransform, .nominalFrameRate, .timeRange)
            // Speed: `length × speed` of the clip is laid down, then stretched (or squeezed) to `length` on the reel,
            // on every track it went into; the picture's own times (the shape, Steady) follow through `speed`.
            let start = CMTime(seconds: s.from, preferredTimescale: ts), end = CMTimeMinimum(range.end, start + CMTime(seconds: s.length * s.speed, preferredTimescale: ts))
            guard end > start else { throw Failed(why: "A shot of \(url.lastPathComponent) is past the clip’s end.") }
            let r = CMTimeRange(start: start, end: end)
            let film = s.speed == 1 ? r.duration : CMTimeMultiplyByFloat64(r.duration, multiplier: 1 / s.speed)
            try vt.insertTimeRange(r, of: v, at: cursor)
            if s.speed != 1 { vt.scaleTimeRange(CMTimeRange(start: cursor, duration: r.duration), toDuration: film) }
            if let a = try await asset.loadTracks(withMediaType: .audio).first, (try? at.insertTimeRange(r, of: a, at: cursor)) != nil, s.speed != 1 {
                at.scaleTimeRange(CMTimeRange(start: cursor, duration: r.duration), toDuration: film)
            }
            let cube = s.cube.map { p.cubes[$0] }
            let x = i < extras.count ? extras[i] : Extras()
            // Healing: the patch's frames over the clip's, the same stretch of time (a patch runs the clip's length from 0).
            var patchTrack: CMPersistentTrackID?
            if let pu = x.patch {
                let pa = assets[pu] ?? AVURLAsset(url: pu); assets[pu] = pa
                guard let pv = try await pa.loadTracks(withMediaType: .video).first else { throw Failed(why: "\(pu.lastPathComponent) has no picture.") }
                let pr = try await pv.load(.timeRange), pend = CMTimeMinimum(pr.end, end)
                if pend > start {
                    if pt == nil { pt = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) }
                    guard let pt else { throw Failed(why: "The reel couldn’t be put together.") }
                    try pt.insertTimeRange(CMTimeRange(start: start, end: pend), of: pv, at: cursor); patchTrack = pt.trackID
                    if s.speed != 1 { pt.scaleTimeRange(CMTimeRange(start: cursor, duration: pend - start), toDuration: CMTimeMultiplyByFloat64(pend - start, multiplier: 1 / s.speed)) }
                }
            }
            let inside = s.inside.map { p.cubes[$0] }, matte = inside == nil ? nil : x.matte
            // Steady: the shot's plan from the same store and the same numbers the canvas uses (the clip read first if needed)
            var steady: VideoSteady.Plan?
            if let m = VideoSteady.Mode(token: s.steady), m != .off {
                steady = try await VideoSteadyStore.shared.planWhenRead(url, from: s.from, to: s.from + r.duration.seconds, mode: m)
            }
            made.append(SkimReelInstruction(range: CMTimeRange(start: cursor, duration: film), track: vt.trackID, transform: tf, natural: nat, cube: cube,
                                            inside: matte == nil ? nil : inside, matte: matte, from: s.from, edge: (s.grow, s.soft), patch: patchTrack, steady: steady, speed: s.speed))
            let up = nat.applying(tf); sizes.append((abs(up.width), abs(up.height))); rates.append((SkimRenderPlan.playedRate(fps: Double(fps), speed: s.speed), film.seconds))
            cursor = cursor + film
        }
        let size = SkimRenderPlan.size(sizes), fl = SkimRenderPlan.frameLength(SkimRenderPlan.rate(rates))
        let vc = AVMutableVideoComposition()
        vc.customVideoCompositorClass = SkimReelCompositor.self
        vc.instructions = made
        vc.renderSize = CGSize(width: size.w, height: size.h)
        vc.frameDuration = CMTime(value: fl.0, timescale: fl.1)
        vc.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2; vc.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2; vc.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
        var params = [AVMutableAudioMixInputParameters]()
        // A reel of clips with no sound has an empty sound track, which the export refuses (−11838): leave it out.
        if at.segments.isEmpty { comp.removeTrack(at) } else { let clip = AVMutableAudioMixInputParameters(track: at); ramp(clip, p.clipGain); params.append(clip) }
        // The song's asset is held until its sound is in: a track whose asset is gone can't be inserted (−12780).
        let song = music.map { AVURLAsset(url: $0) }
        if let song, let ma = try await song.loadTracks(withMediaType: .audio).first, let mt = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) {
            let mr = try await ma.load(.timeRange), from = mr.start + CMTime(seconds: p.musicFrom, preferredTimescale: ts)
            let len = CMTimeMinimum(mr.end - from, cursor)
            if len > .zero { try withExtendedLifetime(song) { try mt.insertTimeRange(CMTimeRange(start: from, duration: len), of: ma, at: .zero) } }
            let m = AVMutableAudioMixInputParameters(track: mt); ramp(m, p.musicGain); params.append(m)
        }
        let mix = AVMutableAudioMix(); mix.inputParameters = params
        return (comp, vc, mix)
    }

    /// The volume through the keys: held at the first, straight lines between them.
    static func ramp(_ m: AVMutableAudioMixInputParameters, _ keys: [SkimRenderPlan.Key]) {
        guard let first = keys.first else { return }
        m.setVolume(first.v, at: .zero)
        for (a, b) in zip(keys, keys.dropFirst()) where b.t > a.t {
            m.setVolumeRamp(fromStartVolume: a.v, toEndVolume: b.v, timeRange: CMTimeRange(start: CMTime(seconds: a.t, preferredTimescale: 60000), end: CMTime(seconds: b.t, preferredTimescale: 60000)))
        }
    }

    /// Renders into `to`, reporting how far along (0…1). Removes the file and throws when it fails or reads back wrong.
    static func write(_ p: SkimRenderPlan.Plan, urls: [URL], extras: [Extras] = [], music: URL?, to: URL, progress: @escaping @Sendable (Double) -> Void, session: @escaping @Sendable (AVAssetExportSession) -> Void) async throws {
        let (comp, vc, mix) = try await compose(p, urls: urls, extras: extras, music: music)
        var last: Error?
        for preset in [AVAssetExportPresetHEVCHighestQuality, AVAssetExportPresetHighestQuality] {
            guard let ex = AVAssetExportSession(asset: comp, presetName: preset) else { continue }
            ex.videoComposition = vc; ex.audioMix = mix; session(ex)
            let watch = Task { for await s in ex.states(updateInterval: 0.25) { if case .exporting(let pr) = s { progress(pr.fractionCompleted) } } }
            defer { watch.cancel() }
            do { try await ex.export(to: to, as: .mov); last = nil; break } catch {
                last = error; try? FileManager.default.removeItem(at: to)
                if Task.isCancelled || (error as NSError).code == NSUserCancelledError || (error as NSError).code == AVError.operationCancelled.rawValue { throw CancellationError() }
            }
        }
        if let last { throw last }
        let back = AVURLAsset(url: to), len = try await back.load(.duration).seconds
        guard try await back.loadTracks(withMediaType: .video).count == 1, abs(len - p.length) <= 0.5 + p.length * 0.002 else {
            try? FileManager.default.removeItem(at: to); throw Failed(why: "The reel did not read back as rendered, so it was removed.")
        }
    }
}

/// One shot's stretch of the reel: which track, how its frames stand (the clip's own transform), the cube of its look, the
/// cube and followed outlines of the look inside its shape, and the track of the Remove patch over it.
nonisolated final class SkimReelInstruction: NSObject, AVVideoCompositionInstructionProtocol, @unchecked Sendable {
    let timeRange: CMTimeRange
    let enablePostProcessing = false
    let containsTweening = true
    let requiredSourceTrackIDs: [NSValue]?
    let passthroughTrackID: CMPersistentTrackID = kCMPersistentTrackID_Invalid
    let track: CMPersistentTrackID
    let orientation: CGImagePropertyOrientation
    /// RGBA float cube data for CIColorCubeWithColorSpace, and its size; nil: no cube.
    let cube: (Data, Int)?
    /// The cube inside the shape, the followed frames that are the shape (in the clip's own time, as the tracker read it,
    /// before the clip's transform), the clip time the shot starts at, and the shape's edge.
    let inside: (Data, Int)?
    let matte: [SkimFollow.Sample]?
    let from: Double
    /// Clip seconds for each second of the reel (`SkimRenderPlan.Shot.speed`).
    let speed: Double
    let edge: (grow: Double, soft: Double)
    /// The patch's track, or invalid: none.
    let patch: CMPersistentTrackID
    /// Steady's plan for the shot, or nil: drawn as shot.
    let steady: VideoSteady.Plan?
    /// The last mask drawn, by its followed frame, so a run of frames on one followed frame rasterises it once.
    private let lock = NSLock()
    private var last: (index: Int, mask: CIImage)?

    static func rgba(_ c: SkimRenderPlan.Cube) -> (Data, Int) {
        var rgba = [Float](); rgba.reserveCapacity(c.size * c.size * c.size * 4)
        for i in stride(from: 0, to: c.data.count, by: 3) { rgba.append(c.data[i]); rgba.append(c.data[i + 1]); rgba.append(c.data[i + 2]); rgba.append(1) }
        return (rgba.withUnsafeBufferPointer { Data(buffer: $0) }, c.size)
    }

    init(range: CMTimeRange, track: CMPersistentTrackID, transform t: CGAffineTransform, natural: CGSize, cube c: SkimRenderPlan.Cube?,
         inside i: SkimRenderPlan.Cube? = nil, matte: [SkimFollow.Sample]? = nil, from: Double = 0, edge: (grow: Double, soft: Double) = (0, 0), patch: CMPersistentTrackID? = nil,
         steady: VideoSteady.Plan? = nil, speed: Double = 1) {
        self.steady = steady; self.speed = speed
        timeRange = range; self.track = track
        var need = [NSNumber(value: track)]; if let patch { need.append(NSNumber(value: patch)) }; requiredSourceTrackIDs = need
        orientation = t.b > 0.5 && t.c < -0.5 ? .right : t.b < -0.5 && t.c > 0.5 ? .left : t.a < -0.5 && t.d < -0.5 ? .down : .up
        cube = c.map(Self.rgba); inside = i.map(Self.rgba); self.matte = matte; self.from = from; self.edge = edge; self.patch = patch ?? kCMPersistentTrackID_Invalid
    }

    /// The mask of the shape for the frame at composition time `t`, the size of the clip's own frame `w × h`: the nearest
    /// followed outline (`SkimRenderPlan.matteAt`), rasterised at `SkimRenderPlan.maskSize`, edged and feathered, then
    /// scaled to the frame. Nil: no shape in this frame.
    /// The clip's own time shown at composition time `t`.
    func clipTime(at t: CMTime) -> Double { from + (t - timeRange.start).seconds * speed }

    func mask(at t: CMTime, width w: CGFloat, height h: CGFloat) -> CIImage? {
        guard let s = matte, let i = SkimRenderPlan.matteAt(clipTime(at: t), in: s) else { return nil }
        lock.lock(); defer { lock.unlock() }
        if let last, last.index == i { return last.mask }
        let size = SkimRenderPlan.maskSize(width: Int(w.rounded()), height: Int(h.rounded())), long = Double(max(size.width, size.height))
        let plane = SkimFollow.edged(LookMasks.raster(s[i].outline, width: size.width, height: size.height, samples: 2, feather: SkimRenderPlan.insideFeather),
                                     grow: Int((edge.grow * long).rounded()), soft: Int((edge.soft * long).rounded()))
        let data = plane.values.withUnsafeBufferPointer { Data(buffer: $0) }
        let m = CIImage(bitmapData: data, bytesPerRow: size.width * 4, size: CGSize(width: size.width, height: size.height), format: .Lf, colorSpace: nil)
            .transformed(by: CGAffineTransform(scaleX: w / CGFloat(size.width), y: h / CGFloat(size.height)))
        last = (i, m)
        return m
    }
}

/// Draws each frame of the reel: the clip's frame with its Remove patch over it, through its cube (in Rec.709's own
/// encoding, where the page measured the cube) and, inside the followed shape, through the inside cube, mixed by the
/// shape's feathered mask; then upright and fitted into the reel's frame on black.
nonisolated final class SkimReelCompositor: NSObject, AVVideoCompositing, @unchecked Sendable {
    private let ctx = CIContext(options: [.cacheIntermediates: false])
    private let rec709 = CGColorSpace(name: CGColorSpace.itur_709)!
    let sourcePixelBufferAttributes: [String: any Sendable]? = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    let requiredPixelBufferAttributesForRenderContext: [String: any Sendable] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]

    func renderContextChanged(_ newRenderContext: AVVideoCompositionRenderContext) {}

    private func cubed(_ img: CIImage, _ cube: (Data, Int)?) -> CIImage {
        guard let (data, n) = cube, let f = CIFilter(name: "CIColorCubeWithColorSpace") else { return img }
        f.setValue(img, forKey: kCIInputImageKey); f.setValue(n, forKey: "inputCubeDimension"); f.setValue(data, forKey: "inputCubeData"); f.setValue(rec709, forKey: "inputColorSpace")
        return f.outputImage ?? img
    }

    func startRequest(_ r: AVAsynchronousVideoCompositionRequest) {
        guard let ins = r.videoCompositionInstruction as? SkimReelInstruction, let src = r.sourceFrame(byTrackID: ins.track), let out = r.renderContext.newPixelBuffer() else {
            r.finish(with: NSError(domain: "Lumina.SkimRender", code: 1, userInfo: [NSLocalizedDescriptionKey: "A frame of the reel could not be read."])); return
        }
        var img = CIImage(cvPixelBuffer: src)
        // Healing: the patch (the clip's own pixels from frames where the shape is not, straight alpha inside the shape) over
        // the frame, before the look, so the look grades the healed picture as one.
        if ins.patch != kCMPersistentTrackID_Invalid, let pb = r.sourceFrame(byTrackID: ins.patch) {
            var patch = CIImage(cvPixelBuffer: pb).premultiplyingAlpha()
            if patch.extent.size != img.extent.size { patch = patch.transformed(by: CGAffineTransform(scaleX: img.extent.width / patch.extent.width, y: img.extent.height / patch.extent.height)) }
            img = patch.composited(over: img)
        }
        let outside = cubed(img, ins.cube)
        if let inside = ins.inside, let mask = ins.mask(at: r.compositionTime, width: img.extent.width, height: img.extent.height), let f = CIFilter(name: "CIBlendWithMask") {
            f.setValue(cubed(img, inside), forKey: kCIInputImageKey); f.setValue(outside, forKey: kCIInputBackgroundImageKey); f.setValue(mask, forKey: kCIInputMaskImageKey)
            img = (f.outputImage ?? outside).cropped(to: img.extent)
        } else { img = outside }
        // Steady: the same warp as the canvas, on the frame as stored (before its turn); the look is per pixel, so warping
        // after it draws what the canvas draws warping before it.
        if let plan = ins.steady { img = VideoSteadyWarp.apply(img, plan, at: ins.clipTime(at: r.compositionTime)) }
        img = img.oriented(ins.orientation)
        img = img.transformed(by: CGAffineTransform(translationX: -img.extent.minX, y: -img.extent.minY))
        let W = r.renderContext.size.width, H = r.renderContext.size.height
        let k = SkimRenderPlan.fit(w: img.extent.width, h: img.extent.height, W: W, H: H)
        img = img.transformed(by: CGAffineTransform(scaleX: k.scale, y: k.scale).concatenating(CGAffineTransform(translationX: k.x, y: k.y)))
        let frame = CGRect(x: 0, y: 0, width: W, height: H)
        img = img.cropped(to: frame).composited(over: CIImage(color: .black).cropped(to: frame))
        ctx.render(img, to: out, bounds: frame, colorSpace: rec709)
        r.finish(withComposedVideoFrame: out)
    }
}

/// The renders under way and done, by the page's id: how far along, and the file or why not. Polled by the page.
@MainActor final class SkimRenders {
    static let shared = SkimRenders()
    private struct Job { var state = "run"; var progress = 0.0; var path = ""; var why = ""; var task: Task<Void, Never>?; var session: AVAssetExportSession? }
    private var jobs: [String: Job] = [:]

    func start(id: String, plan: SkimRenderPlan.Plan, urls: [URL], extras: [SkimRender.Extras] = [], music: URL?, into dir: URL, scoped: Bool, done: @escaping @MainActor (String) -> Void) -> [String: Any] {
        if let j = jobs[id], j.state == "run" { return ["ok": false, "why": "That reel is already rendering."] }
        guard let to = SkimExport.free(in: dir, name: plan.name) else { if scoped { dir.stopAccessingSecurityScopedResource() }; return ["ok": false, "why": "Too many files with that name in the folder."] }
        jobs[id] = Job()
        jobs[id]?.task = Task.detached(priority: .userInitiated) {
            var state = "done", why = ""
            do {
                try await SkimRender.write(plan, urls: urls, extras: extras, music: music, to: to,
                                           progress: { p in Task { @MainActor in SkimRenders.shared.jobs[id]?.progress = p } },
                                           session: { s in nonisolated(unsafe) let s = s; Task { @MainActor in SkimRenders.shared.jobs[id]?.session = s } })
            } catch is CancellationError { state = "stopped" } catch let e as SkimRender.Failed { state = "failed"; why = e.why } catch {
                state = "failed"; why = (error as NSError).code == NSFileWriteOutOfSpaceError ? "The drive is full." : "The reel couldn’t be rendered: \((error as NSError).localizedDescription)"
            }
            if let music { try? FileManager.default.removeItem(at: music) }
            if scoped { dir.stopAccessingSecurityScopedResource() }
            await MainActor.run { [state, why] in
                guard var j = SkimRenders.shared.jobs[id] else { return }
                j.state = state; j.why = why; j.progress = state == "done" ? 1 : j.progress; j.path = state == "done" ? to.path : ""; j.session = nil; j.task = nil
                SkimRenders.shared.jobs[id] = j; if state == "done" { done(to.path) }
            }
        }
        return ["ok": true, "id": id, "name": to.lastPathComponent]
    }

    func poll(_ id: String) -> [String: Any]? {
        guard let j = jobs[id] else { return nil }
        var o: [String: Any] = ["state": j.state, "progress": j.progress]
        if j.state == "done" { o["path"] = j.path; o["name"] = (j.path as NSString).lastPathComponent; o["folder"] = (j.path as NSString).deletingLastPathComponent }
        if !j.why.isEmpty { o["why"] = j.why }
        return o
    }

    func stop(_ id: String) { guard let j = jobs[id], j.state == "run" else { return }; j.session?.cancelExport(); j.task?.cancel() }
}
