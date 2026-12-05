import Foundation

/// The proxies' home: one all-intra movie per clip in the app's own caches (`Caches/video-proxies/`, inside the
/// container), capped in bytes. A proxy is named by the clip's identity as tier 0 saw it (path in the shoot, size,
/// modification time), so a clip that changes gets a new one and the old one ages out. Least recently used goes first;
/// a proxy in use (pinned) is never removed. Written as `<key>.partial` and renamed when finished, so a half-made
/// proxy is never read. Only files this cache names are ever removed. Foundation only.
nonisolated struct VideoProxyCache: Sendable {
    static let defaultCap: Int64 = 16 << 30
    static let ext = "mov"

    let dir: URL
    let cap: Int64

    init(dir: URL, cap: Int64 = defaultCap) {
        self.dir = dir
        self.cap = cap
    }

    /// The app's own: `Caches/video-proxies` (the sandbox container's).
    static func standard(cap: Int64 = defaultCap) -> VideoProxyCache {
        let c = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        return VideoProxyCache(dir: c.appendingPathComponent("video-proxies", isDirectory: true), cap: cap)
    }

    /// A clip's proxy name: FNV-1a 64 of path, size and modification time (milliseconds).
    static func key(rel: String, size: Int64, modified: Double) -> String {
        var h: UInt64 = 0xcbf29ce484222325
        for b in "\(rel)\u{0}\(size)\u{0}\(Int64((modified * 1000).rounded()))".utf8 { h ^= UInt64(b); h = h &* 0x100000001b3 }
        return String(h, radix: 16)
    }

    static func isKey(_ s: String) -> Bool { (1...16).contains(s.count) && s.allSatisfy { $0.isHexDigit && ($0.isNumber || $0.isLowercase) } }

    func url(_ key: String) -> URL { dir.appendingPathComponent("\(key).\(Self.ext)") }
    func partial(_ key: String) -> URL { dir.appendingPathComponent("\(key).partial") }

    /// The finished proxy for `key`, marked as just used; nil when there is none.
    func get(_ key: String) -> URL? {
        guard Self.isKey(key) else { return nil }
        let u = url(key)
        guard FileManager.default.fileExists(atPath: u.path) else { return nil }
        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: u.path)
        return u
    }

    /// Every finished proxy: key, bytes, last used.
    func entries() -> [(key: String, bytes: Int64, used: Date)] {
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: dir.path) else { return [] }
        return names.compactMap { n in
            guard n.hasSuffix("." + Self.ext) else { return nil }
            let k = String(n.dropLast(Self.ext.count + 1))
            guard Self.isKey(k), let a = try? FileManager.default.attributesOfItem(atPath: dir.appendingPathComponent(n).path) else { return nil }
            return (k, (a[.size] as? NSNumber)?.int64Value ?? 0, (a[.modificationDate] as? Date) ?? .distantPast)
        }
    }

    var total: Int64 { entries().reduce(0) { $0 + $1.bytes } }

    /// Removes the least recently used proxies (never a pinned one) until `room` more bytes fit under the cap.
    /// Returns the keys removed.
    @discardableResult
    func trim(room: Int64 = 0, pinned: Set<String> = []) -> [String] {
        var es = entries().sorted { $0.used < $1.used }
        var sum = es.reduce(0) { $0 + $1.bytes }
        var gone: [String] = []
        while sum + room > cap, let i = es.firstIndex(where: { !pinned.contains($0.key) }) {
            let e = es.remove(at: i)
            if (try? FileManager.default.removeItem(at: url(e.key))) != nil { gone.append(e.key) }
            sum -= e.bytes
        }
        return gone
    }

    /// A place to write `key`'s proxy: the folder made, a stale partial removed, room made for about `expect` bytes.
    func begin(_ key: String, expect: Int64, pinned: Set<String> = []) throws -> URL {
        precondition(Self.isKey(key))
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? FileManager.default.removeItem(at: partial(key))
        trim(room: expect, pinned: pinned.union([key]))
        return partial(key)
    }

    /// The partial renamed into place (replacing an older proxy of the same key), then the cache trimmed.
    @discardableResult
    func finish(_ key: String, pinned: Set<String> = []) throws -> URL {
        let u = url(key)
        try? FileManager.default.removeItem(at: u)
        try FileManager.default.moveItem(at: partial(key), to: u)
        trim(pinned: pinned.union([key]))
        return u
    }

    /// A failed write's partial removed.
    func abandon(_ key: String) { try? FileManager.default.removeItem(at: partial(key)) }
}
