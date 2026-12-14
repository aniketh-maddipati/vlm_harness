// The Viewer plays as YouTube does (charter 2026-12-06, the owner's): the web preview in headless Chromium over 12 s clips
// made here with ffmpeg. Bounded (LUMINA_WEB_LIMIT, 240 s).
//   keys   Space plays and pauses (it stays in the Viewer); J 5 s back, L 5 s on, paused or playing (playing goes on
//          playing); L held plays at 2× while held, back to 1× on release and paused again if it was paused; 0–9 go to
//          0–90 % of the clip; , and . do nothing (no second way); ← → the clip before and after, ⇧→ one frame.
//   bar    a thin line of how far it has played, always there; the rest shows on a pointer move and while paused and
//          fades out 2 s after the pointer stops while playing (not with the pointer on it); a click on the time shows
//          the time left; the speed chip 1 → 1.5 → 2 → 0.5×, ⇧-click back, L held 2× then back to the chip's; volume
//          through a gain node (squared), mute; a click on the picture plays / pauses, a double-click goes back; full screen.
//   peek   hover on the bar: the frame there from the clip's strip, no seek; a drag seeks once on release (playing goes on
//          playing); without a strip the clip's own frames, and a drag seeks with the hand.
//   resume each clip opens again where it was left (not in its first or last second), kept with the session.
//   node Tests/web/skim-viewer-play-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-viewer-play-browser', 240);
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
// every seek the page makes on a <video> is counted (the hover over the bar must make none)
await p.addInitScript(() => { const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime'); window.__seeks = 0;
  Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {configurable:true, get() { return d.get.call(this); }, set(x) { window.__seeks++; d.set.call(this, x); }}); });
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
const clip = () => p.evaluate(() => window.luminaSkimDebug('viewer').cur);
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


// the bar: a thin line of how far it has played, always there; the rest shows on a pointer move and while paused, and
// fades out 2 s after the pointer stops while it plays (opacity only), unless the pointer is on the bar
const bar = () => p.evaluate(() => { const b = document.querySelector('[data-lumina="viewer-bar"]'), g = document.querySelector('[data-lumina="scrub-progress"]'), m = g && new DOMMatrixReadOnly(getComputedStyle(g).transform);
  return {op:b ? +getComputedStyle(b).opacity : null, line:m ? m.a : null, hid:window.luminaSkimDebug('viewer').barHid, tm:(document.querySelector('[data-lumina="viewer-time"]') || {}).textContent || ''}; });
const dbg = () => p.evaluate(() => window.luminaSkimDebug('viewer'));
const box = sel => p.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return {x:r.x + r.width / 2, y:r.y + r.height / 2, w:r.width, h:r.height}; }, sel);
await p.keyboard.press('0'); await settled();
let B = await bar(); ok(B.op === 1 && !B.hid, 'paused: the bar shows');
await p.mouse.move(700, 300); await p.keyboard.press('Space'); await wait(2700); B = await bar();
ok(B.hid && B.op === 0, 'playing, the pointer still 2 s: the bar fades out: ' + JSON.stringify(B));
ok(B.line > 0.05, 'and the line of how far it has played stays: ' + B.line);
const L1 = B.line; await wait(400); B = await bar(); ok(B.line > L1, 'the line moves on: ' + L1 + ' → ' + B.line);
await p.mouse.move(720, 320); await wait(300); B = await bar(); ok(!B.hid && B.op === 1, 'a pointer move brings it back');
const sb = await box('[data-lumina="viewer-bar"]'); await p.mouse.move(sb.x, sb.y); await wait(2600); B = await bar(); ok(!B.hid, 'the pointer on the bar keeps it');
await p.keyboard.press('Space'); await wait(200); B = await bar(); ok(!B.hid && B.op === 1, 'paused: it shows');
// time: how far in, or how much is left
const tm0 = B.tm; await p.click('[data-lumina="viewer-time"]'); await wait(150); B = await bar();
ok(/ \/ /.test(tm0) && /^−/.test(B.tm), 'a click on the time shows the time left: ' + tm0 + ' → ' + B.tm);
await p.click('[data-lumina="viewer-time"]'); await wait(150); ok(/ \/ /.test((await bar()).tm), 'and again the time in');
// speed: 1 → 1.5 → 2 → 0.5 → 1, ⇧-click back; L held is 2× and lets go to the chip's speed
const spd = () => p.evaluate(() => document.querySelector('[data-lumina="viewer-speed"]').textContent.trim());
const seen = [await spd()]; for (let k = 0; k < 4; k++) { await p.click('[data-lumina="viewer-speed"]'); await wait(80); seen.push(await spd()); }
ok(seen.join(' ') === '1× 1.5× 2× 0.5× 1×', 'the speed chip goes round: ' + seen.join(' '));
await p.click('[data-lumina="viewer-speed"]', {modifiers:['Shift']}); await wait(80); ok(await spd() === '0.5×', '⇧-click goes back: ' + await spd());
await p.click('[data-lumina="viewer-speed"]'); await p.click('[data-lumina="viewer-speed"]'); await wait(80);
await p.keyboard.press('Space'); await wait(400); v = await vid(); ok(v.r === 1.5 && !v.paused && await spd() === '1.5×', 'plays at the chip’s 1.5×: ' + JSON.stringify([v, await spd(), await dbg()]));
await p.keyboard.down('l'); await wait(500); const q1 = await vid(); await p.keyboard.up('l'); await wait(150); const q2 = await vid();
ok(q1.r === 2 && q2.r === 1.5 && !q2.paused, 'L held 2×, let go back to 1.5×: ' + JSON.stringify([q1, q2]));
await p.keyboard.press('Space'); await wait(100); await p.click('[data-lumina="viewer-speed"]', {modifiers:['Shift']}); await wait(80); ok(await spd() === '1×', 'back to 1×');
// sound: the level through a gain node, squared; mute and back
await p.evaluate(() => { const r = document.querySelector('[data-lumina="viewer-volume"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '50'); r.dispatchEvent(new Event('input', {bubbles:true})); });
await wait(80); let D = await dbg(); ok(D.vol === 0.5 && Math.abs(D.gain - 0.25) < 1e-6 && !D.mute, 'volume 50: level 0.5, gain 0.25: ' + JSON.stringify(D));
await p.click('[data-lumina="viewer-mute"]'); await wait(80); D = await dbg();
ok(D.mute && D.gain === 0 && await p.getAttribute('[data-lumina="viewer-mute"]', 'aria-pressed') === 'true', 'mute: gain 0, the button says so');
await p.click('[data-lumina="viewer-mute"]'); await wait(80); D = await dbg(); ok(!D.mute && Math.abs(D.gain - 0.25) < 1e-6, 'unmute: back to 0.25');
// a click on the picture plays and pauses; a click on the bar's buttons does not
const pic = await box('[data-pic][data-clip="' + await clip() + '"] > div'); await p.mouse.click(pic.x, pic.y - pic.h * 0.2); await wait(400);
ok(!(await vid()).paused, 'a click on the picture plays');
await p.mouse.click(pic.x, pic.y - pic.h * 0.2); await wait(200); ok((await vid()).paused, 'a click on the picture again pauses');
await p.click('[data-lumina="viewer-time"]'); await wait(200); ok((await vid()).paused, 'a click on the time does not play'); await p.click('[data-lumina="viewer-time"]');
// full screen: the clip and its bar
if (await p.$('[data-lumina="viewer-full"]')) {
  await p.click('[data-lumina="viewer-full"]'); await wait(500);
  const fs = await p.evaluate(() => { const e = document.fullscreenElement; return e ? e.getAttribute('data-clip') : null; });
  ok(!!fs, 'full screen: the clip and its bar (' + fs + ')');
  await p.click('[data-lumina="viewer-full"]'); await wait(500); ok(!(await p.evaluate(() => !!document.fullscreenElement)), 'and back');
} else ok(true, 'full screen: not offered here (no fullscreenEnabled)');
// hover on the bar: that moment's frame above the pointer, from the clip's strip (c.story), with no seek; a drag shows the
// strip's frames and seeks once, on release; playing, a click on the bar goes on playing from there
const strip = await p.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 640; cv.height = 270; const g = cv.getContext('2d');
  for (let i = 0; i < 12; i++) { g.fillStyle = 'hsl(' + i * 30 + ',70%,50%)'; g.fillRect(i % 4 * 160, Math.floor(i / 4) * 90, 160, 90); }
  return {src:cv.toDataURL('image/png'), cols:4, rows:3, n:12, tw:160, th:90, dt:1}; });
await p.evaluate(s => window.luminaSkimDebug('story', {story:s}), strip);
const band = () => p.evaluate(() => { const e = [...document.querySelectorAll('[data-lumina="scrub"]')].find(x => x.getBoundingClientRect().width > 0 && getComputedStyle(x).visibility !== 'hidden');
  const r = e.getBoundingClientRect(); return {x:r.x, y:r.y + r.height / 2, w:r.width}; });
const peek = () => p.evaluate(() => new Promise(res => requestAnimationFrame(() => { const e = document.querySelector('[data-lumina="scrub-peek"]'), d = window.luminaSkimDebug('story');
  res({k:d.peek, on:d.on, show:!!e && getComputedStyle(e).display !== 'none' && +getComputedStyle(e.parentElement).opacity > 0, pos:e && e.style.backgroundPosition, seeks:window.__seeks}); })));
await p.keyboard.press('0'); await settled(); let sb2 = await band(), s0k = await p.evaluate(() => window.__seeks), t0 = (await vid()).t;
await p.mouse.move(sb2.x + sb2.w * 0.25, sb2.y); let P = await peek();
ok(P.on && P.show && P.k === 's3' && P.pos === '-480px 0px', 'hover at 25 %: the strip\'s frame for 3 s above the pointer, drawn on the next frame: ' + JSON.stringify(P));
await p.mouse.move(sb2.x + sb2.w * 0.6, sb2.y); P = await peek(); await wait(200);
ok(P.k === 's7' && P.seeks === s0k && near((await vid()).t, t0, 0.01), 'moved on: frame 7, and no seek while hovering (' + (P.seeks - s0k) + ' seeks)');
await p.mouse.down(); for (let k = 1; k <= 8; k++) await p.mouse.move(sb2.x + sb2.w * (0.6 + k * 0.02), sb2.y); P = await peek(); await wait(200);
ok(P.k === 's9' && P.seeks === s0k && near((await vid()).t, t0, 0.01), 'dragging: the strip\'s frames, the picture waits (' + (P.seeks - s0k) + ' seeks): ' + P.k);
await p.mouse.up(); v = await settled(); ok(v.paused && near(v.t, 0.76 * 12, 0.1), 'let go: one seek there, still paused: ' + r2(v.t));
await p.mouse.move(sb2.x + sb2.w * 0.5, sb2.y - 200); P = await peek(); ok(!P.show, 'off the bar: no frame above it');
await p.keyboard.press('Space'); await wait(300); await p.mouse.click(sb2.x + sb2.w * 0.25, sb2.y); await wait(400); v = await vid();
ok(!v.paused && v.t > 3 && v.t < 4, 'playing, a click on the bar goes on playing from there: ' + r2(v.t));
// every click lands: a frame from before the jump that arrives after it must not take the clip back (I111: about one click in
// five did). Here the last frame always arrives once more, late, while the clip is still seeking
await p.evaluate(() => { const P = HTMLVideoElement.prototype, R = P.requestVideoFrameCallback; let last = null;
  P.requestVideoFrameCallback = function (cb) { return R.call(this, (n, m) => { last = {cb, t:m.mediaTime}; cb(n, m); }); };
  const late = e => { if (last && e.target.seeking) last.cb(performance.now(), {mediaTime:last.t}); };
  document.addEventListener('seeking', late, true); window.__lateOff = () => { P.requestVideoFrameCallback = R; document.removeEventListener('seeking', late, true); }; });
const back = []; for (let k = 0; k < 16; k++) { const f = k % 2 ? 0.25 : 0.6; await p.mouse.click(sb2.x + sb2.w * f, sb2.y); await wait(230 + k * 9); const t = (await vid()).t; if (!(t > f * 12 - 0.05 && t < f * 12 + 0.9)) back.push(r2(f * 12) + ' → ' + r2(t)); }
await p.evaluate(() => window.__lateOff());
ok(!back.length, 'sixteen clicks on the bar while playing, each goes on from there' + (back.length ? ': not ' + back.join(', ') : ''));
await p.mouse.move(sb2.x + sb2.w * 0.5, sb2.y); await p.mouse.down(); await p.mouse.move(sb2.x + sb2.w * 0.7, sb2.y, {steps:4}); await wait(150); const vd = await vid();
await p.mouse.up(); await wait(400); v = await vid(); ok(vd.paused && !v.paused && v.t > 8.4 && v.t < 9.4, 'playing, a drag holds the picture and plays on from where it lets go: ' + r2(v.t));
await p.keyboard.press('Space'); await wait(150);
// no strip yet: the hover shows the nearest of the clip's own frames, a drag seeks as the hand moves (as before)
await p.evaluate(() => window.luminaSkimDebug('story', {story:null})); sb2 = await band();
await p.mouse.move(sb2.x + sb2.w * 0.3, sb2.y); P = await peek(); ok(!P.on && (P.k == null || /^f[0-7]$/.test(P.k)), 'no strip: the nearest of the clip\'s frames: ' + P.k);
const s1k = await p.evaluate(() => window.__seeks); await p.mouse.down(); for (let k = 1; k <= 6; k++) { await p.mouse.move(sb2.x + sb2.w * (0.3 + k * 0.05), sb2.y); await wait(40); }
await wait(200); const vs = await vid(); await p.mouse.up(); ok(vs.paused && vs.t > 5 && (await p.evaluate(() => window.__seeks)) > s1k, 'no strip: a drag moves the picture with the hand: ' + r2(vs.t));
await p.evaluate(s => window.luminaSkimDebug('story', {story:s}), strip);
// the heat line: with only a strip, how much each frame differs from the one before; with the analysis's series, the
// largest of them at each time, drawn as a low area along the ruler
const heatSig = async () => { for (let k = 0; k < 20; k++) { const d = await p.evaluate(() => window.luminaSkimDebug('story')); if (d.heat) return d.heat; await wait(100); } return null; };
ok(await heatSig() === 's11', 'heat from the strip: 11 differences between 12 frames');
await p.evaluate(() => window.luminaSkimDebug('story', {heat:{motion:[{t:0, v:0}, {t:6, v:1}, {t:12, v:0}], sound:[{t:0, v:0.3}, {t:12, v:0.3}]}}));
const hs = await heatSig(), hx = await p.evaluate(() => { const cv = [...document.querySelectorAll('[data-lumina="scrub-band"]')].find(x => x.getBoundingClientRect().width > 0), g = cv.getContext('2d'), dpr = cv.width / cv.clientWidth;
  const a = f => { let m = 0; for (let y = 5; y < 15; y++) if (g.getImageData(Math.round(cv.width * f) + 1, Math.round(y * dpr), 1, 1).data[3] > 0) m++; return m; }; return {mid:a(0.5), edge:a(0.02)}; });
ok(hs === 'h200' && hx.mid > hx.edge && hx.edge > 0, 'heat from the analysis: the largest series at each time, high in the middle: ' + JSON.stringify({hs, ...hx}));
await p.evaluate(() => window.luminaSkimDebug('story', {heat:null}));
// each clip opens again where it was left: another clip and back, the grid and back; kept with the session
await p.keyboard.press('5'); await settled(); const rc = await clip(); await p.keyboard.press('ArrowRight'); await wait(900);
await p.keyboard.press('ArrowLeft'); await wait(900); v = await settled(); ok(await clip() === rc && near(v.t, 6, 0.1), 'another clip and back: where it was left (6 s): ' + r2(v.t));
await p.keyboard.press('9'); await settled(); await p.keyboard.press('ArrowRight'); await wait(900); v = await settled(); ok(v.t < 1, 'a clip not seen yet opens at its start: ' + r2(v.t));
await p.keyboard.press('ArrowLeft'); await wait(900); v = await settled(); ok(near(v.t, 10.8, 0.1), 'left at 90 %: back at 10.8 s: ' + r2(v.t));
await p.keyboard.press('ArrowRight'); await wait(600); await p.keyboard.press('ArrowLeft'); await wait(900); await p.keyboard.press('Escape'); await wait(700); const inGrid = !(await viewer());
await p.keyboard.press('Space'); await wait(1200); v = await settled(); ok(inGrid && await clip() === rc && near(v.t, 10.8, 0.1), 'the grid and back: where it was left: ' + r2(v.t));
const kept = await p.evaluate(() => JSON.parse(window.luminaSkimKeep.take() || 'null'));
ok(kept && kept.at && Object.values(kept.at).some(t => Math.abs(t - 10.8) < 0.1), 'the times go with the session, by clip: ' + JSON.stringify(kept && kept.at));
// a double-click on the picture goes back to the grid
await p.mouse.dblclick(pic.x, pic.y - pic.h * 0.2); await wait(700); ok(!(await viewer()), 'a double-click on the picture goes back to the grid');
ok(!errs.length, 'no page errors ' + errs.slice(0, 2).join(' | '));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
