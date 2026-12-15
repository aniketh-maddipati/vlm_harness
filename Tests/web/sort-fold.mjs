// Folding rows and bands in Sort, and moving photos between bands (owner 2026-12-15: "click between rows and minimize, or click on
// the time stamp, or double click on a space of the row"): each gesture folds, its hint shows under the pointer, a folded row keeps
// its pictures, a drop into the set's band joins the set and the counts follow; one ⌘Z each.
//   node Tests/web/sort-fold.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('sort-fold', 240);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const fails = [], ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x).slice(0, 600) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-fold-'));
const shoot = async (nm, T, pic) => { const dir = path.join(tmp, nm); fs.mkdirSync(dir); const J = await makeJpegs(browser, Math.max(...pic) + 1); T.forEach((t, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: t, jpeg: J[pic[i]] }))); return dir; };
const go = async dir => { const bridge = new Bridge(), { page, errors } = await open(browser, bridge, { size: [1440, 900], ask: true }); bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length && !l.state.realLoad; }, null, { timeout: 60000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); }); await page.waitForTimeout(900); return { page, errors }; };
// 1 · rows: five rows of nine, an hour apart
{ const T = [], P = []; for (let r = 0; r < 5; r++) for (let k = 0; k < 9; k++) { T.push(`2026:09:01 ${10 + r}:${String(k * 2).padStart(2, '0')}:00`); P.push(T.length - 1); }
  const { page, errors } = await go(await shoot('Rows', T, P)), L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  const st = () => L(() => { const l = __lumina.logic(); return { done: Object.keys(l.state.done || {}).length, bars: document.querySelectorAll('[data-bar="1"]').length, undo: l.state.undo.length, toast: l.state.toast || '' }; });
  const hd = await L(() => { const h = document.querySelectorAll('[data-head]')[1], r = h.getBoundingClientRect(); return { x: r.left + 300, y: r.top + 15, hint: h.dataset.hint }; });
  ok(/^click folds 11:00/.test(hd.hint), 'the strip above a row says what a click does', hd.hint);
  await page.mouse.move(hd.x, hd.y); await wait(250); const hov = await L(() => getComputedStyle(document.querySelectorAll('[data-head]')[1], '::after').content); ok(/click folds 11:00/.test(hov), 'and shows it under the pointer', hov); await shot('1-hint');
  await page.mouse.click(hd.x, hd.y); await wait(800); let s = await st(); ok(s.done === 1 && s.bars === 1 && s.undo === 1 && /^folded 11:00 · 9 photos/i.test(s.toast), 'a click there folds the row, one undo step, and says so', s); await shot('2-folded');
  const pics = await L(() => document.querySelectorAll('[data-bar="1"] [data-lumina="bar-pics"] > div').length); ok(pics === 9, 'a folded row keeps its pictures, small', pics);
  const bar = await L(() => { const b = document.querySelector('[data-bar="1"]'), r = b.getBoundingClientRect(); return { x: r.left + 500, y: r.top + 16, h: r.height, hint: b.dataset.hint }; }); ok(bar.h === 32 && bar.hint === 'click opens', 'its line says a click opens it', bar);
  await page.mouse.click(bar.x, bar.y); await wait(800); s = await st(); ok(s.done === 0 && s.bars === 0, 'a click on it opens it', s);
  const emp = await L(() => { const e = document.querySelectorAll('[data-row]')[0], t = [...e.querySelectorAll('[data-tile]')].pop().getBoundingClientRect(); return { x: t.right + 80, y: t.top + 40 }; });
  await page.mouse.dblclick(emp.x, emp.y); await wait(800); s = await st(); ok(s.done === 1 && s.bars === 1, 'a double-click on a row’s empty space folds it', s);
  const tile = await L(() => { const r = document.querySelector('[data-row] [data-tile]').getBoundingClientRect(); return { x: r.left + 40, y: r.top + 40 }; }); await page.mouse.dblclick(tile.x, tile.y); await wait(500); await page.keyboard.press('Escape'); await wait(500); s = await st(); ok(s.done === 1, 'a double-click on a photo still opens the photo, folds nothing', s);
  const tk = await L(() => { const t = [...document.querySelectorAll('[data-lumina="rail-tick"]')].find(e => /11:00/.test(e.textContent)), r = t.getBoundingClientRect(); return { x: r.left + 40, y: r.top + 10, tip: t.getAttribute('title') }; });
  ok(/click folds this row/.test(tk.tip), 'a time on the rail says a click folds its row', tk.tip);
  await page.mouse.click(tk.x, tk.y); await wait(800); s = await st(); ok(s.done === 2, 'a click on the time folds that row', s); await shot('3-rail');
  await page.mouse.click(tk.x, tk.y); await wait(800); s = await st(); ok(s.done === 1, 'and again opens it', s);
  await L(() => { const l = __lumina.logic(); l.railTap(l.layout().rows.length - 1, {}); }); await wait(800); s = await L(() => { const l = __lumina.logic(); return { done: Object.keys(l.state.done || {}).length, row: l.curCell() && l.curCell().ri, n: l.layout().rows.length }; }); ok(s.done === 1 && s.row === s.n - 1, 'a time whose row is off screen goes there, as before', s);
  await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); }); await wait(500); s = await st(); ok(s.done === 0 && s.bars === 0, '⌘Z walks every fold back', s);
  ok(!errors.length, 'no page errors (rows)', errors); await page.close(); }
// 2 · bands: a set on top, a drag into it
{ const T = [], P = []; for (let b = 0; b < 18; b++) for (let k = 0; k < 2 + b % 3; k++) { P.push(b); T.push(`2026:09:01 ${10 + Math.floor(b * 7 / 60)}:${String(b * 7 % 60).padStart(2, '0')}:0${k >> 1}`); }
  const { page, errors } = await go(await shoot('Bands', T, P)), L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  await page.keyboard.press('/'); await wait(250); await page.keyboard.type('pick 6 photos that cover the whole day and put them up top, the rest by focus', { delay: 4 }); await page.keyboard.press('Enter'); await wait(1500); await L(() => __lumina.logic().askMin()); await wait(400);
  const dv = () => L(() => [...document.querySelectorAll('[data-lumina="band-divider"]')].map(e => ({ t: e.textContent.trim(), off: e.dataset.off, hot: e.dataset.hot, hint: e.dataset.hint })));
  let d = await dv(); ok(d.length === 2 && d[0].t === 'the 6 · 6 of 54' && d[1].hint === 'click folds · drag photos in or out', 'a band’s line says a click folds it and photos drag in and out', d);
  await L(() => document.querySelectorAll('[data-lumina="band-divider"]')[1].click()); await wait(600); d = await dv(); const fp = await L(() => document.querySelectorAll('[data-bar="1"] [data-lumina="bar-pics"] > div').length);
  ok(d[1].off === '1' && d[1].hint === 'click opens' && fp >= 10, 'folded: the line turns, says a click opens it, the pictures stay in view', { d, fp }); await shot('4-band-folded');
  await L(() => document.querySelector('[data-bar="1"]').click()); await wait(600); d = await dv(); ok(d[1].off === '0', 'a click on the folded line opens the band', d);
  const t = await L(() => { const l = __lumina.logic(), c = l.layout().cells, R = l.data.R, a = c.find(x => R[x.ri].m.band === 1 && x.t !== 'stack'), b = c.find(x => R[x.ri].m.band === 0); const r = i => document.querySelector('[data-row] [data-tile="' + i + '"]').getBoundingClientRect(); const A = r(a.id), B = r(b.id); return { a: a.id, ax: A.left + A.width / 2, ay: A.top + A.height / 2, bx: B.right - 10, by: B.top + B.height / 2 }; });
  await page.mouse.move(t.ax, t.ay); await page.mouse.down(); await page.mouse.move(t.ax + 14, t.ay + 14); await wait(80); await page.mouse.move(t.bx, t.by, { steps: 10 }); await wait(400); d = await dv(); ok(d[0].hot === '1' && d[1].hot === '0', 'dragging over the set: its line lights', d); await shot('5-drag');
  await page.mouse.up(); await wait(900); d = await dv(); const top = await L(() => __lumina.logic().askSetOn().top); ok(d[0].t === 'the 6 · 7 of 54' && /^the rest · 47/.test(d[1].t) && d.every(x => x.hot === '0'), 'dropped: the counts follow', d); ok(top.includes(t.a) && top.length === 7, 'and the photo is in the set the next words work on', top);
  await L(() => __lumina.logic().undo()); await wait(600); d = await dv(); ok(d[0].t === 'the 6 · 6 of 54', '⌘Z: back out', d);
  ok(!errors.length, 'no page errors (bands)', errors); await page.close(); }
fs.rmSync(tmp, { recursive: true, force: true }); await browser.close(); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
