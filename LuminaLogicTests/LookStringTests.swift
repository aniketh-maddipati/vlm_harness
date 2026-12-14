import XCTest
@testable import Lumina

/// The look string is the Edit step's only state: parse ⇄ format must round-trip, unknown keys
/// must fail loudly, and out-of-range values clamp to the roadmap's slider ranges.
final class LookStringTests: XCTestCase {
    func testRoadmapExampleRoundTrips() throws {
        let s = "ev:+0.70 wb:5200/+3 con:+12 hl:-40 sh:+25 wh:0 bl:-8 vib:+10 sat:0 clr:+15 shp:30 vig:0"
        let l = try Look.parse(s)
        XCTAssertEqual(l.ev, 0.7, accuracy: 1e-9)
        XCTAssertEqual(l.wb, Look.WhiteBalance(kelvin: 5200, tint: 3))
        XCTAssertEqual(l.contrast, 12); XCTAssertEqual(l.highlights, -40); XCTAssertEqual(l.shadows, 25)
        XCTAssertEqual(l.whites, 0); XCTAssertEqual(l.blacks, -8); XCTAssertEqual(l.vibrance, 10)
        XCTAssertEqual(l.saturation, 0); XCTAssertEqual(l.clarity, 15); XCTAssertEqual(l.sharpen, 30); XCTAssertEqual(l.vignette, 0)
        XCTAssertNil(l.crop)
        XCTAssertEqual(l.format(), s)
        XCTAssertEqual(try Look.parse(l.format()), l)
    }

    func testNeutralAndOrderIndependence() throws {
        XCTAssertTrue(try Look.parse("").isNeutral)
        XCTAssertTrue(try Look.parse("none").isNeutral)
        XCTAssertTrue(try Look.parse("ev:0 con:0").isNeutral)
        XCTAssertEqual(try Look.parse("sat:+5 ev:-1"), try Look.parse("ev:-1.00 sat:5"))
        XCTAssertEqual(Look().format(), "ev:0.00 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:0 vig:0")
    }

    func testUnknownKeysAndBadNumbersThrow() {
        XCTAssertThrowsError(try Look.parse("exposure:1"))
        XCTAssertThrowsError(try Look.parse("ev:one"))
        XCTAssertThrowsError(try Look.parse("ev:1 ev:2"))
        XCTAssertThrowsError(try Look.parse("wb:5200"))
        XCTAssertThrowsError(try Look.parse("crop:0.5,0.5,0.6,0.6"))      // leaves the frame
        XCTAssertThrowsError(try Look.parse("ev"))
    }

    func testValuesClampToTheSliderRanges() throws {
        let l = try Look.parse("ev:+9 con:-500 shp:999 wb:100/+900 vig:1e9")
        XCTAssertEqual(l.ev, 5); XCTAssertEqual(l.contrast, -100); XCTAssertEqual(l.sharpen, 150)
        XCTAssertEqual(l.wb, Look.WhiteBalance(kelvin: 2000, tint: 150)); XCTAssertEqual(l.vignette, 100)
        XCTAssertThrowsError(try Look.parse("ev:nan"), "nan is not a number")
    }

    func testCropAndBW() throws {
        let l = try Look.parse("crop:0.1,0.2,0.5,0.6/-1.5 bw:1")
        XCTAssertEqual(l.crop, Look.Crop(x: 0.1, y: 0.2, w: 0.5, h: 0.6, rotate: -1.5))
        XCTAssertTrue(l.bw)
        XCTAssertTrue(l.format().hasSuffix("bw:1 crop:0.1000,0.2000,0.5000,0.6000/-1.50"))
        XCTAssertEqual(try Look.parse(l.format()), l)
    }

    /// `prof:camera`: the camera profile. Written only when set; `prof:adobe` is the default.
    func testCameraProfile() throws {
        XCTAssertFalse(Look().camera)
        let l = try Look.parse("prof:camera ev:+0.30")
        XCTAssertTrue(l.camera)
        XCTAssertFalse(l.isNeutral, "the camera profile changes the render")
        XCTAssertTrue(l.format().contains(" prof:camera"))
        XCTAssertEqual(try Look.parse(l.format()), l)
        XCTAssertFalse(try Look.parse("prof:adobe").camera)
        XCTAssertFalse(Look().format().contains("prof"))
        XCTAssertThrowsError(try Look.parse("prof:vivid"))
        XCTAssertTrue(l.runs("camera")); XCTAssertFalse(Look().runs("camera"))
        XCTAssertTrue(Look().toggling("camera").camera)
    }

    /// `rot`: a quarter turn, geometry like the crop. Written only when set, last.
    func testQuarterTurn() throws {
        XCTAssertEqual(Look().rot, 0)
        for r in [90, 180, 270] {
            let l = try Look.parse("rot:\(r)")
            XCTAssertEqual(l.rot, r)
            XCTAssertTrue(l.isNeutral, "a turn is geometry, not a look stage")
            XCTAssertTrue(l.format().hasSuffix(" vig:0 rot:\(r)"))
            XCTAssertEqual(try Look.parse(l.format()), l)
        }
        XCTAssertEqual(try Look.parse("rot:0"), Look())
        XCTAssertFalse(try Look.parse("rot:0").format().contains("rot"), "the reset value is not written")
        XCTAssertEqual(try Look.parse("rot:-90").rot, 270); XCTAssertEqual(try Look.parse("rot:360").rot, 0); XCTAssertEqual(try Look.parse("rot:450").rot, 90)
        XCTAssertThrowsError(try Look.parse("rot:45")); XCTAssertThrowsError(try Look.parse("rot:90.5"))
        XCTAssertThrowsError(try Look.parse("rot:right")); XCTAssertThrowsError(try Look.parse("rot:90 rot:180"))
        // Separate from the crop's straighten angle, and written after the crop.
        let both = try Look.parse("rot:270 crop:0.1,0.2,0.5,0.6/-1.5")
        XCTAssertEqual(both.crop?.rotate, -1.5); XCTAssertEqual(both.rot, 270)
        XCTAssertTrue(both.format().hasSuffix("crop:0.1000,0.2000,0.5000,0.6000/-1.50 rot:270"))
        XCTAssertEqual(try Look.parse(both.format()), both)
    }

    /// `vigs:midpoint,roundness,feather,highlights`: the vignette's shape, written only off its reset.
    func testVignetteShape() throws {
        XCTAssertTrue(Look().vignetteShape.isDefault)
        XCTAssertEqual(Look().vignetteShape, Look.VignetteShape(midpoint: 50, roundness: 0, feather: 50, highlights: 0))
        let l = try Look.parse("vig:-30 vigs:40,-20,70,25")
        XCTAssertEqual(l.vignetteShape, Look.VignetteShape(midpoint: 40, roundness: -20, feather: 70, highlights: 25))
        XCTAssertTrue(l.format().hasSuffix("vig:-30 vigs:40,-20,70,25"))
        XCTAssertEqual(try Look.parse(l.format()), l)
        XCTAssertTrue(try Look.parse("vigs:50,+35,50,0").format().hasSuffix("vig:0 vigs:50,+35,50,0"), "roundness is signed like the other ± sliders")
        // The reset is not written, so a look that never touched the shape is the string it was.
        XCTAssertEqual(try Look.parse("vig:-30 vigs:50,0,50,0"), try Look.parse("vig:-30"))
        XCTAssertEqual(try Look.parse("vig:-30 vigs:50,0,50,0").format(), "ev:0.00 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:0 vig:-30")
        // A shape without an amount draws nothing: the look is neutral.
        XCTAssertTrue(try Look.parse("vigs:10,-100,0,100").isNeutral)
        // Clamped into Lightroom's ranges; the wrong number of values or a word is an error.
        XCTAssertEqual(try Look.parse("vigs:-5,-500,400,101").vignetteShape, Look.VignetteShape(midpoint: 0, roundness: -100, feather: 100, highlights: 100))
        XCTAssertThrowsError(try Look.parse("vigs:50,0,50")); XCTAssertThrowsError(try Look.parse("vigs:50,0,50,0,0"))
        XCTAssertThrowsError(try Look.parse("vigs:50,round,50,0")); XCTAssertThrowsError(try Look.parse("vigs:"))
    }

    /// The tone curve: `tc:dark,mid,light` and the point curves `crv`, `crvr`, `crvg`, `crvb`.
    func testToneCurve() throws {
        typealias P = Look.ToneCurve.Point
        XCTAssertTrue(Look().curve.isNeutral)
        let l = try Look.parse("tc:+10,0,-8 crv:0,0/0.25,0.2/0.6,0.7125/1,1 crvr:0,0.05/1,1 crvb:0,0/0.5,0.4/1,0.9")
        XCTAssertEqual(l.curve.dark, 10); XCTAssertEqual(l.curve.mid, 0); XCTAssertEqual(l.curve.light, -8)
        XCTAssertEqual(l.curve.rgb, [P(0, 0), P(0.25, 0.2), P(0.6, 0.7125), P(1, 1)])
        XCTAssertEqual(l.curve.red, [P(0, 0.05), P(1, 1)]); XCTAssertNil(l.curve.green); XCTAssertEqual(l.curve.blue?.count, 3)
        XCTAssertFalse(l.isNeutral)
        XCTAssertTrue(l.format().hasSuffix("vig:0 tc:+10,0,-8 crv:0,0/0.25,0.2/0.6,0.7125/1,1 crvr:0,0.05/1,1 crvb:0,0/0.5,0.4/1,0.9"), l.format())
        XCTAssertEqual(try Look.parse(l.format()), l)
        // Reset values are not written: the region sliders at 0, a curve that is the diagonal.
        XCTAssertEqual(try Look.parse("tc:0,0,0 crv:0,0/1,1 crvg:0,0/0.5,0.5/1,1"), Look())
        XCTAssertEqual(try Look.parse("tc:0,0,0 crv:0,0/1,1").format(), Look().format())
        XCTAssertFalse(try Look.parse("tc:0,+5,0").isNeutral)
        // Numbers clamp (regions to ±50, points into 0…1 at four decimals); the list's shape is checked.
        XCTAssertEqual(try Look.parse("tc:-80,+51,+3").curve.dark, -50); XCTAssertEqual(try Look.parse("tc:-80,+51,+3").curve.mid, 50)
        XCTAssertEqual(try Look.parse("crv:-0.2,-1/0.33333333,0.5/1.5,2").curve.rgb, [P(0, 0), P(0.3333, 0.5), P(1, 1)])
        XCTAssertEqual(try Look.parse("crv:0,0/0.33333333,0.5/1,1").format(), try Look.parse("crv:0,0/0.3333,0.5/1,1").format())
        XCTAssertThrowsError(try Look.parse("tc:1,2")); XCTAssertThrowsError(try Look.parse("tc:a,b,c"))
        XCTAssertThrowsError(try Look.parse("crv:0,0"), "one point is not a curve")
        XCTAssertThrowsError(try Look.parse("crv:0,0/0.5/1,1")); XCTAssertThrowsError(try Look.parse("crv:0,0/0.5,x/1,1"))
        XCTAssertThrowsError(try Look.parse("crv:0,0/0.6,0.5/0.4,0.7/1,1"), "x must increase")
        XCTAssertThrowsError(try Look.parse("crv:0,0/0.5,0.5/0.5,0.7/1,1"), "x must increase strictly")
        XCTAssertThrowsError(try Look.parse("crvr:" + (0...Look.ToneCurve.maxPoints).map { "\(Double($0) / 100),0.5" }.joined(separator: "/")), "too many points")
        XCTAssertThrowsError(try Look.parse("crvx:0,0/1,1"), "unknown key")
        // A falling curve is kept as written (it is the page's state); the stage repairs it when it renders.
        XCTAssertEqual(try Look.parse("crv:0,0/0.3,0.8/0.6,0.2/1,1").curve.rgb?[2], P(0.6, 0.2))
        XCTAssertEqual(Look.keys.filter { $0.hasPrefix("crv") || $0 == "tc" }, ["tc", "crv", "crvr", "crvg", "crvb"])
    }

    /// The colour mixer: `mixh`, `mixs`, `mixl`, eight values each (red … magenta).
    func testColourMixer() throws {
        XCTAssertEqual(Look.Mixer.colours, ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"])
        XCTAssertTrue(Look().mixer.isNeutral)
        let l = try Look.parse("mixh:0,+10,0,0,0,-25,0,0 mixs:+40,0,0,-100,0,0,0,+5 mixl:0,0,0,0,0,-30,0,0")
        XCTAssertEqual(l.mixer.hue, [0, 10, 0, 0, 0, -25, 0, 0]); XCTAssertEqual(l.mixer.saturation, [40, 0, 0, -100, 0, 0, 0, 5]); XCTAssertEqual(l.mixer.luminance[5], -30)
        XCTAssertFalse(l.isNeutral)
        XCTAssertTrue(l.format().hasSuffix("vig:0 mixh:0,+10,0,0,0,-25,0,0 mixs:+40,0,0,-100,0,0,0,+5 mixl:0,0,0,0,0,-30,0,0"), l.format())
        XCTAssertEqual(try Look.parse(l.format()), l)
        // Only the rows in use are written; all zeros is no key at all.
        XCTAssertTrue(try Look.parse("mixs:0,0,+7,0,0,0,0,0").format().hasSuffix("vig:0 mixs:0,0,+7,0,0,0,0,0"))
        XCTAssertEqual(try Look.parse("mixh:0,0,0,0,0,0,0,0 mixl:0,0,0,0,0,0,0,0"), Look())
        XCTAssertEqual(try Look.parse("mixh:0,0,0,0,0,0,0,0").format(), Look().format())
        // Clamped to ±100; eight values exactly.
        XCTAssertEqual(try Look.parse("mixl:-500,0,0,0,0,0,0,+101").mixer.luminance, [-100, 0, 0, 0, 0, 0, 0, 100])
        XCTAssertThrowsError(try Look.parse("mixh:0,0,0,0,0,0,0")); XCTAssertThrowsError(try Look.parse("mixh:0,0,0,0,0,0,0,0,0"))
        XCTAssertThrowsError(try Look.parse("mixs:0,0,red,0,0,0,0,0")); XCTAssertThrowsError(try Look.parse("mix:0,0,0,0,0,0,0,0"), "unknown key")
    }

    /// Colour grading's keys (Skim's names, so stills and video share them): each written only when
    /// off its reset, in one order, hues wrapping, the rest clamped to Lightroom's ranges.
    func testGradeKeys() throws {
        let s = "grade.sh.h:200 grade.sh.s:60 grade.sh.l:-10 grade.mid.l:+5 grade.hi.h:40 grade.hi.s:50 grade.all.h:300 grade.all.s:10 grade.all.l:+3 grade.blend:70 grade.bal:-20 grade.rel:1 grade.lift:15 grade.skin:0"
        let l = try Look.parse(s)
        XCTAssertEqual(l.format(), Look().format() + " " + s); XCTAssertEqual(try Look.parse(l.format()), l)
        XCTAssertEqual(try Look.parse(s.split(separator: " ").reversed().joined(separator: " ")), l, "any order")
        XCTAssertEqual(l.grade.shadows, Look.Grade.Wheel(hue: 200, sat: 60, lum: -10)); XCTAssertEqual(l.grade.midtones, Look.Grade.Wheel(hue: 0, sat: 0, lum: 5))
        XCTAssertEqual(l.grade.highlights, Look.Grade.Wheel(hue: 40, sat: 50, lum: 0)); XCTAssertEqual(l.grade.global, Look.Grade.Wheel(hue: 300, sat: 10, lum: 3))
        XCTAssertEqual(l.grade.blend, 70); XCTAssertEqual(l.grade.balance, -20); XCTAssertEqual(l.grade.lift, 15); XCTAssertTrue(l.grade.relative); XCTAssertFalse(l.grade.skin)
        XCTAssertFalse(l.isNeutral)
        // At rest: Blending 50, Balance 0, fixed regions, skin kept, and nothing written.
        let rest = Look.Grade()
        XCTAssertEqual(rest.blend, 50); XCTAssertEqual(rest.balance, 0); XCTAssertEqual(rest.lift, 0); XCTAssertFalse(rest.relative); XCTAssertTrue(rest.skin); XCTAssertTrue(rest.isNeutral)
        XCTAssertEqual(Look().format(), try Look.parse("grade.blend:50 grade.bal:0 grade.rel:0 grade.lift:0 grade.skin:1 grade.sh.s:0 grade.hi.l:0").format())
        XCTAssertTrue(try Look.parse("grade.sh.h:200 grade.blend:80 grade.bal:+30 grade.rel:1 grade.skin:0").isNeutral, "a hue with no amount, and the stage's own settings, change no pixel")
        XCTAssertEqual(try Look.parse("con:+10 grade.mid.h:120 grade.mid.s:25").format().split(separator: " ").suffix(2).joined(separator: " "), "grade.mid.h:120 grade.mid.s:25")
        // Ranges: a hue wraps (360 is 0), amounts 0 … 100, lightness and Balance ±100, Blending and lift 0 … 100.
        let wide = try Look.parse("grade.sh.h:360 grade.mid.h:-30 grade.hi.h:725 grade.sh.s:140 grade.mid.s:-5 grade.hi.l:+250 grade.all.l:-250 grade.blend:180 grade.bal:-300 grade.lift:-4")
        XCTAssertEqual(wide.grade.shadows.hue, 0); XCTAssertEqual(wide.grade.midtones.hue, 330); XCTAssertEqual(wide.grade.highlights.hue, 5)
        XCTAssertEqual(wide.grade.shadows.sat, 100); XCTAssertEqual(wide.grade.midtones.sat, 0); XCTAssertEqual(wide.grade.highlights.lum, 100); XCTAssertEqual(wide.grade.global.lum, -100)
        XCTAssertEqual(wide.grade.blend, 100); XCTAssertEqual(wide.grade.balance, -100); XCTAssertEqual(wide.grade.lift, 0)
        XCTAssertEqual(try Look.parse("grade.all.h:359").grade.global.hue, 359)
        XCTAssertTrue(try Look.parse("grade.rel:true").grade.relative); XCTAssertFalse(try Look.parse("grade.skin:false").grade.skin); XCTAssertTrue(try Look.parse("grade.skin:1").grade.skin)
        // A fine drag keeps its decimal.
        XCTAssertEqual(try Look.parse("grade.sh.h:200.5 grade.sh.s:12.5").format().split(separator: " ").suffix(2).joined(separator: " "), "grade.sh.h:200.5 grade.sh.s:12.5")
        XCTAssertThrowsError(try Look.parse("grade.x:1"), "unknown key"); XCTAssertThrowsError(try Look.parse("grade.sh.q:1")); XCTAssertThrowsError(try Look.parse("grade.low.h:1"))
        XCTAssertThrowsError(try Look.parse("grade.sh.s:much")); XCTAssertThrowsError(try Look.parse("grade:1"))
        for key in Look.Grade.keys { XCTAssertTrue(Look.keys.contains(key), key) }
    }

    /// All four additions in one string, in canonical order, and a string without them unchanged.
    func testEveryAddedKeyTogether() throws {
        let s = "ev:+0.30 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:0 vig:-30 vigs:40,-20,70,25 tc:+10,0,-8 crv:0,0/0.25,0.2/1,1 crvr:0,0.05/1,1 mixh:0,+10,0,0,0,0,0,0 mixs:0,0,0,0,0,+20,0,0 mixl:0,0,0,0,0,-15,0,0 nr:20 crop:0.1000,0.1000,0.8000,0.8000/1.50 rot:90"
        let l = try Look.parse(s)
        XCTAssertEqual(l.format(), s)
        XCTAssertEqual(try Look.parse(s.split(separator: " ").reversed().joined(separator: " ")), l, "any order")
        XCTAssertEqual(Look.keys, ["ev", "wb", "wbref", "con", "hl", "sh", "wh", "bl", "vib", "sat", "clr", "dhz", "shp", "vig", "vigs", "tc", "crv", "crvr", "crvg", "crvb", "mixh", "mixs", "mixl",
                                   "grade.sh.h", "grade.sh.s", "grade.sh.l", "grade.mid.h", "grade.mid.s", "grade.mid.l", "grade.hi.h", "grade.hi.s", "grade.hi.l", "grade.all.h", "grade.all.s", "grade.all.l",
                                   "grade.blend", "grade.bal", "grade.rel", "grade.lift", "grade.skin", "prof", "nr", "bw", "dust", "fix", "crop", "rot", "mask"])
        let old = "ev:+0.70 wb:5200/+3 con:+12 hl:-40 sh:+25 wh:0 bl:-8 vib:+10 sat:0 clr:+15 shp:30 vig:-20 nr:40 bw:1 crop:0.1000,0.2000,0.5000,0.6000/-1.50"
        XCTAssertEqual(try Look.parse(old).format(), old)
    }

    func testSingleSliderLooksForTheSweep() {
        let asShot = Look.WhiteBalance(kelvin: 5100, tint: 4)
        XCTAssertEqual(Look.single("Exposure", 1.5, asShot: asShot)?.ev, 1.5)
        XCTAssertEqual(Look.single("Temperature", 8000, asShot: asShot)?.wb, Look.WhiteBalance(kelvin: 8000, tint: 4))
        XCTAssertEqual(Look.single("Tint", -20, asShot: asShot)?.wb, Look.WhiteBalance(kelvin: 5100, tint: -20))
        XCTAssertEqual(Look.single("Sharpness", 80, asShot: asShot)?.sharpen, 80)
        XCTAssertNil(Look.single("Texture", 10, asShot: asShot))
    }

    /// Edit v22 sends the core's `lookString` (design v0.05): its own names for the curve
    /// regions, the vignette's shape and the mixer, the curves as `~` + JSON, `wb` with one side
    /// empty, the crop's preset. These strings are the core's output, copied.
    /// Fine drags (prompt 24): 0.001 EV, 0.1 on the ±100 sliders and Tint survive parse → format →
    /// parse; values on the old grid format exactly as before.
    func testFineValuesRoundTrip() throws {
        let fine = try Look.parse("ev:+0.347 wb:5200/+3.4 con:+12.3 hl:-40.5")
        XCTAssertEqual(fine.ev, 0.347, accuracy: 1e-12); XCTAssertEqual(fine.wb?.tint ?? 0, 3.4, accuracy: 1e-12)
        XCTAssertEqual(fine.contrast, 12.3, accuracy: 1e-12); XCTAssertEqual(fine.highlights, -40.5, accuracy: 1e-12)
        let again = try Look.parse(fine.format())
        XCTAssertEqual(again.ev, fine.ev, accuracy: 1e-12); XCTAssertEqual(again.contrast, fine.contrast, accuracy: 1e-12)
        XCTAssertEqual(again.highlights, fine.highlights, accuracy: 1e-12); XCTAssertEqual(again.wb?.tint ?? 0, 3.4, accuracy: 1e-12)
        let coarse = try Look.parse("ev:+0.70 con:+12")
        XCTAssertTrue(coarse.format().hasPrefix("ev:+0.70 "), coarse.format())
        XCTAssertTrue(coarse.format().contains("con:+12 "), coarse.format())
    }

    func testThePagesLookStrings() throws {
        let a = try Look.parse("ev:+0.70 wb:5200/+3 con:+12 shp:40")
        XCTAssertEqual(a.wb, Look.WhiteBalance(kelvin: 5200, tint: 3)); XCTAssertEqual(a.sharpen, 40)

        let tintOnly = try Look.parse("wb:/+5")
        XCTAssertEqual(tintOnly.wb?.kelvinAsShot, true); XCTAssertEqual(tintOnly.wb?.tint, 5)
        XCTAssertEqual(tintOnly.wb?.resolved(asShot: Look.WhiteBalance(kelvin: 4800, tint: 2)), Look.WhiteBalance(kelvin: 4800, tint: 5))
        XCTAssertEqual(tintOnly.format(), "ev:0.00 wb:/+5 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:0 vig:0")
        XCTAssertEqual(try Look.parse(tintOnly.format()), tintOnly)
        let kelvinOnly = try Look.parse("wb:6100/")
        XCTAssertEqual(kelvinOnly.wb?.resolved(asShot: Look.WhiteBalance(kelvin: 4800, tint: 2)), Look.WhiteBalance(kelvin: 6100, tint: 2))
        XCTAssertEqual(try Look.parse(kelvinOnly.format()), kelvinOnly)
        XCTAssertNil(try Look.parse("wb:/").wb)

        let shape = try Look.parse("vig:-30 cDark:+10 cLight:+20 cMid:-5 vFeather:+70 vHl:+25 vMid:+40 vRound:-20")
        XCTAssertEqual(shape, try Look.parse("vig:-30 vigs:40,-20,70,25 tc:+10,-5,+20"))

        let mix = try Look.parse("sat:+15 hue_red:+10 lum_magenta:+5 sat_blue:-40")
        XCTAssertEqual(mix, try Look.parse("sat:+15 mixh:+10,0,0,0,0,0,0,0 mixs:0,0,0,0,0,-40,0,0 mixl:0,0,0,0,0,0,0,+5"))
        XCTAssertThrowsError(try Look.parse("hue_teal:+10"))

        let curves = try Look.parse("curve:~%5B%5B0%2C0%5D%2C%5B0.3%2C0.2%5D%2C%5B1%2C1%5D%5D curveB:~%5B%5B0%2C0.05%5D%2C%5B1%2C0.95%5D%5D")
        XCTAssertEqual(curves, try Look.parse("crv:0,0/0.3,0.2/1,1 crvb:0,0.05/1,0.95"))
        XCTAssertNil(try Look.parse("curve:~%5B%5B0%2C0%5D%2C%5B1%2C1%5D%5D").curve.rgb, "the straight line is no curve")
        XCTAssertThrowsError(try Look.parse("curve:%5B%5D"))

        let crop = try Look.parse("nr:20 bw:1 crop:0.1,0.2,0.5,0.6/-1.5 cropRatio:4%3A5")
        XCTAssertEqual(crop.crop, Look.Crop(x: 0.1, y: 0.2, w: 0.5, h: 0.6, rotate: -1.5))
        XCTAssertEqual(crop.nr, 20); XCTAssertTrue(crop.bw); XCTAssertFalse(crop.dust)
        // Denoise runs either side of the decoder's own (0): −100 … 100, clamped, and survives a round trip
        XCTAssertEqual(try Look.parse("nr:-40").nr, -40); XCTAssertEqual(try Look.parse("nr:-250").nr, -100); XCTAssertEqual(try Look.parse("nr:140").nr, 100)
        XCTAssertTrue(try Look.parse("nr:-40").format().contains("nr:-40")); XCTAssertEqual(try Look.parse(try Look.parse("nr:-40").format()).nr, -40)
        let dust = try Look.parse("nr:20 dust:1 bw:1")
        XCTAssertTrue(dust.dust); XCTAssertTrue(dust.format().contains("nr:20 bw:1 dust:1")); XCTAssertEqual(try Look.parse(dust.format()), dust)
        // Objects removed (Edit's Retouch): the patches' ids, in order, once each; anything that could name another file is refused.
        let fix = try Look.parse("dust:1 fix:0123456789abcdef,89abcdef,89abcdef ev:+0.50")
        XCTAssertEqual(fix.fixes, ["0123456789abcdef", "89abcdef"]); XCTAssertTrue(fix.format().contains("dust:1 fix:0123456789abcdef,89abcdef")); XCTAssertEqual(try Look.parse(fix.format()), fix)
        for bad in ["fix:", "fix:abc", "fix:../../etc", "fix:0123456789ABCDEF", "fix:89abcdef,"] { XCTAssertThrowsError(try Look.parse(bad), bad) }
        XCTAssertTrue(dust.isNeutral == (try Look.parse("bw:1")).isNeutral, "a develop parameter, like nr")
        XCTAssertThrowsError(try Look.parse("cDarkk:+1"), "still strict about names it does not know")
    }

    /// `wbref:K/T`: the as-shot pair the page's white balance rests on. The stage applies the
    /// page's move to the photo's own pair: Kelvin as a ratio, tint as a difference.
    func testWhiteBalanceReference() throws {
        let decoder = Look.WhiteBalance(kelvin: 4800, tint: 2)
        let l = try Look.parse("wb:6600/+8 wbref:5500/+3 ev:+0.10")
        XCTAssertEqual(l.wb?.refKelvin, 5500); XCTAssertEqual(l.wb?.refTint, 3)
        let r = try XCTUnwrap(l.wb?.resolved(asShot: decoder))
        XCTAssertEqual(r.kelvin, 4800 * 6600 / 5500, accuracy: 1e-9); XCTAssertEqual(r.tint, 7, accuracy: 1e-9)
        XCTAssertEqual(try Look.parse(l.format()), l, "round-trips")
        XCTAssertTrue(l.format().contains("wb:6600/+8 wbref:5500/+3"))
        // At rest on the page's pair: exactly the photo's own.
        XCTAssertEqual(try Look.parse("wb:5500/+3 wbref:5500/+3").wb?.resolved(asShot: decoder), decoder)
        // One side empty stays as shot; the other still moves from the reference.
        XCTAssertEqual(try Look.parse("wb:/+5 wbref:5200/0").wb?.resolved(asShot: decoder), Look.WhiteBalance(kelvin: 4800, tint: 7))
        // No wb: the reference alone changes nothing. No reference: absolute, as before.
        XCTAssertNil(try Look.parse("wbref:5500/0").wb)
        XCTAssertEqual(try Look.parse("wb:6000/+1").wb?.resolved(asShot: decoder), Look.WhiteBalance(kelvin: 6000, tint: 1))
        XCTAssertThrowsError(try Look.parse("wb:6000/0 wbref:0/0"))
        XCTAssertThrowsError(try Look.parse("wb:6000/0 wbref:5500"))
    }

    /// `mask:<id>/k=v,…`: adjustments inside one of the photo's automatic masks (DESIGN-ASKS
    /// Prompt 29). Any number, in order, each id once; the keys and ranges of the global sliders;
    /// written last, only the keys off reset, a mask at reset not at all.
    func testMaskAdjustments() throws {
        let s = "ev:+0.20 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:40 vig:0 rot:90 mask:subject/ev=+0.30,con=+10,hl=-20,sh=+15 mask:background/ev=-0.50,sat=-20,clr=+5"
        let l = try Look.parse(s)
        XCTAssertEqual(l.locals.map(\.mask), ["subject", "background"])
        XCTAssertEqual(l.locals[0].ev, 0.3, accuracy: 1e-9); XCTAssertEqual(l.locals[0].contrast, 10)
        XCTAssertEqual(l.locals[0].highlights, -20); XCTAssertEqual(l.locals[0].shadows, 15)
        XCTAssertEqual(l.locals[1].saturation, -20); XCTAssertEqual(l.locals[1].clarity, 5)
        XCTAssertEqual(l.format(), s)
        XCTAssertEqual(try Look.parse(l.format()), l)
        XCTAssertEqual(l.ev, 0.2, accuracy: 1e-9, "the global sliders are untouched")
        XCTAssertFalse(try Look.parse("mask:subject/ev=+1").isNeutral)

        // Keys in any order inside the token; zeros dropped; ev to 2 places and the others whole,
        // one more place when the value has it (fine drags, prompt 24).
        XCTAssertEqual(try Look.parse("mask:person-1/sat=+3,wh=0,ev=0.5,bl=-2.4,vib=7").format(),
                       "ev:0.00 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:0 vig:0 mask:person-1/ev=+0.50,bl=-2.4,vib=+7,sat=+3")
        // A mask at reset is no mask: the look is the one without it, so the string and its cache key are too.
        XCTAssertEqual(try Look.parse("ev:+1 mask:subject/ev=0,con=0"), try Look.parse("ev:+1"))
        XCTAssertEqual(try Look.parse("mask:subject"), Look())
        XCTAssertEqual(try Look.parse("mask:subject/"), Look())
        XCTAssertEqual(try Look.parse("ev:+1 mask:subject/ev=0").format(), try Look.parse("ev:+1").format())
        // The order of the masks is kept (a later mask is blended over an earlier one).
        XCTAssertEqual(try Look.parse("mask:b/ev=1 mask:a/ev=1").locals.map(\.mask), ["b", "a"])
        // Clamped into the global ranges.
        let c = try Look.parse("mask:subject/ev=+9,con=-500")
        XCTAssertEqual(c.locals[0].ev, 5); XCTAssertEqual(c.locals[0].contrast, -100)
        // The local look is the same stages with those values.
        let local = c.locals[0].look
        XCTAssertEqual(local.ev, 5); XCTAssertEqual(local.contrast, -100); XCTAssertNil(local.wb); XCTAssertEqual(local.sharpen, 0); XCTAssertTrue(local.locals.isEmpty)
    }

    /// A layer's own settings (Edit's Masks rail, prompt 14): `inv=1`, `amt=0 … 100`, `off=1`,
    /// written after its sliders, each only off its default; a layer clicked out keeps its sliders.
    func testMaskLayerSettings() throws {
        let s = "ev:0.00 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:0 vig:0 mask:sky/ev=-0.40,inv=1,amt=60,off=1"
        let l = try Look.parse(s)
        XCTAssertTrue(l.locals[0].invert); XCTAssertEqual(l.locals[0].amount, 60); XCTAssertTrue(l.locals[0].off)
        XCTAssertEqual(l.format(), s)
        XCTAssertFalse(l.locals[0].renders, "a layer clicked out is kept and not rendered")
        XCTAssertTrue(try Look.parse("mask:sky/ev=-0.4,inv=1").locals[0].renders)
        XCTAssertFalse(try Look.parse("mask:sky/ev=-0.4,amt=0").locals[0].renders)
        // Defaults are not written; amt is clamped and whole.
        XCTAssertEqual(try Look.parse("mask:sky/ev=1,inv=0,amt=100,off=0").format(), try Look.parse("mask:sky/ev=1").format())
        XCTAssertEqual(try Look.parse("mask:sky/ev=1,amt=140").locals[0].amount, 100)
        XCTAssertEqual(try Look.parse("mask:sky/ev=1,amt=-3").locals[0].amount, 0)
        XCTAssertEqual(try Look.parse("mask:sky/ev=1,amt=33.6").locals[0].amount, 34)
        // Settings alone are no adjustment: the token is dropped, as a mask at reset is.
        XCTAssertEqual(try Look.parse("ev:+1 mask:sky/inv=1,amt=50"), try Look.parse("ev:+1"))
        XCTAssertThrowsError(try Look.parse("mask:sky/ev=1,inv=1,inv=0"), "a setting twice")
        XCTAssertThrowsError(try Look.parse("mask:sky/ev=1,amt=x"))
    }

    func testMaskAdjustmentsAreStrict() {
        XCTAssertThrowsError(try Look.parse("mask:subject/exposure=1"), "an unknown key inside a mask")
        XCTAssertThrowsError(try Look.parse("mask:subject/wb=5000"), "white balance is not a local adjustment (yet)")
        XCTAssertThrowsError(try Look.parse("mask:subject/shp=10"), "nor is sharpening")
        XCTAssertThrowsError(try Look.parse("mask:subject/ev=1,ev=2"), "a key twice")
        XCTAssertThrowsError(try Look.parse("mask:subject/ev=1 mask:subject/con=2"), "a mask twice")
        XCTAssertThrowsError(try Look.parse("mask:subject/ev"), "no value")
        XCTAssertThrowsError(try Look.parse("mask:subject/ev=one"))
        XCTAssertThrowsError(try Look.parse("mask:subject/ev=nan"))
        XCTAssertThrowsError(try Look.parse("mask:subject/ev=1,"), "an empty pair")
        XCTAssertThrowsError(try Look.parse("mask:Subject/ev=1"), "ids are lower case")
        XCTAssertThrowsError(try Look.parse("mask:/ev=1"), "no id")
        XCTAssertThrowsError(try Look.parse("mask:a_b/ev=1"))
        XCTAssertThrowsError(try Look.parse("mask:" + String(repeating: "a", count: 65) + "/ev=1"), "an id longer than 64")
        XCTAssertNoThrow(try Look.parse("mask:" + String(repeating: "a", count: 64) + "/ev=1"))
    }

    /// A look without masks formats exactly as it did before masks existed: every string the
    /// session or a cache key holds stays the same.
    func testLooksWithoutMasksAreUnchanged() throws {
        for s in ["ev:0.00 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:0 vig:0",
                  "ev:+0.70 wb:5200/+3 con:+12 hl:-40 sh:+25 wh:0 bl:-8 vib:+10 sat:0 clr:+15 shp:30 vig:-20 nr:40 bw:1 crop:0.1000,0.2000,0.5000,0.6000/-1.50 rot:270"] {
            let l = try Look.parse(s)
            XCTAssertTrue(l.locals.isEmpty)
            XCTAssertEqual(l.format(), s)
            XCTAssertFalse(l.format().contains("mask"))
        }
    }
}
