import XCTest
#if canImport(FoundationXML)
import FoundationXML
#endif
@testable import Lumina

/// Rename + credit on Lumina's own copies (CopyMeta): the template, the sidecar stamp, and the refusals
/// (an original, a card). The names are the ones the page's settings sheet shows (Tests/web/fixtures/sort-pro/copy-names.json).
final class CopyMetaTests: XCTestCase {
    private var dir: URL!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("copy-meta-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir) }

    static func fixture(_ name: String) throws -> URL {
        var d = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        for _ in 0..<6 {
            let u = d.appendingPathComponent("Tests/web/fixtures/sort-pro/" + name)
            if FileManager.default.fileExists(atPath: u.path) { return u }
            d.deleteLastPathComponent()
        }
        throw XCTSkip("fixture \(name) not mounted here")
    }

    func testNamesMatchThePagesFixture() throws {
        let j = try JSONSerialization.jsonObject(with: Data(contentsOf: Self.fixture("copy-names.json"))) as! [String: Any]
        for c in j["names"] as! [[String: Any]] {
            let f = CopyMeta.Facts(original: c["orig"] as! String, captured: c["captured"] as? String, seq: c["seq"] as! Int, camera: c["camera"] as? String)
            XCTAssertEqual(CopyMeta.name(template: c["tpl"] as! String, facts: f), c["want"] as? String, c["tpl"] as! String)
        }
        for c in j["problems"] as! [[String: Any]] {
            XCTAssertEqual(CopyMeta.problem(c["tpl"] as! String), c["want"] as? String, c["tpl"] as! String)
        }
    }

    func testLongNamesStayUnderTheLimitAndKeepTheExtension() {
        let n = CopyMeta.name(template: String(repeating: "x", count: 400) + "{orig}", facts: .init(original: "DSC00001.ARW", captured: nil, seq: 1))
        XCTAssertLessThanOrEqual(n.utf8.count, CopyMeta.nameMaxBytes)
        XCTAssertTrue(n.hasSuffix(".ARW"))
    }

    func testCompanionsTakeThePhotosStem() {
        let m = CopyMeta.names(for: ["DSC01234.JPG", "DSC01234.xmp", "DSC01235.xmp"], photo: "DSC01234.ARW", newName: "20261028_0001_DSC01234.ARW")
        XCTAssertEqual(m, ["DSC01234.ARW": "20261028_0001_DSC01234.ARW", "DSC01234.JPG": "20261028_0001_DSC01234.JPG", "DSC01234.xmp": "20261028_0001_DSC01234.xmp"])
    }

    func testPrefsFromThePage() {
        let s = CopyMeta.Settings(prefs: ["copyTpl": "{date}_{seq}_{orig}", "copyBy": "Ana Ruiz", "copyRights": "© 2026 Ana Ruiz", "copyEmail": "ana@example.com", "copyPhone": 3])
        XCTAssertEqual(s.template, "{date}_{seq}_{orig}"); XCTAssertEqual(s.creator, "Ana Ruiz"); XCTAssertEqual(s.phone, "")
        XCTAssertEqual(CopyMeta.Settings(prefs: [:]).template, "{orig}")
        XCTAssertFalse(CopyMeta.Settings(prefs: [:]).credits)
    }

    private let ana = CopyMeta.Settings(creator: "Ana <Ruiz> & Co", copyright: "© 2026 Ana Ruiz", email: "ana@example.com", phone: "+1 555 0100", url: "https://ana.example")

    func testStampOnAFreshSidecar() throws {
        let x = CopyMeta.stamp(nil, ana)
        XCTAssertEqual(CopyMeta.firstItem(in: x, "dc:creator"), "Ana <Ruiz> & Co")
        XCTAssertEqual(CopyMeta.firstItem(in: x, "dc:rights"), "© 2026 Ana Ruiz")
        XCTAssertTrue(x.contains("xmpRights:Marked=\"True\""))
        XCTAssertEqual(CopyMeta.contact(in: x, "CiEmailWork"), "ana@example.com")
        XCTAssertEqual(CopyMeta.contact(in: x, "CiTelWork"), "+1 555 0100")
        XCTAssertEqual(CopyMeta.contact(in: x, "CiUrlWork"), "https://ana.example")
        try assertWellFormed(x)
    }

    func testStampKeepsLightroomsSettingsAndReplacesOnlyItsOwnFields() throws {
        let lr = try String(contentsOf: Self.fixture("lightroom-classic.xmp"), encoding: .utf8)
        let x = CopyMeta.stamp(lr, ana)
        try assertWellFormed(x)
        for keep in ["crs:Exposure2012=\"+0.35\"", "crs:Highlights2012=\"-41\"", "<rdf:li>255, 255</rdf:li>", "<rdf:li>Family</rdf:li>", "stEvt:action=\"saved\"", "xmpMM:OriginalDocumentID"] {
            XCTAssertTrue(x.contains(keep), keep)
        }
        XCTAssertEqual(CopyMeta.rating(in: x), 3); XCTAssertEqual(CopyMeta.label(in: x), "Red")
        XCTAssertEqual(CopyMeta.firstItem(in: x, "dc:creator"), "Ana <Ruiz> & Co")
        XCTAssertFalse(x.contains("Second Shooter"))
        XCTAssertEqual(x.components(separatedBy: "<dc:creator>").count, 2)
        // Stamping twice gives the same text.
        XCTAssertEqual(CopyMeta.stamp(x, ana), x)
    }

    func testStampLeavesFieldsTheOwnerDidNotSet() throws {
        let c1 = try String(contentsOf: Self.fixture("capture-one.xmp"), encoding: .utf8)
        let x = CopyMeta.stamp(c1, .init(phone: "+1 555 0100"))
        try assertWellFormed(x)
        XCTAssertEqual(CopyMeta.contact(in: x, "CiAdrCity"), "Napa")
        XCTAssertEqual(CopyMeta.contact(in: x, "CiEmailWork"), "old@example.com")
        XCTAssertEqual(CopyMeta.contact(in: x, "CiTelWork"), "+1 555 0100")
        XCTAssertEqual(CopyMeta.rating(in: x), 4); XCTAssertEqual(CopyMeta.label(in: x), "Blue")
        XCTAssertNil(CopyMeta.firstItem(in: x, "dc:rights"))
        XCTAssertEqual(CopyMeta.stamp(c1, .init()), c1)
    }

    func testStampCopyWritesBesideTheCopyWithABackup() throws {
        let lib = dir.appendingPathComponent("library/2026-10-28", isDirectory: true), card = dir.appendingPathComponent("card/DCIM/100MSDCF", isDirectory: true)
        try FileManager.default.createDirectory(at: lib, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: card, withIntermediateDirectories: true)
        let copy = lib.appendingPathComponent("20261028_0001_DSC01234.ARW")
        try Data("raw".utf8).write(to: copy)
        let lr = try String(contentsOf: Self.fixture("lightroom-classic.xmp"), encoding: .utf8)
        try Data(lr.utf8).write(to: lib.appendingPathComponent("20261028_0001_DSC01234.xmp"))
        let r = try CopyMeta.stampCopy(copy, settings: ana, sources: [dir.appendingPathComponent("card")])
        XCTAssertTrue(r.backedUp)
        let on = try String(contentsOf: lib.appendingPathComponent("20261028_0001_DSC01234.xmp"), encoding: .utf8)
        XCTAssertEqual(CopyMeta.firstItem(in: on, "dc:rights"), "© 2026 Ana Ruiz")
        XCTAssertTrue(on.contains("crs:Shadows2012=\"+28\""))
        XCTAssertEqual(try String(contentsOf: lib.appendingPathComponent("20261028_0001_DSC01234.xmp.lumina-bak"), encoding: .utf8), lr)
        XCTAssertEqual(try String(contentsOf: copy, encoding: .utf8), "raw")
    }

    func testStampCopyRefusesAnOriginal() throws {
        let src = dir.appendingPathComponent("card/DCIM/100MSDCF", isDirectory: true)
        try FileManager.default.createDirectory(at: src, withIntermediateDirectories: true)
        let original = src.appendingPathComponent("DSC01234.ARW")
        try Data("raw".utf8).write(to: original)
        XCTAssertThrowsError(try CopyMeta.stampCopy(original, settings: ana, sources: [dir.appendingPathComponent("card")])) { e in
            XCTAssertEqual((e as? SetsFileOps.SidecarError)?.reason, "an original")
        }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: src.path), ["DSC01234.ARW"])
    }

    func testReadsRatingAndLabelInBothForms() {
        XCTAssertEqual(CopyMeta.rating(in: "<rdf:Description xmp:Rating=\"-1\"/>"), -1)
        XCTAssertEqual(CopyMeta.rating(in: "<x><xmp:Rating>5</xmp:Rating></x>"), 5)
        XCTAssertNil(CopyMeta.rating(in: "<rdf:Description xmp:Rating=\"9\"/>"))
        XCTAssertEqual(CopyMeta.label(in: "<x><xmp:Label>Purple</xmp:Label></x>"), "Purple")
        XCTAssertNil(CopyMeta.label(in: "<rdf:Description xmp:Label=\"\"/>"))
    }

    private func assertWellFormed(_ x: String, file: StaticString = #filePath, line: UInt = #line) throws {
        #if canImport(FoundationXML) || os(macOS)
        let p = XMLParser(data: Data(x.utf8))
        XCTAssertTrue(p.parse(), "not well formed: \(p.parserError.map { "\($0)" } ?? "?")", file: file, line: line)
        #endif
    }
}
