import XCTest
@testable import Lumina

/// `VideoGyro`: Sony's realtime metadata read from the bytes (a sample built here the way the a7S III writes one), the
/// lens's 16-bit numbers, and the gyro turned into frame-to-frame motions.
final class VideoGyroTests: XCTestCase {
    func be16(_ v: Int) -> [UInt8] { [UInt8((v >> 8) & 0xff), UInt8(v & 0xff)] }
    func be32(_ v: UInt32) -> [UInt8] { [UInt8(v >> 24), UInt8((v >> 16) & 0xff), UInt8((v >> 8) & 0xff), UInt8(v & 0xff)] }
    func tag(_ t: Int, _ body: [UInt8]) -> [UInt8] { be16(t) + be16(body.count) + body }
    func set(_ body: [UInt8]) -> [UInt8] {
        [0x06, 0x0e, 0x2b, 0x34, 0x02, 0x53, 0x01, 0x01, 0x0c, 0x02, 0x01, 0x01, 0x7f, 0x01, 0x00, 0x00, 0x83, 0x00]
            + be16(body.count) + body
    }

    /// A sample: lens 634 / 600 mm, 2000 readings a second at 65.5 LSB per °/s, `readings` (x, y, z) as int16.
    func sample(_ readings: [(Int, Int, Int)], lens: Bool = true) -> [UInt8] {
        var g = be32(UInt32(readings.count)) + be32(6)
        for (x, y, z) in readings { g += be16(x & 0xffff) + be16(y & 0xffff) + be16(z & 0xffff) }
        let lensSet = lens ? set(tag(0x8000, [0x91, 0x3f]) + tag(0x8004, [0xd2, 0x7a]) + tag(0x8005, [0xd2, 0x58])) : []
        let gyro = set(tag(0xe435, be32(2000)) + tag(0xe439, be32(Float(65.5).bitPattern)) + tag(0xe43a, [0x04, 0x20]) + tag(0xe43b, g)
                       + tag(0xe437, be32(UInt32(bitPattern: -3477))))
        return [UInt8](repeating: 0, count: 0x1c) + lensSet + gyro + tag(0xf010, [UInt8](repeating: 0, count: 64)) + tag(0xffff, [])
    }

    func testLensNumbers() {
        XCTAssertEqual(VideoGyro.lens16(0xd258), 0.600, accuracy: 1e-12)   // 600 mm
        XCTAssertEqual(VideoGyro.lens16(0xd27a), 0.634, accuracy: 1e-12)   // its 35 mm equivalent on 16:9
        XCTAssertEqual(VideoGyro.lens16(0xf1c4), 45.2, accuracy: 1e-9)     // focus 45.2 m
    }

    func testParseASample() throws {
        let f = try XCTUnwrap(VideoGyro.parse(sample([(655, -131, 0), (655, -131, 66)])))
        XCTAssertEqual(f.rate, 2000); XCTAssertEqual(f.rates.count, 2)
        XCTAssertEqual(f.offset, -0.003477, accuracy: 1e-12)
        XCTAssertEqual(try XCTUnwrap(f.focal35), 634, accuracy: 1e-9)
        XCTAssertEqual(f.rates[0].x, 10 * .pi / 180, accuracy: 1e-12)        // 655 / 65.5 = 10 °/s
        XCTAssertEqual(f.rates[0].y, -2 * .pi / 180, accuracy: 1e-12)
        XCTAssertEqual(f.rates[1].z, 66 / 65.5 * .pi / 180, accuracy: 1e-12)
    }

    func testNoGyroNoFrame() {
        XCTAssertNil(VideoGyro.parse([UInt8](repeating: 0, count: 40)))
        XCTAssertNil(VideoGyro.parse(Array(sample([(1, 2, 3)]).prefix(60))), "cut short: nothing read past the end")
        XCTAssertNotNil(VideoGyro.parse(sample([(1, 2, 3)], lens: false)), "no lens: the gyro still reads")
        XCTAssertNil(VideoGyro.parse(sample([(1, 2, 3)], lens: false))?.focal35)
    }

    func testMotionsFromTheGyro() throws {
        // a camera turning 1 °/s about the yaw axis, 24 frames a second of 2000 Hz readings
        let per = 83, yaw = VideoGyro.Axes.sony.yaw.axis
        let reading: (Int, Int, Int) = yaw == 0 ? (66, 0, 0) : yaw == 1 ? (0, 66, 0) : (0, 0, 66)
        let frames = (0..<10).map { _ in try! XCTUnwrap(VideoGyro.parse(sample(Array(repeating: reading, count: per)))) }
        let m = VideoGyro.motions(frames, aspect: 9.0 / 16)
        XCTAssertNil(m[0])
        let f = VideoGyro.focalWidths(focal35: 634, aspect: 9.0 / 16)
        XCTAssertEqual(f, 634 / VideoGyro.fullFrameDiagonal * (1 + 81.0 / 256).squareRoot(), accuracy: 1e-12)
        let turn = 66 / 65.5 * .pi / 180 * Double(per) / 2000
        let s = try XCTUnwrap(m[3])
        XCTAssertEqual(abs(s.tx), f * VideoGyro.gain * turn, accuracy: 1e-12)
        XCTAssertEqual(s.ty, 0, accuracy: 1e-15); XCTAssertEqual(s.turn, 0, accuracy: 1e-15); XCTAssertEqual(s.scale, 1, accuracy: 1e-12)
    }

    func testTrackSourceRoundTrips() throws {
        let t = VideoSteady.Track(width: 480, height: 270, fps: 24, times: [0, 1 / 24.0], motions: [nil, .identity], source: "gyro")
        XCTAssertEqual(try XCTUnwrap(VideoSteady.Track.parse(t.text)).source, "gyro")
        XCTAssertEqual(try XCTUnwrap(VideoSteady.Track.parse(VideoSteady.Track(width: 2, height: 2, fps: 24, times: [0], motions: [nil]).text)).source, "vision")
    }

    func box(_ type: String, _ body: [UInt8]) -> [UInt8] { be32(UInt32(8 + body.count)) + Array(type.utf8) + body }

    /// A `moov` with a video track and an `rtmd` track: 3 samples of 100 bytes, two chunks (2 + 1), 1001 / 24000 each.
    func moov(format: String = "rtmd") -> [UInt8] {
        func trak(_ fmt: String, _ handler: String) -> [UInt8] {
            let mdhd = box("mdhd", [0, 0, 0, 0] + be32(0) + be32(0) + be32(24000) + be32(3003) + [0, 0, 0, 0])
            let hdlr = box("hdlr", [0, 0, 0, 0] + be32(0) + Array(handler.utf8) + [UInt8](repeating: 0, count: 13))
            let stsd = box("stsd", [0, 0, 0, 0] + be32(1) + be32(16) + Array(fmt.utf8) + [0, 0, 0, 0, 0, 0, 0, 1])
            let stts = box("stts", [0, 0, 0, 0] + be32(1) + be32(3) + be32(1001))
            let stsc = box("stsc", [0, 0, 0, 0] + be32(2) + be32(1) + be32(2) + be32(1) + be32(2) + be32(1) + be32(1))
            let stsz = box("stsz", [0, 0, 0, 0] + be32(100) + be32(3))
            let stco = box("stco", [0, 0, 0, 0] + be32(2) + be32(5000) + be32(9000))
            let stbl = box("stbl", stsd + stts + stsc + stsz + stco)
            return box("trak", box("mdia", mdhd + hdlr + box("minf", stbl)))
        }
        return trak("avc1", "vide") + trak(format, "meta")
    }

    func testTheRtmdSamplesInTheFile() throws {
        let s = try XCTUnwrap(VideoGyro.samples(moov: moov()))
        XCTAssertEqual(s.offsets, [5000, 5100, 9000])
        XCTAssertEqual(s.sizes, [100, 100, 100])
        XCTAssertEqual(s.times[2], 2002 / 24000, accuracy: 1e-12)
        XCTAssertNil(VideoGyro.samples(moov: moov(format: "tmcd")), "no rtmd track: none")
        XCTAssertNil(VideoGyro.samples(moov: Array(moov().prefix(120))), "cut short: none, no crash")
        // in a file: ftyp, mdat, then moov at the end, as the camera writes it
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("gyro-\(UUID().uuidString).mp4")
        defer { try? FileManager.default.removeItem(at: url) }
        try Data(box("ftyp", Array("XAVC".utf8) + be32(0)) + box("mdat", [UInt8](repeating: 0, count: 64)) + box("moov", moov())).write(to: url)
        let f = try FileHandle(forReadingFrom: url); defer { try? f.close() }
        XCTAssertEqual(VideoGyro.samples(in: f), s)
    }

    func testAGyroTracksBiasIsTakenOut() throws {
        // a tripod shot read by a gyro with a bias: every frame "moves" 0.2 % of the width. Locked must not follow it.
        let n = 240
        let t = VideoSteady.Track(width: 480, height: 270, fps: 24, times: (0..<n).map { Double($0) / 24 },
                                  motions: (0..<n).map { $0 == 0 ? nil : VideoSteady.Sim(tx: 0.002) }, source: "gyro")
        let plan = try XCTUnwrap(VideoSteady.plan(t, from: 0, to: 10, mode: .locked))
        for c in plan.corrections { XCTAssertEqual(c.tx, 0, accuracy: 1e-12) }
        XCTAssertEqual(plan.crop, 0, accuracy: 1e-12)
        XCTAssertEqual(try XCTUnwrap(VideoSteady.debiased(t, 0..<n).motions[5]).tx, 0, accuracy: 1e-15)
        // the same numbers from Vision are a real pan, kept as they are (a pan with no shake: nothing to take out)
        var v = t; v.source = "vision"
        let pv = try XCTUnwrap(VideoSteady.plan(v, from: 0, to: 10, mode: .locked))
        XCTAssertFalse(pv.helps); XCTAssertEqual(pv.crop, 0)
    }
}
