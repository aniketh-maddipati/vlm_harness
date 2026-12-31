import AppKit
import UniformTypeIdentifiers
import WebKit

/// Serves the page from local files under `lumina://`. Nothing loads from the network.
///
/// - `lumina://app/<file>`     the design's page files, byte-identical
/// - `lumina://vendor/<file>`  React and React DOM (support.js asks for them via `window.__resources`).
///   Not Babel: support.js loads it only for an `<x-import>` of a .jsx/.tsx file, which no page file
///   has (Scripts/sets_sync_ui.sh refuses a sync that adds one), so its 3 MB stay out of the bundle.
/// - `lumina://app/media/{head,preview,thumb}?p=<folder/file>&o=&l=&ori=`  the opened folder's
///   photos, read natively by byte range (SetsIngest). Same origin as the page, so it can measure
///   them on a canvas. Never a whole RAW, never the network.
/// - `lumina://photo/seed/<seed>/<w>/<h>`  stand-in photos for the design's sample shoot (the
///   page's picsum URLs are pointed here). Debug fixture data only; off once the sample goes.
/// - `lumina://render/<folder/file>?look=<look string>&px=<long edge>&seq=<n>[&tier=small][&decoder=8][&lane=thumb]`
///   (`&base=jpeg&o=&l=&ori=`: Sort's edited tile, the look on the embedded JPEG, SetsEditedTiles)
///   the Edit step's preview when the native canvas isn't available (the image fallback path):
///   the RAW through LookPipeline (LookRenderer: developed once per (file, px, decoder), the look
///   per request, one render at a time). `tier=small` renders a quarter of `px` on each edge (the
///   drag tier). A request overtaken by a newer `seq` for the same file answers 409 without
///   rendering; a bad look string 400; a file outside the opened folders 404.
nonisolated final class SetsSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "lumina"
    static let pageFile = "Lumina Sets v12.dc.html"
    /// Edit is its own page, which support.js fetches when Sets mounts it (`<dc-import name="Lumina Edit v23">`).
    static let editPageFile = "Lumina Edit v23.dc.html"
    /// The video step's page (design/handoff/lumina-skim), shown by the Lumina Skim app (`LUMINA_SKIM_APP`,
    /// Config/Skim.xcconfig) and by a Debug build run with `LUMINA_PAGE=skim` (Scripts/dev-skim.sh): `SetsPage`.
    /// It reads clips through WebKit's own `<video>` from a folder the user picks, with no plumbing yet.
    /// support.js is Pick's, byte for byte; so is lumina-motion.js (the one motion formula, docs/motion/MOTION.md).
    static let skimPageFile = "Lumina Skim v3.dc.html"
    static let skimFiles = [skimPageFile, "lumina-video-data-mvp.js", "lumina-cut.js", "lumina-video-ask.js", "lumina-motion.js"]
    static let vendorFiles = ["react.production.min.js", "react-dom.production.min.js"]
    /// A Debug-only prototype: the minimal ingest (drop anything, one line, counts as sets). Scripts/dev-ingest.sh's
    /// "Lumina Ingest" app (`LUMINA_PAGE=ingest`) shows it on Skim's side, so no plumbing and no Edit canvas.
    static let ingestPageFile = "Lumina Ingest v1.html"
    /// Its camera clock alignment (design/handoff/lumina-ingest/lumina-ingest-clocks.js), loaded by the page.
    static let ingestFiles = [ingestPageFile, "lumina-ingest-clocks.js", "lumina-ingest-shoots.js"]
    /// What `lumina://app/<file>` serves. Debug builds and the probe: the same list as
    /// Scripts/page_files.sh, with the design's self-test, which the page asks for only with
    /// `?selftest` (`probe.sh selftest`). The app's Release build does not serve the self-test
    /// (S4): the file stays in the bundle, because the page files ship byte for byte, but the
    /// binary has no name for it, so `?selftest` gets "not served" and the page runs as usual.
    /// The Lumina app's Release build serves both pages (Photos / Video in one window); the Lumina Skim app's serves
    /// Skim's page and support.js, nothing of Pick's.
    /// lumina-canvas.js (the canvas ops, moved out of the page) is loaded by the page's head in every build of Lumina,
    /// after lumina-motion.js (the canvas's one spring).
    /// lumina-views.js (the ask line's temporary views on the canvas: a typed spec, never code) is loaded right after lumina-canvas.js.
    /// lumina-files.js (what is inside one of Import's sources, and the tray) before it:
    /// lumina-import.js (the Import page's tiles and its bar) after it, then lumina-export.js (the one Export for photos and clips).
    /// lumina-ask.js (Pick's ask line: the grammar and the image match, in every build of Lumina since the match runs
    /// in-process) is asked for by the page when the host sets `window.luminaAsk` (`SetsPage.askScript`). Its
    /// language-model parts (`askModel`, `askLocate`, `askIndex`, `tags`) are Debug-only bridge ops: the line reads as
    /// the grammar and the image match alone without them.
    #if DEBUG || LUMINA_TOOLS
    static let pageFiles = [pageFile, editPageFile, "support.js", "lumina-core-v4.js", "lumina-v4-data.js", "lumina-measure.js", "lumina-motion.js", "lumina-canvas.js", "lumina-views.js", "lumina-files.js", "lumina-import.js", "lumina-export.js", "lumina-selftest.js", "lumina-ask.js"] + skimFiles + ingestFiles
    #elseif LUMINA_SKIM_APP
    static let pageFiles = skimFiles + ["support.js"]
    #else
    static let pageFiles = [pageFile, editPageFile, "support.js", "lumina-core-v4.js", "lumina-v4-data.js", "lumina-measure.js", "lumina-motion.js", "lumina-canvas.js", "lumina-views.js", "lumina-files.js", "lumina-import.js", "lumina-export.js", "lumina-ask.js"] + skimFiles
    #endif

    /// The page's own files are never kept by WebKit's cache. A reload asks only for the page itself again;
    /// without this a script beside it could come from the cache of the page before, so a new page ran
    /// with an old lumina-core-v4.js ("undefined is not an object (evaluating 'T.min')" after the hot build
    /// added LuminaCore.TIME_DETAIL). They are read from the bundle, so this costs nothing.
    static let fresh = ["Cache-Control": "no-store"]

    /// support.js's CDN URLs → local. Passed to the page as `window.__resources`.
    static let resources: [String: String] = [
        "https://unpkg.com/react@18.3.1/umd/react.production.min.js": "\(scheme)://vendor/react.production.min.js",
        "https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js": "\(scheme)://vendor/react-dom.production.min.js",
    ]

    let pageRoot: URL
    let vendorRoot: URL
    let standInPhotos: Bool
    /// The opened folders' reader. Nil in the prototype (the page reads its own files there).
    let ingest: SetsIngest?
    private let lock = NSLock()
    private var _served: [String] = []
    private var stopped: Set<ObjectIdentifier> = []
    var served: [String] { lock.withLock { _served } }
    /// Made on the first render request (compiles the Metal kernels), nil when the rules file is
    /// missing from the bundle (the probe without LUMINA_RULES).
    private var _renderer: LookRenderer?
    private var rendererTried = false
    var renderStats: LookRenderer.Stats? { lock.withLock { _renderer?.stats } }
    /// The photos' automatic masks (the bridge's `SetsMasks`), for a look with `mask:` tokens on the
    /// image path. Nil: such a look renders without them.
    var masks: SetsMasks?
    /// The open shoot's own folder in the container (`shoots/<id>/`), where Sort's edited tiles are kept. Main thread.
    var shootFolder: (@MainActor () -> URL?)?
    private var _edited: SetsEditedTiles?
    private var editedTried = false
    var editedStats: SetsEditedTiles.Stats? { lock.withLock { _edited?.stats } }

    init(pageRoot: URL, vendorRoot: URL, standInPhotos: Bool, ingest: SetsIngest? = nil) {
        self.pageRoot = pageRoot
        self.vendorRoot = vendorRoot
        self.standInPhotos = standInPhotos
        self.ingest = ingest
    }

    static var pageURL: URL {
        URL(string: "\(scheme)://app/\(SetsPage.current.file.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed)!)")!
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let host = url.host else { return fail(task) }
        let path = Self.path(url)
        let isMedia = (host == "app" && path.hasPrefix("media/")) || host == "render"
        if !isMedia { lock.withLock { _served.append(url.absoluteString) } }
        switch host {
        case "app" where isMedia:
            media(task, url, String(path.dropFirst("media/".count)))
        case "render":
            render(task, url, path)
        case "app":
            guard Self.pageFiles.contains(path), var data = try? Data(contentsOf: pageRoot.appendingPathComponent(path)) else { return fail(task) }
            if standInPhotos, path == Self.pageFile || path == Self.editPageFile, let text = String(data: data, encoding: .utf8) {
                data = Data(text.replacingOccurrences(of: "https://picsum.photos/", with: "\(Self.scheme)://photo/").utf8)
            }
            respond(task, url, data, mime(path), headers: (path.hasSuffix(".html") ? SetsOffline.pageHeaders : [:]).merging(Self.fresh) { $1 })
        case "vendor":
            guard Self.vendorFiles.contains(path), let data = try? Data(contentsOf: vendorRoot.appendingPathComponent(path)) else { return fail(task) }
            respond(task, url, data, "text/javascript", headers: Self.fresh)
        case "photo" where standInPhotos:
            let parts = path.split(separator: "/").map(String.init)      // seed/<seed>/<w>/<h>
            guard parts.count == 4, let w = Int(parts[2]), let h = Int(parts[3]),
                  let data = StandInPhoto.jpeg(seed: parts[1], width: w, height: h) else { return fail(task) }
            respond(task, url, data, "image/jpeg")
        default:
            fail(task)
        }
    }

    /// The URL's path without its leading slash, percent-decoded once. Decoding twice would turn a
    /// file named "50%41.ARW" (sent as "50%2541.ARW") into "50A.ARW".
    static func path(_ url: URL) -> String {
        String(url.path(percentEncoded: false).dropFirst())
    }

    /// The query as name → value (the first of a repeated name). A `+` is a space, as in
    /// application/x-www-form-urlencoded (what URLSearchParams writes); plumbing.js sends
    /// encodeURIComponent, where a space is %20 and a real `+` is %2B, so both read the same.
    /// URLComponents.queryItems alone keeps `+` as a plus: a folder named "with space" was 404.
    static func query(_ url: URL) -> [String: String] {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedQueryItems ?? []
        let decode = { (s: String) in s.replacingOccurrences(of: "+", with: " ").removingPercentEncoding }
        var out: [String: String] = [:]
        for i in items {
            guard let name = decode(i.name), let raw = i.value, let value = decode(raw), out[name] == nil else { continue }
            out[name] = value
        }
        return out
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        lock.withLock { _ = stopped.insert(ObjectIdentifier(task)) }
    }

    /// Photo bytes, read off the main thread on the ingest's bounded queue. Errors carry a status
    /// the page can tell apart: 404 not in an opened folder, 410 the card went away, 422 unreadable.
    private func media(_ task: WKURLSchemeTask, _ url: URL, _ kind: String) {
        guard let ingest else { return fail(task) }
        let q = Self.query(url)
        guard let rel = q["p"] else { return status(task, url, 404, "no file") }
        let preview = SetsIngest.Preview(rel: rel, offset: SetsNumber.fileRange(q["o"]), length: SetsNumber.fileRange(q["l"]), orientation: SetsNumber.orientation(q["ori"]))
        let work: () throws -> Data
        switch kind {
        case "head": work = { try ingest.head(rel) }
        case "preview": work = { try ingest.preview(preview) }
        case "thumb": let small = q["w"] == "360"; work = { try ingest.thumb(preview, small: small) }
        default: return status(task, url, 404, "unknown media \(kind)")
        }
        ingest.enqueue(work) { [weak self] r in
            guard let self, !self.lock.withLock({ self.stopped.remove(ObjectIdentifier(task)) != nil }) else { return }
            switch r {
            case .success(let data):
                self.respond(task, url, data, kind == "head" ? "application/octet-stream" : "image/jpeg")
            case .failure(let e as SetsIngest.Failure):
                self.status(task, url, e.kind == .gone ? 410 : e.kind == .notFound ? 404 : 422, e.description)
            case .failure(let e):
                self.status(task, url, 422, "\(e)")
            }
        }
    }

    private func lookRenderer() -> LookRenderer? {
        lock.withLock {
            if !rendererTried {
                rendererTried = true
                _renderer = try? LookRenderer(rules: LookRules.bundled())
            }
            return _renderer
        }
    }

    /// The Edit preview. Rendered on the renderer's own serial queue; the page's `seq` decides
    /// which requests still matter.
    private func render(_ task: WKURLSchemeTask, _ url: URL, _ rel: String) {
        guard let ingest else { return fail(task) }
        let q = Self.query(url)
        guard !rel.isEmpty, let file = ingest.resolve(rel) else { return status(task, url, 404, "not in an opened folder") }
        if q["base"] == "jpeg" { return editedTile(task, url, rel, file, q) }
        guard let renderer = lookRenderer() else { return status(task, url, 503, "no look pipeline (rules-v1.json missing)") }
        let look = q["look"] ?? "", seq = SetsNumber.seq(q["seq"], text: true)
        // `tier=small` is the image fallback path's drag tier (addendum §7): a quarter of the
        // asked size on each edge, the same rule the native canvas's `small` texture follows.
        var px = SetsNumber.renderEdge(q["px"])
        if q["tier"] == "small" { px = max(64, px / 4) }
        let decoder = SetsNumber.decoder(q["decoder"])
        // `o`, `l`, `ori`: the embedded JPEG's range (the page's parseHead), the stand-in when the RAW can't be developed.
        var preview: LookBases.PreviewFallback?
        let o = SetsNumber.fileRange(q["o"]), l = SetsNumber.fileRange(q["l"])
        if o > 0, l > 0 { preview = LookBases.PreviewFallback(offset: o, length: l, orientation: SetsNumber.orientation(q["ori"])) }
        // `lane=thumb`: small renders of another look of a photo (carry previews, the fan, the contact
        // sheet) keep their own sequence numbers, so they never overtake the canvas's, or it theirs.
        let lane = q["lane"] == "thumb" ? "thumb" : nil
        renderer.requested(rel: LookRenderer.staleKey(rel, lane), seq: seq)
        // A look with `mask:` tokens: the photo's masks, cached or found on its embedded preview, on the render queue.
        let masks = self.masks, maskPreview = preview.map { SetsIngest.Preview(rel: rel, offset: $0.offset, length: $0.length, orientation: $0.orientation) }
        let found: () -> [LookMasks.Found]? = { masks?.waiting(rel: rel, preview: maskPreview) }
        renderer.enqueue({ try renderer.renderJPEG(url: file, rel: rel, look: look, px: px, seq: seq, decoder: decoder, preview: preview, masks: found, lane: lane) }) { [weak self] r in
            guard let self, !self.lock.withLock({ self.stopped.remove(ObjectIdentifier(task)) != nil }) else { return }
            switch r {
            case .success(let data):
                self.respond(task, url, data, "image/jpeg")
            case .failure(is LookRenderer.Stale):
                self.status(task, url, 409, "superseded by a newer request")
            case .failure(let e as Look.ParseError):
                self.status(task, url, 400, e.description)
            case .failure(let e):
                self.status(task, url, FileManager.default.fileExists(atPath: file.path) ? 422 : 410, "\(e)")
            }
        }
    }

    private func editedTiles() -> SetsEditedTiles? {
        lock.withLock {
            if !editedTried {
                editedTried = true
                _edited = try? SetsEditedTiles(rules: LookRules.bundled())
            }
            return _edited
        }
    }

    /// Sort's edited tile (`base=jpeg&lane=sort`): the look on the embedded JPEG at `px`, kept with the shoot
    /// (SetsEditedTiles). No sequence numbers: a tile the page stopped loading is skipped before it renders.
    private func editedTile(_ task: WKURLSchemeTask, _ url: URL, _ rel: String, _ file: URL, _ q: [String: String]) {
        guard let tiles = editedTiles() else { return status(task, url, 503, "no look pipeline (rules-v1.json missing)") }
        let o = SetsNumber.fileRange(q["o"]), l = SetsNumber.fileRange(q["l"])
        guard o > 0, l > 0 else { return status(task, url, 400, "no embedded preview range") }
        let preview = LookBases.PreviewFallback(offset: o, length: l, orientation: SetsNumber.orientation(q["ori"]))
        let dir = MainActor.assumeIsolated { shootFolder?() }?.appendingPathComponent(SetsEditedTiles.folderName, isDirectory: true)
        let masks = self.masks, maskPreview = SetsIngest.Preview(rel: rel, offset: o, length: l, orientation: preview.orientation)
        let id = ObjectIdentifier(task)
        // The embedded JPEG through the ingest's bounded reader and its cache (the grid has just read it): never a read beside the ingest's.
        tiles.tile(url: file, rel: rel, look: q["look"] ?? "", px: SetsNumber.renderEdge(q["px"]), preview: preview, dir: dir,
                   read: ingest.map { ingest in { cb in ingest.enqueue({ try ingest.storedPreview(maskPreview) }, done: cb) } },
                   masks: { masks?.waiting(rel: rel, preview: maskPreview) },
                   cancelled: { [weak self] in guard let self else { return true }; return self.lock.withLock { self.stopped.contains(id) } }) { [weak self] r in
            guard let self, !self.lock.withLock({ self.stopped.remove(id) != nil }) else { return }
            switch r {
            case .success(let data): self.respond(task, url, data, "image/jpeg")
            case .failure(let e as Look.ParseError): self.status(task, url, 400, e.description)
            case .failure(let e): self.status(task, url, FileManager.default.fileExists(atPath: file.path) ? 422 : 410, "\(e)")
            }
        }
    }

    /// An HTTP error the page's fetch() can read (a failed task would look like a network error).
    private func status(_ task: WKURLSchemeTask, _ url: URL, _ code: Int, _ text: String) {
        let body = Data(text.utf8)
        let response = HTTPURLResponse(url: url, statusCode: code, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": "text/plain; charset=utf-8", "Content-Length": "\(body.count)"])!
        task.didReceive(response)
        task.didReceive(body)
        task.didFinish()
    }

    private func respond(_ task: WKURLSchemeTask, _ url: URL, _ data: Data, _ mime: String, headers: [String: String] = [:]) {
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                       headerFields: headers.merging(["Content-Type": mime, "Content-Length": "\(data.count)"]) { $1 })!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private func fail(_ task: WKURLSchemeTask) {
        task.didFailWithError(NSError(domain: "lumina", code: 404,
                                      userInfo: [NSLocalizedDescriptionKey: "not served: \(task.request.url?.absoluteString ?? "?")"]))
    }

    private func mime(_ file: String) -> String {
        UTType(filenameExtension: (file as NSString).pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    }
}

/// Flat, seeded stand-ins for the sample shoot: sky and ground with a hue from the seed.
nonisolated enum StandInPhoto {
    static func jpeg(seed: String, width: Int, height: Int) -> Data? {
        let w = max(1, min(width, 6000)), h = max(1, min(height, 6000))
        var hash: UInt32 = 2166136261
        for b in seed.utf8 { hash = (hash ^ UInt32(b)) &* 16777619 }
        let hue = CGFloat(hash % 360) / 360
        let sky = NSColor(hue: hue, saturation: 0.35, brightness: 0.85, alpha: 1)
        let ground = NSColor(hue: (hue + 0.33).truncatingRemainder(dividingBy: 1), saturation: 0.45, brightness: 0.4, alpha: 1)
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        let horizon = CGFloat(h) * (0.35 + CGFloat((hash >> 9) % 30) / 100)
        ctx.setFillColor(ground.cgColor); ctx.fill(CGRect(x: 0, y: 0, width: w, height: Int(horizon)))
        ctx.setFillColor(sky.cgColor); ctx.fill(CGRect(x: 0, y: Int(horizon), width: w, height: h))
        guard let image = ctx.makeImage() else { return nil }
        return NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.85])
    }
}

/// Which design page the window shows. The Lumina app holds both pages in one window, Debug and Release alike
/// (owner, 2026-12-03: "fuse the apps but keep the workflows separate"): Pick (`Lumina Sets v12`, with Edit inside
/// it) and Skim, the video step. The pages' Photos / Video switch beside the wordmark, and the View menu, go from one
/// to the other (`SetsWindowController.switchPage`); Import is one page, Photos' Open, for both (ruled 2026-12-11). It starts on Photos.
/// A build with `LUMINA_SKIM_APP` (Config/Skim.xcconfig, `LUMINA_APP=skim bash Scripts/release.sh …`) is Skim
/// alone, as before. `LUMINA_PAGE=skim` (Scripts/dev-skim.sh, its own "Lumina Skim" dev app) starts on Video;
/// the probe always starts on Pick.
/// Skim has no plumbing yet: no `window.__lumina`, no Edit canvas, no card watcher.
nonisolated enum SetsPage: String, Sendable {
    case pick, skim

    /// The side the window was switched to; nil until the first switch.
    nonisolated(unsafe) private static var chosen: SetsPage?
    #if DEBUG
    /// The hot build (Scripts/dev.sh, `LUMINA_HOT=1`) relaunches after a Swift change on the side it was on.
    private static let keptSide = "luminaDevSide"
    private static var hot: Bool { ProcessInfo.processInfo.environment["LUMINA_HOT"] == "1" }
    #endif

    static var current: SetsPage {
        #if LUMINA_SKIM_APP
        return .skim
        #else
        if let page = chosen { return page }
        #if DEBUG
        if hot, let side = UserDefaults.standard.string(forKey: keptSide), let page = SetsPage(side: side) { return page }
        if ["skim", "ingest"].contains(ProcessInfo.processInfo.environment["LUMINA_PAGE"]) { return .skim }
        #endif
        return .pick
        #endif
    }

    /// The app's name as people see it (About, the Help menu's report): the Lumina app is "Lumina" on either page.
    var appName: String {
        #if LUMINA_SKIM_APP
        return "Lumina Skim"
        #else
        return "Lumina"
        #endif
    }

    /// Whether this build holds both pages and can switch between them: every build of the Lumina app, not Lumina Skim.
    static var switchable: Bool {
        #if LUMINA_SKIM_APP
        return false
        #else
        return true
        #endif
    }

    /// The pages' names for the two sides (`window.luminaSwitch.go('photos' | 'video')`).
    init?(side: String) {
        switch side {
        case "photos": self = .pick
        case "video": self = .skim
        default: return nil
        }
    }

    var side: String { self == .skim ? "video" : "photos" }

    /// Called on the main thread only, by the window's switch.
    static func choose(_ page: SetsPage) {
        chosen = page
        #if DEBUG
        if hot { UserDefaults.standard.set(page.side, forKey: keptSide) }
        #endif
    }

    /// The pages' Photos / Video switch (every build of the Lumina app): `window.luminaSwitch`, set before either page
    /// runs. The pages show the switch only when it is there, so Lumina Skim shows none.
    static let switchScript = #"""
    (() => {
      const video = /Lumina Skim /.test(decodeURIComponent(location.pathname));
      window.luminaSwitch = {
        current: video ? 'video' : 'photos',
        // One Import for both sides (Photos' Open): `go('import')` from Video; `ask` opens its folder panel too.
        shared: true,
        // Import keeps its folders and cards as tiles (ImportShelf, lumina-import.js).
        shelf: true,
        // One Export for both sides (Photos' page, lumina-export.js): Video hands over its Final Cut file (`put`), and
        // `go('export')` from Video opens it.
        out: true,
        put: (out) => window.webkit.messageHandlers.lumina.postMessage({ op: 'sideOut', act: 'put', out }),
        go: (to, ask) => window.webkit.messageHandlers.lumina.postMessage({ op: 'switchPage', to: String(to), ask: ask === true })
      };
    })();
    """#

    /// Pick's ask line: the page asks for lumina-ask.js only when this flag is there. Every build of Lumina sets it
    /// (the image match ships as Core ML, SetsAskMatch); the Lumina Skim app has no Pick page and sets none.
    static var askScript: String {
        #if LUMINA_SKIM_APP
        return ""
        #else
        return "window.luminaAsk = true;"
        #endif
    }

    /// The ingest prototype's dev app (Scripts/dev-ingest.sh): Skim's side, its own page, the plain open panel.
    static var isIngest: Bool {
        #if DEBUG
        return ProcessInfo.processInfo.environment["LUMINA_PAGE"] == "ingest"
        #else
        return false
        #endif
    }

    var file: String {
        #if DEBUG
        if self == .skim, Self.isIngest { return SetsSchemeHandler.ingestPageFile }
        #endif
        return self == .skim ? SetsSchemeHandler.skimPageFile : SetsSchemeHandler.pageFile
    }

    /// Both pages: tells the window when the page shows an error in place of its screen (the design runtime's
    /// `.sc-logic-error`, e.g. "Lumina Sets v12: undefined is not an object"), and when it no longer does, so the
    /// window can offer Reload Page (a button over the page and ⌘R). Reads nothing else and draws nothing.
    static let errorWatchScript = #"""
    (() => {
      let last = '', armed = false;
      const look = () => {
        armed = false;
        const el = document.querySelector('.sc-logic-error');
        const text = el ? String(el.textContent || 'error').slice(0, 300) : '';
        if (text === last) return;
        last = text;
        try { window.webkit.messageHandlers.lumina.postMessage({ op: 'pageError', message: text }); } catch (_) {}
      };
      const start = () => {
        new MutationObserver(() => { if (!armed) { armed = true; requestAnimationFrame(look); } })
          .observe(document.documentElement, { childList: true, subtree: true });
        look();
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
    })();
    """#

    /// Skim's host: the page's `lumina.video` calls, set before the page runs. `storeAll` and `storeSet`
    /// keep its saved shoots in the app's container (`skimStore` / `skimSave`, SkimStore), so marks survive
    /// a quit; `cover*` keep its saved covers and first measures there too (`skimCover*`, SkimCovers); `health` reads heat and memory (`skimHealth`, SkimHealth) to pace the page's reading; `export*` save Export's files where the user chose and `openInFinalCut` hands a saved .fcpxml to Final Cut (`skimExport*`, SkimExport); `masks` finds the selections in the Viewer's frame (`skimMasks`, SetsMasks); `airdrop` turns live AirDrop on or off, or reports it (`skimAirdrop`, SkimAirdrop); mark, preview and handoff have nothing native behind them yet.
    /// With both pages in one window it is injected for both, and does nothing on Pick.
    /// Skim's ask line and the Mac's own model (Debug builds only, as Pick's `lumina.askModel`): a sentence the reader can't read and the
    /// words it may answer in go to the bridge's `askModel` (SetsAskModel: the loopback, nothing leaves the Mac); the page reads every step of
    /// the answer again and runs only what reads. Release has no such op, so the page gets no `lumina.video.askModel` and searches instead.
    #if DEBUG
    static let skimAskModelLine = "askModel: (b) => post('askModel', { system: String((b && b.system) || ''), user: String((b && b.user) || ''), warm: !!(b && b.warm) }), "
    #else
    static let skimAskModelLine = ""
    #endif
    static let skimHostScript = #"""
    (() => {
      if (!/Lumina Skim /.test(decodeURIComponent(location.pathname))) return;
      const post = (op, a) => window.webkit.messageHandlers.lumina.postMessage(Object.assign({ op }, a || {}));
      window.lumina = window.lumina || {};
      window.lumina.video = Object.assign(window.lumina.video || {}, {
        \#(SetsPage.skimAskModelLine)storeAll: () => post('skimStore'),
        storeSet: (key, value) => post('skimSave', { key: String(key), value: value == null ? null : String(value) }),
        health: (slowdown) => post('skimHealth', { slowdown: Number(slowdown) || 1 }),
        frames: (o) => post('skimFrames', { path: String((o && o.path) || ''), at: ((o && o.at) || []).map(Number), edge: Number((o && o.edge) || 960), q: Number((o && o.q) || 0.85) }),
        coverGet: (keys) => post('skimCoverGet', { keys: (keys || []).map(String) }),
        coverPut: (shoot, recs) => post('skimCoverPut', { shoot, recs }),
        coverTouch: (shoot) => post('skimCoverTouch', { shoot }),
        coverStat: () => post('skimCoverStat'),
        coverDrop: (keys) => post('skimCoverDrop', { keys: (keys || []).map(String) }),
        drive: () => post('skimDrive'),
        showTrash: () => post('skimShowTrash'),
        trashMove: (shoot, paths) => post('skimTrashMove', { shoot: String(shoot), paths: (paths || []).map(String) }),
        trashPutBack: (shoot) => post('skimTrashPutBack', { shoot: String(shoot) }),
        trashList: (shoot) => post('skimTrashList', { shoot: String(shoot) }),
        exportPlace: () => post('skimExportPlace'),
        exportChoose: () => post('skimExportChoose'),
        exportAsk: () => post('skimExportAsk'),
        lutsPlace: () => post('skimLutsPlace'),
        lutsChoose: () => post('skimLutsChoose'),
        lutsInstall: (items) => post('skimLutsInstall', { items: (items || []).map(i => ({ rel: String(i.rel), text: String(i.text) })) }),
        exportSave: (name, text, dir, note) => post('skimExportSave', { name: String(name), text: String(text), dir: dir ? String(dir) : '', note: note || null }),
        exportsList: (shoot) => post('skimExportsList', { shoot: String(shoot) }),
        exportsForget: (id) => post('skimExportsForget', { id: String(id) }),
        exportsTrash: (id) => post('skimExportsTrash', { id: String(id) }),
        exportsPutBack: (id) => post('skimExportsPutBack', { id: String(id) }),
        exportsReveal: (id) => post('skimExportsReveal', { id: String(id) }),
        exportsOpen: (id) => post('skimExportsOpen', { id: String(id) }),
        showInFinder: (path) => post('skimShowInFinder', { path: String(path) }),
        exportsRead: (id) => post('skimExportsRead', { id: String(id) }),
        showClips: (paths) => post('skimShowClips', { paths: (paths || []).map(String) }),
        exportDefault: (path) => post('skimExportDefault', { path: String(path) }),
        places: () => post('skimPlaces'),
        placeAdd: (at) => post('skimPlaceAdd', { at: at ? String(at) : null }),
        placeRemove: (path) => post('skimPlaceRemove', { path: String(path) }),
        airdrop: (o) => post('skimAirdrop', { on: o && 'on' in o ? !!o.on : null }),
        dirList: (path, files) => post('skimDirList', { path: String(path), files: !!files }),
        find: (q, seq) => post('skimFind', { q: String(q), seq: Number(seq) || 0 }),
        dirSize: (path) => post('skimDirSize', { path: String(path) }),
        dirMake: (parent, name) => post('skimDirMake', { parent: String(parent), name: String(name) }),
        arrangeApply: (shoot, moves) => post('skimArrangeApply', { shoot: String(shoot), moves: (moves || []).map(m => ({ from: String(m.from), dir: String(m.dir) })) }),
        arrangeUndo: (id) => post('skimArrangeUndo', { id: String(id) }),
        arrangeList: () => post('skimArrangeList'),
        exportReveal: (path) => post('skimExportReveal', { path: String(path) }),
        exportCheck: (text) => post('skimExportCheck', { text: String(text) }),
        openInFinalCut: (path) => post('skimOpenInFinalCut', { path: String(path) }),
        shake: (path) => post('skimShake', { path: String(path) }),
        steady: (o) => post('skimSteady', o && typeof o === 'object' ? { path: String(o.path), a: Number(o.a) || 0, len: Number(o.len) || 0, mode: String(o.mode || 'off'), frames: !!o.frames } : {}),
        masks: (frame) => post('skimMasks', { frame: typeof frame === 'string' ? frame : '' }),
        promptReady: () => post('skimPromptReady'),
        prompt: (key, frame, points, stroke, quick) => post('skimPrompt', { key: String(key), frame: typeof frame === 'string' ? frame : '', points: (points || []).map(p => ({ x: Number(p.x), y: Number(p.y), in: !!p.in })), ...(Array.isArray(stroke) ? { stroke: stroke.map(p => ({ x: Number(p.x), y: Number(p.y) })) } : {}), ...(quick === true ? { quick: true } : {}) }),
        layers: (key, frame, from, at) => post('skimLayers', { key: String(key), frame: typeof frame === 'string' ? frame : '', from: Number(from) || 0, ...(at && isFinite(at.x) && isFinite(at.y) ? { at: [Number(at.x), Number(at.y)] } : {}) }),
        layerNames: (key, frame, words) => post('skimLayerNames', { key: String(key), frame: typeof frame === 'string' ? frame : '', words: (Array.isArray(words) ? words : []).slice(0, 4).map(String) }),
        see: (o) => post('skimSee', o && typeof o === 'object' ? Object.assign({ shoot: String(o.shoot || '') }, Array.isArray(o.frames) ? { frames: o.frames.slice(0, 16).map(f => ({ id: String(f.id), t: Number(f.t) || 0, frame: typeof f.frame === 'string' ? f.frame : '' })) } : {}, typeof o.words === 'string' ? { words: o.words.slice(0, 80) } : {}) : {}),
        follow: (id, frame, start) => post('skimFollow', Object.assign({ id: String(id), frame: typeof frame === 'string' ? frame : '' }, start ? { kind: String(start.kind), box: start.box } : {})),
        followEnd: (id) => post('skimFollow', { id: String(id), end: true }),
        matte: (m) => post('skimMatte', m && typeof m === 'object' ? Object.assign({ name: String(m.name), w: Number(m.w), h: Number(m.h), frames: Number(m.frames), fd: m.fd, dir: m.dir ? String(m.dir) : '', grow: Number(m.grow) || 0, soft: Number(m.soft) || 0 }, m.track ? { track: String(m.track) } : { samples: m.samples }) : {}),
        track: (id, path, start, t, fix) => post('skimTrack', Object.assign({ id: String(id), path: String(path), kind: start ? String(start.kind) : '', box: start ? start.box : null, t: Number(t) || 0, prompted: !!(start && start.prompted) }, fix && typeof fix === 'object' ? { patch: String(fix.patch), from: Number(fix.from) || 0, to: Number(fix.to) || 0, agree: !!fix.agree } : {})),
        trackPoll: (id, from) => post('skimTrackPoll', { id: String(id), from: Number(from) || 0 }),
        signals: (path, median) => post('skimSignals', { path: String(path), median: median && typeof median === 'object' ? median : {} }),
        sync: (a, b, reach) => post('skimSync', { a: String(a), b: String(b), reach: +reach || 300 }),
        sound: (src) => post('skimSound', src && typeof src === 'object' && typeof src.b64 === 'string' ? { name: String(src.name || ''), b64: src.b64 } : { path: String(src && typeof src === 'object' ? src.path : src) }),
        render: (job) => post('skimRender', job && typeof job === 'object' ? job : {}),
        renderPoll: (id) => post('skimRenderPoll', { id: String(id) }),
        renderStop: (id) => post('skimRenderStop', { id: String(id) }),
        trackEnd: (id) => post('skimTrack', { id: String(id), end: true }),
        remove: (m) => post('skimRemove', m && typeof m === 'object' ? { name: String(m.name), path: String(m.path), frames: Number(m.frames), fd: m.fd, track: String(m.track), dir: m.dir ? String(m.dir) : '', grow: Number(m.grow) || 0, soft: Number(m.soft) || 0, keep: Array.isArray(m.keep) ? m.keep : [] } : {}),
        mark() {}, preview() {}, handoff() {}
      });
    })();
    """#

    /// The menu bar takes ⌘-keys before the page sees them and hands them to `__lumina.command`,
    /// which only Pick's plumbing provides. On Skim each comes back as the key the page already
    /// handles, pressed on whatever has focus. Nil: the command has no key on Skim.
    static func skimKeyScript(for command: String) -> String? {
        let keys: [String: (key: String, code: String, shift: Bool)] = [
            "open": ("o", "KeyO", false), "undo": ("z", "KeyZ", false), "redo": ("z", "KeyZ", true),
            "stepOpen": ("1", "Digit1", false), "stepCull": ("2", "Digit2", false), "stepEdit": ("3", "Digit3", false),
            "save": ("Enter", "Enter", false), "closeShoot": ("w", "KeyW", false),
        ]
        guard let k = keys[command] else { return nil }
        let opts = "{key:'\(k.key)',code:'\(k.code)',metaKey:true,shiftKey:\(k.shift),bubbles:true,cancelable:true}"
        return "(()=>{const t=document.activeElement||document.body;t.dispatchEvent(new KeyboardEvent('keydown',\(opts)));t.dispatchEvent(new KeyboardEvent('keyup',\(opts)));})()"
    }
}
