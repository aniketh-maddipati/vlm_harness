// Injected at document start by lumina-probe. Test-only: never ships in the app.
(() => {
  const cfg = window.__probeConfig || {};
  const post = (kind, payload) => {
    try { window.webkit.messageHandlers.probe.postMessage({ kind, payload }); } catch (_) {}
  };

  // Fixed clock: wall time starts at cfg.clockBase and advances in real time, so
  // "last export HH:MM" and every Date.now() gap in the page keep their meaning.
  if (cfg.clockBase) {
    const RealDate = Date, t0 = RealDate.now(), base = cfg.clockBase;
    const now = () => base + (RealDate.now() - t0);
    class ProbeDate extends RealDate {
      constructor(...a) { if (a.length === 0) super(now()); else super(...a); }
      static now() { return now(); }
    }
    window.Date = ProbeDate;
  }

  // v8's first-run tour takes every key until it is dismissed. A scenario sees it only when it asks
  // ("tour": true, the screens); every other run starts as a returning user. Set before the page's
  // own writes are turned off below.
  try { if (cfg.tour) localStorage.removeItem('lumina-v4-toured'); else localStorage.setItem('lumina-v4-toured', '1'); } catch (_) {}
  try { if (cfg.landing) localStorage.removeItem('lumina-land-off'); else localStorage.setItem('lumina-land-off', '1'); } catch (_) {}

  // "storageWrites": false in a scenario: the page's own localStorage writes fail, as they do in
  // the app (it persists through plumbing.js instead). Screens that show the browser-only "saved"
  // label would otherwise never match their app twin.
  if (cfg.noStorageWrites) { try { Storage.prototype.setItem = function () { throw new DOMException('probe: storage writes off', 'QuotaExceededError'); }; } catch (_) {} }

  // Vendored React / Babel through support.js's own hook; page bytes stay unchanged.
  if (cfg.resources) window.__resources = Object.assign(window.__resources || {}, cfg.resources);

  // No system drags. A tile is draggable (GRAMMAR "Drop"), so a synthetic mouse drag over one makes
  // WebKit start a real drag session: macOS draws its drag image on the user's screen, writes the
  // drag pasteboard, and tracks the real pointer (not the probe's events), so the session can sit
  // open for minutes. The drag is refused before the page sees it; the page's own mouse-driven
  // drags (marquee, paint, row boundary, stack edge) are unaffected.
  window.addEventListener('dragstart', e => { e.preventDefault(); e.stopImmediatePropagation(); post('drag', { refused: (e.target && e.target.getAttribute && e.target.getAttribute('data-lumina')) || 'element' }); }, true);

  // Errors and console. Anything at error level fails the run.
  const fmt = a => a.map(x => {
    if (x instanceof Error) return x.name + ': ' + x.message + (x.stack ? '\n' + x.stack : '');
    if (typeof x === 'object') { try { return JSON.stringify(x); } catch (_) { return String(x); } }
    return String(x);
  }).join(' ');
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    const orig = console[level].bind(console);
    console[level] = (...a) => { post('console', { level, text: fmt(a) }); orig(...a); };
  }
  window.addEventListener('error', e => post('pageerror', { text: (e.error && e.error.stack) || e.message, src: e.filename, line: e.lineno }));
  window.addEventListener('unhandledrejection', e => post('pageerror', { text: 'unhandled rejection: ' + fmt([e.reason]) }));

  // Frame pacing: every rAF gap is recorded while a window is open.
  const frames = { on: false, gaps: [], last: 0 };
  const tick = t => { if (frames.on) { if (frames.last) frames.gaps.push(t - frames.last); frames.last = t; } if (tiles.on) tileSample(); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);

  // Cull tiles while scrolling, sampled every frame: how many on-screen tiles the layout expects,
  // how many show a loaded, fully faded-in thumbnail, and each shown thumbnail's upscale ratio
  // (image px per device px: < 1 means the thumbnail is magnified on screen).
  // Rows too: an on-screen row drawn at another height or place than the layout gives it (over 1 px)
  // is a row caught mid-animation, e.g. an element reused for the next row when the window moves.
  // The time axis beside the grid: a frame where it isn't at the grid's scroll (over 1 px) is the axis
  // lagging or jumping. The grid's data rebuilt while sampling (a scroll is moving) is a rebuild under
  // the reader's scroll: during a read the rows must wait for the scroll to rest.
  const tiles = { on: false, n: 0, expect: 0, blank: 0, blankFrames: 0, worst: 0, ratios: [], rows: 0, rowsOff: 0, rowFrames: 0, rowWorst: 0, axFrames: 0, axOff: 0, axWorst: 0, data: null, rebuilds: 0 };
  const cullEl = () => document.querySelector('[data-screen-label="1 Cull"]');
  const tileSample = () => {
    const l = P.logic(), el = cullEl();
    if (!l || !el || !l.layout || l.state.view !== 'cull') return;
    const L = l.layout(), top = el.scrollTop, bot = top + el.clientHeight, byId = l.data.byId;
    let expect = 0;
    for (let i = 0; i < L.cells.length; i++) {
      const y = l.cellY(i), c = L.cells[i];
      if (y == null || y + L.TH < top || y > bot) continue;
      const f = byId[c.id]; if (f && f.src && !f.nopv) expect++;
    }
    const vr = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    let ready = 0;
    for (const im of el.querySelectorAll('img')) {
      const r = im.getBoundingClientRect();
      if (r.bottom < vr.top || r.top > vr.bottom || r.width < 8) continue;
      if (!(im.complete && im.naturalWidth > 0 && parseFloat(getComputedStyle(im).opacity) > 0.99)) continue;
      ready++;
      const fit = getComputedStyle(im).objectFit, sx = r.width / im.naturalWidth, sy = r.height / im.naturalHeight;
      const s = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
      if (tiles.ratios.length < 20000) tiles.ratios.push(1 / (s * dpr));
    }
    const rowAt = {}; for (const r of L.rows) rowAt[r.r.id] = r;
    let rowsOff = 0;
    for (const d of el.querySelectorAll('[data-lumina="row"][data-row]')) {
      const r = d.getBoundingClientRect(), w = rowAt[d.getAttribute('data-row')];
      if (!w || r.bottom < vr.top || r.top > vr.bottom) continue;
      const off = Math.max(Math.abs(r.height - w.h), Math.abs(r.top - vr.top + top - w.y));
      tiles.rows++; if (off > 1) { rowsOff++; tiles.rowWorst = Math.max(tiles.rowWorst, off); }
    }
    tiles.rowsOff += rowsOff; if (rowsOff) tiles.rowFrames++;
    const ax = l.axInRef && l.axInRef.current;
    if (ax) {
      const m = /translate3d\(0(?:px)?,\s*(-?[\d.]+)px/.exec(ax.style.transform || ''), off = m ? Math.abs(+m[1] + top) : top;
      tiles.axFrames++; if (off > 1) { tiles.axOff++; tiles.axWorst = Math.max(tiles.axWorst, off); }
    }
    if (tiles.data !== l.data) { if (tiles.data) tiles.rebuilds++; tiles.data = l.data; }
    const blank = Math.max(0, expect - ready);
    tiles.n++; tiles.expect += expect; tiles.blank += blank;
    if (blank) tiles.blankFrames++;
    if (expect) tiles.worst = Math.max(tiles.worst, blank / expect);
  };

  const fiberKey = el => Object.keys(el).find(k => k.startsWith('__reactFiber$'));
  const P = {
    // The DC host whose logic is the page's Component (has onKey + state.view).
    host() {
      const roots = document.querySelectorAll('[data-screen-label], body *');
      for (const el of roots) {
        const k = fiberKey(el); if (!k) continue;
        for (let f = el[k]; f; f = f.return) {
          const sn = f.stateNode;
          if (sn && sn.logic && typeof sn.logic.onKey === 'function' && sn.logic.state && 'view' in sn.logic.state) return sn;
        }
      }
      return null;
    },
    logic() { const h = P.host(); return h && h.logic; },
    ready() { const l = P.logic(); return !!(l && l.data && document.querySelector('[data-screen-label]') && (!window.__lumina || (window.__lumina.ready && window.__lumina.ready()))); },
    // JSON-safe copy of the page state: functions, DOM nodes and refs dropped.
    state() {
      const h = P.host(); if (!h) return null;
      const l = h.logic, seen = new WeakSet();
      const clean = JSON.parse(JSON.stringify(l.state, (k, v) => {
        if (typeof v === 'function') return undefined;
        if (v && typeof v === 'object') {
          if (v.nodeType || v instanceof Blob || ('current' in v && Object.keys(v).length === 1)) return undefined;
          if (seen.has(v)) return undefined; seen.add(v);
        }
        return v;
      }));
      return { state: clean, hostError: h.state && h.state.__err || null, order: l.data ? l.data.order.length : 0, real: !!l.real };
    },
    // Rects to ignore in pixel diffs: every <img> and every element painting a url() background.
    masks() {
      const out = [];
      for (const el of document.querySelectorAll('*')) {
        const isImg = el.tagName === 'IMG' || el.tagName === 'CANVAS' || el.tagName === 'VIDEO';
        const bg = !isImg && getComputedStyle(el).backgroundImage;
        if (!isImg && !(bg && bg.includes('url('))) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
      }
      return out;
    },
    rect(sel) { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; },
    // Invariants that must hold after every action. A violation is a bug even if nothing crashed.
    invariants() {
      const v = [], h = P.host();
      if (!h) return ['page host missing'];
      if (h.state && h.state.__err) v.push('render error: ' + h.state.__err);
      const l = h.logic, s = l.state, d = l.data;
      if (!d) return v.concat('no data');
      const views = ['import', 'cull', 'edit', 'narrow', 'write', 'export'];
      if (!views.includes(s.view)) v.push('unknown view ' + s.view);
      if (s.cur != null && !d.byId[s.cur]) v.push('cur not in shoot: ' + s.cur);
      for (const map of ['marks', 'final', 'auto', 'rA', 'rO', 'sel']) {
        for (const id of Object.keys(s[map] || {})) if (!d.byId[id]) { v.push(map + ' has unknown id ' + id); break; }
      }
      for (const [id, m] of Object.entries(s.marks || {})) if (m !== 'keep' && m !== 'out' && m !== null) { v.push('bad mark ' + id + '=' + m); break; }
      if (!Array.isArray(s.undo)) v.push('undo is not a list');
      if (d.order.length !== new Set(d.order).size) v.push('duplicate ids in order');
      if (window.__lumina && window.__lumina.inspect) return P.appInvariants(v);
      return v;
    },
    // App mode: the page's state surface (__lumina.inspect) and the Mac's reader must agree.
    async appInvariants(v) {
      const i = window.__lumina.inspect();
      if (i.real) {
        if (i.lgHeld) v.push(i.lgHeld + ' large previews held by the page (must be lumina:// URLs)');
        if (i.zsrcOff) v.push(i.zsrcOff + ' photos zoom a different image than their large view');
        if (i.srcNotBlob) v.push(i.srcNotBlob + ' grid thumbnails not held by the page');
        if (i.dupPaths) v.push(i.dupPaths + ' photos share a file path');
        if (i.order !== i.real) v.push('shoot has ' + i.order + ' photos but ' + i.real + ' were read');
      }
      if (i.reading) {
        const r = i.reading;
        if (r.done < 0 || r.done > r.total) v.push('read progress ' + r.done + ' / ' + r.total);
        if (i.realLoad && i.realLoad.total !== r.total) v.push('page shows ' + i.realLoad.total + ' to read, the listing has ' + r.total);
      }
      const lr = i.lastRead, info = i.realInfo;
      if (!i.reading && lr && info && info.name === lr.name && lr.read) {
        if (info.n !== lr.read) v.push('page says ' + info.n + ' photos, the read kept ' + lr.read);
        if (info.n + info.bad !== lr.total) v.push(info.n + ' read + ' + info.bad + ' unreadable ≠ ' + lr.total + ' listed');
        if (lr.stopped && !lr.read) v.push('stopped read left photos behind');
      }
      if (lr && window.lumina.read && window.lumina.read.total !== lr.total) v.push('lumina.read disagrees with the last read');
      const n = await window.__lumina.nativeStats();
      if (n) {
        if (n.opensAfterGone) v.push(n.opensAfterGone + ' files opened after their card was pulled');
        if (n.maxInFlight > n.workers + 2) v.push(n.maxInFlight + ' reads at once (limit ' + n.workers + ' + 2 prefetch)');
        if (n.largestRead > (16 << 20)) v.push('a ' + (n.largestRead >> 20) + ' MB read: ingest must never read a whole RAW');
        // The one labelled exemption: SetsSignals reads a RAW's photosites for LookSensor (w × h bytes, LookSensor.maxSites at most) when a preview has white in it. Counted apart (sensorReads), never in largestRead.
        if (n.largestSensorRead > 120000000) v.push('a ' + (n.largestSensorRead >> 20) + ' MB sensor read: more than LookSensor.maxSites');
        if (!i.reading && i.card === null && i.lastRead && n.gone.length === 0 && i.lastRead.stopped) v.push('read stopped for a pulled card, but the reader never marked it gone');
      }
      return v;
    },
    framesStart() { frames.on = true; frames.gaps = []; frames.last = 0; },
    framesStop() {
      frames.on = false; const g = frames.gaps.slice().sort((a, b) => a - b);
      const pct = p => g.length ? g[Math.min(g.length - 1, Math.floor(p * g.length))] : 0;
      return { frames: g.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: g.length ? g[g.length - 1] : 0, over33: g.filter(x => x > 33.4).length };
    },
    tilesStart() { Object.assign(tiles, { on: true, n: 0, expect: 0, blank: 0, blankFrames: 0, worst: 0, ratios: [], rows: 0, rowsOff: 0, rowFrames: 0, rowWorst: 0, axFrames: 0, axOff: 0, axWorst: 0, data: null, rebuilds: 0 }); },
    tilesStop() {
      tiles.on = false; const r = tiles.ratios.slice().sort((a, b) => a - b), q = p => r.length ? +r[Math.min(r.length - 1, Math.floor(p * r.length))].toFixed(3) : 0;
      return { samples: tiles.n, blankPct: tiles.expect ? +(100 * tiles.blank / tiles.expect).toFixed(2) : 0, blankFramesPct: tiles.n ? +(100 * tiles.blankFrames / tiles.n).toFixed(1) : 0,
        worstBlankPct: +(100 * tiles.worst).toFixed(1), rowsOffPct: tiles.rows ? +(100 * tiles.rowsOff / tiles.rows).toFixed(2) : 0,
        rowFramesPct: tiles.n ? +(100 * tiles.rowFrames / tiles.n).toFixed(1) : 0, rowWorstPx: Math.round(tiles.rowWorst),
        axisOffPct: tiles.axFrames ? +(100 * tiles.axOff / tiles.axFrames).toFixed(1) : 0, axisWorstPx: Math.round(tiles.axWorst), rebuilds: tiles.rebuilds,
        fadeOff: (() => { const el = cullEl(); return el ? Array.from(el.querySelectorAll('img')).filter(im => im.style.transition === 'none').length : 0; })(), upscaleMin: q(0), upscaleP10: q(0.1), upscaleMedian: q(0.5), dpr: window.devicePixelRatio || 1,
        tile: (() => { const l = P.logic(); if (!l || !l.layout) return 0; return l.layout().TW; })() };
    },
    // What happens when a folder read ends: the cursor's file just before and 2 s after, and how far
    // the app scrolled by itself in those 2 s (appScroll: scrolling within 400 ms of the reader's own
    // wheel, key or scrollFrames input isn't counted). Also when the reader's input came relative to
    // the end, so a read that ended before the reader did anything reads as that, not as a pass or a
    // jump. __probe.readEnd() is null until then.
    watchReadEnd() {
      const l = P.logic(), el = cullEl(), t0 = performance.now(); window.__readEnd = null; let last = null, keysBefore = 0, keysAfter = 0, endAt = 0;
      const mark = () => { window.__probeScrollT = performance.now(); };
      addEventListener('wheel', mark, { capture: true, passive: true });
      addEventListener('keydown', () => { mark(); if (endAt) keysAfter++; else keysBefore++; }, true);
      const at = () => ({ top: Math.round(el.scrollTop), cur: ((l.data.byId[l.state.cur] || {}).path) || null });
      const f = () => {
        if (l.state.realLoad) { last = at(); requestAnimationFrame(f); return; }
        endAt = performance.now(); let app = 0, prev = el.scrollTop;
        const g = () => { const now = performance.now(), d = Math.abs(el.scrollTop - prev); prev = el.scrollTop;
          if (now - (window.__probeScrollT || 0) > 400) app += d;
          if (now - endAt < 2000) requestAnimationFrame(g);
          else { const after = at(); window.__readEnd = { before: last, after, appScroll: Math.round(app), keysBefore, keysAfter,
            endedAfterMs: Math.round(endAt - t0), photos: l.real ? l.real.length : 0,
            ok: keysBefore > 0 ? !!(last && after.cur === last.cur && app < 200) : null }; } };
        g();
      };
      f(); return true;
    },
    readEnd() { return window.__readEnd || null; },
    // Keys typed faster than the page takes them (its queue runs one key per frame): `n` presses of
    // `key` `gap` ms apart, as separate presses or as one held key (`repeat`, the keyboard's auto-repeat).
    // Per frame while the keys land and settle: the frame gaps, frames where the cursor's tile is not on
    // screen in Cull, frames where the large view shows another photo than the cursor's or its large
    // preview hasn't loaded yet, how often the scroll turned back, and jumps over a viewport.
    async keySpam(o) {
      const l = P.logic(), el = cullEl(), key = o.key, n = o.n || 30, gap = o.gap || 30, code = o.code || key;
      const gaps = []; let last = 0, on = true, curOff = 0, lgLag = 0, lgBlank = 0, turns = 0, jumps = 0, lastDy = 0, lastTop = el ? el.scrollTop : 0;
      const tick = t => {
        if (!on) return; if (last) gaps.push(t - last); last = t;
        if (l.state.large) {
          const lg = document.querySelector('[data-lumina="large"]'), im = lg && lg.querySelector('[data-lumina="large-stage"] img');
          if (lg && lg.getAttribute('data-id') !== String(l.state.cur)) lgLag++;
          if (!im || !im.complete || !im.naturalWidth) lgBlank++;
        } else if (el && l.state.view === 'cull') {
          const top = el.scrollTop, dy = top - lastTop; if (dy && lastDy && Math.sign(dy) !== Math.sign(lastDy)) turns++; if (Math.abs(dy) > el.clientHeight) jumps++; if (dy) lastDy = dy; lastTop = top;
          const t0 = el.querySelector('[data-tile="' + l.state.cur + '"]'), r = t0 && t0.getBoundingClientRect(), b = el.getBoundingClientRect();
          if (!r || r.bottom < b.top || r.top > b.bottom) curOff++;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const fire = (type, rep) => dispatchEvent(new KeyboardEvent(type, { key, code, bubbles: true, repeat: rep }));
      const wait = ms => new Promise(r => setTimeout(r, ms)), L0 = l.layout(), c0 = L0.at[l.state.cur];
      if (o.repeat) { fire('keydown', false); for (let i = 1; i < n; i++) { await wait(gap); fire('keydown', true); } fire('keyup', false); }
      else for (let i = 0; i < n; i++) { fire('keydown', false); fire('keyup', false); await wait(gap); }
      const t1 = performance.now(); let settleMs = 0;
      for (;;) { const a = el ? el.scrollTop : 0; await wait(100); if ((!el || el.scrollTop === a) && !(l._kq && l._kq.length)) break; settleMs = performance.now() - t1; if (settleMs > 5000) break; }
      await wait(300); on = false;
      gaps.sort((a, b) => a - b); const q = p => gaps.length ? Math.round(gaps[Math.min(gaps.length - 1, Math.floor(p * gaps.length))]) : 0;
      return { key, n, gap, repeat: !!o.repeat, moved: Math.abs((l.layout().at[l.state.cur] || 0) - (c0 || 0)), frames: gaps.length, p50: q(0.5), p95: q(0.95), max: q(1),
        curOffscreenFrames: curOff, largeLagFrames: lgLag, largeNotLoadedFrames: lgBlank, scrollTurns: turns, jumpsOverViewport: jumps, settleMs: Math.round(settleMs) };
    },
    // Key → photo drawn (the speed bar, Tests/web/speed.mjs and speed-keys.json): `n` presses of `key`,
    // each waited out before the next (`gapMs` after it is drawn), so every press is timed alone.
    // Per press, from the keydown: `cur` the cursor moved; `first` the target's pixels are on screen
    // (the frame after: grid tile's thumbnail loaded and visible, large view on the target with its
    // embedded preview loaded, at 100 % also zoomed in); `full` the same with every animation on it
    // finished (fades, the large view's entry, the 100 % zoom). `hold`: keyup only after it is drawn
    // (Z, Space held). `at`: 'grid' | 'large' | 'zoom' says what "drawn" means.
    async keyLatency(o) {
      const l = P.logic(), el = cullEl(), n = o.n || 20, gap = o.gapMs == null ? 150 : o.gapMs, lim = o.timeoutMs || 3000, at = o.at || 'grid';
      const raf = () => new Promise(r => requestAnimationFrame(r)), wait = ms => new Promise(r => setTimeout(r, ms));
      const ev = (type) => dispatchEvent(new KeyboardEvent(type, { key: o.key, code: o.code || o.key, shiftKey: !!o.shift, bubbles: true }));
      const running = x => !!x && x.getAnimations({ subtree: true }).some(a => a.playState === 'running');
      const drawn = id => {
        const s = l.state, f = l.data.byId[id] || {};
        if (at === 'grid') {
          if (s.large || !el) return {};
          const t = el.querySelector('[data-tile="' + id + '"]'); if (!t) return {};
          const r = t.getBoundingClientRect(), b = el.getBoundingClientRect(); if (r.bottom <= b.top || r.top >= b.bottom) return {};
          const im = t.querySelector('img'); if (!im) return { first: !f.src, full: !f.src };
          const op = parseFloat(getComputedStyle(im).opacity), ok = im.complete && im.naturalWidth > 0;
          return { first: ok && op > 0.05, full: ok && op > 0.99 && !running(t) };
        }
        const lg = document.querySelector('[data-lumina="large"]'); if (!lg || lg.getAttribute('data-id') !== String(id)) return {};
        const im = lg.querySelector('[data-lumina="large-stage"] img'); if (!im) return {};
        const want = f.lg || f.src || '', ok = im.complete && im.naturalWidth > 0 && (!want || im.src === want || im.getAttribute('src') === want);
        const z = at !== 'zoom' || (s.zoom && (s.zl || 1) > 1);
        const view = lg.querySelector('[data-lumina="large-view"]'), own = lg.getAnimations().some(a => a.playState === 'running');   // the photo and the view's entry, not the nav's dots
        return { first: ok && z, full: ok && z && !own && !running(view), px: ok ? [im.naturalWidth, Math.round(im.getBoundingClientRect().width * (window.devicePixelRatio || 1))] : null };
      };
      const out = [];
      for (let i = 0; i < n; i++) {
        const before = l.state.cur, t0 = performance.now(); let tc = null, tf = null, tF = null, px = null;
        ev('keydown'); if (!o.hold) ev('keyup');
        for (;;) {
          const t = await raf();
          if (tc == null && l.state.cur !== before) tc = t;
          const d = drawn(l.state.cur);
          if (d.first && tf == null) tf = (await raf()) - t0;   // on screen: the frame after the DOM had it
          if (d.full) { tF = (await raf()) - t0; px = d.px || null; break; }
          if (t - t0 > lim) break;
        }
        if (o.hold) ev('keyup');
        out.push({ moved: l.state.cur !== before || !!o.hold, cur: tc == null ? null : +(tc - t0).toFixed(1), first: tf == null ? null : +tf.toFixed(1), full: tF == null ? null : +tF.toFixed(1), px });
        if (o.after) { for (const k of o.after) { dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true })); dispatchEvent(new KeyboardEvent('keyup', { key: k, code: k, bubbles: true })); await wait(60); } }
        await wait(gap);
      }
      const q = (k) => { const a = out.map(x => x[k]).filter(x => x != null).sort((x, y) => x - y), p = f => a.length ? a[Math.min(a.length - 1, Math.floor(f * a.length))] : null; return { p50: p(0.5), p95: p(0.95), max: a.length ? a[a.length - 1] : null }; };
      return { key: o.key, shift: !!o.shift, at, n, timeouts: out.filter(x => x.full == null).length, stuck: out.filter(x => !x.moved).length, first: q('first'), full: q('full'), cur: q('cur'), px: (out.find(x => x.px) || {}).px || null, presses: out };
    },
    // Scroll Cull by `dy` CSS px per frame for `frames` frames (sandboxes without native wheel events).
    async scrollFrames(frames, dy) {
      const el = cullEl(); if (!el) return false;
      for (let i = 0; i < frames; i++) { el.scrollTop += dy; window.__probeScrollT = performance.now(); await new Promise(r => requestAnimationFrame(r)); }
      return true;
    },
  };
  window.__probe = P;
  post('boot', { href: location.href });
})();
