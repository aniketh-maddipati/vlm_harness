#if DEBUG
import Foundation
import ImageCaptureCore

/// The one search for phones on the USB cable, shared by Tether iPhone and Import's iPhone. Once begun it goes on until Lumina
/// quits: a search that is stopped takes the phone with it, and a new one in the same run is never told of that phone again
/// (measured 2026-12-31: found in 0.1 s the first time, not in 12 s the second; `measure.sh again`).
final class PhoneCable: NSObject, ICDeviceBrowserDelegate {
    static let shared = PhoneCable()
    private var browser: ICDeviceBrowser?
    private var phones: [ICCameraDevice] = []
    private var users: [ObjectIdentifier: (added: (ICCameraDevice) -> Void, removed: (ICDevice) -> Void)] = [:]

    /// Tells `user` of the phones there now and of each that comes or goes. The first call is what makes macOS ask.
    func join(_ user: AnyObject, added: @escaping (ICCameraDevice) -> Void, removed: @escaping (ICDevice) -> Void) {
        users[ObjectIdentifier(user)] = (added, removed)
        phones.forEach(added)
        guard browser == nil else { return }
        let b = ICDeviceBrowser()
        b.delegate = self
        b.browsedDeviceTypeMask = ICDeviceTypeMask(rawValue: ICDeviceTypeMask.camera.rawValue | ICDeviceLocationTypeMask.local.rawValue) ?? .camera
        browser = b
        b.start()
    }
    func leave(_ user: AnyObject) { users[ObjectIdentifier(user)] = nil }

    func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
        guard let cam = device as? ICCameraDevice, PhoneTether.isPhone(productKind: cam.productKind),
              cam.transportType == ICDeviceTransport.transportTypeUSB.rawValue, !phones.contains(where: { $0 === cam }) else { return }
        phones.append(cam)
        users.values.forEach { $0.added(cam) }
    }
    func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) { gone(device) }
    /// Also from the phone's own delegate, which can hear of it first.
    func gone(_ device: ICDevice) {
        phones.removeAll { $0 === device }
        users.values.forEach { $0.removed(device) }
    }
}
#endif
