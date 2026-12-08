import Foundation

/// **Video ingest, tier 0**: a folder (a card, a drive, a phone's AirDrop) listed and every clip described from its
/// container (`VideoBoxes`): a couple of small reads per clip, no decode, so a 50-clip card lists in well under a
/// second and the canvas can lay out every clip, photo and sound before a frame is drawn. Tier 1 (a first frame per
/// visible clip) and tier 2 (the copy pass: hash, all-intra proxy, sound) read from the sample table this keeps.
///
/// Mixed bodies on one canvas: each clip says what made it (Sony's NonRealTimeMeta, an iPhone's `mdta` keys) and what
/// its pictures are encoded as (`space`: the transfer the look's input transform starts from). Read only; Foundation
/// only (tested on Linux too).
nonisolated enum VideoIngest {
    static let clipTypes: Set<String> = ["mp4", "mov", "m4v", "mxf", "3gp"]
    static let photoTypes: Set<String> = ["jpg", "jpeg", "heic", "heif", "png", "tif", "tiff", "dng", "arw", "raf", "cr3", "nef", "orf", "rw2"]
    static let soundTypes: Set<String> = ["wav", "m4a", "mp3", "aif", "aiff", "caf", "flac"]
    static let maxDepth = 6
    static let maxFiles = 20_000

    /// One file as the canvas first knows it. Clips carry the container's facts; photos and sounds their size only
    /// (their pictures and lengths come at tier 1).
    struct Entry: Codable, Equatable, Sendable {
        var rel: String
        var kind: String                 // clip, photo, sound
        var size: Int64
        var modified: Double             // seconds since 1970
        var dur: Double?
        var fps: String?                 // "24000/1001"
        var w: Int?, h: Int?, rot: Int?
        var codec: String?
        var depth: Int?
        var chroma: String?
        var transfer: Int?, primaries: Int?, matrix: Int?
        /// What the pictures are encoded as: slog3, slog2, hlg, pq, applelog, rec709 (the look's input transform).
        var space: String?
        var make: String?, model: String?
        var created: String?
        var frames: Int?, keyframes: Int?
        var audioRate: Double?, audioChannels: Int?, audioCodec: String?
        var timecode: String?
        /// Bytes read to describe it (the container's boxes only).
        var readBytes: Int64?
        var error: String?
    }

    /// Every clip, photo and sound under `root`, in path order: hidden files, AppleDouble `._` stubs and Sony's
    /// thumbnails folder left out.
    static func list(_ root: URL) -> [(url: URL, rel: String, size: Int64, modified: Double)] {
        let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
        guard let en = FileManager.default.enumerator(at: root, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles, .skipsPackageDescendants]) else { return [] }
        let base = root.standardizedFileURL.path
        var out: [(URL, String, Int64, Double)] = []
        for case let u as URL in en {
            if en.level > maxDepth { en.skipDescendants(); continue }
            let name = u.lastPathComponent
            if name.hasPrefix("._") || name == "THMBNL" || name == "SUB" { if name == "THMBNL" || name == "SUB" { en.skipDescendants() }; continue }
            let ext = u.pathExtension.lowercased()
            guard clipTypes.contains(ext) || photoTypes.contains(ext) || soundTypes.contains(ext) else { continue }
            guard let v = try? u.resourceValues(forKeys: Set(keys)), v.isRegularFile == true else { continue }
            var rel = u.standardizedFileURL.path
            if rel.hasPrefix(base) { rel = String(rel.dropFirst(base.count)); if rel.hasPrefix("/") { rel.removeFirst() } }
            out.append((u, rel, Int64(v.fileSize ?? 0), v.contentModificationDate?.timeIntervalSince1970 ?? 0))
            if out.count >= maxFiles { break }
        }
        return out.sorted { $0.1 < $1.1 }
    }

    static func kind(_ url: URL) -> String {
        let e = url.pathExtension.lowercased()
        return clipTypes.contains(e) ? "clip" : photoTypes.contains(e) ? "photo" : "sound"
    }

    /// Tier 0: the folder listed and every clip's container read, `parallel` at a time.
    static func t0(_ root: URL, parallel: Int = 8) -> [Entry] {
        let files = list(root)
        var out = [Entry?](repeating: nil, count: files.count)
        let lock = NSLock()
        let q = OperationQueue(); q.maxConcurrentOperationCount = max(1, parallel)
        for (i, f) in files.enumerated() {
            q.addOperation {
                let e = describe(f.url, rel: f.rel, size: f.size, modified: f.modified)
                lock.lock(); out[i] = e; lock.unlock()
            }
        }
        q.waitUntilAllOperationsAreFinished()
        return out.compactMap { $0 }
    }

    /// One file's entry. A clip whose container does not read gets `error` and its size, never a throw.
    static func describe(_ url: URL, rel: String, size: Int64, modified: Double) -> Entry {
        var e = Entry(rel: rel, kind: kind(url), size: size, modified: modified)
        guard e.kind == "clip" else { return e }
        do {
            var read: Int64 = 0
            let h = try FileHandle(forReadingFrom: url)
            defer { try? h.close() }
            let info = try VideoBoxes.read(size: size) { off, n in
                try h.seek(toOffset: UInt64(off)); let d = try h.read(upToCount: n) ?? Data(); read += Int64(d.count); return d
            }
            e.readBytes = read
            fill(&e, info, sidecar: sidecar(for: url))
        } catch {
            e.error = "\(error)"
        }
        return e
    }

    /// Sony's `C0001M01.XML` beside `C0001.MP4`, when there.
    static func sidecar(for url: URL) -> String? {
        let stem = url.deletingPathExtension().lastPathComponent
        let dir = url.deletingLastPathComponent()
        for name in [stem + "M01.XML", stem + "M01.xml"] {
            let u = dir.appendingPathComponent(name)
            if let d = try? Data(contentsOf: u), d.count < 256 << 10, let s = String(data: d, encoding: .utf8) { return s }
        }
        return nil
    }

    static func fill(_ e: inout Entry, _ info: VideoBoxes.Info, sidecar: String?) {
        e.dur = info.duration
        if let v = info.video {
            if let r = v.rate { e.fps = "\(r.num)/\(r.den)" }
            e.w = v.width; e.h = v.height; e.rot = v.rotation
            e.codec = v.format; e.depth = v.bitDepth; e.chroma = v.chroma
            e.transfer = v.colour?.transfer; e.primaries = v.colour?.primaries; e.matrix = v.colour?.matrix
            e.frames = v.sampleCount; e.keyframes = v.keyframes
        }
        if let a = info.audio { e.audioRate = a.sampleRate; e.audioChannels = a.channels; e.audioCodec = a.format }
        let sony = (sidecar ?? info.nrtXML).map(VideoBoxes.sony)
        if let s = sony, s.model != nil {
            e.make = "Sony"; e.model = s.model; e.timecode = s.timecode; e.created = s.created
        } else {
            e.make = info.keys["com.apple.quicktime.make"]; e.model = info.keys["com.apple.quicktime.model"]
            e.created = info.keys["com.apple.quicktime.creationdate"]
        }
        if e.created == nil, let c = info.created { e.created = ISO8601DateFormatter().string(from: c) }
        e.space = space(gamma: sony?.gamma, colour: info.video?.colour, make: e.make, keys: info.keys)
    }

    /// The encoding the look starts from. Sony's gamma names win (a Sony S-Log3 clip is tagged rec709 in its `colr`);
    /// then the container's transfer; an iPhone's Apple Log names itself in its keys.
    /// An iPhone says nothing of Apple Log in its keys; it tags SDR as transfer 1, HDR as 18 (HLG), and Apple Log as
    /// BT.2020 primaries with transfer 2, "unspecified" (measured on an iPhone 15 Pro ProRes clip, 2026-12-04).
    static func space(gamma: String?, colour: VideoBoxes.Colour?, make: String?, keys: [String: String]) -> String {
        let transfer = colour?.transfer
        let g = (gamma ?? "").lowercased()
        if g.contains("s-log3") { return "slog3" }
        if g.contains("s-log2") { return "slog2" }
        if g.contains("hlg") || g.contains("std-b67") { return "hlg" }
        if keys.contains(where: { $0.key.lowercased().contains("log") && $0.value.lowercased().contains("apple") })
            || keys.values.contains(where: { $0.lowercased() == "apple log" }) { return "applelog" }
        if make == "Apple", colour?.primaries == 9, transfer == 2 { return "applelog" }
        switch transfer {
        case 18: return "hlg"
        case 16: return "pq"
        default: return "rec709"
        }
    }
}
