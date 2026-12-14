import CoreImage
import CryptoKit
import Foundation

/// Sort's edited tiles (owner, 2026-12-03: "if i edit something i want to see that in the sort"):
/// `lumina://render/<rel>?look=&px=&o=&l=&ori=&base=jpeg&lane=sort`. The photo's embedded JPEG (never
/// the RAW: Sort decodes no RAW, the RAW 9 tiers rule) developed through the same LookPipeline as Edit
/// and Export, at the tile's size, in the background at `.utility`, one at a time on its own queue, so it
/// never waits behind or holds up Edit's renders. Each result is kept with the shoot,
/// `shoots/<id>/edited/<sha>.jpg`, keyed by (rel, look, px, the rules file), so a reopen draws edited
/// tiles from disk without rendering. Remove Working Files clears the folder (SetsCleanup).
nonisolated final class SetsEditedTiles: @unchecked Sendable {
    struct Stats: Codable, Equatable, Sendable {
        var rendered = 0
        var fromDisk = 0
        var skipped = 0
        var failed = 0
        var lastRenderMs = 0.0
    }

    let pipeline: LookPipeline
    /// The rules file's own bytes, hashed into every key: refitted coefficients draw new tiles.
    let rulesKey: String
    private let lock = NSLock()
    private var _stats = Stats()
    var stats: Stats { lock.withLock { _stats } }
    private let queue: OperationQueue = {
        let q = OperationQueue(); q.name = "lumina.sort.edited"; q.maxConcurrentOperationCount = 1; q.qualityOfService = .utility; return q
    }()
    /// Disk reads of tiles already made: never behind a render.
    private let diskQueue: OperationQueue = {
        let q = OperationQueue(); q.name = "lumina.sort.edited.disk"; q.maxConcurrentOperationCount = 2; q.qualityOfService = .utility; return q
    }()

    init(rules: LookRules) throws {
        pipeline = try LookPipeline(rules: rules)
        let data = (try? JSONEncoder().encode(rules)) ?? Data()
        rulesKey = SHA256.hash(data: data).prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    /// Tile sizes the page may ask for: the grid's (720, the Mac's thumbnail) and the large view's.
    static func edge(_ px: Int) -> Int { max(64, min(2048, px)) }

    static let folderName = "edited"

    func key(rel: String, look: String, px: Int) -> String {
        let h = SHA256.hash(data: Data("\(rel)\u{0}\(look)\u{0}\(px)\u{0}\(rulesKey)".utf8))
        return h.prefix(16).map { String(format: "%02x", $0) }.joined()
    }

    /// The tile's JPEG: from `dir` when it was made before, else rendered and written there.
    /// `cancelled` is asked before the work starts (the page no longer wants it).
    /// `read`: the embedded JPEG's bytes as stored, handed to its callback. The app reads them through SetsIngest's bounded
    /// reader (usually its cache: the grid has just read them); nil reads the range from `url` here.
    func tile(url: URL, rel: String, look: String, px: Int, preview: LookBases.PreviewFallback, dir: URL?,
              read: ((@escaping (Result<Data, Error>) -> Void) -> Void)? = nil,
              masks: (() -> [LookMasks.Found]?)?, cancelled: @escaping () -> Bool, done: @escaping (Result<Data, Error>) -> Void) {
        let px = Self.edge(px)
        let file = dir?.appendingPathComponent(key(rel: rel, look: look, px: px) + ".jpg")
        diskQueue.addOperation { [self] in
            if let file, let data = try? Data(contentsOf: file), data.count > 2 {
                lock.withLock { _stats.fromDisk += 1 }
                return DispatchQueue.main.async { done(.success(data)) }
            }
            if cancelled() { lock.withLock { _stats.skipped += 1 }; return }
            let go: (Data?) -> Void = { [self] bytes in
                queue.addOperation { [self] in
                    if cancelled() { lock.withLock { _stats.skipped += 1 }; return }
                    let r = Result { try render(url: url, bytes: bytes, rel: rel, look: look, px: px, preview: preview, masks: masks) }
                    switch r {
                    case .success(let data):
                        if let file, let dir {
                            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                            try? SetsFileOps.replaceOwn(data, at: file)
                        }
                    case .failure: lock.withLock { _stats.failed += 1 }
                    }
                    DispatchQueue.main.async { done(r) }
                }
            }
            guard let read else { return go(nil) }
            read { [self] r in
                switch r {
                case .success(let bytes): go(bytes)
                case .failure(let e): lock.withLock { _stats.failed += 1 }; DispatchQueue.main.async { done(.failure(e)) }
                }
            }
        }
    }

    private func render(url: URL, bytes: Data?, rel: String, look: String, px: Int, preview: LookBases.PreviewFallback, masks: (() -> [LookMasks.Found]?)?) throws -> Data {
        let t0 = Date()
        let parsed = try Look.parse(look)
        var dev = try bytes.map { try LookPipeline.developPreview(data: $0, orientation: preview.orientation, longEdge: px, key: "preview|\(rel)|\(preview.offset)|\(preview.length)") }
            ?? LookPipeline.developPreview(url: url, offset: preview.offset, length: preview.length, orientation: preview.orientation, longEdge: px)
        dev = LookPatch.apply(parsed.fixes, to: dev, url: url, rules: pipeline.rules)
        if !parsed.locals.isEmpty, let found = masks?() { dev = dev.withMasks(found, key: LookPipeline.PhotoMasks.key(rel: rel, found)) }
        let data = try pipeline.jpeg(pipeline.apply(parsed, to: dev), quality: 0.88)
        lock.withLock { _stats.rendered += 1; _stats.lastRenderMs = Date().timeIntervalSince(t0) * 1000 }
        return data
    }
}
