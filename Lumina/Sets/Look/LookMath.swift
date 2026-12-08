import Foundation

/// The stage maths, once, in scalar form. `LookKernels` (Metal, on the GPU) and
/// `Tools/parity/lookmath.py` (numpy, for fitting) repeat these formulas line for line, and the
/// tests hold them to it: `LookPipelineTests` renders flat patches through the real graph and
/// compares with `flat(_:)` here, and `lumina-render ramp` dumps the same numbers for the Python
/// mirror. Everything works on the linear working space (`LookRules.workingSpace`), with the
/// tone-shaped stages going through `perceptual(_:)` = x^(1/gamma).
///
/// Structure ideas taken (as ideas, no code) from the references the roadmap allows: the
/// base/detail split for highlights and shadows and the local-contrast form of clarity follow
/// how darktable's and RapidRAW's tone modules are organised; the two-sided power curve for
/// contrast is a simplification of the sigmoid family those modules use.
nonisolated enum LookMath {
    struct RGB: Equatable, Sendable {
        var r: Double, g: Double, b: Double
        static func gray(_ v: Double) -> RGB { RGB(r: v, g: v, b: v) }
        /// Grey within `tolerance` (absolute below 1, relative above): the Oklab matrices are
        /// exact to about 1e-4, half-float intermediates on the GPU to about 1e-3.
        func isNeutral(tolerance: Double = 1e-3) -> Bool {
            let m = max(1, abs(r), abs(g), abs(b))
            return abs(r - g) <= tolerance * m && abs(g - b) <= tolerance * m
        }
        var isNeutral: Bool { isNeutral() }
    }

    static func luma(_ c: RGB, _ rules: LookRules) -> Double {
        rules.luma[0] * c.r + rules.luma[1] * c.g + rules.luma[2] * c.b
    }

    static func smoothstep(_ e0: Double, _ e1: Double, _ x: Double) -> Double {
        guard e1 > e0 else { return x >= e1 ? 1 : 0 }
        let t = min(1, max(0, (x - e0) / (e1 - e0)))
        return t * t * (3 - 2 * t)
    }

    /// Perceptual encoding of a linear value: negatives clamp to 0.
    static func perceptual(_ x: Double, _ rules: LookRules) -> Double { pow(max(0, x), 1 / rules.perceptualGamma) }
    static func linear(_ p: Double, _ rules: LookRules) -> Double { pow(max(0, p), rules.perceptualGamma) }

    // MARK: rawDevelop: the base rendering

    /// The decoder's default rendering brought to Lightroom's (Adobe Color), fitted on base
    /// exports: a midtone curve on luma in perceptual space (hue kept), then a colour mix whose
    /// rows sum to 1, so a grey stays the same grey. Coefficients in `rawDevelop`: `baseLift`,
    /// `baseS` (the curve) and `baseRG`, `baseRB`, `baseGR`, `baseGB`, `baseBR`, `baseBG` (the
    /// off-diagonal mix; the diagonal is what makes each row 1). Last, colour fades toward the
    /// pixel's own luma near white (`baseHiDesat` above perceptual `baseHiFrom`) and in the deepest
    /// shadows (`baseLoDesat` below `baseLoBelow`), as Lightroom's rendering does; the luma itself
    /// does not move. All 0 is the identity.
    struct BaseMatch: Equatable, Sendable {
        var lift = 0.0, s = 0.0
        var rg = 0.0, rb = 0.0, gr = 0.0, gb = 0.0, br = 0.0, bg = 0.0
        var hiDesat = 0.0, hiFrom = 0.9, loDesat = 0.0, loBelow = 0.2
        init() {}
        init(_ rules: LookRules) { self.init(rules, stage: "rawDevelop", prefix: "base") }

        /// The camera profile for a Creative Style ("landscape"): the `camera` stage's numbers named
        /// `<style>Lift`, `<style>S`, `<style>RG` …, fitted from the base to the camera's own JPEG
        /// (Tools/parity/camera_fit.py). A style the rules have no numbers for uses Standard's; nil
        /// when there is neither.
        init?(camera style: String?, _ rules: LookRules) {
            let have = rules.stages["camera"]?.coefficients ?? [:]
            guard let name = [style?.lowercased(), "standard"].compactMap({ $0 }).first(where: { have[$0 + "Lift"] != nil }) else { return nil }
            self.init(rules, stage: "camera", prefix: name)
        }

        private init(_ rules: LookRules, stage: String, prefix: String) {
            let k = { (n: String) in rules.k(stage, prefix + n, 0) }
            lift = k("Lift"); s = k("S")
            rg = k("RG"); rb = k("RB"); gr = k("GR"); gb = k("GB"); br = k("BR"); bg = k("BG")
            hiDesat = k("HiDesat"); hiFrom = rules.k(stage, prefix + "HiFrom", 0.9)
            loDesat = k("LoDesat"); loBelow = rules.k(stage, prefix + "LoBelow", 0.2)
        }

        /// How much of a pixel's colour is kept at perceptual luma `p` (1 = all of it).
        func chromaKept(_ p: Double) -> Double {
            let pc = min(1, max(0, p))
            let hi = min(1, max(0, (pc - hiFrom) / max(1e-3, 1 - hiFrom))), lo = min(1, max(0, (loBelow - pc) / max(1e-3, loBelow)))
            return min(1, max(0, 1 - hiDesat * hi * hi - loDesat * lo * lo))
        }
        var isIdentity: Bool { lift == 0 && s == 0 && rg == 0 && rb == 0 && gr == 0 && gb == 0 && br == 0 && bg == 0 && hiDesat == 0 && loDesat == 0 }

        /// Rows of the mix: out.r = rows[0] · (r, g, b), …
        var rows: [[Double]] { [[1 - rg - rb, rg, rb], [gr, 1 - gr - gb, gb], [br, bg, 1 - br - bg]] }
    }

    /// The base curve on one luma value (linear in, linear out): identity at 0 and from 1 up.
    static func baseCurve(_ y: Double, _ m: BaseMatch, _ rules: LookRules) -> Double {
        let p = perceptual(y, rules), pc = min(1, max(0, p))
        return linear(p + m.lift * p * (1 - pc) + m.s * p * (1 - pc) * (pc - 0.5), rules)
    }

    static func baseMatch(_ c: RGB, _ m: BaseMatch, _ rules: LookRules) -> RGB {
        guard !m.isIdentity else { return c }
        let y = luma(c, rules)
        let g = y > 1e-6 ? baseCurve(y, m, rules) / y : 1
        let t = RGB(r: c.r * g, g: c.g * g, b: c.b * g), w = m.rows
        let mixed = RGB(r: w[0][0] * t.r + w[0][1] * t.g + w[0][2] * t.b,
                        g: w[1][0] * t.r + w[1][1] * t.g + w[1][2] * t.b,
                        b: w[2][0] * t.r + w[2][1] * t.g + w[2][2] * t.b)
        guard m.hiDesat != 0 || m.loDesat != 0 else { return mixed }
        let ym = luma(mixed, rules), keep = m.chromaKept(perceptual(ym, rules))
        return RGB(r: ym + (mixed.r - ym) * keep, g: ym + (mixed.g - ym) * keep, b: ym + (mixed.b - ym) * keep)
    }

    // MARK: the camera profile

    /// The camera profile (`profile` in the rules): the decoder's linear output brought to
    /// Lightroom's Adobe Color in the form of an Adobe DCP (DNG SDK: HueSatMap and RGBTone), with
    /// Lumina's own fitted numbers (Tools/parity/profile_fit.py). Exposure, a 3×3 mix whose rows sum
    /// to 1, a hue/sat table read in linear ProPhoto HSV (hue 0…6, trilinear, the hue wrapping, the
    /// value axis by v^(1/γ); the sat-0 row's valScale is 1, so a grey stays grey), then a monotone
    /// tone curve through RGBTone: the largest and smallest channel go through the curve, the middle
    /// keeps its place between them. Python copy: Tools/parity/profile_math.py.
    struct Profile: Equatable, Sendable {
        var exposure = 0.0
        /// Added to every channel after the exposure gain (`exposed`): 0 for the base.
        var offset = 0.0
        /// The shadow lift above 0 (`exposed`): lift · exp(−((log2 y − liftCentre) / liftWidth)²) added to
        /// every channel, y the pixel's linear luma (at least 2^−14). 0 for the base.
        var lift = 0.0, liftCentre = -7.5, liftWidth = 3.25
        var rg = 0.0, rb = 0.0, gr = 0.0, gb = 0.0, br = 0.0, bg = 0.0
        var hue = 30, sat = 8, val = 1, nodes = 33
        /// (val, hue, sat) outer to inner, 3 numbers each: hueShift (degrees), satScale, valScale.
        var hsm: [Double]
        /// `nodes` values of the curve at p = i / (nodes − 1), perceptual in and out.
        var curve: [Double]

        /// Nil when the rules have no profile stage.
        init?(_ rules: LookRules) {
            guard let st = rules.stages["profile"] else { return nil }
            let k = { (n: String, d: Double) in st.coefficients[n] ?? d }
            let h = max(1, Int(k("hueDivisions", 30))), s = max(1, Int(k("satDivisions", 8))), v = max(1, Int(k("valDivisions", 1))), n = max(2, Int(k("curveNodes", 33)))
            let straight = (0..<n).map { Double($0) / Double(n - 1) }
            var table = st.tables?["hsm"] ?? Self.identityHSM(hue: h, sat: s, val: v)
            if table.count != h * s * v * 3 { table = Self.identityHSM(hue: h, sat: s, val: v) }
            var c = st.tables?["curve"] ?? straight
            if c.count != n { c = straight }
            exposure = k("exposure", 0); rg = k("rg", 0); rb = k("rb", 0); gr = k("gr", 0); gb = k("gb", 0); br = k("br", 0); bg = k("bg", 0)
            hue = h; sat = s; val = v; nodes = n
            hsm = table; curve = c
        }

        static func identityHSM(hue: Int, sat: Int, val: Int) -> [Double] {
            var t = [Double](repeating: 0, count: hue * sat * val * 3)
            for i in stride(from: 0, to: t.count, by: 3) { t[i + 1] = 1; t[i + 2] = 1 }
            return t
        }

        var isIdentity: Bool {
            exposure == 0 && rg == 0 && rb == 0 && gr == 0 && gb == 0 && br == 0 && bg == 0
                && hsm == Self.identityHSM(hue: hue, sat: sat, val: val) && curve == (0..<nodes).map { Double($0) / Double(nodes - 1) }
        }

        var rows: [[Double]] { [[1 - rg - rb, rg, rb], [gr, 1 - gr - gb, gb], [br, bg, 1 - br - bg]] }

        /// linear sRGB (D65) → linear ProPhoto (D50), Bradford; and back. The same constants in
        /// LookKernels and profile_math.py.
        static let srgbToProPhoto: [[Double]] = [[0.5293458759317613, 0.330072797941936, 0.14058131638228086],
                                                 [0.0983743638449671, 0.8734610679819278, 0.0281646251213536],
                                                 [0.01688317839798025, 0.1176724654297775, 0.8654443236645497]]
        static let proPhotoToSRGB: [[Double]] = [[2.0340761471876716, -0.7273342302651498, -0.30674186565349915],
                                                 [-0.2288133847303624, 1.2317301146832054, -0.0029168024220968514],
                                                 [-0.008569742917820058, -0.15328658603088974, 1.1618563753638784]]

        /// The table at (h in 0…6, s in 0…1, vEncoded in 0…1): trilinear, hue wrapping, sat and value clamped.
        func sample(h: Double, s: Double, v: Double) -> (hueShift: Double, satScale: Double, valScale: Double) {
            let hf = (h - 6 * (h / 6).rounded(.down)) * Double(hue) / 6
            var h0 = Int(hf.rounded(.down)); let hw = hf - Double(h0)
            h0 = ((h0 % hue) + hue) % hue
            let h1 = (h0 + 1) % hue
            var s0 = 0, s1 = 0, sw = 0.0
            if sat > 1 {
                let sf = min(1, max(0, s)) * Double(sat - 1)
                s0 = min(Int(sf.rounded(.down)), sat - 2); sw = sf - Double(s0); s1 = min(s0 + 1, sat - 1)
            }
            var v0 = 0, v1 = 0, vw = 0.0
            if val > 1 {
                let vf = min(1, max(0, v)) * Double(val - 1)
                v0 = min(Int(vf.rounded(.down)), val - 2); vw = vf - Double(v0); v1 = v0 + 1
            }
            func at(_ vi: Int, _ hi: Int, _ si: Int, _ f: Int) -> Double { hsm[((vi * hue + hi) * sat + si) * 3 + f] }
            func field(_ f: Int) -> Double {
                let c00 = at(v0, h0, s0, f) * (1 - hw) + at(v0, h1, s0, f) * hw
                let c01 = at(v0, h0, s1, f) * (1 - hw) + at(v0, h1, s1, f) * hw
                let c0 = c00 * (1 - sw) + c01 * sw
                guard val > 1 else { return c0 }
                let c10 = at(v1, h0, s0, f) * (1 - hw) + at(v1, h1, s0, f) * hw
                let c11 = at(v1, h0, s1, f) * (1 - hw) + at(v1, h1, s1, f) * hw
                let c1 = c10 * (1 - sw) + c11 * sw
                return c0 * (1 - vw) + c1 * vw
            }
            return (field(0), field(1), field(2))
        }

        /// The curve at perceptual p: linear between nodes, slope 1 above 1 and below 0.
        func curveValue(_ p: Double) -> Double {
            let x = min(1, max(0, p)) * Double(nodes - 1)
            let i = min(Int(x.rounded(.down)), nodes - 2), f = x - Double(i)
            return curve[i] * (1 - f) + curve[i + 1] * f + max(0, p - 1) + min(0, p)
        }
    }

    static func profile(_ c: RGB, _ p: Profile, _ rules: LookRules) -> RGB {
        let gamma = rules.perceptualGamma
        let g = exp2(p.exposure)
        let z = (log2(max(luma(c, rules), exp2(-14))) - p.liftCentre) / max(p.liftWidth, 1e-3)
        let o = p.offset + p.lift * exp(-z * z)
        let t = RGB(r: c.r * g + o, g: c.g * g + o, b: c.b * g + o), w = p.rows
        var x = [w[0][0] * t.r + w[0][1] * t.g + w[0][2] * t.b, w[1][0] * t.r + w[1][1] * t.g + w[1][2] * t.b, w[2][0] * t.r + w[2][1] * t.g + w[2][2] * t.b]
        // the hue/sat map in linear ProPhoto HSV
        let m = Profile.srgbToProPhoto
        var pp = (0..<3).map { max(0, m[$0][0] * x[0] + m[$0][1] * x[1] + m[$0][2] * x[2]) }
        let v = max(pp[0], pp[1], pp[2]), mn = min(pp[0], pp[1], pp[2]), d = v - mn
        let s = v > 0 ? d / max(v, 1e-12) : 0
        var h = 0.0
        if d > 0 {
            if v == pp[0] { h = (pp[1] - pp[2]) / d } else if v == pp[1] { h = 2 + (pp[2] - pp[0]) / d } else { h = 4 + (pp[0] - pp[1]) / d }
            if h < 0 { h += 6 }
        }
        let e = p.sample(h: h, s: s, v: pow(min(1, max(0, v)), 1 / gamma))
        let h2 = h + e.hueShift * (6.0 / 360.0), s2 = min(s * e.satScale, 1), v2 = v * e.valScale
        var hh = h2 - 6 * (h2 / 6).rounded(.down)
        if hh < 0 { hh += 6 }
        let i = Int(hh.rounded(.down)) % 6, f = hh - Double(Int(hh.rounded(.down)))
        let pq = v2 * (1 - s2), q = v2 * (1 - s2 * f), tt = v2 * (1 - s2 * (1 - f))
        switch i {
        case 0: pp = [v2, tt, pq]
        case 1: pp = [q, v2, pq]
        case 2: pp = [pq, v2, tt]
        case 3: pp = [pq, q, v2]
        case 4: pp = [tt, pq, v2]
        default: pp = [v2, pq, q]
        }
        let mi = Profile.proPhotoToSRGB
        x = (0..<3).map { mi[$0][0] * pp[0] + mi[$0][1] * pp[1] + mi[$0][2] * pp[2] }
        // the tone curve, RGBTone, in perceptual space (signed: a negative stays on its own side)
        let per = x.map { $0 < 0 ? -pow(-$0, 1 / gamma) : pow($0, 1 / gamma) }
        let mx = max(per[0], per[1], per[2]), lo = min(per[0], per[1], per[2]), span = mx - lo
        let tmx = p.curveValue(mx), tlo = p.curveValue(lo)
        let out = per.map { span > 1e-9 ? tlo + (tmx - tlo) * (($0 - lo) / span) : tmx }
        let lin = out.map { $0 < 0 ? -pow(-$0, gamma) : pow($0, gamma) }
        return RGB(r: lin[0], g: lin[1], b: lin[2])
    }

    // MARK: exposure

    /// Lightroom's Exposure is a gain on the scene, before its film-like tone curve; this stage
    /// runs after the decoder's. For a sigmoid tone curve y = xᶜ / (xᶜ + sᶜ) a scene gain g becomes
    /// y′ = G·y / (1 + (G − 1)·y) with G = gᶜ on the toned value, whatever s is: shadows and
    /// midtones move c stops per unit, highlights roll off toward `white` (and, per channel, lose
    /// saturation as they do). `stopsPerUnit` is c; measured on Lightroom's sweep it is ≈ 1.75.
    static func exposureGain(_ ev: Double, _ rules: LookRules) -> Double {
        exp2(ev * rules.k("exposure", "stopsPerUnit", 1))
    }

    /// One channel through the exposure stage: `gain` from `exposureGain`, `white` the value the
    /// roll-off approaches. Above `white` (the decoder's headroom) and below 0 it continues along
    /// its tangent, so it stays monotonic and is the identity at gain 1.
    static func exposure(_ x: Double, gain g: Double, white w: Double) -> Double {
        if x <= 0 { return x * g }
        if x >= w { return w + (x - w) / g }
        let t = x / w
        return w * g * t / (1 + (g - 1) * t)
    }

    static func exposureWhite(_ rules: LookRules) -> Double { max(0.05, rules.k("exposure", "white", 1)) }

    /// Exposure on the sensor data, through the camera profile (`flat`'s `linear`): what a profiled
    /// grey of luma `y` becomes when its linear grey is gained by 2^ev and profiled again. How the
    /// tone anchor moves with Exposure on a linear base. `y` itself without a profile.
    static func exposureThroughProfile(_ y: Double, ev: Double, _ rules: LookRules) -> Double {
        guard ev != 0, let p = Profile(rules) else { return y }
        let f = { (x: Double) in luma(profile(.gray(x), p, rules), rules) }
        var hi = 1.0
        while f(hi) < y && hi < 4096 { hi *= 2 }
        var lo = 0.0
        for _ in 0..<60 { let mid = (lo + hi) / 2; if f(mid) < y { lo = mid } else { hi = mid } }
        return luma(profile(.gray((lo + hi) / 2), exposed(p, ev: ev, rules), rules), rules)
    }

    /// The profile carrying the look's Exposure on the sensor data (fitted 2026-11-12 on sweep 1,
    /// held out photo by photo). Through the profile's own gain g₀:
    /// - below 0, the gain on (x + δ) less δ, δ the black level the linear decode sits below
    ///   Lightroom's (`exposure.blackOffset`, 0.002): x·g₀·2^ev + δ·g₀·(2^ev − 1);
    /// - above 0, Lightroom lifts the shadows beyond the gain and keeps black black, measured as a
    ///   bump in log2 luma (`liftAmount` 0.00398, `liftCentre` −7.5, `liftWidth` 3.25): x·g₀·2^ev +
    ///   g₀·(2^ev − 1)·A·exp(−((log2 y − μ)/σ)²). Sweep +2: 1.44 / 5.04 → 1.28 / 4.95; the night frame
    ///   at +2 2.09 / 6.57 → 1.75 / 6.48, its L* 10–45 from −3 to 0.
    /// Exposure 0 is the base exactly; brighter stays brighter (checked up to +5).
    static func exposed(_ p: Profile, ev: Double, _ rules: LookRules) -> Profile {
        var q = p
        let g0 = exp2(p.exposure), s = exp2(ev) - 1
        if ev < 0 { q.offset = rules.k("exposure", "blackOffset", 0) * g0 * s }
        else {
            q.lift = rules.k("exposure", "liftAmount", 0) * g0 * s
            q.liftCentre = rules.k("exposure", "liftCentre", -7.5); q.liftWidth = rules.k("exposure", "liftWidth", 3.25)
        }
        q.exposure += ev
        return q
    }

    // MARK: whiteBalance

    /// Per-channel multipliers taking the as-shot balance to `target`. Identity when `target` is
    /// nil. Higher Kelvin in the look = the scene was bluer = warm the render (Lightroom's sign).
    static func whiteBalanceGains(_ target: Look.WhiteBalance?, asShot: Look.WhiteBalance, _ rules: LookRules) -> RGB {
        guard let target = target?.resolved(asShot: asShot) else { return .gray(1) }
        let dM = 1e6 / max(1000, asShot.kelvin) - 1e6 / max(1000, target.kelvin)     // mired, + = warmer
        let dT = target.tint - asShot.tint
        // Temperature moves red and blue against each other and leaves green (as Lightroom does);
        // tint moves green one way and red and blue the other, each by its own amount.
        var g = RGB(r: exp2(dM * rules.k("whiteBalance", "redPerMired", 0.0025) + dT * rules.k("whiteBalance", "redPerTint", 0)),
                    g: exp2(-dT * rules.k("whiteBalance", "greenPerTint", 0.004)),
                    b: exp2(-dM * rules.k("whiteBalance", "bluePerMired", 0.0025) + dT * rules.k("whiteBalance", "bluePerTint", 0)))
        if rules.k("whiteBalance", "preserveLuma", 1) >= 0.5 {
            let y = luma(g, rules)
            g = RGB(r: g.r / y, g: g.g / y, b: g.b / y)
        }
        return g
    }

    static func whiteBalanceWhite(_ rules: LookRules) -> Double { max(0.05, rules.k("whiteBalance", "white", 1)) }

    // MARK: whitesBlacks (perceptual, per channel)

    /// Whites only; Blacks is `blacks(_:_:)` below.
    static func whitesBlacks(_ p: Double, whites: Double, _ rules: LookRules) -> Double {
        let wAmt = whites * rules.k("whitesBlacks", "whitesPerUnit", 0.003)
        let pc = min(1, max(0, p))
        return max(0, p + wAmt * pow(pc, rules.k("whitesBlacks", "whitesPower", 2)))
    }

    // MARK: blacks (LightCraft's fitted form)

    /// Blacks after Whites, the form of LightCraft's Process V4 Blacks (MIT, © 2026 ArtCraft Team and the
    /// LightCraft contributors; `docs/light-v3.md`, `tools/light_v3_fits/blacks.json`): on linear ProPhoto
    /// RGB through the sRGB transfer curve, F(v) = max(0, v + a·D(v)) with D piecewise linear on
    /// `blacksKnots` (D(1) = 0) and a = ±s(|blacks| / 100), s(t) = ((1 − e^(−t/τ)) / (1 − e^(−1/τ)))^q, one
    /// shape, τ and q per sign. Applied per channel and on luminance (the pixel scaled by F(Y) / Y), blended
    /// in linear light by `blacksUpPerChannel` / `blacksDownPerChannel`. Coefficients in `whitesBlacks`.
    static let blacksKnots: [Double] = [0, 0.02, 0.05, 0.09, 0.14, 0.2, 0.28, 0.38, 0.5, 0.65, 0.82, 1]
    /// Linear sRGB (D65) → linear ProPhoto (D50, Bradford), rows summed to 1 so a grey stays grey.
    static let toProPhoto: [[Double]] = [[0.529345908, 0.330072837, 0.140581255], [0.098374379, 0.873460924, 0.028164697],
                                         [0.016883188, 0.117672476, 0.865444335]]
    static let fromProPhoto: [[Double]] = [[2.034076081, -0.727334443, -0.306741639], [-0.22881345, 1.231730369, -0.002916919],
                                           [-0.008569752, -0.153286622, 1.161856374]]
    static let proPhotoY: [Double] = [0.2880402, 0.7118741, 0.0000857]

    struct BlacksCurve: Equatable, Sendable {
        /// D at the 12 knots (the last is 0).
        var d: [Double]
        /// ±s: positive lifts, negative pulls down.
        var a: Double
        /// The per-channel share (the rest is on luminance).
        var perChannel: Double
    }

    static func blacksCurve(_ blacks: Double, _ rules: LookRules) -> BlacksCurve? {
        guard blacks.isFinite, blacks != 0 else { return nil }
        let up = blacks > 0, side = up ? "blacksUp" : "blacksDown"
        let d = (0..<11).map { rules.k("whitesBlacks", "\(side)\($0)", 0) } + [0]
        let tau = min(max(rules.k("whitesBlacks", "\(side)Tau", 1), 1e-3), 1e3), q = rules.k("whitesBlacks", "\(side)Q", 1)
        let t = min(abs(blacks) / 100, 1)
        let s = pow((1 - exp(-t / tau)) / (1 - exp(-1 / tau)), q)
        return BlacksCurve(d: d, a: up ? s : -s, perChannel: min(1, max(0, rules.k("whitesBlacks", "\(side)PerChannel", 1))))
    }

    static func srgbEncode(_ l: Double) -> Double { l <= 0.0031308 ? 12.92 * max(0, l) : 1.055 * pow(l, 1 / 2.4) - 0.055 }
    static func srgbDecode(_ e: Double) -> Double { e <= 0.04045 ? e / 12.92 : pow((e + 0.055) / 1.055, 2.4) }

    /// F on an encoded value: D clamps to its end values outside 0…1, so a value above 1 passes unchanged.
    static func blacksF(_ v: Double, _ k: BlacksCurve) -> Double {
        let x = blacksKnots
        var dv = k.d[0]
        if v >= 1 { dv = 0 } else if v > 0 {
            var i = 1
            while i < x.count - 1 && v > x[i] { i += 1 }
            let f = (v - x[i - 1]) / (x[i] - x[i - 1])
            dv = k.d[i - 1] + (k.d[i] - k.d[i - 1]) * f
        }
        return max(0, v + k.a * dv)
    }

    /// One linear channel through F: below 0 it keeps its distance below the image of 0.
    static func blacksChannel(_ l: Double, _ k: BlacksCurve) -> Double {
        l < 0 ? l + srgbDecode(blacksF(0, k)) : srgbDecode(blacksF(srgbEncode(l), k))
    }

    static func blacks(_ c: RGB, _ k: BlacksCurve) -> RGB {
        let m = toProPhoto, n = fromProPhoto, py = proPhotoY
        let p = [m[0][0] * c.r + m[0][1] * c.g + m[0][2] * c.b,
                 m[1][0] * c.r + m[1][1] * c.g + m[1][2] * c.b,
                 m[2][0] * c.r + m[2][1] * c.g + m[2][2] * c.b]
        let y = py[0] * p[0] + py[1] * p[1] + py[2] * p[2]
        let ratio = y > 1e-6 && y <= 1 ? blacksChannel(y, k) / y : 1
        let o = (0..<3).map { k.perChannel * blacksChannel(p[$0], k) + (1 - k.perChannel) * p[$0] * ratio }
        return RGB(r: n[0][0] * o[0] + n[0][1] * o[1] + n[0][2] * o[2],
                   g: n[1][0] * o[0] + n[1][1] * o[1] + n[1][2] * o[2],
                   b: n[2][0] * o[0] + n[2][1] * o[1] + n[2][2] * o[2])
    }

    // MARK: tone (highlights / shadows on a base)

    /// What Highlights and Shadows read a photo against (`LookPipeline.toneAnchor` measures it on
    /// a 256 px develop): the log-mean luma, how wide the tones spread (the standard deviation of
    /// log2 luma, in stops), the share of bright pixels (L* above 80) and the photo's bright end
    /// (the 95th percentile of luma). Across 156 photos these explain most of how differently
    /// Lightroom treats the same pixel value from photo to photo: Highlights pulls harder in
    /// darker and wider photos, Shadows lifts harder where much of the frame is bright, and the
    /// Shadows mask sits against the photo's bright end rather than its average.
    struct ToneAnchor: Equatable, Sendable {
        var mean: Double
        /// nil: at the rules' centre (no effect), as for synthetic images and flat patches.
        var spread: Double?
        var bright: Double?
        var high: Double?
        /// The photo's dark, middle and bright tones: the 10th, 50th and 90th percentile of luma
        /// (`gradePercentiles`), where colour grading's relative regions sit (`gradeCentres`).
        /// nil: no photo to read (a synthetic image, a flat patch), and the regions are the fixed ones.
        var tones: [Double]?
        static let reference = ToneAnchor(mean: toneReference, spread: nil, bright: nil, high: nil)
        init(mean: Double, spread: Double? = nil, bright: Double? = nil, high: Double? = nil, tones: [Double]? = nil) {
            self.mean = mean; self.spread = spread; self.bright = bright; self.high = high; self.tones = tones
        }
    }

    /// Mid grey: the anchor mean at which the masks are the absolute ones.
    static let toneReference = 0.18
    /// Relative luminance of L* 80.
    static let brightY = 0.5668
    /// The share of pixels below the anchor's `high`.
    static let toneHighPercentile = 0.95

    /// A photo's tone anchor from its pixels (RGBA floats, linear). The mean is
    /// exp(mean(ln(max(luma, 1e-4)))), kept inside [0.001, 4]; `high` is the 95th percentile of
    /// luma (linear interpolation between the sorted values), kept inside the same range.
    static func toneAnchor(pixels px: [Float], luma: [Double]) -> ToneAnchor {
        let n = px.count / 4
        guard n > 0 else { return .reference }
        var sum = 0.0, sum2 = 0.0, bright = 0
        var lumas = [Double](repeating: 0, count: n)
        for i in 0..<n {
            let y = luma[0] * Double(px[4 * i]) + luma[1] * Double(px[4 * i + 1]) + luma[2] * Double(px[4 * i + 2])
            let l = log2(max(1e-4, y.isFinite ? y : 0))
            lumas[i] = y.isFinite ? y : 0
            sum += l; sum2 += l * l
            if y > brightY { bright += 1 }
        }
        let m = sum / Double(n)
        lumas.sort()
        func percentile(_ p: Double) -> Double {
            let at = p * Double(n - 1), lo = Int(at.rounded(.down)), hi = min(n - 1, lo + 1)
            return lumas[lo] + (lumas[hi] - lumas[lo]) * (at - Double(lo))
        }
        return ToneAnchor(mean: min(4, max(1e-3, exp2(m))), spread: max(0, sum2 / Double(n) - m * m).squareRoot(), bright: Double(bright) / Double(n),
                          high: min(4, max(1e-3, percentile(toneHighPercentile))), tones: gradePercentiles.map { min(4, max(0, percentile($0))) })
    }

    /// How a photo shifts the tone stage: where the masks sit ((reference / mean)^adapt times
    /// 2^(highAdapt · (highCentre − log2 high)): against the photo's average and its bright end)
    /// and how strong each slider is (exp of the photo's distance from the rules' centres).
    static func toneNormalisers(anchor: ToneAnchor, _ rules: LookRules) -> (shadows: Double, highlights: Double, shadowsGain: Double, highlightsGain: Double) {
        let k = { (n: String, d: Double) in rules.k("tone", n, d) }
        let mean = min(4, max(1e-3, anchor.mean)), ratio = toneReference / mean
        let spreadC = k("spreadCentre", 1.5), dSpread = (anchor.spread ?? spreadC) - spreadC
        let dBright = (anchor.bright ?? k("brightCentre", 0.2)) - k("brightCentre", 0.2)
        let dMean = log2(mean) - k("meanCentre", log2(toneReference))
        let clamp = { (x: Double) in min(4, max(0.25, x)) }
        let dHigh = anchor.high.map { k("highCentre", 0) - log2(min(4, max(1e-3, $0))) } ?? 0
        return (pow(ratio, k("shadowsAdapt", 0)) * exp2(k("shadowsHighAdapt", 0) * dHigh), pow(ratio, k("highlightsAdapt", 0)) * exp2(k("highlightsHighAdapt", 0) * dHigh),
                clamp(exp(k("shadowsBright", 0) * dBright + k("shadowsSpread", 0) * dSpread)),
                clamp(exp(k("highlightsMean", 0) * dMean + k("highlightsSpread", 0) * dSpread)))
    }

    /// Highlights and Shadows are a local exposure: a scene gain from the base's luma, applied
    /// through the tone curve like `exposure` (per channel, rolling off toward `white`). In
    /// Lightroom both act relative to the photo: the same pixel value is a highlight in a night
    /// scene (−100 pulls it 4 stops) and a midtone in a bright one (0.2 stops). So the masks read
    /// the base's luma scaled by the photo's anchor and each slider's strength follows the photo
    /// (`toneNormalisers`). Shadows: strongest in the deepest tones, decaying as
    /// exp(−p / shadowsTau). Highlights: growing linearly with p up to `highlightsKnee`; through
    /// the tone curve that moves the upper midtones most and leaves white where it is.
    static func toneGain(base: Double, anchor: ToneAnchor, highlights: Double, shadows: Double, _ rules: LookRules) -> Double {
        let n = toneNormalisers(anchor: anchor, rules)
        let ps = perceptual(base * n.shadows, rules), ph = perceptual(base * n.highlights, rules)
        let s = shadows * rules.k("tone", "shadowsStopsPerUnit", 0.01) * n.shadowsGain * exp(-ps / max(0.01, rules.k("tone", "shadowsTau", 0.2)))
        let h = highlights * rules.k("tone", "highlightsStopsPerUnit", 0.01) * n.highlightsGain * min(1, ph / max(0.01, rules.k("tone", "highlightsKnee", 0.7)))
        return exp2(s + h)
    }

    static func toneWhite(_ rules: LookRules) -> Double { max(0.05, rules.k("tone", "white", 1)) }

    /// Highlights moves colour as well as brightness: in Lightroom −100 gives the photo's highlights
    /// back chroma and +100 takes it away (measured on its own base → slider exports, 2026-11-12,
    /// Tools/parity/hl_chroma). (log2 chroma at full mask, lo, hi) for this value, nil when off.
    static func toneChromaParams(highlights: Double, _ rules: LookRules) -> (amount: Double, lo: Double, hi: Double)? {
        guard highlights.isFinite, highlights != 0 else { return nil }
        let side = highlights < 0 ? "highlightsChromaDown" : "highlightsChromaUp"
        let kap = rules.k("tone", side, 0)
        guard kap != 0 else { return nil }
        return (kap * highlights / 100, rules.k("tone", side + "Lo", 0.8), rules.k("tone", side + "Hi", 1.1))
    }

    /// How saturated the chroma term may leave a colour: the most its lowest channel may sit under
    /// its luma, as a share of the luma (1 = down to 0, the form before 2026-12-06). A colour
    /// already past it is left as it is. Without the limit Highlights −70 took a bright light
    /// green (a dress in window light) to pure green: the term gives a washed-out highlight its
    /// colour back, it must not make a colour that was never there.
    static func toneChromaSatMax(_ rules: LookRules) -> Double { min(1, max(0, rules.k("tone", "highlightsChromaSatMax", 1))) }

    /// After the tone curve: chroma around luma scaled by 2^(amount · smoothstep(lo, hi, p)), p the
    /// base's perceptual luma (absolute: a photo-relative mask was fitted too and lost); capped so no
    /// channel goes below (1 − `highlightsChromaSatMax`) of the luma, so never below 0. Luma is kept,
    /// grey stays grey.
    static func toneChroma(_ c: RGB, base: Double, highlights: Double, _ rules: LookRules) -> RGB {
        guard let q = toneChromaParams(highlights: highlights, rules) else { return c }
        var s = exp2(q.amount * smoothstep(q.lo, q.hi, perceptual(base, rules)))
        let y = luma(c, rules), spread = y - min(c.r, c.g, c.b)
        if spread > 1e-9 { s = min(s, max(1, toneChromaSatMax(rules) * max(0, y) / spread)) }
        return RGB(r: y + (c.r - y) * s, g: y + (c.g - y) * s, b: y + (c.b - y) * s)
    }

    /// Detail re-applied with a gain: (luma / base)^(detailGain − 1). 1 on a flat patch.
    static func toneDetail(luma y: Double, base: Double, _ rules: LookRules) -> Double {
        let d = rules.k("tone", "detailGain", 1)
        guard abs(d - 1) > 1e-9 else { return 1 }
        return pow(max(1e-6, y) / max(1e-6, base), d - 1)
    }

    // MARK: auto (the owner's recipe, read from the photo's own render)

    /// What Auto reads from a photo: nearest-rank percentiles and the mean of its luma as the display
    /// shows it (sRGB-encoded 0 … 1, Y = 0.2126 R + 0.7152 G + 0.0722 B on the encoded values),
    /// q(f) = sorted[min(N − 1, floor(f · N))]. The same numbers `autoStatsOf` in lumina-core reads
    /// from a preview and `Tools/parity/auto_features.py` from a file.
    struct AutoStats: Equatable, Sendable {
        var p05 = 0.0, p10 = 0.0, p25 = 0.0, med = 0.0, p75 = 0.0, p95 = 0.0, p99 = 0.0, mean = 0.0
        /// By the name a coefficient carries after its slider (`evMean`, `hlP95`).
        var named: [(String, Double)] { [("P05", p05), ("P10", p10), ("P25", p25), ("Med", med), ("P75", p75), ("P95", p95), ("P99", p99), ("Mean", mean)] }
    }

    /// The stats of an RGBA8 bitmap (sRGB-encoded; alpha ignored). Nil for no pixels.
    static func autoStats(rgba8 px: [UInt8]) -> AutoStats? {
        let n = px.count / 4
        guard n > 0 else { return nil }
        var y = [Double](repeating: 0, count: n), sum = 0.0
        for i in 0..<n {
            let v = (0.2126 * Double(px[i * 4]) + 0.7152 * Double(px[i * 4 + 1]) + 0.0722 * Double(px[i * 4 + 2])) / 255
            y[i] = v; sum += v
        }
        y.sort()
        let q = { (f: Double) in y[min(n - 1, Int((f * Double(n)).rounded(.down)))] }
        return AutoStats(p05: q(0.05), p10: q(0.10), p25: q(0.25), med: q(0.50), p75: q(0.75), p95: q(0.95), p99: q(0.99), mean: sum / Double(n))
    }

    /// The sliders Auto sets, in the look string's keys. White balance is not one: it stays as shot.
    static let autoKeys = ["ev", "hl", "sh", "wh", "bl", "con", "vib"]

    /// Auto's look for a photo's stats: per slider `auto.<key>` + Σ `auto.<key><Stat>` × stat, kept
    /// inside `auto.<key>Min` … `auto.<key>Max`, Exposure to 0.05 and the rest to whole numbers.
    /// The numbers are fitted to the owner's finished edits (`Tools/parity/auto_fit.py`, leaving one
    /// capture day out; the held-out shoot is never fitted). Nil when the rules carry no `auto` stage.
    static func autoLook(_ st: AutoStats, _ rules: LookRules) -> [String: Double]? {
        guard let c = rules.stages["auto"]?.coefficients, !c.isEmpty else { return nil }
        var out: [String: Double] = [:]
        for key in autoKeys {
            var v = c[key] ?? 0
            for (name, x) in st.named { v += (c[key + name] ?? 0) * x }
            v = min(c[key + "Max"] ?? .infinity, max(c[key + "Min"] ?? -.infinity, v))
            out[key] = key == "ev" ? ((v / 0.05).rounded() * 5).rounded() / 100 : v.rounded()
        }
        return out
    }

    // MARK: denoise (the look's `nr` as the decoder's amount)

    /// The look's `nr` (−100 … 100) as the RAW decoder's luminance noise reduction amount (0 … 1), given the amount the decoder
    /// itself chose for the file (`own`: it follows the camera and the ISO, and differs between decoder versions).
    /// 0 is the decoder's own. Above 0, `nr` is the share of the noise the decoder's own leaves that is taken away: measured,
    /// the noise left falls as (1 − t)^γ between the decoder's own and full (t = how far along), γ per decoder
    /// (`rawDevelop.nrGamma8` / `nrGamma9`, Tools/parity/denoise_fit.py), so t = 1 − (1 − nr/100)^(1/γ) and the same `nr`
    /// leaves the same share of noise on the canvas's decoder and the export's. Below 0 it gives noise back: the amount
    /// goes linearly to none (the noise does too), −100 is none.
    static func denoiseAmount(nr: Double, own: Double, gamma: Double) -> Double {
        let o = min(1, max(0, own.isFinite ? own : 0)), n = min(100, max(-100, nr.isFinite ? nr : 0)) / 100
        if n < 0 { return o * (1 + n) }
        return o + (1 - o) * (1 - pow(1 - n, 1 / max(0.05, gamma)))
    }

    // MARK: dehaze (the atmospheric model)

    /// The `dehaze` stage: the atmospheric model J = (I − A) / t + A per channel in linear light (the
    /// idea in He, Sun & Tang's dark-channel prior and darktable's haze removal; no code). A, the
    /// airlight, is a grey: `airlightScale` × the photo's anchor `high` (the 95th percentile of
    /// luma, pushed through exposure), or `airlight` when the anchor has none (synthetic images,
    /// flat patches). The haze weight is the blurred dark channel against A, and the transmission
    /// t = 1 − ω·w with ω = dehaze × `omegaPerUnit`. Below 0 ω is negative, t > 1, and the picture
    /// is pulled toward A: haze put back. A grey stays grey (A is grey and t is one number for the
    /// three channels); A itself is a fixed point; with `hazePower` ≥ 1 and ω < 1 a grey ramp
    /// stays monotonic (d/dy ≥ (1 − ω) / t²). The numbers are a starting form until the Dehaze
    /// sweep fits them.
    static func dehazeAirlight(anchor: ToneAnchor, _ rules: LookRules) -> Double {
        let a = anchor.high.map { $0 * rules.k("dehaze", "airlightScale", 1) } ?? rules.k("dehaze", "airlight", 1)
        return max(0.05, a)
    }
    /// ω for an amount, capped at 0.95 so t stays positive.
    static func dehazeOmega(_ amount: Double, _ rules: LookRules) -> Double { min(0.95, amount * rules.k("dehaze", "omegaPerUnit", 0.006)) }
    static func dehazePower(_ rules: LookRules) -> Double { max(1, rules.k("dehaze", "hazePower", 1)) }
    static func dehazeMinTransmission(_ rules: LookRules) -> Double { max(0.02, min(1, rules.k("dehaze", "minTransmission", 0.1))) }

    /// t at a pixel whose (blurred) dark channel is `dark`: 1 − ω·min(1, dark / A)^hazePower, never under `minTransmission`.
    static func dehazeTransmission(dark: Double, airlight a: Double, omega: Double, _ rules: LookRules) -> Double {
        let w = pow(min(1, max(0, dark) / a), dehazePower(rules))
        return max(dehazeMinTransmission(rules), 1 - omega * w)
    }

    /// The stage on one pixel. On a flat patch `dark` is the pixel's own minimum channel.
    static func dehaze(_ c: RGB, dark: Double, amount: Double, anchor: ToneAnchor, _ rules: LookRules) -> RGB {
        guard amount != 0 else { return c }
        let a = dehazeAirlight(anchor: anchor, rules)
        let t = dehazeTransmission(dark: dark, airlight: a, omega: dehazeOmega(amount, rules), rules)
        return RGB(r: (c.r - a) / t + a, g: (c.g - a) / t + a, b: (c.b - a) / t + a)
    }

    // MARK: contrast (perceptual)

    static func contrastCurve(_ p: Double, contrast: Double, _ rules: LookRules) -> Double {
        let m = min(0.95, max(0.05, rules.k("contrast", "midpoint", 0.46)))
        let a = exp2(contrast * rules.k("contrast", "slopePerUnit", 0.006))
        if p <= 0 { return 0 }
        if p >= 1 { return p }                                   // above white: untouched, clipped later
        return p < m ? m * pow(p / m, a) : 1 - (1 - m) * pow((1 - p) / (1 - m), a)
    }

    /// The stage on a pixel: per channel and on luma, mixed by `lumaMix` (0 = per channel).
    static func contrast(_ c: RGB, contrast amount: Double, _ rules: LookRules) -> RGB {
        guard amount != 0 else { return c }
        let mix = min(1, max(0, rules.k("contrast", "lumaMix", 0.5)))
        let per = RGB(r: linear(contrastCurve(perceptual(c.r, rules), contrast: amount, rules), rules),
                      g: linear(contrastCurve(perceptual(c.g, rules), contrast: amount, rules), rules),
                      b: linear(contrastCurve(perceptual(c.b, rules), contrast: amount, rules), rules))
        let y = luma(c, rules)
        let ratio = y > 1e-9 ? linear(contrastCurve(perceptual(y, rules), contrast: amount, rules), rules) / y : 1
        let byLuma = RGB(r: c.r * ratio, g: c.g * ratio, b: c.b * ratio)
        return RGB(r: per.r + (byLuma.r - per.r) * mix, g: per.g + (byLuma.g - per.g) * mix, b: per.b + (byLuma.b - per.b) * mix)
    }

    // MARK: curve (the tone curve)

    /// The tone curve (`Look.ToneCurve`), display-referred: each channel's perceptual value
    /// through T_c = F_c ∘ M, with M the all-channels curve (the point curve `rgb` when set, else
    /// the three region sliders as a curve through five points) and F_c the channel's own point
    /// curve. The page draws the same thing: one spline, composite then channel, as a table.
    ///
    /// A curve through points is the monotone cubic of Fritsch and Carlson (the page's
    /// `cSpline`): Hermite pieces whose tangents are the mean of the neighbouring slopes, zero
    /// at a turn, and scaled back where they would overshoot. Flat before the first point and
    /// after the last. That interpolant never falls *if its points never fall*, and the page
    /// lets a point be dragged below its left neighbour, so the points are repaired first: each
    /// y is raised to the highest y to its left (y_i = max(y_i, y_(i−1))). The dip becomes a
    /// flat span; a rising curve is untouched. Then F_c ∘ M of two non-falling curves is
    /// non-falling, the table built from it is made non-falling once more against rounding, and
    /// linear interpolation between nodes keeps it. So no look string can produce a transfer
    /// that falls: a grey ramp stays monotonic through this stage whatever the points are.
    ///
    /// A grey stays grey through M (the three channels take the same table); the channel
    /// curves are colour controls and tint it by design, as white balance does.
    static let curveNodes = 256

    /// The points as the spline uses them: y into 0 … 1 and never falling.
    static func curveRepaired(_ points: [Look.ToneCurve.Point]) -> [Look.ToneCurve.Point] {
        var top = 0.0
        return points.map { p in
            top = max(top, min(1, max(0, p.y)))
            return Look.ToneCurve.Point(p.x, top)
        }
    }

    /// The monotone cubic through `points` (x strictly increasing), after `curveRepaired`.
    /// Fewer than two points is the identity.
    struct CurveSpline: Sendable {
        let xs: [Double], ys: [Double], ms: [Double]

        init(_ points: [Look.ToneCurve.Point]) {
            let p = LookMath.curveRepaired(points), n = p.count
            xs = p.map(\.x); ys = p.map(\.y)
            guard n >= 2 else { ms = []; return }
            var d = [Double](repeating: 0, count: n - 1), m = [Double](repeating: 0, count: n)
            for i in 0..<(n - 1) { d[i] = (ys[i + 1] - ys[i]) / max(1e-6, xs[i + 1] - xs[i]) }
            m[0] = d[0]; m[n - 1] = d[n - 2]
            if n > 2 { for i in 1..<(n - 1) { m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2 } }
            for i in 0..<(n - 1) {
                if d[i] == 0 { m[i] = 0; m[i + 1] = 0; continue }
                let a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b
                if s > 9 { let t = 3 / s.squareRoot(); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i] }
            }
            ms = m
        }

        func callAsFunction(_ x: Double) -> Double {
            let n = xs.count
            guard n >= 2 else { return x }
            if x <= xs[0] { return ys[0] }
            if x >= xs[n - 1] { return ys[n - 1] }
            var i = 0
            while i < n - 2 && x > xs[i + 1] { i += 1 }
            let h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t
            return min(1, max(0, (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * ms[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * ms[i + 1]))
        }
    }

    /// The region sliders as points: the curve moved by `regionPerUnit` per unit at `darkAt`,
    /// `midAt` and `lightAt` (the page: ±50 is a quarter of the range at 0.25, 0.5, 0.75).
    static func curveRegionPoints(dark: Double, mid: Double, light: Double, _ rules: LookRules) -> [Look.ToneCurve.Point] {
        let per = rules.k("curve", "regionPerUnit", 0.005)
        let darkAt = min(0.45, max(0.05, rules.k("curve", "darkAt", 0.25))), lightAt = min(0.95, max(0.55, rules.k("curve", "lightAt", 0.75)))
        let midAt = min(lightAt - 0.05, max(darkAt + 0.05, rules.k("curve", "midAt", 0.5)))
        return [Look.ToneCurve.Point(0, 0), Look.ToneCurve.Point(darkAt, darkAt + dark * per), Look.ToneCurve.Point(midAt, midAt + mid * per),
                Look.ToneCurve.Point(lightAt, lightAt + light * per), Look.ToneCurve.Point(1, 1)]
    }

    /// The three channels' transfers as tables of `curveNodes` values at p = i / (nodes − 1).
    struct CurveTables: Equatable, Sendable {
        var r: [Double], g: [Double], b: [Double]
    }

    static func curveTables(_ curve: Look.ToneCurve, _ rules: LookRules) -> CurveTables {
        let all: CurveSpline?
        if let pts = curve.rgb { all = CurveSpline(pts) }
        else if curve.dark != 0 || curve.mid != 0 || curve.light != 0 { all = CurveSpline(curveRegionPoints(dark: curve.dark, mid: curve.mid, light: curve.light, rules)) }
        else { all = nil }
        func table(_ channel: [Look.ToneCurve.Point]?) -> [Double] {
            let own = channel.map { CurveSpline($0) }
            var top = 0.0
            return (0..<curveNodes).map { i in
                let x = Double(i) / Double(curveNodes - 1), m = all.map { $0(x) } ?? x
                top = max(top, min(1, max(0, own.map { $0(m) } ?? m)))
                return top
            }
        }
        return CurveTables(r: table(curve.red), g: table(curve.green), b: table(curve.blue))
    }

    /// One perceptual value through a table: linear between nodes; above white the curve goes on
    /// at slope 1 from its last value (the working space keeps what is above 1, clipped later).
    static func curveLookup(_ table: [Double], _ p: Double) -> Double {
        let n = table.count
        guard n >= 2 else { return p }
        let x = min(1, max(0, p)) * Double(n - 1), i = min(Double(n - 2), x.rounded(.down)), f = x - i
        return table[Int(i)] + (table[Int(i) + 1] - table[Int(i)]) * f + max(0, p - 1)
    }

    static func curve(_ c: RGB, tables t: CurveTables, _ rules: LookRules) -> RGB {
        RGB(r: linear(curveLookup(t.r, perceptual(c.r, rules)), rules), g: linear(curveLookup(t.g, perceptual(c.g, rules)), rules),
            b: linear(curveLookup(t.b, perceptual(c.b, rules)), rules))
    }

    // MARK: colour (Oklab chroma)

    /// Sign-preserving cube root, as the Metal kernel writes it (Metal has no cbrt).
    static func cbrtSigned(_ x: Double) -> Double { x < 0 ? -pow(-x, 1.0 / 3) : pow(x, 1.0 / 3) }

    /// Oklab (Björn Ottosson's public-domain matrices) from linear sRGB primaries.
    static func toOklab(_ c: RGB) -> (L: Double, a: Double, b: Double) {
        let l = cbrtSigned(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b)
        let m = cbrtSigned(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b)
        let s = cbrtSigned(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b)
        return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
                1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
                0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)
    }

    static func fromOklab(_ L: Double, _ a: Double, _ b: Double) -> RGB {
        let l_ = L + 0.3963377774 * a + 0.2158037573 * b
        let m_ = L - 0.1055613458 * a - 0.0638541728 * b
        let s_ = L - 0.0894841775 * a - 1.2914855480 * b
        let l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_
        return RGB(r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
                   g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
                   b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
    }

    static func chromaFactor(chroma C: Double, hueDegrees h: Double, vibrance: Double, saturation: Double, bw: Bool, _ rules: LookRules) -> Double {
        if bw { return 0 }
        let sat = max(0, 1 + saturation * rules.k("colour", "saturationPerUnit", 0.01))
        let cmax = max(1e-6, rules.k("colour", "vibranceChromaMax", 0.25))
        var dh = abs(h - rules.k("colour", "skinHue", 60)).truncatingRemainder(dividingBy: 360)
        if dh > 180 { dh = 360 - dh }
        let skin = exp(-pow(dh / max(1e-6, rules.k("colour", "skinWidth", 25)), 2))
        let protect = vibrance > 0 ? 1 - rules.k("colour", "skinProtect", 0.7) * skin : 1
        // Lightroom's Vibrance still moves vivid colours a little (`vibranceFloor` of the full strength at
        // and above `vibranceChromaMax`) and takes colour away faster than it adds it (`vibranceDownPerUnit`).
        let up = rules.k("colour", "vibrancePerUnit", 0.01)
        let perUnit = vibrance > 0 ? up : rules.k("colour", "vibranceDownPerUnit", up)
        let taper = 1 - min(1, max(0, rules.k("colour", "vibranceFloor", 0)))
        let vib = max(0, 1 + vibrance * perUnit * (1 - taper * min(1, C / cmax)) * protect)
        return sat * vib
    }

    static func colour(_ c: RGB, vibrance: Double, saturation: Double, bw: Bool, _ rules: LookRules) -> RGB {
        guard vibrance != 0 || saturation != 0 || bw else { return c }
        let lab = toOklab(c)
        let C = hypot(lab.a, lab.b)
        guard C > 1e-9 else { return c }
        var h = atan2(lab.b, lab.a) * 180 / .pi
        if h < 0 { h += 360 }
        let f = chromaFactor(chroma: C, hueDegrees: h, vibrance: vibrance, saturation: saturation, bw: bw, rules)
        let out = fromOklab(lab.L, lab.a * f, lab.b * f)
        return RGB(r: max(0, out.r), g: max(0, out.g), b: max(0, out.b))
    }

    // MARK: sky blue (the `blu` key of a mask's adjustments; LookSky)

    /// The `blu` local's numbers. They live here, not in rules-v1.json: the feature is a prototype
    /// behind `LookSky.enabled` and must not touch the parity rules. Target: the ColorChecker's
    /// Blue Sky patch (sRGB 98, 122, 157 → Oklab hue 257.7°, a sky blue every reference chart
    /// agrees on). Chroma cap: `capShare` of the sRGB gamut at that hue, drawn as a triangle
    /// through its cusp (L 0.60, C 0.219), so a near-white sky gets a pale blue that stays in gamut.
    enum SkyBlue {
        static let hue = 257.7, capShare = 0.4, cuspL = 0.60, cuspC = 0.219
        /// Hues within `turnFull`° of the target turn all the way; past `turnNone`° not at all
        /// (greens, oranges, skin keep theirs inside a loose sky mask).
        static let turnFull = 35.0, turnNone = 70.0
        /// Below chroma `greyFull` a pixel has no hue to keep: it takes the target's.
        static let greyFull = 0.02, greyNone = 0.05

        static func cap(_ L: Double) -> Double {
            let l = min(1, max(0, L))
            return capShare * (l <= cuspL ? cuspC * l / cuspL : cuspC * (1 - l) / (1 - cuspL))
        }
    }

    /// Sky blue on one colour (linear working space), `amount` 0 … 100. In Oklab, L held: the hue
    /// turns toward `SkyBlue.hue` by `amount`% (cyan and violet skies, nothing far from blue),
    /// then chroma rises toward the cap along the target hue (grey and white skies, nothing that is
    /// already as blue as the cap). A pixel already at the target with chroma ≥ cap is unchanged.
    static func skyBlue(_ c: RGB, amount: Double) -> RGB {
        let s = min(1, max(0, amount / 100))
        guard s > 0 else { return c }
        let lab = toOklab(c)
        var a = lab.a, b = lab.b
        let C = hypot(a, b)
        var turn = 0.0
        if C > 1e-9 {
            var dh = (SkyBlue.hue - atan2(b, a) * 180 / .pi).truncatingRemainder(dividingBy: 360)
            if dh > 180 { dh -= 360 } else if dh <= -180 { dh += 360 }
            turn = 1 - smoothstep(SkyBlue.turnFull, SkyBlue.turnNone, abs(dh))
            let r = s * turn * dh * .pi / 180
            (a, b) = (a * cos(r) - b * sin(r), a * sin(r) + b * cos(r))
        }
        let add = s * max(turn, 1 - smoothstep(SkyBlue.greyFull, SkyBlue.greyNone, C)) * max(0, SkyBlue.cap(lab.L) - hypot(a, b))
        let ht = SkyBlue.hue * .pi / 180
        let out = fromOklab(lab.L, a + add * cos(ht), b + add * sin(ht))
        return RGB(r: max(0, out.r), g: max(0, out.g), b: max(0, out.b))
    }

    // MARK: mixer (the colour mixer: hue, saturation, luminance per colour)

    /// The centres of the eight bands, Oklab hue in degrees, in `Look.Mixer.colours`' order.
    /// They must ascend (red lowest): the bands are found by walking them.
    static let mixerHueNames = ["hueRed", "hueOrange", "hueYellow", "hueGreen", "hueAqua", "hueBlue", "huePurple", "hueMagenta"]
    static let mixerHueDefaults = [29.0, 55, 105, 143, 195, 262, 296, 335]
    static func mixerCentres(_ rules: LookRules) -> [Double] {
        zip(mixerHueNames, mixerHueDefaults).map { rules.k("mixer", $0, $1) }
    }

    /// Where a hue sits among the bands: between centre `lower` and the next one round the
    /// circle, `upper`, with `weight` the upper band's share, smoothstep of the way across. The
    /// lower band has the rest and every other band nothing, so the eight weights are smooth in
    /// the hue, each 1 at its own centre, and always sum to 1.
    static func mixerBand(hueDegrees h: Double, centres c: [Double]) -> (lower: Int, upper: Int, weight: Double) {
        var i = c.count - 1                                      // below the first centre: the last band, a turn back
        for n in 0..<c.count where h >= c[n] { i = n }
        let j = i == c.count - 1 ? 0 : i + 1
        var hi = c[j], hh = h
        if j == 0 { hi += 360; if h < c[i] { hh += 360 } }
        let t = min(1, max(0, (hh - c[i]) / max(1e-3, hi - c[i])))
        return (i, j, t * t * (3 - 2 * t))
    }

    /// All eight weights (the tests and the docs; the stage only needs the two that are not 0).
    static func mixerWeights(hueDegrees h: Double, centres c: [Double]) -> [Double] {
        let b = mixerBand(hueDegrees: h, centres: c)
        var w = [Double](repeating: 0, count: c.count)
        w[b.lower] += 1 - b.weight; w[b.upper] += b.weight
        return w
    }

    /// The stage on one colour, in Oklab like `colour`: with H, S, Lm the pixel's band-weighted
    /// slider values, the hue turns by H · `hueDegreesPerUnit`, the chroma is scaled by
    /// 1 + S · `saturationPerUnit`, and the lightness by 1 + Lm · `luminancePerUnit` · C / (C +
    /// `luminanceChromaKnee`). Every one of the three is a change *of* or *in proportion to* the
    /// chroma: a turned or scaled zero is zero, and the lightness factor is 1 at C = 0. A pixel
    /// without chroma is returned as it came, so a grey is exactly the same grey for any of the
    /// 24 values (and the stage cannot disturb a grey ramp). Near grey the changes fade in with
    /// the chroma, so noise in the hue of an almost-grey pixel moves it almost nowhere.
    /// First numbers, unfitted (band centres, strengths): nothing here claims Lightroom's mixer.
    static func mixer(_ c: RGB, mixer m: Look.Mixer, _ rules: LookRules) -> RGB {
        guard !m.isNeutral else { return c }
        let lab = toOklab(c)
        let C = hypot(lab.a, lab.b)
        // "Without chroma" is relative to the lightness: an exact grey comes out of the Oklab
        // matrices with C / L near 4e-8 (their rows sum to 1 only to ten digits), far below 1e-6.
        guard C > max(1e-9, 1e-6 * abs(lab.L)) else { return c }
        var h = atan2(lab.b, lab.a) * 180 / .pi
        if h < 0 { h += 360 }
        let band = mixerBand(hueDegrees: h, centres: mixerCentres(rules))
        func at(_ v: [Double]) -> Double { v[band.lower] + (v[band.upper] - v[band.lower]) * band.weight }
        let turn = at(m.hue) * rules.k("mixer", "hueDegreesPerUnit", 0.3) * .pi / 180
        let sat = max(0, 1 + at(m.saturation) * rules.k("mixer", "saturationPerUnit", 0.01))
        let L = max(0, lab.L * (1 + at(m.luminance) * rules.k("mixer", "luminancePerUnit", 0.003) * C / (C + max(1e-6, rules.k("mixer", "luminanceChromaKnee", 0.05)))))
        let cs = cos(turn), sn = sin(turn)
        let out = fromOklab(L, (lab.a * cs - lab.b * sn) * sat, (lab.a * sn + lab.b * cs) * sat)
        return RGB(r: max(0, out.r), g: max(0, out.g), b: max(0, out.b))
    }

    // MARK: grade (colour grading: a colour per tone)

    /// Colour grading (`Look.Grade`, docs/editing/COLOUR-GRADING.md): a colour shift that depends on
    /// how bright the pixel is, out = in + Σ_regions w_r(tone) · shift_r. Every grading tool is one
    /// choice of tone coordinate, region weights, shift and space; these are Lumina's, in Oklab
    /// (L, a, b) on the picture the stages before it made:
    ///
    /// - **Tone coordinate**: Oklab L in 0 … 1, through Balance: t = L^γ, γ = 2^(−balance/100 ·
    ///   `balanceStops`) (above 0 more of the picture counts as highlights).
    /// - **Regions**: shadows, midtones and highlights centred at three tones (`gradeCentres`: fixed,
    ///   or the photo's own). Two raised-cosine steps, s₁ across the shadows–midtones edge and s₂
    ///   across the midtones–highlights edge, each `blend` wide (at 50 from one centre to the next):
    ///   w = (1 − s₁, s₁·(1 − s₂), s₁·s₂). Never negative, and they sum to 1, so three equal wheels
    ///   are one global shift.
    /// - **Shift**: an offset in (a, b), its angle the wheel's hue (`gradeHue`) and its length the
    ///   wheel's amount · `chromaPerUnit`. L is not touched by it, so a colour never changes how
    ///   bright a pixel is, whatever its hue. The offset is scaled by the envelope
    ///   e = (4·L·(1 − L))^`envelopeGamma`: full in the middle, nothing at black and at white, so
    ///   black stays black and white stays white.
    /// - **Luminance** per region is a move on a tone curve, not an added constant: the monotone
    ///   cubic of the `curve` stage through (0, 0), the three centres x_r ↦ x_r^(2^(−l_r ·
    ///   `luminancePerUnit`)) and (1, 1), on L; a and b follow L (the colour keeps its saturation).
    ///   Black and white stay where they are and L never falls on a ramp.
    /// - **Lift** is the one control that raises black: L += lift · (1 − L)^`liftPower`. The
    ///   envelope reads the lifted L, so a lifted black is where a colour can reach it (the matte
    ///   look), and only there.
    /// - **Skin**: for a pixel on the skin line (the `colour` stage's `skinHue` / `skinWidth`, and
    ///   enough chroma to have a hue) the part of the offset that leaves the line or drains it is
    ///   taken out, `skinProtect` of it: skin may get warmer, not green or grey.
    /// - **Gamut**: where the shifted colour comes within 1 / `gamutKnee` of the sRGB boundary at
    ///   its L and hue (the largest chroma with no channel below 0, found by bisection), the chroma
    ///   is rolled off before the boundary, the hue and L kept: never past the boundary, and never
    ///   below the chroma the pixel came with unless the boundary itself is. No channel is left to
    ///   a per-channel clamp to bend the hue or the lightness.
    ///
    /// A pixel the grade does not move (no offset reaches it, no lightness change) is returned as
    /// it came. First numbers, unfitted: nothing here claims Lightroom's Color Grading yet.
    struct GradeForm: Equatable, Sendable {
        /// The regions' centres, Oklab L: shadows, midtones, highlights.
        var centres: [Double]
        var edge1 = 0.4, invWidth1 = 1.0, edge2 = 0.7, invWidth2 = 1.0
        var balanceGamma = 1.0, envelopeGamma = 1.0
        /// How far black is raised, in L, and the power its fade toward white takes.
        var lift = 0.0, liftPower = 3.0
        /// The four wheels as offsets in (a, b).
        var shadows = [0.0, 0.0], midtones = [0.0, 0.0], highlights = [0.0, 0.0], global = [0.0, 0.0]
        /// The luminance curve: five points and their tangents (`CurveSpline`); off when no wheel has a lightness.
        var lumOn = false
        var xs = [0.0, 0.25, 0.5, 0.75, 1], ys = [0.0, 0.25, 0.5, 0.75, 1], ms = [1.0, 1, 1, 1, 1]
        var skinProtect = 0.0, skinHue = 60.0, skinWidth = 25.0, skinLo = 0.02, skinHi = 0.05
        var knee = 0.8

        init(_ g: Look.Grade, centres c: [Double], _ rules: LookRules) {
            let k = { (n: String, d: Double) in rules.k("grade", n, d) }
            centres = LookMath.gradeSeparated(c, rules)
            let b = min(100, max(0, g.blend)), at0 = k("blendAt0", 0.1), at50 = k("blendAt50", 1), at100 = k("blendAt100", 2.5)
            let wide = max(0.02, b <= 50 ? at0 + (at50 - at0) * b / 50 : at50 + (at100 - at50) * (b - 50) / 50)
            edge1 = (centres[0] + centres[1]) / 2; invWidth1 = 1 / max(1e-3, wide * (centres[1] - centres[0]))
            edge2 = (centres[1] + centres[2]) / 2; invWidth2 = 1 / max(1e-3, wide * (centres[2] - centres[1]))
            balanceGamma = exp2(-g.balance / 100 * k("balanceStops", 1))
            envelopeGamma = max(0.05, k("envelopeGamma", 1))
            liftPower = max(1, k("liftPower", 3))
            lift = min(0.9 / liftPower, max(0, g.lift * k("liftPerUnit", 0.0012)))        // lift · power < 1: L still rises everywhere
            let per = k("chromaPerUnit", 0.001)
            func offset(_ w: Look.Grade.Wheel, _ scale: String) -> [Double] {
                let amount = w.sat * per * max(0, k(scale, 1)), h = LookMath.gradeHue(w.hue, rules) * .pi / 180
                return [amount * cos(h), amount * sin(h)]
            }
            shadows = offset(g.shadows, "shadowsChroma"); midtones = offset(g.midtones, "midtonesChroma")
            highlights = offset(g.highlights, "highlightsChroma"); global = offset(g.global, "globalChroma")
            let lums = [g.shadows.lum, g.midtones.lum, g.highlights.lum].map { $0 + g.global.lum }
            lumOn = lums.contains { $0 != 0 }
            if lumOn {
                let perL = k("luminancePerUnit", 0.005)
                var points = [Look.ToneCurve.Point(0, 0)]
                for (centre, l) in zip(centres, lums) {
                    let x = pow(centre, 1 / balanceGamma)                                 // where the region sits in L
                    points.append(Look.ToneCurve.Point(x, pow(x, exp2(-l * perL))))
                }
                points.append(Look.ToneCurve.Point(1, 1))
                let spline = CurveSpline(points)
                xs = spline.xs; ys = spline.ys; ms = spline.ms
            }
            skinProtect = g.skin ? min(1, max(0, k("skinProtect", 0.8))) : 0
            skinHue = k("skinHue", rules.k("colour", "skinHue", 60)); skinWidth = max(1e-6, k("skinWidth", rules.k("colour", "skinWidth", 25)))
            skinLo = max(0, k("skinChromaLo", 0.02)); skinHi = max(skinLo + 1e-6, k("skinChromaHi", 0.05))
            knee = min(0.98, max(0.5, k("gamutKnee", 0.8)))
        }
    }

    /// The wheel's hue (0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300 magenta: Lightroom's
    /// and Skim's degrees) as an Oklab hue angle, in degrees: linear between the six hues'
    /// own Oklab angles (`hueAt0` … `hueAt300`; the defaults are sRGB's primaries and secondaries).
    /// It rises with the wheel all the way round. Only its cosine and sine are used, so it may pass 360.
    static let gradeHueNames = ["hueAt0", "hueAt60", "hueAt120", "hueAt180", "hueAt240", "hueAt300"]
    static let gradeHueDefaults = [29.23, 109.77, 142.50, 194.77, 264.05, 328.36]
    static func gradeHue(_ wheel: Double, _ rules: LookRules) -> Double {
        var v = zip(gradeHueNames, gradeHueDefaults).map { rules.k("grade", $0, $1) }
        if !zip(v, v.dropFirst()).allSatisfy({ $0 < $1 }) || v[5] >= v[0] + 360 { v = gradeHueDefaults }
        var h = wheel.truncatingRemainder(dividingBy: 360)
        if h < 0 { h += 360 }
        let x = h / 60, i = min(5, Int(x.rounded(.down)))
        let lo = v[i], hi = i == 5 ? v[0] + 360 : v[i + 1]
        return lo + (hi - lo) * (x - Double(i))
    }

    /// The share of pixels below each of `ToneAnchor.tones`: a photo's dark, middle and bright tones.
    static let gradePercentiles = [0.10, 0.50, 0.90]

    /// The fixed regions (`shadowsAt`, `midtonesAt`, `highlightsAt`, Oklab L; mid grey 0.18 is L 0.565).
    static func gradeCentres(_ rules: LookRules) -> [Double] {
        gradeSeparated([rules.k("grade", "shadowsAt", 0.25), rules.k("grade", "midtonesAt", 0.55), rules.k("grade", "highlightsAt", 0.85)], rules)
    }

    /// Three centres made usable: inside 0.05 … 0.97, in order, at least `minGap` apart, so the
    /// regions and the luminance curve always have three distinct tones to stand on (a flat photo's
    /// percentiles sit on one another).
    static func gradeSeparated(_ c: [Double], _ rules: LookRules) -> [Double] {
        guard c.count == 3, c.allSatisfy(\.isFinite) else { return [0.25, 0.55, 0.85] }
        let gap = min(0.2, max(0.02, rules.k("grade", "minGap", 0.08))), sorted = c.sorted()
        let lo = min(0.95 - 2 * gap, max(0.05, sorted[0])), hi = min(0.97, max(lo + 2 * gap, sorted[2]))
        return [lo, min(hi - gap, max(lo + gap, sorted[1])), hi]
    }

    /// Where the look's regions sit on this photo. Fixed (`grade.rel` off, or a picture with no
    /// tones measured): the rules' centres. Relative: the photo's own dark, middle and bright
    /// tones (`ToneAnchor.tones`, measured once on the developed frame like the rest of the
    /// anchor) as the stages before the grade leave them: each as a grey through `flat` up to this
    /// stage, then its Oklab L. So "shadows" means this photo's shadows after its own exposure,
    /// contrast and curve, the same numbers on the canvas, a tile and the export.
    /// `linearBase` as in `flat`: the tones were measured on the profiled frame at Exposure 0, so
    /// Exposure moves them through the profile, as it moves the anchor.
    static func gradeCentres(look: Look, anchor: ToneAnchor, asShot: Look.WhiteBalance, rules: LookRules, style: String? = nil, linearBase: Bool = false) -> [Double] {
        let fixed = gradeCentres(rules)
        guard look.grade.relative, let tones = anchor.tones, tones.count == 3 else { return fixed }
        var l = look, a = anchor, greys = tones
        if linearBase, look.ev != 0, Profile(rules) != nil {
            greys = greys.map { exposureThroughProfile($0, ev: look.ev, rules) }
            a.mean = exposureThroughProfile(a.mean, ev: look.ev, rules)
            a.high = a.high.map { exposureThroughProfile($0, ev: look.ev, rules) }
            l.ev = 0
        }
        let at = greys.map { toOklab(flat(.gray(max(0, $0)), look: l, asShot: asShot, rules: rules, anchor: a, style: style, upTo: "grade")).L }
        return at.allSatisfy(\.isFinite) ? gradeSeparated(at, rules) : fixed
    }

    /// A raised-cosine step: 0 at x = −½, ½ at 0, 1 at ½.
    static func gradeStep(_ x: Double) -> Double { 0.5 - 0.5 * cos(.pi * min(1, max(0, x + 0.5))) }

    /// The three regions' weights at a pixel of Oklab lightness `L`: never negative, summing to 1.
    static func gradeWeights(L: Double, form f: GradeForm) -> (shadows: Double, midtones: Double, highlights: Double) {
        let t = pow(min(1, max(0, L)), f.balanceGamma)
        let s1 = gradeStep((t - f.edge1) * f.invWidth1), s2 = gradeStep((t - f.edge2) * f.invWidth2)
        return (1 - s1, s1 * (1 - s2), s1 * s2)
    }

    /// The luminance curve at `L`: the Hermite piece of `CurveSpline` it falls in. Outside 0 … 1
    /// (and with no lightness set) L itself.
    static func gradeLuminance(_ L: Double, form f: GradeForm) -> Double {
        guard f.lumOn, L > 0, L < 1 else { return L }
        var i = 0
        if L > f.xs[1] { i = 1 }
        if L > f.xs[2] { i = 2 }
        if L > f.xs[3] { i = 3 }
        let h = f.xs[i + 1] - f.xs[i], t = (L - f.xs[i]) / h, t2 = t * t, t3 = t2 * t
        return min(1, max(0, (2 * t3 - 3 * t2 + 1) * f.ys[i] + (t3 - 2 * t2 + t) * h * f.ms[i] + (-2 * t3 + 3 * t2) * f.ys[i + 1] + (t3 - t2) * h * f.ms[i + 1]))
    }

    /// No channel below 0: inside sRGB's lower boundary (past white is the output transform's).
    static func gradeInGamut(_ L: Double, _ a: Double, _ b: Double) -> Bool {
        let o = fromOklab(L, a, b)
        return min(o.r, o.g, o.b) >= 0
    }
    /// The bisection's steps: the boundary to 1 part in 3 000 of the chroma.
    static let gradeGamutSteps = 12

    /// The stage on one colour (linear working space).
    static func grade(_ c: RGB, form f: GradeForm) -> RGB {
        let lab = toOklab(c)
        let w = gradeWeights(L: lab.L, form: f)
        // lightness: the luminance curve, a and b following it, then the lift
        let L1 = gradeLuminance(lab.L, form: f)
        let ratio = lab.L > 1e-6 ? L1 / lab.L : 1
        let a = lab.a * ratio, b = lab.b * ratio
        let L2 = f.lift > 0 ? L1 + f.lift * pow(1 - min(1, max(0, L1)), f.liftPower) : L1
        // colour: the wheels' offsets by their regions' weights
        var dx = f.global[0] + w.shadows * f.shadows[0] + w.midtones * f.midtones[0] + w.highlights * f.highlights[0]
        var dy = f.global[1] + w.shadows * f.shadows[1] + w.midtones * f.midtones[1] + w.highlights * f.highlights[1]
        let C0 = hypot(a, b)
        if f.skinProtect > 0, C0 > 1e-9 {
            var dh = abs(atan2(b, a) * 180 / .pi - f.skinHue).truncatingRemainder(dividingBy: 360)
            if dh > 180 { dh = 360 - dh }
            let m = f.skinProtect * exp(-pow(dh / f.skinWidth, 2)) * smoothstep(f.skinLo, f.skinHi, C0)
            let ux = cos(f.skinHue * .pi / 180), uy = sin(f.skinHue * .pi / 180)
            let along = max(0, dx * ux + dy * uy)
            dx = (1 - m) * dx + m * along * ux; dy = (1 - m) * dy + m * along * uy
        }
        let Lc = min(1, max(0, L2))
        let envelope = pow(max(0, 4 * Lc * (1 - Lc)), f.envelopeGamma)
        dx *= envelope; dy *= envelope
        if dx == 0, dy == 0, L2 == lab.L { return c }
        var a1 = a + dx, b1 = b + dy
        // gamut: a colour the shift carries toward the boundary rolls off before it, hue and L kept.
        // It is never left past the boundary (no channel is clamped, so nothing turns), and the
        // roll-off never takes away colour the pixel came with.
        let C1 = hypot(a1, b1)
        if C1 > 1e-9, !gradeInGamut(L2, a1 / f.knee, b1 / f.knee) {
            var lo = 0.0, hi = 1 / f.knee
            for _ in 0..<gradeGamutSteps {
                let mid = (lo + hi) / 2
                if gradeInGamut(L2, a1 * mid, b1 * mid) { lo = mid } else { hi = mid }
            }
            let u = 1 / max(1e-6, lo)                                         // the chroma over the boundary's
            let soft = f.knee + (1 - f.knee) * (1 - exp(-(u - f.knee) / (1 - f.knee)))
            let s = min(lo, max(lo * soft, min(1, C0 / C1)))
            a1 *= s; b1 *= s
        }
        let out = fromOklab(L2, a1, b1)
        return RGB(r: max(0, out.r), g: max(0, out.g), b: max(0, out.b))
    }

    // MARK: clarity (perceptual luma on a base)

    static func clarity(_ q: Double, base: Double, clarity amount: Double, _ rules: LookRules) -> Double {
        let mid = 1 - pow(abs(2 * min(1, max(0, q)) - 1), rules.k("clarity", "midtonePower", 2))
        return max(0, q + amount * rules.k("clarity", "amountPerUnit", 0.01) * (q - base) * mid)
    }

    // MARK: sharpen (perceptual luma on a blur)

    static func sharpen(_ q: Double, blur: Double, amount: Double, _ rules: LookRules) -> Double {
        let hp = q - blur
        let t = max(1e-6, rules.k("sharpen", "threshold", 0.01))
        let mask = smoothstep(t, 2 * t, abs(hp))
        return max(0, q + amount * rules.k("sharpen", "amountPerUnit", 0.01) * hp * mask)
    }

    /// The blur radius in pixels at `longEdge`: `radiusPx` is stated at `refPx` (the parity size).
    static func sharpenRadius(longEdge: Double, _ rules: LookRules) -> Double {
        rules.k("sharpen", "radiusPx", 1) * longEdge / max(1, rules.k("sharpen", "refPx", 2048))
    }

    // MARK: vignette

    /// The post-crop vignette: an amount (`vig`) and Lightroom's four shape sliders
    /// (`Look.VignetteShape`), on the page's own scale (its `vigMask`), so the page's numbers go
    /// through as they are (ruled 2026-10-05; before it the stage drew a circle in pixels with a
    /// fixed falloff, and a plain `vig` looked different).
    ///
    /// Distance: u, v in −1 … 1 across the (cropped, turned) frame, d = (|u·sx|^p + |v·sy|^p)^(1/p),
    /// scaled so the corners sit at 1.
    /// - Roundness 0: the frame's own ellipse (sx = sy = 1, p = 2). It follows the frame's
    ///   aspect: the four edge midpoints sit at 0.71, whatever the frame.
    /// - Roundness +100: a circle in pixels (sx : sy = aspect : 1); between, sx and sy blend.
    /// - Roundness −100: the frame's rectangle with round corners (p = `rectPower`, 8); between,
    ///   p grows from 2.
    /// Those ends are the page's, and Lightroom's as its panel describes them (0 an oval that
    /// follows the frame, + rounder, − squarer); Lightroom's exact shapes at ±100 are not measured.
    ///
    /// Falloff: smoothstep from e0 to e1 on d, with d0 = `midpointAt0` + Midpoint/100 ·
    /// `midpointPer100` and width w = `featherAt0` + Feather/100 · `featherPer100`: e0 = d0 −
    /// `featherInside`·w, e1 = e0 + w. At 50 / 50: 0.636 … 1.016, the corners darkened and the
    /// edges almost untouched. Feather 0 is a narrow edge, not a step (`featherAt0`).
    ///
    /// Amount: the gain is 2^(vig · `stopsPerUnit` · falloff), one gain for the three channels.
    ///
    /// Highlights (a darkening vignette only, as in Lightroom): the stops are scaled by
    /// 1 − h·p^`highlightsPower`, p the pixel's perceptual luma in 0 … 1, so white is spared in
    /// full at 100 and the shadows not at all. A grey stays grey (one gain), and since a
    /// brighter pixel is never darkened more, luma stays monotonic at any place in the frame.
    /// (The page's preview blends toward src^(1 + A·t·h), which also holds white; same intent.)
    ///
    /// The shape is the page's; the amount's strength and Highlights are first numbers,
    /// unfitted: Lightroom has no vignette in the sweep yet.
    struct VignetteForm: Equatable, Sendable {
        /// The smoothstep's edges on the distance.
        var edge0 = 0.636, edge1 = 1.016
        /// Scales on |u| and |v|, the superellipse power, and 1 / (the distance at a corner).
        var sx = 1.0, sy = 1.0, power = 2.0, norm = 0.5.squareRoot()
        /// The share of the darkening a white pixel is spared (0 when the vignette lightens).
        var keep = 0.0, keepPower = 2.0
        var stopsPerUnit = 0.02

        init(shape: Look.VignetteShape, vignette: Double, aspect: Double, _ rules: LookRules) {
            let k = { (n: String, d: Double) in rules.k("vignette", n, d) }
            let d0 = k("midpointAt0", 0.5) + shape.midpoint / 100 * k("midpointPer100", 0.5)
            let w = max(1e-3, k("featherAt0", 0.08) + shape.feather / 100 * k("featherPer100", 0.6))
            edge0 = d0 - k("featherInside", 0.3) * w; edge1 = edge0 + w
            let q = min(100, max(-100, shape.roundness))
            let a = min(100, max(0.01, aspect)), t = max(0, q) / 100, n = ((a * a + 1) / 2).squareRoot()
            power = q < 0 ? 2 + (-q / 100) * (max(2, k("rectPower", 8)) - 2) : 2
            sx = 1 + t * (a / n - 1); sy = 1 + t * (1 / n - 1)
            norm = 1 / pow(pow(sx, power) + pow(sy, power), 1 / power)
            keep = vignette < 0 ? min(1, max(0, shape.highlights / 100)) : 0
            keepPower = max(0.1, k("highlightsPower", 2))
            stopsPerUnit = k("stopsPerUnit", 0.02)
        }

        /// The distance of (u, v) from the centre: 0 there, 1 at the corners.
        func distance(u: Double, v: Double) -> Double {
            pow(pow(abs(u) * sx, power) + pow(abs(v) * sy, power), 1 / power) * norm
        }
    }

    /// The stage on one pixel at distance `d` (`VignetteForm.distance`).
    static func vignette(_ c: RGB, d: Double, vignette: Double, form: VignetteForm, _ rules: LookRules) -> RGB {
        var stops = vignette * form.stopsPerUnit * smoothstep(form.edge0, form.edge1, d)
        if form.keep > 0 {
            let p = min(1, max(0, perceptual(luma(c, rules), rules)))
            stops *= 1 - form.keep * pow(p, form.keepPower)
        }
        let g = exp2(stops)
        return RGB(r: c.r * g, g: c.g * g, b: c.b * g)
    }

    // MARK: outputTransform (the display mapper)

    /// The `sigmoid` mapper (`rules.mapper`; the default is the clamp). The working space holds
    /// values above 1 (the decoder's headroom, whatever a slider pushed there) that the clamp cuts
    /// one channel at a time: a bright orange turns yellow, a blown sky cyan. This rolls them off:
    ///
    ///  1. the inset: every primary moved `inset` of the way to white and turned `rotate` degrees
    ///     about the grey axis (rows sum to 1, a grey stays the same grey), so a pure primary has
    ///     something in its other channels and can reach white;
    ///  2. each channel through the shoulder, in log2 around mid grey (0.18): the identity up to
    ///     `kneeEV` stops above grey, then L′ = knee + H·(1 − (1 − u)^q) with u the way from the knee to
    ///     `maxEV`, H the stops from the knee to display white and q = (maxEV − kneeEV) / H, which
    ///     makes the slope 1 at the knee and 0 at `maxEV`, where the output is exactly 1;
    ///  3. the hue put back: the largest and smallest channel keep the shoulder's values, the middle
    ///     one keeps its place between them (`hueKeep` of the way; 0 is the plain per-channel curve,
    ///     which shifts a bright orange or a skin tone by about 10 degrees before it reaches white);
    ///  4. the outset, the inverse of the inset, so a colour below the knee comes out as it went in.
    ///
    /// Only the upper half of a sigmoid: below the knee the input is already display-referred
    /// (the decoder's tone curve and the base match), so there is no toe to add.
    ///
    /// Structure ideas only (no code) from the published AgX write-ups (Troy Sobotka's AgX: a log2
    /// encoding around mid grey, one sigmoid, inset and outset matrices for the path to white) and
    /// from the hue-preserving option of darktable's sigmoid module.
    struct DisplayMapper: Equatable, Sendable {
        var kneeEV = 2.0, maxEV = 6.5, inset = 0.2, rotate = 0.0, hueKeep = 1.0

        static let grey = toneReference
        /// Display white, in stops above mid grey.
        static let whiteEV = log2(1 / grey)

        init() {}
        init(_ rules: LookRules) {
            let k = { (n: String, d: Double) in rules.k("outputTransform", n, d) }
            kneeEV = min(Self.whiteEV - 0.05, k("kneeEV", 2))
            maxEV = max(Self.whiteEV + 0.05, k("maxEV", 6.5))
            inset = min(0.9, max(0, k("inset", 0.2)))
            rotate = k("rotate", 0)
            hueKeep = min(1, max(0, k("hueKeep", 1)))
        }

        /// The input above which everything is white.
        var top: Double { Self.grey * exp2(maxEV) }
        /// The stops from the knee to display white.
        var headroom: Double { Self.whiteEV - kneeEV }

        /// A turn of `rotate` degrees about the grey axis: rows and columns sum to 1.
        private var turn: [[Double]] {
            let t = rotate * .pi / 180, c = cos(t), d = (1 - c) / 3, s = sin(t) / 3.0.squareRoot()
            return [[c + d, d - s, d + s], [d + s, c + d, d - s], [d - s, d + s, c + d]]
        }
        /// (1 − inset) · turn + inset / 3: out.r = insetRows[0] · (r, g, b), …
        var insetRows: [[Double]] { turn.map { row in row.map { (1 - inset) * $0 + inset / 3 } } }
        /// Its inverse: turnᵀ / (1 − inset) − inset / (3 · (1 − inset)).
        var outsetRows: [[Double]] {
            let r = turn
            return (0..<3).map { i in (0..<3).map { j in r[j][i] / (1 - inset) - inset / (3 * (1 - inset)) } }
        }

        /// One channel through the shoulder (linear in, linear out).
        func shoulder(_ x: Double) -> Double {
            let knee = Self.grey * exp2(kneeEV)
            guard x > knee else { return x }
            let u = (log2(min(x, top) / Self.grey) - kneeEV) / (maxEV - kneeEV)
            return Self.grey * exp2(kneeEV + headroom * (1 - pow(max(0, 1 - u), (maxEV - kneeEV) / headroom)))
        }

        func apply(_ c: RGB) -> RGB {
            let m = insetRows, o = outsetRows
            let x = m.map { min(top, $0[0] * c.r + $0[1] * c.g + $0[2] * c.b) }
            var p = x.map(shoulder)
            let xmax = x.max()!, xmin = x.min()!, pmax = p.max()!, pmin = p.min()!, span = xmax - xmin
            if span > 1e-6 {
                for i in 0..<3 { p[i] += (pmin + (x[i] - xmin) * ((pmax - pmin) / span) - p[i]) * hueKeep }
            }
            let out = o.map { min(1, max(0, $0[0] * p[0] + $0[1] * p[1] + $0[2] * p[2])) }
            return RGB(r: out[0], g: out[1], b: out[2])
        }
    }

    /// outputTransform on one colour: the rules' mapper, inside 0…1 (linear, working space).
    static func output(_ c: RGB, _ rules: LookRules) -> RGB {
        switch rules.mapper {
        case .clamp: return RGB(r: min(1, max(0, c.r)), g: min(1, max(0, c.g)), b: min(1, max(0, c.b)))
        case .hueClamp: return hueClamp(c, rules)
        case .sigmoid: return DisplayMapper(rules).apply(c)
        }
    }

    /// The `hueClamp` mapper: inside white, the clamp. Past white (a channel above 1, as Exposure on
    /// the sensor data makes it), the profile's own RGBTone rule: in perceptual space the largest
    /// channel goes to 1, the smallest to min(itself, 1), the middle keeps its place between them.
    /// So a colour pushed past white keeps its hue and fades to white only as its smallest channel
    /// gets there, where the clamp turned it toward the nearest secondary (red to orange to yellow)
    /// in hard bands. Measured on Lightroom's Exposure sweep, on the pixels past white: +1 1.33 / 4.11
    /// → 0.46 / 2.04, +2 1.09 / 3.97 → 0.93 / 2.10 (2026-11-13).
    static func hueClamp(_ c: RGB, _ rules: LookRules) -> RGB {
        let x = [max(0, c.r), max(0, c.g), max(0, c.b)]
        guard let mx = x.max(), mx > 1 else { return RGB(r: x[0], g: x[1], b: x[2]) }
        let gamma = rules.perceptualGamma
        let p = x.map { pow($0, 1 / gamma) }
        let pmx = p.max()!, pmn = p.min()!, lo = min(pmn, 1), span = pmx - pmn
        let out = p.map { span > 1e-9 ? pow(lo + (1 - lo) * (($0 - pmn) / span), gamma) : 1 }
        return RGB(r: out[0], g: out[1], b: out[2])
    }

    // MARK: video bases (a camera's code values → the working space)

    /// What a video clip goes through before the look's stages, so the look's sliders mean the same on
    /// a clip as on a photo: the camera's code values into the working space (linear, sRGB / Rec.709
    /// primaries, white 1). Published formulas, nothing fitted, except `tone`:
    /// - `slog3`: Sony S-Log3 (Technical Summary, code/1023 → reflectance, 18 % grey at code 420) and
    ///   S-Gamut3.Cine → Rec.709 (3×3, linear, from the primaries, D65).
    /// - `hlg`: ARIB STD-B67 / BT.2100 HLG inverse OETF (scene light 0…1), scaled so BT.2408's 18 % grey
    ///   (signal 0.38) is 0.18, and BT.2020 → Rec.709.
    /// - `rec709`: already a display picture. The BT.709 OETF is undone (scene light, grey 0.18) and done
    ///   again after the gain, then the sRGB decode: at Exposure 0 the clip is as shot.
    /// - `appleLog`: Apple Log (iPhone 15 Pro and later; Apple Log Profile white paper), BT.2020 primaries,
    ///   narrow range. Checked against Apple's AppleLogToLin LUT: max |d| 3e-5.
    /// - `fLog`, `fLog2`: Fujifilm F-Log / F-Log2 (Data Sheets), F-Gamut (BT.2020 primaries), code/1023.
    /// - `vLog`: Panasonic V-Log / V-Gamut (Reference manual), code/1023.
    /// DJI D-Log M has no published formula (DJI ships LUTs only) and Canon C-Log2/3 are not here yet.
    /// The scene-referred bases (all but Rec.709) share one tone map, `tone`: Skim's S-Log3 → Rec.709
    /// table (`SL3T` in the Skim page, fitted to Final Cut's Sony conversion, ΔE 1.3–1.7 to its stills),
    /// indexed by the S-Log3 code of scene light and read through the sRGB decode, per channel after the
    /// gamut matrix (median ΔE 0.65 / p95 2.6 to the page's own SL3T·SL3M on Uday's clips). Exposure is
    /// a gain on scene light before the tone map: one stop is ×2 on every base, as on the RAW.
    /// `LookKernels.lookVideoBase` and `Tools/parity/lookmath.py` (`video_base`) repeat it; `lumina-render
    /// ramp` + `lookmath.py --check` and `VideoBaseTests` hold the three equal.
    enum VideoBase: String, Sendable, CaseIterable {
        case slog3, hlg, rec709, appleLog, fLog, fLog2, vLog

        /// The kernel's mode number.
        var mode: Int {
            switch self {
            case .slog3: return 0
            case .hlg: return 1
            case .rec709: return 2
            case .appleLog: return 3
            case .fLog: return 4
            case .fLog2: return 5
            case .vLog: return 6
            }
        }
        /// The signal is narrow range (code 64 = 0, 940 = 1) before its curve. The camera log curves
        /// (S-Log3, F-Log, F-Log2, V-Log) are defined on the full 10-bit code (code/1023), as recorded.
        var narrowSignal: Bool { self == .hlg || self == .rec709 || self == .appleLog }
        /// The base's primaries → Rec.709 (F-Gamut and Apple Log's gamut are BT.2020's primaries).
        var gamutTo709: [[Double]] {
            switch self {
            case .slog3: return LookMath.sGamut3CineTo709
            case .vLog: return LookMath.vGamutTo709
            default: return LookMath.bt2020To709
            }
        }
    }

    static let sGamut3CineTo709: [[Double]] = [[1.626947409729, -0.54013853887, -0.086808870859],
                                               [-0.178515527115, 1.417940927464, -0.239425400349],
                                               [-0.044436115009, -0.195919966172, 1.240356081181]]
    static let bt2020To709: [[Double]] = [[1.660491002108, -0.587641138789, -0.07284986332],
                                          [-0.124550474522, 1.132899897126, -0.008349422604],
                                          [-0.018150763355, -0.100578898008, 1.118729661363]]
    /// Panasonic V-Gamut (R 0.730/0.280, G 0.165/0.840, B 0.100/−0.030, D65) → Rec.709.
    static let vGamutTo709: [[Double]] = [[1.806575883725, -0.695697274084, -0.110878609641],
                                          [-0.170090343102, 1.305955216095, -0.135864872993],
                                          [-0.025205784017, -0.154468329361, 1.179674113377]]
    /// The shared tone map: display value (sRGB-encoded) at S-Log3 code i/32. Skim's SL3T.
    static let videoTone: [Double] = [0.0000, 0.0225, 0.0459, 0.0709, 0.0984, 0.1292, 0.1631, 0.1996, 0.2387, 0.2810, 0.3268,
                                      0.3766, 0.4301, 0.4876, 0.5500, 0.6167, 0.6851, 0.7530, 0.8170, 0.8740, 0.9223, 0.9604,
                                      0.9866, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000, 1.0000]
    static let slog3Cut = 171.2102946929
    /// BT.2408: an 18 % grey card at HLG signal 0.38 → scene light 0.38² / 3; scaled to 0.18.
    static let hlgGreyScale = 0.18 / (0.38 * 0.38 / 3)
    static let hlgA = 0.17883277, hlgB = 0.28466892, hlgC = 0.55991073

    /// S-Log3 code (0…1 of the 10-bit code value, full scale) → scene light, 18 % grey = 0.18.
    static func slog3ToLinear(_ v: Double) -> Double {
        let c = v * 1023
        return c >= slog3Cut ? pow(10, (c - 420) / 261.5) * 0.19 - 0.01 : (c - 95) * 0.01125 / (slog3Cut - 95)
    }
    /// Scene light → S-Log3 code (0…1).
    static func linearToSlog3(_ x: Double) -> Double {
        x >= 0.01125 ? (420 + log10((x + 0.01) / 0.19) * 261.5) / 1023 : (x * (slog3Cut - 95) / 0.01125 + 95) / 1023
    }
    /// HLG signal E' → scene light E (0…1), ARIB STD-B67's inverse OETF.
    static func hlgToLinear(_ e: Double) -> Double {
        e <= 0.5 ? max(0, e) * max(0, e) / 3 : (exp((e - hlgC) / hlgA) + hlgB) / 12
    }
    /// BT.709 OETF and its inverse (scene light ↔ signal).
    static func rec709Encode(_ l: Double) -> Double { l < 0.018 ? 4.5 * l : 1.099 * pow(l, 0.45) - 0.099 }
    static func rec709Decode(_ e: Double) -> Double { e < 0.081 ? e / 4.5 : pow((e + 0.099) / 1.099, 1 / 0.45) }
    /// A narrow-range signal (code 64 … 940 of 1023) read as 0 … 1.
    static func narrowRange(_ v: Double) -> Double { (v * 1023 - 64) / 876 }

    /// Apple Log (Apple Log Profile white paper, 2023): signal P (0…1) → scene reflectance R, 18 % grey at P 0.4883.
    static let appleLogR0 = -0.05641088, appleLogRt = 0.01, appleLogC = 47.28711236
    static let appleLogBeta = 0.00964052, appleLogGamma = 0.08550479, appleLogDelta = 0.69336945
    static func appleLogToLinear(_ p: Double) -> Double {
        let pt = appleLogC * (appleLogRt - appleLogR0) * (appleLogRt - appleLogR0)
        return p < pt ? (max(0, p) / appleLogC).squareRoot() + appleLogR0 : pow(2, (p - appleLogDelta) / appleLogGamma) - appleLogBeta
    }
    /// Fujifilm F-Log and F-Log2 (F-Log / F-Log2 Data Sheets): code/1023 → scene reflectance, 18 % grey at
    /// code 470 (F-Log) and 400 (F-Log2). (a, b, c, d, e, f, cut1) as published; cut2 = e·cut1 + f.
    static let fLogK = (a: 0.555556, b: 0.009468, c: 0.344676, d: 0.790453, e: 8.735631, f: 0.092864, cut1: 0.00089)
    static let fLog2K = (a: 5.555556, b: 0.064829, c: 0.245281, d: 0.384316, e: 8.799461, f: 0.092864, cut1: 0.000889)
    static func fLogToLinear(_ v: Double, two: Bool = false) -> Double {
        let k = two ? fLog2K : fLogK
        return v >= k.e * k.cut1 + k.f ? (pow(10, (v - k.d) / k.c) - k.b) / k.a : (v - k.f) / k.e
    }
    /// Panasonic V-Log (V-Log/V-Gamut Reference manual): code/1023 → scene reflectance, 18 % grey at code 433.
    static func vLogToLinear(_ v: Double) -> Double {
        v < 0.181 ? (v - 0.125) / 5.6 : pow(10, (v - 0.598206) / 0.241514) - 0.00873
    }
    /// One channel of a scene-referred base's signal → scene light, 18 % grey = 0.18.
    static func sceneLight(_ v: Double, _ base: VideoBase) -> Double {
        switch base {
        case .slog3: return slog3ToLinear(v)
        case .hlg: return hlgToLinear(v) * hlgGreyScale
        case .appleLog: return appleLogToLinear(v)
        case .fLog: return fLogToLinear(v)
        case .fLog2: return fLogToLinear(v, two: true)
        case .vLog: return vLogToLinear(v)
        case .rec709: return rec709Decode(v)
        }
    }

    /// The shared tone map on one channel of scene light (grey 0.18) → working space.
    static func videoToneMap(_ x: Double) -> Double {
        let n = Double(videoTone.count - 1)
        let p = min(1, max(0, linearToSlog3(x))) * n
        let i = min(videoTone.count - 2, Int(p.rounded(.down))), f = p - Double(i)
        return srgbDecode(videoTone[i] + (videoTone[i + 1] - videoTone[i]) * f)
    }

    private static func mul(_ m: [[Double]], _ c: RGB) -> RGB {
        RGB(r: m[0][0] * c.r + m[0][1] * c.g + m[0][2] * c.b, g: m[1][0] * c.r + m[1][1] * c.g + m[1][2] * c.b, b: m[2][0] * c.r + m[2][1] * c.g + m[2][2] * c.b)
    }

    // MARK: white balance on scene light (video)

    /// Planckian chromaticity (CIE 1931 x, y) of a light at `k` kelvin, 1667 … 25000 K (Kim et al.'s cubic fit).
    static func planckXY(_ k: Double) -> (x: Double, y: Double) {
        let t = min(25000, max(1667, k)), a = 1e3 / t
        let x = t <= 4000 ? -0.2661239 * a * a * a - 0.2343589 * a * a + 0.8776956 * a + 0.179910
                          : -3.0258469 * a * a * a + 2.1070379 * a * a + 0.2226347 * a + 0.240390
        let y = t <= 2222 ? -1.1063814 * x * x * x - 1.34811020 * x * x + 2.18555832 * x - 0.20219683
              : t <= 4000 ? -0.9549476 * x * x * x - 1.37418593 * x * x + 2.09137015 * x - 0.16748867
                          : 3.0817580 * x * x * x - 5.87338670 * x * x + 3.75112997 * x - 0.37001483
        return (x, y)
    }

    /// The white of (kelvin, tint) as linear Rec.709 RGB with green 1: the Planckian point, moved off the
    /// locus along its normal in CIE 1960 uv by tint / 3000 (the DNG SDK's tint scale; + tint = a greener
    /// light, so the picture goes magenta, as in Lightroom).
    static func whiteRGB(kelvin: Double, tint: Double) -> RGB {
        func uv(_ k: Double) -> (Double, Double) {
            let (x, y) = planckXY(k), d = -2 * x + 12 * y + 3
            return (4 * x / d, 6 * y / d)
        }
        let k = min(25000, max(1667, kelvin))
        let (u0, v0) = uv(k), (u1, v1) = uv(k * 1.01), (ua, va) = uv(k / 1.01)
        var nu = -(v1 - va), nv = u1 - ua
        let len = max(1e-12, (nu * nu + nv * nv).squareRoot())
        nu /= len; nv /= len
        if nv < 0 { nu = -nu; nv = -nv }                    // toward green
        let u = u0 + nu * tint / 3000, v = v0 + nv * tint / 3000
        let x = 3 * u / (2 * u - 8 * v + 4), y = 2 * v / (2 * u - 8 * v + 4)
        let X = x / y, Z = (1 - x - y) / y
        let c = RGB(r: 3.2404542 * X - 1.5371385 - 0.4985314 * Z, g: -0.9692660 * X + 1.8760108 + 0.0415560 * Z, b: 0.0556434 * X - 0.2040259 + 1.0572252 * Z)
        return RGB(r: c.r / c.g, g: 1, b: c.b / c.g)
    }

    /// Video's Temperature and Tint: per-channel gains on scene light that take a white lit as `asShot`
    /// to one lit as `target` (von Kries in Rec.709 RGB), green held. Measured: the photo's gains (fitted
    /// to Lightroom after the camera profile) leave a 3000 K light at C* 13.6 when put on video's scene
    /// light; these leave it at 0 by construction (`Tools/videoeval/sliders`, units).
    static func videoWhiteGains(_ target: Look.WhiteBalance?, asShot: Look.WhiteBalance) -> RGB {
        guard let t = target?.resolved(asShot: asShot) else { return .gray(1) }
        let a = whiteRGB(kelvin: asShot.kelvin, tint: asShot.tint), b = whiteRGB(kelvin: t.kelvin, tint: t.tint)
        return RGB(r: a.r / b.r, g: 1, b: a.b / b.b)
    }

    /// A pixel's code values (R'G'B' as code/1023, no range expansion: S-Log3's own scale) through its
    /// camera's base, with the look's Exposure `ev` (stops of scene light) and white balance `gains`
    /// (`videoWhiteGains`), both on scene light. `narrow`: the HLG / Rec.709 signal is narrow range
    /// (code 64 = 0, 940 = 1), as phones and cameras record it.
    static func videoBase(_ code: RGB, _ base: VideoBase, ev: Double = 0, gains wb: RGB = .gray(1), narrow: Bool = true) -> RGB {
        let e2 = pow(2, ev)
        let g = RGB(r: wb.r * e2, g: wb.g * e2, b: wb.b * e2)
        let e = narrow && base.narrowSignal ? RGB(r: narrowRange(code.r), g: narrowRange(code.g), b: narrowRange(code.b)) : code
        if base == .rec709 {
            let f = { (v: Double, k: Double) -> Double in srgbDecode(rec709Encode(rec709Decode(v) * k)) }
            return RGB(r: f(e.r, g.r), g: f(e.g, g.g), b: f(e.b, g.b))
        }
        let x = mul(base.gamutTo709, RGB(r: sceneLight(e.r, base), g: sceneLight(e.g, base), b: sceneLight(e.b, base)))
        return RGB(r: videoToneMap(x.r * g.r), g: videoToneMap(x.g * g.g), b: videoToneMap(x.b * g.b))
    }

    // MARK: the whole chain on a flat patch

    /// Every stage on one colour, where blur(x) == x (a flat patch) and the pixel is at the frame's
    /// centre (no vignette there unless `r` says otherwise: the pixel's distance from the centre, 1 at
    /// the corners, by `VignetteForm.distance`; `aspect` is the frame's, for that form). This is what the pipeline tests and the Python
    /// mirror compare against.
    /// `upTo`: stop before that stage (what the stages before it leave; `gradeCentres`).
    static func flat(_ input: RGB, look: Look, asShot: Look.WhiteBalance, rules: LookRules, vignetteR r: Double = 0, anchor: ToneAnchor = .reference, aspect: Double = 1.5,
                     style: String? = nil, linearBase: Bool = false, upTo: String? = nil) -> RGB {
        let photo = anchor                                    // as measured: the grade's relative regions start from it
        var c = input
        var throughProfile = false
        // `input` is the linear decode (`LookPipeline.Developed.linear`): the profile first, carrying Exposure.
        if linearBase, let p = Profile(rules) {
            c = profile(c, exposed(p, ev: look.ev, rules), rules)
            throughProfile = true
        }
        var anchor = anchor
        for stage in rules.lookStages {
            if stage == upTo { return c }
            switch stage {
            case "camera":
                guard look.camera, style != nil, let m = BaseMatch(camera: style, rules) else { continue }
                c = baseMatch(c, m, rules)
            case "exposure":
                guard look.ev != 0 else { continue }
                if throughProfile {
                    anchor.mean = exposureThroughProfile(anchor.mean, ev: look.ev, rules)
                    anchor.high = anchor.high.map { exposureThroughProfile($0, ev: look.ev, rules) }
                    continue
                }
                let g = exposureGain(look.ev, rules), w = exposureWhite(rules)
                anchor.mean = exposure(anchor.mean, gain: g, white: w)          // the photo is that much brighter for the tone masks
                anchor.high = anchor.high.map { exposure($0, gain: g, white: w) }
                c = RGB(r: exposure(c.r, gain: g, white: w), g: exposure(c.g, gain: g, white: w), b: exposure(c.b, gain: g, white: w))
            case "whiteBalance":
                guard look.wb != nil else { continue }
                // Like exposure, the gains are on the scene: each channel goes through the tone curve,
                // so a cast is full strength in the shadows and fades toward white.
                let g = whiteBalanceGains(look.wb, asShot: asShot, rules), w = whiteBalanceWhite(rules)
                c = RGB(r: exposure(c.r, gain: g.r, white: w), g: exposure(c.g, gain: g.g, white: w), b: exposure(c.b, gain: g.b, white: w))
            case "whitesBlacks":
                guard look.whites != 0 || look.blacks != 0 else { continue }
                if look.whites != 0 {
                    c = RGB(r: linear(whitesBlacks(perceptual(c.r, rules), whites: look.whites, rules), rules),
                            g: linear(whitesBlacks(perceptual(c.g, rules), whites: look.whites, rules), rules),
                            b: linear(whitesBlacks(perceptual(c.b, rules), whites: look.whites, rules), rules))
                }
                if let k = blacksCurve(look.blacks, rules) { c = blacks(c, k) }
            case "tone":
                guard look.highlights != 0 || look.shadows != 0 else { continue }
                let y = luma(c, rules)
                let g = toneGain(base: y, anchor: anchor, highlights: look.highlights, shadows: look.shadows, rules)
                let d = toneDetail(luma: y, base: y, rules), w = toneWhite(rules)
                c = RGB(r: exposure(c.r * d, gain: g, white: w), g: exposure(c.g * d, gain: g, white: w), b: exposure(c.b * d, gain: g, white: w))
                c = toneChroma(c, base: y, highlights: look.highlights, rules)
            case "contrast":
                c = contrast(c, contrast: look.contrast, rules)
            case "dehaze":
                guard look.dehaze != 0 else { continue }
                c = dehaze(c, dark: min(c.r, c.g, c.b), amount: look.dehaze, anchor: anchor, rules)
            case "curve":
                guard !look.curve.isNeutral else { continue }
                c = curve(c, tables: curveTables(look.curve, rules), rules)
            case "colour":
                c = colour(c, vibrance: look.vibrance, saturation: look.saturation, bw: look.bw, rules)
            case "mixer":
                c = mixer(c, mixer: look.mixer, rules)
            case "grade":
                guard !look.grade.isNeutral else { continue }
                let centres = gradeCentres(look: look, anchor: photo, asShot: asShot, rules: rules, style: style, linearBase: linearBase)
                c = grade(c, form: GradeForm(look.grade, centres: centres, rules))
            case "clarity", "sharpen":
                continue                                          // q − base == 0 on a flat patch
            case "vignette":
                guard look.vignette != 0 else { continue }
                c = vignette(c, d: r, vignette: look.vignette, form: VignetteForm(shape: look.vignetteShape, vignette: look.vignette, aspect: aspect, rules), rules)
            default:
                continue
            }
        }
        if look.skyBlue != 0 { c = skyBlue(c, amount: look.skyBlue) }   // LookSky's `blu`, after the rules' stages
        return c
    }
}
