// Skim's Create: the lane on show is a row of blocks to take hold of (72 px, each shot's picture in it), the grab zones
// are wide and drawn under the pointer, and a drag has weight: the shot lifts and follows the hand, the ones it passes
// slide to their places on a spring, an edge that snaps shows a line of light, let go it settles, esc springs back.
// With Reduce motion nothing springs. The web preview in headless Chromium. Bounded (170 s).
//
//   node Tests/web/skim-create-motion-browser.mjs            # needs ffmpeg and Playwright's Chromium
//   node Tests/web/skim-create-motion-browser.mjs reduce     # the same with prefers-reduced-motion
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
const REDUCE = process.argv[2] === 'reduce';
deadline('skim-create-motion-browser', 170);
const T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-create-')), CLIPS = path.join(T0, 'shoot'), OUT = path.join(T0, 'shots'); fs.mkdirSync(CLIPS); fs.mkdirSync(OUT);
[3.5, 12, 4, 3.5].forEach((d, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + d, '-vf', 'hue=h=' + i * 80, '-c:v', 'libvpx-vp9', '-b:v', '120k', path.join(CLIPS, 'C000' + (i + 1) + '.webm')]));
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'check-create-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}, reducedMotion:REDUCE ? 'reduce' : 'no-preference'});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', CLIPS);
for (let k = 0; k < 90; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(400);
const wait = ms => p.waitForTimeout(ms);
const cut = () => p.evaluate(() => (window.luminaSkimDebug('cut').text || '').split('\n').filter(l => /^shot /.test(l)).map(l => ({clip:(l.match(/clip:(\S+?)@/) || [])[1], a:+(l.match(/ in:([\d.]+)/) || [])[1], b:+(l.match(/ out:([\d.]+)/) || [])[1]})));
const dbg = () => p.evaluate(() => { const d = window.luminaSkimDebug('track'); return {motion:d.motion, lane:d.lane, lanes:d.lanes.length}; });
// four clips into the film from Sort
for (let k = 0; k < 3 && !(await p.$('[data-lumina="keybar"]')); k++) { await p.keyboard.press('Enter'); await wait(500); }
const clipsTab = p.locator('[data-lumina="levels"] [role=tab]').nth(1); if (await clipsTab.count()) { await clipsTab.click(); await wait(300); }
await p.mouse.click(2, 600); await wait(200);
for (let i = 0; i < 4; i++) { await p.keyboard.press('k'); await wait(350); await p.keyboard.press('ArrowRight'); await wait(200); }
await p.keyboard.press('Meta+3'); await wait(2500);
let S = await cut(), d = await dbg(); console.log('cut: ' + JSON.stringify(S) + ' · ' + JSON.stringify(d.motion));
ok(S.length === 4, 'four shots in the film');
ok(d.motion.lay && d.motion.lay.h === 72, 'the lane on show is 72 px tall: ' + JSON.stringify(d.motion.lay));
const band = await p.evaluate(() => { const r = document.querySelector('[data-lumina="reel-strip"]').getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; });
const lens = S.map(s => s.b - s.a), tot = lens.reduce((a, x) => a + x, 0), at = lens.map((_, i) => lens.slice(0, i).reduce((a, x) => a + x, 0)), X = t => band.x + t / tot * band.w, ly = band.y + d.motion.lay.y + 20;
ok(d.motion.pics >= 1, 'the blocks carry the shots’ pictures: ' + d.motion.pics);
await p.screenshot({path:path.join(OUT, 'create-blocks.png')});
// grips under the pointer
await p.mouse.move(X(at[1]) + 12, ly); await wait(150); ok((await dbg()).motion.hot === 'in:1', '12 px inside a shot’s start: its edge is hot (' + (await dbg()).motion.hot + ')');
await p.mouse.move(X(at[2]) - 6, ly); await wait(150); ok((await dbg()).motion.hot === 'roll:1', '6 px from a cut: the cut is hot (' + (await dbg()).motion.hot + ')');
await p.mouse.move(X(at[1] + lens[1] / 2), ly); await wait(150); ok((await dbg()).motion.hot === 'move:1', 'the middle of a shot: the shot is hot (' + (await dbg()).motion.hot + ')');
await p.screenshot({path:path.join(OUT, 'create-hot.png'), clip:{x:0, y:Math.max(0, band.y - 60), width:1440, height:Math.min(260, 900 - band.y + 60)}});
// move shot 1 (the first) past the second: lift, the others slide, then it settles
const frames = () => p.evaluate(() => new Promise(res => { const ts = []; let t0 = performance.now(), last = t0; const f = now => { ts.push(now - last); last = now; if (now - t0 < 600) requestAnimationFrame(f); else res(ts.slice(1)); }; requestAnimationFrame(f); }));
const x0 = X(at[0] + lens[0] / 2), x1 = X(at[1] + lens[1] * 0.75);
await p.mouse.move(x0, ly); await p.mouse.down(); for (let i = 1; i <= 12; i++) { await p.mouse.move(x0 + (x1 - x0) * i / 12, ly + 2); await wait(16); }
d = await dbg(); console.log('mid-drag: ' + JSON.stringify(d.motion));
ok(d.motion.lifted, 'a shot under the hand is lifted');
ok(REDUCE ? d.motion.springs === 0 : d.motion.springs >= 1 || d.motion.frames > 0, REDUCE ? 'Reduce motion: nothing springs' : 'the shot it passed slides on a spring (' + d.motion.springs + ' live, ' + d.motion.frames + ' frames so far)');
await p.screenshot({path:path.join(OUT, REDUCE ? 'create-drag-reduce.png' : 'create-drag.png'), clip:{x:0, y:Math.max(0, band.y - 60), width:1440, height:Math.min(260, 900 - band.y + 60)}});
const fp = frames(); await p.mouse.up(); const ts = await fp; await wait(300);
d = await dbg(); const S2 = await cut(), s = ts.slice().sort((a, b) => a - b), p95 = s[Math.floor(s.length * 0.95)] || 0;
ok(S2.length === 4 && S2[0].clip === S[1].clip && S2[1].clip === S[0].clip, 'let go: the shot is in its new place (' + S2.map(x => x.clip).join(' ') + ')');
ok(d.motion.springs === 0 && !d.motion.lifted, 'and everything has come to rest (' + d.motion.springs + ' springs)');
ok(p95 <= 34, 'frames while it settles: p95 ' + p95.toFixed(1) + ' ms (' + ts.length + ' frames, max ' + Math.max(...ts).toFixed(1) + ')');
ok(d.lanes === 2, 'a move on Picks made a variant, as before (' + d.lanes + ' lanes)');
// esc mid-drag: back where it was
const S3 = await cut(), d3 = await dbg(), bandB = await p.evaluate(() => document.querySelector('[data-lumina="reel-strip"]').getBoundingClientRect().y), ly2 = bandB + d3.motion.lay.y + 20;
await p.mouse.move(x0, ly2); await p.mouse.down(); for (let i = 1; i <= 10; i++) { await p.mouse.move(x0 + (x1 - x0) * i / 10, ly2 + 2); await wait(16); }
await p.keyboard.press('Escape'); await wait(60); const dm = await dbg(); await p.mouse.up(); await wait(700);
const S4 = await cut(); d = await dbg();
ok(JSON.stringify(S4) === JSON.stringify(S3) && d.motion.springs === 0, 'esc mid-drag: the cut is as it was, at rest (' + (REDUCE ? 'no springs' : dm.motion.springs + ' springs on the way back') + ')');
// a trim that snaps to the playhead flashes a line
await p.keyboard.press('Home'); await wait(300);
const band2 = await p.evaluate(() => { const r = document.querySelector('[data-lumina="reel-strip"]').getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; }), ly3 = band2.y + (await dbg()).motion.lay.y + 20;   // the band grew a lane: measured again
const S5 = await cut(), l5 = S5.map(x => x.b - x.a), t5 = l5.reduce((a, x) => a + x, 0), X5 = t => band2.x + t / t5 * band2.w;
await p.mouse.click(X5(l5[0] * 0.5), band2.y + band2.h - 6); await wait(300);   // the playhead in the middle of shot 1 (the beats row seeks)
const ex = X5(l5[0]) - 6, tx = X5(l5[0] * 0.5);
await p.mouse.move(ex, ly3); await p.mouse.down(); for (let i = 1; i <= 14; i++) { await p.mouse.move(ex + (tx - ex) * i / 14, ly3); await wait(12); }
d = await dbg(); console.log('trim: ' + JSON.stringify(d.motion));
ok(d.motion.tick && /^(out|roll):0$/.test(d.motion.hot), 'an edge that snaps to the playhead shows its line (' + d.motion.hot + ')');
await p.screenshot({path:path.join(OUT, 'create-snap.png'), clip:{x:0, y:Math.max(0, band2.y - 60), width:1440, height:Math.min(260, 900 - band2.y + 60)}});
await p.keyboard.press('Escape'); await wait(100); await p.mouse.up(); await wait(400);
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
