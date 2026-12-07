import CoreGraphics
import Foundation
import Vision

/// Skim's `lumina.video.layers`: every layer in the frame the Viewer is on, found on the Mac without a click
/// (`SkimLayers` has the why and the maths). Vision's prompted segmenter (`GenerateIterativeSegmentationRequest`,
/// macOS 27, the model `SkimPrompt` already uses) is asked about each person Vision's human detector boxes, then about a
/// spread of points; each new answer has its edge
/// snapped to the frame's own edges and is listed at once, so the page shows layers as they come (the search of one
/// frame takes a few seconds, in the background at `.utility`). A layer Vision's classifier calls a person is marked
/// one. One frame is searched at a time: asking about another stops the search under way. The layers of the last few
/// frames stay in memory (outlines only); nothing is written and nothing leaves the Mac.
nonisolated enum SkimLayerFinder {
    /// The answer when there is nothing to give: before macOS 27, a frame that is not one, a search let go.
    static func none(_ state: String) -> [String: Any] { ["state": state, "n": 0, "layers": [] as [Any]] }

    /// The layers of the frame `key` names, from the `from`-th on, and how the search stands: "run", "done", "no"
    /// (it can't run here) or "gone" (this frame's search was let go and no frame came with the call). The first call
    /// for a key brings the frame (a base64 JPEG the page drew from its own video) and starts the search.
    static func layers(key: String, frame: String?, from: Int) async -> [String: Any] {
        #if compiler(>=6.4)
        guard #available(macOS 27.0, *) else { return none("no") }
        return await Session.shared.poll(key: key, frame: frame, from: from)
        #else
        return none("no")
        #endif
    }

    #if compiler(>=6.4)
    @available(macOS 27.0, *)
    actor Session {
        static let shared = Session()

        private struct Job {
            var layers: [LookMasks.Found] = []
            var smalls: [SkimLayers.Small] = []
            var state = "run"
            var ms = 0.0
        }
        private var jobs: [String: Job] = [:]
        /// The keys in the order last asked for; the oldest goes first.
        private var order: [String] = []
        private var running: (key: String, task: Task<Void, Never>)?

        func poll(key: String, frame: String?, from: Int) -> [String: Any] {
            if jobs[key] == nil {
                guard let frame, !frame.isEmpty, frame.utf8.count <= SetsMasks.frameLimit else { return SkimLayerFinder.none("gone") }
                start(key, frame)
            }
            order.removeAll { $0 == key }; order.append(key)
            guard let job = jobs[key] else { return SkimLayerFinder.none("gone") }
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
            let guide = SetsMasks.luminance(cg), radius = max(2, max(cg.width, cg.height) / 128)
            var answered = 0
            // The people first, each from their own box (Vision's human detector tells people who touch apart), then
            // the spread of points.
            let seeds = Self.people(cg).map { Seed.box($0) } + SkimLayers.seeds(width: cg.width, height: cg.height).map { Seed.point($0) }
            for seed in seeds {
                if Task.isCancelled || jobs[key] == nil { return }
                if Date().timeIntervalSince(t0) > SkimLayers.budget || (jobs[key]?.layers.count ?? 0) >= SkimLayers.most { break }
                let r: GenerateIterativeSegmentationRequest, person: Bool
                switch seed {
                case .box(let b): r = GenerateIterativeSegmentationRequest(seedBox: b); person = true
                case .point(let p): r = GenerateIterativeSegmentationRequest(seedPoint: NormalizedPoint(x: p.x, y: 1 - p.y)); person = false
                }
                r.qualityLevel = .balanced
                guard let m = try? await SkimPrompt.Session.mask(r, cg) else { continue }
                answered += 1
                // No await from here to the write: the job read is the job written.
                guard var job = jobs[key], job.state == "run", let s = SkimLayers.small(m), SkimLayers.keeps(s, among: job.smalls) else { continue }
                let mask = guide.map { LookMasks.guided(m, guide: $0, radius: radius) } ?? m
                guard let box = LookMasks.box(mask) else { continue }
                let found = LookMasks.Found(id: SkimLayers.id(job.layers.count + 1), kind: person || Self.person(cg, mask, box) ? .person : .object, score: 1,
                                            box: box, area: LookMasks.area(mask), outline: LookMasks.outline(mask))
                guard !found.outline.isEmpty else { continue }
                job.smalls.append(s); job.layers.append(found)
                jobs[key] = job
            }
            finish(key, answered > 0 ? "done" : "no", since: t0)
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

        /// Whether Vision's classifier calls the layer a person: the layer's box of the frame, grey outside the layer,
        /// so the answer is about the layer and not what is around it.
        private static func person(_ image: CGImage, _ mask: LookMasks.Plane, _ box: LookMasks.Box) -> Bool {
            let w = image.width, h = image.height
            let x0 = max(0, min(w - 1, Int(box.x * Double(w)))), y0 = max(0, min(h - 1, Int(box.y * Double(h))))
            let bw = max(1, min(w - x0, Int((box.w * Double(w)).rounded(.up)))), bh = max(1, min(h - y0, Int((box.h * Double(h)).rounded(.up))))
            guard bw >= 16, bh >= 16, mask.width == w, mask.height == h,
                  let crop = image.cropping(to: CGRect(x: x0, y: y0, width: bw, height: bh)),
                  let ctx = CGContext(data: nil, width: bw, height: bh, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            ctx.draw(crop, in: CGRect(x: 0, y: 0, width: bw, height: bh))
            guard let data = ctx.data else { return false }
            // A bitmap's first row is the picture's top row.
            let px = data.assumingMemoryBound(to: UInt8.self), row = ctx.bytesPerRow
            for y in 0..<bh {
                for x in 0..<bw where mask.values[(y0 + y) * w + x0 + x] < 0.5 {
                    let o = y * row + x * 4
                    px[o] = 128; px[o + 1] = 128; px[o + 2] = 128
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
