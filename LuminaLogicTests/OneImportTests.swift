import AppKit
import AVFoundation
import ImageIO
import UniformTypeIdentifiers
import WebKit
import XCTest
@testable import Lumina

/// One Import for photos and video, through the real window (owner 2026-12-11, tiles 2026-12-12): a folder with both is a tile on
/// each side with nothing read; Video opens its clips with no panel; Video's Import step comes back to the same tiles; and
/// each side opens what it held. The pages' half alone is `Tests/web/one-import.mjs`.
@MainActor
final class OneImportTests: XCTestCase {
    private var dir: URL!, window: NSWindow!, controller: SetsWindowController!

    override func setUp() async throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("one-import-\(UUID().uuidString)")
        let support = dir.appendingPathComponent("support")
        try FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)
        SetsWindowController.testSupportDir = support
        SetsPage.choose(.pick)
        // Never seen and never in front: no focus taken, nothing on the screen.
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 760), styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.alphaValue = 0
        window.ignoresMouseEvents = true
        let host = SetsHostView(frame: window.contentLayoutRect)
        window.contentView = host
        window.orderBack(nil)
        controller = SetsWindowController()
        controller.attach(to: host)
    }

    override func tearDown() async throws {
        window.orderOut(nil); window = nil; controller = nil
        SetsPage.choose(.pick)
        SetsWindowController.testSupportDir = nil
        try? FileManager.default.removeItem(at: dir)
    }

    func testAFolderWithBothGoesToTheSideChosenAndTheOtherWaits() async throws {
        let both = dir.appendingPathComponent("Both")
        try FileManager.default.createDirectory(at: both, withIntermediateDirectories: true)
        for i in 1...3 { try Self.raw(second: i).write(to: both.appendingPathComponent("DSC0000\(i).ARW")) }
        for i in 1...2 { try await Self.clip(both.appendingPathComponent("C000\(i).MP4")) }

        try await until("Photos is ready") { await self.js("!!(window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed)") as? Bool == true }
        controller.bridge.open(both)
        let tiles = "window.LuminaImport && LuminaImport.on ? LuminaImport.state().t.map(t => t.name + ' ' + t.n + ' ' + t.v).join() : ''"
        try await until("one tile, both counts") { await self.js(tiles) as? String == "Both 3 2" }
        let unread = await js("__lumina.inspect().real") as? Int
        XCTAssertEqual(unread, 0, "nothing is read to show them")
        try await until("small pictures from the files themselves") { await self.js("!!document.querySelector('.li-p.seen:not(.v)') && !!document.querySelector('.li-p.v.seen')") as? Bool == true }

        _ = await js("document.querySelector('.li-part.v .li-tt').click(), true")
        try await until("Video holds both clips") { await self.clips() == 2 }
        XCTAssertEqual(SetsPage.current, .skim)

        // Video's Import step: the one Import, its tiles as they were, with neither side opened by coming here.
        _ = await js("luminaSwitch.go('import'), true")
        try await until("Import") { guard SetsPage.current == .pick else { return false }; return await self.js(tiles) as? String == "Both 3 2" }
        try await Task.sleep(for: .seconds(1.5))
        let still = await js("__lumina.inspect().real") as? Int
        XCTAssertEqual(still, 0, "the photos still wait")
        XCTAssertEqual(SetsPage.current, .pick, "and the window stays on Import")

        // The same clips again: Video as it was left.
        _ = await js("document.querySelector('.li-part.v .li-tt').click(), true")
        try await until("Video again, as it was") { await self.clips() == 2 }
        _ = await js("luminaSwitch.go('import'), true")
        try await until("Import again") { guard SetsPage.current == .pick else { return false }; return await self.js(tiles) as? String == "Both 3 2" }
        _ = await js("document.querySelector('.li-part.p .li-tt').click(), true")
        try await until("the photos, sorted") { await self.photos() == 3 }
        _ = await js("luminaSwitch.go('video'), true")
        try await until("Video a third time") { await self.clips() == 2 }
        _ = await js("luminaSwitch.go('photos'), true")
        try await until("the same shoot again") { await self.photos() == 3 }
    }

    func testTwoFoldersOpenAsOneShootAndComeBackAsOneFromVideo() async throws {
        for (f, n) in [("East", 3), ("West", 2)] {
            let d = dir.appendingPathComponent(f)
            try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
            for i in 1...n { try Self.raw(second: i + n * 10).write(to: d.appendingPathComponent("\(f)\(i).ARW")) }
        }
        try await Self.clip(dir.appendingPathComponent("West/C0001.MP4"))
        try Self.heic(dir.appendingPathComponent("East/IMG_1.HEIC"))
        try await until("Photos is ready") { await self.js("!!(window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed && window.LuminaImport && LuminaImport.on)") as? Bool == true }
        controller.bridge.dropped([dir.appendingPathComponent("East"), dir.appendingPathComponent("West")])
        try await until("two folders, one of them with a clip") { await self.js("LuminaImport.state().t.length === 2 && LuminaImport.state().t.filter(t => t.v > 0).length === 1 && LuminaImport.state().t.every(t => t.n > 0)") as? Bool == true }
        _ = await js("document.querySelector('.li-part.p .li-tt').click(), true")
        try await until("six photos, one shoot") { await self.photos() == 6 }
        let phone = await js("JSON.stringify(__lumina.logic().real.filter(p => /HEIC$/.test(p.path)).map(p => [!!p.unread, p.date, p.portrait]))") as? String
        XCTAssertEqual(phone, #"[[false,"2026:12:01 18:04:05",true]]"#, "the iPhone's HEIC is read, dated and upright")
        _ = await js("luminaSwitch.go('video'), true")
        try await until("the clip beside them") { await self.clips() == 1 }
        _ = await js("luminaSwitch.go('photos'), true")
        try await until("both folders again") { await self.photos() == 6 }
    }

    /// Import's tray: a click on a square shows what is inside, and only what is left in the tray opens, on either side.
    func testOnlyWhatWasGrabbedOpens() async throws {
        let both = dir.appendingPathComponent("Both")
        try FileManager.default.createDirectory(at: both.appendingPathComponent("DCIM/100MSDCF"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: both.appendingPathComponent("PRIVATE/M4ROOT/CLIP"), withIntermediateDirectories: true)
        for i in 1...4 { try Self.raw(second: i).write(to: both.appendingPathComponent("DCIM/100MSDCF/DSC0000\(i).ARW")) }
        for i in 1...3 { try await Self.clip(both.appendingPathComponent("PRIVATE/M4ROOT/CLIP/C000\(i).MP4")) }
        try await until("Photos is ready") { await self.js("!!(window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed && window.LuminaImport && LuminaImport.on)") as? Bool == true }
        controller.bridge.dropped([both])
        try await until("its square") { await self.js("LuminaImport.state().t.map(t => t.n + ' ' + t.v).join()") as? String == "4 3" }
        _ = await js("LuminaFiles.show(LuminaImport.state().t[0].id), true")
        try await until("everything in it, grabbed") { await self.js("LuminaFiles.state().got.length") as? Int == 7 }
        let opened = await js("__lumina.inspect().real") as? Int
        XCTAssertEqual(opened, 0, "looking opens nothing")
        // Take out one photo and one clip.
        let letGo = "(n => { const e = [...document.querySelectorAll('.lf-t')].find(e => e.title === n), s = document.querySelector('.lf-s'); s.setPointerCapture = () => {}; for (const t of ['pointerdown', 'pointerup']) e.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, clientX: 5, clientY: 5 })); return LuminaFiles.state().got.length; })"
        let six = await js(letGo + "('DSC00002.ARW')") as? Int
        XCTAssertEqual(six, 6)
        _ = await js("document.querySelector('.lf-s').scrollTop = 1e6, true")
        try await until("the clips in view") { await self.js("[...document.querySelectorAll('.lf-t')].some(e => e.title === 'C0002.MP4')") as? Bool == true }
        let five = await js(letGo + "('C0002.MP4')") as? Int
        XCTAssertEqual(five, 5)
        _ = await js("document.querySelector('.lf-tray button.p').click(), true")
        try await until("three photos") { await self.photos() == 3 }
        let names = await js("__lumina.logic().real.map(p => p.path.slice(-5, -4)).sort().join('')") as? String
        XCTAssertEqual(names, "134")
        _ = await js("(l => { l.setState({ marks: { [l.data.order[0]]: 'keep' } }); return true; })(__lumina.logic())")
        try await Task.sleep(for: .seconds(1.5))
        _ = await js("LuminaImport.on || __lumina.logic().setView('import'), true")
        try await until("the tray, as it was") { await self.js("window.LuminaImport.on && LuminaImport.state().t.length === 1 && LuminaFiles.state().got.length") as? Int == 5 }
        _ = await js("document.querySelector('.lf-tray button.v').click(), true")
        try await until("two clips in Video") { await self.clips() == 2 }
        _ = await js("luminaSwitch.go('photos'), true")
        try await until("the same three photos, not the whole folder") { await self.photos() == 3 }
        try await until("read through") { await self.js("!__lumina.logic().state.realLoad") as? Bool == true }
        try await Task.sleep(for: .seconds(1))
        // The whole folder: what was decided on the part is there.
        _ = await js("LuminaImport.on || __lumina.logic().setView('import'), true")
        try await until("Import once more") { await self.js("window.LuminaImport.on && LuminaImport.state().t.length === 1") as? Bool == true }
        _ = await js("document.querySelector('.li-part.p .li-tt').click(), true")
        try await until("all four photos") { await self.photos() == 4 }
        try await until("with the keep") { await self.js("Object.keys(__lumina.logic().state.marks || {}).length") as? Int == 1 }
    }

    /// AirDrops sorted into a folder open with it, one that comes later joins the same shoot, and the files stay where they landed.
    func testAirDropsOpenWithTheirFolderAndJoinIt() async throws {
        let trip = dir.appendingPathComponent("Trip"), down = dir.appendingPathComponent("Landing")
        for d in [trip, down] { try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true) }
        try Self.heic(trip.appendingPathComponent("A.HEIC")); try Self.heic(trip.appendingPathComponent("B.HEIC"))
        try await until("Photos is ready") { await self.js("!!(window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed && window.LuminaImport && LuminaImport.on)") as? Bool == true }
        controller.bridge.shelf.air.isAirdrop = { _ in true }
        controller.bridge.dropped([trip])
        try await until("its tile and its day") { await self.js("LuminaImport.state().t.length === 1 && !!LuminaImport.state().t[0].facts") as? Bool == true }
        controller.bridge.shelf.air.start(down)
        try await Task.sleep(for: .milliseconds(400))
        try Self.heic(down.appendingPathComponent("IMG_7.HEIC"))
        try await until("sorted on its own") { await self.js("LuminaImport.state().t.map(t => [t.n, t.new].join()).join(';')") as? String == "3,1" }
        _ = await js("LuminaImport.go('photos'), true")
        try await until("three photos, one shoot") { await self.photos() == 3 }
        _ = await js("luminaCommand('step1'), __lumina.logic().setView('import', true), true")
        try await until("Import again") { await self.js("LuminaImport.on && LuminaImport.state().t.length === 1") as? Bool == true }
        try Self.heic(down.appendingPathComponent("IMG_8.HEIC"))
        try await until("one more") { await self.js("LuminaImport.state().t[0].n") as? Int == 4 }
        _ = await js("LuminaImport.go('photos'), true")
        try await until("it joined the same shoot") { await self.photos() == 4 }
        XCTAssertEqual(Set(try FileManager.default.contentsOfDirectory(atPath: down.path)), ["IMG_7.HEIC", "IMG_8.HEIC"])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: trip.path).count, 2, "nothing copied into the folder")
    }

    /// With no folder for it, the phone's tile opens as a shoot of its own.
    func testThePhonesOwnTileOpensAlone() async throws {
        let down = dir.appendingPathComponent("Landing"); try FileManager.default.createDirectory(at: down, withIntermediateDirectories: true)
        try await until("Photos is ready") { await self.js("!!(window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed && window.LuminaImport && LuminaImport.on)") as? Bool == true }
        controller.bridge.shelf.air.isAirdrop = { _ in true }
        try Self.raw(second: 4).write(to: down.appendingPathComponent("mine.ARW"))
        controller.bridge.shelf.air.start(down)
        try await Task.sleep(for: .milliseconds(400))
        for i in 1...2 { try Self.heic(down.appendingPathComponent("IMG_\(i).HEIC")) }
        try await until("the phone's tile") { await self.js("LuminaImport.state().t.map(t => t.id + t.n).join()") as? String == "phone2" }
        _ = await js("LuminaImport.go('photos'), true")
        try await until("just the two") { await self.photos() == 2 }
    }

    /// One Export (2026-12-14): the clips selected in Video stand on Photos' Export, nothing is written until it is asked for, and the
    /// Final Cut file goes beside the clips or into a folder Lumina was given, nowhere else.
    func testTheClipsSelectedInVideoAreSavedFromTheOneExport() async throws {
        let only = dir.appendingPathComponent("Reel"), free = dir.appendingPathComponent("Elsewhere")
        for d in [only, free] { try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true) }
        for i in 1...2 { try await Self.clip(only.appendingPathComponent("C000\(i).MP4")) }
        try await until("Photos is ready") { await self.js("!!(window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed)") as? Bool == true }
        controller.bridge.open(only)
        try await until("the clips are open in Video") { await self.clips() == 2 }
        let key = "(k, m) => ['keydown', 'keyup'].forEach(t => document.body.dispatchEvent(new KeyboardEvent(t, {key: k, metaKey: !!m, bubbles: true, cancelable: true})))"
        try await until("Sort") { await self.js("!!document.querySelector('[data-gi]')") as? Bool == true }
        _ = await js("(\(key))('ArrowRight'), true")
        try await Task.sleep(for: .milliseconds(300))
        _ = await js("(\(key))('k'), true")
        try await until("one clip kept") { await self.js("(JSON.parse(luminaSkimKeep.take()).marks ? Object.values(JSON.parse(luminaSkimKeep.take()).marks).filter(m => m === 'keep').length : 0)") as? Int == 1 }
        _ = await js("(\(key))('4', true), true")
        try await until("the one Export, with the clip") { await self.js("!!(window.LuminaExport && LuminaExport.on && LuminaExport.state().video && LuminaExport.state().video.n === 1)") as? Bool == true }
        XCTAssertEqual(SetsPage.current, .pick)
        let noPhotos = await js("LuminaExport.state().photos === null") as? Bool
        XCTAssertEqual(noPhotos, true, "no photos were opened for it")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: only.path).filter { $0.hasSuffix(".fcpxml") }, [], "nothing is written by looking")

        _ = await js("lumina.side.save('\(free.path)').then(r => { window.__refused = r.ok === false && !!r.why; }), true")
        try await until("a folder it was not given is refused") { await self.js("window.__refused === true") as? Bool == true }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: free.path), [])
        try await until("Export is ready") { await self.js("!LuminaExport.state().moving && !LuminaExport.state().go.off") as? Bool == true }
        try await Task.sleep(for: .seconds(1))
        _ = await js("document.querySelector('.lx-go').click(), true")
        try await until("Done") { await self.js("LuminaExport.state().go.n") as? String == "Done" }
        let files = try FileManager.default.contentsOfDirectory(atPath: only.path).filter { $0.hasSuffix(".fcpxml") }
        XCTAssertEqual(files.count, 1, "beside the clips, once")
        let text = try String(contentsOf: only.appendingPathComponent(files[0]), encoding: .utf8)
        XCTAssertTrue(text.contains(".MP4") && text.contains("<asset "), "a Final Cut file of the clip")

        _ = await js("luminaSwitch.go('video'), true")
        try await until("Video as it was") { await self.clips() == 2 }
    }

    /// By hand, on real camera files (`TEST_RUNNER_LUMINA_REAL_DIR`: a folder of ARWs and clips put in this test host's own temp
    /// folder, which the sandbox lets it read): Import, keep photos, select clips, the one Export, Done. A picture of each step goes
    /// to `LUMINA_REAL_DIR/shots`; everything is saved inside that folder. Skipped without it.
    func testRealFilesThroughTheOneExport() async throws {
        let env = ProcessInfo.processInfo.environment["LUMINA_REAL_DIR"] ?? ""
        try XCTSkipIf(env.isEmpty, "set TEST_RUNNER_LUMINA_REAL_DIR to run this on real files")
        let shoot = URL(fileURLWithPath: env).appendingPathComponent("Shoot"), shots = URL(fileURLWithPath: env).appendingPathComponent("shots")
        try FileManager.default.createDirectory(at: shots, withIntermediateDirectories: true)
        var n = 0
        func snap(_ what: String) async {
            guard let w = controller.webView, let img = try? await w.takeSnapshot(configuration: nil), let t = img.tiffRepresentation,
                  let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) else { return }
            n += 1; try? png.write(to: shots.appendingPathComponent(String(format: "%02d-%@.png", n, what)))
        }
        window.setContentSize(NSSize(width: 1440, height: 900)); controller.webView?.frame = window.contentLayoutRect
        if #available(macOS 14.0, *) { controller.webView?.configuration.preferences.inactiveSchedulingPolicy = .none }   // the window is never seen: keep its page drawing
        try await until("Photos is ready") { await self.js("!!(window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed && window.LuminaImport && LuminaImport.on)") as? Bool == true }
        controller.bridge.open(shoot)
        try await until("one square, photos and clips") { await self.js("LuminaImport.state().t.some(t => t.n > 0 && t.v > 0)") as? Bool == true }
        try await until("its pictures") { await self.js("document.querySelectorAll('.li-p.seen').length >= 4") as? Bool == true }
        try await Task.sleep(for: .seconds(2)); await snap("import")

        let key = "(k, o) => ['keydown', 'keyup'].forEach(t => document.body.dispatchEvent(new KeyboardEvent(t, Object.assign({key: k, bubbles: true, cancelable: true}, o || {}))))"
        _ = await js("document.querySelector('.li-part.p .li-tt').click(), true")
        try await until("the photos, sorted") { (await self.photos() ?? 0) > 0 }
        try await Task.sleep(for: .seconds(3))
        for _ in 0..<5 { _ = await js("(\(key))('k'), true"); try await Task.sleep(for: .milliseconds(250)) }
        try await until("photos kept") { (await self.js("__lumina.logic().kept().length") as? Int ?? 0) > 0 }
        try await Task.sleep(for: .seconds(1)); await snap("photos-kept")

        _ = await js("luminaSwitch.go('video'), true")
        try await until("the clips in Video") { (await self.clips() ?? 0) > 0 }
        try await until("Video's Sort") { await self.js("document.querySelectorAll('[data-gi]').length > 0") as? Bool == true }
        try await Task.sleep(for: .seconds(3))
        for _ in 0..<2 { _ = await js("(\(key))('ArrowRight'), true"); try await Task.sleep(for: .milliseconds(300)); _ = await js("(\(key))('k'), true"); try await Task.sleep(for: .milliseconds(400)) }
        try await Task.sleep(for: .seconds(1)); await snap("clips-selected")

        _ = await js("(\(key))('4', {metaKey: true}), true")
        try await until("the one Export, both sides") { await self.js("!!(window.LuminaExport && LuminaExport.on && LuminaExport.state().photos && LuminaExport.state().video && LuminaExport.state().video.n > 0)") as? Bool == true }
        try await until("ready") { await self.js("!LuminaExport.state().moving && !LuminaExport.state().go.off") as? Bool == true }
        try await Task.sleep(for: .seconds(2)); await snap("export")
        let asks = await js("LuminaExport.state().go.c.join(' · ')") as? String ?? ""
        XCTAssertTrue(asks.contains("asks where the JPEGs go"), asks)
        // A hidden window can't answer the folder panel: JPEGs off, so all of it goes beside the originals.
        _ = await js("__lumina.logic().hoKind('jpg', false), true"); try await Task.sleep(for: .seconds(1)); await snap("export-sidecars-and-final-cut")
        let before = try FileManager.default.contentsOfDirectory(atPath: shoot.path).sorted()

        _ = await js("document.querySelector('.lx-go').click(), true")
        try await Task.sleep(for: .milliseconds(600)); await snap("not-looked-at")
        let held = await js("LuminaExport.state().go.c[0]") as? String ?? ""
        XCTAssertTrue(held.contains("not looked at"), "photos not looked at: said in the square · \(held)")
        _ = await js("document.querySelector('.lx-go').click(), true")
        try await Task.sleep(for: .milliseconds(700)); await snap("saving")
        let end = Date().addingTimeInterval(120)
        var said = ""
        while Date() < end, await js("LuminaExport.state().go.n") as? String != "Done" {
            let now = await js("LuminaExport.state().go.n") as? String ?? ""; if now != said { said = now; print("REAL \(Int(Date().timeIntervalSince(end) + 120)) s · \(now)"); if now.hasPrefix("2 of") { await snap("saving-photos") } }
            try await Task.sleep(for: .milliseconds(250))
        }
        try await Task.sleep(for: .seconds(1)); await snap("done")
        let state = await js("JSON.stringify({go: LuminaExport.state().go.n, p: LuminaExport.state().photos.why, v: LuminaExport.state().video.why})") as? String ?? ""
        XCTAssertTrue(state.contains(#""go":"Done""#), state)
        let after = try FileManager.default.contentsOfDirectory(atPath: shoot.path).sorted()
        let made = after.filter { !before.contains($0) }
        print("REAL made \(made) · \(state)")
        XCTAssertTrue(made.contains { $0.hasSuffix(".fcpxml") } && made.contains { $0.hasSuffix(".xmp") }, "the Final Cut file and the sidecars, beside the originals")
    }

    /// What the Mac takes from Video's page as a hand-over, and what it does not.
    func testSideOutTakesOnlyAFinalCutFile() {
        let good: [String: Any] = ["n": 2, "at": "7", "name": "Reel.fcpxml", "text": "<fcpxml/>", "ok": true, "pics": [["u": "data:image/jpeg;base64,AAAA", "name": "C1", "a": 1.5], ["u": "https://example.com/x.jpg", "name": "C2"]]]
        let o = SideOut(good, clips: nil)
        XCTAssertEqual(o?.n, 2)
        XCTAssertEqual(o?.pics.map(\.u), ["data:image/jpeg;base64,AAAA", ""], "only a picture the page made itself")
        var up = good; up["name"] = "../../Reel.fcpxml"
        XCTAssertEqual(SideOut(up, clips: nil)?.name, "Reel.fcpxml", "a name, never a way to another folder")
        XCTAssertNil(o?.json(card: false)["text"], "the file's text stays on the Mac's side")
        for (k, v) in [("n", 0), ("text", ""), ("name", "../"), ("name", "Reel.sh")] as [(String, Any)] {
            var bad = good; bad[k] = v
            XCTAssertNil(SideOut(bad, clips: nil), "\(k) = \(v)")
        }
    }

    func testAFolderOfClipsGoesStraightToVideo() async throws {
        let only = dir.appendingPathComponent("Clips")
        try FileManager.default.createDirectory(at: only, withIntermediateDirectories: true)
        try await Self.clip(only.appendingPathComponent("C0001.MP4"))
        try await until("Photos is ready") { await self.js("!!(window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed)") as? Bool == true }
        // Nothing for Video yet: asked for, the window stays on Import.
        controller.switchPage(to: .skim)
        try await Task.sleep(for: .seconds(1))
        XCTAssertEqual(SetsPage.current, .pick)
        controller.bridge.open(only)
        try await until("the clip is open in Video") { await self.clips() == 1 }
    }

    // MARK: -

    /// An iPhone's photo held upright: stored on its side.
    private static func heic(_ url: URL) throws {
        let c = CGContext(data: nil, width: 1200, height: 800, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        for i in 0..<12 { c.setFillColor(CGColor(red: Double(i) / 12, green: 0.4, blue: 0.7, alpha: 1)); c.fill(CGRect(x: i * 100, y: 0, width: 60, height: 800)) }
        let d = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, UTType.heic.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(d, c.makeImage()!, [kCGImagePropertyOrientation: 6, kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFModel: "iPhone 16 Pro"],
                                                       kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2026:12:01 18:04:05"]] as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(d))
    }

    private func js(_ s: String) async -> Any? {
        guard let w = controller.webView else { return nil }
        return await withCheckedContinuation { c in w.evaluateJavaScript(s) { v, _ in c.resume(returning: v) } }
    }

    private func clips() async -> Int? {
        guard SetsPage.current == .skim, let t = await js("window.luminaSkimKeep ? luminaSkimKeep.take() : null") as? String,
              let o = try? JSONSerialization.jsonObject(with: Data(t.utf8)) as? [String: Any] else { return nil }
        return o["n"] as? Int
    }

    /// The photos the page has read.
    private func photos() async -> Int? {
        guard SetsPage.current == .pick else { return nil }
        return await js("window.__lumina && __lumina.inspect().realInfo && !__lumina.inspect().reading ? __lumina.inspect().real : -1") as? Int
    }

    private func until(_ what: String, _ ok: () async -> Bool) async throws {
        let end = Date().addingTimeInterval(25)
        while Date() < end {
            if await ok() { return }
            try await Task.sleep(for: .milliseconds(100))
        }
        let shown = await js("document.body.innerText.slice(0, 300)") as? String ?? "no page"
        let state = await js("window.__lumina && __lumina.logic() ? JSON.stringify(Object.assign({note: __lumina.logic().state.openNote, work: __lumina.logic().state.work}, __lumina.inspect())) : ''") as? String ?? ""
        XCTFail("never: \(what) · page \(SetsPage.current.side) · \(shown) · \(state)")
        throw CancellationError()
    }

    /// What the page reads of an ARW: a TIFF head with the model, the time and an embedded JPEG (`tiff` in Tests/web/lib.mjs).
    private static func raw(second: Int) throws -> Data {
        let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 640, pixelsHigh: 427, bitsPerSample: 8, samplesPerPixel: 3, hasAlpha: false, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        for x in 0..<640 { for y in 0..<427 { image.setColor(NSColor(deviceRed: CGFloat(x) / 640, green: CGFloat(y) / 427, blue: CGFloat(second) / 4, alpha: 1), atX: x, y: y) } }
        let jpeg = image.representation(using: .jpeg, properties: [.compressionFactor: 0.8])!
        var d = Data(count: 300_000)
        func u16(_ v: Int, _ at: Int) { d[at] = UInt8(v & 255); d[at + 1] = UInt8(v >> 8 & 255) }
        func u32(_ v: Int, _ at: Int) { u16(v & 65535, at); u16(v >> 16, at + 2) }
        func put(_ t: String, _ at: Int) -> Int { d.replaceSubrange(at..<(at + t.utf8.count), with: Data(t.utf8)); return at }
        func entry(_ ifd: Int, _ i: Int, _ tag: Int, _ type: Int, _ n: Int, _ v: Int) { let e = ifd + 2 + i * 12; u16(tag, e); u16(type, e + 2); u32(n, e + 4); type == 3 ? u16(v, e + 8) : u32(v, e + 8) }
        func ratio(_ a: Int, _ b: Int, _ at: Int) -> Int { u32(a, at); u32(b, at + 4); return at }
        let exif = 200
        _ = put("II", 0); u16(42, 2); u32(8, 4); u16(5, 8)
        entry(8, 0, 0x0110, 2, 10, put("ILCE-7M4", 400)); entry(8, 1, 0x0112, 3, 1, 1)
        entry(8, 2, 0x0201, 4, 1, 4096); entry(8, 3, 0x0202, 4, 1, jpeg.count); entry(8, 4, 0x8769, 4, 1, exif)
        u16(4, exif)
        entry(exif, 0, 0x829A, 5, 1, ratio(1, 250, 420)); entry(exif, 1, 0x8827, 3, 1, 400)
        entry(exif, 2, 0x9003, 2, 20, put("2026:09:01 10:0\(second):00", 440)); entry(exif, 3, 0x920A, 5, 1, ratio(50, 1, 480))
        d.replaceSubrange(4096..<(4096 + jpeg.count), with: jpeg)
        return d
    }

    /// A second of grey H.264.
    private static func clip(_ url: URL) async throws {
        let w = try AVAssetWriter(outputURL: url, fileType: .mp4)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 320, AVVideoHeightKey: 180])
        let to = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
        w.add(input); w.startWriting(); w.startSession(atSourceTime: .zero)
        for i in 0..<24 {
            var b: CVPixelBuffer?
            CVPixelBufferCreate(nil, 320, 180, kCVPixelFormatType_32BGRA, nil, &b)
            while !input.isReadyForMoreMediaData { try await Task.sleep(for: .milliseconds(5)) }
            to.append(b!, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: 24))
        }
        input.markAsFinished()
        await w.finishWriting()
    }
}
