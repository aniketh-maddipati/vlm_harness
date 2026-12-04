import CoreImage
import XCTest
@testable import Lumina

/// The video bases (`LookMath.videoBase`): each camera's code values into the look's working space.
/// Monotonic on a code ramp, grey stays grey, Exposure 1 is ×2 of scene light on every base, Rec.709 is
/// as shot at 0, and the Metal kernel (`lookVideoBase`) equals the scalar maths. The numpy copy
/// (`Tools/parity/lookmath.py`, `video_base`) is held to both by `lumina-render ramp` + `lookmath.py --check`.
final class VideoBaseTests: XCTestCase {
    private let codes: [Double] = (0...200).map { Double($0) / 200 }

    func testMonotonicAndGreyStaysGrey() {
        for base in LookMath.VideoBase.allCases {
            for ev in [-3.0, -1, 0, 1, 2.5] {
                var last = -Double.infinity
                for v in codes {
                    let o = LookMath.videoBase(.gray(v), base, ev: ev)
                    XCTAssertTrue(o.isNeutral(tolerance: 1e-9), "\(base) ev \(ev) code \(v): \(o)")
                    XCTAssertTrue(o.g.isFinite && o.g >= last - 1e-12, "\(base) ev \(ev) code \(v): \(o.g) after \(last)")
                    last = o.g
                }
            }
        }
    }

    /// Exposure is a gain on scene light: +1 doubles the scene value the tone map reads, on every base.
    func testOneStopIsTimesTwoOfSceneLight() {
        for v in stride(from: 0.2, through: 0.6, by: 0.05) {
            let s3 = LookMath.slog3ToLinear(v)
            XCTAssertEqual(LookMath.videoBase(.gray(v), .slog3, ev: 1).g, LookMath.videoToneMap(2 * s3), accuracy: 1e-9)
            let h = LookMath.hlgToLinear(LookMath.narrowRange(v)) * LookMath.hlgGreyScale
            XCTAssertEqual(LookMath.videoBase(.gray(v), .hlg, ev: 1).g, LookMath.videoToneMap(2 * h), accuracy: 1e-9)
            let r = LookMath.rec709Decode(LookMath.narrowRange(v))
            XCTAssertEqual(LookMath.videoBase(.gray(v), .rec709, ev: 1).g, LookMath.srgbDecode(LookMath.rec709Encode(2 * r)), accuracy: 1e-9)
        }
        // The published anchors: S-Log3 code 420 and BT.2408's HLG 0.38 are 18 % grey; Rec.709 grey is 0.409.
        XCTAssertEqual(LookMath.slog3ToLinear(420.0 / 1023), 0.18, accuracy: 1e-9)
        XCTAssertEqual(LookMath.hlgToLinear(0.38) * LookMath.hlgGreyScale, 0.18, accuracy: 1e-9)
        XCTAssertEqual(LookMath.rec709Encode(0.18), 0.409, accuracy: 1e-3)
        XCTAssertEqual(LookMath.linearToSlog3(LookMath.slog3ToLinear(0.7)), 0.7, accuracy: 1e-9)
        XCTAssertEqual(LookMath.rec709Decode(LookMath.rec709Encode(0.5)), 0.5, accuracy: 1e-9)
    }

    /// At Exposure 0 a Rec.709 clip is shown as shot (its signal, sRGB-decoded); the gamut matrices keep white white.
    func testRec709AsShotAndMatricesKeepWhite() {
        for v in codes {
            let e = LookMath.narrowRange(v)
            XCTAssertEqual(LookMath.videoBase(.gray(v), .rec709).g, LookMath.srgbDecode(e), accuracy: 1e-9)
        }
        for m in [LookMath.sGamut3CineTo709, LookMath.bt2020To709] {
            for row in m { XCTAssertEqual(row.reduce(0, +), 1, accuracy: 1e-9) }
        }
        XCTAssertEqual(LookMath.videoTone.count, 33)
        XCTAssertEqual(LookMath.videoTone.first, 0)
        XCTAssertEqual(LookMath.videoTone.last, 1)
    }

    func testProfileToBase() {
        XCTAssertEqual(VideoPolicy.lookBase(.slog3SGamut3Cine), .slog3)
        XCTAssertEqual(VideoPolicy.lookBase(.hlg), .hlg)
        XCTAssertEqual(VideoPolicy.lookBase(.display), .rec709)
        XCTAssertNil(VideoPolicy.lookBase(.slog2SGamut3))
        XCTAssertNil(VideoPolicy.lookBase(.unknown))
    }

    /// The Metal kernel equals the scalar maths on flat patches, every base, both signs of Exposure.
    func testKernelEqualsLookMath() throws {
        let pipe = try LookPipeline(rules: try LookTestRules.load())
        let colours: [LookMath.RGB] = [.gray(0), .gray(0.06), .gray(0.41), .gray(0.6), .gray(0.95), .gray(1),
                                       LookMath.RGB(r: 0.55, g: 0.42, b: 0.38), LookMath.RGB(r: 0.30, g: 0.45, b: 0.60), LookMath.RGB(r: 0.62, g: 0.58, b: 0.20)]
        for base in LookMath.VideoBase.allCases {
            for ev in [0.0, 1, -2] {
                for c in colours {
                    let img = try XCTUnwrap(pipe.videoBase(pipe.flat(c, size: 16).image, base: base, ev: ev), "lookVideoBase compiles")
                    let got = pipe.pixel(img, x: 8, y: 8), want = LookMath.videoBase(c, base, ev: ev)
                    for (g, w) in [(got.r, want.r), (got.g, want.g), (got.b, want.b)] {
                        XCTAssertEqual(g, w, accuracy: max(1e-4, 1e-3 * abs(w)), "\(base) ev \(ev) \(c): graph \(got) vs maths \(want)")
                    }
                }
            }
        }
    }
}
