import CoreImage
import XCTest
@testable import Lumina

/// An object removed from a photo (`LookPatch`, the look's `fix:`): the file, where it lands at every size, and who it is for.
final class LookPatchTests: XCTestCase {
    private var dir: URL!
    private var pipe: LookPipeline!
    private let space = "extendedLinearSRGB"

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("lumina-patch-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        pipe = try LookPipeline(rules: LookRules.bundled())
    }
    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    /// A patch `w` × `h`: green 2.5 (past white, as linear light is) in its upper half, blue in its lower, covering all but a 10 % rim.
    private func pixels(_ w: Int, _ h: Int) -> Data {
        var px = [Float16](repeating: 0, count: w * h * 4)
        for y in 0..<h { for x in 0..<w {
            let i = 4 * (y * w + x), rim = x < w / 10 || y < h / 10 || x >= w - w / 10 || y >= h - h / 10
            px[i + (y < h / 2 ? 1 : 2)] = 2.5; px[i + 3] = rim ? 0 : 1
        } }
        return px.withUnsafeBufferPointer { Data(buffer: $0) }
    }

    private func header(_ id: String, file: URL, linear: Bool = true) throws -> LookPatch.Header {
        LookPatch.Header(id: id, file: file.lastPathComponent, bytes: try XCTUnwrap(file.resourceValues(forKeys: [.fileSizeKey]).fileSize), x: 0.5, y: 0.1, w: 0.25, h: 0.4, width: 200, height: 160, linear: linear, space: space, name: "swan", how: "paint")
    }

    private func photo(_ name: String) throws -> URL {
        let u = dir.appendingPathComponent(name)
        try Data("not really a photo".utf8).write(to: u)
        return u
    }

    private func flat(_ w: Int, _ h: Int, linear: Bool) -> LookPipeline.Developed {
        let c = CIColor(red: 0.2, green: 0.2, blue: 0.2, alpha: 1, colorSpace: CGColorSpace(name: CGColorSpace.extendedLinearSRGB)!)!
        return LookPipeline.Developed(image: CIImage(color: c).cropped(to: CGRect(x: 0, y: 0, width: w, height: h)), asShot: Look.WhiteBalance(kelvin: 5500, tint: 0), anchor: .reference, linear: linear)
    }

    func testFileRoundTripAndRefusals() throws {
        let f = try photo("a.ARW"), h = try header("0123456789abcdef", file: f), px = pixels(200, 160)
        let data = try LookPatch.encode(h, pixels: px)
        XCTAssertEqual(try LookPatch.decode(data).header, h)
        XCTAssertThrowsError(try LookPatch.decode(data.prefix(40)))
        XCTAssertThrowsError(try LookPatch.decode(Data("LUMFIX1\n".utf8) + Data([255, 255, 255, 255]) + data.suffix(50)))
        XCTAssertThrowsError(try LookPatch.encode(h, pixels: px.dropLast(8)))
        var bad = h; bad.id = "../../x"; XCTAssertThrowsError(try LookPatch.encode(bad, pixels: px))
        bad = h; bad.x = 0.9; XCTAssertThrowsError(try LookPatch.encode(bad, pixels: px), "past the photo's edge")
    }

    func testLandsInTheSamePlaceAtEverySize() throws {
        let f = try photo("a.ARW"), store = LookPatch.Store(); store.directory = dir.appendingPathComponent("removals")
        try store.save(try header("0123456789abcdef", file: f), pixels: pixels(200, 160))
        for (w, h) in [(800, 400), (240, 120), (2400, 1200)] {
            let dev = LookPatch.apply(["0123456789abcdef"], to: flat(w, h, linear: true), url: f, rules: pipe.rules, store: store)
            XCTAssertEqual(dev.extent, CGRect(x: 0, y: 0, width: w, height: h), "the photo keeps its size")
            // (u, v) from the photo's top left; Core Image's y runs up.
            let at = { (u: Double, v: Double) in self.pipe.pixel(dev.image, x: Int(u * Double(w)), y: Int((1 - v) * Double(h))) }
            let up = at(0.625, 0.2), low = at(0.625, 0.42), out = at(0.3, 0.3), rim = at(0.505, 0.3)
            XCTAssertEqual(Double(up.g), 2.5, accuracy: 0.03, "\(w): the upper half, past white"); XCTAssertEqual(Double(up.b), 0, accuracy: 0.02)
            XCTAssertEqual(Double(low.b), 2.5, accuracy: 0.03, "\(w): the lower half"); XCTAssertEqual(Double(low.g), 0, accuracy: 0.02)
            for p in [out, rim] { XCTAssertEqual(Double(p.g), 0.2, accuracy: 0.004, "\(w): the photo where the patch covers nothing") }
        }
    }

    func testOnlyForItsOwnPhoto() throws {
        let f = try photo("a.ARW"), other = try photo("b.ARW"), store = LookPatch.Store()
        let dev = flat(400, 200, linear: true)
        XCTAssertEqual(Double(pipe.pixel(LookPatch.apply(["0123456789abcdef"], to: dev, url: f, rules: pipe.rules, store: store).image, x: 250, y: 160).g), 0.2, accuracy: 0.004, "nowhere kept: the photo as it is")
        store.directory = dir.appendingPathComponent("removals")
        try store.save(try header("0123456789abcdef", file: f), pixels: pixels(200, 160))
        let g = { (u: URL, ids: [String]) in Double(self.pipe.pixel(LookPatch.apply(ids, to: dev, url: u, rules: self.pipe.rules, store: store).image, x: 250, y: 160).g) }
        XCTAssertEqual(g(f, ["0123456789abcdef"]), 2.5, accuracy: 0.03)
        XCTAssertEqual(g(other, ["0123456789abcdef"]), 0.2, accuracy: 0.004, "another photo's removal is not drawn")
        XCTAssertEqual(g(f, ["ffffffffffffffff"]), 0.2, accuracy: 0.004, "one that is not on this Mac is left out")
        try Data("the same name, another photo: longer".utf8).write(to: f)
        XCTAssertEqual(g(f, ["0123456789abcdef"]), 0.2, accuracy: 0.004, "the file changed")
    }

    /// Over the finished picture that stands in for the RAW, a linear patch gets the camera profile the RAW would.
    func testTonedOverAStandIn() throws {
        let f = try photo("a.ARW"), h = try header("0123456789abcdef", file: f)
        var px = [Float16](repeating: 0.18, count: 200 * 160 * 4)
        for i in stride(from: 3, to: px.count, by: 4) { px[i] = 1 }
        let p = try LookPatch(header: h, pixels: px.withUnsafeBufferPointer { Data(buffer: $0) })
        let grey = CIImage(color: CIColor(red: 0.18, green: 0.18, blue: 0.18, alpha: 1, colorSpace: CGColorSpace(name: CGColorSpace.extendedLinearSRGB)!)!).cropped(to: CGRect(x: 0, y: 0, width: 8, height: 8))
        let want = pipe.pixel(try LookPipeline.matched(grey, rules: pipe.rules), x: 4, y: 4)
        let got = pipe.pixel(try XCTUnwrap(p.drawn(over: flat(400, 200, linear: false).image, linear: false, rules: pipe.rules)), x: 250, y: 160)
        XCTAssertEqual(Double(got.g), Double(want.g), accuracy: 0.004); XCTAssertNotEqual(Double(got.g), 0.18, accuracy: 0.01)
        let raw = pipe.pixel(try XCTUnwrap(p.drawn(over: flat(400, 200, linear: true).image, linear: true, rules: pipe.rules)), x: 250, y: 160)
        XCTAssertEqual(Double(raw.g), 0.18, accuracy: 0.002, "on the linear develop it goes in as it is")
    }

    #if DEBUG
    func testTheAreaAroundAnObject() throws {
        let P = { (x: Double, y: Double) in LookMasks.Point(x: x, y: y) }
        let box = { (x0: Double, y0: Double, x1: Double, y1: Double) in [[P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)]] }
        let small = try XCTUnwrap(SetsRemoval.area(box(0.5, 0.5, 0.52, 0.52), width: 6000, height: 4000))
        XCTAssertEqual(small.w, 1024); XCTAssertEqual(small.h, 1024); XCTAssertTrue(small.x <= 3000 && small.x + small.w >= 3120)
        let corner = try XCTUnwrap(SetsRemoval.area(box(0, 0.9, 0.05, 1), width: 6000, height: 4000))
        XCTAssertEqual(corner.x, 0); XCTAssertEqual(corner.y + corner.h, 4000)
        let big = try XCTUnwrap(SetsRemoval.area(box(0.1, 0.1, 0.9, 0.9), width: 6000, height: 4000))
        XCTAssertEqual(big.w, 6000); XCTAssertEqual(big.h, 4000)
        XCTAssertNil(SetsRemoval.area([], width: 6000, height: 4000))
        XCTAssertNil(SetsRemoval.outline([[["a"]]])); XCTAssertNil(SetsRemoval.outline([[[0.1, 0.2], [0.3, 0.4]]])); XCTAssertEqual(SetsRemoval.outline([[[0, 0], [2, 0], [1, 1]]])?.first?[1].x, 1)
    }
    #endif
}
