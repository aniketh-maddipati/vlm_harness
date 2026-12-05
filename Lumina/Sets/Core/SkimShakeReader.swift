@preconcurrency import AVFoundation
import CoreGraphics
import CoreVideo
import Foundation
import Vision

/// Skim's `lumina.video.shake`: a clip in the opened folder read by the Mac at a 320 px proxy (AVAssetReader), each
/// frame lined up with the one before it by Vision's translational registration, and the shifts turned into camera
/// shake per second and per clip by `SkimShake`. In the background at `.utility`, one clip at a time (the page asks
/// after its first pass, so the reading never competes with the frames the user is waiting for). The measures are kept
/// in memory by the file's path, size and date for the session; nothing is written, nothing leaves the Mac.
nonisolated final class SkimShakeReader: @unchecked Sendable {
    static let shared = SkimShakeReader()

    struct Failed: Error { var why: String }

    private let lock = NSLock()
    private var cache: [String: SkimShake.Measure] = [:]
    private let queue = DispatchQueue(label: "lumina.skim.shake", qos: .utility)
    /// Measures kept at most (small: a 600 s clip is 600 seconds of a few numbers).
    static let kept = 4000

    /// The measure of the clip at `url`, from memory when it was measured in this session.
    func measure(url: URL) async throws -> SkimShake.Measure {
        let key = Self.key(url)
        if let hit = lock.withLock({ cache[key] }) { return hit }
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw Failed(why: "the clip has no picture") }
        let natural = try await track.load(.naturalSize), length = try await asset.load(.duration).seconds
        let fps = Double(try await track.load(.nominalFrameRate))
        guard let size = SkimShake.proxySize(width: Int(natural.width.rounded()), height: Int(natural.height.rounded())), length.isFinite, length > 0 else {
            throw Failed(why: "the clip couldn’t be read")
        }
        let m: SkimShake.Measure = try await withCheckedThrowingContinuation { cont in
            queue.async {
                do { cont.resume(returning: try Self.read(asset: asset, track: track, size: size, fps: fps > 0 ? fps : 30, dur: length)) }
                catch { cont.resume(throwing: error) }
            }
        }
        lock.withLock {
            if cache.count >= Self.kept { cache.removeAll() }
            cache[key] = m
        }
        return m
    }

    /// The clip's path, size and date: a file replaced by another of the same name is measured again.
    static func key(_ url: URL) -> String {
        let v = try? url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        return url.path + "|" + String(v?.fileSize ?? 0) + "|" + String(v?.contentModificationDate?.timeIntervalSince1970 ?? 0)
    }

    /// Reads the clip from its start (at most `SkimShake.maxSeconds`) at `size`, registers each frame on the one before,
    /// looks at a few frames a second, and measures.
    static func read(asset: AVAsset, track: AVAssetTrack, size: (width: Int, height: Int), fps: Double, dur: Double) throws -> SkimShake.Measure {
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: size.width,
            kCVPixelBufferHeightKey as String: size.height,
            kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
        ])
        guard reader.canAdd(output) else { throw Failed(why: "the clip’s picture couldn’t be decoded") }
        reader.add(output)
        let capped = dur > SkimShake.maxSeconds
        reader.timeRange = CMTimeRange(start: .zero, end: CMTime(seconds: min(dur, SkimShake.maxSeconds), preferredTimescale: 600_000))
        guard reader.startReading() else { throw Failed(why: "the clip couldn’t be read") }
        defer { reader.cancelReading() }
        var shifts: [SkimShake.Shift] = [], looks: [SkimShake.Look] = []
        var previous: CVPixelBuffer?, frames = 0
        let handlerOptions: [VNImageOption: Any] = [:]
        var Y = [Float](repeating: 0, count: size.width * size.height)
        while let sample = output.copyNextSampleBuffer() {
            guard let buffer = CMSampleBufferGetImageBuffer(sample) else { continue }
            let t = CMSampleBufferGetPresentationTimeStamp(sample).seconds
            guard t.isFinite, t >= -1e-4 else { continue }
            // a frame's own buffer: the reader reuses its pool, and the one before must stay as it was for the registration
            guard let frame = copied(buffer) else { continue }
            if let previous {
                let req = VNTranslationalImageRegistrationRequest(targetedCVPixelBuffer: frame, options: handlerOptions)
                let hom = VNHomographicImageRegistrationRequest(targetedCVPixelBuffer: frame, options: handlerOptions)
                var shift = SkimShake.Shift(t: t, dx: .nan, dy: .nan)
                if (try? VNImageRequestHandler(cvPixelBuffer: previous, options: handlerOptions).perform([req, hom])) != nil,
                   let o = req.results?.first as? VNImageTranslationAlignmentObservation {
                    // the scale from the homography (0 when it has none that is plausible: the shift alone, as before)
                    var ds = 0.0
                    if let h = hom.results?.first as? VNImageHomographicAlignmentObservation {
                        let H = h.warpTransform
                        ds = SkimShake.logScale(homography: [H.columns.0.x, H.columns.1.x, H.columns.2.x, H.columns.0.y, H.columns.1.y, H.columns.2.y,
                                                             H.columns.0.z, H.columns.1.z, H.columns.2.z].map(Double.init)) ?? 0
                    }
                    shift = SkimShake.Shift(t: t, dx: Double(o.alignmentTransform.tx) / Double(size.width), dy: Double(o.alignmentTransform.ty) / Double(size.width), ds: ds)
                }
                shifts.append(shift)
            }
            if SkimShake.looks(frame: frames, fps: fps), luma(of: frame, into: &Y), let l = SkimShake.look(luma: Y, width: size.width, height: size.height, t: t) { looks.append(l) }
            previous = frame
            frames += 1
        }
        if reader.status == .failed { throw Failed(why: "the clip couldn’t be decoded") }
        guard frames > 1 else { throw Failed(why: "the clip has one frame") }
        return SkimShake.measure(shifts: shifts, looks: looks, fps: fps, dur: dur, frames: frames, capped: capped)
    }

    /// A frame's own copy of its pixels (BGRA), so the reader's pool can take the buffer back.
    private static func copied(_ src: CVPixelBuffer) -> CVPixelBuffer? {
        let w = CVPixelBufferGetWidth(src), h = CVPixelBufferGetHeight(src)
        var dst: CVPixelBuffer?
        guard CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary, &dst) == kCVReturnSuccess, let dst else { return nil }
        CVPixelBufferLockBaseAddress(src, .readOnly); CVPixelBufferLockBaseAddress(dst, [])
        defer { CVPixelBufferUnlockBaseAddress(src, .readOnly); CVPixelBufferUnlockBaseAddress(dst, []) }
        guard let s = CVPixelBufferGetBaseAddress(src), let d = CVPixelBufferGetBaseAddress(dst) else { return nil }
        let sr = CVPixelBufferGetBytesPerRow(src), dr = CVPixelBufferGetBytesPerRow(dst), n = min(sr, dr, w * 4)
        for y in 0..<h { memcpy(d + y * dr, s + y * sr, n) }
        return dst
    }

    /// The frame's luma plane (0 … 1, Rec.709 weights on the stored values, as the page reads its canvas) into `Y`.
    private static func luma(of buffer: CVPixelBuffer, into Y: inout [Float]) -> Bool {
        let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer)
        guard Y.count >= w * h else { return false }
        CVPixelBufferLockBaseAddress(buffer, .readOnly); defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(buffer) else { return false }
        let stride = CVPixelBufferGetBytesPerRow(buffer)
        for y in 0..<h {
            let row = (base + y * stride).assumingMemoryBound(to: UInt8.self)
            for x in 0..<w {
                let p = x * 4
                Y[y * w + x] = (0.0722 * Float(row[p]) + 0.7152 * Float(row[p + 1]) + 0.2126 * Float(row[p + 2])) / 255
            }
        }
        return true
    }
}
