// I / O on the grid (2026-12-04): over a clip's tile, the frame the pointer skims to sets the range's in or out, as in
// the Viewer, and the range is a shot on the Reel's Picks. One ⌘Z each. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   node Tests/web/skim-grid-io-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-grid-io-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-gridio-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
[0, 1].forEach(i => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=8', '-vf', 'hue=h=' + (i + 1) * 90,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, 'C000' + (i + 1) + '.MP4')]));

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(300);
const F = await p.evaluate(() => window.luminaSkimDebug('facts')), c = F[0], rng = () => p.evaluate(() => window.luminaSkimDebug('ranges'));
// the first clip's tile: its picture is the tile's first child
const box = await p.evaluate(() => { const t = [...document.querySelectorAll('button[data-gi]')].find(b => b.getAttribute('data-gi') === '0'); const r = t && t.firstElementChild && t.firstElementChild.getBoundingClientRect(); return r ? {x:r.left, y:r.top, w:r.width, h:r.height} : null; });
ok(!!box, 'the grid shows the first clip’s tile');
const at = f => p.mouse.move(box.x + box.w * f, box.y + box.h / 2, {steps:4});
await at(0.3); await p.waitForTimeout(150); await p.keyboard.press('i'); await p.waitForTimeout(250);
let R = (await rng())[c.id] || [];
ok(R.length === 1 && Math.abs(R[0][0] - 2 / 8 * c.dur) < 0.02, 'I over frame 3 of 8: the in at that frame’s start (' + JSON.stringify(R) + ', dur ' + c.dur + ')');
await at(0.7); await p.waitForTimeout(150); await p.keyboard.press('o'); await p.waitForTimeout(250);
R = (await rng())[c.id] || [];
ok(R.length === 1 && Math.abs(R[0][0] - 2 / 8 * c.dur) < 0.02 && Math.abs(R[0][1] - 6 / 8 * c.dur) < 0.02, 'O over frame 6 of 8: the out at its end (' + JSON.stringify(R) + ')');
await p.keyboard.press('Meta+3'); await p.waitForTimeout(700);
const cut = await p.evaluate(() => window.luminaSkimDebug('band'));
ok(cut.S.length === 1 && Math.abs(cut.S[0].a - 2 / 8 * c.dur) < 0.02 && Math.abs(cut.S[0].len - 4 / 8 * c.dur) < 0.05, 'the range is a shot on the Reel’s Picks (' + JSON.stringify(cut.S) + ')');
await p.keyboard.press('Escape'); await p.waitForTimeout(400); await p.mouse.move(2, 600);
await p.keyboard.press('Meta+z'); await p.waitForTimeout(250); R = (await rng())[c.id] || [];
ok(R.length === 1 && Math.abs(R[0][1] - c.dur) < 0.02, '⌘Z: the O back (' + JSON.stringify(R) + ')');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(250); R = (await rng())[c.id] || [];
ok(!R.length, '⌘Z: the I back, no range');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
