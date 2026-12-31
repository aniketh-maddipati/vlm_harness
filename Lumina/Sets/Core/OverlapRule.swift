import Foundation

/// The same shot can be on the phone, in the Photos library and in a folder. This says which files are one shot, so it is
/// shown once with a mark per place it lives (`PhoneBrowseHost`, `MacPhotosHost`). It only reads names, times, cameras,
/// sizes and, when those leave it open, a hash of the bytes; nothing is ever merged, moved or deleted.
///
/// Two files are one shot when
///  - their bytes have the same fingerprint, or
///  - their names agree (`stem`: "IMG_1234.HEIC", "IMG_1234 (1).jpeg" and "IMG_E1234.HEIC" are one name), they are both
///    photos or both clips, no camera contradicts, and they were taken in the same second. A clock whose time zone was lost
///    is out by whole quarter hours, so that still counts (`sameMoment`).
/// They stay two, asked about (`unclear`), when only half of that holds: same name and size with a time missing, or the same
/// size and second under a name that is not a camera's number. A fingerprint settles those. Two different numbers of one
/// camera ("DSC00001", "DSC00002") are never one shot and nothing is read to find out.
/// Foundation only.
nonisolated enum OverlapRule {
    enum Place: String, Sendable, CaseIterable { case phone, photos, folder }

    struct Shot: Sendable, Equatable {
        var id: String                 // unique in its place
        var place: Place
        var source = ""                // which folder, for `.folder`
        var name: String
        var bytes: Int64 = 0           // 0: not known
        /// Seconds since 1970. `zoned`: the file said its offset, or the system gave a true instant. If not, the camera's own
        /// clock read as if it were UTC.
        var at: Double?
        var zoned = true
        var camera = ""
        var pixels = 0                 // width × height, 0: not known
        var cloud = false              // Photos: the original is known not to be on this Mac
        var print: String?             // the bytes' SHA-256, once asked for
    }

    // MARK: Names

    /// A name without what copying adds: extension, " (1)", "-2", " 2", " copy", and iOS's E for an edited version. Lower case.
    static func stem(_ name: String) -> String {
        var s = Substring((name as NSString).deletingPathExtension.lowercased())
        for _ in 0 ..< 3 {
            let before = s
            if s.hasSuffix(" copy") { s = s.dropLast(5) }
            if s.hasSuffix(")"), let o = s.lastIndex(of: "("), Int(s[s.index(after: o)...].dropLast()) != nil {
                s = s[..<o]
                while s.last == " " { s = s.dropLast() }
            }
            // "-2" and " 2" (Lumina's, Finder's) only behind a camera's number: "beach-2" is a name of its own
            if let cut = s.lastIndex(where: { $0 == "-" || $0 == " " }), s.distance(from: cut, to: s.endIndex) <= 3,
               let n = Int(s[s.index(after: cut)...]), n > 1, number(s[..<cut]) != nil || s[..<cut].hasSuffix(" copy") { s = s[..<cut] }
            if s == before { break }
        }
        if s.hasPrefix("img_e"), number(s.dropFirst(5), prefixed: false) != nil { s = "img_" + s.dropFirst(5) }
        return String(s)
    }

    /// The number a camera gave: letters or "_" and then 3 to 8 digits ("img_1234", "dsc05840", "c0815"). nil for any other name.
    static func number(_ s: Substring, prefixed: Bool = true) -> Int? {
        let digits = s.reversed().prefix { $0.isASCII && $0.isNumber }.count
        let head = s.dropLast(digits)
        guard (3 ... 8).contains(digits), head.count <= 5, prefixed ? !head.isEmpty : head.isEmpty,
              head.allSatisfy({ $0 == "_" || ($0.isASCII && $0.isLetter) }) else { return nil }
        return Int(s.suffix(digits))
    }

    static let clipTypes: Set<String> = ["mov", "mp4", "m4v"], rawTypes: Set<String> = ["arw", "dng"], heicTypes: Set<String> = ["heic", "heif", "hif"]
    static func ext(_ name: String) -> String { (name as NSString).pathExtension.lowercased() }
    static func isClip(_ name: String) -> Bool { clipTypes.contains(ext(name)) }

    // MARK: Times

    /// Taken in the same second. Two true instants must agree; when either clock's zone is not known, a gap of whole quarter
    /// hours (every zone there is), up to 26 h, is the same moment read in two zones.
    static func sameMoment(_ a: Shot, _ b: Shot) -> Bool? {
        guard let x = a.at, let y = b.at else { return nil }
        let gap = abs(x - y)
        if gap <= 1 { return true }
        if a.zoned && b.zoned { return false }
        guard gap <= 26 * 3600 + 1 else { return false }
        let off = gap.truncatingRemainder(dividingBy: 900)
        return min(off, 900 - off) <= 1
    }

    private static func camerasDiffer(_ a: Shot, _ b: Shot) -> Bool { !a.camera.isEmpty && !b.camera.isEmpty && a.camera.lowercased() != b.camera.lowercased() }

    // MARK: Two files

    enum Verdict: Equatable, Sendable { case same, unclear, different }

    static func compare(_ a: Shot, _ b: Shot) -> Verdict {
        if isClip(a.name) != isClip(b.name) { return .different }
        if let x = a.print, let y = b.print, x == y { return .same }
        // Bytes that differ are still one shot when the name and the moment agree (the phone's HEIC, its JPEG in Photos).
        let asked = a.print != nil && b.print != nil
        if camerasDiffer(a, b) { return .different }
        let s = stem(a.name), t = stem(b.name), sameSize = a.bytes > 0 && a.bytes == b.bytes
        if s == t {
            switch sameMoment(a, b) {
            case true?: return .same
            case false?: return .different
            case nil: return sameSize && !asked ? .unclear : .different
            }
        }
        if number(s[...]) != nil, number(t[...]) != nil { return .different }
        return sameSize && !asked && sameMoment(a, b) != false ? .unclear : .different
    }

    // MARK: Many files

    struct Group: Sendable, Equatable {
        var shots: [Int]               // into the list given, best original first
        var maybe: [Int] = []          // files that may be this shot: their bytes could not be compared
    }
    struct Result: Sendable {
        var groups: [Group] = []
        var of: [Int] = []             // the list's index → its group
        var ask: [(Int, Int)] = []     // pairs only the bytes can settle
    }

    /// Every file in exactly one group. Only files that share a name or a size are ever compared, so it is linear in practice.
    static func match(_ shots: [Shot]) -> Result {
        var parent = Array(shots.indices)
        func root(_ i: Int) -> Int { var i = i; while parent[i] != i { parent[i] = parent[parent[i]]; i = parent[i] }; return i }
        var ask: [(Int, Int)] = []
        var names: [String: [Int]] = [:], sizes: [Int64: [Int]] = [:]
        for (i, s) in shots.enumerated() {
            names[stem(s.name), default: []].append(i)
            if s.bytes > 0 { sizes[s.bytes, default: []].append(i) }
        }
        func pairs(_ list: [Int], bySize: Bool) {
            guard list.count > 1 else { return }
            for (n, i) in list.enumerated() {
                for j in list[(n + 1)...].prefix(200) {
                    if bySize && stem(shots[i].name) == stem(shots[j].name) { continue }      // seen with the names
                    switch compare(shots[i], shots[j]) {
                    case .same: parent[max(root(i), root(j))] = min(root(i), root(j))
                    case .unclear: ask.append((i, j))
                    case .different: break
                    }
                }
            }
        }
        for l in names.values { pairs(l, bySize: false) }
        for l in sizes.values { pairs(l, bySize: true) }

        var out = Result(), at: [Int: Int] = [:]
        out.of = Array(repeating: 0, count: shots.count)
        for i in shots.indices {
            let r = root(i)
            if at[r] == nil { at[r] = out.groups.count; out.groups.append(Group(shots: [])) }
            out.of[i] = at[r]!
            out.groups[at[r]!].shots.append(i)
        }
        out.ask = ask.filter { out.of[$0.0] != out.of[$0.1] }.sorted { ($0.0, $0.1) < ($1.0, $1.1) }
        for (i, j) in out.ask {
            if !out.groups[out.of[i]].maybe.contains(j) { out.groups[out.of[i]].maybe.append(j) }
            if !out.groups[out.of[j]].maybe.contains(i) { out.groups[out.of[j]].maybe.append(i) }
        }
        for g in out.groups.indices { out.groups[g].shots.sort { better(shots[$0], shots[$1]) } }
        return out
    }

    // MARK: Which one to open

    /// The best original first: RAW, then HEIC and clips, then the rest; then more pixels, more bytes; one that is on this
    /// Mac before one that is not; a folder before Photos before the phone. An iOS edit (IMG_E…) comes after its original.
    static func better(_ a: Shot, _ b: Shot) -> Bool {
        func rank(_ s: Shot) -> [Int64] {
            let e = ext(s.name), kind: Int64 = rawTypes.contains(e) ? 3 : heicTypes.contains(e) || clipTypes.contains(e) ? 2 : 1
            let place: Int64 = s.place == .folder ? 2 : s.place == .photos ? 1 : 0
            return [kind, s.name.lowercased().hasPrefix("img_e") ? 0 : 1, Int64(s.pixels), s.bytes, s.cloud ? 0 : 1, place]
        }
        for (x, y) in zip(rank(a), rank(b)) where x != y { return x > y }
        return (a.name, a.id) < (b.name, b.id)
    }

    /// How a phone's shot stands on this Mac, for the phone's own list.
    enum OnMac: String, Sendable {
        case new                       // not on this Mac
        case better                    // only a lesser copy is here (a JPEG of the phone's HEIC, a smaller clip)
        case maybe                     // something here may be it; the bytes could not be compared
        case cloud                     // Photos knows it, but only a small version is on this Mac: the original is in iCloud
        case here
    }
    static func onMac(_ i: Int, _ r: Result, _ shots: [Shot]) -> OnMac {
        let g = r.groups[r.of[i]], mac = g.shots.filter { shots[$0].place != .phone }
        guard !mac.isEmpty else { return g.maybe.contains { shots[$0].place != .phone } ? .maybe : .new }
        let held = mac.map { shots[$0] }.filter { !$0.cloud }
        guard let best = held.min(by: better) else { return .cloud }
        let me = shots[i]
        return lesser(best, than: me) ? .better : .here
    }
    /// `a` holds less than `b`: a plainer kind of file, or fewer pixels in the same kind; a clip, clearly fewer bytes.
    static func lesser(_ a: Shot, than b: Shot) -> Bool {
        func kind(_ s: Shot) -> Int { let e = ext(s.name); return rawTypes.contains(e) ? 3 : heicTypes.contains(e) || clipTypes.contains(e) ? 2 : 1 }
        if kind(a) != kind(b) { return kind(a) < kind(b) }
        if a.pixels > 0, b.pixels > 0, a.pixels != b.pixels { return a.pixels < b.pixels }
        return isClip(a.name) && a.bytes > 0 && Double(a.bytes) < 0.9 * Double(b.bytes)
    }
}
