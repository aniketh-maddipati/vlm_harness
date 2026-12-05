#if DEBUG
import XCTest
@testable import Lumina

/// The dev app's quiet "updating" line (DevBusy, Debug only): on at once with Update Now, the sha once the watcher
/// says it is building, gone when the page is drawn again, and never left up by a watcher that died.
final class SetsDevBusyTests: XCTestCase {
    private func rec(_ outcome: String, poke: Bool = false) -> SetsHotReload.Update {
        SetsHotReload.Update(id: UUID().uuidString, outcome: outcome, sha: "ccbb80ac", subject: "a change", error: "", poke: poke, at: 0)
    }

    func testUpdateNowShowsTheLineAtOnceAndTheDrawnPageTakesItAway() {
        var b = DevBusy()
        let t0 = Date()
        b.poke(t0)
        XCTAssertEqual(b.text, "updating…", "on in the same call as the poke: no timer, no round trip")
        b.record(rec("building", poke: true), asked: true, now: t0.addingTimeInterval(0.4))
        XCTAssertEqual(b.text, "updating · ccbb80ac")
        b.record(rec("reloaded", poke: true), asked: true, now: t0.addingTimeInterval(3))
        XCTAssertEqual(b.text, "updating · ccbb80ac", "stays while the page reloads")
        b.drawn()
        XCTAssertNil(b.text)
    }

    func testNothingNewAskedForReloadsWithTheLineNotAskedForItGoes() {
        var b = DevBusy()
        b.poke(Date())
        b.record(rec("nothing", poke: true), asked: true, now: Date())
        XCTAssertEqual(b.text, "updating · ccbb80ac", "Update Now with nothing new: the page reloads, the line until it is drawn")
        var c = DevBusy()
        c.record(rec("building"), asked: false, now: Date())
        c.record(rec("nothing"), asked: false, now: Date())
        XCTAssertNil(c.text, "a build nobody asked for that changed nothing: no reload, no line")
    }

    func testAFailedBuildTakesTheLineAway() {
        var b = DevBusy()
        b.poke(Date())
        b.record(rec("building", poke: true), asked: true, now: Date())
        b.record(rec("failed", poke: true), asked: true, now: Date())
        XCTAssertNil(b.text)
    }

    func testAPageDrawnBeforeTheReloadedRecordDoesNotBringTheLineBack() {
        var b = DevBusy()
        b.record(rec("building"), asked: false, now: Date())
        b.drawn()
        b.record(rec("reloaded"), asked: false, now: Date())
        XCTAssertNil(b.text)
    }

    func testARelaunchedAppShowsTheLineUntilItsPageIsDrawn() {
        var b = DevBusy()
        b.relaunched(rec("relaunched"), now: Date())
        XCTAssertEqual(b.text, "updating · ccbb80ac")
        b.drawn()
        XCTAssertNil(b.text)
    }

    func testNeverLongerThanTheLimit() {
        var b = DevBusy()
        let t0 = Date()
        b.poke(t0)
        XCTAssertFalse(b.tick(t0.addingTimeInterval(DevBusy.limit - 1)))
        XCTAssertTrue(b.tick(t0.addingTimeInterval(DevBusy.limit + 1)))
        XCTAssertNil(b.text)
    }

    func testAnUpdateHeldBySkimsGateSaysReadyAndLeavesTheLineAlone() {
        XCTAssertEqual(SetsHotReload.line(rec("ready")), "update ready · ccbb80ac · ⇧⌘R")
        var b = DevBusy()
        b.record(rec("ready"), asked: false, now: Date())
        XCTAssertNil(b.text, "waiting is not updating: no moving line")
    }
}
#endif
