// The Reel's canvas (2026-12-04, slice 3): lanes as views on one canvas, with Photos' op table contract
// (window.luminaCanvas: do / can / preview / ops / run / back / home / state), in a real browser. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. ⌘D copies the lane on show (a 40-shot lane in ≤ 50 ms, LUMINA_DUP_MS), the copy keeps the shots' sids; ⇧⌘D removes it; ⌘Z one step.
//   2. Dragging a lane's chip onto another reorders the lanes (one ⌘Z); the lane on show stays on show.
//   3. ⇧-click a chip: that lane beside the one on show (both videos, half each, named); ← → move both; esc steps back.
//      luminaCanvas.do({op:'compare'}) the same; ⇧esc home. No undo step for either.
//   4. can / preview say why not in a few words; run([…]) is one ⌘Z for the whole program.
//   node Tests/web/skim-canvas-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-canvas-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-canvas-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
[0, 1, 2, 3].forEach(i => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=8', '-vf', 'hue=h=' + (i + 1) * 60,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, 'C000' + (i + 1) + '.MP4')]));

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e) + ' @ ' + String(e.stack || '').split('\n').slice(0, 3).join(' / ')));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(200);
const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
{ const R = {}; F.forEach(c => { R[c.id] = Array.from({length:10}, (_, j) => [j * 0.75, j * 0.75 + 0.5, 'keep']); }); await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R); }
await p.keyboard.press('Meta+3'); await p.waitForTimeout(800);
const S = () => p.evaluate(() => window.luminaCanvas.state()), cut = () => p.evaluate(() => window.luminaSkimDebug('cut'));
const key = async (k, ms = 300) => { await p.keyboard.press(k); await p.waitForTimeout(ms); };
const names = s => s.lanes.map(l => l.name).join(',');
const sids = (c, k) => c.lanes[k - 1].shots.map(x => x.sid).join(',');

let s = await S();
ok(s && s.step === 'reel' && s.lanes.length === 1 && s.lanes[0].n === 40 && s.view.kind === 'lanes', 'the Reel: Picks, 40 shots, the lanes view (' + JSON.stringify(s && {n:s.lanes.map(l => l.n), view:s.view}) + ')');
await key('v'); await key('Meta+d'); s = await S(); let c = await cut();
ok(names(s) === 'Picks,A,B' && s.on === 2 && s.lanes[2].n === 40, 'V then ⌘D: A, and B a copy of it, on show (' + names(s) + ', on ' + s.on + ')');
ok(s.ms && s.ms.op === 'dup' && s.ms.ms <= +(process.env.LUMINA_DUP_MS || 50), '⌘D on a 40-shot lane: ' + (s.ms ? s.ms.ms.toFixed(1) : '?') + ' ms (≤ ' + (process.env.LUMINA_DUP_MS || 50) + ')');
ok(sids(c, 1) === sids(c, 2) && /^s\d+/.test(sids(c, 2)), 'the copy keeps the shots’ sids (the same shot in two versions)');
await key('Meta+Shift+d'); s = await S(); ok(names(s) === 'Picks,A' && s.on === 1, '⇧⌘D removes the lane on show (' + names(s) + ')');
await key('Meta+z'); s = await S(); ok(names(s) === 'Picks,A,B' && s.on === 2, '⌘Z: B back, on show');

await key('Meta+d'); s = await S(); ok(names(s) === 'Picks,A,B,C' && s.on === 3, '⌘D again: C');
await p.dragAndDrop('[data-lumina="reel-cut"][data-cut="3"]', '[data-lumina="reel-cut"][data-cut="1"]'); await p.waitForTimeout(300); s = await S();
ok(names(s) === 'Picks,C,A,B' && s.on === 1, 'C’s chip dropped on A’s: C first, still on show (' + names(s) + ', on ' + s.on + ')');
await key('Meta+z'); s = await S(); ok(names(s) === 'Picks,A,B,C' && s.on === 3, '⌘Z: the order back (' + names(s) + ')');

await p.click('[data-lumina="reel-cut"][data-cut="1"]', {modifiers:['Shift']}); await p.waitForTimeout(500); s = await S();
const pic = () => p.evaluate(() => ['reel-a', 'reel-b'].map(n => { const v = document.querySelector('[data-lumina="' + n + '"]'); return {w:v.style.width, l:v.style.left, o:v.style.opacity}; }));
const lab = () => p.evaluate(() => ['a', 'b'].map(n => (document.querySelector('[data-lumina="reel-compare-' + n + '"]') || {}).innerText || ''));
let P = await pic(), Lb = await lab();
ok(s.view.kind === 'compare' && s.view.a === 3 && s.view.b === 1, '⇧-click A while on C: C beside A (' + JSON.stringify(s.view) + ')');
ok(P[0].w === '50%' && P[1].w === '50%' && P[1].l === '50%' && P[0].o === '1' && P[1].o === '1', 'both videos show, half each (' + JSON.stringify(P) + ')');
ok(/^C · shot 1 of 40/.test(Lb[0]) && /^A · shot 1 of 40/.test(Lb[1]), 'each side named, at the same shot (' + Lb.join(' | ') + ')');
await key('ArrowRight'); await key('ArrowRight'); Lb = await lab(); ok(/shot 3 of 40/.test(Lb[0]) && /shot 3 of 40/.test(Lb[1]), '→ → moves both (' + Lb.join(' | ') + ')');
await key('Escape'); s = await S(); P = await pic();
ok(s.step === 'reel' && s.view.kind === 'lanes' && P[0].w === '100%', 'esc steps back to the lanes (still on the Reel)');
let r = await p.evaluate(() => window.luminaCanvas.do({op:'compare', a:'A', b:'B'})); s = await S();
ok(r.ok && s.view.kind === 'compare' && s.view.a === 1 && s.view.b === 2, 'luminaCanvas.do compare A B (' + r.crumb + ')');
await key('Shift+Escape'); s = await S(); ok(s.view.kind === 'lanes' && s.step === 'reel', '⇧esc home');
await key('Meta+z'); s = await S(); ok(names(s) === 'Picks,A,B', '⌘Z after the compares undoes ⌘D (compare made no step): ' + names(s));
await key('Meta+Shift+z');

ok(await p.evaluate(() => window.luminaCanvas.can({op:'remove', lane:0})) === 'Picks follows the Viewer · it stays', 'can: Picks can’t be removed, in words');
ok(await p.evaluate(() => window.luminaCanvas.can({op:'dup', foo:1})) === 'dup takes no foo', 'can: an arg the op does not take');
ok(await p.evaluate(() => window.luminaCanvas.can({op:'order', lane:'Z', to:1})) === 'no lane Z', 'can: a lane that is not there');
{ const pv = await p.evaluate(() => window.luminaCanvas.preview({op:'fold', lane:'B'})); ok(pv.ok && pv.say === 'fold into B' && pv.change === true, 'preview: words, nothing changed (' + JSON.stringify(pv) + ')'); }
ok((await p.evaluate(() => window.luminaCanvas.ops())).map(o => o.name).join(',') === 'lane,dup,remove,order,compare,fold,back,zoom,go,shot', 'ops: the table');
r = await p.evaluate(() => window.luminaCanvas.run([{op:'dup', lane:'A'}, {op:'fold', lane:'D'}])); s = await S();
ok(r.ok && names(s) === 'Picks,D' && s.on === 1, 'run: a copy of A, then fold into it (' + names(s) + ')');
await key('Meta+z'); s = await S(); ok(names(s) === 'Picks,A,B,C', 'one ⌘Z takes the whole program back (' + names(s) + ')');
if (process.env.LUMINA_SHOT) { await p.evaluate(() => window.luminaCanvas.do({op:'lane', v:'C'})); await p.waitForTimeout(200); await key('Backspace'); await key('Backspace'); await p.evaluate(() => window.luminaCanvas.do({op:'compare', a:'C', b:'A'})); await p.waitForTimeout(600); await p.screenshot({path:process.env.LUMINA_SHOT}); }
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
