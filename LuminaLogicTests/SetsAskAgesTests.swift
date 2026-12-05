import CoreGraphics
import ImageIO
import XCTest
@testable import Lumina

#if DEBUG
/// Each face's age for asks that name people by age (SetsAskAges): the crop around a face box, the model's answer read
/// back, six faces or more to a request with a photo's faces kept together, a photo with no faces done at once, the
/// numbers kept with the shoot and read again. The model is stood in for by `ask`; previews are small JPEGs in a temp folder.
final class SetsAskAgesTests: XCTestCase {
    private var dir: URL!
    private var ingest: SetsIngest!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("askages-\(UUID().uuidString)/Shoot", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        ingest = SetsIngest(workers: 1, held: true)
        ingest.register(dir)
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir.deletingLastPathComponent()) }

    private func jpeg(_ w: Int = 600, _ h: Int = 400) -> Data {
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.setFillColor(CGColor(red: 0.6, green: 0.4, blue: 0.3, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        let out = NSMutableData(), d = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil)!
        CGImageDestinationAddImage(d, ctx.makeImage()!, nil); CGImageDestinationFinalize(d); return out as Data
    }

    private func photos(_ n: Int) throws -> [SetsIngest.Preview] {
        let j = jpeg()
        return try (0..<n).map { i in
            let name = "DSC0\(1001 + i).ARW"
            try (Data(count: 8) + j).write(to: dir.appendingPathComponent(name))
            return SetsIngest.Preview(rel: "Shoot/\(name)", offset: 8, length: j.count, orientation: 1)
        }
    }

    func testTheAnswerIsReadBackInOrder() {
        let a = SetsAskAges.parse("Here: [{\"i\":2,\"age\":61,\"sure\":0.9},{\"i\":1,\"age\":33.6,\"sure\":2},{\"i\":3,\"age\":140}]", count: 3)
        XCTAssertEqual(a?.count, 3)
        XCTAssertEqual(a?[0]?.0, 34); XCTAssertEqual(a?[0]?.1, 1)     // rounded; sure clamped
        XCTAssertEqual(a?[1]?.0, 61); XCTAssertEqual(a?[1]?.1, 0.9)
        XCTAssertNil(a?[2] ?? nil)                                     // an age no person has is none
        XCTAssertNil(SetsAskAges.parse("no list here", count: 2))
        XCTAssertEqual(SetsAskAges.parse("[{\"age\":40}]", count: 1)?[0]?.1, 0.5)   // no i: in order; no sure: 0.5
    }

    func testTheCropIsASquareAroundTheHeadInsideTheFrame() {
        let r = SetsAskAges.cropRect([0.4, 0.2, 0.1, 0.15], w: 1000, h: 600)!
        XCTAssertEqual(r.width, r.height, accuracy: 1)
        XCTAssertEqual(r.width, 180, accuracy: 2)                      // 1.8 × the long side (0.1 × 1000 = 100 px)
        XCTAssertEqual(r.midX, 450, accuracy: 2); XCTAssertEqual(r.midY, 165, accuracy: 2)
        let edge = SetsAskAges.cropRect([0.95, 0.9, 0.05, 0.1], w: 1000, h: 600)!
        XCTAssertLessThanOrEqual(edge.maxX, 1000); XCTAssertLessThanOrEqual(edge.maxY, 600)
        XCTAssertNil(SetsAskAges.cropRect([0.1, 0.1, 0, 0.1], w: 100, h: 100))
        XCTAssertEqual(SetsAskAges.crops(jpeg: jpeg(), boxes: [[0.4, 0.2, 0.1, 0.15], [0.1, 0.1, 0.2, 0.2]]).count, 2)
    }

    private nonisolated final class Trace: @unchecked Sendable { let lock = NSLock(); var sizes: [Int] = [] }

    func testFacesGoSixOrMoreToARequestAndAreKept() async throws {
        let P = try photos(7), ages = SetsAskAges(ingest: ingest), trace = Trace()
        // photo k has k % 4 faces: 0, 1, 2, 3, 0, 1, 2 → 9 faces
        let boxes: @Sendable (SetsIngest.Preview) async -> [[Double]]? = { p in
            let k = Int(p.rel.dropFirst("Shoot/DSC0".count).prefix(4))! - 1001
            return Array(repeating: [0.3, 0.3, 0.1, 0.1], count: k % 4)
        }
        let saved = expectation(description: "saved"); saved.assertForOverFulfill = false
        ages.fill(P, faces: boxes, model: SetsAskModel(), save: { saved.fulfill() }) { jpegs in
            trace.lock.withLock { trace.sizes.append(jpegs.count) }
            return jpegs.indices.map { (30 + $0, 0.8) }
        }
        await fulfillment(of: [saved], timeout: 10)
        for _ in 0..<50 where ages.running { try await Task.sleep(nanoseconds: 50_000_000) }
        let held = Dictionary(uniqueKeysWithValues: ages.held(P).map { ($0.0.rel, $0.1) })
        XCTAssertEqual(held.count, 7, "every photo held, those without faces too")
        XCTAssertEqual(held[P[0].rel]?.count, 0); XCTAssertEqual(held[P[3].rel]?.count, 3)
        XCTAssertEqual(held.values.reduce(0) { $0 + $1.count }, 9)
        XCTAssertTrue(held[P[3].rel]!.allSatisfy { $0.a != nil && $0.s == 0.8 })
        let sizes = trace.lock.withLock { trace.sizes }
        XCTAssertEqual(sizes.reduce(0, +), 9); XCTAssertLessThanOrEqual(sizes.count, 4)
        // kept and read again by a new shoot open
        let again = SetsAskAges(ingest: ingest)
        again.seed(try XCTUnwrap(ages.kept(P)))
        XCTAssertEqual(again.held(P).count, 7)
    }

    func testNoModelStopsTheFill() async throws {
        let P = try photos(3), ages = SetsAskAges(ingest: ingest)
        let saved = expectation(description: "ended"); saved.isInverted = true
        ages.fill(P, faces: { _ in [[0.3, 0.3, 0.1, 0.1]] }, model: SetsAskModel(), save: { saved.fulfill() }) { _ in nil }
        await fulfillment(of: [saved], timeout: 1)
        for _ in 0..<40 where ages.running { try await Task.sleep(nanoseconds: 50_000_000) }
        XCTAssertTrue(ages.noModel); XCTAssertEqual(ages.held(P).count, 0)
    }
}
#endif
