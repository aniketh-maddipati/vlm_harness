import AVFoundation
import CoreGraphics
import CoreVideo
import Foundation
import Vision
import VideoToolbox

/// Skim's `lumina.video.track`: one chosen shape followed through every frame of a clip, read by the Mac itself
/// (AVAssetReader at `SkimFollow.proxyEdge`), in the background. The page's Follow sent eight JPEGs a second from its own
/// `<video>`; this reads every frame at a proxy with no round trip, so the matte is made from the outline of each frame
/// and never mixes two (`SkimFollow.matteFrame`).
///
/// From the frame the shape was chosen on, forward to the end, then back to the start (read in one-second stretches,
/// since a reader only goes forward). Each frame goes through a `SkimFollower.Trail` (Vision's tracker, put back on the
/// shape Vision finds there). When the shape is lost for `SkimFollow.lostFor` frames, the shapes in each frame are
/// compared with the chosen one by Vision's feature print (`SkimFollow.refound`), so a person who walks behind a pillar
/// is found again. Each frame says how sure it is (`SkimFollow.sureness`), for the strip under the scrub bar.
///
/// With EdgeTAM in the build and a GPU for it (`SkimEdgeTAM.ready`), a person or an object is followed by EdgeTAM in
/// place of the trail: the shape found on the start frame as above is the model's start (its outline as a mask; the
/// box when nothing was outlined there), and every other frame's outline is the model's own mask, both ways from the
/// start frame, from its memory of the thing (so nothing is found again by feature print, and no outline is carried).
/// One such follow at a time; the models are loaded for it and let go after it (`SkimEdgeTAM.Hall`). Without the
/// models or the GPU, for the sky and the background, and from the frame a model call fails on, the track follows as
/// described above. The page gets the same frames either way and is not told which.
///
/// Nothing is written: the followed frames are held in memory for the page to fetch (`poll`) and for the matte
/// (`samples`), until the page ends the track, a newer one takes the place of the oldest, or `SkimFollow.kept` passes.
/// The clip's preferred transform is not applied (camera clips are landscape; the mask lab does the same).
nonisolated final class SkimTracker: @unchecked Sendable {
    static let shared = SkimTracker()
    /// Whether each frame's cues carry `look`, the feature-print distance to the start frame's shape. It costs a
    /// feature print a frame, so only the mask lab turns it on, to test it as a sureness cue.
    nonisolated(unsafe) static var logsLook = false

    private final class Job {
        let id: String
        /// A fix: the track whose stretch `span` this one re-tracks, and takes the place of when it is done.
        var into: String?
        var span: (from: Double, to: Double)?
        /// A fix that goes until it agrees (`SkimFollow.agrees`): the track's own frames when it started, in time order,
        /// and where each way met them (the frames between are what it replaces; nil: it went to the span's end).
        var base: [SkimFollow.Tracked]?
        var met: (from: Double?, to: Double?) = (nil, nil)
        var state = "run"          // run, done, stopped, failed
        var why = ""
        /// Frames the prompted segmenter failed on (they took Vision's own shapes), and why it said it failed.
        var missed = 0
        var missedWhy: String?
        var frames: [SkimFollow.Tracked] = []
        var expected = 0
        var stop = false
        var touched = Date()
        /// What followed the shape: "vision" (the trail), "edgetam", or "edgetam, then vision" when a model call failed
        /// part way. The mask lab reads it, and the poll tells the page (the Viewer's facts).
        var engine = "vision"
        /// Frames EdgeTAM followed and the ms they took in all, and where a frame's time went inside the model (mean ms a part).
        var tamFrames = 0, tamMs = 0.0
        var tamParts: [String: Double] = [:]
        init(id: String) { self.id = id }
    }

    private let lock = NSLock()
    private var jobs: [String: Job] = [:]

    /// Starts following `kind` chosen at `box` (fractions from the top left) on the frame at `t0` seconds of the clip
    /// at `url`; any track by that id is stopped and let go first. With `fix`, only the stretch `from … to` is followed
    /// and, once done, takes the place of that stretch in the track `into` (a fix counts against no limit and goes with
    /// its track). `prompted`: the shape was outlined by clicks (SkimPrompt), so each frame's outline comes from the
    /// prompted segmenter with the box followed so far as its prompt, not from Vision's own shapes, which may merge it
    /// with its neighbours again.
    /// `agree`: the fix goes each way only until its outline agrees with the track's own (`SkimFollow.agrees`), inside
    /// `from … to`, and takes the place of the frames between the two agreements only (`fixSpan`).
    func start(id: String, url: URL, kind: LookMasks.Kind, box: LookMasks.Box, t0: Double, fix: (into: String, from: Double, to: Double)? = nil,
               agree: Bool = false, prompted: Bool = false) {
        let job = Job(id: id)
        job.into = fix?.into
        job.span = fix.map { (max(0, $0.from), max($0.from, $0.to)) }
        lock.withLock {
            if agree, let into = fix?.into, let b = jobs[into] { job.base = b.frames.sorted { $0.t < $1.t } }
            let now = Date()
            for (k, j) in jobs where now.timeIntervalSince(j.touched) >= SkimFollow.kept { letGo(k) }
            letGo(id)
            while jobs.values.filter({ $0.into == nil }).count >= SkimFollow.tracks, job.into == nil,
                  let oldest = jobs.values.filter({ $0.into == nil }).min(by: { $0.touched < $1.touched })?.id { letGo(oldest) }
            jobs[id] = job
        }
        Task.detached(priority: .utility) { [self] in
            do { try await run(job, url: url, kind: kind, box: box, t0: t0, prompted: prompted) } catch {
                lock.withLock { if job.state == "run" { job.state = "failed"; job.why = (error as? Failed)?.why ?? "the clip couldn’t be read" } }
            }
            lock.withLock {
                if job.state == "run" { job.state = job.stop ? "stopped" : "done" }
                // a fix that finished takes the place of its stretch in its track
                if job.state == "done", let into = job.into, let span = Self.fixSpan(job), let base = jobs[into], base.state == "done" || base.state == "stopped" {
                    base.frames = SkimFollow.merged(base.frames, patch: job.frames, from: span.from, to: span.to)
                }
            }
        }
    }

    /// Under the lock: the stretch a fix takes the place of: its span, or with `agree` the frames between where each way
    /// met the track (those frames themselves stay the track's).
    private static func fixSpan(_ j: Job) -> (from: Double, to: Double)? {
        guard let span = j.span else { return nil }
        return (j.met.from.map { $0 + 1e-4 } ?? span.from, j.met.to.map { $0 - 1e-4 } ?? span.to)
    }

    /// Under the lock: the track `id` and its fixes stopped and let go.
    private func letGo(_ id: String) {
        guard let j = jobs.removeValue(forKey: id) else { return }
        j.stop = true
        for (k, f) in jobs where f.into == id { f.stop = true; jobs.removeValue(forKey: k) }
    }

    func end(_ id: String) { lock.withLock { letGo(id) } }

    /// The track `id` for the page: its state, how far it is (0 … 1), why it failed, the followed frames from `from`
    /// (at most `SkimFollow.page`, in the order they were followed), how many there are, and the strip so far.
    /// Nil: no such track.
    func poll(_ id: String, from: Int) -> [String: Any]? {
        lock.withLock {
            guard let j = jobs[id] else { return nil }
            j.touched = Date()
            let n = j.frames.count, a = max(0, min(n, from)), b = min(n, a + SkimFollow.page)
            let done = j.state == "run" ? (j.expected > 0 ? min(0.99, Double(n) / Double(j.expected)) : 0) : 1
            var o: [String: Any] = ["state": j.state, "done": (done * 1000).rounded() / 1000, "n": n, "from": a,
                                    "frames": j.frames[a..<b].map(\.json)]
            if !j.why.isEmpty { o["why"] = j.why }
            // a fix: the stretch it takes the place of, so the page merges the same frames (with `agree`, known once done)
            if j.state != "run", let span = Self.fixSpan(j) { o["span"] = [(span.from * 10_000).rounded() / 10_000, (span.to * 10_000).rounded() / 10_000] }
            // which tracker followed ("vision", "edgetam", "edgetam, then vision") and the mean ms of a model frame:
            // the Viewer's facts say it (WRAP-2026-12-08, model use 8)
            o["engine"] = j.engine
            if j.tamFrames > 0 { o["engineMs"] = (j.tamMs / Double(j.tamFrames) * 10).rounded() / 10 }
            if let note = SkimFollow.promptNote(missed: j.missed, of: n, why: j.missedWhy) { o["note"] = note }
            if j.state != "run" || b == n { o["strip"] = SkimFollow.strip(j.frames.map { ($0.t, $0.sure) }).map(\.json) }
            return o
        }
    }

    /// Every followed frame of the track `id` so far, in the order followed, with its cues (the mask lab reads these to
    /// score the strip; the page polls instead). Nil: no such track.
    func tracked(_ id: String) -> [SkimFollow.Tracked]? { lock.withLock { jobs[id]?.frames } }

    /// What followed the track `id` (`Job.engine`), how many frames EdgeTAM followed, the mean ms one took (outline
    /// and all) and the mean ms of each part inside the model, for the mask lab. Nil: no such track.
    func engine(_ id: String) -> (engine: String, frames: Int, ms: Double, parts: [String: Double])? {
        lock.withLock { jobs[id].map { ($0.engine, $0.tamFrames, $0.tamFrames > 0 ? $0.tamMs / Double($0.tamFrames) : 0, $0.tamParts) } }
    }

    /// The followed frames of a finished track, in time order, as the matte takes them. Nil while it runs, or when there
    /// is no such track.
    func samples(_ id: String) -> [SkimFollow.Sample]? {
        lock.withLock {
            guard let j = jobs[id], j.state == "done" || j.state == "stopped", !j.frames.isEmpty else { return nil }
            j.touched = Date()
            return j.frames.sorted { $0.t < $1.t }.map { SkimFollow.Sample(t: $0.t, outline: $0.step.shape?.outline ?? []) }
        }
    }

    // MARK: Following

    private struct Failed: Error { var why: String }

    private func stopped(_ j: Job) -> Bool { lock.withLock { j.stop } }
    private func add(_ f: SkimFollow.Tracked, to j: Job) -> Bool {
        lock.withLock {
            guard !j.stop, j.frames.count < SkimFollow.maxTracked else { return false }
            j.frames.append(f); return true
        }
    }

    /// What one direction of the track carries from frame to frame.
    private final class Way {
        let trail: SkimFollower.Trail
        var lost = 0, wasLost = false
        var area: Double?
        /// Frames looked at through the window since the last whole frame (`SkimFollow.fullEvery` forces a whole one),
        /// and whether the tracker wavered on the last frame (the next is looked at whole).
        var sinceFull = SkimFollow.fullEvery, wavered = false
        /// The shape was outlined by clicks: its outline comes from the prompted segmenter on each frame.
        let prompted: Bool
        /// The area of the first outline the prompted segmenter gave (the clicked shape), for `SkimFollow.promptHolds`.
        var startArea: Double?
        /// This frame's prompted outline jumped or ran away: followed, but shaky.
        var promptJumped = false
        /// This frame the prompted segmenter failed (nil: it answered), and why.
        var missed: String?
        /// Outlining every few frames (`SkimFollow.stride`): the shape outlined last, frames carried since, and what an
        /// outlined frame and a carried one cost (ms, averaged), with the clip's frame time.
        var carry: LookMasks.Found?
        var since = 0
        var outlineMs = 0.0, carryMs = 8.0, readMs = 0.0
        var lastEnd: UInt64 = 0
        let frameMs: Double
        /// EdgeTAM following this direction, in place of the trail (nil: the trail follows).
        var tam: SkimEdgeTAM.Session?
        /// The id the followed shape goes by (the start frame's shape's).
        var shapeID = "pick"
        init(_ t: SkimFollower.Trail, prompted: Bool = false, fps: Double = 30) { trail = t; self.prompted = prompted; frameMs = 1000 / max(1, fps) }
        func average(_ old: Double, _ v: Double) -> Double { old > 0 ? old * 0.8 + v * 0.2 : v }
    }

    /// One frame of one direction: carried from the last outline when the stride allows and the tracker holds the box,
    /// else outlined (the shapes in the frame, then `follow`).
    private func frame(_ w: Way, _ j: Job, image: CGImage, t: Double, first: Bool, print: VNFeaturePrintObservation?) -> SkimFollow.Tracked {
        let t0 = DispatchTime.now().uptimeNanoseconds
        let ms = { Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6 }
        // the time since the last frame's work ended is the reader's (decode), part of every frame's cost
        if w.lastEnd > 0, t0 > w.lastEnd { w.readMs = w.average(w.readMs, Double(t0 - w.lastEnd) / 1e6) }
        defer { w.lastEnd = DispatchTime.now().uptimeNanoseconds }
        if !first, let tam = w.tam {
            if let f = try? followed(w, tam, image: image, t: t, print: print) {
                let took = ms(), parts = tam.partsMs
                lock.withLock { j.tamFrames += 1; j.tamMs += took; j.tamParts = parts }
                return f
            }
            // a model call failed: from here the trail follows, put on the last outline the model gave
            w.tam = nil
            if let carry = w.carry { w.trail.place(carry) }
            lock.withLock { j.engine = "edgetam, then vision" }
        }
        if !first, let carry = w.carry, w.lost == 0, !w.wavered, SkimFollow.boxed(w.trail.kind),
           w.since + 1 < SkimFollow.stride(outlineMs: w.outlineMs, frameMs: w.frameMs, otherMs: w.carryMs + w.readMs) {
            let (step, figure, _, _) = w.trail.step(image, found: [], first: false)
            if let figure, figure >= SkimFollow.steady, step.held, let box = step.box, let s = SkimFollow.carried(carry, to: box) {
                w.since += 1
                let last = w.area
                let sure = SkimFollow.sureness(tracker: figure, found: true, area: s.area, last: last, refound: false)
                w.wavered = false; w.area = s.area
                w.carryMs = w.average(w.carryMs, ms())
                return SkimFollow.Tracked(t: t, step: SkimFollow.Step(box: box, held: true, shape: s), sure: sure,
                                          cues: SkimFollow.Cues(tracker: figure, agree: nil, area: s.area, last: last, refound: false, score: s.score, rivals: 0, lost: 0, look: nil))
            }
            // the tracker wavered, or the box changed size: put the trail back on the last outline and outline this frame
            w.trail.place(carry)
        }
        let found = shapes(w, image)
        noteMiss(w, j)
        let f = follow(w, image: image, t: t, found: found, first: first, print: print)
        w.carry = f.step.shape; w.since = 0
        if !first { w.outlineMs = w.average(w.outlineMs, ms()) }
        return f
    }

    /// EdgeTAM's start on the frame the shape was chosen on: from the shape found there (its outline as a mask), or
    /// from the box when nothing was found. With the session comes that frame as the track keeps it: the found shape
    /// as it was, or the model's own mask for the box. Nil: the model can't start here (nothing in the box, a model
    /// call failed, or the start frame read back through its own memory finds nothing, which is a compute path gone
    /// wrong), and the trail follows.
    private func begin(_ models: SkimEdgeTAM.Models, image: CGImage, first f: SkimFollow.Tracked, kind: LookMasks.Kind, box: LookMasks.Box)
        -> (session: SkimEdgeTAM.Session, frame: SkimFollow.Tracked)? {
        guard let tam = try? SkimEdgeTAM.Session(models) else { return nil }
        var frame = f
        do {
            var fromMask = false
            if let s = f.step.shape, !SkimEdgeTAM.boxStart {
                fromMask = try tam.start(image, mask: LookMasks.raster(s.outline, width: image.width, height: image.height))
            }
            if !fromMask {
                let a = try tam.start(image, box: f.step.shape?.box ?? box)
                guard let s = a.mask.flatMap({ Self.shape($0, id: "pick", kind: kind, score: a.fit) }) else { return nil }
                frame = SkimFollow.Tracked(t: f.t, step: SkimFollow.Step(box: s.box, held: true, shape: s), sure: .sure,
                                           cues: SkimFollow.Cues(tracker: a.fit, agree: nil, area: s.area, last: nil, refound: false, score: a.there, rivals: 0, lost: 0, look: f.cues?.look))
            }
            guard try tam.finds(image) else { return nil }
        } catch { return nil }
        return (tam, frame)
    }

    /// One frame of one direction followed by EdgeTAM: the model's mask as the shape there, and how sure the frame is
    /// from the decoder's own figures (how well the mask fits, as the tracker's figure; whether the thing is there).
    private func followed(_ w: Way, _ tam: SkimEdgeTAM.Session, image: CGImage, t: Double, print: VNFeaturePrintObservation?) throws -> SkimFollow.Tracked {
        let a = try tam.next(image)
        let shape = a.mask.flatMap { Self.shape($0, id: w.shapeID, kind: w.trail.kind, score: a.fit) }
        let last = w.area
        var refound = false
        if shape != nil { refound = w.wasLost; w.lost = 0 } else { w.lost += 1 }
        let sure = SkimFollow.tamSureness(fit: shape != nil ? a.fit : nil, found: shape != nil, area: shape?.area, last: last, start: w.startArea, refound: refound)
        let cues = SkimFollow.Cues(tracker: a.fit, agree: nil, area: shape?.area, last: last, refound: refound, score: a.there, rivals: 0, lost: w.lost,
                                   look: Self.logsLook ? Self.look(image, shape: shape, first: false, print: print) : nil)
        w.wasLost = shape == nil
        if let shape { w.area = shape.area; w.carry = shape }
        return SkimFollow.Tracked(t: t, step: SkimFollow.Step(box: shape?.box, held: shape != nil, shape: shape), sure: sure, cues: cues)
    }

    /// A mask as one shape of the track (nil: nothing in it worth an outline).
    private static func shape(_ m: LookMasks.Plane, id: String, kind: LookMasks.Kind, score: Double) -> LookMasks.Found? {
        guard let box = LookMasks.box(m) else { return nil }
        let outline = LookMasks.outline(m)
        guard !outline.isEmpty else { return nil }
        return LookMasks.Found(id: id, kind: kind, score: score, box: box, area: LookMasks.area(m), outline: outline)
    }

    /// The track, with EdgeTAM's turn taken for it when it can follow this kind here and given back however it ends.
    private func run(_ j: Job, url: URL, kind: LookMasks.Kind, box: LookMasks.Box, t0: Double, prompted: Bool) async throws {
        let models = SkimFollow.boxed(kind) ? await SkimEdgeTAM.Hall.shared.enter() : nil
        do { try await run(j, url: url, kind: kind, box: box, t0: t0, prompted: prompted, models: models) } catch {
            if models != nil { await SkimEdgeTAM.Hall.shared.leave() }
            throw error
        }
        if models != nil { await SkimEdgeTAM.Hall.shared.leave() }
    }

    private func run(_ j: Job, url: URL, kind: LookMasks.Kind, box: LookMasks.Box, t0: Double, prompted: Bool, models: SkimEdgeTAM.Models?) async throws {
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw Failed(why: "the clip has no picture") }
        let natural = try await track.load(.naturalSize), length = try await asset.load(.duration).seconds
        let fps = Double(try await track.load(.nominalFrameRate))
        guard let size = SkimFollow.proxySize(width: Int(natural.width.rounded()), height: Int(natural.height.rounded())), length.isFinite, length > 0 else {
            throw Failed(why: "the clip couldn’t be read")
        }
        let span = j.span.map { (from: min($0.from, length), to: min($0.to, length)) } ?? (from: 0, to: length)
        if j.span != nil { lock.withLock { j.span = span } }   // the fix's stretch inside the clip, as the poll says it
        lock.withLock { j.expected = Int(((span.to - span.from) * (fps > 0 ? fps : 30)).rounded()) }
        let start = min(max(span.from, t0), max(span.from, span.to - 0.001))

        // The chosen shape's feature print, from the first frame read, to find it again after it is lost.
        var print: VNFeaturePrintObservation?
        var startBox = box
        /// EdgeTAM's start frame's shape, for the way back.
        var started: LookMasks.Found?

        // Forward from the frame it was chosen on.
        let fwd = Way(SkimFollower.Trail(kind: kind, box: box), prompted: prompted, fps: fps)
        var first = true
        try read(track: track, asset: asset, size: size, from: start, to: span.to) { t, image in
            if self.stopped(j) { return false }
            var f = self.frame(fwd, j, image: image, t: t, first: first, print: print)
            if first {
                if let models, let began = self.begin(models, image: image, first: f, kind: kind, box: box) {
                    f = began.frame
                    fwd.tam = began.session; fwd.carry = f.step.shape; fwd.area = f.step.shape?.area
                    if fwd.startArea == nil { fwd.startArea = f.step.shape?.area }   // the start frame's area, for tamSureness
                    if let id = f.step.shape?.id { fwd.shapeID = id }
                    started = f.step.shape
                    self.lock.withLock { j.engine = "edgetam" }
                }
                if let s = f.step.shape { startBox = s.box }
                if SkimFollow.boxed(kind) { print = Self.featurePrint(image, box: f.step.shape?.box ?? box) }
                first = false
            } else if self.meets(f, j, fps: fps, size: size) {
                self.lock.withLock { j.met.to = t }; return false
            }
            return self.add(f, to: j)
        }
        guard !stopped(j) else { return }

        // Back to the start, a second at a time, each stretch from its end to its start.
        let back = Way(SkimFollower.Trail(kind: kind, box: startBox), prompted: prompted, fps: fps)
        back.startArea = fwd.startArea
        // EdgeTAM goes back from the same start frame: its memory of that frame alone, then each frame before it.
        if let tam = fwd.tam {
            tam.rewind()
            back.tam = tam; fwd.tam = nil
            back.carry = started; back.area = started?.area; back.shapeID = fwd.shapeID
        }
        for c0 in SkimFollow.backChunks(from: start, chunk: 1) where c0.to > span.from {
            let c = (from: max(c0.from, span.from), to: c0.to)
            var frames: [(t: Double, image: CGImage)] = []
            try read(track: track, asset: asset, size: size, from: c.from, to: c.to) { t, image in
                guard t < c.to - 1e-4, let copy = Self.copied(image) else { return !self.stopped(j) }
                frames.append((t, copy)); return !self.stopped(j)
            }
            for (t, image) in frames.reversed() {
                guard !stopped(j) else { return }
                let f = frame(back, j, image: image, t: t, first: false, print: print)
                if meets(f, j, fps: fps, size: size) { lock.withLock { j.met.from = t }; return }
                guard add(f, to: j) else { return }
            }
        }
    }

    /// A fix that goes until it agrees: whether its way ends at frame `f`, the track's own frame kept there: the fix is
    /// not sure of it (`SkimFollow.fixEnds`), or it holds the shape the track already held there.
    private func meets(_ f: SkimFollow.Tracked, _ j: Job, fps: Double, size: (width: Int, height: Int)) -> Bool {
        guard let base = j.base else { return false }
        if SkimFollow.fixEnds(f) { return true }
        guard let b = SkimFollow.nearest(base, t: f.t, within: 0.5 / (fps > 0 ? fps : 30)) else { return false }
        return SkimFollow.agrees(f, b, width: size.width, height: size.height)
    }

    /// The shapes in a frame for one direction of the track: through the window around the followed box
    /// (`SkimFollow.window`, `SetsMasks.near`), or the whole frame on the first frame, every `SkimFollow.fullEvery`
    /// frames, while the shape is lost, after the tracker wavered, for the sky and the background, and when the shape
    /// runs into the window's edge.
    private func shapes(_ w: Way, _ image: CGImage) -> [LookMasks.Found] {
        // Outlined by clicks: the prompted segmenter, prompted with the box followed so far a little grown. An outline
        // that jumps or runs away (SkimFollow.promptHolds) is still followed, but its frame is marked shaky, so the strip
        // shows where to look. (Dropping those frames cost J&F .61 → .46 on DAVIS val.) Lost a while, it falls back to
        // Vision's shapes, which the feature print can find it among again. A frame the segmenter gives nothing for
        // (it failed, or was busy: measured 2026-12-04 under load, every frame of two clips, which then read as lost
        // and the track empty for 60–80 % of the clip) takes Vision's own shapes too, marked shaky.
        w.promptJumped = false; w.missed = nil
        if w.prompted, w.lost < SkimFollow.lostFor, let box = w.trail.box {
            let a = SkimPrompt.outlineSync(image, box: SkimFollow.grown(box, by: SkimFollow.promptGrow))
            if let s = a.found {
                w.promptJumped = !SkimFollow.promptHolds(area: s.area, last: w.area, start: w.startArea)
                if w.startArea == nil { w.startArea = s.area }
                return [s]
            }
            w.promptJumped = true; w.missed = a.why
        }
        if SkimFollow.boxed(w.trail.kind), w.lost == 0, !w.wavered, w.sinceFull < SkimFollow.fullEvery,
           let box = w.trail.box, let window = SkimFollow.window(around: box),
           let near = SetsMasks.near(image, window: window) {
            let m = SkimFollow.match(kind: w.trail.kind, box: box, in: near)
            if let m, !SkimFollow.cut(m.box, by: window) { w.sinceFull += 1; return near }
        }
        w.sinceFull = 0
        return SetsMasks.masks(image) ?? []
    }

    /// A frame the prompted segmenter failed on, counted on the job for the Follow line's note (`SkimFollow.promptNote`).
    private func noteMiss(_ w: Way, _ j: Job) {
        guard let why = w.missed else { return }
        lock.withLock { j.missed += 1; if j.missedWhy == nil { j.missedWhy = why } }
    }

    /// One frame of one direction: the trail's step, the shape found again by its feature print when it has been lost
    /// a while, and how sure the frame is.
    private func follow(_ w: Way, image: CGImage, t: Double, found: [LookMasks.Found], first: Bool, print: VNFeaturePrintObservation?) -> SkimFollow.Tracked {
        var (step, figure, agree, rivals) = w.trail.step(image, found: found, first: first)
        var refound = false
        if step.shape == nil, SkimFollow.boxed(w.trail.kind) {
            w.lost += 1
            if w.lost >= SkimFollow.lostFor, let print {
                let c = found.filter { SkimFollow.refindable(w.trail.kind, as: $0.kind) }.compactMap { s -> (id: String, kind: LookMasks.Kind, distance: Double)? in
                    guard let p = Self.featurePrint(image, box: s.box) else { return nil }
                    var d: Float = 0
                    guard (try? p.computeDistance(&d, to: print)) != nil else { return nil }
                    return (s.id, s.kind, Double(d))
                }
                if let id = SkimFollow.refound(w.trail.kind, among: c), let s = found.first(where: { $0.id == id }) {
                    w.trail.place(s)
                    step = SkimFollow.Step(box: s.box, held: true, shape: s)
                    refound = true; figure = nil; agree = nil
                }
            }
        }
        if step.shape != nil { refound = refound || w.wasLost; w.lost = 0 }
        var sure = SkimFollow.sureness(tracker: figure, found: step.shape != nil, area: step.shape?.area, last: w.area, refound: refound)
        if w.promptJumped, sure == .sure { sure = .shaky }
        let cues = SkimFollow.Cues(tracker: figure, agree: agree, area: step.shape?.area, last: w.area, refound: refound,
                                   score: step.shape?.score, rivals: rivals, lost: w.lost,
                                   look: Self.logsLook ? Self.look(image, shape: step.shape, first: first, print: print) : nil)
        w.wasLost = step.shape == nil
        w.wavered = (figure ?? 1) < SkimFollow.steady
        if let a = step.shape?.area { w.area = a }
        return SkimFollow.Tracked(t: t, step: step, sure: sure, cues: cues)
    }

    /// Reads the clip's frames from `from` to `to` seconds at `size`, each handed to `each` with its time; `each`
    /// answers false to stop.
    private func read(track: AVAssetTrack, asset: AVAsset, size: (width: Int, height: Int), from: Double, to: Double,
                      each: (Double, CGImage) throws -> Bool) throws {
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: size.width,
            kCVPixelBufferHeightKey as String: size.height,
            kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
        ])
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { throw Failed(why: "the clip’s picture couldn’t be decoded") }
        reader.add(output)
        reader.timeRange = CMTimeRange(start: CMTime(seconds: from, preferredTimescale: 600_000), end: CMTime(seconds: to, preferredTimescale: 600_000))
        guard reader.startReading() else { throw Failed(why: "the clip couldn’t be read") }
        defer { reader.cancelReading() }
        while let sample = output.copyNextSampleBuffer() {
            guard let buffer = CMSampleBufferGetImageBuffer(sample) else { continue }
            let t = CMSampleBufferGetPresentationTimeStamp(sample).seconds
            guard t.isFinite, t >= from - 1e-4 else { continue }
            var image: CGImage?
            VTCreateCGImageFromCVPixelBuffer(buffer, options: nil, imageOut: &image)
            guard let image else { continue }
            if try !each(t, image) { return }
        }
        if reader.status == .failed { throw Failed(why: "the clip couldn’t be decoded") }
    }

    /// A frame's own copy of its pixels (a decoded frame shares the reader's buffers, which it reuses).
    private static func copied(_ image: CGImage) -> CGImage? {
        guard let ctx = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        else { return nil }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        return ctx.makeImage()
    }

    /// The feature-print distance from what is in `shape`'s box to the start frame's print (0 on the start frame).
    private static func look(_ image: CGImage, shape: LookMasks.Found?, first: Bool, print: VNFeaturePrintObservation?) -> Double? {
        if first, shape != nil { return 0 }
        guard let shape, let print, let p = featurePrint(image, box: shape.box) else { return nil }
        var d: Float = 0
        guard (try? p.computeDistance(&d, to: print)) != nil else { return nil }
        return Double(d)
    }

    /// Vision's feature print of what is in `box` (fractions from the top left) of `image`.
    private static func featurePrint(_ image: CGImage, box: LookMasks.Box) -> VNFeaturePrintObservation? {
        let r = SkimFollower.rect(SkimFollow.flipped(box)).intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
        guard r.width > 0.01, r.height > 0.01 else { return nil }
        let req = VNGenerateImageFeaturePrintRequest()
        req.regionOfInterest = r
        guard (try? VNImageRequestHandler(cgImage: image, options: [:]).perform([req])) != nil else { return nil }
        return req.results?.first
    }
}
