// Grade in Sort (addendum to docs/video/SLIDERS.md, 2026-12-04): select clips in Sort's grid, and the Viewer's grade panel,
// opened beside the grid, writes to every one of them ("Applies to: Selected · N clips"); every tile on screen shows its
// look live while you drag, drawn by one WebGL pass over the tiles' own frames. Web preview build, headless Chromium, four
// clips made here with ffmpeg. Bounded (LUMINA_WEB_LIMIT, 420 s).
//   1. The panel beside the grid is the Viewer's, byte for byte (one copy of its markup in each place).
//   2. A visible Grade button opens it; with three clips selected it says Selected · 3 clips.
//   3. A typed Exposure goes on the three selected clips' own looks, not the fourth; one ⌘Z takes it off all three.
//   4. The graded tiles are drawn (the canvas says how many) and are brighter than before; the fourth stays as it was.
//   5. A drag on a slider: pointer move → tiles drawn, reported (p50 / p95; gated only with LUMINA_GRADE_P95, SwiftShader is
//      not a Mac's GPU).
//   6. An ask in Sort: "warm" ⏎ takes the first chip on each selected clip, one ⌘Z.
//   7. Done closes the panel; the looks stay on the tiles.
//
//   node Tests/web/skim-grade-sort.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-grade-sort', 420);
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };

// 1. one panel, two places
{
  const src = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html'), 'utf8'), open = '<sc-if value="{{ lk.on }}" hint-placeholder-val="{{ false }}"><div data-lumina="look"';
  const blocks = []; let i = src.indexOf(open); while (i >= 0) { const end = src.indexOf('\n          </div></sc-if>\n', i); blocks.push(src.slice(i, end)); i = src.indexOf(open, end); }
  ok(blocks.length === 2 && blocks[0] === blocks[1], 'the panel in Sort is the Viewer\'s, byte for byte (' + blocks.length + ' copies, ' + (blocks[0] || '').length + ' bytes)');
}

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-sort-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 4; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=3', '-vf', 'hue=h=' + i * 9,
  '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + i + '.MP4')]);

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:1000}}), errs = [];
await ctx.addInitScript(() => { try { localStorage.setItem('lumina-skimrail', 'more'); } catch (x) {} });   // the rail's More open (2026-12-06): these checks use what it holds
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); if (process.env.DBG) p.on('console', m => console.log('CON', m.text().slice(0, 300)));
ctx.setDefaultTimeout(90000); await p.goto('file://' + page, {timeout:120000}); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 80; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(1500);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="fused"]')); k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(600); }
// every tile's frames drawn before anything is measured
for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); if (await p.$$eval('[data-lumina="tile-poster"]', E => E.length >= 4 && E.every(e => /url\(/.test(e.style.background || '')))) break; }
await p.waitForTimeout(800);

const looks = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.indexOf('lumina-skim:looks:') === 0); try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (x) { return {}; } });
const tiles = () => p.$$eval('[data-lumina="tile-poster"]', E => E.map(e => { const r = e.getBoundingClientRect(); return {id:e.getAttribute('data-tclip'), x:r.x, y:r.y, w:r.width, h:r.height}; }));
const luma = async r => { const png = await p.screenshot({clip:{x:r.x + 2, y:r.y + 2, width:Math.max(4, r.w - 4), height:Math.max(4, r.h - 4)}});
  return p.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return s / (d.length / 4); }, png.toString('base64')); };

ok(!!(await p.$('[data-lumina="fused"]')), 'Sort\'s grid of clips is on show');
let TL = await tiles(); const ids = TL.map(t => t.id);
ok(ids.length >= 4, 'four tiles: ' + ids.length);
const go = await p.$('[data-lumina="sort-grade-go"]');
ok(!!go, 'a Grade button in the bar: ' + (go ? await go.innerText() : '-'));

// The grid's fit follows the room: since the reading line moved into the top bar (2026-12-07) four clips sit 2 × 2 in a
// 1440 × 1000 window, and a box takes a row, not three of four. So: the tallest window whose first row is three across.
for (const h of [1000, 900, 820, 740]) { await p.setViewportSize({width:1440, height:h}); await p.waitForTimeout(700); TL = await tiles(); if (TL.filter(t => Math.abs(t.y - TL[0].y) < 4).length >= 3) break; }
ok(TL.filter(t => Math.abs(t.y - TL[0].y) < 4).length >= 3, 'a window with three tiles across: ' + JSON.stringify(await p.viewportSize()) + ' · ' + TL.map(t => Math.round(t.x) + ',' + Math.round(t.y)).join(' '));
// 2. three selected (⌘-drag a box over the first three), the button says so, the panel opens
const bx = TL.slice(0, 3); await p.keyboard.down('Meta'); await p.mouse.move(bx[0].x + 5, bx[0].y + 5); await p.mouse.down();
await p.mouse.move(bx[2].x + bx[2].w - 5, bx[2].y + 10, {steps:6}); await p.mouse.up(); await p.keyboard.up('Meta'); await p.waitForTimeout(300);
ok(/Grade · 3 selected/.test(await p.$eval('[data-lumina="sort-grade-go"]', x => x.innerText).catch(() => '')), 'three selected: ' + await p.$eval('[data-lumina="sort-grade-go"]', x => x.innerText).catch(() => '-'));
const before = await Promise.all(TL.slice(0, 4).map(luma));
await p.click('[data-lumina="sort-grade-go"]'); await p.waitForTimeout(400);
ok(!!(await p.$('[data-lumina="sort-grade"] [data-lumina="look"]')), 'the grade panel opens beside the grid');
const tos = await p.$$eval('[data-lumina="sort-grade"] [data-lkto]', r => r.map(x => x.innerText.trim()).join(' · '));
ok(tos === 'Selected · 3 clips · All shots', 'Applies to: ' + tos);
TL = await tiles();

// 3. a typed Exposure on the three, not the fourth
await p.click('[data-lumina="sort-grade"] [data-slider="ev"] [data-lumina="slider-value"]'); await p.waitForTimeout(250);
if (process.env.DBG) console.log('DBG after click', await p.$eval('[data-lumina="sort-grade-go"]', x => x.innerText));
await p.keyboard.press('Meta+a'); if (process.env.DBG) console.log('DBG after meta-a', await p.$eval('[data-lumina="sort-grade-go"]', x => x.innerText)); await p.keyboard.type('1.5'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
let L = await looks();
ok(ids.slice(0, 3).every(id => L[id] && L[id].ev === 1.5) && !L[ids[3]], 'Exposure +1.5 on the three selected clips\' own looks, none on the fourth: ' + JSON.stringify(ids.slice(0, 4).map(id => L[id] || null)));

// 4. the tiles show it
for (let k = 0; k < 20 && (await p.$eval('[data-lumina="sort-tiles-gl"]', c => +c.dataset.frames || 0)) < 3; k++) await p.waitForTimeout(250);
const gl = await p.$eval('[data-lumina="sort-tiles-gl"]', c => ({tiles:c.dataset.tiles, frames:c.dataset.frames}));
ok(gl.tiles === '3' && +gl.frames === 3, 'one pass draws the three graded tiles: ' + JSON.stringify(gl));
TL = await tiles(); const after = await Promise.all(TL.slice(0, 4).map(luma));
ok([0, 1, 2].every(i => after[i] > before[i] + 8) && Math.abs(after[3] - before[3]) < 3, 'the graded tiles are brighter, the fourth as it was: ' + before.map((v, i) => v.toFixed(0) + '→' + after[i].toFixed(0)).join(' '));
await p.waitForTimeout(800); await p.keyboard.press('Meta+z'); await p.waitForTimeout(500);
L = await looks(); ok(!ids.slice(0, 4).some(id => L[id]), 'one ⌘Z takes it off all three: ' + JSON.stringify(ids.slice(0, 4).map(id => L[id] || null)));
for (let k = 0; k < 20 && (await p.$eval('[data-lumina="sort-tiles-gl"]', c => c.dataset.tiles)) !== '0'; k++) await p.waitForTimeout(150);
ok(await p.$eval('[data-lumina="sort-tiles-gl"]', c => c.dataset.tiles) === '0', 'and the tiles are as shot again');

// 5. a drag: pointer move → tiles drawn
const tr = await p.$eval('[data-lumina="sort-grade"] [data-slider="con"]', el => { const r = el.children[2].getBoundingClientRect(); return {x:r.x, y:r.y + r.height / 2, w:r.width}; });
await p.evaluate(() => { const cv = document.querySelector('[data-lumina="sort-tiles-gl"]'); window.__lat = []; let last = 0;
  window.addEventListener('pointermove', e => { last = e.timeStamp; }, true);
  new MutationObserver(() => { if (last) { window.__lat.push(performance.now() - last); last = 0; } }).observe(cv, {attributes:true, attributeFilter:['data-drawn']}); });
await p.mouse.move(tr.x + tr.w / 2, tr.y); await p.mouse.down();
for (let i = 1; i <= 30; i++) { await p.mouse.move(tr.x + tr.w / 2 + i * 3, tr.y); await p.waitForTimeout(16); }
await p.mouse.up(); await p.waitForTimeout(900);
L = await looks();
ok(ids.slice(0, 3).every(id => L[id] && L[id].con > 0) && !L[ids[3]], 'a Contrast drag moves the three together: ' + ids.slice(0, 4).map(id => L[id] ? L[id].con : '-').join(' '));
const stat = await p.evaluate(() => window.__lat || []), q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : NaN; };
console.log('info  pointer move → tiles drawn: ' + stat.length + ' samples, p50 ' + q(stat, 0.5).toFixed(1) + ' ms, p95 ' + q(stat, 0.95).toFixed(1) + ' ms (SwiftShader)');
if (process.env.LUMINA_GRADE_P95) ok(q(stat, 0.95) <= +process.env.LUMINA_GRADE_P95, 'tiles p95 ≤ ' + process.env.LUMINA_GRADE_P95 + ' ms');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(500);
L = await looks(); ok(!ids.slice(0, 3).some(id => L[id]), 'the drag is one ⌘Z');

// 6. an ask in Sort
await p.click('[data-lumina="sort-grade"] [data-lumina="look-ask-q"]'); await p.keyboard.type('warm'); await p.keyboard.press('Enter');
for (let k = 0; k < 40 && !(await p.$$('[data-gschip]')).length; k++) await p.waitForTimeout(250);
ok((await p.$$('[data-gschip]')).length === 3, '"warm" gives three chips in Sort');
await p.keyboard.press('Enter'); await p.waitForTimeout(500);
L = await looks(); ok(ids.slice(0, 3).every(id => L[id] && L[id].temp > 0) && !L[ids[3]], 'the chip goes on each selected clip: ' + ids.slice(0, 4).map(id => L[id] ? L[id].temp : '-').join(' '));
await p.keyboard.press('Escape'); await p.waitForTimeout(150); await p.keyboard.press('Meta+z'); await p.waitForTimeout(500);
L = await looks(); ok(!ids.slice(0, 3).some(id => L[id]), 'one ⌘Z takes the chip off all three');

// 7. Versions: keep the three's grade as V1, another as V2; the strip under the grid is versions × clips, each cell painted;
//    a V uses it on every clip (one ⌘Z), a cell on that clip only
const setEv = async v => { await p.click('[data-lumina="sort-grade"] [data-slider="ev"] [data-lumina="slider-value"]'); await p.waitForTimeout(250);
  await p.keyboard.press('Meta+a'); await p.keyboard.type(String(v)); await p.keyboard.press('Enter'); await p.waitForTimeout(400); };
await setEv(1); ok(/Keep as V1/.test(await p.$eval('[data-lumina="sort-grade"] [data-lumina="look-ver-keep"]', x => x.innerText).catch(() => '')), 'the panel offers Keep as V1');
await p.click('[data-lumina="sort-grade"] [data-lumina="look-ver-keep"]'); await p.waitForTimeout(400);
await setEv(-1);
const tk = await p.evaluate(() => performance.now()); await p.click('[data-lumina="sort-grade"] [data-lumina="look-ver-keep"]');
for (let k = 0; k < 40 && (await p.$eval('[data-lumina="ver-gl"]', c => +c.dataset.cells || 0).catch(() => 0)) < 6; k++) await p.waitForTimeout(50);
const vgl = await p.$eval('[data-lumina="ver-gl"]', c => ({cells:+c.dataset.cells, ms:+c.dataset.ms})).catch(() => ({}));
console.log('info  Keep as V2 → versions grid painted: ' + ((await p.evaluate(() => performance.now())) - tk).toFixed(0) + ' ms (with the polling), one pass ' + vgl.ms + ' ms');
const rows = await p.$$eval('[data-lumina="sort-versions"] [data-vrow]', r => r.map(x => x.innerText.trim()).join(' ')), cols = await p.$$eval('[data-lumina="ver-col"]', r => r.length);
ok(rows === 'V1 V2' && cols === 3, 'the strip: rows ' + rows + ', ' + cols + ' clips across');
ok(vgl.cells === 6, 'every cell painted through its version: ' + JSON.stringify(vgl));
ok(await p.$$eval('[data-lumina="ver-cell"][aria-pressed="true"]', r => r.length) === 3, 'V2 lit as current on all three');
await p.click('[data-lumina="sort-versions"] [data-vrow="1"]'); await p.waitForTimeout(400);
L = await looks(); ok(ids.slice(0, 3).every(id => L[id] && L[id].ev === 1) && !L[ids[3]], 'V1 on every clip: ' + ids.slice(0, 4).map(id => L[id] ? L[id].ev : '-').join(' '));
await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
L = await looks(); ok(ids.slice(0, 3).every(id => L[id] && L[id].ev === -1), 'one ⌘Z: back on V2 ' + ids.slice(0, 3).map(id => L[id] ? L[id].ev : '-').join(' '));
await p.click('[data-vcell="1|' + ids[1] + '"]'); await p.waitForTimeout(400);
L = await looks(); ok(L[ids[1]].ev === 1 && L[ids[0]].ev === -1 && L[ids[2]].ev === -1, 'a cell uses V1 on that clip only: ' + ids.slice(0, 3).map(id => L[id] ? L[id].ev : '-').join(' '));
ok(!!L['@ver:' + ids[0]] && L['@ver:' + ids[0]].v.length === 2, 'versions are kept with the looks: ' + JSON.stringify(L['@ver:' + ids[0]]));
if (process.env.SHOT_V) await p.screenshot({path:process.env.SHOT_V});

// 8. Done: the panel closes, a look stays on the tiles
await p.click('[data-lumina="sort-grade"] [data-slider="ev"] [data-lumina="slider-value"]'); await p.waitForTimeout(250);
await p.keyboard.press('Meta+a'); await p.keyboard.type('-1'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
await p.click('[data-lumina="sort-grade-close"]'); await p.waitForTimeout(500);
ok(!(await p.$('[data-lumina="sort-grade"]')) && !!(await p.$('[data-lumina="sort-grade-go"]')), 'Done closes the panel');
for (let k = 0; k < 20 && (await p.$eval('[data-lumina="sort-tiles-gl"]', c => c.dataset.tiles)) !== '3'; k++) await p.waitForTimeout(150);
ok(await p.$eval('[data-lumina="sort-tiles-gl"]', c => c.dataset.tiles) === '3', 'the graded tiles stay graded with the panel closed');
if (process.env.SHOT) await p.screenshot({path:process.env.SHOT});

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close();
console.log(fails ? 'FAIL ' + fails : 'PASS');
process.exit(fails ? 1 : 0);
