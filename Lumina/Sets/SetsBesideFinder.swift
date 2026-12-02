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

/// Open's Folder tile in Debug builds (ruled 2026-12-01): Lumina takes the left half of the screen, a new Finder
/// window the right half, and that window is closed after the drop. Lumina tells Finder to do it (Apple events,
/// `Config/Lumina-Dev.entitlements`, one system prompt); it reads nothing from Finder but the new window's id.
/// The geometry and the scripts are plain values, tested on their own.
extension SetsBesideFinder {
    /// Lumina on the left, Finder on the right, the gap between them, full height.
    /// Lumina is never narrower than `least` (its window's minimum: narrower, the page is cut off at both sides);
    /// Finder takes what is left.
    static func halves(visible: CGRect, least: CGFloat = 0) -> (lumina: CGRect, finder: CGRect) {
        let w = min(max(((visible.width - gap) / 2).rounded(.down), least), visible.width - gap - 320)
        return (CGRect(x: visible.minX, y: visible.minY, width: w, height: visible.height),
                CGRect(x: visible.minX + w + gap, y: visible.minY, width: visible.width - w - gap, height: visible.height))
    }

    /// `rect` (AppKit's coordinates) as Finder's `bounds`: {left, top, right, bottom} from the top of the main screen.
    static func scriptBounds(_ rect: CGRect, mainTop: CGFloat) -> [Int] {
        [Int(rect.minX.rounded()), Int((mainTop - rect.maxY).rounded()), Int(rect.maxX.rounded()), Int((mainTop - rect.minY).rounded())]
    }

    /// A new Finder window at `bounds`, showing `folder` when it can; answers the window's id.
    static func openScript(bounds b: [Int], folder: String?) -> String {
        let quoted = folder.map { $0.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") }
        let target = quoted.map { "\n  try\n    set target of w to (POSIX file \"\($0)\" as alias)\n  end try" } ?? ""
        return "tell application \"Finder\"\n  set w to make new Finder window\(target)\n  set bounds of w to {\(b[0]), \(b[1]), \(b[2]), \(b[3])}\n  return id of w\nend tell"
    }

    /// Closes the Finder window Lumina opened, and no other.
    static func closeScript(id: Int) -> String {
        "tell application \"Finder\"\n  try\n    close Finder window id \(id)\n  end try\nend tell"
    }

    #if DEBUG
    /// Runs `source`; the integer it answers (a window id), or why it failed. −1743 is the user's "Don't Allow".
    static func run(_ source: String) -> (id: Int?, why: String?) {
        var err: NSDictionary?
        let out = NSAppleScript(source: source)?.executeAndReturnError(&err)
        if let err {
            let code = err[NSAppleScript.errorNumber] as? Int ?? 0
            return (nil, code == -1743 ? "Allow Lumina Dev to control Finder in System Settings ▸ Privacy & Security ▸ Automation" : "Finder did not answer (\(code))")
        }
        return (out.map { Int($0.int32Value) }, nil)
    }
    #endif
}
