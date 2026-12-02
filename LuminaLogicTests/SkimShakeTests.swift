import XCTest
@testable import Lumina

/// Camera shake, the maths (`SkimShake`): the camera's own movement taken out, what is left per second and for the
/// clip, jumps left out, and what the page is sent.
final class SkimShakeTests: XCTestCase {
    private func shifts(fps: Double, seconds: Double, pan: (Double, Double) = (0, 0), jitter: Double = 0, seed: UInt64 = 7) -> [SkimShake.Shift] {
        var x = seed | 1
        func rnd() -> Double { x ^= x << 13; x ^= x >> 7; x ^= x << 17; return Double(x % 20_000) / 10_000 - 1 }   // −1 … 1
        return (1..<Int(fps * seconds)).map { i in SkimShake.Shift(t: Double(i) / fps, dx: pan.0 + jitter * rnd(), dy: pan.1 + jitter * rnd()) }
    }

    func testASteadyPanIsNoShake() {
        // the camera pans at 2 % of the width a frame (48 % a second at 24p): all pan, nothing left over
        let m = SkimShake.measure(shifts: shifts(fps: 24, seconds: 4, pan: (0.02, 0)), looks: [], fps: 24, dur: 4, frames: 96, capped: false)
        XCTAssertEqual(m.seconds.count, 4)
        XCTAssertEqual(m.shake ?? -1, 0, accuracy: 1e-9)
        XCTAssertEqual(m.pan, 48, accuracy: 0.5)
        XCTAssertFalse(m.shaky)
        XCTAssertEqual(m.seconds[0].n, 23, "the first frame has no shift")
    }

    func testJitterIsShakeWhateverThePan() {
        // the same pan with ±1.5 % of jitter on both axes: the shake is the jitter's RMS, about 1.2 % (two uniform axes)
        let still = SkimShake.measure(shifts: shifts(fps: 24, seconds: 6, jitter: 0.015), looks: [], fps: 24, dur: 6, frames: 144, capped: false)
        let panned = SkimShake.measure(shifts: shifts(fps: 24, seconds: 6, pan: (0.02, 0.005), jitter: 0.015), looks: [], fps: 24, dur: 6, frames: 144, capped: false)
        XCTAssertEqual(still.shake ?? 0, 1.2, accuracy: 0.3)
        XCTAssertEqual(panned.shake ?? 0, still.shake ?? -1, accuracy: 0.1, "the pan is taken out before the shake is read")
        XCTAssertTrue(still.shaky && panned.shaky)
        XCTAssertGreaterThanOrEqual(still.worst ?? 0, still.shake ?? 1)
    }

    func testAJumpIsNotShakeAndTheMedianIgnoresOneBadSecond() {
        var s = shifts(fps: 30, seconds: 5, jitter: 0.002)
        // a cut in second 2: a shift across the whole frame; and a shaky third second
        s[65] = SkimShake.Shift(t: s[65].t, dx: 0.9, dy: 0.1)
        for i in 90..<120 { s[i].dx += (i % 2 == 0 ? 0.03 : -0.03) }
        let m = SkimShake.measure(shifts: s, looks: [], fps: 30, dur: 5, frames: 150, capped: false)
        XCTAssertEqual(m.seconds[2].jumps, 1)
        XCTAssertEqual(m.seconds[2].n, 29)
        XCTAssertLessThan(m.seconds[2].shake ?? 9, 0.5, "the cut is left out, not read as shake")
        XCTAssertGreaterThan(m.seconds[3].shake ?? 0, 2)
        XCTAssertLessThan(m.shake ?? 9, 0.5, "the clip's shake is its median second")
        XCTAssertEqual(m.worst ?? 0, m.seconds[3].shake ?? -1, accuracy: 1e-9)
        XCTAssertFalse(m.shaky)
    }

    func testAWhipPanIsNotShake() {
        // 10 % of the width a frame at 24p is 240 % a second: a whip. Its seconds are measured, the clip has no shake number
        let whip = SkimShake.measure(shifts: shifts(fps: 24, seconds: 3, pan: (0.1, 0), jitter: 0.015), looks: [], fps: 24, dur: 3, frames: 72, capped: false)
        XCTAssertEqual(whip.pan, 240, accuracy: 2)
        XCTAssertFalse(whip.seconds[1].calm)
        XCTAssertNotNil(whip.seconds[1].shake)
        XCTAssertNil(whip.shake); XCTAssertNil(whip.worst); XCTAssertFalse(whip.shaky)
        XCTAssertEqual(whip.json["shake"] as? NSNull, NSNull()); XCTAssertEqual(whip.json["calm"] as? Int, 0)
        // a whip in the middle of a steady clip: the clip's shake is read from the calm seconds around it
        var s = shifts(fps: 24, seconds: 4, jitter: 0.002)
        for i in 24..<48 { s[i].dx += 0.1 }
        let mid = SkimShake.measure(shifts: s, looks: [], fps: 24, dur: 4, frames: 96, capped: false)
        XCTAssertFalse(mid.seconds[1].calm); XCTAssertTrue(mid.seconds[0].calm && mid.seconds[2].calm)
        XCTAssertLessThan(mid.shake ?? 9, 0.5); XCTAssertEqual(mid.json["calm"] as? Int, 3)
    }

    func testAShortLastSecondHasNoShakeOfItsOwn() {
        let m = SkimShake.measure(shifts: shifts(fps: 24, seconds: 2.08, jitter: 0.001), looks: [], fps: 24, dur: 2.08, frames: 50, capped: false)
        XCTAssertEqual(m.seconds.count, 3)
        XCTAssertNil(m.seconds[2].shake)
        XCTAssertEqual(m.seconds[2].n, 1)
        XCTAssertNotNil(m.shake)
    }

    func testLooksLandInTheirSecondAndTheJSONIsCompact() throws {
        let looks = [SkimShake.Look(t: 0.1, sharp: 0.2, luma: 0.4), SkimShake.Look(t: 0.6, sharp: 0.4, luma: 0.2), SkimShake.Look(t: 1.5, sharp: 1, luma: 0.9)]
        let m = SkimShake.measure(shifts: shifts(fps: 24, seconds: 2), looks: looks, fps: 23.976, dur: 2, frames: 48, capped: true)
        XCTAssertEqual(m.seconds[0].sharp ?? 0, 0.3, accuracy: 1e-9)
        XCTAssertEqual(m.seconds[0].luma ?? 0, 0.3, accuracy: 1e-9)
        XCTAssertEqual(m.seconds[1].sharp ?? 0, 1, accuracy: 1e-9)
        let j = m.json, sec = try XCTUnwrap(j["sec"] as? [String: Any])
        XCTAssertEqual(j["capped"] as? Bool, true)
        XCTAssertEqual(j["fps"] as? Double, 23.98)
        XCTAssertEqual((sec["t"] as? [Int]) ?? [], [0, 1])
        XCTAssertEqual((sec["sharp"] as? [Any])?.count, 2)
        XCTAssertTrue(JSONSerialization.isValidJSONObject(j))
        XCTAssertEqual(SkimShake.looks(frame: 0, fps: 24), true)
        XCTAssertEqual((0..<24).filter { SkimShake.looks(frame: $0, fps: 24) }.count, 4)
        XCTAssertEqual((0..<60).filter { SkimShake.looks(frame: $0, fps: 59.94) }.count, 4)
    }

    func testTheProxyAndTheLookOnALumaPlane() {
        XCTAssertEqual(SkimShake.proxySize(width: 3840, height: 2160).map { [$0.width, $0.height] }, [320, 180])
        XCTAssertEqual(SkimShake.proxySize(width: 1080, height: 1920).map { [$0.width, $0.height] }, [180, 320])
        XCTAssertEqual(SkimShake.proxySize(width: 200, height: 100).map { [$0.width, $0.height] }, [200, 100])
        XCTAssertNil(SkimShake.proxySize(width: 0, height: 100))
        // a flat grey frame: no edges, its brightness; a checkerboard: fully sharp
        let flat = [Float](repeating: 0.5, count: 32 * 18)
        let f = SkimShake.look(luma: flat, width: 32, height: 18, t: 1)
        XCTAssertEqual(f?.sharp ?? 1, 0, accuracy: 1e-9); XCTAssertEqual(f?.luma ?? 0, 0.5, accuracy: 1e-9)
        let board: [Float] = (0..<(32 * 18)).map { (i: Int) -> Float in Float((i / 32 + i % 32) % 2) }
        XCTAssertEqual(SkimShake.look(luma: board, width: 32, height: 18, t: 1)?.sharp ?? 0, 1, accuracy: 1e-9)
        XCTAssertNil(SkimShake.look(luma: flat, width: 2, height: 2, t: 0))
    }
}
