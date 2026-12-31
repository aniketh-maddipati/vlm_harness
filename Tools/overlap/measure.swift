import Foundation
import ImageIO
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
    var l: [MacPhotos.Item] = []
    await p.list { if l.isEmpty { say("first \($0.count) listed, \(ms(t))") }; l += $0 }
    say("listed \(l.count) (clips \(l.filter(\.clip).count)) in \(ms(t)); size not known \(l.filter { $0.bytes == 0 }.count)")
    t = Date()
    var thumbs = 0; for i in l.prefix(24) { if await p.thumb(i.id, px: 360) != nil { thumbs += 1 } }
    say("24 newest thumbnails: \(thumbs) came, \(ms(t))")
    // 240 photos and clips spread evenly over the whole library; only whether the original is here, nothing is kept
    var here: [String: [Int]] = [:]
    t = Date()
    let year = Calendar.current
    for i in stride(from: 0, to: l.count, by: max(1, l.count / 240)).map({ l[$0] }) where i.bytes < 60_000_000 {
        if Date().timeIntervalSince(t) > 20 { break }
        let y = i.at.map { String(year.component(.year, from: $0)) } ?? "no date"
        var r = here[y] ?? [0, 0]
        if await p.isHere(i.id) { r[0] += 1 } else { r[1] += 1 }
        here[y] = r
    }
    say("originals by year, [on this Mac, not]: " + here.sorted { $0.key < $1.key }.map { "\($0.key) \($0.value)" }.joined(separator: ", "))
}
/// The phone's real list against the real library, by the app's rule.
func both() async {
    let p = MacPhotosLibrary(), d = PhoneBrowseDevice()
    guard p.access == "yes" else { say("Photos: \(p.access)"); return }
    d.onChange = { if d.link == .seen { d.open() } }
    d.look()
    var l: [MacPhotos.Item] = []
    await p.list { l += $0 }
    let end = Date().addingTimeInterval(10)
    while d.link != .ready, Date() < end { try? await Task.sleep(nanoseconds: 200_000_000) }
    guard d.link == .ready else { say("the phone: \(d.link.rawValue)"); return }
    let phone = PhoneBrowse.items(d.files).items, first = phone.map { PhoneBrowse.shot($0) } + l.map { MacPhotos.shot($0, cloud: false) }
    var shots = first
    var t = Date()
    let r = OverlapRule.match(shots)
    say("matched \(shots.count) in \(ms(t))")
    t = Date()
    var asked = 0
    for i in phone.indices { for j in r.groups[r.of[i]].shots where shots[j].place == .photos { shots[j].cloud = await !p.isHere(shots[j].id); asked += 1 } }
    say("asked where \(asked) originals are: \(ms(t))")
    var states: [String: Int] = [:]
    for i in phone.indices { states[OverlapRule.onMac(i, r, shots).rawValue, default: 0] += 1 }
    say("phone's \(phone.count) against Photos' \(l.count): \(states.sorted { $0.key < $1.key })")
    // what a miss looks like: the same name there at another time, or the same second or size under another name
    var names: [String: [OverlapRule.Shot]] = [:], sizes: [Int64: Int] = [:]
    for s in shots[phone.count...] { names[OverlapRule.stem(s.name), default: []].append(s); sizes[s.bytes, default: 0] += 1 }
    var why: [String: Int] = [:], gaps: [String] = []
    for i in phone.indices {
        let me = shots[i], same = names[OverlapRule.stem(me.name)] ?? [], hit = r.groups[r.of[i]].shots.contains { shots[$0].place == .photos }
        if hit {
            let twins = r.groups[r.of[i]].shots.filter { shots[$0].place == .photos }.count
            why["matched, bytes \(same.contains { $0.bytes == me.bytes } ? "equal" : "differ")\(twins > 1 ? ", \(twins) in Photos" : "")", default: 0] += 1
        } else {
            why["not matched: \(same.isEmpty ? "name not in Photos" : "name there, other time"), size \(sizes[me.bytes] == nil ? "not there" : "there")", default: 0] += 1
            if let s = same.min(by: { abs(($0.at ?? 0) - (me.at ?? 0)) < abs(($1.at ?? 0) - (me.at ?? 0)) }), sizes[me.bytes] != nil, gaps.count < 8 { gaps.append(String(format: "%.1f s %@", (me.at ?? 0) - (s.at ?? 0), OverlapRule.ext(me.name))) }
        }
    }
    why.sorted { $0.key < $1.key }.forEach { say("  \($0.key): \($0.value)") }
    if !gaps.isEmpty { say("  gaps where the size is there: \(gaps.joined(separator: ", "))") }
    d.stop()
}
/// Downloads ONE photo from iCloud, the smallest, through the app's own copy: only when the owner said so.
func fetch() async {
    let p = MacPhotosLibrary()
    var l: [MacPhotos.Item] = []
    await p.list { l += $0 }
    guard let i = l.filter({ !$0.clip && $0.bytes > 0 }).min(by: { $0.bytes < $1.bytes }) else { say("no photo"); return }
    say("the smallest photo: \(OverlapRule.ext(i.name)), \(i.bytes) bytes, original on this Mac before: \(await p.isHere(i.id))")
    let u = tmp.appendingPathComponent(UUID().uuidString), t = Date()
    var parts: [Double] = []
    let got = await p.copy(i.id, to: u) { parts.append($0) }
    let size = ((try? FileManager.default.attributesOfItem(atPath: u.path))?[.size] as? NSNumber)?.int64Value ?? 0
    say("copy: \(got) in \(ms(t)), \(size) bytes, the size Photos gave: \(size == i.bytes), opens as a picture: \(CGImageSourceCreateWithURL(u as CFURL, nil).map { CGImageSourceGetCount($0) > 0 } ?? false), progress \(parts)")
    try? FileManager.default.removeItem(at: u)
    say("my copy removed: \(!FileManager.default.fileExists(atPath: u.path)); original on this Mac now: \(await p.isHere(i.id))")
}
/// Where the list's time goes.
func speed() async {
    await Task.detached(priority: .userInitiated) {
        let o = PHFetchOptions(); o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        var t = Date(); let f = PHAsset.fetchAssets(with: o)
        var n = 0; f.enumerateObjects { a, _, _ in if a.creationDate != nil, a.pixelWidth > 0 { n += 1 } }
        let bare = Date().timeIntervalSince(t)
        var out = [String(format: "without names: %d in %.2f s", n, bare)]
        let all = f.objects(at: IndexSet(0 ..< min(2000, f.count)))
        for w in [1, 4, 8] {
            t = Date()
            let part = Array(all[(w == 1 ? 0 : w == 4 ? 600 : 1200)...].prefix(600))
            DispatchQueue.concurrentPerform(iterations: w) { k in
                for i in stride(from: k, to: part.count, by: w) { autoreleasepool { let r = PHAssetResource.assetResources(for: part[i]).first; _ = r?.originalFilename } }
            }
            out.append(String(format: "names, %d at a time: %.2f ms each", w, Date().timeIntervalSince(t) * 1000 / Double(part.count)))
        }
        // the same question by Photos' other door: is the original image here?
        let o2 = PHImageRequestOptions(); o2.isNetworkAccessAllowed = false; o2.isSynchronous = true; o2.version = .original
        var yes = 0, cloud = 0, none = 0, edge = 0
        for a in f.objects(at: IndexSet(stride(from: 0, to: f.count, by: max(1, f.count / 60)))) where a.mediaType == .image {
            autoreleasepool { PHImageManager.default().requestImageDataAndOrientation(for: a, options: o2) { d, _, _, info in
                if (info?[PHImageResultIsInCloudKey] as? NSNumber)?.boolValue == true { cloud += 1 } else if let d { yes += 1; if let src = CGImageSourceCreateWithData(d as CFData, nil), let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any], (p[kCGImagePropertyPixelWidth] as? Int) == a.pixelWidth { edge += 1 } } else { none += 1 }
            } }
        }
        out.append("originals, asked as images: \(yes) here (\(edge) full size), \(cloud) in iCloud, \(none) neither")
        let lines = out
        await MainActor.run { lines.forEach(say) }
    }.value
}
/// Let go and looked for again, three times: is the phone found each time?
func again() async {
    func wait(_ s: Double, _ ok: () -> Bool) async { let t = Date(); while !ok(), Date().timeIntervalSince(t) < s { try? await Task.sleep(nanoseconds: 100_000_000) } }
    let d = PhoneBrowseDevice()
    for round in 1...3 {
        let t = Date(); d.look(); await wait(8) { d.link != .none }; let found = d.link.rawValue, took = ms(t)
        d.open(); await wait(12) { d.link == .ready }
        let f = d.files.first { OverlapRule.ext($0.name) == "heic" }
        say("round \(round): \(found) in \(took) → \(d.link.rawValue), \(d.files.count) files, originals \(d.originalsOn), a HEIC reads: \(f == nil ? "none" : await d.digest(f!.key) != nil ? "yes" : "no")")
        d.stop()
    }
}
/// A photo taken now: when the phone offers it, and that its copy is whole.
func live() async {
    let d = PhoneBrowseDevice()
    d.onChange = { if d.link == .seen { d.open() } }
    d.look()
    while d.link != .ready { try? await Task.sleep(nanoseconds: 100_000_000) }
    let known = Set(d.files.map(\.key)), end = Date().addingTimeInterval(45)
    say("\(known.count) files. Take a photo now.")
    var seen = known
    while Date() < end {
        for f in d.files where !seen.contains(f.key) {
            seen.insert(f.key)
            say("offered: \(OverlapRule.ext(f.name)), \(f.bytes) bytes, " + (f.at.map { String(format: "%.1f s after the shutter", Date().timeIntervalSince($0)) } ?? "no time"))
            guard !OverlapRule.isClip(f.name) else { continue }
            let t = Date(), (u, why) = await d.download(f.key, into: tmp, as: UUID().uuidString + "." + OverlapRule.ext(f.name))
            guard let u else { say("  copy failed: \(why ?? "?")"); continue }
            let there = await d.digest(f.key), here = try? SetsFileOps.sha256(file: u)
            say("  copied and checked in \(ms(t)): whole \(PhoneBrowse.whole(u, bytes: f.bytes)), same bytes \(there != nil && there == here)")
        }
        try? await Task.sleep(nanoseconds: 100_000_000)
    }
    d.stop()
}
Task { @MainActor in switch what { case "again": await again(); case "live": await live(); case "photos": await photos(); case "both": await both(); case "speed": await speed(); case "fetch": await fetch(); default: await phone() }; quit() }
DispatchQueue.main.asyncAfter(deadline: .now() + 60) { say("60 s are over"); quit() }
RunLoop.main.run()
