import CryptoKit
import XCTest
@testable import Lumina

/// The app ships the design's page unchanged (BUILD-exact rule 1). The bundled copies in
/// Lumina/Sets/Web must be byte-identical to design/handoff; run Scripts/sets_sync_ui.sh after a
/// new handoff.
final class SetsPageBytesTests: XCTestCase {
    func testBundledPageMatchesTheDesign() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        let pairs: [(String, String)] = [
            // Same list as Scripts/page_files.sh
            ("design/handoff/lumina-cull/Lumina Sets v12.dc.html", "Lumina/Sets/Web/Lumina Sets v12.dc.html"),
            ("design/handoff/lumina-cull/Lumina Edit v23.dc.html", "Lumina/Sets/Web/Lumina Edit v23.dc.html"),
            ("design/handoff/lumina-cull/support.js", "Lumina/Sets/Web/support.js"),
            ("design/handoff/lumina-cull/lumina-core-v4.js", "Lumina/Sets/Web/lumina-core-v4.js"),
            ("design/handoff/lumina-cull/lumina-v4-data.js", "Lumina/Sets/Web/lumina-v4-data.js"),
            ("design/handoff/lumina-cull/lumina-measure.js", "Lumina/Sets/Web/lumina-measure.js"),
            ("design/handoff/lumina-cull/lumina-motion.js", "Lumina/Sets/Web/lumina-motion.js"),
            ("design/handoff/lumina-cull/lumina-canvas.js", "Lumina/Sets/Web/lumina-canvas.js"),
            ("design/handoff/lumina-cull/lumina-views.js", "Lumina/Sets/Web/lumina-views.js"),
            ("design/handoff/lumina-cull/lumina-files.js", "Lumina/Sets/Web/lumina-files.js"),
            ("design/handoff/lumina-cull/lumina-import.js", "Lumina/Sets/Web/lumina-import.js"),
            ("design/handoff/lumina-cull/lumina-export.js", "Lumina/Sets/Web/lumina-export.js"),
            ("design/handoff/lumina-cull/lumina-selftest.js", "Lumina/Sets/Web/lumina-selftest.js"),
            // Pick's ask line: served and loaded in Debug builds only (SetsSchemeHandler.askFile, SetsPage.askScript).
            ("design/handoff/lumina-cull/lumina-ask.js", "Lumina/Sets/Web/lumina-ask.js"),
            // Skim, the video step (Debug builds with LUMINA_PAGE=skim): its own handoff, Pick's support.js.
            ("design/handoff/lumina-skim/Lumina Skim v3.dc.html", "Lumina/Sets/Web/Lumina Skim v3.dc.html"),
            ("design/handoff/lumina-skim/lumina-video-data-mvp.js", "Lumina/Sets/Web/lumina-video-data-mvp.js"),
            ("design/handoff/lumina-skim/lumina-cut.js", "Lumina/Sets/Web/lumina-cut.js"),
            ("design/handoff/lumina-skim/lumina-video-ask.js", "Lumina/Sets/Web/lumina-video-ask.js"),
            ("design/handoff/lumina-skim/support.js", "Lumina/Sets/Web/support.js"),
            // The one motion formula, shared with Pick (docs/motion/MOTION.md): Skim's copy equals Pick's, both equal the bundle's.
            ("design/handoff/lumina-skim/lumina-motion.js", "Lumina/Sets/Web/lumina-motion.js"),
            ("design/handoff/vendor/react.production.min.js", "Lumina/Sets/Web/react.production.min.js"),
            ("design/handoff/vendor/react-dom.production.min.js", "Lumina/Sets/Web/react-dom.production.min.js"),
        ]
        for (design, bundled) in pairs {
            let a = try Data(contentsOf: repo.appendingPathComponent(design))
            let b = try Data(contentsOf: repo.appendingPathComponent(bundled))
            XCTAssertEqual(SHA256.hash(data: a).description, SHA256.hash(data: b).description,
                           "\(bundled) drifted from \(design) — run Scripts/sets_sync_ui.sh")
        }
    }

    /// Babel stays in design/handoff/vendor (the prototype) but not in the app: no page file loads it.
    func testBabelIsNotBundled() {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        XCTAssertFalse(FileManager.default.fileExists(atPath: repo.appendingPathComponent("Lumina/Sets/Web/babel.min.js").path),
                       "babel.min.js is back in Lumina/Sets/Web — run Scripts/sets_sync_ui.sh")
        XCTAssertFalse(SetsSchemeHandler.vendorFiles.contains("babel.min.js"))
    }

    func testVendoredRuntimeMatchesTheSRIPinnedInSupportJS() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        let support = try String(contentsOf: repo.appendingPathComponent("design/handoff/lumina-cull/support.js"), encoding: .utf8)
        for (file, key) in [("react.production.min.js", "REACT_SRI"), ("react-dom.production.min.js", "REACT_DOM_SRI"), ("babel.min.js", "BABEL_SRI")] {
            let data = try Data(contentsOf: repo.appendingPathComponent("design/handoff/vendor/\(file)"))
            let sri = "sha384-" + Data(SHA384.hash(data: data)).base64EncodedString()
            XCTAssertTrue(support.contains("var \(key) = \"\(sri)\""), "\(file) doesn't match \(key) in support.js")
        }
    }
}
