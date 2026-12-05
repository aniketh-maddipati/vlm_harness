import Foundation

/// The Skim shoot the app keeps on disk for the next launch (I056): the page's kept marks and view (`luminaSkimKeep.take()`),
/// bookmarks to its clips and to clips added later, and when it was written. The hot build writes it on SIGTERM
/// (`skim-kept.json`, read once by the relaunch, at most 10 minutes old); the 15 s save writes the same form
/// (`skim-last.json`, the Open card's Resume). Every refusal has a reason the log can say. Foundation only.
enum SkimKeptFile {
    struct Shoot: Equatable {
        var kept: String
        var bookmarks: [String]
        var added: [String] = []
        var noFolder = false
        var at: Double
    }

    enum Refusal: Error, Equatable, CustomStringConvertible {
        /// not JSON, or no kept shoot in it (the byte count)
        case unreadable(Int)
        /// written longer ago than `maxAge` (seconds)
        case tooOld(Int)

        var description: String {
            switch self {
            case .unreadable(let n): return "the kept shoot can't be read (\(n) bytes)"
            case .tooOld(let s): return "the kept shoot is too old (\(s) s)"
            }
        }
    }

    /// A relaunch picks up a shoot written at most this long ago.
    static let maxAge: Double = 600

    static func encode(_ s: Shoot) throws -> Data {
        try JSONSerialization.data(withJSONObject: ["kept": s.kept, "at": s.at, "bookmarks": s.bookmarks, "added": s.added, "noFolder": s.noFolder] as [String: Any])
    }

    /// `maxAge` nil: any age (the Open card's last shoot).
    static func decode(_ data: Data, now: Double, maxAge: Double? = SkimKeptFile.maxAge) -> Result<Shoot, Refusal> {
        guard let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let kept = o["kept"] as? String else { return .failure(.unreadable(data.count)) }
        let at = (o["at"] as? Double) ?? 0
        if let maxAge, !(now - at < maxAge) { return .failure(.tooOld(Int(now - at))) }
        return .success(Shoot(kept: kept, bookmarks: (o["bookmarks"] as? [String]) ?? [], added: (o["added"] as? [String]) ?? [],
                              noFolder: (o["noFolder"] as? Bool) ?? false, at: at))
    }

    /// Writes through a temporary file, and if the disk refuses that, in place. `errors` says what was refused on the way
    /// (empty when the first try worked); `ok` whether the file holds `data` now.
    static func write(_ data: Data, to file: URL) -> (ok: Bool, errors: [String]) {
        var errors: [String] = []
        do { try data.write(to: file, options: .atomic); return (true, errors) } catch { errors.append(error.localizedDescription) }
        do { try data.write(to: file); return (true, errors) } catch { errors.append(error.localizedDescription) }
        return (false, errors)
    }
}
