// Linux check for plumbing.js: the real page (Lumina/Sets/Web) in headless Chromium, plumbing.js
// injected exactly as the app injects it, and a stand-in for the Swift bridge (SetsBridge) written in
// Node. It exercises the JavaScript half of the bridge only. The Swift half, WebKit, and pixel parity
// still need the Mac (probe.sh). Synthetic ARWs (a TIFF with EXIF and an embedded JPEG) are made in
// a temp folder; no personal data.
//
//   node Tests/web/plumbing-harness.mjs            all checks, prints ok / FAIL lines
//   node Tests/web/plumbing-harness.mjs --hash     print the fnv of the page's onDir + readOne (ONDIR)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, ROOT, WEB, makeJpegs, makeShoot, makeBigShoot, Bridge, open, deadline } from './lib.mjs';

deadline('plumbing-harness.mjs', 300);

const hashOnly = process.argv.includes('--hash');
let fails = 0;
const ok = (cond, what, extra) => { if (!cond) fails++; console.log((cond ? 'ok   ' : 'FAIL ') + what + (extra !== undefined && !cond ? '  got ' + JSON.stringify(extra) : '')); };

const S = page => page.evaluate(() => { const l = __lumina.logic(); return { view: l.state.view, cur: l.state.cur, marks: l.state.marks, realInfo: l.state.realInfo, n: l.data.order.length, notes: l.state.notes, openNote: l.state.openNote }; });
const key = (page, k, o = {}) => page.evaluate(([k, o]) => { const codes = { p: 'KeyP', f: 'KeyF', ArrowDown: 'ArrowDown', ArrowRight: 'ArrowRight', Enter: 'Enter', '3': 'Digit3', '2': 'Digit2', o: 'KeyO' }; dispatchEvent(new KeyboardEvent('keydown', { key: k, code: codes[k] || k, bubbles: true, ...o })); dispatchEvent(new KeyboardEvent('keyup', { key: k, code: codes[k] || k, bubbles: true, ...o })); }, [k, o]);
const loaded = page => page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });

(async () => {
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const tmp = fs.mkdtempSync(path.join(process.env.LUMINA_HARNESS_TMP || os.tmpdir(), 'lumina-harness-'));
  const bridge = new Bridge();
  let { ctx, page, errors } = await open(browser, bridge, { prefs: { rating: 4, adv: true, tsz: 1, enter: true } });

  if (hashOnly) { console.log(await page.evaluate(() => __lumina.readHash())); await browser.close(); return; }

  // Contract
  ok((await page.evaluate(() => __lumina.missing())).length === 0, 'contract: every page member plumbing needs exists', await page.evaluate(() => __lumina.missing()));
  ok(await page.evaluate(() => __lumina.ready()), 'contract: ready');
  ok(bridge.readyMsg && !bridge.readyMsg.missing, 'contract: native told ready');
  const drift = await page.evaluate(() => __lumina.drift());
  ok(drift.length === 0, 'contract: onDir/readOne match ONDIR', drift);
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('lumina-prefs')).rating === 4 && __lumina.logic().state.prefs.rating === 4), 'prefs: seeded from __luminaConfig.prefs');
  ok(await page.evaluate(() => __lumina.logic().state.view === 'import' && __lumina.logic().data.order.length === 0), 'start: empty Open screen, no sample shoot');

  // The probe's contract scenario, its expect steps run here as they run in WKWebView.
  await page.evaluate(() => { window.__probe = { logic: () => __lumina.logic() }; });
  const contract = JSON.parse(fs.readFileSync(path.join(ROOT, 'Tests/probe/scenarios/app-plumbing-contract.json'), 'utf8'));
  for (const st of contract.steps.filter(x => x.do === 'expect')) {
    let got; try { got = await page.evaluate(src => (new Function(src))(), st.js); } catch (e) { got = 'threw ' + e.message; }
    ok('equals' in st ? JSON.stringify(got) === JSON.stringify(st.equals) : !!got, 'scenario app-plumbing-contract: ' + st.js.slice(0, 70), got);
  }
  await page.evaluate(() => __lumina.logic().setState({ glance: false, prefsOn: false, faq: false, hideHints: false }));

  // Menu command hook
  ok(await page.evaluate(() => __lumina.command('settings') === true && __lumina.logic().state.prefsOn === true), 'menu: luminaCommand(settings) opens Settings');
  await page.evaluate(() => __lumina.command('settings'));
  await page.evaluate(() => __lumina.logic().setPref({ rating: 5 }));
  ok(bridge.prefs && bridge.prefs.rating === 5, 'prefs: setPref reaches lumina.setPrefs', bridge.prefs);
  await page.evaluate(() => __lumina.logic().setPref({ rating: 3 }));

  // No ARW: the page's open note, from the native listing's other names
  const jpegs = await makeJpegs(browser, 12);
  const empty = path.join(tmp, 'NoRaw'); fs.mkdirSync(empty, { recursive: true });
  for (const n of ['A.CR3', 'B.CR3', 'C.JPG', 'D.MP4']) fs.writeFileSync(path.join(empty, n), 'x');
  bridge.pending = empty; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => !!__lumina.logic().state.openNote, null, { timeout: 5000 }).catch(() => {});
  ok((await S(page)).openNote === 'no ARW or DNG found · 2 CR3 · 1 JPEG / HEIF · 1 videos · Lumina reads ARW and DNG', 'intake: no-ARW note uses non-ARW names from the listing', (await S(page)).openNote);

  // A shoot
  const shoot = path.join(tmp, '2026-09-01');
  makeShoot(shoot, jpegs, { others: ['DSC01001.JPG', 'X.CR3', 'clip.MP4'], sidecars: { 'DSC01002.xmp': '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Rating="2"/></rdf:RDF></x:xmpmeta>' } });
  bridge.pending = shoot; await page.evaluate(() => __lumina.openFolder());
  await loaded(page);
  let s = await S(page);
  ok(s.view === 'cull', 'read: a fresh read lands in Pick, a small shoot too', s.view);
  // The rest of this shoot is exercised from Pick, as before. Leaving Edit here, not beside the
  // first keep, so that keep is not waiting on Edit's save debounce.
  await page.evaluate(() => __lumina.logic().setView('cull', true));
  await page.waitForTimeout(200);
  ok(s.n === 12 && s.realInfo.n === 12 && s.realInfo.bad === 0, 'read: 12 photos, 0 unreadable', s.realInfo);
  ok(s.realInfo.name === '2026-09-01' && s.realInfo.date === '2026-09-01', 'read: realInfo name + date', s.realInfo);
  ok(s.realInfo.rows >= 2, 'read: rows', s.realInfo);
  const notes = (s.notes || []).map(x => x.t).join(' | ');
  ok(/1 CR3/.test(notes) && /1 video skipped/.test(notes) && /1 already have a \.xmp sidecar/.test(notes) && /1 already rated/.test(notes), 'read: import notes from intake + sidecars', notes);
  const insp = await page.evaluate(() => __lumina.inspect());
  ok(insp.lgHeld === 0 && insp.srcNotBlob === 0 && insp.dupPaths === 0 && insp.zsrcOff === 0, 'read: previews by lumina:// URL, thumbs held as blobs', insp);
  const p7 = await page.evaluate(() => { const l = __lumina.logic(); const p = Object.values(l.data.byId).find(p => p.file === 'DSC01007.ARW' || p.name === 'DSC01007.ARW'); return p && { portrait: p.portrait, lg: p.lg, model: p.model, xpath: p.xpath, path: p.path }; });
  ok(p7 && p7.portrait === true && /\/media\/preview\?/.test(p7.lg), 'read: orientation 6 → portrait, large view by URL', p7);
  ok(p7 && p7.model === 'ILCE-7M4' && p7.path === '2026-09-01/DSC01007.ARW', 'read: v5 fields (model, path)', p7);
  // Grid thumbnails: sharper than the page's 360 px bitmap (never upscaled), while every measure
  // still comes from that bitmap, redone here exactly as the page's readOne does it.
  const th = await page.evaluate(async () => {
    const l = __lumina.logic(), out = [];
    for (const p of l.real.filter(q => !q.portrait).slice(0, 4)) {
      const q = new URL(p.lg).searchParams, blob = await (await fetch(p.lg.replace(/ori=\d/, 'ori=1'))).blob();
      const sm = await createImageBitmap(blob, { resizeWidth: 360, resizeQuality: 'medium' }), me = LuminaCore.measure(sm); sm.close();
      const full = await createImageBitmap(blob), im = new Image(); im.src = p.src; await im.decode();
      out.push({ same: me.dhash === p.dhash && me.focus === p.focus && me.lum === p.lum && me.clip === p.clip, w: im.naturalWidth, full: full.width, ori: q.get('ori'),
        want: Math.min(full.width, 720, Math.max(360, Math.ceil(324 * (window.devicePixelRatio || 1)))) }); full.close();
    }
    return out;
  });
  ok(th.length && th.every(t => t.same), 'thumbs: measures identical to the page\'s 360 px bitmap', th);
  // No native thumbnail here (the stand-in has no ImageIO): the in-page fallback, sized for the largest
  // tile on this screen (324 CSS px × devicePixelRatio, 360–720), never upscaled.
  ok(th.length && th.every(t => t.w === t.want), 'thumbs: fallback tile image sized for the largest tile, never upscaled', th);
  ok(bridge.calls.includes('shootOpened'), 'session: shootOpened sent');

  // Retakes (DESIGN-ASKS Prompt 2 C): lumina.near(pathA, pathB) is the Mac's distance between two photos'
  // previews, lumina.nearLimit its threshold. The page names photos by path; plumbing sends where each
  // preview is, as the native read found it.
  const near = await page.evaluate(async () => {
    const P = __lumina.logic().real, a = P[0].path, b = P[1].path;
    return { limit: lumina.nearLimit, ab: await lumina.near(a, b), aa: await lumina.near(a, a), unknown: await lumina.near(a, 'nowhere/DSC0.ARW'), none: await lumina.near(), a, b };
  });
  ok(near.limit === 0.35, 'near: lumina.nearLimit comes from the app config', near.limit);
  ok(near.ab === 0.25 && near.aa === 0, 'near: lumina.near(pathA, pathB) resolves to the Mac\'s distance', near);
  const sent = (bridge.nears || [])[0];
  ok(sent && sent.a.p === near.a && sent.b.p === near.b && sent.a.o > 0 && sent.a.l > 0 && sent.a.ori >= 1, 'near: the Mac gets each preview\'s path, byte range and orientation', sent);
  ok(near.unknown === null && near.none === null && (bridge.nears || []).length === 2, 'near: a path that was not read resolves to null without asking the Mac', { near, asked: (bridge.nears || []).length });
  // Automatic masks (DESIGN-ASKS Prompt 28): lumina.masks(path) is the Mac's list of selections in a
  // photo, found on its preview; plumbing sends where the preview is, as for near.
  const masks = await page.evaluate(async () => {
    const P = __lumina.logic().real, a = P[0].path;
    return { a, found: await lumina.masks(a), unknown: await lumina.masks('nowhere/DSC0.ARW') };
  });
  ok(Array.isArray(masks.found) && masks.found[0].kind === 'subject' && masks.found.every(m => Array.isArray(m.outline)), 'masks: lumina.masks(path) resolves to the Mac\'s list, subject first', masks.found);
  const askedMask = (bridge.maskAsks || [])[0];
  ok(askedMask && askedMask.p === masks.a && askedMask.o > 0 && askedMask.l > 0 && askedMask.ori >= 1, 'masks: the Mac gets the preview\'s path, byte range and orientation', askedMask);
  ok(masks.unknown === null && (bridge.maskAsks || []).length === 1, 'masks: a path that was not read resolves to null without asking the Mac', { masks, asked: (bridge.maskAsks || []).length });
  // Signals: lumina.signals(path) is the Mac's measures of one photo (sharpness, focus, exposure, per
  // thing found in it), for ranking and filters; plumbing sends where the preview is, as for masks.
  // the page measures every photo in the background once a shoot is read (Debug: askFill / askSig); wait for that to settle, then count only this test's asks
  await page.waitForFunction(() => { const l = __lumina.logic(); return !l._sgBusy && l.askSigN && l.askSigN()[0] === l.data.order.length; }, null, { timeout: 20000 }).catch(() => {});
  const s0 = (bridge.signalAsks || []).length, q0 = (bridge.queryAsks || []).length;
  const bg = await page.evaluate(() => { const l = __lumina.logic(); return { n: l.data.order.length, measured: l.askSigN()[0], ask: !!l.state.ask }; });
  ok(q0 >= 1 && bridge.queryAsks[0].items.length === bg.n && bg.measured === bg.n && !bg.ask, 'signals: once a shoot is read the Mac is asked to measure all of it in the background, and every photo\'s verdicts land without a quality word typed', { q0, ...bg });
  const signals = await page.evaluate(async () => {
    const P = __lumina.logic().real, a = P[0].path;
    return { a, found: await lumina.signals(a), unknown: await lumina.signals('nowhere/DSC0.ARW') };
  });
  ok(signals.found && signals.found.v === 1 && signals.found.frame.sharp === 0.82 && signals.found.things[0].lead === 0.4 && signals.found.things[0].id === signals.found.focusOn, 'signals: lumina.signals(path) resolves to the Mac\'s measures', signals.found);
  const askedSignal = (bridge.signalAsks || [])[s0];
  ok(askedSignal && askedSignal.p === signals.a && askedSignal.o > 0 && askedSignal.l > 0 && askedSignal.ori >= 1, 'signals: the Mac gets the preview\'s path, byte range and orientation', askedSignal);
  ok(signals.unknown === null && (bridge.signalAsks || []).length - s0 === 1, 'signals: a path that was not read resolves to null without asking the Mac', { signals, asked: (bridge.signalAsks || []).length - s0 });
  // Query: lumina.query(q, paths?) asks the Mac a question about the shoot's signals; every photo read by default.
  const asked = await page.evaluate(async () => {
    const all = __lumina.logic().real.map(p => p.path);
    const q = { of: 'subject', where: [{ key: 'sharp', min: 0.5 }, { key: 'highlights', is: ['none', 'there'] }], rank: '-sharp', limit: 20 };
    return { n: all.length, whole: await lumina.query(q), two: await lumina.query(q, all.slice(0, 2).concat('nowhere/DSC0.ARW')), bad: await lumina.query({ of: 'nonsense' }), none: await lumina.query(q, ['nowhere/DSC0.ARW']), empty: await lumina.query(null) };
  });
  const firstAsk = (bridge.queryAsks || [])[q0];
  ok(asked.whole && asked.whole.total > 2 && asked.whole.total <= asked.n && asked.whole.rows.length === asked.whole.measured && asked.whole.rows[0].values.sharp === 0.82 && firstAsk && firstAsk.query.rank === '-sharp' && firstAsk.items.length === asked.whole.total && firstAsk.items[0].o > 0,
     'query: lumina.query(q) asks about every photo read, by preview, and resolves to the rows and how much was measured', { whole: asked.whole && { ...asked.whole, rows: asked.whole.rows.length }, n: asked.n });
  ok(asked.two && asked.two.total === 2 && asked.bad === null && asked.none === null && asked.empty === null && (bridge.queryAsks || []).length - q0 === 3,
     'query: paths narrow it to the ones read; an unreadable question is null; nothing to ask about does not reach the Mac', { two: asked.two, bad: asked.bad, none: asked.none, asks: (bridge.queryAsks || []).length - q0 });

  // Pick's selection (2026-11-17): a real mouse drag across three photos selects them (a dotted box) and starts no
  // system drag; ⌘A through the menu selects the row and keeps nothing; Esc clears. Nothing is decided by any of it.
  { const tour = await page.evaluate(() => { const l = __lumina.logic(), t = l.state.tour; l.setState({ tour: null }); window.__ds = 0; window.addEventListener('dragstart', () => { window.__ds++; }, true); return t; }); await page.waitForTimeout(200);
    const tl = await page.evaluate(() => { for (const l of document.querySelectorAll('[data-screen-label="1 Cull"] [data-lumina=tile-line]')) { const c = [...l.children].filter(n => n.dataset && n.dataset.tile); if (c.length >= 3) return c.slice(0, 3).map(n => { const r = n.firstElementChild.getBoundingClientRect(); return { id: n.dataset.tile, x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); } return null; });
    const cur0 = (await S(page)).cur;
    await page.mouse.move(tl[0].x, tl[0].y); await page.mouse.down(); await page.mouse.move(tl[1].x, tl[1].y, { steps: 5 }); await page.mouse.move(tl[2].x, tl[2].y, { steps: 5 }); await page.waitForTimeout(100);
    const mid = await page.evaluate(() => { const b = document.querySelector('[data-lumina="select-box"]'); return { box: b ? getComputedStyle(b).borderTopStyle : 'none', sel: Object.keys(__lumina.logic().state.sel).sort() }; });
    await page.mouse.up(); await page.waitForTimeout(200);
    const dr = await page.evaluate(() => { const l = __lumina.logic(), st = l.state; return { sel: Object.keys(st.sel).sort(), ds: window.__ds, marks: Object.keys(st.marks).length, cur: st.cur, box: !!st.box }; });
    ok(mid.box === 'dotted' && JSON.stringify(mid.sel) === JSON.stringify(tl.map(t => t.id).sort()) && JSON.stringify(dr.sel) === JSON.stringify(mid.sel) && dr.ds === 0 && dr.marks === 0 && dr.cur === cur0 && !dr.box, 'pick: a mouse drag across three photos selects them with a dotted box; no dragstart, nothing kept, the cursor stays', { mid, dr });
    await key(page, 'Escape'); await page.waitForTimeout(100);
    await page.evaluate(() => __lumina.command('keepRow')); await page.waitForTimeout(700);
    const ca = await page.evaluate(() => { const l = __lumina.logic(), st = l.state, c = l.curCell(); return { sel: Object.keys(st.sel).length, row: l.rowCells(c.ri).length, marks: Object.keys(st.marks).length, pend: !!st.pend }; });
    ok(ca.sel === ca.row && ca.row >= 1 && ca.marks === 0 && !ca.pend, 'pick: ⌘A (the menu\'s keepRow command) selects the cursor\'s row and keeps nothing', ca);
    await key(page, 'Escape'); await page.waitForTimeout(100);
    ok(await page.evaluate(() => Object.keys(__lumina.logic().state.sel).length === 0), 'pick: Esc clears the selection');
    await page.evaluate(t => __lumina.logic().setState({ tour: t }), tour); await page.waitForTimeout(100); }
  // Decisions + autosave
  // A decision is saved on the next tick, not the next 2 s loop: the page's process can stop at any
  // moment. Two keeps 500 ms apart: one tick of a 2 s loop could save one of them in time, never both.
  const sid = await page.evaluate(() => __lumina.shootId());
  const keeps = m => Object.values(m || {}).filter(v => v === 'keep').length, soon = [];
  const sample = async () => { await page.waitForTimeout(400); soon.push([keeps((await S(page)).marks), keeps(bridge.sessions[sid] && JSON.parse(bridge.sessions[sid]).marks)]); };
  await key(page, 'p'); await sample();
  await key(page, 'ArrowDown'); await page.waitForTimeout(100); await key(page, 'p'); await sample();
  ok(soon.every(([have, saved]) => have >= 1 && saved === have), 'session: every keep is saved within 400 ms of its key', soon);
  s = await S(page);
  const keptN = Object.values(s.marks).filter(v => v === 'keep').length;
  ok(keptN >= 1, 'cull: P keeps', s.marks);
  await page.waitForTimeout(2300);
  const saved = bridge.sessions[sid] && JSON.parse(bridge.sessions[sid]);
  ok(saved && Object.keys(saved.marks).length === keptN && Object.keys(saved.marks).every(k => /DSC0\d+\.ARW$/.test(k) && !k.startsWith('2026')), 'session: marks saved by path inside the folder', saved && saved.marks);
  ok(saved && typeof saved.cur === 'string' && saved.seen && Object.keys(saved.seen).length >= 1, 'session: cur + seen saved', saved && { cur: saved.cur, seen: saved.seen });
  ok(bridge.index[0] && bridge.index[0].kp === keptN, 'session: recents summary (kp) sent', bridge.index[0]);
  ok((await page.evaluate(() => __lumina.unsaved())) === keptN, 'quit: unsaved keepers counted');
  // Looks (the Edit step, roadmap "Rendering contract"): `look` per photo by path, `rowLook` per row, in the session, never in XMP.
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ look: { [l.state.cur]: 'ev:+0.50 con:+12' }, rowLook: { r1: 'wb:5200/+3' } }); });
  await page.waitForTimeout(2300);
  const savedLook = bridge.sessions[sid] && JSON.parse(bridge.sessions[sid]);
  ok(savedLook && savedLook.look && Object.entries(savedLook.look).some(([k, v]) => /DSC0\d+\.ARW$/.test(k) && v === 'ev:+0.50 con:+12'), 'session: look saved per photo by path', savedLook && savedLook.look);
  ok(savedLook && savedLook.rowLook && savedLook.rowLook.r1 === 'wb:5200/+3', 'session: rowLook saved per row', savedLook && savedLook.rowLook);
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ look: {}, rowLook: {} }); });

  // The Edit canvas (addendum §2–7, RAW 9 §1): window.lumina.edit on the image path (no Metal here),
  // lumina://render with latest wins and two tiers, the 500 ms save debounce, the shoot header.
  ok(bridge.bodies && bridge.bodies['ILCE-7M4'] === '2026-09-01/DSC01001.ARW', 'edit: shootOpened names one RAW per body for the decoder map', bridge.bodies);
  // Start the canvas checks clean: an earlier visit to Edit may have sent canvas traffic (the page
  // reports its canvas rect whenever the panel reflows, e.g. when the Profile row appears for a RAW).
  await page.evaluate(() => lumina.edit.leave());
  for (const k of ['entered', 'layouts', 'looks', 'drags', 'zooms', 'zoomRests', 'loupes']) bridge.canvas[k] = [];
  bridge.renders = [];
  bridge.renderJpeg = jpegs[0];
  const rel0 = await page.evaluate(() => __lumina.logic().real[0].path);
  ok(await page.evaluate(() => ['preview', 'canvasRect', 'drag', 'roi'].every(k => typeof lumina[k] === 'function')), 'edit: Prompt 1 §3\'s lumina.preview / canvasRect / drag / roi exist');
  const hooks = await page.evaluate(async rel => {
    window.__editImages = []; window.__editFacts = []; window.__facts = [];
    window.luminaEditImage = (u, seq, tier) => window.__editImages.push({ seq, tier, url: u });
    window.luminaEditFacts = (t, f) => window.__editFacts.push(t);
    window.luminaFacts = f => window.__facts.push(f);
    const f = await lumina.edit.enter(rel, 'ev:+0.50');
    lumina.edit.layout({ x: 300, y: 80, w: 900, h: 600 }, true);
    await new Promise(r => setTimeout(r, 400));
    return { facts: f, state: lumina.edit.state(), images: window.__editImages.slice(), factsSeen: window.__editFacts.slice(), factsObjs: window.__facts.slice() };
  }, rel0);
  ok(hooks.facts && hooks.facts.canvas === 'image' && /^canvas: image · raw 9: no/.test(hooks.facts.text), 'edit: facts say canvas: image and raw 9: no', hooks.facts);
  ok(hooks.factsObjs.length && hooks.factsObjs[0].canvas === 'image' && hooks.factsObjs[0].raw9 === false && hooks.factsObjs[0].decoder === '8' && hooks.factsObjs[0].note === null, 'edit: luminaFacts({canvas, raw9, decoder, note}) as Prompt 1 §3 names it', hooks.factsObjs);
  // Prompt 1 §3's preview(): the URL to show on the image path, quarter tier while a slider drags.
  const pv = await page.evaluate(rel => { const a = lumina.preview(rel, 'ev:+0.20', 1800, 7); lumina.drag('start'); const b = lumina.preview(rel, 'ev:+0.25', 1800, 8); lumina.drag('end'); return [a, b]; }, rel0);
  ok(pv[0] && /\/render\/2026-09-01\/DSC01001\.ARW\?/.test(pv[0]) && /look=ev%3A%2B0.20/.test(pv[0]) && /px=1800/.test(pv[0]) && /seq=7/.test(pv[0]) && /tier=base/.test(pv[0]) && /decoder=8/.test(pv[0]), 'edit: lumina.preview returns the lumina://render URL at rest (tier=base)', pv[0]);
  ok(pv[1] && /seq=8/.test(pv[1]) && /tier=small/.test(pv[1]), 'edit: lumina.preview returns the quarter tier while a slider drags', pv[1]);
  const pv2 = await page.evaluate(rel => lumina.preview(rel, 'ev:+0.30 con:+10', 900, 9), rel0);
  ok(pv2 && /look=ev%3A%2B0.30%20con%3A%2B10/.test(pv2) && !/\+/.test(pv2.split('?')[1]) && /&o=\d+&l=\d+&ori=/.test(pv2), 'edit: a two-key look is encoded with %20 (never +) and the preview range rides along', pv2);
  await page.waitForTimeout(700);
  ok(bridge.canvas.entered[0] && bridge.canvas.entered[0].rel === rel0 && bridge.canvas.entered[0].model === 'ILCE-7M4' && bridge.canvas.entered[0].next && bridge.canvas.entered[0].preview && +bridge.canvas.entered[0].preview.l > 0,
    'edit: canvasEnter carries the photo, its body, its preview range and its neighbours', bridge.canvas.entered[0]);
  ok(bridge.canvas.layouts[0] && bridge.canvas.layouts[0].w === 900 && bridge.canvas.layouts[0].visible === true && bridge.canvas.layouts[0].dpr >= 1, 'edit: canvasLayout carries the rect, visibility and dpr', bridge.canvas.layouts[0]);
  { const vh = await page.evaluate(() => window.innerHeight), L0 = bridge.canvas.layouts[0];
    ok(L0 && L0.vh === vh && vh > 0, 'edit: canvasLayout carries the page viewport height, so the Mac places the canvas below a title bar the web view keeps out of the page', { vh, sent: L0 && L0.vh }); }
  // Page chrome over the photo rides along as `holes`, on the rect or in the options; a hidden canvas sends none.
  { const n0 = bridge.canvas.layouts.length, hole = { x: 110, y: 60, w: 40, h: 20 };
    await page.evaluate(h => { const r = Object.assign({}, lumina.edit.state().rect); lumina.canvasRect(Object.assign({}, r, { holes: [h] })); lumina.edit.layout(r, true, { holes: [h, h] }); lumina.edit.layout(r, true); }, hole);
    await page.waitForTimeout(100);
    const L = bridge.canvas.layouts.slice(n0);
    ok(L.length === 3 && L[0].holes.length === 1 && L[0].holes[0].w === 40 && L[1].holes.length === 2 && Array.isArray(L[2].holes) && L[2].holes.length === 0 && L[2].w === 900 && L[2].visible === true,
      'edit: canvasLayout carries the page chrome over the photo as holes, and none when the page names none', L); }
  // The hand kit (prompts/00c): a detent's tick is the `haptic` op; small renders of other photos' looks ride lumina://render in their own lane.
  { await page.evaluate(() => lumina.haptic('alignment')); await page.waitForTimeout(50);
    ok((bridge.haptics || []).slice(-1)[0] === 'alignment', 'hand kit: lumina.haptic sends the haptic op (alignment)', bridge.haptics);
    const t = await page.evaluate(r => { const a = lumina.thumb(r, 'ev:+0.50', 160), b = lumina.thumb(r, 'ev:+0.50', 160), c = lumina.thumb(r, 'ev:+0.70', 160), q = u => Object.fromEntries(new URL(u).searchParams); return { same: a === b, a: q(a), c: q(c), none: lumina.thumb('nope/x.ARW', '', 160) }; }, rel0);
    ok(t.same && t.a.lane === 'thumb' && t.a.tier === 'small' && +t.a.px === 640 && /ev:\+0\.50/.test(t.a.look) && /shp:40/.test(t.a.look) && +t.a.l > 0 && +t.c.seq > +t.a.seq && t.none === null,
      'hand kit: lumina.thumb is the image path in lane=thumb (the Mac look, the preview range), the same URL for the same look, a newer seq for a newer one', t); }
  ok(hooks.images.length === 1 && hooks.images[0].tier === 'base' && /\/render\/2026-09-01\/DSC01001\.ARW\?/.test(hooks.images[0].url), 'edit (image path): entering loads one full-quality image (an <img>, no CORS) and hands its URL to luminaEditImage', hooks.images);
  ok(bridge.renders.length >= 1 && bridge.renders[0].look === 'ev:+0.50 shp:40 prof:camera' && bridge.renders[0].px === 900 && bridge.renders[0].decoder === 8, 'edit (image path): the render asks for the look at the canvas size with the canvas decoder', bridge.renders[0]);
  // A 2 s drag: 60 looks at ~25 ms, renders slower than that (60 ms): only the newest value is fetched,
  // at the small tier, one at a time; drag end brings one full-quality render of the last value.
  bridge.renders = []; bridge.renderDelayMs = 60;
  await page.waitForTimeout(2300);            // let the 2 s autosave flush what came before
  const savesBefore = bridge.saves || 0;
  const mid = await page.evaluate(async () => {
    window.__editImages = [];
    lumina.edit.dragStart();
    const l = __lumina.logic();
    for (let i = 1; i <= 60; i++) {
      const look = 'ev:' + (i / 100).toFixed(2);
      l.setState({ look: Object.assign({}, l.state.look, { [l.state.cur]: look }) });      // as the page's slider does
      lumina.edit.look(look, { drag: true }); await new Promise(r => setTimeout(r, 25));
    }
    return lumina.edit.state();
  });
  // Counted while the thumb is still down: the write is due 500 ms after the last change, so a
  // count taken 500 ms after the drag ends races the debounce itself (it lost on a slow runner).
  const savesInDrag = bridge.saves || 0;
  const drag = await page.evaluate(async (mid) => {
    lumina.edit.dragEnd();
    // Shorter than the 500 ms debounce: the save that follows a drag must not land before the
    // "no session write during the drag" check below reads the count (the rest render needs ~250 ms).
    await new Promise(r => setTimeout(r, 400));
    return { mid, end: lumina.edit.state(), images: window.__editImages.slice() };
  }, mid);
  const dragRenders = bridge.renders.filter(r => r.tier === 'small'), restRenders = bridge.renders.filter(r => r.tier === 'base');
  ok(dragRenders.length >= 8 && dragRenders.length <= 45, 'edit (image path): a 2 s drag of 60 values renders the newest value at most once per render, at the small tier', { small: dragRenders.length, total: bridge.renders.length });
  ok(dragRenders.every(r => r.px === Math.round(900)), 'edit (image path): small tier renders ask the canvas size with tier=small (the Mac quarters it)', dragRenders.slice(0, 2));
  ok(restRenders.length >= 1 && restRenders[restRenders.length - 1].look === 'ev:0.60 shp:40 prof:camera', 'edit (image path): drag end renders the final value at full quality', restRenders);
  ok(drag.end.image.tier === 'base' && drag.end.image.shown === drag.end.seq && !drag.end.image.inFlight && !drag.end.image.pending, 'edit (image path): the last shown image is the newest seq at the base tier, nothing left in flight', drag.end.image);
  ok(drag.images.length && drag.images.every((im, i) => i === 0 || im.seq > drag.images[i - 1].seq), 'edit (image path): images reach the page in increasing seq only (latest wins)', drag.images.map(i => i.seq));
  ok(bridge.renders.every((r, i) => i === 0 || r.t >= bridge.renders[i - 1].t + 55), 'edit (image path): renders never overlap (one in flight)', bridge.renders.slice(0, 3).map(r => r.t));
  ok(drag.mid.dragging === true && drag.end.dragging === false && bridge.canvas.drags.join() === 'true,false,true,false', 'edit: drag(start/end) and dragStart / dragEnd reach the Mac', bridge.canvas.drags);
  ok(savesInDrag === savesBefore, 'edit: no session write during the drag (500 ms debounce)', { before: savesBefore, after: savesInDrag });
  await page.waitForTimeout(2600);
  ok((bridge.saves || 0) > savesBefore, 'edit: the session is written after the drag settles', { before: savesBefore, after: bridge.saves });
  // Keystroke: a full-quality render at once, no small tier. Loupe: reaches the Mac with its region.
  bridge.renders = []; bridge.renderDelayMs = 0;
  await page.evaluate(async () => { lumina.edit.look('ev:+1.00', { key: true }); lumina.edit.loupe(true, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }); await new Promise(r => setTimeout(r, 200)); });
  ok(bridge.renders.length === 1 && bridge.renders[0].tier === 'base' && bridge.renders[0].look === 'ev:+1.00 shp:40 prof:camera', 'edit (image path): a keystroke renders once at full quality', bridge.renders);
  ok(bridge.canvas.loupes[0] && bridge.canvas.loupes[0].on === true && bridge.canvas.loupes[0].roi.w === 0.5, 'edit: loupe on with its region reaches the Mac (RAW 9 region)', bridge.canvas.loupes[0]);
  await page.evaluate(() => { lumina.roi({ x: 0.1, y: 0.1, w: 0.3, h: 0.3 }); lumina.roi(null); });
  ok(bridge.canvas.loupes.length === 3 && bridge.canvas.loupes[1].on === true && bridge.canvas.loupes[1].roi.x === 0.1 && bridge.canvas.loupes[2].on === false, 'edit: lumina.roi(region) / roi(null) drive the RAW 9 region', bridge.canvas.loupes.slice(1));
  // Showing a mask (DESIGN-ASKS Prompt 28 §3): lumina.edit.showMask(id | null) reaches the Mac as canvasMask; anything
  // that is not a mask id goes as null (hide). On the image path the Mac draws nothing, so the answer is false.
  { const sm = await page.evaluate(async () => [await lumina.edit.showMask('person-1'), lumina.edit.state().mask, await lumina.edit.showMask(null), await lumina.edit.showMask('Bad id!'), await lumina.edit.showMask({ id: 'subject' }), lumina.edit.state().mask]);
    ok(JSON.stringify(bridge.canvas.masks) === JSON.stringify(['person-1', null, null, null]) && sm[1] === 'person-1' && sm[5] === null && sm.filter(v => v === false).length === 4,
      'edit: showMask(id | null) reaches the Mac (canvasMask), a bad id hides; false on the image path', { sm, sent: bridge.canvas.masks });
    // Prompt 14: the style goes with it ('outline' by default; 'lift' and 'overlay'; anything else is 'outline').
    const n0 = bridge.canvas.maskStyles.length;
    await page.evaluate(async () => { await lumina.edit.showMask('sky', 'lift'); await lumina.edit.showMask('sky', 'overlay'); await lumina.edit.showMask('sky', 'glow!'); await lumina.edit.showMask(null); });
    const st = bridge.canvas.maskStyles.slice(n0);
    ok(JSON.stringify(st) === JSON.stringify(['lift', 'overlay', 'outline', 'outline']) && bridge.canvas.maskStyles.slice(0, 4).every(v => v === 'outline'),
      'edit: showMask(id, style) sends lift / overlay, anything else as outline', st); }
  const upd = await page.evaluate(async () => { const f = await lumina.edit.updateDecoder(); const s = await lumina.edit.stats(true); return { f, s }; });
  ok(upd.f.decoder === '8' && bridge.canvas.updates === 1 && bridge.canvas.resets === 1 && upd.s.path === 'image', 'edit: updateDecoder pins the newest; stats(reset) reaches the Mac', upd);
  await page.evaluate(() => { __lumina.editFacts('canvas: image · image file · raw 8 · region'); });
  ok(await page.evaluate(() => /raw 8 · region$/.test(lumina.edit.facts().text) && lumina.edit.facts().note === 'raw 8 · region'), 'edit: the Mac\'s facts (region, refining) join the facts line as the note', await page.evaluate(() => lumina.edit.facts()));
  const hist = await page.evaluate(() => { window.__hist = []; window.__pres = []; window.luminaHistogram = h => window.__hist.push(h); window.luminaPresented = s => window.__pres.push(s);
    __lumina.editStats({ seq: 12, histogram: { r: [1, 2], g: [3, 4], b: [5, 6] }, clipHi: 0.01, clipLo: 0.02, source: 'jpeg' }); __lumina.editPresented(12); return { h: window.__hist, p: window.__pres }; });
  ok(hist.h.length === 1 && hist.h[0].seq === 12 && hist.h[0].r[1] === 2 && hist.h[0].clipHi === 0.01 && hist.p[0] === 12, 'edit: luminaHistogram({seq, r, g, b, clipHi, clipLo}) and luminaPresented(seq) reach the page', hist);
  // The page's white balance rests on its own as-shot pair: it rides along as wbref, the same in the
  // render URL, the canvas and the JPEG export; a look without shp is the page's 40.
  const wbRef = await page.evaluate(rel => { const p = Object.values(__lumina.logic().data.byId).find(q => q.path === rel); return Math.round(+p.wbK || 5500) + '/' + ((t => (t > 0 ? '+' : '') + t)(p.wbTint != null ? Math.round(+p.wbTint) : 0)); }, rel0);
  const pvWb = await page.evaluate(rel => decodeURIComponent(lumina.preview(rel, 'wb:6600/+3 shp:20', 900, 60).split('look=')[1].split('&')[0]), rel0);
  ok(pvWb === 'wb:6600/+3 shp:20 wbref:' + wbRef + ' prof:camera', 'edit: a moved white balance carries the page\'s as-shot pair (wbref); an explicit shp stays', { pvWb, wbRef });
  // Once the canvas has read the RAW's as-shot pair, the page's White balance rests on it, and so does wbref.
  const pvShot = await page.evaluate(rel => { lumina.edit.header({ asShot: { kelvin: 4800, tint: 7 }, asShotRel: rel }); return decodeURIComponent(lumina.preview(rel, 'wb:6600/+3', 900, 61).split('look=')[1].split('&')[0]); }, rel0);
  ok(pvShot === 'wb:6600/+3 wbref:4800/+7 shp:40 prof:camera', 'edit: after the canvas reads the as-shot pair, wbref is that pair', pvShot);
  const pvAdobe = await page.evaluate(rel => decodeURIComponent(lumina.preview(rel, 'ev:+0.20 prof:adobe', 900, 62).split('look=')[1].split('&')[0]), rel0);
  ok(pvAdobe === 'ev:+0.20 prof:adobe shp:40', 'edit: Adobe Color (prof:adobe) reaches the Mac as chosen; Camera is added only when the look names no profile', pvAdobe);
  // Prompt 1 §7: writeInto(files, 'jpeg') renders natively with the body's pinned decoder.
  const jp = await page.evaluate(rel => __lumina.logic().writeInto([{ name: 'JPEG/DSC01001.jpg', look: { src: rel, look: 'ev:+0.50', px: 2048 } }], 'jpeg'), rel0);
  ok(jp && jp.n === 1 && jp.decoder === 'RAW 8' && bridge.jpegItems && bridge.jpegItems[0].look.model === 'ILCE-7M4' && bridge.jpegItems[0].look.px === 2048 && bridge.jpegItems[0].look.look === 'ev:+0.50 shp:40 prof:camera', 'edit: writeInto(files, "jpeg") reaches the Mac with the look, size and body; the result names the decoder', { jp, items: bridge.jpegItems });
  // Handoff's JPEG size: 2048, 3000 (Exposure's ideal) or full size reaches the export as chosen; anything else is 2048.
  { const jx = await page.evaluate(() => { const l = __lumina.logic(), out = []; for (const v of [3000, null, 2048, 1234]) { l.hoPref({ jpgPx: v }); out.push(l.hoJpx()); } l.hoPref({ jpgPx: 2048 }); return out; });
    ok(JSON.stringify(jx) === '[3000,null,2048,2048]', 'handoff: the JPEG size chosen (2048 / 3000 / full) is the px sent; an unknown size is 2048', jx); }
  // A look with mask: tokens (Prompt 29) goes as it is; the item names the photo's embedded preview, where the Mac finds its masks.
  { const jm = await page.evaluate(rel => __lumina.logic().writeInto([{ name: 'JPEG/DSC01001.jpg', look: { src: rel, look: 'ev:+0.50 mask:subject/ev=+0.30,sh=+15', px: 2048 } }], 'jpeg'), rel0);
    const it = bridge.jpegItems && bridge.jpegItems[0] && bridge.jpegItems[0].look;
    ok(jm && jm.n === 1 && it && it.look === 'ev:+0.50 mask:subject/ev=+0.30,sh=+15 shp:40 prof:camera' && it.preview && it.preview.p === rel0 && +it.preview.o > 0 && +it.preview.l > 0,
      'edit: an export of a look with mask tokens keeps them and names the preview the Mac finds the masks on', it); }
  await page.evaluate(() => { lumina.edit.leave(); delete window.luminaEditImage; delete window.luminaEditFacts; });
  ok(bridge.canvas.entered.some(e => e.leave) && (await page.evaluate(() => lumina.edit.state().rel)) === null && bridge.canvas.layouts[bridge.canvas.layouts.length - 1].visible === false, 'edit: leave hides the canvas and tells the Mac');
  ok((await page.evaluate(() => { try { lumina.edit.look('ev:+0.10', { drag: true }); lumina.edit.dragEnd(); return true; } catch (e) { return String(e); } })) === true, 'edit: calls after leave are harmless no-ops');

  // The native canvas and a photo's first look (the "rendering…" that never left on the first entry
  // into Edit): the photo and the page's first look go to the Mac together, so the frame that shows
  // it is acknowledged with the page's seq; looks that follow wait until the Mac has the photo. A
  // photo the Mac refuses is answered at once with the reason in the facts line. The page never
  // draws its own preview on the native path: lumina.preview answers null, never false.
  { bridge.canvas.path = 'native'; bridge.header = Object.assign({}, bridge.header, { canvas: 'native' }); bridge.canvas.enterMs = 300;
    const rels = await page.evaluate(() => __lumina.logic().real.slice(0, 3).map(p => p.path));
    const e0 = bridge.canvas.entered.length, k0 = bridge.canvas.looks.length, a0 = bridge.canvas.answered || 0;
    const first = await page.evaluate(async rel => {
      __lumina.editHeader({ canvas: 'native' });
      window.__shown = []; window.luminaPresented = s => window.__shown.push(s); window.__facts = []; window.luminaFacts = f => window.__facts.push(f);
      lumina.canvasRect({ x: 300, y: 80, w: 900, h: 600, holes: [] });
      const r = lumina.preview(rel, 'ev:+0.10', 1800, 7);            // the page's first look for the photo
      const sync = r && typeof r.then === 'function' ? 'promise' : r;
      lumina.preview(rel, 'ev:+0.20', 1800, 8); lumina.preview(rel, 'ev:+0.30', 1800, 9);   // while the Mac is still entering
      return { sync, v: await r, st: lumina.edit.state() };
    }, rels[0]);
    await new Promise(r => setTimeout(r, 100));
    const ent = bridge.canvas.entered.slice(e0).filter(x => !x.leave), looks = bridge.canvas.looks.slice(k0);
    ok(first.sync === 'promise' && first.v === null && ent.length === 1 && ent[0].rel === rels[0] && ent[0].seq === 7 && ent[0].look === 'ev:+0.10 shp:40 prof:camera',
      'edit (native): a photo\'s first look goes with canvasEnter, with the page\'s seq; lumina.preview answers null', { first, ent });
    ok(looks.length === 1 && looks[0].seq === 9 && looks[0].look === 'ev:+0.30 shp:40 prof:camera' && looks[0].answered > a0,
      'edit (native): looks sent while the Mac enters the photo wait; the newest goes once it has', looks);
    bridge.canvas.enterMs = 0; bridge.canvas.refuse = 'not in an opened folder';
    const l0 = bridge.canvas.layouts.length, k1 = bridge.canvas.looks.length;
    const bad = await page.evaluate(async rel => {
      window.__shown = []; window.__facts = [];
      const v = await lumina.preview(rel, 'ev:+0.10', 1800, 11);
      const again = lumina.preview(rel, 'ev:+0.20', 1800, 12);
      await new Promise(r => setTimeout(r, 50));
      return { v, again, shown: window.__shown.slice(), text: lumina.edit.facts().text, seen: window.__facts[window.__facts.length - 1], visible: lumina.edit.state().visible };
    }, rels[1]);
    ok(bad.v === null && bad.again === null && bad.shown.join() === '11,12' && bad.visible === true && !bridge.canvas.layouts.slice(l0).some(l => l.visible === false) && bridge.canvas.looks.length === k1,
      'edit (native): a photo canvasEnter refuses is answered (no frame to wait for); the page is not told to draw its own preview and the canvas stays', bad);
    ok(/can't show [^ ]+ · not in an opened folder/.test(bad.text) && bad.seen && /not in an opened folder/.test(bad.seen.note || ''), 'edit (native): the facts line says why the photo is not on the canvas', bad);
    bridge.canvas.refuse = null;
    const good = await page.evaluate(async rel => { const v = await lumina.preview(rel, '', 1800, 13); return { v, text: lumina.edit.facts().text }; }, rels[2]);
    ok(good.v === null && !/can't show/.test(good.text) && bridge.canvas.entered[bridge.canvas.entered.length - 1].seq === 13, 'edit (native): the next photo enters as usual and the reason is gone', good);
    await page.evaluate(() => { lumina.edit.leave(); delete window.luminaPresented; delete window.luminaFacts; __lumina.editHeader({ canvas: 'image' }); });
    bridge.header = Object.assign({}, bridge.header, { canvas: 'image' });
    bridge.canvas.path = 'image'; }

  // Edit v22 through the page itself (not lumina.edit): it names a photo by its file name, so plumbing's
  // editShoot gives each photo its path; the chrome over the photo becomes holes; the RAW's as-shot
  // white balance reaches the page's photo.
  { const e0 = bridge.canvas.entered.length, l0 = bridge.canvas.layouts.length;
    await page.evaluate(() => __lumina.logic().setView('edit', true));
    await page.waitForTimeout(1500);
    const ent = bridge.canvas.entered.slice(e0).filter(x => !x.leave);
    const rels = await page.evaluate(() => __lumina.logic().real.map(p => (__lumina.logic().state.realInfo.name || '') + '/' + p.path.split('/').slice(1).join('/')));
    ok(ent.length >= 1 && rels.includes(ent[0].rel) && ent[0].model === 'ILCE-7M4', 'edit v22 (page): opening Edit enters the canvas with the photo\'s path in the folder', { ent: ent.slice(0, 1), rel: rels[0] });
    const pv = await page.evaluate(() => (window.luminaShoot ? window.luminaShoot().P : []).slice(0, 2).map(p => p.rel));
    ok(pv.length === 2 && pv.every(r => rels.includes(r)), 'edit v22 (page): luminaShoot photos carry rel', pv);
    const L = bridge.canvas.layouts.slice(l0).filter(x => x.visible), last = L[L.length - 1];
    const inside = h => h.x >= last.x && h.y >= last.y && h.x + h.w <= last.x + last.w && h.y + h.h <= last.y + last.h;
    ok(last && Array.isArray(last.holes) && last.holes.length >= 1 && last.holes.length <= 16 && last.holes.every(inside) && last.holes.every(h => h.w * h.h < 0.6 * last.w * last.h),
      'edit v22 (page): the chrome over the photo (the zoom pill) is sent as holes inside the rect, nothing full-size', last && last.holes);
    // A chip appearing without the rect changing sends the holes again.
    const n1 = bridge.canvas.layouts.length;
    await page.evaluate(() => { const d = document.createElement('div'); d.id = '__chip'; d.style.cssText = 'position:absolute;left:12px;top:12px;width:60px;height:24px'; document.querySelector('[data-lumina="canvas"]').appendChild(d); });
    await page.waitForTimeout(300);
    const L2 = bridge.canvas.layouts.slice(n1);
    ok(L2.length >= 1 && L2[L2.length - 1].visible && L2[L2.length - 1].holes.length === last.holes.length + 1, 'edit v22 (page): a chip that appears over the photo is sent as one more hole', L2.map(x => x.holes));
    await page.evaluate(() => document.getElementById('__chip').remove()); await page.waitForTimeout(300);
    // Crop's frame is inset under the full-size skip. It must not be a hole (that is the page's
    // black canvas). The dim is the frame's box-shadow, so the frame stays looked-through; the
    // thirds grid is a hairline and is a hole, so the line shows over the photo. The Ratio /
    // Straighten bar still is. A straighten and a zoom then have to reach the Mac with the page's
    // own angle, scale and box. Opened from the page's Crop control, then Cancel, so the intro
    // card and the zoom checks below stay as they were.
    { const nCrop = bridge.canvas.layouts.length;
      const opened = await page.evaluate(() => {
        const norm = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
        const btn = [...document.querySelectorAll('[role="button"]')].find(b => norm(b) === 'Crop');
        if (!btn) return false;
        btn.click();
        return true;
      });
      ok(opened, 'edit v22 (page): Crop is opened from the page\'s Crop control');
      await page.waitForFunction(() => !!document.querySelector('[data-lumina="canvas"] [data-frame]'), null, { timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(350);
      const crop = await page.evaluate(() => {
        const canvas = document.querySelector('[data-lumina="canvas"]');
        const frame = canvas && canvas.querySelector('[data-frame]');
        const box = el => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
        const norm = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
        const lines = frame ? [...frame.children].filter(el => !el.hasAttribute('data-h') && !el.hasAttribute('data-rot')).map(box) : [];
        const bars = [...(canvas ? canvas.querySelectorAll('div') : [])].filter(el => /Ratio/.test(norm(el)) && /Straighten/.test(norm(el)) && /Apply/.test(norm(el)));
        const barEl = bars.find(el => !bars.some(o => o !== el && el.contains(o))) || null;
        const degText = [...(canvas ? canvas.querySelectorAll('div') : [])].map(norm).find(t => /^-?\d+(?:\.\d+)?°(?: · .+)?$/.test(t) && !(barEl && norm(barEl).includes(t) && t.length > 12)) || '';
        const dialogs = [...document.querySelectorAll('[role="dialog"]')].map(box);
        return { frame: frame ? box(frame) : null, lines, bar: barEl ? box(barEl) : null, degText, dialogs, shadow: frame ? getComputedStyle(frame).boxShadow : '' };
      });
      const cropLast = bridge.canvas.layouts.slice(nCrop).filter(x => x.visible).pop();
      const holes = (cropLast && cropLast.holes) || [];
      const overlap = (h, b) => {
        if (!h || !b || !(b.w > 0) || !(b.h > 0)) return 0;
        const x0 = Math.max(h.x, b.x), y0 = Math.max(h.y, b.y);
        const x1 = Math.min(h.x + h.w, b.x + b.w), y1 = Math.min(h.y + h.h, b.y + b.h);
        return x1 > x0 && y1 > y0 ? (x1 - x0) * (y1 - y0) : 0;
      };
      // The hole is the element's box plus a 1 px pad, clipped to the canvas. The intro card
      // overlaps the frame and is a hole of its own; it is not the frame.
      const isBox = (h, b) => Math.abs(h.x - b.x) < 6 && Math.abs(h.y - b.y) < 6 && Math.abs(h.x + h.w - (b.x + b.w)) < 6 && Math.abs(h.y + h.h - (b.y + b.h)) < 6;
      const frameArea = crop.frame ? crop.frame.w * crop.frame.h : 0;
      // A dialog is a hole clipped to the canvas, so compare against the clipped box: a centred
      // card can reach past the canvas once the control column is wide.
      const clip = (d, c) => { if (!c || !(c.w > 0)) return d; const x = Math.max(d.x, c.x), y = Math.max(d.y, c.y); return { x, y, w: Math.min(d.x + d.w, c.x + c.w) - x, h: Math.min(d.y + d.h, c.y + c.h) - y }; };
      const isDialog = h => (crop.dialogs || []).some(d => isBox(h, d) || isBox(h, clip(d, cropLast)));
      const coversInterior = h => !isDialog(h) && crop.frame && overlap(h, crop.frame) > 0.7 * h.w * h.h && overlap(h, crop.frame) > 0.2 * frameArea;
      ok(!!(crop.frame && frameArea > 100 && cropLast && holes.length <= 16 && !holes.some(h => isBox(h, crop.frame)) && !holes.some(coversInterior)),
        'edit v22 (page): with Crop open, no hole covers the crop interior', { frame: crop.frame, holes });
      const grids = bridge.canvas.zooms.filter(z => z && Array.isArray(z.guides) && z.guides.some(g => g.k === 'grid'));
      const gridSent = grids.length ? grids[grids.length - 1].guides.filter(g => g.k === 'grid') : [];
      ok(crop.lines.length >= 4 && crop.lines.every(b => (b.w < 3 || b.h < 3) && !holes.some(h => isBox(h, b))) && gridSent.length >= 4 && /9999/.test(crop.shadow || '') && !holes.some(h => isBox(h, crop.frame)),
        'edit v22 (page): the crop grid is drawn on the photo, not cut out of it, and the frame (the dim) is not a hole', { lines: crop.lines.length, grid: gridSent.length, shadow: crop.shadow, holes });
      const canvasBox = cropLast && { x: cropLast.x, y: cropLast.y, w: cropLast.w, h: cropLast.h };
      ok(!!(crop.bar && canvasBox && overlap(crop.bar, canvasBox) > 0.5 * crop.bar.w * crop.bar.h && holes.some(h => isBox(h, crop.bar))),
        'edit v22 (page): the Ratio / Straighten bar stays a hole', { bar: crop.bar, holes });
      const badgeHole = h => h.w > h.h * 1.4 && h.h > 8 && h.h < 40 && h.w < 240;
      // v23 puts the live angle on the Straighten control (off the picture). A filled badge on the
      // photo is still not a hole. An empty degText means that badge is gone.
      ok(!holes.some(badgeHole),
        'edit v22 (page): the on-photo degree badge is not a hole', { degText: crop.degText, holes });
      // The page owns the gesture. Straighten is the image's rotate/scale (not the look, until
      // Apply); zoom is the same pinch the canvas already follows, and it has to keep the angle.
      const drive = (op, n) => page.evaluate(a => {
        const el = document.querySelector('[data-lumina="canvas"]');
        const k = Object.keys(el).find(x => x.startsWith('__reactFiber$'));
        let E = null;
        for (let f = el[k]; f && !E; f = f.return) if (f.stateNode && f.stateNode.logic && f.stateNode.logic.zoomTo) E = f.stateNode.logic;
        if (!E) return false;
        if (a.op === 'straighten') E.straighten(a.n); else E.zoomTo(a.n, null, null, false);
        return true;
      }, { op, n });
      const cropView = () => page.evaluate(() => {
        const canvas = document.querySelector('[data-lumina="canvas"]'), im = canvas.querySelector('[data-lumina-img]');
        const m = new DOMMatrix(getComputedStyle(im).transform);
        const c = canvas.getBoundingClientRect(), b = im.parentElement.getBoundingClientRect();
        const k = Object.keys(canvas).find(x => x.startsWith('__reactFiber$'));
        let E = null;
        for (let f = canvas[k]; f && !E; f = f.return) if (f.stateNode && f.stateNode.logic && f.stateNode.logic.zoomTo) E = f.stateNode.logic;
        return { ang: E && E.state.cd ? E.state.cd.ang : null, matrix: Math.atan2(m.b, m.a) * 180 / Math.PI, cover: Math.hypot(m.a, m.b),
          box: { x: (c.left - b.left) / b.width, y: (c.top - b.top) / b.height, w: c.width / b.width, h: c.height / b.height } };
      });
      const zCrop = bridge.canvas.zooms.length;
      ok(await drive('straighten', 45), 'edit v22 (page): straighten is the page\'s own control');
      await page.waitForTimeout(700);
      const spun = bridge.canvas.zooms[bridge.canvas.zooms.length - 1], pageSpin = await cropView();
      const axis = (spun && spun.guides || []).filter(g => g.k === 'axis');
      ok(bridge.canvas.zooms.length > zCrop && spun && Math.abs(pageSpin.ang - 45) < 0.05 && Math.abs(spun.ang - pageSpin.matrix) < 0.2 && Math.abs(spun.cover - pageSpin.cover) < 0.02
        && axis.length === 2 && axis.every(g => Math.abs(g.x1 - g.x0) > 20 && Math.abs(g.y1 - g.y0) > 20),
        'edit v22 (page): a straighten reaches the Mac with the page\'s angle and scale, and the dotted axis stays on the photo', { sent: spun && { ang: spun.ang, cover: spun.cover, axis }, page: pageSpin });
      ok(await drive('zoom', 2), 'edit v22 (page): zoom during crop is the page\'s own pinch');
      await page.waitForTimeout(700);
      const zoomed = bridge.canvas.zooms[bridge.canvas.zooms.length - 1], pageZoom = await cropView();
      ok(zoomed && Math.abs(zoomed.ang - pageZoom.matrix) < 0.2 && Math.abs(zoomed.cover - pageZoom.cover) < 0.02 && zoomed.w < spun.w
        && ['x', 'y', 'w', 'h'].every(k => Math.abs(zoomed[k] - pageZoom.box[k]) < 0.02),
        'edit v22 (page): a zoom during crop reaches the Mac with the page\'s box, still straightened', { sent: zoomed, page: pageZoom });
      await drive('zoom', 1);
      await page.waitForTimeout(200);
      // Apply, then open Crop again. The angle in the message is the page's straighten, once.
      // It is not added to the crop the look already has (that would be 90 here).
      const applied = await page.evaluate(() => {
        const el = document.querySelector('[data-lumina="canvas"]');
        const k = Object.keys(el).find(x => x.startsWith('__reactFiber$'));
        let E = null;
        for (let f = el[k]; f && !E; f = f.return) if (f.stateNode && f.stateNode.logic && f.stateNode.logic.cropApply) E = f.stateNode.logic;
        if (!E || !E.state.cd) return false;
        E.cropApply();
        return true;
      });
      ok(applied, 'edit v22 (page): Apply keeps this straighten');
      await page.waitForFunction(() => !document.querySelector('[data-lumina="canvas"] [data-frame]'), null, { timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(200);
      const reopened = await page.evaluate(() => {
        const norm = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
        const btn = [...document.querySelectorAll('[role="button"]')].find(b => norm(b) === 'Crop');
        if (btn) btn.click();
        return !!btn;
      });
      ok(reopened, 'edit v22 (page): Crop opens again on the applied straighten');
      await page.waitForFunction(() => !!document.querySelector('[data-lumina="canvas"] [data-frame]'), null, { timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(700);
      const again = bridge.canvas.zooms[bridge.canvas.zooms.length - 1], pageAgain = await cropView();
      ok(!!(again && pageAgain) && Math.abs(pageAgain.ang - 45) < 0.05 && Math.abs(again.ang - pageAgain.matrix) < 0.2 && Math.abs(again.ang - 90) > 5,
        'edit v22 (page): a second Crop sends the current straighten once, not stacked on the applied crop', { sent: again, page: pageAgain });
      ok(await drive('straighten', -45), 'edit v22 (page): straighten is moved back by the angle it has');
      await page.waitForTimeout(700);
      const zeroed = bridge.canvas.zooms[bridge.canvas.zooms.length - 1], pageZero = await cropView();
      ok(!!(zeroed && pageZero) && Math.abs(pageZero.ang) < 0.05 && zeroed.ang === 0,
        'edit v22 (page): the bridge sees angle 0 when the page\'s straighten is 0', { sent: zeroed, page: pageZero });
      // Native canvas: the page's picture is hidden so it is not a second copy under the grid.
      // The frame stays. The layout reply carries the bridge's canvas path, so that path has to
      // say native too or the next layout puts the page picture back. Restored before Cancel.
      const canvasPath = bridge.canvas.path;
      bridge.canvas.path = 'native';
      await page.evaluate(() => __lumina.editHeader({ canvas: 'native' }));
      await page.waitForFunction(() => document.documentElement.getAttribute('data-lumina-crop-hide') === '1' && !!document.querySelector('[data-lumina="canvas"] [data-frame]'), null, { timeout: 3000 }).catch(() => {});
      const hidden = await page.evaluate(() => {
        const im = document.querySelector('[data-lumina="canvas"] [data-lumina-img]');
        const frame = document.querySelector('[data-lumina="canvas"] [data-frame]');
        return { hide: document.documentElement.getAttribute('data-lumina-crop-hide'), visibility: im ? getComputedStyle(im).visibility : null, frame: !!frame };
      });
      ok(hidden.hide === '1' && hidden.visibility === 'hidden' && hidden.frame, 'edit v22 (page): on the native canvas, Crop hides the page picture and keeps the frame', hidden);
      bridge.canvas.path = canvasPath;
      await page.evaluate(() => __lumina.editHeader({ canvas: 'image' }));
      await page.waitForFunction(() => {
        const im = document.querySelector('[data-lumina="canvas"] [data-lumina-img]');
        return !document.documentElement.hasAttribute('data-lumina-crop-hide') && im && getComputedStyle(im).visibility === 'visible';
      }, null, { timeout: 3000 }).catch(() => {});
      const shown = await page.evaluate(() => {
        const im = document.querySelector('[data-lumina="canvas"] [data-lumina-img]');
        return { hide: document.documentElement.getAttribute('data-lumina-crop-hide'), visibility: im ? getComputedStyle(im).visibility : null };
      });
      ok(shown.hide == null && shown.visibility === 'visible', 'edit v22 (page): leaving the native canvas shows the page picture again', shown);
      await page.evaluate(() => {
        const norm = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
        const cancel = [...document.querySelectorAll('[data-lumina="canvas"] [role="button"]')].find(b => norm(b).startsWith('Cancel'));
        if (cancel) cancel.click();
      });
      await page.waitForFunction(() => !document.querySelector('[data-lumina="canvas"] [data-frame]'), null, { timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(200); }
    // As-shot white balance from the canvas (the base landed): the page's photo starts there.
    const shot = await page.evaluate(rel => {
      __lumina.editHeader({ asShot: { kelvin: 4321, tint: 7 }, asShotRel: rel });
      const el = document.querySelector('[data-lumina="canvas"]'), k = Object.keys(el).find(x => x.startsWith('__reactFiber$'));
      let E = null; for (let f = el[k]; f && !E; f = f.return) if (f.stateNode && f.stateNode.logic && f.stateNode.logic.nbInfo) E = f.stateNode.logic;
      const p = Object.values(E.data.byId).find(q => q.rel === rel), q = window.luminaShoot().P.find(x => x.rel === rel);
      return { page: p && [p.wbShot, p.tintShot], shoot: q && [q.wbShot, q.tintShot], def: p && E.def('wb', p) };
    }, ent[0] && ent[0].rel);
    ok(shot.page && shot.page[0] === 4321 && shot.page[1] === 7 && shot.shoot[0] === 4321 && shot.def === 4321, 'edit v22 (page): the RAW\'s as-shot white balance becomes the photo\'s wbShot / tintShot (Edit and later opens)', shot);
    await page.evaluate(() => __lumina.editHeader({ asShot: { kelvin: 'x', tint: 1 }, asShotRel: 'nope' }));
    // The page's own zoom (pinch, the zoom pill): the part of the photo in the canvas box reaches the Mac
    // at every zoom, as fractions of the photo's box; none at fit. Edit v22's lumina.roi (image px, above
    // 1.2× only) does not place the picture.
    { const zoomTo = z => page.evaluate(z => {
        const el = document.querySelector('[data-lumina="canvas"]'), k = Object.keys(el).find(x => x.startsWith('__reactFiber$'));
        let E = null; for (let f = el[k]; f && !E; f = f.return) if (f.stateNode && f.stateNode.logic && f.stateNode.logic.nbInfo) E = f.stateNode.logic;
        E.zoomTo(z, null, null, false);
      }, z);
      const box = () => page.evaluate(() => { const c = document.querySelector('[data-lumina="canvas"]').getBoundingClientRect(), b = document.querySelector('[data-lumina="canvas"] [data-lumina-img]').parentElement.getBoundingClientRect(); return { x: (c.left - b.left) / b.width, y: (c.top - b.top) / b.height, w: c.width / b.width, h: c.height / b.height }; });
      const near = (a, b) => !!a && !!b && ['x', 'y', 'w', 'h'].every(k => Math.abs(a[k] - b[k]) < 0.01);
      const z0 = bridge.canvas.zooms.length, lp0 = bridge.canvas.loupes.length;
      await zoomTo(3); await page.waitForTimeout(700);
      const in3 = bridge.canvas.zooms[bridge.canvas.zooms.length - 1], b3 = await box();
      ok(bridge.canvas.zooms.length > z0 && in3 && in3.w < 0.6 && in3.h < 0.6 && near(in3, b3), 'edit v22 (page): zoomed in, the canvas box as a part of the photo reaches the Mac (canvasZoom)', { sent: in3, page: b3 });
      { const R = bridge.canvas.zoomRests.slice(z0);
        ok(R.length >= 2 && R[0] === false && R[R.length - 1] === true && R.filter(Boolean).length === 1, 'edit v22 (page): a moving zoom is followed, then the Mac is told once that it rests (its full-quality render)', R); }
      const lp = bridge.canvas.loupes.slice(lp0).filter(l => l.on), st =await page.evaluate(() => lumina.edit.state());
      ok(lp.length === 1 && near(lp[0].roi, in3) && near(st.zoom, in3), 'edit v22 (page): once the zoom rests, the same region goes to RAW 9, once, in fractions (not the page\'s image px)', { loupes: bridge.canvas.loupes.slice(lp0), zoom: st.zoom });
      await zoomTo(1.1); await page.waitForTimeout(500);
      const in11 = bridge.canvas.zooms[bridge.canvas.zooms.length - 1];
      ok(in11 && near(in11, await box()) && in11.w > 0.5, 'edit v22 (page): between fit and 1.2× the canvas follows too', in11);
      await zoomTo(0.5); await page.waitForTimeout(500);
      const out = bridge.canvas.zooms[bridge.canvas.zooms.length - 1];
      ok(out && out.w > 1 && out.h > 1 && out.x < 0 && out.y < 0 && near(out, await box()), 'edit v22 (page): zoomed out, the region reaches beyond the photo', out);
      await zoomTo(1); await page.waitForTimeout(500);
      ok(bridge.canvas.zooms[bridge.canvas.zooms.length - 1] === null && (await page.evaluate(() => lumina.edit.state().zoom)) === null, 'edit v22 (page): back at fit, no region (the Mac fits the photo)', bridge.canvas.zooms.slice(-2)); }
    const n2 = bridge.canvas.layouts.length;
    await page.evaluate(() => __lumina.logic().setView('cull')); await page.waitForTimeout(500);
    const L3 = bridge.canvas.layouts.slice(n2);
    ok(L3.length >= 1 && L3[L3.length - 1].visible === false, 'edit v22 (page): leaving Edit hides the canvas', L3); }

  // Save → sidecars INTO the folder
  const before2 = fs.readFileSync(path.join(shoot, 'DSC01002.xmp'), 'utf8');
  await page.evaluate(() => __lumina.command('stepSave')); await page.waitForTimeout(300);
  ok((await S(page)).view === 'export', 'save: ⌘4 via luminaCommand');
  await page.waitForTimeout(900);            // the page ignores ⌘⏎ for 800 ms after a step change
  // Before a save (minimal Save, 2026-11-30; 2026-12-01: the photos to be saved fill the screen, dim, from the first
  // frame; JPEGs ask where by default; the sidecar preview is gone): the count, one line with where the files go, the
  // Save button, the word Options and the strip. Save to · Photos · Then, the passes and Storage are inside Options;
  // History shows only once there is a save.
  const saveLook = () => page.evaluate(() => {
    const q = s => document.querySelector(s), vis = s => { const e = q(s); return !!e && e.getBoundingClientRect().height > 0; }, tx = s => { const e = q(s); return e ? e.textContent.trim() : null; };
    const box = s => { const e = q(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 100) / 100); };
    const tiles = [...document.querySelectorAll('[data-lumina="strip-tile"]')];
    return { head: vis('[data-lumina="handoff-bar"]'), dest: tx('[data-lumina="save-dest"]'), primary: tx('[data-lumina="handoff-primary"]'), options: tx('[data-lumina="options-fold"]'), history: tx('[data-lumina="history-fold"]'),
      settings: vis('[data-lumina="handoff-settings"]'), scope: vis('[data-lumina="ho-scope-picks"]'), sw: vis('[data-lumina="ho-jpg"]'), preview: vis('[data-lumina="handoff-preview"]'), passes: vis('[data-lumina="passes"]'), storage: vis('[data-lumina="handoff-storage"]'),
      saved: vis('[data-lumina="handoff-saved"]'), what: !!q('[data-lumina="save-what"]'), secondary: !!q('[data-lumina="handoff-secondary"]'), strip: box('[data-lumina="save-strip"]'), result: box('[data-lumina="handoff-result"]'), actions: (e => e ? [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight] : null)(q('[data-lumina="result-actions"]')),   /* its place in the layout: it settles in with a 6 px transform, which moves nothing else */
      tiles: tiles.map(t => t.getAttribute('data-landed')), shown: tiles.map(t => +getComputedStyle(t.firstElementChild.firstElementChild).opacity), stars: tiles.map(t => t.querySelector('[data-lumina="strip-stars"]').textContent),
      line: tx('[data-lumina="result-line"]'), btnsOn: (q('[data-lumina="result-actions"]') || { getAttribute: () => null }).getAttribute('data-on'), btnsOp: q('[data-lumina="result-actions"]') ? +getComputedStyle(q('[data-lumina="result-actions"]')).opacity : null,
      amber: [...document.querySelectorAll('[data-screen-label="2 Handoff"] [role=button]')].filter(b => getComputedStyle(b).backgroundColor === 'rgb(255, 210, 122)' && b.getBoundingClientRect().height > 0 && +getComputedStyle(b.parentElement).opacity > 0).map(b => b.getAttribute('data-lumina')) };
  });
  const sv0 = await saveLook();
  ok(sv0.head && sv0.dest === '→ asks where' && sv0.primary === '⌘⏎Save ' + keptN + ' finished photos' && sv0.options === 'Options' && sv0.history === null && !sv0.settings && !sv0.scope && !sv0.sw && !sv0.preview && !sv0.passes && !sv0.storage && !sv0.saved && !sv0.what && !sv0.secondary && !!sv0.strip && sv0.tiles.length === keptN && sv0.tiles.every(v => v === '0') && sv0.shown.every(v => v === 0.32) && JSON.stringify(sv0.amber) === '["handoff-primary"]',
    'save: before a save only the count, "→ asks where", the amber Save button, the word Options and the photos to be saved, dim, show (no History with no saves)', sv0);
  await page.click('[data-lumina="options-fold"]'); await page.waitForTimeout(500);
  const sv1 = await saveLook();
  ok(sv1.settings && sv1.scope && sv1.sw && !sv1.preview && !(await page.$('[data-lumina="ho-scope-maybes"]')) && !(await page.$('[data-lumina="ho-clr"]')) && sv1.passes && sv1.storage && !!(await page.$('[data-lumina="dest-choose"]')), 'save: Options opens Save to, Photos (Picks or Everything), Then (no Clear working files), the passes and Storage; no sidecar preview', sv1);
  await page.click('[data-lumina="ho-scope-all"]'); await page.waitForTimeout(150);
  const scAll = await page.evaluate(() => __lumina.logic().hoOpt('scope', 'picks'));
  await page.click('[data-lumina="ho-scope-picks"]'); await page.waitForTimeout(150);
  ok(scAll === 'all' && await page.evaluate(() => __lumina.logic().hoOpt('scope', 'picks') === 'picks'), 'save: inside Options the Photos choice still sets which photos are saved', scAll);
  await page.click('[data-lumina="options-fold"]'); await page.waitForTimeout(300);
  ok(!(await saveLook()).settings, 'save: Options folds away again');
  // The save materializes: the strip is there at once at its final size, one tile per photo; a photo shows when the Mac
  // reports its JPEG written (exportProgress, item by item, in order). The stand-in stops after item 1 of N.
  let goOn; bridge.exportStep = i => i === 1 ? new Promise(r => { goOn = r; }) : Promise.resolve();
  await page.evaluate(() => __lumina.command('save'));
  // v8's Save guard: rows not looked at this pass arm ⌘⏎ once; the second ⌘⏎ saves.
  if (await page.evaluate(() => __lumina.logic().state.armed === 'save')) await page.evaluate(() => __lumina.command('save'));
  await page.waitForFunction(() => !!document.querySelector('[data-lumina="save-strip"]'), null, { timeout: 5000 }).catch(() => {});
  const svA = await saveLook();
  await page.waitForFunction(() => { const r = __lumina.logic().state.ex.run; return r && r.got === 1; }, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
  const svB = await saveLook();
  ok(keptN >= 2 && svA.tiles.length === keptN && svB.tiles.length === keptN && JSON.stringify(svB.tiles) === JSON.stringify(['1'].concat(Array(keptN - 1).fill('0'))) && svB.shown[0] === 1 && svB.shown.slice(1).every(v => v === 0.32) && svB.line === '1 of ' + keptN && svB.btnsOn === '0' && svB.btnsOp === 0,
    'save: with item 1 of N reported, exactly the first photo shows; the rest are placeholders, the line counts "1 of N", the buttons wait', svB);
  bridge.exportStep = null; if (goOn) goOn();
  await page.waitForFunction(() => { const r = __lumina.logic().state.ex; return r && r.result; }, null, { timeout: 5000 }).catch(() => {});
  const res = await page.evaluate(() => __lumina.logic().state.ex.result);
  ok(res && res.t.startsWith(keptN + ' saved · ' + keptN + ' JPEGs') && !res.bad, 'save: the finished JPEGs are written unless switched off: "N saved · N JPEGs"', res);
  await page.waitForTimeout(700);
  const svC = await saveLook();
  ok(svC.tiles.length === keptN && svC.tiles.every(v => v === '1') && svC.shown.every(v => v === 1) && svC.stars.every(v => v === '★'.repeat(3)) && new RegExp('^' + keptN + ' saved · .*/JPEG$').test(svC.line || '') && svC.btnsOn === '1' && svC.btnsOp === 1,
    'save: done, every photo shows with its stars; the line says "N saved · <folder>/JPEG" and the two buttons are in', svC);
  ok(svA.strip && JSON.stringify(sv0.strip) === JSON.stringify(svA.strip) && JSON.stringify(svA.strip) === JSON.stringify(svB.strip) && JSON.stringify(svB.strip) === JSON.stringify(svC.strip) && JSON.stringify(svA.actions) === JSON.stringify(svC.actions) && JSON.stringify(svA.result) === JSON.stringify(svC.result),
    'save: the strip, the buttons\' place and the whole result keep one bounding box from the first frame to done', [svA.strip, svB.strip, svC.strip, svA.actions, svC.actions, svA.result, svC.result]);
  ok(JSON.stringify(svC.amber) === '["result-lr"]' && svC.primary === '⌘⏎Save again', 'save: after a save the one amber thing is Open in Lightroom; the header button says "Save again", quiet', [svC.amber, svC.primary]);
  // One result, not a list: the saved entries (JPEG and Sidecars) sit under the word History, closed; inside it the
  // entries just saved are open, the rating files as a review: one row per photo, its stars.
  ok(svC.history === 'History' && !svC.saved && !svC.settings, 'save: History appears with the first save, closed; the options stay folded', svC);
  await page.click('[data-lumina="history-fold"]'); await page.waitForTimeout(500);
  const svRev = await page.evaluate(() => {
    const l = __lumina.logic(), q = s => document.querySelector(s), sv = q('[data-lumina="handoff-saved"]'), op = q('[data-lumina="options-fold"]'), rs = q('[data-lumina="handoff-result"]');
    const x = q('[data-lumina="saved-row"][data-kind="xmp"]'), first = q('[data-lumina="saved-row"]');
    return { tree: !!q('[data-lumina="ho-tree"]') || !!q('[data-lumina="handoff-files"]') || !!q('[data-lumina="ho-find"]'),
      order: !!(rs && sv && op) && !!(op.compareDocumentPosition(rs) & 4) && !!(rs.compareDocumentPosition(sv) & 4),
      kinds: [...document.querySelectorAll('[data-lumina="saved-row"]')].map(r => r.getAttribute('data-kind')), step: (q('[data-lumina="saved-step"]') || {}).textContent || '',
      entryBtns: first ? [...first.querySelectorAll('[role=button][data-lumina^="sv-"]')].map(b => b.getAttribute('data-lumina')) : [],
      newestOpen: !!first && first.querySelector('[data-lumina="saved-fold"]').getAttribute('aria-expanded') === 'true',
      xOpen: !!x && x.querySelector('[data-lumina="saved-fold"]').getAttribute('aria-expanded') === 'true', xmpText: !!q('[data-lumina="saved-xmp"]'),
      rows: x ? [...x.querySelectorAll('[data-lumina="review-row"]')].map(r => [r.querySelector('[data-lumina="review-stars"]').textContent, r.querySelector('[data-lumina="review-file"]').textContent]) : [],
      want: l.state.ex.result.ids.map(id => ['★'.repeat(l.hoRate(id).r), l.data.byId[id].file.replace(/\.[^.]+$/, '') + '.xmp']),
      btns: [...document.querySelectorAll('[data-lumina="result-actions"] [role=button]')].map(b => b.getAttribute('data-lumina')) };
  });
  ok(!svRev.tree && svRev.order && JSON.stringify(svRev.kinds) === '["jpeg","xmp"]' && /Lightroom Classic/.test(svRev.step) && JSON.stringify(svRev.entryBtns) === JSON.stringify(['sv-finder', 'sv-lr', 'sv-trash']),
    'save: no file browser; History, under the result, holds the JPEG and the Sidecars entries with their buttons and Lightroom\'s steps', svRev);
  ok(svRev.newestOpen && svRev.xOpen && !svRev.xmpText && svRev.rows.length === keptN && JSON.stringify(svRev.rows) === JSON.stringify(svRev.want), 'save: the entries just saved are open; the rating files show one review row per photo with its stars and sidecar name, the XMP text folded', svRev);
  { const rv0 = bridge.revealed.length, lr0 = (bridge.lightroom || []).length, fr0 = bridge.calls.filter(c => c === 'filesReveal').length;
    await page.evaluate(() => document.querySelector('[data-lumina="saved-row"][data-kind="xmp"] [data-lumina="sv-finder"]').click()); await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelector('[data-lumina="saved-row"][data-kind="xmp"] [data-lumina="sv-lr"]').click()); await page.waitForTimeout(200);
    ok(bridge.calls.filter(c => c === 'filesReveal').length === fr0 + 1 && (bridge.lightroom || []).length === lr0 + 1 && JSON.stringify(bridge.lightroom[lr0]) === JSON.stringify([shoot]), 'save: inside History an entry\'s Show in Finder and Open in Lightroom still call the Mac (filesReveal, filesOpenInLightroom)', [bridge.calls.filter(c => /^files/.test(c)).slice(-4), bridge.lightroom]);
    bridge.revealed.length = rv0; bridge.lightroom.length = lr0; }
  await page.click('[data-lumina="history-fold"]'); await page.waitForTimeout(300);
  ok(JSON.stringify(svRev.btns) === JSON.stringify(['result-finder', 'result-lr']), 'save: the result offers Show in Finder, then Open in Lightroom', svRev.btns);
  await page.evaluate(() => document.querySelector('[data-lumina="result-lr"]').click());
  await page.waitForTimeout(300);
  ok(bridge.lightroom && bridge.lightroom.length === 1 && JSON.stringify(bridge.lightroom[0]) === JSON.stringify([shoot]), 'save: Open in Lightroom hands the Mac the folder the rating files are in (filesOpenInLightroom)', bridge.lightroom);
  const revealedN = bridge.revealed.length; await page.evaluate(() => document.querySelector('[data-lumina="result-finder"]').click()); await page.waitForTimeout(200);
  ok(bridge.revealed.length === revealedN + 1 && bridge.revealed[revealedN] === shoot, 'save: Show in Finder reveals where the save went', bridge.revealed.slice(revealedN));
  bridge.revealed.length = revealedN;   // the ⌘R check below counts from here
  bridge.lightroomAnswer = { ok: true, app: 'Adobe Lightroom', side: 'lumina', note: 'Lightroom is open. To place it beside Lumina, allow Lumina in Accessibility.' };
  await page.evaluate(() => __lumina.logic().hoOpenLr(['/x'])); await page.waitForTimeout(200); bridge.lightroomAnswer = null;
  ok(await page.evaluate(() => { const e = document.querySelector('[data-lumina="ho-say"]'); return !!e && /allow Lumina in Accessibility/.test(e.textContent); }), 'save: a note from the Mac about placing Lightroom is shown on the page');
  ok(!bridge.calls.some(c => /^files(DirList|DirSearch|DirMake|DirRename|CopyInto|PlaceAdd|PlaceRemove)$/.test(c)), 'save: the page asks the Mac for no folder listing, search, new folder, rename or copy', bridge.calls.filter(c => /^files/.test(c)));
  // The sidecar checks below are about the rating files: finished JPEGs off for them (the choice is remembered).
  await page.evaluate(() => __lumina.logic().hoPref({ jpg: false }));
  const xmps = fs.readdirSync(shoot).filter(f => /\.xmp$/.test(f));
  ok(xmps.length >= keptN, 'save: sidecars written next to the RAWs', xmps);
  const kept1 = Object.keys(saved.marks)[0].replace(/\.ARW$/, '.xmp');
  ok(fs.existsSync(path.join(shoot, kept1)) && /Rating="3"|<xmp:Rating>3</.test(fs.readFileSync(path.join(shoot, kept1), 'utf8')), 'save: sidecar rated 3★', kept1);
  if (Object.keys(saved.marks).includes('DSC01002.ARW')) ok(fs.readFileSync(path.join(shoot, 'DSC01002.xmp.lumina-bak'), 'utf8') === before2, 'save: .lumina-bak keeps the old sidecar');
  ok(res && res.where === shoot, 'save: where = the shoot folder path', res && res.where);
  ok((await page.evaluate(() => __lumina.unsaved())) === 0, 'quit: nothing unsaved after Save');
  await page.evaluate(() => __lumina.command('finder')); await page.waitForTimeout(100);
  ok(bridge.revealed.length === 1, 'save: ⌘R reveals', bridge.revealed);

  // Select-in culling: a row marked done, a row's order and the target ride the session by path, saved on the next tick.
  const cullWant = await page.evaluate(() => { const l = __lumina.logic(), B = l.data.byId, r = l.data.R.find(r => r.ids.length >= 2), k = r.ids[0], ids = r.ids.slice().reverse();
    l.setState({ done: { [k]: true }, ord: { [k]: { by: 'sharp', ids } }, aim: 7 }); return { key: B[k].file, ids: ids.map(i => B[i].file) }; });
  await page.waitForTimeout(500);
  const savedCull = bridge.sessions[sid] && JSON.parse(bridge.sessions[sid]);
  const endsWith = (k, f) => k === f || k.endsWith('/' + f);
  ok(savedCull && savedCull.aim === 7 && Object.keys(savedCull.done || {}).length === 1 && endsWith(Object.keys(savedCull.done)[0], cullWant.key), 'session: row done and target saved by path within 500 ms', savedCull && { aim: savedCull.aim, done: savedCull.done });
  ok(savedCull && Object.values(savedCull.ord || {}).length === 1 && Object.values(savedCull.ord)[0].by === 'sharp' && Object.values(savedCull.ord)[0].ids.every((k, i) => endsWith(k, cullWant.ids[i])), 'session: a row\'s order saved as paths', savedCull && savedCull.ord);
  // Reopen: session restored by path
  const marksBefore = (await S(page)).marks;
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);
  ok((await S(page)).view === 'import', 'close shoot: back to Open');
  const recents = await page.evaluate(() => __lumina.logic().recents());
  ok(recents.length === 1 && recents[0].id && recents[0].kp === keptN, 'recents: the shoot, with keepers', recents);
  await page.evaluate(() => __lumina.logic().libOpen(__lumina.logic().recents()[0]));
  await loaded(page); await page.waitForTimeout(300);
  s = await S(page);
  ok(JSON.stringify(Object.keys(s.marks).sort()) === JSON.stringify(Object.keys(marksBefore).sort()), 'reopen: marks restored', { now: s.marks, before: marksBefore });
  ok((await page.evaluate(() => __lumina.unsaved())) === 0, 'reopen: saved keepers remembered');
  const cullBack = await page.evaluate(() => { const l = __lumina.logic(), B = l.data.byId, s = l.state, f = id => B[id] && B[id].file; return { aim: s.aim, done: Object.keys(s.done || {}).map(f), ord: Object.entries(s.ord || {}).map(([k, v]) => ({ key: f(k), by: v.by, ids: v.ids.map(f) })) }; });
  ok(cullBack.aim === 7 && cullBack.done.length === 1 && cullBack.done[0] === cullWant.key && cullBack.ord.length === 1 && cullBack.ord[0].key === cullWant.key && cullBack.ord[0].by === 'sharp' && JSON.stringify(cullBack.ord[0].ids) === JSON.stringify(cullWant.ids), 'reopen: row done, row order and target restored', { cullBack, cullWant });
  await page.evaluate(() => __lumina.logic().setState({ done: {}, ord: {}, aim: 0 }));

  // Card removed mid-read, then back
  bridge.gone.add('2026-09-01');
  await page.evaluate(() => __lumina.cardGone(['2026-09-01'], true)); await page.waitForTimeout(100);
  ok(await page.evaluate(() => __lumina.logic().state.gone === true), 'card: luminaCardGone(true) on pull');
  bridge.gone.clear();
  await page.evaluate(() => __lumina.cardBack()); await page.waitForTimeout(100);
  ok(await page.evaluate(() => __lumina.logic().state.gone === false), 'card: luminaCardGone(false) on remount');

  // readingCard: Save refuses on a card
  await page.evaluate(() => { window.lumina.card = { name: 'Untitled', photos: 12 }; window.lumina.readingCard = true; });
  ok(await page.evaluate(() => __lumina.logic().onCard()), 'card: page sees onCard() from lumina.readingCard');
  await page.evaluate(() => { window.lumina.card = null; window.lumina.readingCard = false; });

  // Access denied
  const locked = path.join(tmp, 'Locked'); fs.mkdirSync(locked, { recursive: true });
  bridge.denied = locked; bridge.pending = locked; await page.evaluate(() => __lumina.openFolder()); await page.waitForTimeout(200);
  ok(await page.evaluate(() => { const a = __lumina.logic().state.acc; return !!a && a.what === 'Locked'; }), 'access: luminaAccess(true, name) on denial');
  bridge.denied = null;
  await page.evaluate(() => __lumina.logic().accRetry()); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !__lumina.logic().state.acc), 'access: checkAccess → banner cleared');

  // Moving and keeping while a folder is still being read: nothing jumps when the read ends, and on a
  // reopen the decisions made during the read are kept alongside the saved ones.
  const slow = path.join(tmp, '2026-09-02');
  makeBigShoot(slow, jpegs, 160);
  const during = async (label, moves) => {
    // A previous step (Save, Edit) would be where this folder reopens. This check is the read itself.
    await page.evaluate(() => __lumina.logic().setState({ lastView: null }));
    bridge.delayMs = 25; bridge.pending = slow; await page.evaluate(() => __lumina.openFolder());
    await page.waitForFunction(() => { const l = __lumina.logic(); return l.state.view === 'cull' && l.state.realLoad && l.real && l.real.length >= 48; }, null, { timeout: 30000 });
    for (const k of moves) { await key(page, k); await page.waitForTimeout(120); }
    await key(page, 'p'); await page.waitForTimeout(150);
    const mid = await page.evaluate(() => { const l = __lumina.logic(), p = l.data.byId[l.state.cur], el = l.scrollRef.current;
      return { cur: p && p.path, kept: l.kept().map(id => l.data.byId[id].path), still: !!l.state.realLoad, top: el.scrollTop }; });
    await loaded(page); await page.waitForTimeout(600);
    const end = await page.evaluate(() => { const l = __lumina.logic(), p = l.data.byId[l.state.cur], el = l.scrollRef.current;
      return { cur: p && p.path, kept: l.kept().map(id => l.data.byId[id].path), top: el.scrollTop, n: l.real.length }; });
    bridge.delayMs = 0;
    ok(mid.still && mid.kept.length === 1, label + ': kept a photo while the folder was still being read', mid);
    ok(end.n === 160 && end.cur === mid.cur, label + ': the read ends on the reader\'s photo, not the first', { mid, end });
    ok(Math.abs(end.top - mid.top) < 400, label + ': no scroll jump when the read ends', { mid: mid.top, end: end.top });
    return { mid, end };
  };
  const first = await during('during read', ['ArrowDown', 'ArrowDown', 'ArrowRight']);
  ok(first.end.kept.length === 1, 'during read: the keep survives the end of the read', first.end.kept);
  await page.waitForTimeout(2300);            // autosave
  const saved2 = bridge.sessions['id-2026-09-02'] && JSON.parse(bridge.sessions['id-2026-09-02']);
  ok(saved2 && Object.keys(saved2.marks).length === 1, 'during read: the keep made while reading is saved', saved2 && saved2.marks);
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);
  const again = await during('reopen during read', ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight']);
  ok(again.end.kept.length === 2 && again.end.kept.includes(first.end.kept[0]), 'reopen during read: the saved keep and the new one both kept', { first: first.end.kept, again: again.end.kept });
  // Edit was the last step used, then another folder is opened: its rows show in Pick while it is read,
  // and the read ending does not move the reader to Edit.
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);
  await page.evaluate(() => __lumina.logic().setState({ lastView: 'edit' }));
  bridge.delayMs = 25; bridge.pending = slow; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.state.view === 'cull' && l.state.realLoad && l.real && l.real.length >= 48; }, null, { timeout: 30000 });
  await key(page, 'ArrowDown'); await page.waitForTimeout(120);
  const sameMid = await page.evaluate(() => { const l = __lumina.logic(); return { view: l.state.view, cur: l.data.byId[l.state.cur].path }; });
  await loaded(page); await page.waitForTimeout(600);
  const sameEnd = await page.evaluate(() => { const l = __lumina.logic(); return { view: l.state.view, cur: l.data.byId[l.state.cur].path }; });
  bridge.delayMs = 0;
  ok(sameMid.view === 'cull' && sameEnd.view === 'cull' && sameEnd.cur === sameMid.cur, 'during read: the read ends on the screen and photo the reader is on, whatever step was used last', { sameMid, sameEnd });
  await page.evaluate(() => __lumina.logic().setView('edit', true)); await page.waitForTimeout(300);
  const sameEdit = await page.evaluate(() => { const l = __lumina.logic(), s = l.editShoot(), B = l.data.byId; return { start: B[l._editStart] && B[l._editStart].path, cur: B[l.state.cur].path }; });
  ok(sameEdit.start === sameEnd.cur, 'after the read: Edit opens on the photo Pick was on', sameEdit);
  await page.evaluate(() => __lumina.logic().setView('cull', true));
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);
  // Edit opened while the folder is still being read: the photo's path includes the folder
  // (realInfo arrives only when the read ends), and finishing the read does not send you back to Pick.
  // Its own folder, so it does not rewrite the session the reopen above just checked.
  const earlyDir = path.join(tmp, '2026-09-03');
  makeBigShoot(earlyDir, jpegs, 80);
  await page.evaluate(() => __lumina.logic().setState({ lastView: null }));
  bridge.delayMs = 25; bridge.pending = earlyDir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.state.view === 'edit' || (l.state.view === 'cull' && l.state.realLoad && l.real && l.real.length >= 48); }, null, { timeout: 30000 });
  await page.evaluate(() => __lumina.logic().setView('edit'));
  const early = await page.evaluate(() => { const l = __lumina.logic(), s = l.editShoot(); return { rel: s && s.P && s.P[0] && s.P[0].rel, view: l.state.view }; });
  await loaded(page);
  const landed = await page.evaluate(() => __lumina.logic().state.view);
  bridge.delayMs = 0;
  ok(/^2026-09-03\//.test(early.rel || ''), 'during read: Edit names the folder before the read ends', early);
  ok(landed === 'edit', 'during read: finishing the read stays in Edit', { early, landed });
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);

  // Scrolling while a folder is read, and keys typed fast. The page's own scroll handler still runs
  // under plumbing's lead (the time axis follows the scroll); the grid is never rebuilt under a moving
  // scroll; tiles that scrolled in keep the page's fade for later changes; a menu shortcut runs after
  // the keys still queued.
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);
  await page.evaluate(() => __lumina.logic().setState({ lastView: null }));
  bridge.delayMs = 120; bridge.pending = slow; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.state.view === 'cull' && l.state.realLoad && l.real && l.real.length >= 48; }, null, { timeout: 60000 });
  const SCROLL = async ([frames, dy]) => {
    const l = __lumina.logic(), el = l.scrollRef.current; let data = l.data, under = 0, axOff = 0, axN = 0, moved = -1e9, top = el.scrollTop;
    for (let i = 0; i < frames; i++) {
      el.scrollTop += dy; await new Promise(r => requestAnimationFrame(r));
      const now = performance.now(); if (el.scrollTop !== top) { top = el.scrollTop; moved = now; }
      if (l.data !== data) { data = l.data; if (l.state.realLoad && now - moved < 400) under++; }
      const ax = l.axInRef && l.axInRef.current; if (ax) { axN++; const m = /translate3d\(0(?:px)?,\s*(-?[\d.]+)px/.exec(ax.style.transform || ''); if (!m || Math.abs(+m[1] + el.scrollTop) > 1) axOff++; }
    }
    return { under, axOff, axN, reading: !!l.state.realLoad };
  };
  const sr = await page.evaluate(SCROLL, [150, 4]);
  ok(sr.reading, 'scroll during read: the folder was still being read', sr);
  ok(sr.under === 0, 'scroll during read: the grid is not rebuilt under a moving scroll', sr);
  ok(sr.axN > 0 && sr.axOff === 0, 'scroll during read: the time axis follows the scroll every frame', sr);
  bridge.delayMs = 0; await loaded(page); await page.waitForTimeout(600);
  await page.evaluate(() => { __lumina.logic().scrollRef.current.scrollTop = 0; }); await page.waitForTimeout(400);
  const sa = await page.evaluate(SCROLL, [40, 90]);
  ok(sa.axN > 0 && sa.axOff === 0, 'scroll: the time axis follows the scroll every frame', sa);
  await page.waitForTimeout(800);
  const fades = await page.evaluate(() => { const im = Array.from(__lumina.logic().scrollRef.current.querySelectorAll('img')); return { n: im.length, none: im.filter(i => i.style.transition === 'none').length }; });
  ok(fades.n > 0 && fades.none === 0, 'scroll: tiles that scrolled in keep the page\'s fade (brightness, opacity) once shown', fades);
  const order = await page.evaluate(async () => {
    const l = __lumina.logic(); l.setState({ marks: {}, undo: [], cur: l.data.order[0] }); await new Promise(r => setTimeout(r, 300));
    const d = (key, code) => dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true })), a = l.state.cur;
    d('p', 'KeyP'); d('ArrowRight', 'ArrowRight'); d('ArrowRight', 'ArrowRight'); d('p', 'KeyP');
    const queued = (l._kq || []).length; __lumina.command('undo'); await new Promise(r => setTimeout(r, 600));
    dispatchEvent(new KeyboardEvent('keyup', { key: 'p', code: 'KeyP', bubbles: true }));
    return { queued, firstKept: l.state.marks[a] === 'keep', kept: l.kept().length };
  });
  ok(order.queued > 0 && order.firstKept && order.kept === 1, 'keys: menu Undo runs after the keys still queued (undoes the last keep)', order);

  // The keyboard rail (2026-11-30). ↓ finishes the cursor's row and the next one comes to the cursor's place: the
  // cursor's row rests a quarter down the grid, whatever folds above it. The time axis is a rail of one width, a
  // tick per row (folded rows too), aligned with its row.
  const rail = await page.evaluate(async () => {
    const l = __lumina.logic(), el = l.scrollRef.current, W = ms => new Promise(r => setTimeout(r, ms));
    l.setState({ marks: {}, undo: [], redo: [], done: {}, cur: l.data.order[0], open: null, sel: {} }); el.scrollTop = 0; await W(500);
    const d = (key, o) => { dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, ...(o || {}) })); dispatchEvent(new KeyboardEvent('keyup', { key, code: key, bubbles: true })); };
    const rowEl = id => el.querySelector('[data-lumina="row"][data-id="' + id + '"]');
    const at = () => { const L = l.layout(), c = l.curCell(), er = el.getBoundingClientRect(), row = rowEl(L.rows[c.ri].r.id); return { ri: c.ri, top: Math.round((row.getBoundingClientRect().top - er.top) * 100) / 100, A: l.railA(el), done: Object.keys(l.state.done || {}).length, st: el.scrollTop, max: el.scrollHeight - el.clientHeight, lay: L.rows[c.ri].y - 18 - el.scrollTop /* where the row is laid out, whatever move is still playing */ }; };
    // every tick against its row: 5 px under the top of an open row, 1 px under a folded row's line
    const ticks = () => { let n = 0, off = 0, folded = 0; document.querySelectorAll('[data-lumina="rail-tick"]').forEach(t => { const row = rowEl(t.dataset.rid); if (!row) return; n++; const dn = !row.hasAttribute('data-row'); if (dn) folded++; off = Math.max(off, Math.abs(t.getBoundingClientRect().top - row.getBoundingClientRect().top - (dn ? 1 : 5))); }); return { n, off: Math.round(off * 100) / 100, folded }; };
    const axW = () => { const a = document.querySelector('[data-lumina="time-axis"]'); return a ? a.getBoundingClientRect().width : 0; };
    for (let i = 0; i < 6 && l.layout().rows.length < 10; i++) { l.tdStep(1); await W(300); }   // finer time breaks until the shoot has 10+ rows
    el.scrollTop = 0; l.setState({ cur: l.data.order[0] }); await W(300);
    const out = { rows: l.layout().rows.length, steps: [], w: {} };
    out.cells = l.layout().rows.filter(r => r.cells.length).length;
    d('ArrowDown', { shiftKey: true }); await W(900); d('ArrowDown', { shiftKey: true }); await W(900);
    out.start = at(); out.w.open = axW(); out.ticks0 = ticks();
    // a row folded with the mouse above the cursor (a header click), then opened again: the cursor's row does not move on screen
    { const c = l.curCell(), b = at(), F2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); l._keyT = 0; l.headClick(c.ri - 1, { detail: 1 }); await F2(); const m0 = at(); await W(400); const m = at(); l.undo(); await F2(); const u0 = at(); await W(400); const u = at(); out.mouse = { before: b.top, folded: [m0.lay, m.top], done: m.done - b.done, opened: [u0.lay, u.top], back: u.done - b.done, ri: [b.ri, m.ri, u.ri], st: [b.st, m.st, u.st] }; }
    for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp']) { d(k); await W(600); out.steps.push(at()); }
    out.ticks1 = ticks();
    for (let i = 0; i < 3; i++) { d('ArrowDown'); await W(600); }
    out.five = at(); out.w.folded5 = axW(); out.ticks2 = ticks();
    const t0 = l.state.tsz; out.w.zoom = [];
    for (let i = 0; i < 3; i++) { l.size(1); await W(500); out.w.zoom.push([l.state.tsz, axW()]); }
    while (l.state.tsz > t0) { l.size(-1); await W(300); }
    out.w.back = axW(); out.foot = (() => { const f = document.querySelector('[data-lumina="time-detail"]').getBoundingClientRect(), t = document.querySelector('[data-lumina="rail-ticks"]').getBoundingClientRect(); return Math.round((f.top - t.bottom) * 100) / 100; })();
    l.tdSet(0); await W(300); l.setState({ done: {}, undo: [], redo: [], cur: l.data.order[0] }); el.scrollTop = 0; await W(400);
    return out;
  });
  ok(rail.rows >= 10 && rail.start.st > 0 && rail.start.st < rail.start.max - 400 && Math.abs(rail.start.top - rail.start.A) <= 1, 'rail: a shoot of 10+ rows; after ⇧↓ ⇧↓ the cursor\'s row rests at the anchor, a quarter down the grid', [rail.rows, rail.cells, rail.start]);
  ok(rail.steps.length === 4 && rail.steps.every(x => Math.abs(x.top - x.A) <= 1 && x.st > 0 && x.st < x.max) && JSON.stringify(rail.steps.map(x => x.ri - rail.start.ri)) === '[1,2,3,2]' && JSON.stringify(rail.steps.map(x => x.done)) === '[1,2,3,2]',
    'rail: over ↓ ↓ ↓ ↑ the cursor\'s row stays within 1 px of the anchor while rows fold and open above it', rail.steps);
  ok(rail.w.open === 136 && rail.w.folded5 === 136 && rail.w.zoom.length === 3 && new Set(rail.w.zoom.map(z => z[0])).size === 3 && rail.w.zoom.every(z => z[1] === 136) && rail.w.back === 136, 'rail: one width (136 px) at 3 zoom steps and before / after folding 5 rows', rail.w);
  ok(rail.ticks0.n > 0 && rail.ticks0.off <= 1 && rail.ticks1.off <= 1 && rail.ticks2.off <= 1 && rail.ticks2.folded >= 5 && rail.five.done === 5, 'rail: every tick sits on its row, folded rows\' single lines included', [rail.ticks0, rail.ticks1, rail.ticks2]);
  ok(rail.mouse.done === 1 && rail.mouse.back === 0 && rail.mouse.st[1] > 0 && rail.mouse.folded.concat(rail.mouse.opened).every(v => Math.abs(v - rail.mouse.before) < 1) && rail.mouse.ri.every(x => x === rail.mouse.ri[0]), 'rail: a row folded with the mouse above the cursor, then opened again, leaves the cursor\'s row where it is in the same frame (under 1 px)', rail.mouse);
  ok(rail.foot >= 0, 'rail: the time-breaks control sits in its own foot under the ticks, over none of them', rail.foot);

  // T4: a sidecar another app rewrote between open and Save. Save merges the rating onto the text on
  // disk NOW (the page's own xmpFor, on text re-read by the Mac), never onto the text from the open.
  const lr = path.join(tmp, '2026-09-03');
  const lrXmp = (crs, rating) => '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"' + (rating == null ? '' : ' xmp:Rating="' + rating + '"') + ' crs:HasSettings="True" ' + crs + '/></rdf:RDF></x:xmpmeta>\n';
  const atOpen = { 'DSC01001.xmp': lrXmp('crs:Exposure2012="+0.10"', 1), 'DSC01003.xmp': lrXmp('crs:Exposure2012="+0.30"', 2), 'DSC01004.xmp': lrXmp('crs:Exposure2012="+0.40"', 0) };
  makeShoot(lr, jpegs.slice(0, 4), { sidecars: atOpen });
  const lrFile = n => path.join(lr, n), lrRead = n => fs.readFileSync(lrFile(n), 'utf8');
  bridge.delayMs = 0; bridge.pending = lr; await page.evaluate(() => __lumina.openFolder());
  await loaded(page); await page.waitForTimeout(300);
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.map(id => [id, 'keep'])) }); });
  ok((await page.evaluate(() => __lumina.logic().kept().length)) === 4, 'stale sidecar: 4 keepers');
  // After the open, "Lightroom" saves new develop settings into one sidecar, makes one where there was
  // none, and one is deleted. The fourth is untouched.
  const newer1 = lrXmp('crs:Exposure2012="+1.50" crs:Contrast2012="+20"', 1), made2 = lrXmp('crs:Exposure2012="-0.70" crs:Shadows2012="+35"', null);
  fs.writeFileSync(lrFile('DSC01001.xmp'), newer1); fs.writeFileSync(lrFile('DSC01002.xmp'), made2); fs.rmSync(lrFile('DSC01003.xmp'));
  const save = async () => {
    await page.evaluate(() => { const l = __lumina.logic(); l.exSet({ result: null }); return l.runExport(); });
    await page.waitForFunction(() => { const r = __lumina.logic().state.ex; return r && r.result; }, null, { timeout: 5000 }).catch(() => {});
    return page.evaluate(() => __lumina.logic().state.ex.result);
  };
  let sres = await save();
  ok(sres && sres.t === '4 saved' && !sres.bad, 'stale sidecar: result "4 saved"', sres);
  ok(lrRead('DSC01001.xmp') === newer1.replace('xmp:Rating="1"', 'xmp:Rating="3"'), 'stale sidecar: changed since the open → the other app\'s newer settings survive, only the rating differs', lrRead('DSC01001.xmp'));
  ok(!/\+0\.10/.test(lrRead('DSC01001.xmp')), 'stale sidecar: the text from the open is never written back');
  ok(fs.existsSync(lrFile('DSC01001.xmp.lumina-bak')) && lrRead('DSC01001.xmp.lumina-bak') === newer1, 'stale sidecar: .lumina-bak is the file as it was just before Lumina wrote');
  ok(/crs:Exposure2012="-0\.70"/.test(lrRead('DSC01002.xmp')) && /crs:Shadows2012="\+35"/.test(lrRead('DSC01002.xmp')) && /xmp:Rating="3"/.test(lrRead('DSC01002.xmp')), 'stale sidecar: made since the open → merged, not replaced by a fresh one', lrRead('DSC01002.xmp'));
  ok(fs.existsSync(lrFile('DSC01002.xmp.lumina-bak')) && lrRead('DSC01002.xmp.lumina-bak') === made2, 'stale sidecar: made since the open → kept as .lumina-bak');
  ok(/xmp:Rating="3"/.test(lrRead('DSC01003.xmp')) && !/Exposure2012/.test(lrRead('DSC01003.xmp')), 'stale sidecar: deleted since the open → a fresh sidecar, the deleted text does not come back', lrRead('DSC01003.xmp'));
  ok(lrRead('DSC01004.xmp') === atOpen['DSC01004.xmp'].replace('xmp:Rating="0"', 'xmp:Rating="3"'), 'stale sidecar: untouched since the open → merged as before', lrRead('DSC01004.xmp'));
  ok(await page.evaluate(() => { const l = __lumina.logic(), p = Object.values(l.data.byId).find(p => p.file === 'DSC01002.ARW'); return p.lrEd === true && /Shadows2012/.test(p.xmp || ''); }), 'stale sidecar: the page\'s photo carries the text on disk');
  ok(bridge.calls.includes('readSidecars') && bridge.calls.lastIndexOf('readSidecars') < bridge.calls.lastIndexOf('writeSidecars'), 'stale sidecar: the Mac reads the sidecars, then writes them');
  // The other app writes again in the instant between plumbing's re-read and the Mac's write: the Mac
  // leaves that file alone (it is no longer the base of the merge) and the result list says so.
  // Nothing is retried silently; the next Save reads it again.
  const racy = lrXmp('crs:Exposure2012="+2.00"', 1);
  let races = 0; bridge.beforeSidecar = dest => { if (path.basename(dest) === 'DSC01004.xmp') { fs.writeFileSync(dest, racy); races++; } };
  sres = await save();
  ok(sres && sres.t === '3 saved · 1 failed' && sres.bad && JSON.stringify(sres.errs) === JSON.stringify([{ name: 'DSC01004', reason: 'changed on disk' }]), 'stale sidecar: changed during Save → "DSC01004 · changed on disk" in the result list', sres);
  ok(races === 1 && lrRead('DSC01004.xmp') === racy, 'stale sidecar: changed during Save → the file is byte for byte the other app\'s', { races, text: lrRead('DSC01004.xmp') });
  bridge.beforeSidecar = null;
  sres = await save();
  ok(sres && sres.t === '4 saved' && !sres.bad, 'stale sidecar: the next Save reads it again', sres);
  ok(lrRead('DSC01004.xmp') === racy.replace('xmp:Rating="1"', 'xmp:Rating="3"'), 'stale sidecar: the next Save → the newest settings survive, rating set', lrRead('DSC01004.xmp'));
  // Sensor dust: lumina.dust sends the photos' previews to the Mac (a path with none is dropped), and
  // Save gives a photo whose Edit look has dust:1 Lightroom spot heals for its spots as stored; a photo
  // without dust:1, or without spots, keeps its sidecar as it was.
  { const rels = await page.evaluate(() => { const l = __lumina.logic(); return l.data.order.slice(0, 2).map(id => { const p = l.data.byId[id]; return { id, rel: p.rel || p.path || p.file }; }); });
    bridge.dustAnswer = { frames: 1, unread: 0, groups: [], photos: {}, stored: {} };
    const dr = await page.evaluate(r => window.lumina.dust([r, 'nope/DSC09999.ARW']), rels[0].rel);
    ok(dr && dr.frames === 1 && bridge.dustItems && bridge.dustItems.length === 1, 'dust: lumina.dust asks the Mac with the previews it has and answers its result', { dr, items: bridge.dustItems });
    ok((await page.evaluate(() => window.lumina.dust(['nope/DSC09999.ARW']))) === null, 'dust: no preview for any path → null, the Mac not asked');
    const before2 = lrRead('DSC01002.xmp');
    await page.evaluate(r => { const l = __lumina.logic(), st = l.editStore(); st.looks = Object.assign({}, st.looks, { [r[0].id]: { dust: true }, [r[1].id]: {} });
      localStorage.setItem(l.editKey(), JSON.stringify(st)); l._dzSt = null;
      window.luminaDustResult = { stored: { [r[0].rel]: [{ x: 0.2, y: 0.3, r: 0.01 }], [r[1].rel]: [{ x: 0.5, y: 0.5, r: 0.01 }] } }; }, rels);
    sres = await save();
    const x1 = lrRead('DSC01001.xmp'), x2 = lrRead('DSC01002.xmp');
    ok(sres && sres.t === '4 saved' && /<crs:RetouchAreas>/.test(x1) && /<rdf:li>d 0\.200000 0\.300000<\/rdf:li>/.test(x1) && /crs:Exposure2012="\+1\.50"/.test(x1), 'dust: Save writes a dust:1 photo\'s spots as Lightroom heals, beside its settings', { sres, x1 });
    ok(!/RetouchAreas/.test(x2) && x2 === before2, 'dust: a photo without dust:1 gets no heals', x2);
    await page.evaluate(() => { delete window.luminaDustResult; const l = __lumina.logic(); localStorage.removeItem(l.editKey()); l._dzSt = null; }); }
  // Handoff's Save to (Prompt 27): a folder → the sidecars go there as the page merged them, nothing read back first;
  // ask each time → the Mac's folder panel (Cancel writes nothing).
  const saveTo = path.join(tmp, 'save-to');
  const readsBefore = bridge.calls.filter(c => c === 'readSidecars').length;
  const wTo = await page.evaluate(d => __lumina.logic().writeInto([{ name: 'sub/DSC01001.xmp', data: '<x:xmpmeta/>' }], 'xmp', d), saveTo);
  ok(wTo && wTo.n === 1 && fs.readFileSync(path.join(saveTo, 'sub/DSC01001.xmp'), 'utf8') === '<x:xmpmeta/>' && bridge.calls.filter(c => c === 'readSidecars').length === readsBefore
    && bridge.last.writeSidecars.dir === saveTo && !('base' in bridge.last.writeSidecars.files[0]), 'save to: a folder → written there as the page merged them, nothing read back first', { wTo, msg: bridge.last.writeSidecars });
  const wAsk = await page.evaluate(() => __lumina.logic().writeInto([{ name: 'DSC01001.xmp', data: '<x:xmpmeta/>' }], 'xmp', null));
  ok(wAsk && wAsk.aborted === true && bridge.last.writeSidecars.ask === true, 'save to: ask each time → the folder panel; Cancel answers aborted', wAsk);
  // window.lumina.files, called directly: each call reaches the Mac under its op, with its arguments. (Save's page no
  // longer has a file browser; it uses places, saveTo*, savedCheck, savedText, reveal, trash, putBack and openInLightroom.)
  const fCalls = await page.evaluate(async () => {
    const f = window.lumina.files;
    await f.dirSearch('Wed', { roots: ['/Volumes/T7'], after: null, limit: 5 }); await f.copyInto([{ from: '/a/DSC1.ARW', to: '/b' }]); await f.dirRename('/b/c', 'd');
    await f.savedCheck([{ id: 'x1', at: 5, paths: ['/b/DSC1.xmp'] }]); await f.reveal(['/b']); await f.trash(['/b/DSC1.ARW']); await f.putBack([{ path: '/b/DSC1.ARW', trashed: '/t/DSC1.ARW' }]);
    return Object.keys(f).sort();
  });
  ok(JSON.stringify(fCalls) === JSON.stringify(['copyInto', 'dirList', 'dirMake', 'dirRename', 'dirSearch', 'folderBeside', 'newShoot', 'openAt', 'openInLightroom', 'placeAdd', 'placeRemove', 'places', 'putBack', 'rawSurvey', 'reveal', 'saveToAsk', 'saveToChoose', 'saveToSet', 'savedCheck', 'savedText', 'trash']), 'files: every call Handoff makes', fCalls);
  const L = bridge.last;
  ok(L.filesDirSearch.q === 'Wed' && L.filesDirSearch.opts.limit === 5 && L.filesDirSearch.opts.after === null && L.filesDirSearch.opts.roots[0] === '/Volumes/T7' && L.filesCopyInto.items[0].to === '/b'
    && L.filesDirRename.name === 'd' && L.filesSavedCheck.list[0].at === 5 && L.filesReveal.paths[0] === '/b' && L.filesTrash.paths[0] === '/b/DSC1.ARW' && L.filesPutBack.items[0].trashed === '/t/DSC1.ARW', 'files: each call carries its arguments to the Mac');
  // File ▸ Show Selection in Finder (⌥⌘R): Handoff's key in Handoff, ⌘R elsewhere.
  const sel = await page.evaluate(() => {
    const l = __lumina.logic(), on = l.onKey, st = l.state, got = []; l.onKey = e => { got.push((e.metaKey ? '⌘' : '') + (e.altKey ? '⌥' : '') + e.code); };
    try { l.state = { ...st, view: 'export' }; __lumina.command('finderSel'); l.state = { ...st, view: 'cull' }; __lumina.command('finderSel'); } finally { l.onKey = on; l.state = st; }
    return got;
  });
  ok(JSON.stringify(sel) === JSON.stringify(['⌘⌥KeyR', '⌘KeyR']), 'menu: Show Selection in Finder is ⌥⌘R in Handoff, ⌘R elsewhere', sel);
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);

  // Q4-F5: a sidecar that is there but is not UTF-8 text (Lightroom's settings in Latin-1, a UTF-16
  // file). The listing names it (unreadableXmp) instead of leaving it out, the page counts it with its
  // unreadable files, and Save leaves it byte for byte as it is: no fresh ratings-only sidecar over it.
  const odd = path.join(tmp, '2026-09-04');
  const latin1 = Buffer.from(lrXmp('crs:Exposure2012="+0.50" xmp:Label="café"', 2), 'latin1');      // é as the single byte 0xE9
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(lrXmp('crs:Contrast2012="+15"', 4), 'utf16le')]);
  const plain = lrXmp('crs:Exposure2012="+0.25"', 1);
  makeShoot(odd, jpegs.slice(0, 4), { sidecars: { 'DSC01001.xmp': plain, 'DSC01002.xmp': latin1, 'DSC01003.XMP': utf16 } });
  const oddBytes = n => fs.readFileSync(path.join(odd, n));
  bridge.pending = odd; await page.evaluate(() => __lumina.openFolder());
  await loaded(page); await page.waitForTimeout(300);
  s = await S(page);
  ok(s.n === 4 && s.realInfo.n === 4 && s.realInfo.bad === 2, 'unreadable sidecar: 4 photos read, the 2 sidecars that are not text counted with the unreadable files', s.realInfo);
  const oddSeen = await page.evaluate(() => { const l = __lumina.logic(); return { failed: l._failed, photos: l.real.map(p => ({ name: p.name, xpath: p.xpath, xmp: p.xmp == null ? null : p.xmp.length, lrEd: !!p.lrEd })) }; });
  ok(JSON.stringify(oddSeen.failed) === JSON.stringify([{ name: 'DSC01002.xmp', reason: 'sidecar unreadable, not read' }, { name: 'DSC01003.XMP', reason: 'sidecar unreadable, not read' }]), 'unreadable sidecar: both named in the page\'s list', oddSeen.failed);
  ok(oddSeen.photos.find(p => p.name === 'DSC01002.ARW').xmp === null && oddSeen.photos.find(p => p.name === 'DSC01003.ARW').xpath === '2026-09-04/DSC01003.XMP' && oddSeen.photos.find(p => p.name === 'DSC01001.ARW').xmp === plain.length,
    'unreadable sidecar: no text reaches the page; the photo keeps the sidecar\'s own path (.XMP), so Save aims at that file', oddSeen.photos);
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.map(id => [id, 'keep'])) }); });
  sres = await save();
  ok(sres && sres.t === '2 saved · 2 failed' && sres.bad && JSON.stringify(sres.errs) === JSON.stringify([{ name: 'DSC01002', reason: 'unreadable' }, { name: 'DSC01003', reason: 'unreadable' }]),
    'unreadable sidecar: Save reports "DSC01002 · unreadable" and "DSC01003 · unreadable"', sres);
  ok(oddBytes('DSC01002.xmp').equals(latin1) && oddBytes('DSC01003.XMP').equals(utf16), 'unreadable sidecar: both files are byte for byte the other app\'s');
  const oddFiles = fs.readdirSync(odd).filter(n => /xmp/i.test(n)).sort();
  ok(JSON.stringify(oddFiles) === JSON.stringify(['DSC01001.xmp', 'DSC01001.xmp.lumina-bak', 'DSC01002.xmp', 'DSC01003.XMP', 'DSC01004.xmp']), 'unreadable sidecar: no backup made for them, no second sidecar beside the .XMP, the readable ones saved as usual', oddFiles);
  ok(fs.readFileSync(path.join(odd, 'DSC01001.xmp'), 'utf8') === plain.replace('xmp:Rating="1"', 'xmp:Rating="3"'), 'unreadable sidecar: the readable sidecar is merged as before');
  // The other app saves it again as UTF-8: the next Save reads it and merges the rating into it.
  const fixed = lrXmp('crs:Exposure2012="+0.50" xmp:Label="café"', 2);
  fs.writeFileSync(path.join(odd, 'DSC01002.xmp'), fixed);
  sres = await save();
  ok(sres && sres.t === '3 saved · 1 failed' && fs.readFileSync(path.join(odd, 'DSC01002.xmp'), 'utf8') === fixed.replace('xmp:Rating="2"', 'xmp:Rating="3"'), 'unreadable sidecar: once it is text again, the next Save merges into it', sres);
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);

  // S9: awkward folder and file names. Every path the page or plumbing puts into a URL (head, preview,
  // render, prefetch) or a message (near, canvasEnter, reveal, sidecars, session) must name the same
  // file. The stand-in decodes queries strictly (a '+' stays a '+'), so a URL built with URLSearchParams
  // fails here. NFD: 'é' as e + combining accent, as APFS can hand a name back.
  const NFD = 'Café', AWK = 'Shoot 2026 #1 & 50% (é) + more';
  const awk = path.join(tmp, AWK);
  makeShoot(awk, jpegs);
  const awkNames = { 'DSC01003.ARW': 'a+b=c?d&e#f 50%41.ARW', 'DSC01004.ARW': NFD + '.ARW', 'DSC01005.ARW': 'x %2B y.ARW' };
  for (const [a, b] of Object.entries(awkNames)) fs.renameSync(path.join(awk, a), path.join(awk, b));
  fs.renameSync(path.join(awk, 'sub'), path.join(awk, NFD + ' ?='));
  bridge.delayMs = 0; bridge.pending = awk; bridge.renders = []; bridge.revealed = []; bridge.nears = []; bridge.canvas.entered = [];
  bridge.prefetches = [];
  await page.evaluate(() => __lumina.openFolder());
  await loaded(page).catch(() => {}); await page.waitForTimeout(300);
  s = await S(page);
  ok(s.n === 12 && s.realInfo && s.realInfo.n === 12 && s.realInfo.bad === 0 && s.realInfo.name === AWK, 'awkward names: 12 photos read, 0 unreadable, folder name kept', s.realInfo);
  ok(bridge.calls.lastIndexOf('shootOpened') > bridge.calls.lastIndexOf('openFolder'), 'awkward names: shootOpened sent after the read');
  const urls = await page.evaluate(async () => {
    const out = [];
    for (const p of __lumina.logic().real) {
      const q = p.lg ? new URL(p.lg).searchParams : null, r = p.lg ? await fetch(p.lg) : null;
      out.push({ path: p.path, p: q && q.get('p'), plus: !!p.lg && /\+/.test(p.lg.split('?')[1]), status: r && r.status });
    }
    return out;
  });
  ok(urls.length === 12 && urls.every(u => u.p === u.path && !u.plus && u.status === 200), 'awkward names: every large-view URL names its file, %20 never +, and loads', urls.filter(u => !(u.p === u.path && !u.plus && u.status === 200)));
  const awkPaths = urls.map(u => u.path);
  for (const n of Object.values(awkNames).concat([NFD + ' ?=/DSC01011.ARW'])) ok(awkPaths.includes(AWK + '/' + n), 'awkward names: read ' + JSON.stringify(n), awkPaths);
  await key(page, 'p'); await page.waitForTimeout(600);                    // a keep: the page sends its warm-ahead list (BRIDGE-v0.03 §6)
  ok(bridge.prefetches.length &&bridge.prefetches.every(it => awkPaths.includes(it.p)), 'awkward names: prefetch items name read files', bridge.prefetches.slice(0, 3));
  // Edit preview URL (lumina://render) for the most awkward name, fetched as the page's <img> would.
  const relAwk = AWK + '/a+b=c?d&e#f 50%41.ARW', relNfd = AWK + '/' + NFD + '.ARW';
  const rv = await page.evaluate(async rel => { const u = lumina.preview(rel, 'ev:+0.20 con:+5', 900, 41); const r = await fetch(u); return { u, status: r.status }; }, relAwk);
  ok(rv.status === 200 && bridge.renders.some(r => r.rel === relAwk && r.look === 'ev:+0.20 con:+5 shp:40 prof:camera'), 'awkward names: lumina.preview URL reaches the file with its look', { rv, renders: bridge.renders.map(r => r.rel) });
  const nr = await page.evaluate(([a, b]) => lumina.near(a, b), [relAwk, relNfd]);
  ok(nr === 0.25 && bridge.nears.length === 1 && bridge.nears[0].a.p === relAwk && bridge.nears[0].b.p === relNfd, 'awkward names: near sends both paths unchanged', { nr, sent: bridge.nears });
  await page.evaluate(rel => lumina.reveal(rel), relNfd);
  ok(bridge.revealed[0] === relNfd, 'awkward names: reveal sends the path unchanged', bridge.revealed);
  const en = await page.evaluate(async rel => { await lumina.edit.enter(rel, ''); const st = lumina.edit.state(); lumina.edit.leave(); return st.rel; }, relAwk);
  const ent = bridge.canvas.entered.find(e => !e.leave);
  ok(en === relAwk && ent && ent.rel === relAwk && ent.preview && ent.preview.p === relAwk, 'awkward names: canvasEnter carries the path and its preview range unchanged', ent);
  // Keep all, Save: sidecars beside each RAW under its own name; the session keys by the same names.
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.map(id => [id, 'keep'])) }); });
  sres = await save();
  ok(sres && sres.t === '12 saved' && !sres.bad, 'awkward names: Save writes 12 sidecars', sres);
  for (const x of ['a+b=c?d&e#f 50%41.xmp', NFD + '.xmp', 'x %2B y.xmp', NFD + ' ?=/DSC01011.xmp']) ok(fs.existsSync(path.join(awk, x)) && /xmp:Rating="3"|<xmp:Rating>3</.test(fs.readFileSync(path.join(awk, x), 'utf8')), 'awkward names: sidecar ' + JSON.stringify(x), fs.readdirSync(awk));
  await page.waitForTimeout(2300);            // autosave
  const awkSaved = bridge.sessions['id-' + AWK] && JSON.parse(bridge.sessions['id-' + AWK]);
  ok(awkSaved && ['a+b=c?d&e#f 50%41.ARW', NFD + '.ARW', NFD + ' ?=/DSC01011.ARW'].every(k => awkSaved.marks[k] === 'keep'), 'awkward names: session marks keyed by the exact names', awkSaved && Object.keys(awkSaved.marks));
  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);

  // Handoff v0.05. An ARW that can't be read stays as a grey tile (CHANGES-v0.05 B1); "Opening <name>…"
  // clears when the listing arrives (v0.04 A1); the read reports readEnd (BRIDGE-v0.03 §3); a capture-time
  // shift rides the session and is back on reopen (v0.04 B2); Esc on the opening line cancels the listing.
  const grey = path.join(tmp, 'Grey'); makeShoot(grey, jpegs);
  fs.writeFileSync(path.join(grey, 'DSC01003.ARW'), Buffer.from('not a raw file'));
  bridge.pending = grey;
  await page.evaluate(() => { window.luminaOpening({ name: 'Grey', onCard: false }); return __lumina.openFolder(); });
  await loaded(page); await page.waitForTimeout(300);
  s = await S(page);
  const gp = await page.evaluate(() => __lumina.logic().real.filter(p => p.unread).map(p => ({ name: p.name, nopv: p.nopv, path: p.path })));
  ok(s.realInfo.n === 12 && s.realInfo.nopic === 1 && JSON.stringify(gp) === JSON.stringify([{ name: 'DSC01003.ARW', nopv: true, path: 'Grey/DSC01003.ARW' }]),
    'grey tile: an unreadable ARW stays a photo (unread), counted without a picture', { info: s.realInfo, gp });
  ok(await page.evaluate(() => !__lumina.logic().state.opening), 'opening: cleared when the listing arrives');
  const rEnd = await page.evaluate(() => __lumina.events().filter(e => e.type === 'readEnd').pop());
  ok(rEnd && rEnd.detail.stay === false && rEnd.detail.photos === 12, 'readEnd: the read reports its end through lumina.emit', rEnd);
  await page.evaluate(() => { const f = window.luminaWorkingFiles; window.__wfPushed = []; window.luminaWorkingFiles = b => { window.__wfPushed.push(b); return f(b); }; });
  await page.evaluate(() => __lumina.logic().reshift([{ paths: null, sec: 3600, label: 'shifted 12 photos by +1:00:00' }], 'shifted 12 photos by +1:00:00'));
  await page.waitForTimeout(2300);            // autosave
  const gSaved = bridge.sessions['id-Grey'] && JSON.parse(bridge.sessions['id-Grey']);
  ok(gSaved && Array.isArray(gSaved.shifts) && gSaved.shifts.length === 1 && gSaved.shifts[0].sec === 3600, 'shift: saved with the session', gSaved && gSaved.shifts);
  ok(await page.evaluate(() => window.__wfPushed.includes(1234)), 'storage meter: a session write pushes luminaWorkingFiles(bytes)', await page.evaluate(() => window.__wfPushed));
  bridge.pending = grey; await page.evaluate(() => __lumina.openFolder()); await loaded(page); await page.waitForTimeout(300);
  ok(await page.evaluate(() => JSON.stringify(luminaState().shifts.map(x => x.sec)) === '[3600]'), 'shift: back on reopen', await page.evaluate(() => luminaState().shifts));
  ok(await page.evaluate(async () => (await lumina.notices()) === 'React 18.3.1 · MIT\n'), 'acknowledgements: lumina.notices() is the app\'s text');

  // The failure report (roadmap P4). The unreadable ARW above is one line: its name, size, the error and how long
  // the attempt took; a bridge op the stand-in holds for 2.1 s (the forced hang) is a `slow` line with its length;
  // no folder is named. Settings shows one line, Copy report puts the text on the clipboard, Reveal report goes
  // the way ⌘R's reveal goes.
  bridge.slowOps = { workingFiles: 2100 }; await page.evaluate(() => lumina.workingFiles()); bridge.slowOps = {};
  const rep = await page.evaluate(() => lumina.report()), repLines = rep.split('\n').filter(Boolean);
  const unreadLine = repLines.find(l => /  unreadable  /.test(l)), slowLine = repLines.find(l => /  slow  /.test(l));
  ok(!!unreadLine && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}  unreadable  \d+ ms\s+DSC01003\.ARW · 14 B · unreadable$/.test(unreadLine), 'report: the unreadable ARW is one line with its size, the error and the attempt\'s time', unreadLine);
  ok(!!slowLine && /  slow        2\.[0-9] s\s+bridge op workingFiles$/.test(slowLine), 'report: a bridge op held 2.1 s is a slow line with its length', slowLine);
  ok(!/Grey\//.test(rep) && /  launch  /.test(repLines[0]), 'report: file names only, no folder; the launch line first', repLines.slice(0, 2));
  // http://lumina.test is no secure context, so Chromium has no navigator.clipboard here: a stand-in records what the page writes.
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: t => { window.__clip = t; return Promise.resolve(); } }, configurable: true }); });
  await page.evaluate(() => __lumina.logic().setState({ prefsOn: true })); await page.waitForTimeout(250);
  ok(await page.evaluate(() => !!document.querySelector('[data-lumina="report-copy"]') && !!document.querySelector('[data-lumina="report-reveal"]')), 'settings: the Failure report line (Copy report · Reveal report) shows in the app');
  const repCalls0 = bridge.calls.filter(c => c === 'report').length;
  await page.evaluate(() => document.querySelector('[data-lumina="report-copy"]').click()); await page.waitForTimeout(400);
  const clip = await page.evaluate(() => window.__clip || ''), said = await page.evaluate(() => document.querySelector('[data-lumina="report-said"]').textContent);
  ok(bridge.calls.filter(c => c === 'report').length === repCalls0 + 1 && clip.includes(unreadLine) && clip.includes(slowLine) && /^\d+ lines copied$/.test(said), 'settings: Copy report asks the Mac once and puts the text on the clipboard', { said, head: clip.slice(0, 80) });
  const rv1 = bridge.revealed.length;
  await page.evaluate(() => document.querySelector('[data-lumina="report-reveal"]').click()); await page.waitForTimeout(200);
  ok(bridge.revealed.length === rv1 + 1 && bridge.revealed[rv1] === '<report>', 'settings: Reveal report goes the way ⌘R goes', bridge.revealed.slice(rv1));
  await page.evaluate(() => __lumina.logic().setState({ prefsOn: false })); bridge.revealed.length = 0;
  await page.evaluate(() => lumina.emit('openCancel', {})); await page.waitForTimeout(100);
  ok(bridge.cancels === 1, 'opening: Esc (openCancel) stops the listing', bridge.cancels);

  // Edit's first-run card. Fresh storage shows it, and the canvas has to leave a hole for it even
  // while its fade is still at opacity 0 (the frame that used to skip it). Esc stores the dismissal
  // with the Mac's prefs; a later setPrefs must not drop it. A page opened with those prefs has no card.
  { const covers = (h, b, r) => {
      const x0 = Math.max(b.x, r.x), y0 = Math.max(b.y, r.y), x1 = Math.min(b.x + b.w, r.x + r.w), y1 = Math.min(b.y + b.h, r.y + r.h);
      return x1 - x0 >= 8 && y1 - y0 >= 8 && h.x <= x0 + 2 && h.y <= y0 + 2 && h.x + h.w >= x1 - 2 && h.y + h.h >= y1 - 2;
    };
    const n0 = bridge.canvas.layouts.length;
    await page.evaluate(() => __lumina.logic().setView('edit', true));
    await page.waitForTimeout(500);
    const card = await page.evaluate(() => { const d = document.querySelector('[role="dialog"][aria-label="Editing in Lumina"]'); if (!d) return null; const b = d.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, op: +getComputedStyle(d).opacity }; });
    const last = bridge.canvas.layouts.slice(n0).filter(x => x.visible).pop();
    ok(!!(card && last && last.holes.some(h => covers(h, card, last))), 'edit intro: the open card is a hole in the canvas', { card, holes: last && last.holes });
    const n1 = bridge.canvas.layouts.length;
    const faded = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"][aria-label="Editing in Lumina"]');
      d.getAnimations().forEach(a => a.cancel());
      d.style.opacity = '0';
      const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60000, fill: 'both' });
      a.pause(); a.currentTime = 0;
      d.appendChild(document.createElement('i'));
      return +getComputedStyle(d).opacity;
    });
    await page.waitForTimeout(300);
    const card0 = await page.evaluate(() => { const d = document.querySelector('[role="dialog"][aria-label="Editing in Lumina"]'); const b = d.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
    const last0 = bridge.canvas.layouts.slice(n1).filter(x => x.visible).pop();
    ok(faded < 0.05 && !!(last0 && last0.holes.some(h => covers(h, card0, last0))), 'edit intro: a card still at opacity 0 mid fade-in is a hole', { faded, holes: last0 && last0.holes });
    const nH = bridge.canvas.layouts.length;
    const placed = await page.evaluate(() => {
      const r = lumina.edit.state().rect, h = document.createElement('div');
      h.id = '__hiddenDialog'; h.setAttribute('role', 'dialog');
      h.style.cssText = 'position:fixed;left:' + (r.x + 20) + 'px;top:' + (r.y + 20) + 'px;width:48px;height:48px;opacity:0';
      document.body.appendChild(h);
      return { x: r.x + 20, y: r.y + 20 };
    });
    await page.waitForTimeout(300);
    const hid = bridge.canvas.layouts.slice(nH).filter(x => x.visible).pop() || last0;
    ok(!(hid && hid.holes.some(h => Math.abs(h.x - placed.x) < 8 && Math.abs(h.y - placed.y) < 8)), 'edit intro: a dialog left at opacity 0 with no animation is not a hole', hid && hid.holes);
    await page.evaluate(() => { const h = document.getElementById('__hiddenDialog'); if (h) h.remove(); });
    await key(page, 'Escape');
    await page.waitForTimeout(100);
    ok(bridge.prefs && bridge.prefs.editIntro === true, 'edit intro: Esc persists the seen flag in prefs', bridge.prefs);
    ok(await page.evaluate(() => localStorage.getItem('lumina.edit.intro.v1') === '1' && !('editIntro' in __lumina.logic().state.prefs)), 'edit intro: the page\'s own prefs do not carry the flag');
    await page.evaluate(() => __lumina.logic().setPref({ rating: 2 }));
    ok(bridge.prefs && bridge.prefs.editIntro === true && bridge.prefs.rating === 2, 'edit intro: a later setPrefs keeps the flag', bridge.prefs);
    // Edit's right-click menu: on the photo and on a filmstrip thumbnail. It is fixed over the photo,
    // outside the canvas element, so it has to be a hole; it names the sidecar and the pick's rating.
    { const menu = () => page.evaluate(() => { const m = document.querySelector('[data-lumina="photo-menu"]'); if (!m) return null; const b = m.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, text: m.innerText }; });
      const r = await page.evaluate(() => lumina.edit.state().rect);
      const nM = bridge.canvas.layouts.length;
      await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2, { button: 'right' });
      await page.waitForTimeout(300);
      const m1 = await menu(), cur = await page.evaluate(() => luminaState().cur), file = m1 && (m1.text.match(/^DSC\d+/) || [])[0];
      ok(!!(m1 && file && /Remove from picks|Add to picks/.test(m1.text) && /Next photo/.test(m1.text) && /Save/.test(m1.text)), 'edit menu: right-click on the photo opens it for that photo', m1);
      ok(!!(m1 && new RegExp(file + '\\.xmp · ★★\\n').test(m1.text) || m1 && /Nothing is written/.test(m1.text)), 'edit menu: it says where the pick goes (the .xmp, the rating from prefs)', m1 && m1.text);
      const lm = bridge.canvas.layouts.slice(nM).filter(x => x.visible).pop();
      ok(!!(m1 && lm && lm.holes.some(h => covers(h, m1, lm))), 'edit menu: it is a hole in the native canvas', { m1, holes: lm && lm.holes });
      ok(!!(m1 && lm && lm.holes.some(h => covers(h, m1, lm) && h.r >= 12 && Array.isArray(h.sh) && h.sh.length >= 3 && h.sh.some(l => l.dy >= 20 && l.blur >= 50 && l.a > 0.3) && h.sh.some(l => l.blur === 0 && l.spread > 0))), 'edit menu: its hole is soft (rounded, with every outer layer of its CSS shadow, the ring included)', lm && lm.holes);
      if (process.env.LUMINA_SHOT) await page.screenshot({ path: process.env.LUMINA_SHOT + '/edit-menu-canvas.png' });
      const wasKept = !!(m1 && /Remove from picks/.test(m1.text));
      await page.evaluate(() => { const it = [...document.querySelectorAll('[data-lumina="photo-menu"] [role="menuitem"]')].find(e => /picks/.test(e.textContent)); it && it.click(); });
      await page.waitForTimeout(250);
      const after = await page.evaluate(() => luminaState());
      ok(!(await menu()) && after.keep && after.keep[cur] === !wasKept, 'edit menu: the pick item changes the pick and closes the menu', { cur, wasKept, keep: after.keep });
      await key(page, 'z', { metaKey: true, code: 'KeyZ' }); await page.waitForTimeout(200);
      const th = await page.evaluate(() => { const t = document.querySelectorAll('[data-lumina="filmstrip"] [data-strip-cur="0"]')[0]; if (!t) return null; const b = t.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
      if (th) await page.mouse.click(th.x, th.y, { button: 'right' });
      await page.waitForTimeout(300);
      const m2 = await menu();
      ok(!!(th && m2 && /Edit this photo/.test(m2.text) && m2.y + m2.h <= (await page.evaluate(() => innerHeight))), 'edit menu: right-click on a thumbnail opens it for that photo, inside the window', m2);
      if (process.env.LUMINA_SHOT) await page.screenshot({ path: process.env.LUMINA_SHOT + '/edit-menu-strip.png' });
      await key(page, 'Escape'); await page.waitForTimeout(150);
      ok(!(await menu()), 'edit menu: Esc closes it'); }
    const bridge2 = new Bridge();
    const p2 = await open(browser, bridge2, { prefs: { rating: 2, editIntro: true } });
    ok(await p2.page.evaluate(() => localStorage.getItem('lumina.edit.intro.v1') === '1' && !('editIntro' in __lumina.logic().state.prefs) && __lumina.logic().state.prefs.rating === 2), 'edit intro: a later launch seeds the seen key and not the page\'s prefs');
    await p2.page.evaluate(() => __lumina.logic().setView('edit', true));
    await p2.page.waitForTimeout(400);
    ok(await p2.page.evaluate(() => !document.querySelector('[role="dialog"][aria-label="Editing in Lumina"]')), 'edit intro: that launch opens Edit with no card');
    await p2.page.evaluate(() => __lumina.logic().setPref({ rating: 1 }));
    ok(bridge2.prefs && bridge2.prefs.editIntro === true && bridge2.prefs.rating === 1, 'edit intro: setPrefs on the later launch keeps the flag', bridge2.prefs);
    ok(p2.errors.length === 0, 'edit intro: no page errors on the later launch', p2.errors);
    await p2.ctx.close();
    // Open's tour: its key dies with the web view too, so the Mac keeps `toured` and the next launch has no tour.
    const bridge3 = new Bridge();
    const p3 = await open(browser, bridge3, { prefs: { rating: 3 } });
    ok(await p3.page.evaluate(() => __lumina.logic().state.tour === 0), 'tour: a first launch shows it');
    await p3.page.evaluate(() => __lumina.logic().tourEnd());
    ok(bridge3.prefs && bridge3.prefs.toured === true && bridge3.prefs.rating === 3, 'tour: ending it persists the seen flag in prefs', bridge3.prefs);
    await p3.ctx.close();
    const p4 = await open(browser, bridge3, { prefs: bridge3.prefs });
    ok(await p4.page.evaluate(() => __lumina.logic().state.tour == null && !('toured' in __lumina.logic().state.prefs)), 'tour: the next launch has no tour, and the flag is not one of the page\'s prefs');
    ok(p4.errors.length === 0, 'tour: no page errors', p4.errors);
    await p4.ctx.close();
    // Edit's Masks (prompt 14) through the page, image path: the tab finds the photo's layers (lumina.masks), a
    // click on the subject picks it up (showMask 'lift'; the page draws it, the image path draws nothing), a drag
    // on it is its exposure in the look (mask:subject/ev=…), O shows the mask, esc puts it down, the rail takes it out.
    { const a0 = (bridge.maskAsks || []).length, m0 = bridge.canvas.masks.length;
      await page.evaluate(() => { const t = [...document.querySelectorAll('[role="tab"]')].find(e => e.textContent.trim() === 'Masks'); t && t.click(); });
      await page.waitForTimeout(400);
      const rail = await page.evaluate(() => [...document.querySelectorAll('[data-lumina="mask-rail"] [data-mask]')].map(e => e.getAttribute('data-mask')));
      ok((bridge.maskAsks || []).length > a0 && JSON.stringify(rail) === JSON.stringify(['Subject', 'Background']), 'masks (page): the Masks tab finds the photo\'s layers and lists them on the rail', { rail, asked: (bridge.maskAsks || []).length - a0 });
      const box = await page.evaluate(() => { const r = document.querySelector('[data-lumina-img]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
      const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(300);
      const lifted = await page.evaluate(() => ({ pr: [...document.querySelectorAll('[data-lumina="mask-rail"] [data-mask]')].map(e => e.getAttribute('aria-pressed')), ov: !!document.querySelector('[data-lumina="mask-overlay"]') }));
      const st = bridge.canvas.maskStyles || [], ms = bridge.canvas.masks;
      ok(lifted.pr[0] === 'true' && lifted.pr[1] === 'false' && ms[ms.length - 1] === 'subject' && st[st.length - 1] === 'lift' && lifted.ov,
        'masks (page): a click on the subject picks it up (showMask subject, lift); on the image path the page draws it', { lifted, sent: ms.slice(m0), st: st.slice(-3) });
      const r0 = bridge.renders.length;
      await page.mouse.move(cx, cy); await page.mouse.down(); for (let i = 1; i <= 8; i++) await page.mouse.move(cx, cy - i * 10); await page.mouse.up(); await page.waitForTimeout(500);
      const looks = bridge.renders.slice(r0).map(r => r.look), last = looks[looks.length - 1] || '';
      ok(/mask:subject\/ev=\+0\.50(,|$| )/.test(last) && !/ev:\+0\.50/.test(last.split(' mask:')[0]), 'masks (page): a drag up on it is its own exposure (mask:subject/ev=+0.50), the photo\'s is untouched, and the image path renders it', looks.slice(-2));
      await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', bubbles: true }))); await page.waitForTimeout(150);
      const oDown = (bridge.canvas.maskStyles || []).slice(-1)[0];
      await page.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { key: 'o', code: 'KeyO', bubbles: true }))); await page.waitForTimeout(150);
      const oUp = (bridge.canvas.maskStyles || []).slice(-1)[0];
      ok(oDown === 'overlay' && oUp === 'lift', 'masks (page): holding O shows the mask (overlay), letting go returns to the lift', { oDown, oUp });
      await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))); await page.waitForTimeout(150);
      ok(bridge.canvas.masks[bridge.canvas.masks.length - 1] === null, 'masks (page): esc puts it down (showMask null)', bridge.canvas.masks.slice(-2));
      const r1 = bridge.renders.length;
      await page.evaluate(() => document.querySelector('[data-lumina="mask-rail"] [data-mask="Subject"]').click()); await page.waitForTimeout(150);
      await page.evaluate(() => document.querySelector('[data-lumina="mask-rail"] [data-mask="Subject"]').click()); await page.waitForTimeout(500);
      const outLook = (bridge.renders.slice(r1).map(r => r.look).pop()) || '';
      ok(/mask:subject\/ev=\+0\.50,off=1/.test(outLook), 'masks (page): on the rail, a click picks the layer up and the next takes it out, its settings kept (off=1)', outLook);
      const carried = await page.evaluate(() => { const c = window.LuminaCore; return c.lookString(c.parseLook('mask:subject/ev=+0.50,off=1')); });
      ok(carried === 'mask:subject/ev=+0.50,off=1', 'masks (page): the layer round-trips through the core by its role', carried);
      await page.evaluate(() => { const t = [...document.querySelectorAll('[role="tab"]')].find(e => e.textContent.trim() === 'Light'); t && t.click(); }); await page.waitForTimeout(200); }
    await page.evaluate(() => __lumina.logic().setView('cull', true));
    await page.waitForTimeout(200); }

  await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);

  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? fails + ' FAIL' : 'all ok');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
