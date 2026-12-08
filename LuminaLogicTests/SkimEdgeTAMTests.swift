import AVFoundation
import WebKit
import XCTest
@testable import Lumina

/// EdgeTAM behind Skim's track: the bookkeeping that is not a network (`SkimEdgeTAMBank.swift`) on small made-up
/// tables, and that a build without the models, or with the engine off, follows as it did (`SkimEdgeTAM.ready`).
final class SkimEdgeTAMTests: XCTestCase {
    /// 3 slots of 2 tokens, 3 pointers of 2 tokens, 2 numbers a token; a 4-wide prompt embedding.
    private func tables(side: Int = 1024) throws -> SkimEdgeTAMTables {
        let json = """
        {"image_size": \(side), "slots": 3, "tokens": 2, "pointers": 3, "pointer_tokens": 2, "memory_dim": 2, "empty": -10000,
         "gaussian": [[1, 0], [0, 1]],
         "point_embeddings": [[10, 10, 10, 10], [20, 20, 20, 20], [30, 30, 30, 30], [40, 40, 40, 40]],
         "not_a_point": [7, 7, 7, 7], "no_mem_embed": [1, 2, 3, 4], "stability_delta": 0.05, "stability_thresh": 0.98,
         "mask_downsample_weight": [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], "mask_downsample_bias": -1}
        """
        return try JSONDecoder().decode(SkimEdgeTAMTables.self, from: Data(json.utf8))
    }

    func testTheTablesAreCheckedBeforeTheyAreUsed() throws {
        var t = try tables()
        XCTAssertTrue(t.usable)
        XCTAssertEqual(t.bankTokens, 3 * 2 + 3 * 2); XCTAssertEqual(t.embedDim, 4); XCTAssertEqual(t.lowSide, 256)
        t.maskDownsampleWeight = [1]
        XCTAssertFalse(t.usable)
        XCTAssertFalse(try tables(side: 512).usable)
        // tables from an export without the mask start are not tables at all
        XCTAssertThrowsError(try JSONDecoder().decode(SkimEdgeTAMTables.self, from: Data(#"{"image_size": 1024}"#.utf8)))
    }

    func testABoxIsTwoCornersAndThePaddingPoint() throws {
        let t = try tables()
        let tok = SkimEdgeTAMMaths.tokens(box: LookMasks.Box(x: 0.25, y: 0.5, w: 0.5, h: 0.25), t)
        XCTAssertEqual(tok.count, 3 * 4)
        XCTAssertEqual(Array(tok[8...]), t.notAPoint)
        // first corner (256, 512): c = 2 · (xy + 0.5) / 1024 − 1; the first Fourier column reads x alone, label 2
        let cx = Float(2 * 256.5 / 1024 - 1), cy = Float(2 * 512.5 / 1024 - 1)
        XCTAssertEqual(tok[0], sin(2 * .pi * cx) + 30, accuracy: 1e-5)
        XCTAssertEqual(tok[1], sin(2 * .pi * cy) + 30, accuracy: 1e-5)
        XCTAssertEqual(tok[2], cos(2 * .pi * cx) + 30, accuracy: 1e-5)
        // second corner (768, 768), label 3
        XCTAssertEqual(tok[4], sin(2 * .pi * Float(2 * 768.5 / 1024 - 1)) + 40, accuracy: 1e-5)
        // a followed frame has no prompt: two "not a point" rows
        XCTAssertEqual(SkimEdgeTAMMaths.trackTokens(t), t.notAPoint + t.notAPoint)
    }

    func testWhichCandidateIsKept() {
        let ious: [Float] = [0.9, 0.2, 0.8, 0.5]
        XCTAssertTrue(SkimEdgeTAMMaths.pick(ious: ious, multimask: true, stability0: 1, thresh: 0.98) == (2, 2))
        XCTAssertTrue(SkimEdgeTAMMaths.pick(ious: ious, multimask: false, stability0: 0.99, thresh: 0.98) == (0, 0))
        // an unstable single mask gives way to the best of the three; the pointer stays the single mask's
        XCTAssertTrue(SkimEdgeTAMMaths.pick(ious: ious, multimask: false, stability0: 0.5, thresh: 0.98) == (2, 0))
        let logits: [Float] = [1, 1, 0.01, -0.01, -1, -1]
        XCTAssertEqual(logits.withUnsafeBufferPointer { SkimEdgeTAMMaths.stability($0, delta: 0.05) }, 0.5)
        XCTAssertEqual([Float](repeating: -1024, count: 4).withUnsafeBufferPointer { SkimEdgeTAMMaths.stability($0, delta: 0.05) }, 1)
    }

    func testTheBankPutsEachFrameInItsSlot() throws {
        let t = try tables()
        var bank = SkimEdgeTAMBank(t)
        XCTAssertTrue(bank.isEmpty)
        func mem(_ v: Float) -> [Float] { [Float](repeating: v, count: 4) }
        XCTAssertFalse(bank.setPrompt(memory: [1], pointer: mem(-1)))   // not the tables' size: refused, nothing kept
        XCTAssertTrue(bank.isEmpty)
        XCTAssertTrue(bank.setPrompt(memory: mem(1), pointer: mem(-1)))
        var memory = [Float](repeating: 99, count: t.bankTokens * t.memoryDim), mask = [Float](repeating: 99, count: t.bankTokens)
        func fill(_ b: SkimEdgeTAMBank) { memory.withUnsafeMutableBufferPointer { m in mask.withUnsafeMutableBufferPointer { k in b.fill(memory: m, mask: k) } } }
        fill(bank)
        // only the start frame: slot 0 and the first pointer
        XCTAssertEqual(mask, [0, 0, -10000, -10000, -10000, -10000, 0, 0, -10000, -10000, -10000, -10000])
        XCTAssertEqual(Array(memory[0..<4]), mem(1)); XCTAssertEqual(Array(memory[12..<16]), mem(-1))
        bank.push(memory: mem(2), pointer: mem(-2))
        bank.push(memory: mem(3), pointer: mem(-3))
        bank.push(memory: mem(4), pointer: mem(-4))   // the oldest of three falls out: 2 frames and 2 pointers besides the start's
        fill(bank)
        XCTAssertEqual(mask, [Float](repeating: 0, count: 12))
        XCTAssertEqual(Array(memory[4..<8]), mem(3))    // slot 1: two frames back
        XCTAssertEqual(Array(memory[8..<12]), mem(4))   // slot 2: the frame just before
        XCTAssertEqual(Array(memory[12..<24]), mem(-1) + mem(-4) + mem(-3))
        // the other direction starts again from the start frame alone
        let back = bank.rewound
        XCTAssertFalse(back.isEmpty); XCTAssertTrue(back.frames.isEmpty); XCTAssertTrue(back.pointerList.isEmpty)
        fill(back)
        XCTAssertEqual(mask, [0, 0, -10000, -10000, -10000, -10000, 0, 0, -10000, -10000, -10000, -10000])
        XCTAssertEqual(bank.frames.count, 2)   // the bank it came from is as it was
    }

    func testSixteenBitFloatsAreReadFromTheirBits() {
        XCTAssertEqual(SkimEdgeTAMMaths.half(0x0000), 0); XCTAssertEqual(SkimEdgeTAMMaths.half(0x3c00), 1)
        XCTAssertEqual(SkimEdgeTAMMaths.half(0xc000), -2); XCTAssertEqual(SkimEdgeTAMMaths.half(0x3555), 0.33325195, accuracy: 1e-8)
        XCTAssertEqual(SkimEdgeTAMMaths.half(0x7bff), 65504); XCTAssertEqual(SkimEdgeTAMMaths.half(0xe400), -1024)   // "nothing here" in the decoder's masks
        XCTAssertEqual(SkimEdgeTAMMaths.half(0x0001), 0x1p-24); XCTAssertEqual(SkimEdgeTAMMaths.half(0x8001), -0x1p-24)
        XCTAssertEqual(SkimEdgeTAMMaths.half(0x7c00), .infinity); XCTAssertEqual(SkimEdgeTAMMaths.half(0xfc00), -.infinity)
        XCTAssertTrue(SkimEdgeTAMMaths.half(0x7e00).isNaN)
        XCTAssertEqual(SkimEdgeTAMMaths.half(0x8000).sign, .minus)
    }

    func testLogitsBecomeAMaskBilinearly() {
        // 2 × 1 logits [−1, 3] to 4 × 1: centres at 0, 0.25, 0.75, 1 of the way → −1, 0, 2, 3
        let logits: [Float] = [-1, 3]
        let m = logits.withUnsafeBufferPointer { SkimEdgeTAMMaths.plane(logits: $0, width: 2, height: 1, outWidth: 4, outHeight: 1) }
        XCTAssertEqual(m?.values, [0, 0, 1, 1])
        // nothing over 0: no mask
        XCTAssertNil([Float](repeating: -1024, count: 4).withUnsafeBufferPointer { SkimEdgeTAMMaths.plane(logits: $0, width: 2, height: 2, outWidth: 8, outHeight: 6) })
    }

    func testResamplingReducesWithAWiderTriangle() {
        // 4 × smaller: each output is the 8 inputs around its centre weighted 1 3 5 7 7 5 3 1 / 32; fewer at the edge
        var row = [Float](repeating: 0, count: 16)
        row[6] = 32
        let out = SkimEdgeTAMMaths.resample(row, width: 16, height: 1, outWidth: 4, outHeight: 1)
        XCTAssertEqual(out[1], 7, accuracy: 1e-5)      // centre 6, inputs 2 … 9: input 6 is half a pixel from it
        XCTAssertEqual(out[2], 1, accuracy: 1e-5)      // centre 10, inputs 6 … 13: input 6 is its first
        XCTAssertEqual(out[0], 0, accuracy: 1e-5)      // centre 2, inputs 0 … 5: input 6 is outside
        // enlarging is plain bilinear with the edge repeated
        XCTAssertEqual(SkimEdgeTAMMaths.resample([0, 4], width: 2, height: 1, outWidth: 4, outHeight: 1), [0, 1, 3, 4])
        XCTAssertEqual(SkimEdgeTAMMaths.resample([1], width: 2, height: 1, outWidth: 4, outHeight: 1), [])   // not its size
    }

    func testThePicksOutlineBecomesTheStartFramesAnswer() throws {
        let t = try tables()
        // the left half of an 8 × 8 frame, as LookMasks.raster gives the pick's outline
        let half = LookMasks.raster([[.init(x: 0, y: 0), .init(x: 0.5, y: 0), .init(x: 0.5, y: 1), .init(x: 0, y: 1)]], width: 8, height: 8)
        XCTAssertNil(SkimEdgeTAMMaths.start(LookMasks.Plane(width: 8, height: 8), t))   // nothing in the mask
        let p = try XCTUnwrap(SkimEdgeTAMMaths.start(half, t))
        XCTAssertEqual(p.lowRes.count, 256 * 256); XCTAssertEqual(p.maskInput.count, 256 * 256)
        // +10 well inside, −10 well outside, 0 on the edge; the prompt is 16 × 0.5 − 1 inside and the bias outside
        XCTAssertEqual(p.lowRes[128 * 256 + 10], 10, accuracy: 1e-4)
        XCTAssertEqual(p.lowRes[128 * 256 + 240], -10, accuracy: 1e-4)
        XCTAssertEqual(p.lowRes[128 * 256 + 127], -p.lowRes[128 * 256 + 128], accuracy: 1e-4)
        XCTAssertEqual(p.maskInput[10], 7, accuracy: 1e-5); XCTAssertEqual(p.maskInput[240], -1, accuracy: 1e-5)
    }

    func testWithoutTheModelsTheTrackFollowsAsItDid() async {
        // an empty folder in place of the bundle: no models, so no engine, no turn held and nothing loaded
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("skim-edgetam-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir); SkimEdgeTAM.folder = nil; SkimEdgeTAM.enabled = true }
        SkimEdgeTAM.folder = dir
        XCTAssertNil(SkimEdgeTAM.home())
        XCTAssertFalse(SkimEdgeTAM.ready)
        let loads = await SkimEdgeTAM.Hall.shared.loads
        let none = await SkimEdgeTAM.Hall.shared.enter()
        XCTAssertNil(none)
        let after = await SkimEdgeTAM.Hall.shared.loads, holding = await SkimEdgeTAM.Hall.shared.holding
        XCTAssertEqual(after, loads); XCTAssertFalse(holding)
        // four models without their tables are not a set
        for m in SkimEdgeTAM.models { try? FileManager.default.createDirectory(at: dir.appendingPathComponent(m + ".mlmodelc"), withIntermediateDirectories: true) }
        XCTAssertNil(SkimEdgeTAM.home())
        try? Data("{}".utf8).write(to: dir.appendingPathComponent(SkimEdgeTAM.tables + ".json"))
        XCTAssertNotNil(SkimEdgeTAM.home())
        // files that are not models: the load fails, the turn is given back, the caller follows as it did
        let broken = await SkimEdgeTAM.Hall.shared.enter()
        XCTAssertNil(broken)
        let stillNone = await SkimEdgeTAM.Hall.shared.holding
        XCTAssertFalse(stillNone)
        // switched off, nothing is looked for at all
        SkimEdgeTAM.enabled = false
        XCTAssertFalse(SkimEdgeTAM.ready)
    }

    // MARK: The models themselves (a test host built on a Mac that has them)

    /// A disc a third of the way down a 320 × 180 frame, its centre `cx` of the way across: the frame, and the disc as a mask.
    private func disc(_ cx: Double) throws -> (image: CGImage, mask: LookMasks.Plane) {
        let w = 320, h = 180, r = 34.0, x0 = cx * Double(w), y0 = 0.33 * Double(h)
        let ctx = try XCTUnwrap(CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue))
        ctx.setFillColor(red: 0.25, green: 0.3, blue: 0.28, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.setFillColor(red: 0.2, green: 0.24, blue: 0.5, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: w, height: 40))   // a band along the bottom
        // drawing runs up from the bottom; the mask's rows run down from the top
        ctx.setFillColor(red: 0.9, green: 0.55, blue: 0.1, alpha: 1)
        ctx.fillEllipse(in: CGRect(x: x0 - r, y: Double(h) - y0 - r, width: 2 * r, height: 2 * r))
        var m = LookMasks.Plane(width: w, height: h)
        for y in 0..<h { for x in 0..<w where pow(Double(x) + 0.5 - x0, 2) + pow(Double(y) + 0.5 - y0, 2) < r * r { m[x, y] = 1 } }
        return (try XCTUnwrap(ctx.makeImage()), m)
    }

    func testWithTheModelsAThingIsFollowedBothWaysAndTheModelsAreLetGo() async throws {
        SkimEdgeTAM.folder = nil; SkimEdgeTAM.enabled = true
        guard SkimEdgeTAM.ready else {
            throw XCTSkip("the test host carries no EdgeTAM models (Scripts/embed_ask_models.sh found none at ~/LuminaEvidence/edgetam/ship), or Core ML has no GPU here")
        }
        let hall = SkimEdgeTAM.Hall.shared
        let loads = await hall.loads, drops = await hall.drops
        let entered = await hall.enter()
        let models = try XCTUnwrap(entered)
        let holding = await hall.holding
        XCTAssertTrue(holding)
        do {
            // from the pick's own mask: the start frame read back finds it, and it is followed as it moves
            let tam = try SkimEdgeTAM.Session(models)
            XCTAssertFalse(tam.started)
            XCTAssertThrowsError(try tam.next(try disc(0.3).image))                                // nothing to follow yet
            XCTAssertFalse(try tam.start(try disc(0.3).image, mask: LookMasks.Plane(width: 320, height: 180)))   // an empty mask starts nothing
            XCTAssertTrue(try tam.start(try disc(0.3).image, mask: try disc(0.3).mask))
            XCTAssertTrue(try tam.finds(try disc(0.3).image))
            for k in 1...4 {
                let d = try disc(0.3 + 0.04 * Double(k))
                let a = try tam.next(d.image)
                XCTAssertGreaterThan(LookMasks.iou(try XCTUnwrap(a.mask), d.mask), 0.8, "frame \(k) forward")
                XCTAssertGreaterThan(a.there, 0.5); XCTAssertGreaterThan(a.fit, 0.5)
            }
            // back from the same start frame, the other way
            tam.rewind()
            for k in 1...3 {
                let d = try disc(0.3 - 0.04 * Double(k))
                XCTAssertGreaterThan(LookMasks.iou(try XCTUnwrap(try tam.next(d.image).mask), d.mask), 0.8, "frame \(k) back")
            }
            // a frame without the thing has no mask, and the thing is found again when it is back
            let ground = try disc(-0.5)
            XCTAssertNil(try tam.next(ground.image).mask)
            let again = try disc(0.2)
            XCTAssertGreaterThan(LookMasks.iou(try XCTUnwrap(try tam.next(again.image).mask), again.mask), 0.8)

            // from a box, when nothing was outlined there: the model's own mask for the box
            let boxed = try SkimEdgeTAM.Session(models)
            let d = try disc(0.5)
            let b = try XCTUnwrap(LookMasks.box(d.mask))
            XCTAssertGreaterThan(LookMasks.iou(try XCTUnwrap(try boxed.start(d.image, box: b).mask), d.mask), 0.8)
            XCTAssertTrue(try boxed.finds(d.image))
            let next = try disc(0.55)
            XCTAssertGreaterThan(LookMasks.iou(try XCTUnwrap(try boxed.next(next.image).mask), next.mask), 0.8)
        } catch { await hall.leave(); throw error }
        // the turn given back with no follow waiting: the models are let go
        await hall.leave()
        let after = await hall.loads, dropped = await hall.drops, held = await hall.holding
        XCTAssertEqual(after, loads + 1); XCTAssertEqual(dropped, drops + 1); XCTAssertFalse(held)
    }
}

// MARK: Through the bridge (what the page calls: skimTrack, skimTrackPoll, skimTrack end)

extension SkimEdgeTAMTests {
    @MainActor final class NoChooser: SetsChooser {
        func chooseSource(allowsDirectories: Bool) async -> URL? { nil }
        func chooseDestination(label: String, suggested: URL?, refusal: String?) async -> URL? { nil }
        func chooseCard(name: String, at: URL, refusal: String?) async -> URL? { nil }
    }

    final class Message: WKScriptMessage {
        private let payload: Any
        init(_ payload: Any) { self.payload = payload; super.init() }
        override var body: Any { payload }
        override var name: String { "lumina" }
    }

    /// Where the disc's centre is across frame `k` of the clip below.
    private func across(_ k: Int) -> Double { 0.25 + 0.015 * Double(k) }

    /// A 320 × 180 H.264 clip of `frames` frames at 24 a second: `disc`, moving right 1.5 % of the width a frame.
    private func clip(at url: URL, frames: Int) async throws {
        let w = 320, h = 180
        let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h])
        let attrs: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h]
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: attrs)
        writer.add(input)
        XCTAssertTrue(writer.startWriting())
        writer.startSession(atSourceTime: .zero)
        for k in 0..<frames {
            var made: CVPixelBuffer?
            CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, attrs as CFDictionary, &made)
            let buffer = try XCTUnwrap(made)
            CVPixelBufferLockBaseAddress(buffer, [])
            let ctx = try XCTUnwrap(CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
                                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue))
            ctx.draw(try disc(across(k)).image, in: CGRect(x: 0, y: 0, width: w, height: h))
            CVPixelBufferUnlockBaseAddress(buffer, [])
            var waited = 0
            while !input.isReadyForMoreMediaData, waited < 5000 { try await Task.sleep(nanoseconds: 1_000_000); waited += 1 }
            XCTAssertTrue(adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(k), timescale: 24)), "frame \(k) written")
        }
        input.markAsFinished()
        await writer.finishWriting()
        XCTAssertEqual(writer.status, .completed, "\(String(describing: writer.error))")
    }

    /// The page's own three calls on a clip in the opened folder: the track started on the disc at frame 10, polled to
    /// its end, let go. What followed it, the track's state, and every followed frame as the page gets it.
    private func followedThroughTheBridge(frames n: Int) async throws -> (engine: String?, tam: Int, state: String?, frames: [[String: Any]], gone: Bool,
                                                                          said: String?, saidMs: Double?) {
        let fm = FileManager.default
        let root = fm.temporaryDirectory.appendingPathComponent("skim-edgetam-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
        let folder = root.appendingPathComponent("clips", isDirectory: true)
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: root) }
        let url = folder.appendingPathComponent("C0001.mov")
        try await clip(at: url, frames: n)

        // the bridge answers Skim's ops on Skim's side of the window only
        SetsPage.choose(.skim)
        defer { SetsPage.choose(.pick) }
        let b = SetsBridge(chooser: NoChooser(), supportDir: root.appendingPathComponent("support", isDirectory: true))
        b.skimOpened([url])
        func call(_ body: [String: Any]) async -> Any? { await b.userContentController(WKUserContentController(), didReceive: Message(body)).0 }
        let id = "t-\(UUID().uuidString.prefix(8))"
        let started = await call(["op": "skimTrack", "id": id, "path": "C0001.mov", "kind": "object", "t": 10.0 / 24,
                                  "box": [across(10) - 0.13, 0.33 - 0.22, 0.26, 0.44]])
        XCTAssertEqual(started as? Bool, true)
        var state: String?, got: [[String: Any]] = [], said: String?, saidMs: Double?
        for _ in 0..<600 {                                         // at most a minute
            let p = await call(["op": "skimTrackPoll", "id": id, "from": got.count]) as? [String: Any]
            got += p?["frames"] as? [[String: Any]] ?? []
            state = p?["state"] as? String
            said = p?["engine"] as? String; saidMs = p?["engineMs"] as? Double
            if state != "run", got.count >= (p?["n"] as? Int ?? 0) { break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        let e = SkimTracker.shared.engine(id)
        let ended = await call(["op": "skimTrack", "id": id, "end": true])
        XCTAssertEqual(ended as? Bool, true)
        let after = await call(["op": "skimTrackPoll", "id": id])
        return (e?.engine, e?.frames ?? 0, state, got, after is NSNull, said, saidMs)
    }

    func testThePagesTrackThroughTheBridgeIsEdgeTAMsBothWays() async throws {
        SkimEdgeTAM.folder = nil; SkimEdgeTAM.enabled = true
        guard SkimEdgeTAM.ready else {
            throw XCTSkip("the test host carries no EdgeTAM models (Scripts/embed_ask_models.sh found none at ~/LuminaEvidence/edgetam/ship), or Core ML has no GPU here")
        }
        let n = 24
        let r = try await followedThroughTheBridge(frames: n)
        XCTAssertEqual(r.state, "done")
        XCTAssertEqual(r.engine, "edgetam")
        XCTAssertEqual(r.said, "edgetam", "the poll says which tracker followed (the Viewer's facts show it)")
        XCTAssertGreaterThan(r.saidMs ?? 0, 0, "and the ms a followed frame took")
        XCTAssertEqual(r.frames.count, n, "every frame of the clip, both ways from frame 10")
        XCTAssertEqual(r.tam, r.frames.count - 1, "every frame but the chosen one is the model's")
        XCTAssertTrue(r.gone, "a track let go is not there to poll")
        var seen = Set<Int>()
        for f in r.frames {
            let t = try XCTUnwrap(f["t"] as? Double), k = Int((t * 24).rounded())
            seen.insert(k)
            XCTAssertEqual(f["held"] as? Bool, true, "frame \(k) held")
            let box = try XCTUnwrap(f["box"] as? [Double], "frame \(k) has its box")
            XCTAssertEqual(box[0] + box[2] / 2, across(k), accuracy: 0.04, "frame \(k): the box is on the disc")
            XCTAssertEqual(box[1] + box[3] / 2, 0.33, accuracy: 0.06, "frame \(k): the box is on the disc")
            XCTAssertEqual(box[2], 2 * 34.0 / 320, accuracy: 0.06, "frame \(k): the box is the disc's size")
            let outline = try XCTUnwrap(f["outline"] as? [[[Double]]], "frame \(k) has its outline")
            XCTAssertGreaterThan(outline.first?.count ?? 0, 8, "frame \(k): an outline, not a box")
        }
        XCTAssertEqual(seen, Set(0..<n), "frames before the chosen one too")
        // the follow over, the models are let go
        var held = true
        for _ in 0..<50 where held { held = await SkimEdgeTAM.Hall.shared.holding; if held { try await Task.sleep(nanoseconds: 100_000_000) } }
        XCTAssertFalse(held)
    }

    func testThePagesTrackThroughTheBridgeWithoutTheModelsIsVisions() async throws {
        SkimEdgeTAM.folder = nil; SkimEdgeTAM.enabled = false
        defer { SkimEdgeTAM.enabled = true }
        let r = try await followedThroughTheBridge(frames: 12)
        XCTAssertEqual(r.engine, "vision")
        XCTAssertEqual(r.said, "vision")
        XCTAssertNil(r.saidMs, "no model frame, no model ms")
        XCTAssertEqual(r.tam, 0)
        XCTAssertNotEqual(r.state, "run", "the track ends")
        XCTAssertTrue(r.gone)
    }
}
