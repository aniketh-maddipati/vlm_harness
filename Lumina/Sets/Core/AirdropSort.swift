import Foundation

/// AirDrops sorting themselves on the Import page: which folder each photo and clip that arrived belongs to, kept in
/// `import/airdrop.json`. The decision half (Foundation only, no file is opened here). Nothing is moved or copied: an
/// arrival stays where AirDrop put it, and this says which tile it counts to and opens with.
///
/// A photo is sorted only on a clear match, its own day being a day exactly one folder was shot on. Anything else stays
/// with the phone, with the folders it could be. An AirDrop from a phone not seen before is not shown until it is let in.
nonisolated struct AirdropSort: Codable, Equatable, Sendable {
    struct Item: Codable, Equatable, Sendable {
        var name: String
        var size: Int64
        var clip: Bool
        var model: String
        var day: String?
        /// The tile it is on; nil: the phone's own.
        var to: String?
        /// Where its day put it, kept so undo can be undone.
        var fit: String?
        /// The folders it could be, when it was not clear.
        var maybe: [String] = []
        /// Not looked at yet: the tile says +N.
        var new = true
        /// The AirDrop it came in (batches close together are one).
        var run: Int
        var at: Date
        var gone: Bool?
    }

    /// One folder as the matching sees it.
    struct Place: Sendable {
        var id: String
        var days: Set<String>
        var card: Bool
    }

    private(set) var items: [Item] = []
    /// The phones (by camera model: macOS no longer says who sent a file) whose photos come in by themselves.
    private(set) var known: [String] = []
    /// The run an undo sent back to the phone: what still arrives in it stays there too.
    private(set) var held: Set<Int> = []
    /// Files AirDropped since then count, also the ones that came while Lumina was closed.
    var since: Date?
    /// JPEGs that came before then have been said once; a launch doesn't say them again.
    var told: Date?
    /// The phone tile's place among the others, once it was dragged.
    var place: Int?

    static let runGap: TimeInterval = 120, guestDays: TimeInterval = 7 * 86_400

    var run: Int { items.map(\.run).max() ?? 0 }
    func isGuest(_ i: Item) -> Bool { !known.contains(i.model) }
    private func live(_ i: Item) -> Bool { i.gone != true && !isGuest(i) }

    /// What is on tile `id` (`phone`: whatever is on none of `ids`, the folders on the page).
    func on(_ id: String, among ids: Set<String>) -> [Item] {
        items.filter { i in live(i) && (id == Self.phone ? i.to.map { !ids.contains($0) } ?? true : i.to == id) }
    }
    static let phone = "phone"

    var guests: [Item] { items.filter { $0.gone != true && isGuest($0) } }

    static func match(_ day: String?, _ places: [Place]) -> (to: String?, maybe: [String]) {
        guard let day, let n = ImportFacts.number(day) else { return (nil, []) }
        let on = places.filter { $0.days.contains(day) }
        if on.count == 1 { return (on[0].id, []) }
        // A card and the folder it was copied to hold the same days: the folder is where the photo belongs.
        let folders = on.filter { !$0.card }
        if folders.count == 1 { return (folders[0].id, []) }
        if !on.isEmpty { return (nil, (folders.isEmpty ? on : folders).map(\.id)) }
        // A day to either side: a camera still on home time, or the evening before. Not clear enough to sort.
        return (nil, places.filter { p in p.days.contains { ImportFacts.number($0).map { abs($0 - n) == 1 } ?? false } }.map(\.id))
    }

    /// A batch that arrived. Answers the names that are new here (one already kept at that size is not).
    @discardableResult
    mutating func arrived(_ batch: [(name: String, size: Int64, clip: Bool, fact: ImportFacts.Fact)], places: [Place], now: Date) -> [Item] {
        let fresh = batch.filter { b in !items.contains { $0.name == b.name && $0.size == b.size } }
        guard !fresh.isEmpty else { return [] }
        let last = items.map(\.at).max() ?? .distantPast
        let r = now.timeIntervalSince(last) <= Self.runGap ? run : run + 1
        // The first phone ever is taken for the owner's; every other one waits to be let in.
        if known.isEmpty, let m = fresh.first(where: { !$0.fact.model.isEmpty })?.fact.model { known = [m] }
        var out: [Item] = []
        for b in fresh {
            items.removeAll { $0.name == b.name }                      // another file under a name that was here before
            let m = Self.match(b.fact.day, places)
            let i = Item(name: b.name, size: b.size, clip: b.clip, model: b.fact.model, day: b.fact.day, to: held.contains(r) ? nil : m.to, fit: m.to, maybe: m.maybe, run: r, at: now)
            items.append(i); out.append(i)
        }
        return out
    }

    /// A folder came onto the page, or its days are known now: the phone's photos that fit it clearly go there.
    @discardableResult
    mutating func again(_ places: [Place]) -> Int {
        var n = 0
        let ids = Set(places.map(\.id))
        for k in items.indices where items[k].to == nil && items[k].fit == nil && !held.contains(items[k].run) {
            let m = Self.match(items[k].day, places)
            items[k].maybe = m.maybe.filter(ids.contains)
            guard let to = m.to else { continue }
            items[k].fit = to; items[k].to = to; items[k].new = true; n += 1
        }
        return n
    }

    mutating func undo(_ r: Int) { held.insert(r); for k in items.indices where items[k].run == r { items[k].to = nil } }
    mutating func redo(_ r: Int) { held.remove(r); for k in items.indices where items[k].run == r { items[k].to = items[k].fit } }

    /// Photos dragged to a tile by hand. `fit` follows, so the hand's choice is the one that stays.
    mutating func assign(_ names: Set<String>, to id: String?) {
        for k in items.indices where names.contains(items[k].name) { items[k].to = id == Self.phone ? nil : id; items[k].fit = items[k].to; items[k].maybe = items[k].to == nil ? items[k].maybe : [] }
    }

    mutating func seen(_ id: String, among ids: Set<String>) {
        let names = Set(on(id, among: ids).map(\.name))
        for k in items.indices where names.contains(items[k].name) { items[k].new = false }
    }

    /// Every phone waiting is let in (or, on undo, shut out again). Answers the models it was.
    mutating func letIn() -> [String] { let m = Array(Set(guests.map(\.model))).sorted(); known += m; return m }
    mutating func shutOut(_ models: [String]) { known.removeAll(where: models.contains) }

    /// The phone's tile taken off the page: what was on it goes, not what was sorted.
    mutating func gone(_ names: Set<String>, _ off: Bool) { for k in items.indices where names.contains(items[k].name) { items[k].gone = off ? true : nil } }

    /// A launch: a stranger's photos go after a week, and files that are not there any more. What was taken off is remembered as that.
    mutating func tidy(now: Date, exists: (Item) -> Bool) {
        let known = known
        items.removeAll { (!known.contains($0.model) && now.timeIntervalSince($0.at) > Self.guestDays) || !exists($0) }
        held.formIntersection(Set(items.map(\.run)))
    }
}

/// Which files in the landing folder are AirDrops: macOS stamps each with who wrote it (`com.apple.quarantine`, "…;sharingd;").
nonisolated enum AirdropStamp {
    static func isAirdrop(_ url: URL) -> Bool {
        var buf = [UInt8](repeating: 0, count: 512)
        let n = getxattr(url.path, "com.apple.quarantine", &buf, buf.count, 0, XATTR_NOFOLLOW)
        return n > 0 && agent(String(decoding: buf.prefix(n), as: UTF8.self)) == "sharingd"
    }
    /// "0081;689f0c1e;sharingd;UUID" → "sharingd"
    static func agent(_ stamp: String) -> String? {
        let p = stamp.split(separator: ";", omittingEmptySubsequences: false)
        return p.count >= 3 ? String(p[2]) : nil
    }
    /// What Import takes of an AirDrop: a RAW, an iPhone's HEIC, a clip. Never a hidden file or one still arriving.
    static func isMedia(_ name: String) -> Bool {
        guard !name.hasPrefix("."), !name.hasPrefix("~"), name.utf8.count <= 255, !name.contains("/") else { return false }
        return SkimPickScan.isClip(name) || isPhoto(name)
    }
    static func isPhoto(_ name: String) -> Bool { PhoneAirdrop.isName(name) || (SetsIngest.isHeicName(name) && !name.hasPrefix(".")) }
}
