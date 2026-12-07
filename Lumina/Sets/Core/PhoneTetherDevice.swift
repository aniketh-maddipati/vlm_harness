#if DEBUG
import Foundation
import ImageCaptureCore

/// Tether iPhone's device half (Debug builds only): ImageCaptureCore over the USB cable. Finds an iPhone or iPad
/// (never a camera or a card: `PhoneTether.isPhone`), opens a session, asks for the phone's converted presentation
/// (HEIC as the phone's own JPEG, ProRAW as DNG), and names the files the phone adds after its catalog is complete:
/// what was on the phone when the tether began is never taken. A download reads the phone and writes into the
/// folder it is given; nothing on the phone is renamed, written or deleted (no delete option is ever passed).
/// Needs `com.apple.security.device.usb` (measured: a sandboxed app sees no device without it).
final class PhoneTetherDevice: NSObject, ICDeviceBrowserDelegate, ICCameraDeviceDelegate {
    var onChange: (() -> Void)?
    var onAdded: (([PhoneTether.Item]) -> Void)?
    private(set) var deviceName: String?
    private(set) var ready = false
    private(set) var why: String?
    private var browser: ICDeviceBrowser?
    private var camera: ICCameraDevice?
    private var files: [String: ICCameraFile] = [:]

    var running: Bool { browser != nil }

    func start() {
        guard browser == nil else { return }
        let b = ICDeviceBrowser()
        b.delegate = self
        b.browsedDeviceTypeMask = ICDeviceTypeMask(rawValue: ICDeviceTypeMask.camera.rawValue | ICDeviceLocationTypeMask.local.rawValue) ?? .camera
        browser = b
        b.start()
    }

    func stop() {
        browser?.stop(); browser = nil
        if let c = camera { c.delegate = nil; c.requestCloseSession() }
        camera = nil; deviceName = nil; ready = false; why = nil; files = [:]
    }

    /// Copies one file the phone added into `dir` under `name` (never over a file: the caller picks a free name).
    /// Answers the file written, or why not.
    func download(_ key: String, into dir: URL, as name: String, done: @escaping @Sendable (URL?, String?) -> Void) {
        guard let file = files[key] else { return done(nil, "the iPhone no longer offers it") }
        let opts: [ICDownloadOption: Any] = [.downloadsDirectoryURL: dir, .saveAsFilename: name, .overwrite: false]
        _ = file.requestDownload(options: opts) { filename, error in
            if let error { return done(nil, error.localizedDescription) }
            done(dir.appendingPathComponent(filename ?? name), nil)
        }
    }

    func forget(_ key: String) { files[key] = nil }

    // MARK: ICDeviceBrowserDelegate

    func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
        guard camera == nil, let cam = device as? ICCameraDevice, PhoneTether.isPhone(productKind: cam.productKind),
              cam.transportType == ICDeviceTransport.transportTypeUSB.rawValue else { return }
        camera = cam
        deviceName = cam.name ?? cam.productKind
        why = nil
        cam.delegate = self
        cam.requestOpenSession()
        LuminaLog.app.notice("phone tether: \(cam.productKind ?? "phone", privacy: .public) found on USB")
        onChange?()
    }

    func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) {
        guard device === camera else { return }
        dropCamera()
    }

    // MARK: ICDeviceDelegate

    func didRemove(_ device: ICDevice) { if device === camera { dropCamera() } }

    func device(_ device: ICDevice, didOpenSessionWithError error: Error?) {
        guard device === camera else { return }
        if let error {
            why = "Unlock the iPhone and tap Trust."
            LuminaLog.app.error("phone tether: the session did not open: \(error.localizedDescription, privacy: .public)")
        } else if let cam = camera, cam.capabilities.contains(ICDeviceCapability.cameraDeviceSupportsHEIF.rawValue) {
            cam.mediaPresentation = .convertedAssets
        }
        onChange?()
    }

    func device(_ device: ICDevice, didCloseSessionWithError error: Error?) {
        guard device === camera else { return }
        ready = false
        onChange?()
    }

    func device(_ device: ICDevice, didEncounterError error: Error?) {
        if let error { LuminaLog.app.error("phone tether: \(error.localizedDescription, privacy: .public)") }
    }

    // MARK: ICCameraDeviceDelegate

    func deviceDidBecomeReady(withCompleteContentCatalog device: ICCameraDevice) {
        guard device === camera else { return }
        ready = true
        why = nil
        LuminaLog.app.notice("phone tether: catalog complete, \(device.mediaFiles?.count ?? 0, privacy: .public) files already there (not taken)")
        onChange?()
    }

    func cameraDevice(_ camera: ICCameraDevice, didAdd items: [ICCameraItem]) {
        guard camera === self.camera, ready else { return }
        var out: [PhoneTether.Item] = []
        for case let f as ICCameraFile in items where f.wasAddedAfterContentCatalogCompleted {
            guard let name = f.name, PhoneTether.isName(name) else { continue }
            let created = f.exifCreationDate ?? f.fileCreationDate ?? f.creationDate
            let key = PhoneTether.Item.key(name: name, size: Int64(f.fileSize), created: created)
            files[key] = f
            out.append(.init(key: key, name: name, size: Int64(f.fileSize), shot: created))
        }
        if !out.isEmpty { onAdded?(out) }
    }

    func cameraDevice(_ camera: ICCameraDevice, didRemove items: [ICCameraItem]) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveThumbnail thumbnail: CGImage?, for item: ICCameraItem, error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveMetadata metadata: [AnyHashable: Any]?, for item: ICCameraItem, error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didRenameItems items: [ICCameraItem]) {}
    func cameraDeviceDidChangeCapability(_ camera: ICCameraDevice) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceivePTPEvent eventData: Data) {}
    func cameraDeviceDidRemoveAccessRestriction(_ device: ICDevice) { onChange?() }
    func cameraDeviceDidEnableAccessRestriction(_ device: ICDevice) {
        why = "Unlock the iPhone."
        onChange?()
    }

    private func dropCamera() {
        camera?.delegate = nil
        camera = nil; deviceName = nil; ready = false; files = [:]
        LuminaLog.app.notice("phone tether: phone unplugged")
        onChange?()
    }
}
#endif
