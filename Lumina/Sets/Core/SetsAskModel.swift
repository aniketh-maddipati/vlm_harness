#if DEBUG
// The ask line's model (Debug builds only; Release compiles none of this file, and trust_check.py
// refuses a networking API anywhere else): when the line can't read a phrase, the page asks a model
// running on this Mac to rewrite it in the line's own words. The only address is the Mac's loopback,
// where LM Studio serves a local model (`lms load qwen3-4b-instruct-2507-mlx`); nothing goes further.
// The answer is only a suggestion: the page validates every step against the grammar and shows it to
// be taken with tab; nothing runs from here. Research: Tools/loose-phrasing/REPORT.md.
import Foundation
import ImageIO

final class SetsAskModel: @unchecked Sendable {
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

    /// {steps: [String], cant: [String], ms} from the model, or nil (no model loaded, a timeout, an
    /// answer that isn't the shape asked for). `system` and `user` come from plumbing, bounded here.
    /// `plan`: the plan reading instead, {request, plan: [{content, without, chips: [{slot, value}]}], cant, ms}:
    /// what the photos show as written, for the image match, and chips for what Lumina measures.
    func ask(system: String, user: String, plan: Bool = false) async -> [String: Any]? {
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
        let body: [String: Any] = [
            "model": model, "temperature": 0, "max_tokens": plan ? 500 : 200,
            "messages": [["role": "system", "content": system], ["role": "user", "content": user]],
            "response_format": ["type": "json_schema", "json_schema": ["name": "ask", "strict": true, "schema": schema]],
        ]
        var req = URLRequest(url: Self.endpoint)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = data
        let t0 = ContinuousClock.now
        do {
            let (d, r) = try await session.data(for: req)
            guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 200_000,
                  let j = try JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let ch = (j["choices"] as? [[String: Any]])?.first, let msg = ch["message"] as? [String: Any],
                  let text = msg["content"] as? String, let od = text.data(using: .utf8),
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
// The 4B's index of a shoot, for the ask line's words (Debug builds): what a vision model on the loopback
// says each photo shows (up to 12 short tags and the main subject), so "torii gates", "heron", "train
// station" are words the line reads. Measured on the November shoot: find-by-meaning precision 0.76 /
// recall 0.86 against Vision's 0.23 / 0.12 (Tools/vision-router/REPORT.md). One photo per request, two
// in flight, in the background; what is found is kept with the shoot (`askindex.json`) and read back
// when it opens. The words are a guess: the page never keeps or un-keeps on them alone.
nonisolated final class SetsAskIndex: @unchecked Sendable {
    /// `caption`: one sentence, landmarks by name ("…the Oriental Pearl Tower…"): the words a tag list leaves out. An entry
    /// kept before captions has none and is asked again in the background, its tags still used until then.
    struct Entry: Codable, Equatable { var tags: [String]; var subject: String; var caption: String? = nil }
    struct Kept: Codable {
        struct Photo: Codable { var p: String, o: Int, l: Int, r: Int; var e: Entry }
        var model: String
        var photos: [Photo]
    }
    static let lanes = 2
    private let ingest: SetsIngest
    private let lock = NSLock()
    private var found: [SetsIngest.Preview: Entry] = [:]
    private var filling = 0
    private(set) var running = 0
    /// The model answered nothing on the last try (none loaded): the fill stops until asked again.
    private(set) var noModel = false

    init(ingest: SetsIngest) { self.ingest = ingest }

    func seed(_ data: Data) {
        guard let k = try? JSONDecoder().decode(Kept.self, from: data), k.model == SetsAskModel.visionModel else { return }
        lock.withLock { for x in k.photos { let p = SetsIngest.Preview(rel: x.p, offset: x.o, length: x.l, orientation: x.r); if found[p] == nil { found[p] = x.e } } }
    }

    func held(_ items: [SetsIngest.Preview]) -> [(SetsIngest.Preview, Entry)] { lock.withLock { items.compactMap { p in found[p].map { (p, $0) } } } }

    func kept(_ items: [SetsIngest.Preview]) -> Data? {
        try? JSONEncoder().encode(Kept(model: SetsAskModel.visionModel, photos: held(items).map { Kept.Photo(p: $0.0.rel, o: $0.0.offset, l: $0.0.length, r: $0.0.orientation, e: $0.1) }))
    }

    /// Indexes every photo of `items` not held yet, `lanes` at a time; `save` every 20 photos and at
    /// the end. One fill at a time: a new call takes over from the last.
    func fill(_ items: [SetsIngest.Preview], model: SetsAskModel, save: @escaping @Sendable () -> Void) {
        let (todo, turn): ([SetsIngest.Preview], Int) = lock.withLock { filling += 1; noModel = false; return (items.filter { found[$0]?.caption == nil }, filling) }
        guard !todo.isEmpty else { return }
        let next = Cursor(todo)
        for _ in 0..<Self.lanes {
            Task.detached(priority: .utility) { [weak self] in
                guard let self else { return }
                self.lock.withLock { self.running += 1 }
                defer { self.lock.withLock { self.running -= 1 } }
                var since = 0
                while let p = next.take() {
                    guard self.lock.withLock({ self.filling == turn && !self.noModel }), !self.ingest.isGone(p.rel) else { break }
                    guard let jpeg = try? self.ingest.preview(p) else { continue }
                    guard let e = await model.index(jpeg: jpeg) else { self.lock.withLock { self.noModel = true }; break }
                    self.lock.withLock { self.found[p] = e }
                    since += 1
                    if since >= 10 { since = 0; save() }
                }
                if since > 0 { save() }
            }
        }
    }

    private nonisolated final class Cursor: @unchecked Sendable {
        private var list: [SetsIngest.Preview]; private var at = 0; private let lock = NSLock()
        init(_ l: [SetsIngest.Preview]) { list = l }
        func take() -> SetsIngest.Preview? { lock.withLock { guard at < list.count else { return nil }; at += 1; return list[at - 1] } }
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
#endif
