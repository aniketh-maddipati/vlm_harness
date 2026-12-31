import Foundation
// measure.sh: the app's own phone and Photos readers in a small sandboxed app. Prints counts and times, never a name.
setvbuf(stdout, nil, _IONBF, 0)
let start = Date()
func say(_ s: String) { Swift.print(String(format: "%6.1f s  ", Date().timeIntervalSince(start)) + s) }
let what = CommandLine.arguments.dropFirst().first ?? "phone"
let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("measure-\(UUID().uuidString)", isDirectory: true)
try! FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
func ms(_ t: Date) -> String { String(format: "%.0f ms", Date().timeIntervalSince(t) * 1000) }
func quit() -> Never { try? FileManager.default.removeItem(at: tmp); say("end"); exit(0) }

func phone() async {
    let d = PhoneBrowseDevice()
    var last = PhoneLink.none
    d.onChange = { if d.link != last { last = d.link; say("phone: \(last.rawValue)\(d.why.map { " (" + $0 + ")" } ?? "")"); if last == .seen { d.open() } } }
    d.look()
    while d.link != .ready { try? await Task.sleep(nanoseconds: 200_000_000) }
    let (items, other) = PhoneBrowse.items(d.files)
    var types: [String: Int] = [:]; d.files.forEach { types[OverlapRule.ext($0.name), default: 0] += 1 }
    say("files \(d.files.count), shown \(items.count) (photos \(items.filter { !$0.clip }.count), clips \(items.filter(\.clip).count)), other \(other), types \(types.sorted { $0.key < $1.key }), iCloud Photos on the phone: \(d.icloud)")
    say("without a time \(items.filter { $0.file.at == nil }.count), without pixels \(items.filter { $0.file.w == 0 }.count), live \(items.filter(\.live).count), edited \(items.filter(\.edited).count)")
    var t = Date(), got = 0
    for i in items.prefix(24) { if await d.thumb(i.file.key, px: 360) != nil { got += 1 } }
    say("24 newest thumbnails: \(got) came, \(ms(t))")
    say("originals asked for and given: \(d.originalsOn)")
    let clips = items.filter { $0.clip && $0.file.bytes < 500_000_000 }.sorted { $0.file.bytes < $1.file.bytes }
    for i in [items.first { !$0.clip }, items.first { OverlapRule.ext($0.file.name) == "jpg" }, clips.first, clips.last].compactMap({ $0 }) {
        t = Date()
        let (u, why) = await d.download(i.file.key, into: tmp, as: UUID().uuidString + "." + OverlapRule.ext(i.file.name))
        guard let u else { say("copy failed: \(why ?? "?")"); continue }
        say("copied one \(OverlapRule.ext(i.file.name)), \(i.file.bytes / 1_000_000) MB, \(ms(t)), whole: \(PhoneBrowse.whole(u, bytes: i.file.bytes))")
        t = Date()
        let there = await d.digest(i.file.key), took = ms(t), here = try? SetsFileOps.sha256(file: u)
        say("read again to check: \(there == nil ? "failed" : "yes") (\(took)), same as the copy: \(there != nil && there == here)")
        try? FileManager.default.removeItem(at: u)
    }
    d.stop()
}
func photos() async {
    let p = MacPhotosLibrary()
    say("Photos access before asking: \(p.access)")
    if p.access == "ask" { await p.ask(); say("answered: \(p.access)") }
    var t = Date()
    let l = await p.list()
    say("listed \(l.count) (clips \(l.filter(\.clip).count)) in \(ms(t)); size not known \(l.filter { $0.bytes == 0 }.count)")
    t = Date()
    var thumbs = 0; for i in l.prefix(24) { if await p.thumb(i.id, px: 360) != nil { thumbs += 1 } }
    say("24 newest thumbnails: \(thumbs) came, \(ms(t))")
    var r = [0, 0, 0]
    for i in l.filter({ !$0.clip }).prefix(20) {
        let u = tmp.appendingPathComponent(UUID().uuidString)
        switch await p.copy(i.id, to: u) { case .ok: r[0] += 1; case .cloud: r[1] += 1; case .failed(let w): r[2] += 1; say("failed: \(w)") }
        try? FileManager.default.removeItem(at: u)
    }
    say("20 newest originals: \(r[0]) on this Mac, \(r[1]) only in iCloud, \(r[2]) failed")
}
Task { @MainActor in if what == "photos" { await photos() } else { await phone() }; quit() }
DispatchQueue.main.asyncAfter(deadline: .now() + 60) { say("60 s are over"); quit() }
RunLoop.main.run()
