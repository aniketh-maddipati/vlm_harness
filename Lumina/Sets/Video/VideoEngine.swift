import AVFoundation
import CoreImage
import Foundation
import ImageIO

/// **Playing a cut statement.** The statement becomes two compositions with the same timeline: one of the source
/// clips, one of their all-intra proxies (the source where a clip has no proxy yet). Scrubbing seeks the proxy lane
/// exactly (every proxy frame decodes alone, so a seek is one decode); at rest, and while playing, the source lane
/// shows the same time at full quality. Photos are zero-length moments held for their frames: a gap in the
/// composition that the engine fills with the photo itself.
///
/// Mixed bodies on one timeline: every shot keeps its own rate (a 59.94p clip shows its own frames inside a 23.976
/// film), its own size and its own rotation (`Segment`); the canvas fits each frame to itself. The look is not applied
/// here: `frame()` hands out the source picture and the segment it belongs to, and the canvas draws it through the look
/// (the sliders' pipeline). No window needed: the bench drives it headless.
@MainActor
final class VideoEngine {
    struct Segment: Sendable {
        var id: String
        var film: CMTimeRange
        /// The clip (nil for a photo), where the shot starts in it, its rotation, its rate.
        var url: URL?
        var proxy: URL?
        var sourceStart: CMTime
        var rotation: Int
        var fps: Double
        var photo: URL?
        var look: String?
        /// Steady (`VideoSteady`): the shot drawn along a calm camera path, warped before its turn.
        var steady: VideoSteady.Mode = .off
        /// Speed (the statement's `speed`): clip seconds for each second of the film; 1 is as shot.
        var speed: Double = 1
        /// The shot's end in its clip (where the plan stops).
        var sourceEnd: Double { sourceStart.seconds + film.duration.seconds * speed }
        /// The clip's own time shown at film time `t`.
        func sourceTime(at t: CMTime) -> Double { sourceStart.seconds + CMTimeSubtract(t, film.start).seconds * speed }
    }

    struct Frame {
        var image: CIImage
        /// The film time the picture belongs to and the one asked for.
        var time: CMTime
        var target: CMTime
        var fromProxy: Bool
        var segment: Segment?
        /// Steady's warp for this frame, as a transform of `image`'s pixels (origin at its corner), turned with it: the
        /// canvas draws it after fitting the frame to the drawable (`VideoSteadyWarp.scaled`). Nil when the shot isn't
        /// steadied or its plan hasn't landed yet (drawn as shot meanwhile).
        var steady: CGAffineTransform? = nil
    }

    struct Stats: Codable {
        var mode = "idle"
        var scrubs = 0
        var scrubBehind: [Double] = []        // frames between the asked time and the shown one, per tick while scrubbing
        var scrubLatencyMs: [Double] = []     // from a scrub to its frame on screen
        var played = 0
        var dropped = 0
        var restMs: [Double] = []             // from the last scrub to the source frame at rest
        var scrubTicksBehind: [Int] = []      // how many scrubs ago the shown frame was asked (0: the newest)
        var droppedBy: [String: Int] = [:]    // dropped frames per shot
        var lateTicks = 0                     // refreshes that came late themselves (not the player's drop)
    }

    enum Mode: String { case idle, scrubbing, resting, playing }

    /// How long scrubbing must pause before the source lane takes over.
    static let restAfter = 0.12

    private(set) var statement: CutStatement?
    private(set) var segments: [Segment] = []
    private(set) var duration = CMTime.zero
    private(set) var mode = Mode.idle
    var stats = Stats()
    /// Play the proxy lane instead of the source (a Mac that can't decode the source at its rate).
    var playProxy = false

    private let source = Lane(), proxy = Lane()
    private var target = CMTime.zero
    private var lastScrub = 0.0
    private var scrubAsked: [(t: CMTime, at: Double)] = []
    private var photos: [URL: CIImage] = [:]
    private var loads = 0
    private var lastPlayed: CMTime?
    private var lastTick: Double?
    private var restStarted: Double?
    var photoEdge = 1920

    nonisolated static func now() -> Double { Double(DispatchTime.now().uptimeNanoseconds) / 1e9 }

    // MARK: Loading

    /// Builds both compositions. `resolve` turns a statement path into a clip on disk; `proxyFor` gives a clip's
    /// finished proxy, if any; `rotation` its turn (tier 0's `rot`).
    func load(_ c: CutStatement, resolve: (String) -> URL?, proxyFor: (String) -> URL? = { _ in nil }) async throws {
        statement = c
        let fps = c.fps
        func ct(_ frames: Int64) -> CMTime { CMTime(value: frames * fps.den, timescale: CMTimeScale(fps.num)) }
        let src = AVMutableComposition(), prx = AVMutableComposition()
        let sv = src.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
        let pv = prx.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
        let sa = src.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
        var segs: [Segment] = []
        var assets: [URL: AVURLAsset] = [:]
        func asset(_ u: URL) -> AVURLAsset { if let a = assets[u] { return a }; let a = AVURLAsset(url: u, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true]); assets[u] = a; return a }
        let muted = Set(c.audio.compactMap { if case let .shot(id, _, _) = $0.pin, $0.mute { return id }; return nil })
        for p in c.timeline() {
            let film = CMTimeRange(start: ct(p.start), duration: ct(p.frames))
            switch p.shot.source {
            case let .photo(path, _):
                sv?.insertEmptyTimeRange(film); pv?.insertEmptyTimeRange(film)
                segs.append(Segment(id: p.shot.id, film: film, url: nil, proxy: nil, sourceStart: .zero, rotation: 0, fps: fps.fps, photo: resolve(path), look: p.shot.look))
            case let .clip(path, inUs, _):
                guard let u = resolve(path) else { sv?.insertEmptyTimeRange(film); pv?.insertEmptyTimeRange(film); continue }
                let a = asset(u)
                guard let vt = try await a.loadTracks(withMediaType: .video).first else { sv?.insertEmptyTimeRange(film); pv?.insertEmptyTimeRange(film); continue }
                let start = CMTime(value: inUs, timescale: 1_000_000)
                // Speed: the stretch of the clip that plays is the film's length times the speed, laid down and then
                // stretched (or squeezed) to the film's length on every track it went into.
                let speed = Double(p.shot.speed ?? 1_000_000) / 1_000_000
                let range = CMTimeRange(start: start, duration: speed == 1 ? film.duration : CMTimeMultiplyByFloat64(film.duration, multiplier: speed))
                let laid = CMTimeRange(start: film.start, duration: range.duration)
                try sv?.insertTimeRange(range, of: vt, at: film.start)
                if speed != 1 { sv?.scaleTimeRange(laid, toDuration: film.duration) }
                if !muted.contains(p.shot.id), let at = try await a.loadTracks(withMediaType: .audio).first, (try? sa?.insertTimeRange(range, of: at, at: film.start)) != nil, speed != 1 { sa?.scaleTimeRange(laid, toDuration: film.duration) }
                let pu = proxyFor(path)
                if let pu, let pt = try await asset(pu).loadTracks(withMediaType: .video).first { try pv?.insertTimeRange(range, of: pt, at: film.start) }
                else { try pv?.insertTimeRange(range, of: vt, at: film.start) }
                if speed != 1 { pv?.scaleTimeRange(laid, toDuration: film.duration) }
                let tf = try await vt.load(.preferredTransform), rate = try await vt.load(.nominalFrameRate)
                let rot = (Int((atan2(tf.b, tf.a) * 180 / .pi).rounded()) + 360) % 360
                segs.append(Segment(id: p.shot.id, film: film, url: u, proxy: pu, sourceStart: start, rotation: rot, fps: Double(rate), photo: nil, look: p.shot.look,
                                    steady: VideoSteady.Mode(token: p.shot.steady) ?? .off, speed: speed))
            }
        }
        // The song lanes, on the source composition (the proxy lane is silent).
        for l in c.audio {
            guard case let .song(path, inUs, atUs, _, _) = l.pin, !l.mute, let u = resolve(path),
                  let at = try await asset(u).loadTracks(withMediaType: .audio).first else { continue }
            let total = try await asset(u).load(.duration)
            let from = CMTime(value: inUs, timescale: 1_000_000), when = CMTime(value: atUs, timescale: 1_000_000)
            let len = CMTimeMinimum(CMTimeSubtract(total, from), CMTimeSubtract(ct(c.length), when))
            guard len > .zero, let st = src.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) else { continue }
            try? st.insertTimeRange(CMTimeRange(start: from, duration: len), of: at, at: when)
        }
        segments = segs
        loads += 1
        steadyBusy = []
        steadyPlans = [:]
        steadyAsked = [:]
        for s in segs where s.steady != .off { if let u = s.url { steady.want(u) } }
        duration = ct(c.length)
        source.attach(AVPlayerItem(asset: src))
        proxy.attach(AVPlayerItem(asset: prx))
        target = .zero
        mode = .idle
    }

    func segment(at t: CMTime) -> Segment? { segments.first { $0.film.containsTime(t) } ?? (t >= duration ? segments.last : nil) }

    // MARK: Moving

    /// The playhead dragged to film time `t` (seconds): the proxy lane seeks there exactly, the latest wins.
    func scrub(to t: Double) {
        let ct = clamp(t)
        if mode == .playing { source.player.pause() }
        mode = .scrubbing
        target = ct
        lastScrub = Self.now()
        stats.scrubs += 1
        scrubAsked.append((ct, lastScrub))
        if scrubAsked.count > 64 { scrubAsked.removeFirst(scrubAsked.count - 64) }
        proxy.seek(ct)
    }

    /// An exact time at rest (a click, a key): the source lane shows it at full quality.
    func seek(to t: Double) {
        if mode == .playing { source.player.pause() }
        target = clamp(t)
        mode = .resting
        restStarted = Self.now()
        source.seek(target)
        proxy.seek(target)
    }

    func play(rate: Float = 1) {
        let lane = playProxy ? proxy : source
        if mode == .scrubbing || mode == .resting { lane.player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) }
        mode = .playing
        lastPlayed = nil
        lastTick = nil
        lane.player.rate = rate
    }

    func pause() {
        let lane = playProxy ? proxy : source
        lane.player.pause()
        target = lane.player.currentTime()
        mode = .resting
        restStarted = Self.now()
        source.seek(target)
    }

    private func clamp(_ t: Double) -> CMTime {
        let v = CMTime(seconds: max(0, t), preferredTimescale: 240_000)
        return CMTimeMinimum(v, duration)
    }

    // MARK: The picture

    /// The picture for the display refresh at `hostTime` (seconds, `now()`'s clock): the latest frame of the lane in
    /// charge, or the held photo. Moves scrubbing to rest when the hand has been still long enough.
    func frame(at hostTime: Double = now()) -> Frame? {
        if mode == .scrubbing, hostTime - lastScrub >= Self.restAfter {
            mode = .resting
            restStarted = hostTime
            source.seek(target)
        }
        let lane: Lane
        switch mode {
        case .playing: lane = playProxy ? proxy : source
        case .scrubbing: lane = proxy
        case .resting, .idle: lane = source.shows(target) ? source : proxy
        }
        let asked = mode == .playing ? lane.player.currentTime() : target
        if let seg = segment(at: asked), let p = seg.photo {
            return photoImage(p).map { Frame(image: $0, time: asked, target: asked, fromProxy: false, segment: seg) }
        }
        guard let (pb, t) = lane.latest(at: mode == .playing ? lane.output.itemTime(forHostTime: CACurrentMediaTime()) : asked) else { return nil }
        var img = CIImage(cvPixelBuffer: pb)
        let seg = segment(at: t)
        let turn = seg.map { Self.orientation($0.rotation) } ?? .up
        var warp: CGAffineTransform?
        if let seg, let plan = steadyPlan(seg) {
            warp = VideoSteadyWarp.transform(plan, at: seg.sourceTime(at: t),
                                             width: img.extent.width, height: img.extent.height, orientation: turn, image: img)
        }
        if turn != .up { img = img.oriented(turn) }
        account(t, lane: lane, at: hostTime)
        return Frame(image: img, time: t, target: asked, fromProxy: lane === proxy, segment: seg, steady: warp)
    }

    private func account(_ t: CMTime, lane: Lane, at host: Double) {
        let fd = 1 / max(1, segment(at: t)?.fps ?? statement?.fps.fps ?? 24)
        switch mode {
        case .scrubbing:
            stats.scrubBehind.append(abs(CMTimeSubtract(target, t).seconds) / fd)
            if let i = scrubAsked.lastIndex(where: { abs(CMTimeSubtract($0.t, t).seconds) < fd / 2 }) {
                stats.scrubLatencyMs.append((host - scrubAsked[i].at) * 1000)
                stats.scrubTicksBehind.append(scrubAsked.count - 1 - i)
                scrubAsked.removeFirst(i + 1)
            }
        case .playing:
            if let l = lastPlayed, t > l {
                let gap = CMTimeSubtract(t, l).seconds / fd
                let late = lastTick.map { host - $0 > 1.2 * fd } ?? false
                if late, gap > 1.5 { stats.lateTicks += 1 } else if gap > 1.5 {
                    stats.dropped += Int(gap.rounded()) - 1
                    stats.droppedBy[segment(at: t)?.id ?? "?", default: 0] += Int(gap.rounded()) - 1
                }
                stats.played += 1
            }
            if lastPlayed == nil || t > lastPlayed! { lastPlayed = t }
            lastTick = host
        case .resting:
            if lane === source, let s = restStarted, abs(CMTimeSubtract(target, t).seconds) < fd / 2 {
                stats.restMs.append((host - s) * 1000); restStarted = nil
            }
        case .idle: break
        }
    }

    // MARK: Steady

    /// Where shots' camera paths come from (the app's store; the bench may give its own).
    var steady = VideoSteadyStore.shared
    private var steadyPlans: [String: VideoSteady.Plan] = [:]
    private var steadyAsked: [String: Double] = [:]
    private var steadyBusy: Set<String> = []
    /// Moves on each time a shot's plan lands, so the canvas draws the frame on show again.
    private(set) var steadyGeneration = 0

    /// The shot's plan, once its clip's track is read: kept per shot (its in, out and mode are fixed for a loaded
    /// statement; a trim is a new statement). Worked out off the main thread; until then, and while the clip is still being
    /// read, the frame is drawn as it is, and the store is asked again at most four times a second.
    func steadyPlan(_ seg: Segment) -> VideoSteady.Plan? {
        guard seg.steady != .off, let u = seg.url else { return nil }
        if let p = steadyPlans[seg.id] { return p }
        let now = Self.now()
        if steadyBusy.contains(seg.id) { return nil }
        if let a = steadyAsked[seg.id], now - a < 0.25 { return nil }
        steadyAsked[seg.id] = now
        steadyBusy.insert(seg.id)
        let store = steady, id = seg.id, from = seg.sourceStart.seconds, to = seg.sourceEnd, mode = seg.steady, gen = loads
        Task.detached(priority: .userInitiated) {
            let p = store.plan(u, from: from, to: to, mode: mode)
            await MainActor.run {
                guard self.loads == gen else { return }
                self.steadyBusy.remove(id)
                if let p { self.steadyPlans[id] = p; self.steadyGeneration += 1 }
            }
        }
        return nil
    }

    /// Waits (the bench) until every Steady shot has its plan or `timeout` seconds pass.
    func steadyReady(timeout: Double) async -> Bool {
        let t0 = Self.now()
        while Self.now() - t0 < timeout {
            let want = segments.filter { $0.steady != .off && $0.url != nil }
            if want.allSatisfy({ steadyPlans[$0.id] != nil }) { return true }
            for s in want { _ = steadyPlan(s) }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        return false
    }

    /// Per shot with Steady on: whether its path is ready, its crop (share of the width) and the clip's reading state.
    func steadyFacts() -> [[String: Any]] {
        segments.filter { $0.steady != .off }.map { s in
            var o: [String: Any] = ["id": s.id, "mode": s.steady.rawValue]
            if let p = steadyPlans[s.id] { o["crop"] = (p.crop * 1000).rounded() / 1000; o["ready"] = true } else { o["ready"] = false }
            if let u = s.url, case let .reading(f) = steady.state(u) { o["reading"] = (f * 100).rounded() / 100 }
            if let u = s.url, case let .failed(w) = steady.state(u) { o["why"] = w }
            return o
        }
    }

    static func orientation(_ deg: Int) -> CGImagePropertyOrientation {
        switch deg { case 90: return .right; case 180: return .down; case 270: return .left; default: return .up }
    }

    private func photoImage(_ u: URL) -> CIImage? {
        if let i = photos[u] { return i }
        guard let src = CGImageSourceCreateWithURL(u as CFURL, nil),
              let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                                                    kCGImageSourceThumbnailMaxPixelSize: photoEdge] as CFDictionary) else { return nil }
        let i = CIImage(cgImage: cg)
        if photos.count > 16 { photos.removeAll() }
        photos[u] = i
        return i
    }

    func stop() { source.player.pause(); proxy.player.pause(); source.detach(); proxy.detach(); mode = .idle }

    // MARK: A lane

    /// One player and its frame output; seeks coalesce (one in flight, the newest waits).
    @MainActor
    final class Lane {
        let player = AVPlayer()
        private(set) var output = AVPlayerItemVideoOutput(pixelBufferAttributes: Lane.attrs)
        private var seeking = false
        private var pending: CMTime?
        private var last: (pb: CVPixelBuffer, t: CMTime)?
        static let attrs: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange,
                                           kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](), kCVPixelBufferMetalCompatibilityKey as String: true]

        init() {
            player.automaticallyWaitsToMinimizeStalling = false
            player.actionAtItemEnd = .pause
        }

        func attach(_ item: AVPlayerItem) {
            output = AVPlayerItemVideoOutput(pixelBufferAttributes: Lane.attrs)
            output.suppressesPlayerRendering = true
            item.add(output)
            player.replaceCurrentItem(with: item)
            last = nil
        }

        func detach() { player.replaceCurrentItem(with: nil); last = nil }

        func seek(_ t: CMTime) {
            if seeking { pending = t; return }
            seeking = true
            player.seek(to: t, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
                Task { @MainActor in
                    guard let self else { return }
                    self.seeking = false
                    if let p = self.pending { self.pending = nil; self.seek(p) }
                }
            }
        }

        /// The newest frame for item time `t` (or the last one kept).
        func latest(at t: CMTime) -> (CVPixelBuffer, CMTime)? {
            if output.hasNewPixelBuffer(forItemTime: t) {
                var shown = CMTime.invalid
                if let pb = output.copyPixelBuffer(forItemTime: t, itemTimeForDisplay: &shown) { last = (pb, shown.isValid ? shown : t) }
            }
            return last.map { ($0.pb, $0.t) }
        }

        /// Whether the frame kept is the one for `t` (within half a frame at 24 fps).
        func shows(_ t: CMTime) -> Bool {
            if output.hasNewPixelBuffer(forItemTime: t) {
                var shown = CMTime.invalid
                if let pb = output.copyPixelBuffer(forItemTime: t, itemTimeForDisplay: &shown) { last = (pb, shown.isValid ? shown : t) }
            }
            guard let l = last else { return false }
            return abs(CMTimeSubtract(l.t, t).seconds) < 0.021
        }
    }
}
