// The graded tiles in Sort over many clips (grade in Sort, 2026-12-04): the coordinator's memory and speed gates for the WebGL
// canvas. Web preview build, headless Chromium, LUMINA_TILES_N clips (default 80) made here with ffmpeg: each one colour (hues a
// golden angle apart, so tiles side by side differ) with a darker box of its own hue placed differently (so none look alike and fold).
// Bounded (LUMINA_WEB_LIMIT, 600 s).
//   2. Memory: the atlases (tiles + versions) say their size on their canvases (data-atlas-bytes) and stay ≤ 64 MB together.
//      With a small atlas forced (window.luminaSkimAtlas = {w, h} before the page loads: fewer cells than tiles), scrolling
//      evicts the least recently used frames (data-evicted grows), the drop-off is honest: every tile on screen is either
//      its own picture graded or its plain poster, never another clip's, and data-dropped counts the plain ones; back at the
//      top the first tiles are graded again.
//   4. The scroll handler stays the grid's: after a scroll the tiles now on screen are drawn (graded or counted dropped).
//   5. Speed (only with LUMINA_TILES_SPEED=1; the coordinator's heavy slot): a slider drag over ~80 tiles on screen,
//      every move drawn in the first frame after it (0 frames skipped over the run) and the drawing p95 ≤ 4 ms
//      (LUMINA_TILES_DRAW_P95); move → drawn and the wait for the frame are reported, not gated (the coordinator, 2026-12-04).
//      On a Mac on its GPU (ANGLE on Metal), 2560 × 1600.
//
//   node Tests/web/skim-tiles-many.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-tiles-many', 600);
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const N = +process.env.LUMINA_TILES_N || 80, SMALL = {w:512, h:288}, CAP = 64 * 1024 * 1024;

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-many-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
const hex = h => { const f = n => { const k = (n + h / 60) % 6, v = 0.5, s_ = 0.55; return Math.round(255 * (v - v * s_ * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); }; return f(5) + f(3) + f(1); };
for (let i = 1; i <= N; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x' + hex((i * 137.508) % 360) + ':s=320x180:r=24:d=1.5',
  '-vf', 'drawbox=x=' + (i * 37) % 260 + ':y=' + (i * 23) % 130 + ':w=60:h=45:color=black@0.45:t=fill,drawbox=x=' + (i * 53) % 280 + ':y=' + (i * 31) % 150 + ':w=30:h=24:color=black@0.3:t=fill',
  '-pix_fmt', 'yuv420p', '-c:v', 'libvpx-vp9', '-b:v', '100k', path.join(dir, 'C' + String(i).padStart(4, '0') + '.MP4')]);

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const errs = [];
async function open(atlas, o = {}) {
  const ctx = await (o.b || b).newContext({viewport:o.vp || {width:1440, height:1000}}), p = await ctx.newPage();
  await ctx.addInitScript(() => { try { localStorage.setItem('lumina-skimrail', 'more'); } catch (x) {} });   // the rail's More open (2026-12-06): these checks use what it holds
  if (atlas) await p.addInitScript(a => { window.luminaSkimAtlas = a; }, atlas);
  p.on('pageerror', e => errs.push(String(e))); ctx.setDefaultTimeout(90000); await p.goto('file://' + page, {timeout:120000}); await p.waitForTimeout(800);
  await p.setInputFiles('input[type=file]', dir);
  for (let k = 0; k < 240; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.waitForTimeout(1500);
  for (let k = 0; k < 4 && !(await p.$('[data-lumina="fused"]')); k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(600); }
  return {ctx, p};
}
const CV = '[data-lumina="sort-tiles-gl"]';
const cvData = p => p.$eval(CV, c => ({...c.dataset})).catch(() => ({}));
// the tiles whose picture is on screen (any part of it inside the grid's scroller, as the page counts them), cut to the part
// on screen; tiny: under 12 px of it shows, too little to judge
const onScreen = p => p.evaluate(() => { const sc = document.querySelector('[data-lumina="fused"]'), s = sc.getBoundingClientRect();
  return [...document.querySelectorAll('[data-lumina="tile-poster"]')].map(e => { const r = e.getBoundingClientRect(), y = Math.max(r.y, s.top), y2 = Math.min(r.y + r.height, s.bottom);
    return {id:e.getAttribute('data-tclip'), x:r.x, y, w:r.width, h:y2 - y, full:r.height, url:/url\(/.test(e.style.background || '')}; })
    .filter(r => r.h > 0 && r.w > 8).map(r => ({...r, tiny:r.h < 12})); });
const scrollTo = async (p, f) => { await p.evaluate(f => { const sc = document.querySelector('[data-lumina="fused"]'); sc.scrollTop = f * (sc.scrollHeight - sc.clientHeight); }, f); await p.waitForTimeout(1200); };
const means = async (p, R) => { const png = await p.screenshot(); return p.evaluate(async ([b64, R]) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const k = c.width / innerWidth;
  return R.map(r => { const d = x.getImageData(Math.round((r.x + r.w * 0.2) * k), Math.round((r.y + r.h * 0.2) * k), Math.max(1, Math.round(r.w * 0.6 * k)), Math.max(1, Math.round(r.h * 0.6 * k))).data; let R_ = 0, G = 0, B = 0;
    for (let i = 0; i < d.length; i += 4) { R_ += d[i]; G += d[i + 1]; B += d[i + 2]; } const n = d.length / 4; return [R_ / n, G / n, B / n]; }); }, [png.toString('base64'), R]); };
const lab = ([r, g, b0]) => { const dec = v => (v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4), R = dec(r), G = dec(g), B = dec(b0);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883, f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]; };
// a tile on screen: its plain poster (Before) and as shown now: 'graded' (brighter, same hue), 'plain' (as Before) or 'wrong'
const judge = (plain, now) => { const a = lab(plain), z = lab(now), dL = z[0] - a[0], ha = Math.atan2(a[2], a[1]), hz = Math.atan2(z[2], z[1]), dh = Math.abs(((hz - ha) * 180 / Math.PI + 540) % 360 - 180);
  if (Math.abs(dL) < 2 && Math.hypot(z[1] - a[1], z[2] - a[2]) < 3) return 'plain'; return dL > 3 && dh < 20 ? 'graded' : 'wrong'; };
const grade = async p => { await p.click('[data-gi]'); await p.waitForTimeout(250); await p.click('[data-lumina="sort-grade-go"]'); await p.waitForTimeout(400);
  await p.click('[data-lumina="sort-grade"] [data-lkto="all"]'); await p.waitForTimeout(200);
  await p.click('[data-lumina="sort-grade"] [data-slider="ev"] [data-lumina="slider-value"]'); await p.waitForTimeout(150); await p.keyboard.press('Meta+a'); await p.keyboard.type('1'); await p.keyboard.press('Enter'); await p.waitForTimeout(800); };
const before = async (p, on) => { const pr = await p.$eval('[data-lumina="sort-grade"] [data-lumina="look-before"]', x => x.getAttribute('aria-pressed')); if ((pr === 'true') !== on) { await p.click('[data-lumina="sort-grade"] [data-lumina="look-before"]'); await p.waitForTimeout(600); } };
const check = async (p, where) => { const all = (await onScreen(p)).filter(r => r.url), R = all.filter(r => !r.tiny), tiny = all.length - R.length; await before(p, true); const P = await means(p, R); await before(p, false); await p.waitForTimeout(500);
  const G = await means(p, R), J = R.map((r, i) => judge(P[i], G[i])), d = await cvData(p), n = k => J.filter(x => x === k).length;
  if (process.env.DBG) J.forEach((j, i) => { if (j === 'wrong') { const A = lab(P[i]), Z = lab(G[i]); console.log('DBG wrong', R[i].id, A.map(v => v.toFixed(1)).join(','), '→', Z.map(v => v.toFixed(1)).join(',')); } });
  ok(!n('wrong'), where + ': no tile shows another clip\'s picture (' + n('graded') + ' graded, ' + n('plain') + ' plain, ' + n('wrong') + ' wrong of ' + R.length + ')');
  ok(d.dropped != null && +d.dropped >= n('plain') && +d.dropped <= n('plain') + tiny, where + ': data-dropped says how many are plain: ' + d.dropped + ' vs ' + n('plain') + (tiny ? ' (+ up to ' + tiny + ' showing under 12 px)' : ''));
  return {J, d}; };

// 2a. the default atlas: its size, said on the canvases, and the cap
{
  const {ctx, p} = await open(null);
  ok((await p.$$('[data-lumina="tile-poster"]')).length >= Math.min(N, 12), 'the grid has the clips: ' + (await p.$$('[data-lumina="tile-poster"]')).length);
  await grade(p); for (let k = 0; k < 40 && !(+(await cvData(p)).frames > 0); k++) await p.waitForTimeout(250);
  const d = await cvData(p), vb = await p.$eval('[data-lumina="ver-gl"]', c => c.dataset.atlasBytes).catch(() => '0');
  const tot = (+d.atlasBytes || 0) + (+vb || 0);
  ok(+d.atlasBytes > 0, 'the tiles\' canvas says its atlas size: data-atlas-bytes ' + d.atlasBytes);
  ok(tot > 0 && tot <= CAP, 'the atlases together ≤ 64 MB: ' + (tot / 1048576).toFixed(1) + ' MB (tiles ' + ((+d.atlasBytes || 0) / 1048576).toFixed(1) + ', versions ' + ((+vb || 0) / 1048576).toFixed(1) + ')');
  const c0 = await check(p, 'default atlas, top');
  ok(c0.J.length > 0 && c0.J.every(x => x === 'graded'), 'with room for every tile, every tile on screen is graded: ' + c0.J.filter(x => x === 'graded').length + ' / ' + c0.J.length);
  // 4. the scroll handler: halfway down, the tiles now on screen are drawn
  await scrollTo(p, 0.5); const c1 = await check(p, 'default atlas, halfway');
  ok(c1.J.length > 0 && c1.J.every(x => x === 'graded'), 'after a scroll, the tiles now on screen are graded: ' + c1.J.filter(x => x === 'graded').length + ' / ' + c1.J.length);
  await ctx.close();
}

// 2b. a small atlas (fewer cells than tiles): least recently used out on scroll, the drop-off honest
{
  const {ctx, p} = await open(SMALL);
  await grade(p); for (let k = 0; k < 40 && !(+(await cvData(p)).frames > 0); k++) await p.waitForTimeout(250);
  const d0 = await cvData(p);
  ok(+d0.atlasBytes === SMALL.w * SMALL.h * 4, 'the forced atlas is the one used: ' + d0.atlasBytes + ' bytes');
  await check(p, 'small atlas, top');
  const e0 = +(await cvData(p)).evicted || 0;
  for (const f of [0.35, 0.7, 1]) { await scrollTo(p, f); await check(p, 'small atlas, at ' + Math.round(f * 100) + ' %'); }
  const e1 = +(await cvData(p)).evicted || 0;
  ok(e1 > e0, 'scrolling evicts the least recently used frames: data-evicted ' + e0 + ' → ' + e1);
  await scrollTo(p, 0); const back = await check(p, 'small atlas, back at the top');
  const cells = Math.floor(SMALL.w / 128) * Math.floor(SMALL.h / 72), gb = back.J.filter(x => x === 'graded').length;   // the smallest cell is 128 × 72
  ok(gb === Math.min(cells, back.J.length), 'back at the top every cell goes to a tile on screen again: ' + gb + ' graded of ' + back.J.length + ', ' + cells + ' cells');
  await ctx.close();
}

// 5. speed (asked for by name only: the coordinator's heavy slot). On a Mac the GPU draws (ANGLE on Metal; SwiftShader, the CPU,
// measures the Mac's load, not the tiles: LUMINA_TILES_GL=swiftshader asks for it anyway), in a window large enough for about
// 80 tiles at once (− and = change the grid's interval, not its tile size).
if (process.env.LUMINA_TILES_SPEED === '1') {
  const gpu = process.platform === 'darwin' && process.env.LUMINA_TILES_GL !== 'swiftshader';
  const bs = gpu ? await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=metal']}) : b;
  const {ctx, p} = await open(null, {b:bs, vp:{width:2560, height:1600}});
  await grade(p); for (let k = 0; k < 40 && !(+(await cvData(p)).frames > 0); k++) await p.waitForTimeout(250); await p.waitForTimeout(800);
  const ren = await p.evaluate(sel => { const gl = document.querySelector(sel)?.getContext('webgl'), e = gl && gl.getExtension('WEBGL_debug_renderer_info'); return gl ? (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no webgl'; }, CV);
  const n = (await onScreen(p)).length, P95 = +process.env.LUMINA_TILES_DRAW_P95 || 4;
  const el = await p.$('[data-lumina="sort-grade"] [data-slider="con"]'); await el.scrollIntoViewIfNeeded(); const r = await el.boundingBox(), y = r.y + r.height / 2, x0 = r.x + r.width * 0.3;
  await p.mouse.move(x0, y); await p.mouse.down(); const ms = [];
  // each sample: the move's handler (to the microtask after it), the wait for the next frame (a frame callback asked for
  // before the move runs first in it), the tiles drawn in that frame (the page draws them in its own frame callback), and
  // which frame after the move they were drawn in (the first callback counts the frames; 1 = the first, none skipped)
  const H = [], W = [], D = []; let skipped = 0;
  for (let i = 1; i <= 40; i++) { const t = await p.evaluate(([x, y, sel]) => new Promise(res => { const c = document.querySelector(sel), d0 = c.dataset.drawn; let tf = 0, th = 0, fr = 0;
      const tick = () => { fr++; if (!tf) tf = performance.now(); if (fr < 30) requestAnimationFrame(tick); }; requestAnimationFrame(tick); const t0 = performance.now();
      const mo = new MutationObserver(() => { if (c.dataset.drawn !== d0) { mo.disconnect(); const t1 = performance.now(); res([t1 - t0, th - t0, (tf || t1) - t0, t1 - (tf || t1), fr]); } }); mo.observe(c, {attributes:true}); setTimeout(() => { mo.disconnect(); res(null); }, 500);
      window.dispatchEvent(new PointerEvent('pointermove', {clientX:x, clientY:y, pointerId:1, bubbles:true})); queueMicrotask(() => { th = performance.now(); }); }), [x0 + i * 4, y, CV]);
    // frame 0: drawn by a frame callback the page had already asked for, in the first frame too
    if (!t || t[4] > 1) skipped++; if (t) { ms.push(t[0]); H.push(t[1]); W.push(t[2]); D.push(t[3]); } }
  await p.mouse.up(); const qq = (A, f) => { const B = [...A].sort((a, b) => a - b); return B[Math.min(B.length - 1, Math.floor(f * B.length))] || 0; }, q = f => qq(ms, f);
  console.log('info  ' + ren + ' · drag over ' + n + ' tiles: ' + ms.length + ' samples, move → tiles drawn p50 ' + q(0.5).toFixed(1) + ' ms, p95 ' + q(0.95).toFixed(1) + ' ms');
  console.log('info  of which: the move\'s handler p50 ' + qq(H, 0.5).toFixed(1) + ' / p95 ' + qq(H, 0.95).toFixed(1) + ' ms · to the next frame p50 ' + qq(W, 0.5).toFixed(1) + ' / p95 ' + qq(W, 0.95).toFixed(1)
    + ' ms · the tiles drawn in it p50 ' + qq(D, 0.5).toFixed(1) + ' / p95 ' + qq(D, 0.95).toFixed(1) + ' ms (the GPU\'s own time after that is not in these)');
  ok(n >= Math.min(N, 70) && ms.length >= 30, 'the drag over ' + n + ' tiles on screen gave ' + ms.length + ' samples');
  ok(!skipped, 'every move drawn in the first frame after it: ' + skipped + ' of 40 skipped a frame or more');
  ok(qq(D, 0.95) <= P95, 'drawing the tiles p95 ≤ ' + P95 + ' ms: ' + qq(D, 0.95).toFixed(1));
  await ctx.close(); if (bs !== b) await bs.close();
} else console.log('skip  speed (LUMINA_TILES_SPEED=1, the heavy slot)');

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
