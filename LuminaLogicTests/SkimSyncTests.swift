import XCTest
@testable import Lumina

/// Sound sync (`SkimSync`): two recordings of one scene, one later, quieter, noisier, through a duller microphone and
/// on a clock that runs fast, found to a fraction of a frame and believed; recordings with nothing in common, silence
/// and too little overlap refused. The FFT under it (`SkimFFT`) against a plain DFT. The accuracy on real clips' sound
/// is measured by `Tools/videoeval/sound`.
final class SkimSyncTests: XCTestCase {
    typealias S = SkimSync
    private let rate = SkimTracks.audioRate

    private struct Rng {
        var s: UInt64
        mutating func next() -> Float { s = s &* 6364136223846793005 &+ 1442695040888963407; return Float(Int64(bitPattern: s >> 11) % 2000) / 1000 - 1 }
    }

    /// A scene `secs` long: a murmur (noise under a slowly moving level) and claps at uneven times. The same seed is
    /// the same scene.
    private func scene(_ secs: Double, seed: UInt64) -> [Float] {
        var r = Rng(s: seed), x = [Float](repeating: 0, count: Int(secs * rate))
        var level: Float = 0.02
        for i in x.indices {
            if i % 800 == 0 { level = max(0.005, min(0.05, level + 0.01 * r.next())) }
            x[i] = level * r.next()
        }
        var t = 0.7, k = 0.0
        while t < secs {
            let i0 = Int(t * rate)
            for j in 0..<Int(0.04 * rate) where i0 + j < x.count { x[i0 + j] += 0.4 * r.next() * exp(-Float(j) / Float(0.008 * rate)) }
            k += 1; t += 0.9 + (k * 0.618).truncatingRemainder(dividingBy: 1) * 1.7
        }
        return x
    }

    /// What one microphone heard of `x` from `start` for `secs`: its gain, its own noise, duller if asked, its clock
    /// `ppm` fast.
    private func heard(_ x: [Float], from start: Double, secs: Double, gain: Float = 1, noise: Float = 0.003, dull: Bool = false, ppm: Double = 0, seed: UInt64) -> [Float] {
        var r = Rng(s: seed)
        let k = 1 + ppm * 1e-6
        let n = Int(secs * rate)
        var y = (0..<n).map { i -> Float in
            let p = start * rate + Double(i) * k, j = Int(p), f = Float(p - Double(j))
            guard j + 1 < x.count, j >= 0 else { return 0 }
            return gain * (x[j] * (1 - f) + x[j + 1] * f)
        }
        if dull { var z: Float = 0; for i in y.indices { z += 0.3 * (y[i] - z); y[i] = z } }
        for i in y.indices { y[i] += noise * r.next() }
        return y
    }

    private func sound(_ x: [Float]) -> S.Sound {
        var s = S.Sound(audioRate: rate)
        // in uneven pieces, as the reader hands them
        var i = 0, n = 777
        while i < x.count { let j = min(x.count, i + n); x[i..<j].withContiguousStorageIfAvailable { s.feed($0) }; i = j; n = n == 777 ? 1024 : 777 }
        return s
    }

    func testTheFFTIsTheDFT() {
        let n = 64
        let x = (0..<n).map { Float(sin(Double($0) * 0.7) + 0.3 * cos(Double($0) * 2.1)) }, y = (0..<n).map { Float(($0 * 7919) % 13) - 6 }
        var re = x, im = y
        SkimFFT.transform(&re, &im)
        for k in [0, 1, 5, 31, 32, 63] {
            var dr = 0.0, di = 0.0
            for t in 0..<n { let a = -2 * Double.pi * Double(k * t) / Double(n); dr += Double(x[t]) * cos(a) - Double(y[t]) * sin(a); di += Double(x[t]) * sin(a) + Double(y[t]) * cos(a) }
            XCTAssertEqual(Double(re[k]), dr, accuracy: 1e-3); XCTAssertEqual(Double(im[k]), di, accuracy: 1e-3)
        }
        // two real signals from one transform, and back
        let s = x.withUnsafeBufferPointer { a in y.withUnsafeBufferPointer { b in SkimFFT.two(a, b, n: n) } }
        let bx = SkimFFT.real(s.xr, s.xi), by = SkimFFT.real(s.yr, s.yi)
        for t in 0..<n { XCTAssertEqual(bx[t], x[t], accuracy: 1e-4); XCTAssertEqual(by[t], y[t], accuracy: 1e-4) }
        // at twice the rate: every other sample is the signal
        let b2 = SkimFFT.real(s.xr, s.xi, up: 2)
        XCTAssertEqual(b2.count, 2 * n)
        for t in 0..<n { XCTAssertEqual(b2[2 * t], x[t], accuracy: 1e-3) }
    }

    func testTheSoundIsKeptAtFourKilohertzWithItsBands() {
        let s = sound(scene(3, seed: 1))
        XCTAssertEqual(s.seconds, 3, accuracy: 0.01)
        XCTAssertLessThanOrEqual(abs(s.env.count / S.bands - Int(3 * S.envRate)), 8)
    }

    func testALaterCameraIsFoundToAFractionOfAFrame() {
        // The scene runs 20 s. The phone records it all; the camera starts 7.237 s in, records 10 s, quieter, duller,
        // noisier.
        let x = scene(20, seed: 2), start = 7.237
        let phone = sound(heard(x, from: 0, secs: 20, seed: 3))
        let cam = sound(heard(x, from: start, secs: 10, gain: 0.3, noise: 0.006, dull: true, seed: 4))
        let m = S.match(phone, cam, reach: 30)!
        XCTAssertEqual(m.offset, start, accuracy: 0.002, "within a twentieth of a frame")
        XCTAssertTrue(m.sure, "z \(m.z)")
        XCTAssertEqual(m.drift, 0, accuracy: 40)
        // The other way round gives the same answer turned over.
        let back = S.match(cam, phone, reach: 30)!
        XCTAssertEqual(back.offset, -start, accuracy: 0.002)
        XCTAssertTrue(back.sure)
    }

    func testAClockThatRunsFastIsFollowed() {
        // The camera's clock runs 250 ppm fast over 16 s: 4 ms from end to end, several cycles of the band's top. The
        // offset is the one at the middle of the overlap.
        let x = scene(24, seed: 5), start = 4.5, secs = 16.0, ppm = 250.0
        let a = sound(heard(x, from: 0, secs: 24, seed: 6))
        let b = sound(heard(x, from: start, secs: secs, gain: 0.5, noise: 0.005, dull: true, ppm: ppm, seed: 7))
        let m = S.match(a, b, reach: 30)!
        let mid = secs / 2, truth = (start + mid * (1 + ppm * 1e-6)) - mid
        XCTAssertTrue(m.sure, "z \(m.z)")
        XCTAssertEqual(m.offset, truth, accuracy: 0.002)
        XCTAssertEqual(m.drift, ppm, accuracy: 60)
    }

    func testNothingSharedSilenceOrTooLittleIsRefused() {
        let a = sound(heard(scene(16, seed: 8), from: 0, secs: 16, seed: 9))
        let b = sound(heard(scene(16, seed: 10), from: 0, secs: 16, seed: 11))
        if let m = S.match(a, b, reach: 30) { XCTAssertFalse(m.sure, "z \(m.z)") }
        // Silence on one side: nothing to say.
        XCTAssertNil(S.match(a, sound([Float](repeating: 0, count: Int(10 * rate))), reach: 30))
        // Too short to share three seconds.
        XCTAssertNil(S.match(a, sound(heard(scene(16, seed: 8), from: 0, secs: 2, seed: 12)), reach: 30))
    }

    func testTheJSON() {
        XCTAssertEqual(S.json(nil)["ok"] as? Bool, false)
        let j = S.json(S.Match(offset: 1.5, drift: 12, z: 20, second: 3))
        XCTAssertEqual(j["sure"] as? Bool, true); XCTAssertEqual(j["offset"] as? Double, 1.5); XCTAssertEqual(j["drift"] as? Double, 12)
        XCTAssertEqual(S.json(S.Match(offset: 1.5, drift: 0, z: S.sureZ - 0.1, second: 0))["sure"] as? Bool, false)
        XCTAssertNoThrow(try JSONSerialization.data(withJSONObject: j))
    }
}
