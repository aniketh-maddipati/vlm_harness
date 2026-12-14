import XCTest
import ImageIO
import UniformTypeIdentifiers
@testable import Lumina

/// Tether iPhone (`PhoneTether`, the decision half; Debug builds): which of the phone's files are taken, each once and
/// only those added after the tether began, where the copies go (never a card, never with no shoot open), when a
/// download counts as whole, the page's quiet line; and the read side (`SetsIngest`): JPEGs in the shoot's iPhone/
/// folder are photos, a JPEG is its own preview from byte 0. The device half (ImageCaptureCore) needs a phone.
final class PhoneTetherTests: XCTestCase {
    private var tmp: URL!
    override func setUpWithError() throws {
        tmp = FileManager.default.temporaryDirectory.appendingPathComponent("phone-tether-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: tmp) }

    private func jpeg(_ w: Int, _ h: Int) -> Data {
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(CGColor(red: 0.8, green: 0.3, blue: 0.2, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        let out = NSMutableData(), d = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(d, ctx.makeImage()!, nil); CGImageDestinationFinalize(d)
        return out as Data
    }

    func testOnlyJpegAndDngAreTakenAndOnlyFromAPhone() {
        XCTAssertTrue(PhoneTether.isName("IMG_0001.JPG"))
        XCTAssertTrue(PhoneTether.isName("IMG_0002.jpeg"))
        XCTAssertTrue(PhoneTether.isName("IMG_0003.DNG"))
        XCTAssertFalse(PhoneTether.isName("IMG_0004.HEIC"), "HEIC stays on the phone (the converted presentation offers its JPEG)")
        XCTAssertFalse(PhoneTether.isName("IMG_0005.MOV"))
        XCTAssertFalse(PhoneTether.isName(".IMG_0006.JPG"))
        XCTAssertFalse(PhoneTether.isName("DCIM/IMG_0007.JPG"))
        XCTAssertTrue(PhoneTether.isPhone(productKind: "iPhone"))
        XCTAssertTrue(PhoneTether.isPhone(productKind: "iPad"))
        XCTAssertFalse(PhoneTether.isPhone(productKind: "Camera"), "a camera or card reader is never opened")
        XCTAssertFalse(PhoneTether.isPhone(productKind: nil))
    }

    func testCopiesGoUnderTheShootsIPhoneFolderNeverToACardAndWaitWithNoShoot() {
        let shoot = tmp.appendingPathComponent("Wedding", isDirectory: true)
        XCTAssertEqual(PhoneTether.destination(shoot: shoot, onCard: false), .folder(shoot.appendingPathComponent("iPhone", isDirectory: true)))
        guard case .wait(let card) = PhoneTether.destination(shoot: shoot, onCard: true) else { return XCTFail("a card is never written") }
        XCTAssertTrue(card.contains("card"))
        guard case .wait = PhoneTether.destination(shoot: nil, onCard: false) else { return XCTFail("no shoot: the shots wait") }
    }

    func testWithNoShootOpenADaysShotsGoIntoADatedFolderInTheOneChosen() throws {
        let into = tmp.appendingPathComponent("Photos", isDirectory: true), utc = try XCTUnwrap(TimeZone(identifier: "UTC")), tokyo = try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo"))
        let late = Date(timeIntervalSince1970: 1_797_289_200)   // 2026-12-14 23:00 UTC, the 15th in Tokyo
        XCTAssertEqual(PhoneTether.destination(shoot: nil, onCard: false, into: into, shot: late, zone: utc), .folder(into.appendingPathComponent("iPhone 2026-12-14/iPhone", isDirectory: true)))
        XCTAssertEqual(PhoneTether.dayFolder(late, zone: tokyo), "iPhone 2026-12-15")
        guard case .wait = PhoneTether.destination(shoot: nil, onCard: false, into: into, intoOnCard: true, shot: late) else { return XCTFail("a card is never written") }
        let shoot = tmp.appendingPathComponent("Wedding", isDirectory: true)
        XCTAssertEqual(PhoneTether.destination(shoot: shoot, onCard: false, into: into, shot: late), .folder(shoot.appendingPathComponent("iPhone", isDirectory: true)), "an open shoot comes first")
        guard case .wait = PhoneTether.destination(shoot: shoot, onCard: true, into: into, shot: late) else { return XCTFail("a shoot on a card: they wait, as before") }
    }

    func testTheDatedFolderOpensAsAShootOnImport() throws {
        let day = tmp.appendingPathComponent("iPhone 2026-12-14", isDirectory: true), f = day.appendingPathComponent("iPhone", isDirectory: true)
        try FileManager.default.createDirectory(at: f, withIntermediateDirectories: true)
        try Data([0xFF, 0xD8, 0xFF, 0xE0]).write(to: f.appendingPathComponent("IMG_0001.JPG"))
        XCTAssertEqual(ImportShelf.survey(day).photos, ["iPhone/IMG_0001.JPG"])
    }

    func testEachNewFileIsTakenOnceInTheOrderItCame() {
        var t = PhoneTether()
        let a = PhoneTether.Item(key: "a", name: "IMG_1.JPG", size: 10, shot: Date(timeIntervalSince1970: 100))
        let b = PhoneTether.Item(key: "b", name: "IMG_2.DNG", size: 20, shot: nil)
        let h = PhoneTether.Item(key: "h", name: "IMG_3.HEIC", size: 30, shot: nil)
        t.added([a, b, h, a])
        XCTAssertEqual(t.queued.map(\.key), ["a", "b"], "the HEIC is left, a file offered twice is queued once")
        XCTAssertEqual(t.next()?.key, "a")
        t.added([a])
        XCTAssertEqual(t.queued.map(\.key), ["b"], "a file already taken is not taken again")
        // No shoot to copy into: it goes back to the front and waits.
        let n = t.next()!
        t.putBack(n)
        XCTAssertEqual(t.queued.map(\.key), ["b"])
        XCTAssertEqual(t.next()?.key, "b")
        t.landed(a, at: Date(timeIntervalSince1970: 102.5))
        t.failed(b)
        XCTAssertEqual(t.lastSeconds, 2.5)
        XCTAssertEqual(t.medianSeconds, 2.5)
        XCTAssertEqual(t.line(device: "iPhone"), "iPhone · 1 arrived · 1 failed")
        XCTAssertEqual(t.line(device: nil), "Plug in the iPhone and unlock it")
    }

    func testADownloadIsWholeWhenItHasThePhonesSizeAndItsKindsHeader() throws {
        let j = tmp.appendingPathComponent("a.JPG"), d = tmp.appendingPathComponent("b.DNG"), bad = tmp.appendingPathComponent("c.JPG")
        let jd = jpeg(16, 8)
        try jd.write(to: j)
        try Data([0x49, 0x49, 0x2A, 0x00, 1, 2, 3, 4]).write(to: d)
        try Data([0x00, 0x00, 0x00, 0x00]).write(to: bad)
        XCTAssertTrue(PhoneTether.whole(j, size: Int64(jd.count)))
        XCTAssertFalse(PhoneTether.whole(j, size: Int64(jd.count) + 1), "a short download is not whole")
        XCTAssertTrue(PhoneTether.whole(d, size: 8))
        XCTAssertFalse(PhoneTether.whole(bad, size: 4), "not a JPEG")
        XCTAssertFalse(PhoneTether.whole(tmp.appendingPathComponent("gone.JPG"), size: 4))
    }

    func testJpegsInTheShootsIPhoneFolderArePhotosAndAJpegIsItsOwnPreview() throws {
        let shoot = tmp.appendingPathComponent("Wedding", isDirectory: true), phone = shoot.appendingPathComponent("iPhone", isDirectory: true)
        try FileManager.default.createDirectory(at: phone, withIntermediateDirectories: true)
        let jd = jpeg(32, 16)
        try jd.write(to: phone.appendingPathComponent("IMG_4001.JPG"))
        try jd.write(to: shoot.appendingPathComponent("DSC00001.JPG"))           // a camera's JPEG: still one of the others
        try Data(count: 10).write(to: shoot.appendingPathComponent("DSC00001.ARW"))
        let l = SetsIngest.list(shoot)
        XCTAssertEqual(Set(l.files.map(\.rel)), ["Wedding/DSC00001.ARW", "Wedding/iPhone/IMG_4001.JPG"])
        XCTAssertTrue(l.others.contains("Wedding/DSC00001.JPG"))

        let ingest = SetsIngest(workers: 1, held: true)
        ingest.register(shoot)
        XCTAssertEqual(try ingest.preview(.init(rel: "Wedding/iPhone/IMG_4001.JPG", offset: 0, length: jd.count, orientation: 1)), jd, "a JPEG's preview is the file from byte 0")
        XCTAssertThrowsError(try ingest.preview(.init(rel: "Wedding/DSC00001.ARW", offset: 0, length: 10, orientation: 1)), "a RAW's preview never starts at 0")
    }

    func testACopyIntoTheShootIsVerifiedAndNeverOverAnotherFile() throws {
        let staged = tmp.appendingPathComponent("staged.JPG"), dest = tmp.appendingPathComponent("Wedding/iPhone/IMG_1.JPG")
        try jpeg(8, 8).write(to: staged)
        guard case .copied(let u) = try SetsFileOps.copyVerified(staged, to: dest) else { return XCTFail() }
        XCTAssertEqual(u.lastPathComponent, "IMG_1.JPG")
        try jpeg(9, 9).write(to: staged)                                          // another shot with the same name
        guard case .renamed(let r) = try SetsFileOps.copyVerified(staged, to: dest) else { return XCTFail() }
        XCTAssertEqual(r.lastPathComponent, "IMG_1-2.JPG")
    }
}
