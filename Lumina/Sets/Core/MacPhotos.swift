#if DEBUG
import CryptoKit
import Foundation
import Photos
import UniformTypeIdentifiers
import AppKit

/// The Photos library on this Mac, to look through. `MacPhotosLibrary` is the real one; the tests have a fake.
protocol MacPhotosSource: AnyObject {
    /// "ask" (never asked), "no" (refused, or not allowed on this Mac), "yes".
    var access: String { get }
    func ask() async
    /// Newest first, a part at a time: Photos takes about 1 ms to name one file (measured: 14,051 in 20 s, no faster in parallel).
    func list(_ part: @escaping @MainActor ([MacPhotos.Item]) -> Void) async
    func thumb(_ id: String, px: Int) async -> Data?
    /// Whether the original is on this Mac, not only a small version of it. About 10 ms; nothing is fetched or kept.
    func isHere(_ id: String) async -> Bool
    /// Writes the original to `to` and reads it back. One that is only in iCloud is downloaded by Photos first (`part`: how
    /// much of it, 0 to 1); `.cloud` when iCloud can't be reached. The only place the network is allowed.
    func copy(_ id: String, to: URL, part: @escaping @MainActor (Double) -> Void) async -> MacPhotos.Copied
    /// Ends the copy in hand.
    func cancel()
}
nonisolated enum MacPhotos {
    struct Item: Sendable, Equatable {
        var id: String
        var name: String
        var bytes: Int64 = 0           // 0: Photos doesn't say (before macOS 27)
        var at: Date?
        var w = 0, h = 0
        var sec = 0.0
        var live = false
        var clip: Bool { OverlapRule.isClip(name) }
    }
    enum Copied: Equatable, Sendable { case ok, cloud, failed(String) }
    static func shot(_ i: Item, cloud: Bool) -> OverlapRule.Shot {
        .init(id: i.id, place: .photos, name: i.name, bytes: i.bytes, at: i.at?.timeIntervalSince1970, pixels: i.w * i.h, cloud: cloud)
    }
}

/// PhotoKit, read only: macOS has no read-only grant (it offers "add only" or everything), so the promise is kept here. No
/// change request is ever made, and the network is allowed in `copy` alone, for the originals the user chose to copy (the
/// owner's decision, 2026-12-30): Photos downloads them from the user's own iCloud. `trust_check.py` checks both.
final class MacPhotosLibrary: MacPhotosSource {
    var access: String {
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .notDetermined: return "ask"
        case .authorized, .limited: return "yes"
        default: return "no"
        }
    }
    func ask() async { _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite) }

    func list(_ part: @escaping @MainActor ([MacPhotos.Item]) -> Void) async {
        guard access == "yes" else { return }
        await Task.detached(priority: .userInitiated) {
            let o = PHFetchOptions()
            o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
            let all = PHAsset.fetchAssets(with: o)
            var at = 0
            while at < all.count {
                let end = min(all.count, at + (at == 0 ? 300 : 1000))
                let some = Self.items(all.objects(at: IndexSet(at ..< end)))
                await part(some)
                at = end
            }
        }.value
    }
    nonisolated private static func items(_ assets: [PHAsset]) -> [MacPhotos.Item] {
        var out: [MacPhotos.Item] = []
        for a in assets {
            autoreleasepool {
                guard a.mediaType == .image || a.mediaType == .video, let r = Self.original(a) else { return }
                let name = r.originalFilename
                guard PhoneBrowse.isName(name) || OverlapRule.ext(name) == "arw" else { return }
                out.append(.init(id: a.localIdentifier, name: name, bytes: Self.size(r), at: a.creationDate, w: a.pixelWidth, h: a.pixelHeight, sec: a.duration, live: a.mediaSubtypes.contains(.photoLive)))
            }
        }
        return out
    }

    func isHere(_ id: String) async -> Bool {
        guard access == "yes", let r = Self.asset(id).flatMap(Self.original) else { return false }
        let o = PHAssetResourceRequestOptions()
        o.isNetworkAccessAllowed = false
        let first = First()
        return await withCheckedContinuation { c in
            first.set(c)
            let req = PHAssetResourceManager.default().requestData(for: r, options: o, dataReceivedHandler: { @Sendable _ in first.end(true) }, completionHandler: { @Sendable e in first.end(e == nil) })
            first.stop { PHAssetResourceManager.default().cancelDataRequest(req) }
        }
    }
    /// The first word on a request: bytes came (it is here, the rest is not wanted), or it ended without any.
    nonisolated private final class First: @unchecked Sendable {
        private let lock = NSLock()
        private var c: CheckedContinuation<Bool, Never>?, cancel: (() -> Void)?, ended = false
        func set(_ c: CheckedContinuation<Bool, Never>) { lock.withLock { self.c = c } }
        func stop(_ f: @escaping () -> Void) { if lock.withLock({ if !ended { cancel = f }; return ended }) { f() } }
        func end(_ here: Bool) {
            let (k, f) = lock.withLock { let was = (c, cancel); c = nil; cancel = nil; ended = true; return was }
            k?.resume(returning: here)
            if here { f?() }
        }
    }

    /// The file as it came in: the RAW of a RAW + JPEG pair, else the photo or the clip, never the edited rendition.
    nonisolated private static func original(_ a: PHAsset) -> PHAssetResource? {
        let all = PHAssetResource.assetResources(for: a).filter { [.photo, .alternatePhoto, .video].contains($0.type) }
        return all.first { UTType($0.uniformTypeIdentifier)?.conforms(to: .rawImage) == true } ?? all.first { $0.type != .alternatePhoto } ?? all.first
    }
    nonisolated private static func size(_ r: PHAssetResource) -> Int64 {
        if #available(macOS 27, *) { return Int64(r.dataSize ?? 0) }
        return 0
    }
    nonisolated private static func asset(_ id: String) -> PHAsset? { PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject }

    func thumb(_ id: String, px: Int) async -> Data? {
        guard access == "yes" else { return nil }
        return await Task.detached(priority: .userInitiated) {
            guard let a = Self.asset(id) else { return nil }
            let o = PHImageRequestOptions()
            o.isNetworkAccessAllowed = false
            o.isSynchronous = true
            o.deliveryMode = .highQualityFormat
            o.resizeMode = .fast
            var out: Data?
            for mode in [PHImageRequestOptionsDeliveryMode.highQualityFormat, .fastFormat] where out == nil {      // the small copy, when the large is in iCloud
                o.deliveryMode = mode
                PHImageManager.default().requestImage(for: a, targetSize: CGSize(width: px, height: px), contentMode: .aspectFit, options: o) { image, _ in
                    guard let cg = image?.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return }
                    out = NSBitmapImageRep(cgImage: cg).representation(using: .jpeg, properties: [.compressionFactor: 0.8])
                }
            }
            return out
        }.value
    }

    private var request: PHAssetResourceDataRequestID?
    func cancel() { if let r = request { PHAssetResourceManager.default().cancelDataRequest(r) } }

    func copy(_ id: String, to: URL, part: @escaping @MainActor (Double) -> Void) async -> MacPhotos.Copied {
        guard access == "yes", let r = Self.asset(id).flatMap(Self.original) else { return .failed("Photos no longer has it") }
        let o = PHAssetResourceRequestOptions()
        o.isNetworkAccessAllowed = true
        guard FileManager.default.createFile(atPath: to.path, contents: nil), let h = try? FileHandle(forWritingTo: to) else { return .failed("disk full") }
        let sink = Sink(h)
        o.progressHandler = { @Sendable p in
            sink.heard()
            Task { @MainActor in part(p) }
        }
        // iCloud that goes quiet for two minutes has ended.
        let watch = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 5_000_000_000)
                if !Task.isCancelled, sink.quiet > 120 { sink.gaveUp(); self?.cancel(); return }
            }
        }
        defer { watch.cancel(); request = nil }
        let error: Error? = await withCheckedContinuation { c in
            request = PHAssetResourceManager.default().requestData(for: r, options: o, dataReceivedHandler: { @Sendable d in sink.take(d) }, completionHandler: { @Sendable e in c.resume(returning: e) })
        }
        let sha = sink.end()
        if let error {
            let e = error as NSError
            let far = e.domain == NSURLErrorDomain || e.domain == PHPhotosErrorDomain && [PHPhotosError.networkAccessRequired.rawValue, PHPhotosError.networkError.rawValue].contains(e.code)
            return far || sink.stale ? .cloud : .failed(SetsFileOps.reason(error))
        }
        if let e = sink.error { return .failed(SetsFileOps.reason(e)) }
        return await Task.detached(priority: .userInitiated) { (try? SetsFileOps.sha256(file: to)) == sha ? .ok : .failed("the copy does not match") }.value
    }

    /// What Photos hands over, hashed as it is written.
    nonisolated private final class Sink: @unchecked Sendable {
        private let h: FileHandle, lock = NSLock()
        private var sha = SHA256()
        private(set) var error: Error?
        private var last = Date(), old = false
        var quiet: TimeInterval { lock.withLock { Date().timeIntervalSince(last) } }
        var stale: Bool { lock.withLock { old } }
        func heard() { lock.withLock { last = Date() } }
        func gaveUp() { lock.withLock { old = true } }
        init(_ h: FileHandle) { self.h = h }
        func take(_ d: Data) { lock.withLock { last = Date(); guard error == nil else { return }; sha.update(data: d); do { try h.write(contentsOf: d) } catch { self.error = error } } }
        func end() -> String { lock.withLock { do { try h.synchronize(); try h.close() } catch { self.error = self.error ?? error }; return sha.finalize().map { String(format: "%02x", $0) }.joined() } }
    }
}
#endif
