// Sort: stacks by key and by hand (owner 2026-12-13: "an elegant way to make it obvious it's a stack and unfurl with a hold that
// works", "double enter quick to drop down the stack and then furl it back").
//   - folded: the next one or two photos of the stack show behind the top one; the tile keeps its place and size
//   - ⏎ moves on, nothing kept (owner 2026-12-15); ⇧⏎ keeps the stack's best and moves on; ⏎⏎ opens it; ⏎⏎ inside folds it, nothing kept
//   - held: the stack fans over the grid (nothing under it moves); slide + let go keeps that one, one ⌘Z; a still hold, esc and
//     letting go outside change nothing; K / R while held mark one; a press that moves first is still a drag; a click still opens
//   node Tests/web/stack-keys.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
const i0 = process.argv.indexOf('--shots'), SHOTS = i0 > 0 ? process.argv[i0 + 1] : null;
deadline('stack-keys', 150);
const fails = []; const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined ? '  ' + JSON.stringify(x).slice(0, 420) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-stack-keys-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
const J = await makeJpegs(browser, 40), hm = (h, s) => `2026:09:01 ${String(h).padStart(2, '0')}:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; let n = 0;
const add = (t, j) => fs.writeFileSync(path.join(dir, 'DSC' + String(10001 + n++) + '.ARW'), tiff({ date: t, jpeg: J[j % 40] }));
for (let r = 0; r < 8; r++) { for (let k = 0; k < 5; k++) add(hm(6 + r, k), r * 5); add(hm(6 + r, 120), r * 5 + 1); for (let k = 0; k < 2; k++) add(hm(6 + r, 240 + k), r * 5 + 2); add(hm(6 + r, 360), r * 5 + 3); }
const bridge = new Bridge(), { page, errors } = await open(browser, bridge, { query: 'debug', size: [1440, 900] });
bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, n, { timeout: 60000 });
await page.evaluate(() => { window.__l = () => __lumina.logic(); const l = __l(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); });
const wait = ms => page.waitForTimeout(ms), L = (f, a) => page.evaluate(f, a), key = k => page.keyboard.press(k), shot = async x => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, x + '.png') }); }; await wait(1500);
const st = () => L(() => { const l = __l(), s = l.state, c = l.curCell(); return { cur: s.cur, cell: c && c.id, t: c && c.t, gid: c && c.gid, open: s.open || null, marks: Object.keys(s.marks).filter(k => s.marks[k] === 'keep').sort(), undo: s.undo.length, redo: (s.redo || []).length, top: l.scrollRef.current.scrollTop, fan: !!l._fan }; });
const stacks = await L(() => __l().layout().cells.filter(c => c.t === 'stack').map(c => ({ gid: c.gid, id: c.id, n: __l().data.G[c.gid].frames.length, frames: __l().data.G[c.gid].frames.map(f => f.id), best: __l().data.G[c.gid].ranked[0].id })));
ok(stacks.length >= 8 && stacks[0].n === 5, 'stacks of five and of two in the shoot', stacks.slice(0, 3).map(s => s.n));
const A = stacks[0], B = stacks[1], at = c => L(c => { const n = document.querySelector('[data-lumina="stack"][data-id="' + c.gid + '"]'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, h: r.height, cards: n.querySelectorAll('[data-lumina="stack-card"]').length, box: (b => [b.width, b.height])(n.firstElementChild.getBoundingClientRect()), badge: (n.querySelector('[data-lumina="stack-badge"]') || {}).textContent }; }, c);
const tiles = () => L(() => [...__l().scrollRef.current.querySelectorAll('[data-tile]')].map(n => { const r = n.getBoundingClientRect(); return [n.dataset.tile, Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10, Math.round(r.width * 10) / 10]; }).sort().join('|'));
const cur = id => L(id => __l().setState({ cur: id }), id);

// folded
const a0 = await at(A), b0 = B.n === 2 ? await at(B) : null; const lay = await L(g => { const c = __l().layout().cells.find(c => c.gid === g); return { w: c.w, h: c.th || c.h || __l().layout().TH }; }, A.gid);
ok(a0.cards === 2 && (!b0 || b0.cards === 1), 'two photos peek out behind a stack of five, one behind a pair', { a: a0.cards, b: b0 && b0.cards }); ok(Math.abs(a0.w - lay.w) <= 1 && Math.abs(a0.h - lay.h) <= 1 && a0.box[0] < a0.w, 'the tile keeps the size the row gave it; the top photo makes the room', { a0, lay }); await shot('1-folded');

// one ⏎, one ⇧⏎
await cur(A.id); await wait(120); await key('Enter'); await wait(400); let s = await st();
ok(!s.marks.length && !s.open && s.gid !== A.gid && s.undo === 0, '⏎ on a stack: on to the next photo, nothing kept', s);
await cur(A.id); await wait(300); await key('Shift+Enter'); await wait(400); s = await st();
ok(s.marks.join() === A.best && !s.open && s.gid !== A.gid && s.undo === 1, '⇧⏎ on a stack: its best is kept, on to the next photo, one step to undo', s);
await key('Meta+z'); await wait(250); s = await st(); ok(!s.marks.length && s.undo === 0, '⌘Z takes it back', s);
// ⏎⏎ in, ⏎⏎ out
const two = async (ms = 110) => { await key('Enter'); await wait(ms); await key('Enter'); await wait(650); };
const before = await L(() => { const l = __l(); l.setState({ redo: [] }); return 1; }); await cur(A.id); await wait(120); const y0 = (await at(A)).t; await two(); s = await st();
ok(s.open === A.gid && s.t === 'frame' && !s.marks.length && s.undo === 0 && s.redo === 0, '⏎⏎: the stack opens, nothing kept, nothing to undo or redo', s); await shot('2-open');
await key('ArrowRight'); await wait(100); await two(); s = await st(); ok(!s.open && s.gid === A.gid && !s.marks.length && s.undo === 0, '⏎⏎ inside: folded again, the cursor on it, nothing kept', s); ok(Math.abs((await at(A)).t - y0) <= 1, 'and the stack is where it was', [y0, (await at(A)).t]);
for (let k = 0; k < 3; k++) { await two(70); await two(70); } s = await st(); ok(!s.open && s.gid === A.gid && !s.marks.length && !s.undo, 'in and out three times: the same as before', s);
// the last frame: the first press closes the stack by itself; the second still means "fold"
await two(); await L(id => __l().setState({ cur: id }), A.frames[4]); await wait(100); await two(); s = await st(); ok(!s.open && s.gid === A.gid && !s.marks.length, '⏎⏎ on the last frame folds it too', s);
// slow presses are two steps on, as on photos
await cur(A.id); await wait(80); await key('Enter'); await wait(420); await key('Enter'); await wait(400); s = await st(); ok(!s.open && !s.marks.length && s.undo === 0 && s.gid !== A.gid, 'two unhurried ⏎: two steps on, nothing kept, no stack opened', s);
// inside, ⇧⏎ keeps that frame and goes on
await cur(A.id); await wait(80); await two(); await wait(150); const f0 = (await st()).cur; await key('Shift+Enter'); await wait(400); s = await st(); ok(s.open === A.gid && s.marks.join() === f0 && s.cur !== f0, 'inside, ⇧⏎ keeps that frame and steps on', s); await key('Meta+z'); await wait(200); await key('Escape'); await wait(500); s = await st(); ok(!s.open && !s.marks.length, 'esc folds it as before', s);
// the menu's Open Stack still opens
await cur(A.id); await wait(80); await L(() => window.luminaCommand('openStack')); await wait(500); s = await st(); ok(s.open === A.gid, 'the menu\'s Open Stack opens it', s); await key('Escape'); await wait(500);

// hold
const fan = () => L(() => { const D = __l()._fan; if (!D) return null; return { n: D.n.map(o => ({ id: o.id, x: o.l + o.w / 2, y: o.t + o.h / 2, w: o.w, h: o.h })), sel: D.n[D.sel].id, box: D.box }; });
const hold = async c => { const r = await at(c); await page.mouse.move(r.x, r.y); await page.mouse.down(); await wait(420); return r; }; await page.mouse.move(700, 20); await wait(100);
await L(id => __l().setState({ cur: id }), B.id); await wait(150); const T0 = await tiles(), top0 = (await st()).top, rA = await hold(A); let f = await fan(); ok(f && f.n.length === 5 && f.sel === A.id, 'held: all five fan out, the top one chosen', f && { sel: f.sel, box: f.box }); ok(await tiles() === T0 && (await st()).top === top0, 'nothing under it moves'); ok(f.n.every(o => o.h >= rA.h * 0.6) && f.box.l >= 0 && f.box.r <= 1440 && f.box.t >= 0 && f.box.b <= 900, 'the fan fits the window', f.box); await shot('3-held');
let t = f.n.find(o => o.id === A.frames[3]); await page.mouse.move(t.x, t.y, { steps: 8 }); await wait(120); await shot('4-slid'); await page.mouse.up(); await wait(500); s = await st();
ok(s.marks.join() === A.frames[3] && s.undo === 1 && !s.open && s.gid === A.gid && !s.fan, 'slide and let go: that one is kept, one step to undo, the stack stays folded', s); ok((await L(g => document.querySelector('[data-lumina="stack"][data-id="' + g + '"]').dataset.tile, A.gid)) === A.frames[3], 'and it is on top'); ok(await L(() => document.querySelectorAll('[data-lumina^="stack-fan"]').length) === 0, 'nothing left behind'); await shot('5-kept');
await key('Meta+z'); await wait(300); ok(!(await st()).marks.length, '⌘Z takes it back');
await hold(A); await page.mouse.up(); await wait(400); s = await st(); ok(!s.marks.length && !s.open && !s.fan && s.undo === 0, 'held and let go without sliding: nothing changed, and it did not open', s);
await hold(A); f = await fan(); await page.mouse.move(f.n[4].x, f.n[4].y, { steps: 4 }); await key('Escape'); await wait(250); await page.mouse.up(); await wait(250); s = await st(); ok(!s.marks.length && !s.open && !s.fan, 'esc: nothing changed', s);
await hold(A); f = await fan(); await page.mouse.move(f.n[4].x, f.n[4].y, { steps: 4 }); await page.mouse.move(f.n[4].x, Math.min(890, f.box.b + 120), { steps: 4 }); await page.mouse.up(); await wait(300); s = await st(); ok(!s.marks.length && !s.fan, 'let go outside the tray: nothing changed', s);
await hold(A); f = await fan(); await page.mouse.move(f.n[1].x, f.n[1].y, { steps: 4 }); await key('k'); await page.mouse.move(f.n[2].x, f.n[2].y, { steps: 4 }); await key('k'); await wait(80); await key('r'); await wait(80); await page.mouse.up(); await wait(350); s = await st(); ok(s.marks.join() === A.frames[1], 'K and R while held mark the one under the hand; letting go adds nothing', s); await L(() => { const l = __l(); while (l.state.undo.length) { l.undo(); if (!--window.__g) break; } window.__g = 0; }); for (let k = 0; k < 4 && (await st()).undo; k++) { await key('Meta+z'); await wait(120); } ok(!(await st()).marks.length, 'undone, step by step');
// a drag is still a drag, a click still opens
{ const r = await at(A); await page.mouse.move(r.x, r.y); await page.mouse.down(); await page.mouse.move(r.x + 40, r.y + 10, { steps: 4 }); await wait(400); const d = await L(() => ({ dnd: !!(__l()._cvD && __l()._cvD.on), fan: !!__l()._fan })); await key('Escape'); await page.mouse.up(); await wait(250); ok(d.dnd && !d.fan, 'a press that moves is still a drag, no fan', d); }
{ const r = await at(A); await page.mouse.move(r.x, r.y); await page.mouse.click(r.x, r.y); await wait(500); s = await st(); ok(s.open === A.gid, 'a click still opens the stack in place', s.open); await key('Escape'); await wait(400); }
ok(!errors.length, 'no page errors', errors.slice(0, 3));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(fails.length ? fails.length + ' FAILED' : 'all ok'); process.exit(fails.length ? 1 : 0);
