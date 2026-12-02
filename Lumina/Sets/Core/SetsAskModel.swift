#if DEBUG
// The ask line's model (Debug builds only; Release compiles none of this file, and trust_check.py
// refuses a networking API anywhere else): when the line can't read a phrase, the page asks a model
// running on this Mac to rewrite it in the line's own words. The only address is the Mac's loopback,
// where LM Studio serves a local model (`lms load qwen3-4b-instruct-2507-mlx`); nothing goes further.
// The answer is only a suggestion: the page validates every step against the grammar and shows it to
// be taken with tab; nothing runs from here. Research: Tools/loose-phrasing/REPORT.md.
import Foundation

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

    /// {steps: [String], cant: [String], ms} from the model, or nil (no model loaded, a timeout, an
    /// answer that isn't the shape asked for). `system` and `user` come from plumbing, bounded here.
    func ask(system: String, user: String) async -> [String: Any]? {
        guard !user.isEmpty, user.count <= 400, system.count <= 20_000 else { return nil }
        let props: [String: Any] = ["steps": ["type": "array", "items": ["type": "string"]], "cant": ["type": "array", "items": ["type": "string"]]]
        let schema: [String: Any] = ["type": "object", "additionalProperties": false, "required": ["steps", "cant"], "properties": props]
        let body: [String: Any] = [
            "model": model, "temperature": 0, "max_tokens": 200,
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
            let e = ContinuousClock.now - t0
            return ["steps": Array(words("steps")), "cant": Array(words("cant")), "ms": Double(e.components.seconds) * 1000 + Double(e.components.attoseconds) / 1e15, "model": model]
        } catch {
            LuminaLog.app.info("ask model: no answer (\(error.localizedDescription, privacy: .private))")
            return nil
        }
    }
}
#endif
