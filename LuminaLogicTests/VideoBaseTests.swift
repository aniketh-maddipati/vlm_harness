import CoreImage
import XCTest
@testable import Lumina

/// The video bases (`LookMath.videoBase`): each camera's code values into the look's working space.
/// Monotonic on a code ramp, grey stays grey, Exposure 1 is ×2 of scene light on every base, Rec.709 is
/// as shot at 0, the makers' grey codes land on 0.18, Temperature on scene light neutralises its light, and the Metal kernel (`lookVideoBase`) equals the scalar maths. The numpy copy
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
        // The makers' own 18 % grey codes: Apple Log 0.4883, F-Log 470, F-Log2 400, V-Log 433 (of 1023).
        XCTAssertEqual(LookMath.appleLogToLinear(0.48827), 0.18, accuracy: 2e-4)
        XCTAssertEqual(LookMath.fLogToLinear(470.0 / 1023), 0.18, accuracy: 2e-3)
        XCTAssertEqual(LookMath.fLogToLinear(400.0 / 1023, two: true), 0.18, accuracy: 2e-3)
        XCTAssertEqual(LookMath.vLogToLinear(433.0 / 1023), 0.18, accuracy: 2e-3)
        // Each curve is continuous at its cut (the published constants join).
        let pt = LookMath.appleLogC * pow(LookMath.appleLogRt - LookMath.appleLogR0, 2)
        XCTAssertEqual(LookMath.appleLogToLinear(pt - 1e-9), LookMath.appleLogToLinear(pt + 1e-9), accuracy: 1e-6)
        for two in [false, true] {
            let k = two ? LookMath.fLog2K : LookMath.fLogK, c2 = k.e * k.cut1 + k.f
            XCTAssertEqual(LookMath.fLogToLinear(c2 - 1e-9, two: two), LookMath.fLogToLinear(c2 + 1e-9, two: two), accuracy: 5e-5)   // the sheets round to 6 places: F-Log2 joins to 1.2e-5
        }
        XCTAssertEqual(LookMath.vLogToLinear(0.181 - 1e-9), LookMath.vLogToLinear(0.181 + 1e-9), accuracy: 1e-5)
    }

    /// Temperature and Tint on scene light: a grey card lit by a 3000 K light, set to 3000 K, comes out
    /// grey on every scene-referred base; the as-shot pair is no change; warmer means more blue taken out.
    func testWhiteBalanceNeutralisesTheLight() {
        let asShot = Look.WhiteBalance(kelvin: 5500, tint: 0)
        XCTAssertEqual(LookMath.videoWhiteGains(asShot, asShot: asShot), .gray(1))
        XCTAssertEqual(LookMath.videoWhiteGains(nil, asShot: asShot), .gray(1))
        let warm = LookMath.videoWhiteGains(Look.WhiteBalance(kelvin: 3000, tint: 0), asShot: asShot)
        XCTAssertGreaterThan(warm.b, 1)
        XCTAssertLessThan(warm.r, 1)
        let lit = LookMath.whiteRGB(kelvin: 3000, tint: 0), ref = LookMath.whiteRGB(kelvin: 5500, tint: 0)
        let scene = LookMath.RGB(r: 0.18 * lit.r / ref.r, g: 0.18, b: 0.18 * lit.b / ref.b)   // the card under 3000 K
        XCTAssertEqual(scene.r * warm.r, 0.18, accuracy: 1e-9)
        XCTAssertEqual(scene.b * warm.b, 0.18, accuracy: 1e-9)
        let green = LookMath.videoWhiteGains(Look.WhiteBalance(kelvin: 5500, tint: 30), asShot: asShot)
        XCTAssertGreaterThan(green.r, 1, "+ tint = a greener light: red and blue raised, the picture goes magenta")
        XCTAssertGreaterThan(green.b, 1)
        // A side left as shot keeps the as-shot value.
        var tintOnly = Look.WhiteBalance(kelvin: 0, tint: 0)
        tintOnly.kelvinAsShot = true
        XCTAssertEqual(LookMath.videoWhiteGains(tintOnly, asShot: asShot).r, 1, accuracy: 1e-12)
    }

    /// At Exposure 0 a Rec.709 clip is shown as shot (its signal, sRGB-decoded); the gamut matrices keep white white.
    func testRec709AsShotAndMatricesKeepWhite() {
        for v in codes {
            let e = LookMath.narrowRange(v)
            XCTAssertEqual(LookMath.videoBase(.gray(v), .rec709).g, LookMath.srgbDecode(e), accuracy: 1e-9)
        }
        for m in [LookMath.sGamut3CineTo709, LookMath.bt2020To709, LookMath.vGamutTo709] {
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
        XCTAssertEqual(VideoPolicy.lookBase(.vLog), .vLog)
        XCTAssertEqual(VideoPolicy.transform(answer: "F-Log2"), .fLog2)
    }

    /// Which base with no user step: metadata first, then the codes as a flagged guess, never silent.
    /// The code rows are the fixtures' measured top / floor (`Tools/videoeval/sliders` detect, 2026-12-04).
    func testDetect() {
        typealias P = VideoPolicy
        XCTAssertEqual(P.detect(P.ClipTags(sidecarGamma: "s-log3-cine", sidecarPrimaries: "s-gamut3-cine")).transform, .slog3SGamut3Cine)
        XCTAssertFalse(P.detect(P.ClipTags(sidecarGamma: "s-log3-cine")).guess)
        let iphone = P.detect(P.ClipTags(transfer: "arib-std-b67", primaries: "bt2020"))
        XCTAssertEqual(iphone.transform, .hlg); XCTAssertFalse(iphone.guess)
        XCTAssertEqual(P.detect(P.ClipTags(transfer: "ITU_R_2100_HLG")).transform, .hlg)
        XCTAssertEqual(P.detect(P.ClipTags(transfer: "smpte2084")).transform, .unknown)
        XCTAssertEqual(P.detect(P.ClipTags(logTag: "F-Log2")).transform, .fLog2)
        XCTAssertEqual(P.detect(P.ClipTags(logTag: "D-Log M")).transform, .unknown)
        XCTAssertTrue(P.detect(P.ClipTags(primaries: "bt2020", make: "Apple")).guess)
        // S-Log3 re-exported from Resolve: tagged bt709, no sidecar, top 826 → S-Log3, said as a guess.
        let reexport = P.detect(P.ClipTags(transfer: "bt709", primaries: "bt709"), codes: P.CodeStats(floor: 201.9 / 1023, ceiling: 825.5 / 1023))
        XCTAssertEqual(reexport.transform, .slog3SGamut3Cine); XCTAssertTrue(reexport.guess)
        // GH6 V-Log with its maker known → V-Log, a guess.
        XCTAssertEqual(P.detect(P.ClipTags(make: "Panasonic"), codes: P.CodeStats(floor: 153.4 / 1023, ceiling: 599.3 / 1023)).transform, .vLog)
        // Display clips: an a7 III Rec.709 clip and the a7S III 4K clip that tops out at 890.
        for c in [P.CodeStats(floor: 111.1 / 1023, ceiling: 940 / 1023), P.CodeStats(floor: 104.4 / 1023, ceiling: 890.4 / 1023)] {
            let d = P.detect(P.ClipTags(transfer: "bt709"), codes: c)
            XCTAssertEqual(d.transform, .display); XCTAssertFalse(d.guess, "a display picture tagged bt709 is not a guess")
        }
        XCTAssertTrue(P.detect(P.ClipTags(), codes: P.CodeStats(floor: 0.06, ceiling: 0.92)).guess, "no tags: said as a guess")
        XCTAssertEqual(P.detect(P.ClipTags()).transform, .unknown)
    }

    /// The Metal kernel equals the scalar maths on flat patches, every base, both signs of Exposure.
    func testKernelEqualsLookMath() throws {
        let pipe = try LookPipeline(rules: try LookTestRules.load())
        let colours: [LookMath.RGB] = [.gray(0), .gray(0.06), .gray(0.41), .gray(0.6), .gray(0.95), .gray(1),
                                       LookMath.RGB(r: 0.55, g: 0.42, b: 0.38), LookMath.RGB(r: 0.30, g: 0.45, b: 0.60), LookMath.RGB(r: 0.62, g: 0.58, b: 0.20)]
        let asShot = Look.WhiteBalance(kelvin: 5500, tint: 0)
        let gains = [LookMath.RGB.gray(1), LookMath.videoWhiteGains(Look.WhiteBalance(kelvin: 3200, tint: 12), asShot: asShot)]
        for base in LookMath.VideoBase.allCases {
            for (ev, g) in [(0.0, gains[0]), (1, gains[0]), (-2, gains[0]), (0.5, gains[1])] {
                for c in colours {
                    let img = try XCTUnwrap(pipe.videoBase(pipe.flat(c, size: 16).image, base: base, ev: ev, gains: g), "lookVideoBase compiles")
                    let got = pipe.pixel(img, x: 8, y: 8), want = LookMath.videoBase(c, base, ev: ev, gains: g)
                    for (g, w) in [(got.r, want.r), (got.g, want.g), (got.b, want.b)] {
                        XCTAssertEqual(g, w, accuracy: max(1e-4, 1e-3 * abs(w)), "\(base) ev \(ev) \(c): graph \(got) vs maths \(want)")
                    }
                }
            }
        }
    }
}
