// Sort's edited tiles (owner 2026-12-03: "if i edit something i want to see that in the sort, with the option to show the original if i
// wanted"). The real page with plumbing.js and the Node stand-in for SetsBridge (lib.mjs), on synthetic ARWs:
//   · a photo edited in Edit shows its look on its Sort tile: the Mac's render of the look on the embedded JPEG (lumina://render, base=jpeg,
//     lane=sort, never a RAW), faded in over the original, which stays drawn until then (never a blank tile); the edited dot stays;
//   · \ (Edit's own \): a tap shows the originals on every tile and in the large view, again the edits; held, the originals until let go;
//     View ▸ Show Originals does the same;
//   · reopen: the look comes back from the session (the app's web view keeps no localStorage past a relaunch) and the tile from the
//     shoot's kept renders, without rendering again; \ still shows the original.
//   node Tests/web/sort-edited.mjs        (LUMINA_SHOTS=<dir>: screenshots)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, makeJpegs, makeShoot, Bridge, open, deadline, LOGIC } from './lib.mjs';

deadline('sort-edited.mjs', 240);
let fails = 0;
const ok = (c, m, extra) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  got ' + JSON.stringify(extra) : '')); };
const OUT = process.env.LUMINA_SHOTS || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });

const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const tmp = fs.mkdtempSync(path.join(process.env.LUMINA_HARNESS_TMP || os.tmpdir(), 'lumina-sort-edited-'));
const jpegs = await makeJpegs(browser, 12);
const shoot = path.join(tmp, '2026-09-01');
makeShoot(shoot, jpegs);
const bridge = new Bridge(); bridge.renderJpeg = jpegs[3]; bridge.editedJpeg = jpegs[7]; bridge.editedDelayMs = 150;
const { page, errors } = await open(browser, bridge, { prefs: { rating: 3, tsz: 1, enter: true, editIntro: true }, size: [1440, 900] });
const snap = async name => { if (OUT) fs.writeFileSync(path.join(OUT, name + '.png'), await page.screenshot()); };
const loaded = () => page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
bridge.pending = shoot; await page.evaluate(() => __lumina.openFolder());
await loaded();
await page.evaluate(`window.__l = ${LOGIC}`);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
const key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
await L(() => { const l = __l(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null, tour: null, glance: false }); l.setView('cull'); l._landT = 0; }); await wait(500);

// What one tile shows: the original <img>, the edit over it, the edited dot.
const tile = i => L(i => {
  const n = document.querySelector('[data-tile="' + i + '"]'); if (!n) return null;
  const imgs = [...n.querySelectorAll('img')], orig = imgs.find(x => !x.dataset.lumina), ed = n.querySelector('[data-lumina="edited-tile"]'), dot = n.querySelector('[data-lumina="edited"]');
  return { orig: orig ? { src: orig.getAttribute('src'), op: +getComputedStyle(orig).opacity, f: orig.style.filter } : null,
    ed: ed ? { src: ed.getAttribute('src'), op: +getComputedStyle(ed).opacity, done: ed.complete && ed.naturalWidth > 0 } : null,
    dot: dot ? getComputedStyle(dot).backgroundColor : null };
}, i);
const st = () => L(() => { const l = __l(), s = l.state; return { view: s.view, cur: s.cur, large: !!s.large, orig: !!s.orig, edited: [...(l._edited || [])], toast: s.toast || '' }; });

// ——— Edit one photo: E, Exposure up one step, esc
await key('ArrowRight', 250); await key('ArrowRight', 250);
const g0 = await st(), id = g0.cur;
ok(g0.view === 'cull' && !!id, 'the grid, cursor on a photo', g0);
const t0 = await tile(id);
ok(t0 && t0.orig && !t0.ed && !t0.dot, 'before Edit: the original only, no edit, no edited dot', t0);
await snap('0-before');
await key('KeyE', 1500);
await key('Shift+Period', 400);
const n0 = bridge.edited.length;
const tEsc = Date.now();
await key('Escape', 0);
// Every 20 ms until the edit has faded in: the original never leaves (no blank tile).
const samples = [];
let tIn = null;
for (let k = 0; k < 150; k++) {
  const t = await tile(id); samples.push(t);
  if (t && t.ed && t.ed.done && t.ed.op >= 0.99) { tIn = Date.now() - tEsc; break; }
  await wait(20);
}
const b1 = samples[samples.length - 1], b1s = await st();
const ask = bridge.edited[n0];
ok(b1s.view === 'cull' && b1s.edited.includes(id), 'esc: back in Sort, the photo is edited', b1s);
ok(tIn != null && b1.ed && /\/render\//.test(b1.ed.src) && /base=jpeg/.test(b1.ed.src) && /lane=sort/.test(b1.ed.src) && /look=[^&]*ev%3A/.test(b1.ed.src), 'the tile shows the Mac\'s render of the look (lumina://render, base=jpeg, lane=sort, the look\'s ev)', b1 && b1.ed);
ok(ask && ask.px === 720 && ask.o > 0 && ask.l > 0 && ask.kept === false, 'the render is the embedded JPEG\'s byte range at the tile size (720), no RAW, rendered once', ask);
ok(samples.filter(Boolean).length > 3 && samples.filter(Boolean).every(t => t.orig && t.orig.op >= 0.99), 'the original stays drawn under the edit the whole time: never a blank tile', samples.map(t => t && t.orig && t.orig.op));
ok(samples.some(t => t && t.ed && t.ed.op > 0.01 && t.ed.op < 0.99) || samples.filter(t => t && t.ed).length >= 2, 'the edit fades in over the original (the page\'s 180 ms fade)', samples.map(t => t && t.ed && t.ed.op));
ok(b1.orig && !/brightness/.test(b1.orig.f || ''), 'with the Mac, the CSS stand-in is not laid on the original as well', b1.orig);
ok(b1.dot && b1.dot !== 'rgba(0, 0, 0, 0)', 'the edited dot is on the tile', b1.dot);
console.log('     first edited tile ' + tIn + ' ms after esc (stand-in render ' + bridge.editedDelayMs + ' ms)');
await snap('1-edited');

// ——— \ tapped: every tile shows its original; the dot goes hollow; again: the edits
await key('Backslash', 350);
let t = await tile(id), s = await st();
ok(s.orig && t.ed && t.ed.op < 0.01 && t.orig.op >= 0.99, '\\ (tap): the original shows, the edit faded out', { s, t });
ok(t.dot === 'rgba(0, 0, 0, 0)', '\\: the edited dot is hollow while the originals show', t.dot);
ok(/originals/i.test(s.toast), '\\: the footer says originals', s.toast);
await snap('2-originals');
// the large view honours it
await key('Space', 500);
const big = () => L(() => { const im = document.querySelector('[data-lumina="large-view"] img'); return im ? im.getAttribute('src') : null; });
let bs = await big();
ok(bs && !/\/render\//.test(bs), 'large view with originals on: the embedded preview, not the edit', bs);
await key('Backslash', 350);
let bs2 = null; for (let k = 0; k < 50 && !(bs2 && /base=jpeg/.test(bs2)); k++) { bs2 = await big(); await wait(30); }
ok(bs2 && /\/render\//.test(bs2) && /base=jpeg/.test(bs2), 'large view, \\ again: the edit', bs2);
const frame = await L(i => { const f = document.querySelector('[data-lumina="large-frame"][data-id="' + i + '"] div'); return f ? f.style.backgroundImage : null; }, id);
ok(frame && /base=jpeg/.test(frame), 'large view: its frame strip shows the edit too', frame);
await snap('3-large-edited');
await key('Space', 500);
t = await tile(id); s = await st();
ok(!s.orig && t.ed && t.ed.op >= 0.99, 'back in the grid: the edits show', { s, t });

// ——— \ held: the originals while held, the edits after
await page.keyboard.down('Backslash'); await wait(500);
const held = await tile(id), hs = await st();
await page.keyboard.up('Backslash'); await wait(350);
const rel = await tile(id), rs = await st();
ok(hs.orig && held.ed.op < 0.01, '\\ held: the originals while it is down', { hs, op: held.ed.op });
ok(!rs.orig && rel.ed.op >= 0.99, '\\ let go: the edits again', { rs, op: rel.ed.op });

// ——— View ▸ Show Originals: the same toggle
await L(() => window.luminaCommand('originals')); await wait(300);
s = await st(); t = await tile(id);
ok(s.orig && t.ed.op < 0.01, 'View ▸ Show Originals: the originals', { s, op: t.ed.op });
await L(() => window.luminaCommand('originals')); await wait(300);
s = await st(); t = await tile(id);
ok(!s.orig && t.ed.op >= 0.99, 'Show Originals again: the edits', { s, op: t.ed.op });

// ——— Reopen as after a relaunch: the page's own storage gone, the look from the session, the tile from the kept renders
await wait(700);   // the session's next tick
const sid = Object.keys(bridge.sessions).pop(), saved = sid && JSON.parse(bridge.sessions[sid]);
const lk = saved && saved.edit && saved.edit.looks && Object.entries(saved.edit.looks);
ok(lk && lk.length === 1 && /DSC0\d+\.ARW$/.test(lk[0][0]) && lk[0][1] && lk[0][1].ev > 0, 'session: Edit\'s look saved by path', saved && saved.edit);
await L(() => __lumina.closeShoot()); await wait(200);
await L(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('lumina-edit.')) localStorage.removeItem(k); });
await page.reload(); await page.waitForFunction(() => window.__lumina && __lumina.ready(), null, { timeout: 30000 });
await page.evaluate(`window.__l = ${LOGIC}`);
const n1 = bridge.edited.length;
await L(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); l.libOpen(l.recents()[0]); });
await loaded(); await wait(300);
await L(() => { const l = __l(); l.setView('cull'); }); await wait(200);
let r1 = null; const tR = Date.now();
for (let k = 0; k < 100; k++) { r1 = await tile(id); if (r1 && r1.ed && r1.ed.done && r1.ed.op >= 0.99) break; await wait(20); }
const again = bridge.edited.slice(n1);
ok(r1 && r1.ed && /base=jpeg/.test(r1.ed.src) && r1.ed.op >= 0.99 && r1.dot, 'reopen: the edited tile and its dot are back', r1);
ok(again.length >= 1 && again.every(r => r.kept), 'reopen: the tile comes from the shoot\'s kept renders, nothing rendered again', again);
console.log('     reopen: edited tile ' + (Date.now() - tR) + ' ms after the shoot was on screen');
await key('Backslash', 350);
t = await tile(id);
ok(t.ed && t.ed.op < 0.01 && t.orig.op >= 0.99, 'reopen: \\ still shows the original', t);
await key('Backslash', 350);

// ——— a photo without a look asks for nothing; the prototype (no Mac) keeps its CSS stand-in
// (a look on a stack is on every frame of it: the core's grouping decides how many photos that is, so compare with the page's own list)
const asked = [...new Set(bridge.edited.map(r => r.rel))].sort();
const withLook = (await L(() => { const l = __l(); return Object.keys(l._edLook || {}).map(id => l.data.byId[id] && l.data.byId[id].path).filter(Boolean); }));
const tail2 = p => p.split('/').slice(-2).join('/');
ok(withLook.length >= 1 && JSON.stringify(asked.map(tail2)) === JSON.stringify(withLook.map(tail2).sort()), 'only the photos that carry a look are rendered (the edited photo, or every frame of an edited stack)', { asked, withLook });
ok(!errors.length, 'no page errors', errors);

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
