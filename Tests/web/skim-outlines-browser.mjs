// Outlines in the Skim Viewer (O): the web preview build in headless Chromium over clips made here with ffmpeg,
// with a stand-in for the app's lumina.video.masks (the bridge's skimMasks) that answers a disc in the middle of
// the frame, the subject, and the rest of the frame. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. Without lumina.video.masks (Safari, Chrome) there is no Outlines switch and S does nothing.
//   2. S reads the frame on show once: a JPEG of it goes to masks, and the chips say what is there.
//   3. The pointer holds the frame while outlines are on and names the shape under it; a click on the disc chooses
//      the subject, a click beside it adds the background, ⇧-click takes one away, a chip turns one on and off.
//      Scroll on the picture grows the chosen edge, ⇧-scroll softens it; esc lets the draft go. S again puts
//      them away.
//
//   node Tests/web/skim-outlines-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-outlines-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-outlines-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 4; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=2', '-vf', 'hue=h=' + i * 11,
  '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + i + '.MP4')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const disc = (cx, cy, r) => [Array.from({length:24}, (_, i) => [cx + r * Math.cos(i / 24 * 2 * Math.PI) * 9 / 16, cy + r * Math.sin(i / 24 * 2 * Math.PI)])];
const SHAPES = [{id:'subject', kind:'subject', score:0.9, area:0.1, box:[0.4, 0.3, 0.2, 0.4], outline:disc(0.5, 0.5, 0.2)},
  {id:'background', kind:'background', score:1, area:0.9, box:[0, 0, 1, 1], outline:[[[0, 0], [1, 0], [1, 1], [0, 1]], disc(0.5, 0.5, 0.2)[0].slice().reverse()]}];

async function open(host) {
  const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined}), ctx = await b.newContext({viewport:{width:1440, height:900}}), errs = [];
  if (host) await ctx.addInitScript(shapes => {
    window.__asks = [];
    window.lumina = {video:{masks:frame => { window.__asks.push(frame); return new Promise(r => setTimeout(() => r(/^\/9j\//.test(frame) ? shapes : null), 20)); }}};
  }, SHAPES);
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
  await p.goto('file://' + page); await p.waitForTimeout(800);
  await p.setInputFiles('input[type=file]', dir);
  for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.waitForTimeout(800);
  for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
  await p.waitForTimeout(1200);
  return {b, p, errs};
}
const say = p => p.evaluate(() => document.querySelector('[data-lumina="viewer-selections"]')?.innerText || '');
const pressed = p => p.evaluate(() => [...document.querySelectorAll('[data-ol]')].map(b => b.getAttribute('data-ol') + ':' + b.getAttribute('aria-pressed')).join(' '));

{ // 1. the browser alone
  const {b, p, errs} = await open(false);
  ok(!!(await p.$('[data-lumina="viewer-top"]')), 'the Viewer is open');
  ok(!(await p.$('[data-lumina="outlines"]')), 'no Outlines switch without the app');
  await p.keyboard.press('s'); await p.waitForTimeout(400);
  ok(!(await p.$('[data-lumina="viewer-outlines"]')) && !(await p.$('[data-lumina="viewer-selections"]')), 'S does nothing');
  ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  await b.close();
}
{ // 2, 3. the app's way
  const {b, p, errs} = await open(true);
  ok(!!(await p.$('[data-lumina="outlines"]')), 'the Outlines switch is there');
  await p.keyboard.down('o'); await p.waitForTimeout(600); const held = !!(await p.$('[data-lumina="viewer-outlines"]')); await p.keyboard.up('o'); await p.waitForTimeout(300);
  ok(!held && !(await p.$('[data-lumina="viewer-outlines"]')), 'O held shows no outlines: O is the out point (cu-evals I051)');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);   // the part O made
  await p.keyboard.press('s');
  for (let k = 0; k < 20 && !/click a shape/.test(await say(p)); k++) await p.waitForTimeout(250);
  ok(/^Click a shape to pick it/.test(await say(p)), 'the line under the picture: ' + JSON.stringify(await say(p)));
  ok(await pressed(p) === 'subject:false background:false', 'one chip per shape: ' + await pressed(p));
  const rail = () => p.evaluate(() => { const L = document.querySelector('[data-lumina="look"]'); return {shapes:!!(L && L.querySelector('[data-lumina="viewer-selections"]')), pad:!!(L && L.querySelector('[data-lumina="look-sliders"]')), tab:document.querySelector('[data-lumina="tab-outline"]')?.getAttribute('aria-selected') || null}; });
  { const R = await rail(); ok(R.shapes && R.pad && R.tab === 'true', 'Outline…: the shapes join the panel, and the sliders stay (one panel, 2026-12-07): ' + JSON.stringify(R)); }
  const asks = await p.evaluate(() => window.__asks.length);
  ok(asks === 1, 'the frame was read once: ' + asks);
  ok(await p.evaluate(() => /^\/9j\//.test(window.__asks[0]) && window.__asks[0].length > 2000), 'it went as a JPEG, base64');
  const ov = await p.$('[data-lumina="viewer-outlines"]'), r = await ov.boundingBox();
  ok(r && r.width > 300, 'the outlines lie over the picture: ' + JSON.stringify(r));
  const lit = await p.evaluate(() => { const c = document.querySelector('[data-lumina="viewer-outlines"]'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
  ok(lit > 200, 'the outline is drawn: ' + lit + ' pixels');
  const tc = () => p.evaluate(() => document.querySelector('[data-lumina="clip-row"]')?.innerText.match(/\d+:\d+[:.]\d+(?::\d+)? (?:of|\/)/)?.[0] || '');
  const t0 = await tc();
  await p.mouse.move(r.x + r.width * 0.15, r.y + r.height * 0.5, {steps:6}); await p.mouse.move(r.x + r.width * 0.85, r.y + r.height * 0.5, {steps:6}); await p.waitForTimeout(300);
  ok(await tc() === t0, 'the pointer holds the frame: ' + t0 + ' → ' + await tc());
  await p.mouse.click(r.x + r.width * 0.5, r.y + r.height * 0.5); await p.waitForTimeout(300);
  ok(await pressed(p) === 'subject:true background:false', 'a click on the disc chooses the subject: ' + await pressed(p));
  ok(/^Picked · ⇧-click takes away, esc lets go/.test(await say(p)), 'and says so: ' + JSON.stringify(await say(p)));
  await p.mouse.click(r.x + r.width * 0.1, r.y + r.height * 0.15); await p.waitForTimeout(300);
  ok(await pressed(p) === 'subject:true background:true', 'a click beside it adds the background: ' + await pressed(p));
  await p.keyboard.down('Shift'); await p.mouse.click(r.x + r.width * 0.1, r.y + r.height * 0.15); await p.keyboard.up('Shift'); await p.waitForTimeout(300);
  ok(await pressed(p) === 'subject:true background:false', '⇧-click takes the background away: ' + await pressed(p));
  await p.keyboard.down('Shift'); await p.mouse.click(r.x + r.width * 0.5, r.y + r.height * 0.5); await p.keyboard.up('Shift'); await p.waitForTimeout(300);
  ok(await pressed(p) === 'subject:false background:false', '⇧-click takes the subject away: ' + await pressed(p));
  await p.click('[data-ol="subject"]'); await p.waitForTimeout(300);
  ok(await pressed(p) === 'subject:true background:false', 'a chip picks one: ' + await pressed(p));
  await p.click('[data-ol="subject"]'); await p.waitForTimeout(300);
  ok(await pressed(p) === 'subject:false background:false', 'a chip lets one go: ' + await pressed(p));
  await p.click('[data-ol="subject"]'); await p.waitForTimeout(300);
  // hover: the shape under the pointer is named on the picture (a dark label over the disc's box)
  const dark = () => p.evaluate(() => { const c = document.querySelector('[data-lumina="viewer-outlines"]'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] < 40 && d[i + 1] < 40) n++; return n; });
  await p.click('[data-ol="subject"]'); await p.waitForTimeout(200);
  const d0 = await dark(); await p.mouse.move(r.x + r.width * 0.5, r.y + r.height * 0.5, {steps:3}); await p.waitForTimeout(300);
  const d1 = await dark(); ok(d1 > d0 + 500, 'hover names the shape: ' + d0 + ' → ' + d1);
  await p.mouse.click(r.x + r.width * 0.5, r.y + r.height * 0.5); await p.waitForTimeout(300);
  ok(await pressed(p) === 'subject:true background:false', 'chosen again: ' + await pressed(p));
  await p.mouse.wheel(0, -400); await p.waitForTimeout(300);
  ok(/edge \+\d+ px/.test(await say(p)), 'scroll grows the edge: ' + JSON.stringify(await say(p)));
  await p.keyboard.down('Shift'); await p.mouse.wheel(0, -400); await p.keyboard.up('Shift'); await p.waitForTimeout(300);
  ok(/edge \+\d+ px · soft \d+ px/.test(await say(p)), '⇧-scroll softens it: ' + JSON.stringify(await say(p)));
  await p.screenshot({path:path.join(T, 'outlines.png')});
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(await pressed(p) === 'subject:false background:false' && !/edge/.test(await say(p)), 'esc lets the draft go: ' + await pressed(p) + ' ' + JSON.stringify(await say(p)));
  ok(!!t0 && await tc() === t0, 'the frame never moved: ' + await tc());
  ok(await p.evaluate(() => window.__asks.length) === 1, 'nothing was read again');
  await p.keyboard.press('s'); await p.waitForTimeout(400);
  ok(!(await p.$('[data-lumina="viewer-outlines"]')), 'S again puts them away');
  { const R = await rail(); ok(!R.shapes && R.pad && R.tab === 'false', '…and the shapes are put away, the sliders as they were: ' + JSON.stringify(R)); }
  ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  console.log('screenshot ' + path.join(T, 'outlines.png'));
  await b.close();
}
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
