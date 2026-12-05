import AVFoundation
import CryptoKit
import Foundation

/// Reads one file's sound for Skim's sound track (`skimSound`, `SkimSound` is the answer): the file is decoded once at
/// 22 050 Hz (up to two channels): its loudness measured on every buffer (`SkimLoudness`), its first 10 minutes kept
/// as mono (the channels' mean, as Beat This! reads them) for the beat rows (`SkimBeats.rows`, the learned tracker when
/// the app has it). One file at a time at `.utility`, so nothing competes with scrub or play; asking twice for a file
/// on its way waits for that one. Answers are kept by the file's key (its path, size and date; for bytes the page sends,
/// their SHA-256) in memory and in the app's own Caches folder (`skim-sound/`, JSON, the oldest dropped past 4 000
/// files), so a reload or a relaunch answers at once. Nothing else is written; the sound itself is never kept.
actor SkimSoundWork {
    static let shared = SkimSoundWork()

    enum Outcome: Sendable { case done(Data), failed(String) }

    private var memo: [String: Data] = [:]
    private var inflight: [String: Task<Outcome, Never>] = [:]
    private var tail: Task<Void, Never>?

    /// A file the Mac can read.
    func answer(_ url: URL) async -> Outcome {
        let key = Self.key(url)
        return await once(key) { await Self.measure(url, key: key, sha: Self.sha(url)) }
    }

    /// Bytes the page sent (a song it picked): hashed, then read from a temporary copy that is removed after.
    func answer(bytes: Data, name: String) async -> Outcome {
        let sha = await Task.detached(priority: .utility) { Self.hex(SHA256.hash(data: bytes)) }.value
        let key = "sha:" + sha
        return await once(key) {
            let ext = (name as NSString).pathExtension.lowercased()
            let u = FileManager.default.temporaryDirectory.appendingPathComponent("lumina-sound-\(UUID().uuidString).\(["mp3", "m4a", "wav", "aif", "aiff", "aac", "caf", "mp4", "mov"].contains(ext) ? ext : "m4a")")
            do { try bytes.write(to: u, options: .atomic) } catch { return .failed("The music couldn’t be read.") }
            defer { try? FileManager.default.removeItem(at: u) }
            return await Self.measure(u, key: key, sha: sha)
        }
    }

    private func once(_ key: String, _ work: @escaping @Sendable () async -> Outcome) async -> Outcome {
        if let d = memo[key] { return .done(d) }
        if let d = Self.load(key) { remember(key, d); return .done(d) }
        if let t = inflight[key] { return await t.value }
        let before = tail
        let t = Task.detached(priority: .utility) { () -> Outcome in
            await before?.value
            return await work()
        }
        inflight[key] = t
        tail = Task.detached(priority: .utility) { _ = await t.value }
        let out = await t.value
        inflight[key] = nil
        if case .done(let d) = out { remember(key, d); Self.store(key, d) }
        return out
    }

    private func remember(_ key: String, _ d: Data) {
        if memo.count >= 256 { memo.removeAll() }
        memo[key] = d
    }

    // MARK: reading

    nonisolated static func measure(_ url: URL, key: String, sha: String?) async -> Outcome {
        let read: (mono: [Float], loud: SkimLoudness, dur: Double, capped: Bool)
        do { read = try await Self.read(url) } catch { return .failed((error as? Failed)?.description ?? "The sound couldn’t be read.") }
        let model = SkimBeatModel.bundled()
        let rows = SkimBeats.rows(read.mono, rate: SkimMel.rate, model: model.map { m in { m.run($0) } })
        let o = SkimSound.json(key: key, sha: sha, dur: read.dur, rate: SkimMel.rate, rows: rows,
                               beatsUpTo: read.capped ? SkimSound.beatSeconds : nil, loud: read.loud)
        guard let d = try? JSONSerialization.data(withJSONObject: o) else { return .failed("The sound couldn’t be read.") }
        return .done(d)
    }

    struct Failed: Error, CustomStringConvertible { let description: String }

    /// The sound decoded once: loudness on all of it, mono for the beats on its first `SkimSound.beatSeconds`.
    nonisolated static func read(_ url: URL) async throws -> (mono: [Float], loud: SkimLoudness, dur: Double, capped: Bool) {
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .audio).first else { throw Failed(description: "The file has no sound.") }
        var source = 2
        if let f = try await track.load(.formatDescriptions).first, let d = CMAudioFormatDescriptionGetStreamBasicDescription(f) {
            source = Int(d.pointee.mChannelsPerFrame)
        }
        let c = min(2, max(1, source))
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMIsFloatKey: true, AVLinearPCMBitDepthKey: 32,
            AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false,
            AVNumberOfChannelsKey: c, AVSampleRateKey: SkimMel.rate,
        ])
        guard reader.canAdd(output) else { throw Failed(description: "The sound couldn’t be decoded.") }
        reader.add(output)
        guard reader.startReading() else { throw Failed(description: "The file couldn’t be read.") }
        defer { reader.cancelReading() }
        var loud = SkimLoudness(rate: SkimMel.rate, channels: c)
        let keep = Int(SkimSound.beatSeconds * SkimMel.rate)
        var mono = [Float](), frames = 0
        var chunk = [Float]()
        while let sample = output.copyNextSampleBuffer() {
            guard let block = CMSampleBufferGetDataBuffer(sample) else { continue }
            let bytes = CMBlockBufferGetDataLength(block), n = bytes / 4
            if chunk.count != n { chunk = [Float](repeating: 0, count: n) }
            chunk.withUnsafeMutableBytes { _ = CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: bytes, destination: $0.baseAddress!) }
            loud.add(chunk)
            let f = n / c
            frames += f
            if mono.count < keep {
                let take = min(f, keep - mono.count)
                if c == 1 { mono.append(contentsOf: chunk[0..<take]) }
                else { for i in 0..<take { mono.append((chunk[2 * i] + chunk[2 * i + 1]) / 2) } }
            }
            if Task.isCancelled { throw CancellationError() }
        }
        if reader.status == .failed { throw Failed(description: "The sound couldn’t be decoded.") }
        loud.finish()
        return (mono, loud, Double(frames) / SkimMel.rate, frames > keep)
    }

    /// The file's path, size and date: a file replaced by another of the same name is read again.
    nonisolated static func key(_ url: URL) -> String {
        let v = try? url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        return url.standardizedFileURL.path + "|" + String(v?.fileSize ?? 0) + "|" + String(v?.contentModificationDate?.timeIntervalSince1970 ?? 0)
    }

    /// Lowercase hex SHA-256 of the file's bytes, for files up to `SkimSound.shaLimit`; nil past it.
    nonisolated static func sha(_ url: URL) -> String? {
        guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= SkimSound.shaLimit,
              let h = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? h.close() }
        var hasher = SHA256()
        while let d = try? h.read(upToCount: 1 << 20), !d.isEmpty { hasher.update(data: d) }
        return hex(hasher.finalize())
    }

    nonisolated static func hex<D: Sequence>(_ d: D) -> String where D.Element == UInt8 {
        d.map { String(format: "%02x", $0) }.joined()
    }

    // MARK: the cache

    nonisolated static var folder: URL? {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("skim-sound", isDirectory: true)
    }

    /// One file per key, version and whether the learned tracker is in the app (a build that gains it reads again).
    nonisolated static func file(_ key: String) -> URL? {
        let has = Bundle.main.url(forResource: SkimBeatModel.name, withExtension: "mlmodelc") != nil
        let name = hex(SHA256.hash(data: Data("v\(SkimSound.version)|m\(has ? 1 : 0)|\(key)".utf8)))
        return folder?.appendingPathComponent(name + ".json")
    }

    nonisolated static func load(_ key: String) -> Data? {
        guard let u = file(key), let d = try? Data(contentsOf: u) else { return nil }
        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: u.path)
        return d
    }

    nonisolated static func store(_ key: String, _ d: Data) {
        guard let dir = folder, let u = file(key) else { return }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? d.write(to: u, options: .atomic)
        guard let all = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey]),
              all.count > 4000 else { return }
        let old = all.sorted { a, b in
            let x = (try? a.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let y = (try? b.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return x < y
        }
        for f in old.prefix(all.count - 3000) { try? FileManager.default.removeItem(at: f) }
    }

    /// The answer as the page gets it.
    nonisolated static func object(_ o: Outcome, key: String? = nil) -> Any {
        switch o {
        case .done(let d): return (try? JSONSerialization.jsonObject(with: d)) ?? ["v": 1, "error": "The sound couldn’t be read."]
        case .failed(let why): return ["v": 1, "key": key ?? NSNull(), "error": why] as [String: Any]
        }
    }
}
