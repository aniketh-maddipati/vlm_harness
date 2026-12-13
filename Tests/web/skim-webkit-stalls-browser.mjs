// The two WebKit stalls skim-polish measured (2026-12-06, ~/LuminaEvidence/motion/webkit/after-pace16), checked by what the
// page does, in headless Chromium (no timings: WebKit's own numbers come from Tests/web/skim-webkit-frames.py on the Mac).
//   1. The Reel's seek and the song's scrub: WebKit's texImage2D of a frame not yet decoded waited 1 s inside 'loadeddata'.
//      The Reel now uploads a frame only once it is presented (requestVideoFrameCallback): no video upload from inside a
//      'seeked' or 'loadeddata', and after a seek the picture is still the new frame.
//   2. A Color slider's move: each re-uploaded the paused frame (twice) and drew at once. Now a paused frame already in the
//      texture is not uploaded again, the redraw waits for the next frame (once however many moves), and a seek of the
//      paused Viewer still uploads its new frame.
//   3. Exposure's slider (Contrast's was clean in WebKit, Exposure's 40 ms a move): its SVG filter, one per 1/100 stop, kept
//      off the picture under the look canvas and off the thumbnails while dragged (brightness() then, exact on release).
//   4. The drag's first frames (51, 38, 38 ms): the look canvas is compiled and drawn once while still transparent, when the
//      Viewer shows a clip with no look, so the first move compiles nothing.
// Bounded (LUMINA_WEB_LIMIT, 240 s).
//   node Tests/web/skim-webkit-stalls-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-webkit-stalls-browser', 240);
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-stalls-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
[0, 1].forEach(i => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=6', '-vf', 'hue=h=' + (i + 1) * 90,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, 'C000' + (i + 1) + '.MP4')]));

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
// every video upload, with whether it ran inside a video's 'seeked' / 'loadeddata' listener and which canvas it went to
await ctx.addInitScript(() => {
  window.__up = []; let inEv = 0;
  const add = EventTarget.prototype.addEventListener; EventTarget.prototype.addEventListener = function (k, f, o) {
    if (this instanceof HTMLVideoElement && (k === 'seeked' || k === 'loadeddata') && typeof f === 'function') { const g = f; f = function (e) { inEv++; try { return g.call(this, e); } finally { inEv--; } }; }
    return add.call(this, k, f, o); };
  const P = WebGLRenderingContext.prototype, ti = P.texImage2D, cs = P.compileShader; window.__cs = 0;
  P.compileShader = function (...a) { window.__cs++; return cs.apply(this, a); };
  P.texImage2D = function (...a) { const s = a[a.length - 1]; if (s && s.tagName === 'VIDEO') window.__up.push({cv:this.canvas.getAttribute('data-lumina') || '?', inEv:inEv > 0, v:s.getAttribute('data-lumina') || 'viewer'}); return ti.apply(this, a); };
});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(600);
const ups = () => p.evaluate(() => window.__up.slice());

// 2. the Color slider, in the Viewer
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1200);
// 4. the look canvas is ready before the first move: compiled and drawn once while still transparent, so the drag's first
// frame compiles nothing (WebKit: 51, 38, 38 ms at the first frames, 2026-12-06)
const W0 = await p.$eval('[data-lumina="viewer-look"]', c => ({look:c.dataset.look, warm:c.dataset.warmFor || '', op:c.style.opacity, wc:getComputedStyle(c).willChange}));
const cur = await p.evaluate(() => (window.luminaSkimDebug('facts').find(c => c.cur) || {}).id || '');
ok(W0.look === 'as shot' && W0.op === '0' && !!W0.warm && (!cur || W0.warm === cur) && /opacity/.test(W0.wc), 'the Viewer on a clip with no look: its look canvas warmed for it while transparent (' + JSON.stringify(W0) + ')');
const cs0 = await p.evaluate(() => window.__cs);
{ const el = await p.$('[data-slider="con"]'); await el.scrollIntoViewIfNeeded(); const r = await el.boundingBox(), y = r.y + r.height / 2, x = r.x + r.width * 0.3;
  await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i <= 4; i++) await p.mouse.move(x + i * 4, y); await p.waitForTimeout(300);
  const n0 = (await ups()).length;
  // twenty moves, ten of them in one task (faster than frames)
  for (let i = 1; i <= 10; i++) await p.mouse.move(x + 16 + i * 6, y);
  await p.evaluate(([x, y]) => { for (let i = 1; i <= 10; i++) window.dispatchEvent(new PointerEvent('pointermove', {clientX:x + i * 5, clientY:y, pointerId:1, bubbles:true})); }, [x + 76, y]);
  await p.waitForTimeout(300); const U = (await ups()).slice(n0);
  ok(U.filter(u => u.v === 'viewer').length === 0, 'twenty slider moves on a paused clip upload its frame no more: ' + U.length + ' uploads');
  ok(await p.$eval('[data-lumina="viewer-look"]', c => c.dataset.look) === 'on' && /Contrast/.test(await p.evaluate(() => document.querySelector('[data-lumina="look-say"]')?.innerText || '')), 'the picture is graded with the new Contrast');
  // ten moves in one task: drawn once, on the next frame (the canvas is drawn by gradeRun's drawArrays: count them)
  const draws = await p.evaluate(([x, y]) => new Promise(res => { const cv = document.querySelector('[data-lumina="viewer-look"]'), gl = cv.getContext('webgl'), da = gl.drawArrays; let n = 0, n1 = -1;
    gl.drawArrays = function (...a) { n++; return da.apply(this, a); };
    for (let i = 1; i <= 10; i++) window.dispatchEvent(new PointerEvent('pointermove', {clientX:x - i * 5, clientY:y, pointerId:1, bubbles:true}));
    n1 = n; requestAnimationFrame(() => requestAnimationFrame(() => { gl.drawArrays = da; res([n1, n]); })); }), [x + 120, y]);
  ok(await p.evaluate(() => window.__cs) === cs0, 'the first slider drag compiles nothing: ' + (await p.evaluate(() => window.__cs) - cs0) + ' shaders compiled in it');
  await p.mouse.up(); await p.waitForTimeout(900);
  ok(draws[0] === 0 && draws[1] >= 1 && draws[1] <= 2, 'ten moves in one task: nothing drawn inside them, drawn on the next frame (' + draws.join(' → ') + ' draws)');
  // a paused seek still uploads its new frame
  const n1 = (await ups()).length; const t0 = await p.evaluate(() => document.querySelector('video:not([data-lumina])').currentTime);
  { const S = await p.$eval('[data-lumina="scrub"]', e => { const r = e.getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; }); await p.mouse.click(S.x + S.w * 0.6, S.y + S.h / 2); } await p.waitForTimeout(900);
  const t1 = await p.evaluate(() => document.querySelector('video:not([data-lumina])').currentTime);
  if (process.env.DBG) console.log('DBG videos', JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('video')].map(v => ({dl:v.getAttribute('data-lumina'), t:v.currentTime, paused:v.paused, rs:v.readyState, src:!!v.src, op:v.style.opacity})))), await p.$eval('[data-lumina="viewer-look"]', c => c.dataset.look));
  ok(Math.abs(t1 - t0) > 0.5 && (await ups()).slice(n1).some(u => u.v === 'viewer'), 'a seek of the paused Viewer (' + t0.toFixed(2) + ' → ' + t1.toFixed(2) + ' s) uploads its new frame');
}

// 3. Exposure's slider: its SVG filter (one per 1/100 stop) is drawn on the CPU in WebKit. While the look canvas is the picture
// nothing under it carries one; while the slider is dragged the thumbnails take brightness() and no filter is made; on
// release the thumbnails have the exact filter again.
{ const F = () => p.evaluate(() => { const fl = [...document.querySelectorAll('*')].filter(e => e.style && e.style.filter && e.style.filter !== 'none' && !e.closest('svg'));
    return {n:document.querySelectorAll('#lumina-pv-filters filter[data-ev]').length, url:fl.filter(e => /lumina-ev/.test(e.style.filter)).length, br:fl.filter(e => /brightness/.test(e.style.filter)).length,
      under:['video:not([data-lumina])', '[data-lumina="viewer-preview"]'].map(q => (document.querySelector(q) || {style:{}}).style.filter || 'none'), look:document.querySelector('[data-lumina="viewer-look"]').dataset.look}; });
  for (let k = 0; k < 4 && (await F()).look !== 'as shot'; k++) { await p.keyboard.press('Meta+z'); await p.waitForTimeout(400); }   // from no look, as a first drag is
  // the clip's thumbnail has its picture (frames are made in the background, later under load): only a picture takes a filter
  const thumb = () => p.evaluate(id => [...document.querySelectorAll('[data-strip="' + id + '"], [data-strip="' + id + '"] *')].some(e => /url\(/.test(e.style.background || e.style.backgroundImage || '')), W0.warm);
  for (let k = 0; k < 120 && !(await thumb()); k++) await p.waitForTimeout(250);
  ok(await thumb(), 'the clip\'s own thumbnail (' + W0.warm + ') has its picture before Exposure is dragged');
  // where the slider is now (the undos and the thumbnails' pictures move the panel), and what it says before the drag
  const el = await p.$('[data-slider="ev"]'); await el.scrollIntoViewIfNeeded(); const r = await el.boundingBox(); let y = r.y + r.height / 2, x = r.x + r.width * 0.5;
  const ev0 = await el.getAttribute('aria-valuetext');
  const fB = await F(); ok(fB.look === 'as shot', 'Exposure is dragged from no look (' + fB.look + ')'); await p.mouse.move(x, y);
  // measured again under the pointer: a render the move brings (the top bar's "ready" line going) moves the panel
  for (let i = 0; i < 4; i++) { await p.waitForTimeout(60); const q = await el.boundingBox(); const qx = q.x + q.width * 0.5, qy = q.y + q.height / 2; if (Math.abs(qy - y) < 1 && Math.abs(qx - x) < 1) break; x = qx; y = qy; await p.mouse.move(x, y); }
  await p.mouse.down(); for (let i = 1; i <= 4; i++) await p.mouse.move(x + i * 4, y); const fA = await F(); await p.waitForTimeout(300);
  ok(!fA.under.some(q => /url\(/.test(q)), 'while the look canvas fades in, the picture under it carries no SVG filter either (' + fA.under.join(', ') + ')');
  const f0 = await F(); for (let i = 1; i <= 12; i++) { await p.mouse.move(x + 16 + i * 5, y); await p.waitForTimeout(20); } await p.waitForTimeout(200); const f1 = await F();
  const ev1 = await el.getAttribute('aria-valuetext'); ok(ev1 !== ev0, 'the drag moved Exposure (' + ev0 + ' → ' + ev1 + ')');
  ok(f1.n === fB.n && f1.url === 0 && f1.br >= 1, 'an Exposure drag makes no SVG filter: thumbnails on brightness() (' + f1.br + '), none on an ev filter, ' + (f1.n - fB.n) + ' filters made from the press through 16 moves');
  ok(f1.look === 'on' && f1.under.every(q => q === 'none'), 'under the look canvas the video and its preview canvas carry no filter (' + f1.under.join(', ') + ')');
  await p.mouse.up(); await p.waitForTimeout(500); const f2 = await F();
  ok(f2.br === 0 && f2.url >= 1, 'on release the thumbnails have the exact Exposure filter again (' + f2.url + ' on it, ' + f2.br + ' on brightness())');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
}

// 1. the Reel's seek
await p.keyboard.press('Escape'); await p.waitForTimeout(400);
{ const F = await p.evaluate(() => window.luminaSkimDebug('facts')), R = {}; F.forEach(c => { R[c.id] = [[0.5, 5.5, 'keep']]; });
  await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(1200);
ok(!!(await p.$('[data-lumina="reel-strip"]')), 'on the Reel');
const at = () => p.$eval('[data-lumina="reel-look"]', c => ({at:c.dataset.at, op:c.style.opacity})).catch(() => ({}));
const B = await p.$eval('[data-lumina="reel-strip"]', e => { const r = e.getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width}; });
const m0 = (await ups()).length, seen = [];
const pic = async () => { const r = await p.$eval('[data-lumina="reel-look"]', e => { const r = e.getBoundingClientRect(); return {x:r.x + r.width * 0.2, y:r.y + r.height * 0.2, width:r.width * 0.6, height:r.height * 0.6}; });
  return (await p.screenshot({clip:r})).toString('base64'); };
for (const f of [0.2, 0.45, 0.7, 0.3]) { await p.mouse.click(B.x + B.w * f, B.y + 2); await p.waitForTimeout(700);
  const r = await at(), v = await p.evaluate(() => { const on = ['reel-a', 'reel-b'].map(n => document.querySelector('[data-lumina="' + n + '"]')); return on.map(x => x && x.currentTime.toFixed(2)); });
  seen.push({f, at:r.at, op:r.op, v, pic:await pic()}); }
const RU = (await ups()).slice(m0).filter(u => u.cv === 'reel-look');
ok(RU.length > 0 && !RU.some(u => u.inEv), 'the Reel uploads its frames, none from inside seeked / loadeddata (' + RU.length + ' uploads, ' + RU.filter(u => u.inEv).length + ' inside)');
ok(seen.every(s => s.op === '1' && s.v.includes(s.at)), 'after each seek the Reel shows the frame it went to: ' + seen.map(s => s.at + ' of ' + s.v.join('/')).join(' · '));
ok(seen.every((s, i) => !i || s.pic !== seen[i - 1].pic), 'each seek draws a new picture on the Reel');

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
