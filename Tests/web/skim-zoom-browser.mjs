// The Reel's band zooms and pans (2026-12-04, slice 3): a 500-shot cut, in a real browser. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. ⌃-wheel (a pinch) zooms around the pointer: the time under it stays under it. = / − around the playhead, 0 fits.
//   2. Two fingers sideways (wheel deltaX) pan; a click seeks to the time under it at any zoom.
//   3. Edits keep working zoomed: a cut dragged 12 px rolls by 12 px of the zoomed band.
//   4. Playing past the view turns the page.
//   5. 500 shots: zoom and pan paint p95 ≤ 16 ms (LUMINA_ZOOM_P95).
//   node Tests/web/skim-zoom-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-zoom-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-zoom-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 0; i < 10; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=24:duration=31', '-vf', 'hue=h=' + i * 36,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '60k', path.join(dir, 'C' + String(i + 1).padStart(4, '0') + '.MP4')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 90; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(200);
const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
{ const R = {}; F.forEach(c => { R[c.id] = Array.from({length:50}, (_, j) => [j * 0.6, j * 0.6 + 0.5, 'keep']); }); await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(1500);
const band = () => p.evaluate(() => window.luminaSkimDebug('band'));
{ const B0 = await band(); ok(B0.z > 1 && B0.t0 === 0, '500 short shots open with room to hold one (zoom ×' + B0.z.toFixed(1) + ', ' + B0.L.toFixed(1) + ' s across)'); await p.keyboard.press('0'); await p.waitForTimeout(200); }   // 0: the whole film, where this test starts
let B = await band(); const span = B.L, mid = {x:B.box.x + B.box.w / 2, y:B.box.y + B.lay.L[B.lane].y + 10}, tAt = (B, x) => B.t0 + (x - B.box.x) / B.box.w * B.L;
ok(B.S.length === 500 && B.z === 1 && B.t0 === 0, 'a 500-shot cut, the whole of it on the band (' + B.S.length + ' shots, ' + span.toFixed(1) + ' s)');

// 1. a pinch around the pointer, a third of the way in
const px = B.box.x + B.box.w / 3, t1 = tAt(B, px);
await p.mouse.move(px, mid.y); await p.keyboard.down('Control'); for (let k = 0; k < 8; k++) { await p.mouse.wheel(0, -60); await p.waitForTimeout(20); } await p.keyboard.up('Control'); await p.waitForTimeout(100);
B = await band(); ok(B.z > 4 && Math.abs(tAt(B, px) - t1) < B.L * 0.01, 'a pinch zooms ×' + B.z.toFixed(1) + ' and the time under the pointer stays (' + t1.toFixed(2) + ' → ' + tAt(B, px).toFixed(2) + ' s)');
await p.keyboard.press('0'); await p.waitForTimeout(100); B = await band(); ok(B.z === 1 && B.t0 === 0, '0 fits the cut again');
await p.mouse.click(px, mid.y); await p.waitForTimeout(100); const tp = (await band()).t;
await p.mouse.move(2, 600); for (let k = 0; k < 6; k++) await p.keyboard.press('=');
await p.waitForTimeout(100); B = await band(); ok(B.z > 8 && tp >= B.t0 && tp <= B.t0 + B.L, '= zooms around the playhead (×' + B.z.toFixed(1) + ', playhead ' + tp.toFixed(2) + ' in ' + B.t0.toFixed(2) + '–' + (B.t0 + B.L).toFixed(2) + ')');

// 2. pan, then a click seeks under the pointer
const t0a = B.t0; await p.mouse.move(mid.x, mid.y); await p.mouse.wheel(300, 0); await p.waitForTimeout(100); B = await band();
ok(B.t0 > t0a + B.L * 0.15, 'two fingers sideways pan (' + t0a.toFixed(2) + ' → ' + B.t0.toFixed(2) + ' s)');
await p.mouse.click(B.box.x + B.box.w * 0.25, mid.y + 30 > B.box.y + B.lay.H ? mid.y : mid.y); await p.waitForTimeout(150); { const B2 = await band(); ok(Math.abs(B2.t - (B.t0 + 0.25 * B.L)) < B.L * 0.03, 'a click seeks to the time under it (' + B2.t.toFixed(2) + ' s, want ' + (B.t0 + 0.25 * B.L).toFixed(2) + ')'); }

// 3. a roll while zoomed: 12 px is 12 px of this band (the shots are 0.5 s, a roll leaves each at least 0.25 s)
B = await band(); { const X = t => B.box.x + (t - B.t0) / B.L * B.box.w, y = B.box.y + B.lay.L[B.lane].y + B.lay.L[B.lane].h * 0.4;
  const i = B.S.findIndex(s => s.at > B.t0 + B.L * 0.3 && s.at < B.t0 + B.L * 0.6 && Math.abs(s.at - B.t) > B.L * 0.05); const cutT = B.S[i].at, want = 12 / B.box.w * B.L;
  await p.mouse.move(X(cutT), y); await p.mouse.down(); for (let k = 1; k <= 6; k++) await p.mouse.move(X(cutT) + 2 * k, y); await p.mouse.up(); await p.waitForTimeout(300);
  const B2 = await band(), d = B2.S[i].at - cutT; ok(i > 0 && Math.abs(d - want) < want * 0.2, 'zoomed, a cut dragged 12 px rolls ' + d.toFixed(3) + ' s (want ' + want.toFixed(3) + ')'); }
await p.keyboard.press('Meta+z'); await p.waitForTimeout(200);

// 4. playing past the view turns the page
await p.keyboard.press('0'); for (let k = 0; k < 14; k++) await p.keyboard.press('='); await p.keyboard.press('Home'); await p.waitForTimeout(150);
B = await band(); const L4 = B.L; await p.keyboard.press(' '); await p.waitForTimeout(Math.min(4000, L4 * 1500 + 600)); await p.keyboard.press(' '); await p.waitForTimeout(150);
B = await band(); ok(B.t0 > 0 && B.t >= B.t0 && B.t <= B.t0 + B.L, 'playing past the view turns the page (view ' + L4.toFixed(2) + ' s, now ' + B.t0.toFixed(2) + '–' + (B.t0 + B.L).toFixed(2) + ', playhead ' + B.t.toFixed(2) + ')');

// 5. the speed: zoom in and out and pan across 500 shots
await p.keyboard.press('0'); await p.mouse.move(mid.x, mid.y);
for (let r = 0; r < 3; r++) { await p.keyboard.down('Control'); for (let k = 0; k < 20; k++) await p.mouse.wheel(0, -40); for (let k = 0; k < 20; k++) await p.mouse.wheel(0, 40); await p.keyboard.up('Control'); }
await p.keyboard.down('Control'); for (let k = 0; k < 10; k++) await p.mouse.wheel(0, -60); await p.keyboard.up('Control'); for (let k = 0; k < 60; k++) await p.mouse.wheel(k < 30 ? 80 : -80, 0);
B = await band(); const lim = +(process.env.LUMINA_ZOOM_P95 || 16);
ok(B.zn >= 150 && B.zp95 != null && B.zp95 <= lim, 'zoom and pan over 500 shots: p95 ' + (B.zp95 || 0).toFixed(2) + ' ms over ' + B.zn + ' paints (≤ ' + lim + ')');
if (process.env.LUMINA_SHOT) await p.screenshot({path:process.env.LUMINA_SHOT});
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
