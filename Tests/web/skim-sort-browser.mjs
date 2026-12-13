// Video's Sort, the same as Photos' (2026-12-13, "Same Sort for Video"): the web preview on eight made clips, three of them
// takes of one view and one upright. Full rows with the time beside them, nothing over a picture at rest, the stack with its
// cards, ⏎ keeps and goes on, ⏎⏎ opens and folds (the first press's keep taken back), held it fans out: slide, let go = kept and
// on top; R throws a folded stack away whole; esc; one ⌘Z each; E in and out; − / = size; the cursor never on a hidden take.
//
//   node Tests/web/skim-sort-browser.mjs               # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-sort-browser', 240);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-sortv-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot'); fs.mkdirSync(dir);
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
// name, picture, seconds after 10:00. C0003 to C0005 are one view seconds apart; C0007 is upright
const V = [['C0001', 'smptebars=s=320x180', 0], ['C0002', 'mandelbrot=s=320x180', 60], ['C0003', 'testsrc2=s=320x180', 1200], ['C0004', 'testsrc2=s=320x180', 1212], ['C0005', 'testsrc2=s=320x180', 1224], ['C0006', 'color=c=0x2266aa:s=320x180', 1300], ['C0007', 'testsrc=s=180x320', 4000], ['C0008', 'rgbtestsrc=s=320x180', 4060]];
V.forEach(([n, f, t]) => { const q = path.join(dir, n + '.webm'), d = new Date(2026, 6, 14, 10, 0, t); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', f + ':r=24', '-t', '3', '-c:v', 'libvpx-vp9', '-b:v', '150k', '-pix_fmt', 'yuv420p', q]); fs.utimesSync(q, d, d); });
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const wait = ms => p.waitForTimeout(ms), shot = n => process.env.OUT && p.screenshot({path:path.join(process.env.OUT, n + '.png')});
await p.goto('file://' + page); await wait(900); await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 90; k++) { await wait(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await wait(700); await p.mouse.move(700, 760); await wait(200);
const S = () => p.evaluate(() => { const T = [...document.querySelectorAll('[data-gi]')].sort((a, b) => +a.dataset.gi - +b.dataset.gi), nm = e => e.getAttribute('aria-label').split(' · ')[0], R = e => { const r = e.getBoundingClientRect(); return {x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height)}; }, cur = T.find(e => / 0px 0px 0px 4px|0 0 0 4px/.test(e.firstElementChild.style.boxShadow));
  return {names:T.map(nm).join(' '), cur:cur ? nm(cur) : null, marks:T.filter(e => e.dataset.mark).map(e => nm(e) + ':' + e.dataset.mark).join(' '), stack:T.filter(e => e.dataset.stack).map(e => nm(e) + '×' + e.dataset.stack).join(' '), box:Object.fromEntries(T.map(e => [nm(e), R(e)])), tray:!!document.querySelector('[data-lumina="stack-tray"]'), under:document.querySelectorAll('[data-lumina="stack-under"]').length,
    over:T.reduce((n, e) => n + e.querySelectorAll('[data-lumina="tile-name"],[data-lumina="tile-len"],[data-lumina="tile-gamma"],[data-lumina="skim-bar"]').length, 0), rail:[...document.querySelectorAll('[data-lumina="rail-tick"] [data-lumina="rail-time"]')].map(e => e.textContent.trim()).join(' '), caps:[...document.querySelectorAll('[data-lumina="time-at"]')].map(e => e.textContent.trim()).join(' '), viewer:!!document.querySelector('[data-lumina="viewer-top"]')}; });
const key = async (k, ms) => { await p.keyboard.press(k); await wait(ms || 450); }, twice = async () => { await p.keyboard.press('Enter'); await wait(60); await p.keyboard.press('Enter'); await wait(800); };
const to = async n => { for (let k = 0; k < 12 && (await S()).cur !== 'C0001'; k++) await key('ArrowLeft', 60); for (let k = 0; k < 12 && (await S()).cur !== n; k++) await key('ArrowRight', 60); await wait(350); };

// 1. at rest
let s = await S(); await shot('1-rest'); const top0 = s.stack.split('×')[0];
ok(/^C000[345]×3$/.test(s.stack) && s.names.split(' ').length === 6 && s.under === 2, 'six tiles: the three takes are one, with two cards behind it: ' + s.names + ' · ' + s.stack);
{ const B = Object.values(s.box), rows = [...new Set(B.map(r => r.y))].map(y => B.filter(r => r.y === y)), L = Math.min(...B.map(r => r.x)), R = Math.max(...B.map(r => r.x + r.w));
  ok(rows.slice(0, -1).every(r => Math.abs(Math.max(...r.map(q => q.x + q.w)) - R) <= 1 && Math.min(...r.map(q => q.x)) === L) && R >= 1440 - 24, 'every full row reaches both edges (' + rows.map(r => r.length).join(' + ') + ' tiles, ' + L + ' to ' + R + ')');
  const u = s.box.C0007; ok(Math.abs(u.w / u.h - 9 / 16) < 0.03, 'the upright clip is upright: ' + u.w + ' × ' + u.h); }
ok(s.over === 0, 'nothing over a picture at rest'); ok(/10:00/.test(s.rail) && /10:20/.test(s.rail + s.caps) && /11:06/.test(s.rail + s.caps), 'the times: ' + s.rail + ' | ' + s.caps);
await p.mouse.move(s.box.C0002.x + 60, s.box.C0002.y + 50); await wait(250); s = await S(); ok(s.over >= 2, 'under the pointer: the name and the length'); await p.mouse.move(700, 760); await wait(200);

// 2. ⏎ keeps and goes on, ⇧⏎ back; R the Trash pile; one ⌘Z each
await to('C0001'); await key('Enter'); s = await S(); ok(s.marks === 'C0001:keep' && s.cur === 'C0002', '⏎ keeps and goes on: ' + s.marks + ', on ' + s.cur);
await key('r'); s = await S(); ok(s.marks === 'C0001:keep C0002:cut', 'R: ' + s.marks); await key('Meta+z'); await key('Shift+Enter'); s = await S(); ok(s.marks === 'C0001:keep' && s.cur === 'C0001', '⌘Z takes R back, ⇧⏎ only steps back');
await key('Meta+z'); ok((await S()).marks === '', 'one ⌘Z for the keep');

// 3. ⏎⏎ opens the stack where it is and leaves no mark; ⏎⏎ folds it
await to(top0); const A = await S(); await twice(); s = await S(); await shot('2-open');
ok(s.tray && s.names.split(' ').length === 8 && s.marks === '' && s.cur === top0, '⏎⏎ opens it, nothing kept: ' + s.names);
ok(['C0001', 'C0002', top0].every(n => A.box[n].x === s.box[n].x && A.box[n].w === s.box[n].w), 'the row it is in does not move');
{ const q = ['C0003', 'C0004', 'C0005'].filter(n => n !== top0).map(n => s.box[n]); ok(q[1].x - q[0].x - q[0].w >= 13 && q.every(r => r.y > s.box[top0].y), 'its other takes under it, ' + (q[1].x - q[0].x - q[0].w) + ' px apart'); }
await key('ArrowRight'); const in1 = (await S()).cur; ok(/C000[345]/.test(in1) && in1 !== top0, '→ goes into it: ' + in1);
await twice(); s = await S(); ok(!s.tray && s.marks === '' && s.cur === top0 && s.stack.endsWith('×3'), '⏎⏎ folds it, on the top one again'); ok(!(await p.$('[data-take="1"]')), 'no take left behind');
await twice(); await key('Escape', 700); s = await S(); ok(!s.tray && s.stack.endsWith('×3'), 'esc folds it too');
await key('Meta+z'); ok((await S()).marks === '', '⏎⏎ left nothing to undo');

// 4. kept through, take by take: past the last one it folds behind you
await twice(); await key('Enter', 400); await key('Enter', 400); await key('Enter', 1100); s = await S(); ok(!s.tray && s.cur === 'C0006' && /:keep/.test(s.marks), '⏎ on each take, then on: the stack folds behind (' + s.cur + ')'); for (let k = 0; k < 3; k++) await key('Meta+z', 300); s = await S(); ok(s.marks === '', 'three ⌘Z'); if (s.tray) await key('Escape', 700);

// 5. R on a folded stack: all three, one ⌘Z
await to((await S()).stack.split('×')[0]); await key('r'); await twice(); s = await S(); ok((s.marks.match(/C000[345]:cut/g) || []).length === 3, 'R on the folded stack: ' + s.marks); await key('Escape', 700); await key('Meta+z'); ok((await S()).marks === '', 'one ⌘Z brings the three back');

// 6. held, it fans out; slide to another, let go: kept and on top. esc: as it was
s = await S(); const st0 = s.stack.split('×')[0], q = s.box[st0]; await p.mouse.move(q.x + 50, q.y + 50); await p.mouse.down(); await wait(650); await shot('3-fan');
const fan = () => p.$$eval('[data-fan]', E => E.map(e => { const r = e.getBoundingClientRect(); return {x:r.x + r.width / 2, y:r.y + r.height / 2, w:r.width, on:e.getAttribute('aria-selected')}; })); let f = await fan(); ok(f.length === 3 && f.every(t => t.w >= q.w), 'held: three takes side by side, none smaller than the tile');
const pick = f.findIndex(t => t.on === 'false'); await p.mouse.move(f[pick].x, f[pick].y, {steps:6}); await wait(150); f = await fan(); ok(f[pick].on === 'true', 'the one under the pointer is chosen'); await p.mouse.up(); await wait(700); s = await S(); const now = s.stack.split('×')[0];
ok(now === ['C0003', 'C0004', 'C0005'][pick] && s.marks === now + ':keep' && !s.viewer && !(await p.$('[data-lumina="stack-fan"]')), 'let go: ' + now + ' kept and on top'); await key('Meta+z'); ok((await S()).marks === '', 'one ⌘Z');
s = await S(); { const r = s.box[s.stack.split('×')[0]]; await p.mouse.move(r.x + 50, r.y + 50); await p.mouse.down(); await wait(500); await p.keyboard.press('Escape'); await wait(400); await p.mouse.up(); await wait(400); ok(!(await p.$('[data-lumina="stack-fan"]')) && (await S()).marks === '', 'esc: nothing kept'); } await p.mouse.move(700, 760);

// 7. E in and out, on a take inside the stack: back on the grid the stack is open on it, never a hidden cursor
await to('C0002'); await key('e', 800); ok((await S()).viewer, 'E: the clip large'); await key('ArrowRight', 500); await key('ArrowRight', 500); await key('e', 900); s = await S(); ok(!s.viewer && !!s.cur && s.names.includes(s.cur), 'E: back, on ' + s.cur + (s.tray ? ', its stack open' : '')); if (s.tray) await key('Escape', 700);

// 8. several in hand: ⇧ click takes every one up to it, ⌘ click one more or one less; a mark goes to all, one ⌘Z
{ const at = async (n, m) => { const r = (await S()).box[n]; if (m) await p.keyboard.down(m); await p.mouse.click(r.x + r.w / 2, r.y + r.h / 2); if (m) await p.keyboard.up(m); await wait(350); }, inHand = () => p.$$eval('[data-gi][data-first]', E => E.filter(e => /255, 210, 122/.test(e.firstElementChild.style.boxShadow)).map(e => e.getAttribute('aria-label').split(' · ')[0]).join(' '));
  await at('C0001'); await key('Enter'); s = await S(); ok(s.marks === 'C0001:keep', '⏎ right after a click keeps the clip clicked: ' + s.marks); await key('Meta+z');
  await at('C0001'); await at('C0002', 'Shift'); ok(await inHand() === 'C0001 C0002', '⇧ click: ' + await inHand()); await at('C0008', 'Meta'); ok(await inHand() === 'C0001 C0002 C0008', '⌘ click adds one: ' + await inHand()); await at('C0002', 'Meta'); ok(await inHand() === 'C0001 C0008', '⌘ click again lets it go: ' + await inHand());
  await key('Enter', 1000); ok((await S()).marks === 'C0001:keep C0008:keep', '⏎ keeps the ones in hand: ' + (await S()).marks); await key('Meta+z'); ok((await S()).marks === '', 'one ⌘Z'); }

// 9. size
await p.mouse.move(700, 760); const H = async () => Object.values((await S()).box).map(r => r.h).join(' '), w0 = await H(); await key('-'); const w1 = await H(); await key('='); const w2 = await H(); const sum = w => w.split(' ').reduce((n, x) => n + +x, 0); ok(sum(w1) < sum(w0) && sum(w2) > sum(w1), 'each press changes the rows, − smaller, = larger: ' + [w0, w1, w2].join(' → ')); await shot('4-size');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); fs.rmSync(T, {recursive:true, force:true}); process.exit(fails ? 1 : 0);
