#if DEBUG
import AppKit
import Foundation
import WebKit
import notify

/// The in-app tour (Debug builds only: Release has none of this). Walks live-loop's step list on the shoot that is
/// open, through the page's own handlers (key events dispatched to the page's window listener, the ask line's
/// `askOpen` / `askType` / `askGo`, `luminaCommand` for what the menu sends, `bgHover` for a hover), takes a
/// `WKWebView` snapshot after each step and puts every decision back at the end (⌘Z to the undo depth it found,
/// then checks marks, stars, labels, flags and cuts are as they were). No OS input events, so the window need not
/// be in front or on this Space.
///
/// Started by `notifyutil -p <bundle id>.tour` (what `Tools/askrun/tour_run.py` sends; the notification's state
/// value, if set, is the hot build's commit as a 32-bit number and names the run). The app is sandboxed and its
/// container is closed to other processes, so the PNGs and `tour.json` go to the app's own system cache folder
/// (`getconf DARWIN_USER_CACHE_DIR` + bundle id, `tour/<sha8>/`), which the sandbox lets it write and a shell can
/// read; tour_run.py copies them to ~/LuminaEvidence/live-loop/<sha8>/. The result also goes to the unified log as
/// `tour <id> <i>/<n> <part>` lines. The page logic is `script` below; `Tests/web/stills-tour.mjs` runs the same
/// text headless.
@MainActor
final class SetsTourRunner {
    static let shared = SetsTourRunner()
    static var notifyName: String { (Bundle.main.bundleIdentifier ?? "com.lumina.app.dev") + ".tour" }

    private weak var webView: WKWebView?
    private var running = false
    private var token: Int32 = 0
    private var registered = false

    /// Called when the window makes its web view (every Debug build, Pick's page).
    func attach(_ wv: WKWebView) {
        webView = wv
        guard !registered else { return }
        registered = true
        let status = notify_register_dispatch(Self.notifyName, &token, .main) { tok in
            var state: UInt64 = 0
            notify_get_state(tok, &state)
            MainActor.assumeIsolated {
                let id = state > 0 && state <= UInt64(UInt32.max) ? String(format: "%08x", UInt32(state)) : nil
                Task { await SetsTourRunner.shared.run(id: id) }
            }
        }
        if status != 0 { LuminaLog.app.error("tour: notify registration failed (\(status))") }
    }

    /// The app's own cache folder outside its container: `confstr` gives the per-app one inside a sandbox.
    static func outRoot() -> URL {
        var buf = [CChar](repeating: 0, count: Int(PATH_MAX))
        if confstr(_CS_DARWIN_USER_CACHE_DIR, &buf, buf.count) > 0 {
            let path = String(decoding: buf.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }, as: UTF8.self)
            if !path.isEmpty { return URL(fileURLWithPath: path, isDirectory: true).appendingPathComponent("tour", isDirectory: true) }
        }
        return FileManager.default.temporaryDirectory.appendingPathComponent("tour", isDirectory: true)
    }

    func run(id given: String?) async {
        let id = given ?? String(format: "%08x", UInt32.random(in: 0...UInt32.max))
        guard !running, let wv = webView else { emit(id, #"{"error":"busy or no page"}"#); return }
        running = true
        defer { running = false }
        LuminaLog.app.notice("tour \(id, privacy: .public) start")
        // a window behind others, or on another Space, still runs its timers at full rate while the tour lasts
        let policy = wv.configuration.preferences.inactiveSchedulingPolicy
        wv.configuration.preferences.inactiveSchedulingPolicy = .none
        defer { wv.configuration.preferences.inactiveSchedulingPolicy = policy }
        let dir = Self.outRoot().appendingPathComponent(id, isDirectory: true)
        let fm = FileManager.default
        try? fm.removeItem(at: dir)
        do { try fm.createDirectory(at: dir, withIntermediateDirectories: true) } catch {
            emit(id, "{\"error\":\"cannot make \(dir.path)\"}"); return
        }
        let t0 = Date()
        func js(_ body: String, _ args: [String: Any] = [:]) async throws -> [String: Any] {
            let r = try await wv.callAsyncJavaScript(body, arguments: args, contentWorld: .page)
            guard let s = r as? String, let d = s.data(using: .utf8),
                  let o = try JSONSerialization.jsonObject(with: d) as? [String: Any] else { return ["error": "no result"] }
            return o
        }
        var out: [String: Any] = ["run": id, "dir": dir.path]
        var rows: [[String: Any]] = []
        var writes: [Task<Bool, Never>] = []
        do {
            let begin = try await js(Self.script + "\nreturn JSON.stringify(await window.__luminaTour.begin());")
            out["begin"] = begin
            if let err = begin["error"] as? String { throw NSError(domain: "tour", code: 1, userInfo: [NSLocalizedDescriptionKey: err]) }
            let steps = begin["steps"] as? [String] ?? []
            for (i, step) in steps.enumerated() {
                var row = try await js("return JSON.stringify(await window.__luminaTour.step(i));", ["i": i])
                let ts = Date()
                // A painted frame first; a window that is not drawn (hidden, another Space, Stage Manager's side) gives a
                // stale or unpainted picture: its PNG is named so, never shown to the owner as the step.
                let paint = try await js("return JSON.stringify(await window.__luminaTour.paint(1500));")
                let visible = wv.window?.occlusionState.contains(.visible) ?? false
                let hidden = !visible || (paint["raf"] as? Bool) != true
                row["paint"] = paint
                if hidden { row["hidden"] = true }
                if let cg = await snapshot(wv) {
                    let url = dir.appendingPathComponent(step + (hidden ? ".hidden-window.png" : ".png"))
                    row["png"] = url.lastPathComponent
                    writes.append(Task.detached(priority: .userInitiated) { Self.writePNG(cg, to: url) })
                } else {
                    row["png"] = NSNull()
                    row["note"] = ((row["note"] as? String).map { $0 + " · " } ?? "") + "no snapshot"
                }
                row["snapMs"] = Int(Date().timeIntervalSince(ts) * 1000)
                rows.append(row)
            }
            out["end"] = try await js("return JSON.stringify(await window.__luminaTour.end());")
        } catch {
            out["error"] = String(String(describing: error).prefix(300))
            _ = try? await js("return JSON.stringify(window.__luminaTour ? await window.__luminaTour.end() : {});")
        }
        var written = 0
        for w in writes { if await w.value { written += 1 } }
        out["steps"] = rows
        out["pngs"] = written
        out["ms"] = Int(Date().timeIntervalSince(t0) * 1000)
        let failed = rows.filter { ($0["pass"] as? Bool) != true }.compactMap { $0["id"] as? String }
        let end = out["end"] as? [String: Any]
        out["pass"] = out["error"] == nil && failed.isEmpty && (end?["restored"] as? Bool) == true
        out["failed"] = failed
        let json = (try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys])) ?? Data("{}".utf8)
        try? json.write(to: dir.appendingPathComponent("tour.json"), options: .atomic)
        emit(id, String(data: (try? JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])) ?? Data("{}".utf8), encoding: .utf8) ?? "{}")
    }

    /// One snapshot of the web view as drawn; at most 3 s (an occluded window may never draw a new frame), then
    /// the last frame it has.
    private func snapshot(_ wv: WKWebView) async -> CGImage? {
        func take(_ after: Bool, _ limit: Double) async -> CGImage? {
            await withCheckedContinuation { (k: CheckedContinuation<CGImage?, Never>) in
                let once = Once()
                let cfg = WKSnapshotConfiguration()
                cfg.afterScreenUpdates = after
                wv.takeSnapshot(with: cfg) { img, _ in
                    if once.take() { k.resume(returning: img?.cgImage(forProposedRect: nil, context: nil, hints: nil)) }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + limit) {
                    if once.take() { k.resume(returning: nil) }
                }
            }
        }
        if let img = await take(true, 3) { return img }
        return await take(false, 2)
    }

    /// Resumes a continuation once, whichever of the snapshot and its time limit comes first (both on the main queue).
    private final class Once: @unchecked Sendable {
        private let lock = NSLock()
        private var done = false
        func take() -> Bool { lock.lock(); defer { lock.unlock() }; if done { return false }; done = true; return true }
    }

    /// At 1× (half a Retina snapshot: about 1.3 MB a step instead of 5), enough to read every word on the page.
    nonisolated private static func writePNG(_ cg: CGImage, to url: URL) -> Bool {
        var img = cg
        if cg.width > 2000, let cs = cg.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB),
           let ctx = CGContext(data: nil, width: cg.width / 2, height: cg.height / 2, bitsPerComponent: 8, bytesPerRow: 0, space: cs,
                               bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) {
            ctx.interpolationQuality = .high
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width / 2, height: cg.height / 2))
            if let half = ctx.makeImage() { img = half }
        }
        guard let data = NSBitmapImageRep(cgImage: img).representation(using: .png, properties: [:]) else { return false }
        return (try? data.write(to: url, options: .atomic)) != nil
    }

    /// The result as log lines of at most 700 UTF-8 bytes each (a longer message is cut by the log), then "done".
    private func emit(_ id: String, _ json: String) {
        var parts: [String] = [], cur = "", bytes = 0
        for ch in json {
            let b = String(ch).utf8.count
            if bytes + b > 700 { parts.append(cur); cur = ""; bytes = 0 }
            cur.append(ch); bytes += b
        }
        if !cur.isEmpty || parts.isEmpty { parts.append(cur) }
        for (i, p) in parts.enumerated() {
            LuminaLog.app.notice("tour \(id, privacy: .public) \(i + 1)/\(parts.count) \(p, privacy: .public)")
        }
        LuminaLog.app.notice("tour \(id, privacy: .public) done")
    }

    /// The page side. `window.__luminaTour.begin()` checks a shoot is open and notes where it stands;
    /// `step(i)` runs step i (action, then waits for the page to settle) and returns { id, pass, ms, note, line,
    /// footer }; `end()` takes back what is left and says whether the page is as it was found.
    static let script = #"""
// BEGIN tour.js
window.__luminaTour = (() => {
  const now = () => performance.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), safe = (f, d) => { try { return f(); } catch (_) { return d; } };
  const stable = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k2) => { o[k2] = x[k2]; return o; }, {}) : x);
  const L = () => safe(() => window.__lumina.logic(), null);
  const q = sel => document.querySelector(sel);
  const footer = () => ((q('[data-lumina="footer"]') || {}).textContent || '').trim();
  const lineOf = l => { const a = l.state.ask; return String(a ? (a.done && a.done.report) || a.why || '' : l.state.toast || '').slice(0, 200); };
  const dec = l => { const s = l.state; return stable({ marks: s.marks || {}, stars: s.stars || {}, labels: s.labels || {}, flags: s.flags || {}, cuts: s.cuts || {}, look: s.look || {} }); };
  const topOf = l => l.state.undo[l.state.undo.length - 1] || null;
  const cmd = name => safe(() => window.luminaCommand(name), false);
  // a key as the page's own window listener gets it (keydown, then keyup, which runs any keys the page queued)
  const key = async (k, code, o) => {
    window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, code, bubbles: true, cancelable: true }, o || {})));
    await sleep(16);
    window.dispatchEvent(new KeyboardEvent('keyup', Object.assign({ key: k, code, bubbles: true, cancelable: true }, o || {})));
    await sleep(16);
  };
  const sig = l => { const s = l.state; return stable([s.view, s.cur, s.bg ? [s.bg.gids && s.bg.gids.length, s.bg.fv || 0] : 0, s.tv ? s.tv.k : 0, s.bv ? s.bv.k : 0, !!s.large, s.ask ? [s.ask.q, s.ask.why || '', !!s.ask.done] : 0, s.toast || '', s.undo.length, footer()]); };
  // wait for `until` (if given) and then 150 ms with nothing changing; ms = action to the last change
  const settle = async (l, t0, until, max) => {
    max = max || 2000; let last = sig(l), at = now(), met = null;
    for (;;) {
      await sleep(20); const sg = sig(l); if (sg !== last) { last = sg; at = now(); }
      if (met == null && (!until || safe(until, false))) met = now();
      if (met != null && now() - at >= 150) return { ms: Math.round(Math.max(at, met) - t0), timeout: false };
      if (now() - t0 > max) return { ms: Math.round(now() - t0), timeout: true };
    }
  };

  // what an ask came to, as the page shows it (the phrase runner's reading, short)
  const base = l => { const s = l.state, c = safe(() => window.luminaCanvas && window.luminaCanvas.current && window.luminaCanvas.current(), null); return { view: s.view, top: topOf(l), redo: s.redo, tv: s.tv || null, bv: s.bv || null, large: !!s.large, ask: s.ask || null, askView: s.askView || null, askCv: s.askCv || 0, mode: c ? c.mode : null, dec: dec(l) }; };
  const askResult = (l, b) => {
    const s = l.state, a = s.ask;
    if (s.view !== b.view) return { kind: 'step ' + s.view };
    if (s.tv && s.tv !== b.tv) return { kind: 'temp view ' + s.tv.k, n: s.tv.ids.length, text: s.tv.say || '' };
    if (s.bv && s.bv !== b.bv) return { kind: 'bursts', n: (s.bv.gids || []).length, text: s.bv.say || '' };
    if (a && a.done) return { kind: dec(l) !== b.dec ? 'keep' : (s.askCv || 0) !== b.askCv ? 'arrange' : s.askView !== b.askView ? 'view' : 'done', n: typeof a.done.n === 'number' ? a.done.n : null, text: a.done.report || '', fin: a.done.fin !== false };
    if (!a) return { kind: 'closed' };
    if (a.mq) return { kind: 'suggest', text: a.why || '' };
    if (a.why && !/…\s*$/.test(a.why)) return { kind: /no photo looks like|none clearly|^0 photos|nothing to apply|no image match/.test(a.why) ? 'no match' : 'message', text: a.why };
    return { pending: true };
  };
  // take an ask back: temp views closed, the step it was on, ⌘Z for each undo step it added, the line at rest
  const rest = async (l, b) => {
    if (l.state.tv && l.state.tv !== b.tv) safe(() => l.tvClose(true));
    if (l.state.bv && l.state.bv !== b.bv) safe(() => l.bvClose());
    if (l.state.bg) safe(() => l.bgClose());
    if (l.state.view !== b.view) { safe(() => l.setView(b.view)); await sleep(150); }
    for (let g = 0; g < 12 && l.state.undo.length && topOf(l) !== b.top; g++) { cmd('undo'); await sleep(40); }
    const c = safe(() => window.luminaCanvas.current(), null); if (c && c.mode && c.mode !== b.mode) safe(() => window.luminaCanvas.mode(b.mode || null));
    safe(() => l.askEnd());
    if (l.state.redo !== b.redo) l.setState({ redo: b.redo });
    if (!!l.state.large !== b.large) l.setState({ large: b.large });
    await sleep(60);
  };
  const ask = async (l, text, opt) => {
    opt = opt || {};
    if (!l.askHas()) return { pass: false, ms: 0, note: 'no ask line in this build' };
    const b = base(l); st.pend = b;
    l.askOpen(); l.askType(text);
    // the line's own reading while typing, until it stops changing (≤ 1.5 s)
    { let s0 = '', at = now(); const t = now(); for (;;) { await sleep(50); const c = safe(() => l.askCalc(), null), s1 = stable(c && [c.crumbs && c.crumbs.map(x => [x.t, x.n]), c.gl]); if (s1 !== s0) { s0 = s1; at = now(); } if ((now() - t > 150 && now() - at > 200) || now() - t > 1500) break; } }
    const t0 = now(); safe(() => l.askGo());
    let r = { pending: true }, first = null, last = '', lastAt = now();
    for (;;) {
      await sleep(40); r = askResult(l, b); const t = now() - t0;
      if (!r.pending && first == null) first = t;
      const sg = stable([r.kind, r.n, r.text, footer()]); if (sg !== last) { last = sg; lastAt = now(); }
      if (first != null && now() - lastAt > 300 && (r.fin !== false || t > 2500)) break;
      if (t > 8000) break;
    }
    const res = { ms: Math.round((first == null ? now() : lastAt) - t0), kind: r.pending ? 'no answer in 8 s' : r.kind, n: r.n == null ? null : r.n, answer: String(r.text || '').slice(0, 200) };
    res.pass = !r.pending && (!opt.want || safe(() => opt.want(l, r), false));
    res.note = text + ' → ' + res.kind + (res.n != null ? ' ' + res.n : '') + (res.answer ? ' · ' + res.answer : '');
    return res;
  };

  // live-loop's list (live-loop-tour-steps.md); start state = end state
  const LAB = () => (L() && L().constructor && L().constructor.LABELS) || ['Red'];
  const STEPS = [
    ['01-sort', async l => { cmd('stepCull'); const t0 = now(), w = await settle(l, t0, () => l.state.view === 'cull'); return { ...w, pass: l.state.view === 'cull', note: (l.data.order.length) + ' photos' }; }],
    // ⇧⏎ keeps, then goes on (⏎ alone only goes on, owner 2026-12-15). On a stack it keeps the stack's pick, not the cursor's
    // photo: one more kept is the test; a cursor that starts on a photo already kept adds none, so then the photo under the cursor being kept is
    ['02a-keep-next', async l => { const id = l.state.cur, was = l.state.marks[id] === 'keep', k0 = l.kept().length, t0 = now(); await key('Enter', 'Enter', { shiftKey: true }); const w = await settle(l, t0, () => l.state.cur !== id);
      const k = l.kept().length > k0 || l.state.marks[id] === 'keep', moved = l.state.cur !== id;
      return { ...w, pass: k && moved, note: 'kept ' + k + (was ? ' (was kept)' : '') + ' · moved ' + moved }; }],
    ['02b-out-next', async l => { const id = l.state.cur, t0 = now(); await key('r', 'KeyR'); const w = await settle(l, t0, () => l.state.cur !== id); return { ...w, pass: l.state.marks[id] !== 'keep' && l.state.cur !== id, note: 'not kept ' + (l.state.marks[id] !== 'keep') + ' · moved ' + (l.state.cur !== id) }; }],
    // the colour label only: Sort shows no stars (owner 2026-12-06), the digits rate nothing
    ['03-label', async l => { const id = l.state.cur, t0 = now(); await key('y', 'KeyY'); await key('y', 'KeyY'); await key('Y', 'KeyY', { shiftKey: true });
      // pass on the state; the tile's label is waited for (a loaded Mac draws late) and noted, not gated
      const drawn = () => !!q('[data-tile="' + id + '"] [data-lumina="tile-label"]'), ok = () => ((l.state.labels || {})[id] || '') === LAB()[0];
      const w = await settle(l, t0, () => ok() && drawn(), 3000), lab = (l.state.labels || {})[id] || '';
      return { ...w, pass: ok(), note: 'label ' + (lab || 'none') + ' · tile ' + (drawn() ? 'shows it' : 'not drawn yet') }; }],
    ['04a-burst-pass', async l => { const t0 = now(); await key('v', 'KeyV'); const w = await settle(l, t0, () => !!l.state.bg); return { ...w, pass: !!l.state.bg, note: l.state.bg ? (l.state.bg.gids || []).length + ' bursts' : 'no burst pass · ' + lineOf(l) }; }],
    ['04b-next-burst', async l => { const id = l.state.cur, t0 = now(); await key('Enter', 'Enter'); const w = await settle(l, t0, () => l.state.cur !== id);
      const f = safe(() => l.facesAsk(l.state.cur), null); if (f && f.then) await Promise.race([f, sleep(1500)]); await sleep(100);
      const fc = safe(() => (l._fc || {})[l.state.cur], undefined);
      return { ...w, pass: !!l.state.bg && l.state.cur !== id, note: 'faces ' + (Array.isArray(fc) ? fc.length : fc === null ? 'none (no reader)' : 'pending') }; }],
    ['04c-hover-frame', async l => { const s = l.state, g = safe(() => l.data.G[l.data.byId[s.cur].gid], null), o = g && g.frames.find(f => f.id !== s.cur);
      if (!s.bg || !o) return { pass: false, ms: 0, note: 'no other frame in this burst' };
      const t0 = now(); l.bgHover(o.id, { clientX: -7, clientY: -7 }); const w = await settle(l, t0, () => l._bgHov === o.id); await sleep(150);
      return { ...w, pass: l._bgHov === o.id, note: 'hover ' + (l._bgHov === o.id) }; }],
    ['05-esc', async l => { const t0 = now(); await key('Escape', 'Escape'); const w = await settle(l, t0, () => !l.state.bg); return { ...w, pass: !l.state.bg && l.state.view === 'cull', note: '' }; }],
    ['06a-ask-smiling', l => ask(l, 'people smiling')],
    ['06b-ask-blurry', l => ask(l, 'blurry ones')],
    ['06c-ask-best-row', l => ask(l, 'best of this row')],
    ['06d-ask-formals', l => ask(l, 'family formals, one at a time')],
    ['06e-ask-nothing-kept', l => ask(l, 'rows with nothing kept')],
    ['07a-temp-view', l => ask(l, 'this row, one at a time', { want: l2 => !!l2.state.tv })],
    ['07b-temp-esc', async l => { const t0 = now(); await key('Escape', 'Escape'); const w = await settle(l, t0, () => !l.state.tv); return { ...w, pass: !l.state.tv, note: '' }; }],
    ['08-save-sheet', async l => { const t0 = now(); cmd('stepSave'); const w = await settle(l, t0, () => l.state.view === 'export'); return { ...w, pass: l.state.view === 'export', note: 'step ' + l.state.view }; }],
    ['09-undo-all', async l => { const t0 = now(); cmd('stepCull'); await settle(l, now(), () => l.state.view === 'cull');
      for (let g = 0; g < 40 && l.state.undo.length > st.start.undoN; g++) { cmd('undo'); await sleep(30); }
      if (l.state.redo !== st.start.redo) l.setState({ redo: st.start.redo });
      const w = await settle(l, t0), same = dec(l) === st.start.dec, top = topOf(l) === st.start.top && l.state.undo.length === st.start.undoN;
      return { ...w, pass: same && top && l.state.view === 'cull', note: 'decisions ' + (same ? 'as found' : 'CHANGED') + ' · undo ' + (top ? 'as found' : 'CHANGED') + ' · kept ' + l.kept().length }; }],
  ];
  const st = { start: null, pend: null, own: null };

  const begin = async () => {
    let l = L();
    for (let g = 0; g < 50 && (!l || !l.data || !l.data.order.length || l.state.realLoad); g++) { await sleep(200); l = L(); }
    if (!l || !l.data || !l.data.order.length) return { error: 'no shoot open' };
    if (l.state.realLoad) return { error: 'the shoot is still being read' };
    // the shoot's saved session (its decisions) is put back only after the read, once the Mac answers shootOpened:
    // the start state is noted after that (40 s at most), or begin's "kept" is 0 and step 09 reads CHANGED
    const sess = () => !l.real || !!safe(() => window.__lumina.shootId(), null);
    const w0 = now(); for (let g = 0; g < 160 && !sess(); g++) await sleep(250);
    const sessionWaitMs = Math.round(now() - w0), openT = l._openT || null;
    if (!sess()) return { error: 'the shoot\'s session did not come back in 40 s', openT };
    if (st.own) await end();
    // the tour is not the owner's: no ask history, no "uses" count
    st.own = { askHAdd: Object.prototype.hasOwnProperty.call(l, 'askHAdd'), askUse: Object.prototype.hasOwnProperty.call(l, 'askUse'), last: l._askLast, base: l._askBase };
    l.askHAdd = () => {}; l.askUse = () => {};
    safe(() => l.askEnd());
    if (l.state.tv) safe(() => l.tvClose(true)); if (l.state.bv) safe(() => l.bvClose()); if (l.state.bg) safe(() => l.bgClose());
    const s = l.state, el = safe(() => l.scrollRef.current, null);
    st.start = { view: s.view, cur: s.cur, sel: s.sel, large: !!s.large, dec: dec(l), top: topOf(l), undoN: s.undo.length, redo: s.redo, scroll: el ? el.scrollTop : null, kept: l.kept().length };
    if (s.large) l.setState({ large: false });
    await sleep(50);
    return { steps: STEPS.map(x => x[0]), photos: l.data.order.length, kept: st.start.kept, undo: st.start.undoN, view: s.view, shoot: safe(() => window.__lumina.shootId(), null) || '',
      sessionWaitMs, openT, pageMs: Math.round(now()) };
  };
  const step = async i => {
    const l = L(), S = STEPS[i]; if (!l || !S) return { id: S ? S[0] : String(i), pass: false, ms: 0, note: 'no page' };
    if (st.pend) { const b = st.pend; st.pend = null; await rest(l, b); }
    const t0 = now(); let r;
    try { r = await S[1](l); } catch (e) { r = { pass: false, note: 'threw: ' + String(e && e.message || e).slice(0, 160) }; }
    if (document.querySelector('.sc-logic-error')) { r.pass = false; r.note = (r.note ? r.note + ' · ' : '') + 'page error screen'; }
    return Object.assign({ id: S[0], ms: Math.round(now() - t0) }, r, { line: lineOf(l), footer: footer().slice(0, 200), view: l.state.view, mode: l.state.cvMode || null });
  };
  const end = async () => {
    const l = L(); if (!l || !st.start) return { restored: false, note: 'not begun' };
    if (st.pend) { const b = st.pend; st.pend = null; await rest(l, b); }
    if (l.state.tv) safe(() => l.tvClose(true)); if (l.state.bv) safe(() => l.bvClose()); if (l.state.bg) safe(() => l.bgClose());
    if (l.state.view !== 'cull' && st.start.view === 'cull') { cmd('stepCull'); await sleep(200); }
    for (let g = 0; g < 40 && l.state.undo.length > st.start.undoN; g++) { cmd('undo'); await sleep(30); }
    if (l.state.redo !== st.start.redo) l.setState({ redo: st.start.redo });
    safe(() => l.askEnd());
    if (st.own) { if (!st.own.askHAdd) delete l.askHAdd; if (!st.own.askUse) delete l.askUse; l._askLast = st.own.last; l._askBase = st.own.base; st.own = null; }
    if (l.state.view !== st.start.view) { safe(() => l.setView(st.start.view)); await sleep(200); }
    l.setState({ cur: st.start.cur, sel: st.start.sel, large: st.start.large });
    await sleep(100);
    const el = safe(() => l.scrollRef.current, null); if (el && st.start.scroll != null) el.scrollTop = st.start.scroll;
    const decisionsSame = dec(l) === st.start.dec, undoSame = topOf(l) === st.start.top && l.state.undo.length === st.start.undoN, viewSame = l.state.view === st.start.view;
    const r = { restored: decisionsSame && undoSame && viewSame, decisionsSame, undoSame, viewSame, kept: l.kept().length, keptStart: st.start.kept, undo: l.state.undo.length };
    safe(() => l.say('tour · ' + (r.restored ? 'all taken back' : 'NOT AS FOUND')));
    st.start = null;
    return r;
  };
  // all of it in one call (the headless test); snap(i, id) runs after each step, as the Mac's snapshot does
  const run = async snap => {
    const b = await begin(); if (b.error) return b;
    const rows = []; for (let i = 0; i < b.steps.length; i++) { rows.push(await step(i)); if (snap) await snap(i, b.steps[i]); }
    return { begin: b, steps: rows, end: await end() };
  };
  // before a snapshot: two animation frames (none come while the window is not drawn) and the tiles in view decoded,
  // at most `max` ms; says whether the frames came
  const paint = async max => {
    max = max || 1500; const t0 = now();
    const raf = await Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))), sleep(Math.min(max, 800)).then(() => false)]);
    const vh = window.innerHeight, imgs = [...document.images].filter(i => { const b = i.getBoundingClientRect(); return b.bottom > 0 && b.top < vh && b.width > 0; });
    await Promise.race([Promise.all(imgs.map(i => i.decode ? i.decode().catch(() => 0) : 0)), sleep(Math.max(0, max - (now() - t0)))]);
    return { raf, tiles: imgs.length, waiting: imgs.filter(i => !i.complete || !i.naturalWidth).length, ms: Math.round(now() - t0) };
  };
  return { begin, step, end, run, paint, steps: () => STEPS.map(x => x[0]) };
})();
// END tour.js
"""#
}
#endif
