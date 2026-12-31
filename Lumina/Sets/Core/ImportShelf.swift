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
        /// The days it was shot on and its cameras (`ImportFacts`), and what it is stored on, so an absent source still says them.
        var facts: ImportFacts.Folder?
        var kind: String?
        var volume: String?
        /// Taken off the page. It stays until the next launch, so undo brings it back with its grant.
        var gone: Bool?
    }

    /// What a listing says of one source: names only.
    struct Look: Sendable {
        var photos: [String] = []
        var clips: [String] = []
        /// One per file, to tell what came since (`ImportKnown`).
        var marks: Set<UInt64> = []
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
    private var reading: [String: Task<ImportFacts.Folder?, Never>] = [:]
    /// What AirDrop brought, counted to the folders it belongs with.
    let air: ImportAirdrop
    static let drop = "air:"
    private let known: ImportKnown
    /// How many files of a source came since its contents were last shown.
    private var fresh: [String: Int] = [:]
    private var watches: [String: ImportWatch] = [:]
    /// Something came or went in these since they were listed: the page looks again.
    private var stale: Set<String> = []
    /// How long a copy into a source is let run before it is listed again.
    var every: TimeInterval = 3

    init(supportDir: URL, access: SetsAccess) {
        file = supportDir.appendingPathComponent("import", isDirectory: true).appendingPathComponent("shelf.json")
        self.access = access
        known = ImportKnown(supportDir: supportDir)
        air = ImportAirdrop(supportDir: supportDir)
        let saved = (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode([Source].self, from: $0) } ?? []
        sources = saved.filter { $0.gone != true }
        if sources.count != saved.count { save() }
        known.keep(only: Set(sources.map(\.id)))
        air.places = { [weak self] in await self?.places() ?? [] }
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
            tasks[id]?.cancel(); reading[id]?.cancel(); unwatch(id)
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
            unwatch(id)
            access.release(h.token); held[id] = nil; looks[id] = nil
        }
        guard let s = sources.first(where: { $0.id == id }), let at = access.peek(s.bookmark) else { return nil }
        let token = access.hold(at)
        guard Self.isThere(at) else { access.release(token); return nil }
        held[id] = (at, token)
        watch(id, at)
        return at
    }

    private func watch(_ id: String, _ at: URL) {
        guard watches[id] == nil else { return }
        watches[id] = ImportWatch(at, every: every) { [weak self] in
            Task { @MainActor in
                guard let self, self.watches[id] != nil else { return }
                self.stale.insert(id); self.onDisks?()
            }
        }
    }
    private func unwatch(_ id: String) { watches.removeValue(forKey: id)?.stop(); stale.remove(id) }

    /// The folder an iPhone on the cable is filling now (Debug builds: Tether iPhone).
    var tether: String?

    /// A source on this disk is on the page already.
    func has(volume: URL) -> Bool {
        let v = Self.place(volume)
        return sources.contains { s in s.gone != true && (url(s.id).map { let p = Self.place($0); return p == v || p.hasPrefix(v + "/") } ?? false) }
    }

    private var ids: Set<String> { Set(sources.filter { $0.gone != true }.map(\.id)) }

    /// The page's list, in its order: what each is called, stored on and holds, AirDrops counted in. The phone's own tile is
    /// there while something it brought is on no folder.
    func list() -> [[String: Any]] {
        var out = sources.filter { $0.gone != true }.map { s -> [String: Any] in
            let at = url(s.id), a = air.on(s.id, among: ids), clips = a.filter(\.clip).count
            if let at, let i = sources.firstIndex(where: { $0.id == s.id }) { let v = ImportFacts.storage(at); if sources[i].kind != v.kind || sources[i].volume != v.volume { sources[i].kind = v.kind; sources[i].volume = v.volume; save() } }
            let now = sources.first { $0.id == s.id } ?? s
            return ["id": s.id, "name": s.name, "card": s.card, "there": at != nil, "kind": now.kind ?? (s.card ? "card" : "drive"), "volume": now.volume ?? "",
                    "photos": s.photos.map { $0 + a.count - clips } as Any? ?? NSNull(), "clips": s.clips.map { $0 + clips } as Any? ?? NSNull(), "new": a.filter(\.new).count + (fresh[s.id] ?? 0), "stale": stale.contains(s.id),
                    "tether": s.id == tether, "facts": s.facts.map(Self.say) as Any? ?? NSNull(), "added": Int(s.added.timeIntervalSince1970 * 1000), "where": Self.whereIs(at?.path ?? s.path)]
        }
        let p = air.on(AirdropSort.phone, among: ids)
        if !p.isEmpty {
            let clips = p.filter(\.clip).count, days = Set(p.compactMap(\.day)).sorted(), cams = Array(Set(p.map(\.model).filter { !$0.isEmpty })).sorted()
            out.insert(["id": AirdropSort.phone, "name": "iPhone", "card": false, "there": true, "kind": "phone", "volume": "", "photos": p.count - clips, "clips": clips,
                        "new": p.filter(\.new).count, "facts": Self.say(.init(days: days, cams: cams))], at: min(max(0, air.sort.place ?? out.count), out.count))
        }
        return out
    }

    /// The folder a source is in, the way a person says it: "~/Pictures", "T7/Shoots"; empty for a disk itself.
    nonisolated static func whereIs(_ path: String) -> String {
        var p = (path as NSString).deletingLastPathComponent.split(separator: "/").map(String.init)
        if p.first == "Users", p.count > 1 { p.removeFirst(2); return (["~"] + p).joined(separator: "/") }
        if p.first == "Volumes" { p.removeFirst() }
        return p.joined(separator: "/")
    }

    /// The kinds of file on one side, each with its count: "ARW": 40, "DNG": 18.
    nonisolated static func types(_ names: [String]) -> [String: Int] {
        names.reduce(into: [:]) { let e = ($1 as NSString).pathExtension.uppercased(); if !e.isEmpty { $0[e, default: 0] += 1 } }
    }

    private static func say(_ s: ImportFacts.Span) -> [String: Any] { ["from": s.from, "to": s.to, "days": s.days.count, "list": Array(s.days.prefix(400))] }
    private static func say(_ f: ImportFacts.Folder) -> [String: Any] {
        var out = whole(f)
        if let p = f.photos { out["p"] = say(p) }
        if let v = f.clips { out["v"] = say(v) }
        return out
    }
    private static func whole(_ f: ImportFacts.Folder) -> [String: Any] { ["from": f.days.first as Any? ?? NSNull(), "to": f.days.last as Any? ?? NSNull(), "days": f.days.count, "cams": f.cams] }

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
        watch(id, url)
        save()
        return id
    }

    func remove(_ id: String) { if id == AirdropSort.phone { air.clear(among: ids) } else { unwatch(id); set(id) { $0.gone = true } } }
    func restore(_ id: String) { if id == AirdropSort.phone { air.restore() } else { set(id) { $0.gone = nil }; if let h = held[id] { watch(id, h.url) } } }
    /// Its contents were shown: what is in it now is not new any more.
    func seen(_ id: String) {
        air.seen(id, among: ids)
        if let l = looks[id], l.why == nil { known.write(id, l.marks); fresh[id] = nil }
    }
    func cover(_ id: String, side: String, rel: String?) { set(id) { $0.cover = ($0.cover ?? [:]).merging([side: rel ?? ""]) { $1 } } }

    private func set(_ id: String, _ change: (inout Source) -> Void) {
        guard let i = sources.firstIndex(where: { $0.id == id }) else { return }
        change(&sources[i]); save()
    }

    /// The page's order after a drag. A name the page leaves out keeps its place at the end.
    func order(_ ids: [String]) {
        if let p = ids.firstIndex(of: AirdropSort.phone) { air.place(p == ids.count - 1 ? nil : p) }
        let at = Dictionary(ids.enumerated().map { ($1, $0) }, uniquingKeysWith: { a, _ in a })
        sources = sources.enumerated().sorted { (at[$0.element.id] ?? ids.count + $0.offset) < (at[$1.element.id] ?? ids.count + $1.offset) }.map(\.element)
        save()
    }

    /// The source listed (names only): how many photos and clips, and which few to show. `again`: from the listing already made.
    func look(_ id: String, again: Bool = false) async -> [String: Any]? {
        if id == AirdropSort.phone || (again && looks[id] != nil && !stale.contains(id)) { return shown(id) }
        guard let url = url(id), let s = sources.first(where: { $0.id == id }) else { return nil }
        tasks[id]?.cancel()
        stale.remove(id)
        let task = Task.detached(priority: .userInitiated) { Self.survey(url) }
        tasks[id] = task
        let l = await task.value
        guard !task.isCancelled else { return nil }
        tasks[id] = nil
        looks[id] = l
        if let why = l.why { return ["why": why] }
        if let had = known.read(id) { fresh[id] = l.marks.subtracting(had).count } else { known.write(id, l.marks); fresh[id] = nil }
        if let i = sources.firstIndex(where: { $0.id == id }), sources[i].photos != l.photos.count || sources[i].clips != l.clips.count {
            sources[i].photos = l.photos.count; sources[i].clips = l.clips.count; save()
        }
        return shown(id)
    }

    /// A tile's counts and its few pictures: the one put first, what AirDrop brought that is new, then a spread of the folder.
    private func shown(_ id: String) -> [String: Any]? {
        let s = sources.first { $0.id == id }, l = looks[id] ?? Look(), a = air.on(id, among: ids).sorted { ($0.new ? 0 : 1, $0.maybe.isEmpty ? 1 : 0, $0.day ?? "", $0.name) < ($1.new ? 0 : 1, $1.maybe.isEmpty ? 1 : 0, $1.day ?? "", $1.name) }
        let lead = s?.cover?["photos"].flatMap { $0.isEmpty ? nil : $0 }
        let mix = { (own: [String], drops: [AirdropSort.Item]) -> [String] in
            var out = own
            out.insert(contentsOf: drops.prefix(24).map { Self.drop + $0.name }, at: min(1, out.count))
            return out
        }
        let photos = a.filter { !$0.clip }, clips = a.filter(\.clip)
        return ["photos": l.photos.count + photos.count, "clips": l.clips.count + clips.count,
                "pics": mix(Self.sample(l.photos, 24, first: lead), photos), "vids": mix(Self.sample(l.clips, 12, first: lead), clips),
                "lead": lead as Any? ?? NSNull(), "new": a.filter(\.new).count + (fresh[id] ?? 0),
                "types": ["photos": Self.types(l.photos + photos.map(\.name)), "video": Self.types(l.clips + clips.map(\.name))],
                "air": Dictionary(a.prefix(64).map { (Self.drop + $0.name, ["new": $0.new, "maybe": $0.maybe] as [String: Any]) }, uniquingKeysWith: { x, _ in x })]
    }

    /// Every photo and clip of a source, by its path inside it, AirDrops as "air:<name>": what a click on its square shows. Names only.
    func files(_ id: String) async -> [String: Any]? {
        if id != AirdropSort.phone {
            if looks[id] == nil || stale.contains(id) || url(id) == nil { _ = await look(id) }
            guard let l = looks[id] else { return nil }
            if let why = l.why { return ["why": why] }
        }
        let l = looks[id] ?? Look(), a = air.on(id, among: ids), drops = { (clip: Bool) in a.filter { $0.clip == clip }.map { Self.drop + $0.name } }
        return ["photos": l.photos + drops(false), "clips": l.clips + drops(true)]
    }

    /// The clips grabbed from a source as files, each with the camera's own .XML beside it (C0001.MP4, C0001M01.XML).
    func clips(_ id: String, _ rels: [String]) -> [URL] {
        guard let root = url(id), let l = looks[id] else { return [] }
        let named = Set(l.clips)
        return rels.filter(named.contains).flatMap { rel -> [URL] in
            let at = root.appendingPathComponent(rel), xml = URL(fileURLWithPath: at.deletingPathExtension().path + "M01.XML")
            return FileManager.default.fileExists(atPath: xml.path) ? [at, xml] : [at]
        }
    }

    /// The days and cameras of a source, read once per listing and kept: a bounded number of heads, one source at a time.
    func facts(_ id: String) async -> [String: Any]? {
        if id == AirdropSort.phone { return list().first { $0["id"] as? String == id }?["facts"] as? [String: Any] }
        return await read(id).map(Self.say)
    }

    private func read(_ id: String) async -> ImportFacts.Folder? {
        if looks[id] == nil { _ = await look(id) }
        guard let l = looks[id], l.why == nil, let root = url(id), let s = sources.first(where: { $0.id == id }) else { return sources.first { $0.id == id }?.facts }
        let of = "2:\(l.photos.count):\(l.clips.count):" + String(SetsFileOps.sha256(Data((l.photos + l.clips).sorted().joined(separator: "\n").utf8)).prefix(12))
        if let f = s.facts, f.of == of { return f }
        if let t = reading[id] { return await t.value }
        let task = Task.detached(priority: .utility) { () -> ImportFacts.Folder? in
            let order = { (L: [String]) in L.sorted { $0.localizedStandardCompare($1) == .orderedAscending } }, P = order(l.photos), V = order(l.clips)
            let p = await ImportFacts.survey(count: P.count, reads: ImportFacts.photoReads) { i in ImportFacts.still(root.appendingPathComponent(P[i])) }
            let v = await ImportFacts.survey(count: V.count, reads: ImportFacts.clipReads) { i in await ImportFacts.clip(root.appendingPathComponent(V[i])) }
            guard !Task.isCancelled else { return nil }
            let cams = p.cams.merging(v.cams, uniquingKeysWith: +).sorted { ($1.value, $0.key) < ($0.value, $1.key) }.map(\.key)
            return ImportFacts.Folder(days: p.days.union(v.days).sorted(), cams: cams, of: of, photos: .init(p.days, p.times), clips: .init(v.days, v.times))
        }
        reading[id] = task
        let f = await task.value
        reading[id] = nil
        guard let f else { return nil }
        set(id) { $0.facts = f }
        return f
    }

    /// The folders AirDrop's photos can belong to, with their days.
    private func places() async -> [AirdropSort.Place] {
        var out: [AirdropSort.Place] = []
        for s in sources where s.gone != true {
            let f = url(s.id) == nil ? s.facts : await read(s.id)
            out.append(.init(id: s.id, days: Set(f?.days ?? []), card: s.card))
        }
        return out
    }

    /// What AirDrop brought to these tiles, by name: what opening them adds.
    /// `only`: of a tile it names, just these ("air:<name>").
    func arrivals(_ of: [String], clips: Bool, only: [String: [String]] = [:]) -> [String] {
        of.flatMap { id -> [String] in
            let part = only[id].map(Set.init)
            return air.on(id, among: ids).filter { $0.clip == clips && part?.contains(Self.drop + $0.name) != false }.map(\.name)
        }
    }

    /// One small picture for a tile: JPEG bytes as text, its shape and when it was taken. Only a file this source's listing named.
    func pic(_ id: String, _ rel: String, large: Bool = false) async -> [String: Any]? {
        let at: URL
        if rel.hasPrefix(Self.drop) {
            guard let u = air.url(String(rel.dropFirst(Self.drop.count))) else { return nil }
            at = u
        } else {
            guard let l = looks[id], l.photos.contains(rel) || l.clips.contains(rel), let root = url(id) else { return nil }
            at = root.appendingPathComponent(rel)
        }
        return await Task.detached(priority: .utility) { SkimPickScan.isClip(at.lastPathComponent) ? await Self.frame(at, large ? 1600 : Self.side) : Self.still(at, large ? 1600 : Self.side) }.value
    }

    nonisolated static func survey(_ url: URL) -> Look {
        if SetsIngest.accessDenied(url) { return Look(why: "denied") }
        let l = SetsIngest.list(url)
        if let stop = l.stopped { return Look(why: stop.rawValue) }
        let cut = l.name.count + 1, inside = { (r: String) in String(r.dropFirst(cut)) }
        let v = clips(files: l.files.map(\.rel), others: l.others).map(inside)
        return Look(photos: l.files.map { inside($0.rel) }, clips: v, marks: Set(l.files.map { ImportKnown.mark(inside($0.rel), $0.size) } + v.map { ImportKnown.mark($0) }))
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
    nonisolated private static func still(_ url: URL, _ side: Int) -> [String: Any]? {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary), CGImageSourceGetCount(src) > 0 else { return nil }
        let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageIfAbsent: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: side]
        guard let image = CGImageSourceCreateThumbnailAtIndex(src, 0, o as CFDictionary) else { return nil }
        let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any], exif = props?[kCGImagePropertyExifDictionary] as? [CFString: Any]
        return answer(image, (exif?[kCGImagePropertyExifDateTimeOriginal] as? String).map { String($0.prefix(10)).replacingOccurrences(of: ":", with: "-") })
    }

    nonisolated private static func frame(_ url: URL, _ side: Int) async -> [String: Any]? {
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
