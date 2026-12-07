// The video words on Skim's ask line (roadmap P7.4), in a real browser: the web preview build in Google Chrome (h264, so the
// page reads each clip's rate from its moov) over nine clips made here with ffmpeg, lumina-ask.js handed to the page the way
// a Debug build's host does, and the Mac's camera-shake measure stood in for one clip (SkimShake's own answer for the T7 clip
// C0014, SKIM-SHAKE.md). Each phrase names its clips as it is typed, and ⏎ is one visible step ⌘Z or esc takes back:
//   "cut everything under 2 seconds"   the two 1.5 s clips are cut
//   "slow-mo only"                     the 60p clip, in a 24p shoot, is outlined or on top (every clip stays on the grid)
//   "dark clips from the afternoon"    the two clips a stop or more under, shot after 15:00
//   "shaky ones"                       the clip the Mac called shaky; without the Mac, a few words say motion is not measured
//   "cut the accidental ones"          the page's bin (GROUPING.md 2): the two under 2 s and the one dark throughout
//   "keep the best take of each"       the page's takes (GROUPING.md 4): two clips in a row of one view, the best kept
//   "cut the other takes"              the other one
// Bounded (LUMINA_WEB_LIMIT, 240 s). --out <dir> writes a screenshot per phrase there (evidence, never the repo).
//
//   node Tests/web/skim-ask-video.mjs [--out ~/LuminaEvidence/skimlab/ask/<date>]     # needs ffmpeg and Google Chrome (CHROMIUM=<path> for another build)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-ask-video', 240);
const OUT = process.argv.includes('--out') ? path.resolve(process.argv[process.argv.indexOf('--out') + 1]) : null;
if (OUT) fs.mkdirSync(OUT, {recursive:true});
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-ask-video-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
// name, seconds, fps, the picture (a source, a hue, a flip: two clips in a row of one picture are one view), luma gain (dark), when (2026-07-14)
const CLIPS = [['C0001', 1.5, 24, ['testsrc2', 37, ''], 1, '10:00:00'], ['C0002', 1.5, 24, ['smptebars', 0, ''], 1, '10:01:00'], ['C0003', 8, 24, ['testsrc', 111, ''], 1, '10:02:00'], ['C0004', 8, 60, ['testsrc2', 148, 'hflip,'], 1, '10:03:00'],
  ['C0005', 8, 24, ['testsrc2', 185, 'vflip,'], 0.5, '16:10:00'], ['C0006', 8, 24, ['testsrc2', 222, 'hflip,vflip,'], 0.25, '16:12:00'], ['C0007', 8, 24, ['testsrc', 259, 'hflip,'], 1, '16:20:00'], ['C0008', 8, 24, ['testsrc2', 296, ''], 1, '16:30:00'], ['C0009', 8, 24, ['testsrc2', 296, ''], 1, '16:30:30']];
for (const [name, s, fps, [src, hue, flip], gain, at] of CLIPS) {
  const f = path.join(dir, name + '.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', src + '=size=640x360:rate=' + fps + ':duration=' + s, '-vf', flip + 'hue=h=' + hue + (gain < 1 ? ',lutyuv=y=val*' + gain : ''), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-movflags', '+faststart', f]);
  const t = new Date('2026-07-14T' + at); fs.utimesSync(f, t, t);
}
const ASK = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-ask.js'), 'utf8');
// SkimShake's answer for the T7 clip C0014 (ILCE-7M3, handheld): shaky, 1.48 % of the frame a frame in its median second
const SHAKY = {capped:false, dur:4.51, fps:23.98, frames:108, pan:34.67, shake:1.48, shaky:true, worst:2.51,
  sec:{t:[0, 1, 2, 3, 4], n:[23, 24, 24, 24, 12], jumps:[0, 0, 0, 0, 0], pan:[11.35, 14.47, 7.74, 11.76, 34.67], shake:[1.48, 2.51, 0.87, 1.07, 1.49], sharp:[0.47, 0.45, 0.56, 0.61, 0.53], luma:[0.4, 0.36, 0.41, 0.43, 0.51]}};

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {channel:'chrome'});
async function open(withMac) {
  const p = await (await b.newContext({viewport:{width:1440, height:1000}, deviceScaleFactor:OUT ? 2 : 1})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
  if (withMac) await p.addInitScript(m => { window.lumina = {video:{shake:q => Promise.resolve(/C0007/.test(String(q)) ? m : {why:'no measure'})}}; }, SHAKY);
  await p.addInitScript('window.luminaAsk = true;\n' + ASK);
  await p.goto('file://' + page); await p.waitForTimeout(1000);
  await p.addStyleTag({content:'[data-lumina="build"]{display:none!important}'});
  await p.setInputFiles('input[type=file]', dir);
  for (let k = 0; k < 120; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(400);
  // every clip measured, and the Mac's answer in C0007's facts
  for (let k = 0; k < 120; k++) { const F = await p.evaluate(() => window.luminaSkimDebug('facts')); if (F && F.length === 9 && F.every(c => c.facts && c.facts.state === 'ready') && (!withMac || F.some(c => c.facts.shake))) break; await p.waitForTimeout(500); }
  await p.mouse.click(2, 600); await p.waitForTimeout(200);
  return {p, errs};
}
const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : null; }, sel);
const has = (p, sel) => p.evaluate(s => !!document.querySelector(s), sel);
const decided = async p => { for (let k = 0; k < 24; k++) { const m = /(\d+) decided/.exec(await text(p, '[data-lumina="counts"]') || ''); if (m) return +m[1]; await p.waitForTimeout(250); } return null; };
// the view on the grid (null on the time grid), how many clips it holds (the grid lays out only the rows on screen), and what the pill says was done
const view0 = p => p.evaluate(() => { const c = window.luminaCanvas.current(); return {kind:c ? c.kind : null, found:c && c.found ? c.found.length : 0, tiles:c ? c.order.length : window.luminaSkimDebug('facts').length, note:((document.querySelector('[data-lumina="ask-note"]') || document.querySelector('[data-lumina="ask-crumb-n"]') || {}).innerText || '')}; });
const shut = async p => { await p.keyboard.press('Escape'); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(250); };
const say = async (p, q) => { await p.keyboard.press('/'); await p.waitForTimeout(200); await p.keyboard.type(q, {delay:10}); await p.waitForTimeout(350); };
let shot = 0; const snap = async (p, name) => { if (!OUT) return; shot++; await p.screenshot({path:path.join(OUT, String(shot).padStart(2, '0') + '-' + name + '.jpg'), type:'jpeg', quality:88}); };

{ const {p, errs} = await open(true);
  const F = await p.evaluate(() => window.luminaSkimDebug('facts').map(c => [c.name, c.dur, c.fps, c.facts && c.facts.ev, c.facts && c.facts.motion || null]));
  const nameOf = await p.evaluate(() => Object.fromEntries(window.luminaSkimDebug('facts').map(c => [c.id, c.name])));
  console.log('clips: ' + JSON.stringify(F));
  ok(F.length === 9 && F.every(c => c[2] != null), 'nine clips, each with its rate from the moov');
  ok(F.filter(c => c[3] != null && c[3] <= -1).length === 2, 'two read a stop or more under (' + F.filter(c => c[3] != null && c[3] <= -1).map(c => c[0] + ' ' + c[3]).join(', ') + ')');
  ok(F.some(c => c[4] === 'shaky'), 'the Mac’s answer made C0007 shaky');
  const TK = await p.evaluate(() => window.luminaSkimDebug('takes'));
  console.log('takes: ' + JSON.stringify(TK.groups.map(g => g.ids.map(id => nameOf[id]))) + ' · accidental: ' + JSON.stringify(TK.accidental.map(a => a.name + ' ' + a.why)));
  ok(TK.groups.length === 1 && TK.groups[0].ids.length === 2, 'one take group: the two clips of one view in a row');
  ok(TK.accidental.length === 3, 'the bin holds the two under 2 s and the dark one');
  ok((await view0(p)).kind == null && (await view0(p)).tiles === 9 && await decided(p) === 0, 'the time grid, every clip, none marked');

  // a mark: named as typed, one step on ⏎, one ⌘Z back
  const mark = async (q, n, want) => {
    await say(p, q); const said = await text(p, '[data-lumina="ask-n"]');
    ok(new RegExp('^' + n + ' clip').test(said || ''), '"' + q + '": ' + n + ' clip(s) as it is typed (' + said + ')');
    await snap(p, q.replace(/\W+/g, '-'));
    await p.keyboard.press('Enter'); await p.waitForTimeout(600);
    const d = await decided(p), M = await p.evaluate(() => window.luminaSkimDebug('marks'));
    ok(d === n, '⏎ marks the ' + n + ' (' + d + ' decided: ' + JSON.stringify(M) + ')');
    if (want) { const got = Object.keys(M || {}).map(id => nameOf[id] || id).sort(); ok(JSON.stringify(got) === JSON.stringify(want), '…the right ones (' + got.join(', ') + ' = ' + want.join(', ') + ')'); }
    await snap(p, q.replace(/\W+/g, '-') + '-done');
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(500);
    ok(await decided(p) === 0, '⌘Z puts them back');
  };
  // a view: named as typed; on ⏎ the clips are outlined or on top and every clip is still on the grid; esc is the time grid again
  const view = async (q, n) => {
    await say(p, q); const said = await text(p, '[data-lumina="ask-n"]');
    ok(new RegExp('^' + n + ' clip').test(said || ''), '"' + q + '": ' + n + ' clip(s) as it is typed (' + said + ')');
    await snap(p, q.replace(/\W+/g, '-'));
    await p.keyboard.press('Enter'); await p.waitForTimeout(700);
    const v = await view0(p);
    ok((v.kind === 'mark' || v.kind === 'split') && v.found === n && v.tiles === 9 && await decided(p) === 0, '⏎: the ' + n + ' ' + (v.kind === 'mark' ? 'outlined' : 'on top') + ', all 9 clips still on the grid, nothing marked (' + JSON.stringify(v) + ')');
    await snap(p, q.replace(/\W+/g, '-') + '-done');
    await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    ok((await view0(p)).kind == null, 'esc: the time grid again');
  };
  await mark('cut everything under 2 seconds', 2, ['C0001.mp4', 'C0002.mp4']);
  await view('slow-mo only', 1);   // C0004, 60p in a 24p shoot
  await view('dark clips from the afternoon', 2);
  await view('shaky ones', 1);
  await mark('cut the accidental ones', 3, ['C0001.mp4', 'C0002.mp4', 'C0006.mp4']);
  await mark('keep the best take of each', 1);
  await mark('cut the other takes', 1);
  // nothing is offered or completed: the line is his keystrokes and a quiet count
  await say(p, 'acc');
  ok(await p.evaluate(() => { const c = document.querySelector('[data-lumina="ask"]'); return !c.querySelector('[data-lumina="ask-word"],[data-lumina="ask-ghost"],[data-lumina="ask-next"],button') && c.querySelector('[data-lumina="ask-q"]').value === 'acc'; }), 'acc: nothing is offered, the line is "acc"');
  await p.keyboard.press('Tab'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').value) === 'acc', 'tab completes nothing');
  await shut(p);
  await say(p, 'the accidental ones');
  ok(/^3 clips/.test(await text(p, '[data-lumina="ask-n"]') || ''), 'the accidental ones: 3 clips as it is typed');
  await p.keyboard.press('Enter'); await p.waitForTimeout(700);
  { const v = await view0(p); ok(v.found === 3 && v.tiles === 9 && /^3 clips/.test(v.note), '⏎: the bin’s three, every clip still there (' + JSON.stringify(v) + ')'); await snap(p, 'accidental-view'); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await say(p, 'best take');
  ok(/^1 clip/.test(await text(p, '[data-lumina="ask-n"]') || ''), 'best take: one clip (' + await text(p, '[data-lumina="ask-n"]') + ')');
  await shut(p);
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }

// without the Mac: shaky is a one-line decline, the other words still read
{ const {p, errs} = await open(false);
  await say(p, 'shaky ones'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  { const v = await view0(p); ok(/^motion is not measured yet/.test(v.note) && !/\bsay\b/.test(v.note) && !(await has(p, '[data-lumina="ask"]')) && v.kind == null && await decided(p) === 0, 'a browser: "shaky ones" ends in a few words, the line is put away, nothing changes (' + v.note + ')'); }
  await snap(p, 'shaky-declined');
  await say(p, 'cut the accidental ones'); ok(/^3 clips/.test(await text(p, '[data-lumina="ask-n"]') || ''), 'the bins need no Mac: accidental 3');
  await shut(p);
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }
await b.close(); fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' FAILED' : 'all ok');
process.exit(fails ? 1 : 0);
