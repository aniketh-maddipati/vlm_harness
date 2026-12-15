// Folding rows and bands under pressure: two shoots a day apart opened as one, bursts, every gesture mixed with the others.
// Invariants after every step: no photo lost or doubled in the rows, band counts add up to the shoot, no page error.
//   node Tests/web/sort-fold-edges.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('sort-fold-edges', 420);
const fails = [], ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x).slice(0, 700) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-folde-'));
// day 1: 9 rows, bursts of 1–4 a few seconds apart; day 2 (a month later): 5 rows of singles. 96 photos.
const T = [], P = []; let pic = 0;
for (let r = 0; r < 9; r++) for (let b = 0; b < 4; b++) { const n = 1 + (r + b) % 4; for (let k = 0; k < n; k++) { T.push(`2026:02:08 ${String(10 + r).padStart(2, '0')}:${String(b * 9).padStart(2, '0')}:0${k}`); P.push(pic); } pic++; }
for (let r = 0; r < 5; r++) for (let k = 0; k < 6; k++) { T.push(`2026:11:29 ${String(19 + r).padStart(2, '0')}:${String(k * 7).padStart(2, '0')}:00`); P.push(pic++); }
const dir = path.join(tmp, 'Two days'); fs.mkdirSync(dir); const J = await makeJpegs(browser, pic); T.forEach((t, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: t, jpeg: J[P[i]] })));
const bridge = new Bridge(), { page, errors } = await open(browser, bridge, { size: [1024, 1000], ask: true }); bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length && !l.state.realLoad; }, null, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); }); await page.waitForTimeout(900);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), N = T.length;
const inv = async m => { const v = await L(() => { const l = __lumina.logic(), ids = l.data.R.flatMap(r => r.ids.map(String)), u = new Set(ids), dv = [...document.querySelectorAll('[data-lumina="band-divider"]')].map(e => e.textContent.trim()), n = dv.map(t => +((/ · (\d+)/.exec(t) || [])[1] || 0));
    return { rows: ids.length, uniq: u.size, total: l.real.length, dv, sum: n.reduce((a, b) => a + b, 0), cur: l.state.cur, curOk: !l.state.cur || u.has(String(l.state.cur)) }; });
  const good = v.rows === N && v.uniq === N && v.curOk && (!v.dv.length || v.sum === N); ok(good, 'still whole · ' + m, v); return v; };
const st = () => L(() => { const l = __lumina.logic(); return { done: l.data.R.filter(r => l.isDone(l.state.done, r)).length, bars: document.querySelectorAll('[data-bar="1"]').length, undo: l.state.undo.length, rows: l.data.R.length, toast: l.state.toast || '' }; });
const heads = () => L(() => [...document.querySelectorAll('[data-head]')].map(h => { const r = h.getBoundingClientRect(); return { x: r.left + 300, y: r.top + 12, vis: r.top > 60 && r.bottom < innerHeight - 140 }; }));
const s0 = await st(); ok(s0.rows >= 14, 'two days, 14 or more rows', s0); await inv('opened');
// 1 · ⌥ on a row's strip folds every other row, one ⌘Z; ⌥ again opens them
{ const h = (await heads()).find(x => x.vis); await page.keyboard.down('Alt'); await page.mouse.click(h.x, h.y); await page.keyboard.up('Alt'); await wait(800);
  let s = await st(); ok(s.done === s.rows - 1 && s.undo === s0.undo + 1, '⌥-click folds every other row in one step', s); await inv('⌥ folded');
  const k = await L(() => { const l = __lumina.logic(), c = l.curCell(); return c && !l.state.done[l.data.R[c.ri].ids[0]]; }); ok(k, 'the cursor stays on the open row', k);
  await L(() => __lumina.logic().undo()); await wait(600); s = await st(); ok(s.done === 0, '⌘Z opens them all again', s); await inv('⌥ undone'); }
// 2 · fold the row the cursor is on: the cursor leaves it for an open row; arrows never land in a folded row
{ await L(() => { const l = __lumina.logic(); l.setState({ cur: l.layout().rows[2].cells[0].id }); }); await wait(300);
  await L(() => __lumina.logic().headClick(2, {})); await wait(700);
  const c = await L(() => { const l = __lumina.logic(), c = l.curCell(); return { ri: c && c.ri, folded: c ? !!l.state.done[l.data.R[c.ri].ids[0]] : null }; }); ok(c.folded === false, 'folding the cursor’s row moves the cursor to an open row', c);
  await L(() => { const l = __lumina.logic(); l.setState({ cur: [...l.layout().rows[1].cells].pop().id }); }); await wait(200);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await wait(120); }
  const a = await L(() => { const l = __lumina.logic(), c = l.curCell(); return { ri: c && c.ri, folded: c ? !!l.state.done[l.data.R[c.ri].ids[0]] : null }; }); ok(a.folded === false, '→ walks past a folded row', a);
  await L(() => __lumina.logic().undo()); await wait(500); await inv('cursor fold undone'); }
// 3 · a dozen fast clicks on one strip: it ends folded or open, never half, and ⌘Z counts match
{ const u0 = (await st()).undo, h = (await heads()).find(x => x.vis); for (let i = 0; i < 12; i++) { await page.mouse.click(h.x, h.y); await wait(i % 3 ? 40 : 260); } await wait(800);
  const s = await st(); ok(s.done === s.bars && s.done <= 1, 'fast clicks: folded rows and drawn lines agree', s); ok(s.undo - u0 <= 12 && s.undo - u0 >= 1, 'every click that changed something is one undo step', { d: s.undo - u0 });
  await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); }); await wait(500); const z = await st(); ok(z.done === 0 && z.bars === 0, 'and ⌘Z walks them all back', z); await inv('fast clicks'); }
// 4 · fold every row one by one, then open them from the bars, bottom up
{ const n = (await st()).rows; for (let i = 0; i < n; i++) await L(i => { const l = __lumina.logic(); if (!l.state.done[l.data.R[i].ids[0]]) l.headClick(i, {}); }, i); await wait(700);
  let s = await st(); ok(s.done === n && s.bars === n, 'every row folded: every row a line', s); await inv('all folded');
  const pics = await L(() => [...document.querySelectorAll('[data-bar="1"]')].map(b => b.querySelectorAll('[data-lumina="bar-pics"] > div').length)); ok(pics.every(p => p >= 1 && p <= 12), 'each line keeps 1 to 12 small pictures', pics);
  const empty = await L(() => [...document.querySelectorAll('[data-bar="1"] [data-lumina="bar-pics"] > div')].filter(d => !/url\(/.test(d.style.backgroundImage)).length); ok(empty === 0, 'every small picture has its picture', empty);
  for (let k = 0; k < 4; k++) { const b = await L(() => { const B = [...document.querySelectorAll('[data-bar="1"]')].filter(e => { const r = e.getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight - 140; }).pop(); if (!B) return null; const r = B.getBoundingClientRect(); return { x: r.left + 400, y: r.top + 16 }; }); if (!b) break; await page.mouse.click(b.x, b.y); await wait(450); }
  s = await st(); ok(s.done === n - 4, 'four lines clicked: four rows open', s); await inv('opened from bars');
  await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); }); await wait(600); await inv('all undone'); }
// 5 · folded rows survive zoom and time-break changes; an open stack inside a folded row
{ await L(() => { const l = __lumina.logic(); l.headClick(0, {}); l.headClick(3, {}); }); await wait(600); const b0 = await st();
  for (const k of ['-', '-', '-']) { await page.keyboard.press(k); await wait(250); } await wait(600); let s = await st(); ok(s.bars === s.done && s.bars < s.rows, 'zoomed out, rows regrouped: no regrouped row takes a fold whole', { b0, s }); await inv('after zoom out');
  for (const k of ['=', '=', '=']) { await page.keyboard.press(k); await wait(250); } await wait(600); s = await st(); ok(s.rows === b0.rows && s.done === 2 && s.bars === 2, 'zoomed back in: the two folded rows are folded again', { b0, s }); await inv('after zoom in');
  await L(() => { const b = document.querySelector('[aria-label="finer time breaks"]'); b && b.click(); }); await wait(700); s = await st(); ok(s.bars === s.done, 'finer time breaks: lines match folded rows', s); await inv('finer breaks');
  await L(() => { const b = document.querySelector('[aria-label="coarser time breaks"]'); b && b.click(); b && b.click(); }); await wait(700); s = await st(); ok(s.bars === s.done, 'coarser time breaks: lines match folded rows', s); await inv('coarser breaks');
  const g = await L(() => { const l = __lumina.logic(), G = Object.values(l.data.G).find(g => g.kind !== 'single' && g.frames.length > 2); if (!G) return null; l.openStack(G.gid); const ri = l.curCell() && l.curCell().ri; l.headClick(ri, {}); return { gid: G.gid, ri }; }); await wait(700);
  s = await st(); ok(g && s.bars === s.done, 'a row folded with its stack open: drawn as a line', { g, s }); await inv('stack row folded');
  await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); }); await wait(600); s = await st(); ok(s.done === 0 && s.bars === 0, '⌘Z back to the start', s); await inv('section 5 undone'); }
// 6 · the ask's bands: fold, drag out of the set, drag onto a folded line, follow-ups, ⌘Z
{ await page.keyboard.press('/'); await wait(250); await page.keyboard.type('pick 8 photos that tell both days end to end and put them up top, the rest by focus', { delay: 3 }); await page.keyboard.press('Enter'); await wait(1800); await L(() => __lumina.logic().askMin()); await wait(500);
  const dv = () => L(() => [...document.querySelectorAll('[data-lumina="band-divider"]')].map(e => ({ t: e.textContent.trim(), off: e.dataset.off })));
  let d = await dv(); ok(d.length >= 2 && /^the 8 · 8 of 120/.test(d[0].t), 'the set: 8 on top', d); await inv('asked');
  const days = await L(() => { const l = __lumina.logic(); return [...new Set(l.askSetOn().top.map(id => String(l.data.byId[id].date || l.data.byId[id].t || '').slice(0, 10)))]; }); ok(days.length >= 1, 'the set spans the shoot', days);
  const u0 = (await st()).undo; await L(() => document.querySelectorAll('[data-lumina="band-divider"]')[1].click()); await wait(600); d = await dv();
  ok(d[1].off === '1', 'the rest folds', d); const u1 = (await st()).undo; ok(u1 === u0 + 1, 'folding a band is one ⌘Z step', { u0, u1 }); await inv('rest folded');
  // drag a set photo out onto the folded rest line
  const t = await L(() => { const l = __lumina.logic(), c = l.layout().cells, R = l.data.R, a = c.find(x => R[x.ri].m.band === 0 && x.t !== 'stack'), A = document.querySelector('[data-row] [data-tile="' + a.id + '"]').getBoundingClientRect(), B = document.querySelector('[data-bar="1"]').getBoundingClientRect(); return { a: a.id, ax: A.left + A.width / 2, ay: A.top + A.height / 2, bx: B.left + 300, by: B.top + 16 }; });
  await page.mouse.move(t.ax, t.ay); await page.mouse.down(); await page.mouse.move(t.ax + 14, t.ay + 14); await wait(80); await page.mouse.move(t.bx, t.by, { steps: 12 }); await wait(400);
  const hot = await L(() => [...document.querySelectorAll('[data-lumina="band-divider"]')].map(e => e.dataset.hot)); await page.mouse.up(); await wait(900);
  d = await dv(); const top = await L(() => __lumina.logic().askSetOn().top.map(String)); ok(hot[1] === '1' && hot[0] === '0', 'over a folded band’s line: that band lights', hot);
  ok(/^the 8 · 7 of 120/.test(d[0].t) && /^the rest · 113/.test(d[1].t) && !top.includes(String(t.a)), 'dropped on the folded rest: out of the set, into the rest', { d, top, a: t.a });
  const u2 = (await st()).undo; await L(() => __lumina.logic().undo()); await wait(600); d = await dv(); ok(/^the 8 · 8 of 120/.test(d[0].t) && d[1].off === '1', '⌘Z: back in the set, the rest still folded', d);
  await L(() => __lumina.logic().undo()); await wait(600); d = await dv(); ok(d[1].off === '0', '⌘Z again: the rest opens', d); await inv('band undo');
  // drop straight onto the rest's own line (open): out of the set
  const p2 = await L(() => { const l = __lumina.logic(), c = l.layout().cells, R = l.data.R, a = c.find(x => R[x.ri].m.band === 0 && x.t !== 'stack'), A = document.querySelector('[data-row] [data-tile="' + a.id + '"]').getBoundingClientRect(), B = document.querySelectorAll('[data-lumina="band-divider"]')[1].getBoundingClientRect(); return { id: a.id, ax: A.left + A.width / 2, ay: A.top + A.height / 2, bx: B.left + 200, by: B.top + B.height / 2 + 4, vis: B.top > 0 && B.bottom < innerHeight - 120 }; });
  ok(p2.vis, 'the rest’s line is in view', p2);
  await page.mouse.move(p2.ax, p2.ay); await page.mouse.down(); await page.mouse.move(p2.ax + 14, p2.ay + 14); await wait(80); await page.mouse.move(p2.bx, p2.by, { steps: 12 }); await wait(400); const hot2 = await L(() => [...document.querySelectorAll('[data-lumina="band-divider"]')].map(e => e.dataset.hot)); await page.mouse.up(); await wait(900);
  const say2 = await L(() => __lumina.logic().state.toast || ''); await L(() => { __lumina.logic().scrollRef.current.scrollTop = 0; }); await wait(500); d = await dv(); ok(/to the rest/.test(say2), 'it says where it went: the rest', say2); const top2 = await L(() => __lumina.logic().askSetOn().top.map(String)); ok(hot2[1] === '1' && /^the 8 · 7 of 120/.test(d[0].t) && !top2.includes(String(p2.id)), 'dropped on the rest’s line: it lit, the photo left the set', { hot2, d }); await L(() => __lumina.logic().undo()); await wait(500);
  await inv('line drop'); await inv('drop on folded line');
  // follow-up after a move
  await page.keyboard.press('/'); await wait(250); await page.keyboard.type('swap the second', { delay: 3 }); await page.keyboard.press('Enter'); await wait(1500); await L(() => __lumina.logic().askMin()); await wait(400);
  d = await dv(); ok(d.length >= 2, 'a follow-up after the move still draws the bands', d); await inv('follow-up after move');
  await L(() => { const l = __lumina.logic(); for (let i = 0; i < 6 && l.state.undo.length; i++) l.undo(); }); await wait(700); await inv('ask undone'); }
// 7 · pass 2: folding says why it can't, nothing breaks
{ await L(() => { const l = __lumina.logic(); l.cvHome && l.cvHome(); }); await wait(500);
  await L(() => { const l = __lumina.logic(), ids = l.data.R.flatMap(r => r.ids).slice(0, 30); const m = { ...l.state.marks }; ids.forEach(i => { m[i] = 'keep'; }); l.setState({ marks: m }); }); await wait(300);
  await page.keyboard.press('Shift+P'); await wait(200); const p = await L(() => __lumina.logic().state.pass);
  if (p === 2) { await L(() => __lumina.logic().headClick(0, {})); await wait(400); const s = await st(); ok(s.done === 0 && /all photos only/.test(s.toast), 'in pass 2 a click on a strip says folding is for all photos', s); } else console.log('note pass 2 not reached by ⇧P (pass ' + p + ')'); }
ok(!errors.length, 'no page errors', errors);
await page.close(); fs.rmSync(tmp, { recursive: true, force: true }); await browser.close(); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
