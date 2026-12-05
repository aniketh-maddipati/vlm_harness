// The Final Cut file is named after the open shoot (I059): the web preview build in headless Chromium, the sample card opened
// first, then a folder of clips made here with ffmpeg. Export said "FX5 Sample Pack.fcpxml" for the owner's own shoot: the
// sample's event name stayed in Export's choices. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. The sample card, one clip selected, ⌘4: the file and the event are "FX5 Sample Pack".
//   2. A folder opened after it, one clip selected, ⌘4: the file and the event carry the folder's name; the sample's is gone.
//   3. A name typed in Export stays with its shoot: back to Skim and to Export again, it is still there.
//
//   node Tests/web/skim-export-name-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-export-name-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-exname-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'Imported clips');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
[3, 3].forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=' + s, '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + (i + 1) + '.webm')]));

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:1000}});
// the sample card is the app's (the web preview build hides it): the page as the app loads it, luminaPreview never set
await ctx.addInitScript(() => { Object.defineProperty(window, 'luminaPreview', {get: () => false, set: () => {}, configurable: false}); });
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const body = () => p.evaluate(() => document.body.innerText);
// every file name Export shows (the plan line, the file card, the summary); "Read an .fcpxml" is another control
const files = async () => [...new Set(((await body()).match(/[^\n·]*?\.fcpxml/g) || []).map(s => s.replace(/^.*?(downloads |saves )/, '').trim()).filter(s => !/^Read an /.test(s)))];
// the event name, under Details
const event = async () => { if (await p.getAttribute('[data-lumina="details"]', 'aria-expanded') !== 'true') { await p.click('[data-lumina="details"]'); await p.waitForTimeout(400); }
  return p.evaluate(() => { const e = document.querySelector('input[aria-label="Event name"]'); return e ? e.value : null; }); };
const selectOne = async () => { await p.mouse.click(2, 600); await p.waitForTimeout(200); await p.keyboard.press('k'); await p.waitForTimeout(400); };
const toExport = async () => { await p.keyboard.press('Meta+4'); await p.waitForTimeout(1200); };

await p.goto('file://' + page); await p.waitForTimeout(1000);
// 1: the sample card
ok(await p.$('[data-lumina="card"]'), 'Import offers the sample card');
await p.click('[data-lumina="card"]'); await p.waitForTimeout(1500);
await selectOne(); await toExport();
let F = await files();
ok(F.length > 0 && F.every(f => f === 'FX5 Sample Pack.fcpxml'), 'the sample: its file is "FX5 Sample Pack.fcpxml" (' + F.join(' | ') + ')');
const ev0 = await event(); ok(ev0 === 'FX5 Sample Pack', 'the sample: its event (' + ev0 + ')');
// 2: a folder of the owner's own clips, opened after it
await p.keyboard.press('Meta+1'); await p.waitForTimeout(600);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(500);
await selectOne(); await toExport();
F = await files();
ok(F.length > 0 && F.every(f => f === 'Imported clips.fcpxml'), 'the folder opened next: its file is "Imported clips.fcpxml" (' + F.join(' | ') + ')');
ok(!/FX5 Sample Pack/.test(await body()), '…and the sample’s name is nowhere on Export');
const ev1 = await event(); ok(ev1 === 'Imported clips', 'its event is the folder’s name (' + ev1 + ')');
// 3: a name typed for this shoot stays with it
const inp = await p.evaluateHandle(() => document.querySelector('input[aria-label="Event name"]'));
if (inp.asElement()) {
  await inp.asElement().fill('Trip day 1'); await p.waitForTimeout(400);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.keyboard.press('Meta+2'); await p.waitForTimeout(500); await toExport();
  F = await files(); ok(F.length > 0 && F.every(f => f === 'Trip day 1.fcpxml'), 'a name typed in Export stays with its shoot (' + F.join(' | ') + ')');
} else ok(false, 'the event field holds the folder’s name');
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
