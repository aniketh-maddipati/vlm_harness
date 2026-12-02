import XCTest
@testable import Lumina

/// The Reel's render plan (`SkimRenderPlan`): what the page sends read and checked, the file's name, the rate and size the
/// reel is rendered at, and where a clip sits in its frame.
final class SkimRenderPlanTests: XCTestCase {
    typealias P = SkimRenderPlan

    private func cube(_ n: Int) -> [String: Any] { ["n": n, "d": (0..<(n * n * n * 3)).map { _ in 0.5 }] }

    func testAPlanIsReadWithItsCubesAndVolumes() {
        let p = P.plan(["name": "Day 1", "shots": [["path": "a/C0001.MP4", "a": 1.5, "len": 2.25, "cube": 0], ["path": "IMG_1.MOV", "a": 0, "len": 1]],
                        "cubes": [cube(3)], "clipGain": [["t": 2, "v": 1], ["t": 0, "v": 0.5], ["t": 99, "v": 9]], "musicGain": [["t": 0, "v": 0.9]], "musicFrom": 3])!
        XCTAssertEqual(p.name, "Day 1 reel.mov")
        XCTAssertEqual(p.shots, [.init(path: "a/C0001.MP4", from: 1.5, length: 2.25, cube: 0), .init(path: "IMG_1.MOV", from: 0, length: 1, cube: nil)])
        XCTAssertEqual(p.length, 3.25)
        XCTAssertEqual(p.cubes.first?.size, 3); XCTAssertEqual(p.cubes.first?.data.count, 81)
        XCTAssertEqual(p.clipGain.map(\.t), [0, 2, 3.25], "sorted, and kept inside the reel")
        XCTAssertEqual(p.clipGain.last?.v, 2, "louder than twice is not taken")
        XCTAssertEqual(p.musicFrom, 3)
    }

    func testWhatIsNotAReelIsRefused() {
        XCTAssertNil(P.plan([:]))
        XCTAssertNil(P.plan(["shots": []]))
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 0.01]]]), "too short")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": -1, "len": 1]]]))
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 1, "cube": 0]]]), "a cube that isn't there")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 1]], "cubes": [["n": 3, "d": [0.5]]]]), "a cube of the wrong size")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 5 * 3600]]]), "longer than four hours")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 1]], "clipGain": "loud"]))
    }

    func testAShotGradedInsideItsShapeAndAPatchOverIt() {
        let o: [String: Any] = ["shots": [["path": "a.mp4", "a": 0, "len": 2, "cube": 0, "inside": 1, "matte": "trk|1", "grow": 0.01, "soft": 9, "patch": "/Save/a patch.mov"]], "cubes": [cube(2), cube(2)]]
        let s = P.plan(o)!.shots[0]
        XCTAssertEqual(s.cube, 0); XCTAssertEqual(s.inside, 1); XCTAssertEqual(s.matte, "trk|1"); XCTAssertEqual(s.patch, "/Save/a patch.mov")
        XCTAssertEqual(s.grow, 0.01); XCTAssertEqual(s.soft, SkimFollow.maxSoft, "the edge is cut to its limits, as the matte's is")
        let plain = P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 2]]])!.shots[0]
        XCTAssertNil(plain.inside); XCTAssertNil(plain.matte); XCTAssertNil(plain.patch); XCTAssertEqual(plain.grow, 0); XCTAssertEqual(plain.soft, 0)
        // inside needs its track and the track its cube; a patch is a .mov by a path
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 2, "inside": 0]], "cubes": [cube(2)]]), "an inside cube with no track")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 2, "matte": "t"]]]), "a track with no inside cube")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 2, "inside": 3, "matte": "t"]], "cubes": [cube(2)]]), "an inside cube that isn't there")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 2, "inside": 0, "matte": ""]], "cubes": [cube(2)]]), "an empty track id")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 2, "patch": "x.mp4"]]]), "a patch that is not a .mov")
        XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 2, "patch": 7]]]))
    }

    func testTheMaskOfAFrameComesFromTheNearestFollowedFrameThatHasTheShape() {
        let sq: [[LookMasks.Point]] = [[.init(x: 0.2, y: 0.2), .init(x: 0.6, y: 0.2), .init(x: 0.6, y: 0.6), .init(x: 0.2, y: 0.6)]]
        let s = [SkimFollow.Sample(t: 0, outline: sq), .init(t: 1, outline: []), .init(t: 2, outline: sq)]
        XCTAssertEqual(P.matteAt(0.2, in: s), 0); XCTAssertNil(P.matteAt(0.6, in: s), "nearest the frame where the shape is gone: no inside")
        XCTAssertEqual(P.matteAt(1.7, in: s), 2); XCTAssertEqual(P.matteAt(9, in: s), 2); XCTAssertEqual(P.matteAt(-1, in: s), 0)
        XCTAssertNil(P.matteAt(1, in: []))
        XCTAssertTrue(P.maskSize(width: 3840, height: 2160) == (960, 540)); XCTAssertTrue(P.maskSize(width: 640, height: 360) == (640, 360), "never larger than the frame")
        XCTAssertTrue(P.maskSize(width: 1080, height: 1917) == (540, 960), "even sides")
    }

    func testTheFileNameIsSafe() {
        XCTAssertEqual(P.fileName("a/b:c"), "a b c reel.mov")
        XCTAssertEqual(P.fileName(""), "Lumina reel.mov")
        XCTAssertEqual(P.fileName("..hidden"), "hidden reel.mov")
        XCTAssertEqual(P.fileName(String(repeating: "x", count: 200)).count, 80 + " reel.mov".count)
    }

    func testRateSizeAndFit() {
        XCTAssertEqual(P.rate([(29.97, 10), (59.94, 4), (23.976, 3)]), 29.97, accuracy: 1e-9)
        XCTAssertTrue(P.frameLength(29.97) == (1001, 30000)); XCTAssertTrue(P.frameLength(23.976) == (1001, 24000)); XCTAssertTrue(P.frameLength(25) == (1, 25))
        XCTAssertTrue(P.size([(1920, 1080), (3840, 2160), (1080, 1920)]) == (3840, 2160), "the largest landscape clip")
        XCTAssertTrue(P.size([(1080, 1920)]) == (1080, 1920), "all portrait: portrait")
        let f = P.fit(w: 1080, h: 1920, W: 3840, H: 2160)
        XCTAssertEqual(f.scale, 1.125); XCTAssertEqual(f.x, (3840 - 1215) / 2); XCTAssertEqual(f.y, 0)
    }
}
