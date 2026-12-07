import XCTest
@testable import Lumina

/// SkimSky: the sky held steady through a clip (Lumina/Sets/Video/SkimSky.swift). Synthetic frames only.
final class SkimSkyTests: XCTestCase {
    typealias Plane = LookMasks.Plane

    /// A frame whose sky is every row above `horizon` (rows counted from the top).
    private func sky(_ w: Int, _ h: Int, horizon: Int) -> Plane {
        var p = Plane(width: w, height: h)
        for y in 0..<min(h, max(0, horizon)) { for x in 0..<w { p.values[y * w + x] = 1 } }
        return p
    }

    func testSkyIsDecidedPerHalfSecond() {
        // Every other frame passes the label gate: every frame has sky.
        let alternate: [Double?] = (0..<30).map { $0 % 2 == 0 ? 0.8 : nil }
        XCTAssertEqual(SkimSky.present(gates: alternate, found: [Bool](repeating: true, count: 30)), [Bool](repeating: true, count: 30))
        // One frame in thirty: none.
        let one: [Double?] = (0..<30).map { $0 == 3 ? 0.9 : nil }
        XCTAssertFalse(SkimSky.present(gates: one, found: [Bool](repeating: true, count: 30)).contains(true))
        // The camera pans down from the sky onto water at frame 40: the colour finder still finds "sky" on the water, the label
        // does not. The sky stays until about the pan and is gone after it.
        let pan: [Double?] = (0..<80).map { $0 < 40 ? 0.9 : nil }
        let p = SkimSky.present(gates: pan, found: [Bool](repeating: true, count: 80))
        XCTAssertTrue(p[0..<42].allSatisfy { $0 })
        XCTAssertFalse(p[44...].contains(true))
        // The finder found nothing: no sky whatever the label says.
        XCTAssertFalse(SkimSky.present(gates: [Double?](repeating: 0.9, count: 10), found: [Bool](repeating: false, count: 10)).contains(true))
        // Vision not run: the colour finder decides.
        XCTAssertEqual(SkimSky.present(gates: [Double?](repeating: nil, count: 4), found: [true, true, false, true], visionRan: false), [true, true, true, true])
        XCTAssertEqual(SkimSky.present(gates: [], found: []), [])
    }

    func testFramesWithoutSkyFadeOutInsteadOfJumping() throws {
        let w = 8, h = 8
        let found: [Plane?] = (0..<20).map { _ in sky(w, h, horizon: 4) }
        let present = (0..<20).map { $0 < 10 }
        let ins = SkimSky.inputs(found: found, present: present, width: w, height: h)
        XCTAssertEqual(LookMasks.area(ins[15]!), 0)
        let out = try XCTUnwrap(SkimSky.steady(ins, shifts: [SkimSky.Shift](repeating: .zero, count: 20)))
        XCTAssertEqual(LookMasks.iou(out[2], sky(w, h, horizon: 4)), 1, accuracy: 1e-9)
        XCTAssertEqual(LookMasks.area(out[19]), 0)
        // At the cut the mask is in between for a few frames, not on in one and off in the next.
        let mid = out[9].values[0]
        XCTAssertGreaterThan(mid, 0); XCTAssertLessThan(mid, 1)
    }

    func testTheLastFramesOnWaterLoseTheirSky() throws {
        // The clip ends tilted down onto water: the last four frames fail the label and the finder takes most of the frame.
        // They are inside a half second with sky, so only their disagreement with the frames before tells them apart.
        let w = 10, h = 10, n = 30
        var found: [Plane?] = (0..<n).map { _ in sky(w, h, horizon: 4) }
        for i in 26..<n { found[i] = sky(w, h, horizon: 9) }
        let gates: [Double?] = (0..<n).map { $0 < 26 ? 0.8 : nil }
        let present = SkimSky.present(gates: gates, found: [Bool](repeating: true, count: n))
        XCTAssertTrue(present[n - 1])
        let ins = SkimSky.inputs(found: found, present: present, gates: gates, width: w, height: h)
        XCTAssertEqual(LookMasks.area(ins[n - 1]!), 0)
        let out = try XCTUnwrap(SkimSky.steady(ins, shifts: [SkimSky.Shift](repeating: .zero, count: n)))
        XCTAssertEqual(LookMasks.area(out[n - 1]), 0)
        // One frame whose label failed but whose sky agrees keeps it.
        var one = gates; one[10] = nil
        XCTAssertEqual(LookMasks.iou(SkimSky.inputs(found: found, present: present, gates: one, width: w, height: h)[10]!, sky(w, h, horizon: 4)), 1, accuracy: 1e-9)
    }

    func testAFrameTheFinderMissedGetsItsNeighboursSky() throws {
        let w = 16, h = 12
        var found: [Plane?] = (0..<9).map { _ in sky(w, h, horizon: 5) }
        found[4] = nil
        let out = try XCTUnwrap(SkimSky.steady(found, shifts: [SkimSky.Shift](repeating: .zero, count: 9)))
        XCTAssertEqual(out.count, 9)
        XCTAssertEqual(LookMasks.iou(out[4], sky(w, h, horizon: 5)), 1, accuracy: 1e-9)
        // Every frame missed: nothing to hold.
        XCTAssertNil(SkimSky.steady([nil, nil], shifts: [.zero, .zero]))
    }

    func testAOneFrameWobbleIsHeldStill() throws {
        // The finder's horizon jumps four rows down on every third frame; the scene does not move.
        let w = 20, h = 20
        let found: [Plane?] = (0..<30).map { sky(w, h, horizon: $0 % 3 == 0 ? 12 : 8) }
        let out = try XCTUnwrap(SkimSky.steady(found, shifts: [SkimSky.Shift](repeating: .zero, count: 30)))
        let before = (1..<30).map { SkimSky.flicker(found[$0 - 1]!, found[$0]!) }.reduce(0, +) / 29
        let after = (1..<30).map { SkimSky.flicker(out[$0 - 1], out[$0]) }.reduce(0, +) / 29
        XCTAssertGreaterThan(before, 0.1)
        XCTAssertLessThan(after, 0.01)
        // And it settles where the finder is most of the time.
        XCTAssertGreaterThan(LookMasks.iou(out[15], sky(w, h, horizon: 8)), 0.85)
    }

    func testThePanIsFollowedNotSmeared() throws {
        // The camera tilts: the horizon moves one row down per frame, and the shifts say so. Each steady frame keeps its own
        // horizon instead of the mean of its neighbours'.
        let w = 16, h = 40, n = 15
        let found: [Plane?] = (0..<n).map { sky(w, h, horizon: 10 + $0) }
        let shifts = (0..<n).map { $0 == 0 ? SkimSky.Shift.zero : SkimSky.Shift(dx: 0, dy: 1) }
        let out = try XCTUnwrap(SkimSky.steady(found, shifts: shifts))
        for t in 0..<n { XCTAssertGreaterThan(LookMasks.iou(out[t], found[t]!), 0.95, "frame \(t)") }
        // Without the shifts the same frames are smeared toward the middle.
        let blind = try XCTUnwrap(SkimSky.steady(found, shifts: [SkimSky.Shift](repeating: .zero, count: n)))
        XCTAssertLessThan(LookMasks.iou(blind[0], found[0]!), 0.9)
        // Flicker measured along the motion is zero for a mask that follows the scene.
        XCTAssertEqual(SkimSky.flicker(found[3]!, found[4]!, shift: SkimSky.Shift(dx: 0, dy: 1)), 0, accuracy: 1e-9)
    }

    func testPositionsAndFirm() {
        let p = SkimSky.positions([.zero, SkimSky.Shift(dx: 2, dy: -1), SkimSky.Shift(dx: 1, dy: 0)])
        XCTAssertEqual(p, [.zero, SkimSky.Shift(dx: 2, dy: -1), SkimSky.Shift(dx: 3, dy: -1)])
        XCTAssertEqual(SkimSky.firm(0.2), 0)
        XCTAssertEqual(SkimSky.firm(0.8), 1)
        XCTAssertEqual(SkimSky.firm(0.5), 0.5, accuracy: 1e-6)
    }
}
