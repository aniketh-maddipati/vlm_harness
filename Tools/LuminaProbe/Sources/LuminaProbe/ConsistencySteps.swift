import AppKit
import CoreImage
import ImageIO

/// Canvas vs export consistency (`probe.sh consistency`): is the picture on the Edit canvas the
/// picture that gets exported? `editParity` compares the two at the same size, with the same
/// decoder, for one look. This step compares what the canvas shows (the canvas tier's decoder,
/// developed at canvas size, the look applied to the cached base) with what Export writes (the
/// pinned decoder at full size through `SetsLookExport`), scaled down to the canvas, for every
/// stage of the look on several photos. Per photo and look, ΔE2000 for four pairs:
///
/// - `full`:     canvas vs the full-size export scaled to the canvas (what the user would notice);
/// - `sameSize`: canvas vs an export rendered at canvas size (the control `editParity` runs);
/// - `decoder`:  a canvas developed with the previous decoder version vs the full-size export with
///               the newest (what a canvas on RAW 8 and an export on RAW 9 would cost), on the
///               neutral look and the combos only;
/// - `drag`:     the quarter-size drag preview scaled up vs the canvas at rest (how much the
///               picture changes when the thumb is released).
@MainActor
enum ConsistencySteps {
    /// Every stage alone at a moderate and a strong value, geometry, and two realistic combos.
    static let defaultLooks: [(name: String, look: String)] = [
        ("neutral", ""),
        ("ev +1", "ev:+1.00"), ("ev -1", "ev:-1.00"),
        ("wb warm", "wb:7500/+10"), ("wb cool", "wb:3800/-10"),
        ("contrast +40", "con:+40"), ("contrast -40", "con:-40"),
        ("highlights -60", "hl:-60"), ("highlights +40", "hl:+40"),
        ("shadows +60", "sh:+60"), ("shadows -40", "sh:-40"),
        ("whites +40", "wh:+40"), ("blacks -40", "bl:-40"), ("blacks +40", "bl:+40"),
        ("vibrance +50", "vib:+50"), ("saturation +40", "sat:+40"), ("saturation -40", "sat:-40"),
        ("clarity +50", "clr:+50"), ("clarity -50", "clr:-50"),
        ("sharpen 80", "shp:80"), ("sharpen 150", "shp:150"),
        ("vignette -50", "vig:-50"), ("vignette +50", "vig:+50"),
        ("noise reduction 50", "nr:50"),
        ("black and white", "bw:1"),
        ("grade split", "grade.sh.h:210 grade.sh.s:40 grade.hi.h:40 grade.hi.s:40"), ("grade midtones", "grade.mid.h:120 grade.mid.s:50 grade.mid.l:+20"),
        ("grade relative + lift", "grade.sh.h:200 grade.sh.s:60 grade.hi.h:40 grade.hi.s:50 grade.rel:1 grade.lift:15"),
        ("crop", "crop:0.1,0.1,0.6,0.6"), ("crop + straighten", "crop:0.1,0.1,0.8,0.8/3"),
        ("combo portrait", "ev:+0.70 con:+20 hl:-40 sh:+30 clr:+20 shp:60 vig:-20"),
        ("combo evening", "ev:-0.50 wb:6500/+5 con:+10 wh:+20 bl:-10 vib:+20 nr:30"),
    ]

    struct Row: Encodable { let photo: String; let look: String; let pair: String; let median: Double; let mean: Double; let p95: Double; let max: Double; let pixels: Int }

    static func run(host: ProbeHost, _ s: [String: Any], folder: URL, outDir: URL) async throws -> EditSteps.Outcome {
        guard let bridge = host.bridge, let canvas = bridge.canvas else { throw ProbeError("editConsistency needs app mode") }
        let fm = FileManager.default
        let all = try fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension.lowercased() == "arw" && !$0.lastPathComponent.hasPrefix("._") }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
        guard !all.isEmpty else { throw ProbeError("no ARWs in \(folder.path)") }
        // Distinct photos only (fixture folders repeat a few files under many names: same size, same
        // bytes), spread over the folder so they differ in light and lens.
        var sizes: Set<Int> = []
        let distinct = all.filter { sizes.insert((try? $0.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0).inserted }
        let count = min(distinct.count, s["count"] as? Int ?? 12)
        var raws: [URL] = []
        for i in 0..<count {
            let at: Int = i * distinct.count / count + distinct.count / (2 * count)
            raws.append(distinct[min(distinct.count - 1, at)])
        }
        let names: [String] = raws.map { $0.lastPathComponent }
        var size = CGSize(width: 1760, height: 1280)
        if let c = s["canvas"] as? [Double], c.count == 2 { size = CGSize(width: c[0], height: c[1]) }
        let step = max(1, s["sampleStep"] as? Int ?? 2)
        var looks: [(name: String, look: String)] = defaultLooks
        if let given = s["looks"] as? [[String: String]] {
            looks = []
            for d in given { if let l = d["look"] { looks.append((name: d["name"] ?? l, look: l)) } }
        }
        let pipe = canvas.pipeline
        let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
        var o = EditSteps.Outcome(note: "")
        guard !LookPipeline.supportedDecoderVersions(url: raws[0]).isEmpty else {
            o.note = "\(raws[0].lastPathComponent) is not a RAW Core Image reads (synthetic fixture?): consistency needs real ARWs"
            return o
        }
        var rows: [Row] = []
        var decoders: [String: [String: Int]] = [:]
        let bases = LookBases(pipeline: pipe, byteCap: 800 << 20, maxPhotos: 2)
        var info: [String: LookDecoderInfo] = [:]          // per body, measured once

        func cg(_ img: CIImage) -> CGImage? { pipe.context.createCGImage(pipe.output(img), from: img.extent.integral, format: .RGBA8, colorSpace: srgb) }
        func decode(_ data: Data) -> CGImage? { CGImageSourceCreateWithData(data as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) } }
        /// An export scaled to the canvas picture's size with the pipeline's own Lanczos.
        func scaled(_ full: CGImage, to target: CGImage) -> CGImage? {
            let img = LookPipeline.scaled(LookPipeline.atOrigin(CIImage(cgImage: full)), longEdge: max(target.width, target.height))
            return pipe.context.createCGImage(img, from: img.extent.integral, format: .RGBA8, colorSpace: srgb)
        }

        for url in raws {
            let name = url.lastPathComponent, rel = folder.lastPathComponent + "/" + name
            let model = cameraModel(url) ?? "?"
            if info[model] == nil { info[model] = LookDecoderProbe.probe(url: url, rules: pipe.rules) }
            let body = info[model]!
            let pinned = body.newest
            let canvasDecoder = LookRawPolicy.version(for: .canvas, body: body, pinned: pinned)
            let exportDecoder = LookRawPolicy.version(for: .export, body: body, pinned: pinned)
            let older = pinned.flatMap { LookRawPolicy.fallback(after: $0, supported: body.supported) }
            decoders[name] = ["canvas": canvasDecoder ?? 0, "export": exportDecoder ?? 0, "older": older ?? 0]
            // A look with `mask:` tokens (Edit's Masks, prompt 14): the photo's masks found once, as the app finds
            // them (Vision on the embedded preview at SetsMasks.pixels), and the same finding given to the canvas
            // render and to the export, as the app's cache gives it to both.
            var found: [LookMasks.Found]? = nil
            if looks.contains(where: { (try? Look.parse($0.look))?.locals.isEmpty == false }) {
                let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: SetsMasks.pixels]
                found = CGImageSourceCreateWithURL(url as CFURL, nil).flatMap { CGImageSourceCreateThumbnailAtIndex($0, 0, opts as CFDictionary) }.flatMap { SetsMasks.masks($0) } ?? []
                o.note += "\(name): masks \((found ?? []).map(\.id).joined(separator: ",")) · "
            }
            for (lookName, text) in looks {
                do {
                    let look = try Look.parse(text)
                    let key = LookBases.Key(rel: rel, decoder: canvasDecoder, look: look, canvas: size)
                    let e = try bases.build(key, url: url, look: look, preview: nil)
                    let masked = look.locals.isEmpty ? nil : found
                    // A mask the photo does not have renders as the look without it: measured anyway, labelled.
                    if let masked, look.locals.contains(where: { l in !masked.contains { $0.id == l.mask } }) { o.note += "\(name) · \(lookName): a mask not found · " }
                    func dev(_ img: CIImage) -> LookPipeline.Developed {
                        let d = LookPipeline.Developed(image: img, asShot: e.asShot, anchor: e.anchor, style: e.style, linear: e.linear)
                        return masked.map { d.withMasks($0, key: LookPipeline.PhotoMasks.key(rel: rel, $0)) } ?? d
                    }
                    guard let shown = cg(pipe.apply(look, to: dev(e.base), crop: false)) else { throw ProbeError("canvas render failed") }
                    if masked != nil {
                        var bare = look; bare.locals = []
                        if let without = cg(pipe.apply(bare, to: dev(e.base), crop: false)) {
                            let de = stats(shown, without, step: step)
                            rows.append(Row(photo: name, look: lookName, pair: "maskEffect", median: de.median, mean: de.mean, p95: de.p95, max: de.max, pixels: de.pixels))
                        }
                    }
                    func add(_ pair: String, _ other: CGImage?) {
                        guard let other else { o.failures.append("editConsistency: \(name) · \(lookName) · \(pair): render failed"); return }
                        if abs(shown.width - other.width) > 2 || abs(shown.height - other.height) > 2 {
                            o.failures.append("editConsistency: \(name) · \(lookName) · \(pair): sizes differ \(shown.width)×\(shown.height) vs \(other.width)×\(other.height)")
                        }
                        let de = stats(shown, other, step: step)
                        rows.append(Row(photo: name, look: lookName, pair: pair, median: de.median, mean: de.mean, p95: de.p95, max: de.max, pixels: de.pixels))
                    }
                    // What Export writes: the pinned decoder at full size, scaled to the canvas picture.
                    let (fullData, _) = try SetsLookExport.render(raw: url, look: text, px: nil, format: "png", decoder: exportDecoder, masks: masked ?? [])
                    let full = decode(fullData)
                    add("full", full.flatMap { scaled($0, to: shown) })
                    // The control: the export graph at the canvas picture's size, the canvas's decoder.
                    // (Not for a crop: the export's `px` is the uncropped long edge, so the sizes can't be made equal.)
                    if look.crop == nil {
                        let (sameData, _) = try SetsLookExport.render(raw: url, look: text, px: max(shown.width, shown.height), format: "png", decoder: canvasDecoder, masks: masked ?? [])
                        add("sameSize", decode(sameData))
                    }
                    // The drag preview (a quarter on each edge), shown stretched over the canvas.
                    if let small = cg(pipe.apply(look, to: dev(e.small), crop: false)) {
                        let up = CIImage(cgImage: small).transformed(by: CGAffineTransform(scaleX: CGFloat(shown.width) / CGFloat(small.width), y: CGFloat(shown.height) / CGFloat(small.height)))
                        add("drag", pipe.context.createCGImage(up, from: CGRect(x: 0, y: 0, width: shown.width, height: shown.height), format: .RGBA8, colorSpace: srgb))
                    }
                    // A canvas one decoder version behind the export (RAW 8 canvas, RAW 9 export, rehearsed with what this Mac has).
                    if let older, older != exportDecoder, lookName == "neutral" || lookName.hasPrefix("combo"), let full {
                        let k2 = LookBases.Key(rel: rel, decoder: older, look: look, canvas: size)
                        let e2 = try bases.build(k2, url: url, look: look, preview: nil)
                        if let behind = cg(pipe.apply(look, to: LookPipeline.Developed(image: e2.base, asShot: e2.asShot, anchor: e2.anchor, style: e2.style, linear: e2.linear), crop: false)), let exp = scaled(full, to: behind) {
                            let de = stats(behind, exp, step: step)
                            rows.append(Row(photo: name, look: lookName, pair: "decoder", median: de.median, mean: de.mean, p95: de.p95, max: de.max, pixels: de.pixels))
                        }
                    }
                } catch {
                    o.failures.append("editConsistency: \(name) · \(lookName): \(error)")
                }
            }
            bases.forget(rel: rel)
            await Task.yield()
        }

        // Per look and pair: the median over photos of the per-photo median and p95, and the worst photo.
        func agg(_ r: [Row]) -> [String: Double] {
            let m = r.map(\.median).sorted(), p = r.map(\.p95).sorted()
            guard !m.isEmpty else { return [:] }
            return ["median": m[m.count / 2], "worstMedian": m.last!, "p95": p[p.count / 2], "worstP95": p.last!, "photos": Double(m.count)]
        }
        var summary: [[String: Any]] = []
        for (lookName, text) in looks {
            var entry: [String: Any] = ["look": lookName, "string": text]
            for pair in ["full", "sameSize", "drag", "decoder"] {
                let a: [String: Double] = agg(rows.filter { $0.look == lookName && $0.pair == pair })
                if !a.isEmpty { entry[pair] = a }
            }
            summary.append(entry)
        }
        let pairs: [String] = ["full", "sameSize", "drag", "decoder"]
        var overall: [String: [String: Double]] = [:]
        for pair in pairs { overall[pair] = agg(rows.filter { $0.pair == pair }) }
        let canvasPx: [Int] = [Int(size.width), Int(size.height)]
        let rowsJSON: Any = (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(rows))) ?? [Any]()
        var report: [String: Any] = [:]
        report["folder"] = folder.path
        report["photos"] = names
        report["canvas"] = canvasPx
        report["sampleStep"] = step
        report["decoders"] = decoders
        report["os"] = ProcessInfo.processInfo.operatingSystemVersionString
        report["summary"] = summary
        report["overall"] = overall
        report["rows"] = rowsJSON
        try JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys]).write(to: outDir.appendingPathComponent("consistency.json"))

        // Gates, when the scenario sets them: the worst photo of any look, canvas vs full-size export.
        let full = rows.filter { $0.pair == "full" }
        if EditSteps.gate, let cap = s["maxMedianDE"] as? Double {
            for r in full where r.median > cap { o.failures.append(String(format: "editConsistency: %@ · %@: ΔE median %.2f > %.2f", r.photo, r.look, r.median, cap)) }
        }
        if EditSteps.gate, let cap = s["maxP95DE"] as? Double {
            for r in full where r.p95 > cap { o.failures.append(String(format: "editConsistency: %@ · %@: ΔE p95 %.2f > %.2f", r.photo, r.look, r.p95, cap)) }
        }
        var used: Set<String> = []
        for d in decoders.values { used.insert("canvas raw \(d["canvas"] ?? 0), export raw \(d["export"] ?? 0)") }
        let usedText: String = used.sorted().joined(separator: "; ")
        var lines: [String] = ["\(raws.count) photos × \(looks.count) looks at \(canvasPx[0])×\(canvasPx[1]) · decoders \(usedText)"]
        for pair in pairs {
            guard let a = overall[pair], !a.isEmpty else { continue }
            let med: Double = a["median"] ?? 0, wm: Double = a["worstMedian"] ?? 0, p: Double = a["p95"] ?? 0, wp: Double = a["worstP95"] ?? 0
            lines.append(String(format: "%@: ΔE median %.2f (worst photo·look %.2f) · p95 %.2f (worst %.2f)", pair, med, wm, p, wp))
        }
        var worst: [(look: String, median: Double, p95: Double)] = []
        for e in summary {
            guard let f = e["full"] as? [String: Double] else { continue }
            worst.append((look: e["look"] as? String ?? "", median: f["median"] ?? 0, p95: f["p95"] ?? 0))
        }
        worst.sort { $0.p95 > $1.p95 }
        var worstText: [String] = []
        for w in worst.prefix(6) { worstText.append(String(format: "%@ %.2f / p95 %.2f", w.look, w.median, w.p95)) }
        lines.append("largest canvas-vs-export differences (median over photos): " + worstText.joined(separator: " · "))
        let maskNote = o.note
        o.note = "\n  " + lines.joined(separator: "\n  ") + (maskNote.isEmpty ? "" : "\n  masks: " + maskNote)
        return o
    }

    /// The body, from the file's TIFF tags: the decoder map is per body.
    static func cameraModel(_ url: URL) -> String? {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
              let tiff = props[kCGImagePropertyTIFFDictionary] as? [CFString: Any] else { return nil }
        return tiff[kCGImagePropertyTIFFModel] as? String
    }

    /// CIEDE2000 over the common area on a grid of every `step`-th pixel (the full grid at step 1).
    static func stats(_ a: CGImage, _ b: CGImage, step: Int) -> LookParity.DE {
        let w = min(a.width, b.width), h = min(a.height, b.height)
        guard w > 0, h > 0, let ca = a.cropping(to: CGRect(x: 0, y: 0, width: w, height: h)), let cb = b.cropping(to: CGRect(x: 0, y: 0, width: w, height: h)) else {
            return LookParity.DE(mean: 100, median: 100, p95: 100, max: 100, pixels: 0)
        }
        let pa = Pixels.rgba(ca), pb = Pixels.rgba(cb)
        var d: [Double] = []
        d.reserveCapacity((w / step + 1) * (h / step + 1))
        var y = 0
        while y < h {
            var x = 0
            while x < w {
                let i = (y * w + x) * 4
                if i + 3 < pa.count, i + 3 < pb.count {
                    d.append(LookParity.de2000(LookParity.lab(pa[i], pa[i + 1], pa[i + 2]), LookParity.lab(pb[i], pb[i + 1], pb[i + 2])))
                }
                x += step
            }
            y += step
        }
        guard !d.isEmpty else { return LookParity.DE(mean: 100, median: 100, p95: 100, max: 100, pixels: 0) }
        d.sort()
        return LookParity.DE(mean: d.reduce(0, +) / Double(d.count), median: d[d.count / 2], p95: d[Int(Double(d.count - 1) * 0.95)], max: d.last ?? 0, pixels: d.count)
    }
}
