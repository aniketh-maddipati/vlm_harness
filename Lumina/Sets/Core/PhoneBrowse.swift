import Foundation

/// What is on an iPhone, for choosing from (Debug builds; `PhoneBrowseHost`): which of its files are photos and clips, a
/// Live Photo's movie and an edited version kept behind their photo, the phones the owner let in, and when a download is
/// whole. The phone is only read. Foundation only.
nonisolated enum PhoneBrowse {
    /// A file as the phone names it.
    struct File: Sendable, Equatable {
        var key: String                // stable while the phone is connected
        var name: String
        var folder = ""                // "100APPLE"
        var bytes: Int64 = 0
        var at: Date?
        var w = 0, h = 0
        var sec = 0.0
        static func key(folder: String, name: String, bytes: Int64, at: Date?) -> String { "\(folder)/\(name)|\(bytes)|\(Int((at ?? .distantPast).timeIntervalSince1970))" }
    }
    struct Item: Sendable, Equatable {
        var file: File
        var live = false               // a Live Photo: its movie stays on the phone
        var edited = false             // edited on the phone: the original is the one shown and copied
        var clip: Bool { OverlapRule.isClip(file.name) }
    }

    /// What Sort and Video open. Screenshots (PNG), AAE notes and the rest are left where they are and counted.
    static let types: Set<String> = ["heic", "heif", "hif", "jpg", "jpeg", "dng", "mov", "mp4", "m4v"]
    static func isName(_ n: String) -> Bool {
        !n.isEmpty && !n.hasPrefix(".") && !n.contains("/") && !n.contains("\0") && n.utf8.count <= 255 && types.contains(OverlapRule.ext(n))
    }

    /// The phone's files as what a person would count, newest first. A .mov beside a photo of the same name in the same folder
    /// is the photo's Live movie (the rule Import has, `ImportShelf.clips`), an IMG_E… beside its IMG_… the edited version.
    static func items(_ files: [File]) -> (items: [Item], other: Int) {
        let mine = files.filter { isName($0.name) }
        func stem(_ f: File) -> String { f.folder + "/" + (f.name as NSString).deletingPathExtension.lowercased() }
        let photos = Set(mine.filter { !OverlapRule.isClip($0.name) }.map(stem)), all = Set(mine.map(stem))
        let movies = Set(mine.filter { OverlapRule.ext($0.name) == "mov" }.map(stem))
        func original(_ s: String) -> String { s.replacingOccurrences(of: "/img_e", with: "/img_") }
        let edits = Set(all.filter { $0.contains("/img_e") && all.contains(original($0)) }.map(original))
        let out = mine.filter { f in
            let s = stem(f)
            if s.contains("/img_e"), all.contains(original(s)) { return false }
            return !(OverlapRule.ext(f.name) == "mov" && photos.contains(s))
        }.map { f in Item(file: f, live: !OverlapRule.isClip(f.name) && movies.contains(stem(f)), edited: edits.contains(stem(f))) }
        return (out.sorted { ($0.file.at ?? .distantPast, $0.file.key) > ($1.file.at ?? .distantPast, $1.file.key) }, files.count - mine.count)
    }

    /// The phone hands over the camera's clock read in this Mac's time zone, not the true instant, and never says which zone
    /// the shot was in (measured 2026-12-30: 159 of 159 photos). So it goes to the rule as a clock without a zone.
    static func shot(_ i: Item, mac: TimeZone = .current) -> OverlapRule.Shot {
        .init(id: i.file.key, place: .phone, name: i.file.name, bytes: i.file.bytes, at: i.file.at.map { $0.timeIntervalSince1970 + Double(mac.secondsFromGMT(for: $0)) }, zoned: false, pixels: i.file.w * i.file.h)
    }

    /// A download is whole when it has the size the phone gave and starts like its kind. The bytes are compared after that,
    /// against a second read of the phone, and by SHA-256 from here to the folder (`SetsFileOps.copyVerified`).
    static func whole(_ url: URL, bytes: Int64) -> Bool {
        guard let h = try? FileHandle(forReadingFrom: url) else { return false }
        defer { try? h.close() }
        guard let size = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? NSNumber, size.int64Value > 0, bytes <= 0 || size.int64Value == bytes,
              let head = try? h.read(upToCount: 12), head.count == 12 else { return false }
        let b = [UInt8](head), box = String(decoding: b[4 ..< 8], as: UTF8.self)
        switch OverlapRule.ext(url.lastPathComponent) {
        case "jpg", "jpeg": return b[0] == 0xFF && b[1] == 0xD8
        case "dng": return (b[0] == 0x49 && b[1] == 0x49 && b[2] == 0x2A) || (b[0] == 0x4D && b[1] == 0x4D && b[3] == 0x2A)
        case "heic", "heif", "hif": return box == "ftyp"
        case "mov", "mp4", "m4v": return ["ftyp", "moov", "mdat", "wide", "free", "skip"].contains(box)
        default: return false
        }
    }

    /// The one gate: the phones let in, by an id made from the phone's serial number (`pick/phone.json`). A phone let in once
    /// is opened by itself the next time; another phone waits to be let in.
    struct Gate {
        let file: URL
        struct Phone: Codable, Equatable { var id: String; var name: String }
        var phones: [Phone] { (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode([Phone].self, from: $0) } ?? [] }
        func has(_ id: String) -> Bool { phones.contains { $0.id == id } }
        func letIn(_ id: String, name: String) { save(phones.filter { $0.id != id } + [Phone(id: id, name: String(name.prefix(100)))]) }
        func forget(_ id: String) { save(phones.filter { $0.id != id }) }
        private func save(_ p: [Phone]) {
            try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? JSONEncoder().encode(p).write(to: file, options: .atomic)
        }
    }
}
