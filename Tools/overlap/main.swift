import Foundation
// stdin: [{"name": case, "shots": [{id, place, name, bytes, at, zoned, camera, pixels, print, truth}]}] → one JSON line per case.
struct S: Decodable { var id, place, name: String; var bytes: Int64; var at: Double?; var zoned: Bool; var camera: String; var pixels: Int; var print: String?; var truth: String }
struct C: Decodable { var name: String; var shots: [S] }
for c in try JSONDecoder().decode([C].self, from: FileHandle.standardInput.readDataToEndOfFile()) {
    let l = c.shots.map { OverlapRule.Shot(id: $0.id, place: .init(rawValue: $0.place)!, name: $0.name, bytes: $0.bytes, at: $0.at, zoned: $0.zoned, camera: $0.camera, pixels: $0.pixels, print: $0.print) }
    let t = Date(), r = OverlapRule.match(l), ms = Date().timeIntervalSince(t) * 1000
    var wrong: [String] = []
    for g in r.groups { let ts = Set(g.shots.map { c.shots[$0].truth }); if ts.count > 1 { wrong.append(g.shots.map { l[$0].name }.joined(separator: " + ")) } }
    var states: [String: Int] = [:], best = 0, phone = 0
    for i in l.indices where l[i].place == .phone { phone += 1; states[OverlapRule.onMac(i, r, l).rawValue, default: 0] += 1; if r.groups[r.of[i]].shots[0] == i { best += 1 } }
    let split = Dictionary(grouping: l.indices, by: { c.shots[$0].truth }).values.filter { Set($0.map { r.of[$0] }).count > 1 }.count
    let o: [String: Any] = ["case": c.name, "files": l.count, "shots": Set(c.shots.map(\.truth)).count, "groups": r.groups.count, "wrongMerges": wrong.count, "wrong": Array(wrong.prefix(20)),
                            "leftApart": split, "askBytes": r.ask.count, "phone": phone, "states": states, "phoneIsBest": best, "ms": (ms * 10).rounded() / 10]
    print(String(data: try JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]), encoding: .utf8)!)
}
