import CoreGraphics
import Vision
import XCTest
@testable import Lumina

/// `lumina.signals`: what a photo measures, per thing found in it. The join of masks, animals and
/// faces is checked everywhere on synthetic planes; Vision's own finders only have to answer
/// without failing, since a drawing holds no dog and no face.
final class SetsSignalsTests: XCTestCase {
    typealias Plane = LookMasks.Plane
    private let w = 240, h = 160

    /// Hard bars on the left half, the same bars softened on the right.
    private func picture() -> Plane {
        var hard = Plane(width: w, height: h)
        for y in 0..<h { for x in 0..<w { hard[x, y] = (x / 12) % 2 == 0 ? 0.25 : 0.75 } }
        let soft = LookMasks.boxMean(hard, radius: 5)
        var p = hard
        for y in 0..<h { for x in (w / 2)..<w { p[x, y] = soft[x, y] } }
        return p
    }

    private func found(_ id: String, _ kind: LookMasks.Kind, _ b: LookMasks.Box) -> LookMasks.Found {
        let loop = [LookMasks.Point(x: b.x, y: b.y), .init(x: b.x + b.w, y: b.y), .init(x: b.x + b.w, y: b.y + b.h), .init(x: b.x, y: b.y + b.h)]
        return LookMasks.Found(id: id, kind: kind, score: 0.9, box: b, area: b.w * b.h, outline: [loop])
    }

    private func signals(masks: [LookMasks.Found], animals: [SetsSignals.Animal] = [], faces: [SetsSignals.Face] = []) throws -> LookSignals.Signals {
        let p = picture()
        return try XCTUnwrap(SetsSignals.signals(red: p, green: p, blue: p, masks: masks, animals: animals, faces: faces))
    }

    private let left = LookMasks.Box(x: 0.05, y: 0.1, w: 0.4, h: 0.8), right = LookMasks.Box(x: 0.55, y: 0.1, w: 0.4, h: 0.8)

    func testEachMaskIsMeasuredAndTheSharpOneIsNamed() throws {
        let s = try signals(masks: [found("subject", .subject, left), found("person-1", .person, left), found("object-1", .object, right)])
        XCTAssertEqual(s.size, [w, h]); XCTAssertEqual(s.things.map(\.id), ["subject", "person-1", "object-1"])
        let person = s.things[1], object = s.things[2]
        XCTAssertGreaterThan(try XCTUnwrap(person.measure.sharp), try XCTUnwrap(object.measure.sharp) + 0.3)
        XCTAssertGreaterThan(try XCTUnwrap(person.measure.lead), 0.5); XCTAssertLessThan(try XCTUnwrap(object.measure.lead), -0.5)
        XCTAssertEqual(s.focusOn, "person-1")
        XCTAssertEqual(person.measure.area, 0.32, accuracy: 0.02)
        XCTAssertEqual(try XCTUnwrap(person.placement).edges, [], "inside the frame")
        XCTAssertTrue(JSONSerialization.isValidJSONObject(s.dictionary))
    }

    func testAnAnimalNamesTheObjectItOverlapsOrStandsAlone() throws {
        let dog = SetsSignals.Animal(label: "dog", box: LookMasks.Box(x: 0.57, y: 0.12, w: 0.38, h: 0.76), score: 0.9)
        let named = try signals(masks: [found("person-1", .person, left), found("object-1", .object, right)], animals: [dog])
        XCTAssertEqual(named.things.map(\.id), ["person-1", "object-1"], "no second thing for the dog")
        XCTAssertEqual(named.things[1].label, "dog"); XCTAssertNil(named.things[0].label, "a person is never an animal")
        let alone = try signals(masks: [found("person-1", .person, left)], animals: [dog])
        let thing = try XCTUnwrap(alone.things.last)
        XCTAssertEqual(thing.id, "animal-1"); XCTAssertEqual(thing.kind, "animal"); XCTAssertEqual(thing.label, "dog")
        XCTAssertLessThan(try XCTUnwrap(thing.measure.lead), 0, "the dog is in the soft half")
    }

    func testAFaceIsMeasuredAndBelongsToItsPerson() throws {
        let face = SetsSignals.Face(box: LookMasks.Box(x: 0.15, y: 0.2, w: 0.2, h: 0.3), quality: 0.7, eyes: 0.3)
        let stray = SetsSignals.Face(box: LookMasks.Box(x: 0.7, y: 0.3, w: 0.1, h: 0.15), quality: nil, eyes: nil)
        let s = try signals(masks: [found("person-1", .person, left)], faces: [stray, face])
        let faces = s.things.filter { $0.kind == "face" }
        XCTAssertEqual(faces.map(\.id), ["face-1", "face-2"], "largest first")
        XCTAssertEqual(faces[0].of, "person-1"); XCTAssertEqual(faces[0].quality, 0.7); XCTAssertEqual(faces[0].eyes, 0.3)
        XCTAssertNil(faces[1].of); XCTAssertNil(faces[1].dictionary["quality"], "absent, never 0")
        XCTAssertGreaterThan(try XCTUnwrap(faces[0].measure.sharp), try XCTUnwrap(faces[1].measure.sharp))
        XCTAssertEqual(s.focusOn, "person-1", "a face never takes the focus from the thing it is on")
    }

    func testAPictureWithoutMasksStillHasItsFrame() throws {
        let s = try signals(masks: [])
        XCTAssertTrue(s.things.isEmpty); XCTAssertNil(s.focusOn)
        XCTAssertNotNil(s.frame.sharp); XCTAssertEqual(s.columns, 12)
    }

    /// The RAW is read only for a photo with white in it, once, and every region gets its split.
    func testTheSensorIsAskedOnlyWhenThereIsWhite() throws {
        let gone = LookSensor.Clip(red: 1, green: 1, blue: 1, one: 0, two: 0, all: 1, columns: 1, rows: 1, some: [255], gone: [255])
        var asked = 0
        let p = picture()
        let plain = try XCTUnwrap(SetsSignals.signals(red: p, green: p, blue: p, masks: [found("subject", .subject, left)], animals: [], faces: []) { asked += 1; return gone })
        XCTAssertEqual(asked, 0, "nothing blown: the previews are all that is read")
        XCTAssertNil(plain.frame.blown); XCTAssertNil(plain.sensor); XCTAssertNil(plain.frame.dictionary["blown"])
        var white = p
        for y in 0..<h { for x in 0..<(w / 4) { white[x, y] = 1 } }
        let s = try XCTUnwrap(SetsSignals.signals(red: white, green: white, blue: white, masks: [found("subject", .subject, left), found("object-1", .object, right)], animals: [], faces: []) { asked += 1; return gone })
        XCTAssertEqual(asked, 1)
        XCTAssertEqual(try XCTUnwrap(s.frame.blown).gone, s.frame.high, accuracy: 1e-6); XCTAssertEqual(s.frame.high, 0.25, accuracy: 0.01)
        XCTAssertGreaterThan(try XCTUnwrap(s.things[0].measure.blown).gone, 0.4, "the subject holds the white")
        XCTAssertEqual(try XCTUnwrap(s.things[1].measure.blown), LookSignals.Blown(there: 0, rebuild: 0, gone: 0))
        XCTAssertEqual(s.sensor, [1, 1, 1]); XCTAssertNotNil(s.dictionary["sensor"]); XCTAssertTrue(JSONSerialization.isValidJSONObject(s.dictionary))
        let unread = try XCTUnwrap(SetsSignals.signals(red: white, green: white, blue: white, masks: [], animals: [], faces: []) { nil })
        XCTAssertNil(unread.frame.blown, "a file the reader does not know has no split, not a zero")
    }

    /// What was measured is kept as JSON by the preview's place in its file and read back equal;
    /// another version's numbers are not taken.
    func testSignalsAreKeptAndReadBack() throws {
        let s = try signals(masks: [found("subject", .subject, left), found("person-1", .person, left)], faces: [.init(box: .init(x: 0.2, y: 0.3, w: 0.1, h: 0.2), quality: 0.6, eyes: 0.3)])
        let p = SetsIngest.Preview(rel: "shoot/DSC1.ARW", offset: 4096, length: 900_000, orientation: 8)
        let json = try JSONEncoder().encode(SetsSignals.kept([(p, s)]))
        let back = try XCTUnwrap(SetsSignals.Kept.decode(json))
        XCTAssertEqual(back.photos.count, 1); XCTAssertEqual(back.photos[0].s, s)
        XCTAssertEqual([back.photos[0].p, "\(back.photos[0].o)", "\(back.photos[0].l)", "\(back.photos[0].r)"], ["shoot/DSC1.ARW", "4096", "900000", "8"])
        var older = try XCTUnwrap(JSONSerialization.jsonObject(with: json) as? [String: Any]); older["v"] = LookSignals.Signals.version + 1
        XCTAssertNil(SetsSignals.Kept.decode(try JSONSerialization.data(withJSONObject: older)), "numbers that mean something else")
        XCTAssertNil(SetsSignals.Kept.decode(Data("{".utf8)))

        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("signals-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: dir) }
        let shoots = SetsShootStore(supportDir: dir), id = SetsShootStore.id(for: dir.appendingPathComponent("shoot"))
        XCTAssertNil(shoots.signals(id), "nothing kept yet")
        try shoots.saveSignals(id, json)
        XCTAssertEqual(shoots.signals(id), json, "kept beside the shoot's session")
        let ingest = SetsIngest(), store = SetsSignals(ingest: ingest, masks: SetsMasks(ingest: ingest))
        store.seed(back)
        let other = SetsIngest.Preview(rel: "shoot/DSC1.ARW", offset: 8192, length: 900_000, orientation: 8)
        XCTAssertEqual(store.held([other, p]).map(\.0), [p], "the same file at another place is another preview: measured again")
        XCTAssertEqual(store.held([p]).first?.1, s); XCTAssertEqual(store.count, 1)
    }

    func testVisionsBoxesAreTurnedToTheTopLeft() {
        let b = SetsSignals.box(CGRect(x: 0.1, y: 0.2, width: 0.3, height: 0.4))
        XCTAssertEqual(b.x, 0.1, accuracy: 1e-9); XCTAssertEqual(b.y, 0.4, accuracy: 1e-9)
        XCTAssertEqual(b.w, 0.3, accuracy: 1e-9); XCTAssertEqual(b.h, 0.4, accuracy: 1e-9)
        let out = SetsSignals.box(CGRect(x: -0.2, y: 0.8, width: 0.5, height: 0.5))
        XCTAssertEqual(out.x, 0); XCTAssertEqual(out.y, 0); XCTAssertEqual(out.w, 0.3, accuracy: 1e-9); XCTAssertEqual(out.h, 0.2, accuracy: 1e-9)
    }

    func testVisionAnswersOnADrawing() throws {
        let ctx = try XCTUnwrap(CGContext(data: nil, width: 384, height: 256, bitsPerComponent: 8, bytesPerRow: 0,
                                          space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        ctx.setFillColor(CGColor(red: 0.2, green: 0.3, blue: 0.4, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: 384, height: 256))
        ctx.setFillColor(CGColor(red: 0.9, green: 0.8, blue: 0.3, alpha: 1)); ctx.fillEllipse(in: CGRect(x: 120, y: 60, width: 140, height: 140))
        let image = try XCTUnwrap(ctx.makeImage())
        let seen = SetsSignals.tags(image)                                  // must not fail where a finder can't run
        XCTAssertTrue(seen.animals.allSatisfy { !$0.label.isEmpty })
        let s = try XCTUnwrap(SetsSignals.signals(image, masks: []))
        XCTAssertEqual(s.size, [384, 256]); XCTAssertNotNil(s.frame.sharp, "the disc's edge is there to read")
    }
}
