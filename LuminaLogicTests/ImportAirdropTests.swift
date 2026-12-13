import Foundation
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import Lumina

/// What a folder's files say about it (`ImportFacts`): its days and cameras, from a bounded number of heads.
nonisolated final class ImportFactsTests: XCTestCase {
    func testADayIsReadFromEitherStampAndANeverSetClockIsNone() {
        XCTAssertEqual(ImportFacts.day("2026:08:07 12:48:16"), "2026-08-07")
        XCTAssertEqual(ImportFacts.day("2026-08-07T12:48:16-0400"), "2026-08-07")
        XCTAssertNil(ImportFacts.day("0000:00:00 00:00:00"))
        XCTAssertNil(ImportFacts.day(nil))
        XCTAssertEqual(ImportFacts.number("2028-03-01")! - ImportFacts.number("2028-02-28")!, 2, "a leap day between")
        XCTAssertEqual(ImportFacts.number("2027-01-01")! - ImportFacts.number("2026-12-31")!, 1)
    }

    func testEveryDayOfALongTripIsFoundWithoutReadingEveryFile() async {
        // 4,000 files over 12 days with very uneven counts: 3 photos on one day, 1,800 on another.
        let per = [900, 3, 1800, 40, 7, 600, 12, 200, 5, 300, 30, 103], of = per.enumerated().flatMap { d, n in Array(repeating: String(format: "2026-08-%02d", d + 3), count: n) }
        var reads = 0
        let r = await ImportFacts.survey(count: of.count, reads: ImportFacts.photoReads) { i in reads += 1; return ImportFacts.Fact(day: of[i], model: i % 9 == 0 ? "iPhone 16 Pro" : "ILCE-7M3") }
        XCTAssertEqual(r.days, Set(of))
        XCTAssertLessThanOrEqual(reads, ImportFacts.photoReads)
        XCTAssertEqual(r.cams.max { $0.value < $1.value }?.key, "ILCE-7M3")
    }

    func testFilesThatCanNotBeReadDoNotStopIt() async {
        let r = await ImportFacts.survey(count: 50, reads: 160) { i in i % 2 == 0 ? nil : ImportFacts.Fact(day: i < 25 ? "2026-08-03" : "2026-08-09", model: "") }
        XCTAssertEqual(r.days, ["2026-08-03", "2026-08-09"])
        let none = await ImportFacts.survey(count: 0, reads: 160) { _ in nil }
        XCTAssertTrue(none.days.isEmpty)
    }

    func testThisMacsOwnDiskIsSystem() {
        XCTAssertEqual(ImportFacts.storage(FileManager.default.temporaryDirectory).kind, "system")
    }
}

/// Which folder an AirDrop goes to (`AirdropSort`).
nonisolated final class AirdropSortTests: XCTestCase {
    private let day0 = Date(timeIntervalSince1970: 1_800_000_000)
    private func place(_ id: String, _ days: String..., card: Bool = false) -> AirdropSort.Place { .init(id: id, days: Set(days), card: card) }
    private func drop(_ n: String, _ day: String?, _ model: String = "iPhone 16 Pro", size: Int64 = 10) -> (name: String, size: Int64, clip: Bool, fact: ImportFacts.Fact) { (n, size, false, .init(day: day, model: model)) }

    func testOnlyAClearDayIsSorted() {
        let p = [place("kyoto", "2026-08-07", "2026-08-08"), place("osaka", "2026-08-08"), place("nara", "2026-08-10")]
        XCTAssertEqual(AirdropSort.match("2026-08-07", p).to, "kyoto")
        let two = AirdropSort.match("2026-08-08", p); XCTAssertNil(two.to); XCTAssertEqual(two.maybe, ["kyoto", "osaka"])
        let near = AirdropSort.match("2026-08-09", p); XCTAssertNil(near.to, "a day off is not clear"); XCTAssertEqual(near.maybe, ["kyoto", "osaka", "nara"])
        XCTAssertNil(AirdropSort.match(nil, p).to); XCTAssertTrue(AirdropSort.match("2026-01-01", p).maybe.isEmpty)
        XCTAssertEqual(AirdropSort.match("2026-08-07", [place("card", "2026-08-07", card: true), place("copy", "2026-08-07")]).to, "copy", "a card and its copy: the copy")
    }

    func testAnAirDropIsUndoneWholeAndStaysUndoneWhileMoreOfItArrives() {
        var s = AirdropSort(); let p = [place("kyoto", "2026-08-07")], ids: Set = ["kyoto"]
        s.arrived([drop("IMG_1.HEIC", "2026-08-07"), drop("IMG_2.HEIC", "2026-08-07"), drop("IMG_3.HEIC", "2025-01-01")], places: p, now: day0)
        XCTAssertEqual(s.on("kyoto", among: ids).count, 2); XCTAssertEqual(s.on(AirdropSort.phone, among: ids).map(\.name), ["IMG_3.HEIC"])
        s.undo(s.run); XCTAssertEqual(s.on(AirdropSort.phone, among: ids).count, 3)
        s.arrived([drop("IMG_4.HEIC", "2026-08-07")], places: p, now: day0 + 30); XCTAssertTrue(s.on("kyoto", among: ids).isEmpty, "the same AirDrop still arriving")
        XCTAssertEqual(s.again(p), 0, "a later look does not sort what was undone")
        s.redo(s.run); XCTAssertEqual(s.on("kyoto", among: ids).count, 3)
        s.arrived([drop("IMG_5.HEIC", "2026-08-07")], places: p, now: day0 + 600); XCTAssertEqual(s.run, 2, "ten minutes later is another one")
    }

    func testTheSameFileTwiceIsOneAndAFolderAddedLaterGetsItsPhotos() {
        var s = AirdropSort()
        s.arrived([drop("IMG_1.HEIC", "2026-08-07")], places: [], now: day0)
        XCTAssertTrue(s.arrived([drop("IMG_1.HEIC", "2026-08-07")], places: [], now: day0 + 5).isEmpty)
        XCTAssertEqual(s.again([place("kyoto", "2026-08-07")]), 1)
        XCTAssertEqual(s.on("kyoto", among: ["kyoto"]).count, 1)
        XCTAssertEqual(s.on(AirdropSort.phone, among: []).count, 1, "the folder taken off the page: back with the phone, not lost")
    }

    func testAnotherPhoneWaitsToBeLetIn() {
        var s = AirdropSort(); let p = [place("kyoto", "2026-08-07")]
        s.arrived([drop("IMG_1.HEIC", "2026-08-07")], places: p, now: day0)
        s.arrived([drop("IMG_9.HEIC", "2026-08-07", "iPhone 12")], places: p, now: day0 + 600)
        XCTAssertEqual(s.guests.map(\.name), ["IMG_9.HEIC"]); XCTAssertEqual(s.on("kyoto", among: ["kyoto"]).count, 1)
        let m = s.letIn(); XCTAssertEqual(m, ["iPhone 12"]); XCTAssertEqual(s.on("kyoto", among: ["kyoto"]).count, 2)
        s.shutOut(m); XCTAssertEqual(s.guests.count, 1)
        s.tidy(now: day0 + 600 + AirdropSort.guestDays + 1) { _ in true }; XCTAssertTrue(s.guests.isEmpty, "a stranger's are forgotten after a week"); XCTAssertEqual(s.items.count, 1)
    }

    func testAHandsChoiceStaysAndTheMarkGoesWhenLookedAt() {
        var s = AirdropSort(); let p = [place("a", "2026-08-07"), place("b", "2026-08-07")], ids: Set = ["a", "b"]
        s.arrived([drop("IMG_1.HEIC", "2026-08-07")], places: p, now: day0); XCTAssertEqual(s.items[0].maybe, ["a", "b"])
        s.assign(["IMG_1.HEIC"], to: "b"); XCTAssertEqual(s.on("b", among: ids).count, 1); XCTAssertTrue(s.items[0].new)
        s.undo(1); s.redo(1); XCTAssertEqual(s.on("b", among: ids).count, 1)
        s.seen("b", among: ids); XCTAssertFalse(s.items[0].new)
    }

    func testTheStampTellsAnAirDropFromADownload() {
        XCTAssertEqual(AirdropStamp.agent("0081;689f0c1e;sharingd;7B0E"), "sharingd")
        XCTAssertEqual(AirdropStamp.agent("0083;689f0c1e;Safari;7B0E"), "Safari")
        XCTAssertNil(AirdropStamp.agent("junk"))
        XCTAssertTrue(AirdropStamp.isMedia("IMG_1.HEIC") && AirdropStamp.isMedia("IMG_1.MOV") && AirdropStamp.isMedia("IMG_1.DNG"))
        XCTAssertFalse(AirdropStamp.isMedia(".IMG_1.HEIC") || AirdropStamp.isMedia("invoice.pdf") || AirdropStamp.isMedia("IMG_1.JPG"))
    }
}

/// The two together on real files: an AirDrop lands, is counted to its folder, and nothing on disk is touched.
@MainActor
final class ImportAirdropTests: XCTestCase {
    private var root: URL!
    private let fm = FileManager.default
    override func setUpWithError() throws { root = fm.temporaryDirectory.appendingPathComponent("import-airdrop-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath(); try fm.createDirectory(at: down, withIntermediateDirectories: true) }
    override func tearDownWithError() throws { try? fm.removeItem(at: root) }
    private var down: URL { root.appendingPathComponent("Downloads") }

    private func heic(_ url: URL, _ when: String, _ model: String = "iPhone 16 Pro") throws {
        try fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        let c = CGContext(data: nil, width: 64, height: 48, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        let d = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, UTType.heic.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(d, c.makeImage()!, [kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFModel: model], kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: when]] as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(d))
    }

    private func shelf() -> ImportShelf {
        let s = ImportShelf(supportDir: root.appendingPathComponent("support"), access: SetsAccess(calls: SetsAccess.Calls(
            start: { _ in true }, stop: { _ in }, resolve: { (URL(fileURLWithPath: String(decoding: $0, as: UTF8.self), isDirectory: true), false) }, bookmark: { Data($0.path.utf8) },
            exists: { u in var d: ObjCBool = false; return FileManager.default.fileExists(atPath: u.path, isDirectory: &d) && d.boolValue })))
        s.air.isAirdrop = { !$0.lastPathComponent.hasPrefix("web") }
        return s
    }

    private func until(_ what: String, _ done: () -> Bool) async throws {
        for _ in 0..<150 { if done() { return }; try await Task.sleep(for: .milliseconds(100)) }
        XCTFail("waited 15 s for: " + what)
    }

    func testAnAirDropGoesToTheFolderOfItsDayAndBack() async throws {
        for i in 1...3 { try heic(root.appendingPathComponent("Kyoto/IMG_\(i).HEIC"), "2026:08:0\(i + 4) 10:00:00", "iPhone 16 Pro") }
        try heic(root.appendingPathComponent("Osaka/IMG_1.HEIC"), "2026:09:20 10:00:00")
        try heic(down.appendingPathComponent("old.HEIC"), "2026:08:06 09:00:00")
        let s = shelf(), kyoto = try XCTUnwrap(s.add(root.appendingPathComponent("Kyoto"), card: false)), osaka = try XCTUnwrap(s.add(root.appendingPathComponent("Osaka"), card: false))
        let f = await s.facts(kyoto); XCTAssertEqual(f?["from"] as? String, "2026-08-05"); XCTAssertEqual(f?["to"] as? String, "2026-08-07"); XCTAssertEqual(f?["cams"] as? [String], ["iPhone 16 Pro"])
        var said: [(Int, Int, Int)] = []
        s.air.onChange = { said.append(($0, $1, $2)) }
        s.air.start(down)
        try await Task.sleep(for: .milliseconds(400))
        try heic(down.appendingPathComponent("IMG_7.HEIC"), "2026:08:06 12:00:00")
        try heic(down.appendingPathComponent("IMG_8.HEIC"), "2026:03:01 12:00:00")
        try heic(down.appendingPathComponent("web.HEIC"), "2026:08:06 12:00:00")
        try Data([1]).write(to: down.appendingPathComponent("IMG_9.JPG"))
        try await until("two arrive") { said.map(\.0).reduce(0, +) == 2 && said.map(\.1).reduce(0, +) == 1 }
        let ids: Set = [kyoto, osaka]
        XCTAssertEqual(s.air.on(kyoto, among: ids).map(\.name), ["IMG_7.HEIC"], "its day is one of Kyoto's; a download and an old file are not AirDrops of now")
        XCTAssertEqual(s.air.on(AirdropSort.phone, among: ids).map(\.name), ["IMG_8.HEIC"])
        let row = try XCTUnwrap(s.list().first { $0["id"] as? String == kyoto }); XCTAssertEqual(row["new"] as? Int, 1)
        XCTAssertEqual(s.list().last?["id"] as? String, "phone")
        s.air.undo(said.last!.2); XCTAssertEqual(s.air.on(AirdropSort.phone, among: ids).count, 2)
        s.air.redo(said.last!.2); XCTAssertEqual(s.air.on(kyoto, among: ids).count, 1)
        XCTAssertEqual(Set(try fm.contentsOfDirectory(atPath: down.path)), ["old.HEIC", "IMG_7.HEIC", "IMG_8.HEIC", "web.HEIC", "IMG_9.JPG"], "nothing moved")
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: root.appendingPathComponent("Kyoto").path).count, 3, "nothing copied")
        s.air.stop()

        // Lumina closed, one more arrives; the next launch finds it, and what was sorted is as it was.
        try heic(down.appendingPathComponent("IMG_10.HEIC"), "2026:09:20 12:00:00")
        let b = shelf(); var again = 0; b.air.onChange = { _, j, _ in again += j }; b.air.start(down)
        try await until("the one that came while closed") { b.air.on(osaka, among: ids).map(\.name) == ["IMG_10.HEIC"] }
        XCTAssertEqual(b.air.on(kyoto, among: ids).map(\.name), ["IMG_7.HEIC"])
        XCTAssertEqual(again, 0, "the JPEG was said once")
        b.air.stop()
    }
}
