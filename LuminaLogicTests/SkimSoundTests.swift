import XCTest
@testable import Lumina
#if canImport(AVFoundation)
import AVFoundation
#endif

/// Skim's sound track answer (`skimSound`): loudness as BS.1770 measures it (`SkimLoudness`: a full-scale 997 Hz sine
/// in one channel is −3.01 LUFS, in two 0.0; silence is gated out of the integrated value), the answer's form
/// (`SkimSound`: every beat row, bars, phrases as ranges, nulls where nothing was found) and, on the Mac, one file read
/// once through `SkimSoundWork` into all of it.
final class SkimSoundTests: XCTestCase {
    private let rate = 22050.0

    private func sine(_ secs: Double, amp: Float, f: Double = 997) -> [Float] {
        (0..<Int(secs * rate)).map { amp * Float(sin(2 * Double.pi * f * Double($0) / rate)) }
    }

    private func meter(_ x: [Float], channels: Int = 1) -> SkimLoudness {
        var m = SkimLoudness(rate: rate, channels: channels)
        let inter = channels == 1 ? x : x.flatMap { Array(repeating: $0, count: channels) }
        m.add(inter); m.finish()
        return m
    }

    func testAFullScaleSineIsMinus3LUFSInOneChannelAnd0InTwo() throws {
        let x = sine(10, amp: 1)
        XCTAssertEqual(try XCTUnwrap(meter(x).integrated), -3.01, accuracy: 0.15)
        XCTAssertEqual(try XCTUnwrap(meter(x, channels: 2).integrated), 0, accuracy: 0.15)
        let short = meter(x).short
        XCTAssertEqual(short.count, 100)
        XCTAssertEqual(short[50], -3.0, accuracy: 0.15)
        // 20 dB down is 20 LU down
        XCTAssertEqual(try XCTUnwrap(meter(sine(10, amp: 0.1)).integrated), -23.01, accuracy: 0.15)
    }

    func testSilenceIsGatedOut() throws {
        let tone = sine(10, amp: 0.1)
        let alone = try XCTUnwrap(meter(tone).integrated)
        let withSilence = try XCTUnwrap(meter(tone + [Float](repeating: 0, count: Int(10 * rate))).integrated)
        XCTAssertEqual(withSilence, alone, accuracy: 0.05)
        let quiet = meter([Float](repeating: 0, count: Int(5 * rate)))
        XCTAssertNil(quiet.integrated)
        XCTAssertTrue(quiet.short.allSatisfy { $0 == SkimLoudness.floor })
    }

    func testTheKWeightingTakesTheLowEndAwayAndLiftsTheTop() throws {
        let low = try XCTUnwrap(meter(sine(10, amp: 1, f: 20)).integrated)
        let high = try XCTUnwrap(meter(sine(10, amp: 1, f: 6000)).integrated)
        XCTAssertLessThan(low, -3.01 - 6)
        XCTAssertEqual(high, -3.01 + 4, accuracy: 0.6)
    }

    func testPhrasesAreRangesToTheEnd() {
        XCTAssertEqual(SkimSound.ranges([1, 9, 17], end: 30), [[1, 9], [9, 17], [17, 30]])
        XCTAssertEqual(SkimSound.ranges([], end: 30), [])
        XCTAssertEqual(SkimSound.ranges([2, 30], end: 30), [[2, 30]])
    }

    func testTheAnswersForm() throws {
        let g = SkimBeats.Grid(bpm: 120, beats: [0.5, 1, 1.5, 2], downbeats: [0.5], phrases: [0.5], learned: true)
        let own = SkimBeats.Grid(bpm: 60, beats: [0.5, 1.5], downbeats: [0.5], phrases: [0.5])
        let rows = SkimBeats.Rows(skim: own, beatthis: ([0.51, 1.0004, 1.5, 2.0], [0.51]), grid: g)
        let o = SkimSound.json(key: "k", sha: "ab", dur: 3, rate: rate, rows: rows, beatsUpTo: nil, loud: meter(sine(3, amp: 0.5)))
        XCTAssertEqual(o["v"] as? Int, 1)
        XCTAssertEqual(o["sha"] as? String, "ab")
        let beats = try XCTUnwrap(o["beats"] as? [String: Any])
        XCTAssertEqual(beats["skim"] as? [Double], [0.5, 1.5])
        XCTAssertEqual(beats["beatthis"] as? [Double], [0.51, 1.0, 1.5, 2.0])
        XCTAssertEqual(beats["grid"] as? [Double], [0.5, 1, 1.5, 2])
        XCTAssertEqual(o["bars"] as? [Double], [0.5])
        XCTAssertEqual(o["phrases"] as? [[Double]], [[0.5, 3]])
        XCTAssertEqual(o["bpm"] as? Double, 120)
        XCTAssertEqual(o["learned"] as? Bool, true)
        XCTAssertTrue(o["labels"] is NSNull)
        let lufs = try XCTUnwrap(o["lufs"] as? [String: Any])
        XCTAssertEqual((lufs["short"] as? [Double])?.count, 30)
        XCTAssertNotNil(lufs["integrated"] as? Double)
        XCTAssertNotNil(try JSONSerialization.data(withJSONObject: o))
        // no model: its row null; nothing found: every beat field null, loudness still there
        let plain = SkimSound.json(key: "k", sha: nil, dur: 3, rate: rate, rows: .init(skim: own, beatthis: nil, grid: own), beatsUpTo: nil, loud: meter([]))
        XCTAssertTrue((plain["beats"] as? [String: Any])?["beatthis"] is NSNull)
        XCTAssertTrue(plain["sha"] is NSNull)
        let none = SkimSound.json(key: "k", sha: nil, dur: 1, rate: rate, rows: nil, beatsUpTo: nil, loud: meter([]))
        for k in ["beats", "downbeats", "bars", "bpm", "phrases"] { XCTAssertTrue(none[k] is NSNull, k) }
        XCTAssertNotNil(none["lufs"] as? [String: Any])
    }

    #if canImport(AVFoundation)
    func testAFileIsReadOnceIntoItsRowsAndLoudness() async throws {
        // 12 s of clicks at 120 bpm (a louder one on each bar), stereo at 44.1 kHz, written and read back.
        let fr = 44_100.0, n = Int(12 * fr)
        var x = [Float](repeating: 0, count: n)
        for k in 0..<24 {
            let i0 = Int((0.25 + Double(k) * 0.5) * fr), a: Float = k % 4 == 0 ? 0.8 : 0.4
            for j in 0..<Int(0.03 * fr) where i0 + j < n { x[i0 + j] += a * Float(sin(2 * Double.pi * 1000 * Double(j) / fr)) * Float(exp(-Double(j) / (0.006 * fr))) }
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("skim-sound-test-\(UUID().uuidString).wav")
        defer { try? FileManager.default.removeItem(at: url) }
        let fmt = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: fr, channels: 2))
        let buf = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(n)))
        buf.frameLength = AVAudioFrameCount(n)
        for c in 0..<2 { x.withUnsafeBufferPointer { buf.floatChannelData![c].update(from: $0.baseAddress!, count: n) } }
        do {
            let file = try AVAudioFile(forWriting: url, settings: fmt.settings)
            try file.write(from: buf)
        }
        let sha = try XCTUnwrap(SkimSoundWork.sha(url))
        XCTAssertEqual(sha.count, 64)
        XCTAssertEqual(sha, sha.lowercased())
        guard case .done(let d) = await SkimSoundWork.measure(url, key: "test", sha: sha) else { return XCTFail("not read") }
        let o = try XCTUnwrap(JSONSerialization.jsonObject(with: d) as? [String: Any])
        XCTAssertEqual(try XCTUnwrap(o["dur"] as? Double), 12, accuracy: 0.05)
        XCTAssertEqual(o["sha"] as? String, sha)
        let beats = try XCTUnwrap(o["beats"] as? [String: Any])
        let grid = try XCTUnwrap(beats["grid"] as? [Double])
        XCTAssertGreaterThanOrEqual(grid.count, 18)
        XCTAssertEqual(grid, grid.sorted())
        let lufs = try XCTUnwrap(o["lufs"] as? [String: Any])
        XCTAssertEqual((lufs["short"] as? [Double])?.count ?? 0, 120, accuracy: 1)
        XCTAssertNotNil(lufs["integrated"] as? Double)
    }
    #endif
}
