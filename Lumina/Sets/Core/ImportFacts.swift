import AVFoundation
import Foundation
import ImageIO

/// What Import says about a folder beyond its counts: the days it was shot on and the cameras that shot it, from the files'
/// own metadata (EXIF, a clip's creation date), and what kind of storage it is on. Heads only, a bounded number of them.
nonisolated enum ImportFacts {
    /// One file's day ("2026-08-07", on the camera's own clock) and the camera or phone that made it.
    struct Fact: Equatable, Sendable {
        var day: String?
        var model = ""
        /// The same with its time, "2026-08-07T12:48".
        var at: String?
    }

    /// A folder's: every day found, in order, and its cameras, the most used first. `of` is the listing it was read from.
    struct Folder: Codable, Equatable, Sendable {
        var days: [String] = []
        var cams: [String] = []
        var of = ""
        /// Photos and clips apart (the two parts of Import): nil in a list kept before 2026-12-14, which is read again.
        var photos: Span?
        var clips: Span?
    }

    /// One side's days, and its first and last moment among the files read ("2026-08-07T12:48").
    struct Span: Codable, Equatable, Sendable {
        var days: [String] = []
        var from = ""
        var to = ""

        init?(_ days: Set<String>, _ times: [String]) {
            guard let a = days.min(), let b = days.max() else { return nil }
            self.days = days.sorted()
            // the moment only where it agrees with the days: a file whose clock was never set says neither
            from = times.min().flatMap { $0.hasPrefix(a) ? $0 : nil } ?? a
            to = times.max().flatMap { $0.hasPrefix(b) ? $0 : nil } ?? b
        }
    }

    static let photoReads = 160, clipReads = 16

    static func read(_ url: URL) async -> Fact? { SkimPickScan.isClip(url.lastPathComponent) ? await clip(url) : still(url) }

    static func still(_ url: URL) -> Fact? {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
              let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] else { return nil }
        let exif = p[kCGImagePropertyExifDictionary] as? [CFString: Any], tiff = p[kCGImagePropertyTIFFDictionary] as? [CFString: Any]
        let at = (exif?[kCGImagePropertyExifDateTimeOriginal] ?? exif?[kCGImagePropertyExifDateTimeDigitized]) as? String
        return Fact(day: day(at), model: clean(tiff?[kCGImagePropertyTIFFModel] as? String), at: minute(at))
    }

    static func clip(_ url: URL) async -> Fact? {
        let asset = AVURLAsset(url: url)
        guard let all = try? await asset.load(.metadata) else { return nil }
        var f = Fact()
        // An iPhone writes the local time with its offset; a camera's creation date is UTC, read on this Mac's clock.
        for item in all where item.identifier == .quickTimeMetadataCreationDate { let s = try? await item.load(.stringValue); f.day = day(s); f.at = minute(s) }
        for item in all where item.identifier == .quickTimeMetadataModel { f.model = clean(try? await item.load(.stringValue)) }
        if f.day == nil, let made = try? await asset.load(.creationDate), let at = try? await made.load(.dateValue) {
            let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day, .hour, .minute], from: at)
            let s = String(format: "%04d-%02d-%02dT%02d:%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0)
            f.day = day(s); f.at = minute(s)
        }
        return f
    }

    private static func clean(_ s: String?) -> String { String((s ?? "").trimmingCharacters(in: .whitespacesAndNewlines.union(.controlCharacters)).prefix(60)) }

    /// "2026:08:07 12:48:16" or "2026-08-07T…" as "2026-08-07"; nil for a clock that was never set.
    static func day(_ s: String?) -> String? {
        guard let s, s.count >= 10 else { return nil }
        let d = String(s.prefix(10)).replacingOccurrences(of: ":", with: "-")
        return number(d) == nil ? nil : d
    }

    /// "2026:08:07 12:48:16" as "2026-08-07T12:48"; nil without a day or a time.
    static func minute(_ s: String?) -> String? {
        guard let s, let d = day(s), s.count >= 16 else { return nil }
        let t = String(s.dropFirst(11).prefix(5)), p = t.split(separator: ":").compactMap { Int($0) }
        guard p.count == 2, t.count == 5, (0...23).contains(p[0]), (0...59).contains(p[1]) else { return nil }
        return d + "T" + t
    }

    /// Days since 1970 of "2026-08-07": what "the day before" and a gap are counted in.
    static func number(_ day: String) -> Int? {
        let p = day.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3, (1990...2100).contains(p[0]), (1...12).contains(p[1]), (1...31).contains(p[2]) else { return nil }
        let y = p[1] <= 2 ? p[0] - 1 : p[0], era = y / 400, yoe = y - era * 400
        let doy = (153 * (p[1] + (p[1] > 2 ? -3 : 9)) + 2) / 5 + p[2] - 1
        return era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
    }

    /// The days and cameras of `count` files in name order. A spread of them is read, then the gaps where the day changed by
    /// more than one are halved until every day between is known or `reads` is spent: a camera counts its files up, so two
    /// neighbours of one day hold only that day between them.
    static func survey(count: Int, reads: Int, read: (Int) async -> Fact?) async -> (days: Set<String>, cams: [String: Int], times: [String]) {
        guard count > 0 else { return ([], [:], []) }
        var known: [Int: Int] = [:], tried: Set<Int> = [], days: Set<String> = [], cams: [String: Int] = [:], times: [String] = []
        func take(_ i: Int) async {
            guard tried.insert(i).inserted, let f = await read(i) else { return }
            if !f.model.isEmpty { cams[f.model, default: 0] += 1 }
            if let d = f.day, let n = number(d) { known[i] = n; days.insert(d) }
            if let t = f.at { times.append(t) }
        }
        let first = min(count, min(reads, 24))
        for k in 0..<first { await take(first == 1 ? 0 : k * (count - 1) / (first - 1)) }
        while tried.count < min(reads, count), !Task.isCancelled {
            let at = known.keys.sorted()
            var best: (gap: Int, mid: Int)?
            for (a, b) in zip(at, at.dropFirst()) where b - a > 1 && abs(known[a]! - known[b]!) > 1 {
                guard let mid = (1..<(b - a)).lazy.map({ a + (b - a) / 2 + ($0 % 2 == 0 ? $0 / 2 : -($0 / 2)) }).first(where: { $0 > a && $0 < b && !tried.contains($0) }) else { continue }
                if b - a > (best?.gap ?? 0) { best = (b - a, mid) }
            }
            guard let best else { break }
            await take(best.mid)
        }
        return (days, cams, times)
    }

    /// card (an SD card), drive (an external disk), system (this Mac's own), network; and the volume's name.
    static func storage(_ url: URL) -> (kind: String, volume: String) {
        let v = try? url.resourceValues(forKeys: [.volumeIsInternalKey, .volumeIsRemovableKey, .volumeIsLocalKey, .volumeIsRootFileSystemKey, .volumeNameKey, .volumeURLKey])
        let name = v?.volumeName ?? ""
        if v?.volumeIsLocal == false { return ("network", name) }
        if v?.volumeIsRootFileSystem == true { return ("system", name) }
        if let root = v?.volume, root.path != "/", FileManager.default.fileExists(atPath: root.appendingPathComponent("DCIM").path) || FileManager.default.fileExists(atPath: root.appendingPathComponent("PRIVATE").path) { return ("card", name) }
        return (v?.volumeIsInternal == true && v?.volumeIsRemovable != true ? "system" : "drive", name)
    }
}
