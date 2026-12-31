import CoreServices
import Foundation

/// What Import had already shown of a source, so its square can say "+12" for what came since: one 8-byte mark per file (its
/// path inside the source, and its size where the listing has one), never a name. In `import/known/<id>` in the container.
nonisolated struct ImportKnown {
    let dir: URL
    init(supportDir: URL) { dir = supportDir.appendingPathComponent("import/known", isDirectory: true) }
    private func file(_ id: String) -> URL { dir.appendingPathComponent(id) }

    /// FNV-1a: the same file gives the same mark on every launch (Swift's own hashes don't).
    static func mark(_ rel: String, _ size: Int = 0) -> UInt64 {
        var h: UInt64 = 0xcbf2_9ce4_8422_2325
        for b in rel.utf8 { h = (h ^ UInt64(b)) &* 0x100_0000_01b3 }
        for i in 0..<8 { h = (h ^ (UInt64(truncatingIfNeeded: size) >> (8 * UInt64(i)) & 0xff)) &* 0x100_0000_01b3 }
        return h
    }

    /// Nil: never looked at (or its file is damaged), so nothing in it counts as new.
    func read(_ id: String) -> Set<UInt64>? {
        guard let d = try? Data(contentsOf: file(id)), d.count % 8 == 0 else { return nil }
        return Set(stride(from: 0, to: d.count, by: 8).map { i in (0..<8).reduce(UInt64(0)) { $0 | UInt64(d[d.startIndex + i + $1]) << (8 * UInt64($1)) } })
    }

    func write(_ id: String, _ marks: Set<UInt64>) {
        var d = Data(capacity: marks.count * 8)
        for m in marks.sorted() { for i in 0..<8 { d.append(UInt8(truncatingIfNeeded: m >> (8 * UInt64(i)))) } }
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try d.write(to: file(id), options: .atomic)
        } catch { LuminaLog.app.error("import: what was seen was not saved (\(error.localizedDescription, privacy: .public))") }
    }

    /// Sources taken off for good leave nothing behind.
    func keep(only ids: Set<String>) {
        for f in (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [] where !ids.contains(f) { try? FileManager.default.removeItem(at: file(f)) }
    }
}

/// A source noticed while Lumina is open: macOS says when a photo or clip under it comes, goes or is renamed (FSEvents, no
/// polling, nothing read). Told at most once in `every` seconds, so a long copy does not list the folder over and over.
nonisolated final class ImportWatch: @unchecked Sendable {
    private var stream: FSEventStreamRef?
    private let queue = DispatchQueue(label: "lumina.import.watch", qos: .utility)
    private let every: TimeInterval
    private let tell: @Sendable () -> Void
    private var waiting = false

    init?(_ folder: URL, every: TimeInterval = 3, tell: @escaping @Sendable () -> Void) {
        self.every = every; self.tell = tell
        var c = FSEventStreamContext(version: 0, info: Unmanaged.passUnretained(self).toOpaque(), retain: nil, release: nil, copyDescription: nil)
        let come: FSEventStreamCallback = { _, info, n, paths, flags, _ in
            guard let info else { return }
            let names = unsafeBitCast(paths, to: NSArray.self) as? [String] ?? []
            Unmanaged<ImportWatch>.fromOpaque(info).takeUnretainedValue().came((0..<n).map { (names.indices.contains($0) ? names[$0] : "", flags[$0]) })
        }
        guard let s = FSEventStreamCreate(nil, come, &c, [folder.path] as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 1,
                                          FSEventStreamCreateFlags(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagUseCFTypes)) else { return nil }
        FSEventStreamSetDispatchQueue(s, queue)
        guard FSEventStreamStart(s) else { FSEventStreamInvalidate(s); FSEventStreamRelease(s); return nil }
        stream = s
    }

    /// Ends on the watcher's own queue, so no callback is running when it returns.
    func stop() {
        queue.sync {
            guard let s = stream else { return }
            FSEventStreamStop(s); FSEventStreamInvalidate(s); FSEventStreamRelease(s); stream = nil
        }
    }
    deinit { if let s = stream { FSEventStreamStop(s); FSEventStreamInvalidate(s); FSEventStreamRelease(s) } }

    /// Lumina's own sidecars, Finder's .DS_Store and other apps' files are not news; a folder that was renamed or removed is.
    static func matters(_ path: String, _ flags: FSEventStreamEventFlags) -> Bool {
        let f = Int(flags)
        if f & kFSEventStreamEventFlagMustScanSubDirs != 0 { return true }
        if f & kFSEventStreamEventFlagItemIsDir != 0 { return f & (kFSEventStreamEventFlagItemRenamed | kFSEventStreamEventFlagItemRemoved) != 0 }
        return AirdropStamp.isMedia((path as NSString).lastPathComponent)
    }

    private func came(_ events: [(String, FSEventStreamEventFlags)]) {
        guard !waiting, events.contains(where: { Self.matters($0.0, $0.1) }) else { return }
        waiting = true
        queue.asyncAfter(deadline: .now() + every) { [weak self] in
            guard let self, self.stream != nil else { return }
            self.waiting = false; self.tell()
        }
    }
}
