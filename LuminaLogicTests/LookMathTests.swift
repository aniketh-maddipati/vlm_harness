import XCTest
@testable import Lumina

/// Where the tests find the shipped rules: `LUMINA_RULES` when set (the Linux sandbox runs in a
/// container that only mounts Tests/linux-swift), else `rules-v1.json` next to the Look sources,
/// found by walking up from this file.
enum LookTestRules {
    static func url() -> URL {
        if let p = ProcessInfo.processInfo.environment["LUMINA_RULES"], !p.isEmpty { return URL(fileURLWithPath: p) }
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        for _ in 0..<8 {
            let candidate = dir.appendingPathComponent("Lumina/Sets/Look/rules-v1.json")
            if FileManager.default.fileExists(atPath: candidate.path) { return candidate }
            dir.deleteLastPathComponent()
        }
        return URL(fileURLWithPath: "Lumina/Sets/Look/rules-v1.json")
    }

    static func load() throws -> LookRules { try LookRules.load(from: url()) }
}

/// Every stage's transfer function, in scalar form, on a synthetic grey ramp: monotonic in
/// luminance, grey in → grey out for every slider except white balance, identity at reset, and the
/// sign each slider must have. The same properties are checked through the real graph in
/// `LookPipelineTests`; here they also run on Linux (Tests/linux-swift).
final class LookMathTests: XCTestCase {
    var rules: LookRules!
    let asShot = Look.WhiteBalance(kelvin: 5500, tint: 0)
    /// Linear grey values, 0 to a little over white (the working space is extended).
    let ramp: [Double] = (0...60).map { Double($0) / 50 }

    override func setUpWithError() throws { rules = try LookTestRules.load() }

    private func luma(_ c: LookMath.RGB) -> Double { LookMath.luma(c, rules) }

    private func run(_ look: Look, _ v: Double) -> LookMath.RGB {
        LookMath.flat(.gray(v), look: look, asShot: asShot, rules: rules)
    }

    /// The twelve sliders at a spread of positions, as `Look.single` names them.
    private var sweep: [(String, Double)] {
        var out: [(String, Double)] = []
        for s in ["Contrast", "Highlights", "Shadows", "Whites", "Blacks", "Vibrance", "Saturation", "Clarity", "Dehaze"] {
            for v in [-100.0, -50, -10, 10, 50, 100] { out.append((s, v)) }
        }
        for v in [-5.0, -2, -0.5, 0.5, 2, 5] { out.append(("Exposure", v)) }
        for v in [2000.0, 3200, 4500, 6500, 9000, 50000] { out.append(("Temperature", v)) }
        for v in [-150.0, -40, 40, 150] { out.append(("Tint", v)) }
        for v in [10.0, 50, 150] { out.append(("Sharpness", v)) }
        return out
    }

    /// A small profile with a random table and a bent curve (Tools/parity/profile_math.py, seed 7):
    /// what the numpy copy gives for twelve colours, to 1e-6.
    static let profileFixture: (stage: LookRules.Stage, input: [[Double]], output: [[Double]]) = {
        var st = LookRules.Stage()
        st.coefficients = ["exposure": 0.25, "rg": 0.12, "rb": -0.01, "gr": 0.02, "gb": 0.1, "br": 0.01, "bg": 0.03,
                           "hueDivisions": 6, "satDivisions": 3, "valDivisions": 2, "curveNodes": 5]
        st.tables = ["hsm": [0.015, 0.995, 1.0, 3.585, 1.133, 0.99, -3.29, 0.912, 1.126, -10.687, 0.983, 1.0, -5.456, 1.017, 0.967, -11.9, 1.01, 0.963, 0.722, 0.816, 1.0, 16.083, 1.011, 1.152, -5.906, 1.204, 0.957, -7.446, 0.768, 1.0, 5.878, 1.129, 1.035, 4.283, 1.018, 0.988, 1.265, 0.904, 1.0, -11.166, 1.3, 0.889, -0.351, 1.114, 0.999, 8.344, 0.82, 1.0, -16.131, 1.011, 1.117, -5.491, 1.087, 1.065, -22.815, 0.972, 1.0, -15.474, 1.102, 1.067, -22.101, 0.99, 0.966, -2.821, 1.1, 1.0, -15.209, 1.216, 0.999, 3.255, 0.899, 1.058, 1.881, 1.03, 1.0, -2.243, 0.931, 1.035, -30.201, 1.019, 0.831, -6.464, 0.822, 1.0, -0.582, 0.913, 0.97, 1.36, 0.971, 0.91, -18.362, 1.135, 1.0, -5.733, 1.172, 1.224, -11.742, 0.801, 0.917, -9.706, 0.881, 1.0, 12.731, 1.097, 1.021, -9.69, 0.701, 1.049],
                     "curve": [0.0, 0.18, 0.5, 0.8, 1.0]]
        let input: [[Double]] = [[0.02, 0.02, 0.02], [0.18, 0.18, 0.18], [0.9, 0.9, 0.9], [1.2, 1.2, 1.2], [0.5, 0.2, 0.2], [0.15, 0.2, 0.6], [0.7, 0.6, 0.1], [0.95, 0.85, 0.8], [0.004, 0.002, 0.006], [0.3, 0.9, 0.2], [0.05, 0.3, 0.9], [0.8, 0.1, 0.6]]
        let output: [[Double]] = [[0.0115456663, 0.0115456661, 0.0115456662], [0.2130605879, 0.2130605856, 0.2130605873], [1.0702864006, 1.0702864095, 1.0702864032], [1.4270485341, 1.427048546, 1.4270485376], [0.6764573692, 0.1912743402, 0.2362936116], [0.0544685885, 0.3045680743, 0.8313756103], [0.9205465227, 0.5655787201, 0.0871332039], [1.1419505305, 0.9910853591, 0.9649100381], [0.0012229922, 0.0011425277, 0.0033886374], [0.609477327, 0.9658632971, 0.245112582], [-0.0090243538, 0.5361702033, 1.1399268112], [0.9684480524, 0.1665941629, 0.733524192]]
        return (st, input, output)
    }()

    /// Rules carrying the fixture's profile.
    static func rulesWithProfile(_ base: LookRules) -> LookRules {
        var r = base
        r.stages["profile"] = profileFixture.stage
        return r
    }

    func testProfileMatchesTheNumpyMirror() throws {
        let f = Self.profileFixture
        let r = Self.rulesWithProfile(rules)
        try r.validate()
        let p = try XCTUnwrap(LookMath.Profile(r))
        XCTAssertFalse(p.isIdentity)
        for (i, o) in zip(f.input, f.output) {
            let got = LookMath.profile(LookMath.RGB(r: i[0], g: i[1], b: i[2]), p, r)
            XCTAssertEqual(got.r, o[0], accuracy: 1e-6, "\(i)"); XCTAssertEqual(got.g, o[1], accuracy: 1e-6, "\(i)"); XCTAssertEqual(got.b, o[2], accuracy: 1e-6, "\(i)")
        }
    }

    func testProfileKeepsGreyGreyAndMonotoneAndIdentityWithoutTables() throws {
        let r = Self.rulesWithProfile(rules)
        let p = try XCTUnwrap(LookMath.Profile(r))
        var last = -1.0
        for v in ramp {
            let out = LookMath.profile(.gray(v), p, r)
            XCTAssertTrue(out.isNeutral(tolerance: 1e-6), "grey \(v) → \(out)")
            XCTAssertGreaterThanOrEqual(out.r, last - 1e-9, "not monotone at \(v)")
            last = out.r
        }
        var plain = rules!
        plain.stages["profile"] = LookRules.Stage()
        let id = try XCTUnwrap(LookMath.Profile(plain))
        XCTAssertTrue(id.isIdentity)
        let c = LookMath.RGB(r: 0.3, g: 0.5, b: 0.2), same = LookMath.profile(c, id, plain)
        XCTAssertEqual(same.r, c.r, accuracy: 1e-9); XCTAssertEqual(same.g, c.g, accuracy: 1e-9); XCTAssertEqual(same.b, c.b, accuracy: 1e-9)
        // The shipped rules carry the fitted profile (fit 4, 2026-11-12): grey stays grey and monotone there too.
        let shipped = try XCTUnwrap(LookMath.Profile(rules), "the shipped rules carry the camera profile")
        XCTAssertFalse(shipped.isIdentity)
        last = -1.0
        for v in ramp {
            let out = LookMath.profile(.gray(v), shipped, rules)
            XCTAssertTrue(out.isNeutral(tolerance: 1e-6), "shipped: grey \(v) → \(out)")
            XCTAssertGreaterThanOrEqual(out.r, last - 1e-9, "shipped: not monotone at \(v)")
            last = out.r
        }
    }

    func testProfileValidationRefusesABrokenTable() throws {
        var r = Self.rulesWithProfile(rules)
        r.stages["profile"]?.tables?["curve"] = [0.0, 0.5, 0.4, 0.8, 1.0]
        XCTAssertThrowsError(try r.validate(), "a falling curve")
        r = Self.rulesWithProfile(rules)
        r.stages["profile"]?.tables?["hsm"]?[2] = 1.2
        XCTAssertThrowsError(try r.validate(), "valScale off 1 where saturation is 0")
        r = Self.rulesWithProfile(rules)
        r.stages["profile"]?.tables?["hsm"]?.removeLast()
        XCTAssertThrowsError(try r.validate(), "a table of the wrong size")
        XCTAssertNotEqual(Self.rulesWithProfile(rules).profileSignature, rules.profileSignature)
    }

    func testRulesFileLoadsAndIsCanonical() throws {
        XCTAssertEqual(rules.order, LookRules.canonicalOrder)
        XCTAssertEqual(rules.lookStages, ["camera", "exposure", "whiteBalance", "whitesBlacks", "tone", "contrast", "dehaze", "curve", "colour", "mixer", "grade", "clarity", "sharpen", "vignette"])
        for s in rules.lookStages { XCTAssertNotNil(rules.stages[s], s) }
        XCTAssertNoThrow(try rules.validate())
        var bad = rules!; bad.order = ["exposure", "rawDevelop", "outputTransform"]
        XCTAssertThrowsError(try bad.validate())
        XCTAssertEqual(try LookRules.load(json: try rules.encoded()), rules, "rules survive a re-encode (the loop rewrites the file)")
    }

    /// A rules file written before a stage existed still loads: the stage takes its canonical
    /// place with the code's own numbers, and every other stage keeps the file's.
    func testRulesFilesFromBeforeAStageExistedStillLoad() throws {
        var old = rules!
        for (name, _) in LookRules.addedStages { old.order.removeAll { $0 == name }; old.stages[name] = nil }
        XCTAssertThrowsError(try old.validate(), "as decoded, it names too few stages")
        let loaded = try LookRules.load(json: try old.encoded())
        XCTAssertEqual(loaded.order, LookRules.canonicalOrder)
        for (name, _) in LookRules.addedStages { XCTAssertEqual(loaded.stages[name], LookRules.Stage()) }
        XCTAssertEqual(loaded.stages["tone"], rules.stages["tone"]); XCTAssertEqual(loaded.stages["vignette"], rules.stages["vignette"])
        // The code's fallbacks are the shipped numbers: the same render with or without the entries.
        for text in ["tc:+30,-10,+20", "crv:0,0.05/0.4,0.5/1,0.95 crvb:0,0/0.5,0.4/1,1", "ev:+0.50 con:+20 tc:-40,+25,0 sat:+10",
                     "grade.sh.h:200 grade.sh.s:60 grade.sh.l:-20 grade.mid.l:+20 grade.hi.h:40 grade.hi.s:50 grade.blend:70 grade.bal:+20 grade.lift:20"] {
            let look = try Look.parse(text)
            for c in [LookMath.RGB.gray(0.18), LookMath.RGB(r: 0.6, g: 0.35, b: 0.25)] {
                XCTAssertEqual(LookMath.flat(c, look: look, asShot: asShot, rules: loaded), LookMath.flat(c, look: look, asShot: asShot, rules: rules), text)
            }
        }
    }

    /// A look that uses none of the added keys (and no vignette amount, see below) goes through
    /// none of the added or changed stages: the chain gives what the stages that existed before
    /// give, bit for bit, with the added stages named in the order or not.
    func testLooksWithoutTheAddedKeysRenderAsBefore() throws {
        var before = rules!
        for (name, _) in LookRules.addedStages { before.order.removeAll { $0 == name } }          // the order as it was
        let colours: [LookMath.RGB] = [.gray(0.02), .gray(0.18), .gray(0.9), .gray(1.1), LookMath.RGB(r: 0.5, g: 0.2, b: 0.2), LookMath.RGB(r: 0.15, g: 0.2, b: 0.6), LookMath.RGB(r: 0.7, g: 0.6, b: 0.1)]
        var looks = sweep.filter { $0.0 != "Dehaze" }.map { Look.single($0.0, $0.1, asShot: asShot)! }     // dhz is an added key
        for s in ["ev:+0.70 wb:5200/+3 con:+12 hl:-40 sh:+25 wh:0 bl:-8 vib:+10 sat:0 clr:+15 shp:30 vig:0", "ev:-1.20 con:-30 hl:+50 sh:-40 wh:+30 bl:+20 vib:-40 sat:+25",
                  "ev:+0.30 wb:3200/-20 con:+40 bw:1 nr:30 crop:0.1,0.1,0.8,0.8/2", "", "con:+35 rot:90"] { looks.append(try Look.parse(s)) }
        // Not `vig`: ruled 2026-10-05, the vignette moved to the page's scale (Roundness 0 the frame's
        // ellipse, the page's midpoint and feather), so a look with an amount renders differently from
        // before on purpose. With vig:0 the stage does not run and everything here holds.
        for i in looks.indices { looks[i].vignette = 0 }
        for look in looks {
            XCTAssertFalse(look.runs("curve")); XCTAssertFalse(look.runs("mixer")); XCTAssertFalse(look.runs("grade")); XCTAssertFalse(look.runs("vignette"))
            for c in colours {
                let a = LookMath.flat(c, look: look, asShot: asShot, rules: rules, vignetteR: 0.8), b = LookMath.flat(c, look: look, asShot: asShot, rules: before, vignetteR: 0.8)
                XCTAssertTrue(a.r == b.r && a.g == b.g && a.b == b.b, "\(look.format()) on \(c): \(a) vs \(b)")
            }
        }
    }

    // MARK: curve (the tone curve)

    private func curved(_ text: String, _ c: LookMath.RGB) throws -> LookMath.RGB { LookMath.flat(c, look: try Look.parse(text), asShot: asShot, rules: rules) }
    private func perc(_ v: Double) -> Double { LookMath.perceptual(v, rules) }

    func testToneCurveSplineIsThePagesAndNeverFalls() throws {
        typealias P = Look.ToneCurve.Point
        // The page's cSpline on three points, worked by hand: slopes 1.2 and 0.8, tangents 1.2, 1.0, 0.8.
        let f = LookMath.CurveSpline([P(0, 0), P(0.5, 0.6), P(1, 1)])
        XCTAssertEqual(f(0.25), 0.3125, accuracy: 1e-12); XCTAssertEqual(f(0.5), 0.6, accuracy: 1e-12); XCTAssertEqual(f(0), 0); XCTAssertEqual(f(1), 1)
        XCTAssertEqual(f(0.75), 0.5 * 0.6 + 0.125 * 0.5 * 1.0 + 0.5 * 1.0 - 0.125 * 0.5 * 0.8, accuracy: 1e-12)
        // Two points are a straight line; beyond the first and last point the curve is flat.
        let line = LookMath.CurveSpline([P(0.2, 0.1), P(0.8, 0.9)])
        XCTAssertEqual(line(0.5), 0.5, accuracy: 1e-12); XCTAssertEqual(line(0.1), 0.1); XCTAssertEqual(line(0.95), 0.9)
        XCTAssertEqual(LookMath.CurveSpline([])(0.37), 0.37); XCTAssertEqual(LookMath.CurveSpline([P(0.5, 0.2)])(0.37), 0.37)
        // A point dragged below its left neighbour: raised to it. The dip becomes a flat span.
        let fallen = [P(0, 0), P(0.3, 0.8), P(0.6, 0.2), P(1, 1)]
        XCTAssertEqual(LookMath.curveRepaired(fallen), [P(0, 0), P(0.3, 0.8), P(0.6, 0.8), P(1, 1)])
        XCTAssertEqual(LookMath.curveRepaired([P(0, 1.4), P(0.5, -3), P(1, 0.5)]), [P(0, 1), P(0.5, 1), P(1, 1)], "y is kept in 0…1 first")
        let rising = [P(0, 0.1), P(0.4, 0.3), P(1, 0.9)]
        XCTAssertEqual(LookMath.curveRepaired(rising), rising, "a rising curve is untouched")
        let g = LookMath.CurveSpline(fallen)
        XCTAssertEqual(g(0.3), 0.8, accuracy: 1e-12); XCTAssertEqual(g(0.45), 0.8, accuracy: 1e-12); XCTAssertEqual(g(0.6), 0.8, accuracy: 1e-12)
        // Whatever the points (seeded, most of them falling somewhere), the spline and the tables never fall.
        var seed: UInt64 = 0x1234_5678_9abc_def1
        func next() -> Double { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Double(seed >> 11) / Double(1 << 53) }
        for _ in 0..<300 {
            let n = 2 + Int(next() * 9)
            var xs = (0..<n).map { _ in (next() * 10000).rounded() / 10000 }.sorted()
            for i in 1..<n where xs[i] <= xs[i - 1] { xs[i] = xs[i - 1] + 0.0001 }
            func points() -> [P] { xs.map { P(min(1, $0), next() < 0.15 ? 2 * next() - 0.5 : next()) } }
            let s = LookMath.CurveSpline(points())
            var last = -1.0
            for i in 0...2000 { let y = s(Double(i) / 2000); XCTAssertGreaterThanOrEqual(y, last - 1e-12, "spline fell at \(Double(i) / 2000): \(s.xs) \(s.ys)"); XCTAssertTrue(y >= 0 && y <= 1); last = y }
            var curve = Look.ToneCurve(); curve.rgb = points(); curve.red = points(); curve.blue = points()
            let t = LookMath.curveTables(curve, rules)
            for table in [t.r, t.g, t.b] {
                XCTAssertEqual(table.count, LookMath.curveNodes)
                for (a, b) in zip(table, table.dropFirst()) { XCTAssertGreaterThanOrEqual(b, a); XCTAssertTrue(a >= 0 && b <= 1) }
            }
        }
    }

    func testToneCurveStage() throws {
        // No curve: no stage, the colour itself.
        XCTAssertEqual(try curved("tc:0,0,0 crv:0,0/1,1", .gray(0.3)), .gray(0.3))
        let identity = LookMath.curveTables(Look.ToneCurve(), rules)
        for (i, v) in identity.g.enumerated() { XCTAssertEqual(v, Double(i) / 255, accuracy: 1e-15) }
        // The region sliders move the curve at a quarter, a half, three quarters (display-referred): ±50 is ±0.25.
        let per = rules.k("curve", "regionPerUnit", 0.005)
        XCTAssertEqual(perc(try curved("tc:0,+20,0", .gray(LookMath.linear(0.5, rules))).g), 0.5 + 20 * per, accuracy: 2e-3)
        XCTAssertEqual(perc(try curved("tc:-30,0,0", .gray(LookMath.linear(0.25, rules))).g), 0.25 - 30 * per, accuracy: 2e-3)
        XCTAssertEqual(perc(try curved("tc:0,0,+50", .gray(LookMath.linear(0.75, rules))).g), 1.0, accuracy: 2e-3)
        XCTAssertEqual(try curved("tc:+50,+50,+50", .gray(0)).g, 0, accuracy: 1e-12); XCTAssertEqual(try curved("tc:-50,-50,-50", .gray(1)).g, 1, accuracy: 1e-12)
        // A point curve: through its points, flat beyond its ends (a lifted black, a lowered white).
        XCTAssertEqual(perc(try curved("crv:0,0/0.5,0.6/1,1", .gray(LookMath.linear(0.25, rules))).g), 0.3125, accuracy: 2e-3)
        XCTAssertEqual(perc(try curved("crv:0,0.1/1,0.9", .gray(0)).g), 0.1, accuracy: 1e-9); XCTAssertEqual(perc(try curved("crv:0,0.1/1,0.9", .gray(1)).g), 0.9, accuracy: 1e-9)
        // Above white the curve goes on at slope 1 from where it ended.
        XCTAssertEqual(perc(try curved("crv:0,0.1/1,0.9", .gray(LookMath.linear(1.1, rules))).g), 1.0, accuracy: 1e-9)
        XCTAssertEqual(try curved("tc:0,+20,0", .gray(1.3)).g, 1.3, accuracy: 1e-9)
        // With points set for all channels the region sliders are a read-out, not a second curve (as on the page).
        XCTAssertEqual(try curved("tc:+40,-30,+10 crv:0,0/0.5,0.6/1,1", .gray(0.2)), try curved("crv:0,0/0.5,0.6/1,1", .gray(0.2)))
        XCTAssertNotEqual(try curved("tc:+40,-30,+10 crvr:0,0/0.5,0.6/1,1", .gray(0.2)), try curved("crvr:0,0/0.5,0.6/1,1", .gray(0.2)), "a channel curve does not replace them")
        // Composite, then channel: red through both curves, green and blue through the first only.
        let both = try curved("crv:0,0/0.5,0.6/1,1 crvr:0,0/0.5,0.4/1,1", .gray(0.2)), first = try curved("crv:0,0/0.5,0.6/1,1", .gray(0.2))
        XCTAssertEqual(both.g, first.g); XCTAssertEqual(both.b, first.b)
        XCTAssertEqual(perc(both.r), LookMath.CurveSpline([.init(0, 0), .init(0.5, 0.4), .init(1, 1)])(perc(first.r)), accuracy: 2e-3)
        XCTAssertLessThan(both.r, first.r)
    }

    /// Monotonic on a grey ramp whatever the curve; grey in → grey out for the all-channels
    /// curve and the region sliders (the channel curves tint by design, as white balance does).
    func testToneCurveIsMonotonicAndKeepsGreyGrey() throws {
        let curves = ["tc:+50,+50,+50", "tc:-50,-50,-50", "tc:+50,-50,+50", "tc:-50,+50,-50", "tc:+10,0,-8", "tc:0,0,+1",
                      "crv:0,0/0.25,0.2/0.6,0.7125/1,1", "crv:0,0.2/1,0.8", "crv:0,1/1,0", "crv:0,0/0.3,0.8/0.6,0.2/1,1", "crv:0.3,0/0.7,1", "crv:0,0/0.02,1/0.04,0/0.06,1/1,1",
                      "crv:0,0.5/1,0.5", "tc:+20,0,0 crv:0,0/0.5,0.3/1,1"]
        let channels = ["crvr:0,0.05/1,1", "crvg:0,0/0.5,0.2/1,0.6 crvb:0,1/1,0", "crv:0,0/0.5,0.6/1,1 crvr:0,0/0.3,0.9/0.6,0.1/1,1 crvb:0,0.3/1,0.7", "tc:-20,+30,0 crvg:0,0/0.5,0.7/1,1"]
        for text in curves + channels {
            var last = -1.0
            for v in ramp {
                let out = try curved(text, .gray(v)), y = luma(out)
                XCTAssertGreaterThanOrEqual(y, last - 1e-12, "\(text) at grey \(v): \(y) < \(last)")
                XCTAssertTrue(y.isFinite && out.r >= 0 && out.g >= 0 && out.b >= 0)
                if !channels.contains(text) { XCTAssertTrue(out.r == out.g && out.g == out.b, "\(text) tinted grey \(v): \(out)") }
                last = y
            }
        }
        XCTAssertFalse(try curved("crvr:0,0.05/1,1", .gray(0.18)).isNeutral, "a channel curve is a colour control")
        // And in the whole chain, after the other tone stages.
        var last = -1.0
        for v in ramp {
            let out = try curved("ev:+0.50 con:+30 hl:-40 sh:+30 wh:+20 bl:-10 tc:+30,-20,+25 crv:0,0/0.3,0.5/0.6,0.4/1,1 sat:+20 vib:-10", .gray(v))
            XCTAssertGreaterThanOrEqual(luma(out), last - 1e-9); XCTAssertTrue(out.isNeutral, "\(out)"); last = luma(out)
        }
    }

    // MARK: mixer (the colour mixer)

    private func hueChroma(_ c: LookMath.RGB) -> (h: Double, C: Double, L: Double) {
        let lab = LookMath.toOklab(c)
        var h = atan2(lab.b, lab.a) * 180 / .pi
        if h < 0 { h += 360 }
        return (h, hypot(lab.a, lab.b), lab.L)
    }
    private func hueGap(_ a: Double, _ b: Double) -> Double { let d = abs(a - b).truncatingRemainder(dividingBy: 360); return d > 180 ? 360 - d : d }
    /// A colour of the given Oklab hue, lightness and chroma (inside sRGB for the values used here).
    private func colour(hue: Double, L: Double = 0.7, C: Double = 0.08) -> LookMath.RGB {
        LookMath.fromOklab(L, C * cos(hue * .pi / 180), C * sin(hue * .pi / 180))
    }
    /// A deterministic spread of the 24 values, some of them at the ends of the range.
    private func mixers() -> [Look.Mixer] {
        var seed: UInt64 = 0x9e37_79b9_7f4a_7c15
        func next() -> Double { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Double(seed >> 11) / Double(1 << 53) }
        func eight() -> [Double] { (0..<8).map { _ in let v = next(); return v < 0.15 ? -100 : v > 0.85 ? 100 : (200 * next() - 100).rounded() } }
        var out: [Look.Mixer] = []
        for _ in 0..<40 { out.append(Look.Mixer(hue: eight(), saturation: eight(), luminance: eight())) }
        out.append(Look.Mixer(hue: Array(repeating: 100, count: 8), saturation: Array(repeating: 100, count: 8), luminance: Array(repeating: 100, count: 8)))
        out.append(Look.Mixer(hue: Array(repeating: -100, count: 8), saturation: Array(repeating: -100, count: 8), luminance: Array(repeating: -100, count: 8)))
        return out
    }

    func testMixerBandWeightsAreSmoothAndSumToOne() {
        let centres = LookMath.mixerCentres(rules)
        XCTAssertEqual(centres.count, Look.Mixer.colours.count)
        XCTAssertEqual(centres, centres.sorted(), "the centres ascend, red first"); XCTAssertEqual(Set(centres).count, 8)
        XCTAssertTrue(centres.allSatisfy { $0 >= 0 && $0 < 360 })
        XCTAssertEqual(LookMath.mixerCentres(LookRules()), LookMath.mixerHueDefaults, "the code's fallbacks")
        XCTAssertEqual(centres, LookMath.mixerHueDefaults, "…are the shipped numbers")
        var last = LookMath.mixerWeights(hueDegrees: 359.99, centres: centres)
        for step in 0...3600 {
            let h = Double(step) / 10
            let w = LookMath.mixerWeights(hueDegrees: h, centres: centres)
            XCTAssertEqual(w.reduce(0, +), 1, accuracy: 1e-12, "at \(h)")
            XCTAssertTrue(w.allSatisfy { $0 >= 0 && $0 <= 1 }); XCTAssertLessThanOrEqual(w.filter { $0 > 0 }.count, 2)
            for (a, b) in zip(w, last) { XCTAssertLessThan(abs(a - b), 0.02, "a weight jumped at \(h)") }          // smooth, across 0° too
            last = w
        }
        // Each band is alone at its own centre, and shares evenly half way to its neighbour.
        for (i, c) in centres.enumerated() {
            XCTAssertEqual(LookMath.mixerWeights(hueDegrees: c, centres: centres)[i], 1, accuracy: 1e-12, Look.Mixer.colours[i])
            let next = i == 7 ? centres[0] + 360 : centres[i + 1], mid = (c + next) / 2
            let w = LookMath.mixerWeights(hueDegrees: mid.truncatingRemainder(dividingBy: 360), centres: centres)
            XCTAssertEqual(w[i], 0.5, accuracy: 1e-9); XCTAssertEqual(w[(i + 1) % 8], 0.5, accuracy: 1e-9)
        }
        // The band names mean what they say: sRGB's primaries fall in their bands.
        func band(_ c: LookMath.RGB) -> String { Look.Mixer.colours[LookMath.mixerWeights(hueDegrees: hueChroma(c).h, centres: centres).enumerated().max { $0.element < $1.element }!.offset] }
        XCTAssertEqual(band(LookMath.RGB(r: 1, g: 0, b: 0)), "red"); XCTAssertEqual(band(LookMath.RGB(r: 1, g: 1, b: 0)), "yellow")
        XCTAssertEqual(band(LookMath.RGB(r: 0, g: 1, b: 0)), "green"); XCTAssertEqual(band(LookMath.RGB(r: 0, g: 1, b: 1)), "aqua")
        XCTAssertEqual(band(LookMath.RGB(r: 0, g: 0, b: 1)), "blue"); XCTAssertEqual(band(LookMath.RGB(r: 1, g: 0, b: 1)), "magenta")
        XCTAssertEqual(band(LookMath.RGB(r: 1, g: 0.214, b: 0)), "orange"); XCTAssertEqual(band(LookMath.RGB(r: 0.214, g: 0, b: 1)), "purple")          // sRGB 255,128,0 and 128,0,255, linear
    }

    /// A grey is exactly the same grey for any of the 24 values, so a grey ramp goes through untouched.
    func testMixerLeavesEveryGreyExactlyAsItCame() throws {
        let greys = ramp + [1e-6, 0.003, 0.18, 2.5, 40]
        for m in mixers() {
            var look = Look(); look.mixer = m
            XCTAssertTrue(look.runs("mixer"))
            for v in greys {
                let out = LookMath.mixer(.gray(v), mixer: m, rules)
                XCTAssertTrue(out.r == v && out.g == v && out.b == v, "grey \(v) → \(out) under \(look.format())")
                XCTAssertEqual(LookMath.flat(.gray(v), look: look, asShot: asShot, rules: rules), .gray(v))
            }
            // In a whole look the ramp is as monotonic and as grey as it is without the mixer.
            var whole = try Look.parse("ev:+0.50 con:+30 hl:-40 sh:+30 tc:+20,-10,+15 sat:+30 vib:+20"); let plain = whole
            whole.mixer = m
            var last = -1.0
            for v in ramp {
                let out = LookMath.flat(.gray(v), look: whole, asShot: asShot, rules: rules), y = luma(out)
                XCTAssertGreaterThanOrEqual(y, last - 1e-9); XCTAssertTrue(out.isNeutral, "\(out)"); last = y
                XCTAssertEqual(y, luma(LookMath.flat(.gray(v), look: plain, asShot: asShot, rules: rules)), accuracy: 1e-6 * max(1, y), "the mixer moved a grey")
            }
        }
        // The changes fade in with the chroma: a nearly grey pixel barely moves, whatever its (noisy) hue.
        let all = Look.Mixer(hue: Array(repeating: 100, count: 8), saturation: Array(repeating: 100, count: 8), luminance: Array(repeating: 100, count: 8))
        for hue in stride(from: 0.0, to: 360, by: 15) {
            let near = colour(hue: hue, L: 0.6, C: 1e-4), out = LookMath.mixer(near, mixer: all, rules)
            XCTAssertLessThan(max(abs(out.r - near.r), abs(out.g - near.g), abs(out.b - near.b)), 2e-3, "hue \(hue)")
        }
        // Black and white first: no chroma is left, so the mixer has nothing to act on.
        var bw = Look(); bw.bw = true; let grey = LookMath.flat(LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), look: bw, asShot: asShot, rules: rules)
        bw.mixer = all
        let mixed = LookMath.flat(LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), look: bw, asShot: asShot, rules: rules)
        XCTAssertEqual(mixed.g, grey.g, accuracy: 1e-4); XCTAssertTrue(mixed.isNeutral)
    }

    func testMixerActsOnItsOwnBand() throws {
        let centres = LookMath.mixerCentres(rules)
        // Through Oklab and back a colour returns to about 1e-6 (the matrices' precision).
        func same(_ a: LookMath.RGB, _ b: LookMath.RGB, _ what: String) { XCTAssertEqual(a.r, b.r, accuracy: 1e-5, what); XCTAssertEqual(a.g, b.g, accuracy: 1e-5, what); XCTAssertEqual(a.b, b.b, accuracy: 1e-5, what) }
        let hueStep = rules.k("mixer", "hueDegreesPerUnit", 0.3), satStep = rules.k("mixer", "saturationPerUnit", 0.01)
        for (i, name) in Look.Mixer.colours.enumerated() {
            let own = colour(hue: centres[i]), other = colour(hue: centres[(i + 4) % 8]), before = hueChroma(own)
            var m = Look.Mixer(); m.hue[i] = 50
            var out = hueChroma(LookMath.mixer(own, mixer: m, rules))
            XCTAssertEqual(hueGap(out.h, before.h + 50 * hueStep), 0, accuracy: 0.05, "\(name) hue"); XCTAssertEqual(out.C, before.C, accuracy: 1e-5); XCTAssertEqual(out.L, before.L, accuracy: 1e-5)
            same(LookMath.mixer(other, mixer: m, rules), other, "\(name) hue moved the opposite band")
            m = Look.Mixer(); m.saturation[i] = 40
            out = hueChroma(LookMath.mixer(own, mixer: m, rules))
            XCTAssertEqual(out.C, before.C * (1 + 40 * satStep), accuracy: 1e-5, "\(name) saturation"); XCTAssertEqual(hueGap(out.h, before.h), 0, accuracy: 1e-3); XCTAssertEqual(out.L, before.L, accuracy: 1e-5)
            m.saturation[i] = -100
            XCTAssertTrue(LookMath.mixer(own, mixer: m, rules).isNeutral(tolerance: 1e-5), "\(name) saturation −100 is grey")
            same(LookMath.mixer(other, mixer: m, rules), other, name)
            m = Look.Mixer(); m.luminance[i] = 60
            let up = hueChroma(LookMath.mixer(own, mixer: m, rules)); m.luminance[i] = -60
            let down = hueChroma(LookMath.mixer(own, mixer: m, rules))
            XCTAssertGreaterThan(up.L, before.L, "\(name) luminance"); XCTAssertLessThan(down.L, before.L)
            XCTAssertEqual(up.L / before.L - 1, 60 * rules.k("mixer", "luminancePerUnit", 0.003) * before.C / (before.C + rules.k("mixer", "luminanceChromaKnee", 0.05)), accuracy: 1e-5)
            XCTAssertEqual(hueGap(up.h, before.h), 0, accuracy: 1e-3); XCTAssertEqual(up.C, before.C, accuracy: 1e-5)
            same(LookMath.mixer(other, mixer: m, rules), other, name)
        }
        // Between two bands a colour takes each band's value by its weight, smoothly.
        var m = Look.Mixer(); m.saturation[0] = 100; m.saturation[1] = -100          // red up, orange down
        var last = 10.0
        for h in stride(from: centres[0], through: centres[1], by: 0.5) {
            let c = colour(hue: h), ratio = hueChroma(LookMath.mixer(c, mixer: m, rules)).C / hueChroma(c).C
            XCTAssertLessThanOrEqual(ratio, last + 1e-9); XCTAssertLessThan(last == 10 ? 0 : last - ratio, 0.08, "a jump at hue \(h)"); last = ratio
        }
        XCTAssertEqual(last, 0, accuracy: 1e-5)
        // Nothing negative, nothing NaN, for any values on colours from black to above white.
        for m in mixers() {
            for c in [LookMath.RGB(r: 1, g: 0, b: 0), LookMath.RGB(r: 0, g: 0, b: 1), LookMath.RGB(r: 0.004, g: 0.002, b: 0.006), LookMath.RGB(r: 1.3, g: 0.9, b: 0.2), LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), LookMath.RGB(r: 0, g: 0, b: 0)] {
                let out = LookMath.mixer(c, mixer: m, rules)
                XCTAssertTrue(out.r.isFinite && out.g.isFinite && out.b.isFinite && out.r >= 0 && out.g >= 0 && out.b >= 0, "\(c) → \(out)")
            }
        }
        XCTAssertEqual(LookMath.mixer(LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), mixer: Look.Mixer(), rules), LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), "reset: the colour itself")
    }

    // MARK: grade (colour grading, docs/editing/COLOUR-GRADING.md)

    private func graded(_ text: String, _ c: LookMath.RGB, anchor: LookMath.ToneAnchor = .reference, rules r: LookRules? = nil) throws -> LookMath.RGB {
        LookMath.flat(c, look: try Look.parse(text), asShot: asShot, rules: r ?? rules, anchor: anchor)
    }
    private func form(_ text: String, centres: [Double]? = nil) throws -> LookMath.GradeForm {
        LookMath.GradeForm(try Look.parse(text).grade, centres: centres ?? LookMath.gradeCentres(rules), rules)
    }
    /// Colours inside the gamut, dark to bright, and greys from black to above white.
    private let gradeColours: [LookMath.RGB] = [.gray(0), .gray(0.004), .gray(0.18), .gray(0.9), .gray(1.2), LookMath.RGB(r: 0.5, g: 0.2, b: 0.2), LookMath.RGB(r: 0.15, g: 0.2, b: 0.6),
                                                LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), LookMath.RGB(r: 0.02, g: 0.03, b: 0.05), LookMath.RGB(r: 0.05, g: 0.3, b: 0.9), LookMath.RGB(r: 0.7, g: 0.6, b: 0.1), LookMath.RGB(r: 0.95, g: 0.85, b: 0.8)]
    /// A deterministic spread of grades, some at the ends of their ranges.
    private func grades(_ n: Int = 40, colour: Bool = true) -> [Look.Grade] {
        var seed: UInt64 = 0x9E3779B97F4A7C15
        func next() -> Double { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Double(seed >> 11) / Double(1 << 53) }
        func pick(_ lo: Double, _ hi: Double) -> Double { let u = next(); return u < 0.15 ? lo : u > 0.85 ? hi : (lo + (hi - lo) * next()).rounded() }
        return (0..<n).map { i in
            var g = Look.Grade()
            for region in Look.Grade.regions {
                var w = Look.Grade.Wheel(); w.hue = (next() * 359).rounded(); w.sat = colour ? pick(0, 100) : 0; w.lum = pick(-100, 100)
                g[keyPath: region.field] = w
            }
            g.blend = pick(0, 100); g.balance = pick(-100, 100); g.lift = i % 3 == 0 ? pick(0, 100) : 0; g.skin = i % 2 == 0
            return g
        }
    }

    /// Every key at rest is nothing: a hue with no amount, Blending, Balance, the relative switch and
    /// the skin switch alone do not run the stage, and the stage with nothing set gives the colour back.
    func testGradeAtRestIsNothing() throws {
        for text in ["grade.sh.h:200", "grade.all.h:359", "grade.blend:80", "grade.bal:-40", "grade.rel:1", "grade.skin:0", "grade.mid.h:120 grade.hi.h:30 grade.blend:10 grade.bal:+70 grade.rel:1 grade.skin:0"] {
            let look = try Look.parse(text)
            XCTAssertTrue(look.grade.isNeutral, text); XCTAssertFalse(look.runs("grade"), text)
            let anchor = LookMath.ToneAnchor(mean: 0.1, tones: [0.02, 0.12, 0.6])
            for c in gradeColours {
                XCTAssertEqual(LookMath.flat(c, look: look, asShot: asShot, rules: rules, anchor: anchor), LookMath.flat(c, look: Look(), asShot: asShot, rules: rules, anchor: anchor), text)
                XCTAssertEqual(LookMath.grade(c, form: LookMath.GradeForm(look.grade, centres: LookMath.gradeCentres(rules), rules)), c, "\(text): the colour itself")
            }
        }
        for text in ["grade.sh.s:1", "grade.mid.l:-1", "grade.hi.l:+1", "grade.all.s:1", "grade.all.l:+1", "grade.lift:1"] {
            let look = try Look.parse(text)
            XCTAssertTrue(look.runs("grade"), text); XCTAssertFalse(look.isNeutral, text)
            XCTAssertEqual(rules.lookStages.filter(look.runs), ["grade"], text)
        }
    }

    /// The regions are a partition of unity on Oklab L: never negative, summing to 1 for every
    /// Blending, Balance and set of centres, shadows falling and highlights rising with L. Blending
    /// widens the overlap, Balance moves the split, and three equal wheels are the global wheel.
    func testGradeRegionsSumToOne() throws {
        let sets: [[Double]] = [LookMath.gradeCentres(rules), [0.05, 0.13, 0.21], [0.4, 0.9, 0.97], [0.3, 0.3, 0.3]]
        for centres in sets {
            for blend in [0.0, 10, 50, 85, 100] {
                for balance in [-100.0, -40, 0, 40, 100] {
                    var g = Look.Grade(); g.blend = blend; g.balance = balance
                    let f = LookMath.GradeForm(g, centres: centres, rules)
                    var lastS = 2.0, lastH = -1.0
                    for i in -20...240 {
                        let w = LookMath.gradeWeights(L: Double(i) / 200, form: f)
                        XCTAssertTrue(w.shadows >= 0 && w.midtones >= 0 && w.highlights >= 0, "\(centres) blend \(blend) bal \(balance) at \(i): \(w)")
                        XCTAssertEqual(w.shadows + w.midtones + w.highlights, 1, accuracy: 1e-12)
                        XCTAssertLessThanOrEqual(w.shadows, lastS + 1e-12); XCTAssertGreaterThanOrEqual(w.highlights, lastH - 1e-12)
                        lastS = w.shadows; lastH = w.highlights
                    }
                }
            }
        }
        // At rest (Blending 50, Balance 0): black is all shadows, white all highlights, each centre mostly its own region, and no step.
        let rest = try form(""), c = LookMath.gradeCentres(rules)
        XCTAssertEqual(LookMath.gradeWeights(L: 0, form: rest).shadows, 1, accuracy: 1e-12); XCTAssertEqual(LookMath.gradeWeights(L: 1, form: rest).highlights, 1, accuracy: 1e-12)
        XCTAssertGreaterThan(LookMath.gradeWeights(L: c[0], form: rest).shadows, 0.99); XCTAssertGreaterThan(LookMath.gradeWeights(L: c[1], form: rest).midtones, 0.99); XCTAssertGreaterThan(LookMath.gradeWeights(L: c[2], form: rest).highlights, 0.99)
        var last = LookMath.gradeWeights(L: 0, form: rest)
        for i in 1...200 {
            let w = LookMath.gradeWeights(L: Double(i) / 200, form: rest)
            XCTAssertLessThan(max(abs(w.shadows - last.shadows), abs(w.midtones - last.midtones), abs(w.highlights - last.highlights)), 0.03, "a step at \(i)")
            last = w
        }
        // Blending: the midtones reach into the shadows' centre only when it is wide.
        XCTAssertEqual(LookMath.gradeWeights(L: c[0], form: try form("grade.blend:0")).midtones, 0, accuracy: 1e-12)
        XCTAssertGreaterThan(LookMath.gradeWeights(L: c[0], form: try form("grade.blend:100")).midtones, 0.05)
        // Balance: above 0 more of the picture counts as highlights, below 0 as shadows.
        let at = (c[1] + c[2]) / 2
        XCTAssertGreaterThan(LookMath.gradeWeights(L: at, form: try form("grade.bal:+50")).highlights, LookMath.gradeWeights(L: at, form: rest).highlights + 0.1)
        XCTAssertLessThan(LookMath.gradeWeights(L: at, form: try form("grade.bal:-50")).highlights, LookMath.gradeWeights(L: at, form: rest).highlights - 0.1)
        XCTAssertGreaterThan(LookMath.gradeWeights(L: 0.4, form: try form("grade.bal:-50")).shadows, LookMath.gradeWeights(L: 0.4, form: rest).shadows + 0.1)
        // Equal wheels are a global shift (with the wheels' own strengths equal).
        var even = rules!
        for n in ["shadowsChroma", "midtonesChroma", "highlightsChroma", "globalChroma"] { even.stages["grade"]?.coefficients[n] = 1 }
        for colour in gradeColours {
            let three = try graded("grade.sh.h:200 grade.sh.s:40 grade.mid.h:200 grade.mid.s:40 grade.hi.h:200 grade.hi.s:40 grade.bal:+30 grade.blend:20", colour, rules: even)
            let one = try graded("grade.all.h:200 grade.all.s:40", colour, rules: even)
            XCTAssertEqual(three.r, one.r, accuracy: 1e-12); XCTAssertEqual(three.g, one.g, accuracy: 1e-12); XCTAssertEqual(three.b, one.b, accuracy: 1e-12)
        }
    }

    /// A colour move never changes brightness: hue and amount leave Oklab L where it was, for every
    /// hue at full amount (so no channel was clamped either: the roll-off kept it inside), a grey
    /// takes the wheel's own hue, and the amount grows the colour steadily.
    func testGradeColourKeepsLightness() throws {
        for hue in stride(from: 0.0, to: 360, by: 30) {
            for region in ["sh", "mid", "hi", "all"] {
                let text = "grade.\(region).h:\(Int(hue)) grade.\(region).s:100 grade.skin:0"
                for c in gradeColours where c.r <= 1 {
                    let out = try graded(text, c)
                    XCTAssertEqual(LookMath.toOklab(out).L, LookMath.toOklab(c).L, accuracy: 1e-6, "\(text) on \(c): \(out)")
                    XCTAssertTrue(out.r.isFinite && out.g.isFinite && out.b.isFinite && min(out.r, out.g, out.b) >= 0, "\(text) on \(c): \(out)")
                }
            }
            // A mid grey under the global wheel: the wheel's hue, more colour with more amount, never a jump.
            var last = 0.0
            for s in stride(from: 0, through: 100, by: 5) {
                let out = hueChroma(try graded("grade.all.h:\(Int(hue)) grade.all.s:\(s)", .gray(0.18)))
                if s > 0 { XCTAssertEqual(hueGap(out.h, LookMath.gradeHue(hue, rules)), 0, accuracy: 0.05, "hue \(hue) amount \(s)") }
                XCTAssertGreaterThanOrEqual(out.C, last - 1e-9, "hue \(hue) amount \(s)"); XCTAssertLessThan(out.C - last, 0.012, "a jump at hue \(hue) amount \(s)")
                last = out.C
            }
            XCTAssertGreaterThan(last, 0.03, "hue \(hue): full amount is a clear colour")
        }
        // The amount fades to nothing at black and at white (the envelope): no coloured blacks, no coloured whites.
        for text in ["grade.all.h:200 grade.all.s:100", "grade.sh.h:240 grade.sh.s:100 grade.hi.h:40 grade.hi.s:100"] {
            XCTAssertEqual(try graded(text, .gray(0)), .gray(0), text); XCTAssertTrue(try graded(text, .gray(1)).isNeutral(tolerance: 1e-6), text)
            XCTAssertEqual(try graded(text, .gray(1.2)), .gray(1.2), "\(text): past white is the output transform's")
            // against the colour each wheel gives its own region's centre (grey = L cubed)
            let c = LookMath.gradeCentres(rules), dark = hueChroma(try graded(text, .gray(0.0001))).C, bright = hueChroma(try graded(text, .gray(0.97))).C
            XCTAssertLessThan(dark, 0.4 * hueChroma(try graded(text, .gray(pow(c[0], 3)))).C, text); XCTAssertLessThan(bright, 0.4 * hueChroma(try graded(text, .gray(pow(c[2], 3)))).C, text)
        }
    }

    /// Lightness never folds: Oklab L rises with the grey for any grade (wheels, lightness, lift,
    /// Blending, Balance), and with no amount on any wheel a grey stays grey and its luma rises too.
    func testGradeLightnessNeverFallsOnAGreyRamp() throws {
        for (i, g) in grades().enumerated() {
            var look = Look(); look.grade = g
            var last = -1.0
            for v in ((0...40).map { Double($0) / 2000 } + ramp).sorted() {
                let out = LookMath.flat(.gray(v), look: look, asShot: asShot, rules: rules)
                let L = LookMath.toOklab(out).L
                XCTAssertTrue(out.r.isFinite && out.g.isFinite && out.b.isFinite && min(out.r, out.g, out.b) >= 0, "grade \(i) (\(look.format())) at grey \(v): \(out)")
                XCTAssertGreaterThanOrEqual(L, last - 1e-7, "grade \(i) (\(look.format())) at grey \(v)")
                last = L
            }
        }
        for (i, g) in grades(colour: false).enumerated() {
            var look = Look(); look.grade = g
            var last = -1.0
            for v in ramp {
                let out = LookMath.flat(.gray(v), look: look, asShot: asShot, rules: rules)
                XCTAssertTrue(out.isNeutral(tolerance: 1e-6), "grade \(i) (\(look.format())) at grey \(v): \(out)")       // Oklab there and back: its matrices' own rounding
                XCTAssertGreaterThanOrEqual(luma(out), last - 1e-9, "grade \(i) (\(look.format())) at grey \(v)"); last = luma(out)
            }
        }
        // A region's lightness moves that region: shadows up brightens a dark grey more than a bright one, and the ends stay.
        let up = try form("grade.sh.l:+60"), down = try form("grade.hi.l:-60"), c = LookMath.gradeCentres(rules)
        XCTAssertGreaterThan(LookMath.gradeLuminance(c[0], form: up) - c[0], 0.03); XCTAssertEqual(LookMath.gradeLuminance(c[2], form: up), c[2], accuracy: 1e-9)
        XCTAssertLessThan(LookMath.gradeLuminance(c[2], form: down) - c[2], -0.03); XCTAssertEqual(LookMath.gradeLuminance(c[0], form: down), c[0], accuracy: 1e-9)
        for f in [up, down] { XCTAssertEqual(LookMath.gradeLuminance(0, form: f), 0); XCTAssertEqual(LookMath.gradeLuminance(1, form: f), 1); XCTAssertEqual(LookMath.gradeLuminance(1.1, form: f), 1.1) }
        // A lightness move keeps the colour's hue and its saturation (a and b follow L).
        let skin = LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), lit = hueChroma(try graded("grade.all.l:+50", skin)), was = hueChroma(skin)
        XCTAssertGreaterThan(lit.L, was.L + 0.02); XCTAssertEqual(hueGap(lit.h, was.h), 0, accuracy: 1e-3); XCTAssertEqual(lit.C / lit.L, was.C / was.L, accuracy: 1e-6)
    }

    /// Black is lifted only by `grade.lift`. Without it black stays black under any grade and the
    /// darkest tones keep their lightness; with it black rises, takes the shadows' colour, and
    /// white stays where it was.
    func testGradeLiftsBlackOnlyWhenAsked() throws {
        for (i, g) in grades().enumerated() where g.lift == 0 {
            var look = Look(); look.grade = g
            XCTAssertEqual(LookMath.flat(.gray(0), look: look, asShot: asShot, rules: rules), .gray(0), "grade \(i) (\(look.format()))")
        }
        for text in ["grade.sh.h:200 grade.sh.s:100", "grade.all.h:30 grade.all.s:100 grade.blend:100 grade.bal:-100", "grade.sh.h:240 grade.sh.s:100 grade.mid.h:120 grade.mid.s:100 grade.hi.h:40 grade.hi.s:100"] {
            for v in [1e-6, 1e-5, 1e-4, 1e-3] {
                let out = try graded(text, .gray(v))
                XCTAssertEqual(LookMath.toOklab(out).L, LookMath.toOklab(.gray(v)).L, accuracy: 1e-7, "\(text) at \(v): \(out)")
                XCTAssertLessThan(max(out.r, out.g, out.b), 12 * v, "\(text) at \(v): \(out)")
            }
        }
        let lifted = try graded("grade.lift:60", .gray(0))
        XCTAssertTrue(lifted.isNeutral(tolerance: 1e-6)); XCTAssertEqual(LookMath.toOklab(lifted).L, 60 * rules.k("grade", "liftPerUnit", 0.0012), accuracy: 1e-9)
        XCTAssertEqual(try graded("grade.lift:100", .gray(1)), .gray(1)); XCTAssertEqual(try graded("grade.lift:100", .gray(1.2)), .gray(1.2))
        for v in ramp where v < 1 { XCTAssertGreaterThan(luma(try graded("grade.lift:40", .gray(v))), v, "lift at \(v)") }
        XCTAssertLessThan(luma(try graded("grade.lift:40", .gray(0.5))) - 0.5, luma(try graded("grade.lift:40", .gray(0.01))) - 0.01, "the lift fades toward white")
        // Matte with a colour: the lifted black takes the shadows' hue.
        let matte = hueChroma(try graded("grade.sh.h:200 grade.sh.s:80 grade.lift:80", .gray(0)))
        XCTAssertGreaterThan(matte.C, 0.005); XCTAssertEqual(hueGap(matte.h, LookMath.gradeHue(200, rules)), 0, accuracy: 0.5)
    }

    /// The wheel's degrees are Lightroom's and Skim's (0 red, 60 yellow, … 300 magenta), mapped to
    /// Oklab's own angles for those colours: rising all the way round, wrapping at 360.
    func testGradeHueWheel() throws {
        for (wheel, oklab) in zip([0.0, 60, 120, 180, 240, 300], LookMath.gradeHueDefaults) { XCTAssertEqual(LookMath.gradeHue(wheel, rules), rules.k("grade", LookMath.gradeHueNames[Int(wheel) / 60], oklab), accuracy: 1e-12) }
        XCTAssertEqual(LookMath.gradeHue(360, rules), LookMath.gradeHue(0, rules), accuracy: 1e-12); XCTAssertEqual(LookMath.gradeHue(-60, rules), LookMath.gradeHue(300, rules), accuracy: 1e-12)
        XCTAssertEqual(LookMath.gradeHue(330, rules), (LookMath.gradeHue(300, rules) + LookMath.gradeHue(0, rules) + 360) / 2, accuracy: 1e-9)
        var last = -1.0
        for i in 0..<720 { let h = LookMath.gradeHue(Double(i) / 2, rules); XCTAssertGreaterThan(h, last, "\(i)"); XCTAssertLessThan(last < 0 ? 0 : h - last, 1.5, "a jump at \(i)"); last = h }
        // The defaults are the working space's own primaries and secondaries.
        let named: [LookMath.RGB] = [.init(r: 1, g: 0, b: 0), .init(r: 1, g: 1, b: 0), .init(r: 0, g: 1, b: 0), .init(r: 0, g: 1, b: 1), .init(r: 0, g: 0, b: 1), .init(r: 1, g: 0, b: 1)]
        for (c, h) in zip(named, LookMath.gradeHueDefaults) { XCTAssertEqual(hueGap(hueChroma(c).h, h), 0, accuracy: 0.01, "\(c)") }
        // Numbers that do not rise fall back to the defaults.
        var broken = rules!; broken.stages["grade"]?.coefficients["hueAt120"] = 20
        XCTAssertEqual(LookMath.gradeHue(120, broken), LookMath.gradeHueDefaults[2], accuracy: 1e-12)
        // The wheel looks like its name: a grey under the red wheel is redder, under the blue one bluer.
        let red = try graded("grade.all.h:0 grade.all.s:60", .gray(0.18)), blue = try graded("grade.all.h:240 grade.all.s:60", .gray(0.18))
        XCTAssertTrue(red.r > red.g && red.r > red.b, "\(red)"); XCTAssertTrue(blue.b > blue.r && blue.b > blue.g, "\(blue)")
    }

    /// Skin keeps to its own line (on by default): a cool grade turns a skin tone far less than it
    /// turns a grey of the same tone, a warm one along the line passes in full, colours away from
    /// the band are untouched by the switch, and `grade.skin:0` gives the plain offset.
    func testGradeProtectsSkin() throws {
        let line = rules.k("grade", "skinHue", rules.k("colour", "skinHue", 60))
        let skin = colour(hue: line, L: 0.7, C: 0.08), sky = colour(hue: line + 180, L: 0.6, C: 0.08)        // across the wheel from skin
        let teal = "grade.all.h:185 grade.all.s:80"
        let on = hueChroma(try graded(teal, skin)), off = hueChroma(try graded(teal + " grade.skin:0", skin)), was = hueChroma(skin)
        XCTAssertGreaterThan(hueGap(off.h, was.h), 5, "the plain offset turns skin: \(off)")
        XCTAssertLessThan(hueGap(on.h, was.h), 0.4 * hueGap(off.h, was.h), "protected: \(on) vs \(off)")
        XCTAssertGreaterThan(on.C, off.C, "and it keeps its colour"); XCTAssertEqual(on.L, was.L, accuracy: 1e-6)
        let a = try graded(teal, sky), b = try graded(teal + " grade.skin:0", sky)
        XCTAssertEqual(a.r, b.r, accuracy: 1e-6); XCTAssertEqual(a.g, b.g, accuracy: 1e-6); XCTAssertEqual(a.b, b.b, accuracy: 1e-6)
        // A grey has no hue to protect: the grade colours it as asked.
        XCTAssertEqual(try graded(teal, .gray(0.3)), try graded(teal + " grade.skin:0", .gray(0.3)))
        // An offset along the skin line passes in full; one against it is held back by `skinProtect`.
        var along = try form(""), against = along
        XCTAssertGreaterThan(along.skinProtect, 0)
        along.global = [0.03 * cos(line * .pi / 180), 0.03 * sin(line * .pi / 180)]; against.global = along.global.map { -$0 }
        var plain = along; plain.skinProtect = 0
        let kept = LookMath.grade(skin, form: along), free = LookMath.grade(skin, form: plain)
        XCTAssertEqual(kept.r, free.r, accuracy: 1e-12); XCTAssertEqual(kept.g, free.g, accuracy: 1e-12); XCTAssertEqual(kept.b, free.b, accuracy: 1e-12)
        var plainAgainst = against; plainAgainst.skinProtect = 0
        let held = was.C - hueChroma(LookMath.grade(skin, form: against)).C, drained = was.C - hueChroma(LookMath.grade(skin, form: plainAgainst)).C
        XCTAssertEqual(held / drained, 1 - along.skinProtect, accuracy: 1e-6)
        XCTAssertEqual(try form("grade.skin:0").skinProtect, 0)
    }

    /// Relative regions (`grade.rel:1`) sit at the photo's own dark, middle and bright tones as the
    /// stages before the grade leave them, so the same grade means the same on a night photo and a
    /// bright one. Without tones measured, or with the switch off, the regions are the fixed ones.
    func testGradeRelativeRegionsFollowThePhoto() throws {
        let fixed = LookMath.gradeCentres(rules)
        XCTAssertEqual(fixed, [rules.k("grade", "shadowsAt", 0.25), rules.k("grade", "midtonesAt", 0.55), rules.k("grade", "highlightsAt", 0.85)])
        let rel = try Look.parse("grade.sh.h:240 grade.sh.s:80 grade.hi.h:60 grade.hi.s:80 grade.rel:1")
        var abs = rel; abs.grade.relative = false
        let photo = LookMath.ToneAnchor(mean: 0.1, tones: [0.02, 0.12, 0.6])
        XCTAssertEqual(LookMath.gradeCentres(look: rel, anchor: .reference, asShot: asShot, rules: rules), fixed, "no tones measured")
        XCTAssertEqual(LookMath.gradeCentres(look: abs, anchor: photo, asShot: asShot, rules: rules), fixed, "the switch off")
        XCTAssertEqual(LookMath.gradeCentres(look: rel, anchor: LookMath.ToneAnchor(mean: 0.1, tones: [0.1, 0.2]), asShot: asShot, rules: rules), fixed)
        let own = LookMath.gradeCentres(look: rel, anchor: photo, asShot: asShot, rules: rules)
        for (c, t) in zip(own, [0.02, 0.12, 0.6]) { XCTAssertEqual(c, LookMath.toOklab(.gray(t)).L, accuracy: 1e-9) }
        // The stages before the grade move the tones, and the regions with them.
        var brighter = rel; brighter.ev = 1
        let pushed = LookMath.gradeCentres(look: brighter, anchor: photo, asShot: asShot, rules: rules)
        for (a, b) in zip(pushed, own) { XCTAssertGreaterThan(a, b) }
        for (c, t) in zip(pushed, [0.02, 0.12, 0.6]) { XCTAssertEqual(c, LookMath.toOklab(LookMath.flat(.gray(t), look: brighter, asShot: asShot, rules: rules, anchor: photo, upTo: "grade")).L, accuracy: 1e-9) }
        // A flat photo's tones sit on one another: the regions still stand apart, in order.
        let flat = LookMath.gradeCentres(look: rel, anchor: LookMath.ToneAnchor(mean: 0.18, tones: [0.18, 0.18, 0.18]), asShot: asShot, rules: rules)
        let gap = rules.k("grade", "minGap", 0.08)
        XCTAssertGreaterThanOrEqual(flat[1] - flat[0], gap - 1e-12); XCTAssertGreaterThanOrEqual(flat[2] - flat[1], gap - 1e-12)
        for odd in [[0.0, 0, 0], [4.0, 4, 4], [0.9, 0.1, 0.5], [Double.nan, 0.1, 0.2]] {
            let c = LookMath.gradeSeparated(odd, rules)
            XCTAssertTrue(c[0] >= 0.05 && c[2] <= 0.97 && c[1] - c[0] >= gap - 1e-12 && c[2] - c[1] >= gap - 1e-12, "\(odd) → \(c)")
        }
        // The same pixel is a highlight in a night photo and a shadow in a bright one.
        let night = LookMath.ToneAnchor(mean: 0.01, tones: [0.002, 0.01, 0.05]), day = LookMath.ToneAnchor(mean: 0.4, tones: [0.05, 0.4, 0.9])
        let inNight = LookMath.toOklab(LookMath.flat(.gray(0.05), look: rel, asShot: asShot, rules: rules, anchor: night)), inDay = LookMath.toOklab(LookMath.flat(.gray(0.05), look: rel, asShot: asShot, rules: rules, anchor: day))
        XCTAssertGreaterThan(inNight.b, 0.01, "yellow, the highlights' colour"); XCTAssertLessThan(inDay.b, -0.01, "blue, the shadows' colour")
        let fixedOut = LookMath.flat(.gray(0.05), look: abs, asShot: asShot, rules: rules, anchor: night)
        XCTAssertEqual(fixedOut, LookMath.flat(.gray(0.05), look: abs, asShot: asShot, rules: rules, anchor: day), "fixed regions do not read the photo")
        // The tones themselves, from pixels: the 10th, 50th and 90th percentile of luma.
        let measured = LookMath.toneAnchor(pixels: (0...100).flatMap { i -> [Float] in let v = Float(i) / 100; return [v, v, v, 1] }, luma: rules.luma)
        for (t, p) in zip(measured.tones ?? [], LookMath.gradePercentiles) { XCTAssertEqual(t, p, accuracy: 1e-6) }
        XCTAssertEqual(measured.tones?.count, 3); XCTAssertNil(LookMath.ToneAnchor.reference.tones)
    }

    /// The numpy copy (Tools/parity/lookmath.py) on twelve colours and five grades, with its own
    /// coefficients so no default hides a difference: fixed and relative regions, lightness, lift,
    /// Blending and Balance at both ends, the skin switch both ways. To 1e-6.
    func testGradeMatchesTheNumpyMirror() throws {
        let f = Self.gradeFixture
        var r = rules!
        var stage = r.stages["grade"] ?? LookRules.Stage(); stage.coefficients = f.coefficients; r.stages["grade"] = stage
        let anchor = LookMath.ToneAnchor(mean: 0.1, tones: f.tones)
        for (text, rows) in zip(f.looks, f.output) {
            let look = try Look.parse(text)
            XCTAssertTrue(look.format().hasSuffix(" " + text), "the two copies write the same string: \(look.format())")
            for (c, want) in zip(f.input, rows) {
                let out = LookMath.flat(LookMath.RGB(r: c[0], g: c[1], b: c[2]), look: look, asShot: asShot, rules: r, anchor: anchor)
                XCTAssertEqual(out.r, want[0], accuracy: 1e-6, "\(text) on \(c)"); XCTAssertEqual(out.g, want[1], accuracy: 1e-6, "\(text) on \(c)"); XCTAssertEqual(out.b, want[2], accuracy: 1e-6, "\(text) on \(c)")
            }
        }
    }

    /// What the numpy copy gives (`Tools/parity/lookmath.py`, `flat` with these grade coefficients, the
    /// anchor's tones below, as shot 5500 / 0), rounded to 10 decimals.
    static let gradeFixture: (coefficients: [String: Double], looks: [String], input: [[Double]], tones: [Double], output: [[[Double]]]) = {
        let coefficients: [String: Double] = ["shadowsAt": 0.22, "midtonesAt": 0.5, "highlightsAt": 0.8, "minGap": 0.06, "blendAt0": 0.15, "blendAt50": 0.9, "blendAt100": 2.0, "balanceStops": 1.2, "chromaPerUnit": 0.0015, "shadowsChroma": 1.1, "midtonesChroma": 0.9, "highlightsChroma": 0.8, "globalChroma": 1.2, "envelopeGamma": 0.8, "luminancePerUnit": 0.004, "liftPerUnit": 0.001, "liftPower": 2.5, "skinProtect": 0.7, "skinHue": 45, "skinWidth": 30, "skinChromaLo": 0.015, "skinChromaHi": 0.06, "gamutKnee": 0.85, "hueAt0": 25, "hueAt60": 105, "hueAt120": 140, "hueAt180": 200, "hueAt240": 260, "hueAt300": 330]
        let looks = ["grade.sh.h:200 grade.sh.s:60 grade.hi.h:40 grade.hi.s:50", "grade.mid.h:130 grade.mid.s:100 grade.mid.l:-35 grade.blend:85 grade.bal:+40 grade.skin:0", "grade.sh.h:250 grade.sh.s:100 grade.sh.l:+70 grade.hi.l:-50 grade.all.h:310 grade.all.s:25 grade.all.l:+10 grade.blend:15 grade.bal:-55", "grade.sh.h:185 grade.sh.s:90 grade.hi.h:35 grade.hi.s:70 grade.lift:60", "grade.sh.h:200 grade.sh.s:80 grade.mid.l:+25 grade.hi.h:50 grade.hi.s:40 grade.rel:1"]
        let input: [[Double]] = [[0, 0, 0], [0.004, 0.004, 0.004], [0.18, 0.18, 0.18], [0.9, 0.9, 0.9], [1.2, 1.2, 1.2], [0.5, 0.2, 0.2], [0.15, 0.2, 0.6], [0.6, 0.35, 0.25], [0.02, 0.03, 0.05], [0.05, 0.3, 0.9], [0.7, 0.6, 0.1], [0.95, 0.85, 0.8]]
        let output: [[[Double]]] = [
            [[0.0, 0.0, 0.0], [1.2829e-06, 0.0050542955, 0.0077421281], [0.1853938011, 0.1792828377, 0.1703215977], [0.9394264028, 0.894685717, 0.8297814269], [1.2, 1.2, 1.2], [0.5541657837, 0.1872735488, 0.1450919652], [0.1658191504, 0.201821217, 0.5437421062], [0.7224414239, 0.3161083451, 0.1590756926], [4.60768e-05, 0.0354697104, 0.0676294491], [0.0843957121, 0.3071161991, 0.7532067229], [0.7933884779, 0.5745986081, 0.0247033933], [0.9984375814, 0.8427846872, 0.7189330337]],
            [[0.0, 0.0, 0.0], [0.002200877, 0.0044743324, 0.0025667041], [0.0932859853, 0.1961497278, 0.1099125266], [0.9005495281, 0.9005494477, 0.9005492301], [1.2, 1.2, 1.2], [0.4304069844, 0.2179289766, 0.1597542485], [0.0789436582, 0.22207711, 0.4877013199], [0.5801103823, 0.3603043405, 0.2371565035], [9.09675e-05, 0.0308865681, 0.0176822619], [0.0049710263, 0.3180151041, 0.815917733], [0.7038436824, 0.604826881, 0.100116217], [0.9509555815, 0.8508549223, 0.8008044298]],
            [[0.0, 0.0, 0.0], [0.0080422094, 0.0003790982, 0.062590999], [0.282240908, 0.1780917381, 0.248719896], [0.929670638, 0.8685597235, 0.9066702825], [1.2, 1.2, 1.2], [0.5910774668, 0.175788288, 0.2177125607], [0.2391517407, 0.1789116691, 0.7054922735], [0.6491530587, 0.3169891806, 0.2321457257], [0.0427215495, 0.0099280993, 0.4234168815], [0.1302658089, 0.2649731644, 0.9827078242], [0.7581699125, 0.5311877386, 0.1219249036], [0.9831547913, 0.811343397, 0.807242709]],
            [[1.397e-07, 0.0002843038, 0.0003379423], [6.2799e-06, 0.0101683075, 0.0120863265], [0.1962998104, 0.1856796914, 0.1738245286], [0.9645529497, 0.8885149102, 0.8049234557], [1.2, 1.2, 1.2], [0.5948365091, 0.182579139, 0.1287746494], [0.182174174, 0.2064367942, 0.5358720548], [0.793952998, 0.2989252552, 0.1251972835], [2.08244e-05, 0.0469023785, 0.0668589324], [0.1122244428, 0.3096948686, 0.7136481633], [0.8421013783, 0.5594162756, 0.0147929893], [1.0292307059, 0.835015436, 0.6904613602]],
            [[0.0, 0.0, 0.0], [2.91e-07, 0.0048586933, 0.0074432931], [0.2050312903, 0.2025765083, 0.1952095037], [0.9193577918, 0.8998675398, 0.8421772994], [1.2, 1.2, 1.2], [0.5638680517, 0.2104615901, 0.1785121688], [0.1711182806, 0.2234624952, 0.6211250626], [0.6850533968, 0.343254817, 0.19747471], [9.388e-07, 0.0370797235, 0.0659305414], [0.0653668974, 0.3303361083, 0.8599899122], [0.7515771857, 0.5908333356, 0.0326631035], [0.9737048814, 0.8490616204, 0.7329972038]],
        ]
        return (coefficients, looks, input, [0.02, 0.12, 0.6], output)
    }()

    func testResetIsIdentity() {
        for v in ramp {
            let out = run(Look(), v)
            XCTAssertEqual(out.r, v, accuracy: 1e-12); XCTAssertEqual(out.g, v, accuracy: 1e-12); XCTAssertEqual(out.b, v, accuracy: 1e-12)
        }
    }

    func testEverySliderIsMonotonicOnAGreyRamp() {
        for (slider, value) in sweep {
            let look = Look.single(slider, value, asShot: asShot)!
            var last = -1.0
            for v in ramp {
                let y = luma(run(look, v))
                XCTAssertGreaterThanOrEqual(y, last - 1e-9, "\(slider) \(value) at grey \(v): \(y) < \(last)")
                XCTAssertTrue(y.isFinite && y >= 0, "\(slider) \(value) at grey \(v): \(y)")
                last = y
            }
        }
    }

    func testGreyStaysGreyUnderEverySliderExceptWhiteBalance() {
        for (slider, value) in sweep where slider != "Temperature" && slider != "Tint" {
            let look = Look.single(slider, value, asShot: asShot)!
            for v in ramp {
                let out = run(look, v)
                XCTAssertTrue(out.isNeutral, "\(slider) \(value) at grey \(v): \(out)")
            }
        }
        for v in [0.05, 0.18, 0.5, 0.9] {
            XCTAssertFalse(run(Look.single("Temperature", 8000, asShot: asShot)!, v).isNeutral)
            XCTAssertFalse(run(Look.single("Tint", 60, asShot: asShot)!, v).isNeutral)
        }
    }

    /// Highlights and Shadows read each pixel against the photo (its anchor), as Lightroom does: a
    /// 0.4 pixel is a highlight in a night scene and a midtone in a bright one, and each slider's
    /// strength follows the photo's tonal spread and its share of bright pixels.
    func testToneIsRelativeToThePhoto() {
        typealias A = LookMath.ToneAnchor
        func out(_ slider: String, _ v: Double, _ px: Double, _ anchor: A) -> Double {
            luma(LookMath.flat(.gray(px), look: Look.single(slider, v, asShot: asShot)!, asShot: asShot, rules: rules, anchor: anchor))
        }
        let night = out("Highlights", -100, 0.4, A(mean: 0.005)), bright = out("Highlights", -100, 0.4, A(mean: 0.4))
        XCTAssertLessThan(night, bright, "pulled harder where 0.4 is the brightest thing in the frame")
        XCTAssertLessThan(bright, 0.4)
        // Shadows are read against the photo too: against its mean, or against its bright end (the rules say which).
        let byMean = rules.k("tone", "shadowsAdapt", 0), byHigh = rules.k("tone", "shadowsHighAdapt", 0)
        XCTAssertGreaterThan(byMean + byHigh, 0, "Shadows must be read against the photo one way or the other")
        if byMean > 0 { XCTAssertGreaterThan(out("Shadows", 100, 0.1, A(mean: 0.4)), out("Shadows", 100, 0.1, A(mean: 0.02)), "0.1 is a shadow in a bright photo") }
        if byHigh > 0 { XCTAssertGreaterThan(out("Shadows", 100, 0.1, A(mean: 0.18, high: 1.0)), out("Shadows", 100, 0.1, A(mean: 0.18, high: 0.3)), "0.1 is a shadow where the bright end is far above it") }
        // The reference anchor is what a flat patch gets by default.
        XCTAssertEqual(out("Shadows", 50, 0.1, .reference), luma(run(Look.single("Shadows", 50, asShot: asShot)!, 0.1)), accuracy: 1e-12)
        // Strength follows the photo: Shadows lifts more where much of the frame is bright, Highlights
        // pulls more in a wider photo; a missing statistic sits at the rules' centre (factor 1).
        let centre = LookMath.toneNormalisers(anchor: .reference, rules)
        XCTAssertEqual(centre.shadowsGain, 1, accuracy: 0.02)
        let c = { (n: String, d: Double) in self.rules.k("tone", n, d) }
        let atCentre = LookMath.toneNormalisers(anchor: A(mean: exp2(c("meanCentre", log2(0.18))), spread: c("spreadCentre", 1.5), bright: c("brightCentre", 0.2)), rules)
        XCTAssertEqual(atCentre.shadowsGain, 1, accuracy: 1e-9); XCTAssertEqual(atCentre.highlightsGain, 1, accuracy: 1e-9)
        if c("shadowsBright", 0) > 0 {
            XCTAssertGreaterThan(LookMath.toneNormalisers(anchor: A(mean: 0.18, spread: nil, bright: 0.6), rules).shadowsGain, 1)
            XCTAssertGreaterThan(out("Shadows", 100, 0.02, A(mean: 0.18, spread: nil, bright: 0.6)), out("Shadows", 100, 0.02, A(mean: 0.18, spread: nil, bright: 0.02)))
        }
        if c("highlightsSpread", 0) > 0 { XCTAssertGreaterThan(LookMath.toneNormalisers(anchor: A(mean: 0.18, spread: 3, bright: nil), rules).highlightsGain, 1) }
        // The Shadows mask sits against the photo's bright end (Lightroom, 156 photos: where its
        // Shadows curve sits follows the 95th percentile of luma, not the average): the same pixel
        // in the same average photo is a deeper shadow when the bright end is higher. A missing
        // bright end changes nothing.
        XCTAssertEqual(LookMath.toneNormalisers(anchor: A(mean: 0.18), rules).shadows, LookMath.toneNormalisers(anchor: A(mean: 0.18, high: exp2(c("highCentre", 0))), rules).shadows, accuracy: 1e-9)
        if c("shadowsHighAdapt", 0) > 0 {
            XCTAssertGreaterThan(out("Shadows", 100, 0.1, A(mean: 0.18, high: 1.0)), out("Shadows", 100, 0.1, A(mean: 0.18, high: 0.3)), "0.1 is a deeper shadow under a brighter bright end")
        }
        // However extreme the photo, a strength stays within [0.25, 4].
        let wild = LookMath.toneNormalisers(anchor: A(mean: 0.001, spread: 9, bright: 1), rules)
        XCTAssertLessThanOrEqual(wild.shadowsGain, 4); XCTAssertLessThanOrEqual(wild.highlightsGain, 4); XCTAssertGreaterThanOrEqual(wild.highlightsGain, 0.25)
        // Monotonic on a ramp for extreme anchors too.
        for a in [A(mean: 0.003, spread: 3, bright: 0.0, high: 0.02), A(mean: 0.6, spread: 0.5, bright: 0.9, high: 1.0), A(mean: 0.1, high: 0.001), .reference] {
            for (slider, v) in [("Highlights", -100.0), ("Highlights", 100), ("Shadows", 100), ("Shadows", -100)] {
                var last = -1.0
                for i in 0...240 { let y = out(slider, v, Double(i) / 200, a); XCTAssertGreaterThanOrEqual(y, last - 1e-9, "\(slider) \(v) anchor \(a) at \(i)"); last = y }
            }
        }
        // The anchor itself, from pixels: log-mean, spread in stops, share above L* 80.
        let flat = LookMath.toneAnchor(pixels: [0.18, 0.18, 0.18, 1, 0.18, 0.18, 0.18, 1], luma: rules.luma)
        XCTAssertEqual(flat.mean, 0.18, accuracy: 1e-6); XCTAssertEqual(flat.spread ?? -1, 0, accuracy: 1e-6); XCTAssertEqual(flat.bright ?? -1, 0, accuracy: 1e-12)
        let two = LookMath.toneAnchor(pixels: [0.1, 0.1, 0.1, 1, 0.8, 0.8, 0.8, 1], luma: rules.luma)
        XCTAssertEqual(two.mean, (0.1 * 0.8).squareRoot(), accuracy: 1e-6); XCTAssertEqual(two.spread ?? -1, 1.5, accuracy: 1e-6); XCTAssertEqual(two.bright ?? -1, 0.5, accuracy: 1e-12)
        // the bright end: the 95th percentile of luma, interpolated between the sorted values
        XCTAssertEqual(flat.high ?? -1, 0.18, accuracy: 1e-6); XCTAssertEqual(two.high ?? -1, 0.1 + 0.7 * 0.95, accuracy: 1e-6)
        let ramp = LookMath.toneAnchor(pixels: (0...100).flatMap { i -> [Float] in let v = Float(i) / 100; return [v, v, v, 1] }, luma: rules.luma)
        XCTAssertEqual(ramp.high ?? -1, 0.95, accuracy: 1e-6)
        XCTAssertEqual(LookMath.toneAnchor(pixels: [0, 0, 0, 1], luma: rules.luma).mean, 1e-3, accuracy: 1e-12)
        XCTAssertEqual(LookMath.toneAnchor(pixels: [], luma: rules.luma), .reference)
    }

    /// rawDevelop's base match: nothing at all with zero coefficients; otherwise a grey stays the
    /// same grey the curve gives it (rows of the mix sum to 1), the curve is the identity at 0 and
    /// from 1 up, and it never folds back.
    /// Highlights moves colour in the highlights (Lightroom: −100 gives them chroma back, +50 takes it
    /// away). The term keeps luma, keeps grey grey, never drives a channel below 0, and is off at 0.
    func testHighlightsChromaKeepsLumaAndGrey() {
        let bright = LookMath.RGB(r: 1.15, g: 0.95, b: 0.7), dull = LookMath.RGB(r: 0.25, g: 0.18, b: 0.12)
        let spread = { (c: LookMath.RGB) in max(c.r, c.g, c.b) - min(c.r, c.g, c.b) }
        XCTAssertNil(LookMath.toneChromaParams(highlights: 0, rules))
        for (v, more) in [(-100.0, true), (-50, true), (50, false), (100, false)] {
            guard LookMath.toneChromaParams(highlights: v, rules) != nil else { continue }
            let b = LookMath.toneChroma(bright, base: luma(bright), highlights: v, rules)
            XCTAssertEqual(luma(b), luma(bright), accuracy: 1e-12)
            XCTAssertGreaterThanOrEqual(min(b.r, b.g, b.b), 0)
            if more { XCTAssertGreaterThan(spread(b), spread(bright)) } else { XCTAssertLessThan(spread(b), spread(bright)) }
            let d = LookMath.toneChroma(dull, base: luma(dull), highlights: v, rules)
            XCTAssertEqual(spread(d), spread(dull), accuracy: 1e-12, "a dark colour is outside the mask")
            for g in stride(from: 0.0, through: 1.6, by: 0.1) {
                let o = LookMath.toneChroma(.gray(g), base: g, highlights: v, rules)
                XCTAssertEqual(o.r, g, accuracy: 1e-12); XCTAssertEqual(o.b, g, accuracy: 1e-12)
            }
            // A saturated near-white colour is capped at 0, not pushed below it.
            let edge = LookMath.RGB(r: 1.2, g: 1.0, b: 0.05)
            let e = LookMath.toneChroma(edge, base: luma(edge), highlights: v, rules)
            XCTAssertGreaterThanOrEqual(min(e.r, e.g, e.b), -1e-12)
        }
    }

    /// The chroma Highlights gives back stops short of a pure colour (`highlightsChromaSatMax`): a bright
    /// light green at −70 keeps its lowest channel at half its luma or above, where the uncapped form
    /// took it to 0 (the neon dress, 2026-12-06). A colour already past the limit is left alone.
    func testHighlightsChromaStopsShortOfPureColour() {
        let m = LookMath.toneChromaSatMax(rules)
        XCTAssertLessThan(m, 1); XCTAssertGreaterThan(m, 0)
        guard LookMath.toneChromaParams(highlights: -70, rules) != nil else { return }
        let dress = LookMath.RGB(r: 0.78, g: 1.12, b: 0.74)
        let o = LookMath.toneChroma(dress, base: luma(dress), highlights: -70, rules)
        XCTAssertEqual(luma(o), luma(dress), accuracy: 1e-12)
        XCTAssertGreaterThanOrEqual(min(o.r, o.g, o.b), (1 - m) * luma(o) - 1e-9)
        XCTAssertGreaterThanOrEqual(o.g - min(o.r, o.b), dress.g - min(dress.r, dress.b), "never less colour than it came with")
        let vivid = LookMath.RGB(r: 0.2, g: 1.3, b: 0.1)
        let v = LookMath.toneChroma(vivid, base: luma(vivid), highlights: -70, rules)
        XCTAssertEqual(v.r, vivid.r, accuracy: 1e-12); XCTAssertEqual(v.g, vivid.g, accuracy: 1e-12); XCTAssertEqual(v.b, vivid.b, accuracy: 1e-12)
    }

    /// Auto (`lumina.auto`): the stats of a picture built by formula (the one lumina-core-v4.test.mjs and
    /// Tools/parity/tests/test_auto.py build) and the look the rules' `auto` stage gives it, held to the
    /// numbers those two expect. White balance is never part of it; a darker picture gets more Exposure.
    /// The look's `nr` moves the decoder's own noise reduction: 0 leaves it, +N takes N % of the noise it leaves (on each
    /// decoder's own curve), −N gives noise back, the ends are full and none. The numbers Tools/parity/tests/test_denoise.py holds.
    func testDenoiseAmount() {
        let own8 = 0.57, own9 = 0.02, g8 = 0.84, g9 = 1.24      // ISO 1600 on an α7 III: what the two decoders choose, and their curves
        XCTAssertEqual(LookMath.denoiseAmount(nr: 0, own: own8, gamma: g8), own8)
        XCTAssertEqual(LookMath.denoiseAmount(nr: 100, own: own8, gamma: g8), 1)
        XCTAssertEqual(LookMath.denoiseAmount(nr: -100, own: own8, gamma: g8), 0)
        XCTAssertEqual(LookMath.denoiseAmount(nr: 50, own: own8, gamma: g8), 0.8116, accuracy: 1e-4)
        XCTAssertEqual(LookMath.denoiseAmount(nr: 50, own: own9, gamma: g9), 0.4396, accuracy: 1e-4)
        XCTAssertEqual(LookMath.denoiseAmount(nr: -50, own: own8, gamma: g8), 0.285, accuracy: 1e-9)
        // the same nr leaves the same share of the noise on both: (1 − t)^γ = 1 − nr/100
        for (own, g) in [(own8, g8), (own9, g9), (0.0, 1.0), (0.72, g8)] {
            for nr in stride(from: 5.0, through: 95, by: 15) {
                let t = (LookMath.denoiseAmount(nr: nr, own: own, gamma: g) - own) / (1 - own)
                XCTAssertEqual(pow(1 - t, g), 1 - nr / 100, accuracy: 1e-9)
            }
        }
        // monotonic over the whole slider, inside 0 … 1, and safe on bad input
        var last = -1.0
        for nr in stride(from: -100.0, through: 100, by: 1) {
            let a = LookMath.denoiseAmount(nr: nr, own: own8, gamma: g8)
            XCTAssertGreaterThanOrEqual(a, last); XCTAssertTrue((0...1).contains(a)); last = a
        }
        XCTAssertEqual(LookMath.denoiseAmount(nr: .nan, own: 0.4, gamma: 1), 0.4)
        XCTAssertEqual(LookMath.denoiseAmount(nr: 250, own: 2, gamma: 0), 1)
        // the rules carry a curve for the decoders the app uses
        XCTAssertEqual(rules.k("rawDevelop", "nrGamma8", 0), 0.84); XCTAssertEqual(rules.k("rawDevelop", "nrGamma9", 0), 1.24)
    }

    func testAutoStatsAndLook() throws {
        let W = 160, H = 107
        var px = [UInt8](repeating: 255, count: W * H * 4), s = 12345
        for y in 0..<H {
            for x in 0..<W {
                let t = Double(x) / Double(W - 1), u = Double(y) / Double(H - 1), v = t * t * 0.85 + 0.1 * u
                for (c, k) in [1.08, 1.0, 0.86].enumerated() {
                    s = (s * 16807) % 2147483647
                    px[(y * W + x) * 4 + c] = UInt8((255 * min(1.0, v * k + 0.04 * Double(s) / 2147483647) + 0.5).rounded(.down))
                }
            }
        }
        let st = try XCTUnwrap(LookMath.autoStats(rgba8: px))
        for (got, want) in zip([st.p05, st.p10, st.p25, st.med, st.p75, st.p95, st.p99, st.mean], [0.05491, 0.07676, 0.12856, 0.28513, 0.55448, 0.8485, 0.92278, 0.356472]) {
            XCTAssertEqual(got, want, accuracy: 6e-6)
        }
        XCTAssertNil(LookMath.autoStats(rgba8: []))
        let look = try XCTUnwrap(LookMath.autoLook(st, rules))
        XCTAssertEqual(look, ["ev": 0.35, "hl": -67, "sh": 53, "wh": 13, "bl": -21, "con": 6, "vib": 15])
        XCTAssertEqual(Set(look.keys), Set(LookMath.autoKeys), "no white balance: it stays as shot")
        var dark = st, bright = st
        dark.mean = 0.12; bright.mean = 0.7
        XCTAssertGreaterThan(try XCTUnwrap(LookMath.autoLook(dark, rules)?["ev"]), 0.35)
        XCTAssertLessThan(try XCTUnwrap(LookMath.autoLook(bright, rules)?["ev"]), 0)
        // every slider stays inside the range the owner's edits cover, whatever the picture
        for m in [0.0, 1.0] {
            let flat = LookMath.AutoStats(p05: m, p10: m, p25: m, med: m, p75: m, p95: m, p99: m, mean: m)
            let l = try XCTUnwrap(LookMath.autoLook(flat, rules))
            for key in LookMath.autoKeys {
                XCTAssertGreaterThanOrEqual(l[key]!, rules.k("auto", key + "Min", -.infinity)); XCTAssertLessThanOrEqual(l[key]!, rules.k("auto", key + "Max", .infinity))
            }
        }
        var none: LookRules = rules
        none.stages["auto"] = nil
        XCTAssertNil(LookMath.autoLook(st, none), "rules without the stage: the page keeps its own estimate")
    }

    func testBaseMatchKeepsGreysNeutralAndIsMonotonic() {
        let c = LookMath.RGB(r: 0.6, g: 0.35, b: 0.25)
        XCTAssertTrue(LookMath.BaseMatch().isIdentity)
        XCTAssertEqual(LookMath.baseMatch(c, LookMath.BaseMatch(), rules), c)
        for m in [{ var m = LookMath.BaseMatch(); m.lift = 0.033; m.s = 0.30; m.rg = 0.135; m.rb = -0.003; m.gb = 0.135; m.br = 0.0025; m.bg = 0.012; return m }(),
                  LookMath.BaseMatch(rules)] {
            for row in m.rows { XCTAssertEqual(row.reduce(0, +), 1, accuracy: 1e-12) }
            XCTAssertEqual(LookMath.baseCurve(0, m, rules), 0, accuracy: 1e-12)
            for y in [1.0, 1.3, 4.0] { XCTAssertEqual(LookMath.baseCurve(y, m, rules), y, accuracy: 1e-9, "identity in the headroom") }
            var last = -1.0
            for i in 0...240 {
                let v = Double(i) / 200
                let out = LookMath.baseMatch(.gray(v), m, rules)
                XCTAssertTrue(out.isNeutral, "grey \(v) → \(out)")
                XCTAssertEqual(out.g, LookMath.baseCurve(v, m, rules), accuracy: 1e-9)
                XCTAssertGreaterThan(out.g, last, "monotonic at \(v)")
                last = out.g
            }
            guard !m.isIdentity else { continue }
            XCTAssertNotEqual(LookMath.baseMatch(c, m, rules), c)
        }
        // The fade toward luma near white and in the deepest shadows: the colour shrinks, the luma
        // does not move, the midtones keep all of their colour.
        var fade = LookMath.BaseMatch(); fade.hiDesat = 0.6; fade.hiFrom = 0.9; fade.loDesat = 0.5; fade.loBelow = 0.2
        XCTAssertFalse(fade.isIdentity)
        XCTAssertEqual(fade.chromaKept(0.5), 1, accuracy: 1e-12)
        XCTAssertEqual(fade.chromaKept(1.0), 0.4, accuracy: 1e-12); XCTAssertEqual(fade.chromaKept(0.0), 0.5, accuracy: 1e-12)
        XCTAssertEqual(fade.chromaKept(0.95), 1 - 0.6 * 0.25, accuracy: 1e-12)
        for colour in [LookMath.RGB(r: 0.95, g: 0.85, b: 0.8), LookMath.RGB(r: 0.004, g: 0.002, b: 0.006), LookMath.RGB(r: 0.3, g: 0.2, b: 0.1)] {
            let out = LookMath.baseMatch(colour, fade, rules)
            XCTAssertEqual(luma(out), luma(colour), accuracy: 1e-12, "luma kept")
            let spreadIn = max(colour.r, colour.g, colour.b) - min(colour.r, colour.g, colour.b), spreadOut = max(out.r, out.g, out.b) - min(out.r, out.g, out.b)
            XCTAssertLessThanOrEqual(spreadOut, spreadIn + 1e-12)
        }
        let mid = LookMath.baseMatch(LookMath.RGB(r: 0.3, g: 0.2, b: 0.1), fade, rules)
        XCTAssertEqual(mid.r, 0.3, accuracy: 1e-12, "midtones untouched"); XCTAssertEqual(mid.g, 0.2, accuracy: 1e-12); XCTAssertEqual(mid.b, 0.1, accuracy: 1e-12)
        XCTAssertTrue(LookMath.baseMatch(.gray(0.97), fade, rules).isNeutral)
    }

    /// The camera profile: the base match's form with a Creative Style's numbers from the `camera`
    /// stage. Every style the rules name keeps greys grey and is monotonic; a style without numbers
    /// uses Standard's; with neither there is no profile. The flat chain runs it only for
    /// `prof:camera` and a photo with a style.
    func testCameraProfilePerStyle() throws {
        let have = rules.stages["camera"]?.coefficients ?? [:]
        let styles = Set(have.keys.compactMap { $0.hasSuffix("Lift") ? String($0.dropLast(4)) : nil })
        for style in styles {
            let m = try XCTUnwrap(LookMath.BaseMatch(camera: style, rules))
            for row in m.rows { XCTAssertEqual(row.reduce(0, +), 1, accuracy: 1e-12) }
            var last = -1.0
            for i in 0...240 {
                let out = LookMath.baseMatch(.gray(Double(i) / 200), m, rules)
                XCTAssertTrue(out.isNeutral, "\(style): grey \(Double(i) / 200) → \(out)")
                XCTAssertGreaterThan(out.g, last, "\(style): monotonic at \(Double(i) / 200)")
                last = out.g
            }
        }
        var r = rules!
        r.stages["camera"] = LookRules.Stage(coefficients: ["standardLift": 0.1, "standardS": 0.2, "landscapeLift": -0.05])
        XCTAssertEqual(LookMath.BaseMatch(camera: "landscape", r)?.lift, -0.05)
        XCTAssertEqual(LookMath.BaseMatch(camera: "Landscape", r)?.lift, -0.05, "names are matched lower-cased")
        XCTAssertEqual(LookMath.BaseMatch(camera: "sepia", r)?.lift, 0.1, "a style without numbers uses Standard's")
        XCTAssertEqual(LookMath.BaseMatch(camera: nil, r)?.s, 0.2)
        r.stages["camera"] = LookRules.Stage()
        XCTAssertNil(LookMath.BaseMatch(camera: "standard", r))

        r.stages["camera"] = LookRules.Stage(coefficients: ["standardLift": 0.1, "standardS": 0.2])
        let c = LookMath.RGB(r: 0.3, g: 0.2, b: 0.1)
        var look = Look(); look.camera = true
        XCTAssertEqual(LookMath.flat(c, look: Look(), asShot: asShot, rules: r, style: "standard"), c, "no prof:camera, no profile")
        XCTAssertEqual(LookMath.flat(c, look: look, asShot: asShot, rules: r), c, "no style (an embedded JPEG), no profile")
        XCTAssertNotEqual(LookMath.flat(c, look: look, asShot: asShot, rules: r, style: "standard"), c)
    }

    /// Exposure is a scene gain seen through a sigmoid tone curve (the form Lightroom's sweep
    /// shows): deep shadows move by the full gain, highlights roll off toward `white`, the stage
    /// composes (+1 then −1 is nothing) and stays monotonic above `white` and below 0.
    func testExposureIsASceneGainThroughTheToneCurve() {
        let w = LookMath.exposureWhite(rules)
        let up = LookMath.exposureGain(1, rules), down = LookMath.exposureGain(-1, rules)
        XCTAssertEqual(up, exp2(rules.k("exposure", "stopsPerUnit", 1)), accuracy: 1e-12)
        XCTAssertEqual(up * down, 1, accuracy: 1e-12)
        // Deep shadows: the full gain. Highlights: less, never past white from below it.
        XCTAssertEqual(LookMath.exposure(1e-5, gain: up, white: w) / 1e-5, up, accuracy: 1e-3)
        let mid = LookMath.exposure(0.18, gain: up, white: w), high = LookMath.exposure(0.8, gain: up, white: w)
        XCTAssertGreaterThan(mid / 0.18, high / 0.8, "highlights move less than midtones")
        XCTAssertLessThan(high, w)
        XCTAssertEqual(LookMath.exposure(w, gain: up, white: w), w, accuracy: 1e-12)
        // It composes, so +1 then −1 gives the pixel back, in range and in the headroom.
        for x in [-0.02, 0.0, 0.01, 0.18, 0.6, 0.99, w, 1.4, 3.0] {
            XCTAssertEqual(LookMath.exposure(LookMath.exposure(x, gain: up, white: w), gain: down, white: w), x, accuracy: 1e-9, "\(x)")
            XCTAssertEqual(LookMath.exposure(x, gain: 1, white: w), x, accuracy: 1e-12, "identity at 0 EV")
        }
        // Monotonic through 0 and white for brightening and darkening.
        for g in [down * down, down, up, up * up] {
            var last = -Double.infinity
            for i in -20...400 { let y = LookMath.exposure(Double(i) / 100, gain: g, white: w); XCTAssertGreaterThan(y, last, "gain \(g) at \(i)"); last = y }
        }
        // Through the chain: brighter, grey stays grey.
        let c = run(Look.single("Exposure", 1, asShot: asShot)!, 0.18)
        XCTAssertGreaterThan(luma(c), 0.18); XCTAssertTrue(c.isNeutral)
        XCTAssertLessThan(luma(run(Look.single("Exposure", -2, asShot: asShot)!, 0.4)), 0.4)
    }

    func testWhiteBalanceSigns() {
        // Higher Kelvin = warmer render (more red than blue); positive tint = magenta (less green).
        let warm = run(Look.single("Temperature", 8000, asShot: asShot)!, 0.5)
        let cool = run(Look.single("Temperature", 3500, asShot: asShot)!, 0.5)
        XCTAssertGreaterThan(warm.r / warm.b, 1); XCTAssertLessThan(cool.r / cool.b, 1)
        let magenta = run(Look.single("Tint", 50, asShot: asShot)!, 0.5), green = run(Look.single("Tint", -50, asShot: asShot)!, 0.5)
        XCTAssertLessThan(magenta.g, magenta.r); XCTAssertGreaterThan(green.g, green.r)
        // As shot is identity.
        let same = run(Look.single("Temperature", asShot.kelvin, asShot: asShot)!, 0.5)
        XCTAssertEqual(same.r, 0.5, accuracy: 1e-9); XCTAssertEqual(same.b, 0.5, accuracy: 1e-9)
        // Temperature holds green where it is (Lightroom's sweep: green moves ~0.05 stops while
        // red and blue move ~1.3), unless the rules ask for the luma to be kept instead.
        if rules.k("whiteBalance", "preserveLuma", 1) < 0.5 {
            XCTAssertEqual(warm.g, 0.5, accuracy: 1e-9); XCTAssertEqual(cool.g, 0.5, accuracy: 1e-9)
        } else {
            XCTAssertEqual(luma(warm), 0.5, accuracy: 1e-9)
        }
        // The gains go through the tone curve: a cast is strongest in the shadows and fades toward
        // white (the sweep: ±1.3 stops at dark greys, ±0.3–0.6 near white).
        func redShift(_ v: Double) -> Double { let c = run(Look.single("Temperature", 8000, asShot: asShot)!, v); return log2(c.r / v) }
        XCTAssertGreaterThan(redShift(0.02), redShift(0.5)); XCTAssertGreaterThan(redShift(0.5), redShift(0.95))
        XCTAssertGreaterThan(redShift(0.95), 0)
        let w = LookMath.whiteBalanceWhite(rules)
        let white = run(Look.single("Temperature", 8000, asShot: asShot)!, w)
        XCTAssertEqual(white.r, w, accuracy: 1e-9, "white stays white"); XCTAssertEqual(white.b, w, accuracy: 1e-9)
    }

    func testToneShapedSlidersPushTheRightWay() {
        let dark = 0.02, light = 0.7
        // Contrast +: darks darker, lights lighter; −: the reverse. The midpoint holds.
        let m = LookMath.linear(rules.k("contrast", "midpoint", 0.46), rules)
        XCTAssertLessThan(luma(run(Look.single("Contrast", 60, asShot: asShot)!, dark)), dark)
        XCTAssertGreaterThan(luma(run(Look.single("Contrast", 60, asShot: asShot)!, light)), light)
        XCTAssertGreaterThan(luma(run(Look.single("Contrast", -60, asShot: asShot)!, dark)), dark)
        XCTAssertEqual(luma(run(Look.single("Contrast", 80, asShot: asShot)!, m)), m, accuracy: 1e-6)
        // Shadows + lifts the darks more than the lights; highlights − lowers the lights far more than
        // the darks (Lightroom's own −100 moves a dark grey by half a stop: it does reach them).
        let sh = Look.single("Shadows", 80, asShot: asShot)!
        XCTAssertGreaterThan(luma(run(sh, dark)) / dark, luma(run(sh, light)) / light)
        XCTAssertGreaterThan(luma(run(sh, dark)), dark)
        let hl = Look.single("Highlights", -80, asShot: asShot)!
        XCTAssertLessThan(luma(run(hl, light)), light)
        XCTAssertLessThan(luma(run(hl, light)) / light, luma(run(hl, dark)) / dark)
        XCTAssertLessThanOrEqual(luma(run(hl, dark)), dark)
        // Whites + raises the lights, blacks − lowers the darks; each leaves the other end alone.
        XCTAssertGreaterThan(luma(run(Look.single("Whites", 80, asShot: asShot)!, light)), light)
        XCTAssertEqual(luma(run(Look.single("Whites", 80, asShot: asShot)!, 0)), 0, accuracy: 1e-9)
        XCTAssertLessThan(luma(run(Look.single("Blacks", -80, asShot: asShot)!, dark)), dark)
        XCTAssertEqual(luma(run(Look.single("Blacks", -80, asShot: asShot)!, 1)), 1, accuracy: 1e-9)
        XCTAssertGreaterThan(luma(run(Look.single("Blacks", 80, asShot: asShot)!, dark)), dark)
    }

    func testColourStage() {
        let red = LookMath.RGB(r: 0.5, g: 0.2, b: 0.2), skin = LookMath.RGB(r: 0.6, g: 0.35, b: 0.25)
        func chroma(_ c: LookMath.RGB) -> Double { let l = LookMath.toOklab(c); return hypot(l.a, l.b) }
        let desat = LookMath.flat(red, look: Look.single("Saturation", -100, asShot: asShot)!, asShot: asShot, rules: rules)
        XCTAssertTrue(desat.isNeutral, "saturation −100 is grey: \(desat)")
        let more = LookMath.flat(red, look: Look.single("Saturation", 30, asShot: asShot)!, asShot: asShot, rules: rules)
        XCTAssertGreaterThan(chroma(more), chroma(red))
        // Vibrance protects skin and already-saturated colours: red gains less than skin, relative to saturation.
        let vibRed = LookMath.flat(red, look: Look.single("Vibrance", 80, asShot: asShot)!, asShot: asShot, rules: rules)
        let vibSkin = LookMath.flat(skin, look: Look.single("Vibrance", 80, asShot: asShot)!, asShot: asShot, rules: rules)
        let satSkin = LookMath.flat(skin, look: Look.single("Saturation", 80, asShot: asShot)!, asShot: asShot, rules: rules)
        XCTAssertGreaterThan(chroma(vibRed), chroma(red) * 0.99)
        XCTAssertLessThan(chroma(vibSkin) / chroma(skin), chroma(satSkin) / chroma(skin), "vibrance is gentler on skin than saturation")
        // Vivid colours: without a floor Vibrance leaves a colour at vibranceChromaMax alone; with one it still
        // moves, by that share of the full strength. Below 0 the strength is vibranceDownPerUnit, skin or not.
        var r = rules!
        r.stages["colour"]?.coefficients.merge(["vibrancePerUnit": 0.008, "vibranceDownPerUnit": 0.012, "vibranceChromaMax": 0.3, "vibranceFloor": 0, "skinProtect": 0.8, "skinHue": 30, "skinWidth": 40]) { $1 }
        XCTAssertEqual(LookMath.chromaFactor(chroma: 0.3, hueDegrees: 200, vibrance: 50, saturation: 0, bw: false, r), 1, accuracy: 1e-12)
        r.stages["colour"]?.coefficients["vibranceFloor"] = 0.25
        let farFromSkin: Double = 1 - 0.8 * exp(-pow(170.0 / 40.0, 2))
        let vivid: Double = 1 + 50 * 0.008 * 0.25 * farFromSkin
        XCTAssertEqual(LookMath.chromaFactor(chroma: 0.3, hueDegrees: 200, vibrance: 50, saturation: 0, bw: false, r), vivid, accuracy: 1e-12)
        XCTAssertEqual(LookMath.chromaFactor(chroma: 0.5, hueDegrees: 200, vibrance: 50, saturation: 0, bw: false, r), LookMath.chromaFactor(chroma: 0.3, hueDegrees: 200, vibrance: 50, saturation: 0, bw: false, r), accuracy: 1e-12)
        XCTAssertEqual(LookMath.chromaFactor(chroma: 0.0, hueDegrees: 30, vibrance: -50, saturation: 0, bw: false, r), 1 - 50 * 0.012, accuracy: 1e-12)
        XCTAssertEqual(LookMath.chromaFactor(chroma: 0.15, hueDegrees: 30, vibrance: -50, saturation: 0, bw: false, r), LookMath.chromaFactor(chroma: 0.15, hueDegrees: 200, vibrance: -50, saturation: 0, bw: false, r), accuracy: 1e-12)
        // More colour in never comes out as less: C · factor rises with C at every strength the slider reaches.
        for v in [-100.0, -50, 50, 100] {
            var last = -1.0
            for i in 0...60 {
                let c = Double(i) * 0.01, out = c * LookMath.chromaFactor(chroma: c, hueDegrees: 200, vibrance: v, saturation: 0, bw: false, r)
                XCTAssertGreaterThanOrEqual(out, last - 1e-12, "vibrance \(v) at chroma \(c)"); last = out
            }
        }
        r.stages["colour"]?.coefficients["vibranceDownPerUnit"] = nil
        XCTAssertEqual(LookMath.chromaFactor(chroma: 0.0, hueDegrees: 30, vibrance: -50, saturation: 0, bw: false, r), 1 - 50 * 0.008, accuracy: 1e-12, "without its own number, down is as strong as up")
        // Lightness survives a chroma change (Oklab L is untouched).
        XCTAssertEqual(LookMath.toOklab(more).L, LookMath.toOklab(red).L, accuracy: 1e-6)
        // Round trip of the Oklab matrices.
        let back = LookMath.fromOklab(LookMath.toOklab(skin).L, LookMath.toOklab(skin).a, LookMath.toOklab(skin).b)
        XCTAssertEqual(back.r, skin.r, accuracy: 1e-6); XCTAssertEqual(back.g, skin.g, accuracy: 1e-6); XCTAssertEqual(back.b, skin.b, accuracy: 1e-6)
        var bw = Look(); bw.bw = true
        XCTAssertTrue(LookMath.flat(skin, look: bw, asShot: asShot, rules: rules).isNeutral)
    }

    /// The vignette on the page's scale (ruled 2026-10-05; strength, midpoint and feather fitted
    /// 2026-11-12 on the owner's Death Valley edits): at the reset shape the corners darken most, the
    /// edges' middles less (Lightroom darkens them too); the centre never moves.
    func testVignetteAtTheResetShape() throws {
        typealias Shape = Look.VignetteShape
        let k = { (n: String) in self.rules.k("vignette", n, 0) }
        let d0 = k("midpointAt0") + 0.5 * k("midpointPer100"), w = k("featherAt0") + 0.5 * k("featherPer100"), fi = k("featherInside")
        for aspect in [1.5, 1.0, 0.6667, 2.4] {
            let form = LookMath.VignetteForm(shape: Shape(), vignette: -100, aspect: aspect, rules)
            // d0 = midpointAt0 + 50/100·midpointPer100, w = featherAt0 + 50/100·featherPer100, from d0 − featherInside·w to d0 + (1 − featherInside)·w.
            XCTAssertEqual(form.edge0, d0 - fi * w, accuracy: 1e-12); XCTAssertEqual(form.edge1, d0 + (1 - fi) * w, accuracy: 1e-12)
            XCTAssertEqual(form.power, 2); XCTAssertEqual(form.sx, 1); XCTAssertEqual(form.sy, 1); XCTAssertEqual(form.keep, 0)
            // Roundness 0 follows the frame: its ellipse, the same distance at every edge's middle whatever the aspect.
            for (u, v) in [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)] { XCTAssertEqual(form.distance(u: u, v: v), 0.5.squareRoot(), accuracy: 1e-12, "aspect \(aspect)") }
            XCTAssertEqual(form.distance(u: 0.3, v: -0.8), hypot(0.3, 0.8) / 2.0.squareRoot(), accuracy: 1e-12)
            let centre = LookMath.vignette(.gray(0.5), d: form.distance(u: 0, v: 0), vignette: -100, form: form, rules)
            let edge = LookMath.vignette(.gray(0.5), d: form.distance(u: 1, v: 0), vignette: -100, form: form, rules)
            let corner = LookMath.vignette(.gray(0.5), d: form.distance(u: 1, v: 1), vignette: -100, form: form, rules)
            XCTAssertEqual(centre, .gray(0.5)); XCTAssertLessThan(edge.g, 0.5, "the edges' middles darkened"); XCTAssertGreaterThan(edge.g, corner.g, "less than the corners"); XCTAssertLessThan(corner.g, 0.2, "the corners darkened")
            XCTAssertTrue(corner.isNeutral)
        }
        var dark = Look(); dark.vignette = -100
        var light = Look(); light.vignette = 60
        XCTAssertEqual(LookMath.flat(.gray(0.5), look: dark, asShot: asShot, rules: rules), .gray(0.5), "the frame's centre")
        XCTAssertLessThan(LookMath.flat(.gray(0.5), look: dark, asShot: asShot, rules: rules, vignetteR: 1).g, 0.2)
        XCTAssertGreaterThan(LookMath.flat(.gray(0.5), look: light, asShot: asShot, rules: rules, vignetteR: 1).g, 0.5)
        // `vigs` at its reset is no key: the same look, the same render.
        XCTAssertEqual(try Look.parse("vig:-37 vigs:50,0,50,0"), try Look.parse("vig:-37"))
        // vig:0 is no stage at all, whatever the shape: the colour itself (as before the ruling).
        for text in ["vig:0", "vigs:0,-100,0,100", "vig:0 vigs:100,+100,100,0"] {
            let look = try Look.parse(text)
            XCTAssertFalse(look.runs("vignette"))
            for r in [0.0, 0.7, 1.0] { XCTAssertEqual(LookMath.flat(LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), look: look, asShot: asShot, rules: rules, vignetteR: r), LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), text) }
        }
    }

    func testVignetteShape() throws {
        typealias Shape = Look.VignetteShape
        func form(_ s: Shape, vignette: Double = -60, aspect: Double = 1.5) -> LookMath.VignetteForm { LookMath.VignetteForm(shape: s, vignette: vignette, aspect: aspect, rules) }
        func at(_ s: Shape, d: Double, vignette: Double = -60, grey: Double = 0.4) -> Double {
            LookMath.vignette(.gray(grey), d: d, vignette: vignette, form: form(s, vignette: vignette), rules).g
        }
        let k = { (n: String) in self.rules.k("vignette", n, 0) }
        let w50 = k("featherAt0") + 0.5 * k("featherPer100"), fi = k("featherInside")
        // Midpoint: a higher one starts the falloff farther out (d0 from midpointAt0 to + midpointPer100).
        XCTAssertGreaterThan(at(Shape(midpoint: 80), d: 0.8), at(Shape(midpoint: 20), d: 0.8))
        XCTAssertEqual(at(Shape(midpoint: 100), d: form(Shape(midpoint: 100)).edge0 - 0.01), 0.4, accuracy: 1e-12, "nothing yet, inside the falloff")
        XCTAssertEqual(form(Shape(midpoint: 0)).edge0 + fi * w50, k("midpointAt0"), accuracy: 1e-12)
        XCTAssertEqual(form(Shape(midpoint: 100)).edge0 + fi * w50, k("midpointAt0") + k("midpointPer100"), accuracy: 1e-12)
        // Feather: the falloff's width, featherAt0 at 0 (a narrow edge, not a step) to + featherPer100 at 100.
        XCTAssertEqual(form(Shape(feather: 0)).edge1 - form(Shape(feather: 0)).edge0, k("featherAt0"), accuracy: 1e-12)
        XCTAssertEqual(form(Shape(feather: 100)).edge1 - form(Shape(feather: 100)).edge0, k("featherAt0") + k("featherPer100"), accuracy: 1e-12)
        let f0 = form(Shape(feather: 0))
        XCTAssertEqual(at(Shape(feather: 0), d: f0.edge0 - 0.01), 0.4, accuracy: 1e-12)
        XCTAssertEqual(at(Shape(feather: 0), d: f0.edge1 + 0.01), 0.4 * exp2(-60 * k("stopsPerUnit")), accuracy: 1e-12)
        // Roundness: every shape is 0 at the centre, 1 at the corners, and grows along every ray from the centre.
        for r in [-100.0, -75, -50, -25, 0, 40, 100] {
            for aspect in [1.5, 0.6667, 1.0] {
                let f = form(Shape(roundness: r), aspect: aspect)
                XCTAssertEqual(f.distance(u: 0, v: 0), 0, accuracy: 1e-12)
                for (u, v) in [(1.0, 1.0), (-1.0, 1.0), (1.0, -1.0)] { XCTAssertEqual(f.distance(u: u, v: v), 1, accuracy: 1e-12, "roundness \(r) aspect \(aspect)") }
                for (du, dv) in [(1.0, 0.0), (0.0, 1.0), (0.7, -1.0), (-1.0, 0.2), (1.0, 1.0)] {
                    var last = 0.0
                    for t in stride(from: 0.1, through: 1.0, by: 0.1) { let d = f.distance(u: du * t, v: dv * t); XCTAssertGreaterThan(d, last, "roundness \(r)"); last = d }
                }
            }
        }
        // 0: the frame's ellipse. +100: a circle in pixels. −100: the frame's rectangle with round corners.
        // (The page's ends, and Lightroom's as its panel words them; Lightroom's exact shapes at ±100 are not measured.)
        let ellipse = form(Shape()), circle = form(Shape(roundness: 100)), rect = form(Shape(roundness: -100)), half = form(Shape(roundness: 50))
        XCTAssertEqual(ellipse.distance(u: 1, v: 0), ellipse.distance(u: 0, v: 1), accuracy: 1e-12, "the ellipse reaches all four edges alike")
        for (u, v) in [(1.0, 0.0), (0.0, 1.0), (0.3, -0.8), (-0.6, 0.2)] {
            XCTAssertEqual(circle.distance(u: u, v: v), hypot(u * 1.5, v) / hypot(1.5, 1), accuracy: 1e-12, "pixels from the centre over the half diagonal")
        }
        XCTAssertGreaterThan(circle.distance(u: 1, v: 0), circle.distance(u: 0, v: 1), "a circle reaches the long edge's ends first")
        XCTAssertGreaterThan(half.distance(u: 1, v: 0), ellipse.distance(u: 1, v: 0)); XCTAssertLessThan(half.distance(u: 1, v: 0), circle.distance(u: 1, v: 0))
        XCTAssertEqual(form(Shape(roundness: 100), aspect: 1), form(Shape(), aspect: 1), "in a square frame the ellipse is the circle")
        XCTAssertEqual(rect.power, rules.k("vignette", "rectPower", 8)); XCTAssertEqual(rect.distance(u: 1, v: 0), rect.distance(u: 0, v: 1), accuracy: 1e-12)
        XCTAssertGreaterThan(rect.distance(u: 1, v: 0), 0.9, "the rectangle hugs the edges"); XCTAssertEqual(rect.distance(u: 1, v: 0), rect.distance(u: 1, v: 0.5), accuracy: 0.01)
        // Radially monotonic through the whole stage: farther from the centre is never brighter (darkening) or darker (lightening).
        for s in [Shape(), Shape(midpoint: 0, roundness: -100, feather: 100, highlights: 60), Shape(midpoint: 80, roundness: 100, feather: 0, highlights: 0), Shape(midpoint: 30, roundness: -40, feather: 70, highlights: 100)] {
            for (du, dv) in [(1.0, 0.0), (0.0, 1.0), (1.0, 1.0), (0.4, -1.0)] {
                var lastDark = 1.0, lastLight = 0.0
                for t in stride(from: 0.0, through: 1.0, by: 0.02) {
                    let fd = form(s, vignette: -80), fl = form(s, vignette: 80)
                    let dk = LookMath.vignette(.gray(0.4), d: fd.distance(u: du * t, v: dv * t), vignette: -80, form: fd, rules).g
                    let lt = LookMath.vignette(.gray(0.4), d: fl.distance(u: du * t, v: dv * t), vignette: 80, form: fl, rules).g
                    XCTAssertLessThanOrEqual(dk, lastDark + 1e-12, "\(s) darkening along \(du), \(dv) at \(t)"); XCTAssertGreaterThanOrEqual(lt, lastLight - 1e-12)
                    lastDark = dk; lastLight = lt
                }
                XCTAssertEqual(LookMath.vignette(.gray(0.4), d: 0, vignette: -80, form: form(s, vignette: -80), rules).g, 0.4, accuracy: 1e-12, "the centre never moves")
            }
        }
        // Highlights: a darkening vignette spares bright pixels, white in full at 100; a lightening one ignores it.
        let plain = at(Shape(), d: 1.1, grey: 0.9), kept = at(Shape(highlights: 60), d: 1.1, grey: 0.9), all = at(Shape(highlights: 100), d: 1.1, grey: 1)
        XCTAssertLessThan(plain, kept); XCTAssertLessThan(kept, 0.9); XCTAssertEqual(all, 1, accuracy: 1e-12)
        XCTAssertEqual(at(Shape(highlights: 100), d: 1.1, grey: 0.0001) / 0.0001, at(Shape(), d: 1.1, grey: 0.0001) / 0.0001, accuracy: 1e-3, "the shadows get the whole vignette")
        XCTAssertEqual(form(Shape(highlights: 100), vignette: 60).keep, 0)
        XCTAssertEqual(at(Shape(highlights: 100), d: 1.1, vignette: 60), at(Shape(), d: 1.1, vignette: 60), accuracy: 1e-12)
        // Monotonic on a grey ramp and grey-preserving at every distance, for any shape and amount.
        for text in ["vig:-100", "vig:+60", "vig:-100 vigs:50,0,50,100", "vig:-100 vigs:0,-100,100,60", "vig:-45 vigs:80,-50,0,30", "vig:+100 vigs:20,-30,80,100", "vig:-100 vigs:100,+100,100,100"] {
            let look = try Look.parse(text)
            for d in [0.0, 0.4, 0.7, 1.0, 1.3] {
                var last = -1.0
                for v in ramp {
                    let out = LookMath.flat(.gray(v), look: look, asShot: asShot, rules: rules, vignetteR: d)
                    XCTAssertTrue(out.isNeutral(tolerance: 1e-12), "\(text) d=\(d) grey \(v): \(out)")
                    XCTAssertGreaterThanOrEqual(out.g, last, "\(text) d=\(d) not monotonic at grey \(v)")
                    XCTAssertTrue(out.g.isFinite && out.g >= 0)
                    last = out.g
                }
            }
        }
    }

    func testLocalStagesAreIdentityOnAFlatPatch() {
        // Clarity and sharpen act on (pixel − base); on a flat patch that is zero.
        for q in [0.0, 0.2, 0.5, 0.9] {
            XCTAssertEqual(LookMath.clarity(q, base: q, clarity: 100, rules), q, accuracy: 1e-12)
            XCTAssertEqual(LookMath.sharpen(q, blur: q, amount: 150, rules), q, accuracy: 1e-12)
        }
        // And they push the right way on an edge: a pixel above its base goes up.
        XCTAssertGreaterThan(LookMath.clarity(0.55, base: 0.45, clarity: 60, rules), 0.55)
        XCTAssertLessThan(LookMath.clarity(0.55, base: 0.45, clarity: -60, rules), 0.55)
        XCTAssertGreaterThan(LookMath.sharpen(0.55, blur: 0.50, amount: 100, rules), 0.55)
        XCTAssertEqual(LookMath.sharpen(0.5001, blur: 0.5, amount: 100, rules), 0.5001, accuracy: 1e-9, "below the threshold nothing sharpens")
    }

    // MARK: dehaze (the atmospheric model)

    /// Dehaze scales a pixel's distance from the airlight A (toward A below 0): A is a fixed point,
    /// a grey stays grey, below A the picture darkens and its colours gain chroma at their hue,
    /// and at 0 the stage is gone. On a flat patch the dark channel is the pixel's own minimum.
    func testDehazeIsTheAtmosphericModelAroundTheAirlight() throws {
        let anchor = LookMath.ToneAnchor(mean: 0.18, spread: 1.2, bright: 0.1, high: 0.8)
        let a = LookMath.dehazeAirlight(anchor: anchor, rules)
        XCTAssertEqual(a, 0.8 * rules.k("dehaze", "airlightScale", 1), accuracy: 1e-12, "the airlight follows the photo's bright end")
        XCTAssertEqual(LookMath.dehazeAirlight(anchor: .reference, rules), max(0.05, rules.k("dehaze", "airlight", 1)), accuracy: 1e-12, "a flat patch gets the fallback")
        for amount in [-100.0, -30, 30, 100] {
            XCTAssertEqual(LookMath.dehaze(.gray(a), dark: a, amount: amount, anchor: anchor, rules).g, a, accuracy: 1e-9, "the airlight is a fixed point at \(amount)")
            let grey = LookMath.dehaze(.gray(0.3), dark: 0.3, amount: amount, anchor: anchor, rules)
            XCTAssertTrue(grey.isNeutral && grey.g >= 0, "\(amount): \(grey)")
        }
        let c = LookMath.RGB(r: 0.35, g: 0.42, b: 0.5), dark = min(c.r, c.g, c.b)      // a hazy, bluish midtone under A
        let out = LookMath.dehaze(c, dark: dark, amount: 60, anchor: anchor, rules)
        XCTAssertLessThan(luma(out), luma(c), "haze out: darker below the airlight")
        XCTAssertGreaterThan(hue(out).C, hue(c).C, "haze out: more chroma")
        XCTAssertLessThan(hueShift(hue(out).h, hue(c).h), 3, "at its own hue")
        let back = LookMath.dehaze(c, dark: dark, amount: -60, anchor: anchor, rules)
        XCTAssertGreaterThan(luma(back), luma(c), "haze in: pulled toward the airlight")
        XCTAssertLessThan(hue(back).C, hue(c).C)
        XCTAssertEqual(LookMath.dehaze(c, dark: dark, amount: 0, anchor: anchor, rules), c)
        // Through the chain and the look string: `dhz` runs only the dehaze stage, is written only
        // off reset, is Lightroom's Dehaze in `single`, and works inside a mask.
        let look = try Look.parse("dhz:+40")
        XCTAssertEqual(rules.lookStages.filter(look.runs), ["dehaze"])
        XCTAssertEqual(look.format(), "ev:0.00 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 dhz:+40 shp:0 vig:0")
        XCTAssertEqual(try Look.parse(look.format()), look)
        XCTAssertEqual(Look.single("Dehaze", 25, asShot: asShot)?.dehaze, 25)
        XCTAssertNotEqual(LookMath.flat(c, look: look, asShot: asShot, rules: rules), c)
        XCTAssertEqual(try Look.parse("mask:sky/dhz=+30").locals.first?.dehaze, 30)
        XCTAssertEqual(try Look.parse("mask:sky/dhz=+30").format(), "ev:0.00 con:0 hl:0 sh:0 wh:0 bl:0 vib:0 sat:0 clr:0 shp:0 vig:0 mask:sky/dhz=+30")
    }

    // MARK: outputTransform (the display mapper)

    private var clampRules: LookRules {
        var r = rules!
        r.stages["outputTransform", default: LookRules.Stage()].mapper = "clamp"
        return r
    }

    private var sigmoidRules: LookRules {
        var r = rules!
        r.stages["outputTransform", default: LookRules.Stage()].mapper = "sigmoid"
        return r
    }

    /// Oklab hue (degrees) and chroma.
    private func hue(_ c: LookMath.RGB) -> (h: Double, C: Double) {
        let lab = LookMath.toOklab(c)
        return (atan2(lab.b, lab.a) * 180 / .pi, hypot(lab.a, lab.b))
    }

    private func hueShift(_ a: Double, _ b: Double) -> Double {
        let d = abs(a - b).truncatingRemainder(dividingBy: 360)
        return d > 180 ? 360 - d : d
    }

    func testTheShippedMapperIsTheHueClamp() throws {
        XCTAssertEqual(rules.mapper, .hueClamp, "the sigmoid mapper is a prototype: the owner rules before it ships")
        XCTAssertEqual(LookMath.output(LookMath.RGB(r: 1.5, g: 0.5, b: -0.1), clampRules), LookMath.RGB(r: 1, g: 0.5, b: 0))
        XCTAssertEqual(LookMath.output(LookMath.RGB(r: 0.9, g: 0.5, b: -0.1), rules), LookMath.RGB(r: 0.9, g: 0.5, b: 0), "inside white: the clamp")
        XCTAssertEqual(try LookRules.load(json: try rules.encoded()).mapper, .hueClamp, "the mapper survives a re-encode")
        let s = sigmoidRules
        XCTAssertEqual(s.mapper, .sigmoid)
        XCTAssertEqual(try LookRules.load(json: try s.encoded()).mapper, .sigmoid, "the mapper survives a re-encode")
        var none = rules!
        none.stages["outputTransform"]?.mapper = nil
        XCTAssertEqual(try LookRules.load(json: try none.encoded()).mapper, .clamp, "a rules file without the key is the clamp")
        var bad = rules!
        bad.stages["outputTransform"]?.mapper = "filmic"
        XCTAssertThrowsError(try bad.validate())
    }

    func testMapperMatricesAreInversesAndKeepGrey() {
        for (inset, rotate) in [(0.2, 0.0), (0.2, 7.0), (0.35, -4.0), (0.0, 0.0)] {
            var m = LookMath.DisplayMapper(); m.inset = inset; m.rotate = rotate
            let a = m.insetRows, b = m.outsetRows
            for i in 0..<3 {
                XCTAssertEqual(a[i].reduce(0, +), 1, accuracy: 1e-12); XCTAssertEqual(b[i].reduce(0, +), 1, accuracy: 1e-12)
                for j in 0..<3 {
                    let v = (0..<3).reduce(0.0) { $0 + b[i][$1] * a[$1][j] }
                    XCTAssertEqual(v, i == j ? 1 : 0, accuracy: 1e-12, "inset \(inset) rotate \(rotate)")
                }
            }
        }
    }

    func testMapperIsTheIdentityBelowTheKnee() {
        let r = sigmoidRules
        for c in [LookMath.RGB.gray(0), .gray(0.02), .gray(0.18), .gray(0.6), LookMath.RGB(r: 0.6, g: 0.35, b: 0.25), LookMath.RGB(r: 0.5, g: 0.2, b: 0.2),
                  LookMath.RGB(r: 0.15, g: 0.2, b: 0.6), LookMath.RGB(r: 0.004, g: 0.002, b: 0.006)] {
            let out = LookMath.output(c, r)
            XCTAssertEqual(out.r, c.r, accuracy: 1e-12); XCTAssertEqual(out.g, c.g, accuracy: 1e-12); XCTAssertEqual(out.b, c.b, accuracy: 1e-12)
        }
    }

    func testMapperRollsOffSmoothlyOnAGreyRamp() {
        let r = sigmoidRules, m = LookMath.DisplayMapper(r)
        var last = -1.0
        for i in 0...4000 {
            let v = Double(i) / 200                                   // 0 … 20, past the top (0.18 · 2^6.5 ≈ 16.3)
            let out = LookMath.output(.gray(v), r)
            XCTAssertTrue(out.isNeutral(tolerance: 1e-9), "grey \(v) → \(out)")
            XCTAssertGreaterThanOrEqual(out.g, last, "not monotonic at \(v)")
            XCTAssertLessThanOrEqual(out.g, 1)
            last = out.g
        }
        // Slope 1 on both sides of the knee, white only at the top, and 1.0 itself a little under white.
        let knee = LookMath.DisplayMapper.grey * exp2(m.kneeEV), h = 1e-5
        XCTAssertEqual((m.shoulder(knee) - m.shoulder(knee - h)) / h, 1, accuracy: 1e-6)
        XCTAssertEqual((m.shoulder(knee + h) - m.shoulder(knee)) / h, 1, accuracy: 1e-3)
        XCTAssertEqual(m.shoulder(m.top), 1, accuracy: 1e-12)
        XCTAssertEqual(m.shoulder(m.top * 8), 1, accuracy: 1e-12)
        XCTAssertLessThan(m.shoulder(4), 1)
        XCTAssertGreaterThan(m.shoulder(1), 0.85); XCTAssertLessThan(m.shoulder(1), 0.95)
        // No kink: the slope only falls from the knee up.
        var slope = 1.0 + 1e-6, x = knee
        while x < m.top {
            let s = (m.shoulder(x * 1.01) - m.shoulder(x)) / (x * 0.01)
            XCTAssertLessThanOrEqual(s, slope + 1e-9, "the slope rose at \(x)")
            slope = s; x *= 1.01
        }
    }

    /// A saturated colour pushed above white keeps its hue and fades toward white; the clamp
    /// cuts one channel and turns the same orange yellow.
    func testMapperKeepsHueAndFadesToWhiteAboveWhite() {
        let r = sigmoidRules
        for base in [LookMath.RGB(r: 1, g: 0.5, b: 0.05), LookMath.RGB(r: 1, g: 0.08, b: 0.03), LookMath.RGB(r: 0.2, g: 0.4, b: 1), LookMath.RGB(r: 0.2, g: 1, b: 0.1)] {
            let scaled = { (g: Double) in LookMath.RGB(r: base.r * g, g: base.g * g, b: base.b * g) }
            let h0 = hue(scaled(0.5)).h
            var chroma = Double.infinity
            for g in [1.0, 2, 4, 8, 16] {
                let out = LookMath.output(scaled(g), r), (h, C) = hue(out)
                if g <= 4 { XCTAssertLessThan(hueShift(h, h0), 10, "\(base) × \(g): hue \(h) from \(h0) (\(out))") }
                XCTAssertLessThanOrEqual(C, chroma + 1e-9, "\(base) × \(g) gained colour")
                chroma = C
            }
            XCTAssertLessThan(chroma, 0.02, "\(base) × 16 is nearly white")
            let far = LookMath.output(scaled(64), r)
            XCTAssertGreaterThan(min(far.r, far.g, far.b), 0.98, "\(base) × 64 → \(far): white")
        }
        let orange = LookMath.RGB(r: 4, g: 2, b: 0.2), h0 = hue(LookMath.RGB(r: 0.5, g: 0.25, b: 0.025)).h
        XCTAssertGreaterThan(hueShift(hue(LookMath.output(orange, clampRules)).h, h0), 20, "the clamp turns it yellow")
        XCTAssertLessThan(hueShift(hue(LookMath.output(orange, r)).h, h0), 8)
        // A pure primary reaches white too (the inset gives its other channels something to rise from).
        let red = LookMath.output(LookMath.RGB(r: 30, g: 0, b: 0), r)
        XCTAssertGreaterThan(red.g, 0.95); XCTAssertEqual(LookMath.output(LookMath.RGB(r: 30, g: 0, b: 0), clampRules), LookMath.RGB(r: 1, g: 0, b: 0))
    }

    func testMapperIsFiniteForZeroNegativeAndHugeInputs() {
        let r = sigmoidRules
        for v in [0.0, -0.5, 1e-30, 1e6, 1e30, Double.greatestFiniteMagnitude, .infinity] {
            for c in [LookMath.RGB.gray(v), LookMath.RGB(r: v, g: 1, b: 0), LookMath.RGB(r: 0, g: 0.3, b: v)] {
                let out = LookMath.output(c, r)
                for x in [out.r, out.g, out.b] { XCTAssertTrue(x.isFinite && x >= 0 && x <= 1, "\(c) → \(out)") }
            }
        }
        XCTAssertEqual(LookMath.output(.gray(0), r), .gray(0))
        XCTAssertEqual(LookMath.output(.gray(.infinity), r).g, 1, accuracy: 1e-12)
    }
}
