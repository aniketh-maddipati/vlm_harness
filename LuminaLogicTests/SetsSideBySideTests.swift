import XCTest
@testable import Lumina

/// Open in Lightroom's two halves: the geometry `SetsSideBySide` asks for (the windows themselves are not moved here).
final class SetsSideBySideTests: XCTestCase {
    func testHalvesCoverTheVisibleFrameWithoutOverlap() {
        let v = CGRect(x: 0, y: 25, width: 1512, height: 920)
        let (l, r) = SetsSideBySide.halves(of: v)
        XCTAssertEqual(l, CGRect(x: 0, y: 25, width: 756, height: 920))
        XCTAssertEqual(r, CGRect(x: 756, y: 25, width: 756, height: 920))
        XCTAssertEqual(l.union(r), v)
    }

    func testAnOddWidthLosesNoPixel() {
        let (l, r) = SetsSideBySide.halves(of: CGRect(x: 100, y: 0, width: 1001, height: 600))
        XCTAssertEqual(l.width + r.width, 1001)
        XCTAssertEqual(r.minX, l.maxX)
    }

    func testTopLeftCoordinatesForAScreenBelowAndBesideThePrimary() {
        // Primary 1512 × 982. A rect whose bottom edge is at y 25 has its top 37 px below the primary's top.
        XCTAssertEqual(SetsSideBySide.topLeft(CGRect(x: 756, y: 25, width: 756, height: 920), primaryHeight: 982),
                       CGRect(x: 756, y: 37, width: 756, height: 920))
        // A second screen to the right, lower than the primary (AppKit y below 0).
        XCTAssertEqual(SetsSideBySide.topLeft(CGRect(x: 1512, y: -200, width: 960, height: 1080), primaryHeight: 982),
                       CGRect(x: 1512, y: 102, width: 960, height: 1080))
    }
}
