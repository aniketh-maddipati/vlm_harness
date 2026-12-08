import MaskLabCore
import XCTest

// EdgeTAM's bookkeeping (EdgeTAMBank.swift) on small made-up tables, Linux too.
final class EdgeTAMBankTests: XCTestCase {
    /// 3 slots of 2 tokens, 3 pointers of 2 tokens, 2 numbers a token; an 8-wide prompt embedding.
    func tables() -> EdgeTAMTables {
        let json = """
        {"image_size": 1024, "slots": 3, "tokens": 2, "pointers": 3, "pointer_tokens": 2, "memory_dim": 2, "empty": -10000,
         "gaussian": [[1, 0, 0.5, 0.25], [0, 1, 0.5, -0.25]],
         "point_embeddings": [[10, 10, 10, 10, 10, 10, 10, 10], [20, 20, 20, 20, 20, 20, 20, 20],
                              [30, 30, 30, 30, 30, 30, 30, 30], [40, 40, 40, 40, 40, 40, 40, 40]],
         "not_a_point": [7, 7, 7, 7, 7, 7, 7, 7], "no_mem_embed": [1, 2], "stability_delta": 0.05, "stability_thresh": 0.98}
        """
        return try! JSONDecoder().decode(EdgeTAMTables.self, from: Data(json.utf8))
    }

    func testEdgeTAMNeedsItsModelFolder() {
        let base = ["c.mov", "--box", "0.1,0.1,0.2,0.2", "--tracker", "edgetam-coreml", "--out", "o"]
        XCTAssertThrowsError(try Options.parse(base)) { XCTAssertTrue("\($0)".contains("--model")) }
        XCTAssertEqual(try Options.parse(base + ["--model", "m"]).tracker, .edgetam)
    }

    func testABoxIsTwoCornersAndThePaddingPoint() {
        let t = tables()
        let pts = EdgeTAMPrompt.points(.box(Box(x: 0.25, y: 0.5, w: 0.5, h: 0.25)), side: 1024)
        XCTAssertEqual(pts.map(\.label), [2, 3])
        XCTAssertEqual(pts[1].x, 768); XCTAssertEqual(pts[1].y, 768)
        XCTAssertFalse(EdgeTAMPrompt.multimask(points: pts.count))
        let tok = EdgeTAMPrompt.tokens(pts, t)
        XCTAssertEqual(tok.count, 3 * 8)
        XCTAssertEqual(Array(tok[16...]), t.notAPoint)
        // first corner (256, 512): c = 2 · (xy + 0.5) / 1024 − 1; the first Fourier column reads x alone
        let cx = Float(2 * 256.5 / 1024 - 1)
        XCTAssertEqual(tok[0], sin(2 * .pi * cx) + 30, accuracy: 1e-5)
        XCTAssertEqual(tok[4], cos(2 * .pi * cx) + 30, accuracy: 1e-5)
    }

    func testATrackedFrameIsTwoNotAPointTokens() {
        let t = tables()
        XCTAssertEqual(EdgeTAMPrompt.tokens([], t), t.notAPoint + t.notAPoint)
        XCTAssertTrue(EdgeTAMPrompt.multimask(points: 0))
        XCTAssertTrue(EdgeTAMPrompt.multimask(points: 1))
    }

    func testWhichCandidateIsKept() {
        let ious: [Float] = [0.9, 0.2, 0.8, 0.5]
        XCTAssertTrue(EdgeTAMChoice.pick(ious: ious, multimask: true, stability0: 1, thresh: 0.98) == (2, 2))
        XCTAssertTrue(EdgeTAMChoice.pick(ious: ious, multimask: false, stability0: 0.99, thresh: 0.98) == (0, 0))
        // an unstable single mask gives way to the best of the three; the pointer stays the single mask's
        XCTAssertTrue(EdgeTAMChoice.pick(ious: ious, multimask: false, stability0: 0.5, thresh: 0.98) == (2, 0))
        let logits: [Float] = [1, 1, 0.01, -0.01, -1, -1]
        XCTAssertEqual(logits.withUnsafeBufferPointer { EdgeTAMChoice.stability($0, delta: 0.05) }, 0.5)
        XCTAssertEqual([Float](repeating: -1024, count: 4).withUnsafeBufferPointer { EdgeTAMChoice.stability($0, delta: 0.05) }, 1)
    }

    func testTheBankPutsEachFrameInItsSlot() {
        let t = tables()
        var bank = EdgeTAMBank(t)
        XCTAssertTrue(bank.isEmpty)
        func mem(_ v: Float) -> [Float] { [Float](repeating: v, count: 4) }
        bank.setPrompt(memory: mem(1), pointer: mem(-1))
        var memory = [Float](repeating: 99, count: t.bankTokens * t.memoryDim), mask = [Float](repeating: 99, count: t.bankTokens)
        func fill() { memory.withUnsafeMutableBufferPointer { m in mask.withUnsafeMutableBufferPointer { k in bank.fill(memory: m, mask: k) } } }
        fill()
        // only the prompt frame: slot 0 and the first pointer
        XCTAssertEqual(mask, [0, 0, -10000, -10000, -10000, -10000, 0, 0, -10000, -10000, -10000, -10000])
        XCTAssertEqual(Array(memory[0..<4]), mem(1)); XCTAssertEqual(Array(memory[12..<16]), mem(-1))
        bank.push(memory: mem(2), pointer: mem(-2))
        bank.push(memory: mem(3), pointer: mem(-3))
        bank.push(memory: mem(4), pointer: mem(-4))   // the oldest of three falls out: 2 frames and 2 pointers besides the prompt's
        fill()
        XCTAssertEqual(mask, [Float](repeating: 0, count: 12))
        XCTAssertEqual(Array(memory[4..<8]), mem(3))    // slot 1: two frames back
        XCTAssertEqual(Array(memory[8..<12]), mem(4))   // slot 2: the frame just before
        XCTAssertEqual(Array(memory[12..<24]), mem(-1) + mem(-4) + mem(-3))
        bank.setPrompt(memory: mem(5), pointer: mem(-5))   // a new prompt forgets the clip
        XCTAssertTrue(bank.frames.isEmpty)
    }

    func testLogitsBecomeAMaskBilinearly() {
        // 2 × 1 logits [−1, 3] to 4 × 1: centres at 0, 0.25, 0.75, 1 of the way → −1, 0, 2, 3
        let logits: [Float] = [-1, 3]
        let m = logits.withUnsafeBufferPointer { Mask.bilinear(logits: $0, width: 2, height: 1, outWidth: 4, outHeight: 1) }
        XCTAssertEqual(m.pixels, [0, 0, 255, 255])
        let same = logits.withUnsafeBufferPointer { Mask.bilinear(logits: $0, width: 2, height: 1, outWidth: 2, outHeight: 1) }
        XCTAssertEqual(same.pixels, [0, 255])
    }
}

// A start from a mask.
extension EdgeTAMBankTests {
    func testResamplingReducesWithAWiderTriangle() {
        // 4 × smaller: each output is the 8 inputs around its centre weighted 1 3 5 7 7 5 3 1 / 32; fewer at the edge
        var row = [Float](repeating: 0, count: 16)
        row[6] = 32
        let out = EdgeTAMMaskStart.resample(row, width: 16, height: 1, outWidth: 4, outHeight: 1)
        XCTAssertEqual(out[1], 7, accuracy: 1e-5)      // centre 6, inputs 2 … 9: input 6 is half a pixel from it
        XCTAssertEqual(out[2], 1, accuracy: 1e-5)      // centre 10, inputs 6 … 13: input 6 is its first
        XCTAssertEqual(out[0], 0, accuracy: 1e-5)      // centre 2, inputs 0 … 5: input 6 is outside
        // at the edge the weights that are left (5 7 7 5 3 1) are scaled to sum to 1
        row = [Float](repeating: 0, count: 16)
        row[5] = 28
        XCTAssertEqual(EdgeTAMMaskStart.resample(row, width: 16, height: 1, outWidth: 4, outHeight: 1)[0], 1, accuracy: 1e-5)
        XCTAssertEqual(EdgeTAMMaskStart.resample([1, 1, 1, 1], width: 4, height: 1, outWidth: 1, outHeight: 1)[0], 1, accuracy: 1e-6)
        // enlarging is plain bilinear with the edge repeated
        XCTAssertEqual(EdgeTAMMaskStart.resample([0, 4], width: 2, height: 1, outWidth: 4, outHeight: 1), [0, 1, 3, 4])
    }

    func testAStartMaskBecomesLogitsAndAMaskPrompt() throws {
        var t = tables()
        XCTAssertNil(EdgeTAMMaskStart.prepare(Mask.box(Box(x: 0, y: 0, w: 0.5, h: 1), width: 8, height: 8), t))   // no convolution in the tables
        t.maskDownsampleWeight = [Float](repeating: 0.5, count: 16); t.maskDownsampleBias = -1
        XCTAssertNil(EdgeTAMMaskStart.prepare(Mask(width: 8, height: 8), t))                                        // nothing in the mask
        let p = try XCTUnwrap(EdgeTAMMaskStart.prepare(Mask.box(Box(x: 0, y: 0, w: 0.5, h: 1), width: 8, height: 8), t))
        XCTAssertEqual(p.lowRes.count, 256 * 256); XCTAssertEqual(p.maskInput.count, 256 * 256)
        // the left half is in: +10 well inside, −10 well outside, 0 on the edge; the prompt is 16 × 0.5 − 1 inside
        XCTAssertEqual(p.lowRes[128 * 256 + 10], 10, accuracy: 1e-4)
        XCTAssertEqual(p.lowRes[128 * 256 + 240], -10, accuracy: 1e-4)
        XCTAssertEqual(p.lowRes[128 * 256 + 127], -p.lowRes[128 * 256 + 128], accuracy: 1e-4)
        XCTAssertEqual(p.maskInput[10], 7, accuracy: 1e-5); XCTAssertEqual(p.maskInput[240], -1, accuracy: 1e-5)
    }
}
