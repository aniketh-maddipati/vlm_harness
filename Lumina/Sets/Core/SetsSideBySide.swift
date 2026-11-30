import AppKit
import ApplicationServices

/// Handoff's Open in Lightroom, side by side: Lumina's window takes the left half of its screen and
/// Lightroom's the right half. Lumina's own window is always its to move. Lightroom's is another
/// app's: macOS lets Lumina place it only with the Accessibility permission (System Settings ▸
/// Privacy & Security ▸ Accessibility), asked for on the first try. Without it Lumina moves only
/// itself and says so. Lumina sets a position and a size on one window; it reads nothing from
/// Lightroom and sends it no keys or clicks.
@MainActor
enum SetsSideBySide {
    struct Outcome: Equatable {
        /// "both": both windows placed. "lumina": only Lumina's. "none": nothing moved.
        let side: String
        /// A sentence for the page when Lightroom's window stayed where it was.
        let note: String?
    }

    /// The two halves of a screen's visible frame (AppKit's coordinates: origin bottom left).
    nonisolated static func halves(of visible: CGRect) -> (left: CGRect, right: CGRect) {
        let w = (visible.width / 2).rounded(.down)
        return (CGRect(x: visible.minX, y: visible.minY, width: w, height: visible.height),
                CGRect(x: visible.minX + w, y: visible.minY, width: visible.width - w, height: visible.height))
    }

    /// AppKit's rect in the Accessibility API's coordinates: origin at the top left of the primary screen.
    nonisolated static func topLeft(_ r: CGRect, primaryHeight: CGFloat) -> CGRect {
        CGRect(x: r.minX, y: primaryHeight - r.maxY, width: r.width, height: r.height)
    }

    static func place(bundleIDs: [String]) async -> Outcome {
        guard let window = NSApp.mainWindow ?? NSApp.keyWindow ?? NSApp.windows.first(where: { $0.isVisible && $0.canBecomeMain }),
              let screen = window.screen ?? NSScreen.main else { return Outcome(side: "none", note: nil) }
        if window.styleMask.contains(.fullScreen) {
            return Outcome(side: "none", note: "Lumina is full screen. Leave full screen to sit beside Lightroom.")
        }
        let (left, right) = halves(of: screen.visibleFrame)
        window.setFrame(left, display: true, animate: true)

        // The string is kAXTrustedCheckOptionPrompt's value: macOS shows its own Accessibility prompt once.
        guard AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary) else {
            return Outcome(side: "lumina", note: "Lightroom's window was not moved. To let Lumina place it, allow Lumina in System Settings ▸ Privacy & Security ▸ Accessibility.")
        }
        let primaryHeight = NSScreen.screens.first?.frame.height ?? screen.frame.height
        let target = topLeft(right, primaryHeight: primaryHeight)
        // Lightroom may still be launching: its first window can take a few seconds.
        for _ in 0..<24 {
            if let app = bundleIDs.lazy.compactMap({ NSRunningApplication.runningApplications(withBundleIdentifier: $0).first }).first,
               moveFirstWindow(of: app.processIdentifier, to: target) {
                return Outcome(side: "both", note: nil)
            }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
        return Outcome(side: "lumina", note: "Lightroom's window could not be moved.")
    }

    private static func moveFirstWindow(of pid: pid_t, to rect: CGRect) -> Bool {
        let app = AXUIElementCreateApplication(pid)
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(app, kAXWindowsAttribute as CFString, &value) == .success,
              let windows = value as? [AXUIElement], let win = windows.first else { return false }
        var origin = rect.origin, size = rect.size
        guard let p = AXValueCreate(.cgPoint, &origin), let s = AXValueCreate(.cgSize, &size) else { return false }
        // Position, size, position: a window first moved onto another screen can clamp its size.
        let a = AXUIElementSetAttributeValue(win, kAXPositionAttribute as CFString, p)
        let b = AXUIElementSetAttributeValue(win, kAXSizeAttribute as CFString, s)
        _ = AXUIElementSetAttributeValue(win, kAXPositionAttribute as CFString, p)
        return a == .success && b == .success
    }
}
