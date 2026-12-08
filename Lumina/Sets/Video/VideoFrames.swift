import AVFoundation
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// **Video ingest, tier 1**: one picture per visible clip, so the canvas shows every clip within a couple of seconds
/// of opening. The frame is the clip's first keyframe (no decode of the frames that depend on it), at `edge` px on the
/// long side, turned upright (the track's transform). It reads that keyframe's bytes and the container the OS has
/// already cached from tier 0; nothing else. `parallel` clips at a time, newest request first is the caller's order.
nonisolated enum VideoFrames {
    static let edge = 384
    static let parallel = 4

    struct Frame: @unchecked Sendable {
        var image: CGImage
        /// Where the frame sits in the clip (seconds) and how long it took.
        var at: Double
        var ms: Double
    }

    /// The first keyframe of `url` at `edge` px.
    static func first(_ url: URL, edge: Int = edge) async throws -> Frame {
        let t0 = DispatchTime.now().uptimeNanoseconds
        let asset = AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: false])
        let g = AVAssetImageGenerator(asset: asset)
        g.appliesPreferredTrackTransform = true
        g.maximumSize = CGSize(width: edge, height: edge)
        g.requestedTimeToleranceBefore = .zero
        g.requestedTimeToleranceAfter = .positiveInfinity
        let (img, at) = try await g.image(at: .zero)
        let ms = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6
        return Frame(image: img, at: at.seconds, ms: ms)
    }

    /// First frames for `urls` in their order, `parallel` at a time; a clip that fails gives nil.
    static func firsts(_ urls: [URL], edge: Int = edge, parallel: Int = parallel) async -> [Frame?] {
        await withTaskGroup(of: (Int, Frame?).self) { g in
            var out = [Frame?](repeating: nil, count: urls.count), next = 0
            func add() { let i = next; next += 1; g.addTask { (i, try? await first(urls[i], edge: edge)) } }
            while next < min(parallel, urls.count) { add() }
            while let (i, f) = await g.next() {
                out[i] = f
                if next < urls.count { add() }
            }
            return out
        }
    }

    /// A clip's strip, as `strip` gives it: its length, its picture size upright, and one frame per fraction asked for
    /// (nil where that frame could not be made).
    struct Strip: @unchecked Sendable {
        var dur: Double
        var w: Int
        var h: Int
        var frames: [Frame?]
        var ms: Double
    }
    enum StripError: Error, CustomStringConvertible {
        case noVideo, unsupported
        var description: String { self == .noVideo ? "no video" : "unsupported" }
    }

    /// Skim's frames for one clip (`skimFrames`): one per fraction of its length, `edge` px on the long side, upright.
    /// One generator for all of them, so the clip is opened once; each frame is the keyframe nearest its time within
    /// half a strip slot (a long-GOP clip decodes one keyframe per frame, never the run of frames up to it), on the
    /// hardware decoder and off the caller's thread. Nothing is kept.
    static func strip(_ url: URL, fractions: [Double], edge: Int) async throws -> Strip {
        let t0 = DispatchTime.now().uptimeNanoseconds
        let asset = AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: false])
        let dur = try await asset.load(.duration).seconds
        guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw StripError.noVideo }
        let (size, tf, playable) = try await track.load(.naturalSize, .preferredTransform, .isPlayable)
        guard playable else { throw StripError.unsupported }
        let up = size.applying(tf)
        guard dur.isFinite, dur > 0, up.width != 0, up.height != 0 else { throw StripError.noVideo }
        let g = AVAssetImageGenerator(asset: asset)
        g.appliesPreferredTrackTransform = true
        g.maximumSize = CGSize(width: edge, height: edge)
        let tol = CMTime(seconds: max(0.02, dur / 16), preferredTimescale: 600)
        g.requestedTimeToleranceBefore = tol
        g.requestedTimeToleranceAfter = tol
        let times = fractions.map { CMTime(seconds: min(max(0, dur - 0.05), max(0, $0 * dur)), preferredTimescale: 600) }
        var at: [CMTime: [Int]] = [:]
        for (i, t) in times.enumerated() { at[t, default: []].append(i) }
        var out = [Frame?](repeating: nil, count: times.count), t1 = DispatchTime.now().uptimeNanoseconds
        for await r in g.images(for: times) {
            guard let img = try? r.image, let act = try? r.actualTime, var idx = at[r.requestedTime], !idx.isEmpty else { continue }
            let i = idx.removeFirst(); at[r.requestedTime] = idx
            let now = DispatchTime.now().uptimeNanoseconds
            out[i] = Frame(image: img, at: act.seconds, ms: Double(now - t1) / 1e6); t1 = now
        }
        if !times.isEmpty, out.allSatisfy({ $0 == nil }) { throw StripError.unsupported }
        return Strip(dur: dur, w: Int(abs(up.width).rounded()), h: Int(abs(up.height).rounded()), frames: out,
                     ms: Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
    }

    /// A frame as JPEG (what the page draws), quality 0.8.
    static func jpeg(_ img: CGImage, quality: Double = 0.8) -> Data? {
        let d = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(d, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        return CGImageDestinationFinalize(dst) ? d as Data : nil
    }
}
