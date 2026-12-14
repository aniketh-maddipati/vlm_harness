import Foundation

/// A question asked of a shoot's signals (`lumina.query`): which photos, in what order. Each photo
/// is judged on one thing in it (its subject by default), filtered by ranges on that thing's
/// numbers and on three verdicts, then ranked. A photo whose number can't be measured is neither
/// passed nor failed: it is counted as `unknown`, so "can't tell" is never read as "fine".
///
/// The verdicts are the only places a cut point lives:
/// - `focus: behind`: the subject holds almost none of the frame's crisp detail (`peak` under
///   `behindPeak`). Set from 150 photos the owner labelled (2026-11-30): precision 0.80, recall
///   0.91 leave-one-out, against 0.50 / 0.18 for the earlier guess on `lead`.
/// - `highlights`: `none`, `there`, `rebuild` or `gone`, from the frame's white and what the
///   sensor holds there (`LookSensor`). The shares that decide it are first guesses, not fitted.
/// - `sky`: `none` (no sky of size), `white`, `dark`, `blue`, `warm` or `grey`, from the sky's
///   own numbers. First guesses too, set by eye on one shoot's contact sheets (2026-12-01).
/// - `exposure`: `ok`, `lift` (wants `liftFrom` stops or more, and stays clean) or `grain`
///   (wants it, and grain will show), from `LookSignals.lift` and the ISO. "Wants a lift" is
///   fitted to the owner's own Lightroom edits (2026-12-02, Tools/lifteval): precision 0.74,
///   recall 0.51 on the unseen half of 453 catalog edits, 0.77 / 0.59 on the held-out mehendi
///   shoot (94 exports). Clean or grain is ISO × 2^lift against `cleanIso`, set from the owner's
///   answers on 30 frames lifted by their `lift` (clean / grain shows, I'd keep it / too noisy):
///   grain precision 0.84, recall 0.80, fitted on those 30 with none held out. He called only
///   one of the 30 too noisy (ISO 12800 lifted 1.9 stops) and would keep frames lifted past ISO
///   90 000, so there is no "too noisy" verdict: grain is a note, not a fault. Nil when a lift is
///   wanted and the ISO is unknown.
/// There is no "soft" verdict: no cut on `sharp` separated the owner's soft photos (best 0.50 /
/// 0.45), so sharpness is a number to rank by, not a judgement.
///
/// Foundation only: it also runs in the Linux Swift sandbox.
nonisolated enum LookSignalQuery {
    /// A subject under this share of the frame is not judged; the frame is (as the prototype did).
    static let subjectFrom = 0.03
    /// `focus: behind` under this `peak`.
    static let behindPeak = 0.02
    /// A subject this sharp itself is never `behind`: no missed focus of the owner's labels reads 0.70
    /// or more (2026-12-14). The page's `judge` in `lumina-ask.js` holds the same two numbers.
    static let behindSharp = 0.7
    /// Highlights: under this share of white, nothing is blown.
    static let whiteFrom = 0.01
    /// Highlights: gone when this share of the frame, or this share of its white, is lost.
    static let goneFrame = 0.02, goneOfWhite = 0.5
    /// Highlights: there when this share of the white is fully recorded.
    static let thereOfWhite = 0.6
    /// Sky: one under `skyFrom` of the frame is not judged; `white` when this share of it is
    /// blown, `dark` under this exposure (night), `blue` when this share of it is sky blue,
    /// `warm` at or over this warmth with this much colour (a low sun); otherwise `grey`.
    static let skyFrom = 0.03, skyWhite = 0.5, skyDark = -3.0, skyBlue = 0.4, skyWarm = 0.08, skyColour = 0.1
    /// Exposure: a lift is wanted from this many stops; clean while ISO × 2^lift stays at or under `cleanIso`.
    static let liftFrom = 0.5, cleanIso = 3200.0
    /// The most rows answered when the question names no limit, and at all.
    static let limit = 200, maxLimit = 5000

    /// One condition. `key` is a number of the judged thing (`sharp`, `lead`, `peak`, `detail`,
    /// `exposure`, `headroom`, `high`, `hot`, `low`, `streak`, `area`, `offCentre`, `cut`,
    /// `quality`, `eyes`, `warmth`, `colour`, `hue`, `blue`, `blown.there`, `blown.rebuild`,
    /// `blown.gone`), the same of the frame with `frame.` in front, one of the photo's own (`lift`,
    /// `iso`, `liftIso`), or a verdict (`focus`, `highlights`, `sky`, `exposure`) with `equals`.
    struct Condition: Equatable, Sendable {
        var key: String
        var min: Double?, max: Double?
        var equals: [String]?
    }

    struct Query: Equatable, Sendable {
        /// What is judged in each photo: `subject` (the frame when there is none of size),
        /// `frame`, or a kind (`person`, `face`, `object`, `animal`, `sky`, `background`: the
        /// largest of that kind; a photo without one is left out).
        var of = "subject"
        var conditions: [Condition] = []
        /// The keys to order by, first first; `-` in front for largest first.
        var rank: [String] = []
        var limit = LookSignalQuery.limit
    }

    /// One photo of the answer.
    struct Row: Equatable, Sendable {
        var rel: String
        /// The thing that was judged (`subject`, `frame`, `face-1` …).
        var judged: String
        /// The numbers the question used, plus `sharp`, by key. A key is absent when unmeasured.
        var values: [String: Double]
        var focus: String?
        var highlights: String?
        var sky: String?
        /// `ok`, `lift` or `grain`, and the stops behind it.
        var exposure: String?
        var lift: Double?

        var dictionary: [String: Any] {
            var d: [String: Any] = ["path": rel, "of": judged, "values": values]
            if let sky { d["sky"] = sky }
            if let exposure { d["exposure"] = exposure }
            if let lift { d["lift"] = lift }
            if let focus { d["focus"] = focus }
            if let highlights { d["highlights"] = highlights }
            return d
        }
    }

    struct Answer: Equatable, Sendable {
        var rows: [Row]
        /// How many photos passed (before the limit), failed a condition, had nothing of the
        /// asked kind, and could not be judged because a number the question needs is unmeasured.
        var passed: Int, failed: Int, without: Int, unknown: Int

        var dictionary: [String: Any] {
            ["rows": rows.map(\.dictionary), "passed": passed, "failed": failed, "without": without, "unknown": unknown]
        }
    }

    // MARK: Reading a question

    /// A question as the page writes it: `{ of, where: [{ key, min, max, is }], rank: "-sharp" |
    /// ["-sharp", …], limit }`. `is` takes one word or a list. Nil when a key is not one this
    /// knows, so a misspelt question fails instead of answering something else.
    static func parse(_ d: [String: Any]) -> Query? {
        var q = Query()
        if let of = d["of"] as? String {
            guard kinds.contains(of) else { return nil }
            q.of = of
        }
        for c in d["where"] as? [[String: Any]] ?? [] {
            guard let key = c["key"] as? String, known(key) else { return nil }
            let equals = (c["is"] as? String).map { [$0] } ?? (c["is"] as? [String])
            let cond = Condition(key: key, min: number(c["min"]), max: number(c["max"]), equals: equals)
            // A verdict is matched by word, a number by range; the other way round means nothing.
            guard verdicts.contains(key) ? (equals != nil && cond.min == nil && cond.max == nil) : (equals == nil && (cond.min != nil || cond.max != nil)) else { return nil }
            q.conditions.append(cond)
        }
        let rank = (d["rank"] as? String).map { [$0] } ?? (d["rank"] as? [String]) ?? []
        for r in rank {
            let key = r.hasPrefix("-") ? String(r.dropFirst()) : r
            guard known(key), !verdicts.contains(key) else { return nil }
        }
        q.rank = rank
        if let n = number(d["limit"]) { q.limit = Swift.max(1, Swift.min(maxLimit, Int(n))) }
        return q
    }

    static let kinds: Set<String> = ["subject", "frame", "person", "face", "object", "animal", "sky", "background"]
    static let verdicts: Set<String> = ["focus", "highlights", "sky", "exposure"]
    static let numbers: Set<String> = ["sharp", "lead", "peak", "detail", "exposure", "headroom", "high", "hot", "low", "streak", "area",
                                       "offCentre", "cut", "quality", "eyes", "warmth", "colour", "hue", "blue", "blown.there", "blown.rebuild", "blown.gone",
                                       "lift", "iso", "liftIso"]

    static func known(_ key: String) -> Bool {
        verdicts.contains(key) || numbers.contains(key.hasPrefix("frame.") ? String(key.dropFirst(6)) : key)
    }

    private static func number(_ v: Any?) -> Double? {
        if let n = v as? NSNumber { return n.doubleValue.isFinite ? n.doubleValue : nil }
        return (v as? String).flatMap(Double.init)
    }

    // MARK: Verdicts

    /// `behind` when the photo has a subject of size that holds almost none of the crisp detail;
    /// nil when it has none, or the frame has no crisp detail to place.
    static func focus(_ s: LookSignals.Signals) -> String? {
        guard let subject = subject(s), let peak = subject.measure.peak else { return nil }
        return peak < behindPeak && (subject.measure.sharp ?? 0) < behindSharp ? "behind" : "on"
    }

    /// What the frame's white is worth: `none` under `whiteFrom`; otherwise by what the sensor
    /// holds; nil when there is white and the RAW was not read (another format).
    static func highlights(_ s: LookSignals.Signals) -> String? {
        let white = s.frame.high
        guard white >= whiteFrom else { return "none" }
        guard let b = s.frame.blown else { return nil }
        if b.gone >= goneFrame || b.gone >= goneOfWhite * white { return "gone" }
        return b.there >= thereOfWhite * white ? "there" : "rebuild"
    }

    /// What the photo's sky is: `none` without one of size; `white` blown, `dark` at night,
    /// `blue`, `warm` (a low sun) or `grey` (overcast, haze, or washed out).
    static func sky(_ s: LookSignals.Signals) -> String {
        guard let m = s.things.filter({ $0.kind == "sky" }).map(\.measure).max(by: { $0.area < $1.area }), m.area >= skyFrom else { return "none" }
        if m.high >= skyWhite { return "white" }
        if m.exposure < skyDark { return "dark" }
        if m.blue >= skyBlue { return "blue" }
        if m.warmth >= skyWarm, m.colour >= skyColour { return "warm" }
        return "grey"
    }

    /// `ok` under `liftFrom` stops of lift; otherwise `lift` when ISO × 2^lift is at or under
    /// `cleanIso`, `grain` over it; nil when a lift is wanted and the ISO is unknown.
    static func exposure(_ s: LookSignals.Signals) -> String? {
        guard s.lift >= liftFrom else { return "ok" }
        guard let at = s.liftIso else { return nil }
        return at <= cleanIso ? "lift" : "grain"
    }

    static func subject(_ s: LookSignals.Signals) -> LookSignals.Thing? {
        s.things.first { $0.id == "subject" && $0.measure.area >= subjectFrom && $0.measure.sharp != nil }
    }

    // MARK: Answering

    /// The number `key` names, on the judged thing or (with `frame.` in front) the frame.
    static func value(_ key: String, _ thing: LookSignals.Thing?, _ s: LookSignals.Signals) -> Double? {
        if key.hasPrefix("frame.") { return value(String(key.dropFirst(6)), nil, s) }
        let m = thing?.measure ?? s.frame
        switch key {
        case "lift": return s.lift
        case "iso": return s.iso
        case "liftIso": return s.liftIso
        case "sharp": return m.sharp
        case "lead": return m.lead
        case "peak": return m.peak
        case "detail": return m.detail
        case "exposure": return m.exposure
        case "headroom": return m.headroom
        case "high": return m.high
        case "hot": return m.hot
        case "low": return m.low
        case "streak": return m.streak
        case "area": return m.area
        case "warmth": return m.warmth
        case "colour": return m.colour
        case "hue": return m.hue
        case "blue": return m.blue
        case "blown.there": return m.blown?.there
        case "blown.rebuild": return m.blown?.rebuild
        case "blown.gone": return m.blown?.gone
        case "offCentre": return thing?.placement?.offCentre
        case "cut": return thing?.placement?.cut
        case "quality": return thing?.quality
        case "eyes": return thing?.eyes
        default: return nil
        }
    }

    /// The photos that pass, ranked. `photos` in the shoot's own order, which breaks ties.
    static func run(_ q: Query, _ photos: [(rel: String, signals: LookSignals.Signals)]) -> Answer {
        var rows: [Row] = [], failed = 0, without = 0, unknown = 0
        let rankKeys = q.rank.map { $0.hasPrefix("-") ? (String($0.dropFirst()), true) : ($0, false) }
        photo: for (rel, s) in photos {
            let thing: LookSignals.Thing?
            switch q.of {
            case "frame": thing = nil
            case "subject": thing = subject(s)
            default:
                guard let t = s.things.filter({ $0.kind == q.of }).max(by: { $0.measure.area < $1.measure.area }) else { without += 1; continue photo }
                thing = t
            }
            let focus = focus(s), highlights = highlights(s), sky = sky(s), exposure = exposure(s)
            var values: [String: Double] = [:], missing = false
            for c in q.conditions {
                if verdicts.contains(c.key) {
                    guard let verdict = c.key == "focus" ? focus : c.key == "sky" ? sky : c.key == "exposure" ? exposure : highlights else { missing = true; continue }
                    if !(c.equals ?? []).contains(verdict) { failed += 1; continue photo }
                } else {
                    guard let v = value(c.key, thing, s) else { missing = true; continue }
                    values[c.key] = v
                    if let min = c.min, v < min { failed += 1; continue photo }
                    if let max = c.max, v > max { failed += 1; continue photo }
                }
            }
            for (key, _) in rankKeys {
                guard let v = value(key, thing, s) else { missing = true; continue }
                values[key] = v
            }
            if missing { unknown += 1; continue }
            if values["sharp"] == nil, let v = value("sharp", thing, s) { values["sharp"] = v }
            rows.append(Row(rel: rel, judged: thing?.id ?? "frame", values: values.mapValues { LookSignals.round4($0) }, focus: focus, highlights: highlights, sky: sky,
                            exposure: exposure, lift: LookSignals.round2(s.lift)))
        }
        // A stable sort, so photos that tie stay in the shoot's order.
        let ordered = rows.enumerated().sorted { a, b in
            for (key, down) in rankKeys {
                let x = a.element.values[key] ?? 0, y = b.element.values[key] ?? 0
                if x != y { return down ? x > y : x < y }
            }
            return a.offset < b.offset
        }.map(\.element)
        return Answer(rows: Array(ordered.prefix(q.limit)), passed: rows.count, failed: failed, without: without, unknown: unknown)
    }
}
