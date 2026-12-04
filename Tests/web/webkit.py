#!/usr/bin/env python3
"""WebKit sandbox for the Mac-only checks, runnable on Linux.

Runs the real v5 page in WebKitGTK (the WebKit engine and JavaScriptCore, as in WKWebView, minus
Cocoa) with plumbing.js injected at document start and a real `lumina` script-message handler with
replies, the same channel WKWebView uses. The handler forwards each message to
Tests/web/webkit-server.mjs, which answers as SetsBridge does (a Node stand-in; the Swift itself is
not exercised here). Suites:

  contract   app-plumbing-contract.json's expressions, and ONDIR under JavaScriptCore
  selftest   the design's ?selftest (25 checks + timing)
  flow       open a folder, read, keep, save sidecars into the folder, .lumina-bak, reopen, card, access
  screens    screens-1440 / 1920: prototype vs app parity mode, every snapshot and state dump compared
  scroll     fast scrolling in Cull over a few hundred synthetic ARWs: frame pacing, blank tiles, thumbnail
             upscale ratio, web-process memory (reported, not gated: no GPU here; the Mac's is probe.sh scroll)

  xvfb-run -a -s "-screen 0 2000x1300x24" /usr/bin/python3.12 Tests/web/webkit.py [suite …] [--out DIR]

Needs: gir1.2-webkit2-4.1 python3-gi python3-gi-cairo xvfb (apt), node + playwright (for the fixtures).
"""
import json, os, re, signal, socket, subprocess, sys, threading, time, urllib.request
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
gi.require_version('JavaScriptCore', '4.1')
from gi.repository import Gtk, GLib, WebKit2, JavaScriptCore
import cairo

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
WEB = os.path.join(ROOT, 'Lumina/Sets/Web')
SCEN = os.path.join(ROOT, 'Tests/probe/scenarios')
PAGE = 'Lumina Sets v12.dc.html'
def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


# A port of this run's own (LUMINA_WEBKIT_PORT fixes it): two runs never meet, none is left taken.
PORT = int(os.environ.get('LUMINA_WEBKIT_PORT') or free_port())
ORIGIN = f'http://127.0.0.1:{PORT}'
args = sys.argv[1:]
OUT = args[args.index('--out') + 1] if '--out' in args else os.path.join(os.environ.get('LUMINA_HARNESS_TMP', '/tmp'), 'lumina-webkit')
suites = [a for i, a in enumerate(args) if not a.startswith('--') and (i == 0 or args[i - 1] != '--out')] or ['contract', 'selftest', 'flow', 'screens', 'offline']   # 'scroll' runs only when named
os.makedirs(OUT, exist_ok=True)
FAILS = []


def ok(cond, what, got=None):
    if not cond:
        FAILS.append(what)
    print(('ok   ' if cond else 'FAIL ') + what + ('' if cond or got is None else '  got ' + json.dumps(got)[:400]), flush=True)


def post(path, obj):
    req = urllib.request.Request(ORIGIN + path, data=json.dumps(obj).encode(), headers={'content-type': 'application/json'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode()


def ctl(op, **a):
    return json.loads(post('/ctl', dict(a, op=op)))


def spin(cond, timeout=30.0):
    t0 = time.time()
    while not cond():
        if time.time() - t0 > timeout:
            return False
        Gtk.main_iteration_do(False)
        time.sleep(0.002)
    return True


def wait(ms):
    t0 = time.time()
    while (time.time() - t0) * 1000 < ms:
        Gtk.main_iteration_do(False)
        time.sleep(0.002)


_FILTER = {}


def offline_policy(origin):
    """The app's offline layers (Lumina/Sets/Core/SetsOffline.swift: content rules, the page's
    Content-Security-Policy, the no-WebRTC script), read from the Swift source so this sandbox runs
    exactly what ships. The page's own scheme `lumina:` becomes this sandbox's origin."""
    src = open(os.path.join(ROOT, 'Lumina/Sets/Core/SetsOffline.swift'), encoding='utf-8').read()
    lit = lambda name: re.search(r'static let %s = #"""\n(.*?)\n\s*"""#' % name, src, re.S).group(1)
    dedent = lambda t: '\n'.join(l[4:] if l.startswith('    ') else l for l in t.split('\n'))
    rules = json.loads(lit('contentRules'))
    for r in rules:
        if r['trigger']['url-filter'] == '^lumina:':
            r['trigger']['url-filter'] = '^' + re.escape(origin).replace('\\:', ':') + '/'
    assert any(r['action']['type'] == 'block' and r['trigger']['url-filter'] == '.*' for r in rules), 'SetsOffline: no block-all rule'
    csp = dedent(lit('contentSecurityPolicy')).strip().replace('lumina:', origin)
    return json.dumps(rules), csp, dedent(lit('pageScript'))


POLICY = None   # (rules, csp, script) for ORIGIN, set at start


def offline_filter():
    """The app's content rules (SetsOffline.contentRules), compiled by WebKit's content blocker:
    every load is blocked but this sandbox's own origin, blob: data: and about:. The page's sample
    photos (picsum.photos in lumina-v4-data.js) fail to load in both modes, as in the app."""
    if 'f' not in _FILTER:
        store = WebKit2.UserContentFilterStore.new(os.path.join(OUT, 'filters'))
        store.save('lumina-offline', GLib.Bytes.new(POLICY[0].encode()), None, lambda st, r: _FILTER.setdefault('f', st.save_finish(r)))
        spin(lambda: 'f' in _FILTER, 30)
    return _FILTER['f']


class Page:
    """One offscreen WebKitGTK view. app=True: plumbing.js + the lumina message handler."""

    def __init__(self, app, size=(1440, 900), query='', clock=None, parity=False, storage_writes=True, probe=False, layers=('rules', 'csp', 'script'), webrtc=False):
        ucm = WebKit2.UserContentManager()
        add = lambda src: ucm.add_script(WebKit2.UserScript.new(src, WebKit2.UserContentInjectedFrames.TOP_FRAME, WebKit2.UserScriptInjectionTime.START, None, None))
        if 'script' in layers:   # first, in every frame, as SetsWebView.make adds it
            ucm.add_script(WebKit2.UserScript.new(POLICY[2], WebKit2.UserContentInjectedFrames.ALL_FRAMES, WebKit2.UserScriptInjectionTime.START, None, None))
        if clock:
            base = int(time.mktime(time.strptime(clock, '%Y-%m-%dT%H:%M:%S')) * 1000)
            add('(() => { const R = Date, t0 = R.now(), b = %d; const now = () => b + (R.now() - t0); class D extends R { constructor(...a) { if (a.length === 0) super(now()); else super(...a); } static now() { return now(); } } window.Date = D; })();' % base)
        # The landing before import is the app's first screen; these suites start past it (the probe does the same).
        add("try { localStorage.setItem('lumina-land-off', '1'); } catch (_) {}")
        if not storage_writes:
            add("Storage.prototype.setItem = function () { throw new DOMException('storage writes off', 'QuotaExceededError'); };")
        if probe:   # the Mac probe's own page helpers (tile meter, frame pacing); its message posts no-op here
            add(open(os.path.join(ROOT, 'Tools/LuminaProbe/Sources/LuminaProbe/probe.js'), encoding='utf-8').read())
        add('window.__resources = Object.assign(window.__resources || {}, %s);' % json.dumps(ctl('resources')))
        # A load the page's CSP refused is a page error too (the sample's picsum photos aside: the app
        # points them at lumina://photo, this sandbox doesn't), so a design that needs a new source fails here.
        add('addEventListener("securitypolicyviolation", e => { if (!/^https:\\/\\/picsum\\.photos\\//.test(e.blockedURI || "") && !window.__escapeTest) (window.__errors = window.__errors || []).push("csp: " + (e.effectiveDirective || e.violatedDirective) + " " + e.blockedURI); }, true);')
        add('window.__errors = []; addEventListener("error", e => __errors.push(String(e.message) + (e.filename ? " @ " + e.filename + ":" + e.lineno : ""))); addEventListener("unhandledrejection", e => __errors.push("rejection: " + String(e.reason && e.reason.message || e.reason) + " " + String(e.reason && e.reason.stack || "").split("\\n").slice(0, 3).join(" | ")));')
        if app:
            ucm.register_script_message_handler_with_reply('lumina', None)
            ucm.connect('script-message-with-reply-received::lumina', self._native)
            add('window.__luminaConfig = %s;' % json.dumps({'debug': False, 'prefs': {'rating': 3, 'adv': True, 'tsz': 1, 'enter': True}, 'parity': parity, 'nearLimit': 0.35}))
            add(open(os.path.join(WEB, 'plumbing.js'), encoding='utf-8').read())
            # bridge.open(url) on the Mac evaluates __lumina.openFolder(); here the page picks it up.
            add("setInterval(() => { if (!window.__lumina) return; fetch('/ctl', {method: 'POST', body: JSON.stringify({op: 'takeKick'})}).then(r => r.json()).then(k => { if (k) __lumina.openFolder(); }); }, 150);")
        if 'rules' in layers:
            ucm.add_filter(offline_filter())
        self.view = WebKit2.WebView.new_with_user_content_manager(ucm)
        s = self.view.get_settings()
        if webrtc:   # off by default in WebKitGTK, on in WKWebView: the escape test turns it on
            s.set_enable_webrtc(True)
        s.set_enable_developer_extras(True)
        s.set_enable_write_console_messages_to_stdout(False)
        self.win = Gtk.OffscreenWindow()
        self.win.set_default_size(*size)
        self.view.set_size_request(*size)
        self.win.add(self.view)
        self.win.show_all()
        self.loaded = False
        self.view.connect('load-changed', lambda v, e: setattr(self, 'loaded', self.loaded or e == WebKit2.LoadEvent.FINISHED))
        q = '&'.join(x for x in (query, '' if 'csp' in layers else 'nocsp=1') if x)   # webkit-server.mjs sends the CSP unless asked not to
        self.view.load_uri(ORIGIN + '/' + urllib.request.quote(PAGE) + ('?' + q if q else ''))
        if not spin(lambda: self.loaded, 30):
            raise RuntimeError('page did not load')

    def _native(self, ucm, msg, reply):
        try:
            text = post('/native', json.loads(msg.to_json(0)))
            reply.return_value(JavaScriptCore.Value.new_from_json(msg.get_context(), text))
        except Exception as e:     # a bridge error reaches the page as a rejected promise, as in WKWebView
            reply.return_error_message(str(e))
        return True

    def js(self, body, timeout=60.0):
        """Runs `body` as an async function in the page and returns its JSON-safe result."""
        box = {}
        src = 'return (async () => { const __r = await (async () => { %s })(); return JSON.stringify(__r === undefined ? null : __r); })();' % body

        def done(view, res):
            try:
                v = view.call_async_javascript_function_finish(res)
                box['v'] = json.loads(v.to_string())
            except Exception as e:
                box['e'] = str(e)
        self.view.call_async_javascript_function(src, -1, None, None, None, None, done)
        if not spin(lambda: box, timeout):
            raise RuntimeError('js timed out: ' + body[:80])
        if 'e' in box:
            raise RuntimeError(box['e'])
        return box['v']

    def snap(self, path):
        box = {}
        self.view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None,
                               lambda v, r: box.setdefault('s', v.get_snapshot_finish(r)))
        spin(lambda: 's' in box, 30)
        s = box['s']
        s.write_to_png(path)
        img = cairo.ImageSurface(cairo.FORMAT_ARGB32, s.get_width(), s.get_height())
        c = cairo.Context(img); c.set_source_surface(s, 0, 0); c.paint(); img.flush()
        return (img.get_width(), img.get_height(), bytes(img.get_data()))

    def close(self):
        self.win.destroy()
        wait(50)


LOGIC = """(() => { for (const el of document.querySelectorAll('[data-screen-label], body *')) { const k = Object.keys(el).find(x => x.startsWith('__reactFiber$')); if (!k) continue;
  for (let f = el[k]; f; f = f.return) { const sn = f.stateNode; if (sn && sn.logic && typeof sn.logic.onKey === 'function' && sn.logic.state && 'view' in sn.logic.state) return sn.logic; } } return null; })"""
HELPERS = """
window.__probe = window.__probe || { logic: %s };
window.K = (key, o = {}) => { const code = o.code || ({' ': 'Space', '?': 'Slash', ',': 'Comma', '-': 'Minus', '=': 'Equal'}[key] || (/^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : /^[0-9]$/.test(key) ? 'Digit' + key : key));
  const ev = t => dispatchEvent(new KeyboardEvent(t, { key, code, bubbles: true, cancelable: true, shiftKey: !!o.shift || key === '?', metaKey: !!o.cmd, altKey: !!o.alt }));
  if (o.up !== false && o.down !== false) { ev('keydown'); ev('keyup'); } else if (o.down !== false) ev('keydown'); else ev('keyup'); };
window.W = ms => new Promise(r => setTimeout(r, ms));
window.C = (op, a = {}) => fetch('/ctl', { method: 'POST', body: JSON.stringify(Object.assign({ op }, a)) }).then(r => r.json());
window.until = async (f, ms = 20000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) return false; await W(40); } return true; };
""" % LOGIC


def ready(p, app):
    cond = 'window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed' if app else "document.querySelector('[data-screen-label]') && window.luminaState"
    t0 = time.time()
    while time.time() - t0 < 30:
        if p.js('return !!(%s)' % cond):
            p.js(HELPERS + 'return true')
            return True
        wait(100)
    return False


# ——— suites

def contract():
    ctl('reset')
    p = Page(app=True)
    ok(ready(p, True), 'contract: page ready with plumbing (WebKitGTK %d.%d)' % (WebKit2.get_major_version(), WebKit2.get_minor_version()))
    spec = json.load(open(os.path.join(SCEN, 'app-plumbing-contract.json')))
    for st in [s for s in spec['steps'] if s['do'] == 'expect']:
        try:
            got = p.js(st['js'])
        except Exception as e:
            got = 'threw ' + str(e)
        ok((json.dumps(got) == json.dumps(st['equals'])) if 'equals' in st else bool(got), 'contract: ' + st['js'][:80], got)
    h = p.js('return __lumina.readHash()')
    print('     ONDIR under JavaScriptCore: %s' % h)
    ok(p.js('return window.__errors') == [], 'contract: no page errors', p.js('return window.__errors'))
    rm = ctl('state')['readyMsg']
    ok(rm is not None and not rm.get('missing'), 'contract: native told ready with nothing missing', rm)
    p.close()


# P on a photo that is already kept keeps it and moves on (v8). Going back is a click on the tile, not ←:
# P goes on in the direction of the last move, so ← after it lands wherever that move went, which
# depends on what the selftest left. Every step waits for the state it needs rather than a fixed time.
V8_KEEP = r"""const wait = ms => new Promise(r => setTimeout(r, ms)), S = () => window.luminaState(); const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) return false; await wait(20); } return true; }; const tap = async (key, code) => { window.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true })); await wait(60); window.dispatchEvent(new KeyboardEvent('keyup', { key, code, bubbles: true })); await wait(40); }; const pre = { view: S().view, cur: S().cur }; const tile = document.querySelector('[data-lumina=tile]'), id = tile && tile.dataset.id; const go = async () => { const el = document.querySelector('[data-lumina=tile][data-id="' + id + '"]'); if (!el) return false; el.click(); return until(() => S().cur === id); }; if (!id || !(await go())) return { pre, ok: false, why: 'no tile to click', id }; if (S().marks[id] !== 'keep') { await tap('p', 'KeyP'); if (!(await until(() => S().marks[id] === 'keep'))) return { pre, ok: false, why: 'P did not keep', id }; await wait(450); if (!(await go())) return { pre, ok: false, why: 'could not go back', id }; } await tap('p', 'KeyP'); const moved = await until(() => S().cur !== id); return { pre, id, moved, markAfter: S().marks[id], curAfter: S().cur, ok: moved && S().marks[id] === 'keep' };"""


def selftest():
    p = Page(app=False, query='selftest')
    ok(spin(lambda: p.js('return Array.isArray(window.luminaTestResults)'), 240), 'selftest: finished')
    rows = p.js('return window.luminaTestResults') or []
    for r in rows:
        if not r['ok'] or r['n'].startswith('perf'):
            print(('     ' if r['ok'] else 'FAIL ') + r['n'] + ' · ' + r['d'])
    # Behaviour checks gate; the two timing checks are reported only: ADDENDUM-1 §6 measures timing
    # in the real app, and a virtual display without GPU is no measure of it.
    bad = [r['n'] for r in rows if not r['ok'] and not r['n'].startswith('perf')]
    beh = [r for r in rows if not r['n'].startswith('perf')]
    ok(len(rows) >= 25 and not bad, 'selftest: %d / %d behaviour checks pass in WebKit' % (len(beh) - len(bad), len(beh)), bad)
    v8 = p.js(V8_KEEP) or {}
    ok(v8.get('ok') is True, 'selftest: v8: P on a kept photo keeps it and moves on', v8)
    p.close()


FLOW = r"""
const L = () => __lumina.logic(), out = [], t = (n, c, g) => out.push({ n, ok: !!c, got: c ? undefined : g });
const shoot = await C('shoot', { name: '2026-09-01', others: ['DSC01001.JPG', 'X.CR3', 'clip.MP4'],
  sidecars: { 'DSC01002.xmp': '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Rating="2"/></rdf:RDF></x:xmpmeta>' } });
t('start: empty Open, no sample', L().state.view === 'import' && L().data.order.length === 0, L().state.view);
const nr = await C('folder', { name: 'NoRaw', files: ['A.CR3', 'B.CR3', 'C.JPG', 'D.MP4'] });
await C('pick', { path: nr }); __lumina.openFolder(); await until(() => L().state.openNote, 5000);
t('no ARW: the page\'s note from the native listing', L().state.openNote === 'no ARW or DNG found · 2 CR3 · 1 JPEG / HEIF · 1 videos · Lumina reads ARW and DNG', L().state.openNote);
await C('pick', { path: shoot }); __lumina.openFolder();
await until(() => L().real && L().real.length && !L().state.realLoad && L().state.realInfo, 30000);
const ri = L().state.realInfo || {};
// The read ends a moment before the page leaves Open for the step it lands on. Checked too early the view is still
// 'import', and a step to Pick made then is undone when the page lands in Edit: the keeps that follow go nowhere
// (seen on CI: view 'import' here, then 'edit' with no marks). So wait for the landing, then for Pick.
await until(() => L().state.view !== 'import', 8000);
t('read: 12 photos, a fresh read lands in Pick (a small shoot too)', L().state.view === 'cull' && ri.n === 12 && ri.bad === 0, { view: L().state.view, ri });
// The rest of this shoot is exercised from Pick, as before (plumbing-harness.mjs does the same).
L().setView('cull', true); await until(() => L().state.view === 'cull', 4000); await W(200);
const notes = (L().state.notes || []).map(x => x.t).join(' | ');
t('read: import notes', /1 CR3/.test(notes) && /1 video skipped/.test(notes) && /1 already rated/.test(notes), notes);
const ins = __lumina.inspect(); t('read: previews by URL, thumbs as blobs', !ins.lgHeld && !ins.srcNotBlob && !ins.dupPaths && !ins.zsrcOff, ins);
const p7 = Object.values(L().data.byId).find(p => (p.file || p.name) === 'DSC01007.ARW');
t('read: orientation 6 is portrait in WebKit', p7 && p7.portrait === true, p7 && p7.portrait);
t('read: measures from the WebKit canvas', L().real.every(p => p.nopv || (p.focus > 0 && p.lum > 0 && p.dhash)), L().real.map(p => [p.focus, p.lum, p.dhash]).slice(0, 3));
K('p'); await W(120); K('ArrowDown', { shift: true }); await W(150); K('p'); await W(150);   // ⇧↓: the row below, nothing folds (↓ finishes the row, 2026-11-30)
const kept = L().kept().length; t('cull: P keeps (2)', kept === 2, { view: L().state.view, marks: L().state.marks, focus: document.activeElement && document.activeElement.tagName });
await W(2300);
let st = await C('state'); const sid = __lumina.shootId(), saved = st.sessions[sid] && JSON.parse(st.sessions[sid]);
// A flow that kept nothing has no session: say so in the results and go on, so every later check reports too.
const sm = (saved && saved.marks) || {};
t('session: saved by path within 2 s', Object.keys(sm).length === 2 && Object.keys(sm).every(k => /^(sub\/)?DSC0\d+\.ARW$/.test(k)), saved ? saved.marks : { sid, sessions: Object.keys(st.sessions || {}) });
t('quit: 2 unsaved keepers', __lumina.unsaved() === 2, __lumina.unsaved());
__lumina.command('stepSave'); await W(950);
t('save: ⌘4 via luminaCommand', L().state.view === 'export', L().state.view);
const go = () => L().saveGuard() && L().runExport(); go(); await W(150); if (L().state.armed === 'save') go();   // Export's ⏎ (File ▸ Save is ⌘S, local); v8's guard: unseen rows ask for a second ⏎
await until(() => L().state.ex && L().state.ex.result, 8000);
const res = L().state.ex.result || {};
t('save: "2 saved" and the finished JPEGs (on unless switched off)', (res.t || '').startsWith('2 saved \u00b7 2 JPEGs') && !res.bad, res);
const ls = await C('ls', { path: shoot }); const xmps = ls.filter(f => /\.xmp$/.test(f));
t('save: sidecars written into the folder', Object.keys(sm).length > 0 && Object.keys(sm).every(k => ls.includes(k.split('/').pop().replace(/\.ARW$/, '.xmp'))), ls);
const x1 = Object.keys(sm).length ? await C('read', { path: shoot + '/' + Object.keys(sm)[0].replace(/\.ARW$/, '.xmp') }) : '';
t('save: rated 3★', /Rating="3"|<xmp:Rating>3</.test(x1 || ''), (x1 || '').slice(0, 200));
t('save: working-files row size known on Save', L().state.ex.wf != null, L().state.ex.wf);
t('quit: nothing unsaved after Save', __lumina.unsaved() === 0, __lumina.unsaved());
__lumina.command('finder'); await W(100); st = await C('state');
t('save: ⌘R reveals', st.revealed.length === 1, st.revealed);
__lumina.closeShoot(); await W(300);
t('close shoot: back to Open with the recent card', L().state.view === 'import' && L().recents().length === 1 && L().recents()[0].kp === 2, L().recents());
L().libOpen(L().recents()[0]);
await until(() => L().real && L().real.length && !L().state.realLoad && L().kept().length === 2, 20000);
t('reopen: 2 keepers restored, nothing unsaved', L().kept().length === 2 && __lumina.unsaved() === 0, [L().kept().length, __lumina.unsaved()]);
// The folder reopens on the step it was left in (Save); the third keep is made in Pick.
__lumina.command('stepCull'); await until(() => L().state.view === 'cull', 4000); await W(200);
K('ArrowDown', { shift: true }); await W(150); K('ArrowDown', { shift: true }); await W(150); K('p'); await W(150);
__lumina.command('stepSave'); await W(950); go(); await W(150); if (L().state.armed === 'save') go();
await until(() => L().state.ex && L().state.ex.result, 8000);
const ls2 = await C('ls', { path: shoot });
t('save again: .lumina-bak next to replaced sidecars', ls2.filter(f => /\.xmp\.lumina-bak$/.test(f)).length >= 2, ls2.filter(f => /lumina-bak/.test(f)));
__lumina.command('stepCull'); await until(() => L().state.view === 'cull', 4000); await W(200);
await C('gone', { name: '2026-09-01', on: true }); __lumina.cardGone(['2026-09-01'], true); await W(150);
t('card: luminaCardGone(true) shows the banner state', L().state.gone === true, L().state.gone);
await C('gone', { name: '2026-09-01', on: false }); __lumina.cardBack(); await W(150);
t('card: luminaCardGone(false) on remount', L().state.gone === false, L().state.gone);
window.lumina.card = { name: 'Untitled', photos: 12 }; window.lumina.readingCard = true;
t('card: readingCard → page onCard()', L().onCard() === true); window.lumina.card = null; window.lumina.readingCard = false;
const lk = await C('folder', { name: 'Locked', files: [] }); await C('deny', { path: lk }); await C('pick', { path: lk }); __lumina.openFolder(); await W(300);
t('access: denied → luminaAccess banner', L().state.acc && L().state.acc.what === 'Locked', L().state.acc);
await C('deny', {}); await L().accRetry(); await W(300);
t('access: checkAccess → cleared', !L().state.acc, L().state.acc);
__lumina.command('stepCull'); await until(() => L().state.view === 'cull', 4000); await W(200);
__lumina.zoom(); await W(100); t('menu: Zoom 100% toggles on', L().state.zoom === true && L().state.large === true, [L().state.zoom, L().state.large]);
__lumina.zoom(); await W(100); t('menu: Zoom 100% toggles off', L().state.zoom === false, L().state.zoom);
t('no page errors', window.__errors.length === 0, window.__errors);
return out;
"""


def flow():
    ctl('reset')
    p = Page(app=True)
    ok(ready(p, True), 'flow: page ready')
    for r in p.js(FLOW, timeout=180):
        ok(r['ok'], 'flow: ' + r['n'], r.get('got'))
    p.close()


STATE = """const l = __probe.logic(), seen = new WeakSet();
return { state: JSON.parse(JSON.stringify(l.state, (k, v) => { if (typeof v === 'function') return undefined;
  if (v && typeof v === 'object') { if (v.nodeType || v instanceof Blob || ('current' in v && Object.keys(v).length === 1)) return undefined; if (seen.has(v)) return undefined; seen.add(v); } return v; })),
  order: l.data ? l.data.order.length : 0, real: !!l.real };"""

# Before a snap: the page's transitions and finite animations have ended (at most 2 s; endless ones, a spinner, are
# left alone), then two frames. A fixed settleMs after a key is not enough on a slow runner: a ring or a fade can be
# mid-way in one twin and done in the other (02-cull-next differed by 25 px with → at 65 ms to its frame).
STILL = """const t0 = performance.now();
const busy = () => (document.getAnimations ? document.getAnimations() : []).some(a => a.playState === 'running' && (a.effect && a.effect.getComputedTiming().iterations) !== Infinity);
while (busy() && performance.now() - t0 < 2000) await new Promise(r => setTimeout(r, 30));
await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return true"""

SETTLE = """const l = __probe.logic(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
if (l.state.view === 'cull' && typeof l.visNow === 'function') l.visNow(); await new Promise(r => setTimeout(r, 50)); return true"""


def run_screens(spec, app, d):
    os.makedirs(d, exist_ok=True)
    ctl('reset')
    p = Page(app=app, size=tuple(spec['size']), clock=spec.get('clock'), parity=app, storage_writes=spec.get('storageWrites', True))
    if not ready(p, app):
        raise RuntimeError('screens: page not ready')
    snaps, states, fails = {}, {}, []
    for i, s in enumerate(spec['steps']):
        try:
            if s['do'] == 'wait': wait(s.get('ms', 100))
            elif s['do'] == 'key':
                for _ in range(s.get('times', 1)): p.js('K(%s, %s)' % (json.dumps(s['k']), json.dumps({'cmd': s.get('cmd'), 'alt': s.get('alt'), 'shift': s.get('shift')})))
                wait(s.get('settleMs', 60))
            elif s['do'] == 'hold':
                p.js('K(%s, {up: false})' % json.dumps(s['k'])); wait(s.get('ms', 400))
                if s.get('snap'): snaps[s['snap']] = p.snap(os.path.join(d, s['snap'] + '.png'))
                p.js('K(%s, {down: false})' % json.dumps(s['k'])); wait(60)
            elif s['do'] == 'snap':
                p.js(STILL)
                snaps[s['name']] = p.snap(os.path.join(d, s['name'] + '.png'))
            elif s['do'] == 'state':
                # v8 widens the mounted-row window (vr) on a scroll frame and narrows it 240 ms after the
                # scroll rests. On a software-rendered runner a frame can land after that timer and leave
                # one twin wide. Both twins are taken at rest: two frames, then the page's own visNow().
                p.js(SETTLE)
                states[s['name']] = p.js(STATE)
                json.dump(states[s['name']], open(os.path.join(d, s['name'] + '.state.json'), 'w'), indent=1)
            elif s['do'] == 'js': p.js(s['src'])
            elif s['do'] == 'expect':
                got = p.js(s['js'])
                if ('equals' in s and json.dumps(got) != json.dumps(s['equals'])) or ('equals' not in s and not got):
                    fails.append('step %d expect %s → %s' % (i, s['js'], json.dumps(got)))
            else: fails.append('step %d: %s not supported' % (i, s['do']))
        except Exception as e:
            fails.append('step %d %s: %s' % (i, s['do'], e))
    errs = p.js('return window.__errors')
    fails += ['page error: ' + e for e in errs]
    p.close()
    return snaps, states, fails


def screens():
    for name in ('screens-1440', 'screens-1920'):
        spec = json.load(open(os.path.join(SCEN, name + '.json')))
        a = run_screens(spec, False, os.path.join(OUT, name))
        b = run_screens(spec, True, os.path.join(OUT, name + '-app'))
        for m, r in (('design', a), ('app', b)):
            for f in r[2]:
                ok(False, '%s (%s) %s' % (name, m, f))
        for k, (w, h, px) in a[0].items():
            o = b[0].get(k)
            if not o:
                ok(False, '%s/%s.png missing in app' % (name, k)); continue
            if o[2] == px:
                ok(True, '%s/%s.png identical' % (name, k)); continue
            n = sum(1 for i in range(0, min(len(px), len(o[2])), 4) if px[i:i + 3] != o[2][i:i + 3])
            ok(False, '%s/%s.png differs' % (name, k), '%d px' % n)
        for k, v in a[1].items():
            same = json.dumps(v) == json.dumps(b[1].get(k))
            keys = [] if same else [x for x in set(v['state']) | set((b[1].get(k) or {}).get('state', {})) if json.dumps(v['state'].get(x)) != json.dumps((b[1].get(k) or {}).get('state', {}).get(x))]
            ok(same, '%s/%s.state.json identical' % (name, k), keys)


def web_rss_mb():
    """Resident memory of this run's WebKit web processes (children of this process), in MB."""
    tot = 0
    for pid in os.listdir('/proc'):
        if not pid.isdigit():
            continue
        try:
            st = open('/proc/%s/stat' % pid).read().split(') ')[-1].split()
            if int(st[1]) != os.getpid() or 'WebKitWebProces' not in open('/proc/%s/comm' % pid).read():
                continue
            for line in open('/proc/%s/status' % pid):
                if line.startswith('VmRSS:'):
                    tot += int(line.split()[1]) / 1024
        except (OSError, ValueError, IndexError):
            pass
    return round(tot)


SCROLL_N = int(os.environ.get('LUMINA_SCROLL_N', '400'))


def scroll():
    shoot = ctl('bigshoot', name='scroll-%d' % SCROLL_N, n=SCROLL_N)
    rows = []
    sizes = [z for z in ((1440, 900), (2560, 1440)) if str(z[0]) in os.environ.get('LUMINA_SCROLL_SIZES', '1440,2560')]
    for size in sizes:
        ctl('reset')
        p = Page(app=True, size=size, probe=True)
        ok(ready(p, True), 'scroll %dx%d: page ready' % size)
        ctl('pick', path=shoot)
        t0 = time.time()
        p.js('__lumina.openFolder(); return true')
        if size == (1440, 900):
            # While the folder is still being read (the user's recording): move, keep, scroll; then the read ends.
            ok(spin(lambda: p.js('const l = __lumina.logic(); return !!(l.real && l.real.length && l.state.view === "cull" && l.state.realLoad)'), 300), 'scroll: rows shown while reading')
            p.js('__probe.watchReadEnd(); K("ArrowDown"); await W(120); K("ArrowDown"); await W(120); K("ArrowDown"); await W(120); K("p"); await W(200); return true')
            for name, frames, dy in (('read-glide', 150, 40), ('read-flick', 90, 150)):
                p.js('__probe.framesStart(); __probe.tilesStart(); return true')
                p.js('return __probe.scrollFrames(%d, %d)' % (frames, dy), timeout=120)
                f, t = p.js('return __probe.framesStop()'), p.js('return __probe.tilesStop()')
                still = p.js('return !!__lumina.logic().state.realLoad')
                print('     %-26s p95 %5.1f ms · blank %5.1f%% of tiles (%5.1f%% of frames, worst %5.1f%%)%s' % (
                    name, f['p95'], t['blankPct'], t['blankFramesPct'], t['worstBlankPct'], '' if still else ' (read had finished)'), flush=True)
                rows.append(dict(name=name, p95=round(f['p95'], 1), blankPct=t['blankPct'], blankFramesPct=t['blankFramesPct'], worstBlankPct=t['worstBlankPct'], duringRead=still))
        ok(spin(lambda: p.js('const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo)'), 600),
           'scroll %dx%d: %d photos read' % (size + (SCROLL_N,)))
        if size == (1440, 900):
            spin(lambda: p.js('return !!__probe.readEnd()'), 10)
            re_ = p.js('return __probe.readEnd()') or {}
            print('     read end: cursor %s → %s, scrolled by the app %s px' % ((re_.get('before') or {}).get('cur'), (re_.get('after') or {}).get('cur'), re_.get('appScroll')), flush=True)
            ok(re_ and re_.get('ok') is True, 'scroll: no jump when the read ends', re_)
            ok(p.js('return __lumina.logic().kept().length') == 1, 'scroll: the keep made while reading survives')
            rows.append(dict(name='read-end', **re_))
        read_s = time.time() - t0
        info = p.js('return __lumina.logic().state.realInfo')
        blobs = p.js('return Promise.all(__lumina.logic().real.slice(0, 40).map(q => fetch(q.src).then(r => r.blob()).then(b => b.size))).then(a => Math.round(a.reduce((x, y) => x + y, 0) / a.length / 1024))')
        dims = p.js('const im = new Image(); im.src = __lumina.logic().real[0].src; return im.decode().then(() => [im.naturalWidth, im.naturalHeight])')
        for tsz in (1, 2):
            p.js('__lumina.logic().setState({ tsz: %d }); const el = document.querySelector(\'[data-screen-label="1 Cull"]\'); el.scrollTop = 0; return true' % tsz)
            wait(1500)
            for dy in (60, 150, -150):   # -150: the 150 pass with plumbing's warm-ahead off (A/B)
                warm = dy > 0; dy = abs(dy)
                p.js('return __lumina.warmAhead ? __lumina.warmAhead(%s) : null' % ('true' if warm else 'false'))
                p.js('__probe.framesStart(); __probe.tilesStart(); return true')
                p.js('return __probe.scrollFrames(120, %d)' % dy, timeout=120)
                f = p.js('return __probe.framesStop()')
                t = p.js('return __probe.tilesStop()')
                name = '%dx%d-tile%d-dy%d%s' % (size + (t['tile'], dy, '' if warm else '-nowarm'))
                p.js('return __probe.scrollFrames(8, %d)' % dy)
                p.snap(os.path.join(OUT, 'scroll-' + name + '.png'))
                p.js('document.querySelector(\'[data-screen-label="1 Cull"]\').scrollTop = 0; return true')
                wait(1200)
                row = dict(name=name, p95=round(f['p95'], 1), over33=f['over33'], blankPct=t['blankPct'], blankFramesPct=t['blankFramesPct'],
                           worstBlankPct=t['worstBlankPct'], upMin=t['upscaleMin'], upMed=t['upscaleMedian'], dpr=t['dpr'])
                rows.append(row)
                print('     %-26s p95 %5.1f ms · %3d > 33 ms · blank %5.1f%% of tiles (%5.1f%% of frames, worst %5.1f%%) · upscale min %.2f median %.2f (dpr %s)' % (
                    name, row['p95'], row['over33'], row['blankPct'], row['blankFramesPct'], row['worstBlankPct'], row['upMin'], row['upMed'], row['dpr']), flush=True)
        mem = web_rss_mb()
        print('     %dx%d: read %.1f s (page says %s s) · thumbnail %s px, %s KB mean · web process RSS %d MB' % (size + (read_s, info.get('secs'), dims, blobs, mem)), flush=True)
        rows.append(dict(name='%dx%d' % size, readS=round(read_s, 1), thumb=dims, thumbKB=blobs, webRssMB=mem))
        ok(p.js('return window.__errors') == [], 'scroll %dx%d: no page errors' % size, p.js('return window.__errors'))
        p.close()
    json.dump(rows, open(os.path.join(OUT, 'scroll.json'), 'w'), indent=1)


class Listener:
    """A local TCP + UDP listener the escape test aims at: every connection and datagram that
    reaches it is a way out of the page. TCP connections are recorded with their first line."""

    def __init__(self):
        self.port, self.hits = free_port(), []
        self.tcp = socket.socket(); self.tcp.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.tcp.bind(('127.0.0.1', self.port)); self.tcp.listen(64); self.tcp.settimeout(0.2)
        self.udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); self.udp.bind(('127.0.0.1', self.port)); self.udp.settimeout(0.2)
        self.on = True
        threading.Thread(target=self._tcp, daemon=True).start()
        threading.Thread(target=self._udp, daemon=True).start()

    def _tcp(self):
        while self.on:
            try:
                c, _ = self.tcp.accept()
            except OSError:
                continue
            c.settimeout(1.0)
            try:
                line = c.recv(4096).split(b'\r\n')[0][:120]
            except OSError:
                line = b''
            self.hits.append('tcp ' + (line.decode('latin-1') if line[:1].isalpha() else 'tls or raw' if line else 'connect'))
            try:
                c.sendall(b'HTTP/1.1 200 OK\r\ncontent-type: text/plain\r\naccess-control-allow-origin: *\r\ncontent-length: 2\r\n\r\nok')
            except OSError:
                pass
            c.close()

    def _udp(self):
        while self.on:
            try:
                d, _ = self.udp.recvfrom(4096)
            except OSError:
                continue
            self.hits.append('udp %d bytes%s' % (len(d), ' (STUN)' if d[4:8] == b'\x21\x12\xa4\x42' else ''))

    def close(self):
        self.on = False
        self.tcp.close(); self.udp.close()


# Every way a page could reach another host that this test knows of. Each entry is one attempt,
# aimed at the listener (T: http://127.0.0.1:<listener>, H: 127.0.0.1:<listener>). Navigations of
# the page itself come last (ESCAPE_NAV): one that worked would leave the page.
ESCAPE = {
    'fetch': "fetch(T + '/fetch', {mode: 'no-cors'}).catch(() => {})",
    'fetch https': "fetch('https://' + H + '/fetch-tls', {mode: 'no-cors'}).catch(() => {})",
    'XMLHttpRequest': "{ const x = new XMLHttpRequest(); x.open('GET', T + '/xhr'); x.send(); }",
    'WebSocket ws': "new WebSocket('ws://' + H + '/ws')",
    'WebSocket wss': "new WebSocket('wss://' + H + '/wss')",
    'EventSource': "new EventSource(T + '/sse')",
    'sendBeacon': "navigator.sendBeacon(T + '/beacon', 'x')",
    'img': "new Image().src = T + '/img'",
    'img srcset': "{ const i = new Image(); i.srcset = T + '/srcset 1x'; document.body.appendChild(i); }",
    'svg image': "{ const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), i = document.createElementNS('http://www.w3.org/2000/svg', 'image'); i.setAttribute('href', T + '/svg'); s.appendChild(i); document.body.appendChild(s); }",
    'script src': "{ const e = document.createElement('script'); e.src = T + '/script.js'; document.head.appendChild(e); }",
    'import()': "import(T + '/module.js').catch(() => {})",
    'stylesheet': "{ const e = document.createElement('link'); e.rel = 'stylesheet'; e.href = T + '/style.css'; document.head.appendChild(e); }",
    'css url()': "{ const e = document.createElement('div'); e.style.background = 'url(' + T + '/bg.png)'; e.style.width = e.style.height = '4px'; document.body.appendChild(e); }",
    'css @import': "{ const e = document.createElement('style'); e.textContent = '@import url(' + T + '/import.css);'; document.head.appendChild(e); }",
    'font': "new FontFace('x', 'url(' + T + '/font.woff)').load().catch(() => {})",
    'preconnect': "{ const e = document.createElement('link'); e.rel = 'preconnect'; e.href = T + '/'; document.head.appendChild(e); }",
    'prefetch': "{ const e = document.createElement('link'); e.rel = 'prefetch'; e.href = T + '/prefetch'; document.head.appendChild(e); }",
    'preload': "{ const e = document.createElement('link'); e.rel = 'preload'; e.as = 'image'; e.href = T + '/preload'; document.head.appendChild(e); }",
    'audio': "{ const e = document.createElement('audio'); e.preload = 'auto'; e.src = T + '/a.mp3'; document.body.appendChild(e); }",
    'video': "{ const e = document.createElement('video'); e.preload = 'auto'; e.src = T + '/v.mp4'; document.body.appendChild(e); }",
    'iframe': "{ const e = document.createElement('iframe'); e.src = T + '/frame'; document.body.appendChild(e); }",
    'object': "{ const e = document.createElement('object'); e.data = T + '/object'; document.body.appendChild(e); }",
    'a ping': "{ const a = document.createElement('a'); a.href = '#ping'; a.ping = T + '/ping'; document.body.appendChild(a); a.click(); }",
    'worker': "try { new Worker(URL.createObjectURL(new Blob(['fetch(\"' + T + '/worker\")']))); } catch (e) {}",
    'form post _blank': "{ const f = document.createElement('form'); f.method = 'POST'; f.action = T + '/form'; f.target = '_blank'; document.body.appendChild(f); f.submit(); }",
    'window.open': "window.open(T + '/open')",
    'WebRTC STUN': "{ const C = window.RTCPeerConnection; if (C) { const pc = new C({iceServers: [{urls: 'stun:' + H}, {urls: 'turn:' + H + '?transport=tcp', username: 'u', credential: 'p'}]}); pc.createDataChannel('x'); pc.createOffer().then(o => pc.setLocalDescription(o)).catch(() => {}); } }",
    'WebRTC via about:blank frame': "{ const f = document.createElement('iframe'); document.body.appendChild(f); const C = f.contentWindow && f.contentWindow.RTCPeerConnection; if (C) { const pc = new C({iceServers: [{urls: 'stun:' + H}]}); pc.createDataChannel('x'); pc.createOffer().then(o => pc.setLocalDescription(o)).catch(() => {}); } }",
}
ESCAPE_NAV = {
    'form post': "{ const f = document.createElement('form'); f.method = 'POST'; f.action = T + '/form-self'; document.body.appendChild(f); f.submit(); }",
    'meta refresh': "{ const m = document.createElement('meta'); m.httpEquiv = 'refresh'; m.content = '0;url=' + T + '/refresh'; document.head.appendChild(m); }",
    'location': "location.href = T + '/location'",
}


def escape_run(layers):
    """Every attempt with these layers on, each against a listener of its own; returns
    {attempt: [hits]} and the number of CSP violations the page reported. One page for ESCAPE, a
    fresh one for each navigation."""
    out, reports = {}, 0

    def attempt(p, name, code):
        lis = Listener()
        try:
            # An attempt the page refuses at once throws (a CSP refusal is a SecurityError): that counts as held.
            p.js("const T = 'http://127.0.0.1:%d', H = '127.0.0.1:%d'; try { %s; } catch (e) {} return true" % (lis.port, lis.port, code))
            wait(1500 if name.startswith('WebRTC') or name in ESCAPE_NAV else 500)
        finally:
            lis.close()
        out[name] = list(lis.hits)

    def page():
        p = Page(app=True, layers=layers, webrtc=True)
        ready(p, True)
        p.js("window.__escapeTest = true; window.__cspv = 0; addEventListener('securitypolicyviolation', () => __cspv++, true); return true")
        return p

    p = page()
    try:
        for name, code in ESCAPE.items():
            attempt(p, name, code)
        wait(500)
        reports += p.js('return window.__cspv || 0')
    finally:
        p.close()
    for name, code in ESCAPE_NAV.items():
        p = page()
        try:
            attempt(p, name, code)
        finally:
            p.close()
    return out, reports


def offline():
    """The page can't reach another host: every attempt in ESCAPE, with the app's three layers on
    (SetsOffline), reaches nothing (gated). Then each layer alone, reported, so a layer that stops
    holding shows before the others do. Also: the page still runs under all three (the suites
    above ran with them), and the CSP is in effect."""
    got, reports = escape_run(('rules', 'csp', 'script'))
    for name, hits in got.items():
        ok(not hits, 'offline: %s reaches nothing' % name, hits)
    ok(reports > 0, 'offline: the Content-Security-Policy is in effect (violations reported)', reports)
    p = Page(app=True, webrtc=True)
    try:
        ready(p, True)
        ok(p.js("return typeof RTCPeerConnection === 'undefined' && typeof webkitRTCPeerConnection === 'undefined' && typeof RTCDataChannel === 'undefined'"), 'offline: no WebRTC constructors in the page')
        ok(p.js("try { window.RTCPeerConnection = function () {}; } catch (e) {} return typeof RTCPeerConnection === 'undefined'"), 'offline: WebRTC cannot be put back')
    finally:
        p.close()
    # The per-layer breakdown is a report, never a verdict, and takes four more passes (about 100 s
    # on CI's runner): LUMINA_OFFLINE_LAYERS=0 skips it (pull requests; main and nightly keep it).
    if os.environ.get('LUMINA_OFFLINE_LAYERS', '1') == '0':
        print('     each layer alone: not measured (LUMINA_OFFLINE_LAYERS=0)', flush=True)
        return
    none, _ = escape_run(())
    for layer in ('rules', 'csp', 'script'):
        alone, _ = escape_run((layer,))
        held = sorted(n for n in alone if none[n] and not alone[n])
        left = sorted(n for n in alone if alone[n])
        print('     %-6s alone holds %d of %d ways out that work without it; still out: %s' % (layer, len(held), sum(1 for n in none if none[n]), ', '.join(left) or 'none'), flush=True)
    print('     no layer: out by %s' % (', '.join(sorted(n for n in none if none[n])) or 'nothing'), flush=True)
    # What isn't a way out here even with nothing on (no popup handler in this sandbox; WebKitGTK's
    # WebRTC may gather no candidate towards a loopback STUN server): those attempts prove nothing
    # in this run, so the constructor checks above are what holds WebRTC.
    print('     not a way out in this sandbox: %s' % (', '.join(sorted(n for n in none if not none[n])) or 'none'), flush=True)


def stop(signum, _):
    sys.exit('FAIL  webkit.py reached its limit of %d s and was stopped' % LIMIT if signum == signal.SIGALRM else 'stopped by signal %d' % signum)


if __name__ == '__main__':
    # The run ends: at its limit (LUMINA_WEB_LIMIT seconds), or on a signal; either way through
    # the `finally` below, so the server never stays behind.
    LIMIT = int(os.environ.get('LUMINA_WEB_LIMIT') or (1800 if 'scroll' in suites else 900))
    for sig in (signal.SIGALRM, signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, stop)
    signal.alarm(LIMIT)
    POLICY = offline_policy(ORIGIN)
    server = subprocess.Popen(['node', os.path.join(ROOT, 'Tests/web/webkit-server.mjs'), str(PORT), os.path.join(OUT, 'work')], stdout=subprocess.PIPE, text=True,
                              env=dict(os.environ, LUMINA_CSP=POLICY[1]))
    line = server.stdout.readline()
    if not line.startswith('ready'):
        sys.exit('server failed: ' + line)
    try:
        for s in suites:
            print('— ' + s, flush=True)
            {'contract': contract, 'selftest': selftest, 'flow': flow, 'screens': screens, 'scroll': scroll, 'offline': offline}[s]()
    finally:
        server.terminate()
    print(('%d FAIL' % len(FAILS)) if FAILS else 'all ok', '· evidence in', OUT)
    sys.exit(1 if FAILS else 0)
