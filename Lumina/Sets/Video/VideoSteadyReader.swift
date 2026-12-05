@preconcurrency import AVFoundation
import CoreImage
import CoreVideo
import Foundation
import Vision

/// Steady's reading and its one warp (`VideoSteady` is the maths). A clip is read once, in the background at `.utility`,
/// one clip at a time: its frames at `edge` px (AVAssetReader), each lined up with the one before by Vision's homographic
/// registration and fitted with a similarity. The track is kept in memory and in the app's own caches
/// (`Caches/video-steady/<key>.txt`, keyed by the clip's content), so a clip is never read twice and a trim
/// never reads it again: a shot's plan (in, out, mode) is worked out from the track in a few milliseconds and kept by
/// those numbers, so a trim makes a new one. Nothing beside the clips; nothing leaves the Mac.
nonisolated final class VideoSteadyStore: @unchecked Sendable {
    static let shared = VideoSteadyStore(dir: FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("video-steady", isDirectory: true))

    /// The long edge frames are read at: a turn of a tenth of a degree moves the frame's edge a third of a pixel here, and a
    /// registration takes a few milliseconds.
    static let edge = 480
    /// The longest a clip is read (its start); past it the plan holds the last pose.
    static let maxSeconds = 600.0
    /// Plans kept (a few numbers per frame each).
    static let keptPlans = 256

    struct Failed: Error { var why: String }

    enum State: Equatable, Sendable { case none, queued, reading(Double), ready, failed(String) }

    let dir: URL
    private let lock = NSLock()
    private var tracks: [String: VideoSteady.Track] = [:]
    private var states: [String: State] = [:]
    private var plans: [String: VideoSteady.Plan] = [:]
    private var queue: [(key: String, url: URL)] = []
    private var running = false
    private let work = DispatchQueue(label: "lumina.video.steady", qos: .utility)
    /// Called on the main queue when a clip's track is ready (the canvas draws again).
    var onReady: (@Sendable (URL) -> Void)?

    init(dir: URL) { self.dir = dir }

    /// A clip's key: its content, not its name or place, so a clip moved, renamed or copied off the card keeps its track
    /// (FNV-1a 64 of the size and the first and last 64 KB, where an MP4 keeps its header and index, plus Steady's
    /// version). Worked out once per path, size and date. To move to the ingest's content key when it lands.
    static func key(_ url: URL) -> String {
        let v = try? url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        let size = v?.fileSize ?? 0, stamp = "\(url.path)\u{0}\(size)\u{0}\(v?.contentModificationDate?.timeIntervalSince1970 ?? 0)"
        if let k = keyLock.withLock({ keys[stamp] }) { return k }
        var h: UInt64 = 0xcbf29ce484222325
        func mix<S: Sequence>(_ s: S) where S.Element == UInt8 { for b in s { h ^= UInt64(b); h = h &* 0x100000001b3 } }
        mix("\(size)\u{0}\(VideoSteady.version)\u{0}".utf8)
        if let f = try? FileHandle(forReadingFrom: url) {
            defer { try? f.close() }
            let span = 64 * 1024
            if let a = try? f.read(upToCount: span) { mix(a) }
            if size > span, (try? f.seek(toOffset: UInt64(max(span, size - span)))) != nil, let b = try? f.read(upToCount: span) { mix(b) }
        } else {
            mix(url.path.utf8)
        }
        let k = String(h, radix: 16)
        keyLock.withLock { keys[stamp] = k }
        return k
    }
    private static let keyLock = NSLock()
    nonisolated(unsafe) private static var keys: [String: String] = [:]

    func state(_ url: URL) -> State { let k = Self.key(url); return lock.withLock { states[k] ?? (tracks[k] != nil ? .ready : .none) } }

    /// The clip's track if it was read (memory, then disk); nil when not yet.
    func track(_ url: URL) -> VideoSteady.Track? {
        let k = Self.key(url)
        if let t = lock.withLock({ tracks[k] }) { return t }
        guard let s = try? String(contentsOf: file(k), encoding: .utf8), let t = VideoSteady.Track.parse(s) else { return nil }
        lock.withLock { tracks[k] = t; states[k] = .ready }
        return t
    }

    private func file(_ k: String) -> URL { dir.appendingPathComponent(k + ".txt") }

    /// Reads the clip in the background unless it is read, queued or being read.
    func want(_ url: URL) {
        if track(url) != nil { return }
        let k = Self.key(url)
        let go: Bool = lock.withLock {
            switch states[k] { case .queued?, .reading?, .failed?: return false; default: break }
            states[k] = .queued; queue.append((k, url))
            if running { return false }
            running = true; return true
        }
        if go { work.async { self.drain() } }
    }

    private func drain() {
        while let (k, url) = lock.withLock({ queue.isEmpty ? nil : queue.removeFirst() }) {
            lock.withLock { states[k] = .reading(0) }
            do {
                let t = try Self.readGyro(url) ?? Self.read(url) { p in self.lock.withLock { self.states[k] = .reading(p) } }
                try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                let tmp = dir.appendingPathComponent(k + ".partial")
                if (try? t.text.write(to: tmp, atomically: false, encoding: .utf8)) != nil {
                    try? FileManager.default.removeItem(at: file(k)); try? FileManager.default.moveItem(at: tmp, to: file(k))
                }
                lock.withLock { tracks[k] = t; states[k] = .ready }
                if let cb = onReady { DispatchQueue.main.async { cb(url) } }
            } catch {
                lock.withLock { states[k] = .failed((error as? Failed)?.why ?? "the clip couldn’t be read") }
            }
        }
        lock.withLock { running = false }
    }

    /// A shot's plan (clip seconds `from` … `to`), worked out once per (clip, in, out, mode); nil for Off, or while the
    /// clip is still being read (it is asked for).
    func plan(_ url: URL, from: Double, to: Double, mode: VideoSteady.Mode) -> VideoSteady.Plan? {
        guard mode != .off else { return nil }
        let pk = "\(Self.key(url))|\(Int64((from * 1e6).rounded()))|\(Int64((to * 1e6).rounded()))|\(mode.rawValue)"
        if let p = lock.withLock({ plans[pk] }) { return p }
        guard let t = track(url) else { want(url); return nil }
        guard let p = VideoSteady.plan(t, from: from, to: to, mode: mode) else { return nil }
        lock.withLock { if plans.count >= Self.keptPlans { plans.removeAll() }; plans[pk] = p }
        return p
    }

    /// The plan once the clip is read (the render waits for it); throws when the clip can't be read.
    func planWhenRead(_ url: URL, from: Double, to: Double, mode: VideoSteady.Mode) async throws -> VideoSteady.Plan? {
        guard mode != .off else { return nil }
        want(url)
        while true {
            try Task.checkCancellation()
            switch state(url) {
            case .ready, .none: if track(url) != nil { return plan(url, from: from, to: to, mode: mode) }; want(url)
            case let .failed(w): throw Failed(why: w)
            default: break
            }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
    }

    // MARK: Reading

    /// The clip's track: every frame of its start (`maxSeconds` at most) at `edge` px, registered on the one before.
    static func read(_ url: URL, edge: Int = edge, progress: ((Double) -> Void)? = nil) throws -> VideoSteady.Track {
        let asset = AVURLAsset(url: url)
        let sem = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var info: (AVAssetTrack, CGSize, Double, Double)?
        Task.detached {
            if let tr = try? await asset.loadTracks(withMediaType: .video).first, let (nat, fps) = try? await tr.load(.naturalSize, .nominalFrameRate),
               let dur = try? await asset.load(.duration) { info = (tr, nat, Double(fps), dur.seconds) }
            sem.signal()
        }
        sem.wait()
        guard let (track, nat, fps0, dur) = info, nat.width > 0, nat.height > 0, dur.isFinite, dur > 0 else { throw Failed(why: "the clip has no picture") }
        let k = min(1, Double(edge) / Double(max(nat.width, nat.height)))
        let w = max(2, Int((nat.width * k / 2).rounded()) * 2), h = max(2, Int((nat.height * k / 2).rounded()) * 2)
        let reader = try AVAssetReader(asset: asset)
        let out = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h,
            kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
        ])
        out.alwaysCopiesSampleData = false
        guard reader.canAdd(out) else { throw Failed(why: "the clip’s picture couldn’t be decoded") }
        reader.add(out)
        let len = min(dur, maxSeconds)
        reader.timeRange = CMTimeRange(start: .zero, end: CMTime(seconds: len, preferredTimescale: 600_000))
        guard reader.startReading() else { throw Failed(why: "the clip couldn’t be read") }
        defer { reader.cancelReading() }
        var times: [Double] = [], motions: [VideoSteady.Sim?] = []
        var previous: CVPixelBuffer?
        while let sample = out.copyNextSampleBuffer() {
            guard let buf = CMSampleBufferGetImageBuffer(sample) else { continue }
            let t = CMSampleBufferGetPresentationTimeStamp(sample).seconds
            guard t.isFinite, t >= -1e-4 else { continue }
            guard let frame = copy(buf) else { continue }
            var m: VideoSteady.Sim?
            if let previous {
                // both registrations on the same pair: the homography for the turn, the shift as a check on it
                let hr = VNHomographicImageRegistrationRequest(targetedCVPixelBuffer: frame, options: [:])
                let tr = VNTranslationalImageRegistrationRequest(targetedCVPixelBuffer: frame, options: [:])
                if (try? VNImageRequestHandler(cvPixelBuffer: previous, options: [:]).perform([hr, tr])) != nil {
                    var sim: VideoSteady.Sim?, shift: (Double, Double)?
                    if let o = hr.results?.first as? VNImageHomographicAlignmentObservation {
                        let H = o.warpTransform   // columns; row-major below
                        let rm = [H.columns.0.x, H.columns.1.x, H.columns.2.x, H.columns.0.y, H.columns.1.y, H.columns.2.y, H.columns.0.z, H.columns.1.z, H.columns.2.z].map(Double.init)
                        sim = VideoSteady.similarity(homography: rm, width: Double(w), height: Double(h))
                    }
                    if let o = tr.results?.first as? VNImageTranslationAlignmentObservation {
                        shift = (Double(o.alignmentTransform.tx) / Double(w), Double(o.alignmentTransform.ty) / Double(w))
                    }
                    m = VideoSteady.choose(homography: sim, shift: shift)
                }
            }
            times.append(t); motions.append(m)
            previous = frame
            if times.count % 24 == 0 { progress?(min(1, t / len)) }
        }
        if reader.status == .failed { throw Failed(why: "the clip couldn’t be decoded") }
        guard times.count > 1 else { throw Failed(why: "the clip has one frame") }
        return VideoSteady.Track(width: w, height: h, fps: fps0 > 0 ? fps0 : 30, times: times, motions: motions)
    }

    /// The clip's track from the camera's own gyro (`VideoGyro`), when the clip carries Sony's realtime metadata with one:
    /// only that track's samples are read (11 KB a frame), no frame is decoded. Nil when the clip has none.
    static func readGyro(_ url: URL, edge: Int = edge) throws -> VideoSteady.Track? {
        // AVFoundation lists no track for Sony's realtime metadata: its samples are found in the file's own tables
        guard let f = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? f.close() }
        guard let s = VideoGyro.samples(in: f), s.times.count > 1 else { return nil }
        let asset = AVURLAsset(url: url)
        let sem = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var info: (CGSize, Double)?
        Task.detached {
            defer { sem.signal() }
            if let v = try? await asset.loadTracks(withMediaType: .video).first, let (nat, fps) = try? await v.load(.naturalSize, .nominalFrameRate) { info = (nat, Double(fps)) }
        }
        sem.wait()
        guard let (nat, fps0) = info, nat.width > 0, nat.height > 0 else { return nil }
        var times: [Double] = [], frames: [VideoGyro.Frame] = []
        for i in s.times.indices where s.times[i] < maxSeconds {
            guard s.sizes[i] > 0x1c, s.sizes[i] <= 1 << 20, (try? f.seek(toOffset: s.offsets[i])) != nil,
                  let d = try? f.read(upToCount: s.sizes[i]), d.count == s.sizes[i] else { return nil }
            guard let g = VideoGyro.parse([UInt8](d)) else { return nil }   // metadata with no gyro: Vision reads the clip
            times.append(s.times[i]); frames.append(g)
        }
        guard times.count > 1, frames.contains(where: { $0.focal35 != nil }) else { return nil }
        let k = min(1, Double(edge) / Double(max(nat.width, nat.height)))
        let w = max(2, Int((nat.width * k / 2).rounded()) * 2), h = max(2, Int((nat.height * k / 2).rounded()) * 2)
        return VideoSteady.Track(width: w, height: h, fps: fps0 > 0 ? fps0 : 30, times: times,
                                 motions: VideoGyro.motions(frames, aspect: Double(h) / Double(w)), source: "gyro")
    }

    /// A frame's own copy (the reader reuses its pool, and the frame before must stay as it was).
    static func copy(_ src: CVPixelBuffer) -> CVPixelBuffer? {
        let w = CVPixelBufferGetWidth(src), h = CVPixelBufferGetHeight(src)
        var dst: CVPixelBuffer?
        guard CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary, &dst) == kCVReturnSuccess, let dst else { return nil }
        CVPixelBufferLockBaseAddress(src, .readOnly); CVPixelBufferLockBaseAddress(dst, [])
        defer { CVPixelBufferUnlockBaseAddress(src, .readOnly); CVPixelBufferUnlockBaseAddress(dst, []) }
        guard let s = CVPixelBufferGetBaseAddress(src), let d = CVPixelBufferGetBaseAddress(dst) else { return nil }
        let sr = CVPixelBufferGetBytesPerRow(src), dr = CVPixelBufferGetBytesPerRow(dst), n = min(sr, dr, w * 4)
        for y in 0..<h { memcpy(d + y * dr, s + y * sr, n) }
        return dst
    }
}

/// The one warp: a frame (as stored, before its clip's turn) drawn through a shot's plan at clip time `t`: turned, shifted
/// and zoomed about its centre, the edges held (no transparent border), cut to the frame. The video canvas (through the
/// engine) and the render (`SkimReelCompositor`) both draw through this, at whatever size the frame is (proxy, source,
/// the canvas's), so the preview is the export.
nonisolated enum VideoSteadyWarp {
    static func apply(_ img: CIImage, _ plan: VideoSteady.Plan, at t: Double) -> CIImage {
        let e = img.extent
        guard e.width > 1, e.height > 1, e.width.isFinite, e.height.isFinite else { return img }
        return apply(img, transform(plan, at: t, width: e.width, height: e.height))
    }

    /// The plan's warp at clip time `t` as a transform of a `width × height` frame's pixels (origin at its corner), and,
    /// for a frame shown turned, the same warp as the turned picture sees it (`orientation` is the turn `oriented` makes).
    static func transform(_ plan: VideoSteady.Plan, at t: Double, width: CGFloat, height: CGFloat,
                          orientation: CGImagePropertyOrientation = .up, image: CIImage? = nil) -> CGAffineTransform {
        let p = plan.warp(at: t).pixels(width: Double(width), height: Double(height))
        let m = CGAffineTransform(a: p.a, b: p.b, c: p.c, d: p.d, tx: p.tx, ty: p.ty)
        guard orientation != .up, let image else { return m }
        let o = image.orientationTransform(for: orientation)
        return o.inverted().concatenating(m).concatenating(o)
    }

    /// `img` drawn through `m` (a transform of its pixels with the origin at its extent's corner): the edges held, cut to
    /// its extent. The canvas calls this after fitting the frame to the drawable (`scaled(m, by:)`), so the warp works on
    /// drawable-sized pixels, not the source's: the same picture, a quarter of the work on a 4K source.
    static func apply(_ img: CIImage, _ m: CGAffineTransform) -> CIImage {
        let e = img.extent
        guard e.width > 1, e.height > 1, e.width.isFinite, e.height.isFinite else { return img }
        let r = CGAffineTransform(translationX: -e.minX, y: -e.minY).concatenating(m).concatenating(CGAffineTransform(translationX: e.minX, y: e.minY))
        return img.clampedToExtent().transformed(by: r).cropped(to: e)
    }

    /// A warp of a frame's pixels as the same frame scaled by `s` sees it.
    static func scaled(_ m: CGAffineTransform, by s: CGFloat) -> CGAffineTransform {
        CGAffineTransform(a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx * s, ty: m.ty * s)
    }
}
