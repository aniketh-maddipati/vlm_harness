// Skim's Auto (A) in the web preview, headless Chromium over a dark clip made here with ffmpeg. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. The clip is read and measured (Auto's percentiles kept per frame).
//   2. A in the Viewer gives the clip Stills' recipe (the numbers its measures give), the sliders show it, the picture is brighter.
//   3. A again puts the clip back as shot; ⌘Z after A does too.
//
//   node Tests/web/skim-auto-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-auto-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-auto-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=2', '-vf', 'eq=brightness=-0.22:contrast=0.7',
  '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C0001.MP4')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:900}}), errs = [];
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(800);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1200);

const looks = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.indexOf('lumina-skim:looks:') === 0); return k ? JSON.parse(localStorage.getItem(k) || '{}') : {}; });
const say = () => p.evaluate(() => document.querySelector('[data-lumina="look-say"]')?.innerText || '');
const mean = async () => {
  await p.evaluate(() => document.querySelectorAll('[data-lumina="ev-badge"]').forEach(b => { b.style.visibility = 'hidden'; }));
  const el = await p.$('[data-lumina="clip-row"] [data-pic="1"] > div'); const png = (await el.screenshot()).toString('base64');
  await p.evaluate(() => document.querySelectorAll('[data-lumina="ev-badge"]').forEach(b => { b.style.visibility = ''; }));
  return p.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = 64; c.height = 36;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3; }, png);
};

ok(!!(await p.$('[data-lumina="viewer-top"]')), 'the clip is open in the Viewer');
ok(await say() === 'as shot', 'as shot to begin with');
const m0 = await mean();
await p.keyboard.press('a'); await p.waitForTimeout(500);
await p.waitForTimeout(500); const L = Object.values(await looks())[0] || {};
const val = k => p.evaluate(k => (document.querySelector('[data-slider="' + k + '"] [data-lumina="slider-value"]')?.innerText || '').replace(/\s*EV$/, '').replace('\u2212', '-'), k);
ok(L.ev > 0 && L.hl < 0 && L.sh > 0 && L.bl < 0 && L.wh === 13 && L.con === 6 && L.vib === 15 && L.temp == null, 'A: Stills\' recipe on the clip, white balance as shot: ' + JSON.stringify(L));
const V = {ev:await val('ev'), hl:await val('hl'), sh:await val('sh'), temp:await val('temp')};
ok(+V.ev === L.ev && +V.hl === L.hl && +V.sh === L.sh && +V.temp === 0, 'the sliders show it: ' + JSON.stringify(V));
await p.waitForTimeout(400);
const m1 = await mean();
ok(m1 > m0 + 4, 'the dark clip is brighter: ' + m0.toFixed(1) + ' → ' + m1.toFixed(1));
await p.keyboard.press('a'); await p.waitForTimeout(500);
await p.waitForTimeout(500); ok(!Object.keys(await looks()).length && await say() === 'as shot', 'A again: as shot');
await p.keyboard.press('a'); await p.waitForTimeout(300); await p.keyboard.press('Meta+z'); await p.waitForTimeout(500);
await p.waitForTimeout(500); ok(!Object.keys(await looks()).length && await say() === 'as shot', '⌘Z after A: as shot');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
if (process.env.SKIM_AUTO_SHOT) { await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(900); await p.screenshot({path:process.env.SKIM_AUTO_SHOT}); }
await b.close(); fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' FAIL' : 'skim-auto-browser: all ok'); process.exit(fails ? 1 : 0);
