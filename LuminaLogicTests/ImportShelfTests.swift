import Foundation
import XCTest
@testable import Lumina

/// The Import page's sources on the Mac (`ImportShelf`): kept in order across launches, listed by name only, greyed and not
/// lost while a disk is out, and taken off the page without touching the disk.
@MainActor
final class ImportShelfTests: XCTestCase {
    private var root: URL!
    private let fm = FileManager.default

    override func setUpWithError() throws {
        root = fm.temporaryDirectory.appendingPathComponent("import-shelf-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
        try folder("Kyoto", ["DSC1.ARW", "DSC2.ARW", "C0001.MP4", "IMG_3.HEIC", "IMG_3.MOV", "notes.txt"])
        try folder("Car cam", ["C0001.MP4", "C0002.MP4"])
    }

    override func tearDownWithError() throws { try? fm.removeItem(at: root) }

    private func folder(_ name: String, _ files: [String]) throws {
        let d = root.appendingPathComponent(name)
        try fm.createDirectory(at: d, withIntermediateDirectories: true)
        for f in files { try Data([1, 2, 3]).write(to: d.appendingPathComponent(f)) }
    }

    private func shelf() -> ImportShelf {
        ImportShelf(supportDir: root.appendingPathComponent("support"), access: SetsAccess(calls: SetsAccess.Calls(
            start: { _ in true }, stop: { _ in },
            resolve: { (URL(fileURLWithPath: String(decoding: $0, as: UTF8.self), isDirectory: true), false) },
            bookmark: { Data($0.path.utf8) },
            exists: { u in var d: ObjCBool = false; return FileManager.default.fileExists(atPath: u.path, isDirectory: &d) && d.boolValue })))
    }

    private func at(_ n: String) -> URL { root.appendingPathComponent(n) }
    private func names(_ s: ImportShelf) -> [String] { s.list().compactMap { $0["name"] as? String } }

    func testTheListCountsAndOrderAreKeptAcrossLaunches() async throws {
        let a = shelf()
        let kyoto = try XCTUnwrap(a.add(at("Kyoto"), card: false)), car = try XCTUnwrap(a.add(at("Car cam"), card: false))
        XCTAssertEqual(a.add(at("Kyoto"), card: false), kyoto, "the same folder again is the same source")
        let look = await a.look(kyoto)
        XCTAssertEqual(look?["photos"] as? Int, 3, "two RAWs and an iPhone's HEIC")
        XCTAssertEqual(look?["clips"] as? Int, 1, "a Live Photo's half is not a clip")
        a.cover(kyoto, side: "photos", rel: "DSC2.ARW")
        a.order([car, kyoto])

        let b = shelf()
        XCTAssertEqual(names(b), ["Car cam", "Kyoto"])
        XCTAssertEqual(b.list().last?["photos"] as? Int, 3, "the last count is there before it is listed again")
        let again = await b.look(kyoto)
        XCTAssertEqual((again?["pics"] as? [String])?.first, "DSC2.ARW", "the picture put first stays first")
    }

    func testWhereAFolderIsWhatItHoldsAndWhenIsSaidInFewWords() {
        XCTAssertEqual(ImportShelf.whereIs("/Users/someone/Pictures/Kyoto"), "~/Pictures")
        XCTAssertEqual(ImportShelf.whereIs("/Users/someone/Kyoto"), "~")
        XCTAssertEqual(ImportShelf.whereIs("/Volumes/T7/Shoots/Kyoto"), "T7/Shoots")
        XCTAssertEqual(ImportShelf.whereIs("/Volumes/T7"), "", "a disk itself")
        XCTAssertEqual(ImportShelf.types(["a/1.ARW", "a/2.arw", "3.dng", "noext"]), ["ARW": 2, "DNG": 1])
        XCTAssertEqual(ImportFacts.minute("2026:11:29 18:12:44"), "2026-11-29T18:12")
        XCTAssertNil(ImportFacts.minute("2026:11:29 25:12:44")); XCTAssertNil(ImportFacts.minute(nil))
        XCTAssertNil(ImportFacts.Span([], []))
    }

    func testADiskThatIsOutKeepsItsPlaceAndComesBack() async throws {
        let s = shelf(), id = try XCTUnwrap(s.add(at("Kyoto"), card: true))
        _ = s.add(at("Car cam"), card: false)
        _ = await s.look(id)
        try fm.moveItem(at: at("Kyoto"), to: at("away"))
        XCTAssertEqual(s.list().map { $0["there"] as? Bool }, [false, true])
        XCTAssertEqual(s.list().first?["photos"] as? Int, 3)
        let gone = await s.look(id)
        XCTAssertNil(gone)
        try fm.moveItem(at: at("away"), to: at("Kyoto"))
        XCTAssertEqual(s.list().first?["there"] as? Bool, true)
    }

    func testTakenOffComesBackWithUndoAndTheDiskIsUntouched() throws {
        let s = shelf(), id = try XCTUnwrap(s.add(at("Kyoto"), card: false))
        _ = s.add(at("Car cam"), card: false)
        s.remove(id)
        XCTAssertEqual(names(s), ["Car cam"])
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: at("Kyoto").path).count, 6)
        s.restore(id)
        XCTAssertEqual(names(s), ["Kyoto", "Car cam"], "back in its place")
        s.remove(id)
        XCTAssertEqual(names(shelf()), ["Car cam"], "and gone for good at the next launch")
    }

    func testAPictureIsMadeOnlyForAFileTheListingNamed() async throws {
        let s = shelf(), id = try XCTUnwrap(s.add(at("Kyoto"), card: false))
        let before = await s.pic(id, "DSC1.ARW")
        XCTAssertNil(before, "not listed yet")
        _ = await s.look(id)
        for rel in ["notes.txt", "../Car cam/C0001.MP4", "/etc/hosts"] { let p = await s.pic(id, rel); XCTAssertNil(p, rel) }
    }

    /// What a click on a square shows: every file by its path inside, and the clips grabbed as files with the camera's .XML.
    func testTheFilesInsideAndTheClipsGrabbed() async throws {
        try folder("Card/PRIVATE/M4ROOT/CLIP", ["C0001.MP4", "C0001M01.XML", "C0002.MP4"])
        try folder("Card/DCIM/100MSDCF", ["DSC1.ARW"])
        let s = shelf(), id = try XCTUnwrap(s.add(at("Card"), card: false)), answer = await s.files(id), f = try XCTUnwrap(answer)
        XCTAssertEqual(f["photos"] as? [String], ["DCIM/100MSDCF/DSC1.ARW"])
        XCTAssertEqual((f["clips"] as? [String])?.sorted(), ["PRIVATE/M4ROOT/CLIP/C0001.MP4", "PRIVATE/M4ROOT/CLIP/C0002.MP4"])
        XCTAssertEqual(s.clips(id, ["PRIVATE/M4ROOT/CLIP/C0001.MP4", "../Car cam/C0001.MP4"]).map(\.lastPathComponent), ["C0001.MP4", "C0001M01.XML"], "only what the listing named")
        try fm.removeItem(at: at("Card"))
        let gone = await s.files(id)
        XCTAssertNil(gone, "a card that is out")
    }

    func testAListingCutToWhatWasGrabbedKeepsItsSidecars() {
        var l = SetsIngest.Listing(name: "Card")
        l.files = [("Card/a/1.ARW", 1), ("Card/a/2.ARW", 1), ("Card/b/1.ARW", 1)]
        l.xmp = [("Card/a/1.xmp", ""), ("Card/b/1.xmp", "")]
        l.others = ["Card/a/1.JPG", "Card/a/2.JPG"]
        SetsBridge.cut(&l, to: ["a/1.ARW"])
        XCTAssertEqual(l.files.map(\.rel), ["Card/a/1.ARW"])
        XCTAssertEqual(l.xmp.map(\.rel), ["Card/a/1.xmp"])
        XCTAssertEqual(l.others, ["Card/a/1.JPG"])
    }

    /// "+2": what came since the source's contents were last shown, kept across launches; never for a folder just added.
    func testWhatCameSinceItWasLastShown() async throws {
        var s = shelf(); let id = try XCTUnwrap(s.add(at("Kyoto"), card: false))
        let first = await s.look(id)
        XCTAssertEqual(first?["new"] as? Int, 0)
        try folder("Kyoto", ["DSC8.ARW", "C0009.MP4", "more.txt"])
        s = shelf()
        let then = await s.look(id)
        XCTAssertEqual(then?["new"] as? Int, 2)
        XCTAssertEqual(s.list().first?["new"] as? Int, 2)
        s.seen(id)
        XCTAssertEqual(s.list().first?["new"] as? Int, 0)
        s = shelf()
        let after = await s.look(id)
        XCTAssertEqual(after?["new"] as? Int, 0)
        // Another photo under a name seen before (a card formatted and used again).
        try Data([1, 2, 3, 4]).write(to: at("Kyoto").appendingPathComponent("DSC1.ARW"))
        s = shelf()
        let again = await s.look(id)
        XCTAssertEqual(again?["new"] as? Int, 1)
        s.remove(id); s = shelf()
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: root.appendingPathComponent("support/import/known").path), [], "taken off for good leaves nothing")
    }

    /// A photo copied in while Lumina is open is told, in a folder inside too; Lumina's own sidecar is not.
    func testAFileCopiedInIsNoticedWhileOpen() async throws {
        let s = shelf(); s.every = 0.2
        var told = 0
        s.onDisks = { told += 1 }
        let id = try XCTUnwrap(s.add(at("Kyoto"), card: false))
        _ = await s.look(id)
        try await Task.sleep(for: .seconds(1.5))        // what setUp wrote is not news
        told = 0; _ = await s.look(id)
        try folder("Kyoto", ["DSC1.xmp", "notes 2.txt"])
        try await Task.sleep(for: .seconds(2))
        XCTAssertEqual(told, 0, "sidecars and other files")
        try folder("Kyoto/Day 2", ["DSC9.ARW"])
        for _ in 0..<60 where told == 0 { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertGreaterThan(told, 0)
        XCTAssertEqual(s.list().first?["stale"] as? Bool, true)
        let now = await s.look(id)
        XCTAssertEqual(now?["new"] as? Int, 1)
        XCTAssertEqual(s.list().first?["stale"] as? Bool, false)
        s.remove(id); told = 0
        try folder("Kyoto", ["DSC10.ARW"])
        try await Task.sleep(for: .seconds(2))
        XCTAssertEqual(told, 0, "off the page: not watched")
    }
}
