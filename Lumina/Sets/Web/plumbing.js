// Lumina app plumbing. Injected at document start into the design's page, which ships byte-identical.
// This file is the only place the app differs from the prototype: it swaps the page's browser I/O
// (openFolder / onDir / writeInto keep their names, only the insides change) for calls to the native
// bridge, and provides `window.lumina`, the page's data contract. Layout, styles, copy and keys are
// untouched: plumbing supplies behaviour and data, never UI.
(() => {
  // A Debug build holds Skim in the same window (the Photos / Video switch): plumbing is Pick's alone.
  if (/Lumina Skim /.test(decodeURIComponent(location.pathname))) return;
  const cfg = Object.assign({}, window.__luminaConfig || {});
  const native = (op, args) => window.webkit.messageHandlers.lumina.postMessage(Object.assign({ op }, args || {}));
  // The ask line's model (askModel, Debug): one answer per exact request (system, user, rewrite or plan) for 60 s, the newest
  // sixteen kept, so the read-ahead at the typing rest (askTyping) and ⏎'s own call share one request; no answer is not kept.
  const amLMs = new Map(), amLM = body => {
    const k = (body.plan ? 'P' : 'R') + body.system + '\u0000' + body.user, hit = amLMs.get(k);
    if (hit && Date.now() - hit.t < 60000) return hit.p;
    const p = Promise.resolve(native('askModel', body)).then(r => { if (!r || typeof r !== 'object') amLMs.delete(k); return r; }, e => { amLMs.delete(k); throw e; });
    amLMs.set(k, { p, t: Date.now() }); while (amLMs.size > 16) amLMs.delete(amLMs.keys().next().value);
    return p;
  };
  // The page's notices (CHANGES-v0.04 A4): its own words for a folder too big to be a shoot, a sidecar
  // the Mac did not read, a session the Mac refused.
  // Result reasons are the page's REASON keys (CHANGES-v0.04 D1/D2, PARITY-v0.05 §4). The Mac's
  // other words fold into the nearest one; 'on the card' stays (the page's Save guard comes first).
  const REASONS = ['changed on disk', 'unreadable', 'name too long', 'locked', 'read-only', 'missing', 'disk full', 'failed', 'on the card', 'read-only Downloads'];
  const reasons = r => {
    if (r && Array.isArray(r.errors)) r.errors.forEach(e => { if (e && !REASONS.includes(e.reason)) e.reason = e.reason === 'over 1 MB' ? 'unreadable' : 'failed'; });
    return r;
  };
  const notice = (kind, info) => { try { return typeof window.luminaNotice === 'function' ? window.luminaNotice(kind, info || {}) : false; } catch (_) { return false; } };

  // Settings (MENUS.md): stored per user by the Mac (UserDefaults). The page reads 'lumina-prefs' from
  // localStorage when it starts and hands every change to lumina.setPrefs. The web view's storage is
  // not persistent, so seed it before the page's constructor runs.
  // Edit's first-run card remembers dismissal in its own key, which dies with the web view, so the
  // card returned on every launch (and on every dev reload). The Mac keeps that in the same prefs
  // object, under `editIntro`. It is not part of what the page reads: Sets keeps every key it stored
  // and would hand `editIntro` back as one of its own. A later setPrefs is the page's object only,
  // so the flag is merged on the way to the Mac or the next launch loses it.
  // Open's tour is the same: its key ('lumina-v4-toured') died with the web view, so the tour returned on every
  // launch. The Mac keeps it under `toured`.
  const SEEN = { 'lumina.edit.intro.v1': 'editIntro', 'lumina-v4-toured': 'toured' };
  const seen = {}; for (const k in SEEN) seen[SEEN[k]] = !!(cfg.prefs && cfg.prefs[SEEN[k]]);
  // Counts the page keeps the same way: the ask line's steps applied ('lumina-ask-uses', which sets how much of the line
  // it shows) went back to 0 on every launch. The Mac keeps it under `askUses`.
  const COUNT = { 'lumina-ask-uses': 'askUses' };
  const counts = {}; for (const k in COUNT) { const v = cfg.prefs && cfg.prefs[COUNT[k]]; if (typeof v === 'number' && isFinite(v) && v >= 0) counts[COUNT[k]] = Math.floor(v); }
  const pagePrefs = p => { const o = Object.assign({}, p && typeof p === 'object' ? p : {}); for (const k in SEEN) delete o[SEEN[k]]; for (const k in COUNT) delete o[COUNT[k]]; return o; };
  const prefsForMac = p => { const o = pagePrefs(p); for (const f in seen) if (seen[f]) o[f] = true; for (const f in counts) o[f] = counts[f]; return o; };
  const livePrefs = () => { try { const p = current && current.state && current.state.prefs; if (p && typeof p === 'object') return p; } catch (_) {} try { return JSON.parse(localStorage.getItem('lumina-prefs') || '{}'); } catch (_) { return {}; } };
  const remember = f => { if (seen[f]) return; seen[f] = true; try { native('setPrefs', { prefs: prefsForMac(livePrefs()) }); } catch (_) {} };
  const count = (f, v) => { const n = Math.floor(+v); if (!isFinite(n) || n < 0 || counts[f] === n) return; counts[f] = n; try { native('setPrefs', { prefs: prefsForMac(livePrefs()) }); } catch (_) {} };
  if (cfg.prefs && typeof cfg.prefs === 'object') { try { localStorage.setItem('lumina-prefs', JSON.stringify(pagePrefs(cfg.prefs))); } catch (_) {} }
  // The ask log's "applied" (below): the page counts an ask's steps applied in 'lumina-ask-uses'; set once the log is made.
  let askApplied = null;
  try {
    const rawSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { rawSet.call(this, k, v); if (this === localStorage && SEEN[k] && v) remember(SEEN[k]); if (this === localStorage && COUNT[k]) count(COUNT[k], v); if (this === localStorage && k === 'lumina-ask-uses' && askApplied) { try { askApplied(); } catch (_) {} } };
  } catch (_) {}
  for (const k in SEEN) if (seen[SEEN[k]]) { try { localStorage.setItem(k, '1'); } catch (_) {} }
  for (const k in COUNT) if (COUNT[k] in counts) { try { localStorage.setItem(k, String(counts[COUNT[k]])); } catch (_) {} }

  const b64 = u8 => {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  };

  // Native ingest (the page's onDir + readOne, read by the Mac). The listing arrives first; each ARW
  // then gives a 256 KB head that LuminaCore.parseHead reads, and its embedded preview, read by byte
  // range, which the page's own steps turn, resize and measure exactly as in the prototype. The page
  // keeps only a lumina:// URL for the large view (the Mac caches around the cursor). Same origin,
  // so canvases stay clean.
  class Gone extends Error {}
  // encodeURIComponent, not URLSearchParams (which writes a space as '+'): a space is %20 and a real
  // '+' is %2B, so a folder named "Shoot 2026" reads (SetsSchemeHandler.query; previewOf below reads it back).
  const query = q => Object.keys(q).filter(k => q[k] != null).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(q[k])).join('&');
  const media = (kind, q) => new URL('/media/' + kind + '?' + query(q), location.href).href;
  const get = async url => {
    const r = await fetch(url);
    if (r.status === 410) throw new Gone('card removed');
    if (!r.ok) throw new Error((await r.text()) || 'HTTP ' + r.status);
    return r;
  };
  const previewOf = lg => {
    try { const u = new URL(lg); return u.pathname === '/media/preview' ? Object.fromEntries(u.searchParams) : null; } catch (_) { return null; }
  };
  // Grid thumbnail made by the Mac (/media/thumb, SetsIngest.thumb: covers 720 × 480, never upscaled,
  // JPEG 0.9, off the page's thread). The in-page fallback is gridThumb, below. `small`: the 360 × 240 tier
  // (SetsIngest.thumbBoxSmall) small tiles show, a quarter of the pixels to decode. Native only: made in the
  // page's workers it held more memory than it saved (Chromium, 2,000 photos at dpr 2, 2026-12-03).
  const nativeTile = (pq, small) => get(media('thumb', small ? Object.assign({}, pq, { w: 360 }) : pq)).then(r => r.blob()).catch(() => null);
  const SMALL_W = 360;
  // Stands in for the File the page keeps per photo: the same name and relative path, no bytes.
  const fileRef = rel => ({ name: rel.split('/').pop(), webkitRelativePath: rel, __luminaRel: rel });
  let reading = null, lastRead = null;
  // Open's tiles (ruled 2026-11-30): `lastL` is what the open shoot was listed as (a source added to it is read
  // as one listing with it); `stayOpen` keeps the step where it is while a tile's folder is read.
  // `cardIn`: the card is one of the open shoot's sources (lumina.cardInShoot, for Open's Card tile).
  let lastL = null, stayOpen = false, joinSource = null, dropSeveral = null, cardIn = false;
  // Import's tiles that the open shoot was opened from (their ids): the same ones again go back to it as it was.
  let shelfSet = null, shelfOpen = null, shelfAir = new Set();   // shelfAir: the AirDropped photos the open shoot has
  // AirDrop into Photos: the Mac names RAWs that arrived (set in patch, below; __lumina.phoneAirdrop calls it),
  // and the id of the shoot of arrivals, while it is the open one (lumina.airdropShoot).
  let phoneAirdropTell = null, phoneAirdropShoot = null, phoneAirdropSay = null;
  // The iPhone on the cable (Debug builds): its quiet line in the key bar, and the photos taken just now that the Mac copied into
  // the open shoot's iPhone/ folder (a listing that joins the shoot). Set in patch, below.
  let phoneSay = null, phoneJoin = null;
  // realInfo arrives when the read ends. Until then the folder name is on the read itself, so a
  // photo opened in Edit mid-read still has a path the canvas can find.
  const shootName = l => (l && l.state.realInfo && l.state.realInfo.name) || (reading && reading.name) || '';
  // Where each photo's embedded preview is, by path, as the native read found it: what the Mac
  // measures for lumina.near. Photos the page read by itself (a dragged-in folder) have none.
  const previewAt = new Map();

  // Everything below leans on these page members. A design sync that renames one shows up here (and
  // in the probe's plumbing-contract scenario) instead of as a silent break.
  const REQUIRED = ['onKey', 'setState', 'setView', 'say', 'undo', 'openFolder', 'onDir', 'readOne', 'intake', 'notesFor',
    'writeInto', 'runExport', 'impStart', 'impSet', 'libOpen', 'build', 'forget', 'kept', 'undec', 'land', 'xmpFor', 'reveal',
    'scrollAnchor', 'bridgeEmit', 'reshift', 'editShoot'];
  const GLOBALS = { 'LuminaCore.parseHead': () => window.LuminaCore && LuminaCore.parseHead, 'LuminaCore.measure': () => window.LuminaCore && LuminaCore.measure,
    'LuminaCore.hasDevelop': () => window.LuminaCore && LuminaCore.hasDevelop, 'LuminaCore.buildShoot': () => window.LuminaCore && LuminaCore.buildShoot,
    'LuminaCore.phoneOf': () => window.LuminaCore && LuminaCore.phoneOf, 'LuminaCore.assemblePreview': () => window.LuminaCore && LuminaCore.assemblePreview,
    'LuminaV4.fmt.base': () => window.LuminaV4 && LuminaV4.fmt && LuminaV4.fmt.base };
  // Set by the page when it mounts (MENUS.md, SAFETY.md 3 and 5).
  const HOOKS = ['luminaCommand', 'luminaCardGone', 'luminaAccess', 'luminaState', 'luminaStep', 'luminaOpening', 'luminaNotice'];
  const missing = logic => REQUIRED.filter(k => typeof logic[k] !== 'function').concat(
    logic.constructor && Array.isArray(logic.constructor.SHOOTS) ? [] : ['static SHOOTS'],
    logic.constructor && typeof logic.constructor.clean === 'function' ? [] : ['static clean'],
    Object.keys(GLOBALS).filter(k => typeof GLOBALS[k]() !== 'function'),
    HOOKS.filter(k => typeof window[k] !== 'function').map(k => 'window.' + k));
  // The native read (below) repeats the page's onDir and readOne step for step. When a design sync
  // changes either, the contract check reports it so the repeat gets reviewed; the app keeps working.
  const ONDIR = 3096754345;   // readOne carries the colours (col, measure's hue shares + warmth); the native read does the same
  const fnv = t => { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; };
  const readHash = logic => {
    const proto = logic && Object.getPrototypeOf(logic);
    return proto && typeof proto.onDir === 'function' && typeof proto.readOne === 'function' ? fnv(proto.onDir.toString() + '\n' + proto.readOne.toString()) : 0;
  };
  const drift = logic => { const h = readHash(logic); return h === ONDIR ? [] : ['onDir/readOne changed (fnv ' + h + '): review the native read in plumbing.js'] };

  // Decisions saved per shoot (SAFETY.md 2), keyed by file path so they survive files being added.
  // (The Edit canvas API, `window.lumina.edit`, is further down; `edit` is hoisted for the loops above.)
  // Rows seen are keyed by row id; the stack regions for Z by stack. `saved` is the keeper list of
  // the last successful Save, so Quit knows whether keepers are unsaved. The Edit step's look
  // strings (roadmap "Rendering contract") live here too: `look` per photo, by path, and `rowLook`
  // per row, by row id like `seen`. Never in XMP: the sidecars the page builds carry ratings and colour labels only (`stars`, `labels`).
  // Select-in culling: rows marked done (`done`, by the row's first photo), the target (`aim`) and a row's
  // chosen order (`ord`: { by, ids } under the row's first photo, every id saved as its path).
  const BY_ID = ['marks', 'flags', 'stars', 'labels', 'cuts', 'look', 'done', 'rmd'];   // rmd: the Removed dock (what R took out, id → when)
  const SCALAR = ['seen', 'tsz', 'regions', 'lastEx', 'rowLook', 'aim'];
  let shootId = null, lastSaved = '', base = null, savedKeepers = null, cardPulledWhileReading = false, sessionRefused = null;
  // Path inside the opened folder ("sub/DSC00001.ARW"): stable across reopen and new files.
  const keyOf = p => { const r = (p && p.fileObj && p.fileObj.webkitRelativePath) || (p && p.path) || ''; return r ? r.split('/').slice(1).join('/') : (p && p.file) || ''; };
  const pathOf = (logic, id) => keyOf(logic.data && logic.data.byId[id]);
  const keepersOf = logic => logic.kept().map(id => pathOf(logic, id)).sort().join('\n');
  // Edit's own store (looks, tags, keep, done, versions, per photo or per row) lives in the page's localStorage ('lumina-edit.<shoot>'),
  // which the app's web view does not keep past a relaunch. It rides the session by path, a row's key as 'g:' + its first photo's path,
  // and comes back into the page's store on reopen when the page has none (Sort's edited tiles and Edit both read it there).
  const EDIT_BY = ['looks', 'tags', 'keep', 'done', 'vers'];
  const editSnap = logic => {
    let st = null; try { st = typeof logic.editKey === 'function' ? JSON.parse(localStorage.getItem(logic.editKey()) || 'null') : null; } catch (_) { st = null; }
    if (!st || typeof st !== 'object') return (base && base.edit) || undefined;
    const B = logic.data.byId, G = logic.data.G || {}, pk = k => B[k] ? keyOf(B[k]) : G[k] && G[k].frames && G[k].frames[0] && B[G[k].frames[0].id] ? 'g:' + keyOf(B[G[k].frames[0].id]) : null;
    const out = {}; for (const f of EDIT_BY) if (st[f] && typeof st[f] === 'object') { const o = {}; for (const [k, v] of Object.entries(st[f])) { const p = pk(k); if (p) o[p] = v; } out[f] = o; }
    if (st.cur) { const p = pk(st.cur); if (p) out.cur = p; }
    return out;
  };
  const editRestore = (logic, saved) => {
    if (!saved || typeof saved !== 'object' || typeof logic.editKey !== 'function') return;
    try {
      const key = logic.editKey(); if (!key || localStorage.getItem(key)) return;
      const B = logic.data.byId, idOf = {}; for (const [id, p] of Object.entries(B)) idOf[keyOf(p)] = id;
      const ik = p => { if (p.startsWith('g:')) { const id = idOf[p.slice(2)]; return id && B[id] ? (B[id].gid || id) : null; } return idOf[p] || null; };
      const st = {}; let n = 0;
      for (const f of EDIT_BY) if (saved[f] && typeof saved[f] === 'object') { const o = {}; for (const [p, v] of Object.entries(saved[f])) { const k = ik(p); if (k) { o[k] = v; n++; } } st[f] = o; }
      if (!n) return;
      if (saved.cur) { const k = ik(saved.cur); if (k) st.cur = k; }
      localStorage.setItem(key, JSON.stringify(st));
      if (typeof logic.loadEdited === 'function') logic.loadEdited();
    } catch (_) {}
  };
  const snapshot = logic => {
    const s = logic.state, out = { v: 2, cur: pathOf(logic, s.cur) || null, saved: savedKeepers };
    const here = new Set(Object.values(logic.data.byId).map(keyOf));
    for (const k of BY_ID) {
      // Decisions for files not read this time (card pulled mid-read, file moved away) are kept.
      const m = {}; for (const [p, v] of Object.entries((base && base[k]) || {})) if (!here.has(p)) m[p] = v;
      for (const [id, v] of Object.entries(s[k] || {})) { const p = pathOf(logic, id); if (p) m[p] = v; }
      out[k] = m;
    }
    for (const k of SCALAR) if (s[k] !== undefined) out[k] = s[k];
    const ord = {}; for (const [p, v] of Object.entries((base && base.ord) || {})) if (!here.has(p)) ord[p] = v;
    for (const [id, v] of Object.entries(s.ord || {})) { const p = pathOf(logic, id); if (p && v && Array.isArray(v.ids)) ord[p] = { by: v.by, ids: v.ids.map(i => pathOf(logic, i)).filter(Boolean) }; }
    out.ord = ord;
    // Shift Capture Time (CHANGES-v0.04 B2): the page's shifts, by photo path, kept with the session only.
    out.shifts = logic._shifts || [];
    const es = editSnap(logic); if (es) out.edit = es;
    return out;
  };
  // The Photos / Video switch (Debug): where Pick was, kept in this window's sessionStorage (both pages share the lumina:// origin)
  // when the switch closes the shoot (closeShoot({ keepView: true })), and put back once that shoot is read again on the way back:
  // the step, the photo, the large view and the open stack, the tile size and the grid's scroll. Paths, not ids: ids are rebuilt.
  const SWITCH_KEY = 'lumina-switch-view';
  const viewOf = logic => {
    const s = logic.state, el = logic.scrollRef && logic.scrollRef.current, g = s.open && logic.data.G[s.open];
    return { id: shootId, view: s.view === 'import' ? 'import' : s.view, cur: pathOf(logic, s.cur) || null, large: !!s.large,
      open: g ? pathOf(logic, g.frames[0].id) : null, tsz: s.tsz, top: el ? el.scrollTop : 0, at: Date.now() };
  };
  const switchKept = () => { try { return JSON.parse(sessionStorage.getItem(SWITCH_KEY) || 'null'); } catch (_) { return null; } };
  let switchBack = 'idle';   // 'waiting' while a kept view waits for its shoot; 'done' once put back (SetsWindowController polls it)
  const putBack = (logic, k) => {
    try { sessionStorage.removeItem(SWITCH_KEY); } catch (_) {}
    const idOf = {}; for (const [id, p] of Object.entries(logic.data.byId)) idOf[keyOf(p)] = id;
    const cur = k.cur && idOf[k.cur], open = k.open && idOf[k.open], gid = open && logic.data.byId[open] && logic.data.byId[open].gid;
    const st = {}; if (cur) st.cur = cur; if (k.tsz != null) st.tsz = k.tsz;
    logic.setState(st, () => {
      if (logic.state.view !== k.view) logic.setView(k.view, true);
      if (k.view !== 'cull') { switchBack = 'done'; return; }
      const more = {}; if (gid && logic.data.G[gid] && logic.data.G[gid].kind !== 'single') more.open = gid; if (k.large && cur) more.large = true;
      logic.setState(more, () => requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = logic.scrollRef && logic.scrollRef.current; if (el && k.top != null) el.scrollTop = k.top;
        switchBack = 'done';
      })));
    });
  };
  // For the Open screen's recent cards: the same numbers the prototype's persist() keeps.
  const summary = logic => ({ n: logic.data.order.length, dec: logic.data.order.filter(id => !logic.undec(id)).length,
    kp: logic.kept().length, last: LuminaV4.fmt.base((logic.data.byId[logic.state.cur] || {}).file) || '' });
  // `live`: the reader moved or decided while the folder was being read. Those decisions win over
  // the saved ones and the cursor stays where it is (nothing jumps when the read ends).
  const restore = (logic, saved, live) => {
    base = saved; savedKeepers = typeof saved.saved === 'string' ? saved.saved : null;
    // The shoot's capture-time shifts come first: rows, stacks and ids are built from the shifted times.
    // The page's reshift remaps what was decided during the read; without one, a plain rebuild.
    if (Array.isArray(saved.shifts) && saved.shifts.length) {
      if (live && typeof logic.reshift === 'function') logic.reshift(saved.shifts);
      else { logic._shifts = saved.shifts; logic.data = logic.build(logic.state.cuts || {}); }
    }
    const idOf = {}; for (const [id, p] of Object.entries(logic.data.byId)) idOf[keyOf(p)] = id;
    const st = {};
    for (const k of BY_ID) { const m = {}; for (const [p, v] of Object.entries(saved[k] || {})) if (idOf[p]) m[idOf[p]] = v; st[k] = live ? Object.assign(m, logic.state[k] || {}) : m; }
    st.marks = logic.constructor.clean(st.marks);
    for (const k of SCALAR) if (saved[k] !== undefined) st[k] = saved[k];
    // A row's order comes back only for the photos read this time; an order set during this read wins.
    const ord = {}; for (const [p, v] of Object.entries(saved.ord || {})) { const ids = idOf[p] && v && Array.isArray(v.ids) ? v.ids.map(q => idOf[q]).filter(Boolean) : []; if (ids.length) ord[idOf[p]] = { by: v.by, ids }; }
    st.ord = live ? Object.assign(ord, logic.state.ord || {}) : ord;
    if (Object.keys(st.cuts || {}).length) logic.data = logic.build(st.cuts);
    const cur = saved.cur && idOf[saved.cur];
    if (cur && logic.data.byId[cur] && !live) st.cur = cur;
    logic.setState(st);
    editRestore(logic, saved.edit);
  };
  // Session writes debounce at 500 ms after the last Edit change (addendum §6): a slider drag
  // never writes mid-drag; the look lands half a second after the thumb stops.
  const SAVE_DEBOUNCE = 500;
  let lastChange = 0, saveTimer = 0;
  const saveNow = force => {
    const l = current;
    if (!(l && l.real && shootId && !reading && !l.state.realLoad)) return;
    if (!force && performance.now() - lastChange < SAVE_DEBOUNCE) { scheduleSave(); return; }
    const json = JSON.stringify(snapshot(l));
    if (json !== lastSaved) {
      lastSaved = json; base = JSON.parse(json);
      // A session over the Mac's limit (threat model T5) is refused: the page says so once per shoot
      // (luminaNotice 'sessionBig'). Other failures stay as before (not shown). A write changes the
      // working files' size: pushed to the storage meter (BRIDGE-v0.03 §7, luminaWorkingFiles).
      const id = shootId;
      Promise.resolve(native('saveSession', { id, json, summary: summary(l) })).then(() => {
        if (cfg.parity || typeof window.luminaWorkingFiles !== 'function' || shootId !== id) return;
        return native('workingFiles', { id }).then(b => { if (b != null && shootId === id) window.luminaWorkingFiles(b); }, () => {});
      }).catch(err => {
        if (!/too big/.test(String((err && err.message) || err))) throw err;
        if (sessionRefused !== id) { sessionRefused = id; notice('sessionBig', {}); }
      });
    }
  };
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = 0; saveNow(); }, Math.max(1, SAVE_DEBOUNCE - (performance.now() - lastChange) + 1));
  };
  // Every 2 s and on every view change (SAFETY.md 2). A decision (keep, drop, flag, star, cut, a row
  // seen) is saved on the next 150 ms tick, not the next 2 s one: the page's process can be gone
  // within a second of a key. The page replaces these objects on every change, so identity tells.
  const DECISIONS = ['marks', 'flags', 'stars', 'labels', 'cuts', 'seen', 'done', 'ord', 'aim', 'rmd'];
  let lastView = null, lastDecided = null, lastDecisions = [];
  const decided = l => {
    if (!(l && l.real && shootId)) { lastDecided = null; return false; }
    const now = DECISIONS.map(k => l.state[k]), same = lastDecided === shootId && now.every((v, i) => v === lastDecisions[i]);
    const first = lastDecided !== shootId;
    lastDecided = shootId; lastDecisions = now;
    return !same && !first;
  };
  // The window going to the background is the last moment timers run at full rate: save then,
  // without waiting for a slider's debounce.
  const saveLeaving = () => { try { saveNow(true); } catch (_) {} };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveLeaving(); });
  window.addEventListener('blur', saveLeaving);
  // A reload (the web view's menu, a hot reload that didn't get there first) tears the page down
  // without Edit unmounting: the Metal view would stay where it was, over whatever opens next.
  window.addEventListener('pagehide', () => { saveLeaving(); try { if (edit.state().visible) edit.layout(null, false); } catch (_) {} });
  const saveLoop = () => {
    try { saveNow(); } finally { setTimeout(saveLoop, 2000); }
  };
  const viewLoop = () => {
    try {
      const l = current, v = l && l.state.view;
      if (decided(l)) saveNow();
      if (v !== lastView) {
        lastView = v; saveNow();
        // The Edit canvas overlay shows only while Edit is the active step.
        // (Edit v22 sends canvasRect(null) itself when it unmounts; this covers a page that doesn't.)
        if (v !== 'edit' && edit.state().visible && !edit.state().force) { edit.layout(null, false); watchHoles(false); }
      }
    } finally { setTimeout(viewLoop, 150); }
  };

  // The ask line's words (lumina.askWords): Vision's labels tags() has answered in this shoot, the fixes found, and the words the
  // grammar knows, from LuminaAsk's own lists (its WORDS: every scope, verb and canvas word, without the words that only join).
  const seenLabels = new Set(), askFixes = new Map();
  // the state card's words: how many photos each Vision label and each word read in a photo came in (each photo counted once),
  // and the last three asks the log settled (its op lines, never file names)
  const tagCount = new Map(), textCount = new Map(), tagSeen = new Set(), askRecent = [];
  let vocabOf = null, vocabList = [];
  const askVocab = () => {
    const A = window.LuminaAsk, W = A && A.WORDS;
    if (!W || W === vocabOf) return vocabList;
    const out = new Set(), stop = new Set(Array.isArray(W.stop) ? W.stop : []);
    for (const k of ['scope', 'verb', 'arr']) for (const e of (Array.isArray(W[k]) ? W[k] : [])) for (const w of (e && Array.isArray(e.w) ? e.w : [])) if (typeof w === 'string' && !stop.has(w)) out.add(w);
    for (const w of (Array.isArray(W.noop) ? W.noop : [])) if (typeof w === 'string' && !stop.has(w)) out.add(w);
    vocabOf = W; vocabList = [...out].slice(0, 4000);
    return vocabList;
  };

  // The ask line's state card (docs/ask-canvas/SPEC.md §5, lumina.askCard): what a planner is shown of the screen and the shoot,
  // at most 1,500 tokens. Read from the page's own state (luminaCanvas, luminaState); photos as handles ("p12": the photo's place
  // in the shoot), stacks "s3", rows "r2"; counts and words only, never a file name or a path; the top 10 labels and words read.
  const askCard = () => {
    const C = window.luminaCanvas; let I = [];
    try { I = C && typeof C.items === 'function' ? C.items() || [] : []; } catch (_) {}
    if (!I.length || !current || !current.data) return null;
    const get = f => { try { return f() || null; } catch (_) { return null; } };
    const st = get(() => C.state()) || {}, cs = get(() => C.current()), ls = get(() => window.luminaState()) || {};
    const H = new Map((current.data.order || []).map((id, i) => [id, 'p' + i])), h = id => H.get(id) || null;
    const byId = new Map(I.map(x => [x.id, x])), stackH = new Map(), stackN = new Map(), rows = new Map();
    for (const x of I) {
      if (x.stack != null) { if (!stackH.has(x.stack)) stackH.set(x.stack, 's' + stackH.size); stackN.set(x.stack, (stackN.get(x.stack) || 0) + 1); }
      if (x.row != null) { const r = rows.get(x.row) || { n: 0, t: x.date }; r.n++; rows.set(x.row, r); }
    }
    const hm = t => { if (t == null || !isFinite(t)) return '—'; const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
    const span = ids => { ids = ids.filter(Boolean); if (!ids.length) return '—'; return ids.length <= 12 ? ids.join(' ') : ids.slice(0, 8).join(' ') + ' … ' + ids.slice(-2).join(' ') + ' (' + ids.length + ')'; };
    const top = (M, n) => [...M].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([k, v]) => k + ' ' + v).join(', ');
    const count = f => { const M = new Map(); I.forEach(x => { const v = f(x); if (v) M.set(String(v).slice(0, 40), (M.get(String(v).slice(0, 40)) || 0) + 1); }); return M; };
    const L = ['SCREEN'];
    const shown = cs && Array.isArray(cs.ids) ? cs.ids.length : null;
    L.push('step: ' + (ls.step || ls.view || 'pick') + (shown != null ? ' · showing ' + shown + ' of ' + I.length : ' · all photos') + ' · rows by ' + (cs && cs.groupBy || 'time') + (cs && cs.orderBy ? ' · ' + cs.orderBy : '') + (st.per ? ' · ' + st.per + ' per row' : '') + (st.unf ? ' · stacks open' : ''));
    const c = ls.cur != null && byId.get(String(ls.cur));
    if (c) L.push('cursor: ' + h(c.id) + ' ' + hm(c.date) + (c.row != null ? ' row r' + c.row : '') + (c.stack != null ? ' in stack ' + stackH.get(c.stack) + ' (' + stackN.get(c.stack) + (st.unf || String(st.open) === String(c.stack) ? ', open' : ', closed') + ')' : '') + (c.body ? ' · ' + c.body : '') + (c.sharp != null ? ' · sharp ' + (+c.sharp).toFixed(2) : '') + (c.kept ? ' · kept' : ''));
    if (Array.isArray(ls.sel) && ls.sel.length) L.push('selected: ' + span(ls.sel.map(h)));
    L.push('on screen: ' + (st.rows || 0) + ' rows · ' + (st.shown || 0) + ' tiles');
    L.push('LAST');
    if (!askRecent.length) L.push('—');
    askRecent.slice(-3).forEach(r => L.push('"' + r.q.slice(0, 80) + '" → ' + (r.n != null ? r.n + ' photos' : '?') + (r.ops && r.ops.length ? ' · ' + r.ops.slice(0, 4).map(o => o.op + (o.by != null ? ' ' + o.by : o.v != null ? ' ' + o.v : '') + (o.n != null ? ' (' + o.n + ')' : '')).join(', ') : '') + ' · ' + r.outcome));
    L.push('SHOOT');
    const t = I.map(x => x.date).filter(x => x != null && isFinite(x)), days = new Set(t.map(x => new Date(x).toDateString())).size;
    L.push(I.length + ' photos · ' + days + ' day' + (days === 1 ? '' : 's') + (t.length ? ' · ' + hm(Math.min(...t)) + '–' + hm(Math.max(...t)) : '') + ' · kept ' + I.filter(x => x.kept).length + ' · ' + stackH.size + ' stacks (' + new Set(I.filter(x => x.retake).map(x => x.stack)).size + ' retakes)');
    L.push('bodies: ' + (top(count(x => x.body), 4) || '—') + ' · lenses: ' + (top(count(x => x.lens), 4) || '—'));
    const R = [...rows].sort((a, b) => (a[1].t || 0) - (b[1].t || 0));
    L.push('rows: ' + R.slice(0, 12).map(([r, e]) => 'r' + r + ' ' + hm(e.t) + ' ' + e.n).join(' · ') + (R.length > 12 ? ' · … (' + R.length + ')' : ''));
    if (tagCount.size) L.push('tags (' + tagSeen.size + ' read): ' + top(tagCount, 10));
    if (textCount.size) L.push('text read: ' + top(textCount, 10));
    let text = L.join('\n');
    if (text.length > 5400) text = text.slice(0, 5400).replace(/\n[^\n]*$/, '');
    return { text, tokens: Math.ceil(text.length / 3.6) };
  };

  // The data contract the design reads. Absent in the browser prototype; present in the app.
  // Import's folders and cards (ImportShelf), for the page's lumina-import.js. Present only where the app keeps the list.
  const shelfAdded = ids => window.LuminaImport && window.LuminaImport.on ? window.LuminaImport.refresh(false, ids || []) : undefined;
  const shelf = {
    list: () => native('shelf', { act: 'list' }).then(r => { farMatch(r); return r; }),
    look: (id, again) => native('shelf', again ? { act: 'look', id, again: true } : { act: 'look', id }),
    facts: id => native('shelf', { act: 'facts', id }),
    // Every photo and clip inside one, by name, and one of them larger: lumina-files.js, what a click on a square shows.
    files: id => native('shelf', { act: 'files', id }),
    pic: (id, rel, large) => native('shelf', large ? { act: 'pic', id, rel, large: true } : { act: 'pic', id, rel }),
    card: () => native('shelf', { act: 'card' }),
    cards: () => native('shelf', { act: 'cards' }),
    remove: id => native('shelf', { act: 'remove', id }),
    restore: id => native('shelf', { act: 'restore', id }),
    order: ids => native('shelf', { act: 'order', ids }),
    seen: id => native('shelf', { act: 'seen', id }),
    // AirDrops on Import: a photo moved by hand, a whole AirDrop back to the phone and again, a phone let in and shut out.
    assign: (names, id) => native('shelf', { act: 'assign', names, id }),
    airUndo: run => native('shelf', { act: 'airUndo', run }),
    airRedo: run => native('shelf', { act: 'airRedo', run }),
    letIn: () => native('shelf', { act: 'letIn' }),
    shutOut: models => native('shelf', { act: 'shutOut', models }),
    cover: (id, side, rel) => native('shelf', { act: 'cover', id, side, rel }),
    panel: () => native('shelf', { act: 'panel' }).then(ids => shelfAdded(ids)),
    // `at` {id, name, rel}: the picture clicked. Its shoot opens with that photo (or clip) up large.
    // `only` {id: [paths]}: of that source, just the files grabbed into Import's tray.
    open: (ids, side, to, at, only) => side === 'video' ? native('shelf', Object.assign({ act: 'open', ids, video: true }, at ? { at: at.rel } : {}, only ? { only } : {})) : shelfOpen && shelfOpen(ids, to, at, only),
  };
  // What is on the iPhone on the cable and in Photos on this Mac (Debug builds: SetsBridge `phoneBrowse`, `macPhotos`; a Release
  // build has neither, and `sources()` stays empty). They are no folders: each file has an id, and is copied before it opens.
  // Here a file gets a path like a folder's ("2026-12-30/IMG_1.HEIC"), which is what Import shows.
  const farOf = (id, op) => ({ id, op, st: null, rel: new Map(), of: new Map(), all: [], list: null, run: null, grown: false, t: 0 });
  const FAR = [farOf('cable:', 'phoneBrowse'), farOf('photos:', 'macPhotos')], farBy = id => FAR.find(f => f.id === id);
  const farAsk = (f, args) => native(f.op, args);
  // A state from the Mac. A long library comes in parts, the newest first: what grew is read on from where it was, no more than
  // once in 1.5 s; anything else that changed (marks, another phone) is read afresh.
  const farSay = (f, st) => { if (!st || typeof st !== 'object' || Array.isArray(st)) return st; const was = f.st; f.st = st; if (f.id === 'cable:' && phoneSay) phoneSay(st); const marks = !was || was.link !== st.link || was.matching !== st.matching || !!was.reading !== !!st.reading || JSON.stringify(was.counts) !== JSON.stringify(st.counts), more = !!was && was.n !== st.n;
    if (marks || more) { f.grown = !marks && !!st.reading && st.n > was.n && (f.grown || !!f.list); f.list = null; }
    const I = window.LuminaImport, on = I && I.on && I.far; if (on) { clearTimeout(f.t); if (was && !st.copying && (marks || more)) { I.far(); f.t = setTimeout(() => { if (I.on) I.far(f.id); }, f.grown ? 1500 : 0); } else I.far(); } return st; };
  const farDay = ms => { if (ms == null) return 'No date'; const d = new Date(ms), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  const farRead = f => f.list || (f.list = f.run = (async before => {
    try { await before; } catch (_) {}
    const all = f.grown ? f.all.slice() : []; f.grown = false; let r;
    do { r = await farAsk(f, { act: 'list', from: all.length, n: 500 }); if (!r || !Array.isArray(r.items)) throw new Error('no list'); all.push(...r.items); } while (r.items.length && all.length < r.total);
    const rel = new Map(), of = new Map();
    for (const x of all) { if (of.has(x.id)) continue; const m = /^(.*?)(\.[^.]*)?$/.exec(String(x.name).replace(/\//g, ':')), d = farDay(x.at); let p = d + '/' + m[0], n = 1; while (rel.has(p)) p = d + '/' + m[1] + ' (' + ++n + ')' + (m[2] || ''); rel.set(p, x); of.set(x.id, p); }
    f.all = all; f.rel = rel; f.of = of; return all;
  })(f.run).catch(e => { f.list = null; throw e; }));
  // A folder came or went: what of the phone and of Photos is on this Mac is worked out again
  let farShelf = null; const farMatch = r => { const k = ((r && r.sources) || []).map(s => s.id).sort().join('\n'), was = farShelf; farShelf = k; if (was != null && was !== k && far.sources().some(s => s.shown)) farAsk(FAR[0], { act: 'match' }).then(st => farSay(FAR[0], st), () => {}); };
  const far = {
    sources: () => FAR.filter(f => f.st).map(f => { const s = f.st, ph = f.id === 'cable:', c = s.counts || {}; return ph
      ? { id: f.id, far: true, kind: 'phone', name: s.name || 'iPhone', ask: !!s.ask, shown: !s.ask && !!s.link && s.link !== 'none', there: s.link === 'ready', link: s.link, why: s.why || '', photos: s.photos || 0, clips: s.clips || 0, new: s.matching && !(c.here || c.better || c.cloud || c.maybe) ? 0 : c.new || 0, arrived: s.arrived || 0, coming: s.coming || 0, needs: !!s.needs, matching: !!s.matching, icloud: !!s.icloud, copying: s.copying || null }
      : { id: f.id, far: true, kind: 'photos', name: 'Photos', ask: s.access === 'ask', no: s.access === 'no', shown: s.access === 'yes', there: s.access === 'yes' && !(s.reading && !s.n), link: s.reading && !s.n ? 'reading' : 'ready', why: '', photos: s.photos || 0, clips: s.clips || 0, new: 0, matching: !!s.matching, copying: s.copying || null }; }),
    connect: id => { const f = farBy(id); return farAsk(f, { act: 'allow' }).then(st => farSay(f, st)); },
    forget: id => { const f = farBy(id); return farAsk(f, { act: 'forget' }).then(st => farSay(f, st)); },
    choose: () => farAsk(FAR[0], { act: 'choose' }),
    cancel: id => { const f = farBy(id); return farAsk(f, { act: 'cancel' }); },
    files: async id => { const f = farBy(id); try { await farRead(f); } catch (_) { return null; } const P = [], V = [], have = []; f.rel.forEach((x, r) => { (x.kind === 'clip' ? V : P).push(r); if (x.state === 'here') have.push(r); }); return { photos: P, clips: V, have }; },
    pic: async (id, rel, large) => { const f = farBy(id); if (!f.rel.has(rel)) try { await farRead(f); } catch (_) { return null; } const x = f.rel.get(rel); if (!x) return null; const u = await farAsk(f, { act: 'thumb', id: x.id, px: large ? 1024 : 480 }); return u ? { u, a: x.w && x.h ? x.w / x.h : 1.5 } : null; },
    // How much a copy would be, as far as it is known (0: Photos before macOS 27 doesn't say)
    size: (id, rels) => { const f = farBy(id); return rels.reduce((a, r) => a + ((f.rel.get(r) || {}).bytes || 0), 0); },
    // Copies, checked by the Mac, into the dated folder; → {copied: [{rel, folder, to}], failed: [{rel, why}], needs, stopped, why}
    copy: async (id, rels) => { const f = farBy(id); try { await farRead(f); } catch (_) { return { copied: [], failed: [], why: 'not connected · plug it back in' }; } const ids = rels.map(r => f.rel.get(r)).filter(Boolean).map(x => x.id), bytes = far.size(id, rels), of = f.of, r = { copied: [], failed: [] }; for (let i = 0; i < ids.length && !r.stopped && !r.needs && !r.why; i += 5000) { const x = await farAsk(f, { act: 'copy', ids: ids.slice(i, i + 5000), ...(i ? {} : { bytes }) }) || { why: 'could not copy' }; r.copied.push(...(x.copied || [])); r.failed.push(...(x.failed || [])); r.stopped = x.stopped; r.needs = x.needs; r.why = x.why; }   // the Mac takes 5,000 at a time
      return { copied: (r.copied || []).filter(c => c.folder).map(c => ({ rel: of.get(c.id), folder: c.folder, to: c.rel })), failed: (r.failed || []).map(c => ({ rel: of.get(c.id), why: c.why || '' })), needs: !!r.needs, stopped: !!r.stopped, why: r.why || '' }; },
  };
  shelf.far = far;
  // The clips selected in Video, for the one Export (lumina-export.js): the Mac holds the Final Cut file Video's page built, and
  // saves it where Export says. What comes back has the clips' names and small pictures, never the file's text.
  const side = {
    get: () => native('sideOut', { act: 'get' }),
    save: dir => native('sideOut', { act: 'save', dir: String(dir || '') }),
    open: () => native('sideOut', { act: 'open' }),
    reveal: () => native('sideOut', { act: 'reveal' }),
  };
  // Read when asked: the app's switch script may run after this one.
  window.lumina = window.lumina || {};
  Object.defineProperty(window.lumina, 'side', { configurable: true, get: () => window.luminaSwitch && window.luminaSwitch.out ? side : undefined });
  Object.defineProperty(window.lumina, 'shelf', { configurable: true, get: () => window.luminaSwitch && window.luminaSwitch.shelf ? shelf : undefined });
  window.lumina = Object.assign(window.lumina || {}, {
    app: true, debug: !!cfg.debug, persisted: true,
    card: null,            // { name, photos, bytes, sony, path, model, range } while a card is in, else null
    cardPending: null,     // { name, path, uuid, photos: null, sony: null, known: false }: a card the Mac will let Lumina read only
                           // once it is picked (App Sandbox, first time for this card); impStart() asks for it (DESIGN-ASKS Prompt 9)
    readingCard: false,    // the open shoot is on a mounted card or removable volume: Save stays off (SAFETY.md 4)
    willPromptAccess: false, // the Mac's folder picker grants access itself: no pre-prompt sheet
    read: null,            // the last folder read: { name, total, read, unreadable, stopped: 'card removed' | null }
    shoots: [],            // recent shoots for the Open screen: { id, d, n, dec, kp, last, where }
    open: id => native('reopen', { id }),
    reveal: path => native('reveal', { path: String(path || '') }),
    // Lumina's own files for the open shoot (never RAWs or .xmp): size in bytes, and remove.
    workingFiles: () => shootId ? native('workingFiles', { id: shootId }) : Promise.resolve(0),
    removeWorkingFiles: () => shootId ? native('removeShoot', { id: shootId }).then(ok => { shootId = null; lastSaved = ''; base = null; return ok; }) : Promise.resolve(false),
    // The Save step's "free N GB of working files": the shoot's container files except its session and header, and the
    // `.lumina-bak` files Lumina left in the opened folders and Save to before this open. Scan says what; free removes
    // it (backups to the Trash). Never photos, sidecars, the session or the card: the Mac judges every file itself.
    workingFilesScan: () => shootId ? native('workingFilesScan', { id: shootId }) : Promise.resolve(null),
    workingFilesFree: () => shootId ? native('workingFilesFree', { id: shootId }) : Promise.resolve(null),
    setPrefs: prefs => native('setPrefs', { prefs: prefsForMac(prefs) }),
    // Permissions (SAFETY.md 5).
    openSettings: what => native('openSettings', { what: what || 'files' }),
    checkAccess: () => native('checkAccess', {}),
    reopen: () => native('reopenDenied', {}),
    // How alike two photos are, for stacking retakes (DESIGN-ASKS Prompt 2 C): 0 is the same image,
    // about 1 is unrelated, measured by the Mac on the embedded previews (never a RAW decode). Takes
    // two photo paths; resolves once both are measured, to null when either can't be. Two photos
    // are one picture at or under nearLimit, which is the Mac's because it belongs to its measure
    // (null when the Mac has no threshold for its measure: keep the page's own rule then).
    near: (a, b) => {
      const A = previewAt.get(String(a)), B = previewAt.get(String(b));
      if (!A || !B || window.lumina.nearLimit == null) return Promise.resolve(null);
      return native('near', { a: A, b: B }).then(d => (typeof d === 'number' && isFinite(d) ? d : null), () => null);
    },
    nearLimit: typeof cfg.nearLimit === 'number' ? cfg.nearLimit : null,
    // Edit's Auto from the RAW itself: the owner's recipe on the Mac's own small render of the photo
    // (Lightroom's Auto reads its render of the RAW too, not the camera's JPEG). The page's autoRecipe
    // prefers it over its estimate from the preview. Takes a photo path; resolves to {ev, hl, sh, wh,
    // bl, con, vib} (no white balance: it stays as shot), or to null when the Mac can't (not a RAW,
    // the card is out): the page then estimates from the preview as before.
    auto: rel => (rel ? native('auto', { rel: String(rel) }) : Promise.resolve(null)).then(r => (r && typeof r === 'object' && isFinite(+r.ev) ? r : null), () => null),
    // What the Mac's Vision says is in each photo, for the ask line (every build; nothing is asked
    // unless the host set window.luminaAsk), on the embedded previews
    // (never a RAW decode), on the Mac. Takes photo paths; resolves to {path: {labels: [word, …],
    // faces: count, text: [word, …]} | null}: null for a photo that wasn't read here or can't be tagged.
    tags: rels => {
      const out = {}, ask = [];
      for (const r of (Array.isArray(rels) ? rels : [])) { const P = window.luminaAsk ? previewAt.get(String(r)) : null; if (P && !(P.p in out)) ask.push(P); out[P ? P.p : String(r)] = null; }
      if (!ask.length) return Promise.resolve(out);
      const words = a => (Array.isArray(a) ? a.filter(w => typeof w === 'string') : []);
      return native('tags', { rels: ask }).then(m => {
        for (const P of ask) { const t = m && m[P.p]; if (t && typeof t === 'object') { out[P.p] = { labels: words(t.labels), faces: Math.max(0, Math.floor(+t.faces) || 0), text: words(t.text) }; if (seenLabels.size < 1000) out[P.p].labels.forEach(l => seenLabels.add(l)); if (!tagSeen.has(P.p) && tagSeen.size < 100000) { tagSeen.add(P.p); for (const [M, ws] of [[tagCount, out[P.p].labels], [textCount, out[P.p].text]]) for (const w of new Set(ws.map(x => x.toLowerCase().slice(0, 40)))) if (M.has(w) || M.size < 2000) M.set(w, (M.get(w) || 0) + 1); } } }
        return out;
      }, () => out);
    },
    // The ask line's word fixes (every build; SetsAskWords, Apple's NaturalLanguage on the Mac, nothing leaves it). Takes the
    // words the grammar could not read (at most 32) and, optionally, { vocab: the words it knows (default: LuminaAsk's own word
    // lists), labels: Vision's labels (default: every label tags() has answered in this shoot), k }; resolves to {word: {lemma,
    // fix, how ('known' | 'lemma' | 'spell' | null), hint, spell: [{to, d}], near: [{to, d}]}} or null. fix is a word it knows
    // that the word is a form or a misspelling of ("storefronts" → storefront, "blury" → blurry: right on 16 of 17 real misses);
    // hint is the nearest word it knows in meaning, to offer, never to apply (right on 3 of 9; Tools/ask-words/README.md).
    // Nothing is applied. A fix found is remembered for the ask log.
    askWords: (words, opt) => {
      const o = opt && typeof opt === 'object' ? opt : {}, ws = (Array.isArray(words) ? words : [words]).map(w => String(w == null ? '' : w).trim().toLowerCase()).filter(Boolean).slice(0, 32);
      if (!ws.length) return Promise.resolve({});
      const strs = (a, n) => (Array.isArray(a) ? a.filter(x => typeof x === 'string').slice(0, n) : null);
      const body = { words: ws, vocab: strs(o.vocab, 4000) || askVocab(), labels: strs(o.labels, 1000) || [...seenLabels].slice(0, 1000) };
      if (typeof o.k === 'number' && isFinite(o.k)) body.k = Math.max(1, Math.min(8, Math.floor(o.k)));
      const hits = a => (Array.isArray(a) ? a.filter(h => h && typeof h.to === 'string' && typeof h.d === 'number').map(h => ({ to: h.to, d: h.d })) : []);
      return native('askWords', body).then(r => {
        const m = r && typeof r === 'object' && r.words && typeof r.words === 'object' ? r.words : null;
        if (!m) return null;
        const out = {};
        for (const w of Object.keys(m)) {
          const a = m[w] || {}, s = x => (typeof x === 'string' ? x : null);
          out[w] = { lemma: s(a.lemma) || w, fix: s(a.fix), how: s(a.how), hint: s(a.hint), spell: hits(a.spell), near: hits(a.near) };
          if (out[w].fix) askFixes.set(w, out[w].fix);
        }
        return out;
      }, () => null);
    },
    // The ask line's level 2 (every build; SetsAskExamples, Apple's sentence embedding on the Mac, nothing leaves it): the asks
    // nearest this one among the bundled examples and this shoot's kept asks. Resolves to { ready (false while the Mac builds its
    // vectors, a few seconds after the first call), program (the nearest example's, its slots filled from the ask: "the 3
    // sharpest boats" from "the 5 sharpest storefronts"; null past the limit), d, domain ('find' | 'layout' | 'view' | 'edit' |
    // 'export' | 'decline'), share (the vote's), ops (the 8 ops the nearest use: the planner's small prompt), examples: [{ask,
    // program, d, domain, src}], ms } or null. Programs are docs/ask-canvas/SPEC.md §4's; nothing is applied.
    askExamples: (ask, opt) => {
      const q = String(ask == null ? '' : ask).trim().slice(0, 400), o = opt && typeof opt === 'object' ? opt : {};
      if (!q) return Promise.resolve(null);
      const body = { ask: q }; if (typeof o.k === 'number' && isFinite(o.k)) body.k = Math.max(1, Math.min(10, Math.floor(o.k)));
      return native('askExamples', body).then(r => (r && typeof r === 'object' && Array.isArray(r.examples) ? r : null), () => null);
    },
    // Level 3 (every build): the state card (null before a shoot is read) and the small prompt a planner would get for an ask:
    // { system, user, ops (what the planner may use), examples (the two worked asks shown), tokens, ms } or null. Text only.
    askCard: () => askCard(),
    askPrompt: ask => {
      const q = String(ask == null ? '' : ask).trim().slice(0, 400), c = askCard();
      if (!q) return Promise.resolve(null);
      return native('askPrompt', { ask: q, card: c ? c.text : '' }).then(r => (r && typeof r === 'object' && typeof r.system === 'string' ? r : null), () => null);
    },
    // Level 4 (behind the Mac's askPlanner flag, off by default): the planner's program for an ask, checked by the language's own
    // validator: { available, why (off, unavailable: …), model, program (docs/ask-canvas/SPEC.md §4, valid or not), valid, errs,
    // how ('free' | 'repaired' | 'guided'), ops, tokens, ms } or null. Nothing is applied: the page previews a valid program and
    // ⏎ applies it, as any ask; it says so to the log with lumina.askNote({ level: 'planner', program }).
    askPlan: ask => {
      const q = String(ask == null ? '' : ask).trim().slice(0, 400), c = askCard();
      if (!q) return Promise.resolve(null);
      return native('askPlan', { ask: q, card: c ? c.text : '' }).then(r => (r && typeof r === 'object' && typeof r.available === 'boolean' ? r : null), () => null);
    },
    // What the line read of an ask, for its answer when nothing ran ("read: open stacks · storefront ✓ · ‘sparkly’ ?"): the words
    // the grammar knows, the ones the Mac's word fixes turn into words it knows (✓), and the ones nothing reads (?). Resolves to
    // { line, known: [word], fixed: {word: fix}, unknown: [word], hints: {word: hint} }.
    askRead: ask => {
      const q = String(ask == null ? '' : ask).trim().slice(0, 400), A = window.LuminaAsk;
      if (!q || !A || typeof A.parse !== 'function') return Promise.resolve(null);
      let unknown = [], ctx = null;
      try { const c = current && typeof current.askCalc === 'function' ? current.askCalc() : null; ctx = c && c.ctx ? c.ctx : A.context([]); } catch (_) {}
      try { const P = A.parse(q + ' ', ctx || A.context([])); unknown = (P.st && Array.isArray(P.st.unknown) ? P.st.unknown : []).map(w => String(w).toLowerCase()); } catch (_) { return Promise.resolve(null); }
      const stop = new Set(A.WORDS && Array.isArray(A.WORDS.stop) ? A.WORDS.stop : []), U = new Set(unknown);
      const known = q.toLowerCase().split(/[^a-z0-9:'-]+/).filter(w => w && !U.has(w) && !stop.has(w));
      const done = (fixed, hints) => {
        const parts = [known.join(' ')].concat(unknown.filter(w => fixed[w]).map(w => fixed[w] + ' ✓'), unknown.filter(w => !fixed[w]).map(w => '‘' + w + '’ ?')).filter(Boolean);
        return { line: 'read: ' + (parts.join(' · ') || '—'), known, fixed, unknown: unknown.filter(w => !fixed[w]), hints };
      };
      if (!unknown.length) return Promise.resolve(done({}, {}));
      return window.lumina.askWords(unknown).then(m => {
        const fixed = {}, hints = {};
        for (const w of unknown) { const a = m && m[w]; if (a && a.fix && a.fix !== w) fixed[w] = a.fix; else if (a && a.hint) hints[w] = a.hint; }
        return done(fixed, hints);
      }, () => done({}, {}));
    },
    // The selections the Mac finds in a photo by itself, for Edit's automatic masks (DESIGN-ASKS
    // Prompt 28), on its embedded preview (never a RAW decode). Takes a photo path; resolves to a
    // list, subject first: [{id, kind ('subject' | 'person' | 'object' | 'sky' | 'background'), score,
    // box: [x, y, w, h], area, outline: [[[x, y], …], …]}], every number a fraction of the photo
    // from its top left, each outline loop closed and filled even-odd (a hole is a loop of its own).
    // An empty list is a photo with nothing to select; null when the photo wasn't read here or the
    // Mac can't read its preview.
    masks: rel => {
      const P = previewAt.get(String(rel));
      if (!P) return Promise.resolve(null);
      return native('masks', { preview: P }).then(m => (Array.isArray(m) ? m : null), () => null);
    },
    // The faces in a photo, for the burst pass's close-ups (every build), on its embedded preview (never a RAW decode),
    // found by Vision on the Mac. Takes a photo path; resolves to a list, largest first: [{box: [x, y, w, h] (fractions of
    // the upright photo from its top left), quality (Vision's capture quality, 0 … 1, absent when it gave none), roll, yaw
    // (degrees), eyes (how open), smile (0 … 1; 0.6 and over when Core Image calls it a smile)}]. An empty list is a photo with no face; null when the photo wasn't read here or its preview can't be read.
    // Nobody is recognised; the Mac keeps the boxes with the shoot (faces.json) so a burst seen once opens at once.
    faces: rel => {
      const P = previewAt.get(String(rel));
      if (!P) return Promise.resolve(null);
      return native('faces', { preview: P }).then(m => (Array.isArray(m) ? m : null), () => null);
    },
    // Faces and how open their eyes are for a whole shoot (Debug builds: the op exists only there, and so does this),
    // in the background from the moment it is read, a few photos at a time on the Mac, ahead of lumina.signals. opt:
    // { rels: [photo path, …] } starts (or takes over) the fill in that order; { hold: ms } holds it that long (keys are
    // being pressed; ≤ 10 s); { since: n } asks for the photos measured after the answer's seq n (0: everything held).
    // Resolves to { measured, total, running, seq, photos: { path: [faces as lumina.faces gives them, each with eyes:
    // the less open eye, height over width, about 0.3 open, under 0.15 shut, absent when unreadable] } }; null when the
    // Mac can't answer. Kept with the shoot (faces.json), as lumina.faces is.
    facesFill: opt => {
      const o = opt && typeof opt === 'object' ? opt : {}, body = {};
      if (Array.isArray(o.rels)) body.items = o.rels.map(r => previewAt.get(String(r))).filter(Boolean);
      if (+o.hold > 0) body.hold = Math.min(10000, +o.hold);
      if (o.since != null) body.since = Math.max(0, Math.floor(+o.since) || 0);
      return native('facesFill', body).then(r => (r && typeof r === 'object' && !Array.isArray(r) ? r : null), () => null);
    },
    // What a photo measures, for ranking and fuzzy filters, on its embedded preview (never a RAW
    // decode; for a photo with white in it the RAW's photosites are also read, as stored). Debug builds: the op exists only there, so a Release app answers null. Takes a photo path; resolves to { v, size: [w, h], frame, grid: { columns, rows, sharp },
    // things: [...], focusOn }. `frame` and each thing carry { sharp, lead, peak, detail, exposure,
    // headroom, high, hot, low, streak, angle, area }: sharp is how crisp its edges are, 0 … 1 (edge width, so skin
    // and embroidery read on one scale); lead how much sharper it is than the rest of the photo, in
    // doublings (about 0: both as sharp); peak its share of the photo's crisp detail; detail how
    // much there was to read; exposure stops from mid-grey and headroom the stops between its
    // brightest part and white (1.5 or more: exposed that far under); high the share blown to white
    // in the camera's JPEG, hot the share with a colour at its limit (not lost), low the share
    // clipped dark; streak (0 … 1) and angle how one-directional the detail is; warmth its mean
    // colour from blue (negative) to orange, colour how much colour there is, hue (CIELAB degrees,
    // absent when neutral) and blue the share that is sky blue. Where the frame has
    // white and the file is a compressed Sony ARW, each also has blown: { there, rebuild, gone },
    // its `high` split by what the sensor recorded (every colour still there, one or two clipped,
    // all three clipped), and the answer has sensor: { red, green, blue }, the share of the sensor
    // clipped per colour. A thing also has
    // { id, kind, box, label ('dog' | 'cat'), centre, offCentre, edges, cut } and a face { of,
    // quality, eyes }; its ids are lumina.masks' ('subject', 'person-1', …) plus 'animal-n' and
    // 'face-n'. focusOn names the thing holding most of the crisp detail. A number the Mac can't
    // measure is absent (a grid cell: null), never 0. Null when the photo wasn't read here or its
    // preview can't be read.
    signals: rel => {
      const P = previewAt.get(String(rel));
      if (!P) return Promise.resolve(null);
      return native('signals', { preview: P }).then(s => (s && typeof s === 'object' && !Array.isArray(s) ? s : null), () => null);
    },
    // What the 4B on the Mac says each photo shows, as words the ask line reads (Debug builds: the op exists only
    // there, and nothing is asked unless the host set window.luminaAsk). The Mac answers with what it has indexed and,
    // when `opt.fill` is not false, indexes the rest in the background (SetsAskIndex: a vision model on the loopback,
    // kept with the shoot), the paths of `opt.first` before the others and in that order (the page names the rows on
    // screen, the next ones, then an ask's candidates), two in flight while any of those is left, one after, none
    // while the line's own question to the model runs. The page sends fill only once SigLIP's index and the signals
    // are done, so the first pass never waits on this. Its tags and subject become phrases of one to three words,
    // singular ("torii gate", "heron", "train station"), never one the line already reads as a word of its own (night,
    // sharp, photos). Resolves to { photos: {path: [word, …]}, indexed, total, running, ahead, model } or null (no such
    // op, nothing to ask).
    askIndex: (rels, opt) => {
      const A = window.LuminaAsk, list = [], first = [], o = opt && typeof opt === 'object' ? opt : {};
      for (const r of (Array.isArray(rels) ? rels : [])) { const P = window.luminaAsk ? previewAt.get(String(r)) : null; if (P) list.push(P); }
      for (const r of (Array.isArray(o.first) ? o.first : [])) { const P = window.luminaAsk ? previewAt.get(String(r)) : null; if (P) first.push(P); }
      if (!list.length || !A) return Promise.resolve(null);
      const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'with', 'in', 'on', 'at', 'to', 'for', 'from', 'by', 'its', 'is', 'are', 'some', 'very', 'none']);
      const sing = w => (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w) ? w.replace(/(ches|shes|xes)$/, m => m.slice(0, -2)).replace(/s$/, '') : w);
      const base = A.context([{ id: 0, kind: 'photo', date: 1, tags: [], text: [] }]), seen = new Map();
      const known = g => { if (!seen.has(g)) { let k = false; try { k = A.parse(g + ' ', base).st.unknown.length === 0; } catch (_) {} seen.set(g, k); } return seen.get(g); };
      const grams = t => { const w = String(t).toLowerCase().replace(/[^a-z0-9' -]/g, ' ').split(/\s+/).filter(Boolean), o = [];
        for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= w.length; i++) { const g = w.slice(i, i + n); if (STOP.has(g[0]) || STOP.has(g[n - 1])) continue; o.push(g.map(sing).join(' ')); } return o; };
      const body = { items: list, fill: o.fill !== false }; if (first.length) body.first = first;
      return native('askIndex', body).then(r => {
        if (!r || typeof r !== 'object' || !r.photos || typeof r.photos !== 'object') return null;
        const photos = {};
        for (const P of list) { const e = r.photos[P.p]; if (!e || typeof e !== 'object') continue;
          const ws = new Set(); for (const t of [...(Array.isArray(e.tags) ? e.tags : []), typeof e.subject === 'string' ? e.subject : '']) for (const g of grams(t)) if (g.length > 2 && !known(g)) ws.add(g);
          photos[P.p] = [...ws]; }
        return { photos, indexed: +r.indexed || 0, total: +r.total || list.length, running: !!r.running, ahead: +r.ahead || 0, model: r.model !== false };
      }, () => null);
    },
    // Each face's age in the photos named, for asks that name people by age ("aunts and uncles", "the kids"; Debug builds:
    // the op exists only there, and nothing is asked unless the host set window.luminaAsk). The Mac answers with what it holds
    // and, when `opt.fill` is not false, ages the rest in the background (SetsAskAges: SetsFaces' boxes cropped from the embedded
    // preview, six faces to a request to the vision model on the loopback, kept with the shoot as numbers). No names, no face
    // prints. Resolves to { photos: {path: [{box, age, sure}]}, measured, total, running, model } or null (no such op).
    ages: (rels, opt) => {
      const list = [], o = opt && typeof opt === 'object' ? opt : {};
      for (const r of (Array.isArray(rels) ? rels : [])) { const P = window.luminaAsk ? previewAt.get(String(r)) : null; if (P) list.push(P); }
      if (!list.length) return Promise.resolve(null);
      return native('askAges', { items: list, fill: o.fill !== false }).then(r => {
        if (!r || typeof r !== 'object' || !r.photos || typeof r.photos !== 'object') return null;
        const photos = {}, num = v => typeof v === 'number' && isFinite(v);
        for (const P of list) { const f = r.photos[P.p]; if (!Array.isArray(f)) continue;
          photos[P.p] = f.filter(x => x && typeof x === 'object').map(x => ({ box: Array.isArray(x.box) ? x.box.slice(0, 4) : null, age: num(x.age) ? x.age : null, sure: num(x.sure) ? x.sure : null })); }
        return { photos, measured: +r.measured || 0, total: +r.total || list.length, running: !!r.running, model: r.model !== false };
      }, () => null);
    },
    // Who is who (Debug builds: the op exists only there, and the page shows its view only when this is here): the people the
    // photographer named (the bride, the groom, anyone important), each from one photo of their face, kept with the shoot in the
    // app's own folder (`people.json`: name, role, side, one feature print, one small crop), found across the shoot's faces on the
    // Mac (SetsAskPeople + PeopleMatch, Vision only, no model, nothing leaves the Mac). Every call resolves to the Mac's answer or null.
    //   list() → {people}; add({name, role, side, image: dataURL | airdrop: name | item: path, box}) → {person, people} | {why};
    //   remove(id) → {removed, people}; restore(person | [people]) → {people}; rename(id, {name, side}) → {people}; clear() → {removed, people};
    //   match(paths, {fill, debug}) → {photos: {path: [{who, tier, d?} | null per face]}, measured, total, running, people};
    //   peek(name) → a small data URL of a HEIC or JPEG that arrived by AirDrop.
    people: (() => {
      const ok = () => !!window.luminaAsk, call = b => (ok() ? native('askPeople', b).then(r => (r && typeof r === 'object' ? r : r || null), () => null) : Promise.resolve(null));
      const item = r => previewAt.get(String(r)) || null;
      return {
        list: () => call({ do: 'list' }),
        add: o => { o = o && typeof o === 'object' ? o : {}; const b = { do: 'add', name: String(o.name || '').slice(0, 60), role: ['bride', 'groom'].includes(o.role) ? o.role : 'other', side: o.side === 'bride' || o.side === 'groom' ? o.side : null };
          if (typeof o.image === 'string') b.image = o.image; else if (typeof o.airdrop === 'string') b.airdrop = o.airdrop; else if (o.item != null) { const P = item(o.item); if (!P) return Promise.resolve({ why: 'that photo has no preview to read' }); b.item = P; if (Array.isArray(o.box) && o.box.length === 4) b.box = o.box.map(Number); }
          return call(b); },
        remove: id => call({ do: 'remove', id: String(id) }),
        restore: p => call(Array.isArray(p) ? { do: 'restore', people: p } : { do: 'restore', person: p }),
        rename: (id, o) => { const b = { do: 'rename', id: String(id) }; if (o && 'name' in o) b.name = String(o.name || '').slice(0, 60); if (o && 'side' in o) b.side = o.side === 'bride' || o.side === 'groom' ? o.side : null; return call(b); },
        clear: () => call({ do: 'clear' }),
        match: (rels, opt) => { const list = []; for (const r of (Array.isArray(rels) ? rels : [])) { const P = item(r); if (P) list.push(P); } if (!list.length) return Promise.resolve(null);
          const o = opt && typeof opt === 'object' ? opt : {}; return call({ do: 'match', items: list, fill: o.fill !== false, debug: !!o.debug }); },
        peek: name => call({ do: 'peek', airdrop: String(name) }).then(u => (typeof u === 'string' ? u : null)),
      };
    })(),
    // Where a thing the ask line named is in each photo, and how sharp it is there (Debug builds: the op exists
    // only there, and nothing is asked unless the host set window.luminaAsk): "clock tower sharpest first" ranks by
    // the tower, not by a passer-by in front of it. A vision model on the Mac (SetsAskModel.locate, LM Studio on the
    // loopback) says seen / box / main subject on the embedded preview; the sharpness is the Mac's own grid
    // (lumina.signals) inside that box, its crispest cell, never the model's word. The same box is judged for more
    // than sharpness, each from the Mac's own measures, never the model's word: eyes (the less open eye of the least
    // open Vision face whose centre is in the box; null without a face there: can't tell, never shut), white (the
    // box's own share blown to white and hot, split as the frame's is when the RAW was read: there / rebuild / gone;
    // null when the box wasn't measured) and cut (the frame edges the box runs into, 'left' / 'top' / 'right', never
    // the bottom: a tower stands on it and a half-length portrait is a crop; null when the box wasn't measured).
    // Measured 2026-12-02 (Tools/vision-router thing-judge): on the owner's 150 labels the box judges no quality word
    // better than the subject mask does, so the frame's and the subject's verdicts stay where they are; the box judges
    // only the thing the line named. Two photos in flight; each(rel, r) as each lands. Resolves to
    // {path: {seen: 'yes' | 'no' | "can't tell", subject, box: [x, y, w, h] | null, sharp: 0 … 1 | null,
    // eyes: 0 … 1 | null, white: {high, hot, there?, rebuild?, gone?} | null, cut: [edge] | null} | null}: null
    // where no model answered or the photo wasn't read here.
    locate: (rels, thing, each) => {
      const out = {}, list = [];
      for (const r of (Array.isArray(rels) ? rels : [])) { const P = window.luminaAsk ? previewAt.get(String(r)) : null; out[String(r)] = null; if (P) list.push([String(r), P]); }
      const name = String(thing || '').trim().toLowerCase();
      if (!list.length || !name) return Promise.resolve(out);
      const inBox = (g, b) => { // the crispest grid cell whose centre is in the box; else the crispest one it touches
        if (!g || !Array.isArray(g.sharp) || !g.columns || !g.rows) return null;
        let mid = null, any = null;
        for (let i = 0; i < g.sharp.length; i++) { const v = g.sharp[i]; if (typeof v !== 'number') continue;
          const c = i % g.columns, rw = Math.floor(i / g.columns), x0 = c / g.columns, y0 = rw / g.rows, x1 = x0 + 1 / g.columns, y1 = y0 + 1 / g.rows;
          if (x1 <= b[0] || x0 >= b[0] + b[2] || y1 <= b[1] || y0 >= b[1] + b[3]) continue;
          any = any == null ? v : Math.max(any, v);
          const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; if (cx >= b[0] && cx <= b[0] + b[2] && cy >= b[1] && cy <= b[1] + b[3]) mid = mid == null ? v : Math.max(mid, v); }
        return mid != null ? mid : any; };
      const one = ([rel, P]) => native('askLocate', { preview: P, thing: name }).then(r => {
        if (!r || typeof r !== 'object' || !['yes', 'no', "can't tell"].includes(r.seen)) return null;
        const box = Array.isArray(r.box) && r.box.length === 4 && r.box.every(v => typeof v === 'number' && isFinite(v)) ? r.box : null;
        const o = { seen: r.seen, subject: !!r.subject && !!box, box, sharp: null, eyes: null, white: null, cut: null };
        if (!box) return o;
        const S = Promise.resolve(window.lumina.signals(rel)).catch(() => null);
        const M = native('signals', { preview: P, box }).then(m => (m && typeof m === 'object' && !Array.isArray(m) ? m : null), () => null);
        return Promise.all([S, M]).then(([s, m]) => {
          const v = inBox(s && s.grid, box); o.sharp = typeof v === 'number' ? v : null;
          const inside = b => { const cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2; return cx >= box[0] && cx <= box[0] + box[2] && cy >= box[1] && cy <= box[1] + box[3]; };
          const E = (s && Array.isArray(s.things) ? s.things : []).filter(t => t && t.kind === 'face' && Array.isArray(t.box) && t.box.length === 4 && typeof t.eyes === 'number' && inside(t.box)).map(t => t.eyes);
          o.eyes = E.length ? Math.min(...E) : null;
          if (m && typeof m.high === 'number') {
            o.white = { high: m.high, hot: typeof m.hot === 'number' ? m.hot : 0 };
            const b = m.blown; if (b && typeof b === 'object' && typeof b.gone === 'number') { o.white.there = +b.there || 0; o.white.rebuild = +b.rebuild || 0; o.white.gone = b.gone; }
          }
          o.cut = m ? (Array.isArray(m.edges) ? m.edges.map(String).filter(e => e === 'left' || e === 'top' || e === 'right') : []) : null;
          return o; }, () => o);
      }, () => null).then(o => { out[rel] = o; if (typeof each === 'function') { try { each(rel, o); } catch (_) {} } });
      let at = 0; const lane = () => at < list.length ? one(list[at++]).then(lane) : null;
      return Promise.all([lane(), lane()]).then(() => out);
    },
    // A yes/no question about each photo named, for asks no measure answers ("where she's laughing", "the hotel sign"):
    // Debug builds only (the op exists only there, and nothing is asked unless the host set window.luminaAsk). The Mac
    // sends the embedded preview at 768 px and the question (≤ 120 characters) to the vision model LM Studio already has
    // loaded on the loopback (SetsAskModel.see); it answers yes / no and why in a few words. The ask line shows its guess
    // from the measures first and this only refines it. `par` photos in flight (default 2); each(rel, r) as each lands.
    // Resolves to {rel: {yes, why, ms} | null}: null where no model answered or the photo wasn't read here.
    see: (rels, question, each, par) => {
      const out = {}, list = [], q = String(question || '').trim().slice(0, 120);
      for (const r of (Array.isArray(rels) ? rels : [])) { const P = window.luminaAsk ? previewAt.get(String(r)) : null; out[String(r)] = null; if (P) list.push([String(r), P]); }
      if (!list.length || !q) return Promise.resolve(out);
      const one = ([rel, P]) => native('askSee', { preview: P, question: q }).then(r => (r && typeof r === 'object' && typeof r.yes === 'boolean'
        ? { yes: r.yes, why: String(r.why || '').slice(0, 120), ms: Math.round(+r.ms || 0) } : null), () => null)
        .then(o => { out[rel] = o; if (typeof each === 'function') { try { each(rel, o); } catch (_) {} } });
      let at = 0; const lane = () => at < list.length ? one(list[at++]).then(lane) : null;
      return Promise.all(Array.from({ length: Math.max(1, Math.min(4, +par || 2)) }, lane)).then(() => out);
    },
    // Wide search (every build of Lumina; nothing is asked unless the host set window.luminaAsk): what the photos show,
    // in any wording, matched to one SigLIP 2 embedding per photo (SetsAskMatch: the model as Core ML inside the app, on
    // the Mac's Neural Engine; a Debug build can use the research server instead, LUMINA_ASK_SIGLIP=server). The Mac
    // builds the index in the background once a shoot is read and keeps it with the shoot; the models load on the first
    // ask or fill, never at launch. matchIndex() → { indexed, total, running, model, loaded } (model false: no model in this
    // build, or it did not load; loaded false: not in memory yet, and an ask waits for them). match({ content, look?, without?, rel?, ids? }) → null while nothing named is indexed, else
    // { scores: {path: 0 … 1}, cut, best, found, check, sure: [path], kept, keep: [path], by: {path: image|label|tags},
    // unsure: [path], without?, without_cut?, nearest?, looks, rel, model, ms }: a photo is kept when its score ≥ cut (rel × best;
    // rel 0.1 unless asked), and not when its without-score is at or above without_cut; keep is what the page shows (the image
    // match seconded by a label, an index word or the 4B; Vision's sure labels; the 4B index's words); unsure is the can't-tell
    // band (kept on SigLIP alone, a label under 0.6): the page counts it, never shows it, and a "not" never drops it.
    // found false = "nothing here looks like <content>": the 4B looks at the three best
    // (two yeses find it; check '4b'), or, without it, the words of the 4B index (check 'words'); in Release, where the
    // language-model ops are absent, a photo at 0.1 or above is the image match alone, the rest of the kept are the can't-tell
    // band and nearest is empty. look: a string, a list, or 'index' (looks from the 4B index's subject and tags for the
    // content's capitalised words; Debug). nearest, when nothing is found: [{phrase, n}], up to three things the closest photos
    // show instead ("closest: stream (5)"). ids: paths, default every photo read. Contract: side-session notes
    // ask-plan-format.md; numbers: Tools/vision-router, SHIPPING.md.
    matchIndex: rels => {
      const list = (Array.isArray(rels) ? rels.map(String) : [...previewAt.keys()]).map(r => previewAt.get(r)).filter(Boolean);
      if (!window.luminaAsk || !list.length) return Promise.resolve(null);
      return native('askSiglip', { items: list }).then(r => (r && typeof r === 'object' ? { indexed: +r.indexed || 0, total: +r.total || list.length, running: !!r.running, model: r.model || false, loaded: r.loaded !== false } : null), () => null);
    },
    match: q => {
      const o = q && typeof q === 'object' ? q : {}, content = String(o.content || '').trim();
      const list = (Array.isArray(o.ids) ? o.ids.map(String) : [...previewAt.keys()]).map(r => previewAt.get(r)).filter(Boolean);
      if (!window.luminaAsk || !content || !list.length) return Promise.resolve(null);
      const body = { items: list, content };
      if (typeof o.look === 'string' || Array.isArray(o.look)) body.look = Array.isArray(o.look) ? o.look.map(String) : o.look;
      if (o.without) body.without = String(o.without);
      if (typeof o.rel === 'number' && isFinite(o.rel)) body.rel = o.rel;
      if (o.check === false) body.check = false;
      return native('askMatch', body).then(r => (r && typeof r === 'object' && r.scores && typeof r.scores === 'object' ? r : null), () => null);
    },
    // The ask line's rewrite of a phrase it can't read (Debug builds: the op exists only there, and
    // nothing is asked unless the host set window.luminaAsk). The prompt is the line's own words for
    // this shoot (days, cameras, lenses, cards, what Vision saw, words read); the model runs on the
    // Mac (SetsAskModel, LM Studio on the loopback). Its answer is checked here before the page sees
    // it: a step the grammar can't read in full is dropped and named; a keep, un-keep, best or look
    // stays only if the person's own words ask for a change; a "can't" the grammar reads is no can't.
    // Resolves to { q: the phrase in the line's words ('' if no step survived), cant: [what it can't
    // do], ms, model } or null (no model answered). Nothing is applied. Tools/loose-phrasing/REPORT.md.
    askModel: (text, ctx) => {
      const A = window.LuminaAsk, q = String(text || '').trim().slice(0, 400);
      if (!window.luminaAsk || !A || !q) return Promise.resolve(null);
      ctx = ctx || A.context([]);
      const ok = st => { try { const r = A.parse(String(st) + ' ', ctx).st; return !!r.verb && !r.unknown.length; } catch (_) { return false; } };
      const EX = [
        ['hide the clips', ['not clips'], []], ['cars, sharpest first', ['car', 'sharpest first'], []],
        ['group the near-identical shots and let me take one from each', ['by similar', 'pick one'], []],
        ['print the good ones', [], ['print']], ['photos where you can read exit', ['says exit'], []],
        ['between noon and 1', ['between 12:00 and 13:00'], []], ['what shutter speed should I use', [], ['shutter speed advice']],
        ['clear blue skies I have not kept', ['blue sky not kept'], []], ['the 2 best evening shots of people', ['evening people best 2'], []],
        ['frames shot by my friend Tom', [], ['Tom']], ['bunch the alike frames, best first, then I take one per row', ['by similar', 'sharpest first', 'pick one'], []],
        ['give the evening ones a bit more light', ['evening brighter'], []], ['split by card', ['by source'], []],
        ['latest frames first', ['newest first'], []], ['street shots and make them moodier like film noir', ['street'], ['film noir look']]
      ].filter(e => e[1].every(ok));
      const L = a => (a || []).map(x => String(x)).join(', ');
      // each day with its weekday and date ("day 1 (Tue 1 Sep)"), so "Tuesday" or "the 2nd" lands on the day it was,
      // not on a guess; a day of the shoot counted from ctx.day0, the start of day 1 (local time)
      const dated = d => { if (ctx.day0 == null) return ''; const t = new Date(ctx.day0); t.setDate(t.getDate() + d - 1);
        return ' (' + t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '') + ')'; };
      const days = (ctx.dayHas && ctx.dayHas.length ? ctx.dayHas : Array.from({ length: ctx.days || 0 }, (_, i) => i + 1)).map(d => 'day ' + d + dated(d)).join(', ');
      const system = `You turn a photographer's request into steps for Lumina's ask line, a one-line search in a photo culling app.
Each step is a short phrase written ONLY with the words below. Steps run in order; each acts on what the one before left.
Anything asked for that no word below covers goes in "cant", named in 1-4 words. Never guess a nearby word for it, never invent words.
If nothing fits, steps is empty. Never add a step that was not asked for.

WHO (filters; several of different kinds = and; "X or Y" = either; "not X" removes):
- kind: photos, clips, raw, jpeg, phone
- day: ${days || 'day 1'} · part of day: morning, midday, afternoon, evening, night
  (write a day as "day N" only; a weekday or date is the day it fell on above; one that is not above goes in "cant")
- clock: before 9:30, after 18:00, between 14:00 and 16:00, around 7:15 · first N, last N (by time)
- decided: kept, unkept · where: this row, this stack, selected, everything
- quality: sharp, soft, in focus, focus missed, blown, fixable, gone, blue sky, grey sky, white sky, warm sky, eyes shut, eyes open, retakes, dark, bright, vertical, horizontal
- seen: sky, people, read (has text)
- camera: ${L(ctx.bodies) || 'none named'} · lens: ${L(ctx.lenses) || 'none named'} · card: ${L(ctx.sources) || 'none named'}
- things seen in this shoot: ${L((ctx.tags || []).slice(0, 120)) || 'not tagged yet'}, and the words ${L(Object.keys(A.WORDS.scene || {}))}
- words read on signs in this shoot: ${L((ctx.read || []).slice(0, 60)) || 'none'}, said as "says WORD"
WHAT (one per step; none = just show):
- keep, drop (un-keep), best N (the N with most detail), best of each burst
- by day, by camera, by lens, by source, by similar (rows of alike photos)
- brighter, darker, warmer, cooler, punchier, flatter (optionally an amount)
HOW (the canvas): rank by focus, sharpest first, in time order, newest first, in or out (a map of where each photo is sharp), pick one (one per row, the rest set aside), lock rows, unlock, tiebreak, no two alike

Everyday words → the words above (use the word on the right; never the everyday word itself):
soft ← blurry, blurred, mushy, smeared, out of focus, not sharp · sharp ← tack sharp, in focus
blown ← clipped, burnt, torched, hot highlights · fixable ← recoverable, can be pulled back · gone ← beyond saving, unrecoverable
eyes shut ← closed eyes, mid-blink · people ← humans, faces, someone, folks · clips ← video, footage, movies
kept ← keepers, picks, selects, favourites · unkept ← undecided, not decided yet · retakes ← repeats, dupes
warm sky ← golden hour · grey sky ← overcast, dull · dark ← too dark, murky · bright ← well lit
vertical ← portrait orientation, upright · horizontal ← landscape orientation, wide
by day ← per day, split by day, each day separately · by lens ← by glass, per lens · by camera ← per body · by similar ← in a row, alike together
in or out ← focus map, where it is sharp · pick one ← choose one per group, one per row, clear the rest
best of each burst ← one per burst, one keeper per burst, the pick of every burst · best N ← top N, N best
brighter ← lift, brighten, more light · darker ← darken, less light · punchier ← more pop, more contrast · flatter ← less contrast
newest first ← latest first, latest on top · sharpest first ← order by sharpness, sorted by sharpness, sharpest on top (an order, not a filter: it keeps every photo) · rank by focus ← sorted by focus, ordered by focus · first 1 ← the very first shot · everything ← all of them, go back to all, reset
half nine = 9:30
"cant" names only the part you could not turn into steps (2-4 words), never the whole request.

Examples:
${EX.map(([s, steps, cant]) => s + ' → ' + JSON.stringify({ steps, cant })).join('\n')}`;
      const CHANGE = /\b(keep|keeper|pick|choose|select|best|top|strongest|winners?|drop|reject|unpick|un-keep|unkeep|toss|bin|ditch|cull|brighten|brighter|lighter|darken|darker|lift|warm|warmer|cool|cooler|pop|punch|punchier|contrast|flatter|tone)\b/i;
      const FILL = new Set(['the', 'a', 'an', 'of', 'on', 'in', 'with', 'and', 'ones', 'stuff', 'shots', 'only', 'just', 'me', 'my', 'photos', 'show', 'from', 'to']);
      const exIn = new Set(EX.map(e => e[0]));
      const WEEKDAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b/i, ORDER = /\b(?:order(?:ed)?|sort(?:ed)?|rank(?:ed)?|arrange(?:d)?)\b/i, SHARPQ = /\b(?:sharp(?:ness|est|er)?|focus(?:ed)?|crisp(?:ness|est)?|detail)\b/i;
      // The words that narrow a set (a number, an ordinal, a weekday or month, a name: a capital past the first
      // word) that the line can't read must end in the rewrite or in a can't; a model that drops one ("the second
      // afternoon" → "afternoon") would widen the set without a word. Covered: the word itself in a step or a can't,
      // or a chip the phrase's own reading lacks that holds a number (one per number; "half nine" is one) or a name.
      // Measured on the eval's saved answers (Tools/loose-phrasing): no right rewrite flagged.
      const NUM = /^(?:\d[\d:.,]*(?:st|nd|rd|th|am|pm|h)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|dozen|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|final|half|quarter|noon|midnight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|yesterday|today|tonight|january|february|march|april|may|june|july|august|september|october|november|december)$/;
      const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’.:-]*/gu, NAMED = ['tag', 'read', 'body', 'lens', 'source', 'scene'];
      const narrowLost = (q, steps, cant, handled) => {
        try {
          const st0 = A.parse(q + ' ', ctx).st, unk = new Set((st0.unknown || []).map(w => String(w).toLowerCase()));
          const said = new Set((steps.join(' ') + ' ' + cant.join(' ')).toLowerCase().match(WORD) || []), want = [];
          (q.match(WORD) || []).forEach((w0, i) => {
            const w = w0.toLowerCase().replace(/[.:,'’-]+$/, ''), name = i > 0 && /^\p{Lu}/u.test(w0) && !/^I('|’|$)/.test(w0);
            if (!unk.has(w) || said.has(w) || (handled && handled.has(w)) || !(NUM.test(w) || name)) return;
            const p = want[want.length - 1];
            if (p && p.i === i - 1 && p.num && NUM.test(w)) { p.w += ' ' + w; p.i = i; } else want.push({ w, i, num: NUM.test(w) });
          });
          if (!want.length || !steps.length) return want.map(x => x.w);
          const inert = c => !c.not && ((c.k === 'where' && c.v === 'all') || (c.k === 'kind' && c.v === 'photo'));
          const key = st => new Set(st.scope.filter(c => !inert(c)).map(c => JSON.stringify(c)));
          const st1 = A.parse(steps.join(' , ') + ' ', ctx).st, k0 = key(st0);
          const fresh = [...key(st1)].filter(c => !k0.has(c)).map(c => JSON.parse(c));
          if (st1.verb && JSON.stringify(st1.verb) !== JSON.stringify(st0.verb)) fresh.push(st1.verb);
          if (JSON.stringify(st1.arr || {}) !== JSON.stringify(st0.arr || {})) fresh.push(st1.arr || {});
          const nums = fresh.filter(c => /\d/.test(JSON.stringify(c))).length, names = fresh.filter(c => NAMED.includes(c.k)).length;
          const wn = want.filter(x => x.num), wa = want.filter(x => !x.num);
          return [...(wn.length > nums ? wn : []), ...(wa.length > names ? wa : [])].map(x => x.w);
        } catch (_) { return []; }
      };
      const general = (q, user) => amLM({ system, user: user || q }).then(r => {
        if (!r || typeof r !== 'object' || !Array.isArray(r.steps)) return null;
        const steps = [], cant = [];
        for (const s0 of r.steps) { const s1 = String(s0).trim(); if (!s1) continue;
          if (exIn.has(s1) || !ok(s1)) { cant.push(s1); continue; }
          const v = A.parse(s1 + ' ', ctx).st.verb; if (v && ['keep', 'drop', 'best', 'look'].includes(v.k) && !CHANGE.test(q)) { cant.push(s1); continue; }
          steps.push(s1); }
        // an order asked for ("order based on sharpness", "sorted by focus") that came back as a filter ("sharp") or a
        // grouping ("by focus") keeps or splits photos it should only rank: it becomes "sharpest first" / "rank by focus";
        // an order still missing is said
        if (ORDER.test(q) && steps.length) { const arr = () => { try { return A.parse(steps.join(' , ') + ' ', ctx).st.arr || {}; } catch (_) { return {}; } };
          const swap = (re, to) => { if (arr().orderBy) return; const i = steps.findIndex(x => re.test(x)); if (i < 0) return; const t = steps[i].replace(re, to); if (ok(t)) steps[i] = t; };
          if (SHARPQ.test(q)) { swap(/\b(?:rows )?by focus\b/i, 'rank by focus'); swap(/\bsharp\b(?! first)/i, 'sharpest first'); }
          if (!arr().orderBy) cant.push((q.match(new RegExp(ORDER.source + '(?:\\s+(?:by|on|based on))?(?:\\s+\\w+)?', 'i')) || ['an order'])[0]); }
        // a weekday or date is the shoot's own day, never the model's guess: plumbing knows each day's date
        const handled = new Set();
        { const named = q.match(WEEKDAY), dayOf = {}; (ctx.dayHas || []).forEach(d => { if (ctx.day0 == null) return; const t = new Date(ctx.day0); t.setDate(t.getDate() + d - 1); dayOf[t.toLocaleDateString('en-GB', { weekday: 'long' }).toLowerCase()] = (dayOf[t.toLocaleDateString('en-GB', { weekday: 'long' }).toLowerCase()] || []).concat(d); });
          if (named && !/\bday \d/i.test(q)) { const w = named[0].toLowerCase().replace(/s$/, ''), want = dayOf[w] || [], all = (ctx.dayHas || []).length;
            for (let i = steps.length - 1; i >= 0; i--) { const t = steps[i].replace(/\bday \d+\b/gi, m => want.includes(+m.slice(4)) ? m : '').replace(/\s+/g, ' ').trim(); if (t !== steps[i]) { if (t && ok(t)) steps[i] = t; else steps.splice(i, 1); } }
            if (!want.length) cant.push(named[0]);
            else if (want.length === 1 && all > 1 && !steps.some(x => new RegExp('\\bday ' + want[0] + '\\b', 'i').test(x))) { if (steps.length && ok('day ' + want[0] + ' ' + steps[0])) steps[0] = 'day ' + want[0] + ' ' + steps[0]; else steps.unshift('day ' + want[0]); }
            handled.add(named[0].toLowerCase()); } }
        const have = new Set(steps.join(' ').toLowerCase().split(/\s+/));
        for (const c of (Array.isArray(r.cant) ? r.cant : [])) { const w = String(c).toLowerCase().split(/\s+/).filter(x => x && !FILL.has(x)); if (w.length && !ok(c) && !w.every(x => have.has(x))) cant.push(String(c)); }
        return { q: steps.join(', then '), cant: [...new Set([...narrowLost(q, steps, cant, handled), ...cant])].slice(0, 3), ms: +r.ms || 0, model: String(r.model || '') };
      }, () => null);
      // A place by name (the Bund, Nanjing Road): a word typed with a capital the line can't read, with the capitalised
      // words beside it. It means what a photo of it shows, so the model gets one narrow question: which of THIS shoot's
      // seen words would show it. Only words on that list survive; they replace the name in the phrase, joined with or
      // ("the Bund at night" → "the cityscape or skyscraper at night"), and the note says so. A name the shoot read on a
      // sign is "says NAME", no model. A place it doesn't know stays a can't.
      const places = q => {
        let st0; try { st0 = A.parse(q + ' ', ctx).st; } catch (_) { return Promise.resolve(null); }
        const unk = new Set((st0.unknown || []).map(w => String(w).toLowerCase())), spans = []; let cur = null;
        for (const m of q.matchAll(/[\p{L}][\p{L}'’-]*/gu)) { const w = m[0], cap = /^\p{Lu}/u.test(w) && w !== 'I';
          if (cap && cur && /^\s+$/.test(q.slice(cur.end, m.index))) { cur.end = m.index + w.length; cur.unk = cur.unk || unk.has(w.toLowerCase()); continue; }
          if (cur && cur.unk) spans.push(cur); cur = cap ? { start: m.index, end: m.index + w.length, unk: unk.has(w.toLowerCase()) } : null; }
        if (cur && cur.unk) spans.push(cur);
        if (!spans.length) return Promise.resolve(null);
        const tags = (ctx.tags || []).slice(0, 200), T = new Set(tags.map(t => String(t).toLowerCase())), R = new Set((ctx.read || []).map(t => String(t).toLowerCase()));
        const key = n => n.toLowerCase().replace(/^the\s+/, '').trim(), names = spans.map(x => q.slice(x.start, x.end)), asked = names.filter(n => !R.has(key(n)));
        const sys = `You place named places in a photo shoot's own words. For each place named, list 1 to 4 things from this list that a photo of it would most likely show, the most telling first: ${tags.join(', ')}.
Write each as "PLACE: thing, thing" in steps, PLACE as written. A place you don't know, or one nothing in the list would show, goes in cant, as written. Only words from the list.`;
        const go = asked.length && tags.length ? amLM({ system: sys, user: asked.join('; ') }) : Promise.resolve({ steps: [], cant: [], ms: 0 });
        return go.then(r => {
          const map = {}, st = (r && Array.isArray(r.steps)) ? r.steps : [];
          st.forEach(x => { const m = /^(.*?):\s*(.*)$/.exec(String(x)); const ws = (m ? m[2] : String(x)).split(/\s*(?:,|\bor\b)\s*/).map(w => w.toLowerCase().trim()).filter(w => T.has(w));
            const k = m ? key(m[1]) : (asked.length === 1 ? key(asked[0]) : ''); if (ws.length && !map[k]) map[k] = [...new Set(ws)].slice(0, 4); });  // the first answer per place
          let out = q; const cant = [], note = [];
          for (const x of [...spans].reverse()) { const n = q.slice(x.start, x.end), k = key(n), to = R.has(k) ? 'says ' + k : map[k] ? map[k].join(' or ') : null;
            if (to) { out = out.slice(0, x.start) + to + out.slice(x.end); note.unshift(n + ' = ' + to); } else cant.unshift(n); }
          return note.length ? { q: out, cant, note: 'read as ' + note.join('; '), ms: +(r && r.ms) || 0, model: String((r && r.model) || '') } : null;
        }, () => null);
      };
      // The plan reading (wide search, Debug; Tools/loose-phrasing/plan.mjs, REPORT.md "the plan reader"): beside the
      // rewrite, the model fills a plan: what kind of request it is, chips for what Lumina measures, and a free-text
      // CONTENT phrase, what the photos show, as written, for the image match (lumina.match, SigLIP 2). Only asked when
      // the host has the matcher. The rewrite referees: a request it read in full that names nothing seen stays its own.
      const today = () => places(q).then(p => {
        if (!p) return general(q);
        if (ok(p.q)) return { q: p.q, cant: p.cant.slice(0, 3), note: p.note, ms: p.ms, model: p.model };
        return general(p.q).then(r => r && { ...r, note: p.note, cant: [...new Set([...p.cant, ...(r.cant || [])])].slice(0, 3), ms: (+r.ms || 0) + p.ms });
      });
      // only while a matcher answers and has photos indexed (matchIndex), so with the server off the line is as it was
      // a follow-up to the ask showing ("what about bikes", "drop the blurry ones"): rewritten into the whole ask, edited
      // (as Ask Photos does with a follow-up), offered in the line like any reading; nothing applied
      if (ctx.showing) return general(q, 'Showing now: ' + String(ctx.showing).slice(0, 300) + '\nFollow-up: ' + q + '\nIf the follow-up changes what is showing, answer with the steps for the whole ask: what is showing, with the follow-up\'s change. Otherwise answer for the follow-up alone.');
      if (typeof window.lumina.match !== 'function' || typeof window.lumina.matchIndex !== 'function') return today();
      const rewrite = today();
      return Promise.resolve(window.lumina.matchIndex()).catch(() => null).then(ix => ix && ix.model !== false && ix.indexed > 0 ? withPlan(rewrite) : rewrite);
      function withPlan(rewrite) {
      const reads = w => { try { return A.parse(w + ' ', ctx).st.unknown.length === 0; } catch (_) { return false; } };
      const SEEN = new Set(['tag', 'scene']);
      const dayW = (ctx.dayHas && ctx.dayHas.length ? ctx.dayHas : Array.from({ length: ctx.days || 0 }, (_, i) => i + 1)).map(d => ({ w: 'day ' + d, label: 'day ' + d + dated(d) }));
      const V = { days: dayW, parts: ['morning', 'midday', 'afternoon', 'evening', 'night'], bodies: ctx.bodies || [], lenses: ctx.lenses || [], cards: ctx.sources || [], read: (ctx.read || []).slice(0, 60),
        quality: ['sharp', 'soft', 'in focus', 'focus missed', 'blown', 'fixable', 'gone', 'blue sky', 'grey sky', 'white sky', 'warm sky', 'eyes shut', 'eyes open', 'retakes', 'dark', 'bright', 'vertical', 'horizontal', 'legible', 'people', 'sky', 'read'].filter(reads),
        orders: ['sharpest first', 'rank by focus', 'in time order', 'newest first', 'best match first'], groups: ['by day', 'by camera', 'by lens', 'by source', 'by similar'],
        actions: ['show', 'keep', 'drop', 'best', 'best of each burst', 'pick one', 'brighter', 'darker', 'warmer', 'cooler', 'punchier', 'flatter', 'in or out', 'lock rows'] };
      const S = (content, chips = [], without = '') => ({ content, without, chips: chips.map(([slot, value]) => ({ slot, value })) });
      const PEX = [
        ['hide the clips', { request: 'do', steps: [S('', [['kind', 'clips']])], cant: [] }],
        ['cars, sharpest first', { request: 'do', steps: [S('cars', [['order', 'sharpest first']])], cant: [] }],
        ['buildings lit up at night', { request: 'do', steps: [S('buildings lit up', [['part', 'night']])], cant: [] }],
        ['the 2 best evening shots of people', { request: 'do', steps: [S('', [['part', 'evening'], ['quality', 'people'], ['action', 'best'], ['count', '2']])], cant: [] }],
        ['harbour views but no boats, between noon and 1', { request: 'do', steps: [S('harbour views', [['after', '12:00'], ['before', '13:00']], 'boats')], cant: [] }],
        ['group the near-identical shots and let me take one from each', { request: 'do', steps: [S('', [['group', 'by similar']]), S('', [['action', 'pick one']])], cant: [] }],
        ['give the evening ones a bit more light', { request: 'do', steps: [S('', [['part', 'evening'], ['action', 'brighter']])], cant: [] }],
        ['the misty mountain ones that came out soft', { request: 'do', steps: [S('misty mountains', [['quality', 'soft']])], cant: [] }],
        ['frames shot by my friend Tom', { request: 'do', steps: [], cant: ['shot by Tom'] }],
        ['Tom laughing', { request: 'do', steps: [S('Tom laughing')], cant: [] }],
        ['what shutter speed should I use', { request: 'question', steps: [], cant: ['a question'] }],
        ['print the good ones', { request: 'do', steps: [], cant: ['print'] }],
        ['tell me a story about this trip', { request: 'chat', steps: [], cant: ['not about photos'] }],
        ['which shots came out too dark?', { request: 'do', steps: [S('', [['quality', 'dark']])], cant: [] }],
        ['anything before 8 on the first day', { request: 'do', steps: [S('', [['day', 'day 1'], ['before', '08:00']])], cant: [] }],
        ['the last 5 frames, newest first', { request: 'do', steps: [S('', [['last', '5'], ['order', 'newest first']])], cant: [] }],
        ['keep the sharp ones of the red car', { request: 'do', steps: [S('the red car', [['quality', 'sharp'], ['action', 'keep']])], cant: [] }],
        ['who is that in the red coat', { request: 'question', steps: [], cant: ['a question'] }]];
      const GLOSS = system.slice(system.indexOf('Everyday words'), system.indexOf('\nExamples:')).replace(/the words above/g, 'the chips\' words');
      const psys = `You read a photographer's request in Lumina, a photo culling app, and fill a plan. You never answer in words.
request: "do" when it asks to find, sort, group, mark or adjust photos — including asking WHICH photos ("which ones are…?", "any … ?",
"the ones where…"): that is a find; "question" when it asks for a fact, a name, a count or advice (who is, why, how many, what should I…);
"chat" for anything not about these photos (a joke, a caption, the weather, posting); "unclear" when you cannot tell. Only "do" has steps.
steps: one per thing to do in turn ("then"); each acts on what the one before left. A step has:
- content: what the photos SHOW (things, places, people by name, scenes, moods), copied from the request in its own words, short.
  Leave out words you put in chips. Empty when the request names nothing seen. Never translate it into other words.
- without: what the photos must NOT show, in the request's words, or empty.
- chips: what Lumina measures itself, {slot, value}, the value exactly one of the slot's words:
  - says (a word read on a sign in the photo): ${V.read.join(', ') || 'none'}
  - day: ${V.days.map(d => d.label).join(', ') || 'none'} (a weekday or date is the day it fell on; one not here → cant) · part: ${V.parts.join(', ')}
  - after (later than), before (earlier than), around (near that time): HH:MM 24 h · first: N earliest · last: N latest
  - camera: ${V.bodies.join(', ') || 'none'} · lens: ${V.lenses.join(', ') || 'none'} · card: ${V.cards.join(', ') || 'none'}
  - quality / not quality: ${V.quality.join(', ')}
  - decided: kept, unkept · kind: photos, clips, raw, jpeg, phone · where: this row, this stack, selected
  - order (sorts, keeps every photo): ${V.orders.join(', ')} · group (rows): ${V.groups.join(', ')}
  - action: ${V.actions.join(', ')} — keep / drop / best / a look only when the request asks to keep, reject, choose or change the look;
    count: N for best ("best 5", "top 10", "the single best" = 1)
cant: each part that is neither something seen nor a chip (an action Lumina can't do, who took a photo), 1-4 words.
Examples:
${PEX.map(([s, f]) => s + ' → ' + JSON.stringify(f)).join('\n')}

${GLOSS}`;
      // everyday word → the line's word (the glossary): content that only says what a chip measures is that chip
      const EVERYDAY = new Map();
      for (const seg of GLOSS.split('\n').slice(1).join(' · ').split(/\s+·\s+/)) { const [to, from] = seg.split(/\s*←\s*/); if (!from) continue;
        for (const f of from.replace(/\([^)]*\)/g, '').split(/\s*,\s*/)) if (f.trim()) EVERYDAY.set(f.trim().toLowerCase(), to.trim()); }
      const GENERIC = new Set(['shots', 'shot', 'stuff', 'ones', 'one', 'photos', 'photo', 'pics', 'pictures', 'frames', 'images', 'the', 'a', 'an', 'or', 'and', 'with', 'of', 'in', 'from', 'that', 'are', 'were', 'very', 'really', 'all', 'any', 'already', 'i', 'my', 'skies', 'sky', 'highlights']);
      const lc = xs => new Map(xs.map(x => [String(x).toLowerCase(), x]));
      const LW = { says: lc(V.read), day: lc(V.days.map(d => d.w)), part: lc(V.parts), camera: lc(V.bodies), lens: lc(V.lenses), card: lc(V.cards), quality: lc(V.quality),
        decided: lc(['kept', 'unkept']), kind: lc(['photos', 'clips', 'raw', 'jpeg', 'phone']), where: lc(['this row', 'this stack', 'selected']), order: lc(V.orders), group: lc(V.groups), action: lc(V.actions) };
      LW['not quality'] = LW.quality;
      const lineWords = phrase => { let rest = ' ' + phrase.toLowerCase().replace(/[^\p{L}\p{N}:' -]+/gu, ' ') + ' '; const got = [];
        const known = [...EVERYDAY.keys(), ...LW.quality.keys(), 'kept', 'unkept', 'keepers', ...V.parts].sort((a, b) => b.length - a.length);
        for (const k of known) { const re = new RegExp(' ' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' ', 'g'); if (re.test(rest)) { got.push(EVERYDAY.get(k) || LW.quality.get(k) || k); rest = rest.replace(re, ' '); } }
        return rest.split(/\s+/).filter(w => w && !GENERIC.has(w)).length ? null : got; };
      // content as the visible thing alone: generic words, day numbers, counts and what the line measures go
      const visible = content => { const ws = String(content || '').split(/\s+/).filter(Boolean), out = [];
        for (let i = 0; i < ws.length; i++) { const w = ws[i], lw = w.toLowerCase().replace(/[^\p{L}\p{N}'-]/gu, '');
          if (!lw || GENERIC.has(lw) && !['the', 'of', 'in', 'with', 'and', 'or', 'a', 'an'].includes(lw) || /^\d+$/.test(lw)) continue;
          if (lw === 'day' && /^\d+$/.test(ws[i + 1] || '')) { i++; continue; }
          let st = null; try { st = A.parse(lw + ' ', ctx).st; } catch (_) {}
          if (st && !st.unknown.length && st.scope.length && st.scope.every(c => !SEEN.has(c.k) && !['part', 'has'].includes(c.k))) continue;
          if (st && !st.unknown.length && !st.scope.length && st.verb && st.verb.k !== 'show') continue;
          out.push(w); }
        return out.join(' ').replace(/[“”"]/g, '').replace(/\s+(?:for|from|to)\s+(?:a|an|the)?\s*$/i, '').replace(/^(?:(?:the|of|in|with|and|or|a|an)\s+)+|(?:\s+(?:the|of|in|with|and|or|a|an))+$/gi, '').trim(); };
      const compile = form => {
        if (!form || form.request !== 'do') return { request: form ? form.request : 'unclear', steps: [], left: (form && form.cant) || [] };
        const steps = [], left = (form.cant || []).map(String);
        for (const s of form.plan || []) {
          const by = {}; let n = null, fl = null;
          for (const c of s.chips || []) { const v = String(c.value || '').trim(), k = c.slot;
            if (k === 'after' || k === 'before' || k === 'around') { const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(v); if (m) (by[k] = by[k] || []).push(m[1] + ':' + (m[2] || '00')); else if (v) left.push(v); continue; }
            if (k === 'count') { if (/^\d+$/.test(v)) n = +v; continue; }
            if (k === 'first' || k === 'last') { fl = k + ' ' + (/^\d+$/.test(v) ? v : '1'); continue; }
            const hit = LW[k] && LW[k].get(v.toLowerCase()); if (hit) (by[k] = by[k] || []).push(hit); else if (v) left.push(v); }
          const w = [], one = k => (by[k] || [])[0], or = k => (by[k] || []).join(' or ');
          for (const k of ['kind', 'where', 'decided']) if (one(k)) w.push(one(k));
          for (const k of ['day', 'part', 'camera', 'lens', 'card']) if (or(k)) w.push(or(k));
          for (const k of ['after', 'before', 'around']) if (one(k)) w.push(k + ' ' + one(k));
          for (const t of by.says || []) w.push('says ' + t);
          for (const t of by.quality || []) w.push(t); for (const t of by['not quality'] || []) w.push('not ' + t);
          let content = String(s.content || '').trim(), without = String(s.without || '').trim();
          const line0 = w.join(' ').toLowerCase();
          if (content) { const lw = lineWords(content); if (lw && lw.every(reads)) { for (const x of lw) if (!line0.includes(x.toLowerCase())) w.push(x); content = ''; } }
          if (without) { const lw = lineWords(without); if (lw && lw.every(x => reads('not ' + x))) { for (const x of lw) w.push(x === 'kept' || x === 'keepers' ? 'unkept' : 'not ' + x); without = ''; } }
          if (fl) w.push(fl); if (one('group')) w.push(one('group'));
          const ord = one('order'), a = one('action');
          if (ord && ord !== 'best match first') w.push(ord);
          if (a === 'best') w.push('best' + (n ? ' ' + n : '')); else if (a && a !== 'show') w.push(a);
          content = visible(content); without = visible(without);
          if (!w.length && !content && !without) continue;
          // the time of day stays in the content as written ("at night"): it helps the image match; the filter ran first
          if (content && by.part) { const m = q.match(new RegExp('\\b(?:at|in the|by|during the)\\s+(?:' + by.part.join('|') + ')\\b', 'i')); if (m && !content.toLowerCase().includes(m[0].toLowerCase())) content += ' ' + m[0]; }
          steps.push({ line: w.join(' '), content: content || null, without: without || null });
        }
        // a thing the line itself reads as seen here that the model left out is put back: a dropped thing widens the set
        if (steps.length) { let st0 = null; try { st0 = A.parse(q + ' ', ctx).st; } catch (_) {}
          const all = steps.map(x => (x.content || '') + ' ' + (x.without || '') + ' ' + x.line).join(' ').toLowerCase();
          for (const c of (st0 ? st0.scope : []).filter(c => SEEN.has(c.k) && !c.or)) { const v = String(c.v).toLowerCase();
            if (!all.includes(v) && q.toLowerCase().includes(v)) { const t = steps.find(x => x.content) || steps[0]; t.content = t.content ? t.content + ' with ' + c.v : String(c.v); } } }
        return { request: 'do', steps, left: [...new Set(left)] };
      };
      const planned = amLM({ system: psys, user: q, plan: true }).then(r => (r && typeof r === 'object' && Array.isArray(r.plan) ? { ...compile(r), ms: +r.ms || 0, model: String(r.model || '') } : null), () => null);
      const SAY = { question: 'a question, not a search', chat: 'not about these photos' };
      // read in full, nothing seen: the line's own, whatever the plan says, so it is the answer as soon as the rewrite is in
      // (~0.3 s) and the plan reading (~0.7-1 s, measured 2026-12-03) is not waited for
      const own = r => { if (!(r && r.q && !r.cant.length && !r.note)) return false; let st0 = null; try { st0 = A.parse(r.q.split(/,\s*then\s+/).join(' , ') + ' ', ctx).st; } catch (_) {} return !(st0 && st0.scope.some(c => SEEN.has(c.k))); };
      return Promise.resolve(rewrite).then(r => own(r) ? r : Promise.all([rewrite, planned]).then(([r, p]) => {
        if (!p) return r;
        if (p.request !== 'do') return r && r.q ? r : { q: '', cant: [], say: SAY[p.request] || 'not sure what to look for', ms: p.ms, model: p.model };
        if (own(r)) return r;
        const i = p.steps.findIndex(s => s.content || s.without);
        if (i < 0) return r || (p.steps.length ? { q: p.steps.map(s => s.line).filter(Boolean).join(', then '), cant: p.left.slice(0, 3), ms: p.ms, model: p.model } : { q: '', cant: p.left.slice(0, 3), ms: p.ms, model: p.model });
        const s = p.steps[i], lines = p.steps.map(x => x.line).filter(Boolean).filter(ok);
        const quote = '“' + (s.content || '') + '”' + (s.without ? ' without “' + s.without + '”' : '');
        return { q: (quote + ' ' + lines.join(', then ')).trim(), content: s.content, without: s.without, cant: p.left.slice(0, 3), ms: p.ms, model: p.model, plan: p };
      }));
      }
    },
    // A question asked of the shoot's signals (Debug builds; a Release app answers null): which
    // photos, in what order. q = { of, where: [{ key, min, max, is }], rank, limit }: `of` is what
    // is judged in each photo ('subject', the default, which is the frame when there is no subject
    // of size; 'frame'; or a kind: 'person', 'face', 'object', 'animal', 'sky', 'background');
    // a where's key is one of lumina.signals' numbers on that thing ('sharp', 'blown.gone', …,
    // 'frame.high' for the frame's) with min / max, or a verdict with is: focus 'on' | 'behind',
    // highlights 'none' | 'there' | 'rebuild' | 'gone', sky 'none' | 'white' | 'dark' | 'blue' |
    // 'warm' | 'grey'; rank is a key or a list, '-' in front for
    // largest first. `paths` defaults to every photo read. Resolves to { rows: [{ path, of,
    // values, focus, highlights, sky }], passed, failed, without, unknown, measured, total }: unknown
    // counts photos a needed number could not be measured for (never passed, never failed), and
    // measured of total says how much of the shoot the answer covers so far; the Mac measures the
    // rest in the background, so ask again. Null for a question it can't read.
    query: (q, paths) => {
      const items = (Array.isArray(paths) ? paths.map(String) : [...previewAt.keys()]).map(p => previewAt.get(p)).filter(Boolean);
      if (!items.length || !q || typeof q !== 'object') return Promise.resolve(null);
      return native('signalsQuery', { query: q, items }).then(r => (r && typeof r === 'object' && Array.isArray(r.rows) ? r : null), () => null);
    },
    // Sensor dust across a shoot, found by the Mac on the embedded previews (never a RAW decode).
    // Takes photo paths (best: one per stack, different scenes, stopped down); resolves to
    // { frames, unread, groups: [{ size: [w, h], frames, spots }], photos: { path: spots }, stored: { path: spots } },
    // where a spot is { x, y, r, depth, hits, frames }: x, y fractions of the picture (upright in photos,
    // as stored in groups and stored: what retouchXmp takes), r a fraction of the stored width. Each photo
    // with spots is then lifted by the develop when its look has dust:1. Null when no path has a preview.
    dust: paths => {
      const items = (Array.isArray(paths) ? paths : []).map(p => previewAt.get(String(p))).filter(Boolean);
      if (!items.length) return Promise.resolve(null);
      return native('dust', { items }).then(r => (r && typeof r === 'object' ? r : null), () => null);
    },
    // Better removal (Debug builds only: the op exists only there, and so does this), through Tools/removal's helper on this
    // Mac. ready(): the helper's state ({ job, how, tries, step, steps, finishing, pick }), null when it isn't running.
    // pick(photo path, [{x, y, in}]): the outline of what is under the clicks (a mask as lumina.masks gives one), or null.
    // show(outline | null): the Mac draws it on the canvas; false when the page has to. run({rel, look, outline, name, id}):
    // takes it out, about a minute: { id, how, left, tries, ms } (the id goes in the look's `fix:`), { stopped } or { error }.
    removal: {
      ready: () => native('removal', { do: 'ready' }).then(r => (r && typeof r === 'object' ? r : null), () => null),
      pick: (rel, points) => { const P = previewAt.get(String(rel)); return !P ? Promise.resolve(null) : native('removal', { do: 'pick', preview: P, points }).then(r => (r && typeof r === 'object' ? r : null), () => null); },
      show: outline => native('removal', { do: 'show', outline: outline || null }).then(r => r === true, () => false),
      run: o => { const hit = current && current.data ? photoAt(current, o.rel)[1] : null;
        return native('removal', { do: 'run', rel: String(o.rel), model: (hit && hit.model) || null, look: String(o.look || ''), outline: o.outline, name: String(o.name || ''), job: String(o.id) }).then(r => (r && typeof r === 'object' ? r : { error: 'this photo can’t be read here' }), () => ({ error: 'the app gave no answer' })); },
      stop: id => native('removal', { do: 'stop', job: String(id) }).then(() => true, () => false),
    },
    // Exports a crash or kill cut short, found at launch (SetsExportJournal.recover): the page says so
    // once on Open (CHANGES-v0.04 D3). [{folder, done, planned, cleaned}], newest first.
    cutShort: Array.isArray(cfg.cutShort) ? cfg.cutShort : [],
    // Help ▸ Acknowledgements (Prompt 7): the bundled THIRD-PARTY-NOTICES.txt.
    notices: () => native('notices', {}),
    // Settings ▸ Failure report (roadmap P4): this launch's local report (crashes, hangs, slow steps, files
    // that couldn't be read, model fallbacks), as text after the user's click; the page copies it. Reveal
    // shows the file in Finder. The page never reads the file itself, and nothing is sent anywhere.
    report: () => native('report', { what: 'text' }),
    revealReport: () => native('report', { what: 'reveal' }),
    // Warm-ahead lists from Sets and Edit (BRIDGE-v0.03 §6).
    prefetch: list => prefetch(list),
    // The page's events (BRIDGE-v0.03 §3): flow, moved, stayed, readEnd, leadReady, shifted, openCancel.
    // Esc on "Opening <name>…" cancels the listing, so a late answer can't open the folder.
    // The hand kit's detent tick (Edit's soft stops): a Force Touch haptic on the Mac; nothing in a browser.
    haptic: kind => { try { Promise.resolve(native('haptic', { kind: String(kind || 'alignment') })).catch(() => {}); } catch (_) {} },
    emit: (type, detail) => {
      events.push({ type, detail, t: Math.round(performance.now()) }); if (events.length > 200) events.shift();
      if (type === 'openCancel') native('openCancel', {}).catch(() => {});
    },
  });
  // Handoff's file view (Prompt 27, `window.lumina.files`): the drives and folders Lumina may look inside, the search,
  // copies (never moves), renames, Save to, and the files Handoff saved. The Mac checks every path (SetsBridge filesOp).
  window.lumina.files = {
    places: () => native('filesPlaces', {}),
    dirList: (path) => native('filesDirList', { path: String(path || '') }),
    placeAdd: (at, why) => native('filesPlaceAdd', { at: at ? String(at) : null, why: why === 'save' ? 'save' : null }),   // why 'save': the Save-to dock's Choose…, worded as one
    placeRemove: (path) => native('filesPlaceRemove', { path: String(path || '') }),
    dirMake: (parent, name) => native('filesDirMake', { parent: String(parent || ''), name: String(name || '') }),
    saveToChoose: () => native('filesSaveToChoose', {}),
    saveToAsk: () => native('filesSaveToAsk', {}),
    saveToSet: (path) => native('filesSaveToSet', { path: String(path || '') }),
    reveal: (paths) => native('filesReveal', { paths: (paths || []).map(String) }),
    savedCheck: (list) => native('filesSavedCheck', { list: (list || []).map(e => ({ id: String(e && e.id), at: Number(e && e.at) || 0, paths: ((e && e.paths) || []).map(String) })) }),
    savedText: (path) => native('filesSavedText', { path: String(path || '') }),
    // Open's tethers: where the RAWs are on a drive Lumina may look in (folders, counts, newest dates), and one of
    // those folders opened in Pick.
    rawSurvey: (path) => native('filesRawSurvey', { path: String(path || '') }),
    // true: the open started; 'busy': a folder is still being read; false: no page yet.
    // Open's New shoot: the open shoot is saved and closed (File ▸ Close Shoot), so the next source starts one.
    // Open's Folder tile: Lumina's folder panel beside its window, toggled ({ no: true } where the Mac can't, and the page shows the sheet).
    folderBeside: () => cfg.parity ? Promise.resolve({ no: true }) : native('folderBeside', {}).then(r => r || { no: true }, () => ({ no: true })),
    newShoot: () => { if (reading) return Promise.resolve('busy'); window.__lumina.closeShoot(); return native('closeShoot', {}).then(() => true, () => true); },
    // `opt.add`: into the shoot that is open; `opt.stay`: the step stays where it is (Open).
    openAt: (path, opt) => { const l = window.__lumina && window.__lumina.logic(); if (!l || !path) return Promise.resolve(false); if (reading) return Promise.resolve('busy'); l.openFolder(true, String(path), opt || null); return Promise.resolve(true); },
    dirSearch: (q, o) => native('filesDirSearch', { q: String(q || ''), opts: { roots: ((o && o.roots) || []).map(String), after: o && o.after != null ? String(o.after) : null, limit: Number(o && o.limit) || 50 } }),
    copyInto: (items) => native('filesCopyInto', { items: (items || []).map(m => ({ from: String(m && m.from), to: String(m && m.to) })) }),
    dirRename: (path, name) => native('filesDirRename', { path: String(path || ''), name: String(name || '') }),
    trash: (paths) => native('filesTrash', { paths: (paths || []).map(String) }),
    putBack: (items) => native('filesPutBack', { items: (items || []).map(x => ({ path: String(x && x.path), trashed: String(x && x.trashed) })) }),
    openInLightroom: (paths) => native('filesOpenInLightroom', { paths: (paths || []).map(String) }),
  };
  const events = [];
  // A Release app (`loopback: false`) has no model on the Mac's loopback: no askModel, askLocate, askSee or askIndex op. The page
  // then sees no lumina.askModel / locate / askIndex, and sends a word it can't read to the image match instead.
  if (cfg.loopback === false) { delete window.lumina.askModel; delete window.lumina.locate; delete window.lumina.see; delete window.lumina.askIndex; delete window.lumina.ages; delete window.lumina.people; /* who is who: a Debug op too */ }
  // Nor, without `signals: true`, the signals ops (SetsSignals, SetsFaces' fill; Debug and the probe's builds): no lumina.signals / query / facesFill.
  if (cfg.signals === false) { delete window.lumina.signals; delete window.lumina.query; }
  if (!cfg.debug) delete window.lumina.removal;   // better removal: Debug builds only
  if (cfg.signals === false || cfg.debug === false) delete window.lumina.facesFill;   // the eyes pass: Debug builds only (SetsBridge has no facesFill in Release)
  // Parity mode (test only): the storage meter is measured the prototype's way (see patch), so the page
  // must not ask the Mac for its working files either; it asks on mount, before patch runs.
  // The Save-to dock, too: with no `files`, the page shows the prototype's demo destinations in both twins.
  if (cfg.parity) { delete window.lumina.workingFiles; delete window.lumina.workingFilesScan; delete window.lumina.workingFilesFree; delete window.lumina.report; delete window.lumina.revealReport; delete window.lumina.files; }

  const loadRecents = async logic => {
    const list = await native('recents', {});
    if (!Array.isArray(list)) return;
    window.lumina.shoots = list;
    logic.constructor.SHOOTS = cfg.parity ? list.concat((window.LuminaV4 && LuminaV4.SHOOTS) || []) : list;
    logic.forceUpdate && logic.forceUpdate();
  };

  const patch = logic => {
    if (logic.__luminaPlumbed) return;
    logic.__luminaPlumbed = true;
    const gaps = missing(logic);
    if (gaps.length) { native('ready', { missing: gaps }); return; }
    if (switchKept()) { switchBack = 'waiting'; if (typeof logic.landGo === 'function') logic.landGo(true); }
    if (typeof logic.outLand === 'function') logic.outLand();

    // Parity mode (test only): the storage meter (header, Save) counts the Mac's working files in the app
    // and the browser's own storage in the prototype. Measure it the prototype's way so the twins compare.
    // Handoff's file view does the same: the sample shoot's drives come from the page's own stand-in
    // (hoHost), and the view is built as the prototype builds it.
    if (cfg.parity) for (const k of ['cacheParts', 'cacheView', 'hoHost', 'handoffView', 'teHost']) {
      if (typeof logic[k] !== 'function') continue;
      const f = logic[k].bind(logic), C = logic.constructor;
      logic[k] = () => { const app = C.app; C.app = () => false; try { return f(); } finally { C.app = app; } };
    }

    // The ask line's open and typing rest wake the Mac's models and read ahead (askWarmNow / askTyping, Debug): the page's own
    // methods run first and unchanged; these only start background work on the Mac.
    // (until the page calls them itself: ask-query's askOpen / askCount hooks; then these step aside, so each runs once)
    if (typeof logic.askOpen === 'function' && !/askWarmNow/.test(String(logic.askOpen))) { const f = logic.askOpen; logic.askOpen = function (...a) { const r = f.apply(this, a); try { if (typeof window.lumina.askWarmNow === 'function') window.lumina.askWarmNow(); } catch (_) {} return r; }; }
    if (typeof logic.askCount === 'function' && !/askTyping/.test(String(logic.askCount))) { const f = logic.askCount; logic.askCount = function (...a) { const r = f.apply(this, a); try { const k = this.state.ask; if (k && !k.min && k.q && typeof window.lumina.askTyping === 'function') window.lumina.askTyping(k.q); } catch (_) {} return r; }; }

    // The Edit step's photos (Edit v22 reads them through window.luminaShoot = editShoot). The page
    // names a photo by its file name without the folder or extension, so the canvas could not find
    // it: give each one its path in the opened folder as `rel` (the page's rel(p) prefers it), and the
    // RAW's own as-shot white balance once the Mac has read it (`asShot`, from the canvas's base).
    const editShoot0 = logic.editShoot.bind(logic);
    logic.editShoot = () => {
      const s = editShoot0(); if (!s || !Array.isArray(s.P)) return s;
      const name = shootName(logic);
      for (const p of s.P) { const f = logic.data.byId[p.id], k = keyOf(f); if (!f || !k) continue; p.rel = name + '/' + k; applyAsShot(p); }
      return s;
    };

    // After a folder is read: remember the shoot and bring its decisions back.
    const afterRead = async () => {
      if (!logic.real || !logic.real.length) { logic._postLoad = null; return; }
      const info = logic.state.realInfo || {};
      const first = logic.real.map(p => p.date).filter(Boolean).sort()[0] || '';
      // One RAW per body: the Mac measures each body's decoder map once (RAW 9 §1) for the shoot header.
      const bodies = {}; for (const p of logic.real) { const m = p.model || '?', k = keyOf(p); if (m && k && !bodies[m]) bodies[m] = (info.name || '') + '/' + k; }
      // the read's end → the saved session back on the page (ms since the page loaded): the decisions show only then
      const tRead = performance.now();
      const r = await native('shootOpened', { name: info.name, n: logic.real.length, date: first, bodies, sent: Date.now() });
      shootId = r && r.id; lastSaved = ''; base = null; savedKeepers = null;
      edit.header(r && r.header);
      // the ask line's planner (Debug): readied now, so the first ask after ⏎ doesn't wait for LM Studio's load (the Mac does it at .utility)
      if (window.luminaAsk && typeof window.lumina.askPlannerWarm === 'function') window.lumina.askPlannerWarm();
      // and the vision model the found check asks, which after a relaunch answers its first photo in up to ~18 s (askWarmNow)
      if (window.luminaAsk && typeof window.lumina.askWarmNow === 'function') window.lumina.askWarmNow();
      // The Mac lets the canvas go when a shoot opens. A photo already in Edit (the read ended under
      // it) goes back on, at the rect the page last gave.
      if (ed.rel) { const rel = ed.rel, look = ed.look; ed.rel = null; edit.enter(rel, look).then(() => { if (ed.rel === rel && ed.rect) edit.layout(ed.rect, ed.visible || ed.force, { holes: ed.holes, force: ed.force }); }).catch(() => {}); }
      const live = !!(logic._readEnd && logic._readEnd.stay);
      if (r && r.session) { try { restore(logic, JSON.parse(r.session), live); } catch (_) {} }
      logic._openT = { readEnd: Math.round(tRead), restored: Math.round(performance.now()), session: !!(r && r.session) };
      // Decisions made while the folder was read aren't in the session yet: the next save sends them.
      lastSaved = live ? '' : JSON.stringify(snapshot(logic));
      // The page's landView(), now that a saved session's decisions count. A fresh read opens
      // in Pick (the page's editFirstUpTo is 0 unless a host sets it; then a shoot that small, undecided, opens in Edit).
      const post = logic._postLoad;
      logic._postLoad = null;
      if (post) {
        let sessionDecided = false;
        if (r && r.session) { try { const saved = JSON.parse(r.session); sessionDecided = !!(saved.marks && Object.keys(saved.marks).length); } catch (_) {} }
        const decided = sessionDecided || (typeof logic.decidedN === 'function' && logic.decidedN() > 0);
        const to = post.early ? logic.state.view : landTo(post.remembered, decided);
        if (logic.state.view !== to) logic.setView(to, true);
        if (to === 'cull' && !post.moved) { logic._landT = Date.now(); setTimeout(() => logic.land(), 0); }
      }
      { const k = switchKept(); if (k && k.id && k.id === shootId && Date.now() - (k.at || 0) < 3600e3) setTimeout(() => putBack(logic, k), 30); }
      loadRecents(logic);
    };

    // Opening a folder reads it natively. The steps and wording are the page's own onDir; only
    // where the bytes come from differs.
    const openFolder0 = logic.openFolder.bind(logic);
    // Several folders dropped together: listed first, so photos or video is asked once for all of them, then read in turn.
    dropSeveral = async n => {
      const Ls = [], had = !!(lastL && logic.real && logic.real.length);
      for (let i = 0; i < n; i++) await logic.openFolder(true, null, { drop: true, more: i > 0, joins: had || Ls.length > 0, hold: Ls });
      if (!Ls.length || await pickSide(Ls, had) !== 'photos') return;
      for (const L of Ls) { if (!L.add) await readNew(L, null, { drop: true, stay: true }); else if ((L.files || []).length) await joinSource(L); }
    };
    // A source added to the open shoot (a folder, or AirDrop's arrivals): its listing and the shoot's are read as
    // one, and the step stays where it is.
    // ⌘Z takes the source back out: the shoot is read again as it was before the add (decisions come back from the
    // session, written first), as long as nothing else was added since. Nothing on disk changes either way.
    joinSource = async L => {
      const before = lastL;
      shelfSet = L.shelf ? new Set(L.shelf) : null;
      const had = logic.real.length, join = k => { const seen = new Set((L[k] || []).map(x => (x && x.rel) || x)); return (lastL[k] || []).filter(x => !seen.has((x && x.rel) || x)).concat(L[k] || []); };
      const U = Object.assign({}, lastL, { files: join('files'), xmp: join('xmp'), others: join('others'), skippedXmp: join('skippedXmp'), unreadableXmp: join('unreadableXmp') });
      lastL = U; stayOpen = true;
      try { await ingest(U); await afterRead(); } finally { stayOpen = false; }
      const n = (logic.real || []).length - had;
      logic.say(n > 0 ? 'added ' + n + ' photo' + (n === 1 ? '' : 's') + ' from ' + (L.source || 'that folder') : 'nothing new · those photos are in this shoot');
      if (n <= 0) return;
      const added = lastL, label = 'add ' + n + ' from ' + (L.source || 'that folder');
      const fn = async () => {
        if (lastL !== added) return logic.say('can’t take ' + (L.source || 'that folder') + ' out · more was added since');
        if (reading) return logic.say('Still reading · try again in a moment');
        saveNow(true);
        lastL = before; stayOpen = true;
        try { await ingest(before); await afterRead(); } finally { stayOpen = false; }
        if (L.source === 'the card') cardIn = false;   // added only when it was not in (lumina.addCard)
        logic.say('undid · ' + label + ' · ' + (logic.real || []).length + ' photos');
      };
      logic.setState({ undo: [...(logic.state.undo || []).slice(-99), { label, fn }], redo: [] });
    };
    // Import is one page for photos and video (`luminaSwitch.shared`, the Lumina app). The listing names every file and
    // nothing has been read yet: photos alone open here; clips alone go to Video; with both, the page shows two doors
    // (`luminaSides`) and the side not chosen waits, unread, until it is. `Ls`: the folders of one open or one drop.
    // Answers 'photos', 'video', or null (esc: nothing opens).
    const pickSide = async (Ls, add) => {
      const sw = window.luminaSwitch, C = logic.constructor;
      if (cfg.parity || !sw || !sw.shared || typeof C.clipCount !== 'function' || Ls.some(L => L.asked)) return 'photos';
      const photos = Ls.reduce((n, L) => n + (L.files || []).length, 0), clips = Ls.reduce((n, L) => n + C.clipCount(L.files || [], L.others || []), 0);
      if (!clips) return 'photos';
      // Import with its tiles up: the folder is a tile already, photos on one side and clips on the other, so nothing is
      // asked. Joining an open shoot, its photos join and the clips wait for Video.
      if (photos && logic.impLive && logic.impLive()) {
        if (add) { native('sideClips', { video: false, photos: true, add: true }); return 'photos'; }
        await native('closeShoot', {}); if (logic.landGo) logic.landGo(true); logic.setView('import', true); await shelfAdded(); return null;
      }
      const names = Ls.map(L => L.source || L.name), to = photos ? await window.luminaSides({ name: names.length > 1 ? names.length + ' folders' : names[0], photos, clips, add: !!add }) : 'video';
      if (!to) { if (to === null && !add) native('closeShoot', {}); return null; }
      const ok = await native('sideClips', { video: to === 'video', photos: photos > 0, add: !!add });
      if (to === 'video' && !ok) { logic.say('Video could not open ' + names[0]); return null; }
      return to;
    };
    logic.openFolder = async (force, at, opt) => {
      if (!force && window.lumina.willPromptAccess) {
        let skip = false; try { skip = localStorage.getItem('lumina-v4-pre-ok') === '1'; } catch (_) {}
        if (!skip) return openFolder0(false);                // the page's own sheet; it calls back with force
      }
      if (reading) return;                                   // one read at a time
      // The read below starts from empty decisions and brings them back from the session: write
      // the open shoot's now, or what was decided since the last 2 s autosave is lost (a card
      // re-inserted right after a keep, the same folder opened again).
      saveNow();
      // The Mac shows "Opening <name>…" (window.luminaOpening) once the folder is picked and clears it
      // here, whatever the listing's outcome.
      // `at`: a tether's folder (Open), opened without the panel; the Mac refuses one it may not look in.
      // `add`: the folder joins the shoot that is open. The Mac lists it under the shoot's own name
      // ("<shoot>/+<name>/…"), and the two listings are read as one: decisions come back from the
      // session written just above, as they do when the same folder is opened again.
      // With no `at` (the Folder tile, ⌘O) and a shoot open, the folder picked in the panel joins it too; the Mac
      // answers a plain listing instead when it opened the folder itself (a recent, the card, a relaunch).
      const add = !!((at ? opt && opt.add : !cfg.parity) && ((lastL && logic.real && logic.real.length) || (opt && opt.joins)));
      const L = await native('openFolder', at ? (add ? { at: String(at), add: true } : { at: String(at) }) : Object.assign(add ? { add: true } : {}, opt && opt.drop ? { drop: true } : {}, opt && opt.more ? { more: true } : {}));
      if (typeof window.luminaOpening === 'function') window.luminaOpening(null);
      if (L && L.refused) { logic.say(L.why || 'that folder could not be opened'); return; }
      if (L && L.add && opt && opt.hold) { opt.hold.push(L); return; }
      if (L && L.add) { if (await pickSide([L], true) !== 'photos') return; if (!(L.files || []).length) logic.say('no ARW or DNG in ' + (L.source || 'that folder')); else await joinSource(L); return; }
      if (!L) return;                                        // cancelled (or Esc while it was listed)
      if (L.denied != null) { window.luminaAccess(true, L.denied); return; }
      window.luminaAccess(false);
      // `/`, a home folder, a whole disk: the Mac stopped listing it (threat model T5).
      if (L.tooBig) { notice(L.tooBig.why === 'tooDeep' ? 'tooDeep' : 'tooBig', { folder: L.tooBig.name }); return; }
      if (opt && opt.hold) { opt.hold.push(L); return; }       // one of several dropped together: read once all are listed
      if (await pickSide([L], false) !== 'photos') return;
      await readNew(L, at, opt);
    };
    const readNew = async (L, at, opt) => {
      window.luminaCardGone(false);
      window.lumina.readingCard = !!L.onCard;
      shelfSet = opt && opt.shelf ? new Set(opt.shelf) : null;
      lastL = L; cardIn = !!L.onCard; stayOpen = !!(opt && opt.stay && (at || opt.drop));
      try { await ingest(L); await afterRead(); } finally { stayOpen = false; }
    };

    // Import's tiles opened (`lumina.shelf.open`): the folders listed first, then read once as one shoot. The same tiles as
    // the open shoot's go back to it; more of them join it; any others are a shoot of their own, the open one saved and closed.
    // `only`: just these files of a source. Some of a folder is not that folder to an open shoot (`key`).
    shelfOpen = async (asked, to, pic, only) => {
      const key = i => only && only[i] ? i + '|' + only[i].slice().sort().join('\n') : i, plain = k => k.split('|')[0]; let ids = asked.map(key);
      const has = () => !!(lastL && logic.real && logic.real.length);
      // A picture of a folder that is already in the open shoot: that shoot, at the photo, not a smaller one of its own.
      if (pic && has() && shelfSet && ids.every(i => shelfSet.has(i))) ids = [...shelfSet];
      if (reading) return logic.say('Still reading · try again in a moment');
      const same = has() && shelfSet && [...shelfSet].every(i => ids.includes(i)), all = ids.filter(i => plain(i) !== 'phone'), more = same ? all.filter(i => !shelfSet.has(i)) : all, at = to === 'edit' ? 'edit' : 'cull';
      // AirDropped photos sorted into these tiles stay where they landed and are read with them, as an added source is.
      const drops = alone => native('shelf', { act: 'arrivals', ids: ids.map(plain), have: same ? [...shelfAir] : [], alone, ...(only ? { only } : {}) });
      let A = null;
      if (same && !more.length) { A = await drops(false); if (!A) { logic.setView(at, true); if (pic) showPic(findPic(logic.data.order.map(i => [i, keyOf(logic.data.byId[i])]), pic), pic); return; } }
      if (!same && has()) { window.__lumina.closeShoot(); await native('closeShoot', {}); }
      saveNow();
      const n = more.length ? await native('shelf', { act: 'open', ids: more.map(plain), all: ids.map(plain), ...(only ? { only } : {}) }) : 0, Ls = [];
      if (more.length && !n) return logic.say('not connected · plug it back in');
      for (let i = 0; i < n; i++) await logic.openFolder(true, null, { drop: true, more: i > 0, joins: same || Ls.length > 0, hold: Ls });
      if (more.length && !Ls.length) return;
      if (!A) A = await drops(!same && !Ls.length);
      if (A) { if (!same) shelfAir = new Set(); A.names.forEach(x => shelfAir.add(x)); Ls.push(A); } else if (!same) shelfAir = new Set();
      if (!Ls.length) return logic.say('no photos Lumina reads there');
      if (Ls.some(L => (L.others || []).some(o => logic.constructor.isClip(o)))) native('sideClips', { video: false, photos: true, add: !!same });   // Video can open the clips beside them
      const L = Object.assign({}, Ls[0]);
      for (const k of ['files', 'xmp', 'others', 'skippedXmp', 'unreadableXmp']) L[k] = Ls.reduce((a, x) => a.concat(x[k] || []), []);
      if (!L.files.length) return logic.say('no photos Lumina reads there');
      openInto = at;
      if (same) { L.source = Ls.length > 1 ? Ls.length + ' folders' : Ls[0].source; L.shelf = ids; logic.setView(openInto, true); if (pic) showPic(findPic(logic.data.order.map(i => [i, keyOf(logic.data.byId[i])]), pic), pic); await joinSource(L); }
      else { openAt = pic || null; await readNew(L, null, { drop: true, shelf: ids }); }
    };
    // The photo a picture on Import stands for: [[answer, its path in the shoot]]. Several folders can hold the same name: the
    // one under the folder's own name wins, and an AirDropped one is among the AirDropped (a folder can hold both).
    const findPic = (L, pic) => { const r = pic.rel, any = L.filter(x => x[1] === r || String(x[1]).endsWith('/' + r)), kin = any.filter(x => !!pic.air === /(^|\/)\+iPhone\//.test(x[1])), all = kin.length ? kin : any, own = all.find(x => String(x[1]).replace(/^\+/, '').startsWith(pic.name + '/')) || all.find(x => x[1] === r); return (own || all[0] || [null])[0]; };
    const showPic = (id, pic) => { if (!id || !logic.data.byId[id] || logic.data.byId[id].unread) pic.bad = true; /* no picture to wait for */ if (id && logic.data.byId[id]) logic.setState({ cur: id, open: null, large: true, zoom: false, zl: 1 }, () => logic.follow && logic.follow(true)); };
    // One ARW or DNG, as the page's readOne reads it, from the Mac's reader.
    const readOne = async (f, xmpMap) => {
      const rel = f.rel, name = rel.split('/').pop();
      const head = new Uint8Array(await (await get(media('head', { p: rel }))).arrayBuffer());
      // A HEIC comes from the Mac as a JPEG with its EXIF (SetsIngest.heic), so it reads as one.
      // A JPEG (copies off the iPhone; the Mac lists them only in a Debug build): its Exif block read as the page's
      // readOne reads one, and the whole file is its preview.
      const isJ = /\.(jpe?g|heic|heif|hif)$/i.test(name), tf = isJ ? LuminaCore.jpegTiff(head) : null;
      const m = isJ ? Object.assign((tf && LuminaCore.parseHead(tf, f.size)) || {}, { previews: [[0, f.size]] }) : LuminaCore.parseHead(head, f.size); if (!m) throw new Error('unreadable');
      let blob = null, pq = null, nt = null, ns = null;
      // The page tries each embedded preview in turn; the first that starts FF D8 wins.
      for (const [po, pl] of (m.previews && m.previews.length ? m.previews : m.preview ? [m.preview] : [])) {
        if (po + pl > f.size) continue;
        const q = { p: rel, o: po, l: pl, ori: m.orient || 1 };
        // As stored (ori 1): the page's own canvas turns it, below. A JPEG carries its Orientation tag, which the
        // browser's decode honours by itself: the Mac turns it upright instead (no tag left) and the page doesn't.
        const b = await (await get(media('preview', Object.assign({}, q, { ori: isJ ? q.ori : 1 })))).blob();
        const sig = new Uint8Array(await b.slice(0, 2).arrayBuffer());
        if (sig[0] !== 0xFF || sig[1] !== 0xD8) continue;
        blob = b; pq = q;
        previewAt.set(rel, pq);
        nt = nativeTile(pq);                                 // made by the Mac while the page measures
        ns = nt.then(b => b ? nativeTile(pq, true) : null);  // then the small tier, from the same cached bytes
        break;
      }
      // Tiled or multi-strip previews, or only an RGB thumbnail: the page assembles them on a canvas
      // from byte ranges of the file, which the Mac reads here as it reads a preview.
      if (!blob && (m.pvParts || m.pvRGB)) {
        const file = { name, size: f.size, slice: (o, e) => ({ arrayBuffer: async () => (await get(media('preview', { p: rel, o, l: e - o, ori: 1 }))).arrayBuffer() }) };
        try { const ap = await LuminaCore.assemblePreview(file, m); if (ap && ap.blob) { blob = ap.blob; m._lowpv = ap.low; } } catch (err) { if (err instanceof Gone) throw err; blob = null; }
      }
      const ph = LuminaCore.phoneOf(m); if (ph) { m.flReal = m.fl; if (m.fl35) m.fl = m.fl35; m.model = ph.short; m.lens = ph.zoom ? ph.zoom + ' camera' : m.lens; }
      const xk = rel.replace(/\.[^.\/]+$/, '').toLowerCase(), xo = xmpMap[xk] || null, xpath = xo ? xo.path : rel.replace(/\.[^.\/]+$/, '') + '.xmp';
      const baseP = { lowpv: !!m._lowpv, wbK: m.wbK ?? null, wbTint: m.wbTint ?? null, model: m.model || null, make: m.make || null, fnum: m.fnum || null, w: m.w || null, h: m.h || null, bytes: f.size, lens: m.lens || null, serial: m.serial || null,
        program: m.program ?? null, wb: m.wb ?? null, flash: m.flash ?? null, seqImage: m.seqImage ?? null, seqLength: m.seqLength ?? null, style: m.style || null, af: m.af || null, releaseMode2: m.releaseMode2 ?? null,
        fileObj: fileRef(rel), xpath, xmp: xo && xo.tx, lrEd: LuminaCore.hasDevelop(xo && xo.tx), name, path: rel, date: m.date || '', exp: m.exp, fl: m.fl, ev: m.ev, iso: m.iso };
      let me = null, portrait = false, tb = null, srcPx = null, small = null;
      try {
        if (!blob) throw 0;
        const ori = isJ ? 1 : m.orient || 1;
        // The page's 360 px measuring bitmap: the same two calls as the page (turn upright, then
        // createImageBitmap at 360, 'medium'), made in a worker when there is one. In the page they
        // decode the whole embedded JPEG on its main thread, which is what a read waits on; the
        // bitmap comes back by transfer and the measures run here on the same pixels.
        const made = measurePool ? await measurePool(blob, ori) : null;
        let sm = made && made.sm;
        if (sm) { if (made.blob) blob = made.blob; }
        else {
          if (ori === 3 || ori === 6 || ori === 8) { const b0 = await createImageBitmap(blob, { imageOrientation: 'none' }), sw = ori !== 3, c = document.createElement('canvas'); c.width = sw ? b0.height : b0.width; c.height = sw ? b0.width : b0.height; const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(ori === 6 ? Math.PI / 2 : ori === 8 ? -Math.PI / 2 : Math.PI); x.drawImage(b0, -b0.width / 2, -b0.height / 2); b0.close(); blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.92)); }
          sm = await createImageBitmap(blob, { resizeWidth: 360, resizeQuality: 'medium' });
        }
        portrait = sm.height > sm.width; me = LuminaCore.measure(sm); sm.close();
        // Measures above come from the page's exact 360 px bitmap. The tile shows a sharper picture:
        // the Mac's, else one made in a worker, else the page's own.
        // srcPx: the tile width, in device px, the picture covers (SetsIngest.thumbBox, THUMB_W, the page's
        // 360): a tile shown wider than that takes the embedded preview instead (the page's tile source).
        tb = nt && await nt; srcPx = 720; small = tb && ns ? await ns : null;
        if (!tb) { tb = await gridThumb(blob); srcPx = THUMB_W; }
        if (!tb) { tb = await new Promise(res => me.canvas.toBlob(res, 'image/jpeg', 0.82)); srcPx = 360; }
      } catch (_) { me = null; }
      logic._gold.push({ file: name, size: f.size, parsed: Object.assign(Object.fromEntries(Object.entries(m).filter(([k]) => !/^_/.test(k))), { dhash: me ? me.dhash : null }) });
      if (!me) return Object.assign(baseP, { nopv: true, portrait: false, lum: null, focus: 0, clip: 0, dhash: null, src: '', lg: '' });
      // The large view gets the Mac's upright preview by URL: never held by the page.
      // sm / smPx: the small tier, for tiles that need no more than SMALL_W device px (the page's tile source).
      if (small) Object.assign(baseP, { sm: URL.createObjectURL(small), smPx: SMALL_W });
      return Object.assign(baseP, { portrait, srcPx, dhash: me.dhash, lum: me.lum, col: me.col, focus: me.focus, spot: me.spot, clip: me.clip, hi: me.hi, src: URL.createObjectURL(tb), lg: pq ? media('preview', pq) : URL.createObjectURL(blob) });
    };

    // Grid thumbnails (data, not UI). The page makes them 360 px wide at JPEG 0.82 for its own measure
    // step; its largest tile is 216 CSS px × up to 1.5 (ADDENDUM-1 §4), so on a Retina screen a 360 px
    // thumbnail is stretched ~1.8× and its JPEG blocks show. The tile's picture is made at the largest
    // tile's device width instead (never below 360), at 0.9.
    const THUMB_W = Math.min(720, Math.max(360, Math.ceil(216 * 1.5 * Math.max(1, window.devicePixelRatio || 1))));
    // Made off the page's thread (Web Workers with OffscreenCanvas), so reading a folder doesn't wait on
    // it; in-page when workers can't (older WebKit).
    const thumbPool = (() => {
      if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') return null;
      try {
        const src = 'onmessage = async e => { const { id, blob, w } = e.data; try { const bm = await createImageBitmap(blob, { resizeWidth: w, resizeQuality: "high" });' +
          ' const c = new OffscreenCanvas(bm.width, bm.height); c.getContext("2d").drawImage(bm, 0, 0); bm.close();' +
          ' postMessage({ id, blob: await c.convertToBlob({ type: "image/jpeg", quality: 0.9 }) }); } catch (_) { postMessage({ id, blob: null }); } };';
        const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        const ws = Array.from({ length: 2 }, () => new Worker(url)), wait = new Map(); let n = 0;
        ws.forEach(w => { w.onmessage = e => { const f = wait.get(e.data.id); wait.delete(e.data.id); f && f(e.data.blob); }; });
        return blob => new Promise(res => { const id = ++n; wait.set(id, res); ws[id % ws.length].postMessage({ id, blob, w: THUMB_W }); });
      } catch (_) { return null; }
    })();
    // The measuring bitmap, off the page's thread (see readOne). The worker runs the page's own
    // steps: an orientation of 3 / 6 / 8 is turned on a canvas and re-encoded at 0.92 exactly as the
    // page does, then createImageBitmap(…, { resizeWidth: 360, resizeQuality: 'medium' }). It answers
    // { sm, blob } (blob: the turned JPEG, when it turned one), or { sm: null } and the page does it.
    // `measureWorker: false` in the app config keeps everything on the page (the probe compares the two).
    const measurePool = (() => {
      if (cfg.measureWorker === false || typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') return null;
      try {
        const src = 'onmessage = async e => { const { id, blob, ori } = e.data; try { let b = blob;' +
          ' if (ori === 3 || ori === 6 || ori === 8) { const b0 = await createImageBitmap(blob, { imageOrientation: "none" }), sw = ori !== 3,' +
          ' c = new OffscreenCanvas(sw ? b0.height : b0.width, sw ? b0.width : b0.height), x = c.getContext("2d");' +
          ' x.translate(c.width / 2, c.height / 2); x.rotate(ori === 6 ? Math.PI / 2 : ori === 8 ? -Math.PI / 2 : Math.PI);' +
          ' x.drawImage(b0, -b0.width / 2, -b0.height / 2); b0.close(); b = await c.convertToBlob({ type: "image/jpeg", quality: 0.92 }); }' +
          ' const sm = await createImageBitmap(b, { resizeWidth: 360, resizeQuality: "medium" });' +
          ' postMessage({ id, sm, blob: b === blob ? null : b }, [sm]); } catch (_) { postMessage({ id, sm: null, blob: null }); } };';
        const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        const size = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));
        const ws = Array.from({ length: size }, () => new Worker(url)), wait = new Map(); let n = 0;
        ws.forEach(w => { w.onmessage = e => { const f = wait.get(e.data.id); wait.delete(e.data.id); f && f(e.data); }; w.onerror = () => {}; });
        return (blob, ori) => new Promise(res => { const id = ++n; wait.set(id, res); ws[id % ws.length].postMessage({ id, blob, ori }); });
      } catch (_) { return null; }
    })();
    const gridThumb = async blob => {
      try {
        if (thumbPool) return await thumbPool(blob);
        const bm = await createImageBitmap(blob, { resizeWidth: THUMB_W, resizeQuality: 'high' });
        const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0); bm.close();
        return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.9));
      } catch (_) { return null; }
    };

    // The page's onDir, step for step, over the native listing.
    // Open's Edit button calls impStart('edit'). Any other open lands where the page's landView()
    // says: the step already chosen, Edit when the shoot is small and nothing is decided, otherwise
    // Pick. Taken at the start so a later open is not carried along.
    let openInto = 'cull', openAt = null;
    // landView(), without the Pick step the rows use while the folder is still being read. That
    // setView would write lastView, and landView() would then answer Pick every time.
    const landTo = (remembered, decided) => {
      if (remembered && remembered !== 'import') return remembered;
      return typeof logic.smallShoot === 'function' && logic.smallShoot() && !decided ? 'edit' : 'cull';
    };
    const ingest = async L => {
      const intoEdit = openInto === 'edit', pic = intoEdit ? null : openAt;
      openAt = null;
      openInto = 'cull';
      const remembered = logic.state.lastView;
      logic._postLoad = null;
      const xmpMap = {};
      // One sidecar per RAW. On a case-sensitive disk both DSC.xmp and DSC.XMP can exist: the lower-case
      // .xmp wins (Adobe's name, and the one the page gives new sidecars), else the first by name.
      const sidecars = (L.xmp || []).slice().sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
      for (const x of sidecars) {
        const k = x.rel.replace(/\.[^.\/]+$/, '').toLowerCase(), had = xmpMap[k];
        if (!had || (/\.xmp$/.test(x.rel) && !/\.xmp$/.test(had.path))) xmpMap[k] = { tx: x.text, path: x.rel };
      }
      // A sidecar that is there but is not UTF-8 text (L.unreadableXmp): no text to merge into, but the
      // photo keeps its path, so Save aims at that very file and the Mac refuses to replace it.
      for (const rel of L.unreadableXmp || []) { const k = rel.replace(/\.[^.\/]+$/, '').toLowerCase(); if (!xmpMap[k]) xmpMap[k] = { tx: null, path: rel }; }
      const arws = (L.files || []).map(f => Object.assign(fileRef(f.rel), { size: f.size }));
      const allF = arws.concat((L.xmp || []).map(x => fileRef(x.rel)), (L.others || []).map(fileRef));
      const files = (L.files || []).slice().sort((a, b) => a.rel.localeCompare(b.rel));
      logic._intake = logic.intake(allF, arws);
      if (!files.length) {
        const I = logic._intake, parts = [...Object.entries(I.raw).map(([e, n]) => n + ' ' + e.toUpperCase()), I.jp + I.ja ? (I.jp + I.ja) + ' JPEG / HEIF' : '', I.vid ? I.vid + ' videos' : ''].filter(Boolean);
        const msg = 'no ARW or DNG found' + (parts.length ? ' · ' + parts.join(' · ') + ' · Lumina reads ARW and DNG' : ' · 0 photos');
        logic.setState({ openNote: msg }); return logic.say(msg);
      }
      (logic.real || []).forEach(p => { p.src && URL.revokeObjectURL(p.src); p.sm && URL.revokeObjectURL(p.sm); /^blob:/.test(p.lg || '') && URL.revokeObjectURL(p.lg); });
      const run = reading = { name: L.name, total: files.length, done: 0, gone: false };
      const t0 = performance.now(), res = new Array(files.length); let done = 0, i = 0, pre = 0, shown = false, lastB = 0;
      previewAt.clear();
      logic._gold = []; logic._failed = []; logic.real = [];
      // The page's own read state: its onScroll marks the reader as moved (_rd) while _reading is set.
      logic._reading = true; logic._rd = { moved: false, cur: null, top: 0 };
      // Sidecars over 1 MB the Mac did not read (threat model T5): the page's notice lists each one.
      for (const rel of L.skippedXmp || []) notice('sidecarBig', { name: rel.split('/').pop() });
      // Sidecars that are not text (Latin-1, UTF-16, binary): the same list, until the page has its own line.
      for (const rel of L.unreadableXmp || []) logic._failed.push({ name: rel.split('/').pop(), reason: 'sidecar unreadable, not read' });
      if (!logic._addFrom) logic._shifts = [];
      logic.setState({ opening: null, realLoad: { done: 0, total: files.length, t0 }, realInfo: null, xsaved: {}, sel: {}, marks: {}, seen: {}, flags: {}, stars: {}, labels: {}, cuts: {}, undo: [], open: null, undec: false, pend: null });
      // Rows appear as the contiguous prefix grows, paced as the page paces them: not while the reader
      // scrolls (450 ms), at most every 700 ms, keeping the row at the top of the view where it was.
      // Opened at a photo (a picture clicked on Import): it and its neighbours on both sides are read first and it is
      // shown large with them, so ← → work at once and nothing around it appears later and moves it.
      const goal = pic ? findPic(files.map((f, k) => [k, f.rel]), pic) : null;
      let from = goal == null ? 0 : goal; if (goal != null) { pre = goal; logic._rd.moved = true; }
      const turn = files.map((_, k) => k); if (goal != null) turn.sort((a, b) => Math.abs(a - goal) - Math.abs(b - goal) || b - a);
      // The page names photos, stacks and rows by their place in time, so earlier photos arriving rename what is on the screen: what
      // points at them (the photo up large, keeps, picks, ⌘Z) is carried over by path. Null when nothing was renamed.
      const rekey = (old, nd) => {
        const byPath = {}, M = new Map(); for (const id of Object.keys(nd.byId)) byPath[nd.byId[id].path] = id;
        for (const id of Object.keys(old.byId)) { const n = byPath[old.byId[id].path], g = old.byId[id].gid; if (!n) continue; if (n !== id) M.set(id, n); if (g && nd.byId[n].gid && !M.has(g) && g !== nd.byId[n].gid) M.set(g, nd.byId[n].gid); }
        for (const R of old.R) { const n = R.ids.length && byPath[old.byId[R.ids[0]].path], to = n && nd.R.find(x => x.ids.includes(n)); if (to && to.id !== R.id) M.set(R.id, to.id); }
        if (!M.size) return null;
        const go = v => typeof v === 'string' ? (M.has(v) ? M.get(v) : v) : Array.isArray(v) ? v.map(go) : v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [go(k), go(x)])) : v;
        if (typeof logic.reshiftEdit === 'function') logic.reshiftEdit(old, nd, id => M.get(id) || id);
        const out = {}; for (const k of ['marks', 'stars', 'labels', 'flags', 'depth', 'xsaved', 'seen', 'cuts', 'sel', 'ord', 'open', 'cur', 'undo', 'redo']) if (logic.state[k] != null) out[k] = go(logic.state[k]);
        return out;
      };
      // Photos came in before the ones on the screen: the decisions follow, and the rows are built from the cuts under their new names.
      const carry = old => { const k = goal != null && shown ? rekey(old, logic.data) : null; if (!k) return null; if (Object.keys(k.cuts || {}).length) logic.data = logic.build(k.cuts); logic.setState(k); return k; };
      const grow = force => {
        if (reading !== run) return;
        while (pre < files.length && res[pre] !== undefined) pre++;
        while (from > 0 && res[from - 1] !== undefined) from--;
        const now = performance.now(); if (goal != null ? pre === goal || (!shown && pre - from < Math.min(12, files.length)) : !force && pre < 12) return;
        if (!force && Date.now() - (logic._scrollT || 0) < 450) { clearTimeout(logic._growT); logic._growT = setTimeout(() => grow(false), 480); return; }
        if (!force && now - lastB < 700) return; lastB = now;
        const anc = shown && typeof logic.scrollAnchor === 'function' ? logic.scrollAnchor() : null;
        const old = logic.data; logic.real = res.slice(from, pre).filter(p => p && !p.err); if (!logic.real.length) return; logic.data = logic.build(logic.state.cuts || {}); logic._lk = null; logic._anc = anc;
        { const k = carry(old); if (k) { const R = anc && k.cur && logic.data.R.find(R => R.ids.includes(k.cur)); logic._anc = R ? { id: R.id, d: anc.d } : null; } }
        if (!shown) {
          shown = true; logic._rd.cur = logic.data.order[0];
          const se = logic.scrollRef && logic.scrollRef.current; logic._rd.top = se ? se.scrollTop : 0;
          logic.setState({ cur: logic.data.order[0] });
          // Already in Edit or Save: the first rows must not send you back to Pick.
          if (intoEdit) logic.setView('edit', true);
          else if (!stayOpen && logic.state.view !== 'edit' && logic.state.view !== 'export') logic.setView('cull', true);
          if (goal != null) showPic(findPic(logic.data.order.map(i => [i, keyOf(logic.data.byId[i])]), pic), pic);
        } else logic.forceUpdate();
      };
      // A file that can't be read stays, as a grey tile (CHANGES-v0.05 B1): the page's own record.
      // Only a pulled card drops what it cut off.
      const unread = f => {
        const pth = f.rel, xk = pth.replace(/\.[^.\/]+$/, '').toLowerCase(), xo = xmpMap[xk] || null;
        return { unread: true, nopv: true, name: pth.split('/').pop(), path: pth, date: '', bytes: f.size, fileObj: fileRef(pth), xpath: xo ? xo.path : pth.replace(/\.[^.\/]+$/, '') + '.xmp', xmp: xo && xo.tx,
          lrEd: LuminaCore.hasDevelop(xo && xo.tx), portrait: false, lum: null, focus: 0, clip: 0, dhash: null, src: '', lg: '', exp: null, fl: null, ev: null, iso: null };
      };
      const one = async (f, k) => {
        const t1 = performance.now();
        try { res[k] = await readOne(f, xmpMap); }
        catch (err) {
          if (err instanceof Gone) { run.gone = true; res[k] = { err: true }; logic._failed.push({ name: f.rel.split('/').pop(), reason: 'card removed' }); }
          else {
            res[k] = unread(f); logic._failed.push({ name: f.rel.split('/').pop(), reason: 'unreadable' });
            // One line in the failure report (SetsFailureReport): the file's name and size, the error, the attempt's time. No path.
            if (!cfg.parity) native('reportNote', { kind: 'unreadable', name: f.rel.split('/').pop(), bytes: f.size, reason: String((err && err.message) || err || 'unreadable').slice(0, 200), ms: Math.round(performance.now() - t1) }).catch(() => {});
          }
        }
        done++; run.done = done;
        if (done % 8 === 0 || done === files.length) logic.setState({ realLoad: { done, total: files.length, t0 } });
        grow(false);
      };
      await Promise.all(Array.from({ length: Math.max(1, L.workers || 4) }, async () => { while (i < files.length && !run.gone) { const k = turn[i++]; await one(files[k], k); } }));
      clearTimeout(logic._growT);
      // Card pulled: the readers stopped. What wasn't read counts as unreadable, as the page counts it.
      for (; i < files.length; i++) { const k = turn[i]; res[k] = { err: true }; logic._failed.push({ name: files[k].rel.split('/').pop(), reason: 'card removed' }); }
      const ok = res.filter(p => p && !p.err), s1 = logic.state, rd = logic._rd || {};
      reading = null; logic._reading = false;
      if (ok.length && ok.every(p => p.unread)) ok.length = 0;
      lastRead = { name: L.name, total: files.length, read: ok.filter(p => !p.unread).length, unreadable: files.length - ok.filter(p => !p.unread).length, stopped: run.gone ? 'card removed' : null, secs: +((performance.now() - t0) / 1000).toFixed(1) };
      window.lumina.read = Object.assign({}, lastRead);
      // The page's readEnd (BRIDGE-v0.03 §3): the reader moved, kept or scrolled during the read, so the
      // page keeps the cursor and the scroll where they are.
      const moved = !!(rd.moved || (rd.cur != null && s1.cur !== rd.cur) || Object.keys(s1.marks || {}).length || Object.keys(s1.flags || {}).length);
      logic._readEnd = { stay: moved, cur: s1.cur };
      if (typeof logic.bridgeEmit === 'function') logic.bridgeEmit('readEnd', { stay: moved, cur: s1.cur, photos: ok.length });
      if (window.luminaAsk && previewAt.size) window.lumina.matchIndex();   // wide search's index, built in the background
      if (!ok.length) { logic.real = null; logic.data = logic.build({}); logic.setState({ realLoad: null }); return logic.say(run.gone ? 'Card removed · re-insert to keep going' : '0 photos · ' + files.length + ' unreadable'); }
      const ancF = typeof logic.scrollAnchor === 'function' ? logic.scrollAnchor() : null;
      const oldF = logic.data; logic.real = ok; logic.data = logic.build(s1.cuts || {}); logic._lk = null; logic._anc = ancF;
      const keyF = carry(oldF); if (keyF) logic._anc = null;
      const G = Object.values(logic.data.G), first = ok.map(p => p.date).filter(Boolean).sort()[0] || '';
      const info = { name: L.name, n: ok.length, rows: logic.data.R.length, stacks: G.filter(g => g.kind !== 'single').length, bad: logic._failed.length, nopic: ok.filter(p => p.nopv || p.unread).length,
        secs: lastRead.secs.toFixed(1), date: first.slice(0, 10).replace(/:/g, '-') };
      const B = logic.data.byId;
      logic.setState({ realLoad: null, realInfo: info, openNote: null, notes: logic.notesFor(), notesOn: true, cur: keyF && B[keyF.cur] ? keyF.cur : moved && B[s1.cur] ? s1.cur : logic.data.order[0] });
      const away = intoEdit || logic.state.view === 'edit' || logic.state.view === 'export';
      if (intoEdit && logic.state.view !== 'edit') logic.setView('edit', true);
      // Not Pick yet. The session arrives in afterRead, and landView counts its decisions.
      // land() waits too: restoring marks must not look like a new decision and move the cursor.
      // `early`: rows were on screen while the folder was still read. The screen the reader is on then is the
      // screen they are on when the read ends (owner, 2026-11-13): the remembered step applies only to a read
      // that showed nothing before it finished.
      logic._postLoad = away || stayOpen ? null : { remembered, moved, early: shown };
      if (run.gone) logic.say('Card removed · ' + ok.length + ' of ' + files.length + ' read · re-insert to keep going');
    };

    // The page's own folder input still works (drag-in, or anything that clicks it): WebKit hands it
    // Files and the page reads them itself.
    const onDir = logic.onDir.bind(logic);
    logic.onDir = async e => {
      cardPulledWhileReading = false;
      window.lumina.readingCard = false;
      await onDir(e);
      if (cardPulledWhileReading) logic.say('Card removed · re-insert to keep going');
      await afterRead();
    };

    // AirDrop into Photos (BRIDGE.md "Phone upload"; the Mac's half is SetsBridge `phoneAirdrop*` and PhoneAirdrop).
    // The Phone photos page's Watch Downloads asks the Mac to watch the folder AirDrop saves to (the real ~/Downloads,
    // read only, no panel; "change…" opens the folder panel and the folder picked, a bookmark, is watched from then on). RAWs that settle there are named here and go to the page's own phoneArrived as
    // stand-ins for Files (a name and a size, no bytes); their tiles' pictures are made by the Mac. The page's
    // Start / Add for them (phoneStart, addArrived) opens them where they are through the native read, as a folder
    // opened from the panel is read: no Finder, no panel. Files dropped or chosen on that page stay the page's own.
    // Off in parity mode: the prototype twin has no watcher.
    if (!cfg.parity && typeof logic.phoneArrived === 'function' && typeof logic.phoneStart === 'function' && typeof logic.addArrived === 'function') {
      const adMine = () => ((logic.state.adNew || {}).files || []).filter(f => f && f.__luminaAirdrop);
      const adThumb = name => native('phoneAirdropThumb', { name }).then(u => {
        if (typeof u !== 'string' || !adMine().some(f => f.name === name)) return;
        logic._adTh = logic._adTh || {}; logic._adTh[name] = { u, o: 1, dev: '', z: '' }; logic.forceUpdate();
      }, () => {});
      const adArrived = b => {
        const have = new Set(adMine().map(f => f.name)), raws = ((b && b.raws) || []).filter(a => a && a.name && !have.has(a.name));
        // HEIC and JPEG arrivals by name (a count from an older Mac half still counts): each is shown once, not added.
        const told = new Set((logic.state.adNew || {}).lossyN || []);
        const lossy = Array.isArray(b && b.lossy) ? [...new Set(b.lossy.map(String))].filter(n => !told.has(n)) : Math.max(0, +(b && b.lossy) || 0);
        // Who is who (Debug): a HEIC or JPEG that arrives while its card is open is offered there as a reference photo (the Mac reads it by
        // name), and is not the Phone page's "came as HEIC" note.
        const toPeople = Array.isArray(lossy) && lossy.length && typeof logic.pplArrived === 'function' && logic.pplArrived(lossy) === true;
        if (window.lumina.shelf) return;   // the Import page sorts AirDrops into its folders (shelfAirdrop)
        if (!raws.length && (toPeople || !(Array.isArray(lossy) ? lossy.length : lossy))) return;
        // A name that arrives again is another file: its old picture goes.
        for (const a of raws) if (logic._adTh) delete logic._adTh[a.name];
        logic.phoneArrived(raws.map(a => ({ name: a.name, size: +a.size || 0, lastModified: Date.now(), webkitRelativePath: 'AirDrop/' + a.name, __luminaAirdrop: true })), lossy);
        raws.forEach(a => adThumb(a.name));
      };
      const adState = st => {
        if (!st) return st;
        if (!!logic.state.adOn !== !!st.on) logic.setState({ adOn: !!st.on });
        // The folder watched, by name (the page's "Watching Downloads · change…").
        const folder = st.on && typeof st.folder === 'string' ? st.folder : '';
        if ((logic.state.adFolder || '') !== folder) logic.setState({ adFolder: folder });
        // Not on, with a reason (the folder gone, access taken away): the page's own line says it, and arrivals the
        // Mac can no longer open are taken off the page.
        if (!st.on && st.why) { const a = logic.state.adNew, rest = a ? a.files.filter(f => !(f && f.__luminaAirdrop)) : []; logic.setState({ adMsg: String(st.why), adNew: a && (rest.length || a.lossy) ? Object.assign({}, a, { files: rest }) : null }); }
        else if (st.on && logic.state.adMsg) logic.setState({ adMsg: '' });
        if (st.on && (st.waiting || []).length) adArrived({ raws: st.waiting, lossy: 0 });
        return st;
      };
      phoneAirdropTell = adArrived; phoneAirdropSay = adState;
      window.lumina.watchAirdrop = on => native('phoneAirdrop', { on: !!on }).then(adState);
      // "change…": the folder panel (the user's click), at the folder watched now; cancel changes nothing.
      window.lumina.airdropChange = () => native('phoneAirdrop', { change: true }).then(adState);
      // The open shoot is one of arrivals: more of them join it. Any other shoot is closed (and saved) for theirs.
      Object.defineProperty(window.lumina, 'airdropShoot', { configurable: true, get: () => !!shootId && shootId === phoneAirdropShoot });
      const adOpen = async () => {
        if (reading) return logic.say('Still reading · try again in a moment');
        const a = logic.state.adNew, mine = adMine(), rest = a.files.filter(f => !(f && f.__luminaAirdrop));
        // The open shoot's decisions, written now: when it is a shoot of arrivals, the Mac carries them to the larger one.
        saveNow(true);
        // Another shoot is open (Open's sources add up): the arrivals join it, as a tether's folder does.
        const add = !!(lastL && logic.real && logic.real.length && !window.lumina.airdropShoot);
        const L = await native('phoneAirdropOpen', add ? { names: mine.map(f => f.name), add: true } : { names: mine.map(f => f.name) });
        const left = rest.length || a.lossy ? Object.assign({}, a, { files: rest }) : null;
        if (!L || !Array.isArray(L.files) || !L.files.length) { logic.setState({ adNew: left }); return logic.say((L && L.why) || 'Those photos can’t be opened'); }
        logic.setState({ adNew: rest.length ? left : null, phonePage: false });
        for (const f of mine) if (logic._adTh) delete logic._adTh[f.name];       // their tiles are gone: so are the pictures
        if (L.add) return joinSource(L);
        window.luminaAccess(false); window.luminaCardGone(false);
        window.lumina.readingCard = !!L.onCard;
        lastL = L; cardIn = false;
        await ingest(L);
        await afterRead();
        phoneAirdropShoot = shootId || null;
      };
      const phoneStart0 = logic.phoneStart.bind(logic), addArrived0 = logic.addArrived.bind(logic);
      logic.phoneStart = addTo => (adMine().length ? adOpen() : phoneStart0(addTo));
      logic.addArrived = () => (adMine().length ? adOpen() : addArrived0());
      // Left on before the app was quit, or the page reloaded: the Mac watches again (no panel) and says what waits.
      native('phoneAirdrop', { on: null }).then(adState, () => {});
    }

    // Photos taken on the iPhone while it is on the cable (Debug builds; PhoneBrowseHost): the Mac copies each into the open shoot's
    // iPhone/ folder, and the copies join the shoot as a folder added to it does.
    if (!cfg.parity) {
      const Q = []; let again = 0, joining = false;
      phoneSay = st => { const line = String(st.line || ''); if (line !== (logic.state.phoneLine || '')) logic.setState({ phoneLine: line }); };
      phoneJoin = async L => {
        if (L) Q.push(L);
        if (joining || !Q.length || !joinSource || !lastL) return;
        if (reading) { clearTimeout(again); again = setTimeout(phoneJoin, 400); return; }   // after the read
        if (!(logic.real && logic.real.length)) return;
        joining = true;
        try { while (Q.length) { const all = Q.splice(0), last = all[all.length - 1]; await joinSource(Object.assign({}, last, { files: [].concat(...all.filter(x => x.name === last.name).map(x => x.files || [])), source: 'iPhone' })); } } finally { joining = false; }
      };
    }

    // The iPhone on the cable and Photos, to look through on Import. Asking for the state raises no prompt.
    if (!cfg.parity && window.luminaSwitch && window.luminaSwitch.shelf) FAR.forEach(f => { farAsk(f, { act: 'state' }).then(st => farSay(f, st), () => {}); });

    // Sidecars (SAFETY.md 1): written by the Mac INTO the shoot folder, next to each RAW. Atomic,
    // .lumina-bak first, read back and compared; refused on a card. Per-file errors come back as
    // { name, reason } for the page's result list.
    // Handoff's Save to (Prompt 27) comes as `dir`: '' next to each RAW (above), a folder (written there, as the page
    // merged them), or null to ask each time (the folder panel; Cancel answers {aborted: true}).
    logic.writeInto = async (files, label, dir) => {
      const info = logic.state.realInfo || {};
      if (label === 'jpeg') {
        // The Edit step's JPEGs (Prompt 1 §7): {name, look: {src, look, px}} rendered natively through
        // LookPipeline with the decoder the shoot pins for that body; the result names the decoder.
        // `preview`: the embedded preview the Mac finds the photo's masks on, for a look's mask: tokens.
        const byPath = {}; for (const p of Object.values((logic.data && logic.data.byId) || {})) if (p.path) byPath[p.path] = p;
        const list = files.filter(f => f && f.look && f.look.src).map(f => ({ name: f.name, look: { src: f.look.src, look: macLook(f.look.look || '', byPath[f.look.src]), px: f.look.px == null ? null : f.look.px, model: (byPath[f.look.src] || {}).model || null, preview: previewAt.get(f.look.src) || null } }));
        return native('writeInto', { label: 'jpeg', files: list, dir: typeof dir === 'string' ? dir : '' }).then(reasons);
      }
      if (label !== 'xmp') return null;
      // The page merged each rating into the sidecar text it holds from the open (xmpFor on p.xmp),
      // which can be hours old: Lightroom may have written the file since. So the Mac reads every
      // sidecar again now (text + base: the SHA-256 of those bytes, or "none"). Where the text differs
      // from the page's, the photo gets the text on disk and the page's own xmpFor merges again. The
      // base goes with the write: a file that is no longer its base (written in the instant between)
      // is left as it is and comes back "changed on disk"; nothing is retried silently (SAFETY.md 6),
      // the next Save reads again. The text from the open is never written over a newer file.
      const root = info.name || '', enc = new TextEncoder(), byId = (logic.data && logic.data.byId) || {}, owner = {}, now = {};
      const away = dir === null || (typeof dir === 'string' && dir !== '');
      // A file's photo, by the name the page's runExport gave the file (xpath without the folder's name).
      for (const [id, p] of Object.entries(byId)) { const q = (p.xpath || (p.file || '').replace(/\.[^.]+$/, '') + '.xmp').split('/'); owner[q.length > 1 ? q.slice(1).join('/') : q[0]] = id; }
      if (!away) for (const s of (await native('readSidecars', { root, files: files.map(f => f.name) })) || []) now[s.name] = s;
      const list = [];
      for (const f of files) {
        const s = now[f.name], id = owner[f.name], p = id != null ? byId[id] : null, it = { name: f.name };
        let d = f.data;
        if (p && s && s.base != null) {
          const tx = s.text == null ? null : s.text;
          if ((p.xmp || null) !== (tx || null)) { p.xmp = tx; p.lrEd = LuminaCore.hasDevelop(tx); d = logic.xmpFor(id); }
          it.base = s.base;
        } else if (p && !away) it.base = 'unread';           // couldn't be read now: no file matches this, the write says why
        // (No photo for the name: nothing the page merged from. Sent as it is, unchecked.)
        const u = d instanceof Uint8Array ? d : d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : typeof d === 'string' ? enc.encode(d) : null;
        if (u) { it.b64 = b64(u); list.push(it); }
      }
      const r = reasons(await native('writeSidecars', { root, files: list, dir: typeof dir === 'string' ? dir : '', ask: dir === null }));
      if (r && r.aborted) return r;
      // Saved keepers: every keeper whose sidecar is on disk, added up over saves (⌘S saves a row, a stack, a selection at a time).
      if (r && (r.n || 0) > 0) {
        const bad = new Set((r.errors || []).map(x => String((x && (x.name || x.file)) || x).split('/').pop()));
        const S = new Set(String(savedKeepers || '').split('\n').filter(Boolean)), kept = new Set(logic.kept());
        for (const f of files) { const id = owner[f.name]; if (id != null && kept.has(id) && !bad.has(f.name.split('/').pop())) S.add(pathOf(logic, id)); }
        savedKeepers = [...S].sort().join('\n');
      }
      if (r) setTimeout(saveNow, 0);
      return r;
    };

    // "Cull This Card": the card's DCIM folder, read in place.
    const impStart = logic.impStart.bind(logic);
    Object.defineProperty(window.lumina, 'cardInShoot', { configurable: true, get: () => !!(cardIn && lastL && logic.real && logic.real.length) });
    // Another shoot is open (Open's sources add up): the card joins it only through its tile's Add to shoot
    // (lumina.addCard), as a tether's folder does, and Open stays up; ⌘Z takes it out again.
    window.lumina.addCard = () => {
      if (cfg.parity || !(lastL && logic.real && logic.real.length)) return logic.impStart();
      if (cardIn) return logic.setView('cull');   // the card is this shoot already
      if (reading) return logic.say('Still reading · try again in a moment');
      saveNow(true);
      return native('cullCard', { add: true }).then(L => {
        if (L && L.refused) return logic.say(L.why || 'the card could not be added');
        if (!L || !L.add) return;                // the card's panel cancelled, or the card went
        if (!(L.files || []).length) return logic.say('no ARW or DNG on the card');
        cardIn = true;
        return joinSource(Object.assign({}, L, { source: 'the card' }));
      });
    };
    logic.impStart = v => {
      // A shoot is open: Sort and Edit (⌘2, ⌘3, the steps, the shoot line's Sort) go back to it exactly as it was.
      // A card in the slot is never added, and never opened in its place, on the way to a step.
      if (!cfg.parity && lastL && logic.real && logic.real.length) return impStart(v);
      openInto = v === 'edit' ? 'edit' : 'cull';
      return native('cullCard', {}).then(opened => {
        if (opened) return;                       // the read lands on openInto
        const into = openInto; openInto = 'cull'; // no card read: the page's own start
        impStart(into);
      });
    };

    // Recent shoots reopen the real folder (with a security-scoped bookmark).
    logic.libOpen = x => (x && x.id) ? native('reopen', { id: x.id }).then(ok => { if (!ok) logic.say('not available · ' + (x.where || 'card out or folder moved')); }) : undefined;
    // Key C simulated a card in the prototype; the app has real mount notices.
    if (typeof logic.simCard === 'function') logic.simCard = () => {};

    if (cfg.parity) parity(logic);
    loadRecents(logic);
  };

  // Test-only (probe screens-*-app): show the design's sample shoot and sample card, so the app's
  // screens can be compared pixel for pixel with the prototype's.
  const parity = logic => {
    logic.useSample = () => true;
    logic.data = logic.build({});
    const d = logic.data, P = d.order.map(id => d.byId[id]), t = P.map(p => p.date10 + ' ' + p.sec.slice(0, 5)).sort();
    window.lumina.card = P.length ? { name: 'SONY-A7M4', photos: P.length, bytes: P.reduce((a, p) => a + (p.bytes || 0), 0), sony: true, path: '/Volumes/Untitled',
      model: [...new Set(P.map(p => p.model).filter(Boolean))].join(' + '), range: t[0] + ' → ' + t[t.length - 1].slice(11) } : null;
    logic.constructor.SHOOTS = (window.LuminaV4 && LuminaV4.SHOOTS) || [];
    logic.setState({ cur: d.order[0] || null, imp: Object.assign({}, logic.state.imp, { card: true }) });
  };

  const findLogic = () => {
    for (const el of document.querySelectorAll('[data-screen-label], body *')) {
      const k = Object.keys(el).find(x => x.startsWith('__reactFiber$'));
      if (!k) continue;
      for (let f = el[k]; f; f = f.return) {
        const sn = f.stateNode;
        if (sn && sn.logic && typeof sn.logic.onKey === 'function' && sn.logic.state && 'view' in sn.logic.state) return sn.logic;
      }
    }
    return null;
  };

  let current = null;
  const watch = () => {
    const l = findLogic();
    if (l && l !== current) { current = l; patch(l); if (!missing(l).length) native('ready', {}); }
    setTimeout(watch, current ? 1000 : 30);
  };

  // The ask line's real-ask log (every build; SetsAskLog, the open shoot's asks.jsonl in the app's container, never sent
  // anywhere). An ask is ⏎ in the line (or a step the page applies without one: a chip): what it was read as and how many
  // photos it came to are the page's own (askCalc), applied is the page's own count of steps applied ('lumina-ask-uses').
  // Then the next move, the first of: ⌘Z (undo), Esc (esc), another ask (retyped, with its text) within 20 s; after 20 s with
  // none, kept (applied) or none (not applied); the page going away first, left. One record per ask, sent once it is known.
  // Behaviour only: it reads the page's state and keys, never changes them.
  // Debug builds (a host with loopback) log every ask the owner's way ("log everything i ask", 2026-12-03): each ⏎ gets an id,
  // the keystrokes that made it (typed, deleted, pasted, ms; no autocomplete since 2026-12-03, so no ghost counts), the paths that answered (grammar, word,
  // example, match, model, planner, gate), ms per stage, how the result showed (split: the canvas laid it out; highlight: marked
  // in place; temp: a temporary view), and the outcome 30 s on: acted (a keep or reject inside the result, or Edit opened),
  // refined (a follow-up stacked on it), undone (⌘Z or esc within 10 s), retyped (a new ask sharing half its words), ignored;
  // wrong when the owner says so (⌥⌘/, lumina.askFlag, with a note of what he meant). Labels: acted / refined good, undone /
  // retyped / wrong bad. No photos, no file names: photos by handle only.
  // The owner's labels (Debug): an ask he marked wrong with ⌥⌘/ and a note of what he meant. The next time he asks the same
  // words (or nearly: the same numbers, each other word the same or one letter off), the line runs what he meant instead
  // (lumina.askMeant, asked by the page's askGo before it reads the ask). Learned the moment the note is saved; the ones from
  // before come from every shoot's log (askLabels, SetsAskLog.learned) when the page loads.
  const askLabels = (() => {
    const STOPL = new Set(['the', 'a', 'an', 'of', 'please', 'me', 'my', 'all', 'show', 'just', 'only', 'now']);
    const toks = q => String(q || '').toLowerCase().match(/[a-z0-9']+/g) || [];
    const content = q => toks(q).filter(w => !STOPL.has(w));
    const one = (a, b) => { if (a === b) return true; if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
      let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
      return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i); };
    const near = (x, y) => { const A = content(x), B = content(y); if (!A.length || A.length !== B.length) return false;
      return A.every((w, i) => (/\d/.test(w) || /\d/.test(B[i]) ? w === B[i] : one(w, B[i]))); };
    let list = [];   // [{ q, meant }], newest last
    const add = (q, m) => { q = String(q || '').trim().slice(0, 400); m = String(m || '').trim().slice(0, 400); if (!q || !m || q.toLowerCase() === m.toLowerCase()) return;
      list = list.filter(x => x.q.toLowerCase() !== q.toLowerCase()); list.push({ q, meant: m }); if (list.length > 500) list.shift(); };
    const find = q => { q = String(q || '').trim(); if (!q) return null; for (let i = list.length - 1; i >= 0; i--) if (near(list[i].q, q)) return list[i].meant; return null; };
    if (cfg.loopback !== false) setTimeout(() => { try { Promise.resolve(native('askLabels', {})).then(a => { if (Array.isArray(a)) { const now = list; list = []; for (const x of a) if (x && typeof x.q === 'string') add(x.q, x.meant); for (const x of now) add(x.q, x.meant); } }, () => {}); } catch (_) {} }, 0);
    return { add, find, list: () => list.slice() };
  })();
  const askLog = (() => {
    const FULL = cfg.loopback !== false;
    const WAIT = typeof cfg.askLogWaitMs === 'number' && cfg.askLogWaitMs > 0 ? cfg.askLogWaitMs : FULL ? 30000 : 10000;   // kept = no ⌘Z within 10 s and no rephrase (owner, 2026-12-03); Debug watches 30 s; askLogWaitMs: the web tests' shorter wait
    const BAD = FULL ? (typeof cfg.askLogUndoMs === 'number' && cfg.askLogUndoMs > 0 ? cfg.askLogUndoMs : Math.min(10000, WAIT)) : WAIT;   // a ⌘Z (or, in Debug, esc) within this of ⏎ marks the ask bad
    const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'with', 'in', 'on', 'me', 'show', 'my', 'all', 'to', 'for', 'that', 'this', 'these', 'those', 'please', 'only']);
    const wordsOf = q => [...new Set(String(q).toLowerCase().match(/[a-z0-9']+/g) || [])].filter(w => !STOP.has(w));
    const shares = (a, b) => { const A = wordsOf(a), B = new Set(wordsOf(b)); return A.length > 0 && A.filter(w => B.has(w)).length / A.length >= 0.5; };
    const fresh = () => ({ typed: 0, deleted: 0, pasted: 0, t0: null });
    let keys = fresh(), last = null, flagLater = null;   // last: the ask settled most recently (a ⇧⌘/ after it names it)
    let rephrased = [];   // asks retyped since the last one kept (their first wording is labelled by the plan the owner kept, below)
    let open = null;
    const st = s => { try { return s ? JSON.parse(JSON.stringify({ verb: s.verb || null, scope: s.scope || [], arr: s.arr || {}, unknown: s.unknown || [] })) : null; } catch (_) { return null; } };
    const calc = () => { try { return current && typeof current.askCalc === 'function' ? current.askCalc() : null; } catch (_) { return null; } };
    // photos by handle only ("p12": the photo's place in the shoot), never a file name; looks as the look string
    const handle = id => { try { const i = current.data.order.indexOf(id); return i >= 0 ? 'p' + i : null; } catch (_) { return null; } };
    const lookOf = id => { try { const v = (current.state.look || {})[id]; return typeof v === 'string' ? v.slice(0, 400) : ''; } catch (_) { return ''; } };
    const opsOf = p => (p && Array.isArray(p.ops) ? p.ops : []).slice(0, 16).map(o => {
      const x = { op: String(o && o.op || '?').slice(0, 24) };
      for (const k of ['key', 'by', 'v']) if (o && (typeof o[k] === 'string' || typeof o[k] === 'number' || typeof o[k] === 'boolean')) x[k] = typeof o[k] === 'string' ? o[k].slice(0, 40) : o[k];
      if (o && Array.isArray(o.ids)) { x.n = o.ids.length; x.on = o.ids.slice(0, 20).map(handle).filter(Boolean); }
      return x;
    });
    const settle = (outcome, extra) => {
      const r = open; if (!r) return;
      open = null; clearTimeout(r.timer); clearTimeout(r.early); clearInterval(r.look);
      if (FULL && r.flag && outcome !== 'wrong' && outcome !== 'left') outcome = 'wrong';   // ⌥⌘/ while the note is being written: the flag wins
      const rec = Object.assign({ q: r.q, applied: r.applied, ok: r.ok, n: r.n, of: r.of, view: r.view, surface: 'pick', after: Date.now() - r.at, outcome }, extra || {});
      if (r.ms != null) rec.ms = r.ms;
      if (r.program) rec.program = r.program;
      if (r.card) rec.card = r.card;
      if (r.ops && r.ops.length) rec.ops = r.ops;
      if (r.looks && r.looks.length) rec.looks = r.looks.map(x => ({ h: x.h, before: x.before, after: lookOf(x.id) }));
      rec.level = r.level || (r.parsed && r.parsed.unknown && !r.parsed.unknown.length ? 'grammar' : r.ran && JSON.stringify(r.ran) !== JSON.stringify(r.parsed) ? 'match' : r.applied ? 'word' : 'none');
      if (r.why) rec.why = r.why;
      if (r.parsed) rec.parsed = r.parsed;
      if (r.ran && JSON.stringify(r.ran) !== JSON.stringify(r.parsed)) rec.ran = r.ran;
      if (r.loose && r.loose.length) rec.loose = r.loose;
      const fx = {}; for (const w of String(r.q).toLowerCase().split(/[^a-z0-9'-]+/)) if (askFixes.has(w)) fx[w] = askFixes.get(w);
      if (Object.keys(fx).length) rec.fixes = fx;
      if (r.shadow) rec.shadow = r.shadow;
      // the label for training (Tools/ask-planner/export-log.mjs): kept (applied, no ⌘Z within 10 s, no rephrase), bad (⌘Z within 10 s);
      // a rephrase then kept: the kept plan labels the first wording too (its own record, via "rephrase", which joins the examples)
      if (FULL) {
        rec.id = r.id;
        const ks = {}; for (const k of ['typed', 'deleted', 'pasted']) if (r.keys[k]) ks[k] = r.keys[k]; if (r.keys.ms != null) ks.ms = r.keys.ms; rec.keys = ks;
        const path = ['grammar']; if (rec.fixes || r.level === 'word') path.push('word'); if (r.level === 'example') path.push('example');
        if (r.level === 'match' || rec.ran || r.paths.has('match')) path.push('match'); if (r.paths.has('model')) path.push('model');
        if (r.level === 'planner' || r.shadow || r.paths.has('planner')) path.push('planner');
        if (r.shadow && /^(meaning|nothing left after the gate)/.test(String(r.shadow.why || '')) || r.paths.has('gate')) path.push('gate');
        if (r.meant) { path.push('label'); rec.meant = r.meant; }
        rec.path = path;
        const sg = Object.assign({}, r.stages); if (r.ms != null && sg.line == null) sg.line = r.ms; if (r.appliedAt) sg.apply = r.appliedAt - r.at; if (r.shadow && typeof r.shadow.ms === 'number' && sg.planner == null) sg.planner = Math.round(r.shadow.ms);
        rec.stages = sg; rec.shown = r.shown || 'none';
        if (outcome === 'wrong') { rec.flag = 'wrong'; if (r.note) { rec.note = r.note; askLabels.add(r.q, r.note); } }
        rec.label = outcome === 'acted' || outcome === 'refined' ? 'good' : outcome === 'undone' || outcome === 'retyped' || outcome === 'wrong' ? 'bad' : 'none';
      } else if (outcome === 'kept' && r.applied) rec.label = 'kept'; else if (outcome === 'undo' && rec.after <= BAD) rec.label = 'bad'; else if (outcome === 'undo' && r.applied) rec.label = 'kept';
      const now = Date.now(); rephrased = rephrased.filter(x => now - x.at < 120000);
      if (outcome === 'retyped') rephrased.push({ q: r.q, at: r.at, id: r.id, card: r.card });
      else if ((rec.label === 'kept' || rec.label === 'good') && (rec.program || rec.ops)) {
        for (const x of rephrased.slice(-3)) {
          const lab = { q: x.q, outcome: FULL ? rec.outcome : 'kept', applied: true, label: 'rephrase', via: 'rephrase', next: rec.q, surface: 'pick', after: now - x.at, n: rec.n, of: rec.of, level: rec.level };
          if (FULL && x.id) lab.id = x.id; if (FULL && x.card) lab.card = x.card;
          if (rec.program) lab.program = rec.program; if (rec.ops) lab.ops = rec.ops;
          try { Promise.resolve(native('askLog', { rec: lab })).catch(() => {}); } catch (_) {}
        }
        rephrased = [];
      } else if (outcome !== 'retyped') rephrased = [];
      askRecent.push({ q: rec.q, n: rec.n, ops: rec.ops || [], outcome: rec.outcome }); if (askRecent.length > 3) askRecent.shift();
      last = { id: rec.id, q: rec.q };
      if (flagLater && flagLater.id === rec.id) flagLater = null;
      try { Promise.resolve(native('askLog', { rec })).catch(() => {}); } catch (_) {}
    };
    // Debug: what the owner did inside the result, the way it showed (polled while the ask is open)
    const marksOf = () => { try { return Object.assign({}, current.state.marks || {}); } catch (_) { return {}; } };
    const resultIds = () => { const c = calc(), p = c && c.plan; let ids = p && Array.isArray(p.ops) ? p.ops.flatMap(o => Array.isArray(o.ids) ? o.ids : []) : [];
      if (!ids.length) { try { const cs = window.luminaCanvas && window.luminaCanvas.current(); if (cs && Array.isArray(cs.ids)) ids = cs.ids; } catch (_) {} } return [...new Set(ids.map(String))]; };
    const shownNow = () => { try { const s = current.state; if (s.tv || s.bv) return 'temp'; const cs = window.luminaCanvas && window.luminaCanvas.current(); if (cs && Array.isArray(cs.ids) && cs.ids.length) return 'split';
      return document.querySelector('[data-ask="1"]') ? 'highlight' : 'none'; } catch (_) { return 'none'; } };
    const watchResult = r => {
      if (!FULL || !r.applied) return;
      if (!r.shown || r.shown === 'none') r.shown = shownNow();
      if (!r.marks0) { r.marks0 = marksOf(); r.ids = resultIds(); }
      if (r.acted) return;
      try { if (current.state.view === 'edit') { r.acted = 'edit'; return; } } catch (_) {}
      const m = marksOf(), ids = r.ids && r.ids.length ? r.ids : Object.keys(Object.assign({}, m, r.marks0));
      if (ids.some(id => (m[id] || null) !== (r.marks0[id] || null))) r.acted = 'mark';
      if (r.acted && !r.early) r.early = setTimeout(() => { if (open === r && !r.flag) settle('acted'); }, Math.max(0, BAD - (Date.now() - r.at)));
    };
    const begin = q => {
      q = String(q || '').trim(); if (!q) return;
      if (open && (open.q === q || open.meant === q)) return;   // ⏎ again on the same words (or on what he meant by them, written out) (the line waits for the image match, then runs): one ask
      if (open) {
        if (!FULL) settle('retyped', { next: q.slice(0, 400) });
        else { const o = open; watchResult(o); let fu = false; try { fu = typeof current.askEff === 'function' && current.askEff(q) !== q; } catch (_) {}
          settle(fu ? 'refined' : shares(o.q, q) ? 'retyped' : o.acted ? 'acted' : 'ignored', { next: q.slice(0, 400) }); }
      }
      const c = calc(), p = c && c.plan, s = current && current.state, A = window.LuminaAsk;
      let of = null; try { of = current && current.data && Array.isArray(current.data.order) ? current.data.order.length : null; } catch (_) {}
      // parsed: the grammar's own reading (its unknown words kept); ran: what the page ran after its routing (the image match, a follow-up)
      let parsed = null; try { parsed = st(A.parse(q + ' ', c && c.ctx ? c.ctx : A.context([])).st); } catch (_) {}
      const r = open = { q, at: Date.now(), applied: false, ops: opsOf(p), looks: [], ok: p ? !!p.ok : null, n: p && typeof p.n === 'number' ? p.n : null, why: p && !p.ok && p.why ? String(p.why) : null,
        parsed, ran: st(c && c.st), loose: c && Array.isArray(c.loose) ? c.loose.filter(w => typeof w === 'string').slice(0, 16) : [], of, view: s && typeof s.view === 'string' ? s.view : null };
      if (FULL) { const k = keys; r.id = Math.random().toString(36).slice(2, 10); r.keys = Object.assign({}, k, { ms: k.t0 != null ? Date.now() - k.t0 : null }); delete r.keys.t0; keys = fresh();
        r.paths = new Set(); r.stages = {}; if (r.keys.ms != null) r.stages.type = r.keys.ms;
        try { const ac = askCard(); if (ac && ac.text) r.card = plannerCard(ac.text).slice(0, 6000); } catch (_) {}   // the planner card as the ask saw it (training rows)
        // the ⏎ itself to the stream at once (SetsAskLog.event: the unified log only, not the shoot's file); its outcome line follows
        try { Promise.resolve(native('askLog', { ev: true, rec: { q, outcome: 'open', applied: false, id: r.id, keys: r.keys, of, surface: 'pick' } })).catch(() => {}); } catch (_) {} }
      r.timer = setTimeout(() => { if (FULL) { watchResult(r); settle(r.acted ? 'acted' : 'ignored'); } else settle(r.applied ? 'kept' : 'none'); }, WAIT);
      // the line's answer once the page has one (the image match answers later): its words while it still shows this ask
      r.look = setInterval(() => { try { const a = current && current.state.ask; if (open === r && a && typeof a.q === 'string' && a.q.trim() === q && a.why) { r.why = String(a.why).slice(0, 200); if (r.ms == null && !r.applied) r.ms = Date.now() - r.at; } } catch (_) {} if (open === r) watchResult(r); }, 250);
    };
    // the page counted an ask's steps applied: the open ask, or (a chip, no ⏎) the one it names as its last
    askApplied = () => {
      const q = current && typeof current._askLast === 'string' ? current._askLast : null;
      if (q && (!open || (open.q !== q && open.meant !== q))) begin(q);
      if (!open) return;
      open.applied = true; open.ms = Date.now() - open.at; if (!open.appliedAt) open.appliedAt = Date.now();
      const c = calc(), p = c && c.plan; if (p && typeof p.n === 'number' && open.level !== 'planner' && open.level !== 'example') open.n = p.n;
      if (p && p.ok) { open.why = null; open.ops = opsOf(p); }
      // a look step: each photo's look before (now) and after (when the next move comes), at most 8
      const lk = p && Array.isArray(p.ops) ? p.ops.filter(o => o && /^look/.test(o.op) && Array.isArray(o.ids)).flatMap(o => o.ids) : [];
      open.looks = [...new Set(lk)].slice(0, 8).map(id => ({ id, h: handle(id), before: lookOf(id) })).filter(x => x.h);
    };
    window.addEventListener('keydown', e => {
      try {
        if (e.isComposing) return;
        const el = current && current.askRef && current.askRef.current;
        const inLine = el && (e.target === el || document.activeElement === el);
        if (FULL && inLine && e.key !== 'Enter') {   // the keystrokes that made the ask (counts only)
          if (keys.t0 == null) keys.t0 = Date.now();
          if (e.key === 'Backspace' || e.key === 'Delete') keys.deleted++;
          else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) keys.typed++;
        }
        if (e.key === 'Enter' && inLine) { const a = current.state.ask; if (a && typeof a.q === 'string' && a.q.trim()) begin(a.q); }
        else if (FULL && e.metaKey && e.altKey && !e.shiftKey && (e.code === 'Slash' || e.key === '/' || e.key === '÷')) { const h = window.__lumina; if (h && typeof h.command === 'function' && h.command('askWrong')) e.preventDefault(); }   // ⌥⌘/ where no menu took it (a browser)
        else if (FULL && open && (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')))) { if (Date.now() - open.at <= BAD && !open.flag) settle('undone'); }
        else if (!FULL && e.key === 'Escape') settle('esc');
        else if (!FULL && (e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) settle('undo');
      } catch (_) {}
    }, true);
    window.addEventListener('pagehide', () => settle('left'));
    if (FULL) document.addEventListener('paste', e => { try { const el = current && current.askRef && current.askRef.current; if (el && e.target === el) { keys.pasted++; if (keys.t0 == null) keys.t0 = Date.now(); } } catch (_) {} }, true);
    // ⌥⌘/ (Debug): the last ask was wrong. start: the open ask is held for the note (or the one settled last is named);
    // done(note): the open one settles as wrong with the note, or a line of its own names the settled one by id
    const flagStart = () => {
      if (!FULL) return null;
      if (open) { open.flag = true; return { q: open.q }; }
      if (last) { flagLater = last; return { q: last.q }; }
      return null;
    };
    const flagDone = noteText => {
      if (!FULL) return false;
      const n = typeof noteText === 'string' ? noteText.trim().slice(0, 400) : '';
      if (open && open.flag) { open.note = n; settle('wrong'); return true; }
      const f = flagLater; flagLater = null; if (!f) return false;
      const rec = { q: f.q, outcome: 'wrong', applied: false, flag: 'wrong', via: 'flag', label: 'bad', surface: 'pick' }; if (f.id) rec.id = f.id; if (n) { rec.note = n; askLabels.add(f.q, n); }
      try { Promise.resolve(native('askLog', { rec })).catch(() => {}); } catch (_) {}
      return true;
    };
    // the page (or a later stage of the line) says which level answered and with what: { level: 'grammar' | 'word' | 'example' |
    // 'planner' | 'match', ops: [{op, …}], ms }; it applies to the ask being logged now
    const note = o => {
      if (!open || !o || typeof o !== 'object') return false;
      if (['grammar', 'word', 'example', 'planner', 'match'].includes(o.level)) open.level = o.level;
      if (Array.isArray(o.ops)) { open.ops = opsOf({ ops: o.ops });   // a later level's answer: its own count, not the line's first reading
        const ns = open.ops.filter(x => typeof x.n === 'number').map(x => x.n); if ((o.level === 'planner' || o.level === 'example') && ns.length) open.n = Math.max(...ns); }
      if (typeof o.ms === 'number' && isFinite(o.ms) && o.ms >= 0) open.ms = Math.round(o.ms);
      if (FULL && open.paths) {   // a stage the page timed ({ path: 'model', stage: 'model', ms }); the planner's own ms
        if (typeof o.path === 'string') open.paths.add(o.path);
        if (o.level === 'planner' || o.level === 'example') open.paths.add(o.level);
        if (typeof o.stage === 'string' && typeof o.ms === 'number' && isFinite(o.ms) && o.ms >= 0) open.stages[o.stage] = Math.round(o.ms);
        else if (o.level === 'planner' && typeof o.ms === 'number') open.stages.planner = Math.round(o.ms);
      }
      if (o.program && typeof o.program === 'object' && !Array.isArray(o.program)) { try { const s = JSON.stringify(o.program); if (s.length <= 4096) open.program = JSON.parse(s); } catch (_) {} }
      // the planner's shadow answer (Debug): what it would have done, beside what the line did; logged, never acted on
      if (o.shadow && typeof o.shadow === 'object') { try { const s = JSON.stringify(o.shadow); if (s.length <= 4096) open.shadow = JSON.parse(s); } catch (_) {} }
      return true;
    };
    // the line ran what the owner meant (his label) for the open ask
    const meant = (q, m) => { if (open && open.q === String(q || '').trim()) open.meant = m; };
    return { meant, move: outcome => { if (FULL && outcome === 'undo') { if (open && Date.now() - open.at <= BAD && !open.flag) settle('undone'); } else settle(outcome); }, note, flagStart, flagDone,
      state: () => (open ? { q: open.q, applied: open.applied, n: open.n, id: open.id || null } : null) };
  })();
  // The ask log's hook for the line's later stages (lumina.askNote({ level, ops, ms })): true when an ask is being logged.
  window.lumina.askNote = o => askLog.note(o);
  // ⌥⌘/ (Debug): { start: true } → { q } the ask being flagged (the page asks what was meant), { note } → saved
  window.lumina.askFlag = o => (o && o.start ? askLog.flagStart() : askLog.flagDone(o && o.note));
  // what the owner meant by these words, when he has said (⌥⌘/ with a note) for the same or nearly the same ask; null otherwise
  window.lumina.askMeant = q => { const m = askLabels.find(q); if (m) askLog.meant(q, m); return m; };
  if (cfg.loopback === false) { delete window.lumina.askFlag; delete window.lumina.askMeant; }

  // ---- The ask planner (Debug builds: the op exists only there, and plumbing drops this hook where the host has no loopback) ----
  // lumina.askPlanner(ask, { shadow }) → { ok, why, steps, say, cant, asked, program, raw, gate, n, ms, lm, model } | null.
  // The page asks it after ⏎ only, when its own reading did not cover the whole ask (and in the background, `shadow`, on asks it
  // did read: logged, never acted on). The model is a Qwen3.5-4B LoRA trained on ask → program pairs (Tools/ask-planner, text
  // only), served by LM Studio on the Mac's loopback (SetsAskPlannerLM); its prompt is the one it was trained on: the system line
  // (Tools/ask-planner/sys.json) and the planner card (Tools/ask-planner/card.mjs's cut of the state card, askCard above).
  // Here its program (validated on the Mac) runs on a world made of the page's own items, as Tools/askplan/lang.mjs runs it;
  // then the gate (Tools/ask-planner/gate.mjs): a change statement no word of the ask calls for is dropped (PLAN_LIC), and the
  // meaning check refuses the whole program when what it would change isn't named by the ask (PLAN_MEAN), is a look by name,
  // or keeps outside the bursts the ask names. What is left comes back as the page's own steps; nothing is applied here.
  // The licence tables: tinker-planner's gate-licence.json (Tools/ask-planner/gate.mjs --emit-licence, 7a35b2d9, 2026-12-03): base, L, S; held rows unread.
  const PLAN_SYS = "Lumina ask planner. Answer with ONE program as compact JSON {\"v\":1,\"do\":[\u2026]}, nothing else. Change nothing (keep, un-keep, look, crop, heal, remove, stitch, export) unless the ask says so. Ask back when who or what is unclear; cant for what no op does.";
  const PLAN_BASE = {"keep":["keep","keeper","pick","star","select"],"unkeep":["unkeep","reject","drop","unpick"],"mark":["mark","flag","label"],"move":["move","put","drag"],"join":["join","merge","combine"],"split":["split","separate","break","unstack"],"look":["look","warm","warmer","cool","cooler","bright","brighter","dark","darker","brighten","darken","contrast","dehaze","haze","rescue","recover","fix","exposure","shadow","highlight","vibrant","saturat","punch","pop","tone","colour","color","grade","edit","lift"],"crop":["crop","square","trim"],"straighten":["straighten","level","horizon","tilt"],"heal":["heal","dust","spot","clean","blemish"],"remove":["remove","erase","take","delete","rid","clear"],"mask":["mask"],"copylook":["copy","paste","match","same"],"stitch":["stitch","pano","panorama"],"hdr":["hdr","merge","bracket"],"set":["set","save","call","name","collection","album","story","tell"],"variant":["variant","version","copy","alt"],"export":["export","save","jpeg","jpg","deliver","out"],"tether":["tether","send","hand"]};
  const PLAN_LIC = {"move":["down","drag","move","own","push","put"],"join":["city","combine","join","merge"],"split":["break","separate","split","unstack"],"keep":["as","best","blink","body","cafe","coupl","crispest","dozen","each","eyes","food","frame","garden","hold","hotel","identical","ilce","keeep","keep","keeper","kep","m","market","nobody","now","overall","park","pick","punchier","runner","scene","select","sharpest","single","star","strongest","ten","top"],"unkeep":["clear","drop","reject","remain","rest","shut","un","unkeep","unpick"],"mark":["flag","gone","label","mark","maybe"],"look":["auto","between","bit","black","bright","brighten","brighter","but","color","colour","contrast","cool","cooler","coupl","dark","darken","darker","dehaze","do","edit","exposure","fix","gone","grade","haze","highlight","horizontal","lift","little","lock","look","make","moody","more","neon","noise","park","pop","punch","punchier","recover","rescue","retak","rooftop","saturat","shadow","sharpen","street","tone","touch","turn","up","version","vibrant","warm","warmer","white","yet"],"crop":["crop","cut","heal","instagram","overlook","print","skyline","spot","square","tighter","trim"],"straighten":["clockwise","degre","horizon","level","overlook","print","rotate","straighten","tilt"],"heal":["acros","blemish","clean","dust","heal","isolate","sensor","spot"],"remove":["background","clear","delete","erase","remove","rid","take"],"mask":["brighten","darken","deeper","face","mask"],"copylook":["copy","match","paste","rest","same"],"stitch":["pano","panorama","panoramic","stitch","upright"],"hdr":["bracket","hdr","merge"],"set":["album","blog","call","collection","mix","nam","name","proof","save","scen","send","set","story","tell"],"variant":["alt","copy","variant","version"],"export":["deliver","export","instagram","jpeg","jpg","out","save","set","web"],"tether":["hand","send","tether"]};
  const PLAN_MEAN = {"move":["down","drag","move","own","push","put"],"join":["combine","join","merge"],"split":["break","separate","split","unstack"],"keep":["best","blink","coupl","crispest","eyes","hold","hotel","keeep","keep","keeper","kep","pick","punchier","runner","select","sharpest","star","strongest"],"unkeep":["clear","drop","reject","remain","rest","shut","un","unkeep","unpick"],"mark":["flag","label","mark","maybe"],"look":["black","bright","brighten","brighter","color","colour","contrast","cool","cooler","coupl","dark","darken","darker","dehaze","edit","exposure","fix","grade","haze","highlight","lift","moody","noise","pop","punch","punchier","recover","rescue","saturat","shadow","sharpen","tone","vibrant","warm","warmer","white"],"crop":["crop","cut","heal","instagram","overlook","print","spot","square","tighter","trim"],"straighten":["clockwise","degre","horizon","level","overlook","print","rotate","straighten","tilt"],"heal":["acros","blemish","clean","dust","heal","isolate","sensor","spot"],"remove":["background","clear","delete","erase","remove","rid","take"],"mask":["brighten","darken","deeper","face","mask"],"copylook":["copy","match","paste","rest","same"],"stitch":["pano","panorama","panoramic","stitch","upright"],"hdr":["bracket","hdr","merge"],"set":["album","call","collection","mix","nam","name","save","scen","send","set","story","tell"],"variant":["alt","copy","variant","version"],"export":["deliver","export","instagram","jpeg","jpg","out","save","set","web"],"tether":["hand","send","tether"]};
  const planWords = q => (String(q).toLowerCase().match(/[a-z]+/g) || []).map(w => w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w);
  const planNear = (a, b) => {
    if (a === b) return true; if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
    if (a.startsWith(b) || b.startsWith(a)) return true;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
    return d[a.length][b.length] <= 1;
  };
  const PLAN_CHANGE = new Set(Object.keys(PLAN_LIC));
  // the planner card (Tools/ask-planner/card.mjs): counts and clock times off the shoot lines, at most 16 tags, no signals line
  const plannerCard = text => {
    const noCounts = s => s.split(/,\s*/).map(x => x.replace(/\s+\d+$/, '')).join(', ');
    return String(text || '').split('\n').map(l => {
      if (l.startsWith('rows: ')) return 'rows: ' + l.slice(6).split(' · ').map(r => r.replace(/^(\S+) \d\d:\d\d (.+) \d+$/, '$1 $2').replace(/^(\S+) \d\d:\d\d \d+$/, '$1')).join(' · ');
      if (l.startsWith('on screen: ')) return 'on screen: ' + l.slice(11).split(' · ').map(r => r.replace(/^(\S+) \d\d:\d\d /, '$1 ')).join(' · ');
      if (l.startsWith('tags')) return 'tags: ' + noCounts(l.replace(/^tags[^:]*: /, '')).split(', ').slice(0, 16).join(', ');
      if (l.startsWith('text read: ')) return 'text read: ' + noCounts(l.slice(11));
      if (l.startsWith('bodies: ')) return l.split(' · ').map(p => { const i = p.indexOf(': '); return i < 0 ? p : p.slice(0, i + 2) + noCounts(p.slice(i + 2)); }).join(' · ');
      if (l.startsWith('signals: ')) return null;
      return l;
    }).filter(l => l != null).join('\n');
  };
  // The world: the page's items (askItems: tags, faces, text, sharpness, the Mac's signals) under the card's handles.
  const planWorld = () => {
    const l = current; if (!l || !l.data || typeof l.askItems !== 'function') return null;
    let I = []; try { I = l.askItems() || []; } catch (_) { return null; }
    const C = window.luminaCanvas, get = f => { try { return f() || null; } catch (_) { return null; } };
    const cv = get(() => C.items()) || [], cs = get(() => C.current()), ls = get(() => window.luminaState()) || {};
    const order = (l.data.order || []).map(String), P = new Map(I.map(x => [String(x.id), x])), stackOf = new Map(), stackH = new Map(), rowOf = new Map(), retake = new Set();
    for (const x of cv) { const id = String(x.id); if (x.stack != null) { if (!stackH.has(x.stack)) stackH.set(x.stack, 's' + stackH.size); stackOf.set(id, String(x.stack)); } if (x.row != null) rowOf.set(id, String(x.row)); if (x.retake) retake.add(id); }
    const days = [...new Set(order.map(id => { const t = P.get(id) && P.get(id).date; return t != null ? new Date(t).toDateString() : null; }).filter(Boolean))];
    const S = { cursor: ls.cur != null ? String(ls.cur) : null, sel: Array.isArray(ls.sel) ? ls.sel.map(String).filter(id => P.has(id)) : [], view: cs && Array.isArray(cs.ids) ? cs.ids.map(String) : null,
      open: ls.open != null ? String(ls.open) : null, unf: !!ls.unf, last: planLast.filter(id => P.has(id)), kept: new Set(order.filter(id => P.get(id) && P.get(id).kept)) };
    return { order, P, stackOf, stackH: new Map([...stackH].map(([k, v]) => [v, k])), rowOf, retake, days, S };
  };
  let planLast = [];
  const planRun = (prog, W, matched) => {
    const out = { ok: true, why: '', effects: [], say: [], cant: [], asked: null }, env = new Map(); let stop = false;
    const fail = why => { out.ok = false; out.why = why; stop = true; };
    const S = W.S, P = id => W.P.get(id), live = () => W.order;
    const set = ids => [...new Set(ids)];
    const tOf = id => { const p = P(id); return p && p.date != null ? p.date : 0; };
    const timeSort = ids => ids.slice().sort((a, b) => tOf(a) - tOf(b) || W.order.indexOf(a) - W.order.indexOf(b));
    const stackIds = g => W.order.filter(id => W.stackOf.get(id) === g), rowIds = r => W.order.filter(id => W.rowOf.get(id) === r);
    const screen = () => S.view || live();
    const ref = r => {
      switch (r) {
        case '@all': return live();
        case '@kept': return live().filter(id => S.kept.has(id));
        case '@screen': return screen();
        case '@this': { if (!S.cursor || !P(S.cursor)) return null; const g = W.stackOf.get(S.cursor); return g && !S.unf && S.open !== g ? stackIds(g) : [S.cursor]; }
        case '@open': return S.open ? stackIds(S.open) : null;
        case '@here': { const r0 = S.cursor && W.rowOf.get(S.cursor); return r0 != null ? rowIds(r0) : null; }
        case '@last': return S.last.length ? S.last.slice() : null;
        case '@these': return S.sel.length ? S.sel.slice() : S.last.length ? S.last.slice() : screen();
      }
      return null;
    };
    const minOf = id => { const t = tOf(id); if (!t) return null; const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
    const hm = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
    const PART = { morning: [300, 660], midday: [660, 900], afternoon: [900, 1080], evening: [1080, 1260], night: [1260, 300] };
    const lum = p => p.lum == null ? null : p.lum > 1 ? p.lum / 100 : p.lum;
    const low = v => String(v).toLowerCase(), sing = w => w.replace(/s$/, '');
    const test = (id, Pr) => {
      const p = P(id) || {}, k = Object.keys(Pr)[0], v = Pr[k];
      switch (k) {
        case 'not': return !test(id, v);
        case 'all': return v.every(x => test(id, x));
        case 'any': return v.some(x => test(id, x));
        case 'is': return v === 'sharp' ? p.sharp != null && p.sharp >= 0.5 : v === 'soft' ? p.sharp != null && p.sharp < 0.35 : v === 'retake' ? W.retake.has(id)
          : v === 'dark' ? lum(p) != null && lum(p) < 0.25 : v === 'bright' ? lum(p) != null && lum(p) > 0.7 : v === 'tall' ? !!p.tall : v === 'wide' ? p.tall === false
          : v === 'kept' ? S.kept.has(id) : v === 'unkept' ? !S.kept.has(id) : v === 'stacked' ? W.stackOf.has(id) : v === 'single' ? !W.stackOf.has(id) : false;
        case 'has': return v === 'sky' ? !!p.sky : v === 'people' ? !!p.people || (p.faces || 0) > 0 : v === 'faces' ? (p.faces || 0) > 0 : v === 'text' ? (p.text || []).length > 0 : false;
        case 'tag': { const w = sing(low(v)); return (p.tags || []).some(t => sing(low(t)) === w); }
        case 'text': return (p.text || []).some(t => low(t).includes(low(v)));
        case 'body': return p.body != null && low(p.body).includes(low(v));
        case 'lens': return p.lens != null && (low(p.lens).includes(low(v)) || low(p.lens).includes(low(v).replace(/mm$/, '') + ' mm'));
        case 'focus': return p.focus === v;
        case 'hi': return p.hi === v;
        case 'sky': return p.skyV === v;
        case 'eyes': return p.shut == null ? false : v === 'shut' ? !!p.shut : !p.shut;
        case 'expo': return p.expo === v;
        case 'cut': return !!p.cutOff;
        case 'part': { const m = minOf(id); if (m == null) return false; const [a, b] = PART[v]; return a < b ? m >= a && m < b : m >= a || m < b; }
        case 'day': { const t = tOf(id); return !!t && W.days.indexOf(new Date(t).toDateString()) === v - 1; }
        case 'time': { const m = minOf(id); return m != null && (v.from == null || m >= hm(v.from)) && (v.to == null || m < hm(v.to)); }
        case 'num': { const x = v.k === 'sharp' ? p.sharp : v.k === 'subject' ? (p.subSharp != null ? p.subSharp : p.sharp) : v.k === 'light' ? lum(p) : v.k === 'faces' ? p.faces : null;
          if (x == null) return false; return v.op === '<' ? x < v.v : v.op === '<=' ? x <= v.v : v.op === '>' ? x > v.v : v.op === '>=' ? x >= v.v : x === v.v; }
        case 'in': { const s = ev(v); return !!s && s.includes(id); }
      }
      return false;   // person, place, looks: no names or places in the app yet
    };
    const keyOf = (id, key) => { const p = P(id) || {}; return key === 'sharp' || key === 'score' ? (p.sharp || 0) : key === 'subject' ? (p.subSharp != null ? p.subSharp : p.sharp || 0) : key === 'time' ? -tOf(id) : key === 'newest' ? tOf(id)
      : key === 'light' ? (lum(p) || 0) : key === 'faces' ? (p.faces || 0) : key === 'eyes' ? (p.shut === false ? 1 : 0) + (p.sharp || 0) / 10 : 0; };
    const groupKey = (id, by) => { const p = P(id) || {}, m = minOf(id); if (typeof by === 'object') return m == null ? '?' : String(Math.floor(m / by.minutes));
      return by === 'scene' || by === 'row' ? W.rowOf.get(id) : by === 'stack' ? (W.stackOf.get(id) || id) : by === 'hour' ? (m == null ? '?' : String(Math.floor(m / 60))) : by === 'day' ? String(tOf(id) ? new Date(tOf(id)).toDateString() : '?')
        : by === 'body' ? p.body : by === 'lens' ? p.lens : by === 'src' ? p.src : by === 'similar' ? (p.alike || id) : by === 'focus' ? (p.focus || '?') : by === 'hi' ? (p.hi || '?') : by === 'orientation' ? (p.tall ? 'tall' : 'wide') : 'all'; };
    const groups = (ids, by) => { const M = new Map(); for (const id of timeSort(ids)) { const k = String(groupKey(id, by)); if (!M.has(k)) M.set(k, []); M.get(k).push(id); } return [...M.values()]; };
    const best = (ids, key, n) => ids.slice().sort((a, b) => keyOf(b, key) - keyOf(a, key) || tOf(a) - tOf(b)).slice(0, n);
    const ev = X => {
      if (stop) return null;
      if (typeof X === 'string') { if (X.startsWith('$')) { const v = env.get(X.slice(1)); return v && v.groups ? v : v || null; } const r = ref(X); if (!r) { fail('nothing is ' + X.slice(1) + ' right now'); return null; } return r; }
      if (!X || typeof X !== 'object') return null;
      if ('all' in X) return X.all === 'photos' ? live() : X.all === 'stacks' ? live().filter(id => W.stackOf.has(id)) : live();
      if ('id' in X) { const out2 = []; for (const h of X.id) { const k = h[0], n = h.slice(1);
        if (k === 'p') { const id = W.order[+n]; if (!id) { fail('no photo ' + h); return null; } out2.push(id); }
        else if (k === 's') { const g = W.stackH.get(h); if (g == null) { fail('no stack ' + h); return null; } out2.push(...stackIds(String(g))); }
        else if (k === 'r') { const ids = rowIds(n); if (!ids.length) { fail('no row ' + h); return null; } out2.push(...ids); }
        else { fail('no ' + h + ' here'); return null; } } return set(out2); }
      const base = 'in' in X ? ev(X.in) : screen(); if (!base || stop) return null; const ph = base.groups ? base.groups.flat() : base;
      if ('of' in X) return timeSort(ph);
      if ('regions' in X) { fail('regions are not here yet'); return null; }
      if ('where' in X) return ph.filter(id => test(id, X.where));
      if ('match' in X) { const m = matched.get(low(X.match)); if (!m) { fail('no image match for “' + X.match + '”'); return null; } const keep = X.band === 'maybe' ? m.maybe : m.found; return ph.filter(id => keep.has(id)); }
      if ('best' in X) { const n = X.n || 1; if (X.per) return timeSort(groups(ph, X.per).flatMap(g => best(g, X.best, n))); return timeSort(best(ph, X.best, n)); }
      if ('spread' in X) { const G = groups(ph, X.per || 'scene').map(g => best(g, X.key || 'score', g.length)), picked = []; let round = 0;
        while (picked.length < X.spread && G.some(r => r.length > round)) { for (const r of G) if (r[round] && picked.length < X.spread) picked.push(r[round]); round++; } return timeSort(picked); }
      if ('edge' in X) { const L = timeSort(ph), n = X.n || 1; return X.edge === 'first' ? L.slice(0, n) : L.slice(-n); }
      if ('and' in X || 'or' in X || 'minus' in X) { const L = (X.and || X.or || X.minus).map(ev); if (stop || L.some(x => !x)) return null; const A = L.map(x => x.groups ? x.groups.flat() : x);
        if (X.and) return A.reduce((a, b) => a.filter(x => b.includes(x))); if (X.or) return timeSort(set(A.flat())); return A[0].filter(x => !A[1].includes(x)); }
      if ('groups' in X) return { groups: groups(ph, X.groups) };
      return null;
    };
    const call = s => {
      if (stop) return; const a = {}; for (const k of Object.keys(s)) if (k !== 'op' && k !== 'on') a[k] = s[k];
      let on = null; if ('on' in s) { const x = ev(s.on); if (!x || stop) return; if (x.groups) return fail(s.op + ' on groups: use for'); on = timeSort(set(x)); if (!on.length) return fail(s.op + ': nothing to ' + s.op); }
      if (s.op === 'say') { out.say.push(String(a.text || '')); return; }
      if (s.op === 'count') { out.say.push(on.length + (on.length === 1 ? ' photo' : ' photos')); S.last = on.slice(); return; }
      if (s.op === 'keep' && on && !on.some(id => !S.kept.has(id))) return fail('already kept');
      if (s.op === 'unkeep' && on && !on.some(id => S.kept.has(id))) return fail('none of these is kept');
      out.effects.push({ op: s.op, on, args: a });
      if (s.op === 'view') S.view = on.slice(); if (s.op === 'keep') on.forEach(id => S.kept.add(id)); if (s.op === 'unkeep') on.forEach(id => S.kept.delete(id));
      if (s.op === 'back' || s.op === 'home') S.view = null;
      if (on) S.last = on.slice();
    };
    const exec = L => { for (const s of L || []) { if (stop) return;
      if ('let' in s) { const x = ev(s.be); if (stop) return; if (!x) return fail('nothing for ' + s.let); env.set(s.let, x); continue; }
      if ('for' in s) { const x = ev(s.in); if (!x || stop) return; const list = x.groups ? x.groups : x.map(id => [id]); let n = 0; for (const it of list) { if (++n > 1000) return fail('over 1000 loop turns'); env.set(s.for, it); exec(s.do); } continue; }
      if ('if' in s) { const c = s.if, x = ev(c.empty != null ? c.empty : c.count); if (stop) return; const n = !x ? 0 : x.groups ? x.groups.length : x.length;
        const yes = 'empty' in c ? n === 0 : c.op === '<' ? n < c.v : c.op === '<=' ? n <= c.v : c.op === '>' ? n > c.v : c.op === '>=' ? n >= c.v : n === c.v; exec(yes ? s.then : (s.else || [])); continue; }
      if ('ask' in s) { out.asked = { ask: String(s.ask), choices: Array.isArray(s.choices) ? s.choices.map(String) : null }; stop = true; return; }
      if ('cant' in s) { out.cant.push(String(s.cant)); continue; }
      if ('op' in s) call(s); } };
    exec(prog.do);
    if (out.asked) { out.effects = []; out.ok = true; out.why = 'asked'; }
    return out;
  };
  // gate.mjs's gate(): change statements the ask's words don't call for are dropped (recursively); an empty program is refused
  const planGate = (ask, prog) => {
    const A = [...new Set(planWords(ask))], dropped = [], place = !!(window.LuminaAsk && window.LuminaAsk.placeKeep && window.LuminaAsk.placeKeep(ask));   // "keep penguins up top" is where they go
    const ok = s => !s || !s.op || !PLAN_CHANGE.has(s.op) || !(place && s.op === 'keep') && (PLAN_LIC[s.op] || []).some(w => (PLAN_BASE[s.op] || []).includes(w) ? A.some(a => planNear(a, w)) : A.includes(w));   // one typo for BASE words only: a learned word must match ("dark" is one edit from "park")
    const prune = list => (list || []).flatMap(s => { if (!ok(s)) { dropped.push(s.op); return []; } const t = Object.assign({}, s); for (const k of ['do', 'then', 'else']) if (t[k]) t[k] = prune(t[k]); if (s.for && !t.do.length) return []; return [t]; });
    const out = Object.assign({}, prog, { do: prune(prog.do) });
    return out.do.length ? { program: out, dropped } : { program: null, dropped, why: 'nothing left after the gate (' + dropped.join(' ') + ')' };
  };
  // gate.mjs's meaning(): what the program would change must be named by the ask
  const planMeaning = (ask, effects, W) => {
    const A = planWords(ask), says = w => A.some(a => planNear(a, w)), bursts = says('burst') || says('stack');
    const byName = /\blike (?:an? |the )?[A-Z][a-z]+/.test(ask) || /\b(film|movie|in the style of|style of)\b/i.test(ask);
    for (const e of effects) {
      if (!PLAN_CHANGE.has(e.op)) continue;
      if (['look', 'copylook', 'variant'].includes(e.op) && byName) return 'meaning: a look by name';
      if (!(PLAN_MEAN[e.op] || []).some(says)) return 'meaning: ' + e.op + ' not named by the ask';
      if (bursts && ['keep', 'unkeep', 'mark'].includes(e.op) && (e.on || []).some(id => !W.stackOf.has(id))) return 'meaning: ' + e.op + ' outside the bursts the ask names';
    }
    return '';
  };
  // effects → the page's own steps: one arrangement for finds, rows and order; canvas ops through its op table; keeps; a view
  const PLAN_GROUP = { day: 'day', body: 'body', lens: 'lens', src: 'src', similar: 'similar', focus: 'focus', hi: 'hi', none: 'none', scene: null, row: null, time: null };
  const planSteps = (effects, cant) => {
    const steps = []; let arr = null;
    const flush = () => { if (arr) steps.push(arr); arr = null; };
    const hhmm = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
    for (const e of effects) {
      const a = e.args || {}, ids = e.on;
      switch (e.op) {
        case 'view': arr = Object.assign(arr || { k: 'arrange' }, { ids: ids.slice() }); break;
        case 'group': if (a.by === 'hour' || (a.by && typeof a.by === 'object')) { flush(); steps.push({ k: 'canvas', op: { op: 'breaks', sec: a.by === 'hour' ? 3600 : a.by.minutes * 60 } }); }
          else if (a.by in PLAN_GROUP) arr = Object.assign(arr || { k: 'arrange' }, { groupBy: PLAN_GROUP[a.by] }); else cant.push('rows by ' + a.by + ' are not here yet'); break;
        case 'order': if (a.by === 'sharp' || a.by === 'time') arr = Object.assign(arr || { k: 'arrange' }, { orderBy: a.by, dir: a.dir || null }); else cant.push('ordering by ' + a.by + ' is not here yet'); break;
        case 'overlay': if (a.what === 'focus') arr = Object.assign(arr || { k: 'arrange' }, { mark: 'focus' }); else cant.push(a.what + ' overlays are not here yet'); break;
        case 'breaks': flush(); steps.push({ k: 'canvas', op: a.sec != null ? { op: 'breaks', sec: a.sec } : a.v === 'scene' ? { op: 'breaks', sec: 0 } : { op: 'breaks', v: a.v } }); break;
        case 'zoom': flush(); steps.push({ k: 'canvas', op: a.reset ? { op: 'zoom', v: 'reset' } : a.per != null ? { op: 'zoom', per: a.per } : { op: 'zoom', v: a.step } }); break;
        case 'stacks': flush(); steps.push({ k: 'canvas', op: { op: 'stacks', v: a.v } }); break;
        case 'stack': flush(); steps.push({ k: 'canvas', op: { op: 'stack1', v: a.v, ids } }); break;
        case 'goto': flush(); steps.push({ k: 'canvas', op: { op: 'goto', min: hhmm(a.at) } }); break;
        case 'move': flush(); steps.push({ k: 'canvas', op: { op: 'move', v: a.to === 'above' ? -1 : a.to === 'below' ? 1 : 'new', ids } }); break;
        case 'join': case 'split': flush(); steps.push({ k: 'canvas', op: { op: e.op, ids } }); break;
        case 'select': flush(); steps.push({ k: 'canvas', op: a.row ? { op: 'select', row: a.row } : { op: 'select', ids } }); break;
        case 'back': case 'home': flush(); steps.push({ k: 'canvas', op: e.op === 'home' ? { op: 'back', home: true } : { op: 'back' } }); break;
        case 'tv': flush(); steps.push({ k: 'tv', kind: a.kind, ids }); break;
        case 'keep': case 'unkeep': flush(); steps.push({ k: e.op, ids }); break;
        default: cant.push((e.op === 'look' ? 'a look' : e.op) + ' from the ask line is not here yet');
      }
    }
    flush(); return steps;
  };
  const planMatches = (prog) => {
    const want = new Set(); (function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (typeof o.match === 'string') want.add(o.match.toLowerCase()); Object.values(o).forEach(walk); } })(prog);
    const l = current, byP = {}; try { for (const [id, p] of Object.entries(l.data.byId)) if (p && p.path) byP[p.path] = id; } catch (_) {}
    const M = new Map();
    // without the 4B's found check: a program's match sets (up to four at once) each waited on ten photos through the one vision
    // model, 1.3–4.2 s and once 13.9 s for the planner's answer on the owner's asks (2026-12-03); SigLIP with the labels and the
    // index's words answers in milliseconds and keeps the precision within a point (the check's own gain, SetsAskMatch)
    return Promise.all([...want].slice(0, 4).map(w => (typeof window.lumina.match === 'function' ? Promise.resolve(window.lumina.match({ content: w, check: false })).catch(() => null) : Promise.resolve(null)).then(r => {
      if (!r) return; const ids = L0 => new Set((Array.isArray(L0) ? L0 : []).map(p => byP[p] || p));
      M.set(w, { found: ids(r.keep), maybe: new Set([...ids(r.keep), ...ids(r.unsure)]) });
    }))).then(() => M);
  };
  // The flat reading (2026-12-31): an ask that lays the canvas out in parts ("penguins up top by focus, a divider, the rest of that day,
  // then the other days in small rows") goes to the plain Qwen3-4B (askModel's own, untrained) with a small format: it only fills in the
  // parts, and the code here finds the photos and builds the sections. The planner's language has no word for any of this. 30 made-up asks
  // (~/LuminaEvidence/inkling-sections): the 4B 12 right writing programs, 25 filling this in; Qwen 1.7B 13, the trained planner 12.
  // It only arranges: any other act, or an ask that also changes photos (warmer, crop, export), is the planner's as before.
  const FLAT_SYS = `Turn what a photographer types into one line of JSON. JSON only.

First choose "act":
"arrange" = lay the canvas out in parts, top to bottom. {"act":"arrange","parts":[PART,...]}
"keep" = mark photos as keepers. {"act":"keep","find":"...","best":N,"by":KEY,"per":"stack"}  (best, by, per only when said)
"show" = show only some. {"act":"show","find":"..."}
"order" = sort all photos. {"act":"order","by":KEY}

PART is one of
{"find":"what is in the picture"}
{"same_day_as":"what is in the picture"}  other photos from the days that thing was shot
{"rest":true}  everything left: other days, everything else
A PART can also have "by":KEY when it is ranked, and "small":true when its rows are minimized, collapsed, folded or shrunk.
KEY: sharp (focus, sharpness), light (brightness), newest, time, faces, size

"keep X on top", "keep X separate", "keep X together" mean arrange, not keep.
A divider is always drawn between parts. Ignore spelling mistakes.

boats first then everything else
{"act":"arrange","parts":[{"find":"boats"},{"rest":true}]}
keep temples up top by brightness, below that whatever else i shot those days, collapse the other days
{"act":"arrange","parts":[{"find":"temples","by":"light"},{"same_day_as":"temples"},{"rest":true,"small":true}]}
keep the 3 sharpest of every stack
{"act":"keep","best":3,"by":"sharp","per":"stack"}
keep all the boats
{"act":"keep","find":"boats"}
just the temples
{"act":"show","find":"temples"}
sharpest first
{"act":"order","by":"sharp"}`;
  const FLAT_RE = /\b(up top|up front|on top|(?:at|to) the (?:top|bottom)|then|sections?|di?viders?|sep[ae]rate(?:d|ly)?|below|beneath|under(?:neath)?|same day|th(?:at|ose) days?|other days|the rest|everything else|minimi[sz]ed?|collapsed?|folded|small rows)\b/i;
  const FLAT_NOT = ['unkeep', 'look', 'crop', 'heal', 'remove', 'stitch', 'export', 'mark'];
  const FLAT_KEY = { focus: 'sharp', sharp: 'sharp', sharpness: 'sharp', sharpest: 'sharp', light: 'light', bright: 'light', brightness: 'light', brightest: 'light', newest: 'newest', latest: 'newest', faces: 'faces', time: 'time', oldest: 'time' };
  const flatAsk = q => FLAT_RE.test(q) && !FLAT_NOT.some(op => (PLAN_BASE[op] || []).some(w => planWords(q).includes(w)));
  const flatLMs = new Map();
  const flatLM = q => {
    const k = q.toLowerCase(), hit = flatLMs.get(k); if (hit && Date.now() - hit.t < 30000) return hit.p;
    const p = Promise.resolve(native('askModel', { system: FLAT_SYS, user: q.slice(0, 400), flat: true })).then(r => { if (!r || !r.flat) flatLMs.delete(k); return r; }, () => { flatLMs.delete(k); return null; });
    flatLMs.set(k, { p, t: Date.now() }); while (flatLMs.size > 8) flatLMs.delete(flatLMs.keys().next().value);
    return p;
  };
  // the model's parts → {parts: [{find | day | rest, by, small}]}, or null when they are not an arrangement of at least two parts
  const flatParts = g => {
    if (!g || g.act !== 'arrange' || !Array.isArray(g.parts)) return null; const all = FLAT_KEY[String(g.by || g.order || '').toLowerCase()] || null, out = [];
    for (const p of g.parts.slice(0, 8)) { if (!p || typeof p !== 'object') return null; const w = x => typeof x === 'string' ? x.trim().slice(0, 60) : '', by = FLAT_KEY[String(p.by || '').toLowerCase()] || all, x = { by, small: p.small === true };
      if (p.rest === true) out.push(Object.assign(x, { rest: true })); else if (w(p.same_day_as)) out.push(Object.assign(x, { day: w(p.same_day_as) })); else if (w(p.find)) out.push(Object.assign(x, { find: w(p.find) })); else return null; }
    const k = out.findIndex(p => p.rest); if (k >= 0) out.push(...out.splice(k, 1)); else out.push({ rest: true, by: all, small: false });   // what no part names is always shown, last
    return out.length > 1 && out.filter(p => p.rest).length === 1 ? { parts: out } : null;
  };
  // words the page measures itself; everything else is what the photos show (the image match, and Vision's own tags)
  const FLAT_IS = { people: { has: 'people' }, person: { has: 'people' }, faces: { has: 'faces' }, sky: { has: 'sky' }, sharp: { is: 'sharp' }, soft: { is: 'soft' }, blurry: { is: 'soft' }, dark: { is: 'dark' }, bright: { is: 'bright' }, kept: { is: 'kept' }, keepers: { is: 'kept' }, picks: { is: 'kept' }, unkept: { is: 'unkept' } };
  const flatRun = (q, g, base, t0) => {
    const F = flatParts(g), W = planWorld(), end = o => Object.assign(base, o, { ms: Date.now() - t0 }); if (!F || !W) return Promise.resolve(null);
    const word = f => f.toLowerCase().replace(/^(?:the|all|any|my) /, '').replace(/ (?:photos?|pics?|pictures?|shots?|ones)$/, ''), names = [...new Set(F.parts.map(p => p.find || p.day).filter(Boolean).map(word))];
    return planMatches(names.filter(w => !FLAT_IS[w]).map(w => ({ match: w }))).then(M => {
      const got = new Map(names.map(w => { const run = on => planRun({ v: 1, do: [{ op: 'view', on }] }, planWorld(), M).effects, ids = new Set();
        for (const on of FLAT_IS[w] ? [{ where: FLAT_IS[w], in: '@all' }] : [{ match: w, in: '@all' }, { where: { tag: w }, in: '@all' }]) for (const e of run(on)) (e.on || []).forEach(id => ids.add(id));
        return [w, ids]; }));
      const none = names.find(w => !got.get(w).size); if (none) return end({ ok: false, flat: true, why: 'no photo looks like “' + none + '”' });
      const day = id => { const p = W.P.get(id); return p && p.date != null ? new Date(p.date).toDateString() : null; }, lum = p => p.lum == null ? -1 : p.lum > 1 ? p.lum / 100 : p.lum, at = new Map(W.order.map((id, i) => [id, i]));
      const val = { sharp: p => p.sharp || 0 /* the preview's own, until the Mac has measured the row (cvOrd) */, light: p => lum(p), faces: p => p.faces || 0, newest: p => p.date || 0, time: p => -(p.date || 0) };
      const seen = new Set(), hasDay = F.parts.some(p => p.day), bands = [];
      for (const p of F.parts) {
        let ids; if (p.rest) ids = W.order; else if (p.day) { const D = new Set([...got.get(word(p.day))].map(day).filter(Boolean)); ids = W.order.filter(id => D.has(day(id))); } else ids = W.order.filter(id => got.get(word(p.find)).has(id));
        ids = ids.filter(id => !seen.has(id)); ids.forEach(id => seen.add(id)); if (!ids.length) continue;
        if (val[p.by]) ids = ids.slice().sort((a, b) => val[p.by](W.P.get(b) || {}) - val[p.by](W.P.get(a) || {}) || at.get(a) - at.get(b));
        bands.push({ name: p.find || (p.day ? 'same day' : hasDay ? 'other days' : 'the rest'), ids, loud: true, exact: !!p.find && !bands.length, one: !!(p.find && p.by), by: p.by === 'sharp' ? 'sharp' : val[p.by] ? 'given' : null, fold: p.small });
      }
      if (bands.length < 2) return end({ ok: false, flat: true, why: 'every photo is in one part' });
      return end({ ok: true, flat: true, why: '', program: g, steps: [{ k: 'arrange', bands }], say: [bands.map(b => b.name + ' ' + b.ids.length).join(' · ')], cant: [], gate: '', n: bands[0].ids.length, ids: bands[0].ids.slice(0, 5000) });
    });
  };
  // on: LM Studio has the planner loaded (the warm said so, or it answered the last ask); off, the page doesn't ask it (and shows no chip)
  let planOn = false;
  window.lumina.askPlannerWarm = () => Promise.resolve(native('askPlanWarm', {})).then(r => { planOn = !!(r && r.ready); return r && typeof r === 'object' ? r : null; }, () => { planOn = false; return null; });
  window.lumina.askPlannerOn = () => planOn;
  // The model's answer per prompt: the planner run at the typing rest (`pre`, askTyping) and ⏎'s own call share one request when
  // the ask and the card past its SCREEN part are the same (30 s, the newest eight kept); a call that got no answer is not kept.
  // SCREEN is left out of the key: ⏎'s call is made after the line's own answer has drawn ("showing 2 of 5" where the typing
  // rest saw "all photos"), and the screen the owner typed the ask on is the one it is about.
  const planLMs = new Map(), planKey = user => user.replace(/^STATE\nSCREEN\n[\s\S]*?\n(?=LAST\n|SHOOT\n)/, 'STATE\n');
  const planLM = user => {
    const k = planKey(user), hit = planLMs.get(k); if (hit && Date.now() - hit.t < 30000) return hit.p;
    const p = Promise.resolve(native('askPlanLoRA', { system: PLAN_SYS, user })).then(r => { if (!r || typeof r !== 'object') planLMs.delete(k); return r; }, e => { planLMs.delete(k); throw e; });
    planLMs.set(k, { p, t: Date.now() }); while (planLMs.size > 8) planLMs.delete(planLMs.keys().next().value);
    return p;
  };
  const planUser = (q, c) => 'STATE\n' + plannerCard(c.text) + '\n\nASK: ' + q;
  window.lumina.askPlanner = (ask, opt) => {
    const q = String(ask == null ? '' : ask).trim().slice(0, 400), t0 = Date.now(), o = opt || {};
    const c = askCard(); if (!q || !c) return Promise.resolve(null);
    if (flatAsk(q) && !o.shadow) return (o.pre ? Promise.resolve(flatLM(q)).then(() => ({ pre: true })) : flatLM(q).then(r => r && r.flat ? flatRun(q, r.flat, { model: String(r.model || ''), lm: +r.ms || 0, raw: r.flat }, t0) : null, () => null)).then(r => r || plan());
    return plan();
    function plan() {
    const user = planUser(q, c), W0 = planWorld();   // the world as the ask saw it (the line's own answer may change the screen before the planner answers)
    if (o.pre) { planLM(user); return Promise.resolve({ pre: true }); }
    return planLM(user).then(r => r && typeof r === 'object' ? JSON.parse(JSON.stringify(r)) : r).then(r => {
      planOn = !!(r && typeof r === 'object');
      if (!r || typeof r !== 'object') return { ok: false, why: 'no planner answered', ms: Date.now() - t0 };
      const base = { model: String(r.model || ''), lm: +r.ms || 0, raw: r.program || null, text: r.program ? undefined : String(r.text || '').slice(0, 300), shadow: !!o.shadow };
      if (!r.program || r.valid === false) return Object.assign(base, { ok: false, why: 'invalid: ' + ((r.errs || [])[0] || 'no program'), ms: Date.now() - t0 });
      return planFrom(q, r.program, base, t0, W0);
    }, () => ({ ok: false, why: 'no planner answered', ms: Date.now() - t0 }));
    }
  };
  // Waking and reading ahead (Debug, the loopback models). askWarmNow: one token through each ask model LM Studio has loaded (the
  // Mac: at most once in 20 s), since a model unused for a minute or two answers its first prompt in ~5 s, not ~0.4 s (weights
  // paged out; measured 2026-12-03). askTyping(q), at the line's typing rest: the same, and the planner's answer for q asked
  // now when ⏎ would ask it (the line doesn't read q whole), so ⏎ finds it ready (planLM). Both are called from the line's own
  // open and typing rest (patch, below); nothing is shown or applied.
  let wokeAt = 0;
  window.lumina.askWarmNow = () => { if (!window.luminaAsk || Date.now() - wokeAt < 20000) return false; wokeAt = Date.now(); Promise.resolve(native('askPlanWarm', { ping: true })).then(r => { if (r && r.planner != null) planOn = true; }, () => {}); return true; };
  window.lumina.askTyping = ask => {
    window.lumina.askWarmNow();
    const q = String(ask == null ? '' : ask).trim().slice(0, 400), l = current;
    askModelAhead(q, l);
    if (!q || !planOn || !l || typeof l.askWhole !== 'function' || !l.state.ask || String(l.state.ask.q || '').trim() !== q || l.state.view !== 'cull') return false;
    let whole = null; try { whole = l.askWhole(l.state.ask); } catch (_) {}
    if (whole === true) return false;
    const c = askCard(); if (!c) return false;
    const user = planUser(q, c);
    // a stored or learned example answers ⏎ without the planner (askPlanGo): then nothing is read ahead
    const ex = typeof window.lumina.askExamples === 'function' ? Promise.resolve(window.lumina.askExamples(q)).catch(() => null) : Promise.resolve(null);
    ex.then(e => { const e0 = e && e.program && e.examples && e.examples[0]; if (e0 && (e0.src === 'shoot' || e0.src === 'learned')) return; const k = current && current.state.ask; if (k && String(k.q || '').trim() === q) { if (flatAsk(q)) flatLM(q); else planLM(user); } });
    return true;
  };
  // The rewrite read ahead: a phrase with a word the line can't read is the one ⏎ hands to askModel (the page's askModelGo, same
  // gate, same context, "showing" for a follow-up), so it is asked now and ⏎ finds the answer (amLM). Rewrite and plan reading
  // take ~0.3 and ~0.5-1 s warm, ~1.4 s more when the shoot's words changed (measured 2026-12-03); the owner's rest before ⏎ hides it.
  const askModelAhead = (q, l) => {
    try {
      if (!q || !l || typeof window.lumina.askModel !== 'function' || typeof l.askCalc !== 'function' || !l.state.ask || String(l.state.ask.q || '').trim() !== q) return false;
      const c = l.askCalc(); if (!c || !(c.crumbs.some(x => x.kind === 'unk') || (c.st && c.st.unknown && c.st.unknown.length))) return false;   // askModelGo's own gate: a word the line can't read (⏎ asks the model then, read in part or not)
      const bq = typeof l.askBaseOn === 'function' ? l.askBaseOn() : null, cx = bq && !q.startsWith(bq) ? { ...c.ctx, showing: bq } : c.ctx;
      Promise.resolve(window.lumina.askModel(q, cx)).catch(() => null);
      return true;
    } catch (_) { return false; }
  };
  // a program from elsewhere (a learned example: an ask the owner kept before, lumina.askExamples' `program`) through the same gate and world
  window.lumina.askProgram = (ask, program) => {
    const q = String(ask == null ? '' : ask).trim().slice(0, 400), t0 = Date.now();
    let p = program; if (typeof p === 'string') { try { p = JSON.parse(p); } catch (_) { p = null; } }
    if (!q || !p || typeof p !== 'object' || !Array.isArray(p.do)) return Promise.resolve(null);
    return planFrom(q, p, { model: 'example', lm: 0, raw: p }, t0);
  };
  function planFrom(q, prog, base, t0, W0) {
    {
      const g = planGate(q, prog);
      if (!g.program) return Object.assign(base, { ok: false, why: g.why, gate: g.why, ms: Date.now() - t0 });
      return planMatches(g.program).then(M => {
        const W = W0 || planWorld(); if (!W) return Object.assign(base, { ok: false, why: 'no shoot', ms: Date.now() - t0 });
        const res = planRun(g.program, W, M);
        if (res.asked) return Object.assign(base, { ok: true, program: g.program, asked: res.asked, steps: [], say: [], cant: res.cant, ms: Date.now() - t0 });
        if (!res.ok) return Object.assign(base, { ok: false, why: res.why, program: g.program, ms: Date.now() - t0 });
        const why = planMeaning(q, res.effects, W);
        if (why) return Object.assign(base, { ok: false, why, gate: why, program: g.program, ms: Date.now() - t0 });
        const cant = res.cant.slice(), steps = planSteps(res.effects, cant), last = res.effects.filter(e => e.on).slice(-1)[0];
        return Object.assign(base, { ok: steps.length > 0 || res.say.length > 0, why: steps.length || res.say.length ? '' : cant[0] || 'nothing to do', program: g.program,
          gate: g.dropped.length ? 'dropped ' + g.dropped.join(' ') : '', steps, say: res.say, cant, n: last ? last.on.length : null, ids: last ? last.on.slice(0, 5000) : null, ms: Date.now() - t0 });
      });
    }
  }
  // the page ran a planner's (or a learned example's) steps: its last set is the next turn's @last
  window.lumina.askPlannerRan = ids => { planLast = Array.isArray(ids) ? ids.map(String).slice(0, 5000) : []; return true; };
  if (cfg.loopback === false) { delete window.lumina.askWarmNow; delete window.lumina.askTyping; delete window.lumina.askPlanner; delete window.lumina.askPlannerWarm; delete window.lumina.askPlannerRan; delete window.lumina.askProgram; delete window.lumina.askPlannerOn; }

  // Warm-ahead (BRIDGE-v0.03 §6): the page decides what, the Mac decides when. Sets sends its picks
  // (Pick, ⇧P, Save) and Edit its neighbours, as [{rel, pri, px: 'full' | 'screen'}]; each photo's
  // embedded preview is read into the Mac's cache (never into the page), most urgent first. The
  // page's own big-view preloads (three ahead in the direction of travel, one behind) load the same previews by URL.
  const prefetch = list => {
    const l = current; if (!l || !l.data || !Array.isArray(list)) return 0;
    const byRel = {}; for (const p of Object.values(l.data.byId)) if (p.path) byRel[p.path] = p;
    const items = list.filter(x => x && x.rel).sort((a, b) => (a.pri || 0) - (b.pri || 0)).map(x => byRel[x.rel] && previewOf(byRel[x.rel].lg)).filter(Boolean);
    if (items.length) native('prefetch', { items }).catch(() => {});
    return items.length;
  };

  // ——— The Edit canvas (roadmap addendum, RAW 9). Behaviour and data only: the page draws the
  // filmstrip, sliders and facts; the Mac draws the pixels, either natively (an MTKView over the
  // page's canvas rect: `canvas: native`) or, without Metal, through lumina://render images the
  // page shows in its own <img> (`canvas: image`). The page's contract is DESIGN-ASKS Prompt 1 §3:
  //   window.lumina.preview(rel, look, px, seq) → a lumina://render URL (image path) or null (native)
  //   window.lumina.canvasRect({x, y, w, h, dpr} | null)   on Edit open, layout, resize, scroll, zoom
  //                                                        (+ holes: [{x, y, w, h}], page chrome over the photo left see-through)
  //   window.lumina.drag('start' | 'end')                  a slider's pointer-down / release
  //   window.lumina.roi({x, y, w, h} | null)               the visible region at 100 % (also refines it with RAW 9; the region itself is read off the page, zoomView)
  // and the hooks the app calls (optional; no-ops when absent):
  //   window.luminaPresented(seq)                          the request is on screen (native path)
  //   window.luminaHistogram({seq, r, g, b, clipHi, clipLo})   256 bins, rest renders only
  //   window.luminaFacts({canvas, raw9, decoder, note})    the facts line's app part
  //   window.luminaEditStats(stats)                        the addendum: stats.facts.source 'raw9-region' for the flag words
  //   window.luminaEditImage(url, seq, tier)               image path helper: the URL of the newest render that loaded (the probe's)
  // `lumina.edit.*` below is the superset the probe and the harness drive; the page needs only the four calls above.
  const hook = (name, ...a) => { try { return typeof window[name] === 'function' ? window[name](...a) : undefined; } catch (_) { return undefined; } };
  // The page's monotonic clock (ms). The Mac measures its offset to its own clock from the message
  // transit times, so a look event and the frame that shows it are timed on one base.
  const pageNow = () => performance.now();
  const dpr = () => Math.max(1, window.devicePixelRatio || 1);
  // Encoded with encodeURIComponent (`query`, as media URLs), not URLSearchParams: the latter writes a
  // space as '+', and a look's sign ('ev:+0.30') must stay a '+'. Each path segment on its own.
  const renderURL = (rel, q) => (location.protocol === 'lumina:' ? 'lumina://render/' : location.origin + '/render/') + rel.split('/').map(encodeURIComponent).join('/') + '?' + query(q);
  const ed = { rel: null, look: '', model: null, rect: null, visible: false, dragging: false, path: 'image', native: null, header: null, factsText: '', roi: null, loupe: false, seq: 0, decoder: null, rectTimer: 0, preview: null, photo: null, entered: false, late: null, refused: null, mask: null };
  // The image path's latest-wins renderer (addendum §7): one fetch in flight, the newest look
  // waits, a quarter-size render while dragging, the full one at rest (drag end, key, 120 ms idle).
  const img = { pending: null, inFlight: false, shown: 0, tier: null, url: null, fetches: 0, superseded: 0, restTimer: 0, last: null };
  // The embedded JPEG's byte range (o, l, ori) rides along so the Mac can stand it in when the RAW can't be developed.
  const withPreview = q => { const p = ed.preview; if (p && +p.l > 0) { q.o = p.o; q.l = p.l; q.ori = p.ori || 1; } return q; };
  const imgSubmit = (tier, key) => {
    if (!ed.rel || !ed.rect) return;
    ed.seq++;
    img.pending = { look: macLook(ed.look, ed.photo), seq: ed.seq, tier, key: !!key };
    clearTimeout(img.restTimer); img.restTimer = 0;
    if (tier === 'small') img.restTimer = setTimeout(() => { if (ed.rel && img.tier !== 'base') imgSubmit('base'); }, 120);
    imgRender();
  };
  // Loaded through an <img>, not fetch(): lumina://render is another host than the page's
  // lumina://app, so a fetch would need CORS; an image load doesn't, and it decodes off the main
  // thread. A superseded request (409) fails the load and counts as superseded.
  const imgRender = async () => {
    if (img.inFlight || !img.pending || !ed.rel || !ed.rect) return;
    const p = img.pending; img.pending = null; img.inFlight = true; img.fetches++;
    const px = Math.max(64, Math.round(Math.max(ed.rect.w, ed.rect.h) * dpr()));
    const q = { look: p.look, px, seq: p.seq, tier: p.tier }; if (ed.decoder != null) q.decoder = ed.decoder;
    const url = renderURL(ed.rel, withPreview(q));
    const ok = await new Promise(res => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(true); im.onerror = () => res(false); im.src = url; });
    if (!ok) img.superseded++;
    else if (p.seq > img.shown) { img.url = url; img.shown = p.seq; img.tier = p.tier; img.last = p; hook('luminaEditImage', url, p.seq, p.tier); }
    img.inFlight = false;
    if (img.pending) imgRender();
  };
  // The app's part of the facts line (Prompt 1 §3): `canvas: native · raw 9: yes` + a note.
  const factsNote = () => {
    const h = ed.header || {}, notes = [];
    if (h.offerUpdate) notes.push('decoder ' + h.decoder + ' pinned · update shoot');
    if (ed.refused) notes.push("can't show " + ed.refused.rel.split('/').pop() + ' · ' + ed.refused.why);
    if (ed.native) { const n = ed.native.replace(/^canvas: (native|image)( · )?/, '').replace(/^(raw \d+|image file|from the embedded JPEG)( · )?/, ''); if (n) notes.push(n); }
    return notes.length ? notes.join(' · ') : null;
  };
  const factsObj = () => { const h = ed.header || {}; return { canvas: ed.path, raw9: !!h.raw9, decoder: h.decoder != null ? String(h.decoder) : null, note: factsNote() }; };
  const factsText = () => {
    const h = ed.header || {}, f = factsObj(), parts = ['canvas: ' + f.canvas];
    if (h.raw9Present != null) parts.push('raw 9: ' + (f.raw9 ? 'yes' : 'no'));
    if (f.note) parts.push(f.note);
    return parts.join(' · ');
  };
  // `force`: on entering Edit the page has just mounted its hooks, so tell it even if nothing changed.
  const pushFacts = force => { const t = factsText(); if (force || t !== ed.factsText) { ed.factsText = t; const f = factsObj(); hook('luminaFacts', f); hook('luminaEditFacts', t, Object.assign(f, edit.facts())); } };
  const photoAt = (l, rel) => { for (const [id, p] of Object.entries(l.data.byId)) if (shootName(l) + '/' + keyOf(p) === rel || p.path === rel) return [id, p]; return [null, null]; };
  // The RAW's as-shot white balance per path, as the canvas read it (canvasEnter's answer or
  // __lumina.editHeader once the base lands): Edit's White balance starts there and Auto starts from it.
  const asShot = new Map();
  const applyAsShot = p => { const a = p && p.rel && asShot.get(p.rel); if (!a) return false; if (p.wbShot === a.kelvin && p.tintShot === a.tint) return false; p.wbShot = a.kelvin; p.tintShot = a.tint; return true; };
  const findEditLogic = () => {
    const el = document.querySelector('[data-lumina="canvas"]'); if (!el) return null;
    const k = Object.keys(el).find(x => x.startsWith('__reactFiber$')); if (!k) return null;
    for (let f = el[k]; f; f = f.return) { const sn = f.stateNode; if (sn && sn.logic && typeof sn.logic.nbInfo === 'function') return sn.logic; }
    return null;
  };
  const noteAsShot = h => {
    const a = h && h.asShot, rel = h && h.asShotRel;
    if (!a || typeof rel !== 'string' || !Number.isFinite(+a.kelvin) || !Number.isFinite(+a.tint)) return;
    asShot.set(rel, { kelvin: Math.round(+a.kelvin), tint: Math.round(+a.tint) });
    // The Edit page built its photos when it opened: update the one on the canvas in place.
    const E = findEditLogic(), P = E && E.data && E.data.byId; if (!P) return;
    let changed = false; for (const p of Object.values(P)) if (p && p.rel === rel) changed = applyAsShot(p) || changed;
    if (changed) try { E.setState({}); } catch (_) {}
  };
  // Page chrome over the photo (the zoom pill, the state chip, the loading chip, the crop bar, the
  // colour picker's label): Edit v22 sends canvasRect without `holes`, so they are read off the
  // page here, as the absolutely placed boxes inside the canvas element that cover only part of it.
  // Full-size layers (the photo itself, crop and grid overlays) are looked into, never cut out:
  // a hole that size would show the page's empty canvas instead of the photo. Crop's frame is
  // smaller than that cut on purpose (the picture is inset under the bar), and the thirds grid
  // and the dim live on it — the dim is the frame's box-shadow, not a box of its own. Those are
  // looked through too. The corner handles and the crop bar stay holes.
  const MAX_HOLES = 16;
  // Dialogs fade in (`rise` / `born`: opacity 0 on the first frame). Holes are read once on that
  // frame unless something asks again, so a card that is still fading is a hole too, and its
  // animation finishing asks again. One layout per frame, same as the chips.
  let holesObs = null, holesRaf = 0, dialogPending = false;
  const dialogRetried = new WeakSet();
  const scheduleHoles = () => {
    if (holesRaf) return;
    holesRaf = requestAnimationFrame(() => {
      holesRaf = 0;
      if (!(ed.visible && ed.rect && ed.autoHoles)) { dialogPending = false; return; }
      dialogPending = false;
      const h = holesOf(ed.rect);
      if (JSON.stringify(h) !== ed.holesKey) edit.layout(ed.rect, true, { holes: h, auto: true });
      if (dialogPending) scheduleHoles();
    });
  };
  // `finished` resolves once, including when the animation has already ended. A second look at the
  // same animation does not ask again.
  const armDialog = d => {
    if (typeof d.getAnimations !== 'function') return;
    for (const a of d.getAnimations()) {
      if (a.__luminaHole) continue;
      a.__luminaHole = true;
      a.finished.then(() => scheduleHoles(), () => {});
    }
  };
  const fadingIn = el => typeof el.getAnimations === 'function' && el.getAnimations().some(a => a.playState === 'running' || a.playState === 'pending' || a.playState === 'paused');
  // The outer layers of a computed `box-shadow` ("rgba(0, 0, 0, 0.42) 0px 30px 70px 0px, …"; inset
  // layers light the inside and are left out), as {dx, dy, blur, spread, a}: what the canvas darkens
  // the photo by around a soft hole. At most six; a layer with no alpha is none.
  const shadowLayers = s => {
    if (!s || s === 'none') return [];
    const out = [];
    for (const part of s.split(/,(?![^(]*\))/)) {
      if (out.length >= 6) break;
      if (/\binset\b/.test(part)) continue;
      const col = part.match(/rgba?\(([^)]*)\)/);
      const v = col ? col[1].split(/[\s,\/]+/).filter(Boolean) : [];
      const a = /transparent/.test(part) ? 0 : v.length > 3 ? (v[3].endsWith('%') ? parseFloat(v[3]) / 100 : +v[3]) : 1;
      const n = (part.replace(/rgba?\([^)]*\)/, '').match(/-?\d*\.?\d+(?:e[-+]?\d+)?px/g) || []).map(parseFloat);
      if (n.length < 2 || !n.every(Number.isFinite) || !(a > 0)) continue;
      out.push({ dx: n[0], dy: n[1], blur: n[2] || 0, spread: n[3] || 0, a: Math.min(1, a) });
    }
    return out;
  };
  const holesOf = rect => {
    const root = document.querySelector('[data-lumina="canvas"]'), out = [];
    if (!root || !rect || !(rect.w > 0) || !(rect.h > 0)) return out;
    const area = rect.w * rect.h;
    const walk = (el, depth) => {
      for (const c of el.children) {
        if (out.length >= MAX_HOLES) return;
        if (c.matches('[data-lumina-img]') || c.querySelector('[data-lumina-img]')) continue;
        const cs = getComputedStyle(c);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        // `born` starts at opacity 0 (the crop bar, the same as a dialog's first frame). A hole
        // read then would miss it, and a fade does not change an attribute, so nothing would ask
        // again. Count it while it fades, and look once more when the animation ends.
        if (+cs.opacity === 0) {
          if (!fadingIn(c)) { if (!dialogRetried.has(c)) { dialogRetried.add(c); dialogPending = true; } continue; }
          armDialog(c);
        }
        // The crop frame misses the full-size skip, so cutting it out shows the page's black
        // canvas inside it. Look through the frame and the rotation rings (a hole there is a
        // black square). The grid and the dotted axes are drawn on the photo, so a hole for
        // either is a solid cut and a rotated axis's box would hide the picture. The dim is the
        // frame's box-shadow, not a box. Corner handles stay holes; the crop bar is a sibling
        // of the frame, so the walk below still cuts it out.
        if (c.matches('[data-frame]') || c.querySelector('[data-frame]')) { if (depth < 4) walk(c, depth + 1); continue; }
        if (c.closest('[data-frame]') && !c.matches('[data-h]')) { if (depth < 4) walk(c, depth + 1); continue; }
        const dashed = ['Top', 'Right', 'Bottom', 'Left'].some(side => cs['border' + side + 'Style'] === 'dashed');
        if (dashed) { if (depth < 4) walk(c, depth + 1); continue; }
        const b = c.getBoundingClientRect(), placed = cs.position === 'absolute' || cs.position === 'fixed';
        if (!placed || b.width < 1 || b.height < 1 || b.width * b.height >= 0.6 * area) { if (depth < 4) walk(c, depth + 1); continue; }
        // The level cross is a 4000 px hairline. A hole that long is a solid cut across the photo;
        // the canvas draws it, with the dotted axis, on top of the picture.
        if ((b.width < 3 && b.height > rect.h) || (b.height < 3 && b.width > rect.w)) { if (depth < 4) walk(c, depth + 1); continue; }
        // The on-photo degree badge (`-10.9°`, and the "keeps n%" line) is a filled box. A hole
        // there is the page's black canvas pasted over the trees, and it smears as the angle
        // moves. The Straighten control on the bar already shows the number, off the picture.
        // The bar does not match: its text is the whole row.
        const label = (c.textContent || '').replace(/\s+/g, ' ').trim();
        if (b.height < 48 && b.width < 280 && /^-?\d+(?:\.\d+)?°(?: · .+)?$/.test(label)) { if (depth < 4) walk(c, depth + 1); continue; }
        const x0 = Math.max(rect.x, Math.floor(b.left) - 1), y0 = Math.max(rect.y, Math.floor(b.top) - 1);
        const x1 = Math.min(rect.x + rect.w, Math.ceil(b.right) + 1), y1 = Math.min(rect.y + rect.h, Math.ceil(b.bottom) + 1);
        if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }
    };
    walk(root, 0);
    // A dialog the page puts over everything (Edit's first-run card, Sets' sheets) is outside the
    // canvas element: without a hole the photo covers it, and the page behind its dimmed backdrop
    // takes no input with nothing on screen to close. Opacity 0 with no animation is hidden. Opacity
    // 0 while `rise` is running is the card on its first frame: treat it as showing, and look once
    // more on the next frame in case the animation was not registered yet.
    // Edit's right-click menu is fixed over the photo too, outside the canvas element: the same rule.
    for (const d of document.querySelectorAll('[role="dialog"], [role="menu"]')) {
      if (out.length >= MAX_HOLES) break;
      if (root.contains(d)) continue;
      const cs = getComputedStyle(d);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (+cs.opacity === 0 && !fadingIn(d)) { if (!dialogRetried.has(d)) { dialogRetried.add(d); dialogPending = true; } continue; }
      armDialog(d);
      const b = d.getBoundingClientRect(); if (b.width < 1 || b.height < 1) continue;
      // One marked `data-lumina-shadow` (Edit's right-click menu) is a soft hole: its rounded box,
      // with the photo darkened under each layer of its own CSS box-shadow, so the page's corners
      // and shadow show over the photo instead of a black rect around them. The attribute's
      // "dy blur alpha" is the one layer used when the computed shadow can't be read.
      if (d.hasAttribute('data-lumina-shadow')) {
        let sh = shadowLayers(cs.boxShadow);
        if (!sh.length) {
          const n = (d.getAttribute('data-lumina-shadow') || '').trim().split(/\s+/).map(Number);
          if (n.length === 3 && n.every(Number.isFinite)) sh = [{ dx: 0, dy: n[0], blur: n[1], spread: 0, a: n[2] }];
        }
        if (b.right > rect.x && b.left < rect.x + rect.w && b.bottom > rect.y && b.top < rect.y + rect.h)
          out.push({ x: b.left, y: b.top, w: b.width, h: b.height, r: parseFloat(cs.borderTopLeftRadius) || 0, sh });
        continue;
      }
      const x0 = Math.max(rect.x, Math.floor(b.left) - 1), y0 = Math.max(rect.y, Math.floor(b.top) - 1);
      const x1 = Math.min(rect.x + rect.w, Math.ceil(b.right) + 1), y1 = Math.min(rect.y + rect.h, Math.ceil(b.bottom) + 1);
      if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
    // Sets' working-files pill sits over the Edit canvas too, outside its element.
    const pill = document.querySelector('[data-lumina="cache-pill-edit"]'), pb = pill && pill.getBoundingClientRect();
    if (pb && pb.width >= 1 && pb.height >= 1 && out.length < MAX_HOLES) {
      const x0 = Math.max(rect.x, Math.floor(pb.left) - 1), y0 = Math.max(rect.y, Math.floor(pb.top) - 1);
      const x1 = Math.min(rect.x + rect.w, Math.ceil(pb.right) + 1), y1 = Math.min(rect.y + rect.h, Math.ceil(pb.bottom) + 1);
      if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
    return out;
  };
  // The chips come and go without the rect changing: watch the canvas element and send the new
  // holes with the same rect, once per frame at most. Dialogs come and go outside the canvas
  // element; removing one is a child on body, and a fade finishing is armed from holesOf.
  const watchHoles = on => {
    if (!on) { if (holesObs) holesObs.disconnect(); holesObs = null; return; }
    const root = document.querySelector('[data-lumina="canvas"]'); if (!root || (holesObs && holesObs.root === root)) return;
    if (holesObs) holesObs.disconnect();
    holesObs = new MutationObserver(() => { zoomWatch(); scheduleHoles(); });
    holesObs.root = root;
    holesObs.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    holesObs.observe(document.body, { childList: true, subtree: true });
  };
  // The page zooms and pans its own picture (pinch, ⌃-wheel, the zoom pill, a drag) with a CSS
  // transform on the layer that holds the photo's box; the canvas above it has to show the same
  // part. Edit v22's lumina.roi comes only above 1.2×, clamped to the photo and in image px, so
  // the region is read off the page instead: the canvas box in fractions of the photo's box as
  // it sits on screen (x and y from its top-left; below 0 or past 1 where the canvas shows
  // beyond the photo, as zoomed out). null at fit, where the Mac fits the photo itself.
  // Crop is the exception. Its pinch is that same layer, but at fit the layer's transform is
  // `none` while the photo is inset, and the straighten is `rotate() scale()` on the image,
  // which the look does not carry until Apply. The canvas follows the box (inset, pinch and
  // pan), the crop frame, and the image's angle and cover. The angle is the crop's straighten
  // as it is now, absolute, including 0: it is not added to a crop the look already has. The
  // Mac turns the full frame by that angle once. On the native path the page's own picture is
  // hidden while Crop is open (visibility, so the page's own opacity fade is left alone), so
  // it does not show through the canvas as a second copy. The frame, the handles and the grid
  // stay. The margin around the inset stays undrawn, so the
  // page's own shadow (the dim) shows there.
  // v23 sets crop before the frame is in the document, and sends canvasRect(null) on that turn.
  const cropping = () => {
    if (document.querySelector('[data-lumina="canvas"] [data-frame]')) return true;
    const el = document.querySelector('[data-lumina="canvas"]'); if (!el) return false;
    const k = Object.keys(el).find(x => x.startsWith('__reactFiber$'));
    for (let f = el[k]; f; f = f.return) if (f.stateNode && f.stateNode.state && f.stateNode.state.crop) return true;
    return false;
  };
  const imgSpin = im => {
    const t = getComputedStyle(im).transform;
    if (!t || t === 'none') return { ang: 0, cover: 1 };
    const m = new DOMMatrix(t);
    return { ang: Math.atan2(m.b, m.a) * 180 / Math.PI, cover: Math.hypot(m.a, m.b) };
  };
  const zoomView = () => {
    const im = document.querySelector('[data-lumina="canvas"] [data-lumina-img]'), box = im && im.parentElement, layer = box && box.parentElement, r = ed.rect;
    const frame = document.querySelector('[data-lumina="canvas"] [data-frame]');
    if (!layer || !r || (!frame && getComputedStyle(layer).transform === 'none')) return null;
    const b = box.getBoundingClientRect(); if (!(b.width >= 1) || !(b.height >= 1)) return null;
    const f = v => +v.toFixed(5);
    const z = { x: f((r.x - b.left) / b.width), y: f((r.y - b.top) / b.height), w: f(r.w / b.width), h: f(r.h / b.height) };
    if (!frame) return z;
    const spin = imgSpin(im);
    // Always the absolute angle, so a straighten of 0 is 0 and a second Crop does not add the
    // angle the applied crop already carries. The page's transform is that angle alone.
    z.ang = f(spin.ang);
    if (Math.abs(spin.cover - 1) >= 0.001) z.cover = f(spin.cover);
    const fb = frame.getBoundingClientRect();
    if (fb.width >= 1 && fb.height >= 1) z.frame = { x: f(fb.left), y: f(fb.top), w: f(fb.width), h: f(fb.height) };
    return z;
  };
  // Followed frame by frame while it moves (the page eases a zoom step over 200 ms) and for
  // ZOOM_REST ms after; then, with the page's roi on, the region at rest goes to RAW 9.
  const ZOOM_REST = 300;
  let zoomRaf = 0, zoomUntil = 0;
  // On the native path, while Crop is open, the page's pictures (the sharp image and the
  // blurred one under it) are hidden. The Metal view is not opaque, so those pictures otherwise
  // show through it as a second copy of the same straighten. A style on the document survives
  // the page redrawing the photo box. The box keeps its size, which zoomView reads. The crop
  // frame, the handles and the grid are not images, so they stay.
  let cropHideStyle = false;
  const pagePhoto = cropping => {
    const hide = !!cropping && ed.path === 'native';
    const root = document.documentElement;
    if (hide) {
      if (!cropHideStyle) {
        const s = document.createElement('style');
        s.setAttribute('data-lumina-crop-hide-style', '1');
        s.textContent = 'html[data-lumina-crop-hide] [data-lumina="canvas"] img{visibility:hidden !important}';
        (document.head || root).appendChild(s);
        cropHideStyle = true;
      }
      if (root.getAttribute('data-lumina-crop-hide') !== '1') root.setAttribute('data-lumina-crop-hide', '1');
    } else if (root.hasAttribute('data-lumina-crop-hide')) root.removeAttribute('data-lumina-crop-hide');
  };
  // Crop's grid and its dotted axes, in viewport CSS px. The canvas draws them on the photo:
  // a hole for a grid line is a solid cut, and a rotated axis's box is big enough that the
  // photo covers the dashes. `grid` is a hairline across the frame; `axis` is one dotted arm.
  const guideLines = () => {
    const canvas = document.querySelector('[data-lumina="canvas"]'), E = findEditLogic();
    if (!canvas || !E || typeof E.gridLines !== 'function' || typeof E.geo !== 'function') return [];
    const cr = canvas.getBoundingClientRect(), p = E.p && E.p(); if (!p) return [];
    const g = E.geo(p), out = [], r2 = n => Math.round(n * 100) / 100;
    const clip = (x0, y0, x1, y1, box) => {
      const X = box.x, Y = box.y, R = box.x + box.w, B = box.y + box.h;
      const code = (x, y) => (x < X ? 1 : x > R ? 2 : 0) | (y < Y ? 4 : y > B ? 8 : 0);
      let c0 = code(x0, y0), c1 = code(x1, y1);
      for (let i = 0; i < 12; i++) {
        if (!(c0 | c1)) return [r2(x0), r2(y0), r2(x1), r2(y1)];
        if (c0 & c1) return null;
        const c = c0 || c1, dx = x1 - x0, dy = y1 - y0;
        let x, y;
        if (c & 8) { x = x0 + dx * (B - y0) / dy; y = B; }
        else if (c & 4) { x = x0 + dx * (Y - y0) / dy; y = Y; }
        else if (c & 2) { y = y0 + dy * (R - x0) / dx; x = R; }
        else { y = y0 + dy * (X - x0) / dx; x = X; }
        if (c === c0) { x0 = x; y0 = y; c0 = code(x0, y0); } else { x1 = x; y1 = y; c1 = code(x1, y1); }
      }
      return [r2(x0), r2(y0), r2(x1), r2(y1)];
    };
    const push = (k, x0, y0, x1, y1, box) => { const s = clip(x0, y0, x1, y1, box); if (s) out.push({ k, x0: s[0], y0: s[1], x1: s[2], y1: s[3] }); };
    const frame = canvas.querySelector('[data-frame]');
    if (frame && frame.offsetWidth > 1 && frame.offsetHeight > 1) {
      const fr = frame.getBoundingClientRect(), w = frame.offsetWidth, h = frame.offsetHeight;
      const raw = getComputedStyle(frame).transform;
      const m = new DOMMatrix(!raw || raw === 'none' ? undefined : raw), ang = Math.atan2(m.b, m.a);
      const o = getComputedStyle(frame).transformOrigin.split(/\s+/), ox = parseFloat(o[0]) || 0, oy = parseFloat(o[1]) || 0;
      const rot = (x, y) => { const dx = x - ox, dy = y - oy, c = Math.cos(ang), s = Math.sin(ang); return { x: dx * c - dy * s, y: dx * s + dy * c }; };
      const corners = [[0, 0], [w, 0], [w, h], [0, h]].map(q => rot(q[0], q[1]));
      const minX = Math.min(...corners.map(q => q.x)), minY = Math.min(...corners.map(q => q.y));
      const spanX = Math.max(...corners.map(q => q.x)) - minX || 1, spanY = Math.max(...corners.map(q => q.y)) - minY || 1;
      const at = (x, y) => { const q = rot(x, y); return { x: fr.left + (q.x - minX) / spanX * fr.width, y: fr.top + (q.y - minY) / spanY * fr.height }; };
      for (const gl of E.gridLines(w, h) || []) {
        const a = at(gl.l, gl.t), rad = (gl.r || 0) * Math.PI / 180, b = at(gl.l + Math.cos(rad) * gl.w, gl.t + Math.sin(rad) * gl.w);
        push('grid', a.x, a.y, b.x, b.y, { x: fr.left, y: fr.top, w: fr.width, h: fr.height });
      }
    }
    if (g && g.ib && g.ib.w > 1) {
      const cx = cr.left + g.ib.l + g.ib.w / 2, cy = cr.top + g.ib.t + g.ib.h / 2, a = ((E.state.cd && E.state.cd.ang) || 0) * Math.PI / 180;
      const box = { x: cr.left, y: cr.top, w: cr.width, h: cr.height };
      const arm = (rad, k) => push(k, cx - Math.cos(rad) * 4000, cy - Math.sin(rad) * 4000, cx + Math.cos(rad) * 4000, cy + Math.sin(rad) * 4000, box);
      arm(0, 'level'); arm(Math.PI / 2, 'level');
      arm(a, 'axis'); arm(a + Math.PI / 2, 'axis');
    }
    return out;
  };
  const zoomTick = () => {
    zoomRaf = 0;
    if (!ed.visible || !ed.rel) { pagePhoto(false); return; }
    const z = zoomView();
    pagePhoto(!!(z && z.frame));
    const sent = z ? Object.assign({}, z, { guides: z.frame ? guideLines() : [] }) : null;
    const k = JSON.stringify(sent);
    if (k !== ed.zoomKey) { ed.zoomKey = k; ed.zoom = z; ed.zoomMoving = true; zoomUntil = performance.now() + ZOOM_REST; native('canvasZoom', { roi: sent }).catch(() => {}); }
    if (performance.now() < zoomUntil) { zoomRaf = requestAnimationFrame(zoomTick); return; }
    // Still: the Mac drew the moving zoom at its drag quality with its background work held; now the full one.
    if (ed.zoomMoving) { ed.zoomMoving = false; native('canvasZoom', { roi: sent, rest: true }).catch(() => {}); }
    if (ed.loupe && z && k !== ed.loupeKey) { ed.loupeKey = k; native('canvasLoupe', { on: true, roi: z }); }
  };
  const zoomWatch = () => { zoomUntil = performance.now() + ZOOM_REST; if (!zoomRaf) zoomRaf = requestAnimationFrame(zoomTick); };
  // The page's look string (Edit v22, LuminaCore.lookString) → the one the Mac renders. Two of the
  // page's numbers rest on the photo, not on zero:
  //   · Temperature and Tint rest on the photo's as-shot pair as the page knows it (the canvas's,
  //     once noteAsShot has it; before that Sets' wbK, else 5500, and wbTint, else 0; the
  //     temperature slider is a ratio scale). That pair rides along as `wbref:K/T` and the Mac
  //     applies the move to its own as-shot pair (Look.WhiteBalance.resolved): the same on the
  //     canvas, the image path and the JPEG export, whichever reference the page had then.
  //   · Sharpening rests at 40 on the page, Lightroom's RAW default; the Mac's 0 is no sharpening
  //     (its Sharpness sweep starts from 0, Tools/parity/README.md). A look without `shp` is 40.
  //   · The profile: the page's Camera (the camera's own look for the photo's Creative Style) is its
  //     default and writes no key; Adobe Color writes `prof:adobe`. A look without `prof` is camera.
  const SHP_DEFAULT = 40;
  const macLook = (look, p) => {
    const out = String(look || '').trim().split(/\s+/).filter(Boolean);
    if (out.some(t => t.startsWith('wb:')) && !out.some(t => t.startsWith('wbref:'))) {
      const a = p && current && asShot.get(shootName(current) + '/' + keyOf(p));
      const k = a ? a.kelvin : Math.round(+(p && p.wbK) || 5500), t = a ? a.tint : p && p.wbTint != null && isFinite(+p.wbTint) ? Math.round(+p.wbTint) : 0;
      out.push('wbref:' + k + '/' + (t > 0 ? '+' : '') + t);
    }
    if (!out.some(t => t.startsWith('shp:'))) out.push('shp:' + SHP_DEFAULT);
    if (!out.some(t => t.startsWith('prof:'))) out.push('prof:camera');
    return out.join(' ');
  };
  // A photo the Mac can't put on the canvas (not in the shoot, canvasEnter refused): there is no
  // frame to wait for, so the page's look is answered and the facts line says why.
  const refused = (rel, why, seq) => { ed.refused = { rel, why }; pushFacts(true); if (seq) hook('luminaPresented', seq); };
  const edit = {
    // Entering Edit for a photo (its path, "<folder>/DSC.ARW"): the Mac builds its bases now and its
    // neighbours' in the background. `look` is the photo's look string; `opt.seq` the page's seq for
    // it, which goes with the photo so the frame that shows it is acknowledged (luminaPresented).
    // Looks that follow wait until the Mac has the photo (`ed.late`): one sent before that has no
    // photo to land on.
    async enter(rel, look, opt) {
      const l = current; if (!l || !l.data) return null;
      const seq = (opt && opt.seq) || 0;
      const [id, p] = photoAt(l, rel); if (!p) { refused(rel, 'not in this shoot', seq); return null; }
      const o = l.data.order, k = o.indexOf(id), nb = d => { const q = l.data.byId[o[k + d]]; return q ? [q.path, previewOf(q.lg)] : [null, null]; };
      const [prev, prevPreview] = nb(-1), [next, nextPreview] = nb(1);
      if (ed.rel !== rel) ed.mask = null;            // the Mac lets a shown mask go with its photo
      ed.rel = rel; ed.photo = p; ed.model = p.model || null; ed.look = look || (l.state.look || {})[id] || ''; ed.loupe = ed.loupe && !!zoomView(); ed.roi = null; ed.zoom = null; ed.zoomKey = undefined; ed.zoomMoving = false; ed.loupeKey = null; ed.preview = previewOf(p.lg);
      img.shown = 0; img.tier = null; img.pending = null; ed.seq = seq; ed.entered = false; ed.late = null; ed.refused = null;
      let r;
      try { r = await native('canvasEnter', { rel, look: macLook(ed.look, p), seq, model: ed.model, preview: previewOf(p.lg), prev, prevPreview, next, nextPreview }); }
      catch (e) { if (ed.rel === rel) refused(rel, String((e && e.message) || e || 'refused'), Math.max(seq, ed.late ? ed.late.o.seq : 0)); return null; }
      if (ed.rel !== rel) return null;
      ed.entered = true;
      if (r && typeof r === 'object') { ed.header = Object.assign({}, ed.header || {}, r); ed.path = r.canvas || 'image'; ed.decoder = r.decoderCanvas != null ? r.decoderCanvas : null; noteAsShot(r); }
      pushFacts(true);
      if (ed.path === 'image') imgSubmit('base', true);
      else if (ed.late) { const q = ed.late; ed.late = null; edit.look(q.look, q.o); }
      zoomWatch();
      return edit.facts();
    },
    leave() { watchHoles(false); ed.rel = null; ed.mask = null; ed.entered = false; ed.late = null; ed.refused = null; ed.loupe = false; ed.zoom = null; clearTimeout(img.restTimer); img.pending = null; native('canvasLeave', {}); edit.layout(null, false); },
    // The canvas rect in CSS px from the page's top-left, on layout and resize; `visible` = Edit shows.
    // {force: true} (the probe) keeps the canvas up whatever the page's view is.
    // `holes` (on the rect or in `o`): page chrome lying over the photo, [{x, y, w, h}] in CSS px as
    // the rect, for the Mac to leave see-through (it reads at most 16).
    // `vh`: the page's viewport height. The web view can keep its top under the title bar out of the
    // page (macOS 26's obscured content inset), so the Mac places the rect up from the viewport's
    // bottom, not down from the web view's top.
    layout(rect, visible, o) {
      ed.force = !!(o && o.force) && !!visible;
      ed.rect = rect && rect.w > 0 && rect.h > 0 ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h } : null; ed.visible = !!visible && !!ed.rect;
      const holes = (o && Array.isArray(o.holes) && o.holes) || (rect && Array.isArray(rect.holes) && rect.holes) || [];
      ed.holes = holes;
      ed.holesKey = JSON.stringify(ed.visible ? holes : []);
      native('canvasLayout', Object.assign({ visible: ed.visible, dpr: dpr(), holes: ed.visible ? holes : [], vh: window.innerHeight }, ed.rect || { x: 0, y: 0, w: 0, h: 0 })).then(r => { if (r && r.path) { ed.path = r.path; pushFacts(); } }).catch(() => {});
      if (ed.path === 'image' && ed.visible && ed.rel && !img.shown) imgSubmit('base', true);
      if (ed.visible) zoomWatch();
    },
    // A slider value, as often as the slider emits. {drag: true} while the thumb is held, {key: true}
    // for a keystroke, roi: the visible region {x, y, w, h} in fractions of the frame when zoomed.
    look(look, o) {
      o = o || {};
      ed.look = look; lastChange = performance.now(); scheduleSave();
      if (o.roi !== undefined) ed.roi = o.roi;
      if (!ed.rel) return 0;
      if (ed.path === 'native') { const seq = o.seq != null ? o.seq : ++ed.seq; ed.seq = Math.max(ed.seq, seq);
        if (ed.refused) { hook('luminaPresented', seq); return seq; }
        if (!ed.entered) { ed.late = { look, o: Object.assign({}, o, { seq }) }; return seq; }
        native('canvasLook', { look: macLook(look, ed.photo), drag: !!o.drag && !o.key, key: !!o.key, roi: ed.zoom || ed.roi, t: pageNow(), seq }).catch(() => {}); return seq; }
      imgSubmit(o.drag && !o.key ? 'small' : 'base', o.key); return ed.seq;
    },
    // Prompt 1 §3: the page's one preview call. Native path: the look goes to the canvas and null
    // comes back (the app presents; luminaPresented(seq) follows). Image path: the URL to show,
    // quarter-size while a slider drags, full otherwise; superseded requests answer 409.
    preview(rel, look, px, seq) {
      if (!rel) return null;
      if (ed.rel !== rel) {
        const entering = edit.enter(rel, look || '', { seq });
        // Native: the photo and its first look went together; nothing more to send, nothing for the page to draw.
        if (ed.path === 'native') { lastChange = performance.now(); scheduleSave(); return entering.then(() => null, () => null); }
      }
      if (ed.refused && ed.refused.rel === rel && ed.path === 'native') { if (seq) Promise.resolve().then(() => hook('luminaPresented', seq)); return null; }
      ed.look = look || ''; lastChange = performance.now(); scheduleSave();
      if (ed.path === 'native') { if (ed.rect) edit.look(ed.look, { drag: ed.dragging, seq }); return null; }
      const q = { look: macLook(ed.look, ed.photo), px: Math.max(64, Math.round(px || (ed.rect ? Math.max(ed.rect.w, ed.rect.h) * dpr() : 1024))), seq: seq != null ? seq : ++ed.seq, tier: ed.dragging ? 'small' : 'base' };
      if (ed.decoder != null) q.decoder = ed.decoder;
      ed.seq = Math.max(ed.seq, q.seq);
      return renderURL(rel, withPreview(q));
    },
    // A rect without `holes` (Edit v23) gets them read off the page, and kept current while it shows.
    // v23's crop hands the layer back (`canvasRect` null, `nbCovered`) so the page can draw the
    // frame itself. The overlay stays: the same rect, the holes, and the straighten the page is
    // showing. A null with Crop closed still hides it.
    canvasRect(r) {
      if (!r && ed.rect && cropping()) { ed.autoHoles = true; edit.layout(ed.rect, true, { holes: holesOf(ed.rect) }); watchHoles(true); if (dialogPending) scheduleHoles(); zoomWatch(); return; }
      // Edit shows again with the photo it left on (no canvasEnter follows): its hooks are new, so the facts go again.
      const back = !!r && !ed.rect && !!ed.rel && ed.entered;
      ed.autoHoles = !!r && !Array.isArray(r.holes);
      if (ed.autoHoles) { edit.layout(r, true, { holes: holesOf(r) }); watchHoles(true); if (dialogPending) scheduleHoles(); }
      else { edit.layout(r, !!r); if (!r) watchHoles(false); }
      if (back) pushFacts(true);
    },
    drag(what) { if (what === 'start') edit.dragStart(); else edit.dragEnd(); },
    // The visible region at 100 %: small renders show only it, and the Mac refines it with RAW 9.
    // While the page's own zoom is on, the region is the one read off the page (zoomView), sent
    // once the zoom rests; the page's numbers (image px in Edit v22) only say that it is on.
    roi(r) {
      if (!r) { ed.roi = null; ed.loupeKey = null; edit.loupe(false); zoomWatch(); return; }
      if (zoomView()) { ed.loupe = true; zoomWatch(); return; }
      // Edit v23 sends the region in image pixels when it knows the photo's size. The canvas
      // takes fractions of the photo. A region already in 0…1 (unit 'norm', or a fraction) stays.
      let box = r;
      if (r.unit !== 'norm' && ((r.w || 0) > 1 || (r.h || 0) > 1)) {
        const p = ed.photo, W = p && p.pw, H = p && p.ph;
        if (W && H) box = { x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H };
      }
      ed.roi = box; edit.loupe(true, box);
    },
    dragStart() { ed.dragging = true; lastChange = performance.now(); if (ed.rel) native('canvasDrag', { start: true }); },
    dragEnd() { ed.dragging = false; lastChange = performance.now(); scheduleSave(); if (!ed.rel) return; native('canvasDrag', { start: false }); if (ed.path === 'image') { clearTimeout(img.restTimer); imgSubmit('base'); } },
    // 100 % with G held: RAW 9 on the visible region (RAW 9 §2).
    loupe(on, roi) { ed.loupe = !!on; if (roi) ed.roi = roi; if (ed.rel) native('canvasLoupe', { on: !!on, roi: on ? ed.roi : null }); },
    // DESIGN-ASKS Prompt 28 §3: the mask the page is showing (a Masks row hovered or chosen), by the id
    // lumina.masks gave it ('subject', 'person-1', …); null hides it. The Mac draws its outline on the
    // canvas itself (a light hairline, a faint tint inside), in the canvas's own coordinates, as it
    // draws the crop guides; the page draws nothing over the canvas for it. Anything that is not such
    // an id is null. Resolves true when the Mac draws it (the native canvas), false otherwise (the
    // image path, or no photo on the canvas): the page then draws the outline itself, as in the web preview.
    // `style` (Edit's Masks, prompt 14): 'outline' (a layer hovered, the default), 'lift' (the layer picked
    // up: a glow on its edge, the rest of the photo at 70 %) or 'overlay' (O held: the mask filled red).
    showMask(id, style) {
      ed.mask = typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id) ? id : null;
      ed.maskStyle = style === 'lift' || style === 'overlay' ? style : 'outline';
      if (!ed.rel) return Promise.resolve(false);
      return native('canvasMask', { id: ed.mask, style: ed.maskStyle }).then(r => r === true, () => false);
    },
    // The facts line's inputs: the canvas path, raw 9 yes/no, the pin, the offer (+ Prompt 1's {canvas, raw9, decoder, note}).
    facts() { return Object.assign({ text: factsText(), rel: ed.rel }, ed.header || {}, factsObj()); },
    // The Mac's numbers (the probe reads them): latency, dropped frames, bases resident, tiles, …
    stats(reset) { return native('canvasStats', { reset: !!reset }); },
    // The facts line's offer: pin the shoot to the newest decoder (RAW 9 §7).
    updateDecoder() { return native('decoderUpdate', {}).then(h => { edit.header(h); return edit.facts(); }); },
    header(h) { if (h && typeof h === 'object') { ed.header = Object.assign({}, ed.header || {}, h); if (h.canvas) ed.path = h.canvas; noteAsShot(h); } pushFacts(); if (ed.visible) zoomWatch(); },
    get image() { return img.url; },
    state() { return { rel: ed.rel, look: ed.look, path: ed.path, rect: ed.rect, visible: ed.visible, force: !!ed.force, dragging: ed.dragging, seq: ed.seq, loupe: ed.loupe, roi: ed.roi, zoom: ed.zoom || null, mask: ed.mask || null,
      image: { shown: img.shown, tier: img.tier, fetches: img.fetches, superseded: img.superseded, inFlight: img.inFlight, pending: !!img.pending, url: img.url }, facts: ed.factsText, header: ed.header }; },
  };
  window.lumina.edit = edit;
  // The window moved to a screen of another pixel ratio (a Retina laptop and a 1× display): nothing
  // resizes, so the canvas is laid out again at the new ratio, or it stays sharp for the old screen only.
  (function watchDpr() {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(resolution: ' + dpr() + 'dppx)');
    const on = () => { mq.removeEventListener('change', on); if (ed.rect) edit.layout(ed.rect, ed.visible, { holes: ed.holes, force: ed.force }); watchDpr(); };
    mq.addEventListener('change', on);
  })();
  // Prompt 1 §3's four calls, on window.lumina itself.
  window.lumina.preview = edit.preview;
  // Small renders of a look on any photo of the shoot (Edit's carry previews on the filmstrip, the fan's tiles,
  // the contact sheet): the image path in its own lane (`lane=thumb`), so they never make the canvas's renders
  // stale. The same (photo, look, size) gets the same URL, so a re-render of the page fetches nothing new;
  // a newer look for the photo gets a newer seq, and the older one still loading answers 409.
  const thumbs = { urls: new Map(), seq: new Map() };
  window.lumina.thumb = (rel, look, px, tier) => {
    const l = current; if (!l || !l.data || !rel) return null;
    const [, p] = photoAt(l, String(rel)); if (!p) return null;
    const t = tier === 'base' ? 'base' : 'small', size = Math.max(32, Math.min(2048, Math.round(+px || 160))), key = rel + '|' + (look || '') + '|' + size + '|' + t;
    const hit = thumbs.urls.get(key); if (hit) return hit;
    const seq = (thumbs.seq.get(rel) || 0) + 1; thumbs.seq.set(rel, seq);
    const q = { look: macLook(look || '', p), px: t === 'small' ? size * 4 : size, seq, tier: t, lane: 'thumb' }, pv = previewOf(p.lg);
    if (pv && +pv.l > 0) { q.o = pv.o; q.l = pv.l; q.ori = pv.ori || 1; }
    if (ed.decoder != null) q.decoder = ed.decoder;
    const url = renderURL(String(rel), q); thumbs.urls.set(key, url); if (thumbs.urls.size > 400) thumbs.urls.delete(thumbs.urls.keys().next().value);
    return url;
  };
  // Sort's edited tiles (SetsEditedTiles): the photo's look on its embedded JPEG at a tile's size, on the Mac's own `.utility` queue and kept
  // with the shoot, so Sort decodes no RAW and a reopen draws them from disk. `f`: the page's photo (path, lg, as-shot white balance), so
  // nothing is looked up across the shoot. The same (photo, look, size) is the same URL; null when the photo has no embedded JPEG.
  window.lumina.editedTile = (f, look, px) => {
    if (!f || !f.path || !look) return null;
    const pv = previewAt.get(f.path) || previewOf(f.lg); if (!pv || !(+pv.l > 0)) return null;
    return renderURL(String(f.path), { look: macLook(look, f), px: Math.max(64, Math.min(2048, Math.round(+px || 720))), o: pv.o, l: pv.l, ori: pv.ori || 1, base: 'jpeg', lane: 'sort' });
  };
  window.lumina.canvasRect = edit.canvasRect;
  window.lumina.drag = edit.drag;
  window.lumina.roi = edit.roi;

  watch();
  saveLoop();
  viewLoop();

  // Native → page. Only the page's own actions and hooks are used.
  window.__lumina = {
    // The Edit canvas talking back: the facts line, rest-render stats, presented frames, the shoot header.
    editFacts(text) { ed.native = text || ''; pushFacts(); },
    editStats(stats) {
      if (stats && stats.histogram) hook('luminaHistogram', { seq: stats.seq, r: stats.histogram.r, g: stats.histogram.g, b: stats.histogram.b, clipHi: stats.clipHi, clipLo: stats.clipLo });
      hook('luminaEditStats', stats);
    },
    editPresented(seq) { hook('luminaPresented', seq); },
    editHeader(h) { edit.header(h); },
    edit: () => edit.state(),
    logic: () => current || findLogic(),
    ready: () => !!(current && current.__luminaPlumbed && !missing(current).length),
    missing: () => { const l = current || findLogic(); return l ? missing(l) : ['page not found']; },
    drift: () => drift(current || findLogic()),
    readHash: () => readHash(current || findLogic()),
    shootId: () => shootId,
    // An export's files as they are written: the Mac calls this once per finished file.
    exportProgress(done, total, label) { notice('exportProgress', { done: +done || 0, total: +total || 0, label: String(label || '') }); },
    card(present, info) {
      if (cfg.parity) return;              // test-only: keep the sample card for pixel parity
      // A card not readable yet (sandbox, first insert) has no count and no Sony flag. As `card` the
      // page would read it as "no ARW found · 0 photos" with nothing to click, so it waits in
      // `cardPending` (data only) until the user picks it and the app sends the whole card.
      const pending = !!(present && info && info.known === false);
      window.lumina.cardPending = pending ? info : null;
      window.lumina.card = present && !pending ? (info || {}) : null;
      const l = window.__lumina.logic();
      if (!present && l && l.state.realLoad) cardPulledWhileReading = true;
      if (l) { l.impSet({ card: !!window.lumina.card }); l.forceUpdate && l.forceUpdate(); }
    },
    // The card went away (SAFETY.md 3). `stopped`: the opened folders on it, whose reads the Mac has
    // already stopped; `ours`: the open shoot is on it. State is kept.
    cardGone(stopped, ours) {
      if (cfg.parity) return;
      window.__lumina.card(false);
      if (reading && (stopped || []).includes(reading.name)) reading.gone = true;
      if (ours || (stopped || []).length) window.luminaCardGone(true);
    },
    // The card with the open shoot is back. A read that the pull cut short is read again (the
    // session keeps every decision).
    cardBack() {
      if (cfg.parity) return;
      window.luminaCardGone(false);
      if (lastRead && lastRead.stopped) native('reopenCurrent', {});
    },
    access(denied, what) { window.luminaAccess(!!denied, what || ''); },
    // A menu item (BRIDGE.md, MENUS v7). While Edit is the active step, Undo, Redo, Copy and Paste
    // are Edit's own (window.luminaEdit); everything else goes to Sets' luminaCommand.
    // Keys typed fast wait in the page's queue (one per frame). A menu shortcut is a ⌘ key the page
    // never sees, so it would act before them (⌘Z undoing the keep before the last one); the page's
    // own rule for ⌘ keys is to run the queue first, so plumbing does that here.
    command(name) {
      const l = current, E = window.luminaEdit;
      if (l && typeof l.flushKeys === 'function') l.flushKeys();
      if (name === 'undo') askLog.move('undo');
      // Debug ▸ Last Ask Was Wrong… (⌥⌘/): the page asks what was meant (lumina.askFlag); a page without that box flags it as it is
      if (name === 'askWrong') { if (typeof window.lumina.askFlag !== 'function') return false; const done = typeof window.luminaCommand === 'function' && window.luminaCommand(name);
        if (!done && window.lumina.askFlag({ start: true })) window.lumina.askFlag({ note: '' }); return true; }
      if (l && l.state.view === 'edit' && E && ['undo', 'redo', 'copy', 'paste'].includes(name) && typeof E[name] === 'function') { E[name](); return true; }
      // File ▸ Show Selection in Finder (⌥⌘R): Handoff's own key for the row selected in its file view; elsewhere ⌘R.
      if (name === 'finderSel') {
        if (!l || l.state.view !== 'export') name = 'finder';
        else { l.onKey({ key: 'r', code: 'KeyR', shiftKey: false, altKey: true, metaKey: true, ctrlKey: false, repeat: false, getModifierState: () => false, preventDefault() {} }); return true; }
      }
      return typeof window.luminaCommand === 'function' ? window.luminaCommand(name) : false;
    },
    // View ▸ Zoom 100%: Z is a hold key in the page; the menu toggles it through the page's gesture hook.
    zoom() { const l = window.__lumina.logic(); if (l && typeof l.flushKeys === 'function') l.flushKeys(); if (l && typeof window.luminaGesture === 'function') window.luminaGesture('hold', { key: 'z', down: !l.state.zoom }); },
    // Quit asks when there are keepers not yet saved (MENUS.md): their count, or 0.
    unsaved() {
      const l = window.__lumina.logic();
      if (!l || !l.real || !l.real.length) return 0;
      const k = l.kept().length, S = new Set(String(savedKeepers || '').split('\n').filter(Boolean));
      return k && l.kept().some(id => !S.has(pathOf(l, id))) ? k : 0;
    },
    // True when a shoot was open (the switch back to Photos reopens that one).
    closeShoot(opt) {
      const l = window.__lumina.logic(); if (!l) return false;
      const had = !!(shootId && l.real && l.real.length);
      saveNow();
      try { if (opt && opt.keepView && shootId && l.real) sessionStorage.setItem(SWITCH_KEY, JSON.stringify(viewOf(l))); else sessionStorage.removeItem(SWITCH_KEY); } catch (_) {}
      shootId = null; lastSaved = ''; base = null; savedKeepers = null; lastRead = null; lastL = null; shelfSet = null; cardIn = false; phoneAirdropShoot = null;
      window.lumina.readingCard = false; window.lumina.read = null;
      window.luminaCardGone(false);
      l.forget();
      loadRecents(l);
      return had;
    },
    removeWorkingFiles() {
      const l = window.__lumina.logic();
      return window.lumina.removeWorkingFiles().then(ok => { if (ok && l) { l.forget(); loadRecents(l); } return ok; });
    },
    recents() { const l = window.__lumina.logic(); if (l) loadRecents(l); },
    // SetsWindowController, back on Photos after the switch: 'waiting' until the kept view is put back, then 'done' ('idle': none kept).
    switchBack() { return switchBack; },
    // SetsBridge.dropped: `n` folders were dropped on the window. Each is asked for in turn: it joins the shoot that
    // is open, or opens one, and the step stays where it is.
    // SetsWindowController.folderBeside: the panel beside Lumina closed (folders chosen, cancelled, or a drop).
    folderBeside(on) { const l = window.__lumina.logic(); if (l && l.teSet) l.teSet({ finder: !!on }); },
    async dropped(n) {
      const l = window.__lumina.logic(); if (!l || cfg.parity) return;
      if (l.state.dropOn) l.setState({ dropOn: false });
      // Import with its tiles up: the folders go on the page, and nothing is opened.
      if (l.state.view === 'import' && l.impLive && l.impLive()) { if (l.landGo) l.landGo(true); return shelfAdded(await native('shelf', { act: 'take' })); }
      if (reading) return l.say('Still reading · drop it again in a moment');
      n = Math.min(16, +n || 0);
      if (n > 1 && window.luminaSwitch && window.luminaSwitch.shared) return dropSeveral(n);
      for (let i = 0; i < n; i++) await l.openFolder(true, null, { drop: true, stay: true });
    },
    // A disk came or went (ImportShelf): the tiles ask again what is there.
    // ImportShelf.air: n arrived and were sorted (0: some moved), jpeg it can't read, the run one ⌘Z takes back.
    shelfAirdrop(b) { if (window.LuminaImport && window.LuminaImport.on) return window.LuminaImport.airdrop(b); const l = window.__lumina.logic(); if (b && b.n && l && l.say) l.say(b.n + ' from iPhone · on Import'); },
    phoneBrowseState(st) { farSay(FAR[0], st); },
    macPhotosState(st) { farSay(FAR[1], st); },
    shelfChanged() { if (window.LuminaImport && window.LuminaImport.on) window.LuminaImport.refresh(); },
    // SetsWindowController, back on Photos after the switch: the same tiles' shoot, read again.
    shelfOpen(ids, only) { return shelfOpen ? shelfOpen((ids || []).map(String), 'cull', null, only && Object.keys(only).length ? only : null) : undefined; },
    // Read-only state surface for the probe's invariant checker: what the page holds and what the
    // Mac is doing. JSON-safe.
    inspect() {
      const l = window.__lumina.logic(), s = l && l.state, real = (l && l.real) || [];
      const withPv = real.filter(p => !p.nopv), paths = real.map(p => p.path || '');
      return {
        view: s ? s.view : null, cur: s ? s.cur : null, real: real.length, order: l && l.data ? l.data.order.length : 0,
        reading: reading && { name: reading.name, total: reading.total, done: reading.done, gone: reading.gone },
        lastRead, realLoad: s ? s.realLoad || null : null, realInfo: s ? s.realInfo || null : null,
        lgHeld: withPv.filter(p => !previewOf(p.lg)).length,          // large previews the page holds itself: must be 0
        zsrcOff: real.length && l.data ? Object.values(l.data.byId).filter(q => q.zsrc !== q.lg).length : 0,   // zoom must use the same preview
        srcNotBlob: withPv.filter(p => !/^blob:/.test(p.src || '')).length,
        dupPaths: paths.length - new Set(paths).size,
        shootId, card: window.lumina.card, cardPending: window.lumina.cardPending, readingCard: window.lumina.readingCard,
      };
    },
    nativeStats: () => native('ingestStats', {}),
    // The page's bridge events (BRIDGE-v0.03 §3), newest last: what the probe checks flow, moves and reads by.
    events: () => events.slice(),
    say(t) { const l = window.__lumina.logic(); if (l) l.say(t); },
    // SetsBridge.phoneAirdropArrived: { raws: [{name, size}], lossy } settled in the watched folder.
    phoneAirdrop(b) { if (phoneAirdropTell) phoneAirdropTell(b); },
    // SetsBridge.phoneAirdropWentAway: the watch stopped by itself ({on: false, why}).
    phoneAirdropState(st) { if (phoneAirdropSay) phoneAirdropSay(st); },
    // SetsBridge.phoneArrived: photos taken on the iPhone just now, copied, as a listing to join the shoot.
    phoneArrived(L) { if (phoneJoin) phoneJoin(L); },
    openFolder() { const l = window.__lumina.logic(); if (l) l.openFolder(true); },
    undo() {
      const a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return document.execCommand('undo');
      const l = window.__lumina.logic(); if (l) l.undo();
    },
  };
})();
