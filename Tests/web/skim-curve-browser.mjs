// Skim's Curve (Edit v23's points, with its RGB · Red · Green · Blue): the web preview build in headless Chromium over a grey
// clip made here with ffmpeg. Bounded (LUMINA_WEB_LIMIT, 420 s).
//   1. The Curve card: four channels (RGB on), the two ends, the note that says how points work.
//   2. A click on the graph adds a point and the drag bends the curve (In / Out read while dragging); the look keeps the points
//      and what they do at ¼ ½ ¾ as the sliders; one ⌘Z takes the drag back.
//   3. Midtones on a drawn curve moves its point at ½ (no second curve).
//   4. Red: a point lifted on the red curve lifts red on the picture as the page's own maths says (lkPx), green and blue stay.
//   5. A point dragged off the graph is removed (⌘Z puts it back); a double-click removes one; an end moves up and down only.
//   6. All shots: the points go to the shared layer.
//
//   node Tests/web/skim-curve-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-curve-browser', 420);
const SRC = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html'), 'utf8');
const LK = new Function('class Component {\n' + SRC.slice(SRC.indexOf('// LOOK-BEGIN'), SRC.indexOf('// LOOK-END')) + '\n}\nreturn Component;')();
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-curve-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 2; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x808080:size=640x360:rate=24:duration=3',
  '-c:v', 'libvpx-vp9', '-b:v', '300k', '-pix_fmt', 'yuv420p', path.join(dir, 'C000' + i + '.MP4')]);

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:1000}}), errs = [];
await ctx.addInitScript(() => { try { localStorage.setItem('lumina-skimrail', 'more'); } catch (x) {} });   // the rail's More open (2026-12-06): these checks use what it holds
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); if (process.env.DBG) p.on('console', m => console.log('CON', m.text().slice(0, 300)));
ctx.setDefaultTimeout(90000); await p.goto('file://' + page, {timeout:120000}); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(800);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1200);

const say = () => p.evaluate(() => document.querySelector('[data-lumina="look-say"]')?.innerText || '');
const looks = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.indexOf('lumina-skim:looks:') === 0); try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (x) { return {}; } });
const own = async () => { const L = await looks(); return Object.entries(L).find(([k]) => k[0] !== '@')?.[1] || {}; };
const plot = async () => { const el = await p.$('[data-lumina="curve"] [data-plot]'); await el.scrollIntoViewIfNeeded(); return el.boundingBox(); };
const pts = () => p.$$eval('[data-lumina="curve-pt"]', E => E.map(e => { const r = e.getBoundingClientRect(); return {x:r.x + r.width / 2, y:r.y + r.height / 2}; }));
const at = (r, u, v) => [r.x + r.width * u, r.y + r.height * (1 - v)];
const settle = () => p.waitForTimeout(900);   // a gesture closes 700 ms after it rests
// drag from (u0, v0) on the graph to (u1, v1), with a look at the readout half way
const bend = async (u0, v0, u1, v1, read) => { const r = await plot(); const [x0, y0] = at(r, u0, v0), [x1, y1] = at(r, u1, v1); let t = '';
  await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 1; i <= 10; i++) { await p.mouse.move(x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10); if (i === 10 && read) t = await read(); }
  await p.mouse.up(); await p.waitForTimeout(250); return t; };
const readout = () => p.evaluate(() => [...document.querySelectorAll('[data-lumina="curve"] [data-plot] div')].map(d => d.innerText).find(t => /In \d+|Release/.test(t)) || '');
// the mean colour of the middle of the Viewer's picture, as drawn on screen
const mean = async () => { const c = await p.$eval('[data-lumina="viewer-look"]', c => { const r = c.getBoundingClientRect(); return {x:r.x + r.width * 0.35, y:r.y + r.height * 0.35, width:r.width * 0.3, height:r.height * 0.3}; });
  const png = await p.screenshot({clip:c});
  return p.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
    const x = cv.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, cv.width, cv.height).data; let R = 0, G = 0, B = 0, n = 0;
    for (let q = 0; q < d.length; q += 4) { R += d[q]; G += d[q + 1]; B += d[q + 2]; n++; } return [R / n / 255, G / n / 255, B / n / 255]; }, png.toString('base64')); };

// 1. the card
await p.click('[data-gssec="curve"]'); await p.waitForTimeout(300);
ok(!!(await p.$('[data-lumina="curve"]')), 'the Curve card');
const chs = await p.$$eval('[data-lumina="curve-ch"]', E => E.map(e => e.innerText.trim() + (e.getAttribute('aria-checked') === 'true' ? '*' : '')));
ok(chs.join(' · ') === 'RGB* · Red · Green · Blue', 'four channels, RGB first and on: ' + chs.join(' · '));
ok((await pts()).length === 2, 'a straight curve shows its two ends: ' + (await pts()).length);
ok(/Click the graph to add a point/.test(await p.$eval('[data-lumina="curve"]', e => e.innerText)), 'the card says how points work');
const names = await p.$$eval('[data-lumina="look-sliders"] [data-lumina="slider"]', r => r.map(x => x.getAttribute('aria-label')));
ok(names.join(' · ') === 'Dark tones · Midtones · Light tones', 'the sliders under it are Edit\'s: ' + names.join(' · '));
ok(await say() === 'as shot', 'as shot to start');

// 2. add and bend
const rd = await bend(0.5, 0.5, 0.5, 0.65, readout); await settle();
let L = await own();
ok(Array.isArray(L.curve) && L.curve.length === 3 && Math.abs(L.curve[1][0] - 0.5) < 0.02 && Math.abs(L.curve[1][1] - 0.65) < 0.02, 'a click adds a point and the drag lifts it: ' + JSON.stringify(L.curve));
ok(/^In 12[6-9] · Out 16[4-8]$/.test(rd), 'In / Out read while dragging: ' + JSON.stringify(rd));
ok(L.cMid >= 27 && L.cMid <= 33 && (await pts()).length === 3, 'the look keeps what it does at ½ as Midtones (' + L.cMid + '), three points on the graph');
ok(/Midtones \+\d+/.test(await say()) && await p.$eval('[data-lumina="viewer-look"]', c => c.dataset.look) === 'on', 'the picture is graded: ' + await say());
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
ok(await say() === 'as shot' && (await pts()).length === 2, 'one ⌘Z takes the whole drag back');

// 3. Midtones on a drawn curve
await bend(0.3, 0.3, 0.3, 0.38); await settle();
{ const r = await p.$('[data-slider="cMid"]'); await r.scrollIntoViewIfNeeded(); const bb = await r.boundingBox(), y = bb.y + bb.height / 2, x = bb.x + bb.width * 0.5;
  await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(x + 60 * i / 8, y); await p.mouse.up(); await settle(); }
L = await own();
ok(Array.isArray(L.curve) && L.curve.length === 4 && L.curve.some(q => q[0] === 0.5 && q[1] > 0.52) && L.curve.some(q => Math.abs(q[0] - 0.3) < 0.02), 'Midtones on a drawn curve moves its point at ½ and keeps the drawn one: ' + JSON.stringify(L.curve));
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
ok(await say() === 'as shot', 'two ⌘Z: as shot again');

// 4. red
const plain = await mean();
await p.click('[data-lumina="curve-ch"][data-ch="r"]'); await p.waitForTimeout(200);
ok(await p.$eval('[data-lumina="curve-ch"][data-ch="r"]', e => e.getAttribute('aria-checked')) === 'true', 'Red is the channel now');
await bend(0.5, 0.5, 0.5, 0.7); await settle();
L = await own();
ok(Array.isArray(L.curveR) && !L.curve && L.curveR.length === 3, 'the red curve is kept on its own: ' + JSON.stringify(L.curveR));
ok(/Red curve/.test(await say()), 'the look says so: ' + await say());
for (let k = 0; k < 20 && await p.$eval('[data-lumina="viewer-look"]', c => c.dataset.look) !== 'on'; k++) await p.waitForTimeout(200);
await p.waitForTimeout(400);
const red = await mean();
// The as-shot grey is the browser's own <video> path, which sits a little apart from the shader's (skim-tiles-gates reports it);
// the red curve leaves green and blue alone, so they are the shader's grey, and the page's own maths (its LOOK block, run here
// as skim-look.test does) says what red becomes from it.
const g = (red[1] + red[2]) / 2, ref = LK.lkPx([g, g, g], L);
console.log('info  grey as shot ' + plain.map(v => v.toFixed(3)).join(' ') + ' · through the red curve ' + red.map(v => v.toFixed(3)).join(' ') + ' · lkPx from its grey ' + ref.map(v => v.toFixed(3)).join(' '));
ok(Math.abs(red[1] - red[2]) < 0.01 && Math.abs(g - plain[1]) < 0.06 && red[0] - g > 0.12, 'red lifts on the picture, green and blue stay together');
ok(Math.abs(red[0] - ref[0]) < 0.025, 'red as the page\'s maths says: ' + red[0].toFixed(3) + ' vs ' + ref[0].toFixed(3));
ok(await p.$eval('[data-lumina="curve-ch"][data-ch="rgb"]', e => e.innerText.trim()) === 'RGB', 'RGB has no curve of its own');
await p.click('[data-lumina="curve-ch"][data-ch="rgb"]'); await p.waitForTimeout(200);
ok(await p.$eval('[data-lumina="curve-ch"][data-ch="r"]', e => e.innerText.trim()) === 'Red •', 'Red, not shown, says it has a curve');
await p.click('[data-lumina="curve-ch"][data-ch="r"]'); await p.waitForTimeout(200);

// 5. remove and ends
const P3 = await pts(), r5 = await plot();
// up 0.6 of the graph from 0.7: clear of the 1.2 where a point lets go (0.5 landed on it, to the sub-pixel)
const rd5 = await (async () => { await p.mouse.move(P3[1].x, P3[1].y); await p.mouse.down(); for (let i = 1; i <= 10; i++) await p.mouse.move(P3[1].x, P3[1].y - r5.height * 0.6 * i / 10); const t = await readout(); await p.mouse.up(); await p.waitForTimeout(250); return t; })();
await settle(); L = await own();
ok(rd5 === 'Release to remove the point' && !L.curveR && (await pts()).length === 2, 'dragged off the graph, the point goes (the curve straight, nothing kept): ' + JSON.stringify(rd5));
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); L = await own();
ok(Array.isArray(L.curveR) && L.curveR.length === 3, '⌘Z puts it back');
const P4 = await pts(); await p.mouse.dblclick(P4[1].x, P4[1].y); await settle(); L = await own();
ok(!L.curveR && (await pts()).length === 2, 'a double-click removes it');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
const P5 = await pts(); { const r = await plot(); await p.mouse.move(P5[0].x, P5[0].y); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(P5[0].x + r.width * 0.3 * i / 8, P5[0].y - r.height * 0.1 * i / 8); await p.mouse.up(); await settle(); }
L = await own();
ok(Array.isArray(L.curveR) && L.curveR[0][0] === 0 && L.curveR[0][1] > 0.06 && L.curveR[0][1] < 0.14, 'an end moves up, not along: ' + JSON.stringify(L.curveR && L.curveR[0]));

// 6. All shots
await p.click('[data-lkto="all"]'); await p.waitForTimeout(150);
await p.click('[data-lumina="curve-ch"][data-ch="b"]'); await p.waitForTimeout(150);
await bend(0.6, 0.6, 0.6, 0.45); await settle();
const A = (await looks())['@all'] || {};
ok(Array.isArray(A.curveB) && A.curveB.length === 3, 'All shots: the blue points go to the shared layer: ' + JSON.stringify(A.curveB));
await p.click('[data-lkto="clip"]'); await p.waitForTimeout(150);

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await p.screenshot({path:path.join(T, 'curve.png')}); console.log('shot  ' + path.join(T, 'curve.png'));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
