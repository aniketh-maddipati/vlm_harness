import CoreGraphics
import Foundation
import ImageIO
import Vision

/// What Vision can say about a photo, for the ask line (`lumina.tags`): the scene's labels ("dog",
/// "beach", "food"), how many faces, and the words of any text in it. Found on the embedded
/// preview, never a RAW decode, as `SetsNear` and `SetsMasks` do: the bytes are the preview
/// `SetsIngest` already reads, so a pulled card or a closed shoot stops this as it stops every
/// other read. All of it runs on the Mac; nothing is downloaded and nothing is written.
///
/// Requests, each pinned to one revision so the same photo gives the same tags until this file
/// says otherwise: `VNClassifyImageRequest` (Apple's fixed taxonomy), `VNDetectFaceRectanglesRequest`
/// (a count only, no landmarks, nobody recognised) and `VNRecognizeTextRequest` at the accurate level
/// with no language correction. The fast level misread lit and stylised signs (an SD card's
/// "GOODFELLAS" came back "dftllas" on one frame and nothing on the next; accurate read
/// "ooddfellas" on both, and a shop's "cold beer"), for about 55 ms more per photo on an M-series
/// Mac (58 card photos 5.0 s → 8.1 s with the reads). What is kept of their answers is `LookTags`.
///
/// Thread-safe. One photo at a time at `.utility`, one finding per photo however many ask.
nonisolated final class SetsTags: @unchecked Sendable {
    /// The preview's long edge when it is tagged, as `SetsMasks` reads it.
    static let pixels = 1024
    static let classifyRevision = VNClassifyImageRequestRevision2
    static let facesRevision = VNDetectFaceRectanglesRequestRevision3
    static let textRevision = VNRecognizeTextRequestRevision3
    /// The most photos one `tags` op may name; the page asks 16 at a time.
    static let batchLimit = 64

    private let ingest: SetsIngest
    private let capacity: Int
    private let lock = NSLock()
    private var found: [SetsIngest.Preview: LookTags.Tags] = [:]
    private var order: [SetsIngest.Preview] = []                     // oldest first
    private var waiting: [SetsIngest.Preview: [(LookTags.Tags?) -> Void]] = [:]
    private let queue = OperationQueue()
    private(set) var measured = 0

    /// `capacity`: photos whose tags are kept (a few hundred bytes each).
    init(ingest: SetsIngest, capacity: Int = 8000) {
        self.ingest = ingest
        self.capacity = max(1, capacity)
        queue.name = "lumina.tags"
        queue.maxConcurrentOperationCount = 1
        queue.qualityOfService = .utility
    }

    var count: Int { lock.withLock { found.count } }

    /// A photo's tags if they are already found; never starts a request.
    func held(_ p: SetsIngest.Preview) -> LookTags.Tags? { lock.withLock { found[p] } }

    /// A photo's tags, nil when it can't be read (no preview, the card is out, the shoot is
    /// closed, Vision refuses every request).
    func tags(_ p: SetsIngest.Preview) async -> LookTags.Tags? {
        await withCheckedContinuation { (c: CheckedContinuation<LookTags.Tags?, Never>) in
            let start: Bool = lock.withLock {
                if let hit = found[p] { c.resume(returning: hit); return false }
                let first = waiting[p] == nil
                waiting[p, default: []].append { c.resume(returning: $0) }
                return first
            }
            guard start else { return }
            queue.addOperation { [weak self] in
                guard let self else { return }
                let t = self.measure(p)
                let callbacks: [(LookTags.Tags?) -> Void] = self.lock.withLock {
                    if let t { self.store(p, t); self.measured += 1 }
                    return self.waiting.removeValue(forKey: p) ?? []
                }
                for cb in callbacks { cb(t) }
            }
        }
    }

    /// The `tags` op's answer: each photo's path to `{labels, faces, text}`, or to null when it
    /// can't be tagged. In turn, so a card pulled mid-batch ends the rest at once.
    func answer(_ previews: [SetsIngest.Preview]) async -> [String: Any] {
        var out: [String: Any] = [:]
        for p in previews.prefix(Self.batchLimit) {
            if let t = await tags(p) { out[p.rel] = t.dictionary } else { out[p.rel] = NSNull() }
        }
        return out
    }

    private func store(_ p: SetsIngest.Preview, _ t: LookTags.Tags) {
        if found.updateValue(t, forKey: p) == nil { order.append(p) }
        while order.count > capacity { found.removeValue(forKey: order.removeFirst()) }
    }

    private func measure(_ p: SetsIngest.Preview) -> LookTags.Tags? {
        guard !ingest.isGone(p.rel), let jpeg = try? ingest.preview(p) else { return nil }
        let t = Self.tags(jpeg: jpeg)
        if t == nil { LuminaLog.app.debug("tags: Vision gave nothing for a preview") }
        return t
    }

    /// The tags of an upright JPEG, found at `pixels` on the long edge.
    static func tags(jpeg: Data) -> LookTags.Tags? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: pixels]
        return CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary).flatMap { tags($0) }
    }

    /// The tags of a picture. Nil only when no request ran.
    static func tags(_ image: CGImage) -> LookTags.Tags? {
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        let scene = VNClassifyImageRequest()
        scene.revision = classifyRevision
        let faces = VNDetectFaceRectanglesRequest()
        faces.revision = facesRevision
        let text = VNRecognizeTextRequest()
        text.revision = textRevision
        text.recognitionLevel = .accurate
        text.usesLanguageCorrection = false
        // Each on its own: one request failing (or unsupported on this Mac) leaves the others.
        let sceneRan = (try? handler.perform([scene])) != nil
        let facesRan = (try? handler.perform([faces])) != nil
        let textRan = (try? handler.perform([text])) != nil
        guard sceneRan || facesRan || textRan else { return nil }
        var out = LookTags.Tags()
        if sceneRan { let found = (scene.results ?? []).map { (identifier: $0.identifier, confidence: Double($0.confidence)) }; out.labels = LookTags.labels(found); out.sure = LookTags.labels(found, from: LookTags.sureConfidence) }
        if facesRan { out.faces = LookTags.faces(faces.results?.count ?? 0) }
        if textRan { out.text = LookTags.words((text.results ?? []).compactMap { $0.topCandidates(1).first?.string }) }
        return out
    }
}
