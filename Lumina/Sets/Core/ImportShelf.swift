import AppKit
import AVFoundation
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Import's sources (the one page for photos and video, the Lumina app): the folders and cards put on it, kept in order across
/// launches in `import/shelf.json` in the container. Names and counts only: a source is listed, and a few previews of it are
/// made for its tile; nothing of it is read, copied or kept on disk until one of its two sides is opened.
///
/// A source is reached through its security-scoped bookmark, never through its stored path. One whose folder is not there (a
/// card that is out) stays in its place and answers again when it is back.
@MainActor
final class ImportShelf {
    struct Source: Codable, Equatable, Sendable {
        var id: String
        var name: String
        var path: String
        var bookmark: Data
        var added: Date
        /// On a card or another removable volume when it was added.
        var card: Bool
        /// The picture the owner put first on each side, as a path inside the folder.
        var cover: [String: String]?
        /// The last listing's counts, so an absent source still says them.
        var photos: Int?
        var clips: Int?
        /// Taken off the page. It stays until the next launch, so undo brings it back with its grant.
        var gone: Bool?
    }

    /// What a listing says of one source: names only.
    struct Look: Sendable {
        var photos: [String] = []
        var clips: [String] = []
        var why: String?
    }

    private(set) var sources: [Source]
    private let file: URL
    private let access: SetsAccess
    private var held: [String: (url: URL, token: Int)] = [:]
    private var looks: [String: Look] = [:]
    private var tasks: [String: Task<Look, Never>] = [:]
    /// A disk came or went: the page asks for the list again.
    var onDisks: (() -> Void)?
    private var watching: [NSObjectProtocol] = []

    init(supportDir: URL, access: SetsAccess) {
        file = supportDir.appendingPathComponent("import", isDirectory: true).appendingPathComponent("shelf.json")
        self.access = access
        let saved = (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode([Source].self, from: $0) } ?? []
        sources = saved.filter { $0.gone != true }
        if sources.count != saved.count { save() }
        let nc = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.didMountNotification, NSWorkspace.didUnmountNotification] {
            watching.append(nc.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.onDisks?() } })
        }
        watching.append(nc.addObserver(forName: NSWorkspace.willUnmountNotification, object: nil, queue: .main) { [weak self] n in
            let volume = n.userInfo?[NSWorkspace.volumeURLUserInfoKey] as? URL
            MainActor.assumeIsolated { if let volume { self?.letGo(of: volume) } }
        })
    }

    /// An eject or a pull: the listing of anything on that disk stops and its access ends, so macOS doesn't call the disk busy.
    func letGo(of volume: URL) {
        let v = Self.place(volume)
        for (id, h) in held where Self.place(h.url).hasPrefix(v + "/") || Self.place(h.url) == v {
            tasks[id]?.cancel()
            access.release(h.token); held[id] = nil; looks[id] = nil
        }
    }

    private func save() {
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(sources).write(to: file, options: .atomic)
        } catch { LuminaLog.app.error("import: the sources were not saved (\(error.localizedDescription, privacy: .public))") }
    }

    private static func place(_ url: URL) -> String { url.standardizedFileURL.resolvingSymlinksInPath().path }
    private static func isThere(_ url: URL) -> Bool {
        var dir: ObjCBool = false
        return FileManager.default.fileExists(atPath: url.path, isDirectory: &dir) && dir.boolValue
    }

    /// The source's folder, its access held while it is on the page; nil while it is not there.
    func url(_ id: String) -> URL? {
        if let h = held[id] {
            if Self.isThere(h.url) { return h.url }
            access.release(h.token); held[id] = nil; looks[id] = nil
        }
        guard let s = sources.first(where: { $0.id == id }), let at = access.peek(s.bookmark) else { return nil }
        let token = access.hold(at)
        guard Self.isThere(at) else { access.release(token); return nil }
        held[id] = (at, token)
        return at
    }

    /// The page's list, in its order.
    func list() -> [[String: Any]] {
        sources.filter { $0.gone != true }.map { s in
            ["id": s.id, "name": s.name, "card": s.card, "there": url(s.id) != nil, "photos": s.photos as Any? ?? NSNull(), "clips": s.clips as Any? ?? NSNull()]
        }
    }

    /// A folder picked, dropped or on a card. One that is on the page already answers with the source it is.
    func add(_ url: URL, name: String? = nil, card: Bool) -> String? {
        let at = Self.place(url)
        for s in sources where (held[s.id]?.url ?? access.peek(s.bookmark)).map(Self.place) == at {
            if s.gone == true { restore(s.id) }
            return s.id
        }
        guard let mark = access.makeBookmark(url) else { return nil }
        let id = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(12))
        sources.append(Source(id: id, name: name ?? url.lastPathComponent, path: url.path, bookmark: mark, added: Date(), card: card))
        held[id] = (url, access.hold(url, scoped: false))
        save()
        return id
    }

    func remove(_ id: String) { set(id) { $0.gone = true } }
    func restore(_ id: String) { set(id) { $0.gone = nil } }
    func cover(_ id: String, side: String, rel: String?) { set(id) { $0.cover = ($0.cover ?? [:]).merging([side: rel ?? ""]) { $1 } } }

    private func set(_ id: String, _ change: (inout Source) -> Void) {
        guard let i = sources.firstIndex(where: { $0.id == id }) else { return }
        change(&sources[i]); save()
    }

    /// The page's order after a drag. A name the page leaves out keeps its place at the end.
    func order(_ ids: [String]) {
        let at = Dictionary(ids.enumerated().map { ($1, $0) }, uniquingKeysWith: { a, _ in a })
        sources = sources.enumerated().sorted { (at[$0.element.id] ?? ids.count + $0.offset) < (at[$1.element.id] ?? ids.count + $1.offset) }.map(\.element)
        save()
    }

    /// The source listed (names only): how many photos and clips, and which few to show.
    func look(_ id: String) async -> [String: Any]? {
        guard let url = url(id), let s = sources.first(where: { $0.id == id }) else { return nil }
        tasks[id]?.cancel()
        let task = Task.detached(priority: .userInitiated) { Self.survey(url) }
        tasks[id] = task
        let l = await task.value
        guard !task.isCancelled else { return nil }
        tasks[id] = nil
        looks[id] = l
        if let why = l.why { return ["why": why] }
        if let i = sources.firstIndex(where: { $0.id == id }), sources[i].photos != l.photos.count || sources[i].clips != l.clips.count {
            sources[i].photos = l.photos.count; sources[i].clips = l.clips.count; save()
        }
        return ["photos": l.photos.count, "clips": l.clips.count,
                "pics": Self.sample(l.photos, 24, first: s.cover?["photos"]), "vids": Self.sample(l.clips, 12, first: s.cover?["video"]),
                "cover": !(s.cover?["photos"] ?? "").isEmpty, "coverV": !(s.cover?["video"] ?? "").isEmpty]
    }

    /// One small picture for a tile: JPEG bytes as text, its shape and when it was taken. Only a file this source's listing named.
    func pic(_ id: String, _ rel: String) async -> [String: Any]? {
        guard let l = looks[id], l.photos.contains(rel) || l.clips.contains(rel), let root = url(id) else { return nil }
        let at = root.appendingPathComponent(rel)
        return await Task.detached(priority: .utility) { SkimPickScan.isClip((rel as NSString).lastPathComponent) ? await Self.frame(at) : Self.still(at) }.value
    }

    nonisolated static func survey(_ url: URL) -> Look {
        if SetsIngest.accessDenied(url) { return Look(why: "denied") }
        let l = SetsIngest.list(url)
        if let stop = l.stopped { return Look(why: stop.rawValue) }
        let cut = l.name.count + 1, inside = { (r: String) in String(r.dropFirst(cut)) }
        return Look(photos: l.files.map { inside($0.rel) }, clips: clips(files: l.files.map(\.rel), others: l.others).map(inside))
    }

    /// The clips a listing names. The short .mov beside a photo of the same name is a Live Photo's half, not a clip
    /// (the page's `clipCount`, the same rule).
    nonisolated static func clips(files: [String], others: [String]) -> [String] {
        let stem = { (p: String) in (p as NSString).deletingPathExtension.lowercased() }
        var photos = Set(files.map(stem))
        for o in others where ["jpg", "jpeg", "heic", "heif", "hif"].contains((o as NSString).pathExtension.lowercased()) { photos.insert(stem(o)) }
        return others.filter { o in
            SkimPickScan.isClip((o as NSString).lastPathComponent) && !((o as NSString).pathExtension.lowercased() == "mov" && photos.contains(stem(o)))
        }
    }

    /// `n` names spread evenly over the whole list, the one put first in front.
    nonisolated static func sample(_ all: [String], _ n: Int, first: String?) -> [String] {
        let sorted = all.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        var out = sorted.count <= n ? sorted : (0..<n).map { sorted[$0 * (sorted.count - 1) / (n - 1)] }
        if let first, all.contains(first) { out.removeAll { $0 == first }; out.insert(first, at: 0) }
        return out
    }

    nonisolated private static let side = 480

    /// The preview a camera left in the file (ImageIO takes it without developing the RAW), upright.
    nonisolated private static func still(_ url: URL) -> [String: Any]? {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary), CGImageSourceGetCount(src) > 0 else { return nil }
        let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageIfAbsent: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: side]
        guard let image = CGImageSourceCreateThumbnailAtIndex(src, 0, o as CFDictionary) else { return nil }
        let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any], exif = props?[kCGImagePropertyExifDictionary] as? [CFString: Any]
        return answer(image, (exif?[kCGImagePropertyExifDateTimeOriginal] as? String).map { String($0.prefix(10)).replacingOccurrences(of: ":", with: "-") })
    }

    nonisolated private static func frame(_ url: URL) async -> [String: Any]? {
        let asset = AVURLAsset(url: url), g = AVAssetImageGenerator(asset: asset)
        g.appliesPreferredTrackTransform = true
        g.maximumSize = CGSize(width: side, height: side)
        g.requestedTimeToleranceBefore = .positiveInfinity
        g.requestedTimeToleranceAfter = .positiveInfinity
        let long = (try? await asset.load(.duration))?.seconds ?? 0
        guard let r = try? await g.image(at: CMTime(seconds: long.isFinite ? min(2, long / 3) : 0, preferredTimescale: 600)) else { return nil }
        return answer(r.image, nil)
    }

    nonisolated private static func answer(_ image: CGImage, _ day: String?) -> [String: Any]? {
        let data = NSMutableData()
        guard let d = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(d, image, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
        guard CGImageDestinationFinalize(d) else { return nil }
        var out: [String: Any] = ["u": "data:image/jpeg;base64," + (data as Data).base64EncodedString(), "a": Double(image.width) / Double(max(1, image.height))]
        if let day { out["day"] = day }
        return out
    }
}
