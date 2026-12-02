#if DEBUG
import Foundation
import ImageIO

// Wide search for the ask line (Debug builds only; Release has no such ops and no networking code).
// Any wording of what the photos show ("buildings lit up at night", "the Bund") is matched against one
// embedding per photo from SigLIP 2 base (Apache-2.0), served on the Mac's loopback by
// Tools/vision-router/siglip_server.py (127.0.0.1:1236, the model from the local Hugging Face cache),
// the way the 4B runs in LM Studio. The index is built in the background per shoot and kept with it
// (`siglip.json`, never beside the photos); a match is the dot products here, the model's own
// probability sigmoid(scale · cos + bias), with a cut relative to the best photo. Measured in
// Tools/vision-router/REPORT.md (SigLIP 2 sections): 13 ms a photo, 1.5 KB a photo, 7 ms a phrase.
nonisolated final class SetsAskSiglip: @unchecked Sendable {
    static let base = URL(string: "http://127.0.0.1:1236")!
    /// The preview edge sent to the model. It reads 224 px, but its own resize from 384 px changes the
    /// embedding (median cosine 0.95 to the research index, Kyoto Tower lost); 768 px gives 0.998.
    static let pixels = 768
    static let batch = 16
    /// Defaults agreed with loose-phrasing (shared notes ask-plan-format.md): the cut is rel × the best
    /// photo's probability, never under `floor`; 0.1 is the owner's "show more, I'll remove some".
    static let rel = 0.1, floor = 0.003, strong = 0.1
    /// A word is found only when its best photo scores at least this, whatever the 4B says: the word's floor. On the 96
    /// phrasings (2026-12-02) it lets 4 of 61 junk phrasings through instead of 7, 0 of 6 absent things instead of 1,
    /// and every real one the 4B found (18 of 27); "motorcycle" on a card with none says 0 instead of its nearest photos.
    static let found = 0.008
    /// Vision labels a thing word may mean, kept narrow (a word alone means its own label): "river" is not any water,
    /// "car" is not every vehicle. From the thing-word eval (Tools/vision-router/thing_eval.py, 2026-12-02).
    static let labelsFor: [String: [String]] = [
        "car": ["automobile", "car"], "automobile": ["automobile", "car"], "motorcycle": ["motorcycle", "moped"], "scooter": ["scooter", "moped"],
        "vehicle": ["vehicle", "automobile", "car", "bus", "truck", "motorcycle", "bicycle", "scooter", "train"], "tower": ["tower", "clock tower"],
        "food": ["food", "dish", "meal"], "bike": ["bicycle"], "motorbike": ["motorcycle", "moped", "scooter"]]
    /// The labels a content phrase asks for: its own words (singular and as written) and what `labelsFor` adds.
    static func labels(for content: String) -> Set<String> {
        let c = content.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
        let one = c.count > 3 && c.hasSuffix("s") && !c.hasSuffix("ss") ? String(c.dropLast()) : c
        return Set([c, one] + (labelsFor[one] ?? labelsFor[c] ?? []))
    }
    /// What the 4B index may call a thing instead: a word of the phrase is covered by itself or one of these in the index's
    /// words and Vision's labels, never as a look for SigLIP (a look that scores higher than the phrase moves the cut: "food"
    /// as "noodles" lost half its photos). Only what the thing-word eval showed helps (Tools/vision-router/ask_recall.mjs,
    /// 2026-12-02): boats +2 of 19, scooters +1 of 2, statues +3 of 22, automobiles +11 of 58; sunrise / haze and food gained
    /// nothing and are left out.
    static let alsoCalled: [String: [String]] = [
        "boat": ["ship", "ferry"], "ship": ["boat"], "scooter": ["moped", "motorbike", "motorcycle"], "moped": ["scooter"],
        "motorbike": ["motorcycle", "scooter"], "statue": ["sculpture"], "sculpture": ["statue"], "car": ["automobile"], "automobile": ["car"],
        "bike": ["bicycle"], "bicycle": ["bike"]]
    /// Each word of `want` with what it may be called, itself first.
    static func alsoCalled(_ want: Set<String>) -> [String: Set<String>] {
        var out: [String: Set<String>] = [:]
        for w in want { out[w] = Set([w] + (alsoCalled[w] ?? []).flatMap { words($0) }) }
        return out
    }

    /// The found test: the `checkTop` best photos go to the 4B, `checkLanes` at a time, and the answers in by `checkWait` count
    /// (8 s; a check takes about 1 s with the model to itself, 4 s with four in flight). A vision model busy with something
    /// else (an index fill, another app) must not hold the ask: at the cap the rest are cancelled and what answered decides.
    static let checkTop = 10, checkLanes = 4
    static let checkWait: UInt64 = 8_000_000_000
    /// True for the first caller only: the found test's answer or its timeout, whichever comes first.
    final class Once: @unchecked Sendable {
        private let lock = NSLock(); private var done = false
        func take() -> Bool { lock.withLock { if done { return false }; done = true; return true } }
    }
    /// The answers so far, by photo, and the next photo to ask about.
    final class Answers: @unchecked Sendable {
        private let lock = NSLock(); private var seen: [String: String] = [:]; private var at = 0; private let list: [SetsIngest.Preview]
        init(_ l: [SetsIngest.Preview]) { list = l }
        func next() -> SetsIngest.Preview? { lock.withLock { guard at < list.count else { return nil }; at += 1; return list[at - 1] } }
        func put(_ rel: String, _ s: String) { lock.withLock { seen[rel] = s } }
        var all: [String: String] { lock.withLock { seen } }
    }

    /// The 4B's answer ("yes", "no", "can't tell") per photo of `top` that answered within `checkWait`; empty when no
    /// model answered in time (the word gate decides then, as with no model).
    static func check(_ top: [SetsIngest.Preview], _ content: String, model: SetsAskModel, ingest: SetsIngest) async -> [String: String] {
        guard !top.isEmpty else { return [:] }
        let box = Answers(top)
        return await withCheckedContinuation { (c: CheckedContinuation<[String: String], Never>) in
            let once = Once()
            let work = Task {
                await withTaskGroup(of: Void.self) { g in
                    for _ in 0..<min(checkLanes, top.count) {
                        g.addTask {
                            while !Task.isCancelled, let p = box.next() {
                                guard let j = try? ingest.preview(p), let s = await model.locate(jpeg: j, thing: content)?["seen"] as? String else { continue }
                                box.put(p.rel, s)
                            }
                        }
                    }
                }
                if once.take() { c.resume(returning: box.all) }
            }
            Task { try? await Task.sleep(nanoseconds: checkWait); if once.take() { work.cancel(); c.resume(returning: box.all) } }
        }
    }

    struct Kept: Codable {
        struct Photo: Codable { var p: String, o: Int, l: Int, r: Int; var v: String }   // v: base64 Float16 × dim
        var model: String
        var dim: Int
        var photos: [Photo]
    }

    static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 30
        c.timeoutIntervalForResource = 60
        c.waitsForConnectivity = false
        c.urlCache = nil
        c.httpCookieStorage = nil
        c.connectionProxyDictionary = [:]
        return URLSession(configuration: c)
    }()

    private let ingest: SetsIngest
    private let lock = NSLock()
    private var vecs: [SetsIngest.Preview: [Float]] = [:]
    private var model = ""
    private var dim = 0
    private var filling = 0
    private(set) var running = 0
    /// The server answered nothing on the last try (not started): the fill stops until asked again.
    private(set) var noModel = false

    init(ingest: SetsIngest) { self.ingest = ingest }

    func seed(_ data: Data) {
        guard let k = try? JSONDecoder().decode(Kept.self, from: data), k.dim > 0 else { return }
        lock.withLock {
            guard model.isEmpty || model == k.model else { return }
            model = k.model; dim = k.dim
            for x in k.photos {
                guard let d = Data(base64Encoded: x.v), d.count == k.dim * 2 else { continue }
                let p = SetsIngest.Preview(rel: x.p, offset: x.o, length: x.l, orientation: x.r)
                if vecs[p] == nil { vecs[p] = Self.floats(d) }
            }
        }
    }

    func indexed(_ items: [SetsIngest.Preview]) -> Int { lock.withLock { items.filter { vecs[$0] != nil }.count } }
    var modelName: String { lock.withLock { model } }

    func kept(_ items: [SetsIngest.Preview]) -> Data? {
        let (m, d, list): (String, Int, [Kept.Photo]) = lock.withLock {
            (model, dim, items.compactMap { p in vecs[p].map { Kept.Photo(p: p.rel, o: p.offset, l: p.length, r: p.orientation, v: Self.halves($0).base64EncodedString()) } })
        }
        return m.isEmpty ? nil : try? JSONEncoder().encode(Kept(model: m, dim: d, photos: list))
    }

    /// Embeds every photo of `items` not held yet, `batch` at a time, one request in flight; `save`
    /// every 64 photos and at the end. One fill at a time: a new call takes over from the last.
    func fill(_ items: [SetsIngest.Preview], save: @escaping @Sendable () -> Void) {
        let (todo, turn): ([SetsIngest.Preview], Int) = lock.withLock { filling += 1; noModel = false; return (items.filter { vecs[$0] == nil }, filling) }
        guard !todo.isEmpty else { return }
        Task.detached(priority: .utility) { [weak self] in
            guard let self else { return }
            self.lock.withLock { self.running += 1 }
            defer { self.lock.withLock { self.running -= 1 } }
            guard let h = await Self.health() else { self.lock.withLock { self.noModel = true }; return }
            let fresh = self.lock.withLock { () -> Bool in
                if self.model != h.model { self.vecs = [:]; self.model = h.model; self.dim = h.dim; return true }
                return false
            }
            let list = fresh ? items : todo
            var since = 0, at = 0
            while at < list.count {
                guard self.lock.withLock({ self.filling == turn }) else { break }
                let chunk = list[at..<min(at + Self.batch, list.count)]; at += chunk.count
                var ps: [SetsIngest.Preview] = [], imgs: [String] = []
                for p in chunk where !self.ingest.isGone(p.rel) {
                    guard let j = try? self.ingest.preview(p), let s = Self.small(jpeg: j) else { continue }
                    ps.append(p); imgs.append(s.base64EncodedString())
                }
                guard !imgs.isEmpty else { continue }
                guard let e = await Self.post("image", ["images": imgs]), let emb = e["emb"] as? [[Double]], emb.count == ps.count else {
                    self.lock.withLock { self.noModel = true }; break
                }
                self.lock.withLock { for (p, v) in zip(ps, emb) where v.count == self.dim { self.vecs[p] = v.map(Float.init) } }
                since += ps.count
                if since >= 64 { since = 0; save() }
            }
            if since > 0 { save() }
        }
    }

    /// The probability per photo that it shows `texts` (the max over them); nil when the server
    /// doesn't answer or nothing of `items` is indexed.
    func scores(_ texts: [String], _ items: [SetsIngest.Preview]) async -> [SetsIngest.Preview: Double]? {
        let qs = texts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty && $0.count <= 400 }
        guard !qs.isEmpty, let r = await Self.post("text", ["texts": Array(qs.prefix(8))]), let emb = r["emb"] as? [[Double]],
              let scale = r["scale"] as? Double, let bias = r["bias"] as? Double else { return nil }
        let held: [(SetsIngest.Preview, [Float])] = lock.withLock { items.compactMap { p in vecs[p].map { (p, $0) } } }
        guard !held.isEmpty else { return nil }
        let ts = emb.map { $0.map(Float.init) }
        var out: [SetsIngest.Preview: Double] = [:]
        for (p, v) in held {
            var best = -Double.infinity
            for t in ts where t.count == v.count {
                var dot: Float = 0
                for i in 0..<v.count { dot += v[i] * t[i] }
                best = max(best, 1 / (1 + exp(-(scale * Double(dot) + bias))))
            }
            if best.isFinite { out[p] = best }
        }
        return out
    }

    // MARK: - Loopback

    struct Health { let model: String; let dim: Int }

    static func health() async -> Health? {
        var req = URLRequest(url: base.appendingPathComponent("health"))
        req.timeoutInterval = 3
        guard let (d, r) = try? await session.data(for: req), (r as? HTTPURLResponse)?.statusCode == 200,
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let m = j["model"] as? String, let dim = j["dim"] as? Int, dim > 0, dim <= 4096 else { return nil }
        return Health(model: m, dim: dim)
    }

    static func post(_ path: String, _ body: [String: Any]) async -> [String: Any]? {
        var req = URLRequest(url: base.appendingPathComponent(path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = data
        do {
            let (d, r) = try await session.data(for: req)
            guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 8_000_000 else { return nil }
            return try JSONSerialization.jsonObject(with: d) as? [String: Any]
        } catch {
            LuminaLog.app.info("ask match: no answer (\(error.localizedDescription, privacy: .private))")
            return nil
        }
    }

    // MARK: - Helpers

    static func small(jpeg: Data) -> Data? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: pixels]
        guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
        let out = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(dst) ? out as Data : nil
    }

    static func halves(_ v: [Float]) -> Data {
        var h = v.map { Float16($0).bitPattern }
        return Data(bytes: &h, count: h.count * 2)
    }

    static func floats(_ d: Data) -> [Float] {
        d.withUnsafeBytes { raw in (0..<(d.count / 2)).map { Float(Float16(bitPattern: raw.loadUnaligned(fromByteOffset: $0 * 2, as: UInt16.self))) } }
    }

    /// Lowercase words of three letters or more, singular, for the sure band and index looks.
    static func words(_ s: String) -> Set<String> {
        let stop: Set<String> = ["the", "and", "with", "photo", "photos", "show", "some", "shot", "shots", "stuff", "ones", "from"]
        var out = Set<String>()
        for w in s.lowercased().split(whereSeparator: { !$0.isLetter }) where w.count > 2 {
            var x = String(w)
            if x.count > 3, x.hasSuffix("s"), !x.hasSuffix("ss") { x.removeLast() }
            if !stop.contains(x) { out.insert(x) }
        }
        return out
    }

    /// What is here instead, when nothing looks like the content: phrases the 4B index used for the
    /// closest photos (their subjects first, then tags), each on at least two of the five closest and on
    /// at most 15 % of the photos named (so not "daytime"), with how many photos carry it; at most three.
    /// On loose-phrasing's 96 phrasings (2026-12-02): 10 of 14 declined real or absent asks get one
    /// (river → stream, canal; "we ate" → food; indoor → shop; gloomy → dusk), 17 of 53 declined junk asks too.
    static func nearest(_ ranked: [(SetsIngest.Preview, Double)], _ entries: [(SetsIngest.Preview, SetsAskIndex.Entry)], total: Int) -> [[String: Any]] {
        let phrases = { (e: SetsAskIndex.Entry) -> [String] in
            var o: [String] = []
            for x in [e.subject] + e.tags { let t = x.lowercased().trimmingCharacters(in: .whitespaces); if t.count > 2, t != "none", !o.contains(t) { o.append(t) } }
            return o
        }
        var of: [SetsIngest.Preview: [String]] = [:], count: [String: Int] = [:]
        for (p, e) in entries { let ph = phrases(e); of[p] = ph; for x in ph { count[x, default: 0] += 1 } }
        var weight: [String: Double] = [:], hits: [String: Int] = [:]
        for (p, v) in ranked.prefix(5) { for x in of[p] ?? [] { weight[x, default: 0] += v; hits[x, default: 0] += 1 } }
        let most = max(2, Int(0.15 * Double(max(total, 1))))
        var out: [String] = []
        for (x, _) in weight.sorted(by: { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }) {
            guard hits[x, default: 0] >= 2, let n = count[x], n >= 2, n <= most, !out.contains(where: { $0.contains(x) || x.contains($0) }) else { continue }
            out.append(x)
            if out.count == 3 { break }
        }
        return out.map { ["phrase": $0, "n": count[$0] ?? 0] }
    }

    /// `look: 'index'`: for the content's capitalised words ("the Bund", "Kyoto Tower"), the 4B index's
    /// subject and tags of photos that name them all, subject matches first, at most six.
    static func indexLooks(_ content: String, _ entries: [(SetsIngest.Preview, SetsAskIndex.Entry)]) -> [String] {
        let name = content.split(whereSeparator: { !$0.isLetter }).filter { $0.first?.isUppercase == true }.map { $0.lowercased() }
        guard !name.isEmpty else { return [] }
        var hit: [(Bool, String)] = []
        for (_, e) in entries {
            let all = (e.subject + " " + e.tags.joined(separator: " ")).lowercased()
            guard name.allSatisfy({ all.contains($0) }) else { continue }
            let text = e.subject.isEmpty ? e.tags.joined(separator: ", ") : e.subject + ": " + e.tags.joined(separator: ", ")
            if !hit.contains(where: { $0.1 == text }) { hit.append((name.allSatisfy { e.subject.lowercased().contains($0) }, text)) }
        }
        return hit.sorted { $0.0 && !$1.0 }.prefix(6).map(\.1)
    }
}
#endif
