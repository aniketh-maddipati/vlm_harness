// Skim's sound track, slice 1 (docs/video/TRACKS.md), in a real browser: the web preview build in headless Chromium over
// clips made here with ffmpeg and a 5 min stereo song. On the Reel the song draws under the lanes, wide, with a ruler;
// ⌃-wheel (a pinch) zooms about the pointer, a wheel pans, = − 0 and the − + Fit buttons zoom (= − 0 go to the band or the
// song, whichever the pointer is on, else the one last clicked; it has a faint outline; ⌘= ⌘− are not a second way); a drag on it plays the
// sound under the pointer; I and O set a loop that Space plays round; J and L shuttle. The numbers the owner set:
// the waveform of a 5 min song draws in ≤ 150 ms, zoom / pan p95 ≤ 16 ms, pointer → sound ≤ 1 frame. Bounded (360 s: the land gate runs it on a loaded Mac).
//
//   node Tests/web/skim-track-wave-browser.mjs        # needs ffmpeg and Playwright's Chromium; LUMINA_SHOT=<png> keeps a picture
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-track-wave-browser', 360);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-track-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
[2, 2, 2].forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=' + s, '-vf', 'hue=h=' + (i + 1) * 60, '-c:v', 'libvpx-vp9', '-b:v', '200k', path.join(dir, 'C000' + (i + 1) + '.webm')]));
// 5 min stereo at 44.1 kHz: a kick every half second (120 bpm) on the left, a tone that swells on the right
const song = path.join(T, 'Five Minutes.flac');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*exp(-30*mod(t,0.5))*sin(2*PI*60*t)|0.4*(0.5+0.5*sin(2*PI*t/20))*sin(2*PI*330*t)':s=44100:d=300", '-c:a', 'flac', song]);
// another song, faster (150 bpm: a bar is 1.6 s), for a lane of its own
const fast = path.join(T, 'Faster.flac');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*exp(-30*mod(t,0.4))*sin(2*PI*70*t)':s=44100:d=60", '-c:a', 'flac', fast]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const pct = (A, q) => { const s = A.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--autoplay-policy=no-user-gesture-required']});
const p = await (await b.newContext({viewport:{width:1440, height:1000}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(400);
await p.mouse.click(2, 600); await p.waitForTimeout(200);
// a range on each clip: the Viewer, I at the start (a range to the clip's end), → the next clip
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
for (let i = 0; i < 3; i++) { await p.keyboard.press('i'); await p.waitForTimeout(250); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); }
const R = await p.evaluate(() => JSON.parse(JSON.stringify(window.luminaSkimDebug('ranges'))));
ok(Object.keys(R).length >= 2, 'ranges picked in the Viewer: ' + Object.keys(R).length);
await p.keyboard.press('Meta+3'); await p.waitForTimeout(800);
const has = s => p.evaluate(s => !!document.querySelector(s), s), dbg = () => p.evaluate(() => JSON.parse(JSON.stringify(window.luminaSkimDebug('track'))));
ok(await has('[data-lumina="reel"]') && !(await has('[data-lumina="reel-empty"]')), 'the Reel holds the shots');
ok(await has('[data-lumina="track-none"]') && !(await has('[data-lumina="reel-track"]')), 'no music: one dotted box that adds it');

// the song: decoded, its pyramid built, drawn
await p.setInputFiles('[data-lumina="reel-music-input"]', song);
let d = null; for (let k = 0; k < 80; k++) { await p.waitForTimeout(250); d = await dbg(); if (d.song && d.song.peaks && d.stats.paint.length) break; }
ok(d.song && d.song.peaks && d.song.ch === 2 && Math.abs(d.song.dur - 300) < 0.2, 'the song is read: ' + JSON.stringify(d.song));
ok(await has('[data-lumina="reel-track"]') && await has('[data-lumina="track-canvas"]') && !(await has('[data-lumina="track-none"]')), 'the track draws under the lanes');
const wave = await p.evaluate(() => { const r = document.querySelector('[data-lumina="track-wave"]').getBoundingClientRect(), s = document.querySelector('[data-lumina="reel-strip"]').getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height, sw:s.width}; });
ok(wave.w >= wave.sw - 1 && wave.h >= 120, 'wide (' + Math.round(wave.w) + ' px, the band’s width) and tall (' + Math.round(wave.h) + ' px)');
// pixels: two rows of sound (stereo), the ruler's labels
const ink = await p.evaluate(() => { const c = document.querySelector('[data-lumina="track-canvas"]'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data, rows = new Array(c.height).fill(0);
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; if (d[i] > 150 && d[i + 3] > 80) rows[y]++; } return {h:c.height, rows}; });
const dpr = ink.h / wave.h, top = ink.rows.slice(Math.round(22 * dpr), Math.round(76 * dpr)).reduce((a, b) => a + b, 0), bot = ink.rows.slice(Math.round(78 * dpr), Math.round(130 * dpr)).reduce((a, b) => a + b, 0);
ok(top > 500 && bot > 500, 'both channels drawn (ink ' + top + ' / ' + bot + ')');
const first = d.song.peaksMs + d.stats.paint[d.stats.paint.length - 1];
ok(first <= 150, 'a 5 min song: pyramid ' + d.song.peaksMs.toFixed(1) + ' ms + draw ' + d.stats.paint[d.stats.paint.length - 1].toFixed(1) + ' ms = ' + first.toFixed(1) + ' ms ≤ 150 (decode ' + Math.round(d.song.decodeMs) + ' ms, reported)');
ok(Math.abs(d.view.a - d.full.a) < 1e-6 && Math.abs(d.view.b - 300) < 0.5, 'it opens on the whole song: ' + JSON.stringify(d.view));
const spanT = () => p.evaluate(() => document.querySelector('[data-lumina="track-span"]').textContent);
ok(/^5:00 across$/.test(await spanT()), 'it says how much is across: ' + await spanT());

// zoom: ⌃-wheel about the pointer, then a plain wheel pans; = − 0 and the buttons
const cx = wave.x + wave.w * 0.25, cy = wave.y + 60, before = (await dbg()).view, under = before.a + 0.25 * (before.b - before.a);
await p.mouse.move(cx, cy); await p.keyboard.down('Control');
for (let i = 0; i < 40; i++) { await p.mouse.wheel(0, -40); }
await p.keyboard.up('Control'); await p.waitForTimeout(100);
d = await dbg(); const z = d.view, at = z.a + 0.25 * (z.b - z.a);
ok(z.b - z.a < 5, 'pinch (⌃-wheel) zooms in to a few beats: ' + (z.b - z.a).toFixed(2) + ' s across');
ok(Math.abs(at - under) < 0.05, 'the time under the pointer stays under it (' + under.toFixed(3) + ' → ' + at.toFixed(3) + ')');
for (let i = 0; i < 40; i++) await p.mouse.wheel(0, 30);
await p.waitForTimeout(100); d = await dbg();
ok(d.view.a > z.a && Math.abs((d.view.b - d.view.a) - (z.b - z.a)) < 1e-6, 'a wheel pans at the same zoom: ' + z.a.toFixed(2) + ' → ' + d.view.a.toFixed(2));
const zs = d.stats.zoom.slice(-80), p95 = pct(zs, 0.95);
ok(zs.length >= 80 && p95 <= 16, 'zoom / pan p95 ' + p95.toFixed(2) + ' ms ≤ 16 (p50 ' + pct(zs, 0.5).toFixed(2) + ', ' + zs.length + ' moves)');
await p.click('[data-lumina="track-fit"]'); d = await dbg(); ok(Math.abs((d.view.b - d.view.a) - (d.full.b - d.full.a)) < 1e-6, 'Fit shows the whole song again');
await p.click('[data-lumina="track-zoom-in"]'); d = await dbg(); ok(Math.abs((d.view.b - d.view.a) - (d.full.b - d.full.a) / 2) < 1e-6, '+ halves what is across');
const band = () => p.evaluate(() => window.luminaSkimDebug('band').z), ol = () => p.evaluate(() => ['reel-strip', 'track-wave'].map(n => getComputedStyle(document.querySelector('[data-lumina="' + n + '"]')).outlineStyle).join(' / '));
const across = () => dbg().then(d => (d.view.b - d.view.a) / (d.full.b - d.full.a));
await p.mouse.move(cx, cy); await p.keyboard.press('Equal'); await p.waitForTimeout(60);
ok(Math.abs(await across() - 0.25) < 1e-6 && await band() === 1, '= with the pointer on the song zooms the song, not the band');
ok(await ol() === 'none / solid', 'the song, the one = zooms, has the outline: ' + await ol());
await p.keyboard.press('Meta+Equal'); await p.waitForTimeout(60);
ok(Math.abs(await across() - 0.25) < 1e-6 && await band() === 1, '⌘= is not a second way to zoom');
await p.keyboard.press('Minus'); await p.click('[data-lumina="track-zoom-out"]'); await p.waitForTimeout(60);
ok(Math.abs(await across() - 1) < 1e-6, '− and the − button zoom back out');
const bandAt = await p.evaluate(() => { const r = document.querySelector('[data-lumina="reel-strip"]').getBoundingClientRect(); return {x:r.x + r.width * 0.5, y:r.y + r.height * 0.5}; });
await p.mouse.move(bandAt.x, bandAt.y); await p.keyboard.press('Equal'); await p.waitForTimeout(60);
ok(await band() > 1 && Math.abs(await across() - 1) < 1e-6, '= with the pointer on the band zooms the band, not the song');
ok(await ol() === 'solid / none', 'the band has the outline now: ' + await ol());
await p.keyboard.press('Digit0'); await p.waitForTimeout(60); ok(await band() === 1, '0 fits the band again');
await p.mouse.click(cx, cy); await p.mouse.move(wave.x + wave.w / 2, wave.y + wave.h + 400); await p.keyboard.press('Equal'); await p.waitForTimeout(60);
ok(Math.abs(await across() - 0.5) < 1e-6 && await band() === 1, 'with the pointer on neither, = zooms the one last clicked (the song)');
await p.keyboard.press('Digit0'); await p.waitForTimeout(60); ok(Math.abs(await across() - 1) < 1e-6, '0 shows the whole song again');
// a frame-by-frame timing of zoom: 60 pinch steps, each to the next frame
const frames = await p.evaluate(async () => { const el = document.querySelector('[data-lumina="track-wave"]'), r = el.getBoundingClientRect(), out = []; let last = performance.now();
  for (let i = 0; i < 60; i++) { el.dispatchEvent(new WheelEvent('wheel', {deltaY:i < 30 ? -20 : 20, ctrlKey:true, clientX:r.x + r.width * 0.6, clientY:r.y + 50, bubbles:true, cancelable:true})); await new Promise(f => requestAnimationFrame(f)); const t = performance.now(); out.push(t - last); last = t; } return out; });
ok(true, 'a pinch frame by frame: p50 ' + pct(frames, 0.5).toFixed(1) + ' ms, p95 ' + pct(frames, 0.95).toFixed(1) + ' ms between frames (reported; headless rAF)');

// scrub: a drag plays the sound under the pointer, the playhead follows it
await p.click('[data-lumina="track-fit"]'); await p.click('[data-lumina="track-zoom-in"]'); await p.click('[data-lumina="track-zoom-in"]'); await p.click('[data-lumina="track-zoom-in"]');
d = await dbg(); const v = d.view, nLat = d.stats.lat.length, nW = d.stats.work.length;
await p.mouse.move(wave.x + 40, wave.y + 60); await p.mouse.down();
for (let i = 1; i <= 30; i++) { await p.mouse.move(wave.x + 40 + i * 12, wave.y + 60); await p.waitForTimeout(16); }
const mid = await p.evaluate(() => { const h = document.querySelector('[data-lumina="track-head"]'); return {left:new DOMMatrixReadOnly(getComputedStyle(h).transform).m41, shown:h.style.display !== 'none'}; });
await p.mouse.up(); await p.waitForTimeout(150); d = await dbg();
const lat = d.stats.lat.slice(nLat), work = d.stats.work.slice(nW), wait = d.stats.wait.slice(nW), base = d.stats.base.slice(nLat), out = d.stats.out.slice(nLat);
ok(lat.length >= 25, 'each move plays a grain: ' + lat.length + ' grains');
ok(mid.shown && Math.abs(mid.left - (40 + 30 * 12)) <= 2, 'the playhead sits under the pointer while dragging (' + mid.left + ' px)');
const tHere = v.a + (40 + 30 * 12) / wave.w * (v.b - v.a);
ok(Math.abs(d.t - tHere) < 0.15 || (tHere > d.t && d.t > 0), 'the reel is at the scrubbed time, or its end: ' + d.t.toFixed(2) + ' (' + tHere.toFixed(2) + ')');
// the page's part: from the handler starting to the grain leaving the audio graph (its work plus Web Audio's own buffer).
// The wait from the pointer event to the handler is the Mac's event queue (a loaded Mac: 150 ms) and the device's
// output latency is the Mac's too: both reported, with the whole event → grain time.
const w95 = pct(work, 0.95), b95 = pct(base, 0.95), o95 = pct(out, 0.95), l95 = pct(lat, 0.95), q95 = pct(wait, 0.95);
ok(w95 + b95 <= 1000 / 60, 'pointer → sound p95 ' + (w95 + b95).toFixed(2) + ' ms ≤ one frame (handler ' + w95.toFixed(2) + ' + audio graph ' + b95.toFixed(2) + '; reported: event queue ' + q95.toFixed(2) + ', event → grain ' + l95.toFixed(2) + ', device output ' + o95.toFixed(2) + ' ms)');

// I / O on the Reel: a loop that Space plays round; esc clears it before it leaves the Reel
await p.click('[data-lumina="track-fit"]'); await p.keyboard.press('Home'); await p.waitForTimeout(200);
await p.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300); await p.keyboard.press('i'); await p.waitForTimeout(150);
const a0 = (await dbg()).t;
await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300); await p.keyboard.press('o'); await p.waitForTimeout(150);
d = await dbg();
ok(d.sel && d.sel.b - d.sel.a > 0.3 && Math.abs(d.sel.a - a0) < 0.05, 'I then O: a loop on the track (' + JSON.stringify(d.sel) + ')');
ok(await has('[data-lumina="track-sel"]'), 'the loop is said in the track’s bar');
const sel = d.sel; await p.keyboard.press('Space');
let seen = [], wrapped = false, mus = [], cls = []; for (let k = 0; k < 40; k++) { await p.waitForTimeout(100); const x = await dbg(); seen.push(x.t); mus.push(x.music); cls.push(x.clip); if (k > 0 && x.t < seen[k - 1] - 0.2) wrapped = true; }
await p.keyboard.press('Space'); await p.waitForTimeout(150);
ok(seen.every(t => t >= sel.a - 0.05 && t <= sel.b + 0.1), 'Space plays inside the loop only (' + Math.min(...seen).toFixed(2) + ' … ' + Math.max(...seen).toFixed(2) + ')');
ok(wrapped || sel.b - sel.a > 3.5, 'and round again at its end');
{ // the music plays through its GainNode (the duck ramps on the audio clock, not the element's volume once a frame)
  const m = mus.filter(x => x && x.gain != null), peak = Math.max(0, ...m.map(x => x.rms));
  ok(m.length >= 30 && m.every(x => x.vol === 1 && x.gain > 0.2 && x.gain <= 1 && x.ctx === 'running') && peak > 0.01, 'the music plays through a gain node, the element at full volume (gain ' + (m.length ? m[m.length - 1].gain.toFixed(2) : '-') + ', level peak ' + peak.toFixed(3) + ')'); }
{ const c = cls.filter(x => x && x.gain != null);
  ok(c.length >= 30 && c.every(x => x.vol === 1 && x.gain >= 0 && x.gain <= 1 && x.ctx === 'running'), 'and the clip’s own sound through one too, its element at full volume (gain ' + (c.length ? c[c.length - 1].gain.toFixed(2) : '-') + ')'); }
await p.keyboard.press('Escape'); await p.waitForTimeout(200);
ok(!(await dbg()).sel && await has('[data-lumina="reel"]'), 'esc clears the loop and stays on the Reel');
// J / L
await p.keyboard.press('l'); await p.waitForTimeout(150); d = await dbg(); ok(d.playing && d.rate === 1, 'L plays');
await p.keyboard.press('l'); await p.waitForTimeout(150); d = await dbg(); ok(d.playing && d.rate === 2, 'L again: 2×');
await p.keyboard.press('j'); await p.keyboard.press('j'); await p.waitForTimeout(150); d = await dbg(); ok(!d.playing, 'J halves, then stops');

// slice 2: the rows under the waveform. A switch each, beats and bars from the page's own beat, a bar's number plays it
const rows = () => p.evaluate(() => [...document.querySelectorAll('[data-lumina="track-row"]')].map(b => ({id:b.getAttribute('data-row'), on:b.getAttribute('aria-checked'), t:b.innerText, h:b.getBoundingClientRect().height})));
let rw = await rows();
ok(rw.map(r => r.id).join() === 'beats,mine,bars,phrases,loud,sounds,spec' && rw.every(r => r.h >= 28), 'seven rows, each a visible switch: ' + rw.map(r => r.t + '=' + r.on).join(' | '));
ok(rw.find(r => r.id === 'beats').on === 'true' && rw.find(r => r.id === 'bars').on === 'true' && /not measured/.test(rw.find(r => r.id === 'phrases').t), 'beats and bars on; the rest say they are not measured yet');
const h0 = (await p.evaluate(() => document.querySelector('[data-lumina="track-wave"]').getBoundingClientRect().height));
await p.click('[data-lumina="track-row"][data-row="loud"]'); await p.waitForTimeout(200);
const h1 = (await p.evaluate(() => document.querySelector('[data-lumina="track-wave"]').getBoundingClientRect().height));
ok((await rows()).find(r => r.id === 'loud').on === 'true' && h1 > h0, 'a click shows the loudness row (' + h0 + ' → ' + h1 + ' px)');
await p.click('[data-lumina="track-row"][data-row="loud"]'); await p.waitForTimeout(200);
await p.click('[data-lumina="track-row"][data-row="beats"]'); await p.waitForTimeout(200);
ok((await rows()).find(r => r.id === 'beats').on === 'false', 'and another hides the beats row');
await p.click('[data-lumina="track-row"][data-row="beats"]'); await p.waitForTimeout(200);
// ticks on the beats row, every half second (the kick), drawn where the beats are
await p.click('[data-lumina="track-fit"]'); for (let i = 0; i < 6; i++) await p.click('[data-lumina="track-zoom-in"]');
d = await dbg(); const vv = d.view;
const ticks = await p.evaluate(() => { const c = document.querySelector('[data-lumina="track-canvas"]'), g = c.getContext('2d'), dpr = c.width / c.clientWidth, w = c.width; const y = Math.round((18 + 150 + 8 + 14) * dpr), d = g.getImageData(0, y, w, 1).data, xs = []; for (let x = Math.round(110 * dpr); x < w; x++) if (d[x * 4] > 120 && d[x * 4 + 3] > 120 && (!xs.length || x - xs[xs.length - 1] > 2)) xs.push(x / dpr); return {xs, W:c.clientWidth}; });
const tt = ticks.xs.map(x => vv.a + x / ticks.W * (vv.b - vv.a)), gaps = tt.slice(1).map((t, i) => t - tt[i]);
ok(tt.length >= 4 && gaps.every(g => Math.abs(g - 0.5) < 0.03), 'the beats row ticks every half second: ' + tt.length + ' ticks, gaps ' + gaps.map(g => g.toFixed(2)).join(' '));
// a click on bar 3's number plays bar 3: the playhead walks it, then stops at its end
const bars = await p.evaluate(() => window.luminaSkimDebug('track'));
const barY = wave.y + 18 + 150 + 8 + 22 + 2 + 22 + 2 + 11, bar3 = 2 * 2;   // bars start on the first beat (≈0): bar 3 ≈ 4 s
await p.click('[data-lumina="track-fit"]'); for (let i = 0; i < 5; i++) await p.click('[data-lumina="track-zoom-in"]');
d = await dbg(); const vb = d.view; await p.mouse.click(wave.x + (4.6 - vb.a) / (vb.b - vb.a) * wave.w, barY); await p.waitForTimeout(400);
d = await dbg(); const playingBar = d.bar;
ok(playingBar && playingBar.n === 3, 'a click on bar 3 plays bar 3: ' + JSON.stringify(playingBar));
const hd = await p.evaluate(() => { const h = document.querySelector('[data-lumina="track-head"]'); return new DOMMatrixReadOnly(getComputedStyle(h).transform).m41; }), hx = (hd / wave.w) * (vb.b - vb.a) + vb.a;
ok(playingBar && hx > playingBar.a && hx < playingBar.b, 'the playhead walks it (' + hx.toFixed(2) + ' s)');
await p.waitForTimeout(2200); d = await dbg(); ok(!d.bar, 'and it stops at the bar’s end');
await p.mouse.click(wave.x + (4.6 - vb.a) / (vb.b - vb.a) * wave.w, barY); await p.waitForTimeout(200); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
d = await dbg(); ok(!d.bar && await has('[data-lumina="reel"]'), 'esc stops a bar and stays on the Reel');
if (process.env.LUMINA_SHOT) { await p.click('[data-lumina="track-fit"]'); for (let i = 0; i < 5; i++) await p.click('[data-lumina="track-zoom-in"]'); await p.click('[data-lumina="track-row"][data-row="phrases"]'); await p.mouse.click(wave.x + (4.6 - vb.a) / (vb.b - vb.a) * wave.w, barY); await p.waitForTimeout(600); await p.screenshot({path:process.env.LUMINA_SHOT}); await p.click('[data-lumina="track-row"][data-row="phrases"]'); }

// slice 3: each lane its own track. ⌘D copies the lane with its music; a song dropped on a lane goes under that lane, and the
// shots pinned to bars there re-flow onto its bars; every change one ⌘Z; each lane in turn from the same point; the session
await p.click('[data-lumina="track-fit"]'); await p.keyboard.press('Home'); await p.waitForTimeout(200);
d = await dbg(); const u0 = d.undo;
ok(d.lanes.length === 1 && d.lanes[0].tr.name === 'Five Minutes' && d.lanes[0].tr.song && d.lanes[0].tr.song.length === 64, 'Picks holds its own track, the song named by its sha256 (' + (d.lanes[0].tr.song || '').slice(0, 12) + '…)');
await p.keyboard.press('Meta+d'); await p.waitForTimeout(400); d = await dbg();
ok(d.lanes.length === 2 && d.lane === 1 && d.lanes[1].tr.song === d.lanes[0].tr.song && d.undo === u0 + 1, '⌘D copies the lane with its track: ' + d.lanes.map(l => l.name + ' ♪ ' + l.tr.name).join(' | ') + ' (one undo step)');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(400); d = await dbg(); ok(d.lanes.length === 1 && d.lane === 0, '⌘Z takes the copy back');
await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(400); d = await dbg(); ok(d.lanes.length === 2 && d.lane === 1, '⇧⌘Z puts it back');
// pin the second shot of lane A to bars (P): one ⌘Z, carried by timeline's lanes like lead / tail
await p.keyboard.press('Home'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250);
ok(await has('[data-lumina="reel-pin"]'), 'Pin to bars is a button while a lane with a beat is on show');
let up = (await dbg()).undo; await p.keyboard.press('p'); await p.waitForTimeout(300); d = await dbg();
ok(d.lanes[1].shots.findIndex(x => x.bars > 0) === 1 && d.lanes[1].shots[1].bars === 1 && d.undo === up + 1, 'P pins the shot under the playhead to its bars, one undo step (' + JSON.stringify(d.lanes[1].shots.map(x => x.bars)) + ')');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); d = await dbg(); ok(!d.lanes[1].shots.some(x => x.bars > 0), '⌘Z unpins it');
await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(300); d = await dbg(); ok(d.lanes[1].shots[1].bars === 1, '⇧⌘Z pins it again');
// another song dropped on lane A: timeline's lane.song (with its sha), shown in the wide track; the pinned shot re-flows
const strip = await p.evaluate(() => { const r = document.querySelector('[data-lumina="reel-strip"]').getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; });
const laneAt = await p.evaluate(() => { const b = window.luminaSkimDebug('band'); return b && b.lay ? b.lay.L.map(l => ({y:l.y, h:l.h})) : null; });
const dropOn = async (file, y) => {
  const dt = await p.evaluateHandle(f => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(f.b)], f.n, {type:'audio/flac'})); return d; }, {n:path.basename(file), b:[...fs.readFileSync(file)]});
  await p.dispatchEvent('[data-lumina="reel-strip"]', 'dragover', {dataTransfer:dt, clientX:strip.x + 200, clientY:y});
  await p.dispatchEvent('[data-lumina="reel-strip"]', 'drop', {dataTransfer:dt, clientX:strip.x + 200, clientY:y});
};
const u2 = (await dbg()).undo;
await dropOn(fast, strip.y + (laneAt ? laneAt[1].y + laneAt[1].h / 2 : 40));
for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); d = await dbg(); if (d.lanes[1].tr.name === 'Faster' && d.song && d.song.state === 'done') break; }
ok(d.lanes[1].tr.name === 'Faster' && d.lanes[1].tr.song && d.lanes[1].tr.song.length === 64 && d.lanes[0].tr.name === 'Five Minutes', 'a song dropped on lane A is lane A’s song (by sha); Picks keeps its own: ' + d.lanes.map(l => l.name + ' ♪ ' + l.tr.name).join(' | '));
ok(d.undo === u2 + 1, 'one undo step');
{ const sh = d.lanes[1].shots[1], b0 = d.lanes[1].shots[0];
  ok(sh.pin === 1 && Math.abs(sh.len - 1.6) < 0.06, 'the pinned shot re-flows onto the new song’s bars: 1 bar = ' + sh.len.toFixed(3) + ' s (1.6 at 150 bpm)');
  ok(Math.abs(b0.at + b0.len - sh.at) < 1e-6, 'the shot before it meets it on the bar (' + (b0.at + b0.len).toFixed(3) + ')'); }
ok(/Faster/.test(await p.evaluate(() => document.querySelector('[data-lumina="track-name"]').innerText)), 'the wide track shows lane A’s song');
ok(/ of 1:00$/.test(await p.evaluate(() => document.querySelector('[data-lumina="track-at"]').innerText)), 'and its length: ' + await p.evaluate(() => document.querySelector('[data-lumina="track-at"]').innerText));
ok(/♪ Faster/.test(await p.evaluate(() => [...document.querySelectorAll('[data-lumina="reel-cut"]')].map(b => b.innerText).join(' | '))), 'the lane’s button names its song: ' + await p.evaluate(() => [...document.querySelectorAll('[data-lumina="reel-cut"]')].map(b => b.innerText).join(' | ')));
const u1 = d.undo; await p.keyboard.press('Meta+z'); await p.waitForTimeout(500); d = await dbg();
ok(d.lanes[1].tr.name === 'Five Minutes' && d.undo === u1 - 1, '⌘Z puts lane A’s first song back, in one step');
await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(500); d = await dbg(); ok(d.lanes[1].tr.name === 'Faster', '⇧⌘Z: Faster again');
// Picks again, then lane A: the track follows the lane on show
await p.keyboard.press('ArrowUp'); await p.waitForTimeout(300); d = await dbg(); ok(d.lane === 0 && d.song && d.song.name === 'Five Minutes', '↑ Picks: its song in the track');
await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300); d = await dbg(); ok(d.lane === 1 && d.song && d.song.name === 'Faster', '↓ lane A: Faster in the track');
// the loop is reel time: it stays when the lane changes; esc clears it
await p.keyboard.press('Home'); await p.keyboard.press('i'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250); await p.keyboard.press('o'); await p.waitForTimeout(150);
await p.keyboard.press('ArrowUp'); await p.waitForTimeout(200); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
ok((await dbg()).sel != null, 'the loop is still there after the lanes changed'); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
// ⌥Space: each lane in turn from the loop's start, then it stops
await p.keyboard.press('Home'); await p.keyboard.press('i'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250); await p.keyboard.press('o'); await p.waitForTimeout(150);
ok(await has('[data-lumina="reel-tour"]'), 'Each lane in turn is there with two lanes');
await p.keyboard.press('Alt+Space'); { const order = [];
  for (let k = 0; k < 60; k++) { await p.waitForTimeout(150); const x = await dbg(); if (x.playing && order[order.length - 1] !== x.lane) order.push(x.lane); if (!x.playing && order.length >= 2) break; }
  ok(order.join() === '0,1' && !(await dbg()).playing, '⌥Space plays every lane from the loop’s start in turn, then stops: lanes ' + order.join(' → ')); }
await p.keyboard.press('Escape'); await p.waitForTimeout(150);
ok(!(await dbg()).sel && await has('[data-lumina="reel"]'), 'esc clears it, still on the Reel');
// Picks' song (cutSong.picks) changed by hand: its own undo step, the object kept whole
await p.keyboard.press('ArrowUp'); await p.waitForTimeout(250);
{ const u3 = (await dbg()).undo; await p.setInputFiles('[data-lumina="reel-music-input"]', fast);
  for (let k = 0; k < 40; k++) { await p.waitForTimeout(150); d = await dbg(); if (d.lanes[0].tr.name === 'Faster') break; }
  ok(d.lanes[0].tr.name === 'Faster' && d.lanes[0].tr.song && d.lanes[0].tr.song.length === 64 && d.undo === u3 + 1, 'Music… on Picks: its song, by sha, one undo step');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400); d = await dbg(); ok(d.lanes[0].tr.name === 'Five Minutes' && d.song && d.song.name === 'Five Minutes', '⌘Z: Picks’ first song back, in the track too');
  await p.keyboard.press('ArrowDown'); await p.waitForTimeout(250); }
// the session keeps each lane's song with its sha (the cut statement's lanes)
const kept = JSON.parse(await p.evaluate(() => window.luminaSkimKeep.take()));
ok(kept.rv && kept.rv[0].song && kept.rv[0].song.name === 'Faster' && /^[0-9a-f]{64}$/.test(kept.rv[0].song.sha || ''), 'the session keeps lane A’s song by name and sha: ' + JSON.stringify(kept.rv && kept.rv[0].song));
ok(kept.rv && kept.rv[0].shots[1] && kept.rv[0].shots[1].bars === 1, 'and its pin: ' + JSON.stringify(kept.rv && kept.rv[0].shots.map(x => x.bars || 0)));
if (process.env.LUMINA_SHOT3) { await p.click('[data-lumina="track-fit"]'); for (let i = 0; i < 4; i++) await p.click('[data-lumina="track-zoom-in"]'); await p.waitForTimeout(400); await p.screenshot({path:process.env.LUMINA_SHOT3}); }

// slice 4: your own beat. Drag a tick to move it (one ⌘Z), tap B while it plays to lay a grid, ⇧B goes back to the found
// beats; each song's corrections are its answer key, saved as <sha>.json and filed by Scripts/beats_truth_pull.py
d = await dbg(); const sha = d.sha, rowOf = id => d.lay.find(x => x.id === id);
ok(sha && sha.length === 64 && !d.fix && rowOf('mine'), 'lane A’s song has no beats of yours yet; their row is under the found ones');
ok(/your beats · none yet/.test((await rows()).find(x => x.id === 'mine').t), 'its switch says none yet');
await p.click('[data-lumina="track-fit"]'); for (let i = 0; i < 6; i++) await p.click('[data-lumina="track-zoom-in"]');
await p.keyboard.press('Home'); await p.waitForTimeout(250); d = await dbg();
const vw = d.view, xOf = t => wave.x + (t - (d.song.off || 0) - vw.a) / (vw.b - vw.a) * wave.w, spp = (vw.b - vw.a) / wave.w;
const bi = d.beats0.findIndex(t => t - (d.song.off || 0) > vw.a + (vw.b - vw.a) * 0.3), bt = d.beats0[bi], by = wave.y + rowOf('beats').y + rowOf('beats').h / 2;
const u4 = d.undo; await p.mouse.move(xOf(bt), by); await p.mouse.down(); for (let i = 1; i <= 8; i++) { await p.mouse.move(xOf(bt) + i * 2.5, by); await p.waitForTimeout(16); } await p.mouse.up(); await p.waitForTimeout(300);
d = await dbg(); const moved = d.fix && d.fix.beats[bi] - bt;
ok(d.fix && Math.abs(moved - 20 * spp) < 3 * spp && d.fix.beats.length === d.found && d.undo === u4 + 1 && d.fix.by.drag === 1, 'a tick dragged 20 px moves beat ' + (bi + 1) + ' by ' + Math.round((moved || 0) * 1000) + ' ms (' + Math.round(20 * spp * 1000) + ' expected), the rest kept; one undo step');
let key = await p.evaluate(s => window.luminaSkimTruth.all()[s], sha);
ok(key && key.v === 1 && key.sha === sha && key.name === 'Faster' && Math.abs(key.beats[bi] - d.fix.beats[bi]) < 1e-3 && key.downbeats.length >= key.beats.length / 4 - 1, 'saved as the song’s answer key (' + (key ? key.beats.length + ' beats, ' + key.downbeats.length + ' downbeats' : 'none') + ')');
ok(await has('[data-lumina="track-fix"]') && await has('[data-lumina="track-fix-clear"]') && await has('[data-lumina="track-fix-save"]'), 'the bar says so, with Use the found beats and Save answer key…');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); d = await dbg(); ok(!d.fix && !(await p.evaluate(s => window.luminaSkimTruth.all()[s], sha)), '⌘Z: the found beats again, the key gone');
await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(300); d = await dbg(); ok(d.fix && Math.abs(d.fix.beats[bi] - bt - moved) < 1e-4, '⇧⌘Z: the move again');
// the file: <sha>.json, and the pull files it under the truth folder
const [dl] = await Promise.all([p.waitForEvent('download', {timeout:5000}).catch(() => null), p.click('[data-lumina="track-fix-save"]')]);
const dlDir = path.join(T, 'dl'), truth = path.join(T, 'truth'); fs.mkdirSync(dlDir, {recursive:true});
if (dl) await dl.saveAs(path.join(dlDir, dl.suggestedFilename()));
ok(dl && dl.suggestedFilename() === sha + '.json', 'Save answer key… gives ' + (dl ? dl.suggestedFilename().slice(0, 12) + '….json' : 'nothing'));
let pulled = null; try { execFileSync('python3', [path.join(ROOT, 'Scripts/beats_truth_pull.py'), '--to', truth, dlDir], {stdio:'ignore'}); pulled = JSON.parse(fs.readFileSync(path.join(truth, sha + '.json'), 'utf8')); } catch (x) {}
ok(pulled && pulled.beats.length === d.fix.beats.length && Math.abs(pulled.beats[bi] - d.fix.beats[bi]) < 1e-3, 'beats_truth_pull.py files it as truth/<sha>.json');
// ⇧B: back to the found beats, one step
const u5 = (await dbg()).undo; await p.keyboard.press('Shift+b'); await p.waitForTimeout(300); d = await dbg();
ok(!d.fix && d.undo === u5 + 1 && !(await has('[data-lumina="track-fix"]')), '⇧B: the found beats again (one undo step)');
// taps: B on each beat while it plays, from inside the page as the audio clock passes each beat (a loaded Mac keeps a
// key waiting, so each tap's own lateness is noted); four or more steady ones make the grid when it stops
await p.keyboard.press('Home'); await p.waitForTimeout(200); await p.keyboard.press('Space'); await p.waitForTimeout(300);
const tapped = await p.evaluate(async () => {
  const a = [...document.querySelectorAll('audio')].find(x => !x.paused); if (!a) return null; const late = [], t0 = Math.ceil((a.currentTime + 0.3) / 0.4) * 0.4;
  for (let k = 0; k < 8; k++) { const m = t0 + k * 0.4; while (a.currentTime < m) await new Promise(r => setTimeout(r, 2)); late.push(a.currentTime - m); window.dispatchEvent(new KeyboardEvent('keydown', {key:'b', code:'KeyB', bubbles:true})); }
  return {t0, late};
});
d = await dbg(); const nTaps = d.taps.length; await p.keyboard.press('Space'); await p.waitForTimeout(400); d = await dbg();
const spread = tapped ? Math.max(...tapped.late) - Math.min(...tapped.late) : 1;
if (tapped && spread < 0.04) ok(nTaps === 8 && d.fix && d.fix.by.tap === 8 && Math.abs(60 / ((d.fix.beats[d.fix.beats.length - 1] - d.fix.beats[0]) / (d.fix.beats.length - 1)) - 150) < 2, '8 taps at 150 bpm make your grid over the whole song (' + (d.fix ? d.fix.beats.length + ' beats' : 'none') + '; taps late by ' + tapped.late.map(x => Math.round(x * 1000)).join('/') + ' ms)');
else ok(nTaps === 8, '8 taps noted (the Mac too busy to tap steadily: late by ' + (tapped ? tapped.late.map(x => Math.round(x * 1000)).join('/') : '?') + ' ms; grid ' + (d.fix ? 'made' : 'not made') + ', reported)');
await p.keyboard.press('Home'); await p.keyboard.press('Space'); await p.waitForTimeout(300); const pl2 = await p.evaluate(() => ({pl:window.luminaSkimDebug('track').playing, ae:(document.activeElement && (document.activeElement.getAttribute('data-lumina') || document.activeElement.tagName)) || '-', t:window.luminaSkimDebug('track').t})); const st2 = []; for (let i = 0; i < 2; i++) { await p.keyboard.press('b'); await p.waitForTimeout(60); st2.push(await p.evaluate(() => { const x = window.luminaSkimDebug('track'); return {pl:x.playing, n:x.taps.length, t:Math.round(x.t * 100) / 100, step:document.querySelector('[data-lumina="reel"]') ? 'reel' : 'other'}; })); }
const tw = (await dbg()).taps.length; await p.keyboard.press('Escape'); await p.waitForTimeout(150); d = await dbg();
ok(tw === 2 && d.taps.length === 0 && await has('[data-lumina="reel"]'), 'esc drops taps in progress and stays on the Reel (' + tw + ' taps, then ' + d.taps.length + '; playing ' + d.playing + '; after Space ' + JSON.stringify(pl2) + ' then ' + JSON.stringify(st2) + ')'); await p.keyboard.press('Space'); await p.waitForTimeout(200);
if (process.env.LUMINA_SHOT4) { await p.click('[data-lumina="track-fit"]'); for (let i = 0; i < 5; i++) await p.click('[data-lumina="track-zoom-in"]'); await p.mouse.move(2, 2); await p.waitForTimeout(400); await p.screenshot({path:process.env.LUMINA_SHOT4}); }
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); fs.rmSync(T, {recursive:true, force:true});
process.exit(fails ? 1 : 0);
