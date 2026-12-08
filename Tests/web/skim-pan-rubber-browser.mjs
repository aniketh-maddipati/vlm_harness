// The Reel band's ends (2026-12-06, motion charter item 4): a two-finger pan past the start or the end stretches the band
// (LuminaMotion.rubber, at most 40 px, less and less the further it is pulled) and comes back on LuminaMotion.glide when the
// wheel goes quiet (80 ms) or when a momentum event (outward, smaller than the one before) pushes further out. Drawn as a
// transform on the band, the playhead with it; under Reduce Motion it comes back at once. In a real browser.
// Bounded (LUMINA_WEB_LIMIT, 180 s).
//   node Tests/web/skim-pan-rubber-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-pan-rubber-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-rubber-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 0; i < 4; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=24:duration=8', '-vf', 'hue=h=' + i * 80,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '60k', path.join(dir, 'C000' + (i + 1) + '.MP4')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(200);
const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
{ const R = {}; F.forEach(c => { R[c.id] = Array.from({length:10}, (_, j) => [j * 0.75, j * 0.75 + 0.5, 'keep']); }); await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(900);
const band = () => p.evaluate(() => window.luminaSkimDebug('band'));
// wheel events sent inside the page, back to back, reading the band after each: no round trip between them, so no gap
// reaches the 80 ms quiet by accident
const pulls = D => p.evaluate(D => { const s = document.querySelector('[data-lumina="reel-strip"]'), r = s.getBoundingClientRect(), out = [];
  for (const dx of D) { s.dispatchEvent(new WheelEvent('wheel', {deltaX:dx, deltaY:0, clientX:r.left + r.width / 2, clientY:r.top + r.height / 2, bubbles:true, cancelable:true})); const B = window.luminaSkimDebug('band'); out.push({tx:B.tx, ov:B.ov, gliding:B.gliding, t0:B.t0}); }
  return out; }, D);
const look = () => p.evaluate(() => ({cv:document.querySelector('[data-lumina="reel-band"]').style.transform, head:document.querySelector('[data-lumina="reel-head"]').style.transform}));
let B = await band(); const mid = {x:B.box.x + B.box.w / 2, y:B.box.y + B.box.h / 2};
await p.mouse.move(mid.x, mid.y); await p.keyboard.press('Home'); await p.keyboard.press('0');   // forty short shots open with room to hold one: 0 is the whole film, the zoom this test starts from
for (let k = 0; k < 3; k++) await p.keyboard.press('='); await p.waitForTimeout(150);
B = await band(); ok(B.z > 3 && B.t0 === 0, 'zoomed ×' + B.z.toFixed(1) + ', the view at the start');

// 1. past the start: equal pulls stretch less and less, never past 40 px; the view stays at the start
const tx = (await pulls(Array(8).fill(-40))).map(o => o.tx);
const d = tx.map((x, i) => x - (i ? tx[i - 1] : 0));
ok(tx[0] > 0 && tx.every(x => x <= 40) && d.slice(1).every((x, i) => x <= d[i] + 0.01) && d[7] < d[0] * 0.6, 'past the start: the band stretches right, less each pull, ≤ 40 px (' + tx.map(x => x.toFixed(1)).join(' ') + ')');
B = await band(); { const L = await look(), hx = parseFloat((L.head || '').replace('translateX(', ''));
  ok(B.t0 === 0 && /translateX\(/.test(L.cv), 'drawn as a transform on the band; the view stays at the start (' + L.cv + ')');
  ok(Math.abs(hx - B.tx) < 1, 'the playhead (at 0 s) goes with it (' + L.head + ')'); }
// 2. quiet: it comes back on the glide, the playhead with it
const watch = () => p.evaluate(() => { const cv = document.querySelector('[data-lumina="reel-band"]'); window.__seen = []; new MutationObserver(() => { const S = window.__seen, x = cv.style.transform; if (S[S.length - 1] !== x) S.push(x); }).observe(cv, {attributes:true, attributeFilter:['style']}); });
const seenX = () => p.evaluate(() => window.__seen.map(s => s ? parseFloat(s.replace('translateX(', '')) : 0));
await watch(); await p.waitForTimeout(900); B = await band(); const L2 = await look(), back = await seenX();
ok(back.length >= 4 && back.every(x => x >= 0 && x <= 40) && back[back.length - 1] === 0 && B.ov === 0 && !B.gliding && L2.cv === '', 'quiet 80 ms: back to 0 on the glide over ' + back.length + ' frames (' + [tx[7]].concat(back.filter((_, i) => i % 3 === 0)).map(x => x.toFixed(1)).join(' → ') + ')');

// 3. the end, and a pull back in pans as usual
for (let k = 0; k < 40 && (await band()).ov === 0; k++) await p.mouse.wheel(300, 0);
B = await band(); const hi = B.t0; ok(B.ov > 0 && B.tx < 0 && B.tx >= -40, 'past the end: the band stretches left (' + B.tx.toFixed(1) + ' px, view at ' + hi.toFixed(2) + ' s)');
await p.mouse.wheel(-200, 0); await p.mouse.wheel(-200, 0); B = await band(); ok(B.ov === 0 && B.tx === 0 && B.t0 < hi, 'pulled back in: unstretched, then it pans (' + B.t0.toFixed(2) + ' s)');
await p.waitForTimeout(300);

// 4. a flick into the end: momentum events (outward, each smaller) bring it back before the wheel goes quiet
for (let k = 0; k < 40 && (await band()).ov === 0; k++) await p.mouse.wheel(300, 0);
const G = await pulls([60, 45, 35, 25]), g = G[1], g2 = G[3];
ok(g.gliding && Math.abs(g2.tx) <= Math.abs(g.tx) + 15, 'the flick’s tail: coming back at once, further events don’t pull it out (' + g.tx.toFixed(1) + ' → ' + g2.tx.toFixed(1) + ')');
for (let k = 0; k < 30 && ((B = await band()).tx !== 0 || B.gliding); k++) await p.waitForTimeout(50); ok(B.tx === 0 && !B.gliding && B.ov === 0, 'at rest at the end (' + JSON.stringify({tx:B.tx, ov:B.ov, gliding:B.gliding}) + ')');

// 5. Reduce Motion: back at once
await p.evaluate(() => { window.luminaMotionOff = true; }); await p.keyboard.press('Home'); await p.keyboard.press('0'); for (let k = 0; k < 3; k++) await p.keyboard.press('='); await p.waitForTimeout(100);
const r0 = (await pulls(Array(4).fill(-40)))[3].tx;
await watch(); await p.waitForTimeout(400); B = await band(); const seen = await p.evaluate(() => window.__seen);
ok(r0 > 0 && B.tx === 0 && !B.gliding && seen.length === 1 && seen[0] === '', 'Reduce Motion: stretched ' + r0.toFixed(1) + ' px, back in one step when quiet (' + JSON.stringify(seen) + ')');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
