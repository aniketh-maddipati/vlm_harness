import Foundation

/// **The film as one statement** (video engine, 2026-12-04): the shots in order (a clip with its in and out, or a
/// photo held for a number of frames), the audio lanes (a song pinned to bars, a clip's own sound pinned to its shot),
/// layers over a run of shots (an opaque ref: a mask, a title, a look over a range) and branches (another run of
/// shots that stands in for a run of the main line when it is on), folded into one value. It is to a film what
/// `LookString` is to a photo: typed, a plain value (undo is the value before), saved as text and read back exactly.
///
/// The text form, one item per line, `key:value` tokens, fixed key order, defaults left out:
///
///     cut v:1 fps:24000/1001
///     shot id:s1 clip:C0001.MP4 in:12.5 out:18.25 look:"ev:+0.30 con:+12"
///     shot id:s2 photo:IMG_0042.HEIC hold:48
///     shot id:s3 clip:C0007.MP4 in:1 out:4 branch:b1 steady:calm
///     shot id:s4 clip:C0009.MP4 in:2 out:4 speed:0.4
///     audio id:a1 song:"Song one.m4a" at:0 bpm:120 beat:0.512 gain:-6
///     audio id:a2 shot:s1 lead:0.5 gain:-3
///     layer id:l1 ref:"mask:7" from:s1 to:s2
///     branch id:b1 over:s2..s2 on
///
/// `speed` (0.1 to 10; 1, the default, is left out) is the clip seconds played in each second of the film: the shot
/// `in:2 out:4 speed:0.4` plays those 2 s of its clip over 5 s. A photo has none.
///
/// A value is bare (no space, no `"`) or a JSON string. Seconds and decimals are kept as whole millionths, printed
/// with at most six decimals, so the text never depends on a float's formatting; `fps` is a ratio. The page's twin is
/// `design/handoff/lumina-skim/lumina-cut.js` (same text, same errors, same timeline; `lumina-cut.test.mjs` holds the
/// two to the same cases). Foundation only: it runs in the Linux Swift sandbox too.
nonisolated struct CutStatement: Equatable, Sendable {
    static let version = 1
    /// Bounds: shots, lanes, layers and branches each; one line; the whole text; the longest film (4 h).
    static let maxItems = 5000
    static let maxLine = 4096
    static let maxBytes = 1 << 20
    static let longestMicros: Int64 = 4 * 3600 * 1_000_000

    struct Rate: Equatable, Sendable {
        var num: Int64
        var den: Int64
        static let film = Rate(num: 24000, den: 1001)
        var fps: Double { Double(num) / Double(den) }
    }

    struct Shot: Equatable, Sendable {
        enum Source: Equatable, Sendable {
            /// A clip and the part of it that plays, in whole millionths of a second of the clip's own time.
            case clip(path: String, inUs: Int64, outUs: Int64)
            /// A photo (a zero-length moment) held for `frames` frames of the statement's rate.
            case photo(path: String, frames: Int64)
        }
        var id: String
        var source: Source
        /// The look it is drawn through (a `LookString`, opaque here), or nil.
        var look: String?
        /// The branch it belongs to, or nil: the main line.
        var branch: String?
        /// Steady (`VideoSteady.Mode`): `calm` or `locked`; nil is off. Clips only.
        var steady: String? = nil
        /// Speed (2026-12-08): the shot played slower or faster, in millionths (400_000 is 40 %); nil is as shot.
        /// Clips only. On the film it lasts `CutStatement.played`.
        var speed: Int64? = nil

        var path: String {
            switch source { case let .clip(p, _, _): return p; case let .photo(p, _): return p }
        }
    }

    struct Lane: Equatable, Sendable {
        enum Pin: Equatable, Sendable {
            /// A song: `atUs` is where its `inUs` lands on the film; `bpm` and `beatUs` (the song time of a downbeat)
            /// are its bars, when known (millionths of a beat a minute and of a second).
            case song(path: String, inUs: Int64, atUs: Int64, bpm: Int64?, beatUs: Int64?)
            /// A shot's own sound, moving with the shot: it starts `leadUs` before the shot and ends `tailUs` after it.
            case shot(id: String, leadUs: Int64, tailUs: Int64)
        }
        var id: String
        var pin: Pin
        /// Gain in millionths of a dB; 0 is as recorded.
        var gain: Int64 = 0
        var mute = false
    }

    struct Layer: Equatable, Sendable {
        var id: String
        var ref: String
        var from: String
        var to: String
    }

    struct Branch: Equatable, Sendable {
        var id: String
        /// The run of the main line it stands in for, first and last shot ids.
        var from: String
        var to: String
        var on = false
    }

    var fps = Rate.film
    var shots: [Shot] = []
    var audio: [Lane] = []
    var layers: [Layer] = []
    var branches: [Branch] = []

    // MARK: Numbers

    /// Seconds to whole millionths, half away from zero (the twin does the same).
    static func micros(_ s: Double) -> Int64 { Int64((s * 1_000_000).rounded()) }
    static func seconds(_ us: Int64) -> Double { Double(us) / 1_000_000 }

    /// `12.5`, `0`, `-6`, `0.000001`: at most six decimals, no trailing zeros.
    static func fixed(_ v: Int64) -> String {
        let neg = v < 0, a = v.magnitude
        let whole = a / 1_000_000, frac = a % 1_000_000
        var s = (neg ? "-" : "") + String(whole)
        if frac > 0 {
            var f = String(frac)
            f = String(repeating: "0", count: 6 - f.count) + f
            while f.hasSuffix("0") { f.removeLast() }
            s += "." + f
        }
        return s
    }

    /// The reverse of `fixed`: an optional sign, digits, at most six decimals. Nothing else (no exponent, no `+`).
    static func parseFixed(_ s: String) -> Int64? {
        var t = Substring(s), neg = false
        if t.hasPrefix("-") { neg = true; t = t.dropFirst() }
        let parts = t.split(separator: ".", maxSplits: 1, omittingEmptySubsequences: false)
        guard let w = parts.first, !w.isEmpty, w.count <= 9, w.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
        var frac: Int64 = 0
        if parts.count == 2 {
            let f = parts[1]
            guard !f.isEmpty, f.count <= 6, f.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
            frac = Int64(f + String(repeating: "0", count: 6 - f.count))!
        }
        let v = Int64(w)! * 1_000_000 + frac
        return neg ? -v : v
    }

    /// Frames in `us` millionths of a second at this rate, to the nearest frame (half up).
    func frames(_ us: Int64) -> Int64 {
        let a = us * fps.num * 2, b = fps.den * 1_000_000
        return (a + b) / (2 * b)
    }

    /// The film time of frame `f`, whole millionths (half up).
    func micros(frame f: Int64) -> Int64 {
        (f * fps.den * 2_000_000 + fps.num) / (2 * fps.num)
    }

    // MARK: The film as it plays

    /// One shot where it plays: its first frame on the film and its length in frames.
    struct Placed: Equatable, Sendable {
        var shot: Shot
        var start: Int64
        var frames: Int64
    }

    /// The shots that play, in order: the main line with each branch that is on standing in for its run.
    func active() -> [Shot] {
        var out: [Shot] = []
        let main = shots.filter { $0.branch == nil }
        var i = 0
        while i < main.count {
            if let b = branches.first(where: { $0.on && $0.from == main[i].id }),
               let j = main[i...].firstIndex(where: { $0.id == b.to }) {
                out += shots.filter { $0.branch == b.id }
                i = j + 1
            } else {
                out.append(main[i]); i += 1
            }
        }
        return out
    }

    /// The slowest and the fastest a shot plays, in millionths.
    static let slowest: Int64 = 100_000, fastest: Int64 = 10_000_000
    /// How long `us` of a clip lasts on the film at `speed` (millionths; nil is as shot): to the nearest millionth of a
    /// second, halves up. The page's `LuminaCut.played`.
    static func played(_ us: Int64, speed: Int64?) -> Int64 {
        guard let v = speed, v > 0 else { return us }
        return (us * 2_000_000 + v) / (2 * v)
    }

    /// The film: every active shot placed end to end, in frames of `fps`. A clip lasts its length rounded to the
    /// nearest frame (at least one), a photo its `frames`.
    func timeline() -> [Placed] {
        var at: Int64 = 0
        return active().map { s in
            let n: Int64
            switch s.source {
            case let .clip(_, a, b): n = max(1, frames(Self.played(b - a, speed: s.speed)))
            case let .photo(_, f): n = f
            }
            defer { at += n }
            return Placed(shot: s, start: at, frames: n)
        }
    }

    /// The film's length in frames.
    var length: Int64 { timeline().last.map { $0.start + $0.frames } ?? 0 }

    // MARK: Text

    enum Failure: Error, Equatable, CustomStringConvertible {
        case at(line: Int, why: String)
        var description: String { switch self { case let .at(l, w): return "line \(l): \(w)" } }
    }

    var text: String {
        var lines = ["cut v:\(Self.version) fps:\(fps.num)/\(fps.den)"]
        for s in shots {
            var t = ["shot", "id:" + s.id]
            switch s.source {
            case let .clip(p, a, b): t += ["clip:" + Self.quote(p), "in:" + Self.fixed(a), "out:" + Self.fixed(b)]
            case let .photo(p, f): t += ["photo:" + Self.quote(p), "hold:\(f)"]
            }
            if let l = s.look { t.append("look:" + Self.quote(l)) }
            if let b = s.branch { t.append("branch:" + b) }
            if let st = s.steady { t.append("steady:" + st) }
            if let v = s.speed { t.append("speed:" + Self.fixed(v)) }
            lines.append(t.joined(separator: " "))
        }
        for a in audio {
            var t = ["audio", "id:" + a.id]
            switch a.pin {
            case let .song(p, i, at, bpm, beat):
                t.append("song:" + Self.quote(p))
                if i != 0 { t.append("in:" + Self.fixed(i)) }
                t.append("at:" + Self.fixed(at))
                if let bpm { t.append("bpm:" + Self.fixed(bpm)) }
                if let beat { t.append("beat:" + Self.fixed(beat)) }
            case let .shot(id, lead, tail):
                t.append("shot:" + id)
                if lead != 0 { t.append("lead:" + Self.fixed(lead)) }
                if tail != 0 { t.append("tail:" + Self.fixed(tail)) }
            }
            if a.gain != 0 { t.append("gain:" + Self.fixed(a.gain)) }
            if a.mute { t.append("mute") }
            lines.append(t.joined(separator: " "))
        }
        for l in layers { lines.append("layer id:\(l.id) ref:\(Self.quote(l.ref)) from:\(l.from) to:\(l.to)") }
        for b in branches { lines.append("branch id:\(b.id) over:\(b.from)..\(b.to)" + (b.on ? " on" : "")) }
        return lines.joined(separator: "\n") + "\n"
    }

    /// A value bare when it can be (not empty; no space, quote, backslash or control character), else a JSON string.
    static func quote(_ v: String) -> String {
        let bare = !v.isEmpty && v.unicodeScalars.allSatisfy { $0.value > 0x20 && $0 != "\"" && $0 != "\\" && $0.value != 0x7f }
        if bare { return v }
        var s = "\""
        for u in v.unicodeScalars {
            switch u {
            case "\"": s += "\\\""
            case "\\": s += "\\\\"
            case "\n": s += "\\n"
            case "\r": s += "\\r"
            case "\t": s += "\\t"
            default:
                if u.value < 0x20 || u.value == 0x7f { s += String(format: "\\u%04x", u.value) } else { s.unicodeScalars.append(u) }
            }
        }
        return s + "\""
    }

    /// Plain digits only (no sign), at most 15 of them.
    static func digits(_ s: String) -> Int64? {
        guard (1...15).contains(s.count), s.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
        return Int64(s)
    }

    static func isID(_ s: String) -> Bool {
        (1...32).contains(s.count) && s.unicodeScalars.allSatisfy { ($0.value < 128) && (CharacterSet.alphanumerics.contains($0) || $0 == "_" || $0 == "-") }
    }

    /// One line's tokens: `key:value`, `key:"json"` or a bare flag. Nil when a quote is not closed or a value is bad.
    static func tokens(_ line: String) -> [(key: String, value: String?)]? {
        var out: [(String, String?)] = []
        let u = Array(line.unicodeScalars)
        var i = 0
        func skip() { while i < u.count, u[i] == " " { i += 1 } }
        skip()
        while i < u.count {
            var key = ""
            while i < u.count, u[i] != " ", u[i] != ":" { key.unicodeScalars.append(u[i]); i += 1 }
            guard !key.isEmpty, !key.contains("\"") else { return nil }
            if i < u.count, u[i] == ":" {
                i += 1
                var v = ""
                if i < u.count, u[i] == "\"" {
                    var raw = "\""; i += 1
                    var closed = false
                    while i < u.count {
                        let c = u[i]; raw.unicodeScalars.append(c); i += 1
                        if c == "\\" { guard i < u.count else { return nil }; raw.unicodeScalars.append(u[i]); i += 1; continue }
                        if c == "\"" { closed = true; break }
                    }
                    guard closed, i == u.count || u[i] == " ",
                          let s = try? JSONSerialization.jsonObject(with: Data(raw.utf8), options: [.fragmentsAllowed]) as? String
                    else { return nil }
                    v = s
                } else {
                    while i < u.count, u[i] != " " { v.unicodeScalars.append(u[i]); i += 1 }
                    guard !v.isEmpty, !v.contains("\"") else { return nil }
                }
                out.append((key, v))
            } else {
                out.append((key, nil))
            }
            skip()
        }
        return out
    }

    /// Reads the text form. Blank lines and lines starting with `#` are skipped; anything else not understood is a
    /// failure that names its line (a newer build's statement is refused, never half read).
    static func parse(_ text: String) -> Result<CutStatement, Failure> {
        guard text.utf8.count <= maxBytes else { return .failure(.at(line: 0, why: "too long")) }
        var c = CutStatement(), seenHead = false
        var ids: [String: Set<String>] = [:]
        // Split on the scalar, not the Character: "\r\n" is one Character in Swift.
        let lines = text.components(separatedBy: "\n")
        for (n0, raw) in lines.enumerated() {
            let n = n0 + 1
            let line = raw.unicodeScalars.last == "\r" ? String(String.UnicodeScalarView(raw.unicodeScalars.dropLast())) : raw
            func fail(_ w: String) -> Result<CutStatement, Failure> { .failure(.at(line: n, why: w)) }
            if line.unicodeScalars.allSatisfy({ $0 == " " || $0 == "\t" }) || line.unicodeScalars.first == "#" { continue }
            guard line.utf8.count <= maxLine else { return fail("line too long") }
            guard var tk = tokens(line), let head = tk.first, head.value == nil else { return fail("not understood") }
            tk.removeFirst()
            var kv: [String: String] = [:], flags: Set<String> = []
            for t in tk {
                if let v = t.value { guard kv[t.key] == nil else { return fail("\(t.key) twice") }; kv[t.key] = v }
                else { guard !flags.contains(t.key) else { return fail("\(t.key) twice") }; flags.insert(t.key) }
            }
            func take(_ k: String) -> String? { kv.removeValue(forKey: k) }
            func num(_ k: String) -> (ok: Bool, v: Int64?) {
                guard let s = take(k) else { return (true, nil) }
                guard let v = parseFixed(s) else { return (false, nil) }
                return (true, v)
            }
            func flag(_ k: String) -> Bool { flags.remove(k) != nil }
            func leftover() -> String? {
                if let k = kv.keys.sorted().first { return "unknown key \(k)" }
                if let k = flags.sorted().first { return "unknown flag \(k)" }
                return nil
            }
            func newID(_ kind: String) -> (String?, String?) {
                guard let id = take("id") else { return (nil, "no id") }
                guard isID(id) else { return (nil, "bad id") }
                guard ids[kind, default: []].insert(id).inserted else { return (nil, "\(kind) \(id) twice") }
                return (id, nil)
            }
            if !seenHead {
                guard head.key == "cut" else { return fail("not a cut statement") }
                guard let v = take("v"), let vi = digits(v), vi >= 1 else { return fail("no version") }
                guard vi <= Int64(version) else { return fail("made by a newer Lumina (v\(vi))") }
                if let f = take("fps") {
                    let p = f.split(separator: "/", omittingEmptySubsequences: false)
                    guard p.count == 2, let a = digits(String(p[0])), let b = digits(String(p[1])), (1...480_000).contains(a), (1...480_000).contains(b),
                          Double(a) / Double(b) >= 1, Double(a) / Double(b) <= 240 else { return fail("bad fps") }
                    c.fps = Rate(num: a, den: b)
                }
                if let w = leftover() { return fail(w) }
                seenHead = true
                continue
            }
            switch head.key {
            case "shot":
                let (id, e) = newID("shot"); guard let id else { return fail(e!) }
                let source: Shot.Source
                if let p = take("clip") {
                    guard kv["photo"] == nil else { return fail("clip and photo") }
                    let a = num("in"), b = num("out")
                    guard a.ok, b.ok, let i = a.v, let o = b.v else { return fail("clip needs in and out") }
                    guard i >= 0, o > i, o <= longestMicros else { return fail("bad in or out") }
                    source = .clip(path: p, inUs: i, outUs: o)
                } else if let p = take("photo") {
                    guard let h = take("hold"), let f = digits(h), f >= 1, f <= 1_000_000 else { return fail("photo needs hold") }
                    source = .photo(path: p, frames: f)
                } else { return fail("shot needs clip or photo") }
                guard !source.pathIsEmpty else { return fail("empty path") }
                let look = take("look")
                let br = take("branch")
                if let br, !isID(br) { return fail("bad branch") }
                let steady = take("steady")
                if let steady {
                    guard steady == "calm" || steady == "locked" else { return fail("bad steady") }
                    guard case .clip = source else { return fail("steady on a photo") }
                }
                let sp = num("speed")
                guard sp.ok, sp.v.map({ $0 >= slowest && $0 <= fastest }) ?? true else { return fail("bad speed") }
                if sp.v != nil { guard case .clip = source else { return fail("speed on a photo") } }
                if let w = leftover() { return fail(w) }
                c.shots.append(Shot(id: id, source: source, look: look, branch: br, steady: steady, speed: sp.v == 1_000_000 ? nil : sp.v))
            case "audio":
                let (id, e) = newID("audio"); guard let id else { return fail(e!) }
                let pin: Lane.Pin
                if let p = take("song") {
                    guard kv["shot"] == nil else { return fail("song and shot") }
                    let i = num("in"), at = num("at"), bpm = num("bpm"), beat = num("beat")
                    guard i.ok, at.ok, bpm.ok, beat.ok, let atv = at.v else { return fail("song needs at") }
                    guard (i.v ?? 0) >= 0, atv >= 0, (bpm.v ?? 1) > 0, (beat.v ?? 0) >= 0, !p.isEmpty else { return fail("bad song") }
                    pin = .song(path: p, inUs: i.v ?? 0, atUs: atv, bpm: bpm.v, beatUs: beat.v)
                } else if let s = take("shot") {
                    let l = num("lead"), t = num("tail")
                    guard isID(s), l.ok, t.ok else { return fail("bad shot pin") }
                    pin = .shot(id: s, leadUs: l.v ?? 0, tailUs: t.v ?? 0)
                } else { return fail("audio needs song or shot") }
                let g = num("gain"); guard g.ok else { return fail("bad gain") }
                let mute = flag("mute")
                if let w = leftover() { return fail(w) }
                c.audio.append(Lane(id: id, pin: pin, gain: g.v ?? 0, mute: mute))
            case "layer":
                let (id, e) = newID("layer"); guard let id else { return fail(e!) }
                guard let r = take("ref"), let f = take("from"), let t = take("to"), isID(f), isID(t) else { return fail("layer needs ref, from and to") }
                if let w = leftover() { return fail(w) }
                c.layers.append(Layer(id: id, ref: r, from: f, to: t))
            case "branch":
                let (id, e) = newID("branch"); guard let id else { return fail(e!) }
                guard let o = take("over"), let r = o.range(of: ".."),
                      case let f = String(o[..<r.lowerBound]), case let t = String(o[r.upperBound...]), isID(f), isID(t)
                else { return fail("branch needs over:a..b") }
                let on = flag("on")
                if let w = leftover() { return fail(w) }
                c.branches.append(Branch(id: id, from: f, to: t, on: on))
            default:
                return fail("unknown item \(head.key)")
            }
        }
        guard seenHead else { return .failure(.at(line: 0, why: "empty")) }
        if let why = c.problem() { return .failure(.at(line: 0, why: why)) }
        return .success(c)
    }

    /// What makes a statement read but not playable: references to shots or branches that are not there, branches
    /// on the same run, too many items, a film over four hours. Nil when it is sound.
    func problem() -> String? {
        for (n, k) in [(shots.count, "shots"), (audio.count, "audio lanes"), (layers.count, "layers"), (branches.count, "branches")] where n > Self.maxItems {
            return "too many \(k)"
        }
        let shotIDs = Set(shots.map(\.id)), branchIDs = Set(branches.map(\.id))
        let main = shots.filter { $0.branch == nil }.map(\.id)
        for s in shots { if let b = s.branch, !branchIDs.contains(b) { return "shot \(s.id) in unknown branch \(b)" } }
        for a in audio { if case let .shot(id, _, _) = a.pin, !shotIDs.contains(id) { return "audio \(a.id) on unknown shot \(id)" } }
        for l in layers {
            guard shotIDs.contains(l.from), shotIDs.contains(l.to) else { return "layer \(l.id) on unknown shot" }
        }
        var taken = Set<Int>()
        for b in branches {
            guard let i = main.firstIndex(of: b.from), let j = main.firstIndex(of: b.to), i <= j else { return "branch \(b.id) over unknown run" }
            guard shots.contains(where: { $0.branch == b.id }) else { return "branch \(b.id) has no shots" }
            if b.on {
                for k in i...j { guard taken.insert(k).inserted else { return "branch \(b.id) overlaps another" } }
            }
        }
        if length > frames(Self.longestMicros) { return "longer than four hours" }
        return nil
    }
}

private extension CutStatement.Shot.Source {
    nonisolated var pathIsEmpty: Bool {
        switch self { case let .clip(p, _, _): return p.isEmpty; case let .photo(p, _): return p.isEmpty }
    }
}

// MARK: Saved per shoot

/// Each shoot's statement, one file per shoot beside Skim's store: `skim/cuts/<hash>.json`, holding the shoot's key
/// (the page's own, as for `SkimStore`) and the statement's text exactly as sent. Only a statement that reads is
/// written; the one it replaces is kept as `<hash>.prev.json` (one step back after a bad save). Atomic writes.
nonisolated struct CutStore: Sendable {
    let dir: URL
    init(dir: URL) { self.dir = dir.appendingPathComponent("cuts", isDirectory: true) }

    /// FNV-1a, 64 bits, as hex: a file name from any key, Foundation only.
    static func hash(_ key: String) -> String {
        var h: UInt64 = 0xcbf29ce484222325
        for b in key.utf8 { h ^= UInt64(b); h = h &* 0x100000001b3 }
        return String(h, radix: 16)
    }

    func file(_ key: String, prev: Bool = false) -> URL {
        dir.appendingPathComponent(Self.hash(key) + (prev ? ".prev.json" : ".json"))
    }

    /// The statement's text saved for `key`, or nil.
    func get(_ key: String, prev: Bool = false) -> String? {
        guard let d = try? Data(contentsOf: file(key, prev: prev)), d.count <= CutStatement.maxBytes + 4096,
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: String], o["shoot"] == key, let t = o["cut"] else { return nil }
        return t
    }

    /// Saves `text` for `key` when it reads as a statement; the failure otherwise, and nothing is written.
    @discardableResult
    func put(_ key: String, _ text: String) -> Result<Void, CutStatement.Failure> {
        guard SkimStore.valid(key: key, value: nil) else { return .failure(.at(line: 0, why: "bad shoot key")) }
        if case let .failure(f) = CutStatement.parse(text) { return .failure(f) }
        guard let d = try? JSONSerialization.data(withJSONObject: ["shoot": key, "cut": text], options: [.sortedKeys]) else {
            return .failure(.at(line: 0, why: "not saved"))
        }
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let f = file(key), p = file(key, prev: true)
            if let old = try? Data(contentsOf: f), old != d { try old.write(to: p, options: .atomic) }
            try d.write(to: f, options: .atomic)
            return .success(())
        } catch {
            return .failure(.at(line: 0, why: "not saved"))
        }
    }
}
