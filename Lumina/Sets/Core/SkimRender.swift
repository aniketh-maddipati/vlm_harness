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

    /// One composition for the plan: the clips at `urls` (one per shot), the music at `music`.
    static func compose(_ p: SkimRenderPlan.Plan, urls: [URL], music: URL?) async throws -> (AVMutableComposition, AVMutableVideoComposition, AVMutableAudioMix) {
        let comp = AVMutableComposition(), ts: CMTimeScale = 60000
        guard let vt = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
              let at = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) else { throw Failed(why: "The reel couldn’t be put together.") }
        var assets = [URL: AVURLAsset](), cursor = CMTime.zero, made = [SkimReelInstruction](), sizes = [(w: Double, h: Double)](), rates = [(fps: Double, length: Double)]()
        for (s, url) in zip(p.shots, urls) {
            let asset = assets[url] ?? AVURLAsset(url: url); assets[url] = asset
            guard let v = try await asset.loadTracks(withMediaType: .video).first else { throw Failed(why: "\(url.lastPathComponent) has no picture.") }
            let (nat, tf, fps, range) = try await v.load(.naturalSize, .preferredTransform, .nominalFrameRate, .timeRange)
            let start = CMTime(seconds: s.from, preferredTimescale: ts), end = CMTimeMinimum(range.end, start + CMTime(seconds: s.length, preferredTimescale: ts))
            guard end > start else { throw Failed(why: "A shot of \(url.lastPathComponent) is past the clip’s end.") }
            let r = CMTimeRange(start: start, end: end)
            try vt.insertTimeRange(r, of: v, at: cursor)
            if let a = try await asset.loadTracks(withMediaType: .audio).first { try? at.insertTimeRange(r, of: a, at: cursor) }
            let cube = s.cube.map { p.cubes[$0] }
            made.append(SkimReelInstruction(range: CMTimeRange(start: cursor, duration: r.duration), track: vt.trackID, transform: tf, natural: nat, cube: cube))
            let up = nat.applying(tf); sizes.append((abs(up.width), abs(up.height))); rates.append((Double(fps), r.duration.seconds))
            cursor = cursor + r.duration
        }
        let size = SkimRenderPlan.size(sizes), fl = SkimRenderPlan.frameLength(SkimRenderPlan.rate(rates))
        let vc = AVMutableVideoComposition()
        vc.customVideoCompositorClass = SkimReelCompositor.self
        vc.instructions = made
        vc.renderSize = CGSize(width: size.w, height: size.h)
        vc.frameDuration = CMTime(value: fl.0, timescale: fl.1)
        vc.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2; vc.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2; vc.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
        var params = [AVMutableAudioMixInputParameters]()
        let clip = AVMutableAudioMixInputParameters(track: at); ramp(clip, p.clipGain); params.append(clip)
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
    static func write(_ p: SkimRenderPlan.Plan, urls: [URL], music: URL?, to: URL, progress: @escaping @Sendable (Double) -> Void, session: @escaping @Sendable (AVAssetExportSession) -> Void) async throws {
        let (comp, vc, mix) = try await compose(p, urls: urls, music: music)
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

/// One shot's stretch of the reel: which track, how its frames stand (the clip's own transform) and the cube of its look.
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

    init(range: CMTimeRange, track: CMPersistentTrackID, transform t: CGAffineTransform, natural: CGSize, cube c: SkimRenderPlan.Cube?) {
        timeRange = range; self.track = track; requiredSourceTrackIDs = [NSNumber(value: track)]
        orientation = t.b > 0.5 && t.c < -0.5 ? .right : t.b < -0.5 && t.c > 0.5 ? .left : t.a < -0.5 && t.d < -0.5 ? .down : .up
        if let c {
            var rgba = [Float](); rgba.reserveCapacity(c.size * c.size * c.size * 4)
            for i in stride(from: 0, to: c.data.count, by: 3) { rgba.append(c.data[i]); rgba.append(c.data[i + 1]); rgba.append(c.data[i + 2]); rgba.append(1) }
            cube = (rgba.withUnsafeBufferPointer { Data(buffer: $0) }, c.size)
        } else { cube = nil }
    }
}

/// Draws each frame of the reel: the clip's frame upright, through its cube (in Rec.709's own encoding, where the page
/// measured the cube), fitted into the reel's frame on black.
nonisolated final class SkimReelCompositor: NSObject, AVVideoCompositing, @unchecked Sendable {
    private let ctx = CIContext(options: [.cacheIntermediates: false])
    private let rec709 = CGColorSpace(name: CGColorSpace.itur_709)!
    let sourcePixelBufferAttributes: [String: any Sendable]? = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    let requiredPixelBufferAttributesForRenderContext: [String: any Sendable] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]

    func renderContextChanged(_ newRenderContext: AVVideoCompositionRenderContext) {}

    func startRequest(_ r: AVAsynchronousVideoCompositionRequest) {
        guard let ins = r.videoCompositionInstruction as? SkimReelInstruction, let src = r.sourceFrame(byTrackID: ins.track), let out = r.renderContext.newPixelBuffer() else {
            r.finish(with: NSError(domain: "Lumina.SkimRender", code: 1, userInfo: [NSLocalizedDescriptionKey: "A frame of the reel could not be read."])); return
        }
        var img = CIImage(cvPixelBuffer: src).oriented(ins.orientation)
        img = img.transformed(by: CGAffineTransform(translationX: -img.extent.minX, y: -img.extent.minY))
        if let (data, n) = ins.cube, let f = CIFilter(name: "CIColorCubeWithColorSpace") {
            f.setValue(img, forKey: kCIInputImageKey); f.setValue(n, forKey: "inputCubeDimension"); f.setValue(data, forKey: "inputCubeData"); f.setValue(rec709, forKey: "inputColorSpace")
            if let o = f.outputImage { img = o }
        }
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

    func start(id: String, plan: SkimRenderPlan.Plan, urls: [URL], music: URL?, into dir: URL, scoped: Bool, done: @escaping @MainActor (String) -> Void) -> [String: Any] {
        if let j = jobs[id], j.state == "run" { return ["ok": false, "why": "That reel is already rendering."] }
        guard let to = SkimExport.free(in: dir, name: plan.name) else { if scoped { dir.stopAccessingSecurityScopedResource() }; return ["ok": false, "why": "Too many files with that name in the folder."] }
        jobs[id] = Job()
        jobs[id]?.task = Task.detached(priority: .userInitiated) {
            var state = "done", why = ""
            do {
                try await SkimRender.write(plan, urls: urls, music: music, to: to,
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
