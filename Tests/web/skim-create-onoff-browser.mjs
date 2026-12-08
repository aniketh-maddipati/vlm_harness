// Skim's Create in Import's grammar (2026-12-07: "model reel after import with toggles, dotted line add boxes and easy
// click on and off"; then "Yes" to a click anywhere on a block): a click on a shot of the lane on show takes it out:
// the rest close up and the shot waits on the shelf under the lane as a dotted tile; a click there puts it back in the
// film's order. One undo step each. A drag still moves a shot; the row at the lane's foot is where the playhead moves. On Picks, which follows the Viewer, the first off makes a variant. The shelf ends in a dotted
// "Add a shot" box (the Viewer on every clip, esc comes back), and the variant button is a dotted box too.
// The lanes are tiles, Each lane in turn and Fold are switches, and the song is a switch with one dotted box that adds it.
// The web preview in headless Chromium. Bounded (200 s).
//
//   node Tests/web/skim-create-onoff-browser.mjs [--out dir]     # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-create-onoff-browser', 200);
const oi = process.argv.indexOf('--out'), T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-onoff-')), CLIPS = path.join(T0, 'shoot'), OUT = oi > 0 ? path.resolve(process.argv[oi + 1]) : path.join(T0, 'shots');
fs.mkdirSync(CLIPS); fs.mkdirSync(OUT, {recursive:true});
[4, 6, 5, 4].forEach((d, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + d, '-vf', 'hue=h=' + i * 80, '-c:v', 'libvpx-vp9', '-b:v', '120k', path.join(CLIPS, 'C000' + (i + 1) + '.webm')]));
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const page = path.join(T0, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', CLIPS);
for (let k = 0; k < 90; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(400);
const wait = ms => p.waitForTimeout(ms);
const cut = () => p.evaluate(() => (window.luminaSkimDebug('cut').text || '').split('\n').filter(l => /^shot /.test(l)).map(l => ({clip:(l.match(/clip:(\S+?)@/) || [])[1], a:+(l.match(/ in:([\d.]+)/) || [])[1], b:+(l.match(/ out:([\d.]+)/) || [])[1]})));
const dbg = () => p.evaluate(() => { const d = window.luminaSkimDebug('track'); return {motion:d.motion, lane:d.lane, lanes:d.lanes.length, undo:d.undo}; });
const offs = () => p.$$eval('[data-lumina="reel-off"]', E => E.map(e => ({t:e.textContent.replace(/\s+/g, ' ').trim(), kind:e.getAttribute('data-kind'), dash:getComputedStyle(e).borderTopStyle, on:e.getAttribute('aria-checked')})));
const names = S => S.map(x => x.clip).join(' ');
for (let k = 0; k < 3 && !(await p.$('[data-lumina="keybar"]')); k++) { await p.keyboard.press('Enter'); await wait(500); }
const clipsTab = p.locator('[data-lumina="levels"] [role=tab]').nth(1); if (await clipsTab.count()) { await clipsTab.click(); await wait(300); }
await p.mouse.click(2, 600); await wait(200);
for (let i = 0; i < 4; i++) { await p.keyboard.press('k'); await wait(350); await p.keyboard.press('ArrowRight'); await wait(200); }
await p.keyboard.press('Meta+3'); await wait(2500);

// 1. the film as it opens: four shots on Picks, a shelf with only the dotted add box
let S = await cut(), d = await dbg(); const S0 = S;
ok(S.length === 4 && d.lanes === 1, 'four shots on Picks (' + names(S) + ')');
const add = await p.$eval('[data-lumina="reel-add"]', e => ({t:e.textContent.trim(), dash:getComputedStyle(e).borderTopStyle, h:Math.round(e.getBoundingClientRect().height)})).catch(() => null);
ok(add && /Add a shot/.test(add.t) && add.dash === 'dashed', 'under the lane: a dotted "Add a shot" box (' + JSON.stringify(add) + ')');
ok((await offs()).length === 0, 'nothing is off yet');
const band = async () => p.evaluate(() => { const r = document.querySelector('[data-lumina="reel-strip"]').getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; });
// the middle of shot i's block
// (the band's width is the longest lane's length)
const lane = () => p.evaluate(() => { const d = window.luminaSkimDebug('track'), end = L => L.shots.length ? L.shots[L.shots.length - 1].at + L.shots[L.shots.length - 1].len : 0; return {shots:d.lanes[d.lane].shots, span:Math.max(...d.lanes.map(end)), y:d.motion.lay.y}; });
const sw = async i => { const B = await band(), L = await lane(), x = L.shots[i]; return {x:B.x + (x.at + x.len / 2) / L.span * B.w, y:B.y + L.y + 30}; };
const at = () => p.evaluate(() => { const m = /^(\d+):(\d+):(\d+)/.exec((document.querySelector('[data-lumina="reel-line"]') || {}).textContent || ''); return m ? +m[1] * 60 + +m[2] + +m[3] / 30 : -1; });
let q = await sw(1); await p.mouse.move(q.x, q.y); await wait(150);
const tip = await p.$eval('[data-lumina="reel-strip"]', e => e.title);
ok((await dbg()).motion.hot === 'move:1' && /^Click: out of the film/.test(tip), 'the pointer on a shot: the tip says a click takes it out (' + tip.slice(0, 44) + '…)');
// the row at the lane's foot seeks, and takes nothing out
{ const B = await band(), t0 = await at(); await p.mouse.click(B.x + B.w * 0.62, B.y + B.h - 6); await wait(400); const t1 = await at(), S1 = await cut();
  ok(t1 > t0 + 5 && S1.length === 4 && (await dbg()).lanes === 1, 'a click on the row at the lane’s foot moves the playhead (' + t0.toFixed(1) + ' → ' + t1.toFixed(1) + ' s) and nothing else');
  await p.mouse.move(B.x + B.w * 0.3, B.y + B.h - 6); await wait(100); const tp = await p.$eval('[data-lumina="reel-strip"]', e => e.title + ' | ' + e.style.cursor); ok(/move the playhead \| ew-resize/.test(tp), 'and says so (' + tp + ')'); }
q = await sw(1); await p.mouse.move(q.x, q.y); await wait(100);
await p.screenshot({path:path.join(OUT, '01-create-before.png')});

// 2. one click: the shot is out, dotted on the shelf; on Picks that made a variant
await p.mouse.click(q.x, q.y); await wait(120); const mid = await dbg(); await wait(700);
S = await cut(); d = await dbg(); let O = await offs();
ok(S.length === 3 && names(S) === [S0[0], S0[2], S0[3]].map(x => x.clip).join(' '), 'one click on the shot: the film is the other three, in order (' + names(S) + ')');
ok(d.lanes === 2 && d.lane === 1, 'Picks follows the Viewer, so it is a variant (' + d.lanes + ' lanes, on ' + d.lane + ')');
ok(O.length === 1 && O[0].kind === 'off' && O[0].dash === 'dashed' && O[0].on === 'false' && O[0].t.includes('C0002') && /off/.test(O[0].t), 'the shot waits on the shelf, dotted: ' + JSON.stringify(O));
ok(d.motion.shelf.off === 1 && d.undo === mid.undo, 'one step (' + d.undo + ' on the undo list)');
ok(mid.motion.springs >= 1 || mid.motion.frames > 0, 'the shots after it close up on the spring (' + mid.motion.springs + ' live)');
ok(d.motion.springs === 0, 'and come to rest');
await p.mouse.move(5, 5); await wait(100); await p.screenshot({path:path.join(OUT, '02-create-one-off.png')});

// 3. a click on the dotted tile: back where it was
await p.click('[data-lumina="reel-off"]'); await wait(700);
S = await cut(); d = await dbg(); O = await offs();
ok(S.length === 4 && names(S) === names(S0), 'a click on the dotted tile: back in its place (' + names(S) + ')');
ok(O.length === 0 && d.motion.shelf.off === 0, 'the shelf is empty again');

// 4. undo walks it back: off again, then no variant
await p.mouse.click(2, 600); await p.keyboard.press('Meta+z'); await wait(500);
S = await cut(); O = await offs(); ok(S.length === 3 && O.length === 1, '⌘Z: off again (' + names(S) + ')');
await p.keyboard.press('Meta+z'); await wait(500); d = await dbg(); S = await cut();
ok(d.lanes === 1 && S.length === 4, '⌘Z again: Picks alone, four shots');
await p.keyboard.press('Meta+Shift+z'); await wait(500); d = await dbg(); S = await cut(); O = await offs();
ok(d.lanes === 2 && S.length === 3 && O.length === 1, '⇧⌘Z: the variant with one shot off');

// 5. two off, back on in another order
q = await sw(0); await p.mouse.click(q.x, q.y); await wait(600);
S = await cut(); O = await offs(); ok(S.length === 2 && O.length === 2, 'a second shot off: two play, two wait (' + names(S) + ' | ' + O.map(o => o.t).join(', ') + ')');
await p.locator('[data-lumina="reel-off"]').nth(0).click(); await wait(600);
S = await cut(); ok(names(S) === [S0[1], S0[2], S0[3]].map(x => x.clip).join(' '), 'the second shot back first: before the third, as in the film (' + names(S) + ')');
await p.locator('[data-lumina="reel-off"]').nth(0).click(); await wait(600);
S = await cut(); ok(names(S) === names(S0), 'both back: the film as it was (' + names(S) + ')');

let S2;
// 6. still a lane to take hold of: a drag on a block's middle moves it and takes nothing out
{ const B = await band(), L = await lane(), ly = B.y + L.y + 44, x0 = B.x + (L.shots[0].at + L.shots[0].len / 2) / L.span * B.w, x1 = B.x + (L.shots[1].at + L.shots[1].len * 0.75) / L.span * B.w;
  await p.mouse.move(x0, ly); await p.mouse.down(); for (let i = 1; i <= 10; i++) { await p.mouse.move(x0 + (x1 - x0) * i / 10, ly + 2); await wait(16); } await p.mouse.up(); await wait(700);
  S2 = await cut(); ok(S2.length === 4 && S2[0].clip === S[1].clip && S2[1].clip === S[0].clip && (await offs()).length === 0, 'a drag on a block still moves it (' + names(S2) + ')'); }
// the lane's last shot stays: three off, and a click on the one left seeks
for (let k = 0; k < 3; k++) { q = await sw(0); await p.mouse.click(q.x, q.y); await wait(500); }
S = await cut(); ok(S.length === 1 && (await offs()).length === 3, 'three off: one plays, three wait');
q = await sw(0); await p.mouse.click(q.x, q.y); await wait(400); S = await cut(); ok(S.length === 1, 'a click on the last shot leaves it in');
await p.mouse.move(5, 5); await p.screenshot({path:path.join(OUT, '04-create-three-off.png')});
for (let k = 0; k < 3; k++) { await p.locator('[data-lumina="reel-off"]').nth(0).click(); await wait(500); }
S = await cut(); ok(S.length === 4 && names(S) === names(S2), 'all three back: the film as it was (' + names(S) + ')');

// 7. the dotted boxes: the variant button, and Add a shot goes to the Viewer on every clip and comes back
const vr = await p.$eval('[data-lumina="reel-variant"]', e => getComputedStyle(e).borderTopStyle).catch(() => '-');
ok(vr === 'dashed', 'the variant button is a dotted box (' + vr + ')');
await p.click('[data-lumina="reel-add"]'); await wait(900);
const vw = await p.evaluate(() => ({reel:!!document.querySelector('[data-lumina="reel"]'), all:(document.querySelector('[data-lumina="strip-all"]') || {getAttribute:() => null}).getAttribute('aria-checked'), view:!!document.querySelector('[data-lumina="viewer-bar"]')}));
ok(!vw.reel && vw.view && vw.all === 'true', 'Add a shot: the Viewer, its strip on every clip (' + JSON.stringify(vw) + ')');
await p.screenshot({path:path.join(OUT, '03-add-a-shot-viewer.png')});
await p.keyboard.press('Escape'); await wait(900);
ok(await p.$('[data-lumina="reel"]') !== null, 'esc: back on Create');
// 8. the rest of the row in the same grammar: lanes are tiles, + Variant their dotted box, Each lane in turn and Fold
//    are switches (off = dotted), and the song is a switch: a click takes it out, the dotted box under the lane adds one
const sty = sel => p.$eval(sel, e => { const c = getComputedStyle(e); return {h:Math.round(e.getBoundingClientRect().height), border:c.borderTopStyle, outline:c.outlineStyle, role:e.getAttribute('role'), on:e.getAttribute('aria-checked'), t:(e.innerText || '').replace(/\s+/g, ' ').trim()}; }).catch(() => null);
{ const T = await p.$$eval('[data-lumina="reel-cut"]', E => E.map(e => ({h:Math.round(e.getBoundingClientRect().height), t:(e.innerText || '').replace(/\s+/g, ' ').trim(), pic:!!e.querySelector('img'), on:e.getAttribute('aria-checked')})));
  ok(T.length === 2 && T.every(x => x.h === 44 && x.pic) && /^Picks \d\d:\d\d/.test(T[0].t) && /^A \d\d:\d\d/.test(T[1].t) && T[1].on === 'true', 'the lanes are tiles: a picture, the name, the length (' + JSON.stringify(T) + ')');
  const v = await sty('[data-lumina="reel-variant"]'); ok(v && v.h === 44 && v.border === 'dashed', '+ Variant is their dotted box, the same height (' + JSON.stringify(v) + ')'); }
{ let w = await sty('[data-lumina="reel-tour"]'); ok(w && w.role === 'switch' && w.on === 'false' && w.outline === 'dashed' && w.t === 'Each lane in turn', 'Each lane in turn is a switch, off and dotted (' + JSON.stringify(w) + ')');
  await p.click('[data-lumina="reel-tour"]'); await wait(500); w = await sty('[data-lumina="reel-tour"]'); ok(w.on === 'true' && w.outline !== 'dashed', 'a click: on, solid');
  await p.click('[data-lumina="reel-tour"]'); await wait(500); w = await sty('[data-lumina="reel-tour"]'); ok(w.on === 'false' && w.outline === 'dashed', 'a click: off again, and still dotted with the focus on it (' + w.outline + ')'); }
{ await p.locator('[data-lumina="reel-cut"]').nth(0).click(); await wait(500);
  let f = await sty('[data-lumina="reel-fold"]'); ok(f && f.role === 'switch' && f.on === 'false' && f.t === 'Fold into Picks' && f.outline === 'dashed', 'Fold is a switch, off and dotted (' + JSON.stringify(f) + ')');
  await p.click('[data-lumina="reel-fold"]'); await wait(700); f = await sty('[data-lumina="reel-fold"]'); d = await dbg();
  ok(f && f.on === 'true' && f.t === 'Folded into Picks' && d.lanes === 1 && !(await p.$('[data-lumina="reel-unfold"]')), 'a click folds: one lane, the switch on, no Unfold button (' + JSON.stringify(f) + ')');
  await p.click('[data-lumina="reel-fold"]'); await wait(700); f = await sty('[data-lumina="reel-fold"]'); d = await dbg();
  ok(d.lanes === 2 && f && f.on === 'false', 'a click again: the variant is back (' + d.lanes + ' lanes)'); }
{ const song = path.join(T0, 'Song.wav'); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=8', '-ac', '1', '-ar', '22050', song]);
  let n = await sty('[data-lumina="track-none"]'); ok(n && n.border === 'dashed' && /^\+ ?Music under Picks/.test(n.t) && !(await p.$('[data-lumina="reel-music"]')) && !(await p.$('[data-lumina="reel-music-pick"]')) && !(await p.$('[data-lumina="reel-music-off"]')), 'no song: one dotted box adds it, no Music… button (' + JSON.stringify(n) + ')');
  await p.setInputFiles('[data-lumina="reel-music-input"]', song); for (let k = 0; k < 40 && !(await p.$('[data-lumina="reel-music"]')); k++) await wait(250);
  await wait(600); let m = await sty('[data-lumina="reel-music"]'); ok(m && m.role === 'switch' && m.on === 'true' && /♪ Song/.test(m.t) && !(await p.$('[data-lumina="track-none"]')), 'a song: a switch that is on, the dotted box gone (' + JSON.stringify(m) + ')');
  await p.mouse.move(5, 5); await p.screenshot({path:path.join(OUT, '05-create-switches.png')});
  const u = (await dbg()).undo; await p.click('[data-lumina="reel-music"]'); await wait(700);
  ok(!(await p.$('[data-lumina="reel-music"]')) && await p.$('[data-lumina="track-none"]') !== null && (await dbg()).undo === u + 1, 'a click on it: the song is out, the dotted box is back, one step');
  await p.mouse.click(2, 600); await p.keyboard.press('Meta+z'); await wait(900);
  m = await sty('[data-lumina="reel-music"]'); ok(m && /♪ Song/.test(m.t), '⌘Z: the song is back (' + JSON.stringify(m) + ')'); }
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
