import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import Vision
import XCTest
@testable import Lumina

/// `lumina.tags`: Vision's labels, face count and text for a photo's embedded preview (the ask
/// line). Only the answer's shape is checked, never which labels Vision gives; the run skips where
/// Vision can't. The rules for what is kept are LookTagsTests.
final class SetsTagsTests: XCTestCase {
    private var dir: URL!
    private var root: URL!
    private var ingest: SetsIngest!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("sets-tags-\(UUID().uuidString)", isDirectory: true)
        root = dir.appendingPathComponent("shoot", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        ingest = SetsIngest(workers: 2)
        ingest.register(root)
    }

    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir) }

    /// Sky, a hill and a sun: enough for the requests to run on.
    private func picture(w: Int = 600, h: Int = 400) -> CGImage {
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        let W = CGFloat(w), H = CGFloat(h)
        ctx.setFillColor(CGColor(red: 0.45, green: 0.70, blue: 0.95, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
        ctx.setFillColor(CGColor(red: 0.20, green: 0.55, blue: 0.25, alpha: 1)); ctx.fillEllipse(in: CGRect(x: -0.2 * W, y: -0.55 * H, width: 0.9 * W, height: H))
        ctx.setFillColor(CGColor(red: 1, green: 0.9, blue: 0.5, alpha: 1)); ctx.fillEllipse(in: CGRect(x: 0.7 * W, y: 0.65 * H, width: 0.12 * W, height: 0.18 * H))
        return ctx.makeImage()!
    }

    private func put(_ name: String, _ image: CGImage) throws -> SetsIngest.Preview {
        let data = NSMutableData()
        let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        CGImageDestinationFinalize(dest)
        try (Data(count: 64) + (data as Data)).write(to: root.appendingPathComponent(name))
        return SetsIngest.Preview(rel: "shoot/\(name)", offset: 64, length: data.length, orientation: 1)
    }

    func testTheRevisionsArePinned() {
        XCTAssertEqual(SetsTags.classifyRevision, VNClassifyImageRequestRevision2)
        XCTAssertEqual(SetsTags.facesRevision, VNDetectFaceRectanglesRequestRevision3)
        XCTAssertEqual(SetsTags.textRevision, VNRecognizeTextRequestRevision3)
        XCTAssertEqual(SetsTags.pixels, 1024)
    }

    func testAPhotoThatCannotBeReadAnswersNull() async throws {
        let tags = SetsTags(ingest: ingest)
        let missing = SetsIngest.Preview(rel: "shoot/NONE.ARW", offset: 64, length: 1000, orientation: 1)
        let elsewhere = SetsIngest.Preview(rel: "other/DSC1.ARW", offset: 64, length: 1000, orientation: 1)
        try (Data(count: 64) + Data(repeating: 7, count: 500)).write(to: root.appendingPathComponent("JUNK.ARW"))
        let junk = SetsIngest.Preview(rel: "shoot/JUNK.ARW", offset: 64, length: 500, orientation: 1)
        let out = await tags.answer([missing, elsewhere, junk])
        XCTAssertEqual(Set(out.keys), ["shoot/NONE.ARW", "other/DSC1.ARW", "shoot/JUNK.ARW"])
        XCTAssertTrue(out.values.allSatisfy { $0 is NSNull }, "no file, not an opened folder, not a JPEG: null each")
        XCTAssertEqual(tags.count, 0, "nothing is kept for a photo that was not tagged")
        let none = await tags.answer([])
        XCTAssertTrue(none.isEmpty)
    }

    func testAPreviewIsTaggedOnceAndTheAnswerHasItsShape() async throws {
        try XCTSkipIf(SetsTags.tags(picture()) == nil, "Vision runs none of the requests on this machine: the tags themselves are not checked here")
        let tags = SetsTags(ingest: ingest)
        let p = try put("DSC1.ARW", picture())
        let out = await tags.answer([p, p])
        let one = try XCTUnwrap(out["shoot/DSC1.ARW"] as? [String: Any])
        XCTAssertEqual(Set(one.keys), ["labels", "faces", "text", "sure"])
        let labels = try XCTUnwrap(one["labels"] as? [String]), words = try XCTUnwrap(one["text"] as? [String]), faces = try XCTUnwrap(one["faces"] as? Int)
        XCTAssertLessThanOrEqual(labels.count, LookTags.maxLabels)
        XCTAssertLessThanOrEqual(words.count, LookTags.maxWords)
        XCTAssertGreaterThanOrEqual(faces, 0)
        XCTAssertTrue(labels.allSatisfy { !$0.isEmpty && $0 == $0.lowercased() && !$0.contains("_") }, "\(labels)")
        XCTAssertTrue(words.allSatisfy { $0 == $0.lowercased() && $0.filter(\.isLetter).count >= LookTags.minLetters }, "\(words)")
        XCTAssertTrue(JSONSerialization.isValidJSONObject(out), "the answer goes to the page as JSON")
        XCTAssertEqual(tags.measured, 1, "asked twice, tagged once")
        XCTAssertEqual(tags.count, 1)
        let first = await tags.tags(p)
        let again = await tags.tags(p)
        XCTAssertEqual(first, again)
        XCTAssertEqual(tags.measured, 1, "the second answer comes from the cache")
    }

    func testAPulledCardStopsTheTagging() async throws {
        let tags = SetsTags(ingest: ingest)
        let p = try put("DSC2.ARW", picture())
        _ = ingest.markGone(volume: dir)
        let t = await tags.tags(p)
        XCTAssertNil(t)
        XCTAssertEqual(tags.measured, 0)
    }
}
