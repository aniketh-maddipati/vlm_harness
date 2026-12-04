#if DEBUG
import AppKit
import Foundation
import WebKit
import notify

/// The ask phrase runner (Debug builds only: Release has none of this). Runs a list of phrases through the ask
/// line's own ⏎ path on the shoot that is open, with the real Vision tags, image match and plumbing, and no input
/// events: `__lumina.logic()` is the page, `askOpen` / `askType(q)` / `askGo()` are what / and typing and ⏎ call.
/// Per phrase: the count the line shows typed and the count after ⏎ (live loop B1), the time to the first answer
/// and to settled, what it came to (view, keep, arrange, temp view, a message), a "not a word it knows" note, any
/// console error. Between phrases the run takes back what the ask did (⌘Z for each undo step it added, esc, the
/// temp view closed) and at the end checks the decisions are as it found them.
///
/// Three ways to start it, all Debug: Debug ▸ Run Ask Phrases (the staged file, else a file you pick),
/// `notifyutil -p <bundle id>.askRun` (what `Tools/askrun/ask_run.py` sends to the running app), and
/// `LUMINA_ASK_PHRASES=<file>` at launch (once the shoot is open). The app is sandboxed, so the phrase file is
/// staged in its own bundle (`Contents/Resources/ask-phrases.txt`, ask_run.py copies it there) and the result goes to
/// the unified log as `askrun <id> <i>/<n> <part>` lines that ask_run.py puts back together into
/// ~/LuminaEvidence/ask-runs. The page logic is `script` below; `Tests/web/ask-runner.mjs` runs the same text headless.
@MainActor
final class SetsAskRunner {
    static let shared = SetsAskRunner()
    static let stagedName = "ask-phrases.txt"
    static var notifyName: String { (Bundle.main.bundleIdentifier ?? "com.lumina.app.dev") + ".askRun" }

    private weak var webView: WKWebView?
    private var running = false
    private var token: Int32 = 0
    private var registered = false
    private var launchRun = ProcessInfo.processInfo.environment["LUMINA_ASK_PHRASES"]

    /// Called when the window makes its web view (every Debug build, Pick's page).
    func attach(_ wv: WKWebView) {
        webView = wv
        if !registered {
            registered = true
            let status = notify_register_dispatch(Self.notifyName, &token, .main) { _ in
                MainActor.assumeIsolated { SetsAskRunner.shared.runStaged(source: "notify") }
            }
            if status != 0 { LuminaLog.app.error("askrun: notify registration failed (\(status))") }
        }
        if let path = launchRun {
            launchRun = nil
            Task { @MainActor in
                // the shoot the hot build reopens: wait for it (up to 90 s), then run once
                for _ in 0..<180 {
                    try? await Task.sleep(nanoseconds: 500_000_000)
                    if await self.shootOpen() { break }
                }
                let text = (try? String(contentsOfFile: path, encoding: .utf8)) ?? self.staged()
                guard let text else { LuminaLog.app.error("askrun: LUMINA_ASK_PHRASES not readable here and nothing staged"); return }
                await self.run(text: text, source: "launch")
            }
        }
    }

    /// Debug ▸ Run Ask Phrases: the staged file, else one picked in an open panel.
    func runFromMenu() {
        if staged() != nil { runStaged(source: "menu"); return }
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.plainText, .json, .text, .init(filenameExtension: "md") ?? .text, .init(filenameExtension: "jsonl") ?? .text]
        panel.message = "A phrase list: markdown (numbered lines, or phrases split by ·), JSONL or JSON"
        guard panel.runModal() == .OK, let url = panel.url, let text = try? String(contentsOf: url, encoding: .utf8) else { return }
        Task { await run(text: text, source: "menu-file") }
    }

    func runStaged(source: String) {
        guard let text = staged() else { LuminaLog.app.error("askrun: nothing staged (\(Self.stagedName, privacy: .public))"); return }
        Task { await run(text: text, source: source) }
    }

    /// Read straight from the bundle's folder every time (Bundle's own lookup keeps an old listing).
    private func staged() -> String? {
        guard let dir = Bundle.main.resourceURL else { return nil }
        return try? String(contentsOf: dir.appendingPathComponent(Self.stagedName), encoding: .utf8)
    }

    private func shootOpen() async -> Bool {
        guard let wv = webView else { return false }
        let r = try? await wv.callAsyncJavaScript("const l = window.__lumina && window.__lumina.logic(); return !!(l && l.data && l.data.order.length && !l.state.realLoad);", arguments: [:], contentWorld: .page)
        return (r as? Bool) == true
    }

    func run(text: String, source: String) async {
        let id = String(format: "%08x", UInt32.random(in: 0...UInt32.max))
        guard !running, let wv = webView else { emit(id, #"{"error":"busy or no page"}"#); return }
        running = true
        defer { running = false }
        LuminaLog.app.notice("askrun \(id, privacy: .public) start \(source, privacy: .public)")
        // a window behind others still runs its timers at full rate while the run lasts
        let policy = wv.configuration.preferences.inactiveSchedulingPolicy
        wv.configuration.preferences.inactiveSchedulingPolicy = .none
        defer { wv.configuration.preferences.inactiveSchedulingPolicy = policy }
        do {
            let body = Self.script + "\nreturn JSON.stringify(await window.__luminaAskRun.run(text, { say: true }));"
            let r = try await wv.callAsyncJavaScript(body, arguments: ["text": text], contentWorld: .page)
            emit(id, (r as? String) ?? #"{"error":"no result"}"#)
        } catch {
            let msg = String(describing: error).replacingOccurrences(of: "\"", with: "'")
            emit(id, "{\"error\":\"\(msg.prefix(300))\"}")
        }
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
            LuminaLog.app.notice("askrun \(id, privacy: .public) \(i + 1)/\(parts.count) \(p, privacy: .public)")
        }
        LuminaLog.app.notice("askrun \(id, privacy: .public) done")
    }

    /// The page side. `window.__luminaAskRun.parse(text)` reads a phrase list; `run(text, opt)` runs it and
    /// returns { rows, summary }. Only the page's own methods are called; nothing here draws.
    static let script = #"""
// BEGIN askrun.js
window.__luminaAskRun = (() => {
  const now = () => performance.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), safe = (f, d) => { try { return f(); } catch (_) { return d; } };
  const stable = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k2) => { o[k2] = x[k2]; return o; }, {}) : x);
  // a phrase list: JSON (an array of strings or {q}), JSONL (one string or {q|phrase|ask|text} a line), or markdown
  // (numbered or bulleted lines; a line with two or more " · " is a list of phrases); a ## heading names the tier
  const parse = text => {
    const T = String(text || '').trim(), out = [], add = (q, tier, extra) => { q = String(q || '').trim().replace(/^[`"“']+|[`"”']+$/g, '').trim(); if (q) out.push(Object.assign({ q, tier: tier || '' }, extra || {})); };
    const obj = (o, tier) => typeof o === 'string' ? add(o, tier) : o && typeof o === 'object' ? add(o.q || o.phrase || o.ask || o.text, o.tier || tier, o.expect != null ? { expect: o.expect } : null) : null;
    if (/^\[/.test(T)) { const a = safe(() => JSON.parse(T), null); if (Array.isArray(a)) { a.forEach(o => obj(o)); return out; } }
    const lines = T.split(/\r?\n/);
    if (lines.filter(x => x.trim()).every(x => /^\s*[{"]/.test(x))) { lines.forEach(x => { if (x.trim()) obj(safe(() => JSON.parse(x), null)); }); return out; }
    let tier = '';
    for (const ln of lines) {
      const h = /^\s*#{2,}\s*(.+?)\s*$/.exec(ln); if (h) { tier = h[1].replace(/\s*\(.*\)\s*$/, '').trim(); continue; }
      if (/^\s*#/.test(ln)) continue;
      const m = /^\s*(?:\d+[.)]|[-*])\s+(.+)$/.exec(ln); if (m) { add(m[1], tier); continue; }
      if ((ln.match(/ · /g) || []).length >= 2) ln.split(/\s+·\s*/).forEach(p => add(p, tier));
    }
    return out;
  };
  const L = () => safe(() => window.__lumina.logic(), null);
  const decisions = l => { const s = l.state; return stable({ marks: s.marks || {}, stars: s.stars || {}, labels: s.labels || {}, flags: s.flags || {}, cuts: s.cuts || {}, look: s.look || {} }); };
  const changedN = (a, b) => { const x = JSON.parse(a), y = JSON.parse(b), ids = new Set(); for (const k of Object.keys(x)) for (const id of new Set(Object.keys(x[k]).concat(Object.keys(y[k] || {})))) if (stable(x[k][id]) !== stable((y[k] || {})[id])) ids.add(id); return ids.size; };
  const cvNow = () => safe(() => window.luminaCanvas && window.luminaCanvas.current && window.luminaCanvas.current(), null);
  const base = l => { const s = l.state, c = cvNow(); return { view: s.view, top: s.undo[s.undo.length - 1] || null, undoN: s.undo.length, redo: s.redo, tv: s.tv || null, bv: s.bv || null, large: !!s.large, ask: s.ask || null, askView: s.askView || null, askCv: s.askCv || 0, mode: c ? c.mode : null, dec: decisions(l) }; };
  const matchOf = (l, q) => { const Q = safe(() => l.askQ(l.askEff(q), l.askItems()), null); if (!Q) return null; return { Q, full: safe(() => l.askMatchOf(Q), null), quick: safe(() => l.askMatchOf(Q, true), null) }; };
  const lastN = cr => { let n = null; (cr || []).forEach(x => { if (typeof x.n === 'number') n = x.n; }); return n; };
  const NOTWORD = /is not a word it knows/;
  // stages: each call the page makes to the Mac's ask ops during a phrase (lumina.match quick / checked, askPlanner, askModel,
  // askLocate), timed from the phrase's ⏎ (`at`, negative = while typing) to its answer; wrapped for the run only, put back after
  let calls = null, tGo = null;
  const STAGE_FNS = ['match', 'askPlanner', 'askModel', 'askLocate', 'askExamples'];
  const wrapStages = () => {
    const W = window.lumina, saved = {};
    if (!W) return () => {};
    for (const k of STAGE_FNS) {
      if (typeof W[k] !== 'function' || !Object.prototype.hasOwnProperty.call(W, k)) continue;
      const f = saved[k] = W[k];
      W[k] = function (...a) {
        const t = now(), o = a[0] && typeof a[0] === 'object' ? a[0] : {}, opt = a[1] && typeof a[1] === 'object' ? a[1] : {};
        const name = k === 'match' ? (o.check === false ? 'match quick' : 'match checked') : k === 'askPlanner' ? (opt.shadow ? 'planner shadow' : opt.pre ? 'planner pre' : 'planner') : k;
        const rec = { stage: name, at: tGo == null ? null : Math.round(t - tGo), ms: null }, mine = calls;
        if (mine) mine.push(rec);
        let r; try { r = f.apply(this, a); } catch (e) { rec.ms = Math.round(now() - t); throw e; }
        Promise.resolve(r).then(x => { rec.ms = Math.round(now() - t); if (x && typeof x === 'object') { if (typeof x.lm === 'number' && x.lm) rec.lm = x.lm; if (typeof x.ms === 'number' && k === 'match') rec.mac = x.ms; if (x.check) rec.check = x.check; } }, () => { rec.ms = Math.round(now() - t); });
        return r;
      };
    }
    return () => { for (const k of Object.keys(saved)) W[k] = saved[k]; };
  };
  // what the line shows: the signature the owner sees change after ⏎ (a message, a result, the planner chip, a view)
  const shown = l => { const s = l.state, a = s.ask, c = cvNow(); return stable([a ? [a.q, a.why || '', !!a.done, a.mq || '', a.hi == null ? null : a.hi] : null, !!s.apRef, s.tv ? s.tv.ids.length : 0, s.bv ? 1 : 0, s.askCv || 0, s.askView ? Object.keys(s.askView).length : 0, s.view, !!s.large, c ? c.mode : null, s.undo.length]); };

  // what ⏎ came to, as the page shows it now; `planning` while the planner's "refining…" chip shows (state.apRef), at most
  // PLAN_CAP ms after its ⏎ (then `plannerTimeout`), so a row settles on the planner's answer, not the line's first one
  const PLAN_CAP = 3000;
  const result = (l, b) => {
    const r = result0(l, b), ap = l.state.apRef;
    if (ap) { if (Date.now() - (ap.t0 || 0) < PLAN_CAP) r.planning = true; else r.plannerTimeout = true; }
    return r;
  };
  const result0 = (l, b) => {
    const s = l.state, a = s.ask, c = cvNow();
    if (s.view !== b.view) return { kind: s.view === 'edit' ? 'look' : 'step ' + s.view, n: null, text: '' };
    if (s.tv && s.tv !== b.tv) return { kind: 'temp view', sub: s.tv.k, n: s.tv.ids.length, text: s.tv.say || '' };
    if (s.bv && s.bv !== b.bv) return { kind: 'bursts', sub: s.bv.k, n: (s.bv.gids || []).length, text: s.bv.say || '' };
    if (a && a.done) {
      const d = a.done, ch = changedN(b.dec, decisions(l)), cvN = (s.askCv || 0) !== b.askCv && (s.askCv || 0) > 0 && c && c.ids ? c.ids.length : null, avN = s.askView && s.askView !== b.askView ? Object.keys(s.askView).length : null;
      const ops = ((d.plan && d.plan.ops) || []).map(o => o.op);
      const kind = ch ? 'keep' : cvN != null ? 'arrange' : avN != null ? 'view' : ops.length ? ops.filter((x, i, A) => A.indexOf(x) === i).join('+') : 'done';
      return { kind, n: ch ? (typeof d.n === 'number' ? d.n : ch) : cvN != null ? cvN : avN != null ? avN : d.n, changed: ch, text: d.report || '', fin: !!d.fin };
    }
    if (!a) {
      if (c && c.mode && c.mode !== b.mode) return { kind: 'mode ' + c.mode, n: c.ids ? c.ids.length : null, text: '' };
      if (s.large && !b.large) return { kind: 'large', n: null, text: '' };
      return { kind: 'closed', n: null, text: '' };
    }
    if (a.mq) return { kind: 'suggest', n: null, text: a.why || '', mq: a.mq };
    if (a.why) { const pend = /…\s*$/.test(a.why); return { kind: /no photo looks like|none clearly|^0 photos|nothing to apply|no image match/.test(a.why) ? 'no match' : 'message', n: null, text: a.why, pending: pend }; }
    return { pending: true };
  };

  // take back what the ask did: temp views closed, the step it was on, ⌘Z for each undo step it added, the line at rest
  const rest = async (l, b) => {
    if (l.state.tv && l.state.tv !== b.tv) safe(() => l.tvClose(true));
    if (l.state.bv && l.state.bv !== b.bv) safe(() => l.bvClose());
    if (l.state.view === 'edit' && b.view !== 'edit') { const E = window.luminaEdit; if (decisions(l) !== b.dec && E && typeof E.undo === 'function') safe(() => E.undo()); safe(() => l.setView(b.view)); await sleep(150); }
    for (let g = 0; g < 12 && l.state.undo.length && l.state.undo[l.state.undo.length - 1] !== b.top; g++) { safe(() => l.undo()); await sleep(40); }
    const c = cvNow(); if (c && c.mode && c.mode !== b.mode) safe(() => window.luminaCanvas.mode(b.mode || null));
    if (!b.ask && !b.askView && !b.askCv) safe(() => l.askEnd()); else l.setState({ ask: b.ask });
    if (l.state.redo !== b.redo) l.setState({ redo: b.redo });
    if (!!l.state.large !== b.large) l.setState({ large: b.large });
    await sleep(60);
  };

  const one = async (l, p, opt, errs) => {
    const q = p.q, b = base(l), e0 = errs.length, row = { q, tier: p.tier || '' };
    calls = row.stages = []; tGo = null;
    const m0 = matchOf(l, q); row.matchCached = !!(m0 && m0.full && !m0.full.busy);
    const t0 = now(); l.askOpen(); l.askType(q);
    // typed: the line's own reading until it stops changing (the image match counts after 450 ms, quick first, then checked)
    let sig = '', at = now(), calc = null;
    for (;;) {
      await sleep(50); calc = safe(() => l.askCalc(), null); const m = matchOf(l, q), busy = !!(m && (!m.full || m.full.busy) && safe(() => l.askMReady(), false));
      const sg = stable([calc && calc.crumbs.map(x => [x.t, x.n]), calc && calc.gl, busy]); if (sg !== sig) { sig = sg; at = now(); }
      const t = now() - t0; if ((t > (m ? 600 : 120) && now() - at > 300 && !busy) || t > opt.typedMax) { row.typedTimeout = t > opt.typedMax; break; }
    }
    row.typedMs = Math.round(now() - t0);
    row.typed = calc ? calc.crumbs.filter(x => x.kind !== 'state').map(x => x.t + (typeof x.n === 'number' ? ' ' + x.n : '')) : [];
    row.typedN = calc ? lastN(calc.crumbs) : null;
    row.unknown = calc ? calc.crumbs.filter(x => x.kind === 'unk').map(x => x.t.replace(/ \?$/, '')) : [];
    const typedNote = calc ? [calc.gl || '', calc.whyAll || ''].join(' · ') : '';
    // ⏎
    const sh0 = shown(l); let vis = null;
    const own = Object.prototype.hasOwnProperty.call(l, 'setState'), ss = l.setState;
    l.setState = function (u, cb) { return ss.call(this, u, function () { if (vis == null && shown(l) !== sh0) vis = now(); return cb && cb.apply(this, arguments); }); };
    const tg = tGo = now(); safe(() => l.askGo()); let first = null, last = '', lastAt = now(), r = null, planned = false;
    for (;;) {
      await sleep(40); r = result(l, b); const t = now() - tg;
      if (vis == null && shown(l) !== sh0) vis = now();
      if (!r.pending && first == null) first = t;
      if (r.planning) planned = true;
      const sg = stable([r.kind, r.n, r.text, r.pending, !!r.planning]); if (sg !== last) { last = sg; lastAt = now(); }
      if (first != null && !r.planning && now() - lastAt > opt.settle && (r.fin !== false || now() - tg > 2500)) break;
      if (t > opt.goMax) { row.timeout = true; break; }
    }
    if (own) l.setState = ss; else delete l.setState;
    row.visibleMs = vis == null ? null : Math.round(vis - tg);
    row.firstMs = first == null ? null : Math.round(first); row.settledMs = Math.round(lastAt - tg);
    if (r.plannerTimeout) row.planner = 'planner timeout'; else if (planned) row.planner = 'answered';   // the planner ran after ⏎ (Debug, LM Studio)
    row.kind = r.pending ? 'pending' : r.kind; if (r.sub) row.sub = r.sub; row.goN = r.n == null ? null : r.n; row.text = String(r.text || '').slice(0, 240);
    if (r.mq) row.suggest = r.mq; if (r.changed) row.changed = r.changed;
    row.b1 = row.typedN != null && row.goN != null && row.typedN !== row.goN;
    row.notWord = NOTWORD.test(typedNote) || NOTWORD.test(row.text);
    if (document.querySelector('.sc-logic-error')) errs.push('page error screen: ' + (document.querySelector('.sc-logic-error').textContent || '').slice(0, 200));
    calls = null;
    await rest(l, b);
    row.restored = decisions(l) === b.dec && (l.state.undo[l.state.undo.length - 1] || null) === b.top && l.state.view === b.view;
    if (!row.restored) row.notRestored = [decisions(l) !== b.dec ? 'decisions' : '', (l.state.undo[l.state.undo.length - 1] || null) !== b.top ? 'undo' : '', l.state.view !== b.view ? 'step' : ''].filter(Boolean);
    row.errors = errs.slice(e0);
    return row;
  };

  const run = async (text, opt) => {
    opt = Object.assign({ typedMax: 5000, goMax: 12000, settle: 450, say: false }, opt || {});
    const l = L(), list = parse(text);
    if (!l || !l.data || !l.data.order.length) return { error: 'no shoot open', rows: [] };
    if (l.state.realLoad) return { error: 'the shoot is still being read', rows: [] };
    if (!l.askHas()) return { error: 'no ask line in this build', rows: [] };
    if (!list.length) return { error: 'no phrases in the list', rows: [] };
    const errs = [], oe = console.error, onErr = e => errs.push('error: ' + String((e && (e.message || (e.error && e.error.message))) || e).slice(0, 200)), onRej = e => errs.push('rejection: ' + String(e && e.reason && (e.reason.message || e.reason)).slice(0, 200));
    console.error = function (...a) { errs.push('console: ' + a.map(x => String(x && x.message || x)).join(' ').slice(0, 200)); return oe.apply(this, a); };
    addEventListener('error', onErr); addEventListener('unhandledrejection', onRej);
    // the run is not the owner's: no history, no "uses" count (that is also what the real-ask log counts as applied)
    const own = { askHAdd: Object.prototype.hasOwnProperty.call(l, 'askHAdd'), askUse: Object.prototype.hasOwnProperty.call(l, 'askUse') }, last0 = l._askLast, base0 = l._askBase;
    l.askHAdd = () => {}; l.askUse = () => {};
    const s0 = l.state, start = { view: s0.view, large: !!s0.large, cur: s0.cur, sel: s0.sel, dec: decisions(l), top: s0.undo[s0.undo.length - 1] || null, undoN: s0.undo.length };
    if (s0.view !== 'cull') { safe(() => l.setView('cull')); await sleep(300); }
    if (l.state.large) { l.setState({ large: false }); await sleep(100); }
    const T0 = now(), rows = [], unwrap = wrapStages(), vis0 = document.visibilityState;
    try {
      for (let i = 0; i < list.length; i++) { const row = await one(l, list[i], opt, errs); row.i = i + 1; rows.push(row); }
    } finally {
      unwrap(); calls = null;
      if (own.askHAdd === false) delete l.askHAdd; if (own.askUse === false) delete l.askUse;
      l._askLast = last0; l._askBase = base0;
      if (l.state.view !== start.view) { safe(() => l.setView(start.view)); await sleep(200); }
      l.setState({ cur: start.cur, sel: start.sel, large: start.large });
      console.error = oe; removeEventListener('error', onErr); removeEventListener('unhandledrejection', onRej);
    }
    await sleep(100);
    const pct = (a, p) => { const x = a.filter(v => v != null).sort((u, v) => u - v); return x.length ? x[Math.min(x.length - 1, Math.max(0, Math.ceil(p * x.length) - 1))] : null; };
    const med = a => { const x = a.filter(v => v != null).sort((p, q) => p - q); return x.length ? x[Math.floor(x.length / 2)] : null; };
    const summary = { phrases: rows.length, ms: Math.round(now() - T0), photos: l.data.order.length,
      firstMedMs: med(rows.map(r => r.firstMs)), firstP95Ms: (a => { const x = a.filter(v => v != null).sort((p, q) => p - q); return x.length ? x[Math.min(x.length - 1, Math.ceil(0.95 * x.length) - 1)] : null; })(rows.map(r => r.firstMs)), settledMedMs: med(rows.map(r => r.settledMs)), typedMedMs: med(rows.map(r => r.typedMs)),
      visibleMedMs: pct(rows.map(r => r.visibleMs), 0.5), visibleP95Ms: pct(rows.map(r => r.visibleMs), 0.95), settledP95Ms: pct(rows.map(r => r.settledMs), 0.95),
      over100Visible: rows.filter(r => r.visibleMs == null || r.visibleMs > 100).length, hidden: vis0 !== 'visible' || document.visibilityState !== 'visible',
      b1: rows.filter(r => r.b1).length, notWord: rows.filter(r => r.notWord).length, errors: rows.reduce((n, r) => n + r.errors.length, 0), timeouts: rows.filter(r => r.timeout).length,
      decisionsSame: decisions(l) === start.dec, undoSame: (l.state.undo[l.state.undo.length - 1] || null) === start.top && l.state.undo.length === start.undoN, viewSame: l.state.view === start.view,
      kinds: rows.reduce((o, r) => { o[r.kind] = (o[r.kind] || 0) + 1; return o; }, {}) };
    if (opt.say) safe(() => l.say('ask run · ' + rows.length + ' phrases · ' + (summary.ms / 1000).toFixed(0) + ' s · ' + (summary.decisionsSame ? 'decisions as they were' : 'DECISIONS CHANGED')));
    return { rows, summary };
  };
  return { parse, run };
})();
// END askrun.js
"""#
}
#endif
