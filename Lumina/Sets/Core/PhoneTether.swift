import Foundation

/// New shots off the iPhone on the cable (Debug builds): once a phone is let in on Import, each photo taken while it is
/// plugged in is copied by itself. `PhoneBrowseHost` talks to the phone; this is the decision half: which files to take, where
/// the copy goes, and the count the page shows. The phone is only ever read. Foundation only.
nonisolated struct PhoneTether: Sendable {
    /// The sub-folder of the shoot's folder the copies land in.
    static let folderName = "iPhone"

    /// A photo that comes by itself. A clip is left on the phone until it is asked for: it can be gigabytes.
    static func isName(_ name: String) -> Bool {
        guard !name.isEmpty, !name.hasPrefix("."), !name.contains("/"), name != "..", name.utf8.count <= 255 else { return false }
        return ["heic", "heif", "hif", "jpg", "jpeg", "dng"].contains((name as NSString).pathExtension.lowercased())
    }

    /// The device kinds Lumina listens to (ImageCaptureCore's `productKind`). A camera or a card reader is
    /// never one: cards stay the card watcher's, read only.
    static func isPhone(productKind: String?) -> Bool { productKind == "iPhone" || productKind == "iPad" }

    /// Where copies go for the open shoot, or why they can't go anywhere now (the phone keeps them; they come
    /// over when a shoot folder is open).
    enum Destination: Equatable { case folder(URL), wait(String) }

    /// With no shoot open (Import), the shots of a day go into a dated folder of their own inside `into`, the folder chosen for
    /// them: `iPhone 2026-12-14/iPhone/`, which opens as a shoot like any other.
    static func destination(shoot: URL?, onCard: Bool, into: URL? = nil, intoOnCard: Bool = false, shot: Date? = nil, zone: TimeZone = .current) -> Destination {
        guard let shoot else {
            guard let into, !intoOnCard else { return .wait("Choose a folder for iPhone shots. Until then they wait on the phone.") }
            return .folder(into.appendingPathComponent(dayFolder(shot ?? Date(), zone: zone), isDirectory: true).appendingPathComponent(folderName, isDirectory: true))
        }
        if onCard { return .wait("This shoot is on the card. Lumina never writes there, so iPhone shots wait on the phone.") }
        return .folder(shoot.appendingPathComponent(folderName, isDirectory: true))
    }

    /// The folder of one day's shots, by the phone's clock where the Mac is: "iPhone 2026-12-14".
    static func dayFolder(_ day: Date, zone: TimeZone = .current) -> String {
        var c = Calendar(identifier: .gregorian); c.timeZone = zone
        let d = c.dateComponents([.year, .month, .day], from: day)
        return String(format: "iPhone %04d-%02d-%02d", d.year ?? 0, d.month ?? 0, d.day ?? 0)
    }

    /// One file the phone offered.
    struct Item: Sendable, Equatable {
        var key: String          // `PhoneBrowse.File.key`
        var name: String
        var size: Int64
        var shot: Date?          // the shutter (EXIF creation time), for shutter → tile
    }

    /// One copy that landed in the shoot.
    struct Arrival: Sendable, Equatable { var name: String; var size: Int64; var seconds: Double? }

    /// Photos taken since the phone was plugged in (what was on it then is never taken), in the order they came; each once.
    private(set) var queued: [Item] = []
    private(set) var taken: Set<String> = []
    private(set) var arrived: [Arrival] = []
    /// Downloads that failed or did not verify, by name (the page shows the count).
    private(set) var failed: [String] = []

    init() {}

    /// The phone added files after its catalog: those the tether takes join the queue.
    mutating func added(_ items: [Item]) {
        for it in items where Self.isName(it.name) && !taken.contains(it.key) && !queued.contains(where: { $0.key == it.key }) {
            queued.append(it)
        }
    }

    /// The next file to copy, and it is taken (a phone that offers it again is not asked twice).
    mutating func next() -> Item? {
        guard !queued.isEmpty else { return nil }
        let it = queued.removeFirst()
        taken.insert(it.key)
        return it
    }

    mutating func landed(_ it: Item, at: Date) {
        arrived.append(Arrival(name: it.name, size: it.size, seconds: it.shot.map { max(0, at.timeIntervalSince($0)) }))
    }

    mutating func failed(_ it: Item) { failed.append(it.name) }

    /// Put back at the front: the destination went away before the copy (no shoot open, a card): it waits.
    mutating func putBack(_ it: Item) {
        taken.remove(it.key)
        queued.insert(it, at: 0)
    }

    /// Unplugged: what had not come yet is an ordinary new photo the next time, there to be chosen.
    mutating func unplugged() { queued = [] }

    /// The page's quiet line: "iPhone · 12 arrived", with what waits and what failed. Empty until there is something to say.
    var line: String {
        guard !(arrived.isEmpty && queued.isEmpty && failed.isEmpty) else { return "" }
        var parts = ["iPhone · \(arrived.count) arrived"]
        if !queued.isEmpty { parts.append("\(queued.count) waiting") }
        if !failed.isEmpty { parts.append("\(failed.count) failed") }
        return parts.joined(separator: " · ")
    }

    /// Shutter → copy in the shoot, the last one and the median, in seconds (nil before the first).
    var lastSeconds: Double? { arrived.last?.seconds }
    var medianSeconds: Double? {
        let s = arrived.compactMap(\.seconds).sorted()
        return s.isEmpty ? nil : s[s.count / 2]
    }
}
