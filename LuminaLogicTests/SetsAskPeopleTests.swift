import CoreGraphics
import ImageIO
import XCTest
@testable import Lumina

#if DEBUG
/// Who is who (SetsAskPeople, PeopleMatch): the match grows through the shoot one close face at a time and stops at a
/// stranger, maybe near the edge, once per photo per person, a face two people claim goes to the nearer; the people
/// kept with the shoot and read back, removed and put back, renamed, all deleted; a print of a picture is Vision's.
final class SetsAskPeopleTests: XCTestCase {
    /// A unit print on a circle in the first two of 768 dimensions: the euclidean distance between angles a and b is
    /// 2 sin(|a − b| / 2), so faces can be placed at the distances a rule names.
    private func at(_ angle: Float) -> [Float] { var v = [Float](repeating: 0, count: 768); v[0] = cos(angle); v[1] = sin(angle); return v }
    private func step(_ d: Float) -> Float { 2 * asin(d / 2) }

    func testTheMatchGrowsThroughTheShootAndStopsAtAStranger() {
        let t1 = step(0.30), t2 = t1 + step(0.30), t3 = t2 + step(0.45), t4 = t3 + step(0.62)
        XCTAssertGreaterThan(PeopleMatch.distance(at(0), at(t2)), PeopleMatch.chain, "the second face is too far from the reference on its own")
        let faces = [(photo: 0, print: at(t1)), (photo: 1, print: at(t2)), (photo: 2, print: at(t3)), (photo: 3, print: at(t4))]
        let hits = PeopleMatch.assign(refs: [[at(0)]], faces: faces)
        XCTAssertEqual(hits.map { $0?.tier }, [.sure, .sure, .maybe, nil], "chained at 0.40: sure; within 0.50 of a sure one: maybe; a stranger: nobody")
        XCTAssertEqual(hits[0]?.person, 0)
    }

    func testAFarReferenceSeedsOnlyAMaybe() {
        // a phone photo in other light: no face within 0.40 of it, the nearest within 0.55
        let faces = [(photo: 0, print: at(step(0.50))), (photo: 1, print: at(step(0.50) + step(0.3))), (photo: 2, print: at(step(1.2)))]
        let hits = PeopleMatch.assign(refs: [[at(0)]], faces: faces)
        XCTAssertEqual(hits.map { $0?.tier }, [.maybe, .maybe, nil], "the nearest face a maybe seed; what chains from it maybe too")
        XCTAssertEqual(PeopleMatch.assign(refs: [[at(0)]], faces: [(photo: 0, print: at(step(0.7)))]).map { $0?.tier }, [nil], "nothing near: nobody")
    }

    func testOncePerPhotoAndTheNearerPersonWins() {
        // two faces of one photo both close to the bride: the nearer keeps her, the other is nobody
        let one = PeopleMatch.assign(refs: [[at(0)]], faces: [(photo: 7, print: at(step(0.2))), (photo: 7, print: at(-step(0.1)))])
        XCTAssertEqual(one.map { $0 != nil }, [false, true])
        // a face between two people goes to the one it is nearer
        let two = PeopleMatch.assign(refs: [[at(0)], [at(step(0.5))]], faces: [(photo: 0, print: at(step(0.32)))])
        XCTAssertEqual(two[0]?.person, 1)
        XCTAssertEqual(PeopleMatch.assign(refs: [], faces: [(photo: 0, print: at(0))]).count, 1, "nobody named: an answer per face, all nobody")
        XCTAssertEqual(PeopleMatch.distance([1, 0], [1, 0, 0]), .infinity, "prints of different lengths are not compared")
    }

    func testThePeopleAreKeptRemovedPutBackRenamedAndDeleted() throws {
        let P = SetsAskPeople(ingest: SetsIngest(workers: 1, held: true))
        let face = "data:image/jpeg;base64,/9j/"
        let bride = try XCTUnwrap(P.add(name: "Priya", role: "bride", side: "groom", print: at(0), face: face, from: "file"))
        XCTAssertEqual(bride.side, "bride", "the bride is on her own side, whatever was sent")
        let asha = try XCTUnwrap(P.add(name: "Asha", role: "other", side: "bride", print: at(1), face: face, from: "shoot"))
        XCTAssertNil(P.add(name: "x", role: "aunt", side: nil, print: at(2), face: face, from: "file"), "bride, groom or other only")
        let bride2 = try XCTUnwrap(P.add(name: "Priya R", role: "bride", side: nil, print: at(0.1), face: face, from: "airdrop"))
        XCTAssertEqual(P.people.map(\.name), ["Asha", "Priya R"], "a second bride replaces the first")
        XCTAssertNotEqual(bride.id, bride2.id)

        // kept with the shoot, read back by another shoot store
        let data = try XCTUnwrap(P.kept()), Q = SetsAskPeople(ingest: SetsIngest(workers: 1, held: true))
        Q.seed(data)
        XCTAssertEqual(Q.people, P.people)

        // removed, put back from what the page held (with its print), renamed, side changed
        let gone = try XCTUnwrap(P.remove(asha.id))
        XCTAssertEqual(P.people.count, 1)
        let back = try XCTUnwrap(SetsAskPeople.person(SetsAskPeople.full(gone)))
        XCTAssertTrue(P.restore(back))
        XCTAssertFalse(P.restore(back), "not twice")
        var bad = back; bad.id = "other"; bad.print = [1, 2]
        XCTAssertFalse(P.restore(bad), "a print the app did not make is refused")
        XCTAssertEqual(P.rename(asha.id, name: "Asha K", side: .some("groom"))?.side, "groom")
        XCTAssertEqual(P.rename(asha.id, name: nil, side: .some(nil))?.side, nil)
        XCTAssertEqual(P.people.first { $0.id == asha.id }?.name, "Asha K")
        XCTAssertEqual(SetsAskPeople.clean("  Priya\nR " + String(repeating: "x", count: 80)).count, 60, "one line, at most 60")

        P.removeAll()
        XCTAssertNil(P.kept(), "deleted: nothing to keep (the store removes the file)")
    }

    func testAPrintIsVisionsAndTheMatchReadsTheShoot() throws {
        let ctx = CGContext(data: nil, width: 256, height: 256, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.setFillColor(CGColor(red: 0.7, green: 0.5, blue: 0.4, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: 256, height: 256))
        ctx.setFillColor(CGColor(red: 0.2, green: 0.1, blue: 0.1, alpha: 1)); ctx.fillEllipse(in: CGRect(x: 80, y: 120, width: 30, height: 20)); ctx.fillEllipse(in: CGRect(x: 150, y: 120, width: 30, height: 20))
        let img = try XCTUnwrap(ctx.makeImage())
        let a = try XCTUnwrap(SetsAskPeople.featurePrint(img)), b = try XCTUnwrap(SetsAskPeople.featurePrint(img))
        XCTAssertEqual(a.count, 768)
        XCTAssertEqual(PeopleMatch.distance(a, b), 0, accuracy: 1e-4)
        XCTAssertNil(SetsAskPeople.reference(image: img, box: nil), "no face Vision can find: no reference")
        XCTAssertNotNil(SetsAskPeople.reference(image: img, box: [0.2, 0.3, 0.6, 0.5]), "a face the page pointed at: its crop and print")
        XCTAssertNil(SetsAskPeople.image(Data([0, 1, 2])), "bytes that are no picture")
    }
}
#endif
