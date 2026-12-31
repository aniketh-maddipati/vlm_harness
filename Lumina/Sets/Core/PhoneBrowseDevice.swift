#if DEBUG
import CryptoKit
import Foundation
import ImageCaptureCore

/// How far a connection to a phone has come.
enum PhoneLink: String {
    case none                          // no phone on the cable
    case seen                          // one is there; Lumina has not opened it
    case opening
    case locked                        // the phone is locked, or Trust was not tapped yet: it opens by itself after that
    case reading                       // its list of files is coming
    case ready
}

/// A phone to browse. `PhoneBrowseDevice` is the real one; the tests have a fake.
protocol PhoneDevice: AnyObject {
    var onChange: (() -> Void)? { get set }
    var link: PhoneLink { get }
    var id: String? { get }
    var name: String? { get }
    var why: String? { get }
    /// The phone keeps some originals in iCloud only: those are not in its list.
    var icloud: Bool { get }
    var files: [PhoneBrowse.File] { get }
    func look()
    func open()
    func stop()
    func thumb(_ key: String, px: Int) async -> Data?
    /// SHA-256 of the file as it is on the phone, read over the cable. nil: it could not be read to its end.
    func digest(_ key: String) async -> String?
    func download(_ key: String, into dir: URL, as name: String) async -> (URL?, String?)
    func cancel()
}

/// The real one: ImageCaptureCore over the USB cable. `look` only sees that a phone is there; nothing on it is read until
/// `open`. Originals are asked for (HEIC as HEIC). Nothing on the phone is renamed, written or deleted: no such option or
/// request is ever made (`trust_check.py` checks).
final class PhoneBrowseDevice: NSObject, PhoneDevice, ICDeviceBrowserDelegate, ICCameraDeviceDelegate {
    var onChange: (() -> Void)?
    private(set) var link = PhoneLink.none
    private(set) var id: String?
    private(set) var name: String?
    private(set) var why: String?
    private(set) var files: [PhoneBrowse.File] = []
    var icloud: Bool { camera?.iCloudPhotosEnabled ?? false }
    var originalsOn: Bool { camera?.mediaPresentation == .originalAssets }
    private var browser: ICDeviceBrowser?
    private var camera: ICCameraDevice?
    private var held: [String: ICCameraFile] = [:]
    private var wanted = false
    private var progress: Progress?
    private var stops = 0
    /// Questions the phone has not answered yet: unplugged, it may never, so they end then.
    private var pending: [UUID: () -> Void] = [:]

    /// Asks the phone something that ends once, with nil when it goes away first.
    private func answer<T: Sendable>(_ ask: (Once<T>) -> Void) async -> T? {
        let key = UUID()
        defer { pending[key] = nil }
        return await withCheckedContinuation { c in
            let once = Once<T>(c)
            pending[key] = { once.end(nil) }
            ask(once)
        }
    }
    nonisolated private final class Once<T: Sendable>: @unchecked Sendable {
        private let lock = NSLock()
        private var c: CheckedContinuation<T?, Never>?
        init(_ c: CheckedContinuation<T?, Never>) { self.c = c }
        func end(_ v: T?) { lock.withLock { let was = c; c = nil; return was }?.resume(returning: v) }
    }

    func look() {
        guard browser == nil else { return }
        let b = ICDeviceBrowser()
        b.delegate = self
        b.browsedDeviceTypeMask = ICDeviceTypeMask(rawValue: ICDeviceTypeMask.camera.rawValue | ICDeviceLocationTypeMask.local.rawValue) ?? .camera
        browser = b
        b.start()
    }

    func open() {
        guard let c = camera, link == .seen || link == .locked else { return }
        wanted = true
        link = .opening
        c.delegate = self
        c.requestOpenSession()
        onChange?()
    }

    func stop() {
        cancel()
        browser?.stop(); browser = nil
        if let c = camera { c.delegate = nil; if c.hasOpenSession { c.requestCloseSession() } }
        clear()
    }

    private func clear() { pending.values.forEach { $0() }; camera = nil; id = nil; name = nil; why = nil; files = []; held = [:]; wanted = false; link = .none }

    func thumb(_ key: String, px: Int) async -> Data? {
        guard let f = held[key] else { return nil }
        return await answer { once in f.requestThumbnailData(options: [.imageSourceThumbnailMaxPixelSize: px]) { @Sendable data, _ in once.end(data) } }
    }

    /// The phone's own fingerprint (`requestFingerprint`) is of another kind than the one the Mac makes of a file: on the
    /// same bytes they never agree (measured 2026-12-30, 15 of 15), so the bytes themselves are read, 8 MB at a time.
    func digest(_ key: String) async -> String? {
        guard let f = held[key], f.fileSize > 0 else { return nil }
        let size = off_t(f.fileSize), mine = stops
        var hash = SHA256(), at: off_t = 0
        while at < size {
            guard mine == stops else { return nil }
            let n = min(8 << 20, size - at), from = at
            let got: Data? = await answer { once in f.requestReadData(atOffset: from, length: n) { @Sendable data, _ in once.end(data) } }
            guard let got, !got.isEmpty else { return nil }
            hash.update(data: got)
            at += off_t(got.count)
        }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }

    func download(_ key: String, into dir: URL, as name: String) async -> (URL?, String?) {
        guard let f = held[key] else { return (nil, "the phone no longer has it") }
        let opts: [ICDownloadOption: Any] = [.downloadsDirectoryURL: dir, .saveAsFilename: name, .overwrite: false]
        let got: (String?, String?) = await answer { once in
            progress = f.requestDownload(options: opts) { @Sendable file, error in once.end((file, error?.localizedDescription)) }
        } ?? (nil, "the iPhone was unplugged")
        progress = nil
        if let why = got.1 { return (nil, why) }
        return (dir.appendingPathComponent(got.0 ?? name), nil)
    }

    func cancel() { stops += 1; progress?.cancel(); progress = nil }

    // MARK: Finding it

    func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
        guard camera == nil, let cam = device as? ICCameraDevice, PhoneTether.isPhone(productKind: cam.productKind),
              cam.transportType == ICDeviceTransport.transportTypeUSB.rawValue else { return }
        camera = cam
        name = cam.name ?? cam.productKind
        id = (cam.serialNumberString ?? cam.uuidString).map { SHA256.hash(data: Data($0.utf8)).prefix(8).map { String(format: "%02x", $0) }.joined() }
        link = .seen
        LuminaLog.app.notice("phone: \(cam.productKind ?? "phone", privacy: .public) on USB")
        onChange?()
    }
    func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) { gone(device) }
    func didRemove(_ device: ICDevice) { gone(device) }
    private func gone(_ device: ICDevice) {
        guard device === camera else { return }
        cancel()
        camera?.delegate = nil
        clear()
        LuminaLog.app.notice("phone: unplugged")
        onChange?()
    }

    // MARK: Opening it

    func device(_ device: ICDevice, didOpenSessionWithError error: Error?) {
        guard device === camera, let cam = camera else { return }
        if let error {
            link = .locked
            why = "Unlock the iPhone and tap Trust."
            LuminaLog.app.notice("phone: not open yet (\((error as NSError).code, privacy: .public))")
        } else {
            why = nil
            link = .reading
            originals(cam)
        }
        onChange?()
    }
    /// HEIC as HEIC. The phone says it can only some time after the session opened, so this is asked at each step until it holds.
    private func originals(_ cam: ICCameraDevice) {
        guard cam.capabilities.contains(ICDeviceCapability.cameraDeviceSupportsHEIF.rawValue), cam.mediaPresentation != .originalAssets else { return }
        cam.mediaPresentation = .originalAssets
    }
    func device(_ device: ICDevice, didCloseSessionWithError error: Error?) {
        guard device === camera, link != .seen else { return }
        files = []; held = [:]
        link = wanted ? .locked : .seen
        onChange?()
    }
    func device(_ device: ICDevice, didEncounterError error: Error?) {
        if let error { LuminaLog.app.error("phone: error \((error as NSError).code, privacy: .public)") }
    }
    /// Unlocked, or Trust was tapped: it opens by itself.
    func cameraDeviceDidRemoveAccessRestriction(_ device: ICDevice) {
        guard device === camera, wanted, let c = camera else { return }
        why = nil
        if c.hasOpenSession { if link == .locked { link = .reading } } else { link = .locked; open() }
        onChange?()
    }
    func cameraDeviceDidEnableAccessRestriction(_ device: ICDevice) {
        guard device === camera, wanted, link != .ready else { return }
        link = .locked
        why = "Unlock the iPhone."
        onChange?()
    }

    // MARK: Its files

    func deviceDidBecomeReady(withCompleteContentCatalog device: ICCameraDevice) {
        guard device === camera else { return }
        originals(device)
        files = []; held = [:]
        take(device.mediaFiles ?? [])
        why = nil
        link = .ready
        LuminaLog.app.notice("phone: \(self.files.count, privacy: .public) files listed")
        onChange?()
    }
    func cameraDevice(_ camera: ICCameraDevice, didAdd items: [ICCameraItem]) {
        guard camera === self.camera, link == .ready else { return }     // before that, the whole list comes at once
        take(items)
        onChange?()
    }
    func cameraDevice(_ camera: ICCameraDevice, didRemove items: [ICCameraItem]) {
        guard camera === self.camera, link == .ready else { return }
        let gone = Set(items.compactMap { ($0 as? ICCameraFile).map { Self.file($0).key } })
        files.removeAll { gone.contains($0.key) }
        for k in gone { held[k] = nil }
        onChange?()
    }
    private func take(_ items: [ICCameraItem]) {
        for case let f as ICCameraFile in items {
            let x = Self.file(f)
            if held[x.key] == nil { files.append(x) }
            held[x.key] = f
        }
    }
    private static func file(_ f: ICCameraFile) -> PhoneBrowse.File {
        let at = f.exifCreationDate ?? f.fileCreationDate ?? f.creationDate, n = f.name ?? "", folder = f.parentFolder?.name ?? ""
        return .init(key: PhoneBrowse.File.key(folder: folder, name: n, bytes: Int64(f.fileSize), at: at), name: n, folder: folder, bytes: Int64(f.fileSize), at: at,
                     w: max(0, f.width), h: max(0, f.height), sec: f.duration.isFinite ? max(0, f.duration) : 0)
    }

    func cameraDevice(_ camera: ICCameraDevice, didReceiveThumbnail thumbnail: CGImage?, for item: ICCameraItem, error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveMetadata metadata: [AnyHashable: Any]?, for item: ICCameraItem, error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didRenameItems items: [ICCameraItem]) {}
    func cameraDeviceDidChangeCapability(_ camera: ICCameraDevice) { if camera === self.camera { originals(camera) } }
    func cameraDevice(_ camera: ICCameraDevice, didReceivePTPEvent eventData: Data) {}
}
#endif
