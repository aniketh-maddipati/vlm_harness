import AVFoundation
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

    /// Speed (2026-12-08): `len` is the shot's time on the reel, `speed` the clip seconds played in each of them.
    func testAShotsSpeed() {
        let p = P.plan(["shots": [["path": "a.mp4", "a": 1, "len": 5, "speed": 0.4], ["path": "b.mp4", "a": 0, "len": 2]]])
        XCTAssertEqual(p?.shots.map(\.speed), [0.4, 1]); XCTAssertEqual(p?.shots.map(\.length), [5, 2], "the time on the reel, not the clip's")
        for bad: Any in [0, 0.05, 10.5, -1, "fast"] { XCTAssertNil(P.plan(["shots": [["path": "a.mp4", "a": 0, "len": 1, "speed": bad]]]), "speed \(bad)") }
        XCTAssertEqual(P.playedRate(fps: 59.94, speed: 0.4), 23.976, accuracy: 1e-9, "every frame once")
        XCTAssertEqual(P.playedRate(fps: 59.94, speed: 0.5), 29.97, accuracy: 1e-9)
        XCTAssertEqual(P.playedRate(fps: 23.976, speed: 0.5), 23.976, "slowed past a film's worth: its own rate")
        XCTAssertEqual(P.playedRate(fps: 23.976, speed: 2), 23.976); XCTAssertEqual(P.playedRate(fps: 59.94, speed: 1), 59.94)
        XCTAssertEqual(P.rate([(P.playedRate(fps: 59.94, speed: 0.4), 15), (23.976, 9), (59.94, 6)]), 23.976, accuracy: 0.001, "slow motion from 59.94 counts with the 24-frame shots")
    }

    /// The render itself at a speed, on a clip made here (2 s at 30 frames a second, frame k a flat grey of k / 59): at half
    /// speed 2 s of reel show the clip's first second; at double speed 1 s of reel shows all of it. `write` reads the
    /// file back and refuses one that is not the reel's length.
    func testAShotRendersAtItsSpeed() async throws {
        let fm = FileManager.default, dir = fm.temporaryDirectory.appendingPathComponent("skim-speed-\(UUID().uuidString)", isDirectory: true)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true); defer { try? fm.removeItem(at: dir) }
        let clip = dir.appendingPathComponent("C0001.mov"); try await greys(at: clip, frames: 60, fps: 30)
        for (speed, len, at, want) in [(0.5, 2.0, 1.8, 0.9), (2.0, 1.0, 0.8, 1.6), (1.0, 2.0, 1.8, 1.8)] {
            let plan = try XCTUnwrap(P.plan(["shots": [["path": "C0001.mov", "a": 0, "len": len, "speed": speed]]]))
            let out = dir.appendingPathComponent("reel-\(speed).mov")
            try await SkimRender.write(plan, urls: [clip], music: nil, to: out, progress: { _ in }, session: { _ in })
            let back = AVURLAsset(url: out), secs = try await back.load(.duration).seconds
            XCTAssertEqual(secs, len, accuracy: 0.1, "speed \(speed): the reel is \(len) s")
            // the grey there says which second of the clip is on screen
            let grey = try await level(of: back, at: at), shown = grey * 59 / 30
            XCTAssertEqual(shown, want, accuracy: 0.25, "speed \(speed): at \(at) s the reel shows the clip's \(want) s (grey \(grey))")
        }
    }

    private func greys(at url: URL, frames: Int, fps: Int32) async throws {
        let w = 320, h = 180
        let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h])
        let attrs: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h]
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: attrs)
        writer.add(input); XCTAssertTrue(writer.startWriting()); writer.startSession(atSourceTime: .zero)
        for k in 0..<frames {
            var made: CVPixelBuffer?
            CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, attrs as CFDictionary, &made)
            let buffer = try XCTUnwrap(made)
            CVPixelBufferLockBaseAddress(buffer, [])
            memset(CVPixelBufferGetBaseAddress(buffer), Int32((Double(k) / Double(frames - 1) * 255).rounded()), CVPixelBufferGetBytesPerRow(buffer) * h)
            CVPixelBufferUnlockBaseAddress(buffer, [])
            var waited = 0
            while !input.isReadyForMoreMediaData, waited < 5000 { try await Task.sleep(nanoseconds: 1_000_000); waited += 1 }
            XCTAssertTrue(adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(k), timescale: fps)), "frame \(k) written")
        }
        input.markAsFinished(); await writer.finishWriting()
        XCTAssertEqual(writer.status, .completed, "\(String(describing: writer.error))")
    }

    /// The mean grey (0…1) of the frame at `t`.
    private func level(of asset: AVAsset, at t: Double) async throws -> Double {
        let gen = AVAssetImageGenerator(asset: asset); gen.requestedTimeToleranceBefore = .zero; gen.requestedTimeToleranceAfter = .zero
        let img = try await gen.image(at: CMTime(seconds: t, preferredTimescale: 600)).image
        var px = [UInt8](repeating: 0, count: 4)
        let ctx = try XCTUnwrap(CGContext(data: &px, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        ctx.interpolationQuality = .medium; ctx.draw(img, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        return Double(px[1]) / 255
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
