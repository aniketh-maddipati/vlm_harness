// Justified rows (owner 2026-12-03): every line of a scene row reaches the right edge at one height, each photo at its
// own shape (nothing cropped); the last line of a run keeps the zoom's height and packs from the left (never stretched);
// zoom and a window resize re-flow the lines.
//   node Tests/web/grid-justify.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('grid-justify.mjs', 300);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const OUT = path.join(os.homedir(), 'LuminaEvidence', 'dnd', 'justify'); fs.mkdirSync(OUT, { recursive: true });

// every drawn line: its tiles' boxes, the photo's shape, and whether it is the last line of its run
const measure = page => page.evaluate(() => { const l = __l(), L = l.layout(), B = l.data.byId, out = [];
  const byLine = {}, keys = []; L.cells.forEach(c => { const k = c.ri + ':' + c.ln; if (!byLine[k]) { byLine[k] = []; keys.push(k); } byLine[k].push(c); });
  keys.forEach((k, n) => { const C = byLine[k], nx = byLine[keys[n + 1]], last = !nx || nx[0].ri !== C[0].ri || nx[0].ax || nx[0].brk;
    const els = C.map(c => document.querySelector('[data-tile="' + c.id + '"]')).filter(Boolean); if (els.length !== C.length) return;
    const box = els.map(e => { const r = (e.firstElementChild || e).getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, h: r.height }; });
    const ln = els[0].closest('[data-lumina="tile-line"]'), pr = ln ? ln.getBoundingClientRect() : null;
    const ar = C.map(c => { const f = B[c.id]; return f && !f.nopv && !f.unread && f.pw && f.ph ? l.arOf(f) : null; });
    out.push({ k, n: C.length, last, box, ar, left: pr ? pr.left : box[0].l, avail: l.tileAvail(), TH: L.TH, one: !!L.oneRow }); });
  return out; });

const check = async (page, tag) => {
  await page.waitForTimeout(550); /* the tiles' width transition */
  const lines = await measure(page), bad = { height: [], shape: [], edge: [], last: [], gap: [] };
  for (const x of lines) {
    const hs = x.box.map(b => b.h); if (Math.max(...hs) - Math.min(...hs) > 1.5) bad.height.push([x.k, hs]);
    /* the line's last tile takes the px the rounding left over */
    x.box.forEach((b, i) => { if (x.ar[i] && !x.one && i < x.n - 1 && Math.abs(b.w / b.h - x.ar[i]) / x.ar[i] > 0.03) bad.shape.push([x.k, i, +(b.w / b.h).toFixed(3), +x.ar[i].toFixed(3)]); });
    x.box.slice(1).forEach((b, i) => { const g = b.l - x.box[i].r; if (g < 6 || g > 10) bad.gap.push([x.k, Math.round(g)]); });
    const end = x.box[x.n - 1].r - x.left;
    if (!x.one && !x.last && Math.abs(end - x.avail) > 2) bad.edge.push([x.k, Math.round(end), Math.round(x.avail)]);
    if (!x.one && x.last && end < x.avail - 2 && Math.abs(hs[0] - x.TH) > 1.5) bad.last.push([x.k, hs[0], x.TH]);
    if (end > x.avail + 2) bad.edge.push([x.k, 'past the edge', Math.round(end), Math.round(x.avail)]);
  }
  ok(lines.length > 0, tag + ': lines drawn', lines.length);
  ok(!bad.height.length, tag + ': the tiles of a line are one height', bad.height.slice(0, 3));
  ok(!bad.shape.length, tag + ': each tile has its photo\'s own shape (nothing cropped)', bad.shape.slice(0, 3));
  ok(!bad.gap.length, tag + ': tiles 8 px apart', bad.gap.slice(0, 3));
  ok(!bad.edge.length, tag + ': every line but a run\'s last reaches the right edge, none goes past it', bad.edge.slice(0, 3));
  ok(!bad.last.length, tag + ': a run\'s last short line keeps the zoom\'s height, packed from the left', bad.last.slice(0, 3));
  return lines;
};

const browser = await pw.chromium.launch();
// a shoot of three scenes an hour apart; every fourth photo upright (orientation 6), as a camera writes it
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-justify-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
const T = []; for (let r = 0; r < 3; r++) for (let k = 0; k < 14; k++) T.push(`2026:09:01 ${10 + r}:00:${String(k * 3).padStart(2, '0')}`);
const J = await makeJpegs(browser, T.length);
J.forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: T[i], jpeg: j, orient: i % 4 === 2 ? 6 : 1 })));
const bridge = new Bridge();
const { ctx, page, errors } = await open(browser, bridge, { query: 'debug', size: [1440, 900] });
bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, T.length, { timeout: 60000 });
await page.evaluate(() => { window.__l = () => __lumina.logic(); const l = __l(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); l.size(-2, true); }); await page.waitForTimeout(900);
await check(page, '1440 shoot');
await page.screenshot({ path: path.join(OUT, '0-shoot-1440.png') });
// mixed shapes, as a camera's would be: every fifth photo upright, one a panorama
const mixed = await page.evaluate(() => { const l = __l(), o = l.data.order, B = l.data.byId; let n = 0;
  o.forEach((id, i) => { const f = B[id]; if (!f || f.nopv) return; if (i % 5 === 2) { f.portrait = true; f.pw = 4000; f.ph = 6000; n++; } else if (i === 8) { f.portrait = false; f.pw = 12000; f.ph = 3000; n++; } else { f.pw = 6000; f.ph = 4000; } });
  l._lk = null; l.setState({ tsz: l.state.tsz }); return n; });
ok(mixed > 3, 'some photos made upright and one a panorama', mixed);
const lines1 = await check(page, '1440 mixed');
ok(lines1.some(x => !x.last && x.ar.some(a => a && a < 1)), 'an upright photo sits in a full line beside landscape ones', lines1.filter(x => x.ar.some(a => a && a < 1)).length);
await page.screenshot({ path: path.join(OUT, '1-mixed-1440.png') });
// one gesture makes a row: a selection + B = a row of their own (the same op as a drop under a row); ⇧B on it joins it to the row before; one ⌘Z each
const rows = () => page.evaluate(() => __l().data.R.map(r => r.ids.join(',')));
const pickB = async (ids, key) => { await page.evaluate(ids => __l().setState({ sel: Object.fromEntries(ids.map(id => [id, 1])), cur: ids[0] }), ids); await page.waitForTimeout(150); await page.keyboard.press(key); await page.waitForTimeout(500); };
const undo = async () => { await page.keyboard.press('Meta+z'); await page.waitForTimeout(500); };
const R0 = await rows(), sel = R0[1].split(',').slice(4, 7);
await pickB(sel, 'KeyB');
const R1 = await rows(), said1 = await page.evaluate(() => __l().state.toast || '');
ok(R1.includes(sel.join(',')), 'B on three photos: they are a row of their own', { said1, n: R1.length });
ok(R1.length === R0.length + 1 || R1.length === R0.length + 2, 'B adds the row (and the rest of theirs stays a row)', [R0.length, R1.length]);
await check(page, 'after B');
await page.screenshot({ path: path.join(OUT, '4-b-row-of-their-own.png') });
await undo();
ok(JSON.stringify(await rows()) === JSON.stringify(R0), 'one ⌘Z: the rows as they were');
await pickB(sel, 'KeyB'); const R2 = await rows(), ri = R2.indexOf(sel.join(','));
await pickB(sel, 'Shift+KeyB'); const R3 = await rows();
ok(R3.length === R2.length - 1 && [...R3[ri - 1].split(',')].sort().join() === [...R2[ri - 1].split(','), ...R2[ri].split(',')].sort().join(), '⇧B on that row: it joins the row before', { before: R2.length, after: R3.length });
await undo();
ok(JSON.stringify(await rows()) === JSON.stringify(R2), 'one ⌘Z: the row is back');
await undo(); ok(JSON.stringify(await rows()) === JSON.stringify(R0), 'and one more: home as it was');
await pickB([R0[0].split(',')[0]], 'Shift+KeyB');
ok(JSON.stringify(await rows()) === JSON.stringify(R0), '⇧B in the first row: nothing to join, nothing changes');
await page.evaluate(() => __l().setState({ sel: {} }));
// zoom re-flows
const zoom = async d => { await page.evaluate(d => __l().gesture('magnify', { delta: d }), d); await page.waitForTimeout(60); };
await zoom(0.12); await zoom(0.12); await check(page, 'zoomed in');
await page.screenshot({ path: path.join(OUT, '2-zoomed-in.png') });
await zoom(-0.12); await zoom(-0.12); await zoom(-0.12); await zoom(-0.12); await check(page, 'zoomed out');
// a resize re-flows
await page.setViewportSize({ width: 1000, height: 760 }); await page.waitForTimeout(700); await check(page, 'resized to 1000');
await page.screenshot({ path: path.join(OUT, '3-resized-1000.png') });
ok(!errors.length, 'no page errors', errors.slice(0, 3));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? 'FAIL ' + fails.length : 'PASS'); process.exit(fails.length ? 1 : 0);
