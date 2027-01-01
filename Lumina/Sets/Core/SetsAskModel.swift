#if DEBUG
// The ask line's model (Debug builds only; Release compiles none of this file, and trust_check.py
// refuses a networking API anywhere else): when the line can't read a phrase, the page asks a model
// running on this Mac to rewrite it in the line's own words. The only address is the Mac's loopback,
// where LM Studio serves a local model (`lms load qwen3-4b-instruct-2507-mlx`); nothing goes further.
// The answer is only a suggestion: the page validates every step against the grammar and shows it to
// be taken with tab; nothing runs from here. Research: Tools/loose-phrasing/REPORT.md.
import CoreGraphics
import Foundation
import ImageIO

final class SetsAskModel: @unchecked Sendable {
    /// How many of the ask line's own questions (a found check's or `askLocate`'s `locate`) the vision model is
    /// answering now. They share LM Studio with the 4B index's fill, which starts no request while one runs.
    private let holdLock = NSLock()
    private var holds = 0
    nonisolated var held: Bool { holdLock.withLock { holds > 0 } }
    nonisolated func hold() { holdLock.withLock { holds += 1 } }
    nonisolated func release() { holdLock.withLock { holds -= 1 } }
    /// LM Studio's OpenAI-compatible endpoint on the loopback. Never another host.
    static let endpoint = URL(string: "http://127.0.0.1:1234/v1/chat/completions")!
    /// The model LM Studio has loaded; `LUMINA_ASK_MODEL` names another.
    let model = ProcessInfo.processInfo.environment["LUMINA_ASK_MODEL"] ?? "qwen3-4b-instruct-2507-mlx"
    private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 8
        c.timeoutIntervalForResource = 10
        c.waitsForConnectivity = false
        c.urlCache = nil
        c.httpCookieStorage = nil
        c.connectionProxyDictionary = [:]
        return URLSession(configuration: c)
    }()

    /// The plan's chip slots (plumbing's `PLAN_SLOTS`, Tools/loose-phrasing/plan.mjs): what Lumina measures itself.
    static let planSlots = ["says", "day", "part", "after", "before", "around", "camera", "lens", "card", "quality", "not quality",
                            "decided", "kind", "where", "first", "last", "order", "group", "action", "count"]

    /// The flat answer with only the keys the format has, words cut short and at most 8 parts; nil without an `act`.
    static func flat(_ o: [String: Any]) -> [String: Any]? {
        let words = { (d: [String: Any], keys: [String]) in Dictionary(uniqueKeysWithValues: keys.compactMap { k in (d[k] as? String).map { (k, String($0.prefix(60)) as Any) } }) }
        var out = words(o, ["act", "find", "by", "order", "per"])
        guard out["act"] != nil else { return nil }
        if let n = o["best"] as? Int { out["best"] = n }
        if let parts = o["parts"] as? [Any] {
            out["parts"] = parts.prefix(8).compactMap { $0 as? [String: Any] }.map { p -> [String: Any] in
                var q = words(p, ["find", "same_day_as", "by"])
                for k in ["rest", "small"] where p[k] as? Bool == true { q[k] = true }
                return q
            }
        }
        return out
    }

    /// {steps: [String], cant: [String], ms} from the model, or nil (no model loaded, a timeout, an
    /// answer that isn't the shape asked for). `system` and `user` come from plumbing, bounded here.
    /// `plan`: the plan reading instead, {request, plan: [{content, without, chips: [{slot, value}]}], cant, ms}:
    /// what the photos show as written, for the image match, and chips for what Lumina measures.
    /// `warm`: the line was opened and this ask only readies the model: it waits as long as a just-in-time load takes
    /// (LM Studio drops a load whose caller gives up, measured 2026-12-07: given up at 2 s, the next ask still took 5.7 s).
    /// `flat`: the canvas in parts instead (plumbing's `FLAT_SYS`), {flat: {act, parts…}, ms}: the model's own answer without a schema, as it
    /// was measured, cut to the keys `flat(_:)` knows; plumbing checks it and finds the photos.
    func ask(system: String, user: String, plan: Bool = false, warm: Bool = false, flat: Bool = false) async -> [String: Any]? {
        guard !user.isEmpty, user.count <= 400, system.count <= 20_000 else { return nil }
        let strings: [String: Any] = ["type": "array", "items": ["type": "string"]]
        let chip: [String: Any] = ["type": "object", "additionalProperties": false, "required": ["slot", "value"],
                                   "properties": ["slot": ["type": "string", "enum": Self.planSlots], "value": ["type": "string"]]]
        let step: [String: Any] = ["type": "object", "additionalProperties": false, "required": ["content", "without", "chips"],
                                   "properties": ["content": ["type": "string"], "without": ["type": "string"], "chips": ["type": "array", "items": chip]]]
        let props: [String: Any] = plan
            ? ["request": ["type": "string", "enum": ["do", "question", "chat", "unclear"]], "steps": ["type": "array", "items": step], "cant": strings]
            : ["steps": strings, "cant": strings]
        let schema: [String: Any] = ["type": "object", "additionalProperties": false, "required": plan ? ["request", "steps", "cant"] : ["steps", "cant"], "properties": props]
        var body: [String: Any] = [
            "model": model, "temperature": 0, "max_tokens": plan ? 500 : flat ? 300 : 200,
            "messages": [["role": "system", "content": system], ["role": "user", "content": user]],
            "response_format": ["type": "json_schema", "json_schema": ["name": "ask", "strict": true, "schema": schema]],
        ]
        if flat { body["response_format"] = nil }
        var req = URLRequest(url: Self.endpoint)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = data
        let t0 = ContinuousClock.now
        do {
            let (d, r) = try await (warm || flat ? Self.locateSession : session).data(for: req)   // flat: its first answer may wait for the model to load (8.5 s measured)
            guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 200_000,
                  let j = try JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let ch = (j["choices"] as? [[String: Any]])?.first, let msg = ch["message"] as? [String: Any],
                  let text = msg["content"] as? String else { return nil }
            if flat {
                guard let o = SetsAskPlanner.extract(text).flatMap(Self.flat) else { return nil }
                let e = ContinuousClock.now - t0
                return ["flat": o, "ms": Double(e.components.seconds) * 1000 + Double(e.components.attoseconds) / 1e15, "model": model]
            }
            guard let od = text.data(using: .utf8),
                  let o = try JSONSerialization.jsonObject(with: od) as? [String: Any] else { return nil }
            let words = { (k: String) in ((o[k] as? [Any]) ?? []).compactMap { $0 as? String }.prefix(8).map { String($0.prefix(120)) } }
            let e = ContinuousClock.now - t0, ms = Double(e.components.seconds) * 1000 + Double(e.components.attoseconds) / 1e15
            if plan {
                let steps: [[String: Any]] = ((o["steps"] as? [Any]) ?? []).prefix(6).compactMap { x in
                    guard let x = x as? [String: Any] else { return nil }
                    let chips: [[String: String]] = ((x["chips"] as? [Any]) ?? []).prefix(12).compactMap { c in
                        guard let c = c as? [String: Any], let k = c["slot"] as? String, Self.planSlots.contains(k), let v = c["value"] as? String else { return nil }
                        return ["slot": k, "value": String(v.prefix(80))]
                    }
                    return ["content": String(((x["content"] as? String) ?? "").prefix(160)), "without": String(((x["without"] as? String) ?? "").prefix(160)), "chips": chips]
                }
                return ["request": (o["request"] as? String).map { String($0.prefix(12)) } ?? "unclear", "plan": steps, "cant": Array(words("cant")), "ms": ms, "model": model]
            }
            return ["steps": Array(words("steps")), "cant": Array(words("cant")), "ms": ms, "model": model]
        } catch {
            LuminaLog.app.info("ask model: no answer (\(error.localizedDescription, privacy: .private))")
            return nil
        }
    }
}
// Where a named thing is in one photo ("clock tower sharpest first", "is it the subject?"): the photo's
// embedded preview at 768 px goes to a vision model on the same loopback (`lms load
// qwen3-vl-4b-instruct-mlx`; `LUMINA_ASK_VISION_MODEL` names another), which says whether the thing
// is there, its box, and whether it is the photo's main subject. Plumbing ranks by the detail inside
// the box (the Mac's own sharpness grid, never the model's word). Measured on the November card:
// 46 of 50 boxes right, about 1.8 s a photo with two in flight (Tools/vision-router/REPORT.md).
extension SetsAskModel {
    /// The same loopback endpoint as `endpoint`, usable off the main actor.
    nonisolated static let loopback = URL(string: "http://127.0.0.1:1234/v1/chat/completions")!
    nonisolated static let visionModel = ProcessInfo.processInfo.environment["LUMINA_ASK_VISION_MODEL"] ?? "qwen3-vl-4b-instruct-mlx"
    nonisolated static let locatePixels = 768
    nonisolated static let locateSession: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 30   // a first answer waits for the model to load
        c.timeoutIntervalForResource = 40
        c.waitsForConnectivity = false
        c.urlCache = nil
        c.httpCookieStorage = nil
        c.connectionProxyDictionary = [:]
        return URLSession(configuration: c)
    }()

    /// A name the line read ("clock tower"): letters, digits, spaces, hyphens and apostrophes, at most 60.
    nonisolated static func thingName(_ s: String) -> String? {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !t.isEmpty, t.count <= 60, t.allSatisfy({ $0.isLetter || $0.isNumber || $0 == " " || $0 == "-" || $0 == "'" }) else { return nil }
        return t
    }

    /// The preview as a JPEG of `locatePixels` on the long edge, upright.
    nonisolated static func small(jpeg: Data) -> Data? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: locatePixels]
        guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
        let out = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(dst) ? out as Data : nil
    }

    /// The model's box ([x1, y1, x2, y2] on 0 … 1000) as [x, y, w, h], fractions of the photo from its
    /// top left; nil when it isn't a box.
    nonisolated static func box(_ b: [Double]) -> [Double]? {
        guard b.count == 4, b.allSatisfy(\.isFinite) else { return nil }
        let c = b.map { min(max($0, 0), 1000) / 1000 }
        let x = min(c[0], c[2]), y = min(c[1], c[3]), w = abs(c[2] - c[0]), h = abs(c[3] - c[1])
        guard w >= 0.01, h >= 0.01 else { return nil }
        return [x, y, w, h].map { ($0 * 1000).rounded() / 1000 }
    }

    /// {seen: "yes" | "no" | "can't tell", subject: Bool, box: [x, y, w, h] | null, ms, model}, or nil
    /// (no vision model loaded, a timeout, an answer that isn't the shape asked for).
    nonisolated func locate(jpeg: Data, thing: String) async -> [String: Any]? {
        guard let name = Self.thingName(thing), let img = Self.small(jpeg: jpeg) else { return nil }
        hold(); defer { release() }   // the index fill waits while this runs
        let props: [String: Any] = [
            "seen": ["type": "string", "enum": ["yes", "no", "can't tell"]],
            "subject": ["type": "boolean"],
            "box": ["type": "array", "items": ["type": "integer"], "minItems": 4, "maxItems": 4],
        ]
        let schema: [String: Any] = ["type": "object", "additionalProperties": false, "required": ["seen", "subject", "box"], "properties": props]
        let text = "Is there a \(name) in this photo? seen: yes, no or can't tell. box: the \(name)'s bounding box as [x1, y1, x2, y2] on a 0-1000 scale ([0, 0, 0, 0] if not seen). subject: true only if the \(name) is the main subject of the photo."
        let content: [[String: Any]] = [
            ["type": "image_url", "image_url": ["url": "data:image/jpeg;base64," + img.base64EncodedString()]],
            ["type": "text", "text": text],
        ]
        let body: [String: Any] = [
            "model": Self.visionModel, "temperature": 0, "max_tokens": 80,
            "messages": [["role": "user", "content": content]],
            "response_format": ["type": "json_schema", "json_schema": ["name": "locate", "strict": true, "schema": schema]],
        ]
        var req = URLRequest(url: Self.loopback)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = data
        let t0 = ContinuousClock.now
        do {
            let (d, r) = try await Self.locateSession.data(for: req)
            guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 200_000,
                  let j = try JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let ch = (j["choices"] as? [[String: Any]])?.first, let msg = ch["message"] as? [String: Any],
                  let out = msg["content"] as? String, let od = out.data(using: .utf8),
                  let o = try JSONSerialization.jsonObject(with: od) as? [String: Any],
                  let seen = o["seen"] as? String, ["yes", "no", "can't tell"].contains(seen) else { return nil }
            let b = seen == "yes" ? Self.box(((o["box"] as? [Any]) ?? []).compactMap { ($0 as? NSNumber)?.doubleValue }) : nil
            let e = ContinuousClock.now - t0
            return ["seen": b == nil && seen == "yes" ? "can't tell" : seen, "subject": b != nil && (o["subject"] as? Bool ?? false),
                    "box": b.map { $0 as Any } ?? NSNull(),
                    "ms": Double(e.components.seconds) * 1000 + Double(e.components.attoseconds) / 1e15, "model": Self.visionModel]
        } catch {
            LuminaLog.app.info("ask locate: no answer (\(error.localizedDescription, privacy: .private))")
            return nil
        }
    }
}
// A yes/no question about one photo, for asks no measure answers ("where she's laughing", "the hotel sign", "the ones I'd
// regret deleting"): the embedded preview at 768 px goes to the same vision model on the loopback, which answers yes or no
// and why in a few words. The page shows its guess from the measures first and this only refines it; nothing is kept or
// removed on its word alone. Measured 2026-12-04 on 40 hand-judged content asks (Tools/asksee/README.md).
extension SetsAskModel {
    /// The question as asked of the model: printable text, at most 120 characters.
    nonisolated static func seeQuestion(_ s: String) -> String? {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, t.count <= 120, t.unicodeScalars.allSatisfy({ !CharacterSet.controlCharacters.contains($0) }) else { return nil }
        return t
    }

    /// {yes: Bool, why: String (≤ 12 words), ms, model}, or nil (no vision model loaded, a timeout, an answer of the wrong shape).
    nonisolated func see(jpeg: Data, question: String) async -> [String: Any]? {
        guard let q = Self.seeQuestion(question), let img = Self.small(jpeg: jpeg) else { return nil }
        hold(); defer { release() }   // the index fill waits while this runs
        let schema: [String: Any] = ["type": "object", "additionalProperties": false, "required": ["yes", "why"],
                                     "properties": ["yes": ["type": "boolean"], "why": ["type": "string"]]]
        let text = "Answer about this photo, only from what is visible in it.\nQuestion: \(q)\nyes: true or false. why: at most 12 words, what in the photo decides it."
        let content: [[String: Any]] = [
            ["type": "image_url", "image_url": ["url": "data:image/jpeg;base64," + img.base64EncodedString()]],
            ["type": "text", "text": text],
        ]
        let body: [String: Any] = [
            "model": Self.visionModel, "temperature": 0, "max_tokens": 60,
            "messages": [["role": "user", "content": content]],
            "response_format": ["type": "json_schema", "json_schema": ["name": "see", "strict": true, "schema": schema]],
        ]
        var req = URLRequest(url: Self.loopback)
        req.httpMethod = "POST"
        req.timeoutInterval = 8
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = data
        let t0 = ContinuousClock.now
        do {
            let (d, r) = try await Self.locateSession.data(for: req)
            guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 200_000,
                  let j = try JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let ch = (j["choices"] as? [[String: Any]])?.first, let msg = ch["message"] as? [String: Any],
                  let out = msg["content"] as? String, let od = out.data(using: .utf8),
                  let o = try JSONSerialization.jsonObject(with: od) as? [String: Any],
                  let yes = o["yes"] as? Bool else { return nil }
            let why = (o["why"] as? String ?? "").split(whereSeparator: \.isWhitespace).prefix(12).joined(separator: " ")
            let e = ContinuousClock.now - t0
            return ["yes": yes, "why": why, "ms": Double(e.components.seconds) * 1000 + Double(e.components.attoseconds) / 1e15, "model": Self.visionModel]
        } catch {
            LuminaLog.app.info("ask see: no answer (\(error.localizedDescription, privacy: .private))")
            return nil
        }
    }
}
// The 4B's index of a shoot, for the ask line's words (Debug builds): what a vision model on the loopback
// says each photo shows (up to 12 short tags, the main subject and a one-sentence caption), so "torii gates",
// "heron", "train station" are words the line reads. Measured on the November shoot: find-by-meaning precision
// 0.76 / recall 0.86 against Vision's 0.23 / 0.12 (Tools/vision-router/REPORT.md). One photo per request, in
// the background; what is found is kept with the shoot (`askindex.json`) and read back when it opens. The
// words are a guess: the page never keeps or un-keeps on them alone.
//
// The order and the budget (2026-12-02, "a 300-photo shoot usable in under a minute"): the page starts the
// fill only once SigLIP's index and every photo's signals are done (the first pass reads those, never this),
// and names `first`, the photos to index before the rest: the rows on screen, the next ones, then the photos
// an ask's match kept. Two lanes while any of those is left, one lane for the rest in idle time, never more;
// and no request starts while the ask line's own question to the model (a found check, `askLocate`) runs,
// since they share LM Studio. A new call re-orders the queue; a lane picks from the new order after the
// request it has in flight.
nonisolated final class SetsAskIndex: @unchecked Sendable {
    /// `caption`: one sentence, landmarks by name ("…the Oriental Pearl Tower…"): the words a tag list leaves out. An entry
    /// kept before captions has none and is asked again in the background, its tags still used until then.
    struct Entry: Codable, Equatable { var tags: [String]; var subject: String; var caption: String? = nil }
    struct Kept: Codable {
        struct Photo: Codable { var p: String, o: Int, l: Int, r: Int; var e: Entry }
        var model: String
        var photos: [Photo]
    }
    /// The most requests in flight; one once nothing named `first` is left.
    static let lanes = 2
    /// How long a lane waits between looks while the model is held by an ask.
    static let holdPoll: UInt64 = 100_000_000
    private let ingest: SetsIngest
    private let lock = NSLock()
    private var found: [SetsIngest.Preview: Entry] = [:]
    /// What is left to index, next first; `prio` is the part of it the page named `first`.
    private var queue: [SetsIngest.Preview] = []
    private var prio: Set<SetsIngest.Preview> = []
    /// The photos a lane has taken and not answered yet: a re-order never queues them again.
    private var inFlight: Set<SetsIngest.Preview> = []
    /// The lanes alive, in the order they started: the newest leaves when fewer are wanted.
    private var live: [Int] = []
    private var nextLane = 0
    private var save: (@Sendable () -> Void)?
    /// The model answered nothing on the last try (none loaded): the fill stops until asked again.
    private(set) var noModel = false

    init(ingest: SetsIngest) { self.ingest = ingest }

    var running: Int { lock.withLock { live.count } }
    /// How many photos the page named `first` are still waiting.
    var ahead: Int { lock.withLock { prio.count } }

    func seed(_ data: Data) {
        guard let k = try? JSONDecoder().decode(Kept.self, from: data), k.model == SetsAskModel.visionModel else { return }
        lock.withLock { for x in k.photos { let p = SetsIngest.Preview(rel: x.p, offset: x.o, length: x.l, orientation: x.r); if found[p] == nil { found[p] = x.e } } }
    }

    func held(_ items: [SetsIngest.Preview]) -> [(SetsIngest.Preview, Entry)] { lock.withLock { items.compactMap { p in found[p].map { (p, $0) } } } }

    func kept(_ items: [SetsIngest.Preview]) -> Data? {
        try? JSONEncoder().encode(Kept(model: SetsAskModel.visionModel, photos: held(items).map { Kept.Photo(p: $0.0.rel, o: $0.0.offset, l: $0.0.length, r: $0.0.orientation, e: $0.1) }))
    }

    /// Indexes every photo of `items` not held yet (or held without a caption), those in `first` before the
    /// rest and in that order; `save` every 10 photos per lane and at the end. Each call sets the order anew
    /// and starts the lanes wanted (`lanes` while `first` has photos left, else one); lanes already running
    /// keep going on the new order. `index` stands in for the model in tests.
    func fill(_ items: [SetsIngest.Preview], first: [SetsIngest.Preview] = [], model: SetsAskModel, save: @escaping @Sendable () -> Void,
              index: (@Sendable (Data) async -> Entry?)? = nil) {
        let ask: @Sendable (Data) async -> Entry? = index ?? { await model.index(jpeg: $0) }
        let spawn: [Int] = lock.withLock {
            noModel = false; self.save = save
            let set = Set(items)
            var seen = Set<SetsIngest.Preview>(), order: [SetsIngest.Preview] = []
            for p in first where set.contains(p) && found[p]?.caption == nil && !inFlight.contains(p) && seen.insert(p).inserted { order.append(p) }
            prio = seen
            for p in items where found[p]?.caption == nil && !inFlight.contains(p) && seen.insert(p).inserted { order.append(p) }
            queue = order
            guard !queue.isEmpty else { return [] }
            var ids: [Int] = []
            while live.count < wanted() { let id = nextLane; nextLane += 1; live.append(id); ids.append(id) }
            return ids
        }
        for id in spawn {
            Task.detached(priority: .utility) { [weak self] in
                guard let self else { return }
                var since = 0
                defer {
                    let s = self.lock.withLock { self.live.removeAll { $0 == id }; return self.save }
                    if since > 0 { s?() }
                }
                while true {
                    // The budget: nothing starts while an ask's own question to the model runs.
                    while model.held { try? await Task.sleep(nanoseconds: Self.holdPoll); if self.lock.withLock({ self.noModel }) { return } }
                    guard let p = self.take(lane: id) else { return }
                    guard !self.ingest.isGone(p.rel), let jpeg = try? self.ingest.preview(p) else { self.lock.withLock { _ = self.inFlight.remove(p) }; continue }
                    let e = await ask(jpeg)
                    let s = self.lock.withLock { () -> (@Sendable () -> Void)? in
                        self.inFlight.remove(p)
                        if let e { self.found[p] = e } else { self.noModel = true }
                        return self.save
                    }
                    guard e != nil else { return }
                    since += 1
                    if since >= 10 { since = 0; s?() }
                }
            }
        }
    }

    /// Lanes wanted now: `lanes` while a photo named `first` is left, else one.
    private func wanted() -> Int { prio.isEmpty ? 1 : Self.lanes }

    /// The next photo for lane `id`, nil when it should stop: nothing left, no model, or more lanes alive
    /// than wanted (the newest go).
    private func take(lane id: Int) -> SetsIngest.Preview? {
        lock.withLock {
            guard !noModel, !queue.isEmpty, let k = live.firstIndex(of: id), k < wanted() else { return nil }
            let p = queue.removeFirst(); prio.remove(p); inFlight.insert(p); return p
        }
    }
}

extension SetsAskModel {
    /// One photo's index entry from the vision model, nil when none answers.
    nonisolated func index(jpeg: Data) async -> SetsAskIndex.Entry? {
        guard let img = Self.small(jpeg: jpeg) else { return nil }
        let props: [String: Any] = ["tags": ["type": "array", "items": ["type": "string"], "maxItems": 12], "subject": ["type": "string"], "caption": ["type": "string"]]
        let schema: [String: Any] = ["type": "object", "additionalProperties": false, "required": ["tags", "subject", "caption"], "properties": props]
        let text = "You index a photographer's travel photos so they can find them later. tags = up to 12 short lowercase tags (objects, place, activity, food, vehicles, signs, weather, time of day); subject = the main subject in two to four words, or none; caption = one sentence saying what the photo shows, naming any landmark."
        let content: [[String: Any]] = [
            ["type": "image_url", "image_url": ["url": "data:image/jpeg;base64," + img.base64EncodedString()]],
            ["type": "text", "text": text],
        ]
        let body: [String: Any] = [
            "model": Self.visionModel, "temperature": 0, "max_tokens": 260,
            "messages": [["role": "user", "content": content]],
            "response_format": ["type": "json_schema", "json_schema": ["name": "index", "strict": true, "schema": schema]],
        ]
        var req = URLRequest(url: Self.loopback)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = data
        do {
            let (d, r) = try await Self.locateSession.data(for: req)
            guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 200_000,
                  let j = try JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let ch = (j["choices"] as? [[String: Any]])?.first, let msg = ch["message"] as? [String: Any],
                  let out = msg["content"] as? String, let od = out.data(using: .utf8),
                  let o = try JSONSerialization.jsonObject(with: od) as? [String: Any] else { return nil }
            let word = { (x: String) in String(x.lowercased().trimmingCharacters(in: .whitespacesAndNewlines).prefix(40)) }
            let tags = ((o["tags"] as? [Any]) ?? []).compactMap { $0 as? String }.map(word).filter { !$0.isEmpty }.prefix(12)
            let caption = String(((o["caption"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines).prefix(300))
            return SetsAskIndex.Entry(tags: Array(tags), subject: word((o["subject"] as? String) ?? ""), caption: caption)
        } catch {
            LuminaLog.app.info("ask index: no answer (\(error.localizedDescription, privacy: .private))")
            return nil
        }
    }
}
// The age of each face in the shoot, for asks that name people by age ("aunts and uncles", "the kids",
// "grandparents"): SetsFaces' boxes (Vision, kept in faces.json) cropped from the embedded preview, a square
// of 1.8 × the face at 256 px, six faces to a request to the vision model on the Mac's loopback (LM Studio,
// `qwen3-vl-4b-instruct-mlx`), which answers an age in years and how sure it is. Only the numbers are kept
// (`ages.json`, with the shoot): no names, no face prints, no pixels. Nobody is recognised: a face is a box and
// an age. The page reads the ages relative to the shoot (`LuminaAsk.cohort`), never as absolute bands.
// Measured on mehendi (236 photos, 188 faces, Tools/peopleage/REPORT.md): 36 s per 100 faces with two
// requests in flight; six to a request separates the older faces from the younger ones better than one at a
// time (AUC 0.87 vs 0.80): the model compares the faces it sees together.
nonisolated final class SetsAskAges: @unchecked Sendable {
    /// One face: `b` its box [x, y, w, h] (fractions of the upright photo from its top left), `a` the age the
    /// model gave (nil when it gave none), `s` how sure it said it was (0 … 1).
    struct Face: Codable, Equatable { var b: [Double]; var a: Int?; var s: Double? }
    struct Kept: Codable {
        struct Photo: Codable { var p: String, o: Int, l: Int, r: Int; var f: [Face] }
        var model: String
        var v: Int
        var photos: [Photo]
    }
    /// The prompt's version: ages asked another way are asked again.
    static let version = 1
    /// Faces per request, at least (a photo's faces stay in one request), and the most from one photo.
    static let batch = 6, perPhoto = 8
    static let lanes = 2
    static let cropPixels = 256, margin = 1.8
    static let holdPoll: UInt64 = 100_000_000

    private let ingest: SetsIngest
    private let lock = NSLock()
    private var found: [SetsIngest.Preview: [Face]] = [:]
    private var queue: [SetsIngest.Preview] = []
    private var inFlight: Set<SetsIngest.Preview> = []
    private var live = 0
    private var save: (@Sendable () -> Void)?
    private(set) var noModel = false

    init(ingest: SetsIngest) { self.ingest = ingest }

    var running: Bool { lock.withLock { live > 0 } }

    func seed(_ data: Data) {
        guard let k = try? JSONDecoder().decode(Kept.self, from: data), k.model == SetsAskModel.visionModel, k.v == Self.version else { return }
        lock.withLock { for x in k.photos { let p = SetsIngest.Preview(rel: x.p, offset: x.o, length: x.l, orientation: x.r); if found[p] == nil { found[p] = x.f } } }
    }

    func clear() { lock.withLock { found = [:]; queue = [] } }

    func held(_ items: [SetsIngest.Preview]) -> [(SetsIngest.Preview, [Face])] { lock.withLock { items.compactMap { p in found[p].map { (p, $0) } } } }

    func kept(_ items: [SetsIngest.Preview]) -> Data? {
        try? JSONEncoder().encode(Kept(model: SetsAskModel.visionModel, v: Self.version,
                                       photos: held(items).map { Kept.Photo(p: $0.0.rel, o: $0.0.offset, l: $0.0.length, r: $0.0.orientation, f: $0.1) }))
    }

    /// Ages every face of `items` not held yet, in the order given, `lanes` requests in flight; `save` every
    /// ten requests per lane and at the end. Waits while the ask line's own question to the model runs.
    /// `faces` gives a photo's boxes, `ask` stands in for the model in tests.
    func fill(_ items: [SetsIngest.Preview], faces: @escaping @Sendable (SetsIngest.Preview) async -> [[Double]]?, model: SetsAskModel,
              save: @escaping @Sendable () -> Void, ask: (@Sendable ([Data]) async -> [(Int, Double)?]?)? = nil) {
        let answer: @Sendable ([Data]) async -> [(Int, Double)?]? = ask ?? { await model.ages(jpegs: $0) }
        let spawn: Int = lock.withLock {
            noModel = false; self.save = save
            var seen = Set<SetsIngest.Preview>()
            queue = items.filter { found[$0] == nil && !inFlight.contains($0) && seen.insert($0).inserted }
            guard !queue.isEmpty else { return 0 }
            let n = max(0, Self.lanes - live); live += n; return n
        }
        for _ in 0..<spawn {
            Task.detached(priority: .utility) { [weak self] in
                guard let self else { return }
                var since = 0
                defer {
                    let s = self.lock.withLock { self.live -= 1; return self.save }
                    if since > 0 { s?() }
                }
                while true {
                    while model.held { try? await Task.sleep(nanoseconds: Self.holdPoll); if self.lock.withLock({ self.noModel }) { return } }
                    // Whole photos until the request has `batch` faces; a photo with none is done at once.
                    var group: [(SetsIngest.Preview, [[Double]], [Data])] = [], n = 0
                    while n < Self.batch, let p = self.take() {
                        guard !self.ingest.isGone(p.rel), let boxes = await faces(p), let jpeg = try? self.ingest.preview(p) else { self.drop(p); continue }
                        let bs = Array(boxes.prefix(Self.perPhoto))
                        if bs.isEmpty { self.put(p, []); continue }
                        let crops = Self.crops(jpeg: jpeg, boxes: bs)
                        guard crops.count == bs.count else { self.drop(p); continue }
                        group.append((p, bs, crops)); n += bs.count
                    }
                    if group.isEmpty { return }
                    let got = await answer(group.flatMap(\.2))
                    guard let got, got.count == n else {
                        self.lock.withLock { self.noModel = got == nil; for g in group { self.inFlight.remove(g.0) } }
                        if got == nil { return } else { continue }
                    }
                    var k = 0
                    for (p, bs, _) in group {
                        self.put(p, bs.map { b in defer { k += 1 }; return Face(b: b, a: got[k]?.0, s: got[k]?.1) })
                    }
                    since += 1
                    if since >= 10 { since = 0; self.lock.withLock { self.save }?() }
                }
            }
        }
    }

    private func take() -> SetsIngest.Preview? {
        lock.withLock { guard !noModel, !queue.isEmpty else { return nil }; let p = queue.removeFirst(); inFlight.insert(p); return p }
    }
    private func drop(_ p: SetsIngest.Preview) { lock.withLock { _ = inFlight.remove(p) } }
    private func put(_ p: SetsIngest.Preview, _ f: [Face]) { lock.withLock { inFlight.remove(p); found[p] = f } }

    /// The square around a face box (fractions, from the top left) that takes in the head: `margin` × the box's
    /// long side, centred on it, inside the frame; in pixels of a `w` × `h` image.
    static func cropRect(_ b: [Double], w: Int, h: Int) -> CGRect? {
        guard b.count == 4, b.allSatisfy(\.isFinite), b[2] > 0, b[3] > 0, w > 0, h > 0 else { return nil }
        let W = Double(w), H = Double(h), side = max(b[2] * W, b[3] * H) * margin
        let cx = (b[0] + b[2] / 2) * W, cy = (b[1] + b[3] / 2) * H
        let r = CGRect(x: cx - side / 2, y: cy - side / 2, width: side, height: side).intersection(CGRect(x: 0, y: 0, width: W, height: H)).integral
        return r.width >= 8 && r.height >= 8 ? r : nil
    }

    /// Each box cropped from the preview (upright, 1536 px on the long edge, as SetsFaces measured it) as a JPEG of
    /// at most `cropPixels`; empty when the preview doesn't decode, shorter when a box falls outside.
    static func crops(jpeg: Data, boxes: [[Double]]) -> [Data] {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return [] }
        let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                  kCGImageSourceThumbnailMaxPixelSize: SetsFaces.pixels]
        guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, o as CFDictionary) else { return [] }
        return boxes.compactMap { b in
            guard let r = cropRect(b, w: img.width, h: img.height), let cut = img.cropping(to: r) else { return nil }
            let k = min(1, Double(cropPixels) / Double(max(cut.width, cut.height)))
            let W = max(1, Int(Double(cut.width) * k)), H = max(1, Int(Double(cut.height) * k))
            guard let cs = CGColorSpace(name: CGColorSpace.sRGB),
                  let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
            ctx.interpolationQuality = .high
            ctx.draw(cut, in: CGRect(x: 0, y: 0, width: W, height: H))
            guard let small = ctx.makeImage() else { return nil }
            let out = NSMutableData()
            guard let d = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil) else { return nil }
            CGImageDestinationAddImage(d, small, [kCGImageDestinationLossyCompressionQuality: 0.88] as CFDictionary)
            return CGImageDestinationFinalize(d) ? out as Data : nil
        }
    }

    /// The question, the same as `Tools/peopleage/classify.mjs` asks (what was measured).
    static func prompt(_ n: Int) -> String {
        "You see \(n) face photos, numbered 1 to \(n) in order. For each, estimate the person's age in years from the face, skin, hair and build. Answer only JSON: [{\"i\":1,\"age\":34,\"sure\":0.8}, …] with one entry per photo. \"sure\" is 0 to 1: low when the face is blurred, turned away, small or hidden."
    }

    /// The model's answer as one (age, sure) per face in order, nil for a face it skipped; nil when it isn't a list.
    /// Ages outside 0 … 110 are none; sure is clamped to 0 … 1 (0.5 when it gave none).
    static func parse(_ text: String, count n: Int) -> [(Int, Double)?]? {
        guard let a = text.firstIndex(of: "["), let z = text.lastIndex(of: "]"), a < z,
              let d = String(text[a...z]).data(using: .utf8), let arr = (try? JSONSerialization.jsonObject(with: d)) as? [Any] else { return nil }
        let rows = arr.compactMap { $0 as? [String: Any] }
        var out = [(Int, Double)?](repeating: nil, count: n)
        for (k, r) in rows.enumerated() {
            let i = ((r["i"] as? NSNumber)?.intValue).map { $0 - 1 } ?? k
            guard i >= 0, i < n, let age = (r["age"] as? NSNumber)?.doubleValue, age.isFinite, age >= 0, age <= 110 else { continue }
            let s = (r["sure"] as? NSNumber)?.doubleValue ?? 0.5
            out[i] = (Int(age.rounded()), min(1, max(0, s.isFinite ? s : 0.5)))
        }
        return out
    }
}

extension SetsAskModel {
    /// Ages for face crops (JPEGs) from the vision model, one per crop in order; nil when no model answers.
    nonisolated func ages(jpegs: [Data]) async -> [(Int, Double)?]? {
        guard !jpegs.isEmpty else { return [] }
        var content: [[String: Any]] = [["type": "text", "text": SetsAskAges.prompt(jpegs.count)]]
        for j in jpegs { content.append(["type": "image_url", "image_url": ["url": "data:image/jpeg;base64," + j.base64EncodedString()]]) }
        let body: [String: Any] = ["model": Self.visionModel, "temperature": 0, "max_tokens": 40 * jpegs.count + 40,
                                   "messages": [["role": "user", "content": content]]]
        var req = URLRequest(url: Self.loopback)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = data
        do {
            let (d, r) = try await Self.locateSession.data(for: req)
            guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 200_000,
                  let j = try JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let ch = (j["choices"] as? [[String: Any]])?.first, let msg = ch["message"] as? [String: Any],
                  let out = msg["content"] as? String else { return nil }
            return SetsAskAges.parse(out, count: jpegs.count) ?? Array(repeating: nil, count: jpegs.count)
        } catch {
            LuminaLog.app.info("ask ages: no answer (\(error.localizedDescription, privacy: .private))")
            return nil
        }
    }
}
// The ask line's planner (Debug builds only, docs/ask-canvas/SPEC.md §4): a Qwen3.5-4B LoRA fine-tuned on the ask → program
// pairs (Tools/ask-planner, trained on Tinker from text only) and run on this Mac as 4-bit MLX by LM Studio on the loopback.
// The page asks it after ⏎ only, when the line's own reading didn't cover the whole ask, and in the background (shadow) on
// asks the line did read. One copy of the model, ever: `warm` looks at what LM Studio has loaded first and loads only when
// none is (its just-in-time load of `plannerKey`); a model loaded by hand under the identifier `ask-planner` is used as is.
// The prompt is plumbing's (the system line and the planner card, Tools/ask-planner/sys.json + card.mjs); the think block
// is closed in the prompt, as training had it (Qwen3.5's chat endpoint thinks for every token it is allowed). Text in, text out.
actor SetsAskPlannerLM {
    static let base = "http://127.0.0.1:1234"
    /// The model LM Studio lists for the planner folder: `~/.lmstudio/models/lumina/ask-planner-current` →
    /// ~/LuminaEvidence/ask-planner/tinker/mlx/current, which an adopted training round moves to its own 4-bit MLX export;
    /// `fallbackKey` (the first round, s1-r16) when that is missing. LUMINA_ASK_PLANNER_MODEL names another.
    static let plannerKey = ProcessInfo.processInfo.environment["LUMINA_ASK_PLANNER_MODEL"] ?? "ask-planner-current"
    static let fallbackKey = "ask-planner-s1-r16"
    static let aliases: Set<String> = ["ask-planner", plannerKey, fallbackKey]
    static let maxSystem = 4000, maxUser = 6000, maxTokens = 300
    private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 20      // a just-in-time load takes 3–8 s before the first token
        c.timeoutIntervalForResource = 25
        c.waitsForConnectivity = false
        c.urlCache = nil
        c.httpCookieStorage = nil
        c.connectionProxyDictionary = [:]
        return URLSession(configuration: c)
    }()
    /// The identifier the loaded copy answers to (nil until `warm` found or loaded one).
    private(set) var loaded: String?
    private var warming: Task<[String: Any], Never>?

    private func json(_ path: String, body: [String: Any]?) async -> [String: Any]? {
        guard let url = URL(string: Self.base + path) else { return nil }
        var req = URLRequest(url: url)
        if let body { req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "Content-Type"); req.httpBody = try? JSONSerialization.data(withJSONObject: body) }
        do {
            let (d, r) = try await session.data(for: req)
            guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 400_000 else { return nil }
            return try JSONSerialization.jsonObject(with: d) as? [String: Any]
        } catch { LuminaLog.app.info("ask planner: no answer (\(error.localizedDescription, privacy: .private))"); return nil }
    }

    /// The planner's identifier among the models LM Studio has loaded now (nil: none loaded, or no LM Studio).
    private func loadedNow() async -> String?? {
        guard let j = await json("/api/v0/models", body: nil), let list = j["data"] as? [[String: Any]] else { return .none }
        let ids = list.filter { ($0["state"] as? String) == "loaded" }.compactMap { $0["id"] as? String }
        return .some(ids.first { Self.aliases.contains($0) })
    }

    /// Ready the planner (on shoot open, `.utility`): {ready, model, loaded: "found"|"loaded", ms} or {ready: false, why}.
    /// Never loads a second copy: a loaded one is used; a load runs once at a time.
    func warm() async -> [String: Any] {
        if let w = warming { return await w.value }
        let t = Task<[String: Any], Never>(priority: .utility) {
            let t0 = Date()
            guard let now = await self.loadedNow() else { return ["ready": false, "why": "no LM Studio on 127.0.0.1:1234"] }
            if let id = now { await self.setLoaded(id); return ["ready": true, "model": id, "loaded": "found", "ms": Int(Date().timeIntervalSince(t0) * 1000)] }
            // none loaded: one token through the just-in-time load (the current round's, else the first round's)
            for key in [Self.plannerKey, Self.fallbackKey] {
                let body: [String: Any] = ["model": key, "prompt": "<|im_start|>user\nhi<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n", "max_tokens": 1, "temperature": 0]
                if await self.json("/v1/completions", body: body) != nil, let again = await self.loadedNow(), let id = again {
                    await self.setLoaded(id)
                    return ["ready": true, "model": id, "loaded": "loaded", "ms": Int(Date().timeIntervalSince(t0) * 1000)]
                }
            }
            return ["ready": false, "why": "LM Studio has no \(Self.plannerKey) to load"]
        }
        warming = t
        let r = await t.value
        warming = nil
        return r
    }
    private func setLoaded(_ id: String) { loaded = id }

    /// One token through the loaded planner, to page its weights back in (`SetsAskWake`); never loads one. Its ms, or nil.
    func ping() async -> Int? {
        guard let now = await loadedNow(), let id = now else { return nil }
        loaded = id
        let t0 = Date()
        let body: [String: Any] = ["model": id, "prompt": "<|im_start|>user\nhi<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n", "max_tokens": 1, "temperature": 0]
        guard await json("/v1/completions", body: body) != nil else { return nil }
        return Int(Date().timeIntervalSince(t0) * 1000)
    }

    /// One program for one ask: {text, model, ms, tokens} or nil (no model, a timeout, an answer of the wrong shape).
    func plan(system: String, user: String) async -> [String: Any]? {
        guard !user.isEmpty, system.count <= Self.maxSystem, user.count <= Self.maxUser else { return nil }
        if loaded == nil { _ = await warm() }
        guard let id = loaded else { return nil }
        let prompt = "<|im_start|>system\n" + system + "<|im_end|>\n<|im_start|>user\n" + user + "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"
        let body: [String: Any] = ["model": id, "prompt": prompt, "max_tokens": Self.maxTokens, "temperature": 0, "stop": ["<|im_end|>"]]
        let t0 = Date()
        guard let j = await json("/v1/completions", body: body), let ch = (j["choices"] as? [[String: Any]])?.first, let text = ch["text"] as? String else {
            loaded = nil   // unloaded meanwhile (LM Studio's idle TTL): warm again on the next ask
            return nil
        }
        let used = (j["usage"] as? [String: Any])?["completion_tokens"] as? Int ?? 0
        return ["text": String(text.prefix(4000)), "model": id, "ms": Int(Date().timeIntervalSince(t0) * 1000), "tokens": used]
    }
}

// Wakes the ask line's models when the line opens or is typed in (Debug builds only; bridge op `askPlanWarm` with `ping`). On a
// Mac short of memory LM Studio's weights are paged out while unused: after 90 s idle the planner took 5.3 s for a 330-token
// prompt and 0.4 s warm; a one-token request first (0.5 s cold, 50 ms warm) brought the same prompt to 0.16 s (2026-12-03,
// 8.9 GB of swap in use). Owners type 3 to 36 s before ⏎ (the ask log's `type` stage), so a ping at the line's first key hides
// the wake. Only models LM Studio already has loaded are touched (a request naming an unloaded one would load it); at most
// once every `every`; nothing is shown or kept.
actor SetsAskWake {
    static let every: TimeInterval = 20
    private var last: Date?
    private var running: Task<[String: Any], Never>?

    func ping(planner: SetsAskPlannerLM, model: SetsAskModel) async -> [String: Any] {
        if let r = running { return await r.value }
        if let l = last, Date().timeIntervalSince(l) < Self.every { return ["ping": false, "why": "pinged \(Int(Date().timeIntervalSince(l))) s ago"] }
        last = Date()
        let t = Task<[String: Any], Never>(priority: .utility) {
            let loaded = await Self.loaded()
            async let p = planner.ping()
            async let v: Int? = loaded.contains(SetsAskModel.visionModel) ? Self.chat(SetsAskModel.visionModel, image: true) : nil
            async let m: Int? = loaded.contains(model.model) ? Self.chat(model.model, image: false) : nil
            let (pm, vm, mm) = await (p, v, m)
            var out: [String: Any] = ["ping": true]
            if let pm { out["planner"] = pm }
            if let vm { out["vision"] = vm }
            if let mm { out["model"] = mm }
            return out
        }
        running = t
        let r = await t.value
        running = nil
        return r
    }

    /// The models LM Studio has loaded now (none when it doesn't answer).
    static func loaded() async -> Set<String> {
        guard let url = URL(string: "http://127.0.0.1:1234/api/v0/models"),
              let (d, r) = try? await SetsAskModel.locateSession.data(from: url), (r as? HTTPURLResponse)?.statusCode == 200,
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let list = j["data"] as? [[String: Any]] else { return [] }
        return Set(list.filter { ($0["state"] as? String) == "loaded" }.compactMap { $0["id"] as? String })
    }

    /// A grey 32 px JPEG: enough to run the vision tower once.
    static let tiny: Data? = {
        guard let ctx = CGContext(data: nil, width: 32, height: 32, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(),
                                  bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
        ctx.setFillColor(gray: 0.5, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: 32, height: 32))
        guard let img = ctx.makeImage() else { return nil }
        let out = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dst, img, nil)
        return CGImageDestinationFinalize(dst) ? out as Data : nil
    }()

    /// One token from a chat model on the loopback (with the tiny image for a vision model); its ms, or nil.
    static func chat(_ model: String, image: Bool) async -> Int? {
        var content: [[String: Any]] = [["type": "text", "text": "hi"]]
        if image, let t = tiny { content.insert(["type": "image_url", "image_url": ["url": "data:image/jpeg;base64," + t.base64EncodedString()]], at: 0) }
        let body: [String: Any] = ["model": model, "temperature": 0, "max_tokens": 1, "messages": [["role": "user", "content": content]]]
        var req = URLRequest(url: SetsAskModel.loopback)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = data
        let t0 = Date()
        guard let (_, r) = try? await SetsAskModel.locateSession.data(for: req), (r as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return Int(Date().timeIntervalSince(t0) * 1000)
    }
}
#endif
