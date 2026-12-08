import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import Lumina

/// The native reader behind the page's folder open: what it lists, what it reads, what it refuses,
/// and that a pulled card stops it.
final class SetsIngestTests: XCTestCase {
    private var dir: URL!
    private var root: URL!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("sets-ingest-\(UUID().uuidString)", isDirectory: true)
        root = dir.appendingPathComponent("shoot", isDirectory: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("100MSDCF"), withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir) }

    private func put(_ rel: String, _ data: Data) throws {
        let url = root.appendingPathComponent(rel)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: url)
    }

    /// A small JPEG, `w`×`h`, left half black and right half white (so a quarter turn is visible).
    private func jpeg(_ w: Int, _ h: Int) -> Data {
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(CGColor(gray: 1, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.setFillColor(CGColor(gray: 0, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: w / 2, height: h))
        let data = NSMutableData()
        let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
        CGImageDestinationFinalize(dest)
        return data as Data
    }

    private func size(_ jpeg: Data) -> (Int, Int) {
        let src = CGImageSourceCreateWithData(jpeg as CFData, nil)!
        let img = CGImageSourceCreateImageAtIndex(src, 0, nil)!
        return (img.width, img.height)
    }

    func testASourceAddedToTheShootAnswersUnderIt() throws {
        try put("100MSDCF/DSC0001.ARW", Data("first".utf8))
        let other = dir.appendingPathComponent("RAWS", isDirectory: true), twin = dir.appendingPathComponent("b/RAWS", isDirectory: true)
        for (d, text) in [(other, "second"), (twin, "third")] {
            try FileManager.default.createDirectory(at: d.appendingPathComponent("day"), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: d.appendingPathComponent("day/DSC0001.ARW"))
        }
        let ingest = SetsIngest()
        ingest.register(root)
        XCTAssertEqual(ingest.resolve("shoot/+RAWS/day/DSC0001.ARW")?.path, root.appendingPathComponent("+RAWS/day/DSC0001.ARW").standardizedFileURL.path, "before it is added: a path of the shoot's own folder")
        XCTAssertEqual(ingest.mount(other, under: "shoot"), "+RAWS")
        XCTAssertEqual(ingest.mount(other, under: "shoot"), "+RAWS", "the same folder again keeps its name")
        XCTAssertEqual(ingest.mount(twin, under: "shoot"), "+RAWS 2", "another folder of that name gets its own")
        XCTAssertEqual(ingest.resolve("shoot/+RAWS/day/DSC0001.ARW")?.path, other.appendingPathComponent("day/DSC0001.ARW").standardizedFileURL.path)
        XCTAssertEqual(ingest.resolve("shoot/+RAWS 2/day/DSC0001.ARW")?.path, twin.appendingPathComponent("day/DSC0001.ARW").standardizedFileURL.path)
        XCTAssertEqual(ingest.resolve("shoot/100MSDCF/DSC0001.ARW")?.path, root.appendingPathComponent("100MSDCF/DSC0001.ARW").standardizedFileURL.path, "the shoot's own files as before")
        XCTAssertNil(ingest.resolve("shoot/+RAWS/../../shoot/100MSDCF/DSC0001.ARW"), "no way out of the added folder")
        XCTAssertEqual(ingest.resolve("shoot/+NOPE/day/DSC0001.ARW")?.path, root.appendingPathComponent("+NOPE/day/DSC0001.ARW").standardizedFileURL.path, "a name that was not added stays inside the shoot")
        XCTAssertEqual(ingest.mounted(root: "shoot", rel: "+RAWS/day/DSC0001.xmp")?.rel, "day/DSC0001.xmp")
        XCTAssertNil(ingest.mounted(root: "shoot", rel: "100MSDCF/DSC0001.xmp"))
        ingest.unmount(under: "shoot")
        XCTAssertEqual(ingest.resolve("shoot/+RAWS/day/DSC0001.ARW")?.path, root.appendingPathComponent("+RAWS/day/DSC0001.ARW").standardizedFileURL.path, "let go when another shoot opens")
    }

    func testListingIsRecursiveSkipsHiddenAndStubsAndReadsSidecars() throws {
        try put("100MSDCF/DSC00001.ARW", Data(count: 10))
        try put("100MSDCF/DSC00002.arw", Data(count: 20))
        try put("100MSDCF/DSC00001.xmp", Data("<x:xmpmeta/>".utf8))
        try put("100MSDCF/._DSC00001.ARW", Data(count: 4))
        try put("100MSDCF/.DS_Store", Data(count: 4))
        try put("100MSDCF/IMG_0001.CR3", Data(count: 4))
        let l = SetsIngest.list(root)
        XCTAssertEqual(l.name, "shoot")
        XCTAssertEqual(l.files.map(\.rel).sorted(), ["shoot/100MSDCF/DSC00001.ARW", "shoot/100MSDCF/DSC00002.arw"])
        XCTAssertEqual(l.files.first { $0.rel.hasSuffix("2.arw") }?.size, 20)
        XCTAssertEqual(l.xmp.map(\.rel), ["shoot/100MSDCF/DSC00001.xmp"])
        XCTAssertEqual(l.xmp.first?.text, "<x:xmpmeta/>")
    }

    func testHeadIsTheFirst256KBAndShortFilesComeBackWhole() throws {
        let big = Data((0..<400_000).map { UInt8($0 % 251) })
        try put("100MSDCF/BIG.ARW", big)
        try put("100MSDCF/SMALL.ARW", Data([1, 2, 3]))
        let ingest = SetsIngest(workers: 2, held: true)
        ingest.register(root)
        XCTAssertEqual(try ingest.head("shoot/100MSDCF/BIG.ARW"), big.prefix(SetsIngest.headBytes))
        XCTAssertEqual(try ingest.head("shoot/100MSDCF/SMALL.ARW"), Data([1, 2, 3]))
        XCTAssertEqual(ingest.snapshot.bytesRead, Int64(SetsIngest.headBytes + 3), "only the heads were read")
    }

    func testPreviewIsReadByByteRangeAndTurnedUpright() throws {
        let jpg = jpeg(64, 32)
        var raw = Data(count: 1000); raw.append(jpg); raw.append(Data(count: 5000))
        try put("100MSDCF/DSC00001.ARW", raw)
        let ingest = SetsIngest(workers: 2, held: true)
        ingest.register(root)
        let as1 = try ingest.preview(.init(rel: "shoot/100MSDCF/DSC00001.ARW", offset: 1000, length: jpg.count, orientation: 1))
        XCTAssertEqual(as1, jpg, "orientation 1: the embedded bytes as stored")
        let as6 = try ingest.preview(.init(rel: "shoot/100MSDCF/DSC00001.ARW", offset: 1000, length: jpg.count, orientation: 6))
        XCTAssertTrue(size(as6) == (32, 64), "orientation 6 comes back portrait")
        // Asking again is a cache hit, not another read.
        let before = ingest.snapshot.bytesRead
        _ = try ingest.preview(.init(rel: "shoot/100MSDCF/DSC00001.ARW", offset: 1000, length: jpg.count, orientation: 6))
        XCTAssertEqual(ingest.snapshot.bytesRead, before)
    }

    func testAPreviewThatStartsInsideTheHeadIsNotReadFromTheCardTwice() throws {
        // A Sony ARW: the preview starts at about 130 KB, so the 256 KB head already holds its start.
        let raw = Data((0..<600_000).map { UInt8(($0 &* 31 &+ $0 / 7) % 251) })
        try put("100MSDCF/DSC00001.ARW", raw)
        let rel = "shoot/100MSDCF/DSC00001.ARW", head = SetsIngest.headBytes
        let ingest = SetsIngest(workers: 2, held: true)
        ingest.register(root)
        _ = try ingest.head(rel)
        let pv = try ingest.preview(.init(rel: rel, offset: 130_000, length: 400_000, orientation: 1))
        XCTAssertEqual(pv, raw.subdata(in: 130_000..<530_000), "the same bytes as one read of the range")
        XCTAssertEqual(ingest.snapshot.bytesRead, 530_000, "the file's first 530 KB, each byte once")
        XCTAssertEqual(ingest.snapshot.bytesFromHead, Int64(head - 130_000))
        // A preview that lies wholly inside the head costs no read at all.
        let before = ingest.snapshot.bytesRead
        XCTAssertEqual(try ingest.preview(.init(rel: rel, offset: 1000, length: 5000, orientation: 1)), raw.subdata(in: 1000..<6000))
        XCTAssertEqual(ingest.snapshot.bytesRead, before)
        // Without its head (another card under the same folder name, or long after the read): the whole range.
        ingest.register(root)
        XCTAssertEqual(try ingest.preview(.init(rel: rel, offset: 140_000, length: 300_000, orientation: 1)), raw.subdata(in: 140_000..<440_000))
        XCTAssertEqual(ingest.snapshot.bytesRead, before + 300_000)
    }

    func testAPreviewInsideTheHeadOfAPulledCardIsRefused() throws {
        try put("100MSDCF/DSC00001.ARW", Data(count: 300_000))
        let rel = "shoot/100MSDCF/DSC00001.ARW"
        let ingest = SetsIngest(workers: 1, held: true)
        ingest.register(root)
        _ = try ingest.head(rel)
        XCTAssertFalse(ingest.markGone(volume: dir).isEmpty)
        XCTAssertThrowsError(try ingest.preview(.init(rel: rel, offset: 1000, length: 5000, orientation: 1)))
    }

    func testThumbCoversTheLargestRetinaTileUprightAndIsNeverUpscaled() throws {
        let big = jpeg(1616, 1080), small = jpeg(640, 427)
        var raw = Data(count: 1000); raw.append(big); raw.append(small); raw.append(Data(count: 5000))
        try put("100MSDCF/DSC00001.ARW", raw)
        let ingest = SetsIngest(workers: 2, held: true)
        ingest.register(root)
        let rel = "shoot/100MSDCF/DSC00001.ARW"
        // The page reads the preview as stored first; the thumbnail then comes from the cache.
        _ = try ingest.preview(.init(rel: rel, offset: 1000, length: big.count, orientation: 1))
        let before = ingest.snapshot.bytesRead
        let t1 = try ingest.thumb(.init(rel: rel, offset: 1000, length: big.count, orientation: 1))
        XCTAssertEqual(ingest.snapshot.bytesRead, before, "no second read off the card")
        XCTAssertTrue(size(t1).0 == 720 && (480...482).contains(size(t1).1), "landscape covers 720 × 480: \(size(t1))")
        let t6 = try ingest.thumb(.init(rel: rel, offset: 1000, length: big.count, orientation: 6))
        XCTAssertTrue((320...322).contains(size(t6).0) && size(t6).1 == 480, "portrait fits 480 high, upright: \(size(t6))")
        let ts = try ingest.thumb(.init(rel: rel, offset: 1000 + big.count, length: small.count, orientation: 1))
        XCTAssertTrue(size(ts) == (640, 427), "a small preview is kept at its size: \(size(ts))")
        XCTAssertEqual(ingest.snapshot.thumbs, 3)
    }

    func testTheSmallTierCoversA180PxRetinaTileFromTheSameCachedBytes() throws {
        let big = jpeg(1616, 1080)
        var raw = Data(count: 1000); raw.append(big); raw.append(Data(count: 5000))
        try put("100MSDCF/DSC00002.ARW", raw)
        let ingest = SetsIngest(workers: 2, held: true)
        ingest.register(root)
        let rel = "shoot/100MSDCF/DSC00002.ARW"
        let large = try ingest.thumb(.init(rel: rel, offset: 1000, length: big.count, orientation: 1))
        let before = ingest.snapshot.bytesRead
        let t1 = try ingest.thumb(.init(rel: rel, offset: 1000, length: big.count, orientation: 1), small: true)
        XCTAssertEqual(ingest.snapshot.bytesRead, before, "the small tier reads nothing more")
        XCTAssertTrue(size(t1).0 == 360 && (240...241).contains(size(t1).1), "landscape covers 360 × 240: \(size(t1))")
        XCTAssertLessThan(t1.count, large.count)
        let t6 = try ingest.thumb(.init(rel: rel, offset: 1000, length: big.count, orientation: 6), small: true)
        XCTAssertTrue((160...161).contains(size(t6).0) && size(t6).1 == 240, "portrait fits 240 high, upright: \(size(t6))")
    }

    func testAPreviewPastTheEndOfTheFileIsRefused() throws {
        try put("100MSDCF/CUT.ARW", Data(count: 4096))
        let ingest = SetsIngest(workers: 1, held: true)
        ingest.register(root)
        XCTAssertThrowsError(try ingest.preview(.init(rel: "shoot/100MSDCF/CUT.ARW", offset: 3000, length: 5000, orientation: 1)))
    }

    func testPathsOutsideAnOpenedFolderAreRefused() throws {
        try Data("secret".utf8).write(to: dir.appendingPathComponent("outside.ARW"))
        let ingest = SetsIngest(workers: 1, held: true)
        ingest.register(root)
        XCTAssertNil(ingest.resolve("shoot/../outside.ARW"))
        XCTAssertNil(ingest.resolve("other/DSC00001.ARW"))
        XCTAssertThrowsError(try ingest.head("shoot/../outside.ARW"))
    }

    /// A file that was renamed or deleted still resolves (so an export can say what happened),
    /// even under /private/tmp where its existing folder's path loses the /private prefix.
    func testAMissingFileStillResolvesInsideItsFolder() throws {
        let ingest = SetsIngest(workers: 1, held: true)
        ingest.register(root)
        XCTAssertNotNil(ingest.resolve("shoot/100MSDCF/GONE.ARW"))
        XCTAssertNil(ingest.resolve("shoot/100MSDCF/../../GONE.ARW"))
    }

    func testAPulledCardStopsEveryReadWithoutOpeningFiles() throws {
        try put("100MSDCF/DSC00001.ARW", Data(count: 1000))
        let ingest = SetsIngest(workers: 1, held: true)
        ingest.register(root)
        XCTAssertEqual(ingest.markGone(volume: dir), ["shoot"])
        XCTAssertThrowsError(try ingest.head("shoot/100MSDCF/DSC00001.ARW")) { e in
            XCTAssertEqual((e as? SetsIngest.Failure)?.kind, .gone)
        }
        XCTAssertEqual(ingest.snapshot.opensAfterGone, 0)
        XCTAssertEqual(ingest.snapshot.bytesRead, 0)
        // Same card back at the same place: its folder reads again.
        XCTAssertEqual(ingest.revive(volume: dir), ["shoot"])
        XCTAssertEqual(try ingest.head("shoot/100MSDCF/DSC00001.ARW").count, 1000)
    }

    func testAFolderThatVanishesMidReadIsReportedGone() throws {
        try put("100MSDCF/DSC00001.ARW", Data(count: 1000))
        let ingest = SetsIngest(workers: 1, held: true)
        ingest.register(root)
        try FileManager.default.removeItem(at: root)
        XCTAssertThrowsError(try ingest.head("shoot/100MSDCF/DSC00001.ARW")) { e in
            XCTAssertEqual((e as? SetsIngest.Failure)?.kind, .gone)
        }
        XCTAssertEqual(ingest.snapshot.gone, ["shoot"])
    }

    func testPrivatePrefixDoesNotHideAVolume() {
        XCTAssertEqual(SetsIngest.plainPath(URL(fileURLWithPath: "/private/tmp/x/LTCARD")), "/tmp/x/LTCARD")
        XCTAssertEqual(SetsIngest.plainPath(URL(fileURLWithPath: "/Volumes/Untitled/")), "/Volumes/Untitled")
    }
}
