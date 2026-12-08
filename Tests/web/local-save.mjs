// Save is local (owner 2026-12-03: "implement localized save. save is saving all and going straight to export, that's a bit too
// much"). ⌘S writes decisions only (ratings and labels, the sidecars beside the RAWs) for where you are: the selection, else the
// open stack or a view, else the cursor's row, else the shoot. One chip widens it one step; ⌘Z takes it back off the photos; it
// never opens Export, which is ⌘4 with the same scope minus the row. The real page with plumbing.js and the Node stand-in for
// SetsBridge (lib.mjs), on synthetic ARWs; sidecars are real files in a temp folder.
//   node Tests/web/local-save.mjs [--shots DIR]   (--shots: a row save and a view save as PNGs)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, makeJpegs, makeShoot, Bridge, open, deadline } from './lib.mjs';

deadline('local-save.mjs', 180);
let fails = 0;
const ok = (c, m, extra) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  got ' + JSON.stringify(extra) : '')); };
const shotsAt = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;

const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const tmp = fs.mkdtempSync(path.join(process.env.LUMINA_HARNESS_TMP || os.tmpdir(), 'lumina-localsave-'));
const bridge = new Bridge();
const { page, errors } = await open(browser, bridge, { prefs: { rating: 3, tsz: 1, enter: true }, size: [1440, 900] });
const jpegs = await makeJpegs(browser, 12);
const shoot = path.join(tmp, '2026-09-01');
makeShoot(shoot, [jpegs[0], jpegs[0], jpegs[0], jpegs[0], jpegs[0]].concat(jpegs.slice(5)));   // the 10:00 burst: one picture five times, so it stacks
bridge.pending = shoot; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull', true); l._landT = 0; l.setState({ tour: null, glance: false, prefsOn: false, faq: false, hideHints: false, readNote: null }); });
await page.waitForTimeout(300);

const L = (f, a) => page.evaluate(f, a);
const wait = ms => page.waitForTimeout(ms);
const key = async (k, ms = 150) => { await page.keyboard.press(k); await wait(ms); };
// every sidecar on disk, as names relative to the shoot
const xmps = () => { const out = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.xmp$/i.test(e.name)) out.push(path.relative(shoot, p)); } }; walk(shoot); return out.sort(); };
const clean = () => { const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.xmp(\.lumina-bak)?$/i.test(e.name)) fs.rmSync(p); } }; walk(shoot); };
const xmpOf = ids => L(ids => { const B = __lumina.logic().data.byId; return ids.map(i => { const q = String(B[i].path || B[i].file).replace(/\.[^.\/]+$/, '') + '.xmp'; return q.split('/').slice(1).join('/'); }).sort(); }, ids);
const fresh = () => L(() => { const l = __lumina.logic(); l.setState({ marks: {}, stars: {}, labels: {}, xsaved: {}, sel: {}, tsel: {}, open: null, tv: null, sl: null, undo: [], redo: [] }); }).then(() => { clean(); return wait(150); });
const saved = () => page.waitForFunction(() => { const s = __lumina.logic().state.sl; return !!(s && !s.busy); }, null, { timeout: 8000 }).then(() => wait(80), () => {});
const line = () => L(() => { const f = document.querySelector('[data-lumina="footer"]'), c = document.querySelector('[data-lumina="save-widen"]'); return { foot: f ? f.textContent : '', chip: c ? c.textContent : '', view: __lumina.logic().state.view, run: !!(__lumina.logic().state.ex || {}).run }; });
const keep = ids => L(ids => { const l = __lumina.logic(), m = { ...l.state.marks }; ids.forEach(i => { m[i] = 'keep'; }); l.setState({ marks: m }); }, ids);

const R = await L(() => { const l = __lumina.logic(); return l.data.R.map(r => ({ hm: String(r.m.time || '').slice(0, 5), ids: r.ids.slice() })); });
const R2 = R.filter(r => r.ids.length >= 3);
ok(R2.length >= 2, 'the shoot has two rows of 3 or more (' + R.map(r => r.hm + ' · ' + r.ids.length).join(', ') + ')', R);
const [r1, r2] = R2;

// ——— the cursor's row: exactly its decided photos, nothing else; Sort stays; no export runs
await fresh();
await keep([r1.ids[0], r2.ids[0], r2.ids[1]]);
await L(i => { const l = __lumina.logic(); l.setState({ cur: l.cellIdOf(i) }); }, r2.ids[r2.ids.length - 1]); await wait(150);
await key('Meta+KeyS'); await saved();
let ln = await line();
ok(JSON.stringify(xmps()) === JSON.stringify(await xmpOf([r2.ids[0], r2.ids[1]])), 'row: ⌘S writes the 2 decided photos of the cursor\'s row, nothing in the other rows', xmps());
ok(ln.foot.startsWith('Save row ' + r2.hm + ' · ' + r2.ids.length) && /2 saved/.test(ln.foot), 'row: the line reads "Save row ' + r2.hm + ' · ' + r2.ids.length + ' · 2 saved…"', ln);
ok(ln.chip === 'shoot · 3 kept', 'row: one quiet chip widens it: "shoot · 3 kept"', ln);
ok(ln.view === 'cull' && !ln.run, 'row: Save never opens Export (Sort stays, no export runs)', ln);
ok(!fs.readdirSync(shoot).some(n => /jpe?g/i.test(n)) && !fs.existsSync(path.join(tmp, 'JPEG')), 'row: no JPEG, no copy: decisions only');
if (shotsAt) { fs.mkdirSync(shotsAt, { recursive: true }); await page.screenshot({ path: path.join(shotsAt, '01-row-save.png') }); }
const xs1 = await L(() => Object.keys(__lumina.logic().state.xsaved || {}).length);
// ⌘Z: one step takes the save back off the photos; the files stay (each earlier one is its .lumina-bak)
const u0 = await L(() => __lumina.logic().state.undo.length);
await key('Meta+KeyZ', 200);
const after = await L(() => ({ xs: Object.keys(__lumina.logic().state.xsaved || {}).length, u: __lumina.logic().state.undo.length, t: __lumina.logic().state.toast || '' }));
ok(xs1 === 2 && after.xs === 0 && after.u === u0 - 1, '⌘Z: one step, the 2 photos are unsaved again', [xs1, after]);
ok(/the files stay/.test(after.t) && xmps().length === 2, '⌘Z: says the files stay as written; they do', [after.t, xmps()]);
const marks = await L(ids => ids.map(i => __lumina.logic().state.marks[i]), [r2.ids[0], r2.ids[1]]);
ok(marks.every(m => m === 'keep'), '⌘Z undid the save only: the keeps stay', marks);

// ——— the chip: row → shoot, every decided photo
await fresh();
await keep([r1.ids[0], r2.ids[0]]);
await L(i => { const l = __lumina.logic(); l.setState({ cur: l.cellIdOf(i) }); }, r1.ids[r1.ids.length - 1]); await wait(150);
await key('Meta+KeyS'); await saved();
ok(JSON.stringify(xmps()) === JSON.stringify(await xmpOf([r1.ids[0]])), 'chip: first the row (1 photo)', xmps());
await page.click('[data-lumina="save-widen"]'); await wait(100); await saved();
ln = await line();
ok(JSON.stringify(xmps()) === JSON.stringify(await xmpOf([r1.ids[0], r2.ids[0]])) && ln.foot.startsWith('Save shoot · 2 kept') && !ln.chip, 'chip: then the shoot (2 photos), no chip past the shoot', [xmps(), ln]);

// ——— the selection wins over the row: only its decided photos
await fresh();
await keep([r1.ids[0], r1.ids[1], r2.ids[0]]);
await L(ids => { const l = __lumina.logic(); l.setState({ sel: Object.fromEntries(ids.map(i => [l.cellIdOf(i), true])), cur: l.cellIdOf(ids[0]) }); }, [r2.ids[0], r2.ids[1]]); await wait(150);
const selIds = await L(() => __lumina.logic().slScopes()[0]);
await key('Meta+KeyS'); await saved(); ln = await line();
ok(selIds.k === 'sel' && JSON.stringify(xmps()) === JSON.stringify(await xmpOf([r2.ids[0]])), 'selection: ⌘S writes the selection\'s 1 decided photo, not the row\'s other keeps', [selIds, xmps()]);
ok(ln.foot.startsWith('Save 2 selected') && ln.chip === 'row ' + r2.hm + ' · ' + r2.ids.length, 'selection: "Save 2 selected …", the chip widens to the row', ln);

// a closed stack in the selection counts as all its frames
// (a shoot this small lays every frame out on its own: then one frame selected is that frame)
const sc0 = await L(() => { const l = __lumina.logic(), c = l.layout().cells.find(c => c.t === 'stack') || l.layout().cells.find(c => c.gid && l.data.G[c.gid] && l.data.G[c.gid].frames.length > 1) || l.layout().cells.find(c => { const p = l.data.byId[c.id], g = p && l.data.G[p.gid]; return g && g.frames.length > 1; }); l.setState({ sel: { [c.id]: true } }); return { t: c.t, n: (l.data.G[c.gid || l.data.byId[c.id].gid] || { frames: [] }).frames.length }; }); await wait(100);
const ss = await L(() => __lumina.logic().slScopes()[0]);
ok(ss.k === 'sel' && (sc0.t === 'stack' ? ss.ids.length === sc0.n && ss.t === sc0.n + ' selected' : ss.ids.length === 1 && ss.t === '1 selected'), sc0.t === 'stack' ? 'a closed stack selected: its frames are in the save' : 'a burst laid out frame by frame: one frame selected is that frame', [sc0, ss]);
await L(() => __lumina.logic().setState({ sel: {} }));

// ——— an open stack: its frames
await fresh();
const st = await L(() => { const l = __lumina.logic(), g = Object.values(l.data.G).find(g => g.frames.length >= 3); return g ? { gid: g.gid, ids: g.frames.map(f => f.id) } : null; });
ok(!!st, 'the shoot has a stack of 3 or more', st);
if (st) {
  await keep([st.ids[1], r2.ids[0]]);
  await L(st => { __lumina.logic().openStack(st.gid); }, st); await wait(250);
  await key('Meta+KeyS'); await saved(); ln = await line();
  ok(JSON.stringify(xmps()) === JSON.stringify(await xmpOf([st.ids[1]])) && ln.foot.startsWith('Save this stack · ' + st.ids.length), 'open stack: "Save this stack · ' + st.ids.length + '", its 1 decided frame only', [xmps(), ln]);
  await L(() => __lumina.logic().closeStack()); await wait(150);
}

// ——— a temporary view: its photos
await fresh();
const vIds = [r1.ids[0], r1.ids[2], r2.ids[0], r2.ids[2]];
await keep([r1.ids[0], r2.ids[2], r2.ids[1]]);
const tv = await L(ids => __lumina.logic().tvOpen('grid', ids), vIds); await wait(300);
ok(tv && tv.ok, 'a grid view of 4 photos opens', tv);
await key('Meta+KeyS'); await saved(); ln = await line();
ok(JSON.stringify(xmps()) === JSON.stringify(await xmpOf([r1.ids[0], r2.ids[2]])) && ln.foot.startsWith('Save this view · 4'), 'view: "Save this view · 4", its 2 decided photos, not the keep outside it', [xmps(), ln]);
if (shotsAt) await page.screenshot({ path: path.join(shotsAt, '02-view-save.png') });
await L(() => __lumina.logic().tvClose(true)); await wait(200);

// ——— nothing decided: nothing written, said so
await fresh();
await key('Meta+KeyS'); await saved(); ln = await line();
ok(!xmps().length && /nothing decided/.test(ln.foot), 'nothing decided: no file, the line says so', [xmps(), ln]);

// ——— never on a card
await fresh(); await keep([r1.ids[0]]);
await L(() => { window.lumina.readingCard = true; }); await key('Meta+KeyS'); await wait(300); ln = await line();
await L(() => { window.lumina.readingCard = false; });
ok(!xmps().length && /card/.test(ln.foot), 'on a card: nothing written, the line says why', [xmps(), ln]);

// ——— File ▸ Save (the menu) is the same ⌘S
await fresh(); await keep([r1.ids[0]]);
await L(i => { const l = __lumina.logic(); l.setState({ cur: l.cellIdOf(i) }); }, r1.ids[0]); await wait(100);
await L(() => window.luminaCommand('save')); await saved(); ln = await line();
ok(xmps().length === 1 && ln.foot.startsWith('Save row ' + r1.hm), 'File ▸ Save: the menu item is ⌘S', [xmps(), ln]);

// ——— Export: its own step (⌘4), named Export, the same scope minus the row; ⌘S never got there
await fresh(); await keep([r1.ids[0], r1.ids[5], r2.ids[0]]);
const tabs = await L(() => [...document.querySelectorAll('[role="tab"]')].map(n => n.textContent.trim()).filter(Boolean));
ok(tabs.some(t => t.startsWith('Export')) && !tabs.some(t => t.startsWith('Save')), 'the step tab reads Export (no Save tab)', tabs);
await L(i => { const l = __lumina.logic(); l.setState({ cur: l.cellIdOf(i) }); }, r2.ids[0]); await wait(100);
await key('Meta+Digit4', 400);
let ex = await L(() => { const l = __lumina.logic(), el = document.querySelector('[data-lumina="export-line"]'), b = document.querySelector('[data-lumina="handoff-primary"]'); return { view: l.state.view, sc: l.state.exSc, n: l.saveIds().length, t: el ? el.textContent : '', btn: b ? b.textContent : '' }; });
ok(ex.view === 'export' && !ex.sc && ex.n === 3 && !/^Export /.test(ex.t), '⌘4 from a row: Export takes the shoot (3 kept), the row is Save\'s alone', ex);
ok(/Export/.test(ex.btn) && !/Save/.test(ex.btn), 'Export\'s button reads Export', ex.btn);
await key('Meta+Digit2', 300);
await L(ids => { const l = __lumina.logic(); l.setState({ sel: Object.fromEntries(ids.map(i => [l.cellIdOf(i), true])) }); }, [r1.ids[5], r2.ids[1]]); await wait(100);
await key('Meta+Digit4', 400);
ex = await L(() => { const l = __lumina.logic(), el = document.querySelector('[data-lumina="export-line"]'), c = document.querySelector('[data-lumina="export-widen"]'); return { sc: l.state.exSc && l.state.exSc.k, n: l.saveIds().length, t: el ? el.textContent : '', chip: c ? c.textContent : '' }; });
ok(ex.sc === 'sel' && ex.n === 1 && ex.t.startsWith('Export 2 selected · 1 keep') && ex.chip === 'shoot · 3 kept', '⌘4 with a selection: "Export 2 selected · 1 keep", chip "shoot · 3 kept"', ex);
await page.click('[data-lumina="export-widen"]'); await wait(200);
ex = await L(() => { const l = __lumina.logic(), el = document.querySelector('[data-lumina="export-line"]'); return { sc: l.state.exSc, n: l.saveIds().length, t: el ? el.textContent : '' }; });
ok(!ex.sc && ex.n === 3 && ex.t.startsWith('3 keeps'), 'Export\'s chip: the whole shoot (3 keeps)', ex);
await key('Escape', 300);

ok(!errors.length, 'no page errors', errors);
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? fails + ' FAIL' : 'all ok');
process.exit(fails ? 1 : 0);
