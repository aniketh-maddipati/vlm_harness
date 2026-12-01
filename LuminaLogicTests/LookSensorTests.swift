import XCTest
@testable import Lumina

/// The sensor's clipping read from a compressed Sony ARW (`LookSensor`), on files written here
/// block by block: the header, the tone curve, the 11 + 7 bit blocks and the clipping map.
/// Foundation only: these also run in the Linux Swift sandbox.
final class LookSensorTests: XCTestCase {
    typealias S = LookSensor
    /// An ILCE-7M3's knees.
    static let knees = [8000, 10400, 12900, 14100]

    /// Sixteen codes of one colour as the file stores them: the largest and smallest, where they
    /// sit, and the other fourteen as 7-bit steps above the smallest.
    static func block(_ codes: [Int]) -> [UInt8] {
        let largest = codes.max()!, smallest = codes.min()!
        let atLargest = codes.firstIndex(of: largest)!, atSmallest = codes.indices.first { $0 != atLargest && codes[$0] == smallest } ?? (atLargest == 0 ? 1 : 0)
        var shift = 0
        while shift < 4, (0x80 << shift) <= largest - smallest { shift += 1 }
        var bytes = [UInt8](repeating: 0, count: 16), bit = 0
        func put(_ value: Int, _ width: Int) {
            for i in 0..<width where value >> i & 1 == 1 { bytes[(bit + i) >> 3] |= UInt8(1 << ((bit + i) & 7)) }
            bit += width
        }
        put(largest, 11); put(smallest, 11); put(atLargest, 4); put(atSmallest, 4)
        for i in 0..<16 where i != atLargest && i != atSmallest { put((codes[i] - smallest) >> shift, 7) }
        return bytes
    }

    /// A sensor's rows as bytes: `code(x, y)` for every photosite, `width` a multiple of 32.
    static func sites(_ width: Int, _ height: Int, _ code: (Int, Int) -> Int) -> Data {
        var out = [UInt8]()
        for y in 0..<height {
            for span in stride(from: 0, to: width, by: 32) {
                out += block((0..<16).map { code(span + $0 * 2, y) })
                out += block((0..<16).map { code(span + $0 * 2 + 1, y) })
            }
        }
        return Data(out)
    }

    /// The start of an ARW: the first directory points at the RAW's own, which says where the
    /// photosites are (`offset`) and how they are stored.
    static func head(width: Int, height: Int, offset: Int, compression: Int = 32767, pattern: [UInt8] = [0, 1, 1, 2]) -> Data {
        var d = [UInt8]()
        func u16(_ v: Int) { d += [UInt8(v & 0xff), UInt8(v >> 8 & 0xff)] }
        func u32(_ v: Int) { u16(v & 0xffff); u16(v >> 16 & 0xffff) }
        func entry(_ tag: Int, _ type: Int, _ count: Int, _ value: () -> Void) { u16(tag); u16(type); u32(count); let at = d.count; value(); while d.count < at + 4 { d.append(0) } }
        d += [0x49, 0x49]; u16(42); u32(8)
        u16(1); entry(0x14a, 4, 1) { u32(32) }; u32(0)
        while d.count < 32 { d.append(0) }
        let curveAt = 32 + 2 + 6 * 12 + 4
        u16(6)
        entry(0x100, 3, 1) { u16(width) }; entry(0x101, 3, 1) { u16(height) }; entry(0x103, 3, 1) { u16(compression) }
        entry(0x111, 4, 1) { u32(offset) }; entry(0x7010, 3, 4) { u32(curveAt) }; entry(0x828e, 1, 4) { d += pattern }
        u32(0)
        for k in knees { u16(k) }
        return Data(d)
    }

    /// The first code at the sensor's limit, and one well under it.
    private var clipped: Int { S.curve(Self.knees).firstIndex { $0 >= S.clipAt }! }
    private let mid = 600

    // MARK: The header

    func testTheHeaderSaysWhereThePhotositesAre() throws {
        let h = try XCTUnwrap(S.header(Self.head(width: 64, height: 32, offset: 4096)))
        XCTAssertEqual(h, S.Header(width: 64, height: 32, offset: 4096, knees: Self.knees, pattern: [0, 1, 1, 2]))
        XCTAssertEqual(h.length, 64 * 32, "one byte per photosite")
        XCTAssertEqual(try XCTUnwrap(S.header(Self.head(width: 64, height: 32, offset: 4096, pattern: [1, 0, 2, 1]))).pattern, [1, 0, 2, 1])
    }

    func testAnythingElseIsNotRead() {
        XCTAssertNil(S.header(Data()), "nothing")
        XCTAssertNil(S.header(Data(repeating: 0xff, count: 4096)), "not a TIFF")
        XCTAssertNil(S.header(Self.head(width: 64, height: 32, offset: 4096, compression: 1)), "an uncompressed RAW is another format")
        XCTAssertNil(S.header(Self.head(width: 64, height: 32, offset: 4096).prefix(60)), "cut short inside the directory")
        XCTAssertNil(S.header(Self.head(width: 60000, height: 60000, offset: 4096)), "more photosites than any sensor has")
        XCTAssertNil(S.clip(Data(count: 100), try XCTUnwrap(S.header(Self.head(width: 64, height: 32, offset: 4096)))), "fewer bytes than photosites")
    }

    // MARK: Values

    func testTheCurveDoublesItsStepAtEachKnee() {
        let c = S.curve(Self.knees)
        XCTAssertEqual(c.count, 2048); XCTAssertEqual(c[0], 0)
        XCTAssertEqual(c[500], 1000, "one for one under the first knee (a code is two steps)")
        XCTAssertEqual(c[1000], 2000); XCTAssertEqual(Int(c[1001]) - Int(c[1000]), 4, "then two for one")
        XCTAssertEqual(Int(c[2000]) - Int(c[1999]), 32, "sixteen for one at the top")
        XCTAssertTrue(zip(c, c.dropFirst()).allSatisfy { $0 <= $1 }, "never falls")
        XCTAssertGreaterThan(c[2047], S.clipAt, "the limit is inside the curve")
    }

    func testARowIsReadBackAsItWasWritten() {
        // a gentle ramp (steps fit in 7 bits), then a span from black to the top (steps of 16)
        let gentle: (Int, Int) -> Int = { x, _ in 300 + x }
        var out = [UInt16](repeating: 0, count: 64)
        Self.sites(64, 1, gentle).withUnsafeBytes { S.codes($0, width: 64, into: &out) }
        XCTAssertEqual(out.map(Int.init), (0..<64).map { 300 + $0 })
        let wide: (Int, Int) -> Int = { x, _ in x % 2 == 0 ? min(2047, x * 64) : 2047 - x * 16 }
        Self.sites(64, 1, wide).withUnsafeBytes { S.codes($0, width: 64, into: &out) }
        for x in 0..<64 { XCTAssertEqual(Int(out[x]), wide(x, 0), accuracy: 16, "site \(x): within the block's step") }
        XCTAssertEqual(Int(out[62]), wide(62, 0), "a block's largest value is kept exactly")
    }

    // MARK: Clipping

    func testClippingIsCountedPerColour() throws {
        let w = 128, h = 64, header = try XCTUnwrap(S.header(Self.head(width: w, height: h, offset: 4096)))
        // left quarter: every colour at the limit; second quarter: green only; the rest: mid-grey
        let data = Self.sites(w, h) { x, y in
            if x < 32 { return self.clipped }
            if x < 64 { return (x + y) % 2 == 1 ? self.clipped : self.mid }
            return self.mid
        }
        let c = try XCTUnwrap(S.clip(data, header))
        XCTAssertEqual(c.all, 0.25, accuracy: 1e-9); XCTAssertEqual(c.one, 0.25, accuracy: 1e-9); XCTAssertEqual(c.two, 0)
        XCTAssertEqual(c.green, 0.5, accuracy: 1e-9); XCTAssertEqual(c.red, 0.25, accuracy: 1e-9); XCTAssertEqual(c.blue, 0.25, accuracy: 1e-9)
        XCTAssertEqual([c.columns, c.rows], [8, 4], "cells of 16 photosites")
        XCTAssertEqual(Array(c.gone.prefix(8)), [255, 255, 0, 0, 0, 0, 0, 0]); XCTAssertEqual(Array(c.some.prefix(8)), [255, 255, 255, 255, 0, 0, 0, 0])
    }

    func testAValueJustUnderTheLimitIsNotClipped() throws {
        let header = try XCTUnwrap(S.header(Self.head(width: 64, height: 32, offset: 4096)))
        let under = try XCTUnwrap(S.clip(Self.sites(64, 32) { _, _ in self.clipped - 1 }, header))
        XCTAssertEqual(under.all, 0); XCTAssertEqual(under.green, 0)
        let at = try XCTUnwrap(S.clip(Self.sites(64, 32) { _, _ in self.clipped }, header))
        XCTAssertEqual(at.all, 1)
    }

    func testThePatternNamesTheColours() throws {
        // green first (GRBG): the sites that were red in RGGB are green here
        let header = try XCTUnwrap(S.header(Self.head(width: 64, height: 32, offset: 4096, pattern: [1, 0, 2, 1])))
        let c = try XCTUnwrap(S.clip(Self.sites(64, 32) { x, y in x % 2 == 1 && y % 2 == 0 ? self.clipped : self.mid }, header))
        XCTAssertEqual(c.red, 1); XCTAssertEqual(c.green, 0); XCTAssertEqual(c.blue, 0); XCTAssertEqual(c.one, 1)
    }

    func testTheMapIsTurnedWithTheCamera() {
        // the sensor's top left quarter is gone
        var gone = [UInt8](repeating: 0, count: 16)
        for r in 0..<2 { for c in 0..<2 { gone[r * 4 + c] = 255 } }
        let c = S.Clip(red: 0, green: 0, blue: 0, one: 0, two: 0, all: 0.25, columns: 4, rows: 4, some: gone, gone: gone)
        func where_(_ o: Int) -> [String] {
            [("top left", 0.2, 0.2), ("top right", 0.8, 0.2), ("bottom left", 0.2, 0.8), ("bottom right", 0.8, 0.8)].filter { c.at($0.1, $0.2, orientation: o).gone == 1 }.map(\.0)
        }
        XCTAssertEqual(where_(1), ["top left"])
        XCTAssertEqual(where_(3), ["bottom right"], "upside down")
        XCTAssertEqual(where_(6), ["top right"], "turned a quarter clockwise to stand upright")
        XCTAssertEqual(where_(8), ["bottom left"], "turned a quarter the other way")
        XCTAssertEqual(c.at(2, -1, orientation: 1).gone, 0, "a point outside is the nearest cell")
    }
}
