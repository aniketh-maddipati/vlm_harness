// Folding, round two: redo, a reload, one-row and one-photo shoots, clicks that must not fold, stacks and selections dragged
// across bands, a folded set under follow-ups, pass 2, a narrow window, D / ⇧D mixed with clicks.
//   node Tests/web/sort-fold-more.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('sort-fold-more', 480);
const fails = [], ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x).slice(0, 700) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-foldm-'));
const shoot = async (nm, T, P) => { const dir = path.join(tmp, nm); fs.mkdirSync(dir); const J = await makeJpegs(browser, Math.max(...P) + 1); T.forEach((t, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: t, jpeg: J[P[i]] }))); return dir; };
const go = async (dir, size = [1100, 950], bridge = new Bridge()) => { const { page, errors } = await open(browser, bridge, { size, ask: true }); bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length && !l.state.realLoad; }, null, { timeout: 60000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); }); await page.waitForTimeout(900);
  const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
  const st = () => L(() => { const l = __lumina.logic(); return { done: l.data.R.filter(r => l.isDone(l.state.done, r)).length, bars: document.querySelectorAll('[data-bar="1"]').length, undo: l.state.undo.length, redo: (l.state.redo || []).length, rows: l.data.R.length, sel: Object.keys(l.state.sel || {}).length, toast: l.state.toast || '', pass: l.state.pass || 1 }; });
  const whole = async (m, N) => { const v = await L(() => { const l = __lumina.logic(), ids = l.data.R.flatMap(r => r.ids.map(String)); return { n: ids.length, u: new Set(ids).size, cur: !l.state.cur || ids.includes(String(l.state.cur)) }; }); ok(v.n === N && v.u === N && v.cur, 'still whole · ' + m, v); };
  return { page, errors, bridge, L, wait, st, whole }; };
// A · rows: 6 rows of 6 with a burst in each
const TA = [], PA = []; let pa = 0; for (let r = 0; r < 6; r++) { for (let k = 0; k < 3; k++) { TA.push(`2026:09:01 ${10 + r}:0${k}:00`); PA.push(pa++); } for (let k = 0; k < 3; k++) { TA.push(`2026:09:01 ${10 + r}:30:0${k}`); PA.push(pa); } pa++; }
const dirA = await shoot('Rows', TA, PA), NA = TA.length;
{ const { page, errors, bridge, L, wait, st, whole } = await go(dirA);
  // redo
  await L(() => __lumina.logic().headClick(1, {})); await wait(500); await L(() => __lumina.logic().undo()); await wait(400); let s = await st(); ok(s.done === 0 && s.redo >= 1, 'fold, ⌘Z: open, one redo waiting', s);
  await L(() => __lumina.logic().redo()); await wait(500); s = await st(); ok(s.done === 1 && s.bars === 1, '⇧⌘Z folds it again', s); await whole('redo', NA);
  // ⌘-click on a strip selects the row, folds nothing
  await L(() => __lumina.logic().headClick(2, { metaKey: true })); await wait(400); s = await st(); ok(s.done === 1 && s.sel >= 3, '⌘-click on a row’s strip selects its photos, folds nothing', s);
  await L(() => __lumina.logic().setState({ sel: {} })); await wait(200);
  // double-clicks that must not fold: band-less divider absent here; a stack's axis / tray, the rail, a tile's chip
  const before = (await st()).done;
  const pts = await L(() => { const q = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width && r.height && r.top > 60 && r.bottom < innerHeight - 140 ? { s, x: r.left + Math.min(20, r.width / 2), y: r.top + Math.min(8, r.height / 2) } : null; }; return ['[data-lumina="rail-tick"]', '[data-lumina="tile-chips"]', '[data-tile] [data-lumina="stack-count"]'].map(q).filter(Boolean); });
  for (const p of pts) { await page.mouse.dblclick(p.x, p.y); await wait(500); await page.keyboard.press('Escape'); await wait(300); }
  s = await st(); ok(s.done - before <= pts.filter(p => /rail/.test(p.s)).length * 0 + 0 || s.done === before, 'double-clicks on the rail, chips and a stack’s count fold no row', { s, before, pts: pts.map(p => p.s) });
  // open a stack, double-click its axis and its tray
  const opened = await L(() => { const l = __lumina.logic(), g = Object.values(l.data.G).find(g => g.kind !== 'single'); l.openStack(g.gid); return g.gid; }); await wait(700);
  const sp = await L(() => ['[data-lumina="stack-axis"]', '[data-lumina="stack-tray"]'].map(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { s, x: r.left + r.width / 2, y: r.top + Math.min(6, r.height / 2) } : null; }).filter(Boolean));
  const b2 = (await st()).done; for (const p of sp) { await page.mouse.dblclick(p.x, p.y); await wait(500); } s = await st(); ok(s.done === b2, 'double-clicks on an open stack’s axis and tray fold no row', { s, b2, sp: sp.map(p => p.s), opened });
  await page.keyboard.press('Escape'); await wait(300);
  // D (row done) and ⇧D mixed with clicks
  await L(() => { const l = __lumina.logic(); l.setState({ cur: l.layout().rows.find(r => r.cells.length && !r.bar).cells[0].id, open: null }); }); await wait(200);
  const d0 = (await st()).done; await page.keyboard.press('d'); await wait(600); s = await st(); ok(s.done === d0 + 1, 'D: the cursor’s row done, a line', { s, d0 });
  await L(() => __lumina.logic().headClick(4, {})); await wait(500); s = await st(); ok(s.done === d0 + 2, 'then a click folds another', s);
  await page.keyboard.press('Shift+D'); await wait(600); s = await st(); ok(s.done === d0 + 1, '⇧D opens one again', s); await whole('D ⇧D', NA);
  // pass 2: the rail time goes to its row, folds nothing
  await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); const m = {}; l.data.R.flatMap(r => r.ids).forEach((id, i) => { if (i % 2 === 0) m[id] = 'keep'; }); l.setState({ marks: { ...l.state.marks, ...m } }); }); await wait(400);
  await page.keyboard.press('Shift+P'); await wait(600); const p2 = (await st()).pass;
  if (p2 === 2) { await L(() => __lumina.logic().railTap(2, {})); await wait(500); s = await st(); ok(s.done === 0, 'in pass 2 a rail time folds nothing', s);
    const dbl = await L(() => { const e = [...document.querySelectorAll('[data-row]')][1]; if (!e) return null; const t = [...e.querySelectorAll('[data-tile]')].pop(); if (!t) return null; const r = t.getBoundingClientRect(); return { x: Math.min(innerWidth - 30, r.right + 60), y: r.top + 30 }; });
    if (dbl) { await page.mouse.dblclick(dbl.x, dbl.y); await wait(500); s = await st(); ok(s.done === 0, 'in pass 2 a double-click on a row folds nothing', s); } }
  else console.log('note: ⇧P did not reach pass 2 (' + p2 + ')');
  await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); }); await wait(500);
  // a reload keeps the folds (session)
  await L(() => { const l = __lumina.logic(); l.headClick(0, {}); l.headClick(3, {}); }); await wait(1600); s = await st(); ok(s.done === 2, 'two rows folded before the reload', s);
  await page.close(); const B = await go(dirA, [1100, 950], bridge); s = await B.st(); ok(s.done === 2 && s.bars === 2, 'reopened: the same two rows are still folded', s); await B.whole('reload', NA);
  ok(!errors.length && !B.errors.length, 'no page errors (rows)', [...errors, ...B.errors]); await B.page.close(); }
// B · one row; one photo
{ const T = ['2026:09:01 10:00:00', '2026:09:01 10:00:20', '2026:09:01 10:01:00'], { page, errors, L, wait, st, whole } = await go(await shoot('One row', T, [0, 1, 2]));
  let s = await st(); await L(() => __lumina.logic().headClick(0, {})); await wait(600); s = await st(); ok(s.done === 1 && s.bars === 1, 'a shoot of one row: it folds to a line', s);
  const c = await L(() => __lumina.logic().state.cur); ok(c != null, 'the cursor is still somewhere', c); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter'); await wait(400); await whole('one row folded, keys pressed', 3);
  await L(() => document.querySelector('[data-bar="1"]').click()); await wait(500); s = await st(); ok(s.done === 0, 'its line opens it', s); ok(!errors.length, 'no page errors (one row)', errors); await page.close(); }
{ const { page, errors, L, wait, st, whole } = await go(await shoot('One photo', ['2026:09:01 10:00:00'], [0]));
  await L(() => __lumina.logic().headClick(0, {})); await wait(500); let s = await st(); ok(s.bars === 1 && /1 photo/.test(s.toast), 'one photo: folds, says 1 photo', s);
  const pics = await L(() => document.querySelectorAll('[data-bar="1"] [data-lumina="bar-pics"] > div').length); ok(pics === 1, 'its line shows its one picture', pics);
  await L(() => __lumina.logic().undo()); await wait(300); await whole('one photo', 1); ok(!errors.length, 'no page errors (one photo)', errors); await page.close(); }
// C · bands: stacks and selections dragged, the set folded under follow-ups, a narrow window
const TC = [], PC = []; for (let b = 0; b < 16; b++) for (let k = 0; k < 1 + b % 3; k++) { PC.push(b); TC.push(`2026:09:01 ${10 + Math.floor(b * 9 / 60)}:${String(b * 9 % 60).padStart(2, '0')}:0${k}`); }
const dirC = await shoot('Bands', TC, PC), NC = TC.length;
for (const size of [[1100, 950], [620, 820]]) {
  const { page, errors, L, wait, st, whole } = await go(dirC, size), tag = size[0] + ' px';
  await page.keyboard.press('/'); await wait(250); await page.keyboard.type('pick 5 photos that cover the day and put them up top, the rest by focus', { delay: 3 }); await page.keyboard.press('Enter'); await wait(1800); await L(() => __lumina.logic().askMin()); await wait(500);
  const dv = () => L(() => [...document.querySelectorAll('[data-lumina="band-divider"]')].map(e => ({ t: e.textContent.trim(), off: e.dataset.off })));
  const cnt = async () => { await L(() => { __lumina.logic().scrollRef.current.scrollTop = 0; }); await wait(350); const d = await dv(); return d.map(x => +((/ · (\d+)/.exec(x.t) || [])[1] || 0)); };
  let d = await dv(); ok(d.length === 2 && /^the 5 · 5 of/.test(d[0].t), tag + ': the set of 5 on top', d);
  // hints fit: the line's hint and a folded bar's hint stay inside the grid
  const fit = await L(() => { const g = document.querySelector('[data-lumina="band-divider"]'), r = g.getBoundingClientRect(), sc = __lumina.logic().scrollRef.current.getBoundingClientRect(); return { r: Math.round(r.right), sc: Math.round(sc.right), w: Math.round(r.width) }; }); ok(fit.r <= fit.sc + 1, tag + ': a band’s line fits the grid', fit);
  // drag a whole stack from the rest into the set
  const sk = await L(() => { const l = __lumina.logic(), c = l.layout().cells, R = l.data.R, a = c.find(x => R[x.ri].m.band === 1 && x.t === 'stack'), b = c.find(x => R[x.ri].m.band === 0); if (!a || !b) return null; const A = document.querySelector('[data-row] [data-tile="' + a.id + '"]'), B = document.querySelector('[data-row] [data-tile="' + b.id + '"]'); if (!A || !B) return null; const ra = A.getBoundingClientRect(), rb = B.getBoundingClientRect(); return { id: a.id, n: l.data.G[a.gid].frames.length, ax: ra.left + ra.width / 2, ay: ra.top + ra.height / 2, bx: rb.right - 6, by: rb.top + rb.height / 2, vis: ra.bottom < innerHeight - 130 }; });
  if (sk && sk.vis) { await page.mouse.move(sk.ax, sk.ay); await page.mouse.down(); await page.mouse.move(sk.ax + 14, sk.ay + 14); await wait(80); await page.mouse.move(sk.bx, sk.by, { steps: 12 }); await wait(350); await page.mouse.up(); await wait(900);
    const n = await cnt(); ok(n[0] + n[1] === NC && n[0] >= 6, tag + ': a stack dragged into the set: the counts follow, nothing lost', { n, sk }); await whole(tag + ' stack drag', NC); await L(() => __lumina.logic().undo()); await wait(500); }
  else console.log('note ' + tag + ': no visible stack in the rest to drag', JSON.stringify(sk));
  // several selected photos dragged into the set in one go
  const ms = await L(() => { const l = __lumina.logic(), c = l.layout().cells, R = l.data.R, A = c.filter(x => R[x.ri].m.band === 1 && x.t !== 'stack').slice(0, 3), b = c.find(x => R[x.ri].m.band === 0); const sel = {}; A.forEach(x => { sel[x.id] = true; }); l.setState({ sel, cur: A[0].id }); return { ids: A.map(x => x.id), b: b.id }; }); await wait(400);
  await L(() => { const d = document.querySelectorAll('[data-lumina="band-divider"]')[1]; d.scrollIntoView({ block: 'center' }); }); await wait(500);
  const mp = await L(({ ids, b }) => { const A = document.querySelector('[data-row] [data-tile="' + ids[0] + '"]').getBoundingClientRect(), B = document.querySelector('[data-row] [data-tile="' + b + '"]').getBoundingClientRect(); return { ax: A.left + A.width / 2, ay: A.top + A.height / 2, bx: B.right - 6, by: B.top + B.height / 2, a: [A.top, A.bottom], b: [B.top, B.bottom] }; }, ms); console.log('note ' + tag + ' drag from', JSON.stringify(mp.a), 'to', JSON.stringify(mp.b));
  await page.mouse.move(mp.ax, mp.ay); await page.mouse.down(); await page.mouse.move(mp.ax + 14, mp.ay + 14); await wait(80); await page.mouse.move(mp.bx, mp.by, { steps: 12 }); await wait(350); await page.mouse.up(); await wait(900);
  let n = await cnt(); const top = await L(() => __lumina.logic().askSetOn().top.map(String)); ok(n[0] === 8 && n[0] + n[1] === NC && ms.ids.every(id => top.includes(String(id))), tag + ': three selected dragged in: the set says 8 and holds all three', { n, top, ids: ms.ids, mp }); await whole(tag + ' multi drag', NC);
  // a drag let go over the key bar / outside the grid: nothing moves
  const u0 = (await st()).undo, one = await L(() => { const l = __lumina.logic(), c = l.layout().cells, R = l.data.R, a = c.find(x => R[x.ri].m.band === 1 && x.t !== 'stack'); l.setState({ sel: {} }); const A = document.querySelector('[data-row] [data-tile="' + a.id + '"]').getBoundingClientRect(); return { ax: A.left + A.width / 2, ay: A.top + A.height / 2 }; });
  await page.mouse.move(one.ax, one.ay); await page.mouse.down(); await page.mouse.move(one.ax + 14, one.ay + 14); await wait(80); await page.mouse.move(size[0] / 2, size[1] - 8, { steps: 10 }); await wait(300); await page.mouse.up(); await wait(700);
  let s = await st(); const n2 = await cnt(); ok(s.undo === u0 && n2[0] === n[0], tag + ': let go over the key bar: nothing moves, no undo step', { s, u0, n2, n }); await whole(tag + ' drop outside', NC);
  // the set itself folded, then follow-ups
  await L(() => document.querySelectorAll('[data-lumina="band-divider"]')[0].click()); await wait(600); d = await dv(); ok(d[0].off === '1', tag + ': the set folds', d);
  await page.keyboard.press('/'); await wait(250); await page.keyboard.type('swap the second', { delay: 3 }); await page.keyboard.press('Enter'); await wait(1500); await L(() => __lumina.logic().askMin()); await wait(500);
  n = await cnt(); d = await dv(); ok(d.length === 2 && n[0] + n[1] === NC, tag + ': “swap the second” with the set folded: bands drawn, nothing lost', { d, n }); await whole(tag + ' follow-up on a folded set', NC);
  await page.keyboard.press('/'); await wait(250); await page.keyboard.type('warmer', { delay: 3 }); await page.keyboard.press('Enter'); await wait(1500); await L(() => __lumina.logic().askMin()); await wait(500); await whole(tag + ' warmer', NC);
  // ⌘Z the whole way back: no bands, no folds, nothing lost
  await L(() => { const l = __lumina.logic(); let i = 0; while (l.state.undo.length && i++ < 40) l.undo(); }); await wait(900); s = await st(); d = await dv(); ok(s.done === 0 && s.bars === 0 && d.length === 0, tag + ': ⌘Z all the way: home, no bands, no lines', { s, d }); await whole(tag + ' all undone', NC);
  ok(!errors.length, 'no page errors (' + tag + ')', errors); await page.close(); }
// D · at home, a drop on a folded row's line is refused cleanly
{ const { page, errors, L, wait, st, whole } = await go(dirA); await L(() => __lumina.logic().headClick(1, {})); await wait(600);
  const p = await L(() => { const l = __lumina.logic(), c = l.layout().rows[3].cells[0], A = document.querySelector('[data-row] [data-tile="' + c.id + '"]').getBoundingClientRect(), B = document.querySelector('[data-bar="1"]').getBoundingClientRect(); return { ax: A.left + A.width / 2, ay: A.top + A.height / 2, bx: B.left + 300, by: B.top + 16 }; });
  const u0 = (await st()).undo; await page.mouse.move(p.ax, p.ay); await page.mouse.down(); await page.mouse.move(p.ax + 14, p.ay + 14); await wait(80); await page.mouse.move(p.bx, p.by, { steps: 10 }); await wait(350); const hud = await L(() => (document.querySelector('[data-lumina="drag-ghost"]') || {}).textContent || ''); await page.mouse.up(); await wait(700);
  const s = await st(); ok(s.undo === u0 && s.done === 1, 'at home, a photo let go on a folded row’s line: nothing moves, the row stays folded', { s, u0, hud }); await whole('home drop on a line', NA);
  ok(!errors.length, 'no page errors (home drop)', errors); await page.close(); }
fs.rmSync(tmp, { recursive: true, force: true }); await browser.close(); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
