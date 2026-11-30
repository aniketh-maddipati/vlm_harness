// node fluid-canvas.check.mjs [--shots <dir>]
// Headless Chromium on the prototype from disk, at 1280 and 400 px wide. For every phrase:
//   no jump    the instant after the phrase is applied, every photo on screen is still exactly where it was
//   identity   the 40 tile elements are the same 40 objects afterwards
//   lands      when the motion ends nothing is left transformed and nothing overflows sideways
//   reverts    esc puts every photo back on the pixel it came from
// --shots writes a screenshot per phrase and a video of the desktop run. Needs Playwright (as Tests/web does). Under a minute, no window.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch (_) { pw = require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
const M = require('./canvas-model.js');
const here = path.dirname(fileURLToPath(import.meta.url)), url = 'file://' + path.join(here, 'fluid-canvas-wf.html');
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null;
const fails = []; const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (!c && x !== undefined ? '  ' + JSON.stringify(x).slice(0, 300) : '')); if (!c) fails.push(m); };
const timer = setTimeout(() => { console.log('FAIL reached its limit (240 s)'); process.exit(124); }, 240000);

const rects = () => { const c = document.getElementById('canvas').getBoundingClientRect(), o = {};
  for (const [id, t] of window.__canvas.tiles) { const r = t.getBoundingClientRect(); o[id] = { x: r.left, y: r.top, w: r.width, vis: r.bottom > c.top && r.top < c.bottom }; } return { o, h: c.height }; };
const browser = await pw.chromium.launch();
for (const [w, h] of [[1280, 900], [400, 800]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(shots && w > 400 ? { recordVideo: { dir: shots, size: { width: w, height: h } } } : {}) });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  let offsite = 0; page.on('request', r => { if (!r.url().startsWith('file:')) offsite++; });
  await page.goto(url); await page.waitForTimeout(200);
  ok(await page.evaluate(() => window.__canvas.home()), w + ' px · at home the canvas layer sets nothing on any element');
  await page.evaluate(() => { window.__same = [...window.__canvas.tiles.values()]; });
  if (shots) await page.screenshot({ path: path.join(shots, w + '-0-home.png') });
  const steps = [...M.EXAMPLES.slice(0, 5).map(p => ['ask', p]), ['ask', 'sharpest first'], ['esc'], ['ask', 'people, larger'], ['esc'], ['esc'], ['esc'], ['esc'], ['esc'], ['esc']];
  const stack = []; let k = 0;
  for (const [kind, ph] of steps) {
    const before = await page.evaluate(rects);
    // apply and measure in the same task: this is the frame the eye would see a jump in
    const after = await page.evaluate(([kind, ph, fn]) => { kind === 'ask' ? window.__canvas.ask(ph) : document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return (new Function('return (' + fn + ')()'))(); }, [kind, ph, rects.toString()]);
    const name = w + ' px · ' + (kind === 'ask' ? '"' + ph + '"' : 'esc');
    const jumped = Object.keys(before.o).filter(id => { const a = before.o[id], b = after.o[id]; return a.vis && (Math.abs(a.x - b.x) > 1.5 || Math.abs(a.y - b.y) > 1.5 || Math.abs(a.w - b.w) > 1.5); });
    ok(jumped.length === 0, name + ': no photo jumps', jumped.map(id => [id, before.o[id], after.o[id]]).slice(0, 3));
    if (shots && w > 400) { await page.waitForTimeout(110); await page.screenshot({ path: path.join(shots, w + '-' + (++k) + '-mid.png') }); }
    await page.waitForTimeout(shots ? 900 : 420);
    const end = await page.evaluate(fn => { const r = (new Function('return (' + fn + ')()'))(); return { r, moving: document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.classList.contains('t')).length,
      same: [...window.__canvas.tiles.values()].every((t, i) => t === window.__same[i] && t.isConnected), over: document.documentElement.scrollWidth - innerWidth, at: window.__canvas.history().at }; }, rects.toString());
    ok(end.moving === 0 && end.same && end.over <= 0, name + ': lands, same 40 elements, no sideways scroll', { moving: end.moving, same: end.same, over: end.over });
    if (kind === 'ask') stack.push(before.o);
    else { const was = stack.pop(), off = Object.keys(was).filter(id => Math.abs(was[id].x - end.r.o[id].x) > 0.5 || Math.abs(was[id].y - end.r.o[id].y) > 0.5 || Math.abs(was[id].w - end.r.o[id].w) > 0.5);
      ok(off.length === 0, name + ': every photo back where it was (step ' + end.at + ')', off.slice(0, 5)); }
    if (shots && kind === 'ask') await page.screenshot({ path: path.join(shots, w + '-' + (++k) + '-' + ph.replace(/[^a-z0-9]+/g, '-') + '.png') });
  }
  // ⇧esc from three deep, and a word it does not know
  await page.evaluate(() => { document.getElementById('canvas').scrollTop = 0; }); const home = await page.evaluate(rects);
  for (const ph of ['day 2 by lens', 'sharpest first', 'large']) { await page.evaluate(p => window.__canvas.ask(p), ph); await page.waitForTimeout(120); }   // the third lands mid-flight
  await page.keyboard.press('Shift+Escape'); await page.waitForTimeout(450);
  const back = await page.evaluate(rects), off = Object.keys(home.o).filter(id => Math.abs(home.o[id].x - back.o[id].x) > 0.5 || Math.abs(home.o[id].y - back.o[id].y) > 0.5);
  ok(off.length === 0 && (await page.evaluate(() => window.__canvas.history().at)) === 0, w + ' px · ⇧esc from three steps, started mid-flight: back where it was', off.slice(0, 5));
  ok(await page.evaluate(() => window.__canvas.home()), w + ' px · back home the layer has let go of every element');
  await page.evaluate(() => window.__canvas.ops([{ op: 'view', ids: [13, 14, 15, 16, 17, 18, 19, 20] }, { op: 'group', by: 'body' }], 'ask ops')); await page.waitForTimeout(420);
  ok((await page.evaluate(() => window.__canvas.history().at)) === 1, w + ' px · the ask grammar\'s view + group ops arrange the canvas'); await page.keyboard.press('Escape'); await page.waitForTimeout(420);
  // a phrase applied while scrolled down: the canvas returns to its top, and still nothing jumps
  await page.evaluate(() => { document.getElementById('canvas').scrollTop = 140; }); await page.waitForTimeout(60);
  const sc = await page.evaluate(fn => { const R = new Function('return (' + fn + ')()'), a = R(), top = document.getElementById('canvas').scrollTop; window.__canvas.ask('by lens'); return { a, b: R(), top }; }, rects.toString());
  const sj = Object.keys(sc.a.o).filter(id => sc.a.o[id].vis && (Math.abs(sc.a.o[id].x - sc.b.o[id].x) > 1.5 || Math.abs(sc.a.o[id].y - sc.b.o[id].y) > 1.5));
  ok(sc.top > 50 && sj.length === 0, w + ' px · a phrase while scrolled down ' + sc.top + ' px: no photo jumps', sj.slice(0, 4).map(id => [sc.a.o[id], sc.b.o[id]]));
  await page.waitForTimeout(400); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  // live: the canvas moves as the line is typed, as one step; ⏎ keeps it, esc on a typed line drops it
  await page.click('#q'); await page.keyboard.type('day 2', { delay: 20 }); await page.waitForTimeout(350);
  const t1 = await page.evaluate(() => [window.__canvas.history().at, window.__canvas.home()]);
  await page.keyboard.type(' by lens', { delay: 20 }); await page.waitForTimeout(350);
  const t2 = await page.evaluate(() => [window.__canvas.history().at, window.__canvas.history().steps.length]);
  ok(t1[0] === 1 && t1[1] === false && t2[0] === 1 && t2[1] === 2, w + ' px · typing moves the canvas live, as one step', [t1, t2]);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => window.__canvas.history().at === 0 && window.__canvas.home()), w + ' px · esc on a typed line drops the step: home again');
  await page.keyboard.type('kept', { delay: 20 }); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => window.__canvas.history().at === 1 && document.getElementById('q').value === ''), w + ' px · ⏎ keeps the typed step');
  await page.evaluate(() => document.getElementById('q').blur()); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  // a ranked order with a cut line: every photo stays, the ones below the line dim, more moves the line, esc returns
  await page.evaluate(() => window.__canvas.ask('like golden light')); await page.waitForTimeout(450);
  const rk = await page.evaluate(() => { const hs = [...document.querySelectorAll('#over .head')].map(n => n.textContent), dim = [...window.__canvas.tiles.values()].filter(t => t.style.opacity === '0.45').length; return { hs, dim, n: +(/· (\d+)$/.exec(hs[0]) || [])[1] }; });
  ok(rk.hs.length === 2 && /^like/.test(rk.hs[0]) && /below the line/.test(rk.hs[1]) && rk.dim > 0 && rk.n + rk.dim === 40, w + ' px · like golden light: a ranked run with a line, all 40 still there', rk);
  await page.evaluate(() => window.__canvas.ask('more')); await page.waitForTimeout(450);
  ok((await page.evaluate(() => [...window.__canvas.tiles.values()].filter(t => t.style.opacity === '0.45').length)) === rk.dim - 3, w + ' px · more moves the line down by three');
  await page.evaluate(() => { window.__canvas.tiles.get(16).click(); window.__canvas.walk(0); }); await page.waitForTimeout(450);
  await page.evaluate(() => window.__canvas.ask('like this')); await page.waitForTimeout(450);
  ok(await page.evaluate(() => /like this photo/.test(document.querySelector('#over .head').textContent) && window.__canvas.history().at === 1), w + ' px · like this: ranked against the photo under the cursor');
  if (shots && w > 400) await page.screenshot({ path: path.join(shots, 'ranked-like-this.png') });
  await page.keyboard.press('Shift+Escape'); await page.waitForTimeout(450);
  ok(await page.evaluate(() => window.__canvas.home()), w + ' px · and home again');
  await page.fill('#q', 'moody'); await page.press('#q', 'Enter'); await page.waitForTimeout(100);
  ok((await page.evaluate(() => window.__canvas.history().at)) === 0 && /moody/.test(await page.textContent('#say')), w + ' px · a word it does not know changes nothing and says so');
  ok(errors.length === 0 && offsite === 0, w + ' px · no errors, nothing fetched from anywhere', { errors, offsite });
  await ctx.close();
}
// reduced motion: the layout still changes, with no animation
{ const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }), page = await ctx.newPage(); await page.goto(url);
  const n = await page.evaluate(() => { window.__canvas.ask('day 2 by lens'); return document.getAnimations().length + '|' + window.__canvas.history().at; });
  ok(n === '0|1', 'reduced motion: the change applies with no animation', n); await ctx.close(); }
await browser.close(); clearTimeout(timer);
console.log(fails.length ? '\nFAIL ' + fails.length : '\nPASS'); process.exit(fails.length ? 1 : 0);
