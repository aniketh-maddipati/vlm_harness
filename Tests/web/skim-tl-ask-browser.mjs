// Prompt → timeline (2026-12-04): an ask's program (ask-eval's language, docs/video/ask-ops.md) on the Reel's lanes, in
// a real browser. The planner (window.LuminaVideoAsk.plan) and the Mac's moment search (lumina.video.moments) are
// stand-ins here: the page's part is what it does with their answers. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. / on the Reel focuses the line; ⏎ shows the result as the cut (the elk shots, then the river ones, on a new
//      variant since Picks follows the Viewer) within 150 ms (LUMINA_ASK_MS); esc lets it go, nothing kept.
//   2. ⏎ then ⏎ keeps it: one undo step (⌘Z puts the lanes back as they were, ⇧⌘Z again).
//   3. "try it with song B": a new lane that names song B (not loaded here: the line says so).
//   4. "drop that" drops the shot under the playhead; "fold into A" keeps A alone; each one ⌘Z.
//   5. A step that is not a timeline step is left out and named (the validator), and a hand drag drops a shown preview.
//   node Tests/web/skim-tl-ask-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-tl-ask-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-tlask-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
['ELK1', 'ELK2', 'RIVR1', 'RIVR2', 'CAMP1'].forEach((n, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=4', '-vf', 'hue=h=' + (i + 1) * 50,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, n + '.MP4')]));

const PROGS = {
  'the elk shots, then the river at golden hour': {v:1, do:[{op:'add', on:{match:'elk'}}, {op:'add', on:{and:[{match:'river'}, {light:'golden'}]}}]},
  'try it with song b': {v:1, do:[{op:'branch'}, {op:'song', name:'B'}]},
  'drop that': {v:1, do:[{op:'drop', on:'@here'}]},
  'fold into a': {v:1, do:[{op:'fold', name:'A', v:'adopt'}]},
  'show the elk and add the camp': {v:1, do:[{op:'view', on:{match:'elk'}}, {op:'add', on:{match:'camp'}}]},
};
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
await ctx.addInitScript(P => {
  window.LuminaVideoAsk = {plan:q => P[String(q).toLowerCase().trim()] ? JSON.parse(JSON.stringify(P[String(q).toLowerCase().trim()])) : null};
  window.__ids = {};
  const word = on => on && (on.match || (on.and || []).map(x => x.match).find(Boolean));
  window.lumina = {video:{moments:on => Promise.resolve((window.__ids[word(on)] || []).map(id => ({id, a:0.5, b:2.5})))}};
}, PROGS);
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(200);
const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
await p.evaluate(F => { const by = w => F.filter(c => c.name.toLowerCase().startsWith(w)).map(c => c.id); window.__ids = {elk:by('elk'), river:by('rivr'), camp:by('camp')}; }, F);
// Picks holds the camp shot only
{ const R = {}; F.filter(c => /^CAMP/.test(c.name)).forEach(c => { R[c.id] = [[0, 3, 'keep']]; }); await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(800);
const cut = () => p.evaluate(() => window.luminaSkimDebug('cut')), ask = () => p.evaluate(() => window.luminaSkimDebug('ask'));
const lane = c => c.cur > 0 ? c.lanes[c.cur - 1].shots.map(s => String(s.k || '').split(/[.@]/)[0].replace(/\d+$/, '').toUpperCase()).join(',') : 'Picks';
const say = async q => { await p.keyboard.press('/'); await p.waitForTimeout(80); await p.keyboard.press('Meta+a'); await p.keyboard.type(q); await p.keyboard.press('Enter'); await p.waitForTimeout(300); };
const said = () => p.evaluate(() => document.querySelector('[data-lumina="reel-ask-say"]')?.innerText || '');

const c0 = await cut();
ok(c0.lanes.length === 0 && c0.cur === 0, 'the Reel on Picks (the camp shot), no variants');
await say('the elk shots, then the river at golden hour');
ok(await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-lumina')) === 'reel-ask', '/ put the focus on the line');
let c = await cut(), A = await ask();
ok(A.prev && c.cur === 1 && lane(c) === 'CAMP,ELK,ELK,RIVR,RIVR', 'shown: a variant with Picks, then the elk shots, then the river ones (' + lane(c) + ')');
ok(A.ms != null && A.ms <= +(process.env.LUMINA_ASK_MS || 150), 'shown ' + (A.ms || 0).toFixed(1) + ' ms after ⏎ (≤ ' + (process.env.LUMINA_ASK_MS || 150) + ')');
ok(/added 2 shots of elk · added 2 shots of river at golden · ⏎ keeps it/.test(await said()), 'the line says what it did and how to keep it (' + await said() + ')');
if (process.env.LUMINA_SHOT) await p.screenshot({path:process.env.LUMINA_SHOT});
await p.keyboard.press('Escape'); await p.waitForTimeout(250); c = await cut();
ok(c.lanes.length === 0 && c.cur === 0 && !(await ask()).prev, 'esc lets it go: Picks, no variant');
await say('the elk shots, then the river at golden hour'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); c = await cut();
ok(!(await ask()).prev && c.lanes.length === 1 && lane(c) === 'CAMP,ELK,ELK,RIVR,RIVR', '⏎ again keeps it (' + lane(c) + ')');
await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); c = await cut();
ok(c.lanes.length === 0 && c.cur === 0, '⌘Z: one step takes the whole ask back');
await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(300); c = await cut(); ok(c.lanes.length === 1 && c.cur === 1, '⇧⌘Z: again');

await say('try it with song B'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); c = await cut();
ok(c.lanes.length === 2 && c.cur === 2 && c.lanes[1].song && c.lanes[1].song.name === 'B' && lane(c) === 'CAMP,ELK,ELK,RIVR,RIVR', 'song B: a new lane, the same shots, naming song B (' + c.lanes.map(l => l.name + ':' + (l.song ? l.song.name : '-')).join(' ') + ')');
ok(/song B is not loaded/.test(await said()), 'the line says song B is not loaded here (' + await said() + ')');
await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.keyboard.press('Home'); await p.waitForTimeout(200);
await say('drop that'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); c = await cut();
ok(lane(c) === 'ELK,ELK,RIVR,RIVR', '"drop that" drops the shot under the playhead (' + lane(c) + ')');
await say('fold into A'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); c = await cut();
ok(c.lanes.length === 1 && c.lanes[0].name === 'A' && c.cur === 1, '"fold into A": A alone (' + c.lanes.map(l => l.name) + ')');
await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); c = await cut();
ok(c.lanes.length === 2 && lane(c) === 'ELK,ELK,RIVR,RIVR', '⌘Z: the fold back, one step');

await say('show the elk and add the camp'); c = await cut();
ok(/view is not a timeline step here/.test(await said()) && /added 1 shot/.test(await said()), 'the validator leaves view out and says so; the add still runs (' + await said() + ')');
{ const B = await p.evaluate(() => window.luminaSkimDebug('band')); await p.mouse.click(B.box.x + 5, B.box.y + B.lay.L[B.lane].y + 5); await p.waitForTimeout(250); }
ok(!(await ask()).prev && lane(await cut()) === 'ELK,ELK,RIVR,RIVR', 'a press on the band lets a shown ask go');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
