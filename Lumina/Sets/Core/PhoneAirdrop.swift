import Foundation

/// AirDrop into Photos (BRIDGE.md "Phone upload"): RAWs that land in the watched folder (Downloads, where AirDrop
/// saves) while the Phone photos page is listening show up on that page by themselves, and one click opens them in
/// Pick, where they are, with no panel. `SetsDownloadsWatcher` finds them; this is the rest of the decision half:
/// which names the page may open (only ones the watcher reported, never a path), and the listing Pick reads, which
/// is those files and their sidecars at the top of the folder and nothing else in it (Downloads is never walked:
/// it can hold anything). Nothing here moves, renames or writes a file. Foundation only.
nonisolated struct PhoneAirdrop: Sendable {
    /// RAWs that arrived and have not been opened yet: name → size.
    private(set) var waiting: [String: Int64] = [:]
    /// RAWs that arrived and were opened in Pick since the watch began.
    private(set) var opened: Set<String> = []

    init() {}

    /// The arrivals that waited when the app was last open (`pick/airdrop-waiting.json`): those still in the folder
    /// at the size they arrived with wait again. The watcher itself starts from what is in the folder, so without
    /// this an arrival not opened before a quit would never be offered again.
    init(restoring saved: [String: Int64], size: (String) -> Int64?) {
        for (name, was) in saved where Self.isName(name) && size(name) == was { waiting[name] = was }
    }

    /// A file name the watcher can report: a DNG or ARW, no folder in it, not hidden.
    static func isName(_ name: String) -> Bool {
        guard !name.isEmpty, !name.hasPrefix("."), !name.contains("/"), name != "..", name.utf8.count <= 255 else { return false }
        let ext = (name as NSString).pathExtension.lowercased()
        return ext == "dng" || ext == "arw"
    }

    mutating func arrived(_ raws: [SetsDownloadsWatcher.Arrival]) {
        for raw in raws where Self.isName(raw.name) {
            opened.remove(raw.name)                  // replaced by another file of the same name: it waits again
            waiting[raw.name] = raw.size
        }
    }

    /// What the page is told is waiting, by name; files gone since they arrived are forgotten.
    mutating func waitingList(exists: (String) -> Bool) -> [[String: Any]] {
        waiting = waiting.filter { exists($0.key) }
        return waiting.keys.sorted().map { ["name": $0, "size": waiting[$0] ?? 0] }
    }

    /// The page asks to open `names`: those that arrived (waiting, or opened before) and are still there.
    mutating func take(_ names: [String], exists: (String) -> Bool) -> Set<String> {
        var out: Set<String> = []
        for name in names where (waiting[name] != nil || opened.contains(name)) && exists(name) {
            waiting[name] = nil
            opened.insert(name)
            out.insert(name)
        }
        return out
    }

    /// What Pick reads: the files named (those still there, by name), their sidecars and same-named files beside
    /// them, as `SetsIngest.list` would name them ("<folder>/<name>"). Flat: no sub-folder is opened and no other
    /// file in the folder is named.
    static func listing(folder: URL, only: Set<String>, sidecarBytes: Int = SetsFileOps.sidecarMaxBytes) -> SetsIngest.Listing {
        var out = SetsIngest.Listing(name: folder.lastPathComponent)
        out.onCard = SetsFileOps.isCard(folder)
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return out }
        let stems = IngestHandoff.stems(only)
        for name in names.sorted() where !name.hasPrefix(".") && !name.hasSuffix(SetsFileOps.backupSuffix) {
            let url = folder.appendingPathComponent(name), rel = out.name + "/" + name
            guard let v = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]), v.isRegularFile == true else { continue }
            if only.contains(name) {
                if isName(name) || SetsIngest.isHeicName(name) { out.files.append((rel, v.fileSize ?? 0)) }
                continue
            }
            guard IngestHandoff.isTwin(name, of: stems) else { continue }
            let ext = (name as NSString).pathExtension.lowercased()
            if ext == "dng" || ext == "arw" { continue }             // another RAW with the same stem was not asked for
            if ext != "xmp" { out.others.append(rel); continue }
            if (v.fileSize ?? 0) > sidecarBytes { out.skippedXmp.append(rel); continue }
            guard let data = try? Data(contentsOf: url) else { continue }
            if let text = String(data: data, encoding: .utf8) { out.xmp.append((rel, text)) } else { out.unreadableXmp.append(rel) }
        }
        return out
    }
}
