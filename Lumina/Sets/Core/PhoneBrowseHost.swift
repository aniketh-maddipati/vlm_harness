#if DEBUG
import AVFoundation
import Foundation
import ImageIO

/// The page's `phoneBrowse` and `macPhotos` (Debug builds): what is on the iPhone and in the Photos library, each shot
/// marked with where else it lives (`OverlapRule`), and verified copies of the ones chosen. Nothing on the phone or in
/// Photos is ever changed, and nothing is copied until the page asks for named files.
final class PhoneBrowseHost {
    /// What the bridge knows and this does not.
    struct Places {
        var destination: (Date?) -> PhoneTether.Destination = { _ in .wait("") }
        var choose: () async -> Void = {}
        /// The folder is on Import from now on; its id there.
        var shelve: (URL) -> String? = { _ in nil }
        /// Import's folders on this Mac, cards left out.
        var folders: () -> [(id: String, url: URL)] = { [] }
        /// Where a photo taken just now goes: the open shoot, else its day's folder.
        var live: (Date?) -> PhoneTether.Destination = { _ in .wait("") }
        /// Photos taken just now were copied, together.
        var arrived: ([URL]) -> Void = { _ in }
        /// The page is told: `phone` or `photos` changed.
        var say: (String, [String: Any]) -> Void = { _, _ in }
    }
    let phone: PhoneDevice, photos: MacPhotosSource
    private let gate: PhoneBrowse.Gate, staging: URL
    var places = Places()

    init(supportDir: URL, phone: PhoneDevice = PhoneBrowseDevice(), photos: MacPhotosSource = MacPhotosLibrary()) {
        let pick = supportDir.appendingPathComponent("pick", isDirectory: true)
        self.phone = phone
        self.photos = photos
        gate = .init(file: pick.appendingPathComponent("phone.json"))
        staging = pick.appendingPathComponent("phone-staging", isDirectory: true)
        phone.onChange = { [weak self] in self?.phoneChanged() }
    }

    // MARK: The phone

    private var items: [PhoneBrowse.Item] = [], other = 0
    private var looking = false
    /// `allow` was clicked before a phone was seen: the first one that shows is let in.
    private var letting = false

    func phoneOp(_ body: [String: Any]) async -> Any {
        switch body["act"] as? String {
        case nil, "state":
            // With a phone on the cable, looking is what makes macOS ask ("access files on a removable volume", measured
            // 2026-12-30). So before the first yes nothing looks, and the prompt comes with the click on `allow`.
            if !gate.phones.isEmpty { look() }
            autoOpen()
        case "allow":
            letting = true
            look()
            letIn()
        case "forget":
            if let id = phone.id { gate.forget(id) }
            stop()
        case "off": stop()
        case "choose": await places.choose(); pump()
        case "match": rematch()
        case "list": return page(body, phoneRows())
        case "thumb":
            guard let id = body["id"] as? String, items.contains(where: { $0.file.key == id }) else { return NSNull() }
            return await thumb("phone|" + id, body) { px in await self.phone.thumb(id, px: px) }
        case "copy":
            let want = ids(body), some = items.filter { want.contains($0.file.key) }
            return await copy("phone", some.map { job($0.file.key, $0.file.name, $0.file.bytes, $0.file.at) }, whole: Self.whole(body))
        case "cancel": cancelled.insert("phone"); phone.cancel()
        default: return NSNull()
        }
        return phoneState()
    }

    private func look() { if !looking { looking = true; phone.look() } }
    private func letIn() {
        guard letting, let id = phone.id, phone.link != .none else { return }
        letting = false
        gate.letIn(id, name: phone.name ?? "iPhone")
        phone.open()
    }
    func stop() { looking = false; letting = false; cancelled.insert("phone"); phone.stop(); items = []; other = 0; watch(); rematch() }

    private func job(_ key: String, _ name: String, _ bytes: Int64, _ at: Date?) -> Job {
        Job(id: key, name: name, bytes: bytes, at: at) { [phone] to in
            let got = await phone.download(key, into: to.deletingLastPathComponent(), as: to.lastPathComponent)
            guard let file = got.0 else { return .no(got.1 ?? "the download failed") }
            guard await Task.detached(operation: { PhoneBrowse.whole(file, bytes: bytes) }).value else { return .no("the download is not whole") }
            // The bytes on the phone, read a second time, against the file that came.
            guard let there = await phone.digest(key) else { return .no("could not be checked against the phone") }
            guard there == (await Self.digest(file)) else { return .no("the copy does not match the phone") }
            return .ok(file)
        }
    }

    // MARK: New shots, by themselves

    private var fresh = PhoneTether()
    /// What was on the phone when it was plugged in, and all seen since: folder and name. nil: no phone.
    private var known: Set<String>?, since = Date()
    private var arriving: Task<Void, Never>?
    /// Why new shots stay on the phone for now.
    private var waits: String?

    /// A photo that is on the phone now and was not when it was plugged in is copied. One that turns up with an old date (sent to
    /// the phone, or back from iCloud) was not taken now: it is only listed.
    private func watch() {
        if phone.link == .none { known = nil; waits = nil; fresh.unplugged(); return }
        guard phone.link == .ready else { return }              // locked and opened again: what was taken meanwhile still counts
        func name(_ i: PhoneBrowse.Item) -> String { i.file.folder + "/" + i.file.name }
        guard let was = known else { known = Set(items.map(name)); since = Date(); return }
        known = was.union(items.map(name))
        let new = items.filter { !was.contains(name($0)) && !$0.clip && ($0.file.at ?? .distantPast) > since.addingTimeInterval(-86_400) }
        guard !new.isEmpty else { return }
        fresh.added(new.reversed().map { .init(key: $0.file.key, name: $0.file.name, size: $0.file.bytes, shot: $0.file.at) })
        pump()
    }

    /// Copies what is new, one at a time, never while chosen files are being copied. Also after a shoot was opened or a folder chosen.
    func pump() {
        guard arriving == nil, copying["phone"] == nil, phone.link == .ready, !fresh.queued.isEmpty else { return }
        cancelled.remove("phone"); waits = nil
        arriving = Task {
            var made: [URL] = [], held = false
            let own = staging.appendingPathComponent("live", isDirectory: true)
            while !held, copying["phone"] == nil, let it = fresh.next() {
                guard case .folder(let dest) = places.live(it.shot) else {
                    if case .wait(let why) = places.live(it.shot) { waits = why }
                    fresh.putBack(it); held = true; break
                }
                switch await bring(job(it.key, it.name, it.size, it.shot), to: dest, by: own) {
                case .ok(let u, _):
                    fresh.landed(it, at: Date())
                    if !made.contains(u) { made.append(u) }
                case .no(let why):
                    if phone.link == .none { break }             // unplugged: still on the phone, there to be chosen next time
                    if cancelled.contains("phone") { fresh.putBack(it); held = true } else { fresh.failed(it) }
                    LuminaLog.app.notice("phone: a new shot did not come: \(why, privacy: .public)")
                }
                places.say("phone", phoneState())
            }
            try? FileManager.default.removeItem(at: own)
            arriving = nil
            if !made.isEmpty {
                LuminaLog.app.notice("phone: \(made.count, privacy: .public) new came, shutter to Mac \(self.fresh.lastSeconds ?? -1, privacy: .public) s")
                places.arrived(made)
                rematch()
            }
            places.say("phone", phoneState())
            if !held { pump() }
        }
    }

    private func autoOpen() { if phone.link == .seen, let id = phone.id, gate.has(id) { phone.open() } }

    private func phoneChanged() {
        letIn()
        autoOpen()
        let next = phone.link == .ready ? PhoneBrowse.items(phone.files) : (items: [], other: 0)
        if next.items != items { items = next.items; other = next.other; rematch() }
        watch()
        places.say("phone", phoneState())
    }

    func phoneState() -> [String: Any] {
        var counts: [String: Int] = [:]
        for i in items { counts[marks["phone|" + i.file.key]?.state ?? "new", default: 0] += 1 }
        var needs = false
        if let waits, case .wait(let why) = places.destination(nil) { needs = why == waits }
        return ["link": looking ? phone.link.rawValue : "none", "name": phone.name ?? NSNull(), "allowed": phone.id.map(gate.has) ?? false, "n": items.count,
                "photos": items.filter { !$0.clip }.count, "clips": items.filter(\.clip).count, "other": other, "counts": counts, "matching": matching || libraryReading, "icloud": phone.icloud,
                "ask": !looking, "why": phone.why ?? NSNull(), "arrived": fresh.arrived.count, "coming": fresh.queued.count + (arriving == nil ? 0 : 1), "missed": fresh.failed.count,
                "line": fresh.line, "waits": waits ?? NSNull(), "needs": needs, "copying": copying["phone"] ?? NSNull()]
    }

    // MARK: Photos

    private var library: [MacPhotos.Item] = [], libraryRead = false, libraryReading = false
    /// Photos does not say where an original is; it is asked for the ones the phone has too, and found when one is copied.
    private var cloud: Set<String> = [], held: Set<String> = []       // asked: only in iCloud, and on this Mac

    func photosOp(_ body: [String: Any]) async -> Any {
        switch body["act"] as? String {
        case nil, "state": readLibrary()
        case "allow":
            if photos.access == "ask" { await photos.ask() }
            readLibrary()
        case "again": if !libraryReading { libraryRead = false; cloud = []; held = [] }; readLibrary()
        case "list": return page(body, photosRows())
        case "thumb":
            guard let id = body["id"] as? String, library.contains(where: { $0.id == id }) else { return NSNull() }
            return await thumb("photos|" + id, body) { px in await self.photos.thumb(id, px: px) }
        case "copy":
            let want = ids(body), some = library.filter { want.contains($0.id) }
            return await copy("photos", some.map { i in
                Job(id: i.id, name: i.name, bytes: i.bytes, at: i.at) { to in
                    switch await self.photos.copy(i.id, to: to, part: { self.fetched($0) }) {
                    case .ok:
                        let size = ((try? FileManager.default.attributesOfItem(atPath: to.path))?[.size] as? NSNumber)?.int64Value
                        guard i.bytes <= 0 || size == i.bytes else { return .no("the download is not whole") }
                        return .ok(to)
                    case .cloud: self.cloud.insert(i.id); return .no("could not be downloaded from iCloud")
                    case .failed(let why): return .no(why)
                    }
                }
            }, whole: Self.whole(body))
        case "cancel": cancelled.insert("photos"); photos.cancel()
        default: return NSNull()
        }
        return photosState()
    }

    private func readLibrary() {
        guard photos.access == "yes", !libraryRead, !libraryReading else { return }
        libraryReading = true
        Task {
            var first = true
            await photos.list { [weak self] some in
                guard let self else { return }
                if first { self.library = []; first = false }
                self.library += some
                self.places.say("photos", self.photosState())
            }
            if first { library = [] }
            libraryRead = true; libraryReading = false
            rematch()
            places.say("photos", photosState())
        }
    }

    func photosState() -> [String: Any] {
        ["access": photos.access, "reading": libraryReading, "n": library.count, "photos": library.filter { !$0.clip }.count, "clips": library.filter(\.clip).count,
         "matching": matching || libraryReading, "copying": copying["photos"] ?? NSNull()]
    }

    // MARK: Lists

    private struct Row { var id: String; var state: String; var clip: Bool; var json: () -> [String: Any] }       // made only for the page asked for

    private func phoneRows() -> [Row] {
        items.map { i in
            let m = marks["phone|" + i.file.key]
            return row(i.file.key, i.file.name, i.file.bytes, i.file.at, i.file.w, i.file.h, i.file.sec, clip: i.clip, live: i.live, mark: m, more: ["edited": i.edited])
        }
    }
    private func photosRows() -> [Row] {
        library.map { i in
            row(i.id, i.name, i.bytes, i.at, i.w, i.h, i.sec, clip: i.clip, live: i.live, mark: marks["photos|" + i.id], more: ["cloud": cloud.contains(i.id)])
        }
    }
    private func row(_ id: String, _ name: String, _ bytes: Int64, _ at: Date?, _ w: Int, _ h: Int, _ sec: Double, clip: Bool, live: Bool, mark: Mark?, more: [String: Any]) -> Row {
        let state = mark?.state ?? "new"
        return Row(id: id, state: state, clip: clip, json: { ["id": id, "name": name, "kind": clip ? "clip" : "photo", "bytes": bytes, "at": at.map { Int($0.timeIntervalSince1970 * 1000) } as Any? ?? NSNull(),
                                                            "w": w, "h": h, "sec": sec, "live": live, "state": state, "on": mark?.on ?? []].merging(more) { $1 } })
    }

    /// `from`, `n` (at most 500), `kind` photo / clip, `only`: "new" is everything whose best original is not on this Mac
    /// yet (new, better, maybe), or one state by name; without it, all.
    private func page(_ body: [String: Any], _ rows: [Row]) -> [String: Any] {
        let only = body["only"] as? String, kind = body["kind"] as? String
        let some = rows.filter { (only == nil || only == "all" || (only == "new" ? $0.state != "here" : $0.state == only)) && (kind == nil || $0.clip == (kind == "clip")) }
        let from = SetsNumber.int(body["from"], in: 0 ... 1_000_000) ?? 0, n = SetsNumber.int(body["n"], in: 1 ... 500, clamp: true) ?? 200
        return ["total": some.count, "all": rows.count, "from": from, "items": some.dropFirst(from).prefix(n).map { $0.json() }]
    }

    private func ids(_ body: [String: Any]) -> Set<String> { Set((body["ids"] as? [String] ?? []).prefix(5000)) }

    private let thumbs: NSCache<NSString, NSString> = { let c = NSCache<NSString, NSString>(); c.totalCostLimit = 48 << 20; return c }()
    private func thumb(_ key: String, _ body: [String: Any], _ make: (Int) async -> Data?) async -> Any {
        let px = SetsNumber.int(body["px"], in: 64 ... 1024, clamp: true) ?? 360, k = "\(key)|\(px)" as NSString
        if let hit = thumbs.object(forKey: k) { return hit as String }
        guard let d = await make(px) else { return NSNull() }
        let u = "data:image/jpeg;base64," + d.base64EncodedString()
        thumbs.setObject(u as NSString, forKey: k, cost: u.utf8.count)
        return u
    }

    // MARK: Copies

    private enum Got { case ok(URL), no(String) }
    private enum Brought { case ok(URL, had: Bool), no(String) }
    private struct Job { var id: String; var name: String; var bytes: Int64; var at: Date?; var fetch: (URL) async -> Got }
    private var copying: [String: [String: Any]] = [:]
    private var cancelled: Set<String> = []
    /// How much of the original in hand has come from iCloud, said every twentieth.
    private func fetched(_ part: Double) {
        guard part.isFinite, var c = copying["photos"] else { return }
        let now = (min(1, max(0, part)) * 20).rounded(.down) / 20
        guard c["part"] as? Double != now else { return }
        c["part"] = now
        copying["photos"] = c
        places.say("photos", photosState())
    }

    /// One file at a time: into the app's own staging folder, checked against its source there, then a verified copy
    /// (`SetsFileOps.copyVerified`: never over another file, SHA-256 read back) into the dated folder tethered shots go to.
    /// The same shot copied from the phone and from Photos is the same bytes, so it lands once.
    private func copy(_ who: String, _ jobs: [Job], whole: Int64 = 0) async -> [String: Any] {
        func say() { places.say(who, who == "phone" ? phoneState() : photosState()) }
        guard copying[who] == nil else { return ["copied": [] as [Any], "failed": [] as [Any], "why": "A copy is already running."] }
        if case .wait(let why) = places.destination(jobs.first?.at) { return ["copied": [] as [Any], "failed": [] as [Any], "needs": true, "why": why] }
        if case .folder(let dest) = places.destination(jobs.first?.at), let why = Self.noRoom(max(whole, jobs.reduce(0) { $0 + max(0, $1.bytes) }), free: Self.free(dest)) {
            return ["copied": [] as [Any], "failed": [] as [Any], "why": why]     // said before the first file, not after the disk is full
        }
        copying[who] = ["done": 0, "of": jobs.count]
        cancelled.remove(who)
        say()
        if who == "phone" { await arriving?.value }              // the new shot in hand comes first
        var copied: [[String: Any]] = [], failed: [[String: Any]] = []
        let own = staging.appendingPathComponent(who, isDirectory: true)
        try? FileManager.default.removeItem(at: own)
        for (n, j) in jobs.enumerated() {
            if cancelled.contains(who) { break }
            func no(_ why: String) { failed.append(["id": j.id, "name": j.name, "why": why]) }
            guard case .folder(let dest) = places.destination(j.at) else { no("the folder is gone"); continue }
            switch await bring(j, to: dest, by: own) {
            case .ok(let u, let had):
                copied.append(["id": j.id, "name": u.lastPathComponent, "rel": dest.lastPathComponent + "/" + u.lastPathComponent, "folder": places.shelve(dest.deletingLastPathComponent()) ?? NSNull(), "had": had])
            case .no(let why): no(cancelled.contains(who) ? "stopped" : why)
            }
            copying[who] = ["done": n + 1, "of": jobs.count, "failed": failed.count]
            say()
        }
        try? FileManager.default.removeItem(at: own)
        let stopped = cancelled.remove(who) != nil
        copying[who] = nil
        LuminaLog.app.notice("\(who, privacy: .public): \(copied.count, privacy: .public) copied, \(failed.count, privacy: .public) failed")
        if !copied.isEmpty { rematch() }
        say()
        if who == "phone" { pump() }
        return ["copied": copied, "failed": failed, "stopped": stopped]
    }

    /// One file, by way of the staging folder `own`, into `dest`.
    private func bring(_ j: Job, to dest: URL, by own: URL) async -> Brought {
        guard PhoneBrowse.isName(j.name) || OverlapRule.ext(j.name) == "arw" else { return .no("not a photo or a clip Lumina opens") }
        if Self.full(own, needs: j.bytes) || Self.full(dest, needs: j.bytes) { return .no("disk full") }
        try? FileManager.default.createDirectory(at: own, withIntermediateDirectories: true)
        let tmp = own.appendingPathComponent(UUID().uuidString + "." + OverlapRule.ext(j.name)), target = dest.appendingPathComponent(j.name)
        defer { try? FileManager.default.removeItem(at: tmp) }
        switch await j.fetch(tmp) {
        case .no(let why): return .no(why)
        case .ok(let staged):
            return await Task.detached(priority: .userInitiated) {
                do {
                    switch try SetsFileOps.copyVerified(staged, to: target) {
                    case .copied(let u), .renamed(let u): return .ok(u, had: false)
                    case .alreadyThere(let u): return .ok(u, had: true)
                    }
                } catch { return .no(SetsFileOps.reason(error)) }
            }.value
        }
    }

    /// Whether the disk `dir` is on (or will be made on) has no room for a file and a little more.
    private static func full(_ dir: URL, needs: Int64) -> Bool {
        guard let free = free(dir) else { return false }
        return free < needs + (200 << 20)
    }

    /// What is free on the disk `dir` is on (or will be made on).
    private static func free(_ dir: URL) -> Int64? {
        var at = dir
        while !FileManager.default.fileExists(atPath: at.path), at.path != "/" { at.deleteLastPathComponent() }
        return (try? at.resourceValues(forKeys: [.volumeAvailableCapacityKey]))?.volumeAvailableCapacity.map(Int64.init)
    }

    /// Why a whole copy can't start: it would not fit with a little to spare. nil: it fits, or nobody knows.
    nonisolated static func noRoom(_ needs: Int64, free: Int64?) -> String? {
        guard let free, needs > 0, free < needs + (200 << 20) else { return nil }
        func gb(_ b: Int64) -> String { b < 1_000_000_000 ? "\(max(1, b / 1_000_000)) MB" : String(format: b < 10_000_000_000 ? "%.1f GB" : "%.0f GB", Double(b) / 1e9) }
        return "doesn’t fit · \(gb(needs)) to copy, \(gb(max(0, free))) free · grab fewer"
    }

    /// The size of all of a copy the page sends in parts, as it read it from the list.
    private static func whole(_ body: [String: Any]) -> Int64 { Int64(SetsNumber.int(body["bytes"], in: 0 ... SetsNumber.maxSafeInteger) ?? 0) }

    // MARK: Where else each shot lives

    private struct Mark { var state: String; var on: [[String: Any]] }
    private var marks: [String: Mark] = [:]
    private(set) var matching = false
    private var generation = 0
    /// How many files the bytes are asked of in one match: each is read whole.
    static let maxPrints = 200
    /// And how much is read off the phone for it: about half a minute of cable.
    static let maxRead: Int64 = 1 << 30

    /// Works the marks out again: the phone, Photos and Import's folders, whichever are there. Folder files are read (their
    /// heads) only when their name or size is one the phone or Photos has.
    func rematch() {
        generation += 1
        let mine = generation, p = items.map { PhoneBrowse.shot($0) }, l = library.map { MacPhotos.shot($0, cloud: cloud.contains($0.id)) }
        guard !(p.isEmpty && l.isEmpty) else { marks = [:]; matching = false; return }
        matching = true
        let folders = places.folders()
        Task {
            let f = await Task.detached(priority: .utility) { await MacFolderShots.read(folders, like: p + l) }.value
            guard mine == generation else { return }
            var all = p + l + f.shots
            var r = await Task.detached(priority: .utility) { [all] in OverlapRule.match(all) }.value
            if !r.ask.isEmpty {
                var asked = 0, read: Int64 = 0, sizes: Set<Int64> = []       // only files of one size are ever asked about
                for i in Set(r.ask.flatMap { [$0.0, $0.1] }).sorted() where asked < Self.maxPrints {
                    guard mine == generation else { return }
                    switch all[i].place {
                    case .phone:
                        guard read + all[i].bytes <= Self.maxRead else { continue }
                        read += all[i].bytes; asked += 1
                        all[i].print = await phone.digest(all[i].id)
                        if all[i].print != nil { sizes.insert(all[i].bytes) }
                    case .folder: if sizes.contains(all[i].bytes), let u = f.urls[all[i].id] { all[i].print = await Self.digest(u); asked += 1 }
                    case .photos: break                  // reading an original out of Photos to compare it is not worth the wait
                    }
                }
                r = await Task.detached(priority: .utility) { [all] in OverlapRule.match(all) }.value
            }
            guard mine == generation else { return }
            show(all, r, f.rels)
            // "Here" is only said of an original that is here: Photos may hold just a small version of it.
            var asked = 0
            for i in all.indices where all[i].place == .phone {
                for j in r.groups[r.of[i]].shots where all[j].place == .photos && !all[j].cloud && !held.contains(all[j].id) {
                    let here = await photos.isHere(all[j].id)
                    guard mine == generation else { return }
                    if here { held.insert(all[j].id) } else { cloud.insert(all[j].id); all[j].cloud = true }
                    asked += 1
                }
            }
            if asked > 0 { show(all, r, f.rels) }
            matching = false
            places.say("phone", phoneState())
            places.say("photos", photosState())
        }
    }

    private func show(_ all: [OverlapRule.Shot], _ r: OverlapRule.Result, _ rels: [String: String]) {
        var next: [String: Mark] = [:]
        for i in all.indices where all[i].place != .folder {
            let kin = r.groups[r.of[i]].shots.filter { $0 != i }.map { all[$0] }
            let on = kin.filter { $0.place != all[i].place }.prefix(20).map { s -> [String: Any] in
                s.place == .folder ? ["place": "folder", "folder": s.source, "rel": rels[s.id] ?? s.name] : ["place": s.place.rawValue, "id": s.id]
            }
            let state = all[i].place == .phone ? OverlapRule.onMac(i, r, all).rawValue : kin.contains { $0.place == .folder } ? "here" : "new"
            next[all[i].place.rawValue + "|" + all[i].id] = Mark(state: state, on: Array(on))
        }
        marks = next
    }

    private static func digest(_ file: URL) async -> String? { await Task.detached(priority: .utility) { try? SetsFileOps.sha256(file: file) }.value }
}

/// The files in Import's folders that may be a shot the phone or Photos has.
nonisolated enum MacFolderShots {
    struct Found: Sendable { var shots: [OverlapRule.Shot] = []; var urls: [String: URL] = [:]; var rels: [String: String] = [:] }

    static func read(_ folders: [(id: String, url: URL)], like: [OverlapRule.Shot]) async -> Found {
        let names = Set(like.map { OverlapRule.stem($0.name) }), sizes = Set(like.map(\.bytes).filter { $0 > 0 })
        var out = Found()
        for (id, root) in folders where !Task.isCancelled {
            let l = SetsIngest.list(root), cut = l.name.count + 1
            for rel in l.files.map({ String($0.rel.dropFirst(cut)) }) + l.others.map({ String($0.dropFirst(cut)) }) {
                let name = (rel as NSString).lastPathComponent
                guard PhoneBrowse.isName(name) || OverlapRule.ext(name) == "arw" else { continue }
                let u = root.appendingPathComponent(rel), bytes = Int64((try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
                guard names.contains(OverlapRule.stem(name)) || sizes.contains(bytes) else { continue }
                var s = OverlapRule.isClip(name) ? await clip(u) : still(u)
                let key = id + "/" + rel
                s.id = key; s.source = id; s.name = name; s.bytes = bytes
                out.shots.append(s); out.urls[key] = u; out.rels[key] = rel
            }
        }
        return out
    }

    private static func still(_ u: URL) -> OverlapRule.Shot {
        var s = OverlapRule.Shot(id: "", place: .folder, name: "")
        guard let src = CGImageSourceCreateWithURL(u as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
              let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] else { return s }
        let exif = p[kCGImagePropertyExifDictionary] as? [CFString: Any], tiff = p[kCGImagePropertyTIFFDictionary] as? [CFString: Any]
        (s.at, s.zoned) = when(exif?[kCGImagePropertyExifDateTimeOriginal] as? String, sub: exif?[kCGImagePropertyExifSubsecTimeOriginal] as? String, offset: exif?[kCGImagePropertyExifOffsetTimeOriginal] as? String)
        s.camera = (tiff?[kCGImagePropertyTIFFModel] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        s.pixels = (p[kCGImagePropertyPixelWidth] as? Int ?? 0) * (p[kCGImagePropertyPixelHeight] as? Int ?? 0)
        return s
    }

    /// "2026:11:28 13:42:35", its fraction and its offset, as seconds since 1970 (`OverlapRule.Shot.at`).
    static func when(_ wall: String?, sub: String?, offset: String?) -> (Double?, Bool) {
        let n = (wall ?? "").split(whereSeparator: { !$0.isNumber }).prefix(6).compactMap { Int($0) }
        guard n.count == 6, n[0] > 1970 else { return (nil, false) }
        var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(secondsFromGMT: 0)!
        guard let d = c.date(from: DateComponents(year: n[0], month: n[1], day: n[2], hour: n[3], minute: n[4], second: n[5])) else { return (nil, false) }
        let at = d.timeIntervalSince1970 + (Double("0." + (sub ?? "").filter(\.isNumber)) ?? 0)
        let o = (offset ?? "").split(separator: ":")
        guard o.count == 2, let h = Int(o[0]), let m = Int(o[1]) else { return (at, false) }
        return (at - Double(o[0].hasPrefix("-") ? h * 3600 - m * 60 : h * 3600 + m * 60), true)
    }

    private static func clip(_ u: URL) async -> OverlapRule.Shot {
        var s = OverlapRule.Shot(id: "", place: .folder, name: "")
        let a = AVURLAsset(url: u)
        if let d = try? await a.load(.creationDate), let at = try? await d.load(.dateValue) { s.at = at.timeIntervalSince1970 }
        for i in (try? await a.load(.metadata)) ?? [] where i.identifier == .quickTimeMetadataModel { s.camera = (try? await i.load(.stringValue)) ?? "" }
        if let t = try? await a.loadTracks(withMediaType: .video).first, let z = try? await t.load(.naturalSize) { s.pixels = Int(abs(z.width * z.height)) }
        return s
    }
}
#endif
