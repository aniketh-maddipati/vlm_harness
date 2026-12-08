import AVFoundation
import CoreMedia
import CryptoKit
import Foundation
import VideoToolbox

/// **Video ingest, tier 2: one pass over a clip's bytes feeds the hash and the proxy.** The file is read once, front
/// to back, in 8 MB reads that bypass the OS cache (`F_NOCACHE`): every byte goes into SHA-256, and the video samples
/// the tier-0 sample table points at are cut out of the same buffers and handed to VideoToolbox, which decodes them
/// straight to proxy size (the decoder scales) and encodes each frame on its own (all-intra HEVC, 10-bit when the
/// source is), so any frame of the proxy decodes without its neighbours: what scrubbing needs. The proxy keeps the
/// clip's presentation times exactly, so a time on the proxy is the same time on the source.
///
/// Read only on the clip; the proxy goes into `VideoProxyCache` (the app's own caches) under its partial name until
/// it is finished. The clip's sound is not in the proxy (sound-sync reads it; the source plays at rest).
nonisolated final class VideoProxyMaker: @unchecked Sendable {
    static let edge = 960
    static let readChunk = 8 << 20
    /// HEVC quality 0…1 for the all-intra frames. Measured on a7m3-day1 (4K 100 Mbit/s H.264): 0.55 → 3 % of the
    /// source, 0.7 → 7 %, 0.8 → 12 %, 0.9 → 22 %; luma PSNR against the source scaled by AVFoundation stays at 30–33 dB
    /// for all of them (the two scalers differ), 46–51 dB at 240 px.
    static let quality = 0.7

    struct Result: Sendable, Codable {
        var sha256: String
        var bytesRead: Int64
        var frames: Int
        var outBytes: Int64
        var ms: Double
        var clipSeconds: Double
        var width: Int, height: Int
        var tenBit: Bool
        var outOfOrder: Int
    }

    enum Failure: Error, CustomStringConvertible {
        case noVideo, unsupported(String), samplesOutOfOrder, format(OSStatus), decoder(OSStatus), encoder(OSStatus), writer(String), cancelled
        var description: String {
            switch self {
            case .noVideo: return "no video track"
            case let .unsupported(f): return "can't make a proxy of \(f)"
            case .samplesOutOfOrder: return "samples not in file order"
            case let .format(s): return "format description \(s)"
            case let .decoder(s): return "decoder \(s)"
            case let .encoder(s): return "encoder \(s)"
            case let .writer(w): return "writer \(w)"
            case .cancelled: return "stopped"
            }
        }
    }

    /// The proxy's size: the clip's aspect, `edge` on the long side (never larger than the clip), even numbers.
    static func size(width: Int, height: Int, edge: Int = edge) -> (Int, Int) {
        let s = min(1, Double(edge) / Double(max(width, height, 1)))
        func even(_ v: Double) -> Int { max(2, Int((v / 2).rounded()) * 2) }
        return (even(Double(width) * s), even(Double(height) * s))
    }

    static func fourcc(_ s: String) -> FourCharCode { s.utf8.prefix(4).reduce(0) { $0 << 8 | FourCharCode($1) } }

    /// Makes `src`'s proxy at `out` (a new file). `cancel` is asked between reads.
    static func make(src: URL, info: VideoBoxes.Info, to out: URL, edge: Int = edge, quality: Double = quality, cancel: @escaping () -> Bool = { false }) throws -> Result {
        let t0 = DispatchTime.now().uptimeNanoseconds
        guard let v = info.video, v.width > 0, v.height > 0, v.timescale > 0 else { throw Failure.noVideo }
        let samples = v.samples(), times = v.times()
        guard !samples.isEmpty, times.count == samples.count else { throw Failure.noVideo }
        for i in 1..<samples.count where samples[i].offset < samples[i - 1].offset { throw Failure.samplesOutOfOrder }
        let tenBit = (v.bitDepth ?? 8) > 8
        let (pw, ph) = size(width: v.width, height: v.height, edge: edge)

        // The source's format description, from its own configuration box and colour.
        var ext: [CFString: Any] = [:]
        if let c = v.config { ext[kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms] = [c.type: c.body] }
        if let c = v.colour {
            if let p = CVColorPrimariesGetStringForIntegerCodePoint(Int32(c.primaries))?.takeUnretainedValue() { ext[kCMFormatDescriptionExtension_ColorPrimaries] = p }
            if let t = CVTransferFunctionGetStringForIntegerCodePoint(Int32(c.transfer))?.takeUnretainedValue() { ext[kCMFormatDescriptionExtension_TransferFunction] = t }
            if let m = CVYCbCrMatrixGetStringForIntegerCodePoint(Int32(c.matrix))?.takeUnretainedValue() { ext[kCMFormatDescriptionExtension_YCbCrMatrix] = m }
            if let f = c.full { ext[kCMFormatDescriptionExtension_FullRangeVideo] = f }
        }
        var fd: CMFormatDescription?
        var st = CMVideoFormatDescriptionCreate(allocator: nil, codecType: fourcc(v.format), width: Int32(v.width), height: Int32(v.height),
                                                extensions: ext as CFDictionary, formatDescriptionOut: &fd)
        guard st == noErr, let fd else { throw Failure.format(st) }

        // Decoder: straight to proxy size.
        let pix = tenBit ? kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        let attrs: [CFString: Any] = [kCVPixelBufferPixelFormatTypeKey: pix, kCVPixelBufferWidthKey: pw, kCVPixelBufferHeightKey: ph,
                                      kCVPixelBufferIOSurfacePropertiesKey: [:] as [CFString: Any]]
        var ds: VTDecompressionSession?
        st = VTDecompressionSessionCreate(allocator: nil, formatDescription: fd, decoderSpecification: nil, imageBufferAttributes: attrs as CFDictionary,
                                          outputCallback: nil, decompressionSessionOut: &ds)
        guard st == noErr, let ds else { throw Failure.unsupported(v.format) }
        defer { VTDecompressionSessionInvalidate(ds) }

        // Encoder: every frame a keyframe.
        var cs: VTCompressionSession?
        st = VTCompressionSessionCreate(allocator: nil, width: Int32(pw), height: Int32(ph), codecType: kCMVideoCodecType_HEVC,
                                        encoderSpecification: [kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder: true] as CFDictionary,
                                        imageBufferAttributes: nil, compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &cs)
        guard st == noErr, let cs else { throw Failure.encoder(st) }
        defer { VTCompressionSessionInvalidate(cs) }
        VTSessionSetProperty(cs, key: kVTCompressionPropertyKey_ProfileLevel, value: tenBit ? kVTProfileLevel_HEVC_Main10_AutoLevel : kVTProfileLevel_HEVC_Main_AutoLevel)
        VTSessionSetProperty(cs, key: kVTCompressionPropertyKey_MaxKeyFrameInterval, value: 1 as CFNumber)
        VTSessionSetProperty(cs, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
        VTSessionSetProperty(cs, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanFalse)
        VTSessionSetProperty(cs, key: kVTCompressionPropertyKey_Quality, value: max(0, min(1, quality)) as CFNumber)

        // Writer: the encoder's samples as they are.
        try? FileManager.default.removeItem(at: out)
        let writer: AVAssetWriter
        do { writer = try AVAssetWriter(outputURL: out, fileType: .mov) } catch { throw Failure.writer("\(error)") }
        // The clip's own timescale (24000 for 23.976): the writer's default 600 rounds 1001/24000 to 1/24, and a time on
        // the proxy would then show the neighbouring frame of the source's (measured: PSNR 16 dB where 46 is right).
        writer.movieTimeScale = CMTimeScale(v.timescale)
        let sink = Sink(writer: writer, rotation: v.rotation, timescale: CMTimeScale(v.timescale))

        // Decoders hand frames back in decode order (measured, temporal processing or not): put them in
        // presentation order before the encoder, holding as many as the clip's B-frames reach back.
        let reach = Int((v.ctts.map(\.offset).max() ?? 0) / max(1, v.stts.first?.delta ?? 1)) + 2
        let order = Reorder(depth: min(32, max(2, reach))) { image, pts, dur in
            let es = VTCompressionSessionEncodeFrame(cs, imageBuffer: image, presentationTimeStamp: pts, duration: dur, frameProperties: nil,
                                                     infoFlagsOut: nil) { status, _, sb in
                guard status == noErr, let sb else { sink.fail("encode \(status)"); return }
                sink.append(sb)
            }
            if es != noErr { sink.fail("encode \(es)") }
        }

        let tscale = CMTimeScale(v.timescale)
        let frameDur = CMTime(value: v.stts.max(by: { $0.count < $1.count })?.delta ?? 1, timescale: tscale)

        // One pass over the file.
        let h = try FileHandle(forReadingFrom: src)
        defer { try? h.close() }
        _ = fcntl(h.fileDescriptor, F_NOCACHE, 1)
        var hasher = SHA256()
        var win = Data(), winStart: Int64 = 0, read: Int64 = 0, k = 0
        let n = samples.count
        var failure: Failure?
        while true {
            if cancel() { failure = .cancelled; break }
            guard let d = try h.read(upToCount: readChunk), !d.isEmpty else { break }
            hasher.update(data: d)
            read += Int64(d.count)
            win.append(d)
            while k < n, samples[k].offset + Int64(samples[k].size) <= winStart + Int64(win.count) {
                let s = Int(samples[k].offset - winStart), e = s + Int(samples[k].size)
                if s >= 0 {
                    let pts = CMTime(value: times[k].pts, timescale: tscale), dts = CMTime(value: times[k].dts, timescale: tscale)
                    if let sb = sampleBuffer(win, s..<e, fd, pts: pts, dts: dts, dur: frameDur) {
                        st = VTDecompressionSessionDecodeFrame(ds, sampleBuffer: sb, flags: [._EnableAsynchronousDecompression, ._EnableTemporalProcessing],
                                                               infoFlagsOut: nil) { status, _, image, pts, dur in
                            guard status == noErr, let image else { sink.fail("decode \(status)"); return }
                            order.push(image, pts, dur)
                        }
                        if st != noErr { failure = .decoder(st); break }
                    }
                }
                k += 1
            }
            if failure != nil || sink.failed != nil { break }
            // Keep only what the next sample still needs.
            let keep = k < n ? max(0, samples[k].offset - winStart) : Int64(win.count)
            let drop = Int(min(keep, Int64(win.count)))
            if drop > 0 { win = win.subdata(in: drop..<win.count); winStart += Int64(drop) }
        }
        VTDecompressionSessionFinishDelayedFrames(ds)
        VTDecompressionSessionWaitForAsynchronousFrames(ds)
        order.flush()
        VTCompressionSessionCompleteFrames(cs, untilPresentationTimeStamp: .invalid)
        if let f = failure ?? sink.failed.map({ Failure.writer($0) }) { sink.cancel(); throw f }
        guard sink.finish() else { throw Failure.writer(writer.error.map { "\($0)" } ?? "not finished") }
        let outBytes = ((try? FileManager.default.attributesOfItem(atPath: out.path))?[.size] as? NSNumber)?.int64Value ?? 0
        let digest = hasher.finalize().map { String(format: "%02x", $0) }.joined()
        return Result(sha256: digest, bytesRead: read, frames: sink.count, outBytes: outBytes,
                      ms: Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6, clipSeconds: v.seconds, width: pw, height: ph,
                      tenBit: tenBit, outOfOrder: sink.disorder)
    }

    /// One compressed sample (its bytes copied out of the read buffer) with its times.
    static func sampleBuffer(_ d: Data, _ r: Range<Int>, _ fd: CMFormatDescription, pts: CMTime, dts: CMTime, dur: CMTime) -> CMSampleBuffer? {
        var bb: CMBlockBuffer?
        guard CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: r.count, blockAllocator: nil, customBlockSource: nil,
                                                 offsetToData: 0, dataLength: r.count, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &bb) == noErr,
              let bb else { return nil }
        let ok = d.withUnsafeBytes { p in
            CMBlockBufferReplaceDataBytes(with: p.baseAddress!.advanced(by: r.lowerBound), blockBuffer: bb, offsetIntoDestination: 0, dataLength: r.count) == noErr
        }
        guard ok else { return nil }
        var timing = CMSampleTimingInfo(duration: dur, presentationTimeStamp: pts, decodeTimeStamp: dts)
        var size = r.count
        var sb: CMSampleBuffer?
        guard CMSampleBufferCreateReady(allocator: nil, dataBuffer: bb, formatDescription: fd, sampleCount: 1, sampleTimingEntryCount: 1,
                                        sampleTimingArray: &timing, sampleSizeEntryCount: 1, sampleSizeArray: &size, sampleBufferOut: &sb) == noErr else { return nil }
        return sb
    }

    /// Decoded frames back into presentation order: held until `depth` are waiting, then the earliest goes on.
    final class Reorder: @unchecked Sendable {
        private let lock = NSLock()
        private var held: [(image: CVImageBuffer, pts: CMTime, dur: CMTime)] = []
        private let depth: Int
        private let next: (CVImageBuffer, CMTime, CMTime) -> Void
        init(depth: Int, next: @escaping (CVImageBuffer, CMTime, CMTime) -> Void) { self.depth = depth; self.next = next }
        func push(_ i: CVImageBuffer, _ p: CMTime, _ d: CMTime) {
            lock.lock(); defer { lock.unlock() }
            held.append((i, p, d))
            while held.count > depth { pop() }
        }
        func flush() { lock.lock(); defer { lock.unlock() }; while !held.isEmpty { pop() } }
        private func pop() {
            guard let k = held.indices.min(by: { held[$0].pts < held[$1].pts }) else { return }
            let f = held.remove(at: k); next(f.image, f.pts, f.dur)
        }
    }

    /// The writer end: the first sample's format makes the track; appends wait for the writer (a few seconds at most).
    final class Sink: @unchecked Sendable {
        let writer: AVAssetWriter
        let rotation: Int
        private let lock = NSLock()
        private var input: AVAssetWriterInput?
        private var last = CMTime.negativeInfinity
        private(set) var count = 0
        private(set) var disorder = 0
        private(set) var failed: String?

        let timescale: CMTimeScale
        init(writer: AVAssetWriter, rotation: Int, timescale: CMTimeScale) { self.writer = writer; self.rotation = rotation; self.timescale = timescale }

        func fail(_ w: String) { lock.lock(); if failed == nil { failed = w }; lock.unlock() }

        func append(_ sb: CMSampleBuffer) {
            lock.lock(); defer { lock.unlock() }
            guard failed == nil else { return }
            if input == nil {
                let i = AVAssetWriterInput(mediaType: .video, outputSettings: nil, sourceFormatHint: sb.formatDescription)
                i.expectsMediaDataInRealTime = false
                i.mediaTimeScale = timescale
                if rotation != 0 { i.transform = CGAffineTransform(rotationAngle: CGFloat(rotation) * .pi / 180) }
                guard writer.canAdd(i) else { failed = "can't add the track"; return }
                writer.add(i)
                guard writer.startWriting() else { failed = "\(writer.error.map { "\($0)" } ?? "start")"; return }
                writer.startSession(atSourceTime: sb.presentationTimeStamp)
                input = i
            }
            guard let i = input else { return }
            if sb.presentationTimeStamp <= last { disorder += 1; return }   // the writer needs increasing times
            var waited = 0
            while !i.isReadyForMoreMediaData, waited < 5000 { usleep(1000); waited += 1 }
            guard i.append(sb) else { failed = "append: \(writer.error.map { "\($0)" } ?? "?")"; return }
            last = sb.presentationTimeStamp
            count += 1
        }

        func cancel() { lock.lock(); if writer.status == .writing { writer.cancelWriting() }; lock.unlock() }

        func finish() -> Bool {
            lock.lock(); let i = input; lock.unlock()
            guard let i, writer.status == .writing else { return false }
            i.markAsFinished()
            let sem = DispatchSemaphore(value: 0)
            writer.finishWriting { sem.signal() }
            sem.wait()
            return writer.status == .completed
        }
    }
}

/// Proxies made one clip at a time in the background (`skimProxies`): each clip read once (T0 for its sample table,
/// then `VideoProxyMaker`'s single pass) into the app's own `VideoProxyCache`. A clip already in the cache is done at
/// once. The page asks for clips in the order it wants them (visible first) and polls the states.
@MainActor
final class VideoProxyJobs {
    struct State: Codable { var state: String; var ms: Double?; var share: Double?; var sha256: String?; var why: String? }
    let cache: VideoProxyCache
    private(set) var states: [String: State] = [:]
    private var queue: [(rel: String, url: URL)] = []
    private var running = false
    private var stopped = false

    init(cache: VideoProxyCache = .standard()) { self.cache = cache }

    static func identity(_ url: URL) -> (size: Int64, modified: Double)? {
        guard let a = try? FileManager.default.attributesOfItem(atPath: url.path) else { return nil }
        return ((a[.size] as? NSNumber)?.int64Value ?? 0, (a[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)
    }

    func key(rel: String, url: URL) -> String? { Self.identity(url).map { VideoProxyCache.key(rel: rel, size: $0.size, modified: $0.modified) } }

    /// The finished proxy for a clip, if any.
    func proxy(rel: String, url: URL) -> URL? { key(rel: rel, url: url).flatMap { cache.get($0) } }

    func add(_ clips: [(rel: String, url: URL)]) {
        stopped = false
        for c in clips where states[c.rel] == nil || states[c.rel]?.state == "failed" {
            if proxy(rel: c.rel, url: c.url) != nil { states[c.rel] = State(state: "done"); continue }
            states[c.rel] = State(state: "queued")
            queue.append(c)
        }
        next()
    }

    func stop() { stopped = true; queue.removeAll(); for (k, v) in states where v.state == "queued" { states[k] = nil } }

    private func next() {
        guard !running, !stopped, !queue.isEmpty else { return }
        let c = queue.removeFirst()
        guard let id = Self.identity(c.url) else { states[c.rel] = State(state: "failed", why: "not found"); next(); return }
        let key = VideoProxyCache.key(rel: c.rel, size: id.size, modified: id.modified), cache = self.cache
        running = true
        states[c.rel] = State(state: "making")
        Task.detached(priority: .utility) { [weak self] in
            let st: State
            do {
                let info = try VideoBoxes.read(file: c.url)
                let r = try VideoProxyMaker.make(src: c.url, info: info, to: try cache.begin(key, expect: id.size / 8))
                try cache.finish(key)
                st = State(state: "done", ms: r.ms.rounded(), share: (Double(r.outBytes) / Double(max(1, id.size)) * 1000).rounded() / 1000, sha256: r.sha256)
            } catch {
                cache.abandon(key)
                st = State(state: "failed", why: "\(error)")
            }
            await MainActor.run {
                guard let self else { return }
                self.states[c.rel] = st
                self.running = false
                self.next()
            }
        }
    }
}
