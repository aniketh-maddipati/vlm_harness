import Foundation

/// What Video hands the one Export (`sideOut`, owner 2026-12-11: "one import and one export page"): the Final Cut file its
/// page built and checked, the looks that go beside it, and a small picture of each clip. Held in memory, never written
/// until Export is pressed. Foundation only.
struct SideOut: Sendable {
    struct Look: Sendable { let file, rel, text: String }
    struct Pic: Sendable { let u, name: String; let a: Double }
    /// Which hand-over this is: the same file handed again (its pictures came later) keeps it.
    let at: String
    let n: Int
    let name, event, text, why: String
    let ok: Bool
    let luts: [Look]
    let pics: [Pic]
    /// What the note of saved files keeps (SkimLedger): the kind, the shoot, the clips with their marks.
    nonisolated(unsafe) let note: [String: Any]?
    /// The folder the clips were read from: "beside the originals".
    let clips: URL?

    static let maxPics = 40, maxPic = 400_000

    /// Nil when nothing is selected, or what came is not a Final Cut file.
    init?(_ o: [String: Any], clips: URL?) {
        guard let n = (o["n"] as? NSNumber)?.intValue, n > 0, let text = o["text"] as? String, !text.isEmpty, text.utf8.count <= SkimExport.maxBytes,
              let name = SkimExport.safeName(o["name"] as? String ?? ""), name.lowercased().hasSuffix(".fcpxml") else { return nil }
        self.n = n
        self.text = text
        self.name = name
        self.clips = clips
        at = o["at"] as? String ?? ""
        event = o["event"] as? String ?? ""
        ok = o["ok"] as? Bool == true
        why = o["why"] as? String ?? ""
        note = o["note"] as? [String: Any]
        luts = (o["luts"] as? [[String: Any]] ?? []).prefix(2000).compactMap { l in
            guard let f = l["file"] as? String, let r = l["rel"] as? String, let t = l["text"] as? String else { return nil }
            return Look(file: f, rel: r, text: t)
        }
        pics = (o["pics"] as? [[String: Any]] ?? []).prefix(Self.maxPics).map { p in
            let u = p["u"] as? String ?? ""
            return Pic(u: u.hasPrefix("data:image/jpeg;base64,") && u.utf8.count <= Self.maxPic ? u : "", name: p["name"] as? String ?? "", a: (p["a"] as? NSNumber)?.doubleValue ?? 16.0 / 9)
        }
    }

    /// For Photos' page: everything but the file's own text and the looks'.
    func json(card: Bool) -> [String: Any] {
        ["at": at, "n": n, "name": name, "event": event, "ok": ok, "why": why, "card": card, "clips": clips?.path ?? NSNull(),
         "pics": pics.map { ["u": $0.u, "name": $0.name, "a": $0.a] as [String: Any] }]
    }
}
