import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Which of a frame's layers a word names ("the plant", "the trash can"), for the Skim Viewer's ask line
/// (`lumina.video.layerNames`, the bridge's `skimLayerNames`). Each layer the finder listed for the frame
/// (SkimLayerFinder) is cut out of it, its box with a margin and everything that is not the layer grey, and read by the
/// ask line's own image match: SigLIP 2 as the two Core ML models in the bundle (SetsAskMatch), against the word. On
/// the Mac; nothing is kept but each layer's vector in memory, for as many frames as the finder holds. A build without
/// the models (Lumina Skim) answers "no" and the page asks which layer, as it did. The choice among the layers is
/// `SkimLayers.named`; docs/masking/OUTLINING.md "Names" has what was measured.
enum SkimLayerNames {
    /// Words one call may bring, and a word's longest form.
    static let words = 4, letters = 40
    /// The margin around a layer's box, as a share of the box's longer edge.
    static let pad = 0.15

    /// A word as the page may send it: letters, digits, spaces and hyphens, lower case, 1 … `letters` long; else nil.
    static func word(_ any: Any?) -> String? {
        guard let s = (any as? String)?.lowercased().trimmingCharacters(in: .whitespaces), !s.isEmpty, s.count <= letters,
              s.unicodeScalars.allSatisfy({ CharacterSet.lowercaseLetters.contains($0) || CharacterSet.decimalDigits.contains($0) || $0 == " " || $0 == "-" }) else { return nil }
        return s
    }

    static func none(_ state: String) -> [String: Any] { ["state": state, "words": [String: Any]()] }

    /// `{state, words: {word: {ids: [layer ids, the pick first], p}}}`. state "run": the frame's layers are still being
    /// found (ask again); "gone": the frame was never searched; "no": no models, or nothing to read. A word no layer
    /// is has `ids: []`.
    static func names(key: String, frame: Any?, words: [String], match: SetsAskMatch) async -> [String: Any] {
        let (state, layers) = await SkimLayerFinder.found(key: key)
        guard state == "done" else { return none(state == "run" ? "run" : state == "gone" ? "gone" : "no") }
        guard !layers.isEmpty, !words.isEmpty else { return none("no") }
        var vecs = await Session.shared.vectors(key)
        let missing = layers.filter { vecs[tag($0)] == nil }
        if !missing.isEmpty {
            guard let cg = SetsMasks.image(frame: frame) else { return none("gone") }
            let cuts = missing.map { cut(cg, $0) }
            guard let got = await match.vectors(jpegs: cuts.compactMap { $0 }) else { return none("no") }
            var k = 0
            for (l, c) in zip(missing, cuts) where c != nil { if k < got.count, let v = got[k] { vecs[tag(l)] = v }; k += 1 }
            await Session.shared.keep(key, vecs)
        }
        guard let t = await match.vectors(texts: words) else { return none("no") }
        let held = holds(layers)
        var out: [String: Any] = [:]
        for (w, tv) in zip(words, t.vectors) {
            let p: [Double] = layers.map { l in
                guard let v = vecs[tag(l)], v.count == tv.count else { return 0 }
                var dot: Float = 0
                for i in v.indices { dot += v[i] * tv[i] }
                return 1 / (1 + exp(-(t.scale * Double(dot) + t.bias)))
            }
            let order = SkimLayers.named(p, areas: layers.map(\.area), holds: held, skip: layers.map { $0.kind == .person })
            out[w] = ["ids": order.map { layers[$0].id }, "p": order.first.map { (p[$0] * 10_000).rounded() / 10_000 } ?? 0] as [String: Any]
        }
        return ["state": "done", "words": out]
    }

    /// A layer's name among a frame's vectors: its id and where it is, so a frame searched again (ids start over) reads anew.
    static func tag(_ l: LookMasks.Found) -> String { "\(l.id)|\(l.area)|\(l.box.x)|\(l.box.y)|\(l.box.w)|\(l.box.h)" }

    /// For each layer, the layers that lie inside it (nearly all of the smaller one), from their outlines drawn small.
    static func holds(_ layers: [LookMasks.Found]) -> [[Int]] {
        let w = SkimLayers.side, h = SkimLayers.side
        let on: [[Bool]] = layers.map { LookMasks.raster($0.outline, width: w, height: h, samples: 2).values.map { $0 >= 0.5 } }
        let n = on.map { $0.lazy.filter { $0 }.count }
        return layers.indices.map { i in
            layers.indices.filter { j in
                guard j != i, n[j] > 0, n[j] < n[i] else { return false }
                var both = 0
                for k in 0..<(w * h) where on[j][k] && on[i][k] { both += 1 }
                return Double(both) >= SkimLayers.namedInside * Double(n[j])
            }
        }
    }

    /// One layer cut from the frame as a PNG: its box with `pad` around it, what is not the layer grey.
    static func cut(_ cg: CGImage, _ layer: LookMasks.Found) -> Data? {
        let w = cg.width, h = cg.height
        let bx = layer.box.x * Double(w), by = layer.box.y * Double(h), bw = layer.box.w * Double(w), bh = layer.box.h * Double(h)
        let p = max(bw, bh) * pad
        let x0 = max(0, Int((bx - p).rounded(.down))), y0 = max(0, Int((by - p).rounded(.down)))
        let x1 = min(w, Int((bx + bw + p).rounded(.up))), y1 = min(h, Int((by + bh + p).rounded(.up))), cw = x1 - x0, ch = y1 - y0
        guard cw > 1, ch > 1, let ctx = CGContext(data: nil, width: cw, height: ch, bitsPerComponent: 8, bytesPerRow: cw * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                                 bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        // The frame moved so the cut is what the bitmap holds (Core Graphics counts up from the bottom).
        ctx.draw(cg, in: CGRect(x: -x0, y: -(h - y1), width: w, height: h))
        guard let data = ctx.data else { return nil }
        // The layer drawn at the cut's own size: its outline in the cut's fractions.
        let loops = layer.outline.map { $0.map { LookMasks.Point(x: ($0.x * Double(w) - Double(x0)) / Double(cw), y: ($0.y * Double(h) - Double(y0)) / Double(ch)) } }
        let m = LookMasks.raster(loops, width: cw, height: ch, samples: 2)
        let px = data.assumingMemoryBound(to: UInt8.self), row = ctx.bytesPerRow
        for y in 0..<ch { for x in 0..<cw where m.values[y * cw + x] < 0.5 { let o = y * row + x * 4; px[o] = 128; px[o + 1] = 128; px[o + 2] = 128 } }
        guard let img = ctx.makeImage() else { return nil }
        let out = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(out, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dst, img, nil)
        return CGImageDestinationFinalize(dst) ? out as Data : nil
    }

    /// Each layer's vector, per frame: the frames the finder holds, the oldest dropped first.
    actor Session {
        static let shared = Session()
        private var held: [String: [String: [Float]]] = [:]
        private var order: [String] = []

        func vectors(_ key: String) -> [String: [Float]] { held[key] ?? [:] }
        func keep(_ key: String, _ v: [String: [Float]]) {
            held[key] = v
            order.removeAll { $0 == key }; order.append(key)
            while order.count > SkimLayers.frames { held[order.removeFirst()] = nil }
        }
    }
}
