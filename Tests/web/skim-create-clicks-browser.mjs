// Skim's Create: a click never adds a lane or a shot (2026-12-08: "i kept clicking, it kept adding stuff on top of
// the reel"). Before: a click on a shot of Picks made a variant with that shot off, the new lane moved the rows under
// the pointer, and the next clicks went back to Picks and made another, up to five; a press with 3 px of drift on
// Picks made one too; and a press near a lane's edge with a few px of drift, held, was read as "a new timeline" or as
// a copy into the lane beside it. Now: on Picks a click on a shot moves the playhead (Picks follows the Viewer: its
// clips go in and out in the tray); a drag that leaves the order as it was changes nothing; a shot is read as leaving
// its lane only after 24 px of travel across the lanes. A deliberate drag still makes a lane, and one ⌘Z takes it back.
// On a variant a click on a shot still takes it out (one step). The web preview in headless Chromium. Bounded (200 s).
//
//   node Tests/web/skim-create-clicks-browser.mjs [--out dir]     # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-create-clicks-browser', 200);
const oi = process.argv.indexOf('--out'), T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-create-clicks-')), CLIPS = path.join(T0, 'shoot'), OUT = oi > 0 ? path.resolve(process.argv[oi + 1]) : path.join(T0, 'shots');
fs.mkdirSync(CLIPS); fs.mkdirSync(OUT, {recursive:true});
[5, 6, 5, 6].forEach((d, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + d, '-vf', 'hue=h=' + i * 80, '-c:v', 'libvpx-vp9', '-b:v', '120k', path.join(CLIPS, 'C000' + (i + 1) + '.webm')]));
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const page = path.join(T0, 'preview.html'); execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const wait = ms => p.waitForTimeout(ms);
await p.goto('file://' + page + '?stacks=0'); await wait(800); await p.setInputFiles('input[type=file]', CLIPS);
for (let k = 0; k < 90; k++) { await wait(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await wait(400);
for (let k = 0; k < 3 && !(await p.$('[data-lumina="keybar"]')); k++) { await p.keyboard.press('Enter'); await wait(500); }
const tab = p.locator('[data-lumina="levels"] [role=tab]').nth(1); if (await tab.count()) { await tab.click(); await wait(300); }
await p.mouse.click(2, 600); await wait(200);
for (let i = 0; i < 4; i++) { await p.keyboard.press('k'); await wait(350); await p.keyboard.press('ArrowRight'); await wait(200); }
await p.keyboard.press('Meta+3'); await wait(2500);
const S = () => p.evaluate(() => window.luminaCanvas.state()), T = () => p.evaluate(() => window.luminaSkimDebug('track')), band = () => p.evaluate(() => window.luminaSkimDebug('band'));
const at = () => p.evaluate(() => { const m = /^(\d+):(\d+):(\d+)/.exec((document.querySelector('[data-lumina="reel-line"]') || {}).textContent || ''); return m ? +m[1] * 60 + +m[2] + +m[3] / 30 : -1; });
// what the film is: every lane's name and shots (clip, in, out), and the undo list's length
const film = async () => { const t = await T(); return {sig:t.lanes.map((l, k) => (l.name || k) + ':' + l.shots.map(x => x.id + '@' + (+x.a).toFixed(2) + '-' + (+x.b).toFixed(2)).join(',')).join(' | '), lanes:t.lanes.length, n:t.lanes.map(l => l.shots.length), on:t.lane, undo:t.undo}; };
const says = f => f.lanes + ' lane' + (f.lanes > 1 ? 's' : '') + ' [' + f.n.join(' ') + '], ' + f.undo + ' steps';
let B = await band(), s = await S(), F0 = await film();
ok(s.step === 'reel' && F0.lanes === 1 && F0.n[0] === 4 && B.box && B.lay, 'four shots on Create, one lane (' + says(F0) + ')');
const X = t => B.box.x + (t - B.t0) / B.L * B.box.w, Y = y => B.box.y + y, row = k => B.lay.L[k];
// the middle of shot i on the lane on show
const mid = async i => { const t = await T(), L = t.lanes[t.lane].shots; B = await band(); return X(L[i].at + L[i].len / 2); };
// back to the film as it opened (so each case below starts from it, whatever the one before did)
const back = async () => { await p.mouse.move(700, 300); for (let k = 0; k < 12 && (await film()).undo > F0.undo; k++) { await p.keyboard.press('Meta+z'); await wait(250); } B = await band(); };
await p.mouse.move(await mid(1), Y(row(0).y + 20)); await wait(200); await p.screenshot({path:path.join(OUT, '01-before-clicks.png')});

// 1. six clicks on one spot, a shot of Picks: no lane, no shot, no step; the playhead goes there
{ const x = await mid(1), y = Y(row(0).y + 12), seen = [];
  for (let i = 0; i < 6; i++) { await p.mouse.click(x, y); await wait(450); seen.push((await film()).lanes); }
  const f = await film(), t = await at(), want = (x - B.box.x) / B.box.w * B.L + B.t0;
  ok(seen.every(n => n === 1), 'six clicks on a shot of Picks: one lane after every click (' + seen.join(' ') + ')');
  ok(f.sig === F0.sig && f.undo === F0.undo, 'the film is as it was, no undo step (' + says(f) + ')');
  ok(Math.abs(t - want) < 0.4, 'the playhead is where the click was (' + t.toFixed(2) + ' s, the click at ' + want.toFixed(2) + ' s)');
  await p.screenshot({path:path.join(OUT, '02-after-six-clicks.png')}); await back(); }
// 2. the same with a few px of drift between down and up, on a shot's middle and on its edges
{ const xm = await mid(2), y = Y(row(0).y + 30), t = await T(), L = t.lanes[0].shots, spots = [[xm, 4, 2], [xm, -5, 3], [xm, 3, -4], [X(L[1].at) + 5, 4, 1], [X(L[1].at + L[1].len) - 5, -4, 2], [X(L[2].at), 2, 3]];
  for (const [x, dx, dy] of spots) { await p.mouse.move(x, y); await p.mouse.down(); await wait(30); await p.mouse.move(x + dx / 2, y + dy / 2); await wait(20); await p.mouse.move(x + dx, y + dy); await wait(40); await p.mouse.up(); await wait(450); }
  const f = await film(); ok(f.lanes === 1 && f.n[0] === 4 && f.sig.replace(/@[^,|]+/g, '') === F0.sig.replace(/@[^,|]+/g, ''), 'six clicks with 3 to 5 px of drift, on a shot and on its edges: one lane, the four shots in order (' + says(f) + ')');
  await back();   // an edge that moved a frame is a trim: taken back
  ok((await film()).sig === F0.sig, 'and what a drifting edge trimmed is back with ⌘Z'); }
// 3. a slow press near the lane's foot, the hand slipping down a few px: not "a new timeline"
{ const x = await mid(1), y0 = Y(row(0).y + row(0).h - 6); await p.mouse.move(x, y0); await p.mouse.down(); await wait(16); await p.mouse.move(x, y0 + 5); await wait(12); await p.mouse.move(x + 1, y0 + 9); await wait(600);
  const to = ((await T()).motion.snap || {}).to || null; await p.mouse.up(); await wait(500); const f = await film();
  ok(to === null && f.lanes === 1 && f.undo === F0.undo, 'pressed 6 px above the lane’s foot, 9 px of slip down, held 600 ms: not read as leaving, one lane, no step (' + JSON.stringify(to) + ', ' + says(f) + ')'); await back(); }
// 4. clicks just under the lanes (the row at the lane's foot): the playhead, nothing else
{ B = await band(); const y = B.box.y + B.box.h - 6, t0 = await at(); for (let i = 0; i < 4; i++) { await p.mouse.click(B.box.x + B.box.w * (0.2 + 0.2 * i), y); await wait(300); }
  const f = await film(), t1 = await at(); ok(f.sig === F0.sig && f.undo === F0.undo && Math.abs(t1 - t0) > 1, 'four clicks under the lanes: the playhead moves (' + t0.toFixed(1) + ' → ' + t1.toFixed(1) + ' s), one lane, no step'); await back(); }
// 5. a deliberate drag still makes a lane: a shot of Picks moved past the next is a variant, one step, one ⌘Z
{ const x0 = await mid(0), t = await T(), L = t.lanes[0].shots, x1 = X(L[1].at + L[1].len * 0.75), y = Y(row(0).y + 44);
  await p.mouse.move(x0, y); await p.mouse.down(); for (let i = 1; i <= 10; i++) { await p.mouse.move(x0 + (x1 - x0) * i / 10, y + 2); await wait(16); } await p.mouse.up(); await wait(700);
  let f = await film(); ok(f.lanes === 2 && f.on === 1 && f.n[1] === 4 && f.undo === F0.undo + 1, 'a shot of Picks dragged past the next: variant A, one step (' + says(f) + ')');
  const a = (await T()).lanes[1].shots.map(q => q.id), p0 = (await T()).lanes[0].shots.map(q => q.id); ok(a[0] === p0[1] && a[1] === p0[0], 'and the two shots changed places on it');
  await p.mouse.move(700, 300); await p.keyboard.press('Meta+z'); await wait(500); f = await film(); ok(f.sig === F0.sig && f.undo === F0.undo, '⌘Z: one lane, as it was (' + says(f) + ')');
  await p.keyboard.press('Meta+Shift+z'); await wait(500); f = await film(); ok(f.lanes === 2 && f.on === 1, '⇧⌘Z: the variant is back'); }
// 6. two lanes: clicks on Picks' row go to Picks, and more clicks there make nothing
{ B = await band(); const F1 = await film(), x = X(8), y = Y(row(0).y + row(0).h / 2), seen = [];
  for (let i = 0; i < 6; i++) { await p.mouse.click(x, y); await wait(450); B = await band(); seen.push((await film()).lanes); }
  const f = await film(); ok(seen.every(n => n === 2) && f.sig === F1.sig && f.undo === F1.undo && f.on === 0, 'with a variant there, six clicks on Picks’ row: Picks on show, still two lanes, no step (' + seen.join(' ') + ', ' + says(f) + ')');
  await p.screenshot({path:path.join(OUT, '03-two-lanes-after-clicks.png')}); }
// 7. on a variant a click on a shot still takes it out (one step), and a click on the lane's empty end makes nothing
{ B = await band(); await p.mouse.click(X(3), Y(row(1).y + row(1).h / 2)); await wait(500); let f = await film(); ok(f.on === 1, 'a click on A’s row: A on show');
  B = await band(); const F1 = await film(), x = await mid(1); await p.mouse.click(x, Y(row(1).y + 20)); await wait(600); f = await film();
  ok(f.lanes === 2 && f.n[1] === 3 && f.n[0] === 4 && f.undo === F1.undo + 1, 'on the variant a click on a shot takes it out, one step (' + says(f) + ')');
  B = await band(); const t = await T(), L = t.lanes[1].shots, end = L[L.length - 1].at + L[L.length - 1].len, F2 = await film();
  for (let i = 0; i < 4; i++) { await p.mouse.click(X(end + 1.5 + i * 0.5), Y(row(1).y + 30)); await wait(300); }
  f = await film(); ok(X(end + 1.5) < B.box.x + B.box.w && f.sig === F2.sig && f.undo === F2.undo, 'four clicks on the lane’s empty end: nothing added, no step (' + says(f) + ')'); }
// 8. a slow press near the lane's foot with slip: no new timeline; near a neighbour variant's edge: no copy into it
{ B = await band(); const F1 = await film(), x = await mid(0), y0 = Y(row(1).y + row(1).h - 5);
  await p.mouse.move(x, y0); await p.mouse.down(); await wait(16); await p.mouse.move(x, y0 + 5); await wait(12); await p.mouse.move(x + 1, y0 + 9); await wait(600); await p.mouse.up(); await wait(500);
  let f = await film(); ok(f.sig === F1.sig && f.undo === F1.undo, 'with two lanes, the same slow press and slip at the foot: nothing added (' + says(f) + ')');
  // a real one: down past the lanes and held → timeline B with a copy of the shot, one step
  B = await band(); const yF = Y(row(1).y + row(1).h + 24), y1 = Y(row(1).y + 30);
  await p.mouse.move(x, y1); await p.mouse.down(); for (let i = 1; i <= 8; i++) { await p.mouse.move(x, y1 + (yF - y1) * i / 8); await wait(30); } await wait(500);
  const to = ((await T()).motion.snap || {}).to || null; await p.mouse.up(); await wait(600); f = await film();
  ok(to && to.k === 'new' && to.taken && f.lanes === 3 && f.n[2] === 1 && f.n[1] === F1.n[1] && f.undo === F1.undo + 1, 'a shot dragged down past the lanes and held: timeline B with one shot, one step (' + says(f) + ')');
  await p.mouse.move(700, 300); await wait(300); await p.screenshot({path:path.join(OUT, '04-deliberate-new-timeline.png')});
  // B is under A now: a press at the top of A's lane that slips up... A is on show; press 3 px under B's top on B instead
  B = await band(); await p.mouse.click(X(1), Y(row(2).y + row(2).h / 2)); await wait(500); B = await band(); const F2 = await film();
  ok(F2.on === 2, 'a click on B’s row: B on show');
  const xb = await mid(0), yb = Y(row(2).y + 3); await p.mouse.move(xb, yb); await p.mouse.down(); await wait(16); await p.mouse.move(xb, yb - 5); await wait(12); await p.mouse.move(xb + 1, yb - 11); await wait(600);
  const to2 = ((await T()).motion.snap || {}).to || null; await p.mouse.up(); await wait(500); f = await film();
  ok(to2 === null && f.sig === F2.sig && f.undo === F2.undo, 'pressed 3 px under the lane’s top, 11 px of slip up onto A, held 600 ms: nothing copied into A (' + JSON.stringify(to2) + ', ' + says(f) + ')');
  await p.mouse.move(700, 300); await p.keyboard.press('Meta+z'); await wait(500); f = await film(); ok(f.lanes === 2 && f.undo === F1.undo, '⌘Z: timeline B is gone, two lanes (' + says(f) + ')'); }
// 9. what the page says a click will do
{ B = await band(); await p.mouse.click(X(8), Y(row(0).y + row(0).h / 2)); await wait(500); B = await band(); await p.mouse.move(await mid(1), Y(row(0).y + 20)); await wait(200);
  const tip = await p.$eval('[data-lumina="reel-strip"]', e => e.title), keys = await p.evaluate(() => { const e = [...document.querySelectorAll('*')].find(n => n.children.length === 0 && /drag an edge, a cut or a shot/.test(n.textContent || '')); return e ? e.textContent : ''; });
  ok(/^Click: the playhead here/.test(tip) && !/out of the film/.test(tip), 'on Picks the tip says a click moves the playhead (' + tip.slice(0, 60) + '…)');
  ok(keys && !/click a shot: out/.test(keys), 'and the keys line on Picks does not say a click takes a shot out (' + keys.slice(0, 50) + '…)'); }
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
console.log('shots: ' + OUT);
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
