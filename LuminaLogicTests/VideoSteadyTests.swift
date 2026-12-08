import XCTest
import CoreImage
@testable import Lumina

/// Steady's maths (`VideoSteady`) on synthetic camera paths: the similarity algebra, the fit from a homography, the
/// zoom a correction needs, the plan (Calm keeps a pan and takes shake out, Locked holds still, the crop budget is never
/// passed, unread motion is drawn as shot), the metrics, the track's text, and the render plan's `steady`.
final class VideoSteadyTests: XCTestCase {
    typealias Sim = VideoSteady.Sim

    func close(_ a: Sim, _ b: Sim, _ eps: Double = 1e-9, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(a.a, b.a, accuracy: eps, file: file, line: line); XCTAssertEqual(a.b, b.b, accuracy: eps, file: file, line: line)
        XCTAssertEqual(a.tx, b.tx, accuracy: eps, file: file, line: line); XCTAssertEqual(a.ty, b.ty, accuracy: eps, file: file, line: line)
    }

    func testAlgebra() {
        let p = Sim(x: 0.03, y: -0.01, turn: 0.02, logScale: 0.01), q = Sim(x: -0.02, y: 0.04, turn: -0.03, logScale: 0)
        close(p * p.inverse, .identity)
        close(p.inverse * p, .identity)
        let pt = (x: 0.2, y: -0.1)
        let a = (p * q).apply(pt), b = p.apply(q.apply(pt))
        XCTAssertEqual(a.x, b.x, accuracy: 1e-12); XCTAssertEqual(a.y, b.y, accuracy: 1e-12)
        XCTAssertEqual(p.turn, 0.02, accuracy: 1e-12); XCTAssertEqual(p.logScale, 0.01, accuracy: 1e-12)
    }

    func testPixelsMatchTheCentredForm() {
        // a point in pixels of a 1920 × 1080 frame, through `pixels`, lands where the centred form sends it
        let s = Sim(x: 0.05, y: 0.02, turn: 0.03, logScale: 0.02), w = 1920.0, h = 1080.0
        let m = s.pixels(width: w, height: h), p = (x: 300.0, y: 800.0)
        let q = (x: m.a * p.x + m.c * p.y + m.tx, y: m.b * p.x + m.d * p.y + m.ty)
        let u = s.apply(((p.x - w / 2) / w, (p.y - h / 2) / w))
        XCTAssertEqual(q.x, u.x * w + w / 2, accuracy: 1e-9); XCTAssertEqual(q.y, u.y * w + h / 2, accuracy: 1e-9)
    }

    func testSimilarityFromAHomography() {
        // a homography that is a similarity in pixels comes back as itself in the centred width units
        let s = Sim(x: 0.01, y: -0.02, turn: 0.015, logScale: 0), w = 480.0, h = 270.0, m = s.pixels(width: w, height: h)
        let H = [m.a, m.c, m.tx, m.b, m.d, m.ty, 0, 0, 1]
        close(VideoSteady.similarity(homography: H, width: w, height: h)!, s, 1e-9)
    }

    func testChooseFallsBackToTheShift() {
        let good = Sim(x: 0.01, y: 0, turn: 0.01, logScale: 0.02)
        XCTAssertEqual(VideoSteady.choose(homography: good, shift: (0.012, 0))!.scale, 1, accuracy: 1e-12, "scale is never kept")
        XCTAssertEqual(VideoSteady.choose(homography: good, shift: (0.012, 0))!.turn, 0.01, accuracy: 1e-12)
        let wild = Sim(x: 0.01, y: 0, turn: 0.2, logScale: 0)
        close(VideoSteady.choose(homography: wild, shift: (0.01, 0.002))!, Sim(tx: 0.01, ty: 0.002), 1e-12)
        XCTAssertEqual(VideoSteady.choose(homography: good, shift: (0.05, 0))!.turn, 0, "a homography whose shift disagrees is not trusted")
        XCTAssertNil(VideoSteady.choose(homography: nil, shift: nil))
        XCTAssertNil(VideoSteady.choose(homography: nil, shift: (0.5, 0)), "a jump is no motion")
    }

    func testZoomNeeded() {
        XCTAssertEqual(VideoSteady.zoomNeeded(.identity, aspect: 9.0 / 16), 1)
        // a shift of 5 % of the width needs the view shrunk so 5 % fits on that side: z = 1 / (1 − 2·0.05)
        XCTAssertEqual(VideoSteady.zoomNeeded(Sim(tx: 0.05), aspect: 9.0 / 16), 1 / 0.9, accuracy: 1e-6)
        // a turn needs zoom too (16:9: about 3 % for a degree)
        let z = VideoSteady.zoomNeeded(Sim(x: 0, y: 0, turn: .pi / 180, logScale: 0), aspect: 9.0 / 16)
        XCTAssertGreaterThan(z, 1.02); XCTAssertLessThan(z, 1.04)
    }

    /// A clip: a steady pan of `pan` widths a second, a sway, and seeded shake, at `fps`.
    func track(seconds: Double = 8, fps: Double = 24, pan: Double = 0.05, shake: Double = 0.004, turnShake: Double = 0.002, seed: UInt64 = 7, unread: Set<Int> = []) -> VideoSteady.Track {
        var rng = seed
        func noise() -> Double { rng = rng &* 6364136223846793005 &+ 1442695040888963407; return Double(rng >> 11) / Double(1 << 53) * 2 - 1 }
        let n = Int(seconds * fps)
        var poses: [Sim] = [], times: [Double] = [], motions: [Sim?] = []
        for i in 0..<n {
            let t = Double(i) / fps
            poses.append(Sim(x: pan * t + 0.01 * sin(2 * .pi * 1.8 * t) + shake * noise(), y: 0.008 * sin(2 * .pi * 0.9 * t) + shake * noise(), turn: turnShake * noise(), logScale: 0))
            times.append(t)
            // pose i takes frame i's points to the first frame's: motion i = pose(i−1)⁻¹ ∘ pose(i)
            motions.append(i == 0 || unread.contains(i) ? nil : poses[i - 1].inverse * poses[i])
        }
        return VideoSteady.Track(width: 480, height: 270, fps: fps, times: times, motions: motions)
    }

    func testCalmKeepsThePanAndTakesShakeOut() throws {
        let t = track()
        let plan = try XCTUnwrap(VideoSteady.plan(t, from: 0, to: 8, mode: .calm))
        XCTAssertEqual(plan.corrections.count, t.times.count)
        XCTAssertLessThanOrEqual(plan.zoom, VideoSteady.Mode.calm.maxZoom + 1e-9)
        let before = VideoSteady.jitter(Array(t.motions.dropFirst().map { $0! }), fps: 24)
        let after = VideoSteady.jitter(VideoSteady.steadyMotions(t, plan, from: 0, to: 8), fps: 24)
        XCTAssertLessThan(after.shift, before.shift * 0.5, "Calm takes at least half the shake out (\(before.shift) → \(after.shift))")
        XCTAssertLessThan(after.turn, before.turn * 0.5)
        // the pan stays: the view still moves about pan · 8 s over the shot
        let total = VideoSteady.steadyMotions(t, plan, from: 0, to: 8).reduce(0) { $0 + $1.tx }
        XCTAssertEqual(total, 0.05 * 8 * (190.0 / 192), accuracy: 0.06)
    }

    func testTheBudgetIsNeverPassed() throws {
        let t = track(shake: 0.03, turnShake: 0.01)   // far more shake than 13 % of crop can hold
        for mode in [VideoSteady.Mode.calm, .locked] {
            let plan = try XCTUnwrap(VideoSteady.plan(t, from: 0, to: 8, mode: mode))
            XCTAssertLessThan(plan.kept, 1, "\(mode) had to cut corrections back")
            for c in plan.corrections { XCTAssertLessThanOrEqual(VideoSteady.zoomNeeded(c, aspect: t.aspect), mode.maxZoom + 1e-6) }
            XCTAssertLessThanOrEqual(plan.zoom, mode.maxZoom + 1e-9)
        }
    }

    func testAShotTooWildToSteadyIsDrawnAsShot() throws {
        // a run: shake far past what the crop can hold; zooming in would only magnify it
        let t = track(shake: 0.1, turnShake: 0.04)
        for mode in [VideoSteady.Mode.calm, .locked] {
            let plan = try XCTUnwrap(VideoSteady.plan(t, from: 0, to: 8, mode: mode))
            XCTAssertFalse(plan.helps, "\(mode)")
            XCTAssertEqual(plan.zoom, 1); XCTAssertEqual(plan.crop, 0)
            for c in plan.corrections { close(c, .identity, 1e-12) }
        }
        XCTAssertTrue(try XCTUnwrap(VideoSteady.plan(track(), from: 0, to: 8, mode: .calm)).helps)
    }

    /// The forecast: a plan says the shot's shake as shot and as it would be seen steadied, before anyone turns Steady on.
    func testAPlanForecastsTheShakeBeforeAndAfter() throws {
        let t = track()
        let calm = try XCTUnwrap(VideoSteady.plan(t, from: 0, to: 8, mode: .calm))
        XCTAssertEqual(calm.before, VideoSteady.shakeScore(Array(t.motions.dropFirst().map { $0! }), fps: 24), accuracy: 1e-9, "before is the shot's own shake")
        XCTAssertEqual(calm.after, VideoSteady.shakeScore(VideoSteady.steadyMotions(t, calm, from: 0, to: 8), fps: 24) * calm.zoom, accuracy: 1e-9, "after is what is seen: the shake left, magnified by the zoom")
        XCTAssertLessThanOrEqual(calm.after, VideoSteady.helpsBelow * calm.before)
        // a run: nothing to gain, so the forecast is the shot as shot
        let wild = try XCTUnwrap(VideoSteady.plan(track(shake: 0.1, turnShake: 0.04), from: 0, to: 8, mode: .calm))
        XCTAssertFalse(wild.helps); XCTAssertGreaterThan(wild.before, calm.before); XCTAssertEqual(wild.after, wild.before)
    }

    func testLockedHoldsStill() throws {
        let t = track(pan: 0, shake: 0.003, turnShake: 0.001)
        let plan = try XCTUnwrap(VideoSteady.plan(t, from: 0, to: 8, mode: .locked))
        let after = VideoSteady.steadyMotions(t, plan, from: 0, to: 8)
        let drift = after.map { ($0.tx * $0.tx + $0.ty * $0.ty).squareRoot() }.max() ?? 1
        XCTAssertLessThan(drift, 1e-6, "with the budget never reached, a locked view does not move at all")
        XCTAssertEqual(plan.kept, 1, accuracy: 1e-9)
    }

    func testUnreadMotionIsDrawnAsShot() throws {
        let t = track(unread: Set(80..<100))
        let plan = try XCTUnwrap(VideoSteady.plan(t, from: 0, to: 8, mode: .calm))
        close(plan.corrections[90], .identity, 1e-12)
        XCTAssertEqual(plan.unread, 20.0 / 192, accuracy: 1e-9)
    }

    func testOffAndShortShotsHaveNoPlan() {
        let t = track()
        XCTAssertNil(VideoSteady.plan(t, from: 0, to: 8, mode: .off))
        XCTAssertNil(VideoSteady.plan(t, from: 1, to: 1.05, mode: .calm))
    }

    func testATrimMakesItsOwnPlan() throws {
        let t = track()
        let a = try XCTUnwrap(VideoSteady.plan(t, from: 0, to: 8, mode: .calm)), b = try XCTUnwrap(VideoSteady.plan(t, from: 2, to: 6, mode: .calm))
        XCTAssertEqual(b.times.first!, 2, accuracy: 1 / 48.0)
        XCTAssertEqual(b.times.count, 96)
        XCTAssertNotEqual(a.warp(at: 3), b.warp(at: 3))
    }

    func testWarpPicksTheNearestFrame() throws {
        let plan = try XCTUnwrap(VideoSteady.plan(track(), from: 0, to: 8, mode: .calm))
        let z = Sim(a: plan.zoom)
        close(plan.warp(at: 1.0 + 0.4 / 24), z * plan.corrections[24])
        close(plan.warp(at: 1.0 + 0.6 / 24), z * plan.corrections[25])
        close(plan.warp(at: -3), z * plan.corrections[0])
        close(plan.warp(at: 99), z * plan.corrections.last!)
    }

    func testTheCanvasWarpIsTheSamePictureAfterTheFitAndTurned() throws {
        let plan = try XCTUnwrap(VideoSteady.plan(track(), from: 0, to: 8, mode: .calm))
        let w: CGFloat = 1920, h: CGFloat = 1080, s: CGFloat = 0.25
        let m = VideoSteadyWarp.transform(plan, at: 3, width: w, height: h)
        // fit then warp (scaled) = warp then fit, at every point
        let F = CGAffineTransform(scaleX: s, y: s), p = CGPoint(x: 300, y: 800)
        let a = p.applying(m).applying(F), b = p.applying(F).applying(VideoSteadyWarp.scaled(m, by: s))
        XCTAssertEqual(a.x, b.x, accuracy: 1e-9); XCTAssertEqual(a.y, b.y, accuracy: 1e-9)
        // a frame shown turned: turn then the turned warp = warp then turn
        let img = CIImage(color: .red).cropped(to: CGRect(x: 0, y: 0, width: w, height: h))
        let o = img.orientationTransform(for: .right)
        let mt = VideoSteadyWarp.transform(plan, at: 3, width: w, height: h, orientation: .right, image: img)
        let c = p.applying(m).applying(o), d = p.applying(o).applying(mt)
        XCTAssertEqual(c.x, d.x, accuracy: 1e-6); XCTAssertEqual(c.y, d.y, accuracy: 1e-6)
    }

    func testStabilityScores() {
        // a smooth pan scores near 1; the same pan with shake scores lower
        let smooth = (0..<200).map { _ in Sim(tx: 0.01) }
        var rng: UInt64 = 3
        let shaky = (0..<200).map { _ -> Sim in rng = rng &* 6364136223846793005 &+ 1; return Sim(tx: 0.01 + 0.02 * (Double(rng >> 11) / Double(1 << 53) - 0.5)) }
        XCTAssertGreaterThan(VideoSteady.stability(smooth).t, 0.85)  // a ramp leaks a little energy past the 5th bin
        XCTAssertLessThan(VideoSteady.stability(shaky).t, VideoSteady.stability(smooth).t)
        XCTAssertEqual(VideoSteady.cropDistort([Sim(a: 1.25)]).cropping, 0.8, accuracy: 1e-12)
        XCTAssertEqual(VideoSteady.cropDistort([Sim(a: 1.25)]).distortion, 1)
    }

    func testTrackText() throws {
        let t = track(seconds: 1, unread: [5])
        let back = try XCTUnwrap(VideoSteady.Track.parse(t.text))
        XCTAssertEqual(back.times, t.times); XCTAssertEqual(back.motions, t.motions); XCTAssertEqual(back.width, 480)
        XCTAssertNil(VideoSteady.Track.parse("steady v:1 w:480 h:270 fps:24\n0 -\n"), "an older track is read again")
        XCTAssertNil(VideoSteady.Track.parse("not a track"))
    }

    func testRenderPlanSteady() throws {
        let body: [String: Any] = ["shots": [["path": "C0018.MP4", "a": 1, "len": 2, "steady": "calm"], ["path": "C0019.MP4", "a": 0, "len": 2, "steady": "off"],
                                             ["path": "C0020.MP4", "a": 0, "len": 2]]]
        let p = try XCTUnwrap(SkimRenderPlan.plan(body))
        XCTAssertEqual(p.shots.map(\.steady), ["calm", nil, nil])
        XCTAssertNil(SkimRenderPlan.plan(["shots": [["path": "a.MP4", "a": 0, "len": 2, "steady": "wobbly"]]]))
    }

    func testCutStatementSteady() throws {
        let c = try CutStatement.parse("cut v:1\nshot id:s1 clip:C0018.MP4 in:2 out:9.5 steady:calm\n").get()
        XCTAssertEqual(c.shots.first?.steady, "calm")
        XCTAssertEqual(VideoSteady.Mode(token: c.shots.first?.steady), .calm)
    }
}
