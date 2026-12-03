import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import Lumina

/// `lumina.faces`: Vision's face rectangles and capture quality on a photo's embedded preview, for
/// the burst pass's close-ups. The fixture is a JPEG drawn at setup (a person emoji on a grey
/// ground, which Vision reads as one face), stored as a stand-in ARW's preview; no photo of anyone
/// is in the repo. The tests that need Vision skip where it finds nothing.
final class SetsFacesTests: XCTestCase {
    private var dir: URL!
    private var root: URL!
    private var ingest: SetsIngest!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("sets-faces-\(UUID().uuidString)", isDirectory: true)
        root = dir.appendingPathComponent("shoot", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        ingest = SetsIngest(workers: 2)
        ingest.register(root)
    }

    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir) }

    // MARK: Fixtures

    /// 800 × 600: a grey ground and, when `face`, a person emoji 300 pt high, its left edge at x 200.
    private func picture(face: Bool) -> CGImage {
        let w = 800, h = 600
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(CGColor(red: 0.3, green: 0.35, blue: 0.4, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        if face {
            let font = CTFontCreateWithName("Apple Color Emoji" as CFString, 300, nil)
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: "🧑", attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font]))
            ctx.textPosition = CGPoint(x: 200, y: 150)
            CTLineDraw(line, ctx)
        }
        return ctx.makeImage()!
    }

    private func jpeg(_ image: CGImage) -> Data {
        let data = NSMutableData()
        let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        CGImageDestinationFinalize(dest)
        return data as Data
    }

    /// A stand-in ARW: 64 bytes, then the preview. Returns where the preview is.
    private func put(_ name: String, _ image: CGImage) throws -> SetsIngest.Preview {
        let j = jpeg(image)
        try (Data(count: 64) + j).write(to: root.appendingPathComponent(name))
        return SetsIngest.Preview(rel: "shoot/\(name)", offset: 64, length: j.count, orientation: 1)
    }

    private func needVision() throws {
        try XCTSkipIf((SetsFaces.find(jpeg: jpeg(picture(face: true))) ?? []).isEmpty, "Vision finds no face in the fixture on this machine")
    }

    // MARK: No Vision needed

    func testWhatIsKeptReadsBackAndAnotherVersionDoesNot() throws {
        let f = SetsFaces.Face(box: [0.1, 0.2, 0.3, 0.4], quality: 0.5, roll: 0, yaw: -10)
        let kept = SetsFaces.Kept(photos: [.init(p: "shoot/DSC1.ARW", o: 64, l: 100, r: 1, f: [f]), .init(p: "shoot/DSC2.ARW", o: 64, l: 90, r: 6, f: [])])
        let data = try JSONEncoder().encode(kept)
        let back = try XCTUnwrap(SetsFaces.Kept.decode(data))
        XCTAssertEqual(back.photos.count, 2)
        XCTAssertEqual(back.photos[0].f, [f])
        XCTAssertEqual(back.photos[1].f, [], "a photo with no face is kept as measured, so it is not measured again")
        var old = kept; old.v = SetsFaces.version + 1
        XCTAssertNil(SetsFaces.Kept.decode(try JSONEncoder().encode(old)), "another version's file is measured again")
        XCTAssertNil(SetsFaces.Kept.decode(Data("{}".utf8)))
    }

    func testAFaceIsBoxAndNumbersOnly() {
        let d = SetsFaces.Face(box: [0.1, 0.2, 0.3, 0.4], quality: 0.62, roll: nil, yaw: nil).dictionary
        XCTAssertEqual(Set(d.keys), ["box", "quality"], "absent numbers stay absent, never 0")
        XCTAssertEqual(d["box"] as? [Double], [0.1, 0.2, 0.3, 0.4])
    }

    func testSeededFacesAnswerWithoutMeasuring() async throws {
        let faces = SetsFaces(ingest: ingest)
        let p = SetsIngest.Preview(rel: "shoot/GONE.ARW", offset: 64, length: 100, orientation: 1)
        faces.seed(SetsFaces.Kept(photos: [.init(p: p.rel, o: p.offset, l: p.length, r: p.orientation, f: [SetsFaces.Face(box: [0, 0, 0.5, 0.5], quality: 0.4)])]))
        let got = await faces.faces(p)
        XCTAssertEqual(got?.first?.quality, 0.4, "a burst seen once opens from faces.json, even with the file gone")
        XCTAssertEqual(faces.measured, 0)
        faces.clear()
        XCTAssertEqual(faces.count, 0)
    }

    func testAPhotoThatCannotBeReadHasNoFaces() async throws {
        let faces = SetsFaces(ingest: ingest)
        let a = await faces.faces(SetsIngest.Preview(rel: "shoot/NOPE.ARW", offset: 64, length: 100, orientation: 1))
        XCTAssertNil(a, "a file that isn't there")
        let b = await faces.faces(SetsIngest.Preview(rel: "elsewhere/DSC1.ARW", offset: 64, length: 100, orientation: 1))
        XCTAssertNil(b, "a folder that was never opened")
        XCTAssertEqual(faces.count, 0)
    }

    // MARK: Vision, on the fixture JPEG

    func testTheFixtureHasOneFaceWhereItWasDrawn() throws {
        try needVision()
        let found = try XCTUnwrap(SetsFaces.find(jpeg: jpeg(picture(face: true))))
        XCTAssertEqual(found.count, 1)
        let f = found[0]
        XCTAssertEqual(f.box.count, 4)
        // The emoji sits from x 200 to about 500 of 800, its face in the upper part of the glyph: a box inside that band,
        // measured from the top left.
        XCTAssertGreaterThan(f.box[0], 0.2); XCTAssertLessThan(f.box[0] + f.box[2], 0.65)
        XCTAssertGreaterThan(f.box[1], 0.05); XCTAssertLessThan(f.box[1] + f.box[3], 0.95)
        let q = try XCTUnwrap(f.quality, "capture quality on the face the rectangles found")
        XCTAssertGreaterThanOrEqual(q, 0); XCTAssertLessThanOrEqual(q, 1)
    }

    func testAPictureWithNoFaceIsAnEmptyList() throws {
        try needVision()
        XCTAssertEqual(SetsFaces.find(jpeg: jpeg(picture(face: false))), [])
    }

    func testOneMeasurePerPhotoThroughThePreview() async throws {
        try needVision()
        let faces = SetsFaces(ingest: ingest)
        let p = try put("DSC1.ARW", picture(face: true))
        async let a = faces.faces(p), b = faces.faces(p)
        let (x, y) = await (a, b)
        XCTAssertEqual(x?.count, 1); XCTAssertEqual(x, y)
        let again = await faces.faces(p)
        XCTAssertEqual(again, x)
        XCTAssertEqual(faces.measured, 1, "two asks at once and one after: one measure")
        XCTAssertEqual(faces.kept().photos.map(\.p), ["shoot/DSC1.ARW"])
    }

    func testAPulledCardStopsTheMeasure() async throws {
        let faces = SetsFaces(ingest: ingest)
        let p = try put("DSC1.ARW", picture(face: true))
        ingest.markGone(volume: dir)
        let got = await faces.faces(p)
        XCTAssertNil(got)
        XCTAssertEqual(ingest.snapshot.opensAfterGone, 0, "nothing is opened on a card that is out")
    }
}
