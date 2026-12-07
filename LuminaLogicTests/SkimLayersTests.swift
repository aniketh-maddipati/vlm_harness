import XCTest
@testable import Lumina

/// Every layer in a frame, the maths (`SkimLayers`): where the Mac asks, when an answer is a new layer, and the shapes
/// a removal keeps in front.
final class SkimLayersTests: XCTestCase {
    typealias Plane = LookMasks.Plane

    /// A plane with a block on.
    private func block(_ w: Int, _ h: Int, x: Range<Int>, y: Range<Int>) -> Plane {
        var p = Plane(width: w, height: h)
        for r in y { for c in x { p.values[r * w + c] = 1 } }
        return p
    }

    func testThePointsCoverTheFrameTheMiddleFirst() {
        let s = SkimLayers.seeds(width: 1920, height: 1080)
        XCTAssertEqual(s.count, 60, "10 across, 6 down")
        XCTAssertEqual(Set(s.map { "\($0.x),\($0.y)" }).count, 60)
        XCTAssertTrue(s.allSatisfy { $0.x > 0 && $0.x < 1 && $0.y > 0 && $0.y < 1 })
        XCTAssertEqual(s[0].x, 0.45, accuracy: 0.051); XCTAssertEqual(s[0].y, 0.5, accuracy: 0.09)
        let far = s.last!
        XCTAssertTrue((far.x < 0.1 || far.x > 0.9) && (far.y < 0.1 || far.y > 0.9), "a corner comes last")
        let tall = SkimLayers.seeds(width: 1080, height: 1920)
        XCTAssertEqual(Set(tall.map(\.x)).count, 6); XCTAssertEqual(Set(tall.map(\.y)).count, 10)
        XCTAssertEqual(SkimLayers.seeds(width: 0, height: 10), [])
    }

    func testAMaskMadeSmallKeepsItsShare() throws {
        let s = try XCTUnwrap(SkimLayers.small(block(512, 288, x: 0..<256, y: 0..<144)))
        XCTAssertEqual(s.width, 256); XCTAssertEqual(s.height, 144)
        XCTAssertEqual(s.area, 0.25, accuracy: 1e-9)
        XCTAssertNil(SkimLayers.small(Plane(width: 0, height: 0)))
    }

    func testOverlap() throws {
        let a = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 0..<100, y: 0..<100)))
        let b = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 50..<150, y: 0..<100)))
        XCTAssertEqual(SkimLayers.iou(a, a), 1)
        XCTAssertEqual(SkimLayers.iou(a, b), 1.0 / 3.0, accuracy: 1e-9)
        let other = try XCTUnwrap(SkimLayers.small(block(100, 100, x: 0..<10, y: 0..<10)))
        XCTAssertEqual(SkimLayers.iou(a, other), 0, "masks of two sizes are never the same layer")
    }

    func testAnAnswerIsALayerOnce() throws {
        let person = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 40..<80, y: 20..<120)))
        let again = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 41..<81, y: 20..<120)))
        let plant = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 70..<110, y: 60..<140)))
        let speck = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 0..<5, y: 0..<5)))
        let scene = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 0..<256, y: 0..<100)))
        XCTAssertTrue(SkimLayers.keeps(person, among: []))
        XCTAssertFalse(SkimLayers.keeps(again, among: [person]), "the same thing from another point")
        XCTAssertTrue(SkimLayers.keeps(plant, among: [person]), "a thing that touches it is its own layer")
        XCTAssertFalse(SkimLayers.keeps(speck, among: []), "too small to be a thing")
        XCTAssertFalse(SkimLayers.keeps(scene, among: []), "most of the frame is the scene, not a thing in it")
        XCTAssertEqual(SkimLayers.id(3), "layer-3")
    }

    func testTheShapesToKeep() throws {
        let tri: [Any] = [[0.1, 0.1], [0.4, 0.1], [0.1, 0.4]]
        XCTAssertEqual(SkimLayers.keep(nil)?.count, 0)
        XCTAssertEqual(SkimLayers.keep(NSNull())?.count, 0)
        let one = try XCTUnwrap(SkimLayers.keep([[tri]]))
        XCTAssertEqual(one.count, 1); XCTAssertEqual(one[0][0].count, 3); XCTAssertEqual(one[0][0][1].x, 0.4, accuracy: 1e-9)
        XCTAssertNil(SkimLayers.keep("plant"))
        XCTAssertNil(SkimLayers.keep(Array(repeating: [tri], count: SkimLayers.maxKeep + 1)), "too many")
        // a loop that is not points is left out, and a shape with no loop left is not kept
        XCTAssertEqual(SkimLayers.keep([[[[0.1, Double.nan], [0.2, 0.2], [0.3, 0.3]]], [tri, [[1, 2]]]])?.count, 1)
    }

    func testAKeptShapeIsNeverInTheHole() {
        let hole = block(20, 10, x: 2..<12, y: 0..<10), keep = block(20, 10, x: 8..<16, y: 0..<10)
        let cut = SkimLayers.cut(hole, keep: keep)
        XCTAssertEqual(LookMasks.area(cut), 0.3, accuracy: 1e-9, "columns 2…7 are left")
        XCTAssertEqual(SkimLayers.cut(hole, keep: nil), hole)
        XCTAssertEqual(SkimLayers.cut(hole, keep: Plane(width: 3, height: 3)), hole, "a shape of another size cuts nothing")
    }
}
