import Foundation

/// The camera's own gyro, where the clip carries it. Newer Sony bodies (a7S III, FX3, a7 IV, a1) write a timed-metadata
/// track (`rtmd`) with one sample per frame: SMPTE KLV sets (a 16-byte key, a BER length) holding local tags (two bytes of
/// tag, two of length). Read here from the bytes by our own parser, worked out on the a7S III's files:
/// - `e43b` the gyro block: a count, the bytes per reading (6), then that many big-endian int16 x, y, z readings;
///   `e435` their rate (2000 Hz), `e439` their scale (float, LSB per degree a second: 65.5), `e437` the first reading's
///   offset from the frame (µs, signed);
/// - `e44b` the accelerometer the same way (`e449`: LSB per g), unused: Steady corrects turns, which the gyro measures;
/// - `8004` / `8005` the lens's focal length, 35 mm equivalent and actual (RDD 18: a 4-bit signed exponent of ten over a
///   12-bit mantissa, in metres; 634 / 600 mm on a 600 mm lens, the 16:9 picture's diagonal against full frame's).
/// From the gyro and the focal length, a turn of the camera between two frames is the picture's shift (yaw, pitch) and
/// turn (roll) between them, with no frame decoded. Rolling shutter is not corrected: the files carry no readout time.
/// AVFoundation lists no track for it, so its samples are found through the file's own sample tables (`samples(in:)`).
nonisolated enum VideoGyro {
    /// One frame's sample.
    struct Frame: Equatable, Sendable {
        /// Readings a second.
        var rate: Double
        /// The first reading's time from the frame's, seconds.
        var offset: Double
        /// The readings, radians a second, in the camera's own x, y, z.
        var rates: [SIMD3<Double>]
        /// The 35 mm equivalent focal length, millimetres, when the lens reports one.
        var focal35: Double?
    }

    /// The camera's axes as the picture sees them: which gyro axis turns the picture sideways (yaw), up and down (pitch)
    /// and about its centre (roll), and its sign (0: not used). Measured on the a7S III against Vision's registration of
    /// the same frames (`Tools/video-steady` `gyro`, 2026-12-04): sideways is axis 1 (r −0.89 on C0054 at 600 mm, −0.47 on
    /// C0094 at 70 mm), up and down axis 0 (−0.69, −0.55). Roll showed nothing on these tripod clips (|r| < 0.05), so its
    /// sign is unknown and it is left out until a handheld clip measures it: the gyro path corrects shift, not turn.
    struct Axes: Equatable, Sendable {
        var yaw: (axis: Int, sign: Double)
        var pitch: (axis: Int, sign: Double)
        var roll: (axis: Int, sign: Double)
        static func == (l: Axes, r: Axes) -> Bool {
            l.yaw.axis == r.yaw.axis && l.yaw.sign == r.yaw.sign && l.pitch.axis == r.pitch.axis && l.pitch.sign == r.pitch.sign
                && l.roll.axis == r.roll.axis && l.roll.sign == r.roll.sign
        }
        static let sony = Axes(yaw: (1, -1), pitch: (0, -1), roll: (2, 0))
    }

    /// The picture moves this share of what the stored scale and the focal length predict: 0.49 and 0.47 on the 600 mm
    /// and 70 mm clips (Vision's slope over the gyro's, corrected for the gyro's noise). The readings behave as 131 LSB a
    /// degree a second, twice the stored 65.5.
    static let gain = 0.5

    /// The full-frame diagonal, millimetres (what a 35 mm equivalent focal length is measured against).
    static let fullFrameDiagonal = (36.0 * 36.0 + 24.0 * 24.0).squareRoot()

    /// RDD 18's 16-bit lens number: the top four bits a signed power of ten, the rest the mantissa.
    static func lens16(_ v: UInt16) -> Double {
        var e = Int(v >> 12); if e >= 8 { e -= 16 }
        return Double(v & 0x0fff) * pow(10, Double(e))
    }

    /// The local tags of one `rtmd` sample (sets opened, their tags flattened; a later tag of the same number wins).
    static func tags(_ b: [UInt8]) -> [UInt16: ArraySlice<UInt8>] {
        var out: [UInt16: ArraySlice<UInt8>] = [:]
        func walk(_ lo: Int, _ hi: Int, _ depth: Int) {
            var i = lo
            while i + 4 <= hi {
                if b[i] == 0x06, b[i + 1] == 0x0e, b[i + 2] == 0x2b, b[i + 3] == 0x34 {
                    i += 16
                    guard i < hi else { return }
                    var len = Int(b[i]); i += 1
                    if len & 0x80 != 0 {
                        let n = len & 0x7f
                        guard n <= 4, i + n <= hi else { return }
                        len = 0; for k in 0..<n { len = len << 8 | Int(b[i + k]) }
                        i += n
                    }
                    guard i + len <= hi, depth < 4 else { return }
                    walk(i, i + len, depth + 1); i += len
                } else {
                    let tag = UInt16(b[i]) << 8 | UInt16(b[i + 1]), len = Int(b[i + 2]) << 8 | Int(b[i + 3])
                    i += 4
                    guard i + len <= hi else { return }
                    out[tag] = b[i..<(i + len)]; i += len
                }
            }
        }
        walk(0, b.count, 0)
        return out
    }

    private static func u32(_ s: ArraySlice<UInt8>, _ at: Int = 0) -> UInt32? {
        let i = s.startIndex + at
        guard i + 4 <= s.endIndex else { return nil }
        return UInt32(s[i]) << 24 | UInt32(s[i + 1]) << 16 | UInt32(s[i + 2]) << 8 | UInt32(s[i + 3])
    }
    private static func i16(_ s: ArraySlice<UInt8>, _ at: Int) -> Int16 {
        let i = s.startIndex + at
        return Int16(bitPattern: UInt16(s[i]) << 8 | UInt16(s[i + 1]))
    }

    /// One `rtmd` sample's gyro, or nil when it has none (the sample's first 28 bytes are its own header).
    static func parse(_ sample: [UInt8]) -> Frame? {
        guard sample.count > 0x1c else { return nil }
        let t = tags(Array(sample[0x1c...]))
        guard let g = t[0xe43b], let n = u32(g), let w = u32(g, 4), w == 6, n > 0, g.count >= 8 + Int(n) * 6,
              let rate = t[0xe435].flatMap({ u32($0) }), rate > 0,
              let sb = t[0xe439].flatMap({ u32($0) }) else { return nil }
        let scale = Double(Float(bitPattern: sb))
        guard scale.isFinite, scale > 0 else { return nil }
        let k = Double.pi / 180 / scale
        let rates = (0..<Int(n)).map { j in
            SIMD3(Double(i16(g, 8 + 6 * j)), Double(i16(g, 10 + 6 * j)), Double(i16(g, 12 + 6 * j))) * k
        }
        let off = t[0xe437].flatMap { u32($0) }.map { Double(Int32(bitPattern: $0)) / 1e6 } ?? 0
        var f35: Double?
        if let f = t[0x8004], f.count == 2 { let v = lens16(UInt16(f[f.startIndex]) << 8 | UInt16(f[f.startIndex + 1])) * 1000; if v > 1 { f35 = v } }
        return Frame(rate: Double(rate), offset: off, rates: rates, focal35: f35)
    }

    /// The focal length in widths of the picture (a turn of one radian moves the picture this many widths), from a 35 mm
    /// equivalent focal length measured on the diagonal and the picture's aspect (height over width).
    static func focalWidths(focal35: Double, aspect r: Double) -> Double {
        focal35 / fullFrameDiagonal * (1 + r * r).squareRoot()
    }

    /// The camera's turn over each frame (radians, the camera's x, y, z): its readings summed over the frame's interval.
    static func turns(_ frames: [Frame]) -> [SIMD3<Double>] {
        frames.map { f in f.rates.reduce(SIMD3<Double>(repeating: 0), +) / max(1, f.rate) }
    }

    /// Frame-to-frame motions (frame i onto frame i − 1, `VideoSteady`'s units) from the gyro: nil for the first frame and
    /// any frame whose focal length is unknown.
    static func motions(_ frames: [Frame], aspect r: Double, axes: Axes = .sony) -> [VideoSteady.Sim?] {
        let d = turns(frames)
        return frames.indices.map { i -> VideoSteady.Sim? in
            guard i > 0, let f35 = frames[i].focal35 ?? frames[i - 1].focal35 else { return nil }
            let f = focalWidths(focal35: f35, aspect: r) * gain, t = d[i]
            return VideoSteady.Sim(x: axes.yaw.sign * f * t[axes.yaw.axis], y: axes.pitch.sign * f * t[axes.pitch.axis],
                                   turn: gain * axes.roll.sign * t[axes.roll.axis], logScale: 0)
        }
    }

    // MARK: The track in the file (AVFoundation does not list it)

    /// Where a clip's `rtmd` samples are: their byte offsets, sizes and times (seconds), from the file's own sample
    /// tables. Only box headers and the `moov` box are read.
    struct Samples: Equatable, Sendable {
        var offsets: [UInt64]
        var sizes: [Int]
        var times: [Double]
    }

    /// The largest `moov` read (Sony's is well under a megabyte an hour).
    static let maxMoov = 64 << 20

    /// The `rtmd` track's samples in an MP4 / MOV, or nil when it has none.
    static func samples(in f: FileHandle) -> Samples? {
        guard let size = try? f.seekToEnd() else { return nil }
        var at: UInt64 = 0
        while at + 8 <= size {
            try? f.seek(toOffset: at)
            guard let h = try? f.read(upToCount: 16), h.count >= 8 else { return nil }
            let b = [UInt8](h)
            var len = UInt64(be32(b, 0)), head: UInt64 = 8
            if len == 1, b.count >= 16 { len = be64(b, 8); head = 16 } else if len == 0 { len = size - at }
            guard len >= head, at + len <= size else { return nil }
            if b[4] == 0x6d, b[5] == 0x6f, b[6] == 0x6f, b[7] == 0x76 {   // moov
                guard len - head <= UInt64(maxMoov) else { return nil }
                try? f.seek(toOffset: at + head)
                guard let m = try? f.read(upToCount: Int(len - head)), UInt64(m.count) == len - head else { return nil }
                return samples(moov: [UInt8](m))
            }
            at += len
        }
        return nil
    }

    /// The `rtmd` track's samples from a `moov` box's body.
    static func samples(moov b: [UInt8]) -> Samples? {
        for trak in boxes(b, 0, b.count) where trak.type == "trak" {
            guard let mdia = boxes(b, trak.lo, trak.hi).first(where: { $0.type == "mdia" }) else { continue }
            let md = boxes(b, mdia.lo, mdia.hi)
            guard let mdhd = md.first(where: { $0.type == "mdhd" }), let minf = md.first(where: { $0.type == "minf" }),
                  let stbl = boxes(b, minf.lo, minf.hi).first(where: { $0.type == "stbl" }) else { continue }
            let st = boxes(b, stbl.lo, stbl.hi)
            func box(_ t: String) -> (lo: Int, hi: Int)? { st.first { $0.type == t }.map { ($0.lo, $0.hi) } }
            // the sample description's format: full box (4), entry count (4), entry size (4), format (4)
            guard let stsd = box("stsd"), stsd.lo + 16 <= stsd.hi, fourcc(b, stsd.lo + 12) == "rtmd" else { continue }
            // the timescale: version 0 at 12, version 1 at 20
            let v1 = b[mdhd.lo] == 1, tsAt = mdhd.lo + (v1 ? 20 : 12)
            guard tsAt + 4 <= mdhd.hi else { return nil }
            let scale = Double(be32(b, tsAt))
            guard scale > 0, let stts = box("stts"), let stsc = box("stsc"), let stsz = box("stsz") else { return nil }
            let chunks: [UInt64]
            if let co = box("stco") {
                let n = Int(be32(b, co.lo + 4)); guard co.lo + 8 + 4 * n <= co.hi else { return nil }
                chunks = (0..<n).map { UInt64(be32(b, co.lo + 8 + 4 * $0)) }
            } else if let co = box("co64") {
                let n = Int(be32(b, co.lo + 4)); guard co.lo + 8 + 8 * n <= co.hi else { return nil }
                chunks = (0..<n).map { be64(b, co.lo + 8 + 8 * $0) }
            } else { return nil }
            // sizes: one for all, or one each
            let fixed = Int(be32(b, stsz.lo + 4)), count = Int(be32(b, stsz.lo + 8))
            guard count > 0, count < 10_000_000, fixed > 0 || stsz.lo + 12 + 4 * count <= stsz.hi else { return nil }
            let sizes = fixed > 0 ? Array(repeating: fixed, count: count) : (0..<count).map { Int(be32(b, stsz.lo + 12 + 4 * $0)) }
            // times from the deltas
            var times: [Double] = [], t: UInt64 = 0
            let ne = Int(be32(b, stts.lo + 4)); guard stts.lo + 8 + 8 * ne <= stts.hi else { return nil }
            for e in 0..<ne where times.count < count {
                let n = Int(be32(b, stts.lo + 8 + 8 * e)), d = UInt64(be32(b, stts.lo + 12 + 8 * e))
                for _ in 0..<min(n, count - times.count) { times.append(Double(t) / scale); t += d }
            }
            // offsets: chunks hold runs of samples (first chunk, samples per chunk)
            let nc = Int(be32(b, stsc.lo + 4)); guard nc > 0, stsc.lo + 8 + 12 * nc <= stsc.hi else { return nil }
            var offsets: [UInt64] = []; offsets.reserveCapacity(count)
            for e in 0..<nc {
                let first = Int(be32(b, stsc.lo + 8 + 12 * e)) - 1, per = Int(be32(b, stsc.lo + 12 + 12 * e))
                let last = e + 1 < nc ? Int(be32(b, stsc.lo + 8 + 12 * (e + 1))) - 1 : chunks.count
                guard first >= 0, per > 0 else { return nil }
                for c in first..<min(last, chunks.count) {
                    var o = chunks[c]
                    for _ in 0..<per where offsets.count < count { offsets.append(o); o += UInt64(sizes[offsets.count - 1]) }
                }
            }
            guard offsets.count == count, times.count == count else { return nil }
            return Samples(offsets: offsets, sizes: sizes, times: times)
        }
        return nil
    }

    private static func be32(_ b: [UInt8], _ i: Int) -> UInt32 {
        guard i + 4 <= b.count else { return 0 }
        return UInt32(b[i]) << 24 | UInt32(b[i + 1]) << 16 | UInt32(b[i + 2]) << 8 | UInt32(b[i + 3])
    }
    private static func be64(_ b: [UInt8], _ i: Int) -> UInt64 { UInt64(be32(b, i)) << 32 | UInt64(be32(b, i + 4)) }
    private static func fourcc(_ b: [UInt8], _ i: Int) -> String {
        i + 4 <= b.count ? String(decoding: b[i..<(i + 4)], as: UTF8.self) : ""
    }
    /// The boxes directly inside b[lo..<hi]: their type and body.
    private static func boxes(_ b: [UInt8], _ lo: Int, _ hi: Int) -> [(type: String, lo: Int, hi: Int)] {
        var out: [(type: String, lo: Int, hi: Int)] = [], i = lo
        while i + 8 <= hi {
            var len = Int(be32(b, i)), head = 8
            if len == 1 { len = Int(clamping: be64(b, i + 8)); head = 16 } else if len == 0 { len = hi - i }
            guard len >= head, i + len <= hi else { break }
            out.append((fourcc(b, i + 4), i + head, i + len)); i += len
        }
        return out
    }
}
