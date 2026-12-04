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
        XCTAssertEqual(abs(s.tx), f * turn, accuracy: 1e-12)
        XCTAssertEqual(s.ty, 0, accuracy: 1e-15); XCTAssertEqual(s.turn, 0, accuracy: 1e-15); XCTAssertEqual(s.scale, 1, accuracy: 1e-12)
    }

    func testTrackSourceRoundTrips() throws {
        let t = VideoSteady.Track(width: 480, height: 270, fps: 24, times: [0, 1 / 24.0], motions: [nil, .identity], source: "gyro")
        XCTAssertEqual(try XCTUnwrap(VideoSteady.Track.parse(t.text)).source, "gyro")
        XCTAssertEqual(try XCTUnwrap(VideoSteady.Track.parse(VideoSteady.Track(width: 2, height: 2, fps: 24, times: [0], motions: [nil]).text)).source, "vision")
    }
}
