import XCTest
@testable import Lumina

/// A clip's signal tracks and spans (`SkimTracks`) on synthetic pictures and sound: the camera named from make, model
/// or sidecar, detail and levels, the motion between two frames to a fraction of a pixel, pan and shake told apart,
/// the runs a clip splits into, the speech band, and the builder end to end.
final class SkimTracksTests: XCTestCase {
    typealias T = SkimTracks

    /// A `w × h` luma plane of smooth blobs (texture to hold on to), moved by (`ox`, `oy`) pixels, fractions allowed.
    private func scene(_ w: Int, _ h: Int, ox: Double = 0, oy: Double = 0, blur: Bool = false) -> [UInt8] {
        var out = [UInt8](repeating: 0, count: w * h)
        for r in 0..<h {
            for c in 0..<w {
                let x = Double(c) - ox, y = Double(r) - oy
                var v = 128 + 50 * sin(x * 0.21) * cos(y * 0.17) + 30 * sin((x + 2 * y) * 0.09)
                if !blur { v += 25 * sin(x * 1.3) * sin(y * 1.1) }
                out[r * w + c] = UInt8(max(0, min(255, v.rounded())))
            }
        }
        return out
    }

    private func with<R>(_ a: [UInt8], _ f: (UnsafeBufferPointer<UInt8>) -> R) -> R { a.withUnsafeBufferPointer(f) }

    func testTheCameraIsNamedFromMakeModelOrSidecar() {
        XCTAssertEqual(T.Camera.from(make: "Apple", model: "iPhone 15 Pro").kind, .phone)
        let sony = T.Camera.from(make: nil, model: "ILCE-7M3")
        XCTAssertEqual(sony.kind, .sony); XCTAssertEqual(sony.make, "Sony"); XCTAssertEqual(sony.key, "sony:ILCE-7M3")
        XCTAssertEqual(T.Camera.from(make: "SONY", model: "ILME-FX3").kind, .sony)
        XCTAssertEqual(T.Camera.from(make: "DJI", model: "Osmo Pocket 3").kind, .other)
        XCTAssertNotEqual(T.Camera.from(make: "Apple", model: "iPhone 15 Pro").key, T.Camera.from(make: "Apple", model: "iPhone 13").key, "two phones are judged apart")
        XCTAssertEqual(T.sidecarModel(#"<Device manufacturer="Sony" modelName="ILCE-7M3" serialNo="1"/>"#), "ILCE-7M3")
        XCTAssertNil(T.sidecarModel(#"<Device modelName="<script>"/>"#))
        XCTAssertNil(T.sidecarModel("no device here"))
    }

    func testDetailIsHigherOnASharpPictureAndLevelsCountTheEnds() {
        let w = 128, h = 72
        let sharp = with(scene(w, h)) { T.sharpness($0, w: w, h: h, stride: w) }!
        let soft = with(scene(w, h, blur: true)) { T.sharpness($0, w: w, h: h, stride: w) }!
        XCTAssertGreaterThan(sharp, soft * 5)
        // Half white, a quarter black.
        var p = [UInt8](repeating: 128, count: w * h)
        for i in 0..<(w * h / 2) { p[i] = 255 }
        for i in (w * h * 3 / 4)..<(w * h) { p[i] = 0 }
        let l = with(p) { T.levels($0, w: w, h: h, stride: w) }!
        XCTAssertEqual(l.clip, 0.5, accuracy: 1e-6); XCTAssertEqual(l.crush, 0.25, accuracy: 1e-6)
        XCTAssertNil(with([UInt8](repeating: 0, count: 4)) { T.sharpness($0, w: 2, h: 2, stride: 2) }, "too small to measure")
    }

    /// The fine and coarse pictures of a frame moved by (`ox`, `oy`) pixels of the fine picture.
    private func pair(ox: Double, oy: Double, w: Int = 256, h: Int = 144) -> (T.Small, T.Small) {
        let k = Double(w) / Double(T.fineWidth)
        let f = with(scene(w, h, ox: ox * k, oy: oy * k)) { T.small($0, w: w, h: h, stride: w, width: T.fineWidth) }!
        return (T.down(f, to: T.coarseWidth)!, f)
    }

    func testMotionIsReadToAFractionOfAPixel() {
        let (c0, f0) = pair(ox: 0, oy: 0)
        for (ox, oy) in [(0.0, 0.0), (3.0, -2.0), (1.4, 0.6), (-7.5, 4.25), (10.0, 0.0)] {
            let (c1, f1) = pair(ox: ox, oy: oy)
            let d = T.shift(coarse: c0, c1, fine: f0, f1)!
            XCTAssertEqual(d.dx, ox, accuracy: 0.3, "dx for \(ox)")
            XCTAssertEqual(d.dy, oy, accuracy: 0.3, "dy for \(oy)")
        }
        // A flat picture gives nothing to hold on to.
        let flat = T.Small(w: 128, h: 72, px: Array(repeating: 90, count: 128 * 72))
        XCTAssertNil(T.shift(coarse: T.down(flat, to: 64)!, T.down(flat, to: 64)!, fine: flat, flat))
    }

    func testPanIsTheSmoothPartAndShakeTheJitter() {
        let fps = 30.0, n = 90, bins = 12, per = fps / T.rate
        // A steady pan of 0.3 frame widths a second.
        let pan = T.panShake(vx: Array(repeating: 0.3, count: n), vy: Array(repeating: 0, count: n), fps: fps, perBin: per, bins: bins)
        XCTAssertEqual(Double(pan.pan[5]!), 0.3, accuracy: 1e-6); XCTAssertEqual(Double(pan.shake[5]!), 0, accuracy: 1e-6)
        // Jitter back and forth around nothing.
        let jit = (0..<n).map { Double?($0 % 2 == 0 ? 0.4 : -0.4) }
        let shake = T.panShake(vx: jit, vy: Array(repeating: 0, count: n), fps: fps, perBin: per, bins: bins)
        XCTAssertLessThan(Double(shake.pan[5]!), 0.05); XCTAssertGreaterThan(Double(shake.shake[5]!), 0.3)
        // Nothing read: nothing said.
        let none = T.panShake(vx: Array(repeating: nil, count: n), vy: Array(repeating: nil, count: n), fps: fps, perBin: per, bins: bins)
        XCTAssertNil(none.pan[3])
    }

    private func tracks(sharp: [Float?], pan: [Float?]? = nil, shake: [Float?]? = nil, model: String = "ILCE-7M3") -> T.Tracks {
        let n = sharp.count
        return T.Tracks(camera: .from(make: nil, model: model), dur: Double(n) / T.rate, fps: 24, sharp: sharp,
                        luma: Array(repeating: 0.5, count: n), clip: Array(repeating: 0, count: n), crush: Array(repeating: 0, count: n),
                        pan: pan ?? Array(repeating: 0, count: n), shake: shake ?? Array(repeating: 0, count: n),
                        loud: Array(repeating: nil, count: n), voice: Array(repeating: nil, count: n))
    }

    func testAClipSplitsIntoRunsAndShortOnesFold() {
        // 2 s steady, 1 s shake, one lone pan sample, 2 s pan, 1 s steady.
        let shake: [Float?] = Array(repeating: 0, count: 16) + Array(repeating: 0.5, count: 8) + Array(repeating: 0, count: 25)
        let pan: [Float?] = Array(repeating: 0, count: 16) + Array(repeating: 0, count: 8) + [0] + Array(repeating: 0.4, count: 16) + Array(repeating: 0, count: 8)
        let t = tracks(sharp: Array(repeating: 100, count: 49), pan: pan, shake: shake)
        let s = T.picture(t, medianSharp: 100)
        XCTAssertEqual(s.map(\.kind), [.steady, .shake, .pan, .steady])
        XCTAssertEqual(s[1].from, 2, accuracy: 1e-9); XCTAssertEqual(s[1].to, 3, accuracy: 1e-9)
        XCTAssertEqual(s.last!.to, t.dur, accuracy: 1e-9)
        // A run under half a second joins the longer neighbour.
        let blip = tracks(sharp: Array(repeating: 100, count: 40), shake: Array(repeating: 0, count: 20) + [0.5, 0.5, 0.5] + Array(repeating: 0, count: 17))
        XCTAssertEqual(T.picture(blip, medianSharp: 100).map(\.kind), [.steady])
    }

    func testSoftIsJudgedAgainstTheCamerasOwnMedian() {
        // A phone reads sharper than the Sony on the same scene; each is judged by its own.
        let phone = tracks(sharp: Array(repeating: 900, count: 20), model: "iPhone 15 Pro")
        var p2 = phone; p2.camera = .from(make: "Apple", model: "iPhone 15 Pro")
        let sony = tracks(sharp: Array(repeating: 200, count: 20))
        let m = T.medianSharp([p2, sony])
        XCTAssertEqual(m["phone:iPhone 15 Pro"], 900); XCTAssertEqual(m["sony:ILCE-7M3"], 200)
        XCTAssertEqual(T.picture(sony, medianSharp: m["sony:ILCE-7M3"]).map(\.kind), [.steady], "not soft beside its own camera")
        XCTAssertEqual(T.picture(sony, medianSharp: 900).map(\.kind), [.soft], "it would be beside the phone's")
        XCTAssertEqual(T.picture(sony, medianSharp: nil).map(\.kind), [.steady], "no median: soft isn't judged")
        // A long blurry clip has one vote, not one per sample.
        let bag = tracks(sharp: Array(repeating: 3, count: 400))
        XCTAssertEqual(T.medianSharp([sony, sony, bag])["sony:ILCE-7M3"], 200)
    }

    func testTheSpeechBandStandsOutOfItsOwnQuiet() {
        // 1 s of low noise, 1 s of a 1 kHz tone (in the speech band), 1 s of low noise, through the builder.
        var b = T.Builder(camera: .from(make: "Apple", model: "iPhone 15 Pro"), fps: 30, dur: 3)
        let r = T.audioRate
        var seed: UInt64 = 7
        func noise() -> Float { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Float(Int64(bitPattern: seed >> 11) % 1000) / 1000 * 0.002 }
        var s = [Float]()
        for i in 0..<Int(3 * r) {
            let t = Double(i) / r
            s.append(noise() + ((1...2).contains(Int(t)) && t < 2 ? Float(0.3 * sin(2 * .pi * 1000 * t)) : 0))
        }
        s.withUnsafeBufferPointer { b.sound($0) }
        let tr = b.finish()
        XCTAssertGreaterThan(tr.voice[12]!, tr.voice[4]! + 30)
        let v = T.sound(tr)
        XCTAssertEqual(v.count, 1)
        XCTAssertEqual(v[0].from, 1, accuracy: 0.13); XCTAssertEqual(v[0].to, 2, accuracy: 0.13)
    }

    func testTheBuilderReadsAPanFromFrames() {
        // 2 s at 24 fps, the picture sliding 1 px of 256 a frame: 24 / 256 ≈ 0.094 frame widths a second.
        let w = 256, h = 144, fps = 24.0
        var b = T.Builder(camera: .from(make: nil, model: "ILCE-7M3"), fps: fps, dur: 2)
        for i in 0..<48 {
            let f = scene(w, h, ox: Double(i))
            f.withUnsafeBufferPointer { b.frame(at: Double(i) / fps, y: $0, w: w, h: h, stride: w) }
        }
        let t = b.finish()
        XCTAssertEqual(t.count, 16)
        XCTAssertNotNil(t.sharp[0]); XCTAssertNotNil(t.luma[15])
        XCTAssertEqual(Double(t.pan[8]!), 24.0 / 256, accuracy: 0.02)
        XCTAssertLessThan(Double(t.shake[8]!), 0.03)
        let j = T.json(t, picture: T.picture(t, medianSharp: nil), sound: [])
        XCTAssertEqual((j["camera"] as? [String: Any])?["key"] as? String, "sony:ILCE-7M3")
        XCTAssertEqual((j["pan"] as? [Any])?.count, 16)
        XCTAssertNoThrow(try JSONSerialization.data(withJSONObject: j))
    }
}
