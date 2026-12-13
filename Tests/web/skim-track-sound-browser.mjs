// Skim's sound track, slice 5 (docs/video/TRACKS.md): the Mac's reading of a song (lumina.video.sound, sound-sync's
// skimSound) in the rows. The web preview in headless Chromium, with lumina.video.sound stood in by this test in the
// op's own answer shape: a song chosen is drawn first, then sent once as {name, b64}; the answer's grid beats are the
// beats shown and snapped to, its downbeats the bars, its phrases and short-term loudness their rows. Kept with the
// song in its cache: read again (a reload) nothing is sent. An answer for other bytes, or an error, leaves the page's
// own beats. Bounded (240 s).
//
//   node Tests/web/skim-track-sound-browser.mjs    # needs ffmpeg and Playwright's Chromium; under the suite lock:
//   python3 Scripts/test_guard.py run --suites --name sound-track --limit 600 -- node Tests/web/skim-track-sound-browser.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-track-sound-browser', 240);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-sound-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
[3, 3, 3].forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + s, '-c:v', 'libvpx-vp9', '-b:v', '100k', path.join(dir, 'C000' + (i + 1) + '.webm')]));
// a 60 s song, a kick every 0.4 s (150 bpm); and a second one the stand-in answers wrongly
const song = path.join(T, 'Song.flac'), odd = path.join(T, 'Odd.flac');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*exp(-30*mod(t,0.4))*sin(2*PI*70*t)|0.3*sin(2*PI*330*t)':s=44100:d=60", '-c:a', 'flac', song]);
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*exp(-30*mod(t,0.5))*sin(2*PI*60*t)':s=44100:d=30", '-c:a', 'flac', odd]);
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
// the Mac's answer for Song: grid beats 0.1 s after the kicks (so they differ from the page's own), a downbeat every 4th,
// phrases every 8 bars, loudness rising from −30 to −10 LUFS
const grid = Array.from({length:149}, (_, i) => Math.round((0.1 + i * 0.4) * 1000) / 1000), downs = grid.filter((_, i) => i % 4 === 0);
const phrases = []; for (let i = 0; i < downs.length; i += 8) phrases.push([downs[i], downs[i + 8] != null ? downs[i + 8] : 60]);
const answer = {v:1, key:'stand-in', sha:sha(song), dur:60, rate:22050, bpm:150, learned:true, beats:{skim:grid.map(t => t + 0.01), beatthis:grid.map(t => t - 0.01), grid}, downbeats:{skim:downs, beatthis:downs, grid:downs}, bars:downs, phrases,
  lufs:{step:0.1, window:3, short:Array.from({length:600}, (_, i) => i < 10 ? -70 : -30 + 20 * i / 600), integrated:-14.2}, labels:null};

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--autoplay-policy=no-user-gesture-required']});
const ctx = await b.newContext({viewport:{width:1440, height:1000}});
await ctx.addInitScript(({answer, oddSha}) => {
  window.__snd = [];
  window.lumina = {video:{sound:async src => {
    const d = window.luminaSkimDebug && window.luminaSkimDebug('track');
    window.__snd.push({name:src.name, n:(src.b64 || '').length, drawn:!!(d && d.song && d.song.openMs != null), at:performance.now()});
    await new Promise(r => setTimeout(r, 250));
    if (/^Odd/.test(src.name)) return {...answer, sha:'0'.repeat(64)};   // an answer for other bytes
    if (/^Bad/.test(src.name)) return {v:1, error:'The music couldn’t be read.'};
    return answer;
  }}};
}, {answer, oddSha:sha(odd)});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const has = s => p.evaluate(s => !!document.querySelector(s), s), dbg = () => p.evaluate(() => JSON.parse(JSON.stringify(window.luminaSkimDebug('track'))));
const calls = () => p.evaluate(() => window.__snd.slice());
async function toReel(first) {
  await p.setInputFiles('input[type=file]', dir);
  for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  if (first) {
    await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(400);
    await p.mouse.click(2, 600); await p.waitForTimeout(200);
    for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
    for (let i = 0; i < 3; i++) { await p.keyboard.press('i'); await p.waitForTimeout(250); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); }
  }
  for (let k = 0; k < 4 && !(await has('[data-lumina="reel"]')); k++) { await p.keyboard.press('Meta+3'); await p.waitForTimeout(800); }
}
const rowText = id => p.evaluate(id => { const e = document.querySelector('[data-lumina="track-row"][data-row="' + id + '"]'); return e ? e.innerText : ''; }, id);

await p.goto('file://' + page); await p.waitForTimeout(800);
await toReel(true);
ok(await has('[data-lumina="reel"]'), 'the Reel holds the shots');
await p.setInputFiles('[data-lumina="reel-music-input"]', song);
let d = null; for (let k = 0; k < 80; k++) { await p.waitForTimeout(150); d = await dbg(); if (d.snd) break; }
const c1 = await calls();
ok(c1.length === 1 && c1[0].name === 'Song.flac' && Math.abs(c1[0].n - Math.ceil(fs.statSync(song).size / 3) * 4) <= 4, 'the song goes to the Mac once, as its bytes: ' + JSON.stringify(c1.map(c => ({name:c.name, kb:Math.round(c.n / 1024)}))));
ok(c1.length && c1[0].drawn, 'only after its waveform is drawn (nothing waits on the Mac)');
ok(d.snd && d.snd.src === 'grid' && d.snd.beats === grid.length && d.snd.bars === downs.length, 'the grid’s beats are shown, its downbeats the bars: ' + JSON.stringify(d.snd));
ok(d.snd && d.snd.phrases === phrases.length && d.snd.lufs === 600 && d.snd.integrated === -14.2, 'phrases and loudness come with it (' + (d.snd && d.snd.phrases) + ' phrases, integrated ' + (d.snd && d.snd.integrated) + ' LUFS)');
for (const id of ['phrases', 'loud']) { if ((await p.getAttribute('[data-lumina="track-row"][data-row="' + id + '"]', 'aria-checked')) !== 'true') await p.click('[data-lumina="track-row"][data-row="' + id + '"]'); }
await p.waitForTimeout(300);
ok(!/not measured/.test(await rowText('phrases')) && !/not measured/.test(await rowText('loud')), 'the phrases and loudness rows are measured: ' + (await rowText('phrases')) + ' | ' + (await rowText('loud')));
// pixels: the phrases row tinted blue, the loudness row filled
const ink = await p.evaluate(() => { const c = document.querySelector('[data-lumina="track-canvas"]'), g = c.getContext('2d'), L = window.luminaSkimDebug('track').lay, dpr = c.width / c.clientWidth, row = id => L.find(r => r.id === id);
  const fill = (r, f) => { const d = g.getImageData(Math.round(120 * dpr), Math.round(r.y * dpr), Math.round((c.clientWidth - 140) * dpr), Math.round(r.h * dpr)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (f(d[i], d[i + 1], d[i + 2], d[i + 3])) n++; return n / (d.length / 4); };
  return {blue:fill(row('phrases'), (r, g2, b) => b > r + 20), loud:fill(row('loud'), (r, g2, b, a) => a > 0 && r > 70)}; });
ok(ink.blue > 0.3 && ink.loud > 0.15, 'drawn: phrases ' + Math.round(ink.blue * 100) + ' % blue, loudness ' + Math.round(ink.loud * 100) + ' % filled');
// a tick dragged on the beats row starts from the grid
const L = d.lay, wv = await p.evaluate(() => { const r = document.querySelector('[data-lumina="track-canvas"]').getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width}; });
const v = d.view, beatsRow = L.find(r => r.id === 'beats'), X = t => wv.x + (t - v.a) / (v.b - v.a) * wv.w;
await p.click('[data-lumina="track-fit"]'); for (let i = 0; i < 5; i++) await p.click('[data-lumina="track-zoom-in"]'); await p.waitForTimeout(200);
d = await dbg(); const v2 = d.view, X2 = t => wv.x + (t - v2.a) / (v2.b - v2.a) * wv.w, bt = grid.find(t => t > v2.a + (v2.b - v2.a) * 0.3);
await p.mouse.move(X2(bt), wv.y + beatsRow.y + beatsRow.h / 2); await p.mouse.down(); await p.mouse.move(X2(bt) + 6, wv.y + beatsRow.y + beatsRow.h / 2, {steps:3}); await p.mouse.up(); await p.waitForTimeout(300);
d = await dbg();
ok(d.fix && d.fix.beats.length === grid.length && d.fix.beats.filter((t, i) => Math.abs(t - grid[i]) > 1e-6).length === 1, 'a tick dragged on the beats row: your beats start from the grid, one moved (' + (d.fix ? d.fix.beats.length : 0) + ' beats)');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); ok(!(await dbg()).fix, '⌘Z puts the grid back');

// read again after a reload: drawn from the cache with the Mac's reading; nothing sent
await p.reload(); await p.waitForTimeout(1200); await toReel(false);
await p.setInputFiles('[data-lumina="reel-music-input"]', song);
for (let k = 0; k < 40; k++) { await p.waitForTimeout(150); d = await dbg(); if (d.song && d.song.openMs != null && d.snd) break; }
await p.waitForTimeout(600);
ok(d.song && d.song.cached && d.snd && d.snd.src === 'grid' && (await calls()).length === 0, 'read again: from the cache with the Mac’s reading, nothing sent (' + (await calls()).length + ' calls, drawn in ' + (d.song && d.song.openMs != null ? d.song.openMs.toFixed(1) : '-') + ' ms)');
ok(d.song && d.song.openMs <= 150, 'and drawn ≤ 150 ms after it is chosen');
// an answer for other bytes is not taken: the page's own beats stay
await p.keyboard.press('Meta+d'); await p.waitForTimeout(300);
await p.setInputFiles('[data-lumina="reel-music-input"]', odd);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(150); d = await dbg(); if (d.song && d.song.name === 'Odd' && d.sndErr) break; }
ok(d.song && d.song.name === 'Odd' && !d.snd && /other bytes/.test(d.sndErr || '') && d.found > 0, 'an answer for other bytes is not taken; the page’s own beats stay (' + d.found + ', ' + d.sndErr + ')');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
if (process.env.LUMINA_SHOT5) { await p.keyboard.press('ArrowUp'); await p.waitForTimeout(300); await p.click('[data-lumina="track-fit"]'); for (let i = 0; i < 3; i++) await p.click('[data-lumina="track-zoom-in"]'); await p.waitForTimeout(400); await p.screenshot({path:process.env.LUMINA_SHOT5}); }
await b.close(); fs.rmSync(T, {recursive:true, force:true});
process.exit(fails ? 1 : 0);
