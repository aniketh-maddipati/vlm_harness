// Reading never moves the canvas: while Skim reads a folder clip by clip, every tile is placed once, when the clips
// are listed, and stays where it is; each clip's picture fills in its own tile. Headless Chromium over clips made
// here with ffmpeg (different lengths, sizes and capture times, so a read that regrouped on length, size or colour
// would show). Every animation frame the tiles' rectangles are taken; a tile that moves while nothing was pressed
// is a failure. Once the last clip is read the rows settle one time (shapes, scenes and stacks are known then; LOCAL-CHANGES 372). SKIM_STEADY_V=1 says when each move happened;
// SKIM_STEADY_SHOTS=<dir> saves screenshots during the read.
// Bounded (LUMINA_WEB_LIMIT, 180 s).
//
//   node Tests/web/skim-steady-browser.mjs        # needs ffmpeg and Playwright's Chromium
//   SKIM_STEADY_N=60 node Tests/web/skim-steady-browser.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-steady-browser', 180);
const N = +(process.env.SKIM_STEADY_N || 24);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-steady-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dump = path.join(T, 'card');
fs.mkdirSync(dump, {recursive:true});
// runs of clips minutes apart; lengths 1–4 s; a few clips at another size and a few far from their neighbours' colour
let t = Date.parse('2026-10-01T10:00:00Z');
for (let i = 0; i < N; i++) {
  const dur = 1 + (i * 7) % 4, size = i % 9 === 4 ? '480x360' : '640x360', hue = (i % 5 === 2) ? 200 : (i * 13) % 60;
  const file = path.join(dump, 'C' + String(i + 1).padStart(4, '0') + '.webm');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=' + size + ':rate=24:duration=' + dur, '-vf', 'hue=h=' + hue, '-c:v', 'libvpx-vp9', '-b:v', '200k', '-deadline', 'realtime', '-f', 'webm', file]);
  t += (i % 6 === 5 ? 1800 : 20 + (i % 3) * 15) * 1000;
  fs.utimesSync(file, new Date(t), new Date(t));
}

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = [];
p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
// Every frame: the tiles on the page by the clip they start with, and the scroller's height. Kept in the page.
await p.evaluate(() => {
  const R = window.__steady = {frames:0, moves:[], bare:0, heights:new Set(), first:null, last:null, tiles:0, done:false};
  const prev = new Map();
  const tick = () => {
    if (R.done) return;
    const els = [...document.querySelectorAll('[data-gi][data-first]')];
    if (els.length) {
      R.frames++; if (R.first == null) R.first = performance.now(); (R.ms || (R.ms = {}))[R.frames] = performance.now() - R.first; R.last = performance.now(); R.tiles = Math.max(R.tiles, els.length);
      const sc = els[0].closest('[data-lumina="fused"]') || document.scrollingElement; { const h = Math.round(sc.scrollHeight) + '/' + els.length; if (R.hl !== h) { R.hl = h; R.hist = R.hist || []; R.hist.push([R.frames, Math.round(performance.now() - R.first), h, document.querySelectorAll('[data-lumina="tile-wait"]').length]); } R.heights.add(Math.round(sc.scrollHeight)); }
      els.forEach(el => {
        const k = el.getAttribute('data-first'), q = [el.style.left, el.style.top, el.style.width, el.style.height].join(',');   // its place on the sheet; the settle glides there
        const was = prev.get(k); if (was && was !== q && R.moves.length < 200) R.moves.push({k, was, now:q, f:R.frames, wait:document.querySelectorAll('[data-lumina="tile-wait"]').length, busy:!!document.querySelector('[data-lumina="skim-bar"][data-busy="true"]')}); prev.set(k, q);
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const t0 = Date.now();
await p.setInputFiles('input[type=file][webkitdirectory]:not([data-lumina])', dump);
if (process.env.SKIM_STEADY_SHOTS) { const D = process.env.SKIM_STEADY_SHOTS; for (const ms of [300, 1500, 4000, 12000]) { await p.waitForTimeout(ms - (Date.now() - t0) > 0 ? ms - (Date.now() - t0) : 0); await p.screenshot({path:path.join(D, 'read-' + ms + '.png')}); } }
const until = async (fn, ms = 120000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await p.evaluate(fn).catch(() => false)) return true; await p.waitForTimeout(200); } return false; };
ok(await until(() => !!document.querySelector('[data-gi][data-first]'), 20000), 'tiles are on the page once the clips are listed');
const read = await until(() => { const b = document.querySelector('[data-lumina="skim-bar"]'); return !(b && b.getAttribute('data-busy') === 'true') && [...document.querySelectorAll('[data-gi][data-first]')].every(el => !el.querySelector('[data-lumina="tile-wait"]')); });
await p.waitForTimeout(7000);   // what happens after the last clip is read (the fold refit, the late bump at 6.2 s)
if (process.env.SKIM_STEADY_SHOTS) await p.screenshot({path:path.join(process.env.SKIM_STEADY_SHOTS, 'read-end.png')});
const k = await p.evaluate(() => { try { return JSON.parse(localStorage.getItem('lumina-skim:clock'))[0]; } catch (x) { return null; } });
if (k) console.log('  clock: listed ' + k.listed + ' ms · every clip once ' + k.done + ' ms · p50 first look ' + k.p50first + ' ms · p90 ' + k.p90first + ' ms · rest p50 ' + k.p50rest + ' ms · filled ' + (k.filled ?? k.fillStop));
const R = await p.evaluate(() => { const R = window.__steady; R.done = true; return {...R, heights:[...R.heights]}; });
if (process.env.SKIM_STEADY_V) { console.log(JSON.stringify(R.hist)); console.log(R.moves.filter((m, i) => i % 10 === 0 || i % 10 === 2).map(m => m.f + ' ' + Math.round(R.ms[m.f] || 0) + 'ms ' + m.k + ' ' + m.was + ' -> ' + m.now).join('\n')); }
console.log(`  ${N} clips · ${R.frames} frames watched · ${R.tiles} tiles · read in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
ok(read, 'every clip read');
const early = R.moves.filter(m => m.wait > 0), frames = [...new Set(R.moves.map(m => m.f))];
ok(early.length === 0, 'no tile moved while clips were still to be read: ' + early.length + (early.length ? ' moves, first ' + JSON.stringify(early.slice(0, 4)) : ''));
ok(frames.length <= 1, 'the rows settle once at most, after the last clip is read (' + frames.map(f => Math.round(R.ms[f]) + ' ms').join(', ') + '; heights ' + R.heights.join(' → ') + ')');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? `FAIL  ${fails} failed` : 'PASS');
process.exit(fails ? 1 : 0);
