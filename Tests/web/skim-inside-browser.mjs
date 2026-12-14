// Inside the shape in the Skim Viewer: the web preview build in headless Chromium over clips made here with ffmpeg, with
// stand-ins for the app's lumina.video.masks, .follow, .followEnd and .matte that answer a disc in the middle of the frame.
// Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. With no shape followed the Color card has no "Inside" tab; once the shape is followed it has one (inside the shape).
//   2. Exposure up on "Inside" (the grade panel's slider) grades the real picture inside the disc, and leaves the corner as shot;
//      the layer is kept with the looks, with the shape followed.
//   3. "This shot" is still the whole clip's look: a move there brightens the corner too.
//
//   node Tests/web/skim-inside-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-inside-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-inside-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
// a flat mid-grey clip: the grade reads as a change of brightness alone
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x606060:size=640x360:rate=24:duration=2', '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C0001.MP4')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const disc = (cx, cy, r) => [Array.from({length:24}, (_, i) => [cx + r * Math.cos(i / 24 * 2 * Math.PI) * 9 / 16, cy + r * Math.sin(i / 24 * 2 * Math.PI)])];
const SHAPES = [{id:'subject', kind:'subject', score:0.9, area:0.1, box:[0.4, 0.3, 0.2, 0.4], outline:disc(0.5, 0.5, 0.2)},
  {id:'background', kind:'background', score:1, area:0.9, box:[0, 0, 1, 1], outline:[[[0, 0], [1, 0], [1, 1], [0, 1]], disc(0.5, 0.5, 0.2)[0].slice().reverse()]}];

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:900}}), errs = [];
await ctx.addInitScript(() => { try { localStorage.setItem('lumina-skimrail', 'more'); } catch (x) {} });   // the rail's More open (2026-12-06): these checks use what it holds
await ctx.addInitScript(shapes => {
  const later = v => new Promise(r => setTimeout(() => r(v), 5));
  window.lumina = {video:{
    masks:frame => later(/^\/9j\//.test(frame) ? shapes : null),
    follow:(id, frame) => later(/^\/9j\//.test(frame) ? {box:shapes[0].box, held:true, shape:shapes[0]} : null),
    followEnd:() => later(true),
    matte:() => later({ok:false}),
  }};
}, SHAPES);
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page + '?stacks=0'); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(800);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1200);

const say = () => p.evaluate(() => { const s = document.querySelector('[data-lumina="outline-say"]'); if (s && s.getAttribute('title') === 'Details') s.click(); return document.querySelector('[data-lumina="viewer-selections"]')?.innerText || ''; });   // the sentence, and the details under it (opened once)
const tabs = () => p.$$eval('[data-lkto]', b => b.map(x => x.innerText.trim()));
// Exposure typed into the grade panel's slider (Edit v23's: click the value, type, ⏎)
const typeEv = async v => { await p.click('[data-slider="ev"] [data-lumina="slider-value"]'); await p.waitForTimeout(150); await p.keyboard.press('Meta+a'); await p.keyboard.type(v); await p.keyboard.press('Enter'); await p.waitForTimeout(600); };
const lookOn = () => p.evaluate(() => document.querySelector('[data-lumina="viewer-look"]')?.dataset.look || '');
// Mean brightness of two boxes of the picture as composited (a screenshot, decoded in the page): the middle of the disc and
// the top-left corner, without what floats over it: the EV badge, and the "1 clip ready" note, which leaves by itself after a few
// seconds (caught by some of the shots and not others, it read as a corner 4 brighter: red or green by luck since 2026-12-08).
const means = async () => {
  await p.evaluate(() => [...document.querySelectorAll('[data-lumina="ev-badge"]'), ...[...document.querySelectorAll('[data-lumina="load-status"]')].map(e => e.parentElement)].forEach(b => { b.dataset.hid = '1'; b.style.visibility = 'hidden'; }));
  const el = await p.$('[data-lumina="clip-row"] [data-pic="1"] > div'); const png = (await el.screenshot()).toString('base64');
  await p.evaluate(() => document.querySelectorAll('[data-hid]').forEach(b => { delete b.dataset.hid; b.style.visibility = ''; }));
  return p.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = 64; c.height = 36;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data;
    const box = (x0, y0, x1, y1) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * 64 + x) * 4; s += d[i] + d[i + 1] + d[i + 2]; n++; } return s / n / 3; };
    return {mid:box(29, 15, 35, 21), corner:box(2, 2, 8, 8)}; }, png);
};

ok(!(await tabs()).includes('Inside the shape'), 'no shape followed: no Inside tab: ' + (await tabs()).join(' · '));
await p.click('[data-lumina="tab-outline"]');
for (let k = 0; k < 20 && !(await p.$('[data-ol="subject"]')); k++) await p.waitForTimeout(250);
await p.click('[data-ol="subject"]'); await p.waitForTimeout(300);   // followed by itself a moment later
for (let k = 0; k < 120 && !/ followed/.test(await say()); k++) await p.waitForTimeout(250);
ok(/Subject followed/.test(await say()), 'the shape is followed: ' + JSON.stringify(await say()));
await p.click('[data-lumina="tab-color"]'); await p.waitForTimeout(250);   // Outline's rail holds the shapes (I053): Color shows Applies to
ok(/^This shot · Range · All shots · Inside$/.test((await tabs()).join(' · ')), 'followed: the inside tab, in the page\'s words: ' + (await tabs()).join(' · '));
const m0 = await means();
await p.click('[data-lkto="in"]'); await p.waitForTimeout(250);
ok(await p.$eval('[data-lkto="in"]', b => b.getAttribute('aria-checked')) === 'true', 'Inside is chosen');
// what "as shot" is measured against: the grade canvas itself at a hair of exposure. The <video>'s own pixels are no yardstick: on one
// clip their corner reads 90.8 in one run and 107.0 in the next, while the canvas reads the same every time (I107)
await typeEv('0.05'); const mc = await means();
await typeEv('1.8');
const hs = await p.evaluate(() => document.querySelector('[data-lumina="look-say"]')?.innerText || '');
ok(/^Exposure \+1\.80$/.test(hs), 'Exposure +1.80 inside: ' + JSON.stringify(hs));
ok(await lookOn() === 'on', 'the grade canvas is on the picture: ' + await lookOn());
const m1 = await means();
ok(m1.mid > m0.mid + 25, 'the middle of the disc is brighter: ' + m0.mid.toFixed(1) + ' → ' + m1.mid.toFixed(1));
// the corner does not move as the inside goes up, and only the disc does
ok(Math.abs(m1.corner - mc.corner) <= 1.5 && m1.mid - m1.corner > mc.mid - mc.corner + 25, 'the corner is as shot: ' + mc.corner.toFixed(1) + ' → ' + m1.corner.toFixed(1));
const kept = await p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.indexOf('lumina-skim:looks:') === 0) return localStorage.getItem(k); } return ''; });
ok(/"@in:[^"]+":\{[^}]*"ev":1\.\d+/.test(kept) && /"@shape:[^"]+":\{"kind":"subject","box":\[0\.4,0\.3,0\.2,0\.4\]/.test(kept), 'the inside layer and its shape are kept with the looks: ' + kept.slice(0, 200));
await p.click('[data-lkto="clip"]'); await p.waitForTimeout(250);
await typeEv('1.4');
const m2 = await means();
ok(m2.corner > m0.corner + 15, 'This shot brightens the corner too: ' + m0.corner.toFixed(1) + ' → ' + m2.corner.toFixed(1));
ok(m2.mid >= m1.mid - 2, 'and the disc keeps its own lift on top: ' + m1.mid.toFixed(1) + ' → ' + m2.mid.toFixed(1));
await p.screenshot({path:path.join(T, 'inside.png')});
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
console.log('screenshot ' + path.join(T, 'inside.png'));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
