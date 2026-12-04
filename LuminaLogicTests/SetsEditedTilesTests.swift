import CoreImage
import XCTest
@testable import Lumina

/// Sort's edited tiles (SetsEditedTiles): the look on the embedded JPEG at the tile's size, rendered once and then read back
/// from the shoot's folder; another look, size or rules file is another tile.
final class SetsEditedTilesTests: XCTestCase {
    func testRendersOnceThenFromTheShootFolder() throws {
        let rules = try LookTestRules.load(), tiles = try SetsEditedTiles(rules: rules), pipe = try LookPipeline(rules: rules)
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("edited-tiles-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let jpeg = try pipe.jpeg(pipe.ramp(steps: 64, columnWidth: 4, height: 128).image)      // 256 × 128
        let prefix = Data(repeating: 0x42, count: 4096), file = dir.appendingPathComponent("DSC00001.ARW")
        try (prefix + jpeg + Data(repeating: 0, count: 100)).write(to: file)
        let preview = LookBases.PreviewFallback(offset: prefix.count, length: jpeg.count, orientation: 1)
        let kept = dir.appendingPathComponent("shoot/edited", isDirectory: true)

        func tile(_ look: String, _ px: Int) throws -> Data {
            let done = expectation(description: look); var out: Result<Data, Error>?
            tiles.tile(url: file, rel: "shoot/DSC00001.ARW", look: look, px: px, preview: preview, dir: kept, masks: nil, cancelled: { false }) { out = $0; done.fulfill() }
            wait(for: [done], timeout: 20)
            return try XCTUnwrap(out).get()
        }
        let a = try tile("ev:+1.00", 128)
        XCTAssertEqual(tiles.stats.rendered, 1)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: kept.path).count, 1, "kept in the shoot's edited/ folder")
        let b = try tile("ev:+1.00", 128)
        XCTAssertEqual(b, a, "the same look and size: the kept JPEG")
        XCTAssertEqual(tiles.stats.rendered, 1); XCTAssertEqual(tiles.stats.fromDisk, 1)
        _ = try tile("ev:-1.00", 128)
        XCTAssertEqual(tiles.stats.rendered, 2, "another look renders")
        XCTAssertNotEqual(tiles.key(rel: "r", look: "ev:+1.00", px: 128), tiles.key(rel: "r", look: "ev:+1.00", px: 720))
        // The look is on the picture: brighter than the same tile with no exposure.
        let flat = try tile("ev:0", 128)
        func mean(_ d: Data) -> Double {
            let img = CIImage(data: d)!, ctx = CIContext(), avg = img.applyingFilter("CIAreaAverage", parameters: [kCIInputExtentKey: CIVector(cgRect: img.extent)])
            var px = [UInt8](repeating: 0, count: 4)
            ctx.render(avg, toBitmap: &px, rowBytes: 4, bounds: CGRect(x: 0, y: 0, width: 1, height: 1), format: .RGBA8, colorSpace: nil)
            return Double(px[0]) + Double(px[1]) + Double(px[2])
        }
        XCTAssertGreaterThan(mean(a), mean(flat) + 20, "ev:+1 is brighter than ev:0")
        // A tile the page stopped loading is not rendered.
        let skipped = expectation(description: "skipped"); skipped.isInverted = true
        tiles.tile(url: file, rel: "shoot/DSC00001.ARW", look: "ev:+0.30", px: 128, preview: preview, dir: kept, masks: nil, cancelled: { true }) { _ in skipped.fulfill() }
        wait(for: [skipped], timeout: 2)
        XCTAssertEqual(tiles.stats.skipped, 1)
    }
}
