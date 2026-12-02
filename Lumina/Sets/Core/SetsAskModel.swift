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

    /// The form's chip slots (plumbing's `FORM_SLOTS`): the model reads the request for meaning and
    /// fills these; plumbing checks every value against this shoot's lists and writes the line's words.
    static let formSlots = ["thing", "either", "without", "says", "day", "part", "after", "before", "around", "camera", "lens", "card",
                            "quality", "not quality", "decided", "kind", "where", "first", "last", "order", "group", "action", "count"]

    /// {steps: [String], cant: [String], ms} from the model, or nil (no model loaded, a timeout, an
    /// answer that isn't the shape asked for). `system` and `user` come from plumbing, bounded here.
    /// `form`: the second reading, {request, form: [[{slot, value}]], cant, ms} (Tools/loose-phrasing/form.mjs).
    func ask(system: String, user: String, form: Bool = false) async -> [String: Any]? {
        guard !user.isEmpty, user.count <= 400, system.count <= 20_000 else { return nil }
        let strings: [String: Any] = ["type": "array", "items": ["type": "string"]]
        let chip: [String: Any] = ["type": "object", "additionalProperties": false, "required": ["slot", "value"],
                                   "properties": ["slot": ["type": "string", "enum": Self.formSlots], "value": ["type": "string"]]]
        let props: [String: Any] = form
            ? ["request": ["type": "string", "enum": ["do", "question", "chat", "unclear"]], "steps": ["type": "array", "items": ["type": "array", "items": chip]], "cant": strings]
            : ["steps": strings, "cant": strings]
        let schema: [String: Any] = ["type": "object", "additionalProperties": false, "required": form ? ["request", "steps", "cant"] : ["steps", "cant"], "properties": props]
        let body: [String: Any] = [
            "model": model, "temperature": 0, "max_tokens": form ? 500 : 200,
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
            if form {
                let chips: [[[String: String]]] = ((o["steps"] as? [Any]) ?? []).prefix(6).map { step in
                    ((step as? [Any]) ?? []).prefix(12).compactMap { c in
                        guard let c = c as? [String: Any], let k = c["slot"] as? String, Self.formSlots.contains(k), let v = c["value"] as? String else { return nil }
                        return ["slot": k, "value": String(v.prefix(80))]
                    }
                }
                return ["request": (o["request"] as? String).map { String($0.prefix(12)) } ?? "unclear", "form": chips, "cant": Array(words("cant")), "ms": ms, "model": model]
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
    static let visionModel = ProcessInfo.processInfo.environment["LUMINA_ASK_VISION_MODEL"] ?? "qwen3-vl-4b-instruct-mlx"
    static let locatePixels = 768
    private static let locateSession: URLSession = {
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
    static func thingName(_ s: String) -> String? {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !t.isEmpty, t.count <= 60, t.allSatisfy({ $0.isLetter || $0.isNumber || $0 == " " || $0 == "-" || $0 == "'" }) else { return nil }
        return t
    }

    /// The preview as a JPEG of `locatePixels` on the long edge, upright.
    static func small(jpeg: Data) -> Data? {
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
    static func box(_ b: [Double]) -> [Double]? {
        guard b.count == 4, b.allSatisfy(\.isFinite) else { return nil }
        let c = b.map { min(max($0, 0), 1000) / 1000 }
        let x = min(c[0], c[2]), y = min(c[1], c[3]), w = abs(c[2] - c[0]), h = abs(c[3] - c[1])
        guard w >= 0.01, h >= 0.01 else { return nil }
        return [x, y, w, h].map { ($0 * 1000).rounded() / 1000 }
    }

    /// {seen: "yes" | "no" | "can't tell", subject: Bool, box: [x, y, w, h] | null, ms, model}, or nil
    /// (no vision model loaded, a timeout, an answer that isn't the shape asked for).
    func locate(jpeg: Data, thing: String) async -> [String: Any]? {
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
        var req = URLRequest(url: Self.endpoint)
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
#endif
