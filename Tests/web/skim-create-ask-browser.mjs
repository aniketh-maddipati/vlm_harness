// Skim's Create reached by the canvas ops and by words (2026-12-07): the band's zoom, the playhead to a shot, a shot out
// of the film or back, as window.luminaCanvas ops and as whole phrases on Create's ask line (read before the planner);
// an ask's preview flows on the springs a drag uses, marks what it changed, and esc lets it go the same way; a
// playhead sent out of view is followed. The web preview in headless Chromium. Bounded (170 s).
//
//   node Tests/web/skim-create-ask-browser.mjs            # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-create-ask-browser', 170);
const T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-create-ask-')), CLIPS = path.join(T0, 'shoot'), OUT = path.join(T0, 'shots'); fs.mkdirSync(CLIPS); fs.mkdirSync(OUT);
[3.5, 12, 4, 3.5].forEach((d, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + d, '-vf', 'hue=h=' + i * 80, '-c:v', 'libvpx-vp9', '-b:v', '120k', path.join(CLIPS, 'C000' + (i + 1) + '.webm')]));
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
const S = () => p.evaluate(() => window.luminaCanvas.state()), M = () => p.evaluate(() => window.luminaSkimDebug('track').motion);
const say = () => p.evaluate(() => { const e = document.querySelector('[data-lumina="reel-ask-say"]'); return {t:e.textContent, live:e.dataset.live}; });
const ask = async q => { await p.fill('[data-lumina="reel-ask"]', q); await p.press('[data-lumina="reel-ask"]', 'Enter'); };
const out = async () => { await p.evaluate(() => document.querySelector('[data-lumina="reel-ask"]').blur()); await p.mouse.move(700, 300); };
const lens = s => s.lanes[s.on].len, n = s => s.lanes[s.on].n;

let s = await S(); ok(s.step === 'reel' && n(s) === 4 && s.band && s.band.z === 1, 'four shots on Create, the whole film on the band');
// 1. the ops
let r = await p.evaluate(() => window.luminaCanvas.do({op:'zoom', to:'in'})); s = await S(); ok(r.ok && s.band.z > 1.4 && /s across/.test(r.said[0]), 'do zoom in: ×' + s.band.z + ' (' + r.said[0] + ')');
r = await p.evaluate(() => window.luminaCanvas.do({op:'zoom', to:'in'})); await p.evaluate(() => window.luminaCanvas.do({op:'zoom', to:'in'})); s = await S();
ok(s.band.z > 3 && s.band.t0 === 0, 'two more: ×' + s.band.z + ', ' + s.band.across.toFixed(1) + ' s across from the start');
r = await p.evaluate(() => window.luminaCanvas.do({op:'go', shot:4})); await wait(200); s = await S();
ok(r.ok && Math.abs(s.band.at - 19.5) < 0.05 && s.band.t0 > 0 && s.band.at >= s.band.t0 && s.band.at <= s.band.t0 + s.band.across, 'go to shot 4: the playhead there (' + s.band.at.toFixed(2) + ' s) and the view with it (' + s.band.t0.toFixed(1) + '–' + (s.band.t0 + s.band.across).toFixed(1) + ' s)');
ok(await p.evaluate(() => window.luminaCanvas.can({op:'zoom', to:'sideways'})) === 'zoom to film, room, in or out' && /^no shot 9/.test(await p.evaluate(() => window.luminaCanvas.can({op:'go', shot:9}))), 'can: said in words');
r = await p.evaluate(() => window.luminaCanvas.do({op:'zoom', to:'film'})); s = await S(); ok(s.band.z === 1 && r.said[0] === 'the whole film', 'do zoom film: the whole film again');
const u0 = (await p.evaluate(() => window.luminaSkimDebug('track'))).undo;
// 2. the same by words, before the planner
await ask('zoom in'); await wait(150); s = await S(); let y = await say(); ok(s.band.z > 1.4 && /s across/.test(y.t) && y.live === 'false', 'asked "zoom in": done at once, nothing to keep (' + y.t + ')');
await ask('the whole film'); await wait(150); s = await S(); ok(s.band.z === 1, 'asked "the whole film"');
await ask('go to shot 3'); await wait(200); s = await S(); ok(Math.abs(s.band.at - 15.5) < 0.05, 'asked "go to shot 3": the playhead at ' + s.band.at.toFixed(2) + ' s');
ok((await p.evaluate(() => window.luminaSkimDebug('track'))).undo === u0, 'none of that is an undo step');
await ask('shot 2 out'); await wait(60); const m1 = await M(); await wait(500); s = await S(); y = await say();
ok(n(s) === 3 && s.band.off === 1 && s.lanes.length === 2 && /C0002 out/.test(y.t) && /⌘Z/.test(y.t), 'asked "shot 2 out": three shots, one waiting under the lane, on a variant (' + y.t + ')');
ok(m1.springs >= 1 || m1.frames > 0, 'the shots after it slide up (' + m1.springs + ' springs)');
await p.screenshot({path:path.join(OUT, 'ask-shot-out.png')});
await ask('put it back'); await wait(500); s = await S(); y = await say(); ok(n(s) === 4 && s.band.off === 0 && /C0002 back in/.test(y.t), 'asked "put it back": four again (' + y.t + ')');
await out(); await p.keyboard.press('Meta+z'); await wait(300); await p.keyboard.press('Meta+z'); await wait(400); s = await S();
ok(s.lanes.length === 1 && n(s) === 4 && (await p.evaluate(() => window.luminaSkimDebug('track'))).undo === u0, 'each was one step: ⌘Z twice and the film is as it was');
await ask('shot 9 out'); await wait(150); y = await say(); ok(/^no shot 9/.test(y.t), 'a shot that is not there: said, nothing changed (' + y.t + ')');
// 3. an ask the planner takes: the preview flows, marks what it changed, esc lets it go
const before = await S(), l0 = lens(before);
await ask('trim every shot to 2 seconds'); for (let k = 0; k < 20 && (await say()).live !== 'true'; k++) await wait(50);
const m2 = await M(); s = await S(); y = await say();
ok(y.live === 'true' && /⏎ keeps it/.test(y.t) && lens(s) < l0 - 5, 'asked "trim every shot to 2 seconds": shown, not kept (' + lens(s).toFixed(1) + ' s, was ' + l0.toFixed(1) + ' · ' + y.t + ')');
ok(s.band.asked === 4, 'what it changed is marked on the band: ' + s.band.asked + ' shots');
ok(m2.springs >= 1 || m2.frames > m1.frames, 'and the shots slide to their new places (' + m2.springs + ' springs)');
await wait(120); await p.screenshot({path:path.join(OUT, 'ask-preview.png')});
await p.press('[data-lumina="reel-ask"]', 'Escape'); await wait(60); const m3 = await M(); await wait(500); s = await S();
ok(Math.abs(lens(s) - l0) < 0.01 && s.band.asked === 0 && s.lanes.length === before.lanes.length, 'esc: as it was (' + lens(s).toFixed(1) + ' s), the marks gone');
ok(m3.springs >= 1 || m3.frames > m2.frames, 'and they slide back');
await ask('trim every shot to 2 seconds'); for (let k = 0; k < 20 && (await say()).live !== 'true'; k++) await wait(50);
await p.press('[data-lumina="reel-ask"]', 'Enter'); await wait(400); s = await S(); const u1 = (await p.evaluate(() => window.luminaSkimDebug('track'))).undo;
ok(lens(s) < l0 - 5 && s.band.asked === 0 && u1 === u0 + 1, '⏎ again keeps it: one undo step, the marks gone');
await out(); await p.keyboard.press('Meta+z'); await wait(60); const m4 = await M(); await wait(500); s = await S();
ok(Math.abs(lens(s) - l0) < 0.01 && (m4.springs >= 1 || m4.frames > m3.frames), '⌘Z: back, and the shots slide there (' + m4.springs + ' springs)');
ok((await M()).springs === 0, 'everything at rest');
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
console.log('shots: ' + OUT);
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
