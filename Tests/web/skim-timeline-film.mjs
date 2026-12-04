// The timeline in one take (2026-12-04): an ask puts clips into a lane, ⌘D copies it, the copy gets another song,
// a shot is trimmed to the song's bar, and the lanes fold into one. Checked step by step and recorded as a video
// (LUMINA_FILM=path.webm; else not kept). The planner is a stand-in (ask-eval's own lands in window.LuminaVideoAsk).
// Bounded (LUMINA_WEB_LIMIT, 180 s).
//   node Tests/web/skim-timeline-film.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-timeline-film', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-film-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot'), vid = path.join(T, 'video');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
['ELK1', 'ELK2', 'RIVR1', 'RIVR2', 'CAMP1'].forEach((n, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=5', '-vf', 'hue=h=' + (i + 1) * 60,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, n + '.MP4')]));
// two songs of clicks: A at 120 bpm, B at 100 bpm (a bar every 2.4 s)
const song = (name, per) => { const f = path.join(T, name + '.wav'); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc='if(lt(mod(t,${per}),0.03),0.8*sin(2*PI*1000*t),0)':s=22050:d=24`, f]); return f; };
const songA = song('song-a', 0.5), songB = song('song-b', 0.6);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}, recordVideo:process.env.LUMINA_FILM ? {dir:vid, size:{width:1440, height:900}} : undefined});
await ctx.addInitScript(() => {
  const P = {'the elk shots, then the river at golden hour':{v:1, do:[{op:'add', on:{match:'elk'}}, {op:'add', on:{and:[{match:'river'}, {light:'golden'}]}}]}};
  window.LuminaVideoAsk = {plan:q => P[String(q).toLowerCase().trim()] || null}; window.__ids = {};
  const word = on => on && (on.match || (on.and || []).map(x => x.match).find(Boolean));
  window.lumina = {video:{moments:on => Promise.resolve((window.__ids[word(on)] || []).map(id => ({id, a:0.5, b:3})))}};
});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(200);
const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
await p.evaluate(F => { const by = w => F.filter(c => c.name.toLowerCase().startsWith(w)).map(c => c.id); window.__ids = {elk:by('elk'), river:by('rivr')}; }, F);
{ const R = {}; F.filter(c => /^CAMP/.test(c.name)).forEach(c => { R[c.id] = [[0, 2.5, 'keep']]; }); await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(1200);
const S = () => p.evaluate(() => window.luminaCanvas.state()), band = () => p.evaluate(() => window.luminaSkimDebug('band'));
const names = s => s.lanes.map(l => l.name + (l.song ? '(' + l.song + ')' : '')).join(' ');
const typeSlow = async q => { for (const ch of q) { await p.keyboard.type(ch); await p.waitForTimeout(18); } };

// 1. the ask puts clips into a lane
await p.keyboard.press('/'); await typeSlow('the elk shots, then the river at golden hour'); await p.waitForTimeout(400);
await p.keyboard.press('Enter'); await p.waitForTimeout(1500); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
await p.evaluate(() => document.activeElement && document.activeElement.blur());
let s = await S(); ok(names(s) === 'Picks A' && s.lanes[1].n === 5, '1. the ask: lane A with the camp, the elk and the river shots (' + names(s) + ', ' + s.lanes[1].n + ' shots)');
// 2. song A on lane A, then ⌘D
await p.setInputFiles('[data-lumina="reel-music-input"]', songA); await p.waitForTimeout(1500);
await p.keyboard.press('Meta+d'); await p.waitForTimeout(1200); s = await S();
ok(names(s) === 'Picks A(song-a) B(song-a)' && s.on === 2, '2. ⌘D: B, a copy of A with its song (' + names(s) + ')');
// 3. swap the song on B
await p.setInputFiles('[data-lumina="reel-music-input"]', songB); await p.waitForTimeout(1800); s = await S();
ok(names(s) === 'Picks A(song-a) B(song-b)', '3. B gets song B, A keeps song A (' + names(s) + ')');
// 4. trim to the bar: the out edge of B's first elk shot dragged to song B's bar near it
let B = await band(); const bar = B.bars.find(t => t > 3 && t < 6), sh = B.S[1], x = t => B.box.x + t / B.L * B.box.w, y = B.box.y + B.lay.L[B.lane].y + B.lay.L[B.lane].h / 2;
ok(bar != null && sh, '4a. song B has bars (' + B.bars.slice(0, 4).map(t => t.toFixed(2)).join(', ') + ' …)');
if (bar != null && sh) {
  const end = sh.at + sh.len; await p.mouse.move(x(end) - 6, y); await p.waitForTimeout(300); await p.mouse.down();
  for (let k = 1; k <= 20; k++) { await p.mouse.move(x(end) - 6 + (x(bar) + 3 - (x(end) - 6)) * k / 20, y); await p.waitForTimeout(40); }
  await p.waitForTimeout(500); await p.mouse.up(); await p.waitForTimeout(900);
  B = await band(); const e2 = B.S[1].at + B.S[1].len;
  ok(Math.abs(e2 - bar) < 0.02, '4b. the shot ends on the bar (' + e2.toFixed(3) + ' s, bar ' + bar.toFixed(3) + ' s)');
}
// 5. fold into B
await p.click('[data-lumina="reel-fold"]'); await p.waitForTimeout(1200); s = await S();
ok(names(s) === 'Picks B(song-b)' && s.on === 1, '5. folded into B: one cut (' + names(s) + ')');
await p.keyboard.press('Home'); await p.keyboard.press(' '); await p.waitForTimeout(3000); await p.keyboard.press(' ');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
const vp = p.video(); await ctx.close(); await b.close();
if (process.env.LUMINA_FILM && vp) { fs.copyFileSync(await vp.path(), process.env.LUMINA_FILM); console.log('film: ' + process.env.LUMINA_FILM); }
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
