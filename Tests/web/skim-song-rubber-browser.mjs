// The song lane's ends (2026-12-06, motion charter item 4, as the Reel band in skim-pan-rubber-browser): a two-finger pan
// past the song's start or end stretches the lane (LuminaMotion.rubber, at most 40 px, less and less the further it is
// pulled) and comes back on LuminaMotion.glide when the wheel goes quiet (80 ms) or a momentum event (outward, smaller than
// the one before) pushes further out. Drawn as a transform on the lane's canvas, the playhead with it; under Reduce Motion it
// comes back at once. In a real browser. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   node Tests/web/skim-song-rubber-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-song-rubber-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-song-rubber-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 0; i < 3; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=24:duration=3', '-vf', 'hue=h=' + i * 80,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '60k', path.join(dir, 'C000' + (i + 1) + '.MP4')]);
const song = path.join(T, 'Song.flac');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*exp(-30*mod(t,0.5))*sin(2*PI*60*t)|0.3*sin(2*PI*330*t)':s=44100:d=60", '-c:a', 'flac', song]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--autoplay-policy=no-user-gesture-required']});
const ctx = await b.newContext({viewport:{width:1440, height:1000}});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(200);
const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
{ const R = {}; F.forEach(c => { R[c.id] = [[0, 2.5, 'keep']]; }); await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(900);
await p.setInputFiles('[data-lumina="reel-music-input"]', song);
const dbg = () => p.evaluate(() => window.luminaSkimDebug('track'));
for (let k = 0; k < 80; k++) { await p.waitForTimeout(150); const d = await dbg(); if (d.song && d.song.peaks && d.song.openMs != null) break; }
ok(await p.evaluate(() => !!document.querySelector('[data-lumina="track-canvas"]')), 'the song lane is drawn');

// wheel events sent inside the page, back to back, reading the lane after each: no gap reaches the 80 ms quiet by accident
const pulls = D => p.evaluate(D => { const s = document.querySelector('[data-lumina="track-wave"]'), r = s.getBoundingClientRect(), out = [];
  for (const dx of D) { s.dispatchEvent(new WheelEvent('wheel', {deltaX:dx, deltaY:0, clientX:r.left + r.width / 2, clientY:r.top + r.height / 2, bubbles:true, cancelable:true})); const d = window.luminaSkimDebug('track'); out.push({tx:d.tx, ov:d.ov, gliding:d.gliding, a:d.view.a, b:d.view.b}); }
  return out; }, D);
const look = () => p.evaluate(() => ({cv:document.querySelector('[data-lumina="track-canvas"]').style.transform, head:new DOMMatrixReadOnly(getComputedStyle(document.querySelector('[data-lumina="track-head"]')).transform).m41}));
const W = await p.evaluate(() => document.querySelector('[data-lumina="track-wave"]').getBoundingClientRect());
await p.mouse.move(W.x + W.width / 2, W.y + W.height / 2); await p.keyboard.press('Home'); await p.keyboard.press('0'); for (let k = 0; k < 3; k++) await p.keyboard.press('='); await p.waitForTimeout(150);
let d = await dbg(); const full = d.full;
ok(d.view.b - d.view.a < (full.b - full.a) / 4 && Math.abs(d.view.a - full.a) < 0.01, 'the song zoomed in, the view at its start (' + d.view.a.toFixed(2) + ' … ' + d.view.b.toFixed(2) + ' s of ' + full.a.toFixed(2) + ' … ' + full.b.toFixed(2) + ')');

// 1. past the start: equal pulls stretch less and less, never past 40 px; the view stays at the start
const tx = (await pulls(Array(8).fill(-40))).map(o => o.tx), dd = tx.map((x, i) => x - (i ? tx[i - 1] : 0));
ok(tx[0] > 0 && tx.every(x => x <= 40) && dd.slice(1).every((x, i) => x <= dd[i] + 0.01) && dd[7] < dd[0] * 0.6, 'past the start: the lane stretches right, less each pull, ≤ 40 px (' + tx.map(x => x.toFixed(1)).join(' ') + ')');
d = await dbg(); { const L = await look(); const x0 = (0 - d.view.a) / (d.view.b - d.view.a) * W.width;
  ok(Math.abs(d.view.a - full.a) < 0.01 && /translateX\(/.test(L.cv), 'drawn as a transform on the lane; the view stays at the start (' + L.cv + ')');
  ok(Math.abs(L.head - (x0 + d.tx)) < 1.5, 'the playhead goes with it (' + L.head.toFixed(1) + ' px, ' + (x0 + d.tx).toFixed(1) + ' expected)'); }

// 2. quiet: it comes back on the glide
const watch = () => p.evaluate(() => { const cv = document.querySelector('[data-lumina="track-canvas"]'); window.__seen = []; new MutationObserver(() => { const S = window.__seen, x = cv.style.transform; if (S[S.length - 1] !== x) S.push(x); }).observe(cv, {attributes:true, attributeFilter:['style']}); });
const seenX = () => p.evaluate(() => window.__seen.map(s => s ? parseFloat(s.replace('translateX(', '')) : 0));
await watch(); await p.waitForTimeout(900); d = await dbg(); { const L = await look(), back = await seenX();
  ok(back.length >= 4 && back.every(x => x >= 0 && x <= 40) && back[back.length - 1] === 0 && d.ov === 0 && !d.gliding && L.cv === '', 'quiet 80 ms: back to 0 on the glide over ' + back.length + ' frames (' + back.filter((_, i) => i % 3 === 0).map(x => x.toFixed(1)).join(' ') + ')'); }

// 3. the end, and a pull back in pans as usual
for (let k = 0; k < 60 && (await dbg()).ov === 0; k++) await p.mouse.wheel(400, 0);
d = await dbg(); const hiA = d.view.a; ok(d.ov > 0 && d.tx < 0 && d.tx >= -40 && Math.abs(d.view.b - full.b) < 0.01, 'past the end: the lane stretches left (' + d.tx.toFixed(1) + ' px, the view at the song’s end)');
await p.mouse.wheel(-200, 0); await p.mouse.wheel(-200, 0); d = await dbg(); ok(d.ov === 0 && d.tx === 0 && d.view.a < hiA, 'pulled back in: unstretched, then it pans (' + d.view.a.toFixed(2) + ' s)');
await p.waitForTimeout(300);

// 4. a flick into the end: momentum events (outward, each smaller) bring it back before the wheel goes quiet
for (let k = 0; k < 60 && (await dbg()).ov === 0; k++) await p.mouse.wheel(400, 0);
const G = await pulls([60, 45, 35, 25]), g = G[1], g2 = G[3];
ok(g.gliding && Math.abs(g2.tx) <= Math.abs(g.tx) + 15, 'the flick’s tail: coming back at once, further events don’t pull it out (' + g.tx.toFixed(1) + ' → ' + g2.tx.toFixed(1) + ')');
for (let k = 0; k < 30 && ((d = await dbg()).tx !== 0 || d.gliding); k++) await p.waitForTimeout(50);
ok(d.tx === 0 && !d.gliding && d.ov === 0, 'at rest at the end (' + JSON.stringify({tx:d.tx, ov:d.ov, gliding:d.gliding}) + ')');

// 5. a scrub while stretched starts from the unstretched lane
const S0 = (await pulls([300, 300]))[1]; await p.mouse.move(W.x + W.width / 2, W.y + W.height / 2); await p.mouse.down(); d = await dbg(); await p.mouse.up();
ok(S0.ov !== 0 && d.tx === 0 && d.ov === 0, 'a scrub lets go of the stretch first (' + S0.tx.toFixed(1) + ' → ' + d.tx + ')');

// 6. Reduce Motion: back at once
await p.evaluate(() => { window.luminaMotionOff = true; }); await p.keyboard.press('0'); await p.keyboard.press('Home'); for (let k = 0; k < 3; k++) await p.keyboard.press('='); await p.waitForTimeout(100);
const r0 = (await pulls(Array(4).fill(-40)))[3].tx;
await watch(); await p.waitForTimeout(400); d = await dbg(); const seen = await p.evaluate(() => window.__seen);
ok(r0 > 0 && d.tx === 0 && !d.gliding && seen.length === 1 && seen[0] === '', 'Reduce Motion: stretched ' + r0.toFixed(1) + ' px, back in one step when quiet (' + JSON.stringify(seen) + ')');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
