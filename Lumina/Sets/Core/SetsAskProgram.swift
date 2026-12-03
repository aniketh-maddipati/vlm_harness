import Foundation

// The ask planner's program language on the Mac (docs/ask-canvas/SPEC.md §4): the op table and words, read from the bundled
// `ask-ops.json` (written from Tools/askplan/lang.mjs by Tools/ask-examples/ops.mjs, the one source), and the validator,
// a port of lang.mjs's `validate`: a program a later level of the ask line makes (an example's, the planner's) is checked
// here before the page sees it. Tools/ask-examples/parity.sh runs both validators on every program of the planner's data
// set and its mutations and fails on any disagreement. Foundation only: data in, a list of errors out.
struct SetsAskLanguage: Sendable {
    struct Arg: Sendable, Equatable { let name: String, t: String, req: Bool }
    struct Op: Sendable, Equatable { let name: String, cat: String, target: String?, change: Bool, cost: String, args: [Arg] }

    let v: Int
    let budget: [String: Int]
    let refs: [String], kinds: [String], region: [String], by: [String], keys: [String], numk: [String], cmp: [String], look: [String]
    let enums: [String: [String]]
    /// The ops in lang.mjs's order.
    let ops: [Op]
    let byName: [String: Op]

    static func decode(_ data: Data) -> SetsAskLanguage? {
        guard let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let v = o["v"] as? Int,
              let list = o["ops"] as? [[String: Any]] else { return nil }
        func strings(_ k: String) -> [String] { o[k] as? [String] ?? [] }
        let ops: [Op] = list.compactMap { d in
            guard let name = d["name"] as? String, let cat = d["cat"] as? String, let cost = d["cost"] as? String else { return nil }
            let args = (d["args"] as? [[String: Any]] ?? []).compactMap { a -> Arg? in
                guard let n = a["name"] as? String, let t = a["t"] as? String else { return nil }
                return Arg(name: n, t: t, req: a["req"] as? Bool ?? false)
            }
            return Op(name: name, cat: cat, target: d["target"] as? String, change: d["change"] as? Bool ?? false, cost: cost, args: args)
        }
        guard !ops.isEmpty else { return nil }
        return SetsAskLanguage(v: v, budget: o["budget"] as? [String: Int] ?? [:], refs: strings("refs"), kinds: strings("kinds"),
                               region: strings("region"), by: strings("by"), keys: strings("keys"), numk: strings("numk"),
                               cmp: strings("cmp"), look: strings("look"), enums: o["enums"] as? [String: [String]] ?? [:],
                               ops: ops, byName: Dictionary(ops.map { ($0.name, $0) }, uniquingKeysWith: { a, _ in a }))
    }

    /// The language bundled with the app, read once.
    static let bundled: SetsAskLanguage? = Bundle.main.url(forResource: "ask-ops", withExtension: "json")
        .flatMap { try? Data(contentsOf: $0) }.flatMap(decode)

    /// One op as the planner's small prompt lists it, a statement to copy: `{"op":"look","on":SET,"key":"ev|wb|…","by"?:n -10000..10000}`
    /// (a small model read prompt.mjs's `look on key:look …` form back as an op named "look on").
    func line(_ name: String) -> String? {
        guard let o = byName[name] else { return nil }
        let args = o.args.map { a -> String in
            let parts = a.t.split(separator: ":", maxSplits: 1).map(String.init), spec = parts.count > 1 ? parts[1] : ""
            let v: String
            switch parts[0] {
            case "enum": v = "\"" + spec + "\""
            case "int", "num": v = "n " + spec
            case "str": v = "\"…\""
            case "bool": v = "true|false"
            case "ratio": v = "\"w:h\""
            case "clock": v = "\"hh:mm\""
            case "by": v = "BY"
            case "key": v = "KEY"
            case "look": v = "\"" + look.joined(separator: "|") + "\""
            case "ref": v = "SET"
            default: v = parts[0]
            }
            return ",\"" + a.name + "\"" + (a.req ? "" : "?") + ":" + v
        }
        return "{\"op\":\"" + name + "\"" + (o.target != nil ? ",\"on\":SET" : "") + args.joined() + "}"
    }

    // MARK: Validation (lang.mjs `validate`)

    /// The program's errors (path: what is wrong); empty when it is a valid program.
    func validate(_ program: Any) -> [String] {
        let c = Check(self)
        c.program(program)
        return c.errs
    }

    private final class Check {
        let L: SetsAskLanguage
        var errs: [String] = [], vars = Set<String>(), n = 0
        let depth: Int, stmtsMax: Int, textLen: Int
        init(_ l: SetsAskLanguage) { L = l; depth = l.budget["depth"] ?? 8; stmtsMax = l.budget["stmts"] ?? 64; textLen = l.budget["textLen"] ?? 120 }

        func E(_ p: String, _ m: String) { errs.append(p + ": " + m) }
        static func isNull(_ v: Any?) -> Bool { v == nil || v is NSNull }
        static func number(_ v: Any?) -> Double? {
            guard let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
            return n.doubleValue
        }
        static func bool(_ v: Any?) -> Bool? {
            guard let n = v as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return nil }
            return n.boolValue
        }
        func name(_ s: Any?, _ p: String) {
            guard let s = s as? String, s.range(of: "^[a-z][a-z0-9_]{0,15}$", options: .regularExpression) != nil else { return E(p, "a name is a-z0-9_, ≤ 16") }
        }
        func str(_ s: Any?, _ p: String, _ max: Int? = nil) {
            let max = max ?? textLen
            guard let s = s as? String, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, s.utf16.count <= max else { return E(p, "a string of 1–\(max)") }
        }
        func only(_ o: [String: Any], _ keys: [String], _ p: String) { for k in o.keys.sorted() where !keys.contains(k) { E(p, "unknown key " + k) } }
        func num(_ v: Any?, _ lo: Double, _ hi: Double, _ p: String, int: Bool = false) {
            guard let d = Self.number(v), d.isFinite, d >= lo, d <= hi, !int || d == d.rounded() else { return E(p, (int ? "an integer " : "a number ") + "\(lo)..\(hi)") }
        }
        func oneOf(_ v: Any?, _ list: [String]) -> Bool { (v as? String).map(list.contains) ?? false }

        func pred(_ P: Any?, _ p: String, _ d: Int) {
            if d > depth { return E(p, "too deep") }
            guard let P = P as? [String: Any] else { return E(p, "a predicate is an object") }
            guard P.count == 1, let (k, v) = P.first else { return E(p, "one key per predicate, got " + P.keys.sorted().joined(separator: ",")) }
            switch k {
            case "not": pred(v, p + ".not", d + 1)
            case "all", "any":
                guard let a = v as? [Any], !a.isEmpty else { return E(p + "." + k, "a non-empty list") }
                for (i, x) in a.enumerated() { pred(x, p + ".\(k)[\(i)]", d + 1) }
            case _ where L.enums[k] != nil: if !oneOf(v, L.enums[k]!) { E(p + "." + k, "one of " + L.enums[k]!.joined(separator: "|")) }
            case "tag", "text", "looks", "body", "lens", "place": str(v, p + "." + k, 40)
            case "person": if (v as? String) != "@person" { str(v, p + ".person", 40) }
            case "day": num(v, 1, 366, p + ".day", int: true)
            case "time":
                guard let t = v as? [String: Any] else { return E(p + ".time", "{from, to}") }
                only(t, ["from", "to"], p + ".time")
                if Self.isNull(t["from"]) && Self.isNull(t["to"]) { E(p + ".time", "from or to") }
                for x in ["from", "to"] where !Self.isNull(t[x]) {
                    if (t[x] as? String)?.range(of: "^([01]?\\d|2[0-3]):[0-5]\\d$", options: .regularExpression) == nil { E(p + ".time." + x, "hh:mm") }
                }
            case "num":
                guard let t = v as? [String: Any] else { return E(p + ".num", "{k, op, v}") }
                only(t, ["k", "op", "v"], p + ".num")
                if !oneOf(t["k"], L.numk) { E(p + ".num.k", "one of " + L.numk.joined(separator: "|")) }
                if !oneOf(t["op"], L.cmp) { E(p + ".num.op", L.cmp.joined(separator: " ")) }
                num(t["v"], -1e6, 1e6, p + ".num.v")
            case "in": expr(v, p + ".in", d + 1)
            default: E(p, "unknown predicate " + k)
            }
        }

        func by(_ v: Any?, _ p: String) {
            if let o = v as? [String: Any], !Self.isNull(o["minutes"]) { only(o, ["minutes"], p); return num(o["minutes"], 1, 1440, p + ".minutes", int: true) }
            if !oneOf(v, L.by) { E(p, "one of " + L.by.joined(separator: "|") + " or {minutes}") }
        }
        func key(_ v: Any?, _ p: String) { if !oneOf(v, L.keys) { E(p, "one of " + L.keys.joined(separator: "|")) } }

        static let heads = ["all", "of", "regions", "where", "match", "best", "spread", "and", "or", "minus", "edge", "groups", "id"]
        func expr(_ X: Any?, _ p: String, _ d: Int = 0) {
            if d > depth { return E(p, "too deep") }
            if let s = X as? String {
                if s.hasPrefix("$") { if !vars.contains(String(s.dropFirst())) { E(p, "unknown variable " + s) } }
                else if !L.refs.contains(s) { E(p, "unknown reference " + s) }
                return
            }
            guard let X = X as? [String: Any] else { return E(p, "an expression is a reference, a $variable or an object") }
            let head = Self.heads.filter { X[$0] != nil }
            guard head.count == 1, let h = head.first else { return E(p, "one of " + Self.heads.joined(separator: "|") + ", got " + (head.isEmpty ? X.keys.sorted() : head).joined(separator: ",")) }
            let inn = { if X["in"] != nil { self.expr(X["in"], p + ".in", d + 1) } }
            switch h {
            case "all": only(X, ["all"], p); if !oneOf(X["all"], L.kinds) { E(p + ".all", L.kinds.joined(separator: "|")) }
            case "id":
                only(X, ["id"], p)
                let ok = (X["id"] as? [Any]).map { a in !a.isEmpty && a.count <= 200 && a.allSatisfy { ($0 as? String)?.range(of: "^[psrng]\\d{1,5}$", options: .regularExpression) != nil } } ?? false
                if !ok { E(p + ".id", "a list of handles p12 s3 r2 n1 g4") }
            case "of":
                only(X, ["of", "in"], p); if !oneOf(X["of"], L.kinds) { E(p + ".of", L.kinds.joined(separator: "|")) }
                if X["in"] == nil { E(p, "of needs in") }
                inn()
            case "regions":
                only(X, ["regions", "in", "who"], p); if !oneOf(X["regions"], L.region) { E(p + ".regions", L.region.joined(separator: "|")) }
                if !Self.isNull(X["who"]), (X["who"] as? String) != "@person" { str(X["who"], p + ".who", 40) }
                inn()
            case "where": only(X, ["where", "in"], p); pred(X["where"], p + ".where", d + 1); inn()
            case "match":
                only(X, ["match", "band", "in"], p); str(X["match"], p + ".match", 60)
                if !Self.isNull(X["band"]), !oneOf(X["band"], ["found", "maybe"]) { E(p + ".band", "found|maybe") }
                inn()
            case "best":
                only(X, ["best", "n", "in", "per"], p); key(X["best"], p + ".best")
                if !Self.isNull(X["n"]) { num(X["n"], 1, 500, p + ".n", int: true) }
                if !Self.isNull(X["per"]) { by(X["per"], p + ".per") }
                inn()
            case "spread":
                only(X, ["spread", "in", "per", "key"], p); num(X["spread"], 1, 500, p + ".spread", int: true)
                by(Self.isNull(X["per"]) ? "scene" : X["per"], p + ".per")
                if !Self.isNull(X["key"]) { key(X["key"], p + ".key") }
                inn()
            case "edge":
                only(X, ["edge", "n", "in"], p); if !oneOf(X["edge"], ["first", "last"]) { E(p + ".edge", "first|last") }
                num(Self.isNull(X["n"]) ? 1 : X["n"], 1, 500, p + ".n", int: true)
                inn()
            case "and", "or":
                only(X, [h], p)
                guard let a = X[h] as? [Any], a.count >= 2 else { return E(p + "." + h, "a list of 2+") }
                for (i, x) in a.enumerated() { expr(x, p + ".\(h)[\(i)]", d + 1) }
            case "minus":
                only(X, ["minus"], p)
                guard let a = X["minus"] as? [Any], a.count == 2 else { return E(p + ".minus", "[a, b]") }
                for (i, x) in a.enumerated() { expr(x, p + ".minus[\(i)]", d + 1) }
            default: only(X, ["groups", "in"], p); by(X["groups"], p + ".groups"); inn()
            }
        }

        func arg(_ t: String, _ v: Any?, _ p: String) {
            let parts = t.split(separator: ":", maxSplits: 1).map(String.init), ty = parts[0], spec = parts.count > 1 ? parts[1] : ""
            switch ty {
            case "enum": if !oneOf(v, spec.components(separatedBy: "|")) { E(p, "one of " + spec) }
            case "int", "num":
                let r = spec.components(separatedBy: "..").compactMap(Double.init)
                num(v, r.first ?? -.infinity, r.last ?? .infinity, p, int: ty == "int")
            case "str": str(v, p, 40)
            case "bool": if Self.bool(v) == nil { E(p, "true|false") }
            case "ratio": if (v as? String)?.range(of: "^\\d{1,2}:\\d{1,2}$", options: .regularExpression) == nil { E(p, "w:h") }
            case "clock": if (v as? String)?.range(of: "^([01]?\\d|2[0-3]):[0-5]\\d$", options: .regularExpression) == nil { E(p, "hh:mm") }
            case "by": by(v, p)
            case "key": key(v, p)
            case "look": if !oneOf(v, L.look) { E(p, "one of " + L.look.joined(separator: "|")) }
            case "ref": expr(v, p)
            default: break
            }
        }

        func stmts(_ list: Any?, _ p: String, _ d: Int) {
            guard let list = list as? [Any], !list.isEmpty else { return E(p, "a non-empty list of statements") }
            if d > 3 { return E(p, "loops nest at most 3 deep") }
            for (i, s) in list.enumerated() {
                let q = p + "[\(i)]"
                n += 1
                if n > stmtsMax { if n == stmtsMax + 1 { E(q, "over \(stmtsMax) statements") }; continue }
                guard let s = s as? [String: Any] else { E(q, "a statement is an object"); continue }
                if s["let"] != nil {
                    only(s, ["let", "be"], q); name(s["let"], q + ".let"); expr(s["be"], q + ".be")
                    if let v = s["let"] as? String { vars.insert(v) }
                } else if s["for"] != nil {
                    only(s, ["for", "in", "do"], q); name(s["for"], q + ".for"); expr(s["in"], q + ".in")
                    if let v = s["for"] as? String { vars.insert(v) }
                    stmts(s["do"], q + ".do", d + 1)
                } else if s["if"] != nil {
                    only(s, ["if", "then", "else"], q)
                    guard let c = s["if"] as? [String: Any] else { E(q + ".if", "{empty: e} or {count: e, op, v}"); continue }
                    if c["empty"] != nil { only(c, ["empty"], q + ".if"); expr(c["empty"], q + ".if.empty") }
                    else if c["count"] != nil {
                        only(c, ["count", "op", "v"], q + ".if"); expr(c["count"], q + ".if.count")
                        if !oneOf(c["op"], L.cmp) { E(q + ".if.op", L.cmp.joined(separator: " ")) }
                        num(c["v"], 0, 1e6, q + ".if.v", int: true)
                    } else { E(q + ".if", "empty or count") }
                    stmts(s["then"], q + ".then", d + 1)
                    if !Self.isNull(s["else"]) { stmts(s["else"], q + ".else", d + 1) }
                } else if s["ask"] != nil {
                    only(s, ["ask", "choices"], q); str(s["ask"], q + ".ask")
                    if !Self.isNull(s["choices"]) {
                        let ok = (s["choices"] as? [Any]).map { $0.count >= 2 && $0.count <= 4 && $0.allSatisfy { $0 is String } } ?? false
                        if !ok { E(q + ".choices", "2–4 strings") }
                    }
                } else if s["cant"] != nil {
                    only(s, ["cant"], q); str(s["cant"], q + ".cant", 60)
                } else if s["op"] != nil {
                    guard let name = s["op"] as? String, let o = L.byName[name] else { E(q + ".op", "unknown op \(s["op"]!)"); continue }
                    only(s, ["op", "on"] + o.args.map(\.name), q)
                    if o.target != nil { if s["on"] == nil { E(q, name + " needs on") } else { expr(s["on"], q + ".on") } }
                    else if s["on"] != nil { E(q, name + " takes no on") }
                    for a in o.args {
                        if Self.isNull(s[a.name]) { if a.req { E(q + "." + a.name, "required") } } else { arg(a.t, s[a.name], q + "." + a.name) }
                    }
                    func set(_ k: String) -> Int { Self.isNull(s[k]) ? 0 : 1 }
                    let yes = { (k: String) in Self.bool(s[k]) == true ? 1 : 0 }
                    if name == "look", set("by") + set("to") + yes("auto") != 1 { E(q, "look: one of by, to, auto") }
                    if name == "crop", set("ratio") + set("fl") + set("mm") != 1 { E(q, "crop: one of ratio, fl, mm") }
                    if name == "zoom", set("step") + set("per") + yes("reset") != 1 { E(q, "zoom: one of step, per, reset") }
                    if name == "breaks", set("sec") + set("v") != 1 { E(q, "breaks: one of sec, v") }
                } else { E(q, "a statement is let | for | if | op | ask | cant") }
            }
        }

        func program(_ prog: Any) {
            guard let P = prog as? [String: Any] else { return E("program", "not an object") }
            only(P, ["v", "do"], "program")
            if Self.number(P["v"]) != Double(L.v) { E("program.v", "must be \(L.v)") }
            if (P["do"] as? [Any])?.isEmpty != false { E("program.do", "a non-empty list") }
            stmts(P["do"], "do", 0)
        }
    }
}
