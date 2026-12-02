import XCTest
@testable import Lumina

#if DEBUG
/// The 4B index's queue (SetsAskIndex): `first` before the rest, two lanes while any of it is left and one after,
/// a pause while the ask line's own question to the model runs, and a stop when the model answers nothing. The
/// model is stood in for by `index`; the files are bytes in a temp folder.
final class SetsAskIndexTests: XCTestCase {
    private var dir: URL!
    private var ingest: SetsIngest!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("askindex-\(UUID().uuidString)/Shoot", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        ingest = SetsIngest(workers: 1, held: true)
        ingest.register(dir)
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir.deletingLastPathComponent()) }

    private func photos(_ n: Int) throws -> [SetsIngest.Preview] {
        try (0..<n).map { i in
            let name = "DSC0\(1001 + i).ARW"
            // eight bytes of "head", then the four-byte "preview" (a range must start past 0)
            try (Data(count: 8) + Data([0xFF, 0xD8, UInt8(i), 0xD9])).write(to: dir.appendingPathComponent(name))
            return SetsIngest.Preview(rel: "Shoot/\(name)", offset: 8, length: 4, orientation: 1)
        }
    }

    private nonisolated final class Trace: @unchecked Sendable {
        let lock = NSLock(); var done: [UInt8] = []; var started: [UInt8] = []; var inFlight = 0; var most = 0; var overOne = 0; var late = false
        func start(_ i: UInt8 = 255) { lock.withLock { inFlight += 1; started.append(i); most = max(most, inFlight); if late, inFlight > 1 { overOne += 1 } } }
        func end(_ i: UInt8) { lock.withLock { inFlight -= 1; done.append(i) } }
    }

    private func wait(_ s: TimeInterval, until ok: @escaping () -> Bool) {
        let t0 = Date(); while !ok() && Date().timeIntervalSince(t0) < s { RunLoop.current.run(until: Date().addingTimeInterval(0.02)) }
    }

    func testFirstBeforeTheRestTwoLanesThenOne() throws {
        let ps = try photos(8), ix = SetsAskIndex(ingest: ingest), model = SetsAskModel(), t = Trace()
        let first = [ps[5], ps[6], ps[5]]   // a repeat is asked once
        ix.fill(ps, first: first, model: model, save: {}) { jpeg in
            t.start(); try? await Task.sleep(nanoseconds: 40_000_000)
            if ix.ahead == 0 { t.lock.withLock { t.late = true } }
            t.end(jpeg[2]); return SetsAskIndex.Entry(tags: ["t\(jpeg[2])"], subject: "s", caption: "c")
        }
        XCTAssertEqual(ix.running, 2, "two lanes while first has photos left")
        XCTAssertEqual(ix.ahead, 2)
        wait(10) { ix.held(ps).count == 8 && ix.running == 0 }
        XCTAssertEqual(ix.held(ps).count, 8)
        XCTAssertEqual(Set(t.done.prefix(2)), Set([5, 6]), "the two named first finish first: \(t.done)")
        XCTAssertEqual(t.most, 2, "never more than two in flight")
        XCTAssertEqual(t.overOne, 0, "one lane once nothing named first is left")
        XCTAssertEqual(Array(t.done.dropFirst(2)), [0, 1, 2, 3, 4, 7], "then the rest in order")
        XCTAssertEqual(ix.held([ps[5]]).first?.1.tags, ["t5"])
    }

    func testANewCallReordersAndAHeldModelPauses() throws {
        let ps = try photos(6), ix = SetsAskIndex(ingest: ingest), model = SetsAskModel(), t = Trace()
        let index: @Sendable (Data) async -> SetsAskIndex.Entry? = { jpeg in
            t.start(); try? await Task.sleep(nanoseconds: 60_000_000); t.end(jpeg[2]); return SetsAskIndex.Entry(tags: [], subject: "", caption: "c")
        }
        model.hold()
        ix.fill(ps, model: model, save: {}, index: index)
        XCTAssertEqual(ix.running, 1, "nothing named first: one lane")
        wait(0.3) { false }
        XCTAssertEqual(t.done, [], "held: no request starts")
        ix.fill(ps, first: [ps[4]], model: model, save: {}, index: index)   // the page scrolled: a second lane for the row on screen
        XCTAssertEqual(ix.running, 2)
        model.release()
        wait(10) { ix.held(ps).count == 6 && ix.running == 0 }
        XCTAssertEqual(t.done.first, 4, "the photo named first on the later call went first: \(t.done)")
        XCTAssertEqual(t.done.count, 6)
    }

    func testACallWhileRequestsAreInFlightAsksNoPhotoTwice() throws {
        let ps = try photos(5), ix = SetsAskIndex(ingest: ingest), model = SetsAskModel(), t = Trace()
        let index: @Sendable (Data) async -> SetsAskIndex.Entry? = { jpeg in
            // photo 1 takes longer, so the lane that answered 0 is alone when it takes the next one (the start is seen after the preview read)
            t.start(jpeg[2]); try? await Task.sleep(nanoseconds: jpeg[2] == 1 ? 240_000_000 : 80_000_000); t.end(jpeg[2]); return SetsAskIndex.Entry(tags: [], subject: "", caption: "c")
        }
        ix.fill(ps, first: [ps[0], ps[1]], model: model, save: {}, index: index)
        wait(5) { t.lock.withLock { t.inFlight == 2 } }
        ix.fill(ps, first: [ps[0], ps[1], ps[2]], model: model, save: {}, index: index)   // the page's next poll, two requests in flight
        XCTAssertEqual(ix.ahead, 1, "the two in flight are not queued again")
        wait(10) { ix.held(ps).count == 5 && ix.running == 0 }
        XCTAssertEqual(t.done.count, 5, "every photo once: \(t.done)")
        XCTAssertEqual(Set(t.started.prefix(2)), Set([0, 1]), "\(t.started)")
        XCTAssertEqual(Array(t.started.dropFirst(2)), [2, 3, 4], "the one named first next was asked next, then the rest: \(t.started)")
    }

    func testNoAnswerStopsTheFillUntilAskedAgain() throws {
        let ps = try photos(4), ix = SetsAskIndex(ingest: ingest), model = SetsAskModel()
        ix.fill(ps, model: model, save: {}) { _ in nil }
        wait(5) { ix.running == 0 }
        XCTAssertTrue(ix.noModel)
        XCTAssertEqual(ix.held(ps).count, 0)
        ix.fill(ps, model: model, save: {}) { _ in SetsAskIndex.Entry(tags: [], subject: "", caption: "c") }
        XCTAssertFalse(ix.noModel, "asked again: tried again")
        wait(5) { ix.running == 0 }
        XCTAssertEqual(ix.held(ps).count, 4)
    }

    func testKeptEntriesWithoutACaptionAreAskedAgainLast() throws {
        let ps = try photos(3), ix = SetsAskIndex(ingest: ingest), model = SetsAskModel()
        let kept = SetsAskIndex.Kept(model: SetsAskModel.visionModel, photos: [.init(p: ps[0].rel, o: 8, l: 4, r: 1, e: .init(tags: ["old"], subject: "x"))])
        ix.seed(try JSONEncoder().encode(kept))
        XCTAssertEqual(ix.held(ps).count, 1, "a tags-only entry still counts as held")
        let t = Trace()
        ix.fill(ps, first: [ps[2]], model: model, save: {}) { jpeg in t.start(); t.end(jpeg[2]); return .init(tags: ["new"], subject: "", caption: "c") }
        wait(5) { ix.running == 0 }
        XCTAssertEqual(t.done.first, 2)
        XCTAssertEqual(Set(t.done), Set([0, 1, 2]), "the old entry is asked again for its caption")
        XCTAssertEqual(ix.held([ps[0]]).first?.1.caption, "c")
    }
}
#endif
