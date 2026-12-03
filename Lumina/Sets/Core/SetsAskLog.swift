import Foundation

// The ask line's real-ask log, in every build (`askLog`): one line per ask the owner ran (⏎ in the line), with what the
// grammar read it as, how many photos it came to, whether it was applied, and what the owner did next: kept it, took it
// back with ⌘Z, left with Esc, or typed another ask within 10 s. Plumbing watches for the next move and sends the record
// once it is known. It is the data set for the ask line's planner (Tools/ask-log/export.py →
// ~/LuminaEvidence/ask-planner/real-asks.jsonl), read by hand on the Mac.
//
// Kept with the shoot, in the app's own container (`shoots/<id>/asks.jsonl`, never beside the photos), appended one JSON
// line at a time, never sent anywhere. Bounded: only the fields below, each cut to its size; a file passing `cap` becomes
// `asks.1.jsonl` (replacing the one before), so a shoot keeps at most twice `cap`. Removed with the shoot's working files.
enum SetsAskLog {
    static let file = "asks.jsonl", older = "asks.1.jsonl"
    /// The most a shoot's current log holds before it is rotated.
    static let cap = 256 * 1024
    /// The record's version: export.py reads by it.
    static let version = 1
    /// What the next move was. `none`: 10 s passed after an ask that was not applied; `left`: the page went away first.
    static let outcomes: Set<String> = ["kept", "undo", "esc", "retyped", "none", "left"]
    static let maxText = 400, maxWhy = 200, maxParsed = 4096, maxFixes = 16, maxWord = 64, maxOps = 4096, maxLooks = 8192
    /// Which level of the line answered: its grammar, a word fix, a stored example, the planner, or the image match.
    static let levels: Set<String> = ["grammar", "word", "example", "planner", "match", "none"]
    /// The label an ask carries for the planner's training rows (Tools/ask-planner/export-log.mjs).
    static let labels: Set<String> = ["kept", "bad", "rephrase"]

    /// The record as it is stored, or nil when it isn't one (no text, an unknown outcome). Only known fields are kept, each
    /// cut to size; the time and build are the Mac's.
    static func record(_ body: [String: Any], now: Date = Date(), build: String) -> [String: Any]? {
        func text(_ k: String, _ n: Int) -> String? {
            guard let s = body[k] as? String else { return nil }
            let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return t.isEmpty ? nil : String(t.prefix(n))
        }
        func count(_ k: String) -> Int? {
            guard let n = body[k] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
            let d = n.doubleValue
            return d.isFinite && d >= 0 && d <= 1_000_000 ? Int(d) : nil
        }
        guard let q = text("q", maxText), let outcome = body["outcome"] as? String, outcomes.contains(outcome) else { return nil }
        var r: [String: Any] = ["v": version, "t": ISO8601DateFormatter().string(from: now), "build": build, "q": q, "outcome": outcome,
                                "applied": body["applied"] as? Bool ?? false]
        if let why = text("why", maxWhy) { r["why"] = why }
        if let next = text("next", maxText) { r["next"] = next }
        for k in ["view", "surface"] { if let s = text(k, 16) { r[k] = s } }
        for k in ["n", "of", "after", "ms"] { if let n = count(k) { r[k] = n } }
        if let l = body["level"] as? String, levels.contains(l) { r["level"] = l }
        // the program the line ran (SPEC.md §4), when a later level made one: a kept ask with a program joins level 2's examples
        if let p = body["program"] as? [String: Any], JSONSerialization.isValidJSONObject(p), let d = try? JSONSerialization.data(withJSONObject: p), d.count <= maxParsed { r["program"] = p }
        // ops and looks: small JSON (op names, counts, photo handles "p12", look strings), dropped whole past their size
        for (k, n) in [("ops", maxOps), ("looks", maxLooks)] {
            if let a = body[k] as? [Any], JSONSerialization.isValidJSONObject(a), let d = try? JSONSerialization.data(withJSONObject: a), d.count <= n { r[k] = a }
        }
        if let l = body["lemmas"] as? [String: String] {
            let m = Dictionary(l.sorted { $0.key < $1.key }.prefix(maxFixes).map { (String($0.key.prefix(maxWord)), String($0.value.prefix(maxWord))) }, uniquingKeysWith: { a, _ in a })
            if !m.isEmpty { r["lemmas"] = m }
        }
        if let ok = body["ok"] as? Bool { r["ok"] = ok }
        // the training label (kept: no ⌘Z within 10 s and no rephrase; bad: ⌘Z within 10 s; rephrase: the plan kept after a
        // rephrase, recorded for the first wording) and the planner's shadow answer (Debug: what it would have done; never run)
        if let l = body["label"] as? String, labels.contains(l) { r["label"] = l }
        if let v = body["via"] as? String, v == "rephrase" { r["via"] = v }
        if let sh = body["shadow"] as? [String: Any], JSONSerialization.isValidJSONObject(sh), let d = try? JSONSerialization.data(withJSONObject: sh), d.count <= maxOps { r["shadow"] = sh }
        if let p = body["parsed"], JSONSerialization.isValidJSONObject(["p": p]),
           let d = try? JSONSerialization.data(withJSONObject: ["p": p]), d.count <= maxParsed + 8 { r["parsed"] = p }
        if let f = body["fixes"] as? [String: Any] {
            var fx: [String: String] = [:]
            for (w, to) in f.sorted(by: { $0.key < $1.key }).prefix(maxFixes) {
                if let to = to as? String, !w.isEmpty { fx[String(w.prefix(maxWord))] = String(to.prefix(maxWord)) }
            }
            if !fx.isEmpty { r["fixes"] = fx }
        }
        return r
    }

    /// One line of JSON (sorted keys, no newline inside), or nil.
    static func line(_ record: [String: Any]) -> Data? {
        guard var d = try? JSONSerialization.data(withJSONObject: record, options: [.sortedKeys, .withoutEscapingSlashes]) else { return nil }
        d.append(0x0A)
        return d
    }

    /// Appends the line to `folder/asks.jsonl`, rotating it first when it would pass `cap`.
    static func append(_ line: Data, in folder: URL, cap: Int = cap) throws {
        let fm = FileManager.default
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(file)
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        if size > 0, size + line.count > cap {
            let old = folder.appendingPathComponent(older)
            try? fm.removeItem(at: old)
            try fm.moveItem(at: url, to: old)
        }
        if !fm.fileExists(atPath: url.path) { fm.createFile(atPath: url.path, contents: nil) }
        let h = try FileHandle(forWritingTo: url)
        defer { try? h.close() }
        try h.seekToEnd()
        try h.write(contentsOf: line)
    }

    /// The writes, one at a time, off the main thread.
    private static let queue = DispatchQueue(label: "lumina.asklog", qos: .utility)

    /// Stores the record for the shoot whose folder is `folder` (in the background); false when it isn't a record.
    static func store(_ body: [String: Any], in folder: URL, build: String) -> Bool {
        guard let r = record(body, build: build), let l = line(r) else { return false }
        queue.async {
            do { try append(l, in: folder) } catch { LuminaLog.app.error("ask log not written: \(error.localizedDescription, privacy: .private)") }
        }
        return true
    }
}
