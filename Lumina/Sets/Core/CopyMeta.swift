import Foundation

/// Rename + credit on Lumina's own copies (storage flow B: K copies a keeper to the Mac; the whole card is verified
/// to an archive drive). Never on an original, never on the card. Foundation only (tested on Linux too).
///
/// - `name` turns the one template the owner sets once (Settings ▸ Copies, `{date}_{seq}_{orig}`) into a file name
///   for the copy. The copy step copies straight to that name (`SetsFileOps.copyVerified(src, to: folder/name)`):
///   nothing is renamed or moved after the fact. Companions (`.xmp`, a RAW + JPEG pair's JPEG) take the same stem.
/// - `stamp` puts creator, copyright and contact (dc:creator, dc:rights, xmpRights:Marked, Iptc4xmpCore:
///   CreatorContactInfo) into the copy's sidecar text, keeping everything else in it (Lightroom's settings, the
///   rating and label Lumina wrote). `stampCopy` writes it beside the copy through `SetsFileOps.writeSidecar`
///   (atomic, `.lumina-bak`, read back, refused on a card), and refuses any file inside the folders read from.
/// - `rating` / `label` read `xmp:Rating` / `xmp:Label` back (attribute or element form, as Lightroom and Capture
///   One write them).
///
/// The page shows the same names in its settings sheet (`copyName` in the Sets page); `Tests/fixtures/copy-names.json`
/// holds both to the same answers (CopyMetaTests, Tests/web/sort-pro.mjs).
nonisolated enum CopyMeta {
    /// What the owner sets once. An empty field is left out of the sidecar (and whatever the sidecar holds for it stays).
    struct Settings: Equatable, Sendable {
        var template: String = defaultTemplate
        var creator = ""
        var copyright = ""
        var email = ""
        var phone = ""
        var url = ""

        init(template: String = CopyMeta.defaultTemplate, creator: String = "", copyright: String = "", email: String = "", phone: String = "", url: String = "") {
            self.template = template; self.creator = creator; self.copyright = copyright; self.email = email; self.phone = phone; self.url = url
        }

        /// From the page's prefs (`copyTpl`, `copyBy`, `copyRights`, `copyEmail`, `copyPhone`, `copyUrl`).
        init(prefs: [String: Any]) {
            func s(_ k: String) -> String { (prefs[k] as? String).map { String($0.prefix(CopyMeta.fieldMax)) } ?? "" }
            let t = s("copyTpl")
            self.init(template: t.isEmpty ? CopyMeta.defaultTemplate : t, creator: s("copyBy"), copyright: s("copyRights"),
                      email: s("copyEmail"), phone: s("copyPhone"), url: s("copyUrl"))
        }

        var credits: Bool { !(creator.isEmpty && copyright.isEmpty && email.isEmpty && phone.isEmpty && url.isEmpty) }
    }

    /// One photo's facts for the template.
    struct Facts: Equatable, Sendable {
        /// The original's file name ("DSC01234.ARW").
        var original: String
        /// Capture time as the camera wrote it ("2026:10:28 14:03:22", EXIF DateTimeOriginal: no time zone, so none is applied).
        var captured: String?
        /// The photo's place in this copy run, from 1.
        var seq: Int
        /// The body ("ILCE-7M3"), if known.
        var camera: String?
    }

    static let defaultTemplate = "{orig}"
    static let fieldMax = 256
    /// Bytes of a file name, leaving room for "-2" and a `.lumina-bak` of it.
    static let nameMaxBytes = 200
    static let tokens = ["date", "time", "seq", "orig", "camera", "year", "month", "day"]

    /// nil when the template is usable, else what is wrong in a few words.
    static func problem(_ template: String) -> String? {
        if template.trimmingCharacters(in: .whitespaces).isEmpty { return "empty" }
        var rest = Substring(template), any = false
        while let open = rest.firstIndex(of: "{") {
            guard let close = rest[open...].firstIndex(of: "}") else { return "a { without }" }
            let body = rest[rest.index(after: open)..<close]
            let parts = body.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            let name = String(parts[0])
            guard tokens.contains(name) else { return "{\(body)} isn't a field" }
            if parts.count == 2 {
                guard name == "seq", let w = Int(parts[1]), (1...9).contains(w) else { return "{\(body)}: only {seq:1} … {seq:9}" }
            }
            if name == "orig" || name == "seq" { any = true }
            rest = rest[rest.index(after: close)...]
        }
        if rest.contains("}") { return "a } without {" }
        // Without {orig} or {seq} two photos of one second would get one name; the clash rule would number them,
        // but the owner should see it when setting the template.
        return any ? nil : "needs {orig} or {seq}"
    }

    /// The copy's file name: the template filled in, made safe, the original's extension kept as it was.
    /// A template with a problem gives the original name, so a copy is never left without one.
    static func name(template: String, facts: Facts) -> String {
        let ext = (facts.original as NSString).pathExtension
        let origStem = (facts.original as NSString).deletingPathExtension
        guard problem(template) == nil else { return facts.original }
        let (d, t) = dateParts(facts.captured)
        var out = "", rest = Substring(template)
        while let open = rest.firstIndex(of: "{"), let close = rest[open...].firstIndex(of: "}") {
            out += rest[..<open]
            let body = rest[rest.index(after: open)..<close]
            let parts = body.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            switch String(parts[0]) {
            case "date": out += d.map { $0.y + $0.m + $0.d } ?? "nodate"
            case "year": out += d?.y ?? "nodate"
            case "month": out += d?.m ?? "00"
            case "day": out += d?.d ?? "00"
            case "time": out += t ?? "000000"
            case "seq":
                let w = parts.count == 2 ? Int(parts[1]) ?? 4 : 4
                let n = String(max(0, facts.seq))
                out += String(repeating: "0", count: max(0, w - n.count)) + n
            case "orig": out += origStem
            case "camera": out += (facts.camera?.isEmpty == false ? facts.camera! : "camera")
            default: break
            }
            rest = rest[rest.index(after: close)...]
        }
        out += rest
        var stem = safe(out)
        if stem.isEmpty { stem = safe(origStem) }
        if stem.isEmpty { stem = "photo" }
        let tail = ext.isEmpty ? "" : "." + ext
        while stem.utf8.count + tail.utf8.count > nameMaxBytes, !stem.isEmpty { stem.removeLast() }
        return stem + tail
    }

    /// The new names for a photo and the files that travel with it (same stem, any extension): companions keep
    /// their own extension and take the photo's new stem.
    static func names(for companions: [String], photo: String, newName: String) -> [String: String] {
        let oldStem = (photo as NSString).deletingPathExtension, newStem = (newName as NSString).deletingPathExtension
        var out: [String: String] = [:]
        for c in companions where (c as NSString).deletingPathExtension == oldStem {
            let ext = (c as NSString).pathExtension
            out[c] = ext.isEmpty ? newStem : newStem + "." + ext
        }
        out[photo] = newName
        return out
    }

    // MARK: Sidecar

    static let nsDC = "http://purl.org/dc/elements/1.1/"
    static let nsRights = "http://ns.adobe.com/xap/1.0/rights/"
    static let nsIptc = "http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/"
    static let nsXmp = "http://ns.adobe.com/xap/1.0/"

    /// A ratings-free sidecar to stamp when the copy has none.
    static let emptySidecar = "<?xpacket begin=\"\u{FEFF}\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>\n<x:xmpmeta xmlns:x=\"adobe:ns:meta/\">\n <rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">\n  <rdf:Description rdf:about=\"\"/>\n </rdf:RDF>\n</x:xmpmeta>\n<?xpacket end=\"w\"?>\n"

    /// `xmp` with the owner's credits in it. Fields left empty in `settings` are not touched; the ones set replace
    /// what the sidecar had for them. Everything else (crs: settings, rating, label, keywords) stays byte for byte.
    static func stamp(_ xmp: String?, _ settings: Settings) -> String {
        var x = (xmp?.contains("<rdf:Description") == true) ? xmp! : emptySidecar
        guard settings.credits else { return x }
        x = openDescription(x)
        func ns(_ prefix: String, _ uri: String) { if !x.contains("xmlns:\(prefix)=") { x = insertAttr(x, "xmlns:\(prefix)=\"\(uri)\"") } }
        var block = ""
        if !settings.creator.isEmpty {
            ns("dc", nsDC); x = removeElement(x, "dc:creator"); x = removeAttr(x, "dc:creator")
            block += "<dc:creator><rdf:Seq><rdf:li>\(esc(settings.creator))</rdf:li></rdf:Seq></dc:creator>"
        }
        if !settings.copyright.isEmpty {
            ns("dc", nsDC); ns("xmpRights", nsRights)
            x = removeElement(x, "dc:rights"); x = removeAttr(x, "dc:rights"); x = removeElement(x, "xmpRights:Marked")
            x = setAttr(x, "xmpRights:Marked", "True")
            block += "<dc:rights><rdf:Alt><rdf:li xml:lang=\"x-default\">\(esc(settings.copyright))</rdf:li></rdf:Alt></dc:rights>"
        }
        let contact = [("CiEmailWork", settings.email), ("CiTelWork", settings.phone), ("CiUrlWork", settings.url)].filter { !$0.1.isEmpty }
        if !contact.isEmpty {
            ns("Iptc4xmpCore", nsIptc)
            // Fields of the contact the owner didn't set are kept from the sidecar's own contact block.
            var kept: [(String, String)] = []
            if let old = element(x, "Iptc4xmpCore:CreatorContactInfo") {
                for f in ["CiAdrExtadr", "CiAdrCity", "CiAdrRegion", "CiAdrPcode", "CiAdrCtry", "CiEmailWork", "CiTelWork", "CiUrlWork"] where !contact.contains(where: { $0.0 == f }) {
                    if let v = fieldValue(old, "Iptc4xmpCore:" + f) { kept.append((f, v)) }
                }
            }
            x = removeElement(x, "Iptc4xmpCore:CreatorContactInfo")
            let fields = (kept.map { "<Iptc4xmpCore:\($0.0)>\($0.1)</Iptc4xmpCore:\($0.0)>" } + contact.map { "<Iptc4xmpCore:\($0.0)>\(esc($0.1))</Iptc4xmpCore:\($0.0)>" }).joined()
            block += "<Iptc4xmpCore:CreatorContactInfo rdf:parseType=\"Resource\">\(fields)</Iptc4xmpCore:CreatorContactInfo>"
        }
        if let r = x.range(of: #"<rdf:Description\b[^>]*>"#, options: .regularExpression) { x.insert(contentsOf: block, at: r.upperBound) }
        return x
    }

    /// Writes the stamped sidecar beside a copy. `copy` is the photo's copy ("…/2026-10-28/20261028_0001_DSC01234.ARW");
    /// `sources` are the folders and cards it was copied from: a copy inside one of them is an original and is refused,
    /// as is anything on a card. The sidecar is the copy's own (`<stem>.xmp`), merged from what is there now.
    @discardableResult
    static func stampCopy(_ copy: URL, settings: Settings, pageXmp: String? = nil, sources: [URL]) throws -> SetsFileOps.WriteResult {
        let stem = (copy.lastPathComponent as NSString).deletingPathExtension
        let c = copy.standardizedFileURL.resolvingSymlinksInPath().path
        for s in sources {
            let p = s.standardizedFileURL.resolvingSymlinksInPath().path
            if c == p || c.hasPrefix(p.hasSuffix("/") ? p : p + "/") { throw SetsFileOps.SidecarError(name: stem, reason: "an original") }
        }
        let folder = copy.deletingLastPathComponent()
        if SetsFileOps.isCard(folder) { throw SetsFileOps.SidecarError(name: stem, reason: "on the card") }
        let rel = stem + ".xmp"
        let now = try SetsFileOps.readSidecar(rel: rel, root: folder)
        // The page's text (rating + label) wins over the copy's own; the copy's other settings come with it when the
        // page merged from it, else the copy's sidecar is the base.
        let text = stamp(pageXmp ?? now.text, settings)
        return try SetsFileOps.writeSidecar(Data(text.utf8), rel: rel, root: folder, base: now.base)
    }

    // MARK: Reading back

    /// `xmp:Rating` (−1 … 5), attribute or element form.
    static func rating(in xmp: String) -> Int? {
        guard let v = attr(xmp, "xmp:Rating") ?? fieldValue(xmp, "xmp:Rating"), let n = Int(v.trimmingCharacters(in: .whitespaces)), (-1...5).contains(n) else { return nil }
        return n
    }

    /// `xmp:Label` ("Red", "Blue", …), attribute or element form; nil when absent or empty.
    static func label(in xmp: String) -> String? {
        guard let v = attr(xmp, "xmp:Label") ?? fieldValue(xmp, "xmp:Label") else { return nil }
        let t = unesc(v).trimmingCharacters(in: .whitespaces)
        return t.isEmpty ? nil : t
    }

    /// The first `<rdf:li>` of an element (dc:creator's Seq, dc:rights' Alt).
    static func firstItem(in xmp: String, _ name: String) -> String? {
        guard let e = element(xmp, name), let r = e.range(of: #"<rdf:li\b[^>]*>([^<]*)</rdf:li>"#, options: .regularExpression) else { return nil }
        let li = String(e[r])
        guard let a = li.firstIndex(of: ">"), let b = li.range(of: "</rdf:li>") else { return nil }
        return unesc(String(li[li.index(after: a)..<b.lowerBound]))
    }

    /// One field of the contact block.
    static func contact(in xmp: String, _ field: String) -> String? {
        guard let e = element(xmp, "Iptc4xmpCore:CreatorContactInfo") else { return nil }
        return fieldValue(e, "Iptc4xmpCore:" + field).map(unesc)
    }

    // MARK: Text

    private static func dateParts(_ s: String?) -> ((y: String, m: String, d: String)?, String?) {
        guard let s, s.count >= 10 else { return (nil, nil) }
        let chars: [Character] = s.map { (c: Character) -> Character in c.isASCII && c.isNumber ? c : " " }
        let digits: [String] = String(chars).split(separator: " ").map { String($0) }
        guard digits.count >= 3, digits[0].count == 4, digits[1].count == 2, digits[2].count == 2, digits[0] != "0000" else { return (nil, nil) }
        var t: String? = nil
        if digits.count >= 6, digits[3].count == 2, digits[4].count == 2, digits[5].count == 2 { t = digits[3] + digits[4] + digits[5] }
        return ((digits[0], digits[1], digits[2]), t)
    }

    /// No path separators, colons, control characters or leading dots; runs of spaces kept as typed.
    private static func safe(_ s: String) -> String {
        var out = String(s.unicodeScalars.map { u -> Character in
            if u.value < 0x20 || u.value == 0x7F || u == "/" || u == ":" || u == "\\" { return "-" }
            return Character(u)
        })
        while out.hasPrefix(".") || out.hasPrefix(" ") { out.removeFirst() }
        while out.hasSuffix(" ") || out.hasSuffix(".") { out.removeLast() }
        return out
    }

    static func esc(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }

    static func unesc(_ s: String) -> String {
        s.replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">").replacingOccurrences(of: "&quot;", with: "\"").replacingOccurrences(of: "&apos;", with: "'").replacingOccurrences(of: "&amp;", with: "&")
    }

    private static func quoted(_ name: String) -> String { NSRegularExpression.escapedPattern(for: name) }

    private static func attr(_ x: String, _ name: String) -> String? {
        guard let r = x.range(of: #"\s"# + quoted(name) + #"\s*=\s*"([^"]*)""#, options: .regularExpression) else { return nil }
        let m = String(x[r]); guard let a = m.firstIndex(of: "\"") else { return nil }
        return String(m[m.index(after: a)..<m.index(before: m.endIndex)])
    }

    private static func fieldValue(_ x: String, _ name: String) -> String? {
        guard let r = x.range(of: "<" + quoted(name) + #">([^<]*)</"# + quoted(name) + ">", options: .regularExpression) else { return nil }
        let m = String(x[r]); guard let a = m.firstIndex(of: ">"), let b = m.range(of: "</", options: .backwards) else { return nil }
        return String(m[m.index(after: a)..<b.lowerBound])
    }

    private static func element(_ x: String, _ name: String) -> String? {
        guard let r = x.range(of: "<" + quoted(name) + #"\b[\s\S]*?</"# + quoted(name) + ">", options: .regularExpression) else { return nil }
        return String(x[r])
    }

    private static func removeElement(_ x: String, _ name: String) -> String {
        x.replacingOccurrences(of: #"\s*<"# + quoted(name) + #"\b[^>]*/>"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"\s*<"# + quoted(name) + #"\b[^>]*>[\s\S]*?</"# + quoted(name) + ">", with: "", options: .regularExpression)
    }

    private static func removeAttr(_ x: String, _ name: String) -> String {
        guard let d = x.range(of: #"<rdf:Description\b[^>]*>"#, options: .regularExpression) else { return x }
        let tag = String(x[d]).replacingOccurrences(of: #"\s+"# + quoted(name) + #"\s*=\s*"[^"]*""#, with: "", options: .regularExpression)
        return x.replacingCharacters(in: d, with: tag)
    }

    /// An attribute added at the end of the first rdf:Description's opening tag (so stamping again changes nothing).
    private static func insertAttr(_ x: String, _ a: String) -> String {
        guard let r = x.range(of: #"<rdf:Description\b[^>]*>"#, options: .regularExpression) else { return x }
        var tag = String(x[r]), close = ">"
        tag.removeLast(); if tag.hasSuffix("/") { tag.removeLast(); close = "/>" }
        while tag.hasSuffix(" ") || tag.hasSuffix("\n") || tag.hasSuffix("\t") { tag.removeLast() }
        return x.replacingCharacters(in: r, with: tag + " " + a + close)
    }

    /// The attribute's value replaced where it is, else the attribute added.
    private static func setAttr(_ x: String, _ name: String, _ value: String) -> String {
        guard let d = x.range(of: #"<rdf:Description\b[^>]*>"#, options: .regularExpression) else { return x }
        let tag = String(x[d]), re = #"(\s"# + quoted(name) + #"\s*=\s*")[^"]*(")"#
        guard tag.range(of: re, options: .regularExpression) != nil else { return insertAttr(x, name + "=\"" + value + "\"") }
        return x.replacingCharacters(in: d, with: tag.replacingOccurrences(of: re, with: "$1" + esc(value) + "$2", options: .regularExpression))
    }

    /// `<rdf:Description …/>` → `<rdf:Description …></rdf:Description>`, so elements can go inside it.
    private static func openDescription(_ x: String) -> String {
        guard let r = x.range(of: #"<rdf:Description\b[^>]*>"#, options: .regularExpression) else { return x }
        let tag = String(x[r])
        guard tag.hasSuffix("/>") else { return x }
        var open = String(tag.dropLast(2)); while open.hasSuffix(" ") { open.removeLast() }
        return x.replacingCharacters(in: r, with: open + "></rdf:Description>")
    }
}
