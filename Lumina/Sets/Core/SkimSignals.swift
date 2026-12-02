import AVFoundation
import CoreMedia
import CoreVideo
import Foundation

/// Skim's `lumina.video.signals`: one clip read once, in the background, into its signal tracks and spans
/// (`SkimTracks`). The picture is decoded at `SkimTracks.edge` px as luma only (AVAssetReader scales it), the sound as
/// mono floats at `SkimTracks.audioRate`; nothing is written and no frame is kept. The camera comes from the file's
/// make and model, or for a Sony clip from its `M01.XML` sidecar's `modelName`.
nonisolated enum SkimSignals {
    struct Failed: Error { var why: String }

    /// The clip's tracks. Throws when the clip has no picture or can't be decoded.
    static func read(_ url: URL) async throws -> SkimTracks.Tracks {
        let asset = AVURLAsset(url: url)
        guard let video = try await asset.loadTracks(withMediaType: .video).first else { throw Failed(why: "the clip has no picture") }
        let (dur, size, fps, transform) = try await (asset.load(.duration).seconds, video.load(.naturalSize), video.load(.nominalFrameRate), video.load(.preferredTransform))
        guard dur.isFinite, dur > 0 else { throw Failed(why: "the clip has no length") }
        let camera = await camera(asset, url: url)
        var b = SkimTracks.Builder(camera: camera, fps: Double(fps), dur: dur)
        let upright = size.applying(transform)
        let px = scaled(width: abs(upright.width), height: abs(upright.height))
        try readPicture(asset: asset, track: video, width: px.width, height: px.height, into: &b)
        if let audio = try await asset.loadTracks(withMediaType: .audio).first { try? readSound(asset: asset, track: audio) { b.sound($0) } }
        return b.finish()
    }

    /// The clip's sound as onsets for sound sync (`SkimSync.Envelope`). Throws when the clip has no sound.
    static func onsets(_ url: URL) async throws -> [Float] {
        let asset = AVURLAsset(url: url)
        guard let audio = try await asset.loadTracks(withMediaType: .audio).first else { throw Failed(why: "the clip has no sound") }
        var e = SkimSync.Envelope(audioRate: SkimTracks.audioRate)
        try readSound(asset: asset, track: audio) { e.feed($0) }
        return e.onsets
    }

    /// The picture's size at `SkimTracks.edge` on its long side, even numbers (the decoder's 4:2:0 wants them).
    static func scaled(width: CGFloat, height: CGFloat) -> (width: Int, height: Int) {
        let e = Double(SkimTracks.edge), w = Double(width), h = Double(height)
        guard w > 0, h > 0 else { return (SkimTracks.edge, SkimTracks.edge * 9 / 16) }
        let k = e / max(w, h)
        func even(_ v: Double) -> Int { max(2, Int((v * k / 2).rounded()) * 2) }
        return (even(w), even(h))
    }

    private static func readPicture(asset: AVAsset, track: AVAssetTrack, width: Int, height: Int, into b: inout SkimTracks.Builder) throws {
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
            kCVPixelBufferWidthKey as String: width,
            kCVPixelBufferHeightKey as String: height,
        ])
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { throw Failed(why: "the clip’s picture couldn’t be decoded") }
        reader.add(output)
        guard reader.startReading() else { throw Failed(why: "the clip couldn’t be read") }
        defer { reader.cancelReading() }
        while let sample = output.copyNextSampleBuffer() {
            guard let buf = CMSampleBufferGetImageBuffer(sample) else { continue }
            let t = CMSampleBufferGetPresentationTimeStamp(sample).seconds
            guard t.isFinite, t >= 0 else { continue }
            CVPixelBufferLockBaseAddress(buf, .readOnly)
            defer { CVPixelBufferUnlockBaseAddress(buf, .readOnly) }
            guard let base = CVPixelBufferGetBaseAddressOfPlane(buf, 0) else { continue }
            let w = CVPixelBufferGetWidthOfPlane(buf, 0), h = CVPixelBufferGetHeightOfPlane(buf, 0), stride = CVPixelBufferGetBytesPerRowOfPlane(buf, 0)
            b.frame(at: t, y: UnsafeBufferPointer(start: base.assumingMemoryBound(to: UInt8.self), count: stride * h), w: w, h: h, stride: stride)
        }
        if reader.status == .failed { throw Failed(why: "the clip couldn’t be decoded") }
    }

    private static func readSound(asset: AVAsset, track: AVAssetTrack, _ take: (UnsafeBufferPointer<Float>) -> Void) throws {
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: SkimTracks.audioRate, AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
        ])
        guard reader.canAdd(output) else { return }
        reader.add(output)
        guard reader.startReading() else { return }
        defer { reader.cancelReading() }
        while let sample = output.copyNextSampleBuffer() {
            guard let block = CMSampleBufferGetDataBuffer(sample) else { continue }
            var len = 0, ptr: UnsafeMutablePointer<Int8>?
            guard CMBlockBufferGetDataPointer(block, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &len, dataPointerOut: &ptr) == kCMBlockBufferNoErr,
                  let ptr, CMBlockBufferIsRangeContiguous(block, atOffset: 0, length: len) else { continue }
            ptr.withMemoryRebound(to: Float.self, capacity: len / 4) { take(UnsafeBufferPointer(start: $0, count: len / 4)) }
        }
    }

    /// The camera: QuickTime or common make and model, else a Sony sidecar next to the clip.
    static func camera(_ asset: AVAsset, url: URL) async -> SkimTracks.Camera {
        var make: String?, model: String?
        if let items = try? await asset.load(.metadata) {
            for item in items {
                let key = (item.identifier?.rawValue ?? "").lowercased()
                guard let v = try? await item.load(.stringValue), !v.isEmpty else { continue }
                if make == nil, key.hasSuffix("make") { make = v }
                if model == nil, key.hasSuffix("model") { model = v }
            }
        }
        if model == nil, let sony = sidecarModel(url) { model = sony; make = make ?? "Sony" }
        return SkimTracks.Camera.from(make: make, model: model)
    }

    /// `modelName="ILCE-7M3"` from `<clip>M01.XML` beside the clip, read only, at most 256 KB.
    static func sidecarModel(_ url: URL) -> String? {
        let base = url.deletingPathExtension().lastPathComponent, dir = url.deletingLastPathComponent()
        for name in [base + "M01.XML", base + "M01.xml"] {
            let u = dir.appendingPathComponent(name)
            guard let h = try? FileHandle(forReadingFrom: u) else { continue }
            defer { try? h.close() }
            guard let d = try? h.read(upToCount: 256 * 1024), let s = String(data: d, encoding: .utf8) else { continue }
            return SkimTracks.sidecarModel(s)
        }
        return nil
    }
}
