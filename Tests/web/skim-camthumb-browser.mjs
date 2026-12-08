// The camera's own pictures as covers: a card picked whole (PRIVATE/M4ROOT/CLIP + THMBNL) gets every cover from
// THMBNL/C0001T01.JPG and its measures from it, so the first look opens no video; the quiet fill then reads the other
// frames from each clip once, and the cover stays the camera's picture. A clip with no picture, or one whose JPEG
// won't decode, is read from its video as before. Headless Chromium over clips made here with ffmpeg: the clips are
// testsrc2, every camera picture a flat magenta, so a tile's cover says where it came from.
// Bounded (LUMINA_WEB_LIMIT, 180 s).
//
//   node Tests/web/skim-camthumb-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-camthumb-browser', 180);
const N = 12, NOPIC = 11, BROKEN = 12;
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-camthumb-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const card = path.join(T, 'card'), CLIP = path.join(card, 'PRIVATE/M4ROOT/CLIP'), THM = path.join(card, 'PRIVATE/M4ROOT/THMBNL');
fs.mkdirSync(CLIP, {recursive:true}); fs.mkdirSync(THM, {recursive:true});
const magenta = path.join(T, 'm.jpg');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0xC02890:s=1280x720', '-frames:v', '1', magenta]);
const nm = i => 'C' + String(i).padStart(4, '0');
for (let i = 1; i <= N; i++) {
  const dur = 2, file = path.join(CLIP, nm(i) + '.webm'), t = new Date(Date.parse('2026-10-01T08:00:00Z') + i * 3 * 3600e3).toISOString().slice(0, 19);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=' + dur, '-c:v', 'libvpx-vp9', '-b:v', '200k', '-deadline', 'realtime', '-f', 'webm', file]);
  fs.writeFileSync(path.join(CLIP, nm(i) + 'M01.XML'), `<?xml version="1.0" encoding="UTF-8"?><NonRealTimeMeta xmlns="urn:schemas-professionalDisc:nonRealTimeMeta:ver.2.20">
<Duration value="${dur * 24}"/><CreationDate value="${t}+00:00"/><VideoFormat><VideoFrame videoCodec="AVC_640_360" captureFps="24p" formatFps="24p"/><VideoLayout pixel="640" numOfVerticalLine="360" aspectRatio="16:9"/></VideoFormat>
<Device manufacturer="Sony" modelName="ILCE-7M3"/><AcquisitionRecord><Group name="CameraUnitMetadataSet"><Item name="CaptureGammaEquation" value="rec709-xvycc"/><Item name="CaptureColorPrimaries" value="rec709"/></Group></AcquisitionRecord></NonRealTimeMeta>`);
  if (i === BROKEN) fs.writeFileSync(path.join(THM, nm(i) + 'T01.JPG'), 'not a jpeg');
  else if (i !== NOPIC) fs.copyFileSync(magenta, path.join(THM, nm(i) + 'T01.JPG'));
}

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}}), p = await ctx.newPage(), errs = [];
p.on('pageerror', e => errs.push(String(e)));
// every clip opened for its video (a URL made for the clip's file), and when the first pass was written done
await ctx.addInitScript(() => {
  const W = window.__cam = {vids:[], doneAt:null};
  const cu = URL.createObjectURL; URL.createObjectURL = function(o) { if (o && /\.webm$/i.test(o.name || '')) W.vids.push(performance.now()); return cu.call(this, o); };
  const si = Storage.prototype.setItem; Storage.prototype.setItem = function(k, v) { if (k === 'lumina-skim:clock' && W.doneAt == null) { try { const e = JSON.parse(v)[0]; if (e && e.done != null) W.doneAt = performance.now(); } catch (x) {} } return si.call(this, k, v); };
});
await p.goto('file://' + page); await p.waitForTimeout(800);
const t0 = Date.now();
await p.setInputFiles('input[type=file][webkitdirectory]:not([data-lumina])', card);
const until = async (fn, ms = 120000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await p.evaluate(fn).catch(() => false)) return true; await p.waitForTimeout(150); } return false; };
ok(await until(() => window.__cam.doneAt != null, 60000), 'every clip read once');
const atDone = await p.evaluate(() => ({vids:window.__cam.vids.filter(t => t <= window.__cam.doneAt).length, dbg:window.luminaSkimDebug(), clock:JSON.parse(localStorage.getItem('lumina-skim:clock'))[0]}));
console.log('  first pass: ' + atDone.clock.done + ' ms · camera pictures ' + atDone.clock.cam + ' · videos opened ' + atDone.vids + ' · covers ' + atDone.dbg.withCover + '/' + N);
ok(atDone.dbg.withCover === N, 'every clip has a cover: ' + atDone.dbg.withCover);
ok(atDone.clock.cam === N - 2 && atDone.dbg.camCovers === N - 2, 'the clips with a camera picture took it: ' + atDone.clock.cam + ' read, ' + atDone.dbg.camCovers + ' kept');
ok(atDone.vids === 2, 'the first look opened a video only for the clip with no picture and the one whose JPEG is broken: ' + atDone.vids);
// each tile at rest: the mean colour of its picture
const covers = () => p.evaluate(async () => {
  const out = {};
  for (const el of document.querySelectorAll('[data-gi][data-first]')) {
    const id = (el.getAttribute('aria-label') || '').split(' · ')[0].replace(/\.\w+$/, '') || el.getAttribute('data-first'), bg = [el, ...el.querySelectorAll('*')].map(x => getComputedStyle(x).backgroundImage).find(s => /blob:/.test(s));
    if (!bg) { out[id] = null; continue; }
    const u = bg.match(/url\("?(blob:[^")]+)/)[1], bm = await createImageBitmap(await (await fetch(u)).blob()), cv = new OffscreenCanvas(32, 18), cx = cv.getContext('2d'); cx.drawImage(bm, 0, 0, 32, 18);
    const d = cx.getImageData(0, 0, 32, 18).data; let r = 0, g = 0, bl = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; bl += d[i + 2]; } const n = d.length / 4;
    out[id] = [r / n, g / n, bl / n].map(Math.round);
  }
  return out;
});
const isM = c => !!c && Math.abs(c[0] - 0xC0) < 30 && Math.abs(c[1] - 0x28) < 30 && Math.abs(c[2] - 0x90) < 30;
const id = nm;
const c1 = await covers();
const want = i => i !== NOPIC && i !== BROKEN;
const right = c => Array.from({length:N}, (_, k) => k + 1).filter(i => c[id(i)] !== undefined).every(i => isM(c[id(i)]) === want(i));
console.log('  tiles: ' + Object.keys(c1).length + ' · ' + Object.entries(c1).map(([k, v]) => k + (isM(v) ? ' camera' : v ? ' video' : ' none')).join(', '));
ok(Object.keys(c1).length >= N - 2 && right(c1), 'each cover is the camera picture where there is one, the video frame where there is not');
ok(await until(() => { try { const k = JSON.parse(localStorage.getItem('lumina-skim:clock'))[0]; return k.filled != null || !!k.fillStop; } catch (x) { return false; } }, 90000), 'the quiet fill reached the end');
const end = await p.evaluate(() => ({vids:window.__cam.vids.length, dbg:window.luminaSkimDebug()}));
console.log('  after the fill: videos opened ' + end.vids + ' in all · read in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
ok(end.vids <= N + 2, 'the fill opened each clip once: ' + end.vids + ' opens for ' + N + ' clips (2 opened in the first look)');
const c2 = await covers();
ok(right(c2) && Object.keys(c1).every(k => isM(c1[k]) === isM(c2[k])), 'the covers stayed the camera pictures after the other frames came in');
ok(end.dbg.camCovers === N - 2, 'no clip lost its camera picture: ' + end.dbg.camCovers);
// opened again: covers (camera pictures too) and their strips come back saved; only the broken JPEG's clip is opened
await p.waitForTimeout(2500);
await p.reload(); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file][webkitdirectory]:not([data-lumina])', card);
ok(await until(() => window.__cam.doneAt != null, 60000), 'opened again: every clip in');
const re = await p.evaluate(() => ({vids:window.__cam.vids.filter(t => t <= window.__cam.doneAt).length, dbg:window.luminaSkimDebug(), clock:JSON.parse(localStorage.getItem('lumina-skim:clock'))[0]}));
console.log('  opened again: ' + re.clock.done + ' ms · saved ' + re.clock.saved + ' · camera pictures read ' + (re.clock.cam || 0) + ' · videos opened ' + re.vids);
ok(re.clock.saved >= N - 1 && re.vids <= 1, 'opened again from saved covers: ' + re.clock.saved + ' saved, ' + re.vids + ' videos opened');
const c3 = await covers();
ok(right(c3), 'opened again, the covers are the same: ' + Object.entries(c3).map(([k, v]) => k + (isM(v) ? ' camera' : v ? ' video' : ' none')).join(', '));
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? `FAIL  ${fails} failed` : 'PASS');
process.exit(fails ? 1 : 0);
