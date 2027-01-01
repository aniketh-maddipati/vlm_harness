import ImageIO
import UniformTypeIdentifiers
import WebKit
import XCTest
@testable import Lumina

/// The phone and Photos to browse (`phoneBrowse`, `macPhotos`), through the bridge as the page calls it, on a fake phone
/// and a fake library: the one gate and what it remembers, the lists, the marks for shots that are on the Mac already,
/// verified copies, and what goes wrong. The real phone and the real library are never touched.
@MainActor
final class PhoneBrowseTests: XCTestCase {
    private let fm = FileManager.default
    private var root: URL!, support: URL!, into: URL!

    final class FakePhone: PhoneDevice {
        var onChange: (() -> Void)?
        var link = PhoneLink.none
        var id: String? = "phone-a"
        var name: String? = "Test iPhone"
        var why: String?
        var icloud = false
        var files: [PhoneBrowse.File] = []
        var bytes: [String: Data] = [:]
        /// What a second read of the phone gives: the file's own bytes unless said otherwise.
        var digests: [String: String?] = [:]
        var plugged = true, looks = 0, opens = 0, stops = 0, downloads: [String] = []
        var needsTrust = false
        var onDownload: (() -> Void)?
        func look() { looks += 1; if plugged { link = .seen; onChange?() } }
        func open() {
            opens += 1
            if needsTrust { link = .locked; why = "Unlock the iPhone and tap Trust." } else { link = .ready; why = nil }
            onChange?()
        }
        func stop() { stops += 1; link = .none }
        func thumb(_ key: String, px: Int) async -> Data? { Data("thumb\(px)".utf8) }
        func digest(_ key: String) async -> String? { digests[key] ?? bytes[key].map { SetsFileOps.sha256($0) } }
        func download(_ key: String, into dir: URL, as name: String) async -> (URL?, String?) {
            downloads.append(key)
            onDownload?()
            guard let d = bytes[key] else { return (nil, "the iPhone was unplugged") }
            let u = dir.appendingPathComponent(name)
            do { try d.write(to: u) } catch { return (nil, "\(error)") }
            return (u, nil)
        }
        func cancel() {}
        func add(_ name: String, _ data: Data, at: Double, folder: String = "100APPLE", w: Int = 0, h: Int = 0) -> String {
            let d = Date(timeIntervalSince1970: at), k = PhoneBrowse.File.key(folder: folder, name: name, bytes: Int64(data.count), at: d)
            files.append(.init(key: k, name: name, folder: folder, bytes: Int64(data.count), at: d, w: w, h: h))
            bytes[k] = data
            return k
        }
    }
    final class FakePhotos: MacPhotosSource {
        var access = "ask", asks = 0, items: [MacPhotos.Item] = [], bytes: [String: Data] = [:], reads = 0
        func ask() async { asks += 1; access = "yes" }
        func list(_ part: @escaping @MainActor ([MacPhotos.Item]) -> Void) async {
            reads += 1
            for i in stride(from: 0, to: items.count, by: 2) { part(Array(items[i ..< min(items.count, i + 2)])) }
        }
        func isHere(_ id: String) async -> Bool { asked.append(id); return bytes[id] != nil }
        var asked: [String] = []
        func thumb(_ id: String, px: Int) async -> Data? { nil }
        var icloud: [String: Data] = [:], stops = 0, onPart: (() -> Void)?
        func cancel() { stops += 1 }
        func copy(_ id: String, to: URL, part: @escaping @MainActor (Double) -> Void) async -> MacPhotos.Copied {
            if let d = icloud[id] {
                for p in [0.1, 0.11, 0.5, .nan, 1] { part(p); onPart?() }
                if stops > 0 { return .failed("cancelled") }
                try? d.write(to: to)
                return .ok
            }
            guard let d = bytes[id] else { return .cloud }
            try? d.write(to: to)
            return .ok
        }
    }
    @MainActor final class Chooser: SetsChooser {
        var dest: URL?
        func chooseSource(allowsDirectories: Bool) async -> URL? { nil }
        func chooseDestination(label: String, suggested: URL?, refusal: String?) async -> URL? { dest }
        func chooseCard(name: String, at: URL, refusal: String?) async -> URL? { nil }
    }
    final class Message: WKScriptMessage {
        private let payload: Any
        init(_ payload: Any) { self.payload = payload; super.init() }
        override var body: Any { payload }
        override var name: String { "lumina" }
    }

    override func setUpWithError() throws {
        root = fm.temporaryDirectory.appendingPathComponent("phone-browse-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
        support = root.appendingPathComponent("support", isDirectory: true)
        into = root.appendingPathComponent("Phone shots", isDirectory: true)
        for d in [support!, into!] { try fm.createDirectory(at: d, withIntermediateDirectories: true) }
    }
    override func tearDownWithError() throws { try? fm.removeItem(at: root) }

    private let chooser = Chooser()
    private let t0 = 1_796_000_000.0
    private func jpeg(_ grey: CGFloat, at: String? = nil, offset: String? = nil) -> Data {
        let c = CGContext(data: nil, width: 32, height: 24, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        c.setFillColor(CGColor(red: grey, green: 0.3, blue: 0.2, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: 32, height: 24))
        let out = NSMutableData(), d = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil)!
        var exif: [CFString: Any] = [:]
        if let at { exif[kCGImagePropertyExifDateTimeOriginal] = at }
        if let offset { exif[kCGImagePropertyExifOffsetTimeOriginal] = offset }
        CGImageDestinationAddImage(d, c.makeImage()!, [kCGImagePropertyExifDictionary: exif] as CFDictionary); CGImageDestinationFinalize(d)
        return out as Data
    }

    private func bridge(_ phone: FakePhone, _ photos: FakePhotos? = nil, folders: [(id: String, url: URL)] = [], choose: Bool = true) -> SetsBridge {
        let b = SetsBridge(chooser: chooser, supportDir: support), photos = photos ?? FakePhotos()
        let h = b.wire(PhoneBrowseHost(supportDir: support, phone: phone, photos: photos))
        let into = self.into!
        if choose { h.places.destination = { PhoneTether.destination(shoot: nil, onCard: false, into: into, shot: $0, zone: TimeZone(identifier: "UTC")!) } }
        h.places.folders = { folders }
        h.places.shelve = { $0.lastPathComponent }
        b.phoneBrowse = h
        return b
    }
    private func call(_ b: SetsBridge, _ op: String, _ body: [String: Any] = [:]) async -> [String: Any] {
        let (r, e) = await b.userContentController(WKUserContentController(), didReceive: Message(body.merging(["op": op]) { $1 }))
        XCTAssertNil(e)
        return r as? [String: Any] ?? [:]
    }
    private func settled(_ b: SetsBridge) async throws {
        for _ in 0 ..< 200 { if !b.phoneBrowse.matching { return }; try await Task.sleep(nanoseconds: 20_000_000) }
        XCTFail("the matching never ended")
    }
    private func names(_ r: [String: Any]) -> [String] { (r["items"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String } }

    // MARK: The gate

    func testAPhoneIsOnlySeenUntilItIsLetInAndOpensByItselfAfterThat() async throws {
        let p = FakePhone()
        _ = p.add("IMG_0001.HEIC", Data(count: 20), at: t0)
        let b = bridge(p)
        var s = await call(b, "phoneBrowse")
        XCTAssertEqual(s["ask"] as? Bool, true)
        XCTAssertEqual(s["link"] as? String, "none")
        XCTAssertEqual(s["allowed"] as? Bool, false)
        XCTAssertEqual([p.looks, p.opens], [0, 0], "looking is what makes macOS ask: not before the click")
        let before = await call(b, "phoneBrowse", ["act": "list"])
        XCTAssertEqual(names(before), [])
        s = await call(b, "phoneBrowse", ["act": "allow"])
        XCTAssertEqual(s["link"] as? String, "ready")
        XCTAssertEqual(s["n"] as? Int, 1)
        XCTAssertEqual(s["ask"] as? Bool, false)
        XCTAssertEqual([p.looks, p.opens], [1, 1])

        let again = FakePhone()
        s = await call(bridge(again), "phoneBrowse")                    // the next launch
        XCTAssertEqual(s["link"] as? String, "ready", "no second question")
        XCTAssertEqual(again.opens, 1)
        let other = FakePhone(); other.id = "phone-b"
        s = await call(bridge(other), "phoneBrowse")
        XCTAssertEqual(s["link"] as? String, "seen", "someone else's phone waits")
        XCTAssertEqual(other.opens, 0)
        let c = bridge(FakePhone())
        _ = await call(c, "phoneBrowse"); _ = await call(c, "phoneBrowse", ["act": "forget"])
        s = await call(bridge(FakePhone()), "phoneBrowse")
        XCTAssertEqual(s["allowed"] as? Bool, false)
        XCTAssertEqual(s["ask"] as? Bool, true)
    }

    /// The yes before the cable, or while macOS is still asking: the phone that shows up next is the one meant.
    func testAYesBeforeThePhoneIsSeenLetsTheNextOneIn() async throws {
        let p = FakePhone(); p.plugged = false
        let b = bridge(p)
        var s = await call(b, "phoneBrowse", ["act": "allow"])
        XCTAssertEqual(s["link"] as? String, "none")
        XCTAssertEqual(s["ask"] as? Bool, false)
        p.link = .seen; p.onChange?()
        s = await call(b, "phoneBrowse")
        XCTAssertEqual(s["link"] as? String, "ready")
        XCTAssertEqual(s["allowed"] as? Bool, true)
        XCTAssertEqual(p.opens, 1)
    }

    func testTrustNotTappedYetSaysSoAndNoPhoneIsNone() async throws {
        let p = FakePhone(); p.needsTrust = true
        let b = bridge(p)
        _ = await call(b, "phoneBrowse")
        let s = await call(b, "phoneBrowse", ["act": "allow"])
        XCTAssertEqual(s["link"] as? String, "locked")
        XCTAssertEqual(s["why"] as? String, "Unlock the iPhone and tap Trust.")
        let none = FakePhone(); none.plugged = false
        let n = await call(bridge(none), "phoneBrowse")
        XCTAssertEqual(n["link"] as? String, "none")
    }

    // MARK: The list

    func testTheListIsWhatAPersonWouldCount() {
        func f(_ n: String, _ s: Double, _ folder: String = "100APPLE") -> PhoneBrowse.File { .init(key: folder + n, name: n, folder: folder, at: Date(timeIntervalSince1970: s)) }
        let r = PhoneBrowse.items([f("IMG_0001.HEIC", 1), f("IMG_0001.MOV", 1), f("IMG_0002.MOV", 2), f("IMG_0003.HEIC", 3), f("IMG_E0003.HEIC", 3), f("IMG_0003.AAE", 3),
                                   f("IMG_0004.PNG", 4), f("IMG_0005.DNG", 5), f("IMG_0001.MOV", 6, "101APPLE")])
        XCTAssertEqual(r.items.map(\.file.name), ["IMG_0001.MOV", "IMG_0005.DNG", "IMG_0003.HEIC", "IMG_0002.MOV", "IMG_0001.HEIC"], "newest first")
        XCTAssertEqual(r.items.map(\.live), [false, false, false, false, true])
        XCTAssertEqual(r.items.map(\.edited), [false, false, true, false, false])
        XCTAssertEqual(r.items[0].file.folder, "101APPLE", "a clip in another folder is not that photo's movie")
        XCTAssertEqual(r.other, 2)
    }

    func testPagesKindsAndHostileNumbers() async throws {
        let p = FakePhone()
        for i in 0 ..< 30 { _ = p.add(String(format: "IMG_%04d.%@", i, i % 3 == 0 ? "MOV" : "HEIC"), Data(count: 12 + i), at: t0 + Double(i)) }
        let b = bridge(p)
        _ = await call(b, "phoneBrowse"); _ = await call(b, "phoneBrowse", ["act": "allow"])
        try await settled(b)
        let one = await call(b, "phoneBrowse", ["act": "list", "from": 10, "n": 5])
        XCTAssertEqual(names(one), ["IMG_0019.HEIC", "IMG_0018.MOV", "IMG_0017.HEIC", "IMG_0016.HEIC", "IMG_0015.MOV"])
        XCTAssertEqual(one["total"] as? Int, 30)
        let clips = await call(b, "phoneBrowse", ["act": "list", "kind": "clip"])
        XCTAssertEqual(clips["total"] as? Int, 10)
        for bad in [Double.nan, Double.infinity, -1, 1e300] as [Any] + ["x", [1], NSNull()] {
            for f in ["from", "n", "px", "ids", "id", "kind", "only", "act"] { _ = await call(b, "phoneBrowse", ["act": "list"].merging([f: bad]) { $1 }) }
            _ = await call(b, "macPhotos", ["act": bad])
        }
        XCTAssertEqual(p.downloads, [])
    }

    // MARK: Where else it lives

    func testShotsOnTheMacAreMarkedAndLeftOutOfWhatIsNew() async throws {
        let trip = root.appendingPathComponent("Trip", isDirectory: true)
        try fm.createDirectory(at: trip, withIntermediateDirectories: true)
        let a = jpeg(0.1), c = jpeg(0.5, at: "2026:11:30 00:53:20", offset: "+00:00")       // t0 on the clock
        let p = FakePhone()
        _ = p.add("IMG_0001.JPG", a, at: t0 - 500); let kC = p.add("IMG_0003.JPG", c, at: t0, w: 32, h: 24)
        _ = p.add("IMG_0002.HEIC", Data(count: 40), at: t0 + 60, w: 40, h: 30)
        _ = p.add("IMG_0009.HEIC", Data(count: 41), at: t0 + 90)
        try a.write(to: trip.appendingPathComponent("Beach.jpg"))                           // renamed: only its bytes say so
        try c.write(to: trip.appendingPathComponent("IMG_0003 (1).JPG"))
        let ph = FakePhotos(); ph.access = "yes"
        ph.items = [.init(id: "asset-2", name: "IMG_0002.JPG", at: Date(timeIntervalSince1970: t0 + 60), w: 40, h: 30),
                    .init(id: "asset-7", name: "IMG_0007.HEIC", at: Date(timeIntervalSince1970: t0 + 70)), .init(id: "asset-8", name: "IMG_0008.HEIC", at: Date(timeIntervalSince1970: t0 + 80))]
        ph.bytes["asset-2"] = Data(count: 9)                                                // IMG_0007's original is only in iCloud
        _ = p.add("IMG_0007.HEIC", Data(count: 42), at: t0 + 70)
        let b = bridge(p, ph, folders: [("trip", trip)])
        _ = await call(b, "macPhotos"); _ = await call(b, "phoneBrowse"); _ = await call(b, "phoneBrowse", ["act": "allow"])
        for _ in 0 ..< 100 where ph.reads == 0 || b.phoneBrowse.matching { try await Task.sleep(nanoseconds: 20_000_000) }
        try await settled(b)
        let all = await call(b, "phoneBrowse", ["act": "list"]), items = try XCTUnwrap(all["items"] as? [[String: Any]])
        let state = Dictionary(uniqueKeysWithValues: items.map { ($0["name"] as! String, $0["state"] as! String) })
        XCTAssertEqual(state, ["IMG_0001.JPG": "here", "IMG_0002.HEIC": "better", "IMG_0003.JPG": "here", "IMG_0009.HEIC": "new", "IMG_0007.HEIC": "cloud"])
        XCTAssertEqual(Set(ph.asked), ["asset-2", "asset-7"], "only the ones the phone has too")
        XCTAssertEqual(ph.asked.count, 2)
        let on = try XCTUnwrap(items.first { $0["id"] as? String == kC }?["on"] as? [[String: Any]]?)
        XCTAssertEqual(on?.first?["place"] as? String, "folder")
        XCTAssertEqual(on?.first?["rel"] as? String, "IMG_0003 (1).JPG")
        let new = await call(b, "phoneBrowse", ["act": "list", "only": "new"]), st = await call(b, "phoneBrowse")
        XCTAssertEqual(names(new), ["IMG_0009.HEIC", "IMG_0007.HEIC", "IMG_0002.HEIC"], "one only in iCloud can still be taken from the phone")
        XCTAssertEqual(st["counts"] as? [String: Int], ["here": 2, "better": 1, "new": 1, "cloud": 1])
    }

    // MARK: Copies

    func testChosenFilesAreCopiedVerifiedIntoTheirDayAndNothingElse() async throws {
        let p = FakePhone()
        let a = p.add("IMG_0001.JPG", jpeg(0.1), at: 1_797_289_200), h = p.add("IMG_0002.HEIC", Data([0, 0, 0, 24] + Array("ftypheic".utf8) + Array(repeating: 7, count: 50)), at: 1_797_289_300)
        _ = p.add("IMG_0003.HEIC", Data(count: 60), at: t0)
        let b = bridge(p)
        _ = await call(b, "phoneBrowse"); _ = await call(b, "phoneBrowse", ["act": "allow"])
        let r = await call(b, "phoneBrowse", ["act": "copy", "ids": [a, h, "nope", 4] as [Any]])
        XCTAssertEqual((r["copied"] as? [Any])?.count, 0, "a list with anything but names in it is refused whole")
        let ok = await call(b, "phoneBrowse", ["act": "copy", "ids": [a, h, "nope"]])
        let copied = try XCTUnwrap(ok["copied"] as? [[String: Any]])
        XCTAssertEqual(Set(copied.compactMap { $0["rel"] as? String }), ["iPhone/IMG_0001.JPG", "iPhone/IMG_0002.HEIC"])
        XCTAssertEqual(copied.first?["folder"] as? String, "iPhone 2026-12-14")
        XCTAssertEqual(try Data(contentsOf: into.appendingPathComponent("iPhone 2026-12-14/iPhone/IMG_0001.JPG")), p.bytes[a])
        XCTAssertEqual(Set(p.downloads), [a, h])
        let twice = await call(b, "phoneBrowse", ["act": "copy", "ids": [a]])
        XCTAssertEqual((twice["copied"] as? [[String: Any]])?.first?["had"] as? Bool, true)
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: into.appendingPathComponent("iPhone 2026-12-14/iPhone").path).count, 2, "not a second copy")
        XCTAssertFalse(fm.fileExists(atPath: support.appendingPathComponent("pick/phone-staging/phone").path))
    }

    func testAShortDownloadOtherBytesAndAnUnpluggedPhoneFailByName() async throws {
        let p = FakePhone()
        let short = p.add("IMG_0001.JPG", jpeg(0.1), at: t0), other = p.add("IMG_0002.JPG", jpeg(0.2), at: t0 + 1), gone = p.add("IMG_0003.JPG", jpeg(0.3), at: t0 + 2), good = p.add("IMG_0004.JPG", jpeg(0.4), at: t0 + 3)
        p.bytes[short] = p.bytes[short]!.dropLast(3)
        p.digests[other] = "not these bytes"
        p.bytes[gone] = nil
        let b = bridge(p)
        _ = await call(b, "phoneBrowse"); _ = await call(b, "phoneBrowse", ["act": "allow"])
        let r = await call(b, "phoneBrowse", ["act": "copy", "ids": [short, other, gone, good]])
        XCTAssertEqual((r["copied"] as? [[String: Any]])?.compactMap { $0["id"] as? String }, [good])
        let why = Dictionary(uniqueKeysWithValues: (r["failed"] as? [[String: Any]] ?? []).map { ($0["name"] as! String, $0["why"] as! String) })
        XCTAssertEqual(why, ["IMG_0001.JPG": "the download is not whole", "IMG_0002.JPG": "the copy does not match the phone", "IMG_0003.JPG": "the iPhone was unplugged"])
    }

    func testStopEndsAfterTheFileInHand() async throws {
        let p = FakePhone()
        let ids = (0 ..< 6).map { p.add("IMG_000\($0).JPG", jpeg(CGFloat($0) / 9), at: t0 + Double($0)) }
        let b = bridge(p)
        _ = await call(b, "phoneBrowse"); _ = await call(b, "phoneBrowse", ["act": "allow"])
        p.onDownload = { [weak p] in if p?.downloads.count == 2 { Task { @MainActor in _ = await b.phoneBrowse.phoneOp(["act": "cancel"]) } } }
        let r = await call(b, "phoneBrowse", ["act": "copy", "ids": ids])
        XCTAssertEqual(r["stopped"] as? Bool, true)
        XCTAssertLessThan(p.downloads.count, 6)
        let after = await call(b, "phoneBrowse")
        XCTAssertTrue(after["copying"] is NSNull)
    }

    func testWithNoFolderChosenItSaysSoAndReadsNothing() async throws {
        let p = FakePhone(), a = p.add("IMG_0001.JPG", jpeg(0.1), at: t0), b = bridge(p, choose: false)
        _ = await call(b, "phoneBrowse"); _ = await call(b, "phoneBrowse", ["act": "allow"])
        let r = await call(b, "phoneBrowse", ["act": "copy", "ids": [a]])
        XCTAssertEqual(r["needs"] as? Bool, true)
        XCTAssertEqual(p.downloads, [])
    }

    // MARK: Photos

    func testPhotosIsAskedOnceAfterAClickAndICloudOutOfReachIsSaid() async throws {
        let ph = FakePhotos()
        let data = jpeg(0.6)
        ph.items = [.init(id: "here", name: "IMG_0001.JPG", at: Date(timeIntervalSince1970: 1_797_289_200)), .init(id: "far", name: "IMG_0002.HEIC", at: Date(timeIntervalSince1970: 1_797_289_200))]
        ph.bytes["here"] = data
        let b = bridge(FakePhone(), ph)
        var s = await call(b, "macPhotos")
        XCTAssertEqual(s["access"] as? String, "ask")
        XCTAssertEqual(ph.asks, 0)
        s = await call(b, "macPhotos", ["act": "allow"]); _ = await call(b, "macPhotos", ["act": "allow"])
        XCTAssertEqual(ph.asks, 1)
        for _ in 0 ..< 100 where (await call(b, "macPhotos"))["n"] as? Int != 2 { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertEqual(ph.reads, 1)
        let r = await call(b, "macPhotos", ["act": "copy", "ids": ["here", "far"]])
        XCTAssertEqual((r["copied"] as? [[String: Any]])?.first?["name"] as? String, "IMG_0001.JPG")
        XCTAssertEqual((r["failed"] as? [[String: Any]])?.first?["why"] as? String, "could not be downloaded from iCloud")
        XCTAssertEqual(try Data(contentsOf: into.appendingPathComponent("iPhone 2026-12-14/iPhone/IMG_0001.JPG")), data)
        let items = (await call(b, "macPhotos", ["act": "list"]))["items"] as? [[String: Any]] ?? []
        XCTAssertEqual(items.first { $0["id"] as? String == "far" }?["cloud"] as? Bool, true)
    }

    func testAnICloudOriginalComesOnCopyWithItsProgressAndOnlyWhole() async throws {
        let data = jpeg(0.2), at = Date(timeIntervalSince1970: 1_797_289_200)
        let ph = FakePhotos(); ph.access = "yes"
        ph.items = [.init(id: "far", name: "IMG_0001.JPG", bytes: Int64(data.count), at: at), .init(id: "cut", name: "IMG_0002.JPG", bytes: 9_999, at: at), .init(id: "last", name: "IMG_0003.JPG", bytes: Int64(data.count), at: at)]
        ph.icloud = ["far": data, "cut": data, "last": data]
        let b = bridge(FakePhone(), ph)
        _ = await call(b, "macPhotos")
        for _ in 0 ..< 100 where (await call(b, "macPhotos"))["n"] as? Int != 3 { try await Task.sleep(nanoseconds: 20_000_000) }
        try await settled(b)
        XCTAssertEqual(ph.stops, 0)
        var parts: [Double] = []
        ph.onPart = { if let p = (b.phoneBrowse.photosState()["copying"] as? [String: Any])?["part"] as? Double { parts.append(p) } }
        let r = await call(b, "macPhotos", ["act": "copy", "ids": ["far", "cut"]])
        XCTAssertEqual((r["copied"] as? [[String: Any]])?.compactMap { $0["id"] as? String }, ["far"])
        XCTAssertEqual((r["failed"] as? [[String: Any]])?.compactMap { $0["why"] as? String }, ["the download is not whole"])
        XCTAssertEqual(parts, [0.1, 0.1, 0.5, 0.5, 1, 0.1, 0.1, 0.5, 0.5, 1])
        XCTAssertEqual(try Data(contentsOf: into.appendingPathComponent("iPhone 2026-12-14/iPhone/IMG_0001.JPG")), data)
        ph.onPart = { if ph.stops == 0 { Task { _ = await self.call(b, "macPhotos", ["act": "cancel"]) }; ph.stops += 1 } }
        let s = await call(b, "macPhotos", ["act": "copy", "ids": ["last"]])
        XCTAssertEqual((s["copied"] as? [Any])?.count, 0)
        XCTAssertFalse(fm.fileExists(atPath: into.appendingPathComponent("iPhone 2026-12-14/iPhone/IMG_0003.JPG").path))
    }

    func testACopyIsKeptOnlyWhenThePhonesBytesSaySo() async throws {
        let p = FakePhone()
        let good = p.add("IMG_0001.JPG", jpeg(0.1), at: 1_797_289_200), other = p.add("IMG_0002.JPG", jpeg(0.2), at: 1_797_289_201), silent = p.add("IMG_0003.JPG", jpeg(0.3), at: 1_797_289_202)
        p.digests = [other: "not these bytes" as String?, silent: nil as String?]
        let b = bridge(p)
        _ = await call(b, "phoneBrowse"); _ = await call(b, "phoneBrowse", ["act": "allow"])
        let r = await call(b, "phoneBrowse", ["act": "copy", "ids": [good, other, silent]])
        XCTAssertEqual((r["copied"] as? [[String: Any]])?.compactMap { $0["name"] as? String }, ["IMG_0001.JPG"])
        XCTAssertEqual(Set((r["failed"] as? [[String: Any]] ?? []).compactMap { $0["why"] as? String }), ["the copy does not match the phone", "could not be checked against the phone"])
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: into.appendingPathComponent("iPhone 2026-12-14/iPhone").path), ["IMG_0001.JPG"])
    }

    /// A photo taken at 13:42:35 in Rome (+02:00), looked at on a Mac in Chicago (-05:00): the phone says 13:42:35 Chicago time.
    func testThePhonesClockIsTheCamerasReadInTheMacsZone() {
        let mac = TimeZone(secondsFromGMT: -5 * 3600)!, wall = 1_795_873_355.0
        let file = PhoneBrowse.File(key: "k", name: "GX010042.JPG", folder: "", bytes: 9, at: Date(timeIntervalSince1970: wall + 5 * 3600), w: 0, h: 0)
        let there = PhoneBrowse.shot(PhoneBrowse.items([file]).items[0], mac: mac)
        XCTAssertEqual(there.at, wall)
        func here(_ late: Double) -> OverlapRule.Shot { .init(id: "f", place: .folder, name: "GX010042.JPG", bytes: 9, at: wall - 2 * 3600 + late) }
        XCTAssertEqual(OverlapRule.compare(there, here(0.6)), .same)
        XCTAssertEqual(OverlapRule.compare(there, here(40)), .different)
    }

    func testTheEXIFClock() {
        XCTAssertEqual(MacFolderShots.when("2026:11:28 13:42:35", sub: "500", offset: "+09:00").0, 1_795_840_955.5)
        XCTAssertEqual(MacFolderShots.when("2026:11:28 13:42:35", sub: nil, offset: "-03:30").0, 1_795_885_955)
        XCTAssertEqual(MacFolderShots.when("2026:11:28 13:42:35", sub: nil, offset: nil).1, false)
        XCTAssertNil(MacFolderShots.when("0000:00:00 00:00:00", sub: nil, offset: nil).0)
    }

    // MARK: Photos taken while the phone is plugged in

    /// A bridge with the phone let in and its first list known; `shoot` answers where new shots go.
    private func plugged(_ p: FakePhone, live: @escaping () -> PhoneTether.Destination) async throws -> (SetsBridge, () -> [[URL]]) {
        final class Box { var got: [[URL]] = [] }
        let b = bridge(p), box = Box()
        b.phoneBrowse.places.live = { _ in live() }
        b.phoneBrowse.places.arrived = { box.got.append($0) }
        _ = await call(b, "phoneBrowse", ["act": "allow"])
        try await settled(b)
        return (b, { box.got })
    }
    private func state(_ b: SetsBridge, _ what: String, until ok: ([String: Any]) -> Bool) async throws -> [String: Any] {
        for _ in 0 ..< 250 { let s = b.phoneBrowse.phoneState(); if ok(s) { return s }; try await Task.sleep(nanoseconds: 20_000_000) }
        XCTFail("never: \(what), \(b.phoneBrowse.phoneState())")
        return [:]
    }
    private var now: Double { Date().timeIntervalSince1970.rounded() }
    private var shoot: URL { root.appendingPathComponent("Wedding/iPhone", isDirectory: true) }
    private func files(_ d: URL) -> [String] { ((try? fm.contentsOfDirectory(atPath: d.path)) ?? []).sorted() }

    func testAPhotoTakenWhilePluggedInComesByItselfAndNothingElseDoes() async throws {
        let p = FakePhone(), shoot = self.shoot
        _ = p.add("IMG_0001.JPG", jpeg(0.1), at: now)                                        // there when it was plugged in, however new
        let (b, came) = try await plugged(p) { .folder(shoot) }
        let a = p.add("IMG_0002.JPG", jpeg(0.2), at: now), h = p.add("IMG_0003.HEIC", Data([0, 0, 0, 24] + Array("ftypheic".utf8) + Array(repeating: 7, count: 50)), at: now + 1)
        _ = p.add("IMG_0003.MOV", Data(count: 90), at: now + 1)                              // its Live movie
        _ = p.add("IMG_0004.MOV", Data(count: 91), at: now + 2)                              // a clip
        _ = p.add("IMG_0005.JPG", jpeg(0.5), at: now - 40 * 86_400)                          // sent to the phone, or back from iCloud
        p.onChange?()
        let s = try await state(b, "two came") { $0["arrived"] as? Int == 2 && $0["coming"] as? Int == 0 }
        XCTAssertEqual(files(shoot), ["IMG_0002.JPG", "IMG_0003.HEIC"])
        XCTAssertEqual(p.downloads, [a, h], "each once, in the order they were taken")
        XCTAssertEqual(s["line"] as? String, "iPhone · 2 arrived")
        XCTAssertEqual(came().flatMap { $0 }.map(\.lastPathComponent), ["IMG_0002.JPG", "IMG_0003.HEIC"])
        p.link = .locked; p.files = []; p.onChange?()                                        // locked, one more taken, opened again: the whole list comes anew
        let list = ["IMG_0001.JPG": 0.1, "IMG_0002.JPG": 0.2, "IMG_0006.JPG": 0.6].sorted { $0.key < $1.key }
        for (n, g) in list { _ = p.add(n, jpeg(g), at: now) }
        p.link = .ready; p.onChange?()
        _ = try await state(b, "the one taken meanwhile") { $0["arrived"] as? Int == 3 && $0["coming"] as? Int == 0 }
        XCTAssertEqual(files(shoot), ["IMG_0002.JPG", "IMG_0003.HEIC", "IMG_0006.JPG"])
        XCTAssertFalse(fm.fileExists(atPath: support.appendingPathComponent("pick/phone-staging/live").path))
    }

    func testNewShotsWaitForAFolderAndNeverGoToACard() async throws {
        let p = FakePhone(), shoot = self.shoot
        let none = PhoneTether.destination(shoot: nil, onCard: false), card = PhoneTether.destination(shoot: shoot, onCard: true)
        var to = none
        let (b, _) = try await plugged(p) { to }
        b.phoneBrowse.places.destination = { _ in none }
        _ = p.add("IMG_0002.JPG", jpeg(0.2), at: now); p.onChange?()
        var s = try await state(b, "asks for a folder") { $0["needs"] as? Bool == true }
        XCTAssertEqual(s["coming"] as? Int, 1)
        XCTAssertEqual(s["line"] as? String, "iPhone · 0 arrived · 1 waiting")
        to = card
        b.phoneBrowse.pump()
        s = try await state(b, "a card") { ($0["waits"] as? String)?.contains("card") == true }
        XCTAssertEqual(s["needs"] as? Bool, false, "a folder would not help: the open shoot is on the card")
        XCTAssertEqual(p.downloads, [])
        to = .folder(shoot)
        b.phoneBrowse.pump()                                                                 // another shoot was opened
        _ = try await state(b, "came") { $0["arrived"] as? Int == 1 }
        XCTAssertEqual(files(shoot), ["IMG_0002.JPG"])
    }

    func testChosenFilesAndNewShotsTakeTurnsAndEscLosesNoShot() async throws {
        let p = FakePhone(), shoot = self.shoot
        let old = p.add("IMG_0001.JPG", jpeg(0.1), at: 1_797_289_200), old2 = p.add("IMG_0002.JPG", jpeg(0.2), at: 1_797_289_300)
        let (b, _) = try await plugged(p) { .folder(shoot) }
        var new = ""
        p.onDownload = { [weak p, unowned self] in
            guard let p, new.isEmpty else { return }
            new = p.add("IMG_0009.JPG", self.jpeg(0.9), at: self.now); p.onChange?()         // taken while the first chosen one is copied
            XCTAssertEqual(p.downloads.count, 1)
            Task { _ = await self.call(b, "phoneBrowse", ["act": "cancel"]) }                // and esc at once
        }
        _ = await call(b, "phoneBrowse", ["act": "copy", "ids": [old, old2]])
        _ = try await state(b, "the new one, after") { $0["arrived"] as? Int == 1 && $0["coming"] as? Int == 0 }
        XCTAssertEqual(p.downloads.last, new)
        XCTAssertEqual(files(shoot), ["IMG_0009.JPG"], "chosen files go to their day, not into the shoot")
        XCTAssertEqual(b.phoneBrowse.phoneState()["missed"] as? Int, 0)
    }

    func testUnpluggedHalfWayNothingIsHalfThereAndTheNextTimeItIsOnlyListed() async throws {
        let p = FakePhone(), shoot = self.shoot
        let (b, _) = try await plugged(p) { .folder(shoot) }
        p.onDownload = { [weak p] in guard let p else { return }; p.bytes = [:]; p.link = .none; p.onChange?() }
        _ = p.add("IMG_0002.JPG", jpeg(0.2), at: now); _ = p.add("IMG_0003.JPG", jpeg(0.3), at: now); p.onChange?()
        var s = try await state(b, "gone") { $0["coming"] as? Int == 0 }
        XCTAssertEqual([s["arrived"] as? Int, s["missed"] as? Int], [0, 0])
        XCTAssertEqual(files(shoot), [])
        p.onDownload = nil; p.link = .seen; p.onChange?()                                    // plugged in again: opens by itself
        s = try await state(b, "back") { $0["link"] as? String == "ready" }
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(s["n"] as? Int, 2, "still on the phone, there to be chosen")
        XCTAssertEqual(p.downloads.count, 1)
    }

    func testAShotThatDoesNotMatchThePhoneIsCountedNotKept() async throws {
        let p = FakePhone(), shoot = self.shoot
        let (b, came) = try await plugged(p) { .folder(shoot) }
        let bad = p.add("IMG_0002.JPG", jpeg(0.2), at: now); p.digests[bad] = "not these bytes"
        _ = p.add("IMG_0003.JPG", jpeg(0.3), at: now + 1); p.onChange?()
        let s = try await state(b, "one of two") { $0["missed"] as? Int == 1 && $0["arrived"] as? Int == 1 && $0["coming"] as? Int == 0 }
        XCTAssertEqual(files(shoot), ["IMG_0003.JPG"])
        XCTAssertEqual(came().count, 1)
        XCTAssertEqual(s["line"] as? String, "iPhone · 1 arrived · 1 failed")
    }

    func testMenuKeysStayInAnOpenFolderPicker() {
        XCTAssertNil(SetsWindowController.behindSheet("keepRow", sheet: false), "no sheet: the page gets it")
        XCTAssertEqual(SetsWindowController.behindSheet("keepRow", sheet: true), .some(#selector(NSResponder.selectAll(_:))))
        XCTAssertEqual(SetsWindowController.behindSheet("keep", sheet: true), .some(nil))
    }

    /// A whole copy is refused before its first file when it can't fit; unknown sizes or an unknown disk start.
    func testNoRoomForAWholeCopy() {
        XCTAssertNil(PhoneBrowseHost.noRoom(4_000_000_000, free: 70_000_000_000))
        XCTAssertNil(PhoneBrowseHost.noRoom(0, free: 0))
        XCTAssertNil(PhoneBrowseHost.noRoom(48_000_000_000, free: nil))
        XCTAssertEqual(PhoneBrowseHost.noRoom(48_000_000_000, free: 12_000_000_000), "doesn’t fit · 48 GB to copy, 12 GB free · grab fewer")
        XCTAssertNotNil(PhoneBrowseHost.noRoom(1_000_000_000, free: 1_100_000_000))     // a little is left over
    }
}
