// Skim's Create holds the clips itself (2026-12-08: "i can flip between create and sort if i want to but i dont need a
// lot of classifications. its labeled as included or not. thats it. then i pull each down … it sorts based on time as a
// default, large icons that are playable. Then i can piece it together"). Beside the picture: every clip of the shoot in
// shot order, as large as the box lets them all show. A clip is in the film (a green boundary) or not (dotted): one
// click flips it, pulled down onto the timeline it goes in (Picks: where its time puts it; a variant: at the cut nearest
// the pointer), and the pointer resting on a tile plays the clip there. Create works with nothing selected: no Sort first.
// The web preview in headless Chromium. Bounded (200 s).
//
//   node Tests/web/skim-create-tray-browser.mjs [--out dir]     # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-create-tray-browser', 200);
const oi = process.argv.indexOf('--out'), T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-tray-')), CLIPS = path.join(T0, 'shoot'), OUT = oi > 0 ? path.resolve(process.argv[oi + 1]) : path.join(T0, 'shots');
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
const cut = () => p.evaluate(() => (window.luminaSkimDebug('cut').text || '').split('\n').filter(l => /^shot /.test(l)).map(l => (l.match(/clip:(\S+?)@/) || [])[1].replace(/\.\w+$/, '')).join(' '));
const dbg = () => p.evaluate(() => { const d = window.luminaSkimDebug('track'); return {motion:d.motion, lane:d.lane, lanes:d.lanes.length, undo:d.undo}; });
const tiles = () => p.$$eval('[data-lumina="reel-clip"]', E => E.map(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return {t:e.textContent.replace(/\s+/g, ' ').trim(), on:e.getAttribute('aria-checked'), dash:c.borderTopStyle, col:c.borderTopColor, x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height), tip:e.title, say:e.getAttribute('aria-label')}; }));
const ins = T => T.map(x => x.on === 'true' ? '●' : '○').join('');
const mid = async name => { const T = await tiles(), x = T.find(q => q.t.startsWith(name)); return {x:x.x + x.w / 2, y:x.y + x.h / 2}; };
const band = () => p.evaluate(() => { const r = document.querySelector('[data-lumina="reel-strip"]').getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; });
// a clip pulled from its tile to (x, y), let go there; `peek` is read with the button still down
const pull = async (name, x, y, peek) => { const a = await mid(name); await p.mouse.move(a.x, a.y); await p.mouse.down(); for (let i = 1; i <= 12; i++) { await p.mouse.move(a.x + (x - a.x) * i / 12, a.y + (y - a.y) * i / 12); await wait(16); } await wait(60); const seen = peek ? await peek() : null; await p.mouse.up(); await wait(700); return seen; };
for (let k = 0; k < 3 && !(await p.$('[data-lumina="keybar"]')); k++) { await p.keyboard.press('Enter'); await wait(500); }

// 1. nothing selected, straight to Create: the clips are there, in shot order, none in; the lane asks for one
await p.keyboard.press('Meta+3'); await wait(2000);
let T = await tiles(), S = await cut(), d = await dbg();
ok(await p.$('[data-lumina="reel"]') !== null && T.length === 4 && T.map(x => x.t.slice(0, 5)).join(' ') === 'C0001 C0002 C0003 C0004', 'Create with nothing selected: the four clips, in the order they were shot (' + T.map(x => x.t).join(' | ') + ')');
ok(T.every(x => x.on === 'false' && x.dash === 'dashed') && S === '', 'none is in the film: every tile dotted (' + ins(T) + ')');
ok(T.every(x => x.w >= 150 && Math.abs(x.w * 9 / 16 - x.h) < 2), 'large tiles, the picture\'s shape (' + T[0].w + ' × ' + T[0].h + ')');
{ const box = await p.$eval('[data-lumina="reel-tray"]', e => ({w:e.clientWidth - 4, h:e.clientHeight - 4, sh:e.scrollHeight, ch:e.clientHeight})), cols = T.filter(x => x.y === T[0].y).length;
  const fits = c => { const tw = (box.w - (c - 1) * 8) / c, rows = Math.ceil(T.length / c); return rows * tw * 9 / 16 + (rows - 1) * 8 <= box.h + 0.5; };
  ok(box.sh <= box.ch + 1 && fits(cols) && (cols === 1 || !fits(cols - 1)), 'as large as the box lets all four show: ' + cols + ' across, one fewer would not fit, no scroll (' + box.w + ' × ' + box.h + ')'); }
{ const e = await p.$eval('[data-lumina="reel-empty"]', x => x.textContent.trim()).catch(() => ''), pic = await p.$eval('[data-lumina="reel-picture"]', x => Math.round(x.getBoundingClientRect().right)), B = await band();
  ok(/^Pull a clip down/.test(e) && !/Sort/.test(e) && pic < T[0].x && B.y > T[T.length - 1].y + T[T.length - 1].h, 'the empty film says one thing ("' + e + '"); the tray sits beside the picture, above the timeline'); }
ok(/^Not in the film/.test(T[0].tip) && /not in the film$/.test(T[0].say) && !/off|selected/i.test(T[0].t), 'a tile says in or not by its boundary; the words are its tip (' + T[0].tip + ')');
await p.mouse.move(5, 5); await p.screenshot({path:path.join(OUT, '01-create-nothing-selected.png')});

// 2. the pointer rests on a tile: the clip plays there
{ const a = await mid('C0002'); await p.mouse.move(a.x, a.y); await wait(900);
  const v1 = await p.$eval('[data-lumina="reel-clip-play"]', v => { const r = v.getBoundingClientRect(); return {show:getComputedStyle(v).display, t:v.currentTime, muted:v.muted, x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width)}; }); await wait(500);
  const t2 = await p.$eval('[data-lumina="reel-clip-play"]', v => v.currentTime), q = (await tiles()).find(x => x.t.startsWith('C0002'));
  ok(v1.show === 'block' && v1.muted && t2 > v1.t && Math.abs(v1.x - q.x) < 6 && Math.abs(v1.w - q.w) < 8, 'it plays in the tile, without sound (' + v1.t.toFixed(2) + ' → ' + t2.toFixed(2) + ' s)');
  await p.screenshot({path:path.join(OUT, '02-tile-plays.png')});
  await p.mouse.move(5, 5); await wait(200); ok(await p.$eval('[data-lumina="reel-clip-play"]', v => getComputedStyle(v).display + v.paused) === 'nonetrue', 'the pointer away: it stops'); }

// 3. one click: in the film (and Selected: Picks is the marks), a click again: out
{ const u = (await dbg()).undo, a = await mid('C0002'); await p.mouse.click(a.x, a.y); await wait(700); T = await tiles(); S = await cut(); d = await dbg();
  const q = T.find(x => x.t.startsWith('C0002'));
  ok(S === 'C0002' && q.on === 'true' && q.dash === 'solid' && d.undo === u + 1 && d.lanes === 1, 'a click: C0002 is in, its boundary solid, one step, still one lane (' + ins(T) + ')');
  ok(/^In the film/.test(q.tip) && !(await p.$('[data-lumina="reel-empty"]')), 'its tip says so; the lane holds it');
  await p.mouse.click(a.x, a.y); await wait(700); T = await tiles(); ok((await cut()) === '' && ins(T) === '○○○○', 'a click again: out (' + ins(T) + ')');
  await p.mouse.click(2, 600); await p.keyboard.press('Meta+z'); await wait(600); ok((await cut()) === 'C0002', '⌘Z: in again'); }

// 4. pulled down onto the timeline: in, where its time puts it
{ const B = await band(), u = (await dbg()).undo;
  const seen = await pull('C0004', B.x + B.w * 0.1, B.y + 40, async () => ({d:(await dbg()).motion.tray, ghost:await p.$eval('[data-lumina="reel-clip-ghost"]', g => getComputedStyle(g).display), held:await p.$$eval('[data-lumina="reel-clip"][data-held="true"]', E => E.length), shot:await p.screenshot({path:path.join(OUT, '03-pulled-down.png')}) && 1}));
  ok(seen.d && seen.d.on && seen.d.to && seen.d.to.k === 0 && seen.ghost === 'block' && seen.held === 1, 'held over the lane: its picture follows the hand and the lane shows where it lands (' + JSON.stringify(seen.d) + ')');
  ok(seen.d.to.at > 0, 'let go at the lane\'s left, it would still land after C0002: by time (' + seen.d.to.at.toFixed(2) + ' s)');
  S = await cut(); T = await tiles(); d = await dbg();
  ok(S === 'C0002 C0004' && ins(T) === '○●○●' && d.undo === u + 1 && d.motion.tray === null, 'let go: the film is ' + S + ', one step'); }
{ const B = await band(); await pull('C0001', B.x + B.w * 0.9, B.y + 40); S = await cut(); ok(S === 'C0001 C0002 C0004', 'C0001 let go at the right end lands first, by time (' + S + ')'); }
// let go above the timeline: nothing
{ const pic = await p.$eval('[data-lumina="reel-picture"]', x => { const r = x.getBoundingClientRect(); return {x:r.x + r.width / 2, y:r.y + 60}; }), u = (await dbg()).undo; await pull('C0003', pic.x, pic.y);
  ok((await cut()) === 'C0001 C0002 C0004' && (await dbg()).undo === u && (await p.$eval('[data-lumina="reel-clip-ghost"]', g => getComputedStyle(g).display)) === 'none', 'let go over the picture: nothing changes'); }
// a little above the lane still counts: room under the hand
{ const B = await band(); await pull('C0003', B.x + B.w * 0.5, B.y - 30); S = await cut(); ok(S === 'C0001 C0002 C0003 C0004', 'let go 30 px above the lanes: in (' + S + ')'); }
await p.mouse.move(5, 5); await p.screenshot({path:path.join(OUT, '04-four-in.png')});

// 5. Sort and back: the same marks, one key each way
{ await p.keyboard.press('Escape'); await wait(900); const sort = await p.evaluate(() => ({reel:!!document.querySelector('[data-lumina="reel"]'), dock:(document.querySelector('[data-lumina="dock"]') || {}).textContent || ''}));
  ok(!sort.reel, 'esc: Sort');
  await p.keyboard.press('k'); await wait(500); await p.keyboard.press('Meta+3'); await wait(1500); T = await tiles(); S = await cut();
  ok(T.filter(x => x.on === 'false').length === 1 && S.split(' ').length === 3, '⌘3 after K on one clip in Sort: Create has it out (' + ins(T) + ' · ' + S + ')');
  await p.mouse.click(2, 600); await p.keyboard.press('Meta+z'); await wait(700); ok((await cut()) === 'C0001 C0002 C0003 C0004', '⌘Z on Create: in again'); }

// 6. a variant is pieced together: pulled down, a clip goes in at the cut nearest the hand
{ await p.keyboard.press('v'); await wait(700); d = await dbg(); ok(d.lanes === 2 && d.lane === 1, 'V: a variant, on show');
  const L = (await dbg()).motion.lay.y, B = await band();
  const a = await mid('C0004'); await p.mouse.click(a.x, a.y); await wait(700); T = await tiles(); S = await cut();
  ok(S === 'C0001 C0002 C0003' && T[3].on === 'false' && (await dbg()).lanes === 2, 'a click on C0004\'s tile takes it off this timeline (' + S + ')');
  const seen = await pull('C0004', B.x + 6, B.y + L + 40, async () => (await dbg()).motion.tray); S = await cut();
  ok(seen && seen.to && seen.to.k === 1 && seen.to.at === 0 && S === 'C0004 C0001 C0002 C0003', 'pulled down to the lane\'s left end it goes first: placed, not by time (' + S + ')');
  await pull('C0002', B.x + B.w - 6, B.y + L + 40); S = await cut(); ok(S === 'C0004 C0001 C0002 C0003 C0002', 'a clip already in, pulled down again: a second shot of it, where it was let go (' + S + ')');
  await p.mouse.click(2, 600); await p.keyboard.press('Meta+z'); await wait(600); ok((await cut()) === 'C0004 C0001 C0002 C0003', '⌘Z: one step');
  await p.mouse.move(5, 5); await p.screenshot({path:path.join(OUT, '05-variant-pieced.png')});
  await p.keyboard.press('ArrowUp'); await wait(600); T = await tiles(); d = await dbg(); ok(d.lane === 0 && ins(T) === '●●●●' && (await cut()) === 'C0001 C0002 C0003 C0004', 'Picks is as it was: every clip in, by time'); }

// 7. esc lets go of a held clip
{ const B = await band(), u = (await dbg()).undo, a = await mid('C0001'); await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(B.x + 200, B.y + 30, {steps:6}); await wait(80); await p.keyboard.press('Escape'); await wait(200);
  const g = await p.$eval('[data-lumina="reel-clip-ghost"]', x => getComputedStyle(x).display); await p.mouse.up(); await wait(500);
  ok(g === 'none' && (await dbg()).undo === u && await p.$('[data-lumina="reel"]') !== null, 'esc with a clip in hand: it goes back, Create stays'); }
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
