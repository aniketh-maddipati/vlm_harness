// Edit is a zoom into the Pick grid, not a step (ruled 2026-12-02): E on the cursor's tile opens Edit over the grid,
// under Pick's own header, the filmstrip is the row the tile came from, Esc (or E again) brings the grid back on the
// same tile with the look on it (the auto-preview path: LuminaCore.lookCss). ⌘3 and luminaStep('edit') stay as aliases;
// the tab strip reads Open · Pick · Save. Entering and leaving is no undo step; a slider move in Edit is one, as before.
// The real page with plumbing.js and the Node stand-in for SetsBridge (the image path): canvasEnter / canvasLayout go as before.
//   node Tests/web/edit-zoom.mjs [--out DIR]   (--out: the three PNGs of the grid, Edit in place, the grid after Esc)
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, LOGIC, deadline, makeJpegs, makeShoot, Bridge } from './lib.mjs';

deadline('edit-zoom.mjs', 300);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const args = process.argv.slice(2), outI = args.indexOf('--out'), OUT = outI >= 0 ? args[outI + 1] : null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const snap = async (page, name) => { if (OUT) fs.writeFileSync(path.join(OUT, name + '.png'), await page.screenshot()); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-edit-zoom-')), dir = path.join(tmp, '2026-09-01'), jpegs = await makeJpegs(browser, 12);
makeShoot(dir, jpegs);
const bridge = new Bridge(); bridge.renderJpeg = jpegs[3];
const { ctx, page, errors } = await open(browser, bridge, { prefs: { rating: 4, adv: true, tsz: 1, enter: true, editIntro: true }, size: [1440, 900] });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
await page.evaluate(`window.__l = ${LOGIC}`);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
const key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
await L(() => { const l = __l(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null, tour: null, glance: false }); l.setView('cull'); }); await wait(600);

const st = () => L(() => {
  const l = __l(), s = l.state, c = l.curCell(), E = window.luminaState && window.luminaState.__owner, q = x => document.querySelector(x);
  const host = q('[data-screen-label="2 Edit"]'), hdr = q('[data-lumina="steps"]'), root = E && E.rootRef && E.rootRef.current;
  const tile = c && q('[data-lumina="tile"][data-id="' + c.id + '"], [data-id="' + c.id + '"]'), img = tile && tile.querySelector('img');
  const row = c ? l.rowCells(c.ri).length : 0;
  return { view: s.view, cur: s.cur, t: c && c.t, ri: c && c.ri, row, large: !!s.large, undo: s.undo.length, edited: [...(l._edited || [])],
    tabs: hdr ? [...hdr.querySelectorAll('[role="tab"]')].map(t => [t.textContent.replace(/⌘\d/, '').trim(), t.getAttribute('aria-selected')]) : null,
    host: host ? (r => ({ top: r.top, h: r.height, w: r.width }))(host.getBoundingClientRect()) : null,
    rootH: root ? root.getBoundingClientRect().height : null, editTop: !!(host && [...host.querySelectorAll('[role="tab"]')].some(t => /^Edit/.test(t.textContent))),
    canvas: !!q('[data-lumina="canvas"]'), strip: E ? E.strip(E.p()).map(g => g.items.length) : null,
    ecur: E ? E.state.cur : null, eundo: E ? E.state.undo.length : null, ev: E && E.p() ? E.val('ev') : null,
    tileF: img ? img.style.filter : null, edSrc: (e => e ? e.getAttribute('src') : null)(tile && tile.querySelector('[data-lumina="edited-tile"]')), dot: !!(tile && tile.querySelector('[data-lumina="edited"]')), flush: typeof l.flushKeys === 'function' };
});

// ——— the grid: Open · Pick · Export, no Edit tab
await key('ArrowRight', 300); await key('ArrowRight', 300);
const g0 = await st();
ok(g0.view === 'cull' && g0.t === 'single' && g0.row >= 2, 'the grid, cursor on a single tile in a row of 2+', g0);
ok(JSON.stringify(g0.tabs) === JSON.stringify([['Open', 'false'], ['Sort', 'true'], ['Export', 'false']]), 'the tab strip reads Open · Sort · Export, Sort on; no Edit tab (Save is ⌘S, local)', g0.tabs);
ok(g0.flush, 'flushKeys is still the page\'s (menu shortcuts run the queued keys first)');
await snap(page, '1-grid');

// ——— E: Edit opens over the grid, under Pick's header, on this photo, the filmstrip is this row
const nEnter = bridge.canvas.entered.length, nLay = bridge.canvas.layouts.length;
await key('KeyE', 1500);
const e1 = await st();
ok(e1.view === 'edit' && e1.ecur === g0.cur, 'E opens Edit on the cursor\'s photo', { view: e1.view, ecur: e1.ecur, cur: g0.cur });
ok(e1.host && Math.round(e1.host.top) === 52 && Math.round(e1.host.h) === 900 - 52 && e1.rootH && Math.abs(e1.rootH - e1.host.h) <= 1, 'Edit sits under the 52 px header and fills the window below it; its root takes the host\'s height', e1.host, e1.rootH);
ok(e1.tabs && e1.tabs.length === 3 && e1.tabs[1][1] === 'true' && !e1.editTop, 'Pick\'s header stays with Pick on; Edit draws no top bar of its own', { tabs: e1.tabs, editTop: e1.editTop });
ok(e1.canvas && e1.strip && e1.strip.length === 1 && e1.strip[0] === g0.row, 'the canvas is there and the filmstrip is the row the tile came from', { strip: e1.strip, row: g0.row });
ok(e1.undo === g0.undo, 'entering Edit is not a Pick undo step', [g0.undo, e1.undo]);
const ent = bridge.canvas.entered.slice(nEnter).find(x => x.rel), lay = bridge.canvas.layouts.slice(nLay).find(x => x.visible);
ok(ent && /DSC0\d+\.ARW$/.test(ent.rel) && lay && lay.visible === true && lay.w > 0 && lay.h > 0 && lay.y >= 52, 'canvasEnter and a visible canvasLayout went to the Mac, the rect below the header', { ent: ent && ent.rel, lay });
await snap(page, '2-edit');

// ——— one slider move is one Edit undo step
await key('Shift+Period', 400);
const e2 = await st();
ok(e2.eundo === e1.eundo + 1 && e2.ev > 0, '⇧. nudges Exposure: one Edit undo step', { before: e1.eundo, after: e2.eundo, ev: e2.ev });
await snap(page, '2b-edit-slider');

// ——— Esc: the grid is back on the same tile, the look on it, no Pick undo step
await key('Escape', 1200);
let b1 = await st();
for (let k = 0; k < 40 && !b1.edSrc; k++) { await wait(50); b1 = await st(); }
ok(b1.view === 'cull' && b1.cur === g0.cur && !b1.large, 'Esc brings the grid back on the same tile', { view: b1.view, cur: b1.cur, was: g0.cur });
// With the Mac the tile shows its render of the look over the original (Sort's edited tiles, sort-edited.mjs), not the CSS stand-in.
ok(b1.edSrc && /base=jpeg/.test(b1.edSrc) && /look=[^&]*ev%3A%2B/.test(b1.edSrc) && !/brightness/.test(b1.tileF || '') && b1.dot && b1.edited.includes(g0.cur), 'the tile shows the look (the Mac\'s render, exposure up) and the edited dot', { edSrc: b1.edSrc, tileF: b1.tileF, dot: b1.dot, edited: b1.edited });
ok(b1.undo === g0.undo, 'leaving Edit is not a Pick undo step', [g0.undo, b1.undo]);
const last = bridge.canvas.layouts[bridge.canvas.layouts.length - 1];
ok(last && last.visible === false && !(await st()).canvas, 'the last canvasLayout hides the canvas; no Edit canvas element is left', last);
await snap(page, '3-grid-back');

// ——— E again leaves too; ⌘3 and luminaStep stay as aliases
await key('KeyE', 1200); let s = await st();
ok(s.view === 'edit', 'E again opens Edit', s.view);
await key('KeyE', 1000); s = await st();
ok(s.view === 'cull' && s.cur === g0.cur, 'E in Edit (nothing open there) comes back to the grid', { view: s.view, cur: s.cur });
await key('Meta+Digit3', 1200); s = await st();
ok(s.view === 'edit' && s.ecur === g0.cur, '⌘3 still opens Edit, on the cursor\'s photo', { view: s.view, ecur: s.ecur });
await key('Escape', 1000);
const viaHook = await L(() => window.luminaStep('edit')); await wait(1200); s = await st();
ok(viaHook === true && s.view === 'edit', 'luminaStep(\'edit\') still enters Edit', { viaHook, view: s.view });
await L(() => window.luminaStep('pick')); await wait(1000); s = await st();
ok(s.view === 'cull', 'luminaStep(\'pick\') leaves it', s.view);

// ——— moving in Edit: the grid cursor follows
await key('KeyE', 1200); await key('ArrowRight', 500); const moved = (await st()).ecur;
await key('Escape', 1000); s = await st();
ok(moved !== g0.cur && s.cur === moved, 'after → in Edit, Esc lands the grid cursor on the photo Edit was on', { moved, cur: s.cur });
await key('ArrowLeft', 300);

// ——— from the large view: E edits, Esc comes back to the large view, Esc again to the grid
await key('Space', 600); s = await st();
ok(s.large, 'Space opens the large view', s);
await key('KeyE', 1200); s = await st();
ok(s.view === 'edit' && s.ecur === g0.cur, 'E in the large view opens Edit on that photo', { view: s.view, ecur: s.ecur });
await key('Escape', 1000); s = await st();
ok(s.view === 'cull' && s.large && s.cur === g0.cur, 'Esc returns to the large view it came from', { view: s.view, large: s.large });
await key('Escape', 500); s = await st();
ok(s.view === 'cull' && !s.large, 'Esc again closes the large view', s.large);

// ——— a stack: E edits the stack's shown frame
const stack = await L(() => { const l = __l(), c = l.layout().cells.find(x => x.t === 'stack'); if (c) l.setState({ cur: c.id, open: null }); return c ? c.id : null; }); await wait(400);
if (stack) { await key('KeyE', 1200); s = await st(); ok(s.view === 'edit' && s.ecur === stack, 'E on a stack opens Edit on its shown frame', { ecur: s.ecur, stack }); await key('Escape', 1000); }

// ——— the walk through the keepers carries the last look across rows (owner 2026-12-03, "Edit inside Sort"): a keeper with no
// look of its own and none in its row is offered the last look (shown, not written); ⏎ takes it and moves on (one undo step),
// → passes it, a slider takes it and changes it, ⌘Z brings the offer back
{
  const first = await L(() => { const l = __l(); l.setState({ large: false }); const c = l.layout().cells.find(x => x.ri === l.layout().rows.find(r => !r.hide).ri); l.setState({ cur: c.id }); return c.id; }); await wait(300);
  for (const k of ['Enter', 'ArrowRight', 'Enter', 'Enter']) await key(k, 250);
  await key('Meta+ArrowRight', 300); for (const k of ['Enter', 'Enter']) await key(k, 250);
  await L(id => __l().setState({ cur: id }), first); await wait(300);
  await key('KeyE', 1500);
  const ed = () => L(() => { const E = window.luminaState.__owner, p = E.p(), k = E.key(p), note = (document.body.innerText.match(/(Matched to|The last look)[^\n]*/) || [''])[0];
    return { cur: p.id, ri: p.ri, own: !!E.state.looks[k], tag: E.state.tags[k] || '', ev: E.val('ev'), offer: E.state.offer ? E.state.offer.id : null, offerEv: E.state.offer ? E.state.offer.L.ev ?? 0 : null, note, undo: E.state.undo.length, order: E.order().map(q => q.id) }; });
  await L(() => { const E = window.luminaState.__owner; E._last = null; E._lastP = null; E.setState({ looks: {}, tags: {}, offer: null }); }); await wait(300);
  let w = await ed();
  ok(w.order.length >= 3 && new Set(w.order.map(id => id)).size === w.order.length, 'Edit walks the keepers (' + w.order.join(' ') + ')', w.order);
  await key('Shift+Period', 400); const src = await ed();
  ok(src.own && src.ev > 0, 'a look on the first keeper', src);
  let hop = null; for (let i = 0; i < w.order.length && !hop; i++) { await key('ArrowRight', 600); const x = await ed(); if (x.ri !== src.ri) hop = x; }
  // The offer is shown at once and takes the two photos' Auto difference when both are measured (each when its preview has
  // loaded): wait for that before reading it, however long the previews took.
  const shifted = () => L(() => { const E = window.luminaState.__owner, p = E.p(), q = E.data.byId[E._lastP], S = E._st || {}, o = E.state.offer;
    if (!p || !q || !S[p.id] || !S[q.id] || !o || o.id !== p.id) return false; const f = E.offerFor(p, E.state.looks, E.state.tags); return !!f && JSON.stringify(f.L) === JSON.stringify(o.L); });
  if (hop) { let t = 0; while (t < 8000 && !(await shifted())) { await wait(100); t += 100; } ok(await shifted(), 'the offer takes its shift once both photos are measured (' + t + ' ms)'); hop = await ed(); }
  ok(hop && hop.offer === hop.cur && !hop.own && hop.ev !== 0 && /The last look, from DSC\d+, offered: ⏎ takes it, → passes\./.test(hop.note), 'the first keeper of the next row is offered the last look: shown on it, not written, the note says so', hop);
  await key('ArrowRight', 600); const passed = await L(id => { const E = window.luminaState.__owner; return !!E.state.looks[E.key(E.data.byId[id])]; }, hop.cur);
  ok(!passed, '→ passes the offer: the photo keeps no look', passed);
  await key('ArrowLeft', 600); w = await ed();
  ok(w.cur === hop.cur && w.offer === hop.cur && !w.own, '← back: offered again', w);
  // The offer moves by the two photos' Auto difference only once both are measured; it is the same look on every visit.
  const sh = await L(() => { const E = window.luminaState.__owner, p = E.p(), q = E.data.byId[E._lastP], S = E._st || {}; return { both: !!(S[p.id] && S[q.id]), want: +(E._last.ev + E.autoOf(p).ev - E.autoOf(q).ev).toFixed(2) }; });
  ok(sh.both && Math.abs(w.offerEv - hop.offerEv) < 1e-6 && Math.abs(w.offerEv - sh.want) < 0.051, 'the offer is shifted by both photos\' Auto, measured, and is the same on the way back', { first: hop.offerEv, back: w.offerEv, want: sh.want });
  await key('Shift+Period', 400); w = await ed();
  ok(w.own && w.offer === null && Math.abs(w.ev - (hop.ev + 0.25)) < 0.06, 'a slider takes the offer and changes it: one look of its own', { ev: w.ev, offered: hop.ev });
  await L(() => window.luminaEdit.undo()); await wait(500); w = await ed();
  ok(w.cur === hop.cur && !w.own && w.offer === hop.cur, '⌘Z: no look again, the offer is back', w);
  const u0 = w.undo; await key('Enter', 900); const took = await L(id => { const E = window.luminaState.__owner, k = E.key(E.data.byId[id]); return { own: !!E.state.looks[k], tag: E.state.tags[k] || '' }; }, hop.cur); w = await ed();
  ok(took.own && /^last:DSC\d+/.test(took.tag) && w.cur !== hop.cur && w.undo === u0 + 1, '⏎ takes the offer and moves to the next keeper, one undo step', { took, cur: w.cur, undo: [u0, w.undo] });
  await L(() => window.luminaEdit.undo()); await wait(500); w = await ed();
  ok(w.cur === hop.cur && !w.own && w.offer === hop.cur, '⌘Z after ⏎: back on that photo, offered again', w);
  await key('Escape', 1200); const g = await st();
  ok(g.view === 'cull' && g.cur === hop.cur && !g.edited.includes(hop.cur), 'esc: the grid on that photo; an offer never taken leaves no edited dot', { view: g.view, cur: g.cur, edited: g.edited });
}

ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `FAIL ${fails.length}` : 'PASS');
process.exit(fails.length ? 1 : 0);
