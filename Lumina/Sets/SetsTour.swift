#if DEBUG
import AppKit
import Foundation
import WebKit
import notify

/// The in-app tour (Debug builds only: Release has none of this). live-loop's step list
/// (side-session notes, live-loop-tour-steps.md) run inside Lumina Dev with no input events from outside, no
/// screen and no front window: keys are KeyboardEvents dispatched into the page (its own onKeyQ / askKey take
/// them), asks go through askOpen / askType / askGo as in SetsAskRunner, steps and ⌘Z through
/// `__lumina.command` (what the menu calls). After each shot the web view's own snapshot (`takeSnapshot`) is
/// written to ~/LuminaEvidence/live-loop/<sha8>/<nn>-<name>.png and every shot's record to tour.json there
/// (sha8: the build's LuminaBuild.json). The Debug entitlements (Config/Lumina-Dev.entitlements) let the
/// sandboxed dev app write that folder and ~/LuminaEvidence/ask-runs; Release signs with neither.
///
/// It starts on the shoot named `mehendi-copy` (Open Recent; `LUMINA_TOUR_SHOOT` names another) and ends as it
/// started: ⌘Z back to the undo entry it began on, the decisions compared, and the shoot that was open before
/// opened again. Starts: View ▸ Run Tour, `notifyutil -p <bundle id>.tour`, `LUMINA_TOUR=1` at launch.
/// The page side is `script` below; `Tests/web/tour.mjs` runs it headless.
@MainActor
final class SetsTour {
    static let shared = SetsTour()
    static var notifyName: String { (Bundle.main.bundleIdentifier ?? "com.lumina.app.dev") + ".tour" }

    weak var controller: SetsWindowController?
    private var running = false
    private var token: Int32 = 0
    private var registered = false
    private var launchRun = ProcessInfo.processInfo.environment["LUMINA_TOUR"] == "1"

    func attach(_ c: SetsWindowController) {
        controller = c
        if !registered {
            registered = true
            let status = notify_register_dispatch(Self.notifyName, &token, .main) { _ in
                MainActor.assumeIsolated { SetsTour.shared.start(source: "notify") }
            }
            if status != 0 { LuminaLog.app.error("tour: notify registration failed (\(status))") }
        }
        if launchRun {
            launchRun = false
            Task { @MainActor in try? await Task.sleep(nanoseconds: 4_000_000_000); self.start(source: "launch") }
        }
    }

    func start(source: String) {
        guard !running else { LuminaLog.app.notice("tour: already running"); return }
        Task { await run(source: source) }
    }

    /// The real home folder (in the sandbox, NSHomeDirectory is the container).
    static var home: String {
        if let pw = getpwuid(getuid()), let d = pw.pointee.pw_dir { return String(cString: d) }
        return NSHomeDirectory()
    }

    static var sha8: String {
        guard let u = Bundle.main.url(forResource: "LuminaBuild", withExtension: "json"), let d = try? Data(contentsOf: u),
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let s = o["git_sha"] as? String, s.count >= 8 else { return "unknown" }
        return String(s.prefix(8))
    }

    private func js(_ body: String, _ args: [String: Any] = [:]) async throws -> Any? {
        guard let wv = controller?.webView else { throw Self.fail("no web view") }
        return try await wv.callAsyncJavaScript(body, arguments: args, contentWorld: .page)
    }

    private static func fail(_ s: String) -> NSError { NSError(domain: "tour", code: 1, userInfo: [NSLocalizedDescriptionKey: s]) }

    private func shootOpen() async -> Bool {
        let r = try? await js("const l = window.__lumina && window.__lumina.logic(); return !!(l && l.data && l.data.order.length && !l.state.realLoad);")
        return (r as? Bool) == true
    }

    private func waitShoot(_ seconds: Int) async -> Bool {
        for _ in 0..<(seconds * 4) {
            if await shootOpen() { return true }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
        return false
    }

    func run(source: String) async {
        guard let c = controller, let wv = c.webView else { return }
        running = true
        defer { running = false }
        let t0 = Date()
        let dir = URL(fileURLWithPath: Self.home).appendingPathComponent("LuminaEvidence/live-loop/\(Self.sha8)", isDirectory: true)
        var out: [String: Any] = ["sha8": Self.sha8, "source": source, "at": ISO8601DateFormatter().string(from: t0)]
        var shots: [[String: Any]] = []
        let policy = wv.configuration.preferences.inactiveSchedulingPolicy
        wv.configuration.preferences.inactiveSchedulingPolicy = .none
        defer { wv.configuration.preferences.inactiveSchedulingPolicy = policy }
        LuminaLog.app.notice("tour \(Self.sha8, privacy: .public) start \(source, privacy: .public)")
        var before: String?, target: String?
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            // 01: the tour's shoot, from Open Recent; the one open before comes back at the end
            let want = ProcessInfo.processInfo.environment["LUMINA_TOUR_SHOOT"] ?? "mehendi-copy"
            before = c.bridge.openShootID
            let R = SetsMenuModel.shared.recents
            guard let t = R.first(where: { $0.title == want }) ?? R.first(where: { $0.title.contains(want) }) else { throw Self.fail("no recent shoot named \(want)") }
            target = t.id
            let t1 = Date()
            if before != t.id { c.reopen(t.id) }
            guard await waitShoot(90) else { throw Self.fail("the shoot did not open in 90 s") }
            let openMs = Int(Date().timeIntervalSince(t1) * 1000)
            _ = try await js(Self.script + "\nreturn true;")
            guard let list = try await js("return window.__luminaTour.begin(opt);", ["opt": ["shoot": want, "openMs": openMs]]) as? [[String: Any]] else {
                throw Self.fail("the page did not start the tour")
            }
            for k in 0..<list.count {
                var rec = (try await js("return await window.__luminaTour.shot(k);", ["k": k]) as? [String: Any]) ?? ["error": "no record"]
                let name = (rec["file"] as? String) ?? String(format: "%02d-shot", k + 1)
                if let png = await snapshot(wv) {
                    try png.write(to: dir.appendingPathComponent(name + ".png"))
                    rec["png"] = name + ".png"
                }
                _ = try? await js("return await window.__luminaTour.after(k);", ["k": k])
                shots.append(rec)
            }
            out["end"] = (try await js("return await window.__luminaTour.end();") as? [String: Any]) ?? [:]
        } catch {
            out["error"] = String(describing: error)
            _ = try? await js("return window.__luminaTour ? await window.__luminaTour.end() : null;")
        }
        if let b = before, b != target { c.reopen(b); _ = await waitShoot(90); out["reopened"] = true }
        out["shots"] = shots
        out["ms"] = Int(Date().timeIntervalSince(t0) * 1000)
        let endPass = ((out["end"] as? [String: Any])?["pass"] as? Bool) == true
        let failed = shots.filter { ($0["pass"] as? Bool) != true }.count
        out["pass"] = out["error"] == nil && failed == 0 && endPass
        out["failed"] = failed
        if let d = try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]) {
            try? d.write(to: dir.appendingPathComponent("tour.json"))
        }
        let pass = (out["pass"] as? Bool) == true, ms = (out["ms"] as? Int) ?? 0
        LuminaLog.app.notice("tour \(Self.sha8, privacy: .public) done pass=\(pass) shots=\(shots.count) failed=\(failed) end=\(endPass) ms=\(ms)")
    }

    private func snapshot(_ wv: WKWebView) async -> Data? {
        guard let img = try? await wv.takeSnapshot(configuration: nil), let tiff = img.tiffRepresentation,
              let rep = NSBitmapImageRep(data: tiff) else { return nil }
        return rep.representation(using: .png, properties: [:])
    }

    /// The page side: `begin(opt)` notes the start and returns the shots; `shot(k)` acts, waits for the page to settle
    /// and returns the shot's record; `after(k)` does what follows the snapshot (esc after an ask); `end()` takes everything
    /// back (⌘Z to the start entry) and compares. Keys are KeyboardEvents into the page, as a key press arrives.
    static let script = #"""
// BEGIN tour.js
window.__luminaTour = (() => {
  const now = () => performance.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), safe = (f, d) => { try { return f(); } catch (_) { return d; } };
  const stable = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k2) => { o[k2] = x[k2]; return o; }, {}) : x);
  const L = () => window.__lumina.logic(), S = () => L().state, q = sel => document.querySelector(sel);
  const decisions = () => { const s = S(); return stable({ marks: s.marks || {}, stars: s.stars || {}, labels: s.labels || {}, flags: s.flags || {}, cuts: s.cuts || {} }); };
  const top = () => { const u = S().undo; return u[u.length - 1] || null; };
  const text = sel => { const n = q(sel); return n ? n.textContent.replace(/\s+/g, ' ').trim().slice(0, 300) : ''; };
  const CODE = k => k.length === 1 && /[a-z]/i.test(k) ? 'Key' + k.toUpperCase() : /^[0-9]$/.test(k) ? 'Digit' + k : k;
  const key = async (k, m) => { m = m || {}; const t = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body;
    const o = { key: k, code: CODE(k), bubbles: true, cancelable: true, shiftKey: !!m.shift, metaKey: !!m.meta, altKey: false, ctrlKey: false };
    t.dispatchEvent(new KeyboardEvent('keydown', o)); await sleep(25); t.dispatchEvent(new KeyboardEvent('keyup', o)); await sleep(25); };
  const line = () => L().askRef && L().askRef.current;
  const blurLine = () => { const el = line(); if (el && document.activeElement === el) el.blur(); };
  const hover = el => { const r = el.getBoundingClientRect(), o = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, relatedTarget: document.body };
    for (const t of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']) el.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, o)); };
  // settled: `until()` holds (when given) and no DOM change for 300 ms, at most `max` ms
  const settle = async (max, until) => { let last = now(); const mo = new MutationObserver(() => { last = now(); }); mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const t0 = now(); try { for (;;) { await sleep(40); const ok = !until || safe(until, false); if (ok && now() - last > 300) break; if (now() - t0 > max) break; } } finally { mo.disconnect(); } return Math.round(Math.min(now(), last) - t0); };
  const answered = b => () => { const s = S(), a = s.ask; if (s.tv && s.tv !== b.tv) return true; if (s.bv && s.bv !== b.bv) return true; if (!a) return true; if (a.done || a.mq) return true; return !!(a.why && !/…\s*$/.test(a.why)); };
  // an ask as it is made: ⌘K into the page, the words in the line, ⏎ (askGo: the line's own ⏎, without the real-ask log's key)
  const ask = async phrase => { blurLine(); await key('k', { meta: true }); await sleep(80); const l = L(); l.askOpen(); l.askType(phrase); await sleep(700);
    const b = { tv: S().tv || null, bv: S().bv || null }; l.askGo(); return answered(b); };
  const restLine = async () => { for (let g = 0; g < 3; g++) { const s = S(); if (s.tv || s.bv) await key('Escape'); else if (s.ask) { const el = line(); if (el) el.focus(); await key('Escape'); } else break; await sleep(150); } blurLine(); await settle(1500); };
  let st = null, errs = [], oe = null, own = null;
  const SHOTS = [
    { id: '01', name: 'sort', act: async () => { window.__lumina.command('stepCull'); return () => S().view === 'cull'; }, expect: () => S().view === 'cull' || 'not in Sort' },
    { id: '02a', name: 'keep-next', act: async () => { blurLine(); st.c0 = S().cur; st.d0 = decisions(); await key('Enter'); }, expect: () => decisions() !== st.d0 || S().cur !== st.c0 || 'nothing changed' },
    { id: '02b', name: 'not-kept-next', act: async () => { st.d0 = decisions(); await key('r'); }, expect: () => decisions() !== st.d0 || /not kept/i.test(text('[data-lumina="footer"]')) || 'no decision changed, no "not kept"' },
    { id: '03', name: 'stars-labels', act: async () => { st.d0 = decisions(); st.c0 = S().cur; await key('4'); await key('y'); await key('y'); await key('Y', { shift: true }); },
      expect: () => { const s = S(), c = st.c0, star = (s.stars || {})[c], lab = (s.labels || {})[c]; return (star === 4 && !!lab) || 'on ' + c + ': stars ' + star + ', label ' + (lab || 'none'); } },
    { id: '04a', name: 'burst-pass', act: async () => { await key('v'); return () => !!S().bv; }, expect: () => !!S().bv || 'no burst pass (no bursts here?)' },
    { id: '04b', name: 'burst-next', act: async () => { st.bv0 = S().bv; await key('Enter'); return () => !S().bv || S().bv.i !== (st.bv0 || {}).i || S().bv.id !== (st.bv0 || {}).id; },
      expect: () => { const b = S().bv; return (!!b && !!st.bv0 && (b.i !== st.bv0.i || b.id !== st.bv0.id)) || 'the pass did not move on'; } },
    { id: '04c', name: 'burst-hover', act: async () => { const f0 = q('[data-lumina="bv-faces"]'); st.faces0 = f0 ? f0.innerHTML : null; const cur = S().bv && S().bv.id;
        const other = [...document.querySelectorAll('[data-bv-big]')].find(n => n.dataset.bvId !== cur); st.hovered = other ? other.dataset.bvId : null; if (other) hover(other); },
      expect: () => { if (!st.hovered) return 'no other frame to hover'; const f = q('[data-lumina="bv-faces"]'); return (f ? f.innerHTML : null) !== st.faces0 || 'faces panel did not switch on hover'; } },
    { id: '05', name: 'esc', act: async () => { await key('Escape'); return () => !S().bv; }, expect: () => (!S().bv && S().view === 'cull') || 'still in the burst pass' },
    ...['people smiling', 'blurry ones', 'best of this row', 'family formals, one at a time', 'rows with nothing kept'].map((p, i) => ({ id: '06' + 'abcde'[i], name: 'ask-' + p.replace(/[^a-z]+/g, '-').replace(/-+$/, ''), ask: p, wait: 8000,
      act: () => ask(p), expect: () => { const a = S().ask; return !(a && a.why && /…\s*$/.test(a.why)) || 'still waiting: ' + a.why; }, after: restLine })),
    { id: '07a', name: 'temp-view', ask: 'this row, one at a time', wait: 8000, act: () => ask('this row, one at a time'), expect: () => !!S().tv || 'no temp view' },
    { id: '07b', name: 'temp-view-esc', act: async () => { blurLine(); await key('Escape'); return () => !S().tv; }, expect: () => !S().tv || 'temp view still open', after: restLine },
    { id: '08', name: 'save-sheet', act: async () => { blurLine(); window.__lumina.command('stepSave'); return () => S().view === 'export'; }, expect: () => S().view === 'export' || 'not on Save (' + S().view + ')',
      after: async () => { window.__lumina.command('stepCull'); await settle(2000, () => S().view === 'cull'); } },
    { id: '09', name: 'undo-to-start', act: async () => { let g = 0; while (top() !== st.top && S().undo.length && g++ < 80) { window.__lumina.command('undo'); await sleep(50); } },
      expect: () => (top() === st.top && decisions() === st.dec) || ('undo ' + (top() === st.top ? 'at start' : 'not at start') + ', decisions ' + (decisions() === st.dec ? 'as found' : 'changed')) },
  ];
  const begin = opt => {
    const l = L(), s = l.state; errs = [];
    oe = console.error; console.error = function (...a) { errs.push('console: ' + a.map(x => String(x && x.message || x)).join(' ').slice(0, 200)); return oe.apply(this, a); };
    window.__tourErr = e => errs.push('error: ' + String(e && (e.message || e)).slice(0, 200)); addEventListener('error', window.__tourErr);
    own = { askHAdd: Object.prototype.hasOwnProperty.call(l, 'askHAdd'), askUse: Object.prototype.hasOwnProperty.call(l, 'askUse'), last: l._askLast };
    l.askHAdd = () => {}; l.askUse = () => {};   // the tour's asks are not the owner's: no history, no "uses", nothing in the real-ask log
    st = { top: s.undo[s.undo.length - 1] || null, undoN: s.undo.length, redo: s.redo, dec: decisions(), cur: s.cur, sel: s.sel, view: s.view, kept: safe(() => l.kept().length, null), opt: opt || {} };
    return SHOTS.map((x, i) => ({ k: i, id: x.id, name: x.name }));
  };
  const shot = async k => {
    const x = SHOTS[k], e0 = errs.length, t0 = now(); let until = null;
    try { until = await x.act(); } catch (e) { errs.push('act: ' + String(e && e.message || e)); }
    const ms = await settle(x.wait || 2000, typeof until === 'function' ? until : null);
    const ex = safe(x.expect, 'expect threw'), s = S();
    const rec = { id: x.id, name: x.name, file: x.id + '-' + x.name, ms: Math.round(now() - t0), settleMs: ms, pass: ex === true, why: ex === true ? '' : String(ex),
      line: text('[data-lumina="ask-card"]'), footer: text('[data-lumina="footer"]'), view: s.view, cur: s.cur, undo: s.undo.length, errors: [] };
    if (x.ask) { rec.ask = x.ask; const a = s.ask; rec.answer = s.tv ? 'temp view ' + s.tv.k + ' · ' + s.tv.ids.length : s.bv ? 'burst pass · ' + (s.bv.gids || []).length : a && a.done ? a.done.report : a ? (a.why || '') : 'closed'; }
    if (x.id === '01' && st.opt.openMs != null) rec.openMs = st.opt.openMs;
    if (x.id === '04c') rec.hovered = st.hovered || null;
    if (q('.sc-logic-error')) { rec.pass = false; rec.why = 'page error screen: ' + text('.sc-logic-error'); }
    rec.errors = errs.slice(e0); if (rec.errors.length) { rec.pass = false; rec.why = (rec.why ? rec.why + ' · ' : '') + rec.errors.length + ' console error(s)'; }
    return rec;
  };
  const after = async k => { const x = SHOTS[k]; if (x.after) { try { await x.after(); } catch (e) { errs.push('after: ' + String(e && e.message || e)); } } return true; };
  const end = async () => {
    const l = L();
    if (S().tv) safe(() => l.tvClose(true)); if (S().bv) safe(() => l.bvClose()); if (S().view !== 'cull') { window.__lumina.command('stepCull'); await sleep(300); }
    let g = 0; while (top() !== st.top && S().undo.length && g++ < 80) { window.__lumina.command('undo'); await sleep(50); }
    if (S().ask || S().askView || S().askCv) safe(() => l.askEnd());
    l.setState({ redo: st.redo, cur: st.cur, sel: st.sel }); await sleep(300);
    if (!own.askHAdd) delete l.askHAdd; if (!own.askUse) delete l.askUse; l._askLast = own.last;
    console.error = oe; removeEventListener('error', window.__tourErr);
    const r = { undoAtStart: top() === st.top && S().undo.length === st.undoN, decisionsAsFound: decisions() === st.dec, viewAsFound: S().view === st.view, kept: [st.kept, safe(() => l.kept().length, null)], errors: errs.slice() };
    r.pass = r.undoAtStart && r.decisionsAsFound && r.viewAsFound;
    return r;
  };
  return { begin, shot, after, end, shots: () => SHOTS.map(x => ({ id: x.id, name: x.name })) };
})();
// END tour.js
"""#
}
#endif
