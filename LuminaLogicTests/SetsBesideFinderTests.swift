import XCTest
@testable import Lumina

/// Window ▸ Fit Beside Finder: where Lumina's own window goes, given where Finder's is.
final class SetsBesideFinderTests: XCTestCase {
    private let screen = CGRect(x: 0, y: 0, width: 1728, height: 1080)

    func testNoFinderWindowTakesTheLeftOfTheScreen() {
        XCTAssertEqual(SetsBesideFinder.frame(visible: screen, finder: nil), CGRect(x: 0, y: 0, width: 1037, height: 1080))
    }

    func testFinderOnTheRightLeavesLuminaTheLeft() {
        let f = SetsBesideFinder.frame(visible: screen, finder: CGRect(x: 1100, y: 200, width: 600, height: 700))
        XCTAssertEqual(f, CGRect(x: 0, y: 0, width: 1092, height: 1080), "up to Finder's edge, less the gap, full height")
    }

    func testFinderOnTheLeftLeavesLuminaTheRight() {
        let f = SetsBesideFinder.frame(visible: screen, finder: CGRect(x: 20, y: 100, width: 700, height: 600))
        XCTAssertEqual(f, CGRect(x: 728, y: 0, width: 1000, height: 1080))
        XCTAssertFalse(f.intersects(CGRect(x: 20, y: 100, width: 700, height: 600)), "never over Finder")
    }

    func testAFinderWindowThatLeavesNoRoomFallsBackToTheLeft() {
        let f = SetsBesideFinder.frame(visible: screen, finder: CGRect(x: 300, y: 0, width: 1200, height: 1080))
        XCTAssertEqual(f, CGRect(x: 0, y: 0, width: 1037, height: 1080))
    }

    func testAFinderWindowPartlyOffTheScreenCountsByWhatShows() {
        let f = SetsBesideFinder.frame(visible: screen, finder: CGRect(x: 1400, y: 0, width: 800, height: 900))
        XCTAssertEqual(f, CGRect(x: 0, y: 0, width: 1392, height: 1080))
    }

    func testASecondScreenKeepsItsOwnOrigin() {
        let second = CGRect(x: 1728, y: -200, width: 2560, height: 1440)
        let f = SetsBesideFinder.frame(visible: second, finder: CGRect(x: 1800, y: 0, width: 700, height: 800))
        XCTAssertEqual(f, CGRect(x: 2508, y: -200, width: 1780, height: 1440))
    }
}
