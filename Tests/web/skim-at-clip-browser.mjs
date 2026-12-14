// A clip clicked on Import opens in Video's Viewer (owner 2026-12-14: "each of the tiles should hyperlink nested to that photo in
// sort … making sure loading stays steady throughout"): `luminaSkimAt(path)` names it before the folder is handed over, it answers
// 'wait' until the clip is up and 'done' after (the window keeps Import's picture over the page till then), the Viewer stays on it
// while the rest is read, esc goes to the grid at it, and asked again on an open shoot it goes straight there.
//   node Tests/web/skim-at-clip-browser.mjs            # needs ffmpeg and Playwright's Chromium; OUT=<dir> saves screenshots
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-at-clip-browser', 150);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-at-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot'); fs.mkdirSync(path.join(dir, 'day2'), { recursive: true });
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], { stdio: 'ignore' });
const V = [['C0001', 'smptebars'], ['C0002', 'testsrc2'], ['C0003', 'mandelbrot'], ['C0004', 'rgbtestsrc'], ['day2/C0002', 'yuvtestsrc'], ['day2/C0005', 'testsrc']];
V.forEach(([n, f], i) => { const q = path.join(dir, n + '.webm'), d = new Date(2026, 6, 14, 10, i * 9); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', f + '=s=320x180:r=24', '-t', '2', '-c:v', 'libvpx-vp9', '-b:v', '150k', '-pix_fmt', 'yuv420p', q]); fs.utimesSync(q, d, d); });
let fails = 0; const ok = (c, what, x) => { console.log((c ? 'ok    ' : 'FAIL  ') + what + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const b = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined }), p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const wait = ms => p.waitForTimeout(ms), shot = n => process.env.OUT && p.screenshot({ path: path.join(process.env.OUT, n + '.png') });
await p.addInitScript(() => { window.luminaSwitch = { shared: true, shelf: true, current: 'video', go: to => { (window.__went = window.__went || []).push(to); } }; });
await p.goto('file://' + page); await p.waitForFunction(() => window.luminaSkimAt, null, { timeout: 20000 }); await wait(600);
ok(await p.evaluate(() => luminaSkimAt()) === 'done', 'nothing asked for: nothing to wait for');
ok(await p.evaluate(() => luminaSkimAt('day2/C0002.webm')) === 'wait', 'a clip named before the folder comes: wait');
await p.evaluate(() => { window.__s = []; const t0 = performance.now(), f = () => { const v = document.querySelector('[data-lumina="viewer-top"]'), c = document.querySelector('[data-lumina="clip-row"] [data-clip],[data-lumina="clip-row"][data-clip]'); __s.push([Math.round(performance.now() - t0), luminaSkimAt(), !!v, c ? c.dataset.clip : '', (/(C\d{4})\s+(\d\d:\d\d) · 2 s/.exec(document.body.innerText) || []).slice(1).join(' ')]); if (!window.__stop) requestAnimationFrame(f); }; f(); });
const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), p.evaluate(() => luminaSkimOpen())]); await fc.setFiles(dir); await p.waitForFunction(() => luminaSkimAt() === 'done', null, { timeout: 20000 }); await shot('1-up');
for (let k = 0; k < 60; k++) { await wait(300); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; } await wait(900); await shot('2-read');
const S = await p.evaluate(() => { window.__stop = 1; return __s; }), i = S.findIndex(x => x[2]), up = S.slice(i), done = S.find((x, k) => k >= i && x[1] === 'done');
ok(i > 0 && S.slice(0, i).every(x => x[1] === 'wait') && done, 'it answers wait until the Viewer is up', S.slice(Math.max(0, i - 1), i + 2)); ok(/* its time and length are read a moment after it is up */ up.every(x => x[2]) && new Set(up.map(x => x[4]).filter(Boolean)).size === 1, 'and the Viewer stays on that clip while the rest is read', [...new Set(up.map(x => x[2] + x[4]))]);
console.log('      up after ' + (S[i] || [0])[0] + ' ms');
const title = () => p.evaluate(() => (/(C\d{4})\s+(\d\d:\d\d) · 2 s/.exec(document.body.innerText) || []).slice(1).join(' ')), which = await title(); ok(which === 'C0002 10:36', 'the one asked for, not the other clip of the same name', which);
await p.keyboard.press('Escape'); await wait(900); await shot('3-grid'); ok(!await p.$('[data-lumina="viewer-top"]') && (await p.$$('[data-gi]')).length >= 5, 'esc: the grid');
ok(await p.evaluate(() => luminaSkimAt('C0004.webm')) === 'wait', 'asked on an open shoot'); await p.waitForFunction(() => luminaSkimAt() === 'done', null, { timeout: 4000 }); ok(await title() === 'C0004 10:27', 'straight to it', await title()); await p.keyboard.press('Escape'); await wait(400);
ok(!await p.evaluate(() => window.__went), 'with clips in it, Video stays where it is'); ok(!errs.length, 'no page errors', errs.slice(0, 2)); await b.close(); fs.rmSync(T, { recursive: true, force: true }); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
