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
    func list() async -> [MacPhotos.Item]
    func thumb(_ id: String, px: Int) async -> Data?
    /// Writes the original to `to` and reads it back; `.cloud` when it is only in iCloud.
    func copy(_ id: String, to: URL) async -> MacPhotos.Copied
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
/// change request is ever made (`trust_check.py` checks), and the network is never allowed: an original that is only in
/// iCloud is said to be there, not fetched.
final class MacPhotosLibrary: MacPhotosSource {
    var access: String {
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .notDetermined: return "ask"
        case .authorized, .limited: return "yes"
        default: return "no"
        }
    }
    func ask() async { _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite) }

    func list() async -> [MacPhotos.Item] {
        guard access == "yes" else { return [] }
        return await Task.detached(priority: .utility) {
            let o = PHFetchOptions()
            o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
            var out: [MacPhotos.Item] = []
            PHAsset.fetchAssets(with: o).enumerateObjects { a, _, _ in
                autoreleasepool {
                    guard a.mediaType == .image || a.mediaType == .video, let r = Self.original(a) else { return }
                    let name = r.originalFilename
                    guard PhoneBrowse.isName(name) || OverlapRule.ext(name) == "arw" else { return }
                    out.append(.init(id: a.localIdentifier, name: name, bytes: Self.size(r), at: a.creationDate, w: a.pixelWidth, h: a.pixelHeight, sec: a.duration, live: a.mediaSubtypes.contains(.photoLive)))
                }
            }
            return out
        }.value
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

    func copy(_ id: String, to: URL) async -> MacPhotos.Copied {
        guard access == "yes", let r = Self.asset(id).flatMap(Self.original) else { return .failed("Photos no longer has it") }
        let o = PHAssetResourceRequestOptions()
        o.isNetworkAccessAllowed = false
        guard FileManager.default.createFile(atPath: to.path, contents: nil), let h = try? FileHandle(forWritingTo: to) else { return .failed("disk full") }
        let sink = Sink(h)
        let error: Error? = await withCheckedContinuation { c in
            PHAssetResourceManager.default().requestData(for: r, options: o, dataReceivedHandler: { @Sendable d in sink.take(d) }, completionHandler: { @Sendable e in c.resume(returning: e) })
        }
        let sha = sink.end()
        if let error {
            return (error as NSError).domain == PHPhotosErrorDomain && (error as NSError).code == PHPhotosError.networkAccessRequired.rawValue ? .cloud : .failed(SetsFileOps.reason(error))
        }
        if let e = sink.error { return .failed(SetsFileOps.reason(e)) }
        return await Task.detached(priority: .userInitiated) { (try? SetsFileOps.sha256(file: to)) == sha ? .ok : .failed("the copy does not match") }.value
    }

    /// What Photos hands over, hashed as it is written.
    nonisolated private final class Sink: @unchecked Sendable {
        private let h: FileHandle, lock = NSLock()
        private var sha = SHA256()
        private(set) var error: Error?
        init(_ h: FileHandle) { self.h = h }
        func take(_ d: Data) { lock.withLock { guard error == nil else { return }; sha.update(data: d); do { try h.write(contentsOf: d) } catch { self.error = error } } }
        func end() -> String { lock.withLock { do { try h.synchronize(); try h.close() } catch { self.error = self.error ?? error }; return sha.finalize().map { String(format: "%02x", $0) }.joined() } }
    }
}
#endif
