// Grid zoom steps: pinching in (⌃-wheel in Chromium) walks the tile sizes up to one photo per row,
// and one more pinch in opens the photo the grid is on. ⌘= does the same at the last step.
//   node Tests/web/grid-zoom.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, LOGIC, deadline, makeBigJpegs, makeBigShoot, Bridge } from './lib.mjs';

deadline('grid-zoom.mjs', 360);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
for (const size of [[1440, 900], [1920, 1080], [900, 700]]) {
  const { ctx, page, errors } = await open(browser, null, { app: false, size });
  await page.evaluate(`window.__l = ${LOGIC}`);
  await page.evaluate(() => __l().setView('cull')); await page.waitForTimeout(400);
  const st = () => page.evaluate(() => { const l = __l(), L = l.layout(); return { tsz: l.state.tsz, max: l.tszMax(), TW: L.TW, per: L.per, one: !!L.oneRow, avail: l.tileAvail(), large: !!l.state.large, cur: l.state.cur, view: l.state.view }; });
  const s0 = await st();
  ok(s0.view === 'cull', size + ': opens on Cull', s0);
  // the same path a trackpad pinch takes (WebKit gesture events and Chromium's ⌃-wheel both end here)
  const pinch = async () => { await page.evaluate(() => __l().gesture('magnify', { delta: 0.12 })); await page.waitForTimeout(40); };
  const seen = [];
  let s = s0;
  // grid fill: in a line, tiles sit 8 px apart from the left edge; a full line of landscape tiles ends at the right edge
  const lines = () => page.evaluate(() => { const L = __l().layout(); return [...document.querySelectorAll('[data-lumina="tile-line"]')].map(ln => { const p = ln.getBoundingClientRect(), t = [...ln.children].map(c => c.getBoundingClientRect()).filter(b => b.width > 4 && b.bottom > 0 && b.top < innerHeight);
    return { n: t.length, full: t.length === L.per && t.every(b => Math.abs(b.width - L.TW) < 1.5), lead: t.length ? t[0].left - p.left : 0, gap: Math.max(0, ...t.slice(1).map((b, i) => b.left - t[i].right)), end: t.length ? p.right - t[t.length - 1].right : 0, one: !!L.oneRow }; }).filter(x => x.n); });
  const bad = [];
  const check = async tag => { await page.waitForTimeout(450); /* the tiles' width transition */ for (const x of await lines()) { if (x.gap > (x.full ? 12 : 9) || (!x.one && x.lead > 1) || (x.full && !x.one && x.end > 2)) bad.push([tag, x]); } };
  await check(s.tsz);
  for (let i = 0; i < 40 && !s.large; i++) { await pinch(); s = await st(); if (!s.large) { seen.push([s.tsz, s.TW, s.per]); await check(s.tsz); } }
  ok(!bad.length, size + ': at every step tiles in a line are 8 px apart from the left, never spread to both edges; full lines reach the right edge', bad.slice(0, 4));
  const pers = seen.map(x => x[2]);
  ok(pers.every((p, i) => i === 0 || p <= pers[i - 1]), size + ': each pinch in shows as many or fewer per row', seen);
  const atMax = seen.filter(x => x[0] === s.max).length;
  ok(atMax >= 3, size + ': at one per row it takes more pinching before the photo opens', atMax);
  const last = seen[seen.length - 1];
  ok(last && last[2] === 1 && last[0] === s.max, size + ': the last grid step is one per row', last);
  const grid = [s0.per, ...pers.filter(p => p > 1)];
  ok(grid.every((p, i) => i === 0 || p < grid[i - 1]), size + ': each pinch step in the grid changes the columns (no step that only grows the gaps)', grid);
  ok(new Set([...grid, 1]).size >= 4, size + ': several steps before one per row', grid);
  ok(s.large, size + ': pinching in past one per row opens the photo', s);
  // the photo it opened is the one the grid was on
  ok(s.cur === s0.cur, size + ': opened on the current photo', [s0.cur, s.cur]);
  // a slow pinch out zooms the photo out but stays in the large view
  await page.evaluate(() => __l().gesture('magnify', { delta: -0.1 })); await page.waitForTimeout(400);
  await page.evaluate(() => __l().gesture('magnify', { delta: -0.1 })); await page.waitForTimeout(400);
  s = await st();
  ok(s.large, size + ': a slow pinch out stays on the photo', s);
  await page.evaluate(() => __l().setState({ zl: 1, zx: 0, zy: 0, zoom: false })); await page.waitForTimeout(100);
  // a quick pinch out goes back to the grid
  await page.evaluate(() => { const l = __l(); l.gesture('magnify', { delta: -0.15 }); l.gesture('magnify', { delta: -0.12 }); l.gesture('magnify', { delta: -0.12 }); }); await page.waitForTimeout(150);
  s = await st();
  ok(!s.large && s.tsz === s.max, size + ': a quick pinch out goes back to the grid at one per row', s);
  await page.evaluate(() => __l().gesture('magnify', { delta: 0.12 })); await page.waitForTimeout(150);
  s = await st();
  ok(!s.large, size + ': one small pinch in at one per row stays in the grid', s);
  await page.waitForTimeout(600);
  for (let i = 0; i < 6 && !s.large; i++) { await pinch(); s = await st(); }
  ok(s.large, size + ': and pinching in further opens it', s);
  await page.evaluate(() => __l().setState({ large: false, zoom: false })); await page.waitForTimeout(150);
  s = await st();
  ok(!s.large && s.tsz === s.max, size + ': back in the grid at one per row', s);
  await page.keyboard.press('Escape'); await page.waitForTimeout(80);
  await page.keyboard.press('Equal'); await page.waitForTimeout(80);
  s = await st();
  ok(s.large, size + ': = at one per row opens the photo too', s);
  await page.evaluate(() => __l().setState({ large: false, zoom: false })); await page.waitForTimeout(150);
  await page.keyboard.press('Minus'); await page.waitForTimeout(80);
  s = await st();
  ok(!s.one && s.per >= 2 && s.tsz === s.max - 1, size + ': − steps back to two or more per row', s);
  // 0 and the Reset zoom button take the grid back to the size it started at; 0 takes the large view back to Fit
  ok(await page.locator('[data-lumina="zoom-reset"]').isVisible(), size + ': zoomed in, the grid shows Reset zoom', s);
  await page.locator('[data-lumina="zoom-reset"]').click(); await page.waitForTimeout(150);
  s = await st();
  ok(s.tsz === s0.tsz && !(await page.locator('[data-lumina="zoom-reset"]').count()), size + ': Reset zoom goes back to the starting size and hides', s);
  await page.evaluate(() => __l().setState({ tsz: 9 })); await page.waitForTimeout(100);
  await page.keyboard.press('Digit0'); await page.waitForTimeout(150);
  s = await st();
  ok(s.tsz === s0.tsz, size + ': 0 does the same', s);
  await page.evaluate(() => { const l = __l(); l.setState({ large: true }); }); await page.waitForTimeout(300);
  await page.evaluate(() => { const l = __l(); for (let i = 0; i < 5; i++) l.gesture('magnify', { delta: 0.15 }); }); await page.waitForTimeout(200);
  const zIn = await page.evaluate(() => __l().state.zl);
  const cols = await page.evaluate(() => { const c = document.querySelector('[data-lumina="large-check"]'); return c ? getComputedStyle(c).opacity : null; });
  ok(cols === null || cols === '1', size + ': zoomed in, the photo info stays on screen', { zIn, cols });
  await page.keyboard.press('Digit0'); await page.waitForTimeout(300);
  const zl = await page.evaluate(() => [__l().state.zl, __l().state.zoom, __l().state.large]);
  ok(zIn > 1.2 && zl[0] === 1 && !zl[1] && zl[2], size + ': 0 in the large view goes back to Fit', { zIn, zl });
  await page.evaluate(() => __l().setState({ large: false, zoom: false })); await page.waitForTimeout(100);
  ok(!errors.length, size + ': no page errors', errors);
  await ctx.close();
}
// Time breaks follow the zoom: below the home size a step's rows are the finest breaks (scene, 20 min, 1 h, 3 h) that fill
// 75 % of their lines; home and above are scenes. ⌥ sets the breaks by hand and they stay; ⌥0 gives them back to the zoom.
for (const q of ['n=300&big', 'n=120']) {
  const { ctx, page, errors } = await open(browser, null, { app: false, size: [1440, 900], query: q });
  await page.evaluate(`window.__l = ${LOGIC}`);
  await page.evaluate(() => { try { localStorage.removeItem('lumina-time-auto'); } catch (_) {} const l = __l(); l._tdA = null; l.setView('cull'); if (l.state.tour != null) l.tourEnd(); }); await page.waitForTimeout(500);
  await page.evaluate(() => __l().zoomReset()); await page.waitForTimeout(300);
  const tq = () => page.evaluate(() => { const l = __l(), L = l.layout(), Z = [0, -1, -2, -3], td = l.td(), k = Z.indexOf(td), f = t => +l.tdFill(t, L.per).toFixed(2); return { tsz: l.state.tsz, home: l.tszHome(), per: L.per, homePer: l.perAt(l.tszHome()), td, rows: l.data.R.length, auto: l.tdAuto(), fill: f(td), finer: k > 0 ? f(Z[k - 1]) : null, coarser: k >= 0 && k < 3 ? Math.max(...Z.slice(k + 1).map(f)) : null }; });
  const h = await tq();
  ok(h.td === 0 && h.auto, q + ': at home the rows are scenes and the breaks follow the zoom', h);
  const out = [h];
  for (let i = 0; i < 20; i++) { const b = await tq(); await page.evaluate(() => __l().gesture('magnify', { delta: -0.12 })); await page.waitForTimeout(60); const a = await tq(); if (a.tsz === b.tsz) break; out.push(a); }
  const below = out.filter(x => x.per > x.homePer);
  ok(below.length >= 2, q + ': pinching out goes below home', out.map(x => x.per));
  ok(out.every((x, i) => i === 0 || (x.td <= out[i - 1].td && x.rows <= out[i - 1].rows)), q + ': pinching out the breaks only widen and the rows only merge', out.map(x => [x.per, x.td, x.rows]));
  ok(below.every(x => (x.fill >= 0.75 || x.coarser == null || x.coarser <= x.fill + 0.02 || out.some(y => y.per < x.per && y.td === x.td)) && (x.finer == null || x.finer < 0.75 || out.some(y => y.per < x.per && y.td === x.td))), q + ': below home each step has the finest breaks that fill 75 % of its lines (or the best there is; never finer than a larger step)', below);
  const lab = await page.evaluate(() => { const e = document.querySelector('[data-lumina="time-detail"]'); return e ? e.textContent.trim() : null; });
  ok(lab && !/⌥/.test(lab), q + ': the breaks control shows the zoom\'s breaks', lab);
  // ⌥ sets them by hand: the next pinch leaves them
  await page.evaluate(() => __l().zoomReset()); await page.waitForTimeout(300);
  await page.evaluate(() => __l().gesture('magnify', { delta: -0.12 })); await page.waitForTimeout(400);
  await page.keyboard.press('Alt+Equal'); await page.waitForTimeout(150);
  const m = await tq();
  await page.evaluate(() => __l().gesture('magnify', { delta: -0.12 })); await page.waitForTimeout(150);
  const m2 = await tq();
  ok(!m.auto && m2.td === m.td && m2.tsz !== m.tsz, q + ': after ⌥=, a pinch changes the tiles, not the breaks', [m, m2]);
  ok(/⌥/.test(await page.evaluate(() => document.querySelector('[data-lumina="time-detail"]').textContent)), q + ': breaks set by hand are marked ⌥');
  await page.keyboard.press('Alt+Digit0'); await page.waitForTimeout(150);
  const m3 = await tq();
  ok(m3.auto && m3.td === (m3.per > m3.homePer ? m3.td : 0), q + ': ⌥0 gives the breaks back to the zoom', m3);
  await page.evaluate(() => __l().zoomReset()); await page.waitForTimeout(300);
  const r = await tq();
  ok(r.tsz === r.home && r.td === 0 && r.auto, q + ': Reset zoom: home size, scene rows', r);
  // the axis: one tick per row, each on its row
  const ax = await page.evaluate(() => { const l = __l(), L = l.layout(); return { ticks: document.querySelectorAll('[data-lumina="rail-tick"]').length, rows: L.rows.filter(r => !r.hide).length }; });
  ok(ax.ticks >= 1 && ax.ticks <= ax.rows, q + ': the rail has ticks for the rows on screen', ax);
  ok(!errors.length, q + ': no page errors', errors);
  await ctx.close();
}
// Sharp at every grid step (app mode, Retina): a tile shown wider than its thumbnail covers takes the
// photo's embedded preview (plumbing's srcPx), so below one per row no tile's picture is magnified.
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-gz-')), dir = path.join(tmp, 'Shoot');
  makeBigShoot(dir, await makeBigJpegs(browser, 6), 30);
  for (const size of [[1440, 900], [2560, 1440]]) {
    const bridge = new Bridge();
    const { ctx, page, errors } = await open(browser, bridge, { size, scale: 2, prefs: { tsz: 1 } });
    bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
    await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length && !l.state.realLoad; }, null, { timeout: 60000 });
    await page.evaluate(() => __lumina.logic().setView('cull')); await page.waitForTimeout(400);
    const steps = [];
    for (let i = 0; i < 30; i++) {
      const r = await page.evaluate(async () => { const l = __lumina.logic(), L = l.layout();
        const shown = () => [...document.querySelectorAll('[data-tile] img')].filter(im => { const b = im.getBoundingClientRect(); return b.width > 20 && b.bottom > 0 && b.top < innerHeight; });
        for (let t = 0; t < 40 && shown().some(im => !im.complete || !im.naturalWidth); t++) await new Promise(r => setTimeout(r, 50));
        const up = shown().map(im => { const b = im.getBoundingClientRect(); return Math.max(b.width * devicePixelRatio / im.naturalWidth, b.height * devicePixelRatio / im.naturalHeight); });
        return { tsz: l.state.tsz, TW: L.TW, per: L.per, large: !!l.state.large, up: up.length ? +Math.max(...up).toFixed(2) : null }; });
      if (r.large) break;
      if (!steps.length || steps[steps.length - 1].tsz !== r.tsz) steps.push(r);
      await page.evaluate(() => __lumina.logic().gesture('magnify', { delta: 0.12 })); await page.waitForTimeout(350);
    }
    const soft = steps.filter(x => x.per > 1 && !(x.up <= 1.01));
    ok(steps.length >= 4 && !soft.length, size + ' @2x app: below one per row no tile is magnified', soft.length ? soft : steps.map(x => x.TW + ':' + x.up).join(' '));
    ok(!errors.length, size + ' @2x app: no page errors', errors);
    await ctx.close();
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
await browser.close();
console.log(fails.length ? fails.length + ' failed' : 'all ok');
process.exit(fails.length ? 1 : 0);
