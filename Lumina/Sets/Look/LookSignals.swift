import Foundation

/// What can be measured about a photo without knowing what is in it (`lumina.signals`): where it
/// is sharp, how its blur runs, how bright it is and how much of it is clipped, for the whole
/// frame and inside any mask (a person, an object, a face box). The numbers are for ranking and
/// fuzzy filters, so each is a value on a scale, never a verdict, and one that can't be measured
/// is absent, never 0. Foundation only: `SetsSignals` supplies the pixels and Vision's masks.
///
/// Sharpness is the width of edges, not the amount of detail. At each edge pixel the slope is
/// set against the step it belongs to (the range of luminance in a small window around it): a
/// step that happens within a pixel is 1, one spread over ten is about 0.2. The edge's contrast
/// cancels, so skin and embroidery are read on one scale; fine detail that survived the lens
/// reads sharp, and detail the lens blurred away leaves nothing to read. (Two earlier versions
/// failed on a real shoot: Laplacian energy let a hedge outscore every face, and comparing each
/// edge with a re-blurred copy, after Crete et al. 2007, called everything under two pixels of
/// blur perfect.) An area with no edges (a clear sky, a flat wall) has no sharpness: absent, not 0.
///
/// Measured on the embedded preview as displayed (sRGB encoded, 0 … 1), so:
/// - sharpness is the preview's, at the size it was measured: a slight miss that only a
///   full-size view shows passes here;
/// - clipping is the camera JPEG's; the RAW usually holds more highlight than `high` says;
/// - `streak` reads any one-directional detail as blur (a fence, a horizon): it ranks, with
///   `sharp`, which photos to look at for motion, and decides nothing.
nonisolated enum LookSignals {
    typealias Plane = LookMasks.Plane

    /// A pixel is blown when every channel is at or over this (white, nothing left), hot when
    /// only some are (a colour pushed to its limit, as warm light does to red: detail may remain),
    /// and low when its largest channel is at or under `lowClip` (8-bit 250 and 5).
    static let highClip: Float = 250.0 / 255.0
    static let lowClip: Float = 5.0 / 255.0
    /// A region with fewer pixels than this is not measured (nothing stable to read).
    static let minPixels = 64
    /// The RAW is read for a photo whose frame is blown to white on at least this share (`high`):
    /// under it there is nothing to split, and a shoot's signals stay a read of the previews.
    static let sensorFrom = 0.002
    /// Scene mid-grey, linear: `exposure` is in stops from it.
    static let midGrey = 0.18

    /// `lift`: how many stops the frame wants brightened to look right, read from the camera
    /// JPEG as `liftHead` × (`headroom` over `liftRoom`) + `liftDark` × (`liftMid` over `exposure`)
    /// + `liftBase`. Fitted (Tools/lifteval, 2026-12-02) to how much brighter the owner's own
    /// Lightroom edits are than the camera's JPEG: 453 catalog edits (fitted on half; the mehendi
    /// shoot's frames left out), and the 94 mehendi exports measured only. It explains about a
    /// quarter of the owner's choices (mean error 0.40 stops on the unseen half against 0.51 for
    /// a constant): the owner lifts what has no bright part (headroom), and leaves a dark scene
    /// with a light in it dark.
    static let liftHead = 0.8, liftRoom = 0.5, liftDark = 0.2, liftMid = 0.5, liftBase = -0.15

    /// A pixel is an edge when its luminance gradient is at or over this (about 8 levels of 255
    /// per pixel): under it is noise and soft shading, which say nothing about focus.
    static let edgeFloor: Float = 0.03
    /// A region with fewer edge pixels than this has no sharpness to read.
    static let minEdges = 48
    /// An edge is crisp at or over this: its step happens within about three pixels of the preview.
    static let crisp: Float = 0.6

    /// Colour is read in CIELAB (D65). Warm against cool is the axis from orange (hue 70°: lamp
    /// light, a low sun) to its opposite (250°: open shade, a clear sky); a pixel is sky blue
    /// within `blueWithin` degrees of 250° with a chroma of at least `blueChroma`; and a region
    /// whose mean colour has less chroma than `hueFrom` is neutral and has no hue.
    static let warmHue = 70.0, blueWithin = 40.0
    static let blueChroma: Float = 8
    static let hueFrom = 4.0

    /// The numbers for the frame or for one region of it.
    struct Measure: Equatable, Sendable, Codable {
        /// How crisp the region's edges are (the mean of the crisper half), 0 (soft) … 1 (every
        /// one a perfect step). Nil without `minEdges` edges to read.
        var sharp: Double?
        /// How much sharper the region is than everything outside it, in doublings: `sharp` here
        /// over `sharp` outside, log2. Positive: the sharp part is here; about 0: both are as
        /// sharp (a deep-focus photo, or both soft: `sharp` says which); negative: the rest of
        /// the photo is sharper. Nil for the frame, and when either side has no edges to read.
        var lead: Double?
        /// The share of the frame's crisp edge pixels that are here, 0 … 1: where the detail in
        /// focus is, by amount. Nil when the frame has none.
        var peak: Double?
        /// The share of the region's pixels that are edges: how much there was to read.
        var detail: Double
        /// Stops from mid-grey of the median luminance (negative is dark).
        var exposure: Double
        /// Shares of the region blown to white (every channel clipped), hot (a channel clipped
        /// but not all: saturated colour, not lost) and clipped low, 0 … 1.
        var high: Double
        var hot: Double
        var low: Double
        /// How far the region's brightest part sits under white, in stops (its 99th percentile of
        /// luminance): room to lift before anything clips. About 0 for any photo with a light or a
        /// highlight in it; 1.5 or more means the whole region was exposed that far under. Unlike
        /// `exposure`, a black cup on a bright table has none.
        var headroom: Double
        /// How one-directional the detail is, 0 (every direction) … 1 (one direction), and the
        /// direction the detail was smeared along, degrees from the photo's horizontal, 0 ..< 180.
        var streak: Double
        var angle: Double
        /// The share of the photo the region covers.
        var area: Double
        /// What the sensor holds where the region is blown to white (`high`), when the RAW was
        /// read for it; nil when it wasn't (little or nothing blown, or not a file `LookSensor` reads).
        var blown: Blown?
        /// Warm against cool: the region's mean colour along the orange to blue axis, in CIELAB
        /// units over 100. 0 is neutral; lamp-lit rooms sit near +0.3, a clear sky near −0.3.
        var warmth = 0.0
        /// How much colour there is: the mean chroma, CIELAB units over 100 (0 grey, 0.6 vivid).
        var colour = 0.0
        /// The hue of the region's mean colour, CIELAB degrees (about 40 red, 70 orange, 100
        /// yellow, 140 green, 250 sky blue, 330 magenta). Nil when that mean is neutral.
        var hue: Double?
        /// The share of the region that is sky blue, 0 … 1.
        var blue = 0.0

        var dictionary: [String: Any] {
            var d: [String: Any] = ["detail": round4(detail), "exposure": round2(exposure), "headroom": round2(headroom), "high": round4(high), "hot": round4(hot), "low": round4(low),
                                    "streak": round4(streak), "angle": angle.rounded(), "area": round4(area),
                                    "warmth": round4(warmth), "colour": round4(colour), "blue": round4(blue)]
            if let hue { d["hue"] = hue.rounded() }
            if let sharp { d["sharp"] = round4(sharp) }
            if let lead { d["lead"] = round2(lead) }
            if let peak { d["peak"] = round4(peak) }
            if let blown { d["blown"] = blown.dictionary }
            return d
        }
    }

    /// A region's blown white, split by what the sensor recorded there: shares of the region's
    /// pixels, which add up to its `high`.
    struct Blown: Equatable, Sendable, Codable {
        /// Every colour under the sensor's limit: the camera's JPEG clipped it, the RAW did not.
        var there: Double
        /// One or two colours at the limit: the detail is recorded, its colour has to be rebuilt.
        var rebuild: Double
        /// All three at the limit: nothing was recorded.
        var gone: Double

        var dictionary: [String: Any] { ["there": round4(there), "rebuild": round4(rebuild), "gone": round4(gone)] }
    }

    /// The preview's white (every channel at or over `highClip`) laid over the sensor's clipping
    /// map, inside `mask` (the whole frame without one). `orientation` is how the camera was held
    /// (EXIF), since the preview is upright and the sensor is not. Nil for a region under
    /// `minPixels` or a mask of another size. The preview shows the sensor's whole picture to
    /// within half a percent, so the two are laid corner to corner.
    static func blown(_ f: Field, inside mask: Plane?, sensor: LookSensor.Clip, orientation: Int, threshold: Float = 0.5) -> Blown? {
        if let mask, mask.width != f.width || mask.height != f.height { return nil }
        var count = 0, there = 0.0, rebuild = 0.0, gone = 0.0
        for y in 0..<f.height {
            let v = (Double(y) + 0.5) / Double(f.height)
            for x in 0..<f.width {
                let i = y * f.width + x
                if let mask, mask.values[i] < threshold { continue }
                count += 1
                guard f.bottom.values[i] >= highClip else { continue }
                let s = sensor.at((Double(x) + 0.5) / Double(f.width), v, orientation: orientation)
                there += Double(1 - s.some); rebuild += Double(s.some - s.gone); gone += Double(s.gone)
            }
        }
        guard count >= minPixels else { return nil }
        return Blown(there: there / Double(count), rebuild: rebuild / Double(count), gone: gone / Double(count))
    }

    /// Where a region sits in the frame.
    struct Placement: Equatable, Sendable, Codable {
        /// Its centre of mass, fractions from the top left.
        var centre: LookMasks.Point
        /// How far that is from the photo's centre: 0 at the centre, 1 at a corner.
        var offCentre: Double
        /// The frame edges it touches ("left", "top", "right", "bottom") and the share of the
        /// frame's border it covers: a subject cut by the edge of the photo.
        var edges: [String]
        var cut: Double

        var dictionary: [String: Any] {
            ["centre": [round4(centre.x), round4(centre.y)], "offCentre": round4(offCentre), "edges": edges, "cut": round4(cut)]
        }
    }

    /// The photo's planes, measured once and read for every region.
    struct Field: Sendable {
        let width: Int, height: Int
        /// Luminance, the largest channel and the smallest, sRGB encoded.
        let luma: Plane, top: Plane, bottom: Plane
        /// Each edge pixel's sharpness, 0 … 1; −1 where there is no edge.
        let edge: Plane
        /// Luminance gradients (central differences).
        let gx: Plane, gy: Plane
        /// Colour: CIELAB a* (green to red), b* (blue to yellow) and chroma.
        let a: Plane, b: Plane, chroma: Plane
        /// The frame's crisp edge pixels.
        let crispCount: Int
    }

    // MARK: The field

    /// The window an edge's step is read in, each way from the pixel: wide enough to hold a soft
    /// edge's whole rise, growing with the picture so a photo reads alike at any size.
    /// (A narrower window sees only part of a soft edge's rise and calls it a steep ramp: at 1/512
    /// of the long edge nothing read under 0.5, however blurred.)
    static func window(width: Int, height: Int) -> Int { max(4, Int((Double(max(width, height)) / 256).rounded())) }

    /// The largest (or smallest) value within `r` pixels each way, the window cut at the edges.
    static func extreme(_ p: Plane, radius r: Int, largest: Bool) -> Plane {
        let w = p.width, h = p.height
        var rows = p, out = p
        for y in 0..<h {
            for x in 0..<w {
                var v = p.values[y * w + x]
                for k in max(0, x - r)...min(w - 1, x + r) { let o = p.values[y * w + k]; if largest ? o > v : o < v { v = o } }
                rows.values[y * w + x] = v
            }
        }
        for y in 0..<h {
            for x in 0..<w {
                var v = rows.values[y * w + x]
                for k in max(0, y - r)...min(h - 1, y + r) { let o = rows.values[k * w + x]; if largest ? o > v : o < v { v = o } }
                out.values[y * w + x] = v
            }
        }
        return out
    }

    /// `red`, `green`, `blue`: the picture, sRGB encoded 0 … 1, the same size. Nil when they are
    /// not, or when the picture is under 8 px on an edge.
    static func field(red: Plane, green: Plane, blue: Plane) -> Field? {
        let w = red.width, h = red.height
        guard w >= 8, h >= 8, green.width == w, green.height == h, blue.width == w, blue.height == h else { return nil }
        var luma = Plane(width: w, height: h), top = luma, bottom = luma, labA = luma, labB = luma, chroma = luma
        let linear = Self.linear
        func lin(_ v: Float) -> Float { linear[min(4095, max(0, Int(v * 4095 + 0.5)))] }
        func f(_ t: Float) -> Float { t > 0.008856 ? cbrt(t) : 7.787 * t + 16.0 / 116.0 }
        for i in 0..<(w * h) {
            let r = red.values[i], g = green.values[i], b = blue.values[i]
            luma.values[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b
            top.values[i] = max(r, max(g, b))
            bottom.values[i] = min(r, min(g, b))
            let lr = lin(r), lg = lin(g), lb = lin(b)
            let fx = f((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.95047), fy = f(0.2126 * lr + 0.7152 * lg + 0.0722 * lb)
            let fz = f((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.08883)
            let a = 500 * (fx - fy), bb = 200 * (fy - fz)
            labA.values[i] = a; labB.values[i] = bb; chroma.values[i] = (a * a + bb * bb).squareRoot()
        }
        // Read on the luminance averaged over 3 × 3: one noisy pixel is a perfect step otherwise, and
        // a hazy skyline full of grain outscored every focused photo of a real shoot.
        let r = window(width: w, height: h)
        let calm = LookMasks.boxMean(luma, radius: 1)
        let hi = extreme(calm, radius: r, largest: true), lo = extreme(calm, radius: r, largest: false)
        var edge = Plane(width: w, height: h, fill: -1), gx = Plane(width: w, height: h), gy = gx
        var crispCount = 0
        for y in 1..<(h - 1) {
            for x in 1..<(w - 1) {
                let i = y * w + x
                let dx = (calm.values[i + 1] - calm.values[i - 1]) / 2, dy = (calm.values[i + w] - calm.values[i - w]) / 2
                gx.values[i] = dx; gy.values[i] = dy
                let g = (dx * dx + dy * dy).squareRoot()
                guard g >= edgeFloor else { continue }
                // A perfect step of height `range`, averaged over 3 px, has a central difference of range / 3.
                let range = hi.values[i] - lo.values[i]
                let s = range > 0 ? min(1, 3 * g / range) : 0
                edge.values[i] = s
                if s >= crisp { crispCount += 1 }
            }
        }
        return Field(width: w, height: h, luma: luma, top: top, bottom: bottom, edge: edge, gx: gx, gy: gy, a: labA, b: labB, chroma: chroma, crispCount: crispCount)
    }

    /// sRGB encoded (4096 steps of 0 … 1) to linear.
    private static let linear: [Float] = (0..<4096).map { i in
        let c = Double(i) / 4095
        return Float(c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4))
    }

    // MARK: Measures

    /// The whole frame.
    static func frame(_ f: Field) -> Measure? { measure(f, inside: nil) }

    /// The part of the frame where `mask` (the frame's size) is at or over `threshold`. Nil when
    /// that is under `minPixels` or the mask is another size.
    static func measure(_ f: Field, inside mask: Plane?, threshold: Float = 0.5) -> Measure? {
        if let mask, mask.width != f.width || mask.height != f.height { return nil }
        let n = f.width * f.height
        var count = 0, high = 0, hot = 0, low = 0, crispHere = 0
        var jxx = 0.0, jyy = 0.0, jxy = 0.0
        var sumA = 0.0, sumB = 0.0, sumChroma = 0.0, blue = 0
        let warmA = Float(cos(warmHue * .pi / 180)), warmB = Float(sin(warmHue * .pi / 180)), within = Float(cos(blueWithin * .pi / 180))
        // Edge sharpness inside and outside, as histograms (the values are 0 … 1).
        let bins = 256
        var inHist = [Int](repeating: 0, count: bins), outHist = inHist, inEdges = 0, outEdges = 0
        for i in 0..<n {
            let e = f.edge.values[i]
            guard mask.map({ $0.values[i] >= threshold }) ?? true else {
                if e >= 0 { outHist[min(bins - 1, Int(e * Float(bins - 1)))] += 1; outEdges += 1 }
                continue
            }
            count += 1
            if e >= 0 {
                inHist[min(bins - 1, Int(e * Float(bins - 1)))] += 1; inEdges += 1
                if e >= crisp { crispHere += 1 }
            }
            let t = f.top.values[i]
            if t >= highClip { if f.bottom.values[i] >= highClip { high += 1 } else { hot += 1 } } else if t <= lowClip { low += 1 }
            let x = Double(f.gx.values[i]), y = Double(f.gy.values[i])
            jxx += x * x; jyy += y * y; jxy += x * y
            let a = f.a.values[i], b = f.b.values[i], c = f.chroma.values[i]
            sumA += Double(a); sumB += Double(b); sumChroma += Double(c)
            // Sky blue: enough colour, and it points within `blueWithin` of the cool end of the axis.
            if c >= blueChroma, -(a * warmA + b * warmB) >= within * c { blue += 1 }
        }
        guard count >= minPixels else { return nil }
        // The mean of the crisper half of the edges: one number for "how sharp are its sharp
        // parts" that a few stray pixels can't set and that doesn't stop at 1 as a percentile does.
        func upper(_ hist: [Int], _ total: Int) -> Double? {
            guard total >= minEdges else { return nil }
            var skip = total / 2, sum = 0.0, used = 0
            for b in 0..<bins {
                var c = hist[b]
                if skip > 0 { let d = min(skip, c); skip -= d; c -= d }
                sum += Double(c) * Double(b) / Double(bins - 1); used += c
            }
            return used > 0 ? sum / Double(used) : nil
        }
        let sharp = upper(inHist, inEdges), outside = mask == nil ? nil : upper(outHist, outEdges)
        var lead: Double?
        // Both held off 0 by one step of the scale, so a region with nothing sharp at all still compares.
        if let sharp, let outside { lead = max(-6, min(6, log2(max(sharp, 1 / Double(bins)) / max(outside, 1 / Double(bins))))) }
        let light = quantiles(f.luma, inside: mask, [0.5, 0.99], threshold: threshold)
        let median = Double(light[0])
        // The structure tensor of the gradients: its larger eigenvector is the direction detail
        // survives across; a smear runs at right angles to it.
        let trace = jxx + jyy
        let streak = trace > 1e-9 ? ((jxx - jyy) * (jxx - jyy) + 4 * jxy * jxy).squareRoot() / trace : 0
        var angle = (0.5 * atan2(2 * jxy, jxx - jyy) * 180 / .pi + 90).truncatingRemainder(dividingBy: 180)
        if angle < 0 { angle += 180 }
        if streak < 1e-6 || angle >= 179.5 { angle = 0 }
        let meanA = sumA / Double(count), meanB = sumB / Double(count)
        var hue: Double?
        if (meanA * meanA + meanB * meanB).squareRoot() >= hueFrom {
            let h = atan2(meanB, meanA) * 180 / .pi
            hue = h < 0 ? h + 360 : h
        }
        return Measure(sharp: sharp, lead: lead, peak: f.crispCount > 0 ? Double(crispHere) / Double(f.crispCount) : nil,
                       detail: Double(inEdges) / Double(count), exposure: stops(encoded: median),
                       high: Double(high) / Double(count), hot: Double(hot) / Double(count), low: Double(low) / Double(count),
                       headroom: max(0, -stops(encoded: Double(light[1])) + stops(encoded: 1)),
                       streak: min(1, streak), angle: angle, area: Double(count) / Double(n),
                       warmth: (meanA * Double(warmA) + meanB * Double(warmB)) / 100, colour: sumChroma / Double(count) / 100,
                       hue: hue, blue: Double(blue) / Double(count))
    }

    /// Where `mask` sits in a frame its size; nil for an empty mask.
    static func placement(_ mask: Plane, threshold: Float = 0.5) -> Placement? {
        let w = mask.width, h = mask.height
        guard w > 1, h > 1 else { return nil }
        var sx = 0.0, sy = 0.0, n = 0.0
        for y in 0..<h { for x in 0..<w where mask.values[y * w + x] >= threshold { sx += Double(x) + 0.5; sy += Double(y) + 0.5; n += 1 } }
        guard n > 0 else { return nil }
        let c = LookMasks.Point(x: sx / n / Double(w), y: sy / n / Double(h))
        func on(_ x: Int, _ y: Int) -> Bool { mask.values[y * w + x] >= threshold }
        let left = (0..<h).filter { on(0, $0) }.count, right = (0..<h).filter { on(w - 1, $0) }.count
        let top = (0..<w).filter { on($0, 0) }.count, bottom = (0..<w).filter { on($0, h - 1) }.count
        // An edge counts once the mask covers 2 % of it: a stray pixel on the border is not a cut.
        var edges: [String] = []
        if Double(left) >= 0.02 * Double(h) { edges.append("left") }
        if Double(top) >= 0.02 * Double(w) { edges.append("top") }
        if Double(right) >= 0.02 * Double(h) { edges.append("right") }
        if Double(bottom) >= 0.02 * Double(w) { edges.append("bottom") }
        let dx = (c.x - 0.5) * 2, dy = (c.y - 0.5) * 2
        return Placement(centre: c, offCentre: min(1, ((dx * dx + dy * dy) / 2).squareRoot()), edges: edges,
                         cut: Double(left + right + top + bottom) / Double(2 * (w + h)))
    }

    /// The frame's sharpness as a grid for a focus map: `columns` across, square cells, rows from
    /// the top, each the mean sharpness of its cell's edges, 0 … 1; nil for a cell with too few
    /// edges to read (under 1 in 200 of its pixels).
    static func grid(_ f: Field, columns: Int = 12) -> (columns: Int, rows: Int, values: [Double?]) {
        let cols = max(1, min(columns, f.width)), rows = max(1, min(f.height, Int((Double(cols) * Double(f.height) / Double(f.width)).rounded())))
        var out = [Double?](repeating: nil, count: cols * rows)
        for r in 0..<rows {
            let y0 = r * f.height / rows, y1 = max(y0 + 1, (r + 1) * f.height / rows)
            for c in 0..<cols {
                let x0 = c * f.width / cols, x1 = max(x0 + 1, (c + 1) * f.width / cols)
                var sum = 0.0, edges = 0
                for y in y0..<y1 { for x in x0..<x1 { let e = f.edge.values[y * f.width + x]; if e >= 0 { sum += Double(e); edges += 1 } } }
                if edges > 0, edges * 200 >= (y1 - y0) * (x1 - x0) { out[r * cols + c] = round2(sum / Double(edges)) }
            }
        }
        return (cols, rows, out)
    }

    /// A box (fractions from the top left) as a mask the frame's size.
    static func plane(_ box: LookMasks.Box, width: Int, height: Int) -> Plane {
        var p = Plane(width: width, height: height)
        let x0 = max(0, Int((box.x * Double(width)).rounded(.down))), x1 = min(width, Int(((box.x + box.w) * Double(width)).rounded(.up)))
        let y0 = max(0, Int((box.y * Double(height)).rounded(.down))), y1 = min(height, Int(((box.y + box.h) * Double(height)).rounded(.up)))
        guard x1 > x0, y1 > y0 else { return p }
        for y in y0..<y1 { for x in x0..<x1 { p.values[y * width + x] = 1 } }
        return p
    }

    /// Intersection over union of two boxes; 0 when they don't meet.
    static func iou(_ a: LookMasks.Box, _ b: LookMasks.Box) -> Double {
        let w = min(a.x + a.w, b.x + b.w) - max(a.x, b.x), h = min(a.y + a.h, b.y + b.h) - max(a.y, b.y)
        guard w > 0, h > 0 else { return 0 }
        let inter = w * h, uni = a.w * a.h + b.w * b.h - inter
        return uni > 0 ? inter / uni : 0
    }

    // MARK: Arithmetic

    /// Stops from mid-grey of an sRGB-encoded value (0 … 1). Black is held at −10.
    static func stops(encoded v: Double) -> Double {
        let c = min(1, max(0, v))
        let linear = c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        return max(-10, log2(max(linear, 1e-9) / midGrey))
    }

    /// The values of `p` at the fractions `qs` (0 … 1) of its sorted order, over the pixels where
    /// `mask` is at or over `threshold` (all of them without a mask). By histogram, 4096 steps
    /// between the smallest and the largest value. Zeros when nothing is inside.
    static func quantiles(_ p: Plane, inside mask: Plane?, _ qs: [Double], threshold: Float = 0.5) -> [Float] {
        var lo = Float.greatestFiniteMagnitude, hi = -Float.greatestFiniteMagnitude, n = 0
        for i in p.values.indices where mask.map({ $0.values[i] >= threshold }) ?? true {
            let v = p.values[i]
            if v < lo { lo = v }
            if v > hi { hi = v }
            n += 1
        }
        guard n > 0 else { return qs.map { _ in 0 } }
        guard hi > lo else { return qs.map { _ in lo } }
        let bins = 4096, scale = Float(bins - 1) / (hi - lo)
        var hist = [Int](repeating: 0, count: bins)
        for i in p.values.indices where mask.map({ $0.values[i] >= threshold }) ?? true {
            hist[min(bins - 1, max(0, Int((p.values[i] - lo) * scale)))] += 1
        }
        return qs.map { q in
            let target = max(1, Int((min(1, max(0, q)) * Double(n)).rounded(.up)))
            var seen = 0
            for b in 0..<bins {
                seen += hist[b]
                if seen >= target { return lo + (Float(b) + 0.5) / scale }
            }
            return hi
        }
    }

    /// The ISO a TIFF-based RAW (an ARW, a DNG) was shot at, read from its first bytes (`head`):
    /// IFD0's Exif pointer, then PhotographicSensitivity, or the recommended exposure index when
    /// that is saturated at 65535. Nil for anything else.
    static func iso(head d: Data) -> Double? {
        let b = [UInt8](d.prefix(1 << 20))
        guard b.count >= 8 else { return nil }
        let little: Bool
        switch (b[0], b[1]) {
        case (0x49, 0x49): little = true
        case (0x4d, 0x4d): little = false
        default: return nil
        }
        func u16(_ at: Int) -> Int? {
            guard at >= 0, at + 2 <= b.count else { return nil }
            return little ? Int(b[at]) | Int(b[at + 1]) << 8 : Int(b[at]) << 8 | Int(b[at + 1])
        }
        func u32(_ at: Int) -> Int? {
            guard let lo = u16(little ? at : at + 2), let hi = u16(little ? at + 2 : at) else { return nil }
            return hi << 16 | lo
        }
        guard u16(2) == 42, let ifd0 = u32(4) else { return nil }
        /// Tag → (type, count, the value field's offset) for one IFD.
        func entries(_ at: Int) -> [Int: (type: Int, count: Int, field: Int)] {
            guard let n = u16(at), n < 1000 else { return [:] }
            var out: [Int: (Int, Int, Int)] = [:]
            for i in 0..<n {
                let e = at + 2 + i * 12
                guard let tag = u16(e), let type = u16(e + 2), let count = u32(e + 4) else { break }
                out[tag] = (type, count, e + 8)
            }
            return out
        }
        func number(_ e: (type: Int, count: Int, field: Int)?) -> Int? {
            guard let e, e.count >= 1 else { return nil }
            switch e.type {
            case 3: return u16(e.field)                                     // SHORT, in the field
            case 4: return u32(e.field)                                     // LONG, in the field
            default: return nil
            }
        }
        guard let exifAt = number(entries(ifd0)[0x8769]) else { return nil }
        let exif = entries(exifAt)
        if let v = number(exif[0x8827]), v > 0, v < 65535 { return Double(v) }
        if let v = number(exif[0x8832]) ?? number(exif[0x8833]), v > 0 { return Double(v) }
        return number(exif[0x8827]).flatMap { $0 > 0 ? Double($0) : nil }
    }

    static func round2(_ v: Double) -> Double { (v * 100).rounded() / 100 }
    static func round4(_ v: Double) -> Double { (v * 10_000).rounded() / 10_000 }
    private static func round2(_ v: Float) -> Double { round2(Double(v)) }

    // MARK: The answer

    /// One thing in the photo with its numbers: a mask Vision found, an animal or a face.
    struct Thing: Equatable, Sendable, Codable {
        /// The mask's id (`subject`, `person-1`, `object-2`, `sky`, `background`), `animal-1` for
        /// an animal no mask matched, `face-1` for a face.
        var id: String
        /// `subject`, `person`, `object`, `sky`, `background`, `animal` or `face`.
        var kind: String
        /// What Vision names it, when it does: `dog`, `cat`.
        var label: String?
        var box: LookMasks.Box
        var measure: Measure
        var placement: Placement?
        /// Faces: the mask the face belongs to, Vision's capture quality (0 … 1) and how open the
        /// less open eye is (its outline's height over its width: about 0.3 open, under 0.15 shut).
        var of: String?
        var quality: Double?
        var eyes: Double?

        var dictionary: [String: Any] {
            var d = measure.dictionary
            d["id"] = id; d["kind"] = kind
            d["box"] = [round4(box.x), round4(box.y), round4(box.w), round4(box.h)]
            if let label { d["label"] = label }
            if let placement { d.merge(placement.dictionary) { a, _ in a } }
            if let of { d["of"] = of }
            if let quality { d["quality"] = round4(quality) }
            if let eyes { d["eyes"] = round4(eyes) }
            return d
        }
    }

    /// Everything measured in one photo (`lumina.signals`).
    struct Signals: Equatable, Sendable, Codable {
        /// Bumped when a number's meaning changes, so stored signals are not compared across it.
        static let version = 3
        var size: [Int]
        var frame: Measure
        var grid: [Double?], columns: Int, rows: Int
        var things: [Thing]
        /// The thing holding most of the frame's crisp detail (people, objects, animals, the sky
        /// or the background; never `subject`, which repeats one of them, or a face).
        var focusOn: String?
        /// The shares of the sensor with red, green and blue clipped, when the RAW was read.
        var sensor: [Double]?
        /// The ISO it was shot at (EXIF), when the file says.
        var iso: Double?

        /// Stops the frame wants brightened (negative: darkened), `LookSignals.lift`.
        var lift: Double { LookSignals.lift(frame) }
        /// The ISO the shadows will look like once lifted: `iso` × 2^lift, for a lift over 0.
        var liftIso: Double? { iso.map { $0 * pow(2, max(0, lift)) } }

        var dictionary: [String: Any] {
            var d: [String: Any] = ["v": Self.version, "size": size, "frame": frame.dictionary,
                                    "grid": ["columns": columns, "rows": rows, "sharp": grid.map { $0.map { $0 as Any } ?? NSNull() }],
                                    "things": things.map(\.dictionary)]
            if let focusOn { d["focusOn"] = focusOn }
            if let sensor, sensor.count == 3 { d["sensor"] = ["red": round4(sensor[0]), "green": round4(sensor[1]), "blue": round4(sensor[2])] }
            d["lift"] = round2(lift)
            if let iso { d["iso"] = iso.rounded() }
            if let liftIso { d["liftIso"] = liftIso.rounded() }
            return d
        }
    }

    /// Stops a region wants brightened to look right (negative: darkened), from its `headroom`
    /// and `exposure`: see `liftHead`.
    static func lift(_ m: Measure) -> Double {
        liftHead * max(0, m.headroom - liftRoom) + liftDark * max(0, liftMid - m.exposure) + liftBase
    }

    /// The thing most of the crisp detail is in: the largest `peak` among the things that divide
    /// the frame up, nil when none holds any.
    static func focusOn(_ things: [Thing]) -> String? {
        things.filter { $0.kind != "subject" && $0.kind != "face" && ($0.measure.peak ?? 0) > 0 }
            .max { ($0.measure.peak ?? 0) < ($1.measure.peak ?? 0) }?.id
    }
}
