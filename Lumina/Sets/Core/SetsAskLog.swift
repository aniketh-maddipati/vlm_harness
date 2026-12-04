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
    /// Debug: every shoot's lines in one more file beside `shoots/` (the stream's learn-at-once store: worked asks become
    /// examples in any shoot, ⌥⌘/ notes become labels; `SetsAskExamples.useLearned` / `labels`), rotated at `learnedCap`.
    static let learned = "asks-learned.jsonl", learnedOlder = "asks-learned.1.jsonl", learnedCap = 1024 * 1024
    /// The most a shoot's current log holds before it is rotated.
    static let cap = 256 * 1024
    /// The record's version: export.py reads by it.
    static let version = 1
    /// What the next move was. `none`: 10 s passed after an ask that was not applied; `left`: the page went away first.
    /// Debug builds watch 30 s and say it the owner's way (2026-12-03): acted (kept or rejected inside the result, or opened
    /// Edit), refined (a follow-up stacked on it), undone (⌘Z or esc within 10 s), retyped (a new ask sharing at least half
    /// its words), ignored, wrong (⌥⌘/: the owner said so).
    static let outcomes: Set<String> = ["kept", "undo", "esc", "retyped", "none", "left", "acted", "refined", "undone", "ignored", "wrong", "open"]
    static let maxCard = 6000
    static let maxText = 400, maxWhy = 200, maxParsed = 4096, maxFixes = 16, maxWord = 64, maxOps = 4096, maxLooks = 8192
    /// Which level of the line answered: its grammar, a word fix, a stored example, the planner, or the image match.
    static let levels: Set<String> = ["grammar", "word", "example", "planner", "match", "none"]
    /// The label an ask carries for the planner's training rows (Tools/ask-planner/export-log.mjs).
    static let labels: Set<String> = ["kept", "bad", "rephrase", "good", "none"]
    /// Which paths answered (Debug), the stages timed, the keystroke counts and how the result showed.
    static let paths: Set<String> = ["grammar", "word", "example", "match", "model", "planner", "gate", "label"]
    static let stageKeys: Set<String> = ["type", "line", "match", "model", "planner", "apply"]
    static let keyKeys: Set<String> = ["typed", "deleted", "ghost", "ghostSeen", "pasted", "ms"]
    static let shownAs: Set<String> = ["split", "highlight", "temp", "none"]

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
        if let v = body["via"] as? String, v == "rephrase" || v == "flag" { r["via"] = v }
        // Debug's fuller record: the ask's own id (a later ⌥⌘/ line names it), the shoot (a hash of its id, never its name),
        // the paths that answered, ms per stage, the keystroke counts, how the result showed, the owner's flag and note
        if let i = body["id"] as? String, i.count <= 16, i.allSatisfy({ $0.isLetter || $0.isNumber }) { r["id"] = i }
        if let h = body["shoot"] as? String, h.count <= 16, h.allSatisfy({ $0.isHexDigit }) { r["shoot"] = h }
        if let a = body["path"] as? [Any] { let ps = a.compactMap { $0 as? String }.filter { paths.contains($0) }.prefix(8); if !ps.isEmpty { r["path"] = Array(ps) } }
        for (k, keys) in [("stages", stageKeys), ("keys", keyKeys)] {
            if let o = body[k] as? [String: Any] {
                var m: [String: Int] = [:]
                for (kk, v) in o where keys.contains(kk) { if let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), n.doubleValue.isFinite, n.doubleValue >= 0, n.doubleValue <= 1_000_000 { m[kk] = n.intValue } }
                if !m.isEmpty { r[k] = m }
            }
        }
        if let s = body["shown"] as? String, shownAs.contains(s) { r["shown"] = s }
        if let f = body["flag"] as? String, f == "wrong" { r["flag"] = f }
        if let note = text("note", maxText) { r["note"] = note }
        if let meant = text("meant", maxText) { r["meant"] = meant }
        // Debug: the planner card as the ask saw it (handles, counts, words; plumbing's plannerCard), for the training rows
        if let card = text("card", maxCard) { r["card"] = card }   // what ran in its place: the owner's own label for these words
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

    /// A line cut into parts of at most `size` UTF-8 bytes, at character boundaries (the unified log cuts a message near 1 KB).
    static func logParts(_ s: String, size: Int = 700) -> [String] {
        var out: [String] = [], cur = "", n = 0
        for ch in s { let b = String(ch).utf8.count; if n + b > size, !cur.isEmpty { out.append(cur); cur = ""; n = 0 }; cur.append(ch); n += b }
        if !cur.isEmpty || out.isEmpty { out.append(cur) }
        return out
    }

    /// One line of JSON (sorted keys, no newline inside), or nil.
    static func line(_ record: [String: Any]) -> Data? {
        guard var d = try? JSONSerialization.data(withJSONObject: record, options: [.sortedKeys, .withoutEscapingSlashes]) else { return nil }
        d.append(0x0A)
        return d
    }

    /// Appends the line to `folder/asks.jsonl`, rotating it first when it would pass `cap`.
    static func append(_ line: Data, in folder: URL, cap: Int = cap) throws {
        try append(line, to: folder.appendingPathComponent(file), older: folder.appendingPathComponent(older), cap: cap)
    }

    /// Appends the line to `url`, moving it to `older` first when it would pass `cap`.
    static func append(_ line: Data, to url: URL, older old: URL, cap: Int) throws {
        let fm = FileManager.default
        try fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        if size > 0, size + line.count > cap {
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

    /// Stores the record for the shoot whose folder is `folder` (in the background); false when it isn't a record. Debug: the
    /// line also goes to `learned` (every shoot's lines, the learn-at-once store) and to the unified log (the stream).
    static func store(_ body: [String: Any], in folder: URL, build: String, learned: URL? = nil) -> Bool {
        guard let r = record(body, build: build), r["outcome"] as? String != "open", let l = line(r) else { return false }
        queue.async {
            do { try append(l, in: folder) } catch { LuminaLog.app.error("ask log not written: \(error.localizedDescription, privacy: .private)") }
            #if DEBUG
            if let learned {
                do { try append(l, to: learned, older: learned.deletingLastPathComponent().appendingPathComponent(learnedOlder), cap: learnedCap) }
                catch { LuminaLog.app.error("ask learned store not written: \(error.localizedDescription, privacy: .private)") }
            }
            #endif
        }
        #if DEBUG
        stream(l)
        #endif
        return true
    }

    /// Debug: the ⏎ itself (outcome `open`: the text, its id, the keystrokes), to the stream only; the outcome line follows.
    /// True when it is one (streamed only by the app itself, `streams`). Release: false, nothing logged.
    static func event(_ body: [String: Any], build: String) -> Bool {
        #if DEBUG
        guard let r = record(body, build: build), r["outcome"] as? String == "open", let l = line(r) else { return false }
        stream(l)
        return true
        #else
        return false
        #endif
    }

    #if DEBUG
    /// Only the app itself streams the owner's asks: not its unit tests (the test host is the app) and not the probe, which
    /// compiles this file too.
    static let streams: Bool = {
        let env = ProcessInfo.processInfo.environment
        guard env["XCTestConfigurationFilePath"] == nil, env["XCTestBundlePath"] == nil, env["XCTestSessionIdentifier"] == nil else { return false }
        let id = Bundle.main.bundleIdentifier ?? ""
        return id.hasPrefix("com.lumina.app") || id == "com.aniketh.lumina"
    }()

    /// The line to the unified log, so Tools/ask-planner/collect-asks.py can copy it to ~/LuminaEvidence/asks (this container
    /// is closed to other apps; `--follow` is the live stream). Text only, never sent anywhere; Release logs none of it.
    /// A unified-log message is cut near 1 KB, so a long line goes in parts: "asklog <key> <i>/<n> <part>", joined again by the script.
    static func stream(_ l: Data) {
        guard streams, let s = String(data: l, encoding: .utf8)?.trimmingCharacters(in: .newlines) else { return }
        let parts = logParts(s), key = String(UUID().uuidString.prefix(8))
        for (i, p) in parts.enumerated() { LuminaLog.app.notice("asklog \(key, privacy: .public) \(i + 1)/\(parts.count) \(p, privacy: .public)") }
    }
    #endif
}
