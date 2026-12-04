import XCTest
@testable import Lumina

/// The beat and bar grid (`SkimBeats`): a drum loop with a known tempo, starting mid-bar, found to its beats, bar
/// lines and first phrase; silence and too little refused. Accuracy on songs is measured by `Tools/videoeval/beats`.
final class SkimBeatsTests: XCTestCase {
    typealias B = SkimBeats
    private let rate = 22050.0

    private struct Rng {
        var s: UInt64
        mutating func next() -> Float { s = s &* 6364136223846793005 &+ 1442695040888963407; return Float(Int64(bitPattern: s >> 11) % 2000) / 1000 - 1 }
    }

    /// `secs` of 4/4 at `bpm`, the first beat at `first` s and on beat `phase` of its bar: a kick on 1, a snare on 3, a
    /// hat on every beat and between; a low note that changes every bar under it.
    private func song(bpm: Double, secs: Double, first: Double, phase: Int) -> (x: [Float], beats: [Double], downs: [Double]) {
        var r = Rng(s: 7), x = [Float](repeating: 0, count: Int(secs * rate))
        let T = 60 / bpm
        var beats = [Double](), downs = [Double]()
        func hit(_ t: Double, _ f: (Int) -> Float, _ len: Double) {
            let i0 = Int(t * rate)
            for j in 0..<Int(len * rate) where i0 + j < x.count { x[i0 + j] += f(j) }
        }
        var k = 0, t = first
        while t < secs - 0.2 {
            let pos = (k + phase) % 4
            beats.append(t); if pos == 0 { downs.append(t) }
            if pos == 0 { hit(t, { j in 0.8 * Float(sin(2 * Double.pi * 55 * Double(j) / self.rate) * exp(-Double(j) / (0.08 * self.rate))) }, 0.3) }
            if pos == 2 { hit(t, { j in 0.4 * r.next() * Float(exp(-Double(j) / (0.03 * self.rate))) }, 0.15) }
            for h in [t, t + T / 2] { hit(h, { j in 0.12 * r.next() * Float(exp(-Double(j) / (0.006 * self.rate))) }, 0.04) }
            k += 1; t = first + Double(k) * T
        }
        // a quiet bass line, one note a bar
        let notes = [110.0, 130.8, 98.0, 146.8]
        for (b, d) in downs.enumerated() {
            let f = notes[b % 4]
            hit(d, { j in 0.05 * Float(sin(2 * Double.pi * f * Double(j) / self.rate)) }, min(4 * T, secs - d))
        }
        return (x, beats, downs)
    }

    func testADrumLoopGivesItsTempoBeatsAndBars() throws {
        let (x, beats, downs) = song(bpm: 104, secs: 24, first: 0.37, phase: 1)
        let g = try XCTUnwrap(B.find(x, rate: rate))
        XCTAssertEqual(g.bpm, 104, accuracy: 104 * 0.04)
        // every true beat has a found one within a frame at 24 fps, most within 12 ms
        var errs = [Double]()
        for b in beats.dropFirst().dropLast() { errs.append(g.beats.map { abs($0 - b) }.min()!) }
        XCTAssertLessThanOrEqual(errs.max()!, 0.035, "\(errs.max()!)")
        XCTAssertLessThan(errs.sorted()[errs.count / 2], 0.012)
        // bar lines on the kick, not a beat off; the first phrase starts on a bar line
        let hits = downs.filter { d in g.downbeats.contains { abs($0 - d) < 0.0417 } }.count
        XCTAssertGreaterThanOrEqual(Double(hits) / Double(downs.count), 0.8, "\(g.downbeats) vs \(downs)")
        XCTAssertEqual(g.phrases.first, g.downbeats.first)
    }

    func testSilenceAndTooLittleAreRefused() {
        XCTAssertNil(B.find([Float](repeating: 0, count: Int(10 * rate)), rate: rate))
        XCTAssertNil(B.find(song(bpm: 120, secs: 3, first: 0.1, phase: 0).x, rate: rate))
    }

    func testTheJSON() {
        XCTAssertEqual(B.json(nil)["ok"] as? Bool, false)
        let j = B.json(B.Grid(bpm: 120.004, beats: [0.50049, 1.0], downbeats: [0.50049], phrases: [0.50049]))
        XCTAssertEqual(j["ok"] as? Bool, true); XCTAssertEqual(j["bpm"] as? Double, 120); XCTAssertEqual(j["beats"] as? [Double], [0.5, 1])
        XCTAssertNoThrow(try JSONSerialization.data(withJSONObject: j))
    }
}
