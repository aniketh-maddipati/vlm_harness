import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Reading a folder or card natively (the page's `onDir`, done by the Mac). The page still parses
/// and measures with `lumina-core`; this only decides how bytes come off the disk:
/// - the directory listing comes first, so the page knows the total before any photo is read;
/// - each file gives a 256 KB head (EXIF + preview offsets) and nothing else up front;
/// - a preview that starts inside the head (a Sony ARW's does, at about 130 KB) is not read from the
///   card twice: the head is kept for a moment and the preview read starts where the head ended;
/// - the embedded preview is read by byte range when asked, turned upright natively, and never
///   held by the page: it reads it once to make and measure its grid thumbnail (its own
///   createImageBitmap resize, so `lumina-core`'s measure sees the prototype's exact pixels) and
///   keeps only a URL for the large view;
/// - the grid thumbnail is made here too (`thumb`: upright, covering 720 × 480, a 0.9 JPEG), off the
///   page's main thread; the page's 360 px measuring bitmap stays its own;
/// - previews around the cursor are prefetched into an NSCache;
/// - reads bypass the buffer cache (F_NOCACHE) and run `workers` at a time, tied to the cores;
/// - when a card goes away every read for it stops at once and reports `gone`.
///
/// Thread-safe: the scheme handler calls in from its own queue, the bridge from the main actor.
nonisolated final class SetsIngest: @unchecked Sendable {
    static let headBytes = 262_144

    struct Failure: Error, CustomStringConvertible {
        enum Kind { case notFound, gone, bad }
        let kind: Kind
        let description: String
        init(_ kind: Kind, _ d: String) { self.kind = kind; description = d }
    }

    /// A byte range of one file's embedded JPEG, and how to turn it upright.
    struct Preview: Hashable {
        let rel: String
        let offset: Int
        let length: Int
        let orientation: Int
    }

    struct Stats {
        var workers = 0
        var inFlight = 0
        var maxInFlight = 0
        var heads = 0
        var previews = 0
        var thumbs = 0
        var cacheHits = 0
        var prefetched = 0
        var bytesRead: Int64 = 0
        /// Preview bytes taken from a head already read, instead of the card.
        var bytesFromHead: Int64 = 0
        /// The longest single read. A head or a preview: never a whole RAW.
        var largestRead = 0
        /// The RAW's photosites, read for `LookSensor` (how a blown area clipped) when a photo's
        /// preview has white in it: labelled apart, because one is most of the file (w × h bytes,
        /// about 24 MB on a 24 MP body). Never a preview's or a head's read, never the eyes pass.
        var sensorReads = 0
        var sensorBytes: Int64 = 0
        var largestSensorRead = 0
        /// Files opened on a root after it was marked gone: must stay 0.
        var opensAfterGone = 0
        var failures = 0
        var gone: [String] = []

        var dictionary: [String: Any] {
            ["workers": workers, "inFlight": inFlight, "maxInFlight": maxInFlight, "heads": heads, "previews": previews, "thumbs": thumbs, "cacheHits": cacheHits, "prefetched": prefetched, "bytesRead": bytesRead, "bytesFromHead": bytesFromHead, "largestRead": largestRead,
             "sensorReads": sensorReads, "sensorBytes": sensorBytes, "largestSensorRead": largestSensorRead,
             "opensAfterGone": opensAfterGone, "failures": failures, "gone": gone]
        }
    }

    /// Reads at a time, tied to the cores: the card itself is serial, but turning previews upright
    /// and the page's own decodes overlap with it.
    let workers: Int
    private let lock = NSLock()
    private var roots: [String: URL] = [:]
    /// Each root's paths as `resolve` compares them and `read` opens below them, worked out at `register`.
    private var rootPaths: [String: RootPath] = [:]
    private var gone: Set<String> = []
    private var stats = Stats()
    private let previewCache: HeldCache
    /// Heads just read, by `rel`: the page asks for a file's preview right after its head.
    private let headCache: HeldCache
    private let readQueue = OperationQueue()
    private let prefetchQueue = OperationQueue()

    /// `held`: the caches also keep every entry in a table of their own, so what they answer does not
    /// depend on what the system evicted. For tests that count bytes read; the app never passes it.
    init(workers: Int? = nil, held: Bool = false) {
        previewCache = HeldCache(limit: 96 << 20, held: held)   // ~100 previews: the cursor window, and what was read before a pull
        headCache = HeldCache(limit: 24 << 20, held: held)      // ~90 heads: far more than are between head and preview at once
        // A switch for the probe and Debug builds only (S4): the app's Release build has no such
        // read, so it always takes the default below.
        #if DEBUG || LUMINA_TOOLS
        let env = ProcessInfo.processInfo.environment["LUMINA_INGEST_WORKERS"].flatMap(Int.init)
        #else
        let env: Int? = nil
        #endif
        self.workers = max(1, workers ?? env ?? min(8, max(2, ProcessInfo.processInfo.activeProcessorCount / 2)))
        stats.workers = self.workers
        readQueue.name = "lumina.ingest.read"
        readQueue.maxConcurrentOperationCount = self.workers
        readQueue.qualityOfService = .userInitiated
        prefetchQueue.name = "lumina.ingest.prefetch"
        prefetchQueue.maxConcurrentOperationCount = 2
        prefetchQueue.qualityOfService = .utility
    }

    // MARK: Roots

    /// A folder the user opened, known to the page by its name ("<name>/<file>").
    func register(_ url: URL) {
        let paths = RootPath(url)                        // one realpath here, not one per read
        lock.withLock {
            roots[url.lastPathComponent] = url
            rootPaths[url.lastPathComponent] = paths
            gone.remove(url.lastPathComponent)
            headCache.removeAllObjects()                 // another card can hold the same names
            stats.gone = gone.sorted()
        }
    }

    var rootURLs: [URL] { lock.withLock { Array(roots.values) } }

    // MARK: Sources added to the open shoot

    /// A second source read into the open shoot (Open's tiles, ruled 2026-11-30): the shoot stays the folder opened
    /// first, and this folder answers under it as "<root>/+<name>/<path>". So the page's paths, keys and saved
    /// decisions keep one root, and every read that resolves a page path reaches the added folder. Kept under a
    /// private key no page path can spell (it has no "/"-free name of its own).
    private var mounts: [String: [String: String]] = [:]

    /// Mounts `url` under the opened folder named `root`; answers its name there ("+RAWS", "+RAWS 2" when taken).
    /// The same folder mounted again answers the name it has.
    func mount(_ url: URL, under root: String) -> String {
        let paths = RootPath(url)
        return lock.withLock {
            var table = mounts[root] ?? [:]
            if let had = table.first(where: { roots[$0.value]?.standardizedFileURL.path == url.standardizedFileURL.path }) { return had.key }
            var name = "+" + url.lastPathComponent, n = 2
            while table[name] != nil { name = "+" + url.lastPathComponent + " \(n)"; n += 1 }
            let key = root + "\u{1F}" + name
            roots[key] = url
            rootPaths[key] = paths
            gone.remove(key)
            table[name] = key
            mounts[root] = table
            headCache.removeAllObjects()
            return name
        }
    }

    /// Lets go of every source added under `root` (another shoot opens).
    func unmount(under root: String) {
        lock.withLock {
            for key in (mounts[root] ?? [:]).values { roots[key] = nil; rootPaths[key] = nil; gone.remove(key) }
            mounts[root] = nil
        }
    }

    /// For a path inside the opened folder `root` ("+RAWS/DSC1.xmp"): the added source it is in and the path
    /// inside that source; nil for a path of the folder itself.
    func mounted(root: String, rel: String) -> (url: URL, rel: String)? {
        guard rel.hasPrefix("+") else { return nil }
        let sub = rel.split(separator: "/", maxSplits: 1).map(String.init)
        guard sub.count == 2, let url = lock.withLock({ mounts[root]?[sub[0]].flatMap { roots[$0] } }) else { return nil }
        return (url, sub[1])
    }

    /// "<root>/+<name>/<path>" as ["<private key>", "<path>"] when `+<name>` is a source added under `root`.
    private func mountParts(_ p: [String]) -> [String] {
        guard p.count == 2, p[1].hasPrefix("+") else { return p }
        let sub = p[1].split(separator: "/", maxSplits: 1).map(String.init)
        guard sub.count == 2, let key = lock.withLock({ mounts[p[0]]?[sub[0]] }) else { return p }
        return [key, sub[1]]
    }

    func root(named name: String) -> URL? { lock.withLock { roots[name] } }

    /// `<root name>/<path inside it>` → file URL, refusing anything that climbs out of the root.
    /// The one gate for every native read of a photo (head, preview, thumbnail, the Edit render, the
    /// canvas, export): `../` out of the root is refused, and so is ANY symbolic link below the root,
    /// a linked folder on the way or the file itself, wherever it points, inside the shoot or out
    /// (a camera never writes one, and refusing them all needs no second look at where one leads).
    /// The root is the folder the user chose: it may itself be reached through a link.
    /// A file that is no longer there still resolves, so the caller can say "gone" or "missing".
    /// Hard links can't be told apart from the file itself: accepted.
    func resolve(_ rel: String) -> URL? { locate(rel)?.url }

    /// A root's two paths. `plain` is what `resolve` compares with; `real` has every link on the way
    /// to the root resolved, so `read` can open below it with no link allowed anywhere in the path.
    private struct RootPath {
        let plain: String
        var real: String?

        init(_ url: URL) { plain = SetsIngest.plainPath(url); real = Self.realPath(url) }

        /// nil while the folder isn't there (a card not in the reader yet): asked again when needed.
        static func realPath(_ url: URL) -> String? {
            guard let p = realpath(url.path, nil) else { return nil }
            defer { free(p) }
            return String(cString: p)
        }
    }

    /// `resolve`, plus the same file below the root's real path (what `read` opens).
    private func locate(_ rel: String) -> (url: URL, real: String)? {
        let parts = mountParts(rel.split(separator: "/", maxSplits: 1).map(String.init))
        guard parts.count == 2, let (root, known) = lock.withLock({ () -> (URL, RootPath)? in
            guard let r = roots[parts[0]], let k = rootPaths[parts[0]] else { return nil }
            return (r, k)
        }) else { return nil }
        let url = root.appendingPathComponent(parts[1]).standardizedFileURL
        // Compared as plain paths: a file that no longer exists keeps a /private prefix its folder loses.
        let plain = Self.plainPath(url)
        guard plain.hasPrefix(known.plain + "/") else { return nil }
        var real = known.real
        if real == nil, let now = RootPath.realPath(root) {     // the folder appeared since `register`
            real = now
            lock.withLock { if roots[parts[0]] == root { rootPaths[parts[0]]?.real = now } }
        }
        // One lstat per name below the root (two for a DCIM-style path), none for the root itself.
        // It stops at the first name that isn't there: nothing below that can be a link, and a pulled
        // card (the root itself missing) still gets its URL back, for `lost` to call it gone.
        var path = real ?? root.standardizedFileURL.path
        var checking = true
        for part in plain.dropFirst(known.plain.count + 1).split(separator: "/") {
            path += "/" + part
            guard checking else { continue }
            var st = stat()
            guard lstat(path, &st) == 0 else { checking = false; continue }
            if (st.st_mode & S_IFMT) == S_IFLNK { return nil }
        }
        return (url, path)
    }

    /// The volume went away (card pulled or ejected): every root on it stops reading now.
    /// Returns the names of the roots that were stopped.
    @discardableResult
    func markGone(volume: URL) -> [String] {
        let v = Self.plainPath(volume)
        let names: [String] = lock.withLock {
            let hit = roots.filter { Self.plainPath($0.value) == v || Self.plainPath($0.value).hasPrefix(v + "/") }.map(\.key)
            gone.formUnion(hit)
            stats.gone = gone.sorted()
            return hit
        }
        if !names.isEmpty { prefetchQueue.cancelAllOperations(); headCache.removeAllObjects() }
        return names
    }

    /// The volume came back (same mount point): its roots read again, so previews of photos
    /// already read show without reading the folder again.
    @discardableResult
    func revive(volume: URL) -> [String] {
        let v = Self.plainPath(volume)
        return lock.withLock {
            let hit = roots.filter { gone.contains($0.key) && Self.plainPath($0.value).hasPrefix(v + "/") && FileManager.default.fileExists(atPath: $0.value.path) }.map(\.key)
            gone.subtract(hit)
            stats.gone = gone.sorted()
            return hit
        }
    }

    /// A path to compare volumes by. `standardizedFileURL` drops a leading /private only while the
    /// path exists, so a pulled card and its folders would stop matching; always drop it.
    static func plainPath(_ url: URL) -> String {
        let p = url.standardizedFileURL.path
        return p.hasPrefix("/private/") ? String(p.dropFirst("/private".count)) : p
    }

    func isGone(_ rel: String) -> Bool {
        let name = String(rel.split(separator: "/", maxSplits: 1).first ?? "")
        return lock.withLock { gone.contains(name) }
    }

    var snapshot: Stats { lock.withLock { stats } }

    // MARK: Listing (first, before any read)

    struct Listing {
        var name: String
        var files: [(rel: String, size: Int)] = []
        var xmp: [(rel: String, text: String)] = []
        /// Every other file's path (JPEG, HEIF, other RAWs, videos…): names only, never read. The
        /// page's intake() counts them for its import notes and the no-ARW message.
        var others: [String] = []
        /// On a card or removable volume: the page keeps Save off (SAFETY.md 4).
        var onCard = false
        /// Sidecars left unread because they are over `Limits.sidecarBytes`: their paths. The page
        /// counts them with its unreadable files.
        var skippedXmp: [String] = []
        /// Sidecars that are there but are not UTF-8 text (Latin-1, UTF-16, binary): their paths.
        /// The page gets no text for them, so it has to be told they exist: Save leaves them alone
        /// (`SetsFileOps.sidecarUnreadable`) instead of writing a fresh sidecar over them.
        var unreadableXmp: [String] = []
        /// Set when the listing stopped before the end. A stopped listing carries no files, so part
        /// of a folder never reaches the page looking like all of it.
        var stopped: Stop?

        var dictionary: [String: Any] {
            ["name": name, "files": files.map { ["rel": $0.rel, "size": $0.size] }, "xmp": xmp.map { ["rel": $0.rel, "text": $0.text] },
             "others": others, "onCard": onCard, "skippedXmp": skippedXmp, "unreadableXmp": unreadableXmp]
        }
    }

    enum Stop: String, Equatable {
        /// More than `Limits.entries` files and folders.
        case tooManyFiles
        /// A folder more than `Limits.depth` levels below the opened one.
        case tooDeep
        /// Another folder was opened while this one was being listed.
        case cancelled
    }

    /// How much of a folder a listing walks and reads before it gives up (threat model T5).
    struct Limits {
        /// Files and folders seen, counted before any filter. A shoot is a RAW, often a JPEG and a
        /// sidecar per frame: a 512 GB card of 24 MP ARWs holds about 20,000 frames (60,000
        /// entries), so 100,000 is a card and a half in one folder. The walk runs at about 60,000
        /// entries a second on an M-series SSD (`SetsIngestBoundsTests` measures it), so `/`, a home
        /// folder or a whole disk is refused in under 2 s, and `others` stays at about 10 MB of paths.
        var entries = 100_000
        /// Folder levels below the opened one. A card is 2 deep (DCIM/100MSDCF); an archive opened
        /// at its year (2026/09 wedding/day 1/card A/DCIM/100MSDCF) is 6. 12 is twice that; deeper
        /// trees (system folders, source checkouts, app data) are not shoots, and are refused as
        /// soon as the walk reaches one instead of at the entry count.
        var depth = 12
        /// A sidecar is read whole and handed to the page as text. Lightroom's, with a full develop
        /// history, is tens of KB: 1 MB is far past any real one. Larger ones are not read at all.
        var sidecarBytes = SetsFileOps.sidecarMaxBytes
    }

    /// macOS refused to list the folder (Privacy & Security → Files and Folders, SAFETY.md 5).
    static func accessDenied(_ root: URL) -> Bool {
        // Probe only (`open-slow-disk.json`): stands in for a disk whose first directory read is slow
        // (just mounted, asleep), so the test can check the caller is not the main thread. Not in
        // the app's Release build (S4).
        #if DEBUG || LUMINA_TOOLS
        if let ms = ProcessInfo.processInfo.environment["LUMINA_SLOW_DIR_MS"].flatMap(Double.init), ms > 0 { Thread.sleep(forTimeInterval: ms / 1000) }
        #endif
        do { _ = try FileManager.default.contentsOfDirectory(atPath: root.path); return false } catch {
            let ns = error as NSError, under = ns.userInfo[NSUnderlyingErrorKey] as? NSError
            return ns.code == NSFileReadNoPermissionError || [Int(EPERM), Int(EACCES)].contains(under?.code ?? 0)
        }
    }

    /// Every ARW or DNG under `root` (and its .xmp sidecars, read now: they're small), the way WebKit's
    /// folder input lists it: recursive, hidden files and AppleDouble `._` stubs skipped. Other
    /// files are listed by name only. Lumina's own `.lumina-bak` files are left out.
    /// A sidecar that is not UTF-8 text is named in `unreadableXmp`, without its text.
    /// Bounded by `limits`: a sidecar over the size is not read and is named in `skippedXmp`; past
    /// the entry count or the depth the listing stops, empty, with `stopped` set. Cancellable:
    /// `isCancelled` (by default, the calling task's cancellation) is checked as it walks.
    static func list(_ root: URL, limits: Limits = Limits(), isCancelled: () -> Bool = { Task.isCancelled }) -> Listing {
        var out = Listing(name: root.lastPathComponent)
        out.onCard = SetsFileOps.isCard(root)
        let base = root.standardizedFileURL.path
        let prefix = base.hasSuffix("/") ? base : base + "/"          // "/" itself opened
        let keys: [URLResourceKey] = [.isRegularFileKey, .isDirectoryKey, .fileSizeKey]
        guard let e = FileManager.default.enumerator(at: root, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles, .skipsPackageDescendants]) else { return out }
        let stop = { (why: Stop) -> Listing in
            var empty = Listing(name: out.name)
            empty.onCard = out.onCard
            empty.stopped = why
            return empty
        }
        var seen = 0
        var heics: [(rel: String, size: Int)] = []
        for case let url as URL in e {
            seen += 1
            if seen > limits.entries { return stop(.tooManyFiles) }
            if seen & 127 == 0, isCancelled() { return stop(.cancelled) }
            guard let v = try? url.resourceValues(forKeys: Set(keys)) else { continue }
            if v.isDirectory == true {
                if url.standardizedFileURL.path.dropFirst(prefix.count).split(separator: "/").count > limits.depth { return stop(.tooDeep) }
                continue
            }
            let name = url.lastPathComponent
            guard !name.hasPrefix("._") else { continue }
            let ext = url.pathExtension.lowercased()
            guard !name.hasSuffix(SetsFileOps.backupSuffix) else { continue }
            guard v.isRegularFile == true else { continue }
            let inside = String(url.standardizedFileURL.path.dropFirst(prefix.count))
            let rel = out.name + "/" + inside
            if Self.tetherJpeg(inside: inside, ext: ext) {
                out.files.append((rel, v.fileSize ?? 0))             // Tether iPhone's copies (Debug builds only)
            } else if Self.isHeicName(name) {
                heics.append((rel, v.fileSize ?? 0))
            } else if ext != "arw" && ext != "dng" && ext != "xmp" {
                out.others.append(rel)
            } else if ext == "arw" || ext == "dng" {
                out.files.append((rel, v.fileSize ?? 0))
            } else if (v.fileSize ?? 0) > limits.sidecarBytes {
                out.skippedXmp.append(rel)                          // the size is enough: never read to find out
            } else {
                switch readAtMost(url, limits.sidecarBytes) {
                case .some(.some(let data)):
                    if let text = String(data: data, encoding: .utf8) { out.xmp.append((rel, text)) }
                    else { out.unreadableXmp.append(rel) }          // there, but not text: named, so Save won't replace it
                case .some(.none): out.skippedXmp.append(rel)       // grew past the limit after the listing saw it
                case .none: break                                   // unreadable: left out, as before
                }
            }
        }
        if isCancelled() { return stop(.cancelled) }
        // An iPhone's HEIC is a photo. One beside a RAW of the same name is that RAW's copy, as a JPEG beside it is.
        let raws = Set(out.files.map { ($0.rel as NSString).deletingPathExtension.lowercased() })
        for h in heics { if raws.contains((h.rel as NSString).deletingPathExtension.lowercased()) { out.others.append(h.rel) } else { out.files.append(h) } }
        return out
    }

    /// The whole file if it is at most `max` bytes (`.some(data)`), `.some(nil)` if it is longer, nil
    /// if it can't be read. Never holds more than `max + 1` bytes.
    private static func readAtMost(_ url: URL, _ max: Int) -> Data?? {
        guard let h = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? h.close() }
        guard let data = try? h.read(upToCount: max + 1) else { return nil }
        return .some(data.count > max ? nil : data)
    }

    // MARK: Reads (called off the main thread)

    /// A JPEG directly inside the shoot's iPhone/ folder (`PhoneTether.folderName`) is a photo: the copies Tether
    /// iPhone made. Debug builds only; Release reads ARW and DNG alone. Anywhere else a JPEG is one of `others`.
    static func tetherJpeg(inside: String, ext: String) -> Bool {
        #if DEBUG
        let parts = inside.split(separator: "/", omittingEmptySubsequences: false)
        return parts.count == 2 && parts[0] == "iPhone" && (ext == "jpg" || ext == "jpeg")
        #else
        return false
        #endif
    }

    static func isJpegName(_ rel: String) -> Bool { ["jpg", "jpeg"].contains((rel as NSString).pathExtension.lowercased()) }

    static func isHeicName(_ rel: String) -> Bool { ["heic", "heif", "hif"].contains((rel as NSString).pathExtension.lowercased()) }

    /// A HEIC as the JPEG the page can read: the same pixels as stored, with its EXIF (when, which lens, which way up), made
    /// once and kept with the previews. The file itself is only read.
    private func heic(_ rel: String) throws -> Data {
        let key = (rel + "|heic") as NSString
        if let hit = previewCache.object(forKey: key) { lock.withLock { stats.cacheHits += 1 }; return hit as Data }
        guard let (url, _) = locate(rel) else { throw Failure(.notFound, "not in an opened folder: \(rel)") }
        let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int) ?? 0
        guard size <= 64 << 20 else { throw Failure(.bad, "too big for a HEIC") }
        let data = try read(rel, offset: 0, length: max(size, 1), allowShort: true)
        guard let out = Self.jpeg(heic: data, quality: 0.92) else { throw Failure(.bad, "the HEIC doesn't decode") }
        previewCache.setObject(out as NSData, forKey: key, cost: out.count)
        return out
    }

    /// The first 256 KB of a file (less if the file is shorter).
    func head(_ rel: String) throws -> Data {
        if Self.isHeicName(rel) {
            let data = try heic(rel)
            lock.withLock { stats.heads += 1 }
            return data.prefix(Self.headBytes)
        }
        let data = try read(rel, offset: 0, length: Self.headBytes, allowShort: true)
        lock.withLock { stats.heads += 1 }
        headCache.setObject(data as NSData, forKey: rel as NSString, cost: data.count)
        return data
    }

    /// A byte range of a file as stored (the RAW's photosites, for `LookSensor`): read like every
    /// other read here (read-only, no link followed, stopped when the card goes), never cached.
    func bytes(_ rel: String, offset: Int, length: Int) throws -> Data {
        guard offset >= 0, length > 0 else { throw Failure(.bad, "nothing to read") }
        return try read(rel, offset: offset, length: length, allowShort: false, sensor: true)
    }

    /// The embedded preview, upright: as stored, or turned and saved again as a 0.92 JPEG when the
    /// camera was turned (what the page's own canvas step made). The page reads it once to make
    /// its grid thumbnail and measure it, then only ever holds its URL for the large view.
    func preview(_ p: Preview) throws -> Data {
        let key = Self.key(p, upright: true) as NSString
        if let hit = previewCache.object(forKey: key) { lock.withLock { stats.cacheHits += 1 }; return hit as Data }
        let jpeg = try previewBytes(p, cache: ![3, 6, 8].contains(p.orientation))
        var out = jpeg
        if [3, 6, 8].contains(p.orientation) {
            // As the page does it: turned on a canvas, saved again as a 0.92 JPEG.
            guard let upright = Self.upright(jpeg: jpeg, orientation: p.orientation, quality: 0.92) else { throw Failure(.bad, "preview doesn't decode") }
            out = upright
            previewCache.setObject(out as NSData, forKey: key, cost: out.count)
        }
        lock.withLock { stats.previews += 1 }
        return out
    }

    /// The embedded preview as stored, not turned: for measures that belong to the sensor rather
    /// than the picture (`SetsDust`). Read like the grid's bytes, cached with them.
    func storedPreview(_ p: Preview) throws -> Data { try previewBytes(p, cache: true) }

    /// The grid thumbnail: the embedded preview upright, resized once by ImageIO to cover the largest
    /// tile on a Retina screen (see `thumbnail`), saved as a 0.9 JPEG. The page reads the preview
    /// (as stored) just before, so the bytes usually come from the cache, not the card.
    /// `small`: the tier for small tiles (`thumbBoxSmall`), asked for right after the large one, so its
    /// bytes come from the same cache entry.
    func thumb(_ p: Preview, small: Bool = false) throws -> Data {
        let jpeg = try previewBytes(p, cache: true)
        guard let out = Self.thumbnail(jpeg: jpeg, orientation: p.orientation, box: small ? Self.thumbBoxSmall : Self.thumbBox) else { throw Failure(.bad, "preview doesn't decode") }
        lock.withLock { stats.thumbs += 1 }
        return out
    }

    /// Warms the cache with the previews around the cursor. A new call replaces the last one.
    func prefetch(_ list: [Preview]) {
        prefetchQueue.cancelAllOperations()
        for p in list where !isGone(p.rel) {
            if previewCache.object(forKey: Self.key(p, upright: true) as NSString) != nil { continue }
            prefetchQueue.addOperation { [weak self] in
                guard let self, !self.isGone(p.rel) else { return }
                if (try? self.preview(p)) != nil { self.lock.withLock { self.stats.prefetched += 1 } }
            }
        }
    }

    /// Runs `work` on the bounded read queue; `done` gets the result on the main thread.
    func enqueue(_ work: @escaping () throws -> Data, done: @escaping (Result<Data, Error>) -> Void) {
        readQueue.addOperation {
            let r = Result { try work() }
            DispatchQueue.main.async { done(r) }
        }
    }

    private func previewBytes(_ p: Preview, cache: Bool) throws -> Data {
        if Self.isHeicName(p.rel) { return try heic(p.rel) }
        let key = Self.key(p, upright: false) as NSString
        if let hit = previewCache.object(forKey: key) { lock.withLock { stats.cacheHits += 1 }; return hit as Data }
        // A JPEG is its own preview, from its first byte (Tether iPhone's copies); a RAW's never starts at 0.
        guard p.offset > 0 || (p.offset == 0 && Self.isJpegName(p.rel)), p.length > 0, p.length <= 64 << 20 else { throw Failure(.bad, "no preview range") }
        // The start of the preview usually came with the head: only the rest is read from the card.
        var data = Data()
        if p.offset < Self.headBytes, let head = headCache.object(forKey: p.rel as NSString) as Data?, head.count > p.offset {
            data = head.subdata(in: p.offset ..< min(head.count, p.offset + p.length))
            lock.withLock { stats.bytesFromHead += Int64(data.count) }
        }
        if data.count < p.length {
            data.append(try read(p.rel, offset: p.offset + data.count, length: p.length - data.count, allowShort: false))
        } else if isGone(p.rel) {
            throw Failure(.gone, "card removed")         // all of it was in the head: no read to notice the card went
        }
        if cache { previewCache.setObject(data as NSData, forKey: key, cost: data.count) }
        return data
    }

    private static func key(_ p: Preview, upright: Bool) -> String {
        "\(p.rel)|\(p.offset)|\(p.length)|\(upright ? p.orientation : 1)"
    }

    /// One positioned read, uncached by the OS. A missing root means the card went away.
    private func read(_ rel: String, offset: Int, length: Int, allowShort: Bool, sensor: Bool = false) throws -> Data {
        if isGone(rel) { throw Failure(.gone, "card removed") }
        guard let (url, real) = locate(rel) else { throw Failure(.notFound, "not in an opened folder: \(rel)") }
        lock.withLock {
            stats.inFlight += 1
            stats.maxInFlight = max(stats.maxInFlight, stats.inFlight)
            if gone.contains(String(rel.split(separator: "/").first ?? "")) { stats.opensAfterGone += 1 }
        }
        defer { lock.withLock { stats.inFlight -= 1 } }
        // Read-only, and no link is followed: `locate` has just checked, and the kernel checks again
        // at the open, so a folder swapped for a link in between is refused too. Darwin refuses a
        // link anywhere in the path (hence the root's real path); elsewhere only as the last name.
        #if canImport(Darwin)
        let fd = open(real, O_RDONLY | O_NOFOLLOW_ANY)
        #else
        let fd = open(real, O_RDONLY | O_NOFOLLOW)
        #endif
        guard fd >= 0 else { throw lost(rel, url, errno) }
        defer { close(fd) }
        _ = fcntl(fd, F_NOCACHE, 1)
        var buf = Data(count: length)
        var got = 0
        while got < length {
            let n = buf.withUnsafeMutableBytes { pread(fd, $0.baseAddress! + got, length - got, off_t(offset + got)) }
            if n < 0 { if errno == EINTR { continue }; throw lost(rel, url, errno) }
            if n == 0 { break }
            got += n
        }
        if got < length {
            guard allowShort else { lock.withLock { stats.failures += 1 }; throw Failure(.bad, "file ends inside the preview") }
            buf.count = got
        }
        lock.withLock {
            stats.bytesRead += Int64(got)
            if sensor { stats.sensorReads += 1; stats.sensorBytes += Int64(got); stats.largestSensorRead = max(stats.largestSensorRead, got) }
            else { stats.largestRead = max(stats.largestRead, got) }
        }
        return buf
    }

    /// A read failed: if the root folder itself is gone, the card was pulled — say so, and stop
    /// every other read for that root.
    private func lost(_ rel: String, _ url: URL, _ code: Int32) -> Failure {
        let name = String(rel.split(separator: "/").first ?? "")
        if let root = root(named: name), !FileManager.default.fileExists(atPath: root.path) {
            lock.withLock { gone.insert(name); stats.gone = gone.sorted(); stats.failures += 1 }
            prefetchQueue.cancelAllOperations()
            return Failure(.gone, "card removed")
        }
        lock.withLock { stats.failures += 1 }
        return Failure(code == ENOENT ? .notFound : .bad, "\(url.lastPathComponent): \(String(cString: strerror(code)))")
    }

    // MARK: Decode

    private static func decode(_ jpeg: Data) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              CGImageSourceGetCount(src) > 0 else { return nil }
        return CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
    }

    private static func context(_ w: Int, _ h: Int) -> CGContext? {
        CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    }

    private static func encode(_ image: CGImage, _ type: UTType, quality: Double?) -> Data? {
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, quality.map { [kCGImageDestinationLossyCompressionQuality: $0] as CFDictionary })
        return CGImageDestinationFinalize(dest) ? data as Data : nil
    }

    /// The largest tile is 216 × 1.5 = 324 × 216 CSS px (ADDENDUM-1 §4), 648 × 432 on a Retina screen.
    static let thumbBox = (w: 720, h: 480)
    /// Tiles up to 180 CSS px wide (360 device px on a Retina screen) show this one: a quarter of the
    /// pixels to decode and hold (speed at 5,000 photos, 2026-12-03).
    static let thumbBoxSmall = (w: 360, h: 240)

    /// A JPEG resized to cover `thumbBox` once upright (landscape tiles crop to fill, portrait ones fit
    /// the height), never upscaled, turned for EXIF orientation 3 / 6 / 8, saved at `quality`.
    static func thumbnail(jpeg: Data, orientation: Int, quality: Double = 0.9, box: (w: Int, h: Int) = thumbBox) -> Data? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              CGImageSourceGetCount(src) > 0,
              let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [String: Any],
              let w = (props[kCGImagePropertyPixelWidth as String] as? NSNumber)?.intValue,
              let h = (props[kCGImagePropertyPixelHeight as String] as? NSNumber)?.intValue, w > 0, h > 0 else { return nil }
        let swap = orientation == 6 || orientation == 8
        let (uw, uh) = swap ? (Double(h), Double(w)) : (Double(w), Double(h))
        let s = min(1, uh > uw ? Double(box.h) / uh : max(Double(box.w) / uw, Double(box.h) / uh))
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: false,
                                     kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: Int((Double(max(w, h)) * s).rounded())]
        guard let small = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
        let image = [3, 6, 8].contains(orientation) ? turn(small, orientation) : small
        return image.flatMap { encode($0, .jpeg, quality: quality) }
    }

    /// Every pixel of a HEIC saved as a JPEG, turned as it is stored, its metadata with it.
    static func jpeg(heic: Data, quality: Double) -> Data? {
        guard let src = CGImageSourceCreateWithData(heic as CFData, [kCGImageSourceShouldCache: false] as CFDictionary), CGImageSourceGetCount(src) > 0 else { return nil }
        let out = NSMutableData(), at = CGImageSourceGetPrimaryImageIndex(src)
        guard let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImageFromSource(dest, src, at, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        return CGImageDestinationFinalize(dest) ? out as Data : nil
    }

    /// Turns a JPEG upright for EXIF orientation 3 / 6 / 8 (exact quarter turns) and saves it again.
    static func upright(jpeg: Data, orientation: Int, quality: Double) -> Data? {
        decode(jpeg).flatMap { turn($0, orientation) }.flatMap { encode($0, .jpeg, quality: quality) }
    }

    private static func turn(_ image: CGImage, _ orientation: Int) -> CGImage? {
        let swap = orientation == 6 || orientation == 8
        let (w, h) = swap ? (image.height, image.width) : (image.width, image.height)
        guard let ctx = context(w, h) else { return nil }
        // Core Graphics is y-up: a clockwise turn on screen is a negative angle here.
        let angle: CGFloat = orientation == 6 ? -.pi / 2 : orientation == 8 ? .pi / 2 : orientation == 3 ? .pi : 0
        ctx.translateBy(x: CGFloat(w) / 2, y: CGFloat(h) / 2)
        ctx.rotate(by: angle)
        ctx.draw(image, in: CGRect(x: -CGFloat(image.width) / 2, y: -CGFloat(image.height) / 2, width: CGFloat(image.width), height: CGFloat(image.height)))
        return ctx.makeImage()
    }
}

/// The reader's byte cache: an NSCache, which the system may empty whenever it likes (it did, mid-test,
/// 2026-12-02), and when `held` a table beside it that keeps every entry until `removeAllObjects`.
private final class HeldCache {
    private let cache = NSCache<NSString, NSData>()
    private let lock = NSLock()
    private var table: [NSString: NSData]?
    init(limit: Int, held: Bool) { cache.totalCostLimit = limit; table = held ? [:] : nil }
    func object(forKey key: NSString) -> NSData? {
        if let hit = cache.object(forKey: key) { return hit }
        lock.lock(); defer { lock.unlock() }; return table?[key]
    }
    func setObject(_ data: NSData, forKey key: NSString, cost: Int) {
        cache.setObject(data, forKey: key, cost: cost)
        lock.lock(); defer { lock.unlock() }; if table != nil { table?[key] = data }
    }
    func removeAllObjects() {
        cache.removeAllObjects()
        lock.lock(); defer { lock.unlock() }; if table != nil { table = [:] }
    }
}
