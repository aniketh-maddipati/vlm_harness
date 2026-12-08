// I058 (2026-12-04): ⌘Z on the Reel redraws the band, and the Reel's picture shows on the way back in. In a real browser.
//   1. On Picks a trim and a roll are the Viewer's ranges, a move makes a variant: ⌘Z (and ⇧⌘Z) puts the band back as it
//      was drawn, at once, without leaving the Reel.
//   2. Leave the Reel and come back: the picture shows the shot at the playhead (not black) before anything plays, even in
//      a WebKit that sends no frame events until play (stood in for here by holding the Reel's 'seeked' / 'loadeddata').
// Bounded (LUMINA_WEB_LIMIT, 180 s).
//   node Tests/web/skim-undo-band-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-undo-band-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-undoband-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
[0, 1].forEach(i => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=6', '-vf', 'hue=h=' + (i + 1) * 90,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, 'C000' + (i + 1) + '.MP4')]));

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
// a WebKit stand-in: while window.__hold is set, the Reel's videos never hear 'seeked' / 'loadeddata'
await ctx.addInitScript(() => { const add = EventTarget.prototype.addEventListener; EventTarget.prototype.addEventListener = function (k, f, o) {
  if (this instanceof HTMLVideoElement && (k === 'seeked' || k === 'loadeddata')) { const g = f; f = function (e) { if (window.__hold && /^reel-/.test(this.getAttribute('data-lumina') || '')) return; return g.call(this, e); }; }
  return add.call(this, k, f, o); }; });
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(200);
const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), {[F[0].id]:[[0, 2.3, 'keep']], [F[1].id]:[[0, 2.8, 'keep']]});
await p.keyboard.press('Meta+3'); await p.waitForTimeout(900);
const band = () => p.evaluate(() => window.luminaSkimDebug('band'));
const pix = () => p.evaluate(() => document.querySelector('[data-lumina="reel-band"]').toDataURL());
const lens = B => B.S.map(s => s.len.toFixed(2)).join(' '), near = (B, want) => B.S.length === want.length && B.S.every((s, i) => Math.abs(s.len - want[i]) < 0.05);
const drag = async (t0, t1) => { const B = await band(), X = t => B.box.x + t / B.L * B.box.w, y = B.box.y + B.lay.L[B.lane].y + B.lay.L[B.lane].h * 0.4;
  await p.mouse.move(X(t0), y); await p.mouse.down(); for (let k = 1; k <= 8; k++) await p.mouse.move(X(t0) + (X(t1) - X(t0)) * k / 8, y); await p.mouse.up(); await p.mouse.move(4, 4); await p.waitForTimeout(450); };   // off the band: the grip under the pointer and the snap's line are not part of the picture compared

let B = await band(); const img0 = await pix();
ok(lens(B) === '2.30 2.80' && !!img0, 'the Reel: C0001 2.3 s, C0002 2.8 s (' + lens(B) + ')');
// 1a. a trim: C0002's out edge from 5.1 s to 4.2 s, then ⌘Z
await drag(5.1 - 0.02, 4.2); B = await band(); ok(near(B, [2.3, 1.9]), 'C0002 trimmed to 1.9 s (' + lens(B) + ')');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(200); B = await band(); let img = await pix();
ok(lens(B) === '2.30 2.80', '⌘Z: the band says 2.8 s again (' + lens(B) + ')');
ok(img === img0, '⌘Z: the band is drawn as it was before the trim');
await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(200); B = await band(); ok(near(B, [2.3, 1.9]), '⇧⌘Z: the trim again (' + lens(B) + ')');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(200);
// 1b. a roll: the cut at 2.3 s to 2.8 s (C0002 starts at 0 s, so only right), then ⌘Z
await drag(2.3, 2.8); B = await band(); ok(near(B, [2.8, 2.3]), 'the cut rolled to 2.8 s (' + lens(B) + ')');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(200); B = await band(); img = await pix();
ok(lens(B) === '2.30 2.80' && img === img0, '⌘Z of the roll: the band as it was (' + lens(B) + ')');
// 1c. a move: C0001 dragged past C0002 (a variant), then ⌘Z
await drag(1.1, 4.9); { const s = await p.evaluate(() => window.luminaCanvas.state()); B = await band(); ok(s.lanes.length === 2 && near(B, [2.8, 2.3]), 'C0001 moved after C0002: a variant (' + lens(B) + ')'); }
await p.keyboard.press('Meta+z'); await p.waitForTimeout(200);
for (let k = 0; k < 30 && (await p.evaluate(() => window.luminaSkimDebug('track').motion.springs)) > 0; k++) await p.waitForTimeout(50);   // the shots slide back (359): at rest first
B = await band(); img = await pix();
{ const s = await p.evaluate(() => window.luminaCanvas.state()); ok(s.lanes.length === 1 && lens(B) === '2.30 2.80' && img === img0, '⌘Z of the move: Picks, the band as it was (' + lens(B) + ')'); }
ok(await p.evaluate(() => window.luminaCanvas.state().step) === 'reel', 'still on the Reel');

// 2. leave and come back with the frame events held: the picture shows
await p.evaluate(() => { window.__hold = true; }); await p.keyboard.press('Meta+2'); await p.waitForTimeout(500); await p.keyboard.press('Meta+3'); await p.waitForTimeout(1200);
const vis = await p.evaluate(() => ({v:['reel-a', 'reel-b'].map(n => { const v = document.querySelector('[data-lumina="' + n + '"]'); return v.style.opacity + ':' + (v.getAttribute('src') ? 'src' : '-'); }),
  look:document.querySelector('[data-lumina="reel-look"]').style.opacity}));
ok(vis.v.some(x => x === '1:src') || vis.look === '1', 'back on the Reel with no frame events yet: a video with its shot is on show (' + JSON.stringify(vis) + ')');
{ const r = await p.evaluate(() => { const e = document.querySelector('[data-lumina="reel-a"]').getBoundingClientRect(); return {x:e.left + e.width * 0.25, y:e.top + e.height * 0.25, width:e.width * 0.5, height:e.height * 0.5}; });
  const png = (await p.screenshot({clip:r})).toString('base64');
  const mean = await p.evaluate(async u => { const im = new Image(); im.src = 'data:image/png;base64,' + u; await im.decode(); const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3; }, png);
  ok(mean > 30, 'the picture is not black (mean level ' + mean.toFixed(0) + ' of 255)'); }
await p.evaluate(() => { window.__hold = false; });
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
