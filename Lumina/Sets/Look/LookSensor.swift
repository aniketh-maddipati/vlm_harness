import Foundation

/// What the sensor recorded where the camera's JPEG is white (`lumina.signals`' `blown`): read
/// from the RAW file's own photosites, not from a decode, so a clipped colour is counted exactly.
/// A white area in the preview is one of three things: every colour still under the sensor's
/// limit (the JPEG's tone curve clipped it; pulling the highlights down brings it back), one or
/// two colours at the limit (detail is there, its colour has to be rebuilt) or all three (gone).
///
/// Reads Sony's compressed ARW (the 11 + 7 bit blocks every ILCE body writes by default); any
/// other file answers nil and the photo simply has no `blown`. The format is public knowledge:
/// a row is spans of 32 photosites, each span two 16-byte blocks, one per colour of the row
/// (its largest and smallest value, where they sit, and fourteen 7-bit steps between them),
/// and the values go through the file's four-knee tone curve to 14 bits.
///
/// Foundation only: it also runs in the Linux Swift sandbox.
nonisolated enum LookSensor {
    /// A photosite is clipped at or over this 14-bit value. Measured on ILCE-7M3 files from
    /// ISO 100 to 2000: a blown area's sites sit in one spike at 16352 … 16383, above the 15360
    /// the file's white-level tag gives, so the tag is not the limit.
    static let clipAt: UInt16 = 16320
    /// The side of one cell of the clipping map, in photosites.
    static let cell = 16
    /// The most photosites read (a 100 MP sensor); a larger claim is a damaged header.
    static let maxSites = 120_000_000

    /// Where the photosites are in the file and how to read them.
    struct Header: Equatable, Sendable {
        var width: Int, height: Int
        /// The first byte of the photosites, and how many bytes they take (one per photosite).
        var offset: Int
        var length: Int { width * height }
        /// The tone curve's four knees, as stored.
        var knees: [Int]
        /// The colour of each photosite of a 2 × 2 group, rows first: 0 red, 1 green, 2 blue.
        var pattern: [Int]
    }

    /// Clipping across the sensor.
    struct Clip: Equatable, Sendable {
        /// The shares of 2 × 2 groups whose red, green (either of the two) and blue is clipped.
        var red: Double, green: Double, blue: Double
        /// The shares of groups with exactly one, exactly two and all three colours clipped.
        var one: Double, two: Double, all: Double
        /// The map: `columns` × `rows` cells in the sensor's own orientation, rows from the top,
        /// each the share (0 … 255) of its groups with a colour clipped (`some`) and with all
        /// three clipped (`gone`).
        var columns: Int, rows: Int
        var some: [UInt8], gone: [UInt8]

        /// The shares at a point of the upright picture (fractions from its top left), for a
        /// camera held as EXIF `orientation` says (1 upright, 3 upside down, 6 and 8 on its side).
        func at(_ u: Double, _ v: Double, orientation: Int) -> (some: Float, gone: Float) {
            let (x, y): (Double, Double) = switch orientation {
            case 3: (1 - u, 1 - v)
            case 6: (v, 1 - u)
            case 8: (1 - v, u)
            default: (u, v)
            }
            let c = min(columns - 1, max(0, Int(x * Double(columns)))), r = min(rows - 1, max(0, Int(y * Double(rows))))
            return (Float(some[r * columns + c]) / 255, Float(gone[r * columns + c]) / 255)
        }
    }

    /// The header of a compressed Sony ARW, from the start of the file (its first 256 KB hold
    /// it); nil for anything else.
    static func header(_ head: Data) -> Header? {
        head.withUnsafeBytes { d -> Header? in
            guard d.count > 16, d[0] == 0x49, d[1] == 0x49, u16(d, 2) == 42 else { return nil }
            typealias Entry = (type: Int, count: Int, at: Int)
            func entries(_ at: Int) -> [Int: Entry] {
                guard at > 0, at + 2 <= d.count else { return [:] }
                var out: [Int: Entry] = [:]
                for i in 0..<u16(d, at) {
                    let e = at + 2 + i * 12
                    guard e + 12 <= d.count else { break }
                    out[u16(d, e)] = (u16(d, e + 2), u32(d, e + 4), e + 8)
                }
                return out
            }
            // A value of a BYTE, SHORT or LONG entry; nil when it lies outside what was read.
            func value(_ e: Entry, _ i: Int = 0) -> Int? {
                let size = e.type == 1 ? 1 : e.type == 3 ? 2 : e.type == 4 ? 4 : 0
                guard size > 0, i < e.count else { return nil }
                let at = (e.count * size > 4 ? u32(d, e.at) : e.at) + i * size
                guard at >= 0, at + size <= d.count else { return nil }
                return size == 1 ? Int(d[at]) : size == 2 ? u16(d, at) : u32(d, at)
            }
            // The RAW's own directory is the first sub-directory of the file's first one.
            guard let sub = entries(u32(d, 4))[0x14a], let at = value(sub) else { return nil }
            let raw = entries(at)
            guard let w = raw[0x100].flatMap({ value($0) }), let h = raw[0x101].flatMap({ value($0) }),
                  let offset = raw[0x111].flatMap({ value($0) }), raw[0x103].flatMap({ value($0) }) == 32767,
                  let curve = raw[0x7010], curve.count == 4 else { return nil }
            let knees = (0..<4).compactMap { value(curve, $0) }
            var pattern = [0, 1, 1, 2]
            if let p = raw[0x828e], p.count == 4 {
                let read = (0..<4).compactMap { value(p, $0) }
                if read.count == 4, read.allSatisfy({ (0...2).contains($0) }) { pattern = read }
            }
            guard knees.count == 4, w >= 32, h >= 2, w % 2 == 0, w * h <= maxSites, offset > 0 else { return nil }
            return Header(width: w, height: h, offset: offset, knees: knees, pattern: pattern)
        }
    }

    /// The 14-bit value of each 11-bit code: one step per code up to the first knee, then the
    /// step doubles at each knee.
    static func curve(_ knees: [Int]) -> [UInt16] {
        var points = [0] + knees.map { ($0 >> 2) & 0xfff } + [4095]
        for i in 1..<points.count { points[i] = max(points[i], points[i - 1]) }
        var table = [Int](repeating: 0, count: 4096)
        for i in 0..<5 where points[i + 1] > points[i] {
            for j in (points[i] + 1)...points[i + 1] { table[j] = table[j - 1] + (1 << i) }
        }
        return (0..<2048).map { UInt16(min(Int(UInt16.max), table[$0 << 1])) }
    }

    /// One row of photosites as 11-bit codes into `out` (`width` of them), from `row` (the
    /// row's `width` bytes).
    static func codes(_ row: UnsafeRawBufferPointer, width: Int, into out: inout [UInt16]) {
        var p = 0, col = 0
        while col < width - 30, p + 16 <= row.count {
            let bits = UInt64(u32(row, p)) | UInt64(u32(row, p + 4)) << 32
            let largest = Int(bits & 0x7ff), smallest = Int(bits >> 11 & 0x7ff), atLargest = Int(bits >> 22 & 0xf), atSmallest = Int(bits >> 26 & 0xf)
            var shift = 0
            while shift < 4, (0x80 << shift) <= largest - smallest { shift += 1 }
            var bit = 30
            for i in 0..<16 {
                let code: Int
                if i == atLargest { code = largest } else if i == atSmallest { code = smallest } else {
                    let at = p + bit >> 3
                    let pair = Int(row[at]) | (at + 1 < row.count ? Int(row[at + 1]) << 8 : 0)
                    code = min(0x7ff, ((pair >> (bit & 7)) & 0x7f) << shift + smallest)
                    bit += 7
                }
                out[col + i * 2] = UInt16(code)
            }
            // The next block is the row's other colour over the same span, then the next span.
            col += col & 1 == 0 ? 1 : 31
            p += 16
        }
    }

    /// Clipping across the sensor, from the photosites' bytes (`header.length` of them, from
    /// `header.offset`); nil when there are too few bytes.
    static func clip(_ sites: Data, _ header: Header) -> Clip? {
        let w = header.width, h = header.height
        guard sites.count >= w * h else { return nil }
        let table = curve(header.knees)
        // Compared as codes: the first code whose value is at the limit.
        let limit = UInt16(table.firstIndex { $0 >= clipAt } ?? 0x800)
        let groupsAcross = w / 2, groupsDown = h / 2, per = cell / 2
        let columns = max(1, groupsAcross / per), rows = max(1, groupsDown / per)
        var some = [Int](repeating: 0, count: columns * rows), gone = some, counted = some
        var channel = [0, 0, 0], level = [0, 0, 0, 0]
        var upper = [UInt16](repeating: 0, count: w), lower = upper
        sites.withUnsafeBytes { d in
            for gy in 0..<groupsDown {
                codes(UnsafeRawBufferPointer(rebasing: d[(gy * 2 * w)..<((gy * 2 + 1) * w)]), width: w, into: &upper)
                codes(UnsafeRawBufferPointer(rebasing: d[((gy * 2 + 1) * w)..<((gy * 2 + 2) * w)]), width: w, into: &lower)
                let row = min(rows - 1, gy / per) * columns
                for gx in 0..<groupsAcross {
                    var clipped = [false, false, false]
                    if upper[gx * 2] >= limit { clipped[header.pattern[0]] = true }
                    if upper[gx * 2 + 1] >= limit { clipped[header.pattern[1]] = true }
                    if lower[gx * 2] >= limit { clipped[header.pattern[2]] = true }
                    if lower[gx * 2 + 1] >= limit { clipped[header.pattern[3]] = true }
                    var n = 0
                    for c in 0..<3 where clipped[c] { channel[c] += 1; n += 1 }
                    level[n] += 1
                    let i = row + min(columns - 1, gx / per)
                    counted[i] += 1
                    if n > 0 { some[i] += 1 }
                    if n == 3 { gone[i] += 1 }
                }
            }
        }
        let total = Double(max(1, groupsAcross * groupsDown))
        func share(_ v: Int) -> Double { Double(v) / total }
        return Clip(red: share(channel[0]), green: share(channel[1]), blue: share(channel[2]),
                    one: share(level[1]), two: share(level[2]), all: share(level[3]), columns: columns, rows: rows,
                    some: zip(some, counted).map { UInt8(255 * $0 / max(1, $1)) }, gone: zip(gone, counted).map { UInt8(255 * $0 / max(1, $1)) })
    }

    private static func u16(_ d: UnsafeRawBufferPointer, _ o: Int) -> Int { Int(d[o]) | Int(d[o + 1]) << 8 }
    private static func u32(_ d: UnsafeRawBufferPointer, _ o: Int) -> Int { u16(d, o) | u16(d, o + 2) << 16 }
}
