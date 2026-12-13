// Skim's sound track at the owner's size (docs/video/TRACKS.md): 500 clips and 5 songs, one under each of five lanes, in
// the web preview in headless Chromium. Each song is read once and kept by its content; read again (a reload, the same
// file) it draws from the cache. Opening, zooming, scrubbing and switching lanes never wait on analysis.
//
// Gated (the owner's numbers): a song read again draws ≤ 150 ms after it is chosen; zoom / pan p95 ≤ 16 ms; pointer →
// sound p95 ≤ one frame (the page's handler + the audio graph); a lane switch handled ≤ 16 ms p95. Reported: the 500
// clips' read, each song's first read (decode, pyramid, beat), a lane switch to the frame drawn, the cache's size.
// Bounded (480 s).
//
//   node Tests/web/skim-track-scale-browser.mjs     # needs ffmpeg and Playwright's Chromium; under the suite lock:
//   python3 Scripts/test_guard.py run --suites --name sound-track --limit 600 -- node Tests/web/skim-track-scale-browser.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-track-scale-browser', 480);
const N = +(process.env.LUMINA_SCALE_CLIPS || 500);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-scale-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
// a 1 s clip, 500 times over (the reader sees 500 files; their pictures are not what this measures)
const one = path.join(T, 'one.webm');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=1', '-c:v', 'libvpx-vp9', '-b:v', '100k', one]);
for (let i = 1; i <= N; i++) fs.copyFileSync(one, path.join(dir, 'C' + String(i).padStart(4, '0') + '.webm'));
// five songs, 1 to 5 min, stereo 44.1 kHz, each its own tempo
const songs = [[60, 0.5], [120, 0.4], [180, 0.6], [240, 0.45], [300, 0.5]].map(([d, beat], i) => {
  const f = path.join(T, 'Song ' + (i + 1) + '.flac');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc='0.8*exp(-30*mod(t,${beat}))*sin(2*PI*60*t)|0.3*sin(2*PI*${220 + 40 * i}*t)':s=44100:d=${d}`, '-c:a', 'flac', f]);
  return f;
});

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; }, say = what => console.log('      ' + what);
const pct = (A, q) => { const s = A.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; }, ms = x => (Math.round(x * 10) / 10).toFixed(1);
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--autoplay-policy=no-user-gesture-required']});
const p = await (await b.newContext({viewport:{width:1440, height:1000}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const dbg = () => p.evaluate(() => JSON.parse(JSON.stringify(window.luminaSkimDebug('track')))), has = s => p.evaluate(s => !!document.querySelector(s), s);

async function openShoot() {
  await p.setInputFiles('input[type=file]', dir); const t0 = Date.now();
  for (let k = 0; k < 400; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  return Date.now() - t0;
}
await p.goto('file://' + page); await p.waitForTimeout(800);
const readMs = await openShoot();
say(N + ' clips read in ' + (readMs / 1000).toFixed(1) + ' s (reported)');
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(400);
await p.mouse.click(2, 600); await p.waitForTimeout(200);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
for (let i = 0; i < 12; i++) { await p.keyboard.press('i'); await p.waitForTimeout(120); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(800);
ok(await has('[data-lumina="reel"]'), 'the Reel holds shots from ' + N + ' clips');

// five lanes, a song each: chosen through Music… on the lane on show
async function songOn(k, f) {
  for (let g = 0; g < 8 && (await dbg()).lane !== k; g++) { await p.keyboard.press((await dbg()).lane < k ? 'ArrowDown' : 'ArrowUp'); await p.waitForTimeout(120); }
  const name = path.basename(f).replace(/\.\w+$/, '');
  const pick = (await has('[data-lumina="reel-music-input"]')) ? '[data-lumina="reel-music-input"]' : null; if (!pick) return null;
  await p.setInputFiles(pick, f);
  let d = null; for (let i = 0; i < 160; i++) { await p.waitForTimeout(100); d = await dbg(); if (d.song && d.song.name === name && d.song.openMs != null && d.song.state === 'done' && d.song.decoded) break; }
  return d && d.song;
}
for (let i = 0; i < 4; i++) { await p.keyboard.press('Meta+d'); await p.waitForTimeout(300); }
let d = await dbg(); ok(d.lanes.length === 5, 'five lanes (Picks and four copies): ' + d.lanes.length);
const first = [];
for (let k = 0; k < 5; k++) first.push(await songOn(k, songs[k]));
for (const [k, s] of first.entries()) if (s) say('song ' + (k + 1) + ' (' + Math.round(s.dur) + ' s), first read: chosen → drawn ' + ms(s.openMs) + ' ms (sha ' + ms(s.shaMs) + ', decode ' + Math.round(s.decodeMs) + ', pyramid ' + ms(s.peaksMs) + ', beat ' + Math.round(s.beatsMs) + ' ms on the main thread, once per song ever; reported)');
ok(first.every(s => s && s.state === 'done' && !s.cached), 'each song read once, its beat found: ' + first.map(s => s ? s.name : '-').join(', '));
const cache = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('lumina-skim:song:')).map(k => localStorage.getItem(k).length));
ok(cache.length === 5 && cache.every(n => n < 256 * 1024), 'five songs in the cache, by content: ' + cache.map(n => Math.round(n / 1024) + ' KB').join(' '));

// lanes: each switch handled at once and drawn on the next frame, the song already there
const sw = await p.evaluate(async () => {
  const H = [], F = [], frame = () => new Promise(r => requestAnimationFrame(() => r()));
  for (let i = 0; i < 24; i++) { const k = (i % 8) < 4 ? 'ArrowDown' : 'ArrowUp', t0 = performance.now(); window.dispatchEvent(new KeyboardEvent('keydown', {key:k, code:k, bubbles:true})); H.push(performance.now() - t0); await frame(); await frame(); F.push(performance.now() - t0); await new Promise(r => setTimeout(r, 40)); }
  return {H, F};
});
ok(pct(sw.H, 0.95) <= 16, 'a lane switch handled in p95 ' + ms(pct(sw.H, 0.95)) + ' ms ≤ 16 (to its frame drawn p95 ' + ms(pct(sw.F, 0.95)) + ' ms, reported)');

// zoom and pan on the longest song (lane 5)
for (let g = 0; g < 8 && (await dbg()).lane !== 4; g++) { await p.keyboard.press('ArrowDown'); await p.waitForTimeout(120); }
const wave = await p.evaluate(() => { const r = document.querySelector('[data-lumina="track-wave"]').getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; });
d = await dbg(); const nz = d.stats.zoom.length;
await p.mouse.move(wave.x + wave.w * 0.4, wave.y + 60);
for (let i = 0; i < 20; i++) { await p.keyboard.down('Control'); await p.mouse.wheel(0, -40); await p.keyboard.up('Control'); await p.waitForTimeout(20); }
for (let i = 0; i < 20; i++) { await p.mouse.wheel(0, 30); await p.waitForTimeout(20); }
d = await dbg(); const zs = d.stats.zoom.slice(nz);
ok(zs.length >= 30 && pct(zs, 0.95) <= 16, 'zoom / pan with 500 clips and 5 songs: p95 ' + ms(pct(zs, 0.95)) + ' ms ≤ 16 (' + zs.length + ' moves, max ' + ms(Math.max(...zs)) + ')');
// scrub
const nw = d.stats.work.length;
await p.mouse.move(wave.x + 40, wave.y + 60); await p.mouse.down();
for (let i = 1; i <= 30; i++) { await p.mouse.move(wave.x + 40 + i * 12, wave.y + 60); await p.waitForTimeout(16); }
await p.mouse.up(); await p.waitForTimeout(150); d = await dbg();
const work = d.stats.work.slice(nw), base = d.stats.base.slice(-work.length), wait = d.stats.wait.slice(nw);
ok(work.length >= 25 && pct(work, 0.95) + pct(base, 0.95) <= 1000 / 60, 'pointer → sound p95 ' + ms(pct(work, 0.95) + pct(base, 0.95)) + ' ms ≤ one frame (handler ' + ms(pct(work, 0.95)) + ' + audio graph ' + ms(pct(base, 0.95)) + '; the event queue ' + ms(pct(wait, 0.95)) + ' ms, reported)');

// a reload: the shoot and its lanes come back; each song, chosen again (the same file), draws from the cache
await p.reload(); await p.waitForTimeout(1200);
const read2 = await openShoot(); say(N + ' clips read again in ' + (read2 / 1000).toFixed(1) + ' s (reported)');
for (let k = 0; k < 4 && !(await has('[data-lumina="reel"]')); k++) { await p.keyboard.press('Meta+3'); await p.waitForTimeout(800); }
d = await dbg(); ok(d.lanes.length === 5, 'after a reload the five lanes are back: ' + d.lanes.map(l => l.name + ' ♪ ' + (l.tr.name || '-')).join(' | '));
const again = [];
for (let k = 0; k < 5; k++) again.push(await songOn(k, songs[k]));
for (const [k, s] of again.entries()) if (s) say('song ' + (k + 1) + ' again: chosen → drawn ' + ms(s.openMs) + ' ms from the cache (sha ' + ms(s.shaMs) + ', cache ' + ms(s.cacheMs) + ' ms; its samples decoded after for the sound, ' + Math.round(s.decodeMs) + ' ms)');
ok(again.every(s => s && s.cached && s.beatsMs === 0), 'every song came from the cache, its beat not looked for again');
ok(again.every(s => s && s.openMs <= 150), 'a song read again draws ≤ 150 ms after it is chosen: ' + again.map(s => s ? ms(s.openMs) : '-').join(' / ') + ' ms');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); fs.rmSync(T, {recursive:true, force:true});
process.exit(fails ? 1 : 0);
