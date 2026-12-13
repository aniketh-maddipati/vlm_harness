import Foundation

/// The Import page's AirDrops (`AirdropSort` decides, this does): while the switch is on, files AirDropped into the landing
/// folder are told apart by macOS's own stamp, their day and phone read from their heads, and each counted to the folder it
/// belongs with. Read only: an arrival stays where AirDrop put it.
@MainActor
final class ImportAirdrop {
    private(set) var sort: AirdropSort { didSet { if sort != oldValue { save() } } }
    private(set) var folder: URL?
    private let file: URL
    private var watch: SkimAirdropWatch?
    private var queue: Task<Void, Never>?
    private var cleared: Set<String> = []
    /// The folders on the page with the days they were shot on, asked for when something arrives.
    var places: () async -> [AirdropSort.Place] = { [] }
    /// What changed, for the page: `n` just arrived (0: something else moved), `jpeg` it can't read, the run for undo.
    var onChange: ((_ n: Int, _ jpeg: Int, _ run: Int) -> Void)?
    var isAirdrop: @Sendable (URL) -> Bool = { AirdropStamp.isAirdrop($0) }

    init(supportDir: URL) {
        file = supportDir.appendingPathComponent("import", isDirectory: true).appendingPathComponent("airdrop.json")
        sort = (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(AirdropSort.self, from: $0) } ?? AirdropSort()
    }

    private func save() {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        do { try JSONEncoder().encode(sort).write(to: file, options: .atomic) } catch { LuminaLog.app.error("import: the AirDrops were not saved (\(error.localizedDescription, privacy: .public))") }
    }

    private nonisolated static func accepts(_ name: String) -> Bool {
        AirdropStamp.isMedia(name) || (!name.hasPrefix(".") && ["jpg", "jpeg"].contains((name as NSString).pathExtension.lowercased()))
    }

    /// The switch is on: what arrives from now on, and what was AirDropped since it was first turned on while Lumina was closed.
    func start(_ at: URL) {
        stop()
        folder = at
        if sort.since == nil { sort.since = Date() }
        sort.tidy(now: Date()) { FileManager.default.fileExists(atPath: at.appendingPathComponent($0.name).path) }
        let w = SkimAirdropWatch(folder: at, accepts: Self.accepts, onBatch: Self.hand(self), onGone: {})
        guard w.start() else { return }
        watch = w
        let since = sort.since ?? Date(), told = max(since, sort.told ?? since), have = Set(sort.items.map { "\($0.name)|\($0.size)" })
        queue = Task { [weak self] in
            let missed = await Task.detached(priority: .utility) { Self.since(since, told, in: at).filter { !have.contains("\($0.lastPathComponent)|\(Self.size($0))") } }.value
            if !missed.isEmpty { await self?.take(missed, in: at) }
        }
    }

    /// The switch is off at launch: what came before still counts to its tiles.
    func rest(in at: URL) { if folder == nil, !sort.items.isEmpty { folder = at } }

    /// The switch is off: nothing more comes in. What came stays on its tiles, and a later start counts from then.
    func stop(forget: Bool = false) {
        watch?.stop(); watch = nil
        if forget { sort.since = nil }
    }

    private nonisolated static func size(_ u: URL) -> Int64 { Int64((try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0) }

    private nonisolated static func since(_ date: Date, _ told: Date, in folder: URL) -> [URL] {
        let keys: [URLResourceKey] = [.addedToDirectoryDateKey, .isRegularFileKey]
        return ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys)) ?? []).filter { u in
            guard accepts(u.lastPathComponent), let v = try? u.resourceValues(forKeys: Set(keys)), v.isRegularFile == true, let added = v.addedToDirectoryDate else { return false }
            return added >= (AirdropStamp.isMedia(u.lastPathComponent) ? date : told)
        }
    }

    private nonisolated static func hand(_ me: ImportAirdrop) -> @Sendable ([URL]) -> Void {
        { [weak me] urls in Task { @MainActor in me?.come(urls) } }
    }
    private func come(_ urls: [URL]) {
        guard let at = folder, watch != nil else { return }
        let before = queue
        queue = Task { [weak self] in await before?.value; await self?.take(urls, in: at) }
    }

    private func take(_ urls: [URL], in at: URL) async {
        let mine = isAirdrop
        let (batch, jpeg) = await Task.detached(priority: .userInitiated) { () -> ([(name: String, size: Int64, clip: Bool, fact: ImportFacts.Fact)], Int) in
            let drops = urls.filter(mine), media = drops.filter { AirdropStamp.isMedia($0.lastPathComponent) }
            let photos = media.map(\.lastPathComponent).filter(AirdropStamp.isPhoto), clips = Set(ImportShelf.clips(files: photos, others: media.map(\.lastPathComponent).filter { !AirdropStamp.isPhoto($0) }))
            var out: [(name: String, size: Int64, clip: Bool, fact: ImportFacts.Fact)] = []
            for u in media {
                let n = u.lastPathComponent, clip = !AirdropStamp.isPhoto(n)
                if clip && !clips.contains(n) { continue }                  // a Live Photo's half
                out.append((n, Self.size(u), clip, await ImportFacts.read(u) ?? ImportFacts.Fact()))
            }
            return (out, drops.count - media.count)
        }.value
        guard folder == at else { return }
        let where_ = batch.isEmpty ? [] : await places()
        let new = sort.arrived(batch, places: where_, now: Date())
        guard !new.isEmpty || jpeg > 0 else { return }
        LuminaLog.app.notice("import airdrop: \(new.count, privacy: .public) arrived, \(new.filter { $0.to != nil }.count, privacy: .public) sorted, \(jpeg, privacy: .public) JPEG")
        if jpeg > 0 { sort.told = Date() }
        onChange?(new.filter { !sort.isGuest($0) }.count, jpeg, sort.run)
    }

    /// Photos the phone holds are tried again when a folder's days are known.
    func again() async {
        guard sort.items.contains(where: { $0.to == nil && $0.fit == nil }) else { return }
        let p = await places()
        let n = sort.again(p)
        if n > 0 { onChange?(0, 0, sort.run) }
    }

    func there(_ i: AirdropSort.Item) -> Bool { folder.map { FileManager.default.fileExists(atPath: $0.appendingPathComponent(i.name).path) } ?? false }
    func on(_ id: String, among ids: Set<String>) -> [AirdropSort.Item] { folder == nil ? [] : sort.on(id, among: ids).filter(there) }
    var guests: Int { folder == nil ? 0 : sort.guests.filter(there).count }
    func url(_ name: String) -> URL? {
        guard let folder, sort.items.contains(where: { $0.name == name && !sort.isGuest($0) }) else { return nil }
        return folder.appendingPathComponent(name)
    }

    func undo(_ r: Int) { sort.undo(r) }
    func redo(_ r: Int) { sort.redo(r) }
    func assign(_ names: [String], to: String) { sort.assign(Set(names), to: to) }
    func seen(_ id: String, among ids: Set<String>) { sort.seen(id, among: ids) }
    func place(_ at: Int?) { sort.place = at }
    func letIn() async -> [String] { let m = sort.letIn(); sort.again(await places()); return m }
    func shutOut(_ m: [String]) { sort.shutOut(m) }
    func clear(among ids: Set<String>) { cleared = Set(sort.on(AirdropSort.phone, among: ids).map(\.name)); sort.gone(cleared, true) }
    func restore() { sort.gone(cleared, false); cleared = [] }
}
