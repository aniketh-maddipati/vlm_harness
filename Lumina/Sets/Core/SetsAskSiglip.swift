#if DEBUG
import Foundation
import ImageIO

// The research route for wide search (Debug builds only; Release has no such code and no networking code): SigLIP 2
// base served on the Mac's loopback by Tools/vision-router/siglip_server.py (127.0.0.1:1236, the model from the local
// Hugging Face cache), the way the 4B runs in LM Studio. The shipped route is the bundled Core ML models
// (SetsAskMatch, SetsAskCoreML); `LUMINA_ASK_SIGLIP=server` makes a Debug build use this one instead, for comparing
// the two. The index (`SetsAskMatch`) is the same either way; vectors from the two are never mixed (`Kept.model`).
// Measured in Tools/vision-router/REPORT.md (SigLIP 2 sections): 13 ms a photo, 1.5 KB a photo, 7 ms a phrase.
nonisolated final class SetsAskSiglipServer: SetsAskEmbedder, @unchecked Sendable {
    static let base = URL(string: "http://127.0.0.1:1236")!
    static let batch = 16

    let name: String
    let dim: Int
    let scale: Double
    let bias: Double

    private init(name: String, dim: Int, scale: Double, bias: Double) { self.name = name; self.dim = dim; self.scale = scale; self.bias = bias }

    /// The server's `/health`, or nil when none answers within 1 s (it answers on the loopback in milliseconds; a server
    /// that is down must not hold an ask).
    static func connect() async -> SetsAskSiglipServer? {
        var req = URLRequest(url: base.appendingPathComponent("health"))
        req.timeoutInterval = 1
        guard let (d, r) = try? await session.data(for: req), (r as? HTTPURLResponse)?.statusCode == 200,
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let m = j["model"] as? String, let dim = j["dim"] as? Int, dim > 0, dim <= 4096,
              let scale = j["scale"] as? Double, let bias = j["bias"] as? Double else { return nil }
        return SetsAskSiglipServer(name: m, dim: dim, scale: scale, bias: bias)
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

    func embed(jpegs: [Data]) async -> [[Float]?]? {
        var out: [[Float]?] = []
        var at = 0
        while at < jpegs.count {
            let chunk = jpegs[at..<min(at + Self.batch, jpegs.count)]; at += chunk.count
            var imgs: [String] = [], where_: [Int] = []
            for (i, j) in chunk.enumerated() {
                guard let s = Self.small(jpeg: j) else { out.append(nil); continue }
                imgs.append(s.base64EncodedString()); where_.append(i)
            }
            guard !imgs.isEmpty else { continue }
            guard let e = await Self.post("image", ["images": imgs]), let emb = e["emb"] as? [[Double]], emb.count == imgs.count else { return nil }
            var k = 0
            for i in 0..<chunk.count where where_.contains(i) { out.append(emb[k].map(Float.init)); k += 1 }
        }
        return out
    }

    func embed(texts: [String]) async -> [[Float]]? {
        guard let r = await Self.post("text", ["texts": texts]), let emb = r["emb"] as? [[Double]], emb.count == texts.count else { return nil }
        return emb.map { $0.map(Float.init) }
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

    /// The preview at `SetsAskMatch.pixels`, as the server takes it (a JPEG it resizes itself).
    static func small(jpeg: Data) -> Data? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: SetsAskMatch.pixels]
        guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
        let out = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(dst) ? out as Data : nil
    }
}

// The parts of a match that need the 4B (Debug builds only): the found check and what the 4B index says instead.
extension SetsAskMatch {
    /// The found test: the `checkTop` best photos go to the 4B, `checkLanes` at a time, and the answers in by `checkWait` count.
    /// Four photos, one at a time, best first (was ten at four lanes). Measured on the owner's Mac 2026-12-03 at 768 px:
    /// one photo 1.2 s with the model to itself, four in flight 4.9 s each, ten at four lanes 11.9 s: the one vision model gives
    /// no throughput to parallel requests, so one lane answers the best photo at 1.2 s instead of every photo at 4.9 s (agreed
    /// with ask-query). A vision model busy with something else (an index fill, another app) must not hold the ask: at the cap
    /// the rest are cancelled and what answered decides.
    static let checkTop = 4, checkLanes = 1
    /// 3 s (was 8): two photos answer with the model awake; a model still waking (17.8 s for its first answer after 90 s unused,
    /// 2026-12-03) answers none and the word gate decides, as with no model, instead of the line sitting 8 s at "looking for…"
    /// after every relaunch (live loop, 81efbea1: "people smiling" 8.06 s). The line's open and typing wake it (SetsAskWake).
    static let checkWait: UInt64 = 3_000_000_000
    /// The newest found check: one for another phrase takes no more photos once a newer one starts (latest wins). Typing
    /// rests start a checked match each ("the r", "the rings"); two checks of ten at four lanes each put eight requests on the
    /// one vision model and every answer took about 8 s (2026-12-03: one photo 1.2 s warm, ten at four lanes 10.3 s). The
    /// photos already asked about still answer; the old check returns what it has (the word gate decides the rest).
    final class Newest: @unchecked Sendable {
        private let lock = NSLock(); private var gen = 0; private var content = ""
        func start(_ c: String) -> Int { lock.withLock { gen += 1; content = c; return gen } }
        /// True while `g` is the newest check, or the newest is for the same phrase.
        func current(_ g: Int, _ c: String) -> Bool { lock.withLock { g == gen || content == c } }
    }
    static let newest = Newest()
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
        let box = Answers(top), gen = newest.start(content)
        return await withCheckedContinuation { (c: CheckedContinuation<[String: String], Never>) in
            let once = Once()
            let work = Task {
                await withTaskGroup(of: Void.self) { g in
                    for _ in 0..<min(checkLanes, top.count) {
                        g.addTask {
                            while !Task.isCancelled, newest.current(gen, content), let p = box.next() {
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
