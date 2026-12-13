import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import Lumina

/// An iPhone's HEIC is a photo (2026-12-12): listed beside RAWs, read by the page as a JPEG with its EXIF, shown upright,
/// and never changed. One with a RAW of the same name is that RAW's copy.
final class SetsIngestHEICTests: XCTestCase {
    private var dir: URL!
    private var root: URL!
    private let fm = FileManager.default

    override func setUpWithError() throws {
        dir = fm.temporaryDirectory.appendingPathComponent("sets-ingest-heic-\(UUID().uuidString)", isDirectory: true)
        root = dir.appendingPathComponent("shoot", isDirectory: true)
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws { try? fm.removeItem(at: dir) }

    /// 1200 × 800 as stored: red on the left, blue on the right.
    private func heic(_ name: String, orientation: Int) throws -> URL {
        let c = CGContext(data: nil, width: 1200, height: 800, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.displayP3)!,
                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        c.setFillColor(CGColor(red: 1, green: 0, blue: 0, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: 600, height: 800))
        c.setFillColor(CGColor(red: 0, green: 0, blue: 1, alpha: 1)); c.fill(CGRect(x: 600, y: 0, width: 600, height: 800))
        let url = root.appendingPathComponent(name)
        let d = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, UTType.heic.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(d, c.makeImage()!, [
            kCGImagePropertyOrientation: orientation,
            kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFMake: "Apple", kCGImagePropertyTIFFModel: "iPhone 16 Pro"],
            kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2026:12:01 18:04:05", kCGImagePropertyExifISOSpeedRatings: [80], kCGImagePropertyExifExposureTime: 0.01],
        ] as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(d))
        return url
    }

    func testAHeicAloneIsAPhotoAndOneBesideARawIsItsCopy() throws {
        _ = try heic("IMG_1.HEIC", orientation: 1)
        try Data([1]).write(to: root.appendingPathComponent("IMG_2.DNG"))
        try Data([1]).write(to: root.appendingPathComponent("img_2.heic"))
        try Data([1]).write(to: root.appendingPathComponent("DSC1.HIF"))
        try Data([1]).write(to: root.appendingPathComponent("c.jpg"))
        let l = SetsIngest.list(root)
        XCTAssertEqual(Set(l.files.map(\.rel)), ["shoot/IMG_1.HEIC", "shoot/IMG_2.DNG", "shoot/DSC1.HIF"])
        XCTAssertEqual(Set(l.others), ["shoot/img_2.heic", "shoot/c.jpg"])
    }

    func testThePageGetsAJpegWithItsExifAndTheLargeViewIsUpright() throws {
        let url = try heic("IMG_1.HEIC", orientation: 6), before = try Data(contentsOf: url)
        let ingest = SetsIngest()
        ingest.register(root)
        let head = try ingest.head("shoot/IMG_1.HEIC")
        XCTAssertEqual(Array(head.prefix(2)), [0xFF, 0xD8])
        XCTAssertLessThanOrEqual(head.count, SetsIngest.headBytes)
        XCTAssertNotNil(head.range(of: Data("2026:12:01 18:04:05".utf8)), "when it was taken is in the first bytes")
        XCTAssertNotNil(head.range(of: Data("iPhone 16 Pro".utf8)))
        let p = SetsIngest.Preview(rel: "shoot/IMG_1.HEIC", offset: 0, length: before.count, orientation: 6)
        let big = try XCTUnwrap(CGImageSourceCreateWithData(try ingest.preview(p) as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) })
        XCTAssertEqual([big.width, big.height], [800, 1200], "turned once, not twice")
        let small = try XCTUnwrap(CGImageSourceCreateWithData(try ingest.thumb(p, small: false) as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) })
        XCTAssertLessThan(small.width, small.height)
        XCTAssertEqual(try Data(contentsOf: url), before, "the file is only read")
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: root.path), ["IMG_1.HEIC"], "nothing is written beside it")
    }

    func testOneThatDoesNotDecodeSaysSo() throws {
        try Data(repeating: 7, count: 4000).write(to: root.appendingPathComponent("bad.heic"))
        let ingest = SetsIngest()
        ingest.register(root)
        XCTAssertThrowsError(try ingest.head("shoot/bad.heic"))
    }
}
