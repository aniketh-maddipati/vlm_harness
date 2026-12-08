// Reading never moves the grid (Stills): while a folder is read photo by photo, a tile that is on the screen stays
// where it is; each photo's picture fills its own tile. The app's read (plumbing.js + the Node bridge) over a slow
// card (SetsIngest answering 25 ms per request), 160 photos in bursts; every animation frame the tiles' rectangles
// are taken. A tile that moves on the screen while nothing was pressed, scrolled or resized is a failure.
// Bounded (LUMINA_WEB_LIMIT, 180 s).
//
//   node Tests/web/stills-steady.mjs            # STILLS_STEADY_V=1: when each move happened
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, makeBigShoot, Bridge } from './lib.mjs';

deadline('stills-steady', 180);
const N = +(process.env.STILLS_STEADY_N || 160), DELAY = +(process.env.STILLS_STEADY_DELAY || 25);
let fails = 0; const ok = (c, m, extra) => { console.log((c ? 'ok    ' : 'FAIL  ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 600) : '')); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-steady-')), dir = path.join(tmp, '2026-09-02');
const browser = await pw.chromium.launch();
makeBigShoot(dir, await makeJpegs(browser, 12), N);
const bridge = new Bridge(tmp);
const { ctx, page, errors } = await open(browser, bridge, { size: [1440, 900], debug: !!process.env.STILLS_STEADY_DEBUG, ask: !!process.env.STILLS_STEADY_DEBUG });
await page.evaluate(() => __lumina.logic().setState({ lastView: null }));
// every frame: each tile on the page by its photo, where it is on the screen
await page.evaluate(() => {
  const R = window.__steady = { frames: 0, moves: [], hist: [], seen: 0, done: false, first: null, caches: 0, cacheIn: null };
  const prev = new Map();
  const tick = () => {
    if (R.done) return;
    const els = [...document.querySelectorAll('[data-tile]')];
    if (els.length) {
      R.frames++; if (R.first == null) R.first = performance.now();
      const l = __lumina.logic(), n = l && l.real ? l.real.length : 0, h = els.length + '/' + n;
      if (R.hl !== h) { R.hl = h; R.hist.push([R.frames, Math.round(performance.now() - R.first), h]); }
      // the canvas layer's cache (focus, alike distances, signals, flaw masks): made again only when the photos it names change
      if (l && l.state.realLoad && l._cvC && l._cvC !== R.cacheIn) { R.cacheIn = l._cvC; R.caches++; }
      const vh = innerHeight;
      els.forEach(el => {
        const k = el.getAttribute('data-tile'), r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > vh || !r.width) { prev.delete(k); return; }
        const q = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',');
        const was = prev.get(k); if (was && was !== q && R.moves.length < 400) R.moves.push({ k, was, now: q, f: R.frames, ms: Math.round(performance.now() - R.first), n }); prev.set(k, q);
      });
      R.seen = Math.max(R.seen, els.length);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const t0 = Date.now();
bridge.delayMs = DELAY; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return l.state.view === 'cull' && l.real && l.real.length; }, null, { timeout: 30000 });
const firstAt = Date.now() - t0;
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length >= n && !l.state.realLoad; }, N, { timeout: 150000 });
const readAt = Date.now() - t0;
await page.waitForTimeout(1500);
const R = await page.evaluate(() => { const R = window.__steady; R.done = true; return R; });
if (process.env.STILLS_STEADY_V) { console.log(JSON.stringify(R.hist.slice(0, 60))); const by = {}; R.moves.forEach(m => { (by[m.f] = by[m.f] || []).push(m); }); Object.values(by).slice(0, 40).forEach(ms => console.log(ms[0].ms + 'ms n=' + ms[0].n + ' ' + ms.length + ' tiles, e.g. ' + ms[0].k + ' ' + ms[0].was + ' -> ' + ms[0].now)); }
console.log(`  ${N} photos · first tiles ${firstAt} ms · read ${readAt} ms · ${R.frames} frames watched · up to ${R.seen} tiles on the page`);
ok(R.moves.length === 0, 'no tile on the screen moved while the folder was read: ' + R.moves.length + ' moves in ' + new Set(R.moves.map(m => m.f)).size + ' frames', R.moves.slice(0, 3));
ok(R.caches <= 1, 'the canvas layer kept what it had measured while the folder was read: made ' + R.caches + ' times');
// another folder never inherits what was measured on this one
const dir2 = path.join(tmp, '2026-09-05'); makeBigShoot(dir2, await makeJpegs(browser, 4), 20);
const c1 = await page.evaluate(() => { const l = __lumina.logic(); l.cvCache().F.set('f0', 'old'); return true; });
await page.evaluate(() => __lumina.closeShoot()); await page.waitForTimeout(200);
bridge.delayMs = 0; bridge.pending = dir2; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length >= 20 && !l.state.realLoad; }, null, { timeout: 30000 });
const fresh = await page.evaluate(() => { const C = __lumina.logic().cvCache(); return { old: C.F.get('f0') === 'old', paths: [...C.ids.values()].every(p => /^2026-09-05\//.test(p)), n: C.ids.size }; });
ok(c1 && !fresh.old && fresh.paths && fresh.n === 20, 'another folder starts the canvas layer afresh', fresh);
ok(!errors.length, 'no page errors', errors.slice(0, 3));
await ctx.close(); await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `FAIL  ${fails} failed` : 'PASS');
process.exit(fails ? 1 : 0);
