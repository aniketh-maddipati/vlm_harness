import CoreGraphics
import Foundation
import Vision

/// Skim's `lumina.video.layers`: every layer in the frame the Viewer is on, found on the Mac without a click
/// (`SkimLayers` has the why and the maths). Vision's prompted segmenter (`GenerateIterativeSegmentationRequest`,
/// macOS 27, the model `SkimPrompt` already uses) is asked about each person Vision's human detector boxes, then about a
/// spread of points; each new answer is listed at once, so the page shows layers as they come (the search of one
/// frame takes a few seconds, in the background at `.utility`). A layer Vision's classifier calls a person is marked
/// one. One frame is searched at a time: asking about another stops the search under way. The layers of the last few
/// frames stay in memory (outlines only); nothing is written and nothing leaves the Mac.
nonisolated enum SkimLayerFinder {
    /// The answer when there is nothing to give: before macOS 27, a frame that is not one, a search let go.
    static func none(_ state: String) -> [String: Any] { ["state": state, "n": 0, "layers": [] as [Any]] }

    /// The layers of the frame `key` names, from the `from`-th on, and how the search stands: "run", "done", "no"
    /// (it can't run here) or "gone" (this frame's search was let go and no frame came with the call). The first call
    /// for a key brings the frame (a base64 JPEG the page drew from its own video) and starts the search.
    static func layers(key: String, frame: String?, from: Int, near: LookMasks.Point? = nil) async -> [String: Any] {
        #if compiler(>=6.4)
        guard #available(macOS 27.0, *) else { return none("no") }
        return await Session.shared.poll(key: key, frame: frame, from: from, near: near)
        #else
        return none("no")
        #endif
    }

    /// The layers listed for a frame and how far its search is ("run", "done", "no"; "gone": never started or dropped),
    /// for what reads them after the page has (SkimLayerNames).
    static func found(key: String) async -> (state: String, layers: [LookMasks.Found]) {
        #if compiler(>=6.4)
        guard #available(macOS 27.0, *) else { return ("no", []) }
        return await Session.shared.found(key)
        #else
        return ("no", [])
        #endif
    }

    #if compiler(>=6.4)
    @available(macOS 27.0, *)
    actor Session {
        static let shared = Session()

        func found(_ key: String) -> (state: String, layers: [LookMasks.Found]) { jobs[key].map { ($0.state, $0.layers) } ?? ("gone", []) }

        private struct Job {
            var layers: [LookMasks.Found] = []
            var smalls: [SkimLayers.Small] = []
            var state = "run"
            var ms = 0.0
            /// Where the pointer is on the frame (fractions from the top left), when the page says: asked about first.
            var near: LookMasks.Point?
        }
        private var jobs: [String: Job] = [:]
        /// The keys in the order last asked for; the oldest goes first.
        private var order: [String] = []
        private var running: (key: String, task: Task<Void, Never>)?

        func poll(key: String, frame: String?, from: Int, near: LookMasks.Point? = nil) -> [String: Any] {
            if jobs[key] == nil {
                guard let frame, !frame.isEmpty, frame.utf8.count <= SetsMasks.frameLimit else { return SkimLayerFinder.none("gone") }
                start(key, frame)
            }
            order.removeAll { $0 == key }; order.append(key)
            guard var job = jobs[key] else { return SkimLayerFinder.none("gone") }
            if job.state == "run", job.near != near { job.near = near; jobs[key] = job }
            let f = max(0, min(from, job.layers.count))
            return ["state": job.state, "n": job.layers.count, "layers": job.layers[f...].map(\.dictionary), "ms": job.ms.rounded()]
        }

        private func start(_ key: String, _ frame: String) {
            // One search at a time; half a search is not kept.
            if let r = running {
                r.task.cancel()
                if jobs[r.key]?.state == "run" { jobs[r.key] = nil; order.removeAll { $0 == r.key } }
            }
            jobs[key] = Job()
            order.append(key)
            while order.count > SkimLayers.frames { jobs[order.removeFirst()] = nil }
            running = (key, Task.detached(priority: .utility) { await Session.shared.run(key, frame) })
        }

        private func finish(_ key: String, _ state: String, since t0: Date) {
            guard var job = jobs[key], job.state == "run" else { return }
            job.state = state; job.smalls = []; job.ms = Date().timeIntervalSince(t0) * 1000
            jobs[key] = job
            if running?.key == key { running = nil }
        }

        private func run(_ key: String, _ frame: String) async {
            let t0 = Date()
            guard let cg = SetsMasks.image(frame: frame) else { finish(key, "no", since: t0); return }
            let probe = GenerateIterativeSegmentationRequest(seedPoint: NormalizedPoint(x: 0.5, y: 0.5))
            if await SkimPrompt.Session.assetState(probe) != "ready" {
                do { try await probe.downloadAssets() } catch { finish(key, "no", since: t0); return }
            }
            let w = cg.width, h = cg.height, radius = max(2, max(w, h) / 128)
            let guide = SkimLayers.snaps ? SetsMasks.luminance(cg) : nil
            // Vision's answers are compared small and worked out only inside their own box (SkimLayers.crop).
            let s = Double(SkimLayers.side) / Double(max(w, h)), sw = max(1, Int((Double(w) * s).rounded())), sh = max(1, Int((Double(h) * s).rounded()))
            let pad = 2 * radius + 2, aspect = Double(w) / Double(h)
            // One handler for the frame: about 5 % off each ask.
            let handler = ImageRequestHandler(cg)
            var answered = 0
            // The people first, each from their own box (Vision's human detector tells people who touch apart), then
            // the spread of points, those no layer covers yet first and the ones nearest the pointer before the rest.
            var boxes = Self.people(cg)[...], left = SkimLayers.seeds(width: w, height: h), gapsAsked = false
            while true {
                if Task.isCancelled { return }
                guard let job = jobs[key], job.state == "run" else { return }
                if Date().timeIntervalSince(t0) > SkimLayers.budget || job.layers.count >= SkimLayers.most { break }
                let r: GenerateIterativeSegmentationRequest, person: Bool
                if let b = boxes.popFirst() { r = GenerateIterativeSegmentationRequest(seedBox: b); person = true }
                else if let i = SkimLayers.next(left, listed: job.smalls, near: job.near, aspect: aspect) {
                    let p = left.remove(at: i); r = GenerateIterativeSegmentationRequest(seedPoint: NormalizedPoint(x: p.x, y: 1 - p.y)); person = false
                } else if !gapsAsked {
                    // Last, the holes the layers leave: where the small things are (SkimLayers.gaps).
                    gapsAsked = true; left = SkimLayers.gaps(job.smalls); continue
                } else { break }
                r.qualityLevel = .balanced
                // Through the one gate every ask shares (SkimPrompt.Gate): a click's ask is never answered from another frame.
                guard let answer = try? await SkimPrompt.Gate.shared.answer(r, on: cg, handler: handler, seedOnly: true) else { continue }
                answered += 1
                // No await from here to the write: the job read is the job written.
                guard var job = jobs[key], job.state == "run", let small = Self.small(answer, sw, sh), SkimLayers.keeps(small, among: job.smalls),
                      let crop = SkimLayers.crop(small, width: w, height: h, pad: pad), var mask = Self.plane(answer, crop, w, h) else { continue }
                if let g = guide.flatMap({ SkimLayers.part($0, crop) }) { mask = LookMasks.guided(mask, guide: g, radius: radius) }
                guard let at = SkimLayers.placed(mask, in: crop, width: w, height: h), !at.outline.isEmpty else { continue }
                let found = LookMasks.Found(id: SkimLayers.id(job.layers.count + 1), kind: person || Self.person(cg, mask, crop) ? .person : .object, score: 1,
                                            box: at.box, area: at.area, outline: at.outline)
                job.smalls.append(small); job.layers.append(found)
                jobs[key] = job
            }
            finish(key, answered > 0 ? "done" : "no", since: t0)
        }

        /// Vision's answer drawn small, on / off: Core Graphics scales it, so no full-size copy is made to compare it.
        private static func small(_ answer: CGImage, _ w: Int, _ h: Int) -> SkimLayers.Small? {
            guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(),
                                      bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
            ctx.interpolationQuality = .low
            ctx.draw(answer, in: CGRect(x: 0, y: 0, width: w, height: h))
            guard let data = ctx.data else { return nil }
            return SkimLayers.small(bytes: UnsafePointer(data.assumingMemoryBound(to: UInt8.self)), rowBytes: ctx.bytesPerRow, width: w, height: h)
        }

        /// Vision's answer at the frame's size, the part inside `c` only, 0 … 1.
        private static func plane(_ answer: CGImage, _ c: SkimLayers.Crop, _ w: Int, _ h: Int) -> LookMasks.Plane? {
            guard let ctx = CGContext(data: nil, width: c.w, height: c.h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(),
                                      bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
            // The whole answer at the frame's size, moved so the crop is what the bitmap holds (Core Graphics counts up
            // from the bottom; a bitmap's first row is the picture's top row).
            ctx.draw(answer, in: CGRect(x: -c.x, y: -(h - c.y - c.h), width: w, height: h))
            guard let data = ctx.data else { return nil }
            let px = UnsafePointer(data.assumingMemoryBound(to: UInt8.self)), row = ctx.bytesPerRow
            var p = LookMasks.Plane(width: c.w, height: c.h)
            p.values.withUnsafeMutableBufferPointer { o in
                var y = 0
                while y < c.h { let line = px + y * row; var x = 0; let at = y * c.w; while x < c.w { o[at + x] = Float(line[x]) * (1 / 255); x += 1 }; y += 1 }
            }
            return p
        }

        private enum Seed { case box(NormalizedRect), point(LookMasks.Point) }

        /// The people in the frame as Vision's human detector boxes them (from the bottom left, as the segmenter takes
        /// them), the surest first, `SkimLayers.maxPeople` at most.
        private static func people(_ image: CGImage) -> [NormalizedRect] {
            let request = VNDetectHumanRectanglesRequest()
            request.upperBodyOnly = false
            guard (try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])) != nil else { return [] }
            return (request.results ?? []).filter { Double($0.confidence) >= SkimLayers.humanScore }.sorted { $0.confidence > $1.confidence }
                .prefix(SkimLayers.maxPeople).map { NormalizedRect(x: $0.boundingBox.minX, y: $0.boundingBox.minY, width: $0.boundingBox.width, height: $0.boundingBox.height) }
        }

        /// Whether Vision's classifier calls the layer a person: the layer's own part of the frame (`mask` is that
        /// part), grey outside the layer, so the answer is about the layer and not what is around it.
        private static func person(_ image: CGImage, _ mask: LookMasks.Plane, _ c: SkimLayers.Crop) -> Bool {
            guard c.w >= 16, c.h >= 16, mask.width == c.w, mask.height == c.h,
                  let crop = image.cropping(to: CGRect(x: c.x, y: c.y, width: c.w, height: c.h)),
                  let ctx = CGContext(data: nil, width: c.w, height: c.h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            ctx.draw(crop, in: CGRect(x: 0, y: 0, width: c.w, height: c.h))
            guard let data = ctx.data else { return false }
            // A bitmap's first row is the picture's top row.
            let px = data.assumingMemoryBound(to: UInt8.self), row = ctx.bytesPerRow
            mask.values.withUnsafeBufferPointer { m in
                var y = 0
                while y < c.h {
                    var x = 0
                    while x < c.w { if m[y * c.w + x] < 0.5 { let o = y * row + x * 4; px[o] = 128; px[o + 1] = 128; px[o + 2] = 128 }; x += 1 }
                    y += 1
                }
            }
            guard let cut = ctx.makeImage() else { return false }
            let request = VNClassifyImageRequest()
            guard (try? VNImageRequestHandler(cgImage: cut, options: [:]).perform([request])) != nil else { return false }
            return (request.results ?? []).contains { $0.identifier == "people" && Double($0.confidence) >= SkimLayers.personScore }
        }
    }
    #endif
}
