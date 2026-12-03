// Stills: getting around (owner 2026-12-03: "a clickable left corner logo that takes you home or to open").
//   The wordmark is a button. In a shoot (Sort, a stack, the large view, a canvas view, an arrangement, picks only, Edit, Save, the phone page)
//   one click goes home (Open), the shoot kept and saved; esc there goes back to exactly where you were. On Open it opens the folder panel (⌘O).
//   The crumb beside the shoot's name names each level below Sort's grid; a click on a part goes back to it (esc until it is the last).
//   The landing's wordmark opens the folder panel too. Hover says where each goes.
//   node Tests/web/nav-home.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, LOGIC, deadline, Bridge, makeJpegs, makeShoot } from './lib.mjs';

deadline('nav-home.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();

// ——— the prototype's sample shoot (Debug: the canvas hook is there to open a view)
const { ctx, page, errors } = await open(browser, null, { app: false, size: [1440, 900], query: 'debug' });
await page.evaluate(`window.__l = ${LOGIC}`);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
const key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
await L(() => { __l().landGo(true); __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); }); await wait(500);
const st = () => L(() => { const l = __l(), s = l.state; return { view: s.view, large: !!s.large, open: s.open || null, cur: s.cur, tv: s.tv ? s.tv.k : null, at: s.cv ? s.cv.at : 0, pass: s.pass || 1, phone: !!s.phonePage }; });
const logo = () => L(() => { const n = document.querySelector('[data-lumina="home"]'); if (!n) return null; const r = n.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { tip: n.title, aria: n.getAttribute('aria-label'), role: n.getAttribute('role'), hit: !!hit && n.contains(hit), cursor: getComputedStyle(n).cursor }; });
const crumb = () => L(() => [...document.querySelectorAll('[data-lumina="crumb-part"]')].map(n => n.textContent));
const clickLogo = async () => { await page.click('[data-lumina="home"]'); await wait(350); };
const clickCrumb = async i => { await page.click(`[data-lumina="crumb-part"][data-at="${i}"]`); await page.waitForFunction(() => !__l()._navBusy, null, { timeout: 3000 }).catch(() => {}); await wait(500); };

// the wordmark at Sort's grid
let g = await logo();
ok(g && g.role === 'button' && g.hit && g.cursor === 'pointer', 'the wordmark is a button the pointer can reach', g);
ok(g && /^home/.test(g.tip) && g.aria === 'Home', 'in a shoot its hover says home', g);
ok((await crumb()).length === 0, 'at the grid there is no crumb (nothing below Sort to go back from)', await crumb());

// From each screen: one click home, esc back to exactly where it was.
const screens = [
  ['Sort\'s grid', async () => {}],
  ['a stack', async () => { await L(() => { const l = __l(), c = l.layout().cells.find(x => x.t === 'stack'); l.setState({ cur: c.id, open: null }); }); await wait(200); await key('Shift+ArrowRight', 400); }],
  ['the large view', async () => { await key('Space', 400); }],
  ['picks only', async () => { await L(() => { const l = __l(), C = l.layout().cells.filter(c => c.t === 'single').slice(0, 3), m = {}; C.forEach(c => m[c.id] = 'keep'); l.commit(m, 'kept 3'); }); await wait(200); await L(() => __l().togglePass()); await wait(400); }],
  ['an arrangement', async () => { await L(() => window.luminaCanvas.apply([{ op: 'group', by: 'body' }], 'by camera')); await wait(500); }],
  ['a canvas view (grid)', async () => { await L(() => { const l = __l(); window.luminaCanvas.view('grid', l.data.order.slice(0, 6)); }); await wait(400); }],
  ['the phone page', async () => { await L(() => __l().setState({ phonePage: true })); await wait(300); }],
];
const reset = async () => { await L(() => { const l = __l(); if (l.state.tv) l.tvClose(true); if (l.cvNow()) l.cvGo(0, false, true); l.setState({ large: false, zoom: false, open: null, pass: 1, trim: false, phonePage: false, view: 'cull', cur: l.data.order[0] }); }); await wait(400); };
for (const [name, go] of screens) {
  await reset(); await go();
  const b = await st();
  g = await logo();
  ok(g && g.hit && /^home/.test(g.tip), name + ': the wordmark shows and says home', [g, b]);
  await clickLogo();
  const h = await st();
  ok(h.view === 'import' && !h.phone, name + ': one click goes home (Open)', h);
  ok(/^open…/.test((await logo()).tip), name + ': at home it says open…', await logo());
  if (name === 'the phone page') continue;   // the phone page sits over Open or Sort: home closes it, esc on Open goes back to Sort
  await key('Escape', 500);
  const a = await st();
  ok(JSON.stringify(a) === JSON.stringify(b), name + ': esc on Open goes back to exactly where it was', [b, a]);
}
await reset();

// Edit and Save
await key('Meta+Digit3', 1500);
ok((await st()).view === 'edit', '⌘3 goes to Edit');
g = await logo();
ok(g && g.hit && /^home/.test(g.tip), 'Edit: the wordmark shows and says home', g);
ok(JSON.stringify(await crumb()) === JSON.stringify(['Sort', 'Edit']), 'Edit: the crumb is Sort › Edit', await crumb());
await clickLogo();
ok((await st()).view === 'import', 'Edit: one click goes home');
await key('Escape', 1500);
ok((await st()).view === 'edit', 'esc on Open goes back to Edit', await st());
await clickCrumb(0);
ok((await st()).view === 'cull', 'Edit: the crumb\'s Sort goes back to Sort', await st());
await key('Meta+Digit4', 500);
ok((await st()).view === 'export', '⌘4 goes to Save');
await clickLogo();
ok((await st()).view === 'import', 'Save: one click goes home');
await key('Escape', 500);
ok((await st()).view === 'export', 'esc on Open goes back to Save');
await reset();

// the crumb: each part goes back to it
const sid = await L(() => { const l = __l(), c = l.layout().cells.find(x => x.t === 'stack'); l.setState({ cur: c.id, open: null }); return c.gid; }); await wait(200);
await L(() => window.luminaCanvas.apply([{ op: 'group', by: 'body' }], 'by camera')); await wait(500);
await L(id => { const l = __l(), c = l.layout().cells.find(x => x.gid === id); l.setState({ cur: c.id }); }, sid); await wait(200);
await key('Shift+ArrowRight', 400); await key('Space', 400);
let s = await st(), c = await crumb();
ok(s.large && s.open === sid && s.at === 1, 'an arrangement, a stack open in it, the large view on a frame', s);
ok(c.length === 4 && c[0] === 'all photos' && c[1] === 'by camera' && /^stack of \d+$/.test(c[2]) && /^DSC\d+$/.test(c[3]), 'the crumb: all photos › by camera › stack of N › the photo', c);
ok(await L(() => { const p = [...document.querySelectorAll('[data-lumina="crumb-part"]')]; return p.slice(0, -1).every(n => n.getAttribute('role') === 'button' && /^back to /.test(n.title)) && p[p.length - 1].getAttribute('role') === 'none'; }), 'every part but the last is a button whose hover says back to it');
await clickCrumb(2); s = await st();
ok(!s.large && s.open === sid && s.at === 1, 'stack: the large view closes, the stack stays open, the arrangement stays', s);
await clickCrumb(1); s = await st();
ok(!s.large && !s.open && s.at === 1, 'by camera: the stack folds, the arrangement stays', s);
ok(JSON.stringify(await crumb()) === JSON.stringify(['all photos', 'by camera']), 'and the crumb is all photos › by camera', await crumb());
await L(() => window.luminaCanvas.apply([{ op: 'group', by: 'lens' }], 'by lens')); await wait(500);
await clickCrumb(0); s = await st();
ok(!s.large && !s.open && s.at === 0 && (await crumb()).length === 0, 'all photos: two arrangements deep, back to the grid as it was, no crumb', [s, await crumb()]);
// a canvas view in full screen covers the header: esc and ⇧esc leave it, as before
await L(() => { const l = __l(); window.luminaCanvas.view('full', l.data.order.slice(0, 4)); }); await wait(400);
ok((await logo()).hit === false && (await st()).tv === 'full', 'the full-screen view covers the header (esc leaves it)');
await key('Escape', 400);
ok((await st()).tv === null, 'esc leaves the full-screen view');
await L(() => { const l = __l(); window.luminaCanvas.view('full', l.data.order.slice(0, 4)); }); await wait(400);
const ft = await L(() => { const n = document.querySelector('[data-lumina="tv-esc"]'); return n && { t: n.textContent, role: n.getAttribute('role'), cursor: getComputedStyle(n).cursor }; });
ok(ft && ft.t === 'esc back to Sort' && ft.role === 'button' && ft.cursor === 'pointer', 'its footer\'s "esc back to Sort" is a click', ft);
await page.click('[data-lumina="tv-esc"]'); await wait(400);
ok((await st()).tv === null, 'and a click on it leaves the full-screen view, as esc does');
await reset();

// Open: the wordmark opens the folder panel, as ⌘O does
await key('Meta+Digit1', 400);
const calls = await L(() => { const l = __l(), o = l.openFolder.bind(l); window.__opened = 0; l.openFolder = (...a) => { window.__opened++; return undefined; }; l.__o = o; return 0; });
await clickLogo();
ok(await L(() => window.__opened) === 1 && (await st()).view === 'import', 'Open: one click on the wordmark opens the folder panel', calls);
await L(() => { const l = __l(); l.openFolder = l.__o; });
ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await ctx.close();

// ——— the app (plumbing + the Node bridge): the landing, the picker stub, a real shoot home and back
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-nav-')), dir = path.join(tmp, 'Shoot');
makeShoot(dir, await makeJpegs(browser, 12));
const bridge = new Bridge(tmp);
const A = await open(browser, bridge, { app: true, size: [1440, 900] });
const P = A.page, LA = (f, a) => P.evaluate(f, a);
await P.evaluate(`window.__l = ${LOGIC}`);
await LA(() => __l().setState({ landed: false, view: 'import' })); await P.waitForTimeout(300);   // a test browser skips the landing (navigator.webdriver): put it up
const landed = await LA(() => ({ on: !!document.querySelector('[data-lumina="landing"]'), word: (document.querySelector('[data-lumina="land-word"]') || {}).title || null }));
ok(landed.on && landed.word === 'open…', 'the landing is up; its wordmark says open…', landed);
bridge.pending = dir;
await P.click('[data-lumina="land-word"]');
await P.waitForFunction(() => __l().data.order.length > 0, null, { timeout: 10000 }).catch(() => {});
ok(bridge.calls.includes('openFolder'), 'the landing\'s wordmark opens the folder panel (the bridge was asked)', bridge.calls.slice(-6));
ok(await LA(() => __l().data.order.length) === 12, 'and the folder it answered opens', await LA(() => __l().data.order.length));
await LA(() => { const l = __l(); if (l.state.view !== 'cull') l.setView('cull'); l.setState({ tour: null }); }); await P.waitForTimeout(400);
await P.keyboard.press('KeyP'); await P.waitForTimeout(300);
const before = await LA(() => ({ cur: __l().state.cur, kept: __l().kept().length }));
await P.click('[data-lumina="home"]'); await P.waitForTimeout(500);
ok(await LA(() => __l().state.view) === 'import' && await LA(() => __l().data.order.length) === 12, 'app: the wordmark goes home with the shoot still open', await LA(() => __l().state.view));
ok(await LA(() => !!document.querySelector('[data-lumina="open-shoot"]')), 'and Open shows the shoot\'s line, one click back');
const n0 = bridge.calls.filter(x => x === 'openFolder').length;
await P.click('[data-lumina="home"]'); await P.waitForTimeout(500);
ok(bridge.calls.filter(x => x === 'openFolder').length === n0 + 1 || await LA(() => __l().state.armed === 'open' || !!__l().state.pre), 'app, on Open: the wordmark asks for the folder panel', bridge.calls.slice(-4));
await P.keyboard.press('Escape'); await P.waitForTimeout(500);
const after = await LA(() => ({ view: __l().state.view, cur: __l().state.cur, kept: __l().kept().length }));
ok(after.view === 'cull' && after.cur === before.cur && after.kept === before.kept, 'esc goes back to Sort, same photo, same picks', [before, after]);
ok(A.errors.length === 0, 'app: no page errors', A.errors.slice(0, 3));
await A.ctx.close();
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
