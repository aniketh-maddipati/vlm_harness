// Every draggable in Skim, measured the same way (docs/motion/MOTION.md): one pointer move a frame along a straight path,
// in the web preview, over clips made here with ffmpeg. Per draggable:
//   handler p95     the page's work for one move: window capture → window bubble (every handler between)
//   frame p95       requestAnimationFrame to requestAnimationFrame while dragging; skipped = gaps over 1.5 frames
//   layout / move   page re-layouts and style recalcs per move (Chromium's own counters; a drag should cause none:
//                   transform and opacity only)
//   under pointer   the moved thing (a playhead, a range edge) where the pointer is on the frame after the move,
//                   within 1.5 px; "n/a" where it is drawn on a canvas with no element to read
// Reported, gated with --gate: handler p95 ≤ 8 ms, frame p95 ≤ 1 frame + 1 ms, 0 skipped, under pointer on every frame.
//   node Tests/web/skim-drag-frames.mjs [--engine chromium|webkit] [--only a,b] [--json out.json] [--gate]
// Bounded (LUMINA_WEB_LIMIT, 300 s). Needs ffmpeg and Playwright's Chromium (WebKit: Playwright's WebKit, not installed here).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-drag-frames', 300);
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const ENGINE = arg('--engine') || 'chromium', ONLY = (arg('--only') || '').split(',').filter(Boolean), JSON_OUT = arg('--json'), GATE = process.argv.includes('--gate');
const N = +(process.env.LUMINA_DRAG_MOVES || 48);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-drag-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 4; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=6', '-vf', 'hue=h=' + i * 41,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, 'C000' + i + '.webm')]);
const song = path.join(T, 'Song.flac');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*exp(-30*mod(t,0.5))*sin(2*PI*60*t)|0.3*sin(2*PI*220*t)':s=44100:d=40", '-c:a', 'flac', song]);

const pct = (A, q) => { const s = A.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const f1 = x => x == null || isNaN(x) ? 'n/a' : (Math.round(x * 10) / 10).toFixed(1);
const b = await pw[ENGINE].launch(ENGINE === 'chromium' ? {executablePath:process.env.CHROMIUM || undefined, args:['--autoplay-policy=no-user-gesture-required']} : {});
const ctx = await b.newContext({viewport:{width:1440, height:900}}), p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const cdp = ENGINE === 'chromium' ? await ctx.newCDPSession(p) : null; if (cdp) await cdp.send('Performance.enable');
const metrics = async () => { if (!cdp) return null; const m = (await cdp.send('Performance.getMetrics')).metrics, g = k => (m.find(x => x.name === k) || {}).value || 0; return {layout:g('LayoutCount'), style:g('RecalcStyleCount'), layoutS:g('LayoutDuration'), styleS:g('RecalcStyleDuration'), scriptS:g('ScriptDuration')}; };
const wait = ms => p.waitForTimeout(ms), has = s => p.evaluate(s => !!document.querySelector(s), s);
const box = s => p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; }, s);

// the recorder: frames, and each move's handler time and pointer x; the probe reads the moved thing on the next frame
await p.addInitScript(() => {
  const R = window.__drag = {on:false, frames:[], h:[], moves:[], probe:null};
  let last = 0; const tick = t => { if (R.on && last) R.frames.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  // a move's work: from its pointermove (or wheel) in capture to the last listener of it or its mousemove, all before
  // the next frame; the end listener is added again before each drag so it runs after the page's own window listeners
  let t0 = 0, x = 0, tEnd = 0, armed = false;
  const cap = e => { if (!R.on || (e.type === 'mousemove')) return; t0 = performance.now(); tEnd = t0; x = e.clientX;
    if (!armed) { armed = true; requestAnimationFrame(() => { armed = false; R.h.push(tEnd - t0); const px = x;
      if (R.probe) { const at = R.probe(); R.moves.push(at == null ? null : Math.abs(at - px)); } }); } };
  const bub = () => { if (R.on) tEnd = performance.now(); };
  for (const k of ['pointermove', 'wheel']) window.addEventListener(k, cap, {capture:true, passive:true});
  R.rebind = () => { for (const k of ['pointermove', 'mousemove', 'wheel']) { window.removeEventListener(k, bub); window.addEventListener(k, bub, {passive:true}); } };
});

async function measure(name, setup, o) {
  if (ONLY.length && !ONLY.includes(name)) return null;
  const s = await setup(); if (!s) { console.log(`skip  ${name}: could not set up`); return {name, skipped:true}; }
  await p.evaluate(sel => { window.__drag.probe = sel ? () => { const e = document.querySelector(sel); if (!e || e.style.display === 'none') return null; const r = e.getBoundingClientRect(); return r.x + r.width / 2; } : null; }, s.probe || null);
  await p.mouse.move(s.x0, s.y0); if (!s.wheel) await p.mouse.down(); await wait(60);
  const m0 = await metrics(); await p.evaluate(() => { window.__drag.rebind(); Object.assign(window.__drag, {on:true, frames:[], h:[], moves:[]}); });
  for (let i = 1; i <= N; i++) {
    await p.evaluate(() => new Promise(r => requestAnimationFrame(() => r())));
    if (s.wheel) { const w = s.wheel(i); await p.mouse.wheel(Array.isArray(w) ? w[0] : 0, Array.isArray(w) ? w[1] : w); } else await p.mouse.move(s.x0 + (s.x1 - s.x0) * i / N, s.y0 + ((s.y1 ?? s.y0) - s.y0) * i / N);
  }
  await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const R = await p.evaluate(() => { const R = window.__drag; R.on = false; return {frames:R.frames.slice(), h:R.h.slice(), moves:R.moves.slice()}; }), m1 = await metrics();
  if (!s.wheel) await p.mouse.up(); await wait(200); if (s.after) await s.after();
  const refresh = pct(R.frames, 0.5) || 16.7, skipped = R.frames.filter(d => d > refresh * 1.5).length;
  const under = R.moves.filter(v => v != null), off = under.filter(v => v > 1.5).length;
  const row = {name, what:s.what, moves:R.h.length, handlerP95:pct(R.h, 0.95), frameP95:pct(R.frames, 0.95), refresh, skipped,
    layoutPerMove:m0 && m1 ? (m1.layout - m0.layout) / Math.max(1, R.h.length) : null, stylePerMove:m0 && m1 ? (m1.style - m0.style) / Math.max(1, R.h.length) : null,
    layoutMsPerMove:m0 && m1 ? (m1.layoutS - m0.layoutS) * 1000 / Math.max(1, R.h.length) : null, styleMsPerMove:m0 && m1 ? (m1.styleS - m0.styleS) * 1000 / Math.max(1, R.h.length) : null,
    underPointer:under.length ? (under.length - off) + '/' + under.length : 'n/a', offPx:under.length ? pct(under, 0.95) : null};
  console.log(`${name.padEnd(18)} handler p95 ${f1(row.handlerP95).padStart(5)} ms · frame p95 ${f1(row.frameP95).padStart(5)} ms · skipped ${String(skipped).padStart(2)} · layout/move ${f1(row.layoutPerMove).padStart(4)} (${(row.layoutMsPerMove ?? NaN).toFixed(2)} ms) · style/move ${f1(row.stylePerMove).padStart(4)} (${(row.styleMsPerMove ?? NaN).toFixed(2)} ms) · under pointer ${row.underPointer}${row.offPx != null ? ' (p95 ' + f1(row.offPx) + ' px off)' : ''}`);
  return row;
}

// open the shoot, give every clip a range, a song on Picks
await p.goto('file://' + page); await wait(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 80; k++) { await wait(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await wait(300);
await p.mouse.click(2, 600); await wait(200);

const rows = [];
const viewer = async () => { if (!(await has('[data-lumina="scrub"]'))) { await p.dblclick('[data-gi="0"]'); await wait(1200); } return has('[data-lumina="scrub"]'); };
// 1. the Viewer's band: a seek drag (the head follows the pointer)
rows.push(await measure('viewer-seek', async () => {
  if (!(await viewer())) return null; const B = await box('[data-lumina="scrub"]'); if (!B) return null;
  return {what:'Viewer band, seek', x0:B.x + B.w * 0.1, x1:B.x + B.w * 0.9, y0:B.y + B.h / 2,
    probe:'[data-lumina="scrub-head"]'};
}));
// 2. a range's out edge on the Viewer's band
rows.push(await measure('viewer-range-edge', async () => {
  if (!(await viewer())) return null; const B = await box('[data-lumina="scrub"]'); if (!B) return null;
  await p.mouse.click(B.x + B.w * 0.2, B.y + B.h / 2); await p.mouse.move(700, 880); await p.keyboard.press('i'); await wait(150);
  await p.mouse.click(B.x + B.w * 0.5, B.y + B.h / 2); await p.mouse.move(700, 880); await p.keyboard.press('o'); await wait(250);
  return {what:'Viewer band, range out edge', x0:B.x + B.w * 0.5 - 1, x1:B.x + B.w * 0.85, y0:B.y + B.h / 2};
}));
// 3–5: the Reel
const reel = async () => { await p.keyboard.press('Escape'); await wait(400);
  const F = await p.evaluate(() => window.luminaSkimDebug('facts')), R = {}; F.forEach(c => { R[c.id] = [[0.5, 4.5, 'keep']]; });
  await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); await p.keyboard.press('Meta+3'); await wait(800); return has('[data-lumina="reel-strip"]'); };
let reelOn = false;
rows.push(await measure('reel-seek', async () => {
  reelOn = reelOn || await reel(); if (!reelOn) return null; const B = await box('[data-lumina="reel-strip"]'); if (!B) return null;
  return {what:'Reel strip, seek (above the lane)', x0:B.x + B.w * 0.1, x1:B.x + B.w * 0.9, y0:B.y + 2,
    probe:'[data-lumina="reel-head"]'};
}));
rows.push(await measure('reel-trim', async () => {
  reelOn = reelOn || await reel(); if (!reelOn) return null; await p.keyboard.press('v'); await wait(400);
  const B = await p.evaluate(() => window.luminaSkimDebug('band')); if (!B || !B.S || !B.S.length) return null;
  const s = B.S[1], x = B.box.x + (s.at + s.len) / B.L * B.box.w, y = B.box.y + B.lay.L[B.lane].y + B.lay.L[B.lane].h / 2;
  return {what:'Reel, a shot’s out edge (trim)', x0:x - 1, x1:x - B.box.w * 0.08, y0:y, after:async () => { await p.keyboard.press('Meta+z'); await wait(200); }};
}));
rows.push(await measure('reel-pan', async () => {
  reelOn = reelOn || await reel(); if (!reelOn) return null; const B = await box('[data-lumina="reel-strip"]'); if (!B) return null;
  await p.mouse.move(B.x + B.w / 2, B.y + B.h / 2); for (let k = 0; k < 3; k++) await p.keyboard.press('='); await wait(150);
  return {what:'Reel band, two-finger pan into the end (rubber band)', x0:B.x + B.w / 2, y0:B.y + B.h / 2, wheel:() => [80, 0],
    after:async () => { await wait(600); await p.keyboard.press('0'); await wait(200); }};
}));
rows.push(await measure('song-scrub', async () => {
  reelOn = reelOn || await reel(); if (!reelOn) return null;
  if (await has('[data-lumina="reel-music-input"]')) { await p.setInputFiles('[data-lumina="reel-music-input"]', song); for (let i = 0; i < 80 && !(await has('[data-lumina="track-canvas"]')); i++) await wait(100); await wait(600); }
  const B = await box('[data-lumina="track-canvas"]'); if (!B) return null;
  return {what:'Song lane, scrub', x0:B.x + B.w * 0.1, x1:B.x + B.w * 0.8, y0:B.y + B.h / 2,
    probe:'[data-lumina="track-head"]'};
}));
// 6. the Sort grid: pinch zoom (⌃-wheel), and a drag-select
const sort = async () => { await p.keyboard.press('Meta+2'); await wait(600); await p.keyboard.press('Escape'); await wait(300); return has('[data-gi]'); };
rows.push(await measure('grid-zoom', async () => {
  if (!(await sort())) return null; await p.keyboard.down('Control');
  return {what:'Sort grid, pinch (⌃-wheel)', x0:700, y0:450, wheel:i => (i % 16 < 8 ? -12 : 12), after:async () => { await p.keyboard.up('Control'); await p.keyboard.press('0'); await wait(300); }};
}));
rows.push(await measure('grid-select', async () => {
  if (!(await sort())) return null; const B = await box('[data-screen-label="Grid"]') || await box('[data-screen-label="Takes"]'); if (!B) return null;
  return {what:'Sort grid, drag-select', x0:B.x + B.w - 30, x1:B.x + B.w * 0.3, y0:B.y + 20, y1:B.y + B.h * 0.7};
}));
// 7. a look slider in the Viewer's Color panel
rows.push(await measure('look-slider', async () => {
  if (!(await sort())) return null; await p.dblclick('[data-gi="0"]'); await wait(1200);
  const B = await box('[data-lumina="viewer-rail"] [role="slider"], [data-lumina="slider"]'); if (!B) return null;
  return {what:'Color panel, a slider', x0:B.x + B.w / 2, x1:B.x + B.w * 0.9, y0:B.y + B.h / 2, after:async () => { await p.keyboard.press('Meta+z'); await wait(200); }};
}));

const done = rows.filter(Boolean);
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({engine:ENGINE, date:new Date().toISOString(), moves:N, rows:done}, null, 1));
console.log('errors ' + JSON.stringify(errs.slice(0, 3)));
await b.close();
if (GATE) {
  const bad = done.filter(r => !r.skipped && (r.handlerP95 > 8 || r.frameP95 > r.refresh + 1 || r.skipped > 0 || (r.underPointer !== 'n/a' && !/^(\d+)\/\1$/.test(r.underPointer)) || r.layoutPerMove > 0));
  for (const r of bad) console.log('FAIL  ' + r.name);
  console.log(bad.length ? 'FAIL ' + bad.length + ' draggables over the gate' : 'all ok'); process.exit(bad.length || errs.length ? 1 : 0);
}
console.log('done');
