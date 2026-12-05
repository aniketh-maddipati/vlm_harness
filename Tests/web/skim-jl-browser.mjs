// J and L cuts on the Reel's band (2026-12-04): a cut dragged in the lower part of the lane on show (its sound strip)
// splits the sound from the picture: left, the next shot's sound starts early (J, its lead); right, this shot's sound
// runs on (L, its tail). Never more than the clip has. One ⌘Z each; the statement pins the shot's sound with lead / tail;
// on Picks it makes a variant. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   node Tests/web/skim-jl-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-jl-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-jl-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
[0, 1, 2].forEach(i => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=6', '-vf', 'hue=h=' + (i + 1) * 90,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, 'C000' + (i + 1) + '.MP4')]));

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(200);
const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
{ const R = {}; F.forEach(c => { R[c.id] = [[1, 3, 'keep']]; }); await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(800);
const band = () => p.evaluate(() => window.luminaSkimDebug('band')), cut = () => p.evaluate(() => window.luminaSkimDebug('cut'));
const drag = async (t0, dt, low = true) => { const B = await band(), L = B.lay.L[B.lane], X = t => B.box.x + t / B.L * B.box.w, y = B.box.y + L.y + L.h * (low ? 0.85 : 0.4);
  await p.mouse.move(X(t0), y); await p.mouse.down(); for (let k = 1; k <= 10; k++) await p.mouse.move(X(t0) + (X(t0 + dt) - X(t0)) * k / 10, y); await p.mouse.up(); await p.waitForTimeout(300); };
const shots = async () => { const c = await cut(); return c.cur ? c.lanes[c.cur - 1].shots : null; };

// on Picks: a J makes a variant
await drag(2, -0.5); let c = await cut(), S = await shots();
ok(c.lanes.length === 1 && c.cur === 1 && S && Math.abs((S[1].lead || 0) - 0.5) < 0.03 && !S[0].tail, 'J on Picks: a variant, the second shot’s sound 0.5 s early (' + JSON.stringify(S && S.map(s => [s.lead || 0, s.tail || 0])) + ')');
ok(/audio id:\S+ shot:\S+ lead:0\.5/.test(c.text || ''), 'the statement pins that shot’s sound with its lead (' + ((c.text || '').split('\n').find(l => /^audio/.test(l)) || 'no audio line') + ')');
ok(await p.evaluate(() => { const r = window.LuminaCut.parse(window.luminaSkimDebug('cut').text); return r.ok && r.cut.audio.length === 1; }), 'engine’s parser reads it');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); c = await cut(); ok(c.lanes.length === 0, '⌘Z: one step (no variant)');
await p.keyboard.press('v'); await p.waitForTimeout(300);
// L on a variant: the first shot's sound runs on
await drag(2, 0.4); S = await shots(); ok(Math.abs((S[0].tail || 0) - 0.4) < 0.03 && !S[1].lead, 'L: the first shot’s sound runs 0.4 s on (' + JSON.stringify(S.map(s => [s.lead || 0, s.tail || 0])) + ')');
// back past the cut turns it into a J; the most is what the clip has before its in (1 s)
await drag(2, -3); S = await shots(); ok(!S[0].tail && Math.abs((S[1].lead || 0) - 1) < 0.03, 'dragged far left: a J of 1 s, all the clip has before its in (' + JSON.stringify(S.map(s => [s.lead || 0, s.tail || 0])) + ')');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); S = await shots(); ok(Math.abs((S[0].tail || 0) - 0.4) < 0.03 && !S[1].lead, '⌘Z: the L back');
// the upper part of the lane still rolls the cut
const a0 = S[1].a; await drag(2, 0.3, false); S = await shots(); ok(Math.abs(S[1].a - a0 - 0.3) < 0.05 && Math.abs((S[0].tail || 0) - 0.4) < 0.03, 'higher on the lane the cut rolls, the L stays (' + JSON.stringify(S.map(s => [s.a, s.b, s.tail || 0])) + ')');
{ const B = await band(), L = B.lay.L[B.lane]; await p.mouse.move(B.box.x + 4 / B.L * B.box.w, B.box.y + L.y + L.h * 0.85); await p.waitForTimeout(100);
  ok(/\(J\)/.test(await p.evaluate(() => document.querySelector('[data-lumina="reel-strip"]').title)), 'the sound strip says what a drag there does'); }
if (process.env.LUMINA_SHOT) await p.screenshot({path:process.env.LUMINA_SHOT});
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
