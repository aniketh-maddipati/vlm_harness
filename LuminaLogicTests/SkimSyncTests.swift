import XCTest
@testable import Lumina

/// Sound sync (`SkimSync`): two recordings of the same claps, one later, quieter, noisier and through a duller
/// microphone, found to a fraction of a frame; recordings with nothing in common found unsure.
final class SkimSyncTests: XCTestCase {
    typealias S = SkimSync
    private let rate = SkimTracks.audioRate

    /// `secs` of quiet noise with a short burst (a clap) at each time in `claps`.
    private func room(_ secs: Double, claps: [Double], gain: Float = 1, noise: Float = 0.002, dull: Bool = false, seed: UInt64) -> [Float] {
        var s = seed
        func rnd() -> Float { s = s &* 6364136223846793005 &+ 1442695040888963407; return Float(Int64(bitPattern: s >> 11) % 2000) / 1000 - 1 }
        var x = (0..<Int(secs * rate)).map { _ in rnd() * noise }
        var c = seed &+ 99
        for t in claps {
            let i0 = Int(t * rate)
            for k in 0..<Int(0.04 * rate) where i0 + k < x.count {
                c = c &* 2862933555777941757 &+ 3037000493
                x[i0 + k] += gain * 0.5 * Float(Int64(bitPattern: c >> 11) % 2000) / 1000 * exp(-Float(k) / Float(0.008 * rate))
            }
        }
        if dull { var y: Float = 0; for i in x.indices { y += 0.3 * (x[i] - y); x[i] = y } }
        return x
    }

    private func onsets(_ x: [Float]) -> [Float] {
        var e = S.Envelope(audioRate: rate)
        // in uneven pieces, as the reader hands them
        var i = 0, n = 777
        while i < x.count { let j = min(x.count, i + n); x[i..<j].withContiguousStorageIfAvailable { e.feed($0) }; i = j; n = n == 777 ? 1024 : 777 }
        return e.onsets
    }

    /// Claps at uneven times over `secs`, the same scene for both clips.
    private func claps(_ secs: Double) -> [Double] {
        var t = 0.7, out = [Double](), k = 0.0
        while t < secs { out.append(t); k += 1; t += 0.9 + (k * 0.618).truncatingRemainder(dividingBy: 1) * 1.7 }
        return out
    }

    func testTheEnvelopeIsAHundredASecondAndRisesOnAClap() {
        let o = onsets(room(3, claps: [1.5], seed: 1))
        XCTAssertEqual(o.count, 300)
        let peak = o.indices.max { o[$0] < o[$1] }!
        XCTAssertEqual(Double(peak) / S.rate, 1.5, accuracy: 0.02)
    }

    func testALaterCameraIsFoundToAFractionOfAFrame() {
        // The scene runs 40 s. The phone starts at its 0; the camera starts 7.237 s in, records 25 s, quieter, duller and noisier.
        let scene = claps(40), start = 7.237
        let phone = onsets(room(40, claps: scene, seed: 2))
        let cam = onsets(room(25, claps: scene.map { $0 - start }.filter { $0 >= 0 && $0 < 25 }, gain: 0.3, noise: 0.004, dull: true, seed: 3))
        let m = S.match(phone, cam, reach: 30)!
        XCTAssertEqual(m.offset, start, accuracy: 0.012, "within a third of a frame at 30 fps")
        XCTAssertTrue(m.sure, "r \(m.r) margin \(m.margin)")
        // The other way round gives the same answer turned over.
        let back = S.match(cam, phone, reach: 30)!
        XCTAssertEqual(back.offset, -start, accuracy: 0.012)
    }

    func testOutsideTheReachOrWithNothingSharedItIsNotSure() {
        let a = onsets(room(30, claps: claps(30), seed: 4))
        let b = onsets(room(30, claps: claps(30).map { $0 * 0.83 + 0.4 }, seed: 5))
        if let m = S.match(a, b, reach: 10) { XCTAssertFalse(m.sure, "r \(m.r) margin \(m.margin)") }
        // Silence on one side: nothing to say.
        XCTAssertNil(S.match(a, Array(repeating: 0, count: 2000), reach: 10))
        // Too short to share three seconds.
        XCTAssertNil(S.match(a, Array(a.prefix(150)), reach: 10))
    }

    func testTheJSON() {
        XCTAssertEqual(S.json(nil)["ok"] as? Bool, false)
        let j = S.json(S.Match(offset: 1.5, r: 0.8, margin: 0.4))
        XCTAssertEqual(j["sure"] as? Bool, true); XCTAssertEqual(j["offset"] as? Double, 1.5)
        XCTAssertNoThrow(try JSONSerialization.data(withJSONObject: j))
    }
}
