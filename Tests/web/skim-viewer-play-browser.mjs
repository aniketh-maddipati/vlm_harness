// The Viewer plays as YouTube does (charter 2026-12-06, the owner's): the web preview in headless Chromium over 12 s clips
// made here with ffmpeg. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   keys   Space plays and pauses (it stays in the Viewer); J 5 s back, L 5 s on, paused or playing (playing goes on
//          playing); L held plays at 2× while held, back to 1× on release and paused again if it was paused; 0–9 go to
//          0–90 % of the clip; , and . do nothing (no second way); ← → the clip before and after, ⇧→ one frame.
//   node Tests/web/skim-viewer-play-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-viewer-play-browser', 180);
const DUR = 12, FPS = 24;
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-vplay-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 3; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=480x270:rate=${FPS}:duration=${DUR}`, '-vf', 'hue=h=' + i * 41,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '200k', path.join(dir, 'C000' + i + '.webm')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = [];
p.on('pageerror', e => errs.push(String(e)));
const wait = ms => p.waitForTimeout(ms);
await p.goto('file://' + page); await wait(800);
await p.setInputFiles('input[type=file][webkitdirectory]', dir);
for (let k = 0; k < 60; k++) { await wait(300); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await wait(300);
await p.mouse.click(5, 450); await wait(200);

const viewer = () => p.$('[data-screen-label="Clip"]').then(Boolean);
const vid = () => p.evaluate(() => { const v = document.querySelector('[data-lumina="clip-row"] video'); return v ? {t:v.currentTime, paused:v.paused, r:v.playbackRate, src:v.currentSrc} : null; });
const near = (a, b, tol = 0.15) => a != null && Math.abs(a - b) <= tol;
// the video settled (a paused seek lands once the page has drawn it)
const settled = async () => { let v = await vid(); for (let k = 0; k < 20; k++) { await wait(100); const w = await vid(); if (w && v && Math.abs(w.t - v.t) < 0.01) return w; v = w; } return v; };
const r2 = x => x == null ? x : Math.round(x * 100) / 100;
const clip = () => p.evaluate(() => { const e = document.querySelector('[data-pic]'); return e && e.getAttribute('data-clip'); });
let v;

// Space right as the Viewer opens (before its video can play): it plays as soon as it can
await p.dblclick('[data-gi="0"]'); await p.keyboard.press('Space'); await wait(1500);
v = await vid(); ok(await viewer() && v && !v.paused, 'Space as the Viewer opens plays once the video can: ' + JSON.stringify(v && {t:r2(v.t), paused:v.paused}));
await p.keyboard.press('Space'); await settled();

// Space
await p.keyboard.press('Space'); await wait(600);
v = await vid(); ok(await viewer() && v && !v.paused, 'Space plays, in the Viewer: ' + JSON.stringify(v && {t:r2(v.t), paused:v.paused}));
await p.keyboard.press('Space'); await wait(200);
v = await vid(); ok(await viewer() && v && v.paused, 'Space again pauses, in the Viewer');

// 0–9
for (const [d, want] of [['5', 6], ['0', 0], ['9', 10.8], ['2', 2.4]]) {
  await p.keyboard.press(d); v = await settled();
  ok(v && v.paused && near(v.t, want), `${d} goes to ${d}0 % (${want} s), paused: ${r2(v && v.t)}`);
}

// J and L, paused
await p.keyboard.press('5'); await settled();
await p.keyboard.press('l'); v = await settled(); ok(v && v.paused && near(v.t, 11), 'L: 5 s on, still paused: ' + r2(v && v.t));
await p.keyboard.press('j'); v = await settled(); ok(v && v.paused && near(v.t, 6), 'J: 5 s back: ' + r2(v && v.t));
await p.keyboard.press('j'); v = await settled(); ok(v && v.paused && near(v.t, 1), 'J again: 1 s: ' + r2(v && v.t));
await p.keyboard.press('j'); v = await settled(); ok(v && near(v.t, 0), 'J past the start stops at 0: ' + r2(v && v.t));

// , and . do nothing
await p.keyboard.press('4'); const v4 = await settled();
await p.keyboard.press(','); await p.keyboard.press('.'); v = await settled();
ok(near(v.t, v4.t, 0.01) && v.paused, ', and . do nothing: ' + r2(v4.t) + ' → ' + r2(v.t));

// J, L and 0–9 while playing: a jump, and it goes on playing
await p.keyboard.press('Space'); await wait(400);
const a0 = await vid(); await p.keyboard.press('l'); await wait(250); const a1 = await vid();
ok(a1 && !a1.paused && a1.t > a0.t + 4.5 && a1.t < a0.t + 5.8, 'L while playing: 5 s on, still playing: ' + r2(a0.t) + ' → ' + r2(a1.t));
await p.keyboard.press('j'); await wait(250); const a2 = await vid();
ok(a2 && !a2.paused && a2.t < a1.t - 4.2, 'J while playing: 5 s back, still playing: ' + r2(a1.t) + ' → ' + r2(a2.t));
await p.keyboard.press('1'); await wait(250); const a3 = await vid();
ok(a3 && !a3.paused && a3.t >= 1.15 && a3.t < 1.8, '1 while playing: 10 %, still playing: ' + r2(a3.t));

// L held: 2× while held, back to 1× on release; playing stays playing
await p.keyboard.down('l'); await wait(600); const h1 = await vid(); await wait(400); const h2 = await vid();
ok(h1 && h1.r === 2 && !h1.paused && h2.t - h1.t > 0.6, 'L held while playing: 2× (' + r2(h2.t - h1.t) + ' s in 0.4 s)');
await p.keyboard.up('l'); await wait(200); const h3 = await vid();
ok(h3 && h3.r === 1 && !h3.paused && h3.t < h2.t + 1.5, 'let go: 1×, still playing, no 5 s jump: ' + r2(h2.t) + ' → ' + r2(h3.t));
// paused: 2× while held, paused again on release
await p.keyboard.press('Space'); await p.keyboard.press('2'); await settled();
await p.keyboard.down('l'); await wait(700); const g1 = await vid();
ok(g1 && g1.r === 2 && !g1.paused, 'L held while paused: plays at 2×');
await p.keyboard.up('l'); await wait(250); const g2 = await vid();
ok(g2 && g2.r === 1 && g2.paused, 'let go: 1×, paused again');

// ← → the clip before and after; ⇧→ one frame
await p.keyboard.press('5'); const f0 = await settled();
await p.keyboard.press('Shift+ArrowRight'); const f1 = await settled();
ok(near(f1.t - f0.t, 1 / FPS, 0.02), '⇧→ one frame: ' + r2(f0.t) + ' → ' + Math.round(f1.t * 1000) / 1000);
const s0 = await clip(); await p.keyboard.press('ArrowRight'); await wait(900);
const s1 = await clip(); ok(await viewer() && s1 && s1 !== s0, '→ the next clip, in the Viewer: ' + s0 + ' → ' + s1);
await p.keyboard.press('ArrowLeft'); await wait(900); ok(await clip() === s0, '← back to the clip before');

ok(!errs.length, 'no page errors ' + errs.slice(0, 2).join(' | '));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
