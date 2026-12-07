import XCTest
@testable import Lumina

/// A photo's measures (`lumina.signals`) without Vision: edge-width sharpness and the lead of one
/// region over the rest, exposure, clipping, streaks and placement, on synthetic planes.
/// Foundation only: these also run in the Linux Swift sandbox.
final class LookSignalsTests: XCTestCase {
    typealias S = LookSignals
    typealias Plane = LookMasks.Plane

    private func plane(_ w: Int, _ h: Int, _ f: (Int, Int) -> Float) -> Plane {
        var p = Plane(width: w, height: h)
        for y in 0..<h { for x in 0..<w { p[x, y] = f(x, y) } }
        return p
    }

    private func field(_ luma: Plane) throws -> S.Field { try XCTUnwrap(S.field(red: luma, green: luma, blue: luma)) }

    /// Vertical bars `period` px wide, `amplitude` around mid-grey, each edge spread over `soft` px
    /// (0: a hard step) where `blurred(x)` says so.
    private func bars(_ w: Int, _ h: Int, period: Int = 16, amplitude: Float = 0.3, soft: Int = 6, blurred: (Int) -> Bool) -> Plane {
        let hard = plane(w, h) { x, _ in (x / period) % 2 == 0 ? 0.5 - amplitude : 0.5 + amplitude }
        let softened = LookMasks.boxMean(hard, radius: soft)
        return plane(w, h) { x, y in blurred(x) ? softened[x, y] : hard[x, y] }
    }

    private func half(_ w: Int, _ h: Int, left: Bool) -> Plane { plane(w, h) { x, _ in (x < w / 2) == left ? 1 : 0 } }

    // MARK: Sharpness

    func testAHardEdgeIsSharpAndASoftOneIsNot() throws {
        let w = 256, h = 96
        let f = try field(bars(w, h) { $0 >= w / 2 })                    // left hard, right soft
        let sharp = try XCTUnwrap(S.measure(f, inside: half(w, h, left: true)))
        let soft = try XCTUnwrap(S.measure(f, inside: half(w, h, left: false)))
        XCTAssertGreaterThan(try XCTUnwrap(sharp.sharp), 0.85)
        XCTAssertLessThan(try XCTUnwrap(soft.sharp), 0.5)
        XCTAssertGreaterThan(try XCTUnwrap(sharp.lead), 0.8, "the sharp half leads the rest")
        XCTAssertEqual(try XCTUnwrap(soft.lead), -(try XCTUnwrap(sharp.lead)), accuracy: 0.05, "and the rest trails by as much")
        XCTAssertGreaterThan(try XCTUnwrap(sharp.peak), 0.9, "the crisp edges are in the sharp half (the seam aside)")
        XCTAssertNil(try XCTUnwrap(S.frame(f)).lead, "the frame has nothing outside it")
    }

    /// The point of measuring edge width: how much detail a region has, and how strong it is,
    /// must not change how sharp it reads. (Laplacian energy failed this on a real shoot.)
    func testSharpnessDoesNotDependOnContrastOrOnHowMuchDetailThereIs() throws {
        let w = 256, h = 96
        let busy = plane(w, h) { x, _ in x < w / 2 ? ((x / 8) % 2 == 0 ? 0.2 : 0.8) : ((x / 40) % 2 == 0 ? 0.42 : 0.58) }
        let f = try field(busy)                                           // left: many strong edges; right: few faint ones
        let strong = try XCTUnwrap(S.measure(f, inside: half(w, h, left: true)))
        let faint = try XCTUnwrap(S.measure(f, inside: half(w, h, left: false)))
        XCTAssertEqual(try XCTUnwrap(strong.sharp), try XCTUnwrap(faint.sharp), accuracy: 0.08)
        XCTAssertEqual(try XCTUnwrap(faint.lead), 0, accuracy: 0.15)
        XCTAssertGreaterThan(strong.detail, 2 * faint.detail, "detail says how much there was to read")
    }

    func testAFlatAreaHasNoSharpnessRatherThanZero() throws {
        let w = 128, h = 64
        let f = try field(plane(w, h) { x, _ in x < w / 2 ? ((x / 8) % 2 == 0 ? 0.2 : 0.8) : 0.5 })
        let flat = try XCTUnwrap(S.measure(f, inside: plane(w, h) { x, _ in x >= w / 2 + 8 ? 1 : 0 }))
        XCTAssertNil(flat.sharp); XCTAssertNil(flat.lead)
        XCTAssertNil(flat.dictionary["sharp"], "absent from the answer, never 0")
        XCTAssertEqual(flat.detail, 0)
        let empty = try XCTUnwrap(S.frame(try field(Plane(width: 64, height: 64, fill: 0.5))))
        XCTAssertNil(empty.sharp); XCTAssertNil(empty.peak, "a frame with no crisp edge has no peak to share out")
    }

    func testGrainAloneIsNotSharp() throws {
        var seed: UInt64 = 7
        let grain = plane(160, 120) { _, _ in
            seed = seed &* 6364136223846793005 &+ 1442695040888963407
            return 0.5 + (Float(seed >> 40 & 0xFFFF) / 65535 - 0.5) * 0.06     // ± 8 levels of noise on grey
        }
        let m = try XCTUnwrap(S.frame(try field(grain)))
        XCTAssertNil(m.sharp, "noise under the edge floor is not read as detail in focus")
    }

    func testTheGridIsAFocusMap() throws {
        let w = 240, h = 160
        let g = S.grid(try field(bars(w, h) { $0 >= w / 2 }), columns: 12)
        XCTAssertEqual(g.columns, 12); XCTAssertEqual(g.rows, 8); XCTAssertEqual(g.values.count, 96)
        let left = try XCTUnwrap(g.values[2]), right = try XCTUnwrap(g.values[9])
        XCTAssertGreaterThan(left, right + 0.2)
        let flat = S.grid(try field(Plane(width: 64, height: 64, fill: 0.3)), columns: 4)
        XCTAssertTrue(flat.values.allSatisfy { $0 == nil }, "a cell with nothing to read is nil")
    }

    // MARK: Light

    func testExposureIsStopsFromMidGrey() throws {
        XCTAssertEqual(S.stops(encoded: 0.4614), 0, accuracy: 0.01)       // sRGB 0.4614 is linear 0.18
        XCTAssertEqual(S.stops(encoded: 0.3327), -1, accuracy: 0.02)      // linear 0.09
        XCTAssertEqual(S.stops(encoded: 0), -10)
        let m = try XCTUnwrap(S.frame(try field(Plane(width: 32, height: 32, fill: 0.3327))))
        XCTAssertEqual(m.exposure, -1, accuracy: 0.02)
    }

    func testBlownIsEveryChannelAndHotIsOnlySome() throws {
        let w = 64, h = 32
        // columns: 16 white, 16 with only red at the top (warm light), 16 mid-grey, 16 black
        let red = plane(w, h) { x, _ in x < 32 ? 1 : x < 48 ? 0.5 : 0.01 }
        let rest = plane(w, h) { x, _ in x < 16 ? 1 : x < 32 ? 0.6 : x < 48 ? 0.5 : 0.01 }
        let f = try XCTUnwrap(S.field(red: red, green: rest, blue: rest))
        let all = try XCTUnwrap(S.frame(f))
        XCTAssertEqual(all.high, 0.25, accuracy: 0.001, "white: nothing left in any channel")
        XCTAssertEqual(all.hot, 0.25, accuracy: 0.001, "one channel at its limit is hot, not blown")
        XCTAssertEqual(all.low, 0.25, accuracy: 0.001)
        let left = try XCTUnwrap(S.measure(f, inside: half(w, h, left: true)))
        XCTAssertEqual(left.high, 0.5, accuracy: 0.001); XCTAssertEqual(left.hot, 0.5, accuracy: 0.001); XCTAssertEqual(left.low, 0)
        XCTAssertEqual(left.area, 0.5, accuracy: 0.001)
    }

    /// White in the preview is split by what the sensor holds there, per region, and the three
    /// shares add up to the region's `high`.
    func testBlownIsSplitByWhatTheSensorHolds() throws {
        let w = 64, h = 32
        // the left half is white; the sensor lost its first quarter and clipped a colour in its second eighth
        let p = plane(w, h) { x, _ in x < 32 ? 1 : 0.5 }
        let f = try field(p)
        var some = [UInt8](repeating: 0, count: 8), gone = some
        for c in 0..<3 { some[c] = 255 }
        for c in 0..<2 { gone[c] = 255 }
        let sensor = LookSensor.Clip(red: 0, green: 0, blue: 0, one: 0, two: 0, all: 0, columns: 8, rows: 1, some: some, gone: gone)
        let all = try XCTUnwrap(S.blown(f, inside: nil, sensor: sensor, orientation: 1))
        XCTAssertEqual(all.gone, 0.25, accuracy: 1e-6); XCTAssertEqual(all.rebuild, 0.125, accuracy: 1e-6); XCTAssertEqual(all.there, 0.125, accuracy: 1e-6)
        XCTAssertEqual(all.gone + all.rebuild + all.there, try XCTUnwrap(S.frame(f)).high, accuracy: 1e-6)
        let right = try XCTUnwrap(S.blown(f, inside: half(w, h, left: false), sensor: sensor, orientation: 1))
        XCTAssertEqual(right, S.Blown(there: 0, rebuild: 0, gone: 0), "no white there, whatever the sensor says")
        let upsideDown = try XCTUnwrap(S.blown(f, inside: nil, sensor: sensor, orientation: 3))
        XCTAssertEqual(upsideDown, S.Blown(there: 0.5, rebuild: 0, gone: 0), "the lost part is on the other side of the picture")
        XCTAssertNil(S.blown(f, inside: Plane(width: 8, height: 8, fill: 1), sensor: sensor, orientation: 1))
        XCTAssertEqual(all.dictionary.keys.sorted(), ["gone", "rebuild", "there"])
    }

    /// Underexposure is room under white, not a dark subject: a black cup on a bright table has
    /// no headroom, a whole frame a stop under does.
    func testHeadroomIsRoomUnderWhiteNotHowDarkTheSubjectIs() throws {
        let w = 96, h = 64
        let cup = plane(w, h) { x, y in abs(x - 48) < 20 && abs(y - 32) < 14 ? 0.03 : 0.97 }
        let f = try field(cup)
        let subject = try XCTUnwrap(S.measure(f, inside: plane(w, h) { x, y in abs(x - 48) < 18 && abs(y - 32) < 12 ? 1 : 0 }))
        XCTAssertLessThan(subject.exposure, -5, "the cup itself is dark")
        XCTAssertLessThan(try XCTUnwrap(S.frame(f)).headroom, 0.15, "and the photo is not underexposed")
        let under = try XCTUnwrap(S.frame(try field(plane(w, h) { x, _ in x < 48 ? 0.2 : 0.5 })))   // brightest part: linear 0.214
        XCTAssertEqual(under.headroom, 2.2, accuracy: 0.1)
    }

    // MARK: Streaks

    func testAStreakHasADirection() throws {
        let across = try XCTUnwrap(S.frame(try field(plane(96, 96) { _, y in (y / 6) % 2 == 0 ? 0.3 : 0.7 })))   // detail only down the frame
        XCTAssertGreaterThan(across.streak, 0.95); XCTAssertEqual(across.angle, 0, accuracy: 1, "smeared along the horizontal")
        let down = try XCTUnwrap(S.frame(try field(plane(96, 96) { x, _ in (x / 6) % 2 == 0 ? 0.3 : 0.7 })))
        XCTAssertGreaterThan(down.streak, 0.95); XCTAssertEqual(down.angle, 90, accuracy: 1)
        let checks = try XCTUnwrap(S.frame(try field(plane(96, 96) { x, y in ((x / 6) + (y / 6)) % 2 == 0 ? 0.3 : 0.7 })))
        XCTAssertLessThan(checks.streak, 0.1, "detail in every direction is no streak")
    }

    // MARK: Regions

    func testARegionTooSmallOrOfAnotherSizeIsNotMeasured() throws {
        let f = try field(bars(64, 64) { _ in false })
        XCTAssertNil(S.measure(f, inside: plane(64, 64) { x, y in x < 4 && y < 4 ? 1 : 0 }))
        XCTAssertNil(S.measure(f, inside: Plane(width: 32, height: 32, fill: 1)))
        XCTAssertNil(S.field(red: Plane(width: 4, height: 4), green: Plane(width: 4, height: 4), blue: Plane(width: 4, height: 4)))
        XCTAssertNil(S.field(red: Plane(width: 16, height: 16), green: Plane(width: 8, height: 16), blue: Plane(width: 16, height: 16)))
    }

    func testPlacementSaysWhereARegionSitsAndWhichEdgesCutIt() throws {
        let cut = try XCTUnwrap(S.placement(plane(100, 50) { x, y in x < 20 && y >= 10 && y < 40 ? 1 : 0 }))
        XCTAssertEqual(cut.edges, ["left"])
        XCTAssertEqual(cut.centre.x, 0.1, accuracy: 0.001); XCTAssertEqual(cut.centre.y, 0.5, accuracy: 0.001)
        XCTAssertEqual(cut.cut, 30.0 / 300.0, accuracy: 0.001)
        let middle = try XCTUnwrap(S.placement(plane(100, 50) { x, y in abs(x - 50) < 10 && abs(y - 25) < 10 ? 1 : 0 }))
        XCTAssertTrue(middle.edges.isEmpty); XCTAssertLessThan(middle.offCentre, 0.03)
        let corner = try XCTUnwrap(S.placement(plane(100, 50) { x, y in x >= 96 && y >= 46 ? 1 : 0 }))
        XCTAssertGreaterThan(corner.offCentre, 0.9); XCTAssertEqual(Set(corner.edges), ["right", "bottom"])
        XCTAssertNil(S.placement(Plane(width: 10, height: 10)))
    }

    func testBoxesBecomeMasksAndOverlapIsMeasured() {
        let p = S.plane(LookMasks.Box(x: 0.25, y: 0.5, w: 0.5, h: 0.5), width: 8, height: 4)
        XCTAssertEqual(p.values, [0, 0, 0, 0, 0, 0, 0, 0,  0, 0, 0, 0, 0, 0, 0, 0,  0, 0, 1, 1, 1, 1, 0, 0,  0, 0, 1, 1, 1, 1, 0, 0])
        let a = LookMasks.Box(x: 0, y: 0, w: 0.5, h: 0.5)
        XCTAssertEqual(S.iou(a, a), 1, accuracy: 1e-9)
        XCTAssertEqual(S.iou(a, LookMasks.Box(x: 0.25, y: 0, w: 0.5, h: 0.5)), 1.0 / 3.0, accuracy: 1e-9)
        XCTAssertEqual(S.iou(a, LookMasks.Box(x: 0.5, y: 0.5, w: 0.5, h: 0.5)), 0)
    }

    func testQuantilesReadInsideTheMask() {
        let p = plane(10, 10) { x, _ in Float(x) / 10 }
        XCTAssertEqual(S.quantiles(p, inside: nil, [0.5])[0], 0.4, accuracy: 0.01)
        XCTAssertEqual(S.quantiles(p, inside: plane(10, 10) { x, _ in x >= 8 ? 1 : 0 }, [0.5])[0], 0.8, accuracy: 0.01)
        XCTAssertEqual(S.quantiles(p, inside: Plane(width: 10, height: 10), [0.5, 0.9]), [0, 0], "nothing inside")
        XCTAssertEqual(S.quantiles(Plane(width: 4, height: 4, fill: 0.3), inside: nil, [0.1, 0.9]), [0.3, 0.3])
    }

    // MARK: The answer

    func testTheAnswerLeavesOutWhatWasNotMeasured() throws {
        let w = 128, h = 64
        let f = try field(plane(w, h) { x, _ in x < w / 2 ? ((x / 8) % 2 == 0 ? 0.2 : 0.8) : 0.5 })
        let frame = try XCTUnwrap(S.frame(f))
        let flat = try XCTUnwrap(S.measure(f, inside: plane(w, h) { x, _ in x >= w / 2 + 8 ? 1 : 0 }))
        let busy = try XCTUnwrap(S.measure(f, inside: half(w, h, left: true)))
        let things = [S.Thing(id: "subject", kind: "subject", box: .init(x: 0, y: 0, w: 0.5, h: 1), measure: busy),
                      S.Thing(id: "object-1", kind: "object", label: "dog", box: .init(x: 0, y: 0, w: 0.5, h: 1), measure: busy),
                      S.Thing(id: "background", kind: "background", box: .init(x: 0.5, y: 0, w: 0.5, h: 1), measure: flat),
                      S.Thing(id: "face-1", kind: "face", box: .init(x: 0.1, y: 0.1, w: 0.2, h: 0.4), measure: busy, of: "object-1", quality: 0.8, eyes: 0.31)]
        XCTAssertEqual(S.focusOn(things), "object-1", "never the subject (it repeats a thing) or a face")
        let grid = S.grid(f, columns: 4)
        let d = S.Signals(size: [w, h], frame: frame, grid: grid.values, columns: grid.columns, rows: grid.rows, things: things, focusOn: S.focusOn(things)).dictionary
        XCTAssertTrue(JSONSerialization.isValidJSONObject(d), "nil grid cells go as null")
        XCTAssertEqual(d["v"] as? Int, S.Signals.version)
        let out = try XCTUnwrap(d["things"] as? [[String: Any]])
        XCTAssertEqual(out[1]["label"] as? String, "dog"); XCTAssertNil(out[0]["label"])
        XCTAssertNil(out[2]["sharp"]); XCTAssertNotNil(out[2]["exposure"])
        XCTAssertEqual(out[3]["of"] as? String, "object-1"); XCTAssertEqual(out[3]["eyes"] as? Double, 0.31)
    }

    // MARK: Colour

    func testColourIsWarmthAmountHueAndSkyBlue() throws {
        func flat(_ r: Float, _ g: Float, _ b: Float) throws -> S.Measure {
            try XCTUnwrap(S.frame(try XCTUnwrap(S.field(red: Plane(width: 32, height: 32, fill: r), green: Plane(width: 32, height: 32, fill: g), blue: Plane(width: 32, height: 32, fill: b)))))
        }
        let grey = try flat(0.5, 0.5, 0.5)
        XCTAssertEqual(grey.warmth, 0, accuracy: 0.005); XCTAssertEqual(grey.colour, 0, accuracy: 0.005)
        XCTAssertNil(grey.hue, "a neutral region has no hue"); XCTAssertEqual(grey.blue, 0)
        let sky = try flat(135 / 255, 206 / 255, 235 / 255)                  // CIELAB about (79, −15, −21)
        XCTAssertEqual(sky.blue, 1); XCTAssertLessThan(sky.warmth, -0.2)
        XCTAssertEqual(try XCTUnwrap(sky.hue), 235, accuracy: 6); XCTAssertEqual(sky.colour, 0.26, accuracy: 0.03)
        let lamp = try flat(1, 160 / 255, 60 / 255)                           // orange
        XCTAssertEqual(lamp.blue, 0); XCTAssertGreaterThan(lamp.warmth, 0.5)
        XCTAssertEqual(try XCTUnwrap(lamp.hue), 65, accuracy: 10)
        let leaf = try flat(0.2, 0.6, 0.2)
        XCTAssertEqual(leaf.blue, 0, "green is not sky blue"); XCTAssertEqual(try XCTUnwrap(leaf.hue), 136, accuracy: 8)
    }

    func testColourIsReadPerRegion() throws {
        let w = 64, h = 32                                                    // left: sky blue, right: grey
        let f = try XCTUnwrap(S.field(red: plane(w, h) { x, _ in x < w / 2 ? 135 / 255 : 0.5 }, green: plane(w, h) { x, _ in x < w / 2 ? 206 / 255 : 0.5 },
                                      blue: plane(w, h) { x, _ in x < w / 2 ? 235 / 255 : 0.5 }))
        XCTAssertEqual(try XCTUnwrap(S.frame(f)).blue, 0.5, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap(S.measure(f, inside: half(w, h, left: true))).blue, 1)
        let right = try XCTUnwrap(S.measure(f, inside: half(w, h, left: false)))
        XCTAssertEqual(right.blue, 0); XCTAssertNil(right.hue)
        let d = try XCTUnwrap(S.frame(f)).dictionary
        XCTAssertNotNil(d["warmth"]); XCTAssertNotNil(d["colour"]); XCTAssertNotNil(d["blue"]); XCTAssertNotNil(d["hue"])
    }

    // MARK: Exposure lift

    func testLiftIsHeadroomAndDarknessOnTheFittedForm() throws {
        func m(exposure: Double, headroom: Double) -> S.Measure {
            S.Measure(sharp: 0.7, lead: nil, peak: nil, detail: 0.1, exposure: exposure, high: 0, hot: 0, low: 0, headroom: headroom, streak: 0, angle: 0, area: 1, blown: nil)
        }
        XCTAssertEqual(S.lift(m(exposure: 0, headroom: 0)), -0.05, accuracy: 1e-9, "a bright frame with a highlight: nothing to lift")
        XCTAssertEqual(S.lift(m(exposure: -3, headroom: 0)), 0.55, accuracy: 1e-9, "dark around a light: the darkness alone lifts little")
        XCTAssertEqual(S.lift(m(exposure: -2, headroom: 1.5)), 1.15, accuracy: 1e-9, "dark and nothing near white: 1.15 stops")
        XCTAssertLessThan(S.lift(m(exposure: -1, headroom: 1)), S.lift(m(exposure: -1, headroom: 2)), "more room, more lift")
        XCTAssertLessThan(S.lift(m(exposure: 0, headroom: 1)), S.lift(m(exposure: -2, headroom: 1)), "darker, more lift")
        var photo = S.Signals(size: [8, 8], frame: m(exposure: -2, headroom: 1.5), grid: [], columns: 0, rows: 0, things: [], focusOn: nil)
        XCTAssertNil(photo.liftIso); XCTAssertNil(photo.dictionary["iso"]); XCTAssertEqual(photo.dictionary["lift"] as? Double, 1.15)
        photo.iso = 800
        XCTAssertEqual(try XCTUnwrap(photo.liftIso), 800 * pow(2, 1.15), accuracy: 1e-6)
        XCTAssertEqual(photo.dictionary["iso"] as? Double, 800); XCTAssertEqual(photo.dictionary["liftIso"] as? Double, 1775)
        photo.frame = m(exposure: 1, headroom: 0)
        XCTAssertEqual(photo.liftIso, 800, "a frame that wants darkening keeps its ISO")
        let back = try JSONDecoder().decode(S.Signals.self, from: JSONEncoder().encode(photo))
        XCTAssertEqual(back.iso, 800, "kept with the shoot's signals")
    }

    /// A TIFF header (`II` or `MM`) whose IFD0 points at an Exif IFD holding `entries` (tag, type, value).
    private func tiff(little: Bool, _ entries: [(UInt16, UInt16, UInt32)]) -> Data {
        var d = Data()
        func u16(_ v: UInt16) { d.append(contentsOf: little ? [UInt8(v & 0xff), UInt8(v >> 8)] : [UInt8(v >> 8), UInt8(v & 0xff)]) }
        func u32(_ v: UInt32) { if little { u16(UInt16(v & 0xffff)); u16(UInt16(v >> 16)) } else { u16(UInt16(v >> 16)); u16(UInt16(v & 0xffff)) } }
        d.append(contentsOf: little ? [0x49, 0x49] : [0x4d, 0x4d]); u16(42); u32(8)
        u16(2)                                                               // IFD0 at 8: two entries
        u16(0x0100); u16(4); u32(1); u32(6000)
        u16(0x8769); u16(4); u32(1); u32(8 + 2 + 24 + 4)                     // the Exif IFD right after
        u32(0)
        u16(UInt16(entries.count))
        for (tag, type, value) in entries {
            u16(tag); u16(type); u32(1)
            if type == 3 { u16(UInt16(value)); u16(0) } else { u32(value) }
        }
        u32(0)
        return d
    }

    func testIsoIsReadFromTheRawsHead() {
        XCTAssertEqual(S.iso(head: tiff(little: true, [(0x8827, 3, 1600)])), 1600)
        XCTAssertEqual(S.iso(head: tiff(little: false, [(0x8827, 3, 100)])), 100, "big-endian too")
        XCTAssertEqual(S.iso(head: tiff(little: true, [(0x8827, 3, 65535), (0x8832, 4, 102_400)])), 102_400, "past 65535: the recommended exposure index")
        XCTAssertNil(S.iso(head: tiff(little: true, [(0x829a, 5, 0)])), "no ISO in the Exif IFD")
        XCTAssertNil(S.iso(head: Data([0xff, 0xd8, 0xff, 0xe1, 0, 0, 0, 0])), "not a TIFF")
        XCTAssertNil(S.iso(head: tiff(little: true, [(0x8827, 3, 1600)]).prefix(30)), "cut short")
    }
}
