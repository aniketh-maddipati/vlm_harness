import XCTest
@testable import Lumina

/// The beat and bar grid (`SkimBeats`): a drum loop with a known tempo, starting mid-bar, found to its beats, bar
/// lines and first phrase; silence and too little refused. The learned tracker's path with a stand-in model: the
/// log-mel front end (`SkimMel`), the song cut into chunks and put back, the peaks, the beats moved onto the onsets,
/// and this file's own grid when there is no model or it fails. Accuracy on songs (and the real model, through Core
/// ML) is measured by `Tools/videoeval/beats`.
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

    // MARK: the learned tracker's path

    func testTheMelBandsAreSlaneysTriangles() {
        XCTAssertEqual(SkimMel.filters.count, 128)
        XCTAssertTrue(SkimMel.filters.allSatisfy { !$0.isEmpty })
        // a 1 kHz tone is loudest in the band whose triangle peaks nearest 1 kHz, every frame 441 samples on
        let n = 22050, x = (0..<n).map { Float(0.5 * sin(2 * Double.pi * 1000 * Double($0) / 22050)) }
        let s = SkimMel.spect(x)
        XCTAssertEqual(s.frames, 1 + n / 441)
        let row = Array(s.values[(s.frames / 2) * 128..<(s.frames / 2 + 1) * 128])
        let top = row.indices.max { row[$0] < row[$1] }!
        let hz = 22050.0 / 1024
        let peakHz = SkimMel.filters[top].max { $0.1 < $1.1 }.map { Double($0.0) * hz }!
        XCTAssertEqual(peakHz, 1000, accuracy: 60)
        XCTAssertEqual(SkimMel.spect([Float](repeating: 0, count: 300)).frames, 0)
    }

    func testTheSongIsCutIntoChunksAndPutBack() throws {
        // A stand-in model that answers each frame with what it was given: the song's frames come back in place,
        // whatever chunk they were read from.
        let n = 4000, w = SkimMel.bands
        let spect = (0..<(n * w)).map { Float($0 / w + 1) }
        var calls = 0
        let echo: B.Model = { input in
            calls += 1
            let frames = (0..<B.chunk).map { input[$0 * SkimMel.bands] }
            return (frames, frames.map { -$0 })
        }
        let out = try XCTUnwrap(B.logits(spect, frames: n, model: echo))
        XCTAssertEqual(calls, 3)
        for g in 0..<n { XCTAssertEqual(out.beat[g], Float(g + 1)); XCTAssertEqual(out.downbeat[g], -Float(g + 1)) }
        XCTAssertNil(B.logits(spect, frames: n, model: { _ in nil }))
    }

    func testPeaksAreTheTopsAboveZeroNeighboursMerged() {
        var v = [Float](repeating: -5, count: 500)
        v[50] = 3; v[51] = 3          // a flat top: one beat between them
        v[120] = 2; v[122] = 1        // a smaller peak within 3 frames: not one
        v[200] = -0.5                 // under 0: not a beat
        v[300] = 0.1
        XCTAssertEqual(B.peaks(v), [50.5 / 50, 120.0 / 50, 300.0 / 50])
    }

    func testWithoutTheModelTheGridIsThisFilesOwn() {
        let x = song(bpm: 104, secs: 12, first: 0.37, phase: 1).x
        XCTAssertEqual(B.learned(x, rate: rate, model: nil), B.find(x, rate: rate))
        XCTAssertEqual(B.learned(x, rate: rate, model: { _ in nil }), B.find(x, rate: rate))
        XCTAssertEqual(B.learned(x, rate: rate, model: nil)?.learned, false)
    }

    func testTheModelsBeatsLandOnTheOnsetsWithPhrasesOnItsBars() throws {
        // A stand-in model that knows the song: a beat logit at each true beat, 12 ms late and on its 20 ms frames, a
        // downbeat logit on each true bar line. The grid is its beats moved onto the onsets, its bar lines, learned.
        let (x, beats, downs) = song(bpm: 104, secs: 24, first: 0.37, phase: 1)
        let n = SkimMel.spect(x).frames
        var starts = Array(stride(from: -B.border, to: n - B.border, by: B.chunk - 2 * B.border))
        if n > B.chunk - 2 * B.border { starts[starts.count - 1] = n - (B.chunk - B.border) }
        var order = Array(starts.reversed())
        let knows: B.Model = { _ in
            let s = order.removeFirst()
            var b = [Float](repeating: -9, count: B.chunk), d = b
            for t in beats { let f = Int(((t + 0.012) * 50).rounded()) - s; if f >= 0 && f < B.chunk { b[f] = 4 } }
            for t in downs { let f = Int(((t + 0.012) * 50).rounded()) - s; if f >= 0 && f < B.chunk { d[f] = 4 } }
            return (b, d)
        }
        let g = try XCTUnwrap(B.learned(x, rate: rate, model: knows))
        XCTAssertTrue(g.learned)
        XCTAssertEqual(g.bpm, 104, accuracy: 104 * 0.04)
        XCTAssertGreaterThanOrEqual(g.beats.count, beats.count - 1)
        let errs = beats.dropFirst().dropLast().map { b in g.beats.map { abs($0 - b) }.min()! }
        XCTAssertLessThan(errs.sorted()[errs.count / 2], 0.008, "onto the onsets, not late")
        XCTAssertEqual(g.downbeats.count, downs.count)
        for (a, b) in zip(g.downbeats, downs) { XCTAssertEqual(a, b, accuracy: 0.035) }
        XCTAssertEqual(g.phrases.first, g.downbeats.first)
        XCTAssertEqual(B.json(g)["learned"] as? Bool, true)
        // Every row: this file's own, the model's own (not moved onto the onsets: still late), and the grid of both.
        order = Array(starts.reversed())
        let r = try XCTUnwrap(B.rows(x, rate: rate, model: knows))
        XCTAssertEqual(r.grid, g)
        XCTAssertEqual(r.skim, B.find(x, rate: rate))
        let raw = try XCTUnwrap(r.beatthis)
        let late = beats.dropFirst().dropLast().map { b in raw.beats.min { abs($0 - b) < abs($1 - b) }! - b }.sorted()
        XCTAssertEqual(late[late.count / 2], 0.012, accuracy: 0.011)
        XCTAssertEqual(raw.downbeats.count, downs.count)
        XCTAssertNil(B.rows(x, rate: rate, model: nil)?.beatthis)
    }
}
