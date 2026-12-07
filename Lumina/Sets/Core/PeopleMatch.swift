#if DEBUG
import Foundation

/// Who is who in a shoot (Debug builds, `askPeople`): the people the photographer named (the bride, the groom, anyone
/// important, each from a photo of their face) found across the shoot's faces. Foundation only: a face is its Vision
/// feature print (768 floats, unit length, `VNGenerateImageFeaturePrintRequest` revision 2 on the face's crop), and
/// distance is the one Vision's `computeDistance` gives (euclidean between the prints).
///
/// A print is a general picture print, not a face recogniser: one face against another tells people apart poorly
/// (mehendi, 188 faces, labelled by eye: AUC 0.81–0.85 from one photo of the bride). The shoot itself is what makes it
/// work: the same person photographed a moment apart is very close, so the match grows through the shoot one close
/// face at a time (single linkage at `chain`). Measured on mehendi (Tools/peopleage/REPORT.md "Who is who"): from any one
/// photo of the bride, 87 of her 138 faces at 0.40 with none of anyone else's, the same 87 whichever photo starts it;
/// at 0.45 a friend's faces join through one look-alike, so 0.40 is the line. Faces within `near` of the found ones
/// but not chained to them are maybe (20 of hers, 2 of other people's at 0.50). The rest stay where they are.
///
/// Rules, in order:
/// - seeds: faces within `chain` of a reference print are sure; with none, the one nearest face within `reach` is a
///   maybe seed (a phone photo in other light may be further from every face in the shoot than they are from each other);
/// - grow: from the seeds through faces within `chain` of a face already found, each keeping its seed's tier;
/// - near: a face not grown but within `near` of a sure one is maybe;
/// - a face two people claim goes to the one it is nearest (its distance to their found faces), at that person's tier;
/// - one person appears once in a photo: of two faces in one photo given the same person, the nearer keeps it.
nonisolated enum PeopleMatch {
    static let chain: Float = 0.40, near: Float = 0.50, reach: Float = 0.55
    /// Sure, maybe.
    enum Tier: Int, Codable, Sendable { case sure = 1, maybe = 2 }

    struct Hit: Equatable, Sendable { var person: Int; var tier: Tier; var distance: Float }

    /// The distance between two prints (euclidean, as `VNFeaturePrintObservation.computeDistance`); infinity when they
    /// can't be compared.
    static func distance(_ a: [Float], _ b: [Float]) -> Float {
        guard a.count == b.count, !a.isEmpty else { return .infinity }
        var s: Float = 0
        for i in 0..<a.count { let d = a[i] - b[i]; s += d * d }
        return s.squareRoot()
    }

    /// `refs[p]`: person p's reference prints (one or more). `faces`: every face of the shoot, its photo (any key that
    /// is the same for faces of one photo) and its print. Answers, per face, the person it is and how sure, or nil.
    static func assign(refs: [[[Float]]], faces: [(photo: Int, print: [Float])],
                       chain: Float = chain, near: Float = near, reach: Float = reach) -> [Hit?] {
        let n = faces.count
        guard n > 0, !refs.isEmpty else { return Array(repeating: nil, count: n) }
        // face to face, once (a shoot of a few hundred faces: a few ms)
        var D = [Float](repeating: 0, count: n * n)
        for i in 0..<n { for j in (i + 1)..<max(i + 1, n) { let d = distance(faces[i].print, faces[j].print); D[i * n + j] = d; D[j * n + i] = d } }
        var claims: [[Hit]] = Array(repeating: [], count: n)
        for (p, prints) in refs.enumerated() {
            guard !prints.isEmpty else { continue }
            let toRef = (0..<n).map { i in prints.map { distance($0, faces[i].print) }.min() ?? .infinity }
            var tier = [Tier?](repeating: nil, count: n), how = [Float](repeating: .infinity, count: n)
            var frontier: [Int] = []
            for i in 0..<n where toRef[i] < chain { tier[i] = .sure; how[i] = toRef[i]; frontier.append(i) }
            if frontier.isEmpty, let i = (0..<n).min(by: { toRef[$0] < toRef[$1] }), toRef[i] < reach {
                tier[i] = .maybe; how[i] = toRef[i]; frontier.append(i)
            }
            while let i = frontier.popLast() {
                for j in 0..<n where tier[j] == nil && D[i * n + j] < chain {
                    tier[j] = tier[i]; how[j] = D[i * n + j]; frontier.append(j)
                }
            }
            let sure = (0..<n).filter { tier[$0] == .sure }
            if !sure.isEmpty {
                for j in 0..<n where tier[j] == nil {
                    let d = sure.map { D[$0 * n + j] }.min() ?? .infinity
                    if d < near { tier[j] = .maybe; how[j] = d }
                }
            }
            for i in 0..<n { if let t = tier[i] { claims[i].append(Hit(person: p, tier: t, distance: how[i])) } }
        }
        var out: [Hit?] = claims.map { c in c.min { ($0.distance, $0.tier.rawValue) < ($1.distance, $1.tier.rawValue) } }
        // once per photo per person
        var best: [String: Int] = [:]
        for i in 0..<n {
            guard let h = out[i] else { continue }
            let key = "\(faces[i].photo):\(h.person)"
            if let k = best[key], let o = out[k] {
                if (h.tier.rawValue, h.distance) < (o.tier.rawValue, o.distance) { out[k] = nil; best[key] = i } else { out[i] = nil }
            } else { best[key] = i }
        }
        return out
    }
}
#endif
