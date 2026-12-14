import Foundation

/// The look string: the only state of the Edit step (roadmap "Rendering contract"). Every preview
/// is `lumina://render/<rel>?look=<string>&px=<n>`; every export carries the same string; the
/// session keeps it per photo (`look`) and per row (`rowLook`). It is never written to XMP.
///
///     ev:+0.70 wb:5200/+3 con:+12 hl:-40 sh:+25 wh:0 bl:-8 vib:+10 sat:0 clr:+15 shp:30 vig:0 crop:x,y,w,h/r rot:90
///
/// Keys may come in any order; a missing key means its reset value (`wb` missing = as shot,
/// `crop` missing = whole frame, `rot` missing = no turn). Unknown keys are an error, so a typo can't silently render a
/// different look. `format` writes the canonical form (fixed key order, fixed precision, zeros
/// unsigned), so two equal looks are equal strings and cache keys.
///
/// Adjustments inside a mask follow the global keys, one `mask:` token per mask, any number of
/// them, in order (`Look.Local`), then the layer's own `inv=1`, `amt=<0 … 100>`, `off=1`:
///
///     … rot:90 mask:subject/ev=+0.30,sh=+15 mask:background/ev=-0.50,sat=-20,inv=1,amt=60
///
/// The page (Edit v22, design v0.05) sends the core's `lookString`, which names some of the same
/// state its own way (`cDark`, `vMid`, `hue_red`, `curve:~[[x,y],…]`, `wb:/+5`); `parse` reads
/// that form too, and `format` always writes this one.
nonisolated struct Look: Equatable, Sendable {
    /// Exposure in stops, −5 … +5, step 0.05.
    var ev: Double = 0
    /// White balance: Kelvin 2000 … 50000 (log scale in the UI) and tint −150 … +150. Nil = as shot.
    var wb: WhiteBalance?
    var contrast: Double = 0
    var highlights: Double = 0
    var shadows: Double = 0
    var whites: Double = 0
    var blacks: Double = 0
    var vibrance: Double = 0
    var saturation: Double = 0
    var clarity: Double = 0
    /// Dehaze −100 … +100 (`dhz`, the `dehaze` stage): haze taken out toward the photo's airlight,
    /// or put back below 0. Written only when off its reset, so older looks read as they did.
    var dehaze: Double = 0
    /// Sharpening amount 0 … 150.
    var sharpen: Double = 0
    /// Post-crop vignette −100 … +100 (negative darkens the corners, as in Lightroom).
    var vignette: Double = 0
    /// The vignette's shape, `vigs:midpoint,roundness,feather,highlights` (Lightroom's four
    /// sliders and its ranges). Written only when one of them is off its reset; it draws nothing
    /// while `vig` is 0.
    var vignetteShape = VignetteShape()
    /// The tone curve: `tc:dark,mid,light` (the three region sliders) and the point curves
    /// `crv:` (all channels), `crvr:`, `crvg:`, `crvb:` as `x,y/x,y/…`. Each written only when set.
    var curve = ToneCurve()
    /// The colour mixer: hue, saturation and luminance per colour, `mixh:`, `mixs:`, `mixl:`,
    /// each eight values in `Mixer.colours`' order. Each written only when one of its eight is set.
    var mixer = Mixer()
    /// Colour grading: a colour and a lightness per tone region (`Grade`, the `grade` stage). Keys
    /// `grade.<sh|mid|hi|all>.<h|s|l>`, `grade.blend`, `grade.bal`, `grade.rel`, `grade.lift`,
    /// `grade.skin`, each written only when off its reset.
    var grade = Grade()
    /// Black and white: chroma to zero in the colour stage. Optional key `bw:1`.
    var bw: Bool = false
    /// The profile: Adobe Color (Lumina's base, the default) or the camera's own look for the
    /// Creative Style the photo was shot with (`prof:camera`, the `camera` stage). Optional key.
    var camera: Bool = false
    var crop: Crop?
    /// A quarter turn of the picture, clockwise: 0, 90, 180 or 270 (`rot:90`). Geometry like the
    /// crop, and applied after it: the crop box and its straighten angle stay in the frame as
    /// shot (the page's crop tool works there), then the cropped picture is turned.
    var rot: Int = 0
    /// Detail ▸ noise reduction, −100 … 100 around the amount the RAW decoder itself chose for the file (it follows
    /// the ISO): above 0 the share of the remaining noise taken away, below 0 noise given back, −100 none
    /// (`LookMath.denoiseAmount`, RAW 9 §6). Nil or 0 = the decoder's own. A develop
    /// parameter, not a look stage: it changes the `base`, not the graph on top of it.
    var nr: Double?
    /// Adjustments that apply only inside one of the photo's automatic masks (Edit's Masks,
    /// DESIGN-ASKS Prompts 28 and 29), in the order they were added: one token per mask,
    /// `mask:<id>/ev=+0.30,con=+10,hl=-20,sh=+15,wh=0,bl=0,vib=0,sat=0,clr=0`. The id is a mask's
    /// `LookMasks.Found.id` ("subject", "person-1", "object-2", "background"); the stages run on the
    /// picture the global look made and are blended into it through the mask (`LookPipeline.apply`).
    /// A mask the photo does not have (yet) renders as if its token were not there.
    var locals: [Local] = []
    /// Sky blue, 0 … 100 (`LookMath.skyBlue`): only ever set inside a mask (`mask:sky/blu=40`), and
    /// only read while `Look.skyFeatures` is on. Never written globally.
    var skyBlue: Double = 0

    /// The blue-skies prototype (LookSky: `blu` inside a mask). Off: `blu` is an unknown key, as it
    /// was before the prototype, so every look renders and parses exactly as before. On in Debug
    /// builds and the tools with `LUMINA_SKY=1`, and in tests that set it; never in Release.
    #if DEBUG || LUMINA_TOOLS
    nonisolated(unsafe) static var skyFeatures = ProcessInfo.processInfo.environment["LUMINA_SKY"] == "1"
    #else
    static let skyFeatures = false
    #endif

    /// One mask's sliders: the nine of Light and Colour that make sense in a region. White balance
    /// is left out for now (its stage reads the photo's as-shot pair, and the page has no local
    /// temperature yet); sharpening, vignette, the curve and the mixer stay global.
    struct Local: Equatable, Sendable {
        var mask: String
        var ev = 0.0, contrast = 0.0, highlights = 0.0, shadows = 0.0, whites = 0.0, blacks = 0.0
        var vibrance = 0.0, saturation = 0.0, clarity = 0.0, dehaze = 0.0
        /// Sky blue (`blu`, LookSky), behind `Look.skyFeatures`.
        var skyBlue = 0.0
        /// The layer's own settings (Edit's Masks rail, prompt 14), not sliders: `inv=1` adjusts
        /// outside the mask instead of inside, `amt=0 … 100` is the layer's opacity (100 = as the
        /// sliders say), `off=1` is a layer clicked out: kept, with its sliders, and not rendered.
        var invert = false
        var amount = 100.0
        var off = false

        init(mask: String) { self.mask = mask }

        /// Every slider at reset: the token is written as nothing at all (whatever its layer settings).
        var isNeutral: Bool { Self.keys.allSatisfy { self[keyPath: $0.field] == 0 } }

        /// What the render does with it: nothing when it is neutral, clicked out or at 0 %.
        var renders: Bool { !isNeutral && !off && amount > 0 }

        /// The look whose stages a mask's sliders are: the same stages as the global ones, on the
        /// picture inside the mask.
        var look: Look {
            var l = Look()
            l.ev = ev; l.contrast = contrast; l.highlights = highlights; l.shadows = shadows
            l.whites = whites; l.blacks = blacks; l.vibrance = vibrance; l.saturation = saturation; l.clarity = clarity
            l.dehaze = dehaze
            l.skyBlue = skyBlue
            return l
        }

        /// The keys inside a `mask:` token, in the order `format` writes them (the global order).
        /// Ranges and precision are the global sliders' (`Look.ranges`).
        static let keys: [(key: String, field: WritableKeyPath<Local, Double>)] = [
            ("ev", \.ev), ("con", \.contrast), ("hl", \.highlights), ("sh", \.shadows), ("wh", \.whites),
            ("bl", \.blacks), ("vib", \.vibrance), ("sat", \.saturation), ("clr", \.clarity), ("dhz", \.dehaze), ("blu", \.skyBlue),
        ]

        /// A mask id as `LookMasks` names them: lower-case letters, digits and hyphens, 1 … 64.
        static func isID(_ s: Substring) -> Bool {
            !s.isEmpty && s.utf8.count <= 64 && s.utf8.allSatisfy { ($0 >= 97 && $0 <= 122) || ($0 >= 48 && $0 <= 57) || $0 == 45 }
        }
    }

    /// Sensor dust lifted out (`dust:1`): the spots `LookDust.Registry` holds for the photo, divided
    /// out in the RAW stage's linear light. A develop parameter like `nr`. Optional key.
    var dust: Bool = false
    /// Objects removed from the photo (`fix:<id>[,<id>…]`), in order: each a patch this Mac keeps (`LookPatch`), laid into
    /// the develop before any slider.
    var fixes: [String] = []
    static let maxFixes = 64
    /// A removal's id: 8 to 32 of 0-9 and a-f, also its file's name.
    static func isFix(_ s: String) -> Bool { (8...32).contains(s.utf8.count) && s.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) } }

    struct WhiteBalance: Equatable, Sendable {
        var kelvin: Double
        var tint: Double
        /// The page may set one side only (`wb:5200/`, `wb:/+5`): the other stays as shot. The
        /// stage reads the photo's as-shot value for a side marked here; `kelvin` / `tint` are then
        /// placeholders.
        var kelvinAsShot = false
        var tintAsShot = false
        /// `wbref:K/T`: the as-shot pair the page's numbers rest on (the page reads its own from the
        /// file, which need not be the decoder's). With it, `kelvin` / `tint` are a move from that
        /// pair, applied to the photo's own: Kelvin as a ratio (the page's temperature slider is a
        /// ratio scale), tint as a difference. Nil: absolute, as Lightroom's numbers are.
        var refKelvin: Double?
        var refTint: Double?

        /// The balance the stage renders: a side left as shot takes the photo's own value, a side
        /// with a reference is moved from the photo's own by as much as the page moved it.
        func resolved(asShot: WhiteBalance) -> WhiteBalance {
            let k = kelvinAsShot ? asShot.kelvin : refKelvin.map { asShot.kelvin * kelvin / $0 } ?? kelvin
            let t = tintAsShot ? asShot.tint : refTint.map { asShot.tint + tint - $0 } ?? tint
            return WhiteBalance(kelvin: Look.clamp(k, Look.kelvinRange), tint: Look.clamp(t, Look.tintRange))
        }
    }

    /// Fractions of the developed frame (0 … 1) plus a straighten angle in degrees.
    struct Crop: Equatable, Sendable {
        var x: Double, y: Double, w: Double, h: Double
        var rotate: Double = 0
    }

    /// Midpoint 0 … 100 (50): how far from the centre the vignette starts. Roundness −100 … +100
    /// (0): 0 is the frame's own ellipse, above it a circle, below it the frame's rectangle.
    /// Feather 0 … 100 (50): the width of the falloff. Highlights 0 … 100 (0): how much of a
    /// darkening vignette bright pixels are spared. The page's and Lightroom's scales, 1:1
    /// (`LookMath.VignetteForm`).
    struct VignetteShape: Equatable, Sendable {
        var midpoint: Double = 50, roundness: Double = 0, feather: Double = 50, highlights: Double = 0
        var isDefault: Bool { self == VignetteShape() }
    }
    static let vignetteShapeRanges = [Range(min: 0, max: 100, step: 1), Range(min: -100, max: 100, step: 1), Range(min: 0, max: 100, step: 1), Range(min: 0, max: 100, step: 1)]

    /// The tone curve as the page keeps it. `dark`, `mid`, `light` (−50 … +50) are the region
    /// sliders: each moves the curve at a quarter, a half and three quarters of the way from
    /// black to white. `rgb`, `red`, `green`, `blue` are point curves: 2 to `maxPoints` points,
    /// x and y in 0 … 1 (0 black, 1 white, display-referred), x strictly increasing, four
    /// decimals. A curve that is the straight line from 0,0 to 1,1 is no curve (nil).
    ///
    /// As on the page, the all-channels curve is `rgb` when it is set and the three region
    /// sliders otherwise: once the user has edited points, the page keeps the sliders only as a
    /// read-out of the same curve (its value at 0.25 / 0.5 / 0.75), so with `rgb` set the stage
    /// does not read them. The string carries both; neither is derived here.
    ///
    /// y is not required to rise: the string is the page's state, points and all. The stage
    /// repairs a falling curve when it renders (`LookMath.curveSpline`), so the transfer never falls.
    struct ToneCurve: Equatable, Sendable {
        struct Point: Equatable, Sendable {
            var x: Double, y: Double
            init(_ x: Double, _ y: Double) { self.x = x; self.y = y }
        }
        var dark = 0.0, mid = 0.0, light = 0.0
        var rgb: [Point]?, red: [Point]?, green: [Point]?, blue: [Point]?

        /// Whether the stage has anything to do. (Points that happen to lie on the diagonal still
        /// count: `parse` never produces them.)
        var isNeutral: Bool { rgb == nil && red == nil && green == nil && blue == nil && dark == 0 && mid == 0 && light == 0 }

        /// The page keeps points at least 0.02 apart in x: at most 51. Room to spare.
        static let maxPoints = 64
        static let regionRange = Range(min: -50, max: 50, step: 1)
        /// The point-curve keys, in the order `format` writes them.
        static let pointKeys: [(key: String, field: WritableKeyPath<ToneCurve, [Point]?>)] = [("crv", \.rgb), ("crvr", \.red), ("crvg", \.green), ("crvb", \.blue)]

        static func isIdentity(_ p: [Point]) -> Bool {
            p.count >= 2 && p.first!.x == 0 && p.last!.x == 1 && p.allSatisfy { $0.x == $0.y }
        }
    }

    /// The colour mixer's 24 values, −100 … +100: per colour a hue shift, a saturation change and
    /// a luminance change. The colours and their order are the page's (`hue_red` … `lum_magenta`)
    /// and Lightroom's.
    struct Mixer: Equatable, Sendable {
        static let colours = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"]
        static let range = Range(min: -100, max: 100, step: 1)
        var hue = [Double](repeating: 0, count: 8)
        var saturation = [Double](repeating: 0, count: 8)
        var luminance = [Double](repeating: 0, count: 8)
        var isNeutral: Bool { !(hue + saturation + luminance).contains { $0 != 0 } }

        /// The three keys, in the order `format` writes them.
        static let keys: [(key: String, field: WritableKeyPath<Mixer, [Double]>)] = [("mixh", \.hue), ("mixs", \.saturation), ("mixl", \.luminance)]
    }

    /// Colour grading (docs/editing/COLOUR-GRADING.md): a colour shift that depends on how bright
    /// the pixel is. Three tone regions and a global one, each a wheel: `hue` 0 … 359° (the wheel's
    /// degrees, Lightroom's and Skim's: 0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300
    /// magenta), `sat` 0 … 100 (how far toward that colour) and `lum` −100 … +100 (the region's
    /// lightness). `blend` 0 … 100 (50) is how far the regions overlap, `balance` −100 … +100 where
    /// they split (above 0 more of the picture counts as highlights). The names are Skim's
    /// (`grade.sh.h` …), so stills and video share one vocabulary. Three more:
    /// - `relative` (`grade.rel:1`): the regions sit at the photo's own dark, middle and bright
    ///   tones instead of at fixed ones, so a grade repeated across a shoot means the same on every
    ///   photo. Off (the fixed regions) is the form fitted to Lightroom.
    /// - `lift` 0 … 100: the blacks raised (the matte look), which is also what lets a colour
    ///   reach them. At 0 black stays black whatever the wheels say.
    /// - `skin` (on; `grade.skin:0` turns it off): skin hues keep to their own line.
    struct Grade: Equatable, Sendable {
        struct Wheel: Equatable, Sendable {
            var hue = 0.0, sat = 0.0, lum = 0.0
        }
        var shadows = Wheel(), midtones = Wheel(), highlights = Wheel(), global = Wheel()
        var blend = 50.0, balance = 0.0, lift = 0.0
        var relative = false, skin = true

        /// The four wheels, in the order `format` writes them.
        static let regions: [(key: String, field: WritableKeyPath<Grade, Wheel>)] = [("sh", \.shadows), ("mid", \.midtones), ("hi", \.highlights), ("all", \.global)]
        /// A wheel's three values: key, field, range, and whether `format` writes a sign.
        static let parts: [(key: String, field: WritableKeyPath<Wheel, Double>, range: Range, signed: Bool)] = [
            ("h", \.hue, Range(min: 0, max: 360, step: 1), false), ("s", \.sat, Range(min: 0, max: 100, step: 1), false), ("l", \.lum, Range(min: -100, max: 100, step: 1), true),
        ]
        /// The stage's own sliders: key, field, range, reset, signed.
        static let sliders: [(key: String, field: WritableKeyPath<Grade, Double>, range: Range, reset: Double, signed: Bool)] = [
            ("blend", \.blend, Range(min: 0, max: 100, step: 1), 50, false), ("bal", \.balance, Range(min: -100, max: 100, step: 1), 0, true),
            ("lift", \.lift, Range(min: 0, max: 100, step: 1), 0, false),
        ]
        /// Every key, in the order `format` writes them.
        static let keys: [String] = regions.flatMap { r in parts.map { "grade.\(r.key).\($0.key)" } } + ["grade.blend", "grade.bal", "grade.rel", "grade.lift", "grade.skin"]

        /// Nothing to render: no wheel has an amount or a lightness and nothing is lifted. (A hue
        /// without an amount, the overlap, the split and the two switches change nothing alone.)
        var isNeutral: Bool {
            lift == 0 && Self.regions.allSatisfy { self[keyPath: $0.field].sat == 0 && self[keyPath: $0.field].lum == 0 }
        }
    }

    struct ParseError: Error, CustomStringConvertible, Equatable {
        let description: String
    }

    /// Slider ranges (roadmap): the parser clamps into them, so a look from an older session or a
    /// hand-typed one can't ask a stage for a value its fit never saw.
    struct Range: Sendable { let min: Double, max: Double, step: Double }
    static let ranges: [String: Range] = [
        "ev": Range(min: -5, max: 5, step: 0.05),
        "con": Range(min: -100, max: 100, step: 1), "hl": Range(min: -100, max: 100, step: 1),
        "sh": Range(min: -100, max: 100, step: 1), "wh": Range(min: -100, max: 100, step: 1),
        "bl": Range(min: -100, max: 100, step: 1), "vib": Range(min: -100, max: 100, step: 1),
        "sat": Range(min: -100, max: 100, step: 1), "clr": Range(min: -100, max: 100, step: 1),
        "shp": Range(min: 0, max: 150, step: 1), "vig": Range(min: -100, max: 100, step: 1),
        "dhz": Range(min: -100, max: 100, step: 1), "blu": Range(min: 0, max: 100, step: 1),
    ]
    static let kelvinRange = Range(min: 2000, max: 50000, step: 1)
    static let tintRange = Range(min: -150, max: 150, step: 1)
    static let nrRange = Range(min: -100, max: 100, step: 1)
    /// Edit v22's own names for the same state (`LuminaCore.lookString`, the form the page sends
    /// to `lumina.preview`; DESIGN v0.05 BRIDGE-v0.03). `parse` reads both forms; `format` writes
    /// this file's. The page's other keys are its own UI state and are skipped (`pageOnly`).
    static let pageCurveRegions: [String: WritableKeyPath<ToneCurve, Double>] = ["cDark": \.dark, "cMid": \.mid, "cLight": \.light]
    static let pageVignette: [String: (field: WritableKeyPath<VignetteShape, Double>, range: Int)] = [
        "vMid": (\.midpoint, 0), "vRound": (\.roundness, 1), "vFeather": (\.feather, 2), "vHl": (\.highlights, 3),
    ]
    static let pageMixer: [String: WritableKeyPath<Mixer, [Double]>] = ["hue": \.hue, "sat": \.saturation, "lum": \.luminance]
    static let pageCurves: [String: WritableKeyPath<ToneCurve, [ToneCurve.Point]?>] = ["curve": \.rgb, "curveR": \.red, "curveG": \.green, "curveB": \.blue]
    /// The crop tool's aspect preset: what the crop box was drawn with, not something to render.
    static let pageOnly: Set<String> = ["cropRatio"]
    /// Canonical key order; also the order `format` writes.
    static let keys = ["ev", "wb", "wbref", "con", "hl", "sh", "wh", "bl", "vib", "sat", "clr", "dhz", "shp", "vig", "vigs", "tc", "crv", "crvr", "crvg", "crvb", "mixh", "mixs", "mixl"] + Grade.keys + ["prof", "nr", "bw", "dust", "fix", "crop", "rot", "mask"]
    /// The plain numeric sliders, key → field.
    static let sliders: [String: WritableKeyPath<Look, Double>] = [
        "ev": \.ev, "con": \.contrast, "hl": \.highlights, "sh": \.shadows, "wh": \.whites, "bl": \.blacks,
        "vib": \.vibrance, "sat": \.saturation, "clr": \.clarity, "dhz": \.dehaze, "shp": \.sharpen, "vig": \.vignette,
    ]

    /// True when every slider is at reset: the render is the RAW stage alone (plus crop and the
    /// develop's own noise reduction, `nr`, which lives in the RAW stage).
    var isNeutral: Bool {
        ev == 0 && wb == nil && contrast == 0 && highlights == 0 && shadows == 0 && whites == 0 && blacks == 0
            && vibrance == 0 && saturation == 0 && clarity == 0 && dehaze == 0 && sharpen == 0 && vignette == 0 && !bw && !camera
            && curve.isNeutral && mixer.isNeutral && grade.isNeutral && locals.isEmpty
    }

    static func clamp(_ v: Double, _ r: Range) -> Double {
        let c = min(r.max, max(r.min, v))
        return c.isFinite ? c : 0
    }

    // MARK: Parse

    /// `parse("")` and `parse("none")` are the neutral look.
    static func parse(_ s: String) throws -> Look {
        var look = Look()
        let text = s.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty || text == "none" { return look }
        var seen: Set<String> = []
        var maskIDs: Set<String> = []
        var wbRef: (kelvin: Double, tint: Double)?
        for token in text.split(whereSeparator: { $0 == " " || $0 == "\n" || $0 == "\t" }) {
            guard let colon = token.firstIndex(of: ":") else { throw ParseError(description: "'\(token)' has no ':'") }
            let key = String(token[..<colon]), raw = String(token[token.index(after: colon)...])
            func number(_ t: String, _ what: String) throws -> Double {
                guard let v = Double(t), v.isFinite else { throw ParseError(description: "\(what): '\(t)' is not a number") }
                return v
            }
            // `mask:<id>/k=v,k=v`: one token per mask, any number of them (each id once).
            if key == "mask" {
                let local = try Self.local(raw, number)
                guard !maskIDs.contains(local.mask) else { throw ParseError(description: "mask '\(local.mask)' given twice") }
                maskIDs.insert(local.mask)
                // A mask whose sliders are all at reset is no adjustment: dropped, so the look equals the one without it.
                if !local.isNeutral { look.locals.append(local) }
                continue
            }
            guard !seen.contains(key) else { throw ParseError(description: "'\(key)' given twice") }
            seen.insert(key)
            if let field = Self.sliders[key] {
                let v = try number(raw, key)
                look[keyPath: field] = clamp(v, ranges[key]!)
                continue
            }
            if Self.pageOnly.contains(key) { continue }
            if let field = Self.pageCurveRegions[key] {
                look.curve[keyPath: field] = clamp(try number(raw, key), ToneCurve.regionRange)
                continue
            }
            if let v = Self.pageVignette[key] {
                look.vignetteShape[keyPath: v.field] = clamp(try number(raw, key), vignetteShapeRanges[v.range])
                continue
            }
            if let us = key.firstIndex(of: "_"), let field = Self.pageMixer[String(key[..<us])],
               let colour = Mixer.colours.firstIndex(of: String(key[key.index(after: us)...])) {
                look.mixer[keyPath: field][colour] = clamp(try number(raw, key), Mixer.range)
                continue
            }
            /// `a,b,c`: exactly `count` numbers, each clamped into its range.
            func list(_ what: String, _ ranges: [Range]) throws -> [Double] {
                let parts = raw.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
                guard parts.count == ranges.count else { throw ParseError(description: "\(key) wants \(what), got '\(raw)'") }
                return try zip(parts, ranges).map { clamp(try number($0, key), $1) }
            }
            let pageCurve = Self.pageCurves[key]
            if let field = pageCurve ?? ToneCurve.pointKeys.first(where: { $0.key == key })?.field {
                // `x,y/x,y/…`: numbers clamp into 0 … 1 (four decimals); the shape of the list is checked.
                // The page's keys carry the same points as `~` + URI-encoded JSON, `[[x,y],…]`.
                var text = raw
                if pageCurve != nil {
                    guard raw.hasPrefix("~"), let json = String(raw.dropFirst()).removingPercentEncoding,
                          let arr = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [[Any]]
                    else { throw ParseError(description: "\(key) wants ~[[x,y],…], got '\(raw)'") }
                    text = try arr.map { xy -> String in
                        guard xy.count == 2, let x = (xy[0] as? NSNumber)?.doubleValue, let y = (xy[1] as? NSNumber)?.doubleValue
                        else { throw ParseError(description: "\(key) wants ~[[x,y],…], got '\(raw)'") }
                        return "\(x),\(y)"
                    }.joined(separator: "/")
                }
                let pts = try text.split(separator: "/", omittingEmptySubsequences: false).map { part -> ToneCurve.Point in
                    let xy = part.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
                    guard xy.count == 2 else { throw ParseError(description: "\(key) wants x,y/x,y/…, got '\(raw)'") }
                    let unit = { (t: String) in (min(1, max(0, try number(t, key))) * 10000).rounded() / 10000 }
                    return ToneCurve.Point(try unit(xy[0]), try unit(xy[1]))
                }
                guard pts.count >= 2, pts.count <= ToneCurve.maxPoints else { throw ParseError(description: "\(key) wants 2 to \(ToneCurve.maxPoints) points, got \(pts.count)") }
                guard zip(pts, pts.dropFirst()).allSatisfy({ $0.x < $1.x }) else { throw ParseError(description: "\(key): x must increase from point to point, got '\(raw)'") }
                look.curve[keyPath: field] = ToneCurve.isIdentity(pts) ? nil : pts
                continue
            }
            if let mixKey = Mixer.keys.first(where: { $0.key == key }) {
                look.mixer[keyPath: mixKey.field] = try list("eight values (\(Mixer.colours.joined(separator: ",")))", Array(repeating: Mixer.range, count: Mixer.colours.count))
                continue
            }
            // `grade.<sh|mid|hi|all>.<h|s|l>` and the stage's own keys. A hue is an angle: it wraps.
            if key.hasPrefix("grade.") {
                let path = key.dropFirst(6).split(separator: ".", omittingEmptySubsequences: false).map(String.init)
                if path.count == 2, let region = Grade.regions.first(where: { $0.key == path[0] }), let part = Grade.parts.first(where: { $0.key == path[1] }) {
                    var v = try number(raw, key)
                    if part.key == "h" { v = v.truncatingRemainder(dividingBy: 360); if v < 0 { v += 360 } } else { v = clamp(v, part.range) }
                    look.grade[keyPath: region.field][keyPath: part.field] = v
                    continue
                }
                if path.count == 1, let slider = Grade.sliders.first(where: { $0.key == path[0] }) {
                    look.grade[keyPath: slider.field] = clamp(try number(raw, key), slider.range)
                    continue
                }
                if path == ["rel"] { look.grade.relative = raw == "1" || raw == "true"; continue }
                if path == ["skin"] { look.grade.skin = !(raw == "0" || raw == "false"); continue }
                throw ParseError(description: "unknown key '\(key)'")
            }
            switch key {
            case "tc":
                let v = try list("dark,mid,light", [ToneCurve.regionRange, ToneCurve.regionRange, ToneCurve.regionRange])
                look.curve.dark = v[0]; look.curve.mid = v[1]; look.curve.light = v[2]
            case "vigs":
                let v = try list("midpoint,roundness,feather,highlights", vignetteShapeRanges)
                look.vignetteShape = VignetteShape(midpoint: v[0], roundness: v[1], feather: v[2], highlights: v[3])
            case "bw":
                look.bw = raw == "1" || raw == "true"
            case "dust":
                look.dust = raw == "1" || raw == "true"
            case "fix":
                let ids = raw.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
                guard ids.count <= maxFixes, ids.allSatisfy(isFix) else { throw ParseError(description: "fix wants removal ids, got '\(raw)'") }
                look.fixes = ids.reduce(into: []) { if !$0.contains($1) { $0.append($1) } }
            case "prof":
                guard raw == "camera" || raw == "adobe" else { throw ParseError(description: "prof wants camera or adobe, got '\(raw)'") }
                look.camera = raw == "camera"
            case "nr":
                look.nr = clamp(try number(raw, "nr"), nrRange)
            case "wbref":
                // The page's as-shot pair, `K/T`; read with `wb` (alone it changes nothing).
                let parts = raw.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
                guard parts.count == 2 else { throw ParseError(description: "wbref wants kelvin/tint, got '\(raw)'") }
                let k = try number(parts[0], "wbref kelvin"), t = try number(parts[1], "wbref tint")
                guard k > 0 else { throw ParseError(description: "wbref kelvin must be above 0, got '\(raw)'") }
                wbRef = (clamp(k, kelvinRange), clamp(t, tintRange))
            case "wb":
                let parts = raw.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
                guard parts.count == 2 else { throw ParseError(description: "wb wants kelvin/tint, got '\(raw)'") }
                // Either side may be empty (the page's form): that side stays as shot.
                if parts[0].isEmpty && parts[1].isEmpty { look.wb = nil; continue }
                let kelvin = parts[0].isEmpty ? 5500 : try number(parts[0], "wb kelvin"), tint = parts[1].isEmpty ? 0 : try number(parts[1], "wb tint")
                look.wb = WhiteBalance(kelvin: clamp(kelvin, kelvinRange), tint: clamp(tint, tintRange), kelvinAsShot: parts[0].isEmpty, tintAsShot: parts[1].isEmpty)
            case "crop":
                let halves = raw.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
                let box = halves[0].split(separator: ",", omittingEmptySubsequences: false).map(String.init)
                guard halves.count <= 2, box.count == 4 else { throw ParseError(description: "crop wants x,y,w,h[/r], got '\(raw)'") }
                let v = try box.map { try number($0, "crop") }
                var c = Crop(x: min(1, max(0, v[0])), y: min(1, max(0, v[1])), w: min(1, max(0, v[2])), h: min(1, max(0, v[3])))
                if halves.count == 2 {
                    let r = try number(halves[1], "crop rotate")
                    c.rotate = min(45, max(-45, r))
                }
                guard c.w > 0, c.h > 0, c.x + c.w <= 1.0001, c.y + c.h <= 1.0001 else { throw ParseError(description: "crop '\(raw)' leaves the frame") }
                look.crop = c
            case "rot":
                // Any whole number of quarter turns (-90 is 270, 360 is 0); anything else is a typo.
                let v = try number(raw, "rot")
                guard v == v.rounded(), abs(v) <= 3600, Int(v) % 90 == 0 else { throw ParseError(description: "rot wants 0, 90, 180 or 270, got '\(raw)'") }
                look.rot = ((Int(v) % 360) + 360) % 360
            default:
                throw ParseError(description: "unknown key '\(key)'")
            }
        }
        if let r = wbRef, look.wb != nil { look.wb?.refKelvin = r.kelvin; look.wb?.refTint = r.tint }
        return look
    }

    /// One `mask:` token's value: `<id>` or `<id>/k=v,k=v,…`, the keys those of `Local.keys`, each
    /// at most once, each clamped into its global slider's range. An empty list (`<id>` or `<id>/`)
    /// is a mask at reset. Unknown keys are an error, as they are in the look itself.
    private static func local(_ raw: String, _ number: (String, String) throws -> Double) throws -> Local {
        let parts = raw.split(separator: "/", maxSplits: 1, omittingEmptySubsequences: false)
        guard let id = parts.first, Local.isID(id) else { throw ParseError(description: "mask wants <id>/k=v,…, an id of a-z, 0-9 and -, got '\(raw)'") }
        var local = Local(mask: String(id))
        guard parts.count == 2, !parts[1].isEmpty else { return local }
        var seen: Set<String> = []
        for pair in parts[1].split(separator: ",", omittingEmptySubsequences: false) {
            let kv = pair.split(separator: "=", omittingEmptySubsequences: false).map(String.init)
            guard kv.count == 2 else { throw ParseError(description: "mask '\(id)' wants k=v, got '\(pair)'") }
            if kv[0] == "inv" || kv[0] == "off" || kv[0] == "amt" {
                guard seen.insert(kv[0]).inserted else { throw ParseError(description: "mask '\(id)': '\(kv[0])' given twice") }
                let v = try number(kv[1], "mask \(id) \(kv[0])")
                switch kv[0] {
                case "inv": local.invert = v >= 0.5
                case "off": local.off = v >= 0.5
                default: local.amount = min(100, max(0, v.rounded()))
                }
                continue
            }
            guard kv[0] != "blu" || skyFeatures, let field = Local.keys.first(where: { $0.key == kv[0] })?.field else { throw ParseError(description: "mask '\(id)': unknown key '\(kv[0])'") }
            guard seen.insert(kv[0]).inserted else { throw ParseError(description: "mask '\(id)': '\(kv[0])' given twice") }
            local[keyPath: field] = clamp(try number(kv[1], "mask \(id) \(kv[0])"), ranges[kv[0]]!)
        }
        return local
    }

    // MARK: Format

    /// Canonical text. Reset values are written too (the page can diff two looks by eye); `wb`,
    /// `vigs`, the curve keys, the mixer keys, the grade keys, `prof`, `nr`, `bw`, `dust`, `crop` and `rot` only when set; each
    /// `mask:` token only with the keys it has off reset (ev to 2 places, the others whole).
    func format() -> String {
        func signed(_ v: Double, _ base: Int) -> String {
            // One more decimal only when the value sits between `base` decimals (a fine drag:
            // 0.001 EV, 0.1 on the ±100 sliders); every older look formats as it did.
            let decimals = abs(v * pow(10, Double(base)) - (v * pow(10, Double(base))).rounded()) > 1e-6 ? base + 1 : base
            let r = (v * pow(10, Double(decimals))).rounded() / pow(10, Double(decimals))
            if r == 0 { return decimals == 0 ? "0" : String(format: "%.\(decimals)f", 0.0) }
            return (r > 0 ? "+" : "") + String(format: "%.\(decimals)f", r)
        }
        var out = ["ev:\(signed(ev, 2))"]
        if let wb {
            out.append("wb:" + (wb.kelvinAsShot ? "" : "\(Int(wb.kelvin.rounded()))") + "/" + (wb.tintAsShot ? "" : signed(wb.tint, 0)))
            if let k = wb.refKelvin { out.append("wbref:\(Int(k.rounded()))/\(signed(wb.refTint ?? 0, 0))") }
        }
        out += ["con:\(signed(contrast, 0))", "hl:\(signed(highlights, 0))", "sh:\(signed(shadows, 0))",
                "wh:\(signed(whites, 0))", "bl:\(signed(blacks, 0))", "vib:\(signed(vibrance, 0))",
                "sat:\(signed(saturation, 0))", "clr:\(signed(clarity, 0))"]
        if dehaze != 0 { out.append("dhz:\(signed(dehaze, 0))") }           // only off reset: older looks format as they did
        out += ["shp:\(Int(sharpen.rounded()))", "vig:\(signed(vignette, 0))"]
        if !vignetteShape.isDefault {
            let s = vignetteShape
            out.append("vigs:\(Int(s.midpoint.rounded())),\(signed(s.roundness, 0)),\(Int(s.feather.rounded())),\(Int(s.highlights.rounded()))")
        }
        if curve.dark != 0 || curve.mid != 0 || curve.light != 0 { out.append("tc:\(signed(curve.dark, 0)),\(signed(curve.mid, 0)),\(signed(curve.light, 0))") }
        for (key, field) in ToneCurve.pointKeys {
            guard let pts = curve[keyPath: field] else { continue }
            // Four decimals, trailing zeros dropped: 0.25, 1, 0.
            func unit(_ v: Double) -> String {
                var t = String(format: "%.4f", v)
                while t.hasSuffix("0") { t.removeLast() }
                if t.hasSuffix(".") { t.removeLast() }
                return t
            }
            out.append("\(key):" + pts.map { "\(unit($0.x)),\(unit($0.y))" }.joined(separator: "/"))
        }
        for (key, field) in Mixer.keys {
            let v = mixer[keyPath: field]
            if v.contains(where: { $0 != 0 }) { out.append("\(key):" + v.map { signed($0, 0) }.joined(separator: ",")) }
        }
        // The grade: each key only when off its reset, so a look without one is the string it was.
        func plain(_ v: Double) -> String { let t = signed(v, 0); return t.hasPrefix("+") ? String(t.dropFirst()) : t }
        for region in Grade.regions {
            let wheel = grade[keyPath: region.field]
            for part in Grade.parts where wheel[keyPath: part.field] != 0 {
                let v = wheel[keyPath: part.field]
                out.append("grade.\(region.key).\(part.key):" + (part.signed ? signed(v, 0) : plain(v)))
            }
        }
        // blend, bal, rel, lift, skin: `Grade.keys`' order
        for slider in Grade.sliders {
            if slider.key == "lift", grade.relative { out.append("grade.rel:1") }
            let v = grade[keyPath: slider.field]
            if v != slider.reset { out.append("grade.\(slider.key):" + (slider.signed ? signed(v, 0) : plain(v))) }
        }
        if !grade.skin { out.append("grade.skin:0") }
        if camera { out.append("prof:camera") }
        if let nr { out.append("nr:\(Int(nr.rounded()))") }
        if bw { out.append("bw:1") }
        if dust { out.append("dust:1") }
        if !fixes.isEmpty { out.append("fix:" + fixes.joined(separator: ",")) }
        if let c = crop {
            let f = { (v: Double) in String(format: "%.4f", v) }
            out.append("crop:\(f(c.x)),\(f(c.y)),\(f(c.w)),\(f(c.h))" + (c.rotate == 0 ? "" : "/\(String(format: "%.2f", c.rotate))"))
        }
        if rot != 0 { out.append("rot:\(rot)") }
        // The masks last, in their order: only the keys off reset, a mask with none left out.
        // Without masks the string is exactly what it was before them (cache keys stay).
        for local in locals {
            let kv = Local.keys.compactMap { k -> String? in
                let t = signed(local[keyPath: k.field], k.key == "ev" ? 2 : 0)
                return t == "0" || t == "0.00" ? nil : "\(k.key)=\(t)"
            }
            guard !kv.isEmpty else { continue }
            // The layer's settings after its sliders, each only when off its default.
            let modes = (local.invert ? ["inv=1"] : []) + (local.amount < 100 ? ["amt=\(Int(local.amount))"] : []) + (local.off ? ["off=1"] : [])
            out.append("mask:\(local.mask)/" + (kv + modes).joined(separator: ","))
        }
        return out.joined(separator: " ")
    }

    /// The slider a sweep names (Lightroom's develop-setting names, as `lr_sweep.lua` and
    /// `import_refs.py` write them) → the look with only that slider set. Nil for a name that is
    /// not one of the twelve.
    static func single(_ slider: String, _ value: Double, asShot: WhiteBalance?) -> Look? {
        var l = Look()
        switch slider {
        case "Exposure": l.ev = value
        case "Temperature": l.wb = WhiteBalance(kelvin: value, tint: asShot?.tint ?? 0)
        case "Tint": l.wb = WhiteBalance(kelvin: asShot?.kelvin ?? 5500, tint: value)
        case "Contrast": l.contrast = value
        case "Highlights": l.highlights = value
        case "Shadows": l.shadows = value
        case "Whites": l.whites = value
        case "Blacks": l.blacks = value
        case "Vibrance": l.vibrance = value
        case "Saturation": l.saturation = value
        case "Clarity": l.clarity = value
        case "Dehaze": l.dehaze = value
        case "Sharpness", "Sharpening": l.sharpen = value
        default: return nil
        }
        return l
    }
}
