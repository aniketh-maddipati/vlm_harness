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

    // Open's Folder tile in Debug builds: Lumina left, Finder right.
    func testHalvesShareTheScreenWithAGap() {
        let h = SetsBesideFinder.halves(visible: CGRect(x: 0, y: 0, width: 1728, height: 1084))
        XCTAssertEqual(h.lumina, CGRect(x: 0, y: 0, width: 860, height: 1084))
        XCTAssertEqual(h.finder, CGRect(x: 868, y: 0, width: 860, height: 1084))
        XCTAssertFalse(h.lumina.intersects(h.finder))
    }

    func testFinderBoundsCountFromTheTopOfTheMainScreen() {
        // The visible area starts under the 33 pt menu bar of a 1117 pt screen.
        XCTAssertEqual(SetsBesideFinder.scriptBounds(CGRect(x: 868, y: 0, width: 860, height: 1084), mainTop: 1117), [868, 33, 1728, 1117])
    }

    func testTheScriptsNameOnlyTheWindowLuminaMade() {
        let open = SetsBesideFinder.openScript(bounds: [868, 33, 1728, 1117], folder: "/Volumes/T7/a \"b\"")
        XCTAssertTrue(open.contains("make new Finder window") && open.contains("{868, 33, 1728, 1117}") && open.contains("return id of w"))
        XCTAssertTrue(open.contains("POSIX file \"/Volumes/T7/a \\\"b\\\"\""), "a quote in the folder's name cannot end the string")
        XCTAssertFalse(SetsBesideFinder.openScript(bounds: [0, 0, 1, 1], folder: nil).contains("POSIX"))
        XCTAssertEqual(SetsBesideFinder.closeScript(id: 412), "tell application \"Finder\"\n  try\n    close Finder window id 412\n  end try\nend tell")
        // Lumina keeps its minimum width (the page is cut off below it); Finder takes the rest.
        let n = SetsBesideFinder.halves(visible: CGRect(x: 0, y: 0, width: 1728, height: 1084), least: 1024)
        XCTAssertEqual(n.lumina.width, 1024)
        XCTAssertEqual(n.finder.minX, 1024 + SetsBesideFinder.gap)
        XCTAssertEqual(n.finder.maxX, 1728)
    }
}
