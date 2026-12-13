// Skim's Create: a shot dragged to the lanes' edge and held starts a new timeline (2026-12-07: "if i drag and i want to
// create a new timeline i can do that with the right kind of drag and hold? it has to be sensitive to the boundary").
// Past the last lane's foot a dotted lane opens; held 350 ms it is taken, let go then and the timeline is there with a
// copy of the shot (one ⌘Z); let go sooner and nothing changed. A hand going down fast is read before the foot; once
// read it stays read until well inside again. Onto another variant's lane and held: the shot is copied into it, where
// the hand is. The web preview in headless Chromium. Bounded (170 s).
//
//   node Tests/web/skim-create-newlane-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-create-newlane-browser', 170);
const T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-create-newlane-')), CLIPS = path.join(T0, 'shoot'), OUT = path.join(T0, 'shots'); fs.mkdirSync(CLIPS); fs.mkdirSync(OUT);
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
const S = () => p.evaluate(() => window.luminaCanvas.state()), T = () => p.evaluate(() => window.luminaSkimDebug('track'));
const band = () => p.evaluate(() => window.luminaSkimDebug('band'));
const to = async () => ((await T()).motion.snap || {}).to || null;
// the band's place on the page; a lane's rows; the middle of shot i (1-based) on the lane on show
let B = await band(), s = await S();
ok(s.step === 'reel' && s.lanes.length === 1 && s.lanes[0].n === 4 && B.box && B.lay, 'four shots on Create, one lane · band ' + JSON.stringify(B.box && {w:Math.round(B.box.w), h:Math.round(B.box.h)}));
const X = t => B.box.x + (t - B.t0) / B.L * B.box.w, Y = y => B.box.y + y;
const mid = [2.5, 8, 13.5, 19].map(X), row = k => B.lay.L[k], foot = () => { const r = B.lay.L[s.lanes.length - 1]; return r.y + r.h; };
const yIn = row(0).y + 40, H0 = B.box.h, F = foot(), u0 = (await T()).undo;
const slow = async (x0, y0, x1, y1, n = 8, ms = 30) => { for (let i = 1; i <= n; i++) { await p.mouse.move(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); await wait(ms); } };

// 1. slowly down: nothing just past the foot, read 12 px past it, kept until well inside again
await p.mouse.move(mid[1], Y(yIn)); await p.mouse.down(); await slow(mid[1], Y(yIn), mid[1] + 6, Y(foot() + 5), 10, 40);
ok((await to()) === null, 'slowly, 5 px past the lane\'s foot: not read as leaving');
await slow(mid[1] + 6, Y(foot() + 5), mid[1] + 6, Y(foot() + 13), 3, 40); let a = await to(); B = await band();
ok(a && a.k === 'new' && !a.taken && a.name === 'A', '13 px past: on its way to a new timeline (' + JSON.stringify(a) + ')');
ok(B.box.h > H0 + 30 && B.lay.L.length === 2, 'a dotted lane opens under the last: the band ' + Math.round(H0) + ' → ' + Math.round(B.box.h) + ' px');
ok(/^hold · a new timeline$/.test(((await T()).motion.snap || {}).chip || ''), 'the chip says what a hold will do');
await p.screenshot({path:path.join(OUT, 'new-timeline-offered.png')});
await slow(mid[1] + 6, Y(F + 13), mid[1] + 6, Y(F - 10), 4, 40); ok(((await to()) || {}).k === 'new', 'back 10 px inside: still read (no chatter at the edge)');
await slow(mid[1] + 6, Y(F - 10), mid[1] + 6, Y(F - 20), 3, 40); B = await band(); ok((await to()) === null && Math.abs(B.box.h - H0) < 1, '20 px inside: back on its lane, the dotted lane gone');
// 2. let go before the hold: nothing changed
await slow(mid[1] + 6, Y(F - 20), mid[1] + 6, Y(F + 20), 4, 30); ok(((await to()) || {}).taken === false, 'out again: offered, not taken yet');
await p.mouse.up(); await wait(500); s = await S(); B = await band();
ok(s.lanes.length === 1 && s.lanes[0].n === 4 && (await T()).undo === u0 && Math.abs(B.box.h - H0) < 1, 'let go before the hold: nothing changed, no undo step');
// 2b. a hand going down fast is read before the foot
await p.mouse.move(mid[2], Y(yIn)); await p.mouse.down(); await p.mouse.move(mid[2], Y(yIn + 10)); await wait(16);
for (let y = yIn + 10; y <= F - 8; y += 14) { await p.mouse.move(mid[2], Y(y)); await wait(16); }
await p.mouse.move(mid[2], Y(F - 8)); a = await to(); ok(a && a.k === 'new', 'a hand going down fast, 8 px before the lane\'s foot: already read as leaving (' + JSON.stringify(a) + ')');
await p.keyboard.press('Escape'); await wait(200); await p.mouse.up(); await wait(400); s = await S(); ok(s.lanes.length === 1 && (await T()).undo === u0, 'esc: nothing changed');
// 3. held: taken; let go: a new timeline with a copy of the shot, the lane on show as it was
await p.mouse.move(mid[1], Y(yIn)); await p.mouse.down(); await slow(mid[1], Y(yIn), mid[1], Y(F + 20), 8, 30); await wait(450); a = await to();
ok(a && a.taken && /^timeline A · let go$/.test((await T()).motion.snap.chip), 'held 450 ms: taken (' + (await T()).motion.snap.chip + ')');
await p.screenshot({path:path.join(OUT, 'new-timeline-taken.png')});
await p.mouse.up(); await wait(600); s = await S(); B = await band();
ok(s.lanes.length === 2 && s.on === 0 && s.lanes[0].n === 4 && s.lanes[1].n === 1 && s.lanes[1].name === 'A', 'let go: timeline A with one shot, Picks still four and still on show (' + JSON.stringify(s.lanes.map(l => l.name + ':' + l.n)) + ')');
ok((await T()).undo === u0 + 1, 'one undo step');
{ const c = await p.evaluate(() => window.luminaSkimDebug('cut').text); ok(/C0002/.test(c.split(/lane/i).pop() || ''), 'and it is C0002'); }
await p.screenshot({path:path.join(OUT, 'new-timeline-there.png')});
// 4. with A there, the lanes below are where the hand goes next
B = await band(); s = await S();
await p.mouse.move(mid[2], Y(yIn)); await p.mouse.down(); await slow(mid[2], Y(yIn), mid[2], Y(row(0).y + row(0).h - 8), 4, 40);
// 5. onto lane A's row, held: copied into it where the hand is
await slow(mid[2], Y(row(0).y + row(0).h - 8), mid[2], Y(row(1).y + row(1).h / 2), 4, 60); a = await to();
ok(a && a.k === 1 && a.name === 'A', 'over lane A: on its way into it (' + JSON.stringify(a) + ')');
await wait(450); a = await to(); ok(a && a.taken && a.i === 1, 'held: taken, after the shot already there (place ' + (a && a.i) + ')');
await p.mouse.up(); await wait(600); s = await S();
ok(s.lanes.length === 2 && s.lanes[1].n === 2 && s.lanes[0].n === 4 && s.on === 0 && (await T()).undo === u0 + 2, 'let go: A has two shots, Picks as it was, one more step');
// 6. past the last lane with A there: timeline B; esc lets go
B = await band(); await p.mouse.move(mid[3], Y(yIn)); await p.mouse.down(); await slow(mid[3], Y(yIn), mid[3], Y(row(1).y + row(1).h + 22), 8, 30); a = await to();
ok(a && a.k === 'new' && a.name === 'B', 'past lane A: a new timeline, B');
await p.keyboard.press('Escape'); await wait(300); await p.mouse.up(); await wait(300); s = await S(); const B2 = await band();
ok(s.lanes.length === 2 && (await T()).undo === u0 + 2 && Math.abs(B2.box.h - B.box.h) < 1, 'esc: let go of, nothing changed');
// 7. ⌘Z twice: as it began
await p.mouse.move(700, 300); await p.keyboard.press('Meta+z'); await wait(300); await p.keyboard.press('Meta+z'); await wait(500); s = await S();
ok(s.lanes.length === 1 && s.lanes[0].n === 4, '⌘Z twice: one lane, four shots');
// 8. an ordinary move still moves (the hand stays on the lane)
B = await band(); await p.mouse.move(mid[0], Y(yIn)); await p.mouse.down(); await slow(mid[0], Y(yIn), mid[1] + 40, Y(yIn + 8), 8, 30); ok((await to()) === null, 'a move along the lane, 8 px of drift down: still a move');
await p.mouse.up(); await wait(600); s = await S(); ok(s.lanes.length === 2 && s.lanes[1].n === 4, 'and it lands as a move (a variant with all four)');
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
console.log('shots: ' + OUT);
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
