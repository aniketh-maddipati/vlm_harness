import Foundation

/// **T0 of video ingest: what a clip is, from its container alone.** An MP4 / QuickTime file is a list of boxes; the
/// `moov` box (about 3 KB on a Sony clip, at the END of the file after the media) says everything the canvas needs
/// before a frame is decoded: length, rate, size, codec, bit depth and chroma, colour (`colr`: primaries, transfer,
/// matrix — HLG is transfer 18), the sound, the camera (Sony's NonRealTimeMeta XML, embedded in a trailing `meta`
/// box and in the `M01.XML` sidecar; an iPhone's `mdta` keys), and the sample table (each frame's byte offset and
/// size, which are keyframes) that T1 and T2 read from. Reading it costs a 64 KB read at the head and one where the
/// `moov` is; the media bytes are never touched.
///
/// Foundation only (tested on Linux too); `read` is any `(offset, length) -> Data`, a file or a test's bytes.
nonisolated enum VideoBoxes {
    /// The most a `moov` (or a trailing `meta`) may be: a 4 h clip's sample table is a few MB.
    static let maxMoov = 64 << 20
    /// The read size when walking: one read covers a Sony clip's `moov` and `meta` together.
    static let chunk = 64 << 10
    /// The most samples a track may list (a day at 120 fps).
    static let maxSamples = 10_368_000

    struct Colour: Equatable, Sendable, Codable {
        var primaries: Int
        var transfer: Int
        var matrix: Int
        var full: Bool?
        /// ITU-T H.273 names of the transfer: what the look's input transform keys on.
        var transferName: String {
            switch transfer {
            case 1, 6, 14, 15: return "rec709"
            case 13: return "srgb"
            case 16: return "pq"
            case 18: return "hlg"
            case 8: return "linear"
            default: return "code\(transfer)"
            }
        }
    }

    struct Track: Equatable, Sendable {
        var kind: String          // vide, soun, meta, tmcd, …
        var format: String        // avc1, hvc1, hev1, apcn, twos, lpcm, aac (mp4a) …
        var timescale: Int64
        var duration: Int64
        var width = 0, height = 0
        var rotation = 0          // degrees, from the track matrix
        var bitDepth: Int?
        var chroma: String?       // 420, 422, 444, 400
        var profile: Int?
        var colour: Colour?
        var sampleRate: Double?
        var channels: Int?
        /// Sample table: delta per sample run (`stts`), sizes (`stsz`), chunk layout (`stsc` + `stco`/`co64`), sync
        /// samples (`stss`, 1-based; nil means every sample is a keyframe), composition offsets present.
        var stts: [(count: Int, delta: Int64)] = []
        var sizes: [Int32] = []
        var uniformSize: Int32 = 0
        var sampleCount = 0
        var stsc: [(first: Int, perChunk: Int)] = []
        var chunks: [Int64] = []
        var sync: [Int]?
        /// Composition offsets (`ctts`, runs), the first edit's media time (`elst`; the clip's presentation starts
        /// there), and the decoder's configuration box (`avcC` / `hvcC` body) for building a format description.
        var ctts: [(count: Int, offset: Int64)] = []
        var editStart: Int64 = 0
        var config: (type: String, body: Data)?

        static func == (a: Track, b: Track) -> Bool {
            a.kind == b.kind && a.format == b.format && a.timescale == b.timescale && a.duration == b.duration && a.width == b.width
                && a.height == b.height && a.sampleCount == b.sampleCount && a.chunks == b.chunks && a.sync == b.sync
        }

        var seconds: Double { timescale > 0 ? Double(duration) / Double(timescale) : 0 }
        /// Frames a second as a ratio (timescale / the most common delta), e.g. 24000/1001.
        var rate: (num: Int64, den: Int64)? {
            guard let d = stts.max(by: { $0.count < $1.count })?.delta, d > 0, timescale > 0 else { return nil }
            let g = gcd(timescale, d)
            return (timescale / g, d / g)
        }
        var keyframes: Int { sync?.count ?? sampleCount }

        /// Every sample's decode and presentation time in `timescale` units, presentation measured from the first
        /// edit (as AVFoundation shows the clip): dts from `stts`, pts = dts + `ctts` − `editStart`.
        func times() -> [(dts: Int64, pts: Int64)] {
            var out: [(Int64, Int64)] = []
            out.reserveCapacity(sampleCount)
            var d: Int64 = 0
            for r in stts { for _ in 0..<max(0, min(r.count, sampleCount - out.count)) { out.append((d, d)); d += r.delta } }
            var i = 0
            for r in ctts { for _ in 0..<max(0, min(r.count, out.count - i)) { out[i].1 += r.offset; i += 1 } }
            for k in out.indices { out[k].1 -= editStart; out[k].0 -= editStart }
            return out
        }

        /// Every sample's byte offset and size, in decode order, and whether it is a keyframe.
        func samples() -> [(offset: Int64, size: Int32, key: Bool)] {
            guard sampleCount > 0, !chunks.isEmpty, !stsc.isEmpty else { return [] }
            var out: [(Int64, Int32, Bool)] = []
            out.reserveCapacity(sampleCount)
            let keys = sync.map(Set.init)
            var s = 0
            for (ci, base) in chunks.enumerated() {
                let c = ci + 1
                let per = stsc.last(where: { $0.first <= c })?.perChunk ?? 0
                var off = base
                for _ in 0..<per where s < sampleCount {
                    let sz = uniformSize != 0 ? uniformSize : (s < sizes.count ? sizes[s] : 0)
                    out.append((off, sz, keys?.contains(s + 1) ?? true))
                    off += Int64(sz); s += 1
                }
            }
            return out
        }
    }

    /// A clip as its container says.
    struct Info: Sendable {
        var brand: String?
        var created: Date?
        var duration: Double
        var tracks: [Track]
        var moov: (offset: Int64, size: Int64)
        /// Sony's NonRealTimeMeta XML, embedded (trailing `meta` / `xml `), if any.
        var nrtXML: String?
        /// QuickTime `mdta` keys and values (an iPhone's make, model, software, creation date …).
        var keys: [String: String] = [:]

        var video: Track? { tracks.first { $0.kind == "vide" } }
        var audio: Track? { tracks.first { $0.kind == "soun" } }
    }

    enum Failure: Error, Equatable { case notMP4, noMoov, tooBig, truncated }

    static func gcd(_ a: Int64, _ b: Int64) -> Int64 { b == 0 ? abs(a) : gcd(b, a % b) }

    // MARK: Reading

    /// The boxes at the top of the file and the `moov`. `read(offset, length)` may return fewer bytes at the end.
    static func read(size: Int64, _ read: (Int64, Int) throws -> Data) throws -> Info {
        var buf = Data(), bufAt: Int64 = 0
        func bytes(_ off: Int64, _ n: Int) throws -> Data {
            if off >= bufAt, off + Int64(n) <= bufAt + Int64(buf.count) {
                let s = Int(off - bufAt); return buf.subdata(in: s..<(s + n))
            }
            if n > chunk { let d = try read(off, n); guard d.count == n else { throw Failure.truncated }; return d }
            buf = try read(off, Int(min(Int64(chunk), size - off))); bufAt = off
            guard buf.count >= n else { throw Failure.truncated }
            return buf.subdata(in: 0..<n)
        }
        var pos: Int64 = 0, brand: String?, moov: Data?, moovAt: (Int64, Int64) = (0, 0), nrt: String?
        var first = true
        while pos + 8 <= size {
            let h = try bytes(pos, min(16, Int(size - pos)))
            var sz = Int64(h.u32(0)), hl: Int64 = 8
            let type = h.fourcc(4)
            if sz == 1 { guard h.count >= 16 else { throw Failure.truncated }; sz = Int64(bitPattern: h.u64(8)); hl = 16 }
            else if sz == 0 { sz = size - pos }
            if first {
                guard ["ftyp", "wide", "free", "mdat", "moov", "skip", "pnot", "uuid"].contains(type) else { throw Failure.notMP4 }
                first = false
            }
            guard sz >= hl, pos + sz <= size else { if type == "mdat" || type == "free" { break }; throw Failure.truncated }
            switch type {
            case "ftyp": brand = try bytes(pos + hl, 4).fourcc(0)
            case "moov":
                guard sz <= maxMoov else { throw Failure.tooBig }
                moov = try bytes(pos + hl, Int(sz - hl)); moovAt = (pos, sz)
            case "meta":
                guard sz <= maxMoov else { break }
                if nrt == nil { nrt = xmlIn(meta: try bytes(pos + hl, Int(sz - hl))) }
            default: break
            }
            pos += sz
        }
        guard let moov else { throw Failure.noMoov }
        var info = parseMoov(moov)
        info.brand = brand
        info.moov = moovAt
        if let nrt { info.nrtXML = nrt }
        return info
    }

    /// Reads a file's container: a 64 KB read at the head, then one where the `moov` sits.
    static func read(file: URL) throws -> Info {
        let h = try FileHandle(forReadingFrom: file)
        defer { try? h.close() }
        let size = Int64(try h.seekToEnd())
        return try read(size: size) { off, n in
            try h.seek(toOffset: UInt64(off))
            return try h.read(upToCount: n) ?? Data()
        }
    }

    // MARK: Boxes

    static func children(_ d: Data, _ from: Int = 0, _ to: Int? = nil) -> [(type: String, body: Range<Int>)] {
        var out: [(String, Range<Int>)] = [], p = from
        let end = to ?? d.count
        while p + 8 <= end {
            var sz = Int(d.u32(p)), hl = 8
            if sz == 1 { guard p + 16 <= end else { break }; sz = Int(clamping: d.u64(p + 8)); hl = 16 } else if sz == 0 { sz = end - p }
            guard sz >= hl, p + sz <= end else { break }
            out.append((d.fourcc(p + 4), (p + hl)..<(p + sz)))
            p += sz
        }
        return out
    }

    static func parseMoov(_ moov: Data) -> Info {
        let m = moov.startIndex == 0 ? moov : Data(moov)
        var info = Info(duration: 0, tracks: [], moov: (0, 0))
        for (t, r) in children(m) {
            switch t {
            case "mvhd" where r.count >= 20:
                let v = m[r.lowerBound]
                if v == 1, r.count >= 32 {
                    info.created = qtDate(m.u64(r.lowerBound + 4))
                    let ts = Double(m.u32(r.lowerBound + 20)), du = Double(m.u64(r.lowerBound + 24))
                    if ts > 0 { info.duration = du / ts }
                } else if r.count >= 20 {
                    info.created = qtDate(UInt64(m.u32(r.lowerBound + 4)))
                    let ts = Double(m.u32(r.lowerBound + 12)), du = Double(m.u32(r.lowerBound + 16))
                    if ts > 0 { info.duration = du / ts }
                }
            case "trak": if let tr = parseTrak(m, r) { info.tracks.append(tr) }
            case "meta": info.keys.merge(mdtaKeys(m, r)) { a, _ in a }; if info.nrtXML == nil { info.nrtXML = xmlIn(meta: m.subdata(in: r)) }
            case "udta":
                for (u, ur) in children(m, r.lowerBound, r.upperBound) where u == "meta" {
                    info.keys.merge(mdtaKeys(m, ur)) { a, _ in a }
                }
            default: break
            }
        }
        if let v = info.video, v.seconds > 0 { info.duration = v.seconds }
        return info
    }

    /// Seconds since 1904 → a date; nil for 0 (unset).
    static func qtDate(_ s: UInt64) -> Date? {
        guard s > 0, s < 1 << 40 else { return nil }
        return Date(timeIntervalSince1970: Double(s) - 2_082_844_800)
    }

    /// A `meta` body: QuickTime's (children at once) or MP4's (a FullBox: 4 bytes first).
    static func metaChildren(_ d: Data, _ r: Range<Int>) -> [(type: String, body: Range<Int>)] {
        let a = children(d, r.lowerBound, r.upperBound)
        if a.first?.type == "hdlr" || a.contains(where: { $0.type == "keys" || $0.type == "xml " }) { return a }
        return r.count > 4 ? children(d, r.lowerBound + 4, r.upperBound) : []
    }

    static func xmlIn(meta d: Data) -> String? {
        for (t, r) in metaChildren(d, 0..<d.count) where t == "xml " && r.count > 4 {
            var x = d.subdata(in: (r.lowerBound + 4)..<r.upperBound)
            while x.last == 0 { x.removeLast() }
            return String(data: x, encoding: .utf8)
        }
        return nil
    }

    static func mdtaKeys(_ d: Data, _ r: Range<Int>) -> [String: String] {
        let kids = metaChildren(d, r)
        guard let k = kids.first(where: { $0.type == "keys" })?.body, let l = kids.first(where: { $0.type == "ilst" })?.body, k.count >= 8 else { return [:] }
        var names: [String] = []
        var p = k.lowerBound + 8
        let n = Int(d.u32(k.lowerBound + 4))
        for _ in 0..<min(n, 4096) {
            guard p + 8 <= k.upperBound else { break }
            let sz = Int(d.u32(p)); guard sz >= 8, p + sz <= k.upperBound else { break }
            names.append(String(data: d.subdata(in: (p + 8)..<(p + sz)), encoding: .utf8) ?? "")
            p += sz
        }
        var out: [String: String] = [:]
        for (t, er) in children(d, l.lowerBound, l.upperBound) {
            let idx = Int(d.u32(er.lowerBound - 4)); _ = t
            guard idx >= 1, idx <= names.count else { continue }
            for (dt, dr) in children(d, er.lowerBound, er.upperBound) where dt == "data" && dr.count >= 8 {
                let kind = d.u32(dr.lowerBound) & 0xFFFFFF
                if kind == 1, let s = String(data: d.subdata(in: (dr.lowerBound + 8)..<dr.upperBound), encoding: .utf8) { out[names[idx - 1]] = s }
            }
        }
        return out
    }

    static func parseTrak(_ m: Data, _ r: Range<Int>) -> Track? {
        var t = Track(kind: "", format: "", timescale: 0, duration: 0)
        func walk(_ r: Range<Int>, _ parent: String) {
            for (b, br) in children(m, r.lowerBound, r.upperBound) {
                // Every box read below is a FullBox with at least a count after its version: shorter is broken.
                if !["mdia", "minf", "stbl", "edts"].contains(b), br.count < 12 { continue }
                switch b {
                case "mdia", "minf", "stbl", "edts": walk(br, b)
                case "elst":
                    let v = m[br.lowerBound], n = Int(m.u32(br.lowerBound + 4)), w = v == 1 ? 20 : 12
                    for i in 0..<max(0, min(n, (br.count - 8) / w)) {
                        let p = br.lowerBound + 8 + i * w
                        let mt = v == 1 ? Int64(bitPattern: m.u64(p + 8)) : Int64(Int32(bitPattern: m.u32(p + 4)))
                        if mt >= 0 { t.editStart = mt; break }
                    }
                case "ctts":
                    let n = min(Int(m.u32(br.lowerBound + 4)), (br.count - 8) / 8)
                    for i in 0..<max(0, n) {
                        let p = br.lowerBound + 8 + i * 8
                        t.ctts.append((Int(m.u32(p)), Int64(Int32(bitPattern: m.u32(p + 4)))))
                    }
                case "tkhd":
                    let v = m[br.lowerBound], base = br.lowerBound + (v == 1 ? 4 + 32 : 4 + 20)
                    // matrix at base + 16 (after reserved(8), layer(2), alt(2), volume(2), reserved(2))
                    let mx = base + 16
                    if mx + 36 + 8 <= br.upperBound {
                        let a = Double(Int32(bitPattern: m.u32(mx))) / 65536, b = Double(Int32(bitPattern: m.u32(mx + 4))) / 65536
                        t.rotation = (Int((atan2(b, a) * 180 / .pi).rounded()) + 360) % 360
                        t.width = Int(m.u32(mx + 36) >> 16); t.height = Int(m.u32(mx + 40) >> 16)
                    }
                case "mdhd":
                    let v = m[br.lowerBound]
                    if v == 1, br.count >= 32 { t.timescale = Int64(m.u32(br.lowerBound + 20)); t.duration = Int64(bitPattern: m.u64(br.lowerBound + 24)) }
                    else if br.count >= 20 { t.timescale = Int64(m.u32(br.lowerBound + 12)); t.duration = Int64(m.u32(br.lowerBound + 16)) }
                // QuickTime has a second `hdlr` under `minf` (the data handler: alis, url): only the media's counts.
                case "hdlr": if parent == "mdia", br.count >= 12 { t.kind = m.fourcc(br.lowerBound + 8) }
                case "stsd": stsd(m, br, &t)
                case "stts":
                    let n = min(Int(m.u32(br.lowerBound + 4)), (br.count - 8) / 8)
                    for i in 0..<max(0, n) {
                        let p = br.lowerBound + 8 + i * 8
                        t.stts.append((Int(m.u32(p)), Int64(m.u32(p + 4))))
                    }
                case "stsz":
                    t.uniformSize = Int32(bitPattern: m.u32(br.lowerBound + 4)); t.sampleCount = Int(m.u32(br.lowerBound + 8))
                    if t.uniformSize == 0 {
                        let n = min(t.sampleCount, (br.count - 12) / 4)
                        t.sizes = (0..<n).map { Int32(bitPattern: m.u32(br.lowerBound + 12 + $0 * 4)) }
                    }
                case "stsc":
                    let n = min(Int(m.u32(br.lowerBound + 4)), (br.count - 8) / 12)
                    for i in 0..<max(0, n) {
                        let p = br.lowerBound + 8 + i * 12
                        t.stsc.append((Int(m.u32(p)), Int(m.u32(p + 4))))
                    }
                case "stco":
                    let n = min(Int(m.u32(br.lowerBound + 4)), (br.count - 8) / 4)
                    t.chunks = (0..<n).map { Int64(m.u32(br.lowerBound + 8 + $0 * 4)) }
                case "co64":
                    let n = min(Int(m.u32(br.lowerBound + 4)), (br.count - 8) / 8)
                    t.chunks = (0..<n).map { Int64(bitPattern: m.u64(br.lowerBound + 8 + $0 * 8)) }
                case "stss":
                    let n = min(Int(m.u32(br.lowerBound + 4)), (br.count - 8) / 4)
                    t.sync = (0..<n).map { Int(m.u32(br.lowerBound + 8 + $0 * 4)) }
                default: break
                }
            }
        }
        walk(r, "trak")
        if t.sampleCount == 0 { t.sampleCount = t.stts.reduce(0) { $0 + min($1.count, maxSamples) } }
        t.sampleCount = min(t.sampleCount, t.uniformSize != 0 ? maxSamples : t.sizes.count)
        return t.kind.isEmpty ? nil : t
    }

    static func stsd(_ m: Data, _ r: Range<Int>, _ t: inout Track) {
        guard r.count >= 16 else { return }
        let e = r.lowerBound + 8                       // first entry
        let esz = Int(m.u32(e)); guard esz >= 16, e + esz <= r.upperBound else { return }
        t.format = m.fourcc(e + 4)
        let body = e + 8
        if t.kind == "vide", esz >= 8 + 78 {
            if t.width == 0 { t.width = Int(m.u16(body + 24)); t.height = Int(m.u16(body + 26)) }
            for (b, br) in children(m, body + 78, e + esz) {
                switch b {
                case "colr" where br.count >= 10:
                    let kind = m.fourcc(br.lowerBound)
                    if kind == "nclx" || kind == "nclc" {
                        t.colour = Colour(primaries: Int(m.u16(br.lowerBound + 4)), transfer: Int(m.u16(br.lowerBound + 6)), matrix: Int(m.u16(br.lowerBound + 8)),
                                          full: kind == "nclx" && br.count >= 11 ? (m[br.lowerBound + 10] & 0x80) != 0 : nil)
                    }
                case "avcC" where br.count >= 7:
                    t.config = ("avcC", m.subdata(in: br))
                    let prof = Int(m[br.lowerBound + 1]); t.profile = prof
                    t.bitDepth = 8; t.chroma = "420"
                    // The High-profile extension after the SPS and PPS lists: chroma format and bit depth.
                    var p = br.lowerBound + 5
                    let nsps = Int(m[p] & 0x1f); p += 1
                    for _ in 0..<nsps where p + 2 <= br.upperBound { p += 2 + Int(m.u16(p)) }
                    if p < br.upperBound { let npps = Int(m[p]); p += 1; for _ in 0..<npps where p + 2 <= br.upperBound { p += 2 + Int(m.u16(p)) } }
                    if [100, 110, 122, 144, 244].contains(prof), p + 2 <= br.upperBound {
                        t.chroma = ["400", "420", "422", "444"][Int(m[p] & 3)]
                        t.bitDepth = Int(m[p + 1] & 7) + 8
                    } else if [110, 122, 244].contains(prof) { t.bitDepth = 10 }
                    if prof == 122, p + 2 > br.upperBound { t.chroma = "422" }
                case "hvcC" where br.count >= 19:
                    t.config = ("hvcC", m.subdata(in: br))
                    t.profile = Int(m[br.lowerBound + 1] & 0x1f)
                    t.chroma = ["400", "420", "422", "444"][Int(m[br.lowerBound + 16] & 3)]
                    t.bitDepth = Int(m[br.lowerBound + 17] & 7) + 8
                default: break
                }
            }
            if t.bitDepth == nil, t.format.hasPrefix("ap4") { t.bitDepth = 12; t.chroma = "444" }
            if t.bitDepth == nil, t.format.hasPrefix("apc") { t.bitDepth = 10; t.chroma = "422" }
        } else if t.kind == "soun", esz >= 8 + 28 {
            let ver = m.u16(body + 8)
            t.channels = Int(m.u16(body + 16))
            t.sampleRate = Double(m.u32(body + 24) >> 16)
            if ver == 2, esz >= 8 + 28 + 20 {
                t.sampleRate = Double(bitPattern: m.u64(body + 32))
                t.channels = Int(m.u32(body + 40))
            }
        }
    }

    // MARK: Sony's NonRealTimeMeta

    /// What a Sony body says of a clip (sidecar `M01.XML` or the embedded copy): its model, gamma, primaries, frame
    /// rate as captured (slow and quick motion differ from the file's), start timecode.
    struct Sony: Equatable, Sendable {
        var model: String?
        var gamma: String?          // rec709-xvycc, s-log3-cine, hlg …
        var primaries: String?
        var captureFps: String?
        var formatFps: String?
        var timecode: String?
        var created: String?
    }

    static func sony(_ xml: String) -> Sony {
        func attr(_ tag: String, _ name: String) -> String? {
            guard let r = xml.range(of: "<\(tag)\\b[^>]*\\b\(name)=\"([^\"]{1,64})\"", options: .regularExpression) else { return nil }
            let s = xml[r]; guard let a = s.range(of: "\(name)=\"") else { return nil }
            return String(s[a.upperBound...].prefix { $0 != "\"" })
        }
        func item(_ name: String) -> String? {
            guard let r = xml.range(of: "<Item name=\"\(name)\" value=\"([^\"]{1,64})\"", options: .regularExpression) else { return nil }
            let s = xml[r]; guard let a = s.range(of: "value=\"") else { return nil }
            return String(s[a.upperBound...].prefix { $0 != "\"" })
        }
        return Sony(model: attr("Device", "modelName"), gamma: item("CaptureGammaEquation"), primaries: item("CaptureColorPrimaries"),
                    captureFps: attr("VideoFrame", "captureFps"), formatFps: attr("VideoFrame", "formatFps"),
                    timecode: attr("LtcChange", "value"), created: attr("CreationDate", "value"))
    }
}

nonisolated extension Data {
    @inline(__always) func u16(_ i: Int) -> UInt16 {
        let b = startIndex + i; return UInt16(self[b]) << 8 | UInt16(self[b + 1])
    }
    @inline(__always) func u32(_ i: Int) -> UInt32 {
        let b = startIndex + i
        return UInt32(self[b]) << 24 | UInt32(self[b + 1]) << 16 | UInt32(self[b + 2]) << 8 | UInt32(self[b + 3])
    }
    @inline(__always) func u64(_ i: Int) -> UInt64 { UInt64(u32(i)) << 32 | UInt64(u32(i + 4)) }
    func fourcc(_ i: Int) -> String {
        let b = startIndex + i
        guard b + 4 <= endIndex else { return "" }
        return String(decoding: self[b..<(b + 4)], as: Unicode.ASCII.self)
    }
}
