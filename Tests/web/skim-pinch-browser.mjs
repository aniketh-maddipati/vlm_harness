// A pinch in Video's Sort, the same as Photos' (sort-pinch.mjs): the clip under the fingers stays there, fingers at rest hold the grid,
// and in past the smallest Import is named: letting go there goes to it (the Lumina app; Lumina Skim has its own Import and stays put).
//   node Tests/web/skim-pinch-browser.mjs      # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-pinch-browser', 240);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-pinchv-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot'); fs.mkdirSync(dir);
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
// name, picture, seconds after 10:00. C0003 to C0005 are one view seconds apart; C0007 is upright
const V = [['C0001', 'smptebars=s=320x180', 0], ['C0002', 'mandelbrot=s=320x180', 60], ['C0003', 'testsrc2=s=320x180', 1200], ['C0004', 'testsrc2=s=320x180', 1212], ['C0005', 'testsrc2=s=320x180', 1224], ['C0006', 'color=c=0x2266aa:s=320x180', 1300], ['C0007', 'testsrc=s=180x320', 4000], ['C0008', 'rgbtestsrc=s=320x180', 4060]];
V.forEach(([n, f, t]) => { const q = path.join(dir, n + '.webm'), d = new Date(2026, 6, 14, 10, 0, t); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', f + ':r=24', '-t', '3', '-c:v', 'libvpx-vp9', '-b:v', '150k', '-pix_fmt', 'yuv420p', q]); fs.utimesSync(q, d, d); });
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const wait = ms => p.waitForTimeout(ms), shot = n => process.env.OUT && p.screenshot({path:path.join(process.env.OUT, n + '.png')});
await p.goto('file://' + page); await wait(900); await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 90; k++) { await wait(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await wait(700); await p.mouse.move(700, 760); await wait(200);
const S = () => p.evaluate(() => { const T = [...document.querySelectorAll('[data-gi]')].sort((a, b) => +a.dataset.gi - +b.dataset.gi), nm = e => e.getAttribute('aria-label').split(' · ')[0], R = e => { const r = e.getBoundingClientRect(); return {x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height)}; }, cur = T.find(e => / 0px 0px 0px 4px|0 0 0 4px/.test(e.firstElementChild.style.boxShadow));
  return {names:T.map(nm).join(' '), cur:cur ? nm(cur) : null, marks:T.filter(e => e.dataset.mark).map(e => nm(e) + ':' + e.dataset.mark).join(' '), stack:T.filter(e => e.dataset.stack).map(e => nm(e) + '×' + e.dataset.stack).join(' '), box:Object.fromEntries(T.map(e => [nm(e), R(e)])), tray:!!document.querySelector('[data-lumina="stack-tray"]'), under:document.querySelectorAll('[data-lumina="stack-under"]').length,
    over:T.reduce((n, e) => n + e.querySelectorAll('[data-lumina="tile-name"],[data-lumina="tile-len"],[data-lumina="tile-gamma"],[data-lumina="skim-bar"]').length, 0), rail:[...document.querySelectorAll('[data-lumina="rail-tick"] [data-lumina="rail-time"]')].map(e => e.textContent.trim()).join(' '), caps:[...document.querySelectorAll('[data-lumina="time-at"]')].map(e => e.textContent.trim()).join(' '), viewer:!!document.querySelector('[data-lumina="viewer-top"]')}; });
const g = (type, scale, x, y) => p.evaluate(([type, scale, x, y]) => { const e = new Event(type, {bubbles:true, cancelable:true}); Object.assign(e, {scale, clientX:x, clientY:y}); (document.elementFromPoint(x, y) || document.body).dispatchEvent(e); }, [type, scale, x, y]);
const box = n => S().then(s => s.box[n]), word = () => p.evaluate(() => { const n = document.querySelector('[data-lumina="toward"]'); return n && {t:n.textContent, on:n.dataset.on}; });
ok(!(await p.evaluate(() => !!document.querySelector('[data-lumina="viewer-top"]'))) && Object.keys((await S()).box).length >= 5, 'Sort, the grid');
const b0 = await box('C0002'), x = b0.x + b0.w * 0.5, y = b0.y + b0.h * 0.5;
// smaller, slowly, then rest
let F = [b0.w]; await g('gesturestart', 1, x, y); let z = 1; for (; z > 0.72; z *= 0.985) { await g('gesturechange', z, x, y); await wait(24); F.push((await box('C0002') || {w:0}).w); }
ok(F.every(w => w > 0) && F[2] < F[0], 'it answers from the first millimetre, the clip is there all the way'); const J = Math.max(...F.slice(1).map((w, i) => Math.abs(Math.log(w / F[i])))); ok(J < 0.14, 'and never jumps (' + J.toFixed(3) + ')');
const h0 = await box('C0002'); await wait(700); const h1 = await box('C0002'); ok(Math.abs(h0.w - h1.w) <= 3 + h0.w * 0.04, 'fingers at rest: it holds still (' + h0.w + ' → ' + h1.w + ')'); await g('gestureend', z, x, y); await wait(400);
const r = await box('C0002'), sh = Object.values((await S()).box).map(b => b.y), R0 = new Set(sh).size; ok(await p.evaluate(() => { const i = document.querySelector('[data-gi]').closest('[style*="transform"]'); return !i || !/scale/.test(i.style.transform); }), 'let go: it settles (' + b0.w + ' → ' + r.w + ', ' + R0 + ' rows)');
// Lumina Skim: past the smallest nothing is named
await g('gesturestart', 1, x, y); for (z = 1; z > 0.08; z *= 0.94) { await g('gesturechange', z, x, y); await wait(8); } ok(!(await word()), 'Lumina Skim: no Import named, the grid only stretches'); await g('gestureend', z, x, y); await wait(400); ok(Object.keys((await S()).box).length >= 5, 'and stays on Sort');
// the Lumina app: Import
await p.evaluate(() => { window.__went = []; window.luminaSwitch = {shared:true, shelf:true, current:'video', go:(to, ask) => window.__went.push(to)}; }); await p.keyboard.press('0'); await wait(400);
await g('gesturestart', 1, x, y); for (z = 1; z > 0.05; z *= 0.95) { await g('gesturechange', z, x, y); await wait(12); const w = await word(); if (w && w.on === '1') break; } const w = await word(); ok(w && w.t === 'Import' && w.on === '1' && z > 0.08, 'the Lumina app: past the smallest, Import is named, within one pinch (' + z.toFixed(2) + ')'); await shot('v-toward');
for (let k = 0; k < 14; k++) { z *= 1.07; await g('gesturechange', z, x, y); await wait(12); } await g('gestureend', z, x, y); await wait(300); ok(!(await p.evaluate(() => __went.length)) && !(await word()), 'spread again: nothing happened');
await g('gesturestart', 1, x, y); for (z = 1; z > 0.1; z *= 0.94) { await g('gesturechange', z, x, y); await wait(10); } ok(!(await p.evaluate(() => __went.length)), 'nothing until the fingers let go'); await g('gestureend', z, x, y); await wait(300); ok((await p.evaluate(() => __went.join())) === 'import', 'let go there: Import'); ok(!(await word()), 'and the word is gone');
// past the largest the clip opens
await p.keyboard.press('0'); await wait(500); const q = await box('C0002'), X = q.x + q.w / 2, Y = q.y + q.h / 2; await g('gesturestart', 1, X, Y); for (z = 1; z < 30 && !(await S()).viewer; z *= 1.05) { await g('gesturechange', z, X, Y); await wait(12); } await g('gestureend', z, X, Y); await wait(400); ok((await S()).viewer, 'past the largest: the clip opens');
ok(!errs.length, 'no page errors ' + errs.slice(0, 2).join(' '));
await b.close(); fs.rmSync(T, {recursive:true, force:true}); console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok'); process.exit(fails ? 1 : 0);
