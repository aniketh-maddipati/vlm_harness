import XCTest
@testable import Lumina

/// Tier 0 of video ingest (`VideoBoxes`, `VideoIngest.space`): a clip built box by box the way a Sony body writes it
/// (media first, `moov` and the NonRealTimeMeta `meta` at the end) reads back its length, rate, size, codec, bit
/// depth, chroma, colour, camera and sample table from two reads; QuickTime's second `hdlr` does not change the track's
/// kind; broken or foreign bytes are an error, never a crash. Foundation only.
final class VideoBoxesTests: XCTestCase {
    // MARK: A clip, box by box

    private func be32(_ v: UInt32) -> [UInt8] { [UInt8(v >> 24), UInt8(v >> 16 & 255), UInt8(v >> 8 & 255), UInt8(v & 255)] }
    private func be16(_ v: UInt16) -> [UInt8] { [UInt8(v >> 8), UInt8(v & 255)] }
    private func box(_ t: String, _ body: [UInt8]) -> [UInt8] { be32(UInt32(8 + body.count)) + Array(t.utf8) + body }
    private func full(_ t: String, _ body: [UInt8], v: UInt8 = 0) -> [UInt8] { box(t, [v, 0, 0, 0] + body) }

    private let xml = #"<NonRealTimeMeta><Device manufacturer="Sony" modelName="ILCE-7SM3" serialNo="1"/><VideoFrame videoCodec="AVC" captureFps="23.98p" formatFps="23.98p"/><LtcChange frameCount="0" value="16324420" status="increment"/><Item name="CaptureGammaEquation" value="s-log3-cine"/></NonRealTimeMeta>"#

    /// 48 frames at 24000/1001 in 4 chunks of 12, a keyframe every 12, sizes 1000 + i; then `moov` and `meta`.
    private func sonyClip() -> (bytes: [UInt8], mdatAt: Int) {
        let ftyp = box("ftyp", Array("XAVC".utf8) + be32(0) + Array("XAVCmp42iso2".utf8))
        let sizes = (0..<48).map { 1000 + $0 }
        let mdatBody = [UInt8](repeating: 0xAB, count: sizes.reduce(0, +))
        let mdat = box("mdat", mdatBody)
        let mdatAt = ftyp.count + 8
        var chunkOffsets: [Int] = [], o = mdatAt
        for c in 0..<4 { chunkOffsets.append(o); o += sizes[(c * 12)..<(c * 12 + 12)].reduce(0, +) }

        let mvhd = full("mvhd", be32(3_000_000_000) + be32(3_000_000_000) + be32(24000) + be32(48 * 1001) + [UInt8](repeating: 0, count: 80))
        var matrix: [UInt8] = []
        for v: UInt32 in [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000] { matrix += be32(v) }
        let tkhd = full("tkhd", be32(0) + be32(0) + be32(1) + be32(0) + be32(48 * 1001) + [UInt8](repeating: 0, count: 16) + matrix + be32(3840 << 16) + be32(2160 << 16))
        let mdhd = full("mdhd", be32(0) + be32(0) + be32(24000) + be32(48 * 1001) + be32(0))
        let hdlr = full("hdlr", be32(0) + Array("vide".utf8) + [UInt8](repeating: 0, count: 12) + [0])
        let dhlr = full("hdlr", Array("dhlr".utf8) + Array("alis".utf8) + [UInt8](repeating: 0, count: 12) + [0])
        // avcC, High 4:2:2 (122): one SPS, one PPS, then chroma 2 (4:2:2) and 10-bit
        let avcC = box("avcC", [1, 122, 0, 51, 0xFF, 0xE1] + be16(4) + [0x67, 122, 0, 51] + [1] + be16(2) + [0x68, 0xCE] + [0xFC | 2, 0xF8 | 2, 0xF8 | 2, 0])
        let colr = box("colr", Array("nclx".utf8) + be16(1) + be16(1) + be16(1) + [0])
        var vse: [UInt8] = [0, 0, 0, 0, 0, 0] + be16(1) + [UInt8](repeating: 0, count: 16) + be16(3840) + be16(2160)
        vse += be32(0x480000) + be32(0x480000) + be32(0) + be16(1) + [UInt8](repeating: 0, count: 32) + be16(24) + be16(0xFFFF)
        let avc1 = box("avc1", vse + avcC + colr)
        let stsd = full("stsd", be32(1) + avc1)
        let stts = full("stts", be32(1) + be32(48) + be32(1001))
        let stsz = full("stsz", be32(0) + be32(48) + sizes.flatMap { be32(UInt32($0)) })
        let stsc = full("stsc", be32(1) + be32(1) + be32(12) + be32(1))
        let stco = full("stco", be32(4) + chunkOffsets.flatMap { be32(UInt32($0)) })
        let stss = full("stss", be32(4) + [1, 13, 25, 37].flatMap { be32(UInt32($0)) })
        let stbl = box("stbl", stsd + stts + stsz + stsc + stco + stss)
        let minf = box("minf", full("vmhd", be32(0)) + dhlr + stbl)
        let trak = box("trak", tkhd + box("mdia", mdhd + hdlr + minf))
        let moov = box("moov", mvhd + trak)
        let meta = full("meta", full("hdlr", be32(0) + Array("nrtm".utf8) + [UInt8](repeating: 0, count: 13)) + box("xml ", be32(0) + Array(xml.utf8) + [0]))
        return (ftyp + mdat + moov + meta, mdatAt)
    }

    func testASonyClipReadsFromItsMoovAlone() throws {
        let (b, mdatAt) = sonyClip()
        let data = Data(b)
        var reads: [(Int64, Int)] = []
        let info = try VideoBoxes.read(size: Int64(data.count)) { off, n in
            reads.append((off, n)); return data.subdata(in: Int(off)..<min(data.count, Int(off) + n))
        }
        let v = try XCTUnwrap(info.video)
        XCTAssertEqual(v.kind, "vide", "the data handler's hdlr under minf does not change the kind")
        XCTAssertEqual(v.format, "avc1")
        XCTAssertEqual(v.rate?.num, 24000); XCTAssertEqual(v.rate?.den, 1001)
        XCTAssertEqual(info.duration, 48 * 1001 / 24000, accuracy: 1e-9)
        XCTAssertEqual(v.width, 3840); XCTAssertEqual(v.height, 2160); XCTAssertEqual(v.rotation, 0)
        XCTAssertEqual(v.bitDepth, 10); XCTAssertEqual(v.chroma, "422"); XCTAssertEqual(v.profile, 122)
        XCTAssertEqual(v.colour, VideoBoxes.Colour(primaries: 1, transfer: 1, matrix: 1, full: false))
        XCTAssertEqual(v.keyframes, 4)
        let s = v.samples()
        XCTAssertEqual(s.count, 48)
        XCTAssertEqual(s[0].offset, Int64(mdatAt)); XCTAssertEqual(s[0].size, 1000)
        XCTAssertEqual(s[1].offset, Int64(mdatAt + 1000))
        XCTAssertEqual(s[12].offset, Int64(mdatAt + (0..<12).map { 1000 + $0 }.reduce(0, +)))
        XCTAssertEqual(s.indices.filter { s[$0].key }, [0, 12, 24, 36])
        XCTAssertEqual(s.last.map { $0.offset + Int64($0.size) }, Int64(mdatAt + (0..<48).map { 1000 + $0 }.reduce(0, +)), "the last sample ends where mdat does")
        let sony = VideoBoxes.sony(try XCTUnwrap(info.nrtXML))
        XCTAssertEqual(sony.model, "ILCE-7SM3"); XCTAssertEqual(sony.gamma, "s-log3-cine"); XCTAssertEqual(sony.timecode, "16324420")
        XCTAssertLessThanOrEqual(reads.count, 2, "the head, then where the moov is")
        XCTAssertLessThan(reads.map { $0.1 }.reduce(0, +), 2 * VideoBoxes.chunk + 1)

        var e = VideoIngest.Entry(rel: "C0001.MP4", kind: "clip", size: Int64(data.count), modified: 0)
        VideoIngest.fill(&e, info, sidecar: nil)
        XCTAssertEqual(e.fps, "24000/1001"); XCTAssertEqual(e.model, "ILCE-7SM3"); XCTAssertEqual(e.make, "Sony")
        XCTAssertEqual(e.space, "slog3", "Sony's gamma name wins over a colr that says rec709")
    }

    func testBrokenOrForeignBytesAreAnErrorNeverACrash() {
        let (b, _) = sonyClip()
        func read(_ bytes: [UInt8]) -> Result<VideoBoxes.Info, Error> {
            let d = Data(bytes)
            return Result { try VideoBoxes.read(size: Int64(d.count)) { off, n in d.subdata(in: Int(off)..<min(d.count, Int(off) + n)) } }
        }
        if case .success = read(Array("GIF89a and then some bytes".utf8)) { XCTFail("not an MP4") }
        if case .success = read(Array(b.prefix(200))) { XCTFail("cut short before the moov") }
        // every prefix and a few thousand random flips: a result or an error, nothing else
        for cut in stride(from: 0, to: b.count, by: 97) { _ = read(Array(b.prefix(cut))) }
        var g = SystemRandomNumberGenerator()
        for _ in 0..<2000 {
            var x = b
            for _ in 0..<4 { x[Int.random(in: 0..<x.count, using: &g)] = UInt8.random(in: 0...255, using: &g) }
            _ = read(x)
        }
    }

    func testTheSpaceTheLookStartsFrom() {
        let c709 = VideoBoxes.Colour(primaries: 1, transfer: 1, matrix: 1)
        XCTAssertEqual(VideoIngest.space(gamma: "s-log3-cine", colour: c709, make: "Sony", keys: [:]), "slog3")
        XCTAssertEqual(VideoIngest.space(gamma: "rec709-xvycc", colour: c709, make: "Sony", keys: [:]), "rec709")
        XCTAssertEqual(VideoIngest.space(gamma: nil, colour: .init(primaries: 9, transfer: 18, matrix: 9), make: "Apple", keys: [:]), "hlg")
        XCTAssertEqual(VideoIngest.space(gamma: nil, colour: .init(primaries: 9, transfer: 2, matrix: 9), make: "Apple", keys: [:]), "applelog")
        XCTAssertEqual(VideoIngest.space(gamma: nil, colour: .init(primaries: 9, transfer: 2, matrix: 9), make: nil, keys: [:]), "rec709", "unspecified from anyone else")
        XCTAssertEqual(VideoIngest.space(gamma: nil, colour: .init(primaries: 9, transfer: 16, matrix: 9), make: "DJI", keys: [:]), "pq")
    }
}
