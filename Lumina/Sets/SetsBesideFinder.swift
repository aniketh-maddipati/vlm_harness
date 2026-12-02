import AppKit

/// Window ▸ Fit Beside Finder: where Lumina's window goes so that it sits next to Finder's front window.
/// Lumina reads only where that window is (its bounds and that Finder owns it, from the window list; no titles, no
/// contents, no screen recording) and moves only its own window. `frame` is plain geometry, tested on its own.
enum SetsBesideFinder {
    /// The narrowest Lumina is worth using at; with less room than this beside Finder it takes the left of the screen.
    static let minWidth: CGFloat = 620
    static let gap: CGFloat = 8

    /// Lumina's frame on a screen whose usable area is `visible`, given Finder's front window there (`finder`, in the
    /// same coordinates; nil when there is none): the wider free side beside it, full height. With no Finder window,
    /// or less than `minWidth` free on both sides, the left three fifths of the screen.
    static func frame(visible: CGRect, finder: CGRect?) -> CGRect {
        let fallback = CGRect(x: visible.minX, y: visible.minY, width: (visible.width * 0.6).rounded(), height: visible.height)
        guard let f = finder?.intersection(visible), !f.isNull, f.width > 0 else { return fallback }
        let left = f.minX - visible.minX - gap, right = visible.maxX - f.maxX - gap
        if max(left, right) < minWidth { return fallback }
        return left >= right
            ? CGRect(x: visible.minX, y: visible.minY, width: left, height: visible.height)
            : CGRect(x: f.maxX + gap, y: visible.minY, width: right, height: visible.height)
    }

    /// Finder's front ordinary window on `screen`, in AppKit's coordinates (origin at the bottom left); nil when Finder
    /// shows none there. The desktop itself and Finder's small panels are not windows to sit beside.
    static func finderWindow(on screen: NSScreen) -> CGRect? {
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]],
              let top = NSScreen.screens.first?.frame.maxY else { return nil }
        for w in list {
            guard (w[kCGWindowOwnerName as String] as? String) == "Finder", (w[kCGWindowLayer as String] as? Int) == 0,
                  let b = w[kCGWindowBounds as String] as? [String: Any], let r = CGRect(dictionaryRepresentation: b as CFDictionary),
                  r.width >= 300, r.height >= 200 else { continue }
            let flipped = CGRect(x: r.minX, y: top - r.maxY, width: r.width, height: r.height)
            if flipped.intersects(screen.visibleFrame) { return flipped }
        }
        return nil
    }
}

/// Open's Folder tile (ruled 2026-12-01): Lumina's own folder panel beside its window, Lumina on the left and the
/// panel on the right, put back when the panel closes. The panel is Lumina's window, so it needs no other app
/// (a Finder window told to sit there landed in another Stage Manager stage, out of sight).
extension SetsBesideFinder {
    /// Lumina on the left, the panel on the right, the gap between them, full height.
    /// Lumina is never narrower than `least` (its window's minimum: narrower, the page is cut off at both sides);
    /// the panel takes what is left, and never less than 320 pt.
    static func halves(visible: CGRect, least: CGFloat = 0) -> (lumina: CGRect, panel: CGRect) {
        let w = min(max(((visible.width - gap) / 2).rounded(.down), least), visible.width - gap - 320)
        return (CGRect(x: visible.minX, y: visible.minY, width: w, height: visible.height),
                CGRect(x: visible.minX + w + gap, y: visible.minY, width: visible.width - w - gap, height: visible.height))
    }
}
