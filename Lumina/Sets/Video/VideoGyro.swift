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
    /// and about its centre (roll), and its sign. Measured on the a7S III against Vision's registration of the same frames
    /// (`Tools/video-steady` `gyro`).
    struct Axes: Equatable, Sendable {
        var yaw: (axis: Int, sign: Double)
        var pitch: (axis: Int, sign: Double)
        var roll: (axis: Int, sign: Double)
        static func == (l: Axes, r: Axes) -> Bool {
            l.yaw.axis == r.yaw.axis && l.yaw.sign == r.yaw.sign && l.pitch.axis == r.pitch.axis && l.pitch.sign == r.pitch.sign
                && l.roll.axis == r.roll.axis && l.roll.sign == r.roll.sign
        }
        static let sony = Axes(yaw: (1, 1), pitch: (0, 1), roll: (2, 1))
    }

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
            let f = focalWidths(focal35: f35, aspect: r), t = d[i]
            return VideoSteady.Sim(x: axes.yaw.sign * f * t[axes.yaw.axis], y: axes.pitch.sign * f * t[axes.pitch.axis],
                                   turn: axes.roll.sign * t[axes.roll.axis], logScale: 0)
        }
    }
}
