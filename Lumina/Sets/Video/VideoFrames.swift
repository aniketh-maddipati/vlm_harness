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

    /// A frame as JPEG (what the page draws), quality 0.8.
    static func jpeg(_ img: CGImage, quality: Double = 0.8) -> Data? {
        let d = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(d, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        return CGImageDestinationFinalize(dst) ? d as Data : nil
    }
}
