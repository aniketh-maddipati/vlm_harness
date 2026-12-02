import Foundation

/// "Free N GB of working files" on the Save step: what it lists and what it removes, and nothing else.
///
/// Two kinds of file, both Lumina's own:
/// - the open shoot's folder in the container (`shoots/<id>/`) except its session and `Lumina.json` header;
/// - `.lumina-bak` files Lumina left beside sidecars in the opened folders and Handoff's Save to folder,
///   from before this open (modified before `openedAt`): the backup of a sidecar an earlier session replaced.
///
/// Never a photo, a sidecar, the session, anything on a card, anything through a symlink, anything written
/// since this open. The scan is bounded (`cap` entries per root). `free` scans again and judges every file
/// itself: the page's list is a picture, not an instruction. Backups go to the Trash (recoverable); container
/// files are removed. Foundation only.
nonisolated struct SetsCleanup {
    struct Scan: Sendable {
        let caches: [(url: URL, bytes: Int64)]
        let baks: [(url: URL, bytes: Int64)]
        var cacheBytes: Int64 { caches.reduce(0) { $0 + $1.bytes } }
        var bakBytes: Int64 { baks.reduce(0) { $0 + $1.bytes } }
        var bytes: Int64 { cacheBytes + bakBytes }
        var json: [String: Any] {
            ["bytes": bytes, "caches": cacheBytes, "baks": bakBytes, "n": baks.count,
             "names": baks.prefix(12).map { $0.url.lastPathComponent }]
        }
    }

    static let keep: Set<String> = ["session.json", "Lumina.json"]
    static let bakSuffix = ".lumina-bak"
    /// Entries visited per root before the walk stops: a shoot folder is a few thousand files, never more.
    static let cap = 20_000

    static func scan(shootDir: URL?, roots: [URL], openedAt: Date, isCard: (URL) -> Bool) -> Scan {
        var caches: [(URL, Int64)] = [], baks: [(URL, Int64)] = []
        if let dir = shootDir {
            for e in entries(in: dir) where cacheOK(e.url, in: dir) { caches.append((e.url, e.bytes)) }
        }
        var seen = Set<String>()
        for root in roots {
            let r = canonical(root)
            guard seen.insert(r.path).inserted, !isCard(r) else { continue }
            for e in entries(in: r) where bakOK(e.url, in: r, modified: e.modified, openedAt: openedAt) { baks.append((e.url, e.bytes)) }
        }
        return Scan(caches: caches, baks: baks)
    }

    /// Removes what `scan` lists now (not what a page sent): container files deleted, backups to the Trash.
    static func free(shootDir: URL?, roots: [URL], openedAt: Date, isCard: (URL) -> Bool) -> (freed: Int64, failed: Int) {
        let s = scan(shootDir: shootDir, roots: roots, openedAt: openedAt, isCard: isCard)
        var freed: Int64 = 0, failed = 0
        let fm = FileManager.default
        if let dir = shootDir {
            for c in s.caches {
                guard cacheOK(c.url, in: dir) else { failed += 1; continue }
                do { try fm.removeItem(at: c.url); freed += c.bytes } catch { failed += 1 }
            }
        }
        for b in s.baks {
            guard b.url.lastPathComponent.hasSuffix(bakSuffix), roots.contains(where: { contains(canonical(b.url), in: canonical($0)) }) else { failed += 1; continue }
            do { try fm.trashItem(at: b.url, resultingItemURL: nil); freed += b.bytes } catch { failed += 1 }
        }
        return (freed, failed)
    }

    // MARK: rules

    static func cacheOK(_ url: URL, in dir: URL) -> Bool {
        let name = url.lastPathComponent, ext = url.pathExtension.lowercased()
        return contains(canonical(url), in: canonical(dir)) && !keep.contains(name) && !name.hasSuffix(bakSuffix)
            && !SetsWorkingFiles.deniedExtensions.contains(ext)
    }

    static func bakOK(_ url: URL, in root: URL, modified: Date, openedAt: Date) -> Bool {
        url.lastPathComponent.hasSuffix(bakSuffix) && modified < openedAt && contains(canonical(url), in: canonical(root))
    }

    // MARK: the walk (lstat: never through a link; bounded)

    private struct Entry { let url: URL; let bytes: Int64; let modified: Date }

    private static func entries(in root: URL) -> [Entry] {
        var out: [Entry] = [], visited = 0
        func visit(_ dir: URL) {
            guard visited < cap else { return }
            let children = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.isSymbolicLinkKey, .isRegularFileKey, .isDirectoryKey, .fileSizeKey, .contentModificationDateKey], options: [.skipsHiddenFiles, .skipsPackageDescendants])) ?? []
            for url in children {
                visited += 1; if visited > cap { return }
                guard let v = try? url.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey, .isDirectoryKey, .fileSizeKey, .contentModificationDateKey]), v.isSymbolicLink != true else { continue }
                if v.isDirectory == true { visit(url); continue }
                guard v.isRegularFile == true else { continue }
                out.append(Entry(url: url, bytes: Int64(v.fileSize ?? 0), modified: v.contentModificationDate ?? .distantPast))
            }
        }
        visit(root)
        return out
    }

    private static func canonical(_ url: URL) -> URL { url.standardizedFileURL.resolvingSymlinksInPath() }
    private static func contains(_ url: URL, in root: URL) -> Bool {
        let p = root.path == "/" ? "/" : root.path + "/"
        return url.path.hasPrefix(p) && url.path != root.path
    }
}
