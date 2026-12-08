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

    // MARK: Which point next, and a layer worked out in its own box

    func testAMaskDrawnSmallIsTheSameSmallMask() throws {
        let p = block(256, 144, x: 40..<90, y: 20..<70)
        let a = try XCTUnwrap(SkimLayers.small(p))
        let bytes = p.values.map { UInt8($0 * 255) }
        let b = try XCTUnwrap(bytes.withUnsafeBufferPointer { SkimLayers.small(bytes: $0.baseAddress!, rowBytes: 256, width: 256, height: 144) })
        XCTAssertEqual(a, b); XCTAssertEqual([b.x0, b.y0, b.x1, b.y1], [40, 20, 89, 69], "the box its cells lie in")
        let none = try XCTUnwrap([UInt8](repeating: 0, count: 64).withUnsafeBufferPointer { SkimLayers.small(bytes: $0.baseAddress!, rowBytes: 8, width: 8, height: 8) })
        XCTAssertEqual(none.count, 0); XCTAssertNil(SkimLayers.crop(none, width: 100, height: 100, pad: 4))
        XCTAssertTrue(SkimLayers.has(a, .init(x: 0.2, y: 0.2))); XCTAssertFalse(SkimLayers.has(a, .init(x: 0.9, y: 0.9))); XCTAssertFalse(SkimLayers.has(a, .init(x: 1.5, y: 0.2)))
    }

    func testOverlapReadsOnlyWhereBothLie() throws {
        let a = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 0..<100, y: 0..<100))), b = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 50..<150, y: 0..<100)))
        var plainA = a, plainB = b   // as a mask with no box worked out counts: every cell
        plainA.x0 = 0; plainA.y0 = 0; plainA.x1 = .max; plainA.y1 = .max; plainB.x0 = 0; plainB.y0 = 0; plainB.x1 = .max; plainB.y1 = .max
        XCTAssertEqual(SkimLayers.iou(a, b), SkimLayers.iou(plainA, plainB)); XCTAssertEqual(SkimLayers.iou(a, b), 1.0 / 3, accuracy: 1e-9)
        let apart = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 200..<250, y: 100..<140)))
        XCTAssertEqual(SkimLayers.iou(a, apart), 0)
    }

    func testPointsNoLayerCoversAreAskedFirstAndTheNearestToThePointerBeforeTheRest() throws {
        let layer = try XCTUnwrap(SkimLayers.small(block(256, 144, x: 0..<128, y: 0..<144)))   // the left half
        let pts: [SkimLayers.Point] = [.init(x: 0.1, y: 0.5), .init(x: 0.3, y: 0.5), .init(x: 0.6, y: 0.5), .init(x: 0.9, y: 0.5)]
        XCTAssertEqual(SkimLayers.next(pts, listed: []), 0, "nothing listed: the list's own order")
        XCTAssertEqual(SkimLayers.next(pts, listed: [layer]), 2, "the first point outside the layer")
        XCTAssertEqual(SkimLayers.next(pts, listed: [layer], near: .init(x: 0.95, y: 0.5)), 3, "outside the layer, nearest the pointer")
        XCTAssertEqual(SkimLayers.next(pts, listed: [layer], near: .init(x: 0.1, y: 0.5)), 2, "the pointer over a listed layer: uncovered points still first")
        XCTAssertEqual(SkimLayers.next(Array(pts[0...1]), listed: [layer], near: .init(x: 0.32, y: 0.5)), 1, "only covered points left: the nearest")
        XCTAssertEqual(SkimLayers.next(Array(pts[0...1]), listed: [layer]), 0)
        XCTAssertNil(SkimLayers.next([], listed: [layer]))
    }

    func testALayerWorkedOutInItsOwnBoxIsTheLayerWorkedOutInTheFrame() throws {
        // a block with a soft edge on a frame whose brightness steps at the block's edge: the edge snap has work to do
        let w = 320, h = 180, radius = 4
        var mask = Plane(width: w, height: h), guide = Plane(width: w, height: h)
        for y in 0..<h { for x in 0..<w {
            guide.values[y * w + x] = (100..<180).contains(x) && (50..<120).contains(y) ? 0.8 : 0.2 + Float((x * 7 + y * 3) % 5) * 0.01
            let dx = Float(max(96 - x, x - 183, 0)), dy = Float(max(46 - y, y - 123, 0))
            mask.values[y * w + x] = max(0, 1 - max(dx, dy) / 6)
        } }
        let small = try XCTUnwrap(SkimLayers.small(mask, side: 256))
        let c = try XCTUnwrap(SkimLayers.crop(small, width: w, height: h, pad: 2 * radius + 2))
        XCTAssertLessThan(c.w * c.h, w * h / 3, "a part of the frame"); XCTAssertTrue(c.x >= 0 && c.y >= 0 && c.x + c.w <= w && c.y + c.h <= h)
        let part = LookMasks.guided(try XCTUnwrap(SkimLayers.part(mask, c)), guide: try XCTUnwrap(SkimLayers.part(guide, c)), radius: radius)
        let at = try XCTUnwrap(SkimLayers.placed(part, in: c, width: w, height: h))
        let full = LookMasks.guided(mask, guide: guide, radius: radius), box = try XCTUnwrap(LookMasks.box(full))
        XCTAssertEqual(at.box.x, box.x, accuracy: 1e-9); XCTAssertEqual(at.box.y, box.y, accuracy: 1e-9); XCTAssertEqual(at.box.w, box.w, accuracy: 1e-9); XCTAssertEqual(at.box.h, box.h, accuracy: 1e-9)
        XCTAssertEqual(at.area, LookMasks.area(full), accuracy: 1e-9)
        let whole = LookMasks.outline(full)
        XCTAssertEqual(at.outline.count, whole.count); XCTAssertEqual(at.outline.first?.count, whole.first?.count)
        for (a, b) in zip(at.outline.first ?? [], whole.first ?? []) { XCTAssertEqual(a.x, b.x, accuracy: 1e-9); XCTAssertEqual(a.y, b.y, accuracy: 1e-9) }
        XCTAssertNil(SkimLayers.part(mask, .init(x: 300, y: 0, w: 40, h: 10)), "a part that leaves the frame is none")
        XCTAssertNil(SkimLayers.placed(Plane(width: c.w, height: c.h), in: c, width: w, height: h), "nothing on: no layer")
    }

    func testTheHolesBetweenLayersAreAskedAboutTheLargestFirst() throws {
        // One layer over the whole frame but for a 6 × 6 hole, a 10 × 4 hole and a speck of two cells.
        var p = block(64, 36, x: 0..<64, y: 0..<36)
        for y in 10..<16 { for x in 10..<16 { p.values[y * 64 + x] = 0 } }
        for y in 20..<24 { for x in 40..<50 { p.values[y * 64 + x] = 0 } }
        p.values[2 * 64 + 2] = 0; p.values[2 * 64 + 3] = 0
        let layer = try XCTUnwrap(SkimLayers.small(p, side: 64))
        let g = SkimLayers.gaps([layer], least: 6, most: 24)
        XCTAssertEqual(g.count, 2, "the speck is too small to be a thing")
        XCTAssertTrue(g[0].x > 40.0 / 64 && g[0].x < 50.0 / 64 && g[0].y > 20.0 / 36 && g[0].y < 24.0 / 36, "the larger hole first, a point inside it")
        XCTAssertTrue(g[1].x > 12.0 / 64 && g[1].x < 14.0 / 64 && g[1].y > 12.0 / 36 && g[1].y < 14.0 / 36, "the deepest point of the square hole: its middle")
        XCTAssertFalse(g.contains { SkimLayers.has(layer, $0) }, "no point on a layer")
        XCTAssertEqual(SkimLayers.gaps([layer], least: 6, most: 1).count, 1)
        XCTAssertEqual(SkimLayers.gaps([layer], least: 6, most: 0), [])
        XCTAssertEqual(SkimLayers.gaps([]), [], "nothing listed: the spread of points has the frame")
        // A second layer over the larger hole: only the square one is left.
        let over = try XCTUnwrap(SkimLayers.small(block(64, 36, x: 38..<52, y: 18..<26), side: 64))
        XCTAssertEqual(SkimLayers.gaps([layer, over], least: 6).count, 1)
    }

    func testAWordNamesItsBestLayerAndABigRegionGivesWayToTheThingInIt() {
        // 0: the water (half the frame, holds the swan), 1: the swan, 2: a reed, 3: a person.
        let areas = [0.5, 0.1, 0.02, 0.1], holds: [[Int]] = [[1], [], [], []], people = [false, false, false, true]
        XCTAssertEqual(SkimLayers.named([0.62, 0.41, 0.01, 0.9], areas: areas, holds: holds, skip: people).first, 1, "the swan, not the water it is in")
        XCTAssertEqual(SkimLayers.named([0.62, 0.20, 0.01, 0.9], areas: areas, holds: holds, skip: people).first, 0, "a layer inside that hardly matches is not the thing")
        // A thing of its own size keeps the pick: the wheel inside the bike is not the bike.
        XCTAssertEqual(SkimLayers.named([0.08, 0.07], areas: [0.07, 0.01], holds: [[1], []]), [0, 1])
        // A near-tie goes to the bigger layer: a speck that matches a little better is not the car.
        XCTAssertEqual(SkimLayers.named([0.031, 0.028], areas: [0.003, 0.012], holds: [[], []]).first, 1)
        // The others that match nearly as well come after the pick, best first; the rest are left out.
        XCTAssertEqual(SkimLayers.named([0.30, 0.02, 0.40, 0.22], areas: [0.05, 0.05, 0.05, 0.05], holds: [[], [], [], []]), [2, 0, 3])
        // Nothing reaches the floor: the word names no layer here. People are never offered.
        XCTAssertEqual(SkimLayers.named([0.004, 0.001], areas: [0.1, 0.1], holds: [[], []]), [])
        XCTAssertEqual(SkimLayers.named([0.9, 0.9], areas: [0.1, 0.1], holds: [[], []], skip: [true, true]), [])
        XCTAssertEqual(SkimLayers.named([], areas: [], holds: []), [])
    }
}
