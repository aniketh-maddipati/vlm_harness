// Mode-less editing on the Reel's band (2026-12-04): where the pointer goes down decides the edit. The web preview build
// in headless Chromium over clips made here with ffmpeg. Bounded (LUMINA_WEB_LIMIT, 240 s).
//   1. On a variant: a shot's out edge trims it (ripple: the next shot moves, nothing else changes); ⌘Z puts it back.
//   2. ⌥ at the grab trims without moving the rest (the next shot gives the time); the cut between two shots rolls;
//      ⇧ on a cut trims instead of rolling.
//   3. The middle of a shot moves it; a click without a drag only moves the playhead; esc mid-drag lets it go.
//   4. Snapping: an edge dragged near another lane's cut lands on it; ⌥ pressed after the grab drags past it.
//   5. On Picks a trim is the Viewer's range itself (one ranges step); a move makes a variant (one step).
//   6. The pointer says what a press would do (cursor and title) before anything is pressed.
//   7. 500 shots: every drag move handled in p95 ≤ 16 ms (LUMINA_EDIT_P95).
//   node Tests/web/skim-edit-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-edit-browser', 240);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-edit-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot'), big = path.join(T, 'big');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const clip = (to, name, s, h) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + s, '-vf', 'hue=h=' + h,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(to, name)]);
fs.mkdirSync(dir, {recursive:true}); fs.mkdirSync(big, {recursive:true});
[4, 4, 4, 4].forEach((s, i) => clip(dir, 'C000' + (i + 1) + '.MP4', s, (i + 1) * 41));
clip(big, 'C0100.MP4', 130, 200);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
async function open(folder) {
  const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto('file://' + page); await p.waitForTimeout(800);
  await p.setInputFiles('input[type=file]', folder);
  for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(300);
  await p.mouse.click(2, 600); await p.waitForTimeout(200);
  return {p, errs};
}
const band = p => p.evaluate(() => window.luminaSkimDebug('band'));
const cut = p => p.evaluate(() => window.luminaSkimDebug('cut'));
const shots = c => c.lanes[c.cur - 1].shots.map(s => s.sid + ':' + s.a.toFixed(2) + '-' + s.b.toFixed(2)).join(' ');
const r2 = x => Math.round(x * 100) / 100;
// page x / y of reel time t on the lane on show
const at = (B, t) => B.box.x + t / B.L * B.box.w;
const laneY = B => B.box.y + B.lay.L[B.lane].y + B.lay.L[B.lane].h / 2;
async function drag(p, x0, x1, o = {}) {
  const B = await band(p), y = laneY(B);
  await p.mouse.move(x0, y); if (o.alt) await p.keyboard.down('Alt'); if (o.shift) await p.keyboard.down('Shift');
  await p.mouse.down(); if (o.shift) await p.keyboard.up('Shift'); if (o.alt && !o.holdAlt) await p.keyboard.up('Alt');
  const n = o.steps || 6; for (let i = 1; i <= n; i++) { if (o.altLate && i === 2) await p.keyboard.down('Alt'); await p.mouse.move(x0 + (x1 - x0) * i / n, y); }
  if (o.esc) await p.keyboard.press('Escape');
  await p.mouse.up(); if (o.altLate || (o.alt && o.holdAlt)) await p.keyboard.up('Alt'); await p.waitForTimeout(250);
}
const undo = async p => { await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); };

{ const {p, errs} = await open(dir);
  const F = await p.evaluate(() => window.luminaSkimDebug('facts')), R = {}; F.forEach(c => { R[c.id] = [[0.5, 2.5, 'keep']]; });
  await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R);
  await p.keyboard.press('Meta+3'); await p.waitForTimeout(700); await p.keyboard.press('v'); await p.waitForTimeout(400);
  let B = await band(p), c = await cut(p); const base = shots(c), px = B.L / B.box.w;
  ok(c.cur === 1 && B.S.length === 4 && B.lane === 1, 'a variant of 4 shots on show (' + base + ')');

  // 6: the pointer says what a press would do
  { const y = laneY(B), hov = async x => { await p.mouse.move(x, y); await p.waitForTimeout(60); return p.evaluate(() => { const e = document.querySelector('[data-lumina="reel-strip"]'); return e.style.cursor + ' | ' + e.title; }); };
    const h1 = await hov(at(B, B.S[1].at)), h2 = await hov(at(B, B.S[0].at + B.S[0].len / 2)), h3 = await hov(at(B, B.S[0].at + B.S[0].len) - 12);
    ok(/^col-resize \| Drag: roll/.test(h1) && /^grab \| Click: out of the film.* · Drag: move/.test(h2) && /^e-resize \| Click: out of the film.* · Drag: trim/.test(h3), 'hover: the cut says roll, the middle move, the edge trim (' + [h1, h2, h3].map(h => h.split(' | ')[0]).join(', ') + ')'); }

  // 1: ripple trim of shot 0's out edge
  const dx = 30;
  await drag(p, at(B, B.S[0].at + B.S[0].len) - 12, at(B, B.S[0].at + B.S[0].len) - 12 + dx);
  c = await cut(p); let L1 = c.lanes[0].shots, B1 = await band(p);
  ok(r2(L1[0].b) > 2.5 && r2(L1[1].a) === 0.5 && r2(L1[1].b) === 2.5, 'out edge: shot 0 longer, the next shot unchanged (' + shots(c) + ')');
  ok(B1.S[1].at > B.S[1].at + 0.1, 'ripple: the shots after it start later on the reel (' + r2(B.S[1].at) + ' → ' + r2(B1.S[1].at) + ')');
  { const E = await p.evaluate(() => window.luminaSkimDebug('edit')); ok(E.n > 0 && !E.live && !E.drag, 'the drag is over and nothing is held (' + E.n + ' moves)'); }
  await undo(p); ok(shots(await cut(p)) === base, '⌘Z: back as it was, one step');

  // 2: ⌥ keeps the rest; the cut rolls; ⇧ on the cut trims
  await drag(p, at(B, B.S[1].at + B.S[1].len) - 12, at(B, B.S[1].at + B.S[1].len) - 12 + dx, {alt:true});
  c = await cut(p); L1 = c.lanes[0].shots; B1 = await band(p);
  ok(r2(L1[1].b) > 2.5 && r2(L1[2].a) > 0.5 && Math.abs((L1[1].b - 2.5) - (L1[2].a - 0.5)) < 0.01, '⌥ out edge: shot 1 longer by what shot 2 gives (' + shots(c) + ')');
  ok(Math.abs(B1.S[3].at - B.S[3].at) < 0.01, '…and nothing after them moves (' + r2(B.S[3].at) + ' = ' + r2(B1.S[3].at) + ')');
  await undo(p); ok(shots(await cut(p)) === base, '⌘Z');
  await drag(p, at(B, B.S[2].at), at(B, B.S[2].at) - dx);
  c = await cut(p); L1 = c.lanes[0].shots;
  ok(r2(L1[1].b) < 2.5 && r2(L1[2].a) < 0.5 && Math.abs((2.5 - L1[1].b) - (0.5 - L1[2].a)) < 0.01, 'the cut between shots 1 and 2 rolls earlier (' + shots(c) + ')');
  await undo(p);
  await drag(p, at(B, B.S[2].at), at(B, B.S[2].at) - dx, {shift:true});
  c = await cut(p); L1 = c.lanes[0].shots;
  ok(r2(L1[1].b) < 2.5 && r2(L1[2].a) === 0.5, '⇧ on the cut: trims shot 1 instead (' + shots(c) + ')');
  await undo(p); ok(shots(await cut(p)) === base, '⌘Z');

  // 3: move, click, esc
  await drag(p, at(B, B.S[0].at + B.S[0].len / 2), at(B, B.S[2].at + B.S[2].len * 0.8));
  c = await cut(p); ok(c.lanes[0].shots.map(s => s.sid).join(',') === 's1,s2,s0,s3', 'the middle of shot 0 dragged past shot 2: moved there (' + c.lanes[0].shots.map(s => s.sid) + ')');
  await undo(p); ok(shots(await cut(p)) === base, '⌘Z');
  // (2026-12-07, Create as Import: a click on a shot takes it out of the film; the row at the lane's foot is where the playhead moves)
  { const x = at(B, B.S[2].at + B.S[2].len / 2);
    await p.mouse.click(x, laneY(B)); await p.waitForTimeout(600);
    c = await cut(p); ok(c.lanes[0].shots.map(s => s.sid).join(',') === 's0,s1,s3', 'a click on a shot takes it out of the film (' + c.lanes[0].shots.map(s => s.sid) + ')');
    await undo(p); ok(shots(await cut(p)) === base, '⌘Z: back in, one step');
    const t0 = (await band(p)).t; await p.mouse.click(x, B.box.y + B.lay.H - 6); await p.waitForTimeout(250);
    const B2 = await band(p); ok(shots(await cut(p)) === base && Math.abs(B2.t - (B.S[2].at + B.S[2].len / 2)) < 0.1, 'a click on the row at the lane’s foot is not an edit: the playhead goes there (' + r2(t0) + ' → ' + r2(B2.t) + ')'); }
  { await drag(p, at(B, B.S[0].at + B.S[0].len) - 12, at(B, B.S[0].at + B.S[0].len) + 40, {esc:true});
    ok(shots(await cut(p)) === base, 'esc mid-drag: nothing changed');
    await undo(p); c = await cut(p); ok(c.lanes.length === 0, '…and it left no step behind (⌘Z takes the variant, the step before it)'); await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(300); }
  c = await cut(p); ok(c.lanes.length === 1 && shots(c) === base, 'the variant is still there after esc + ⌘Z + ⇧⌘Z (the last step was V)');

  // 4: snapping to another lane's cut, ⌥ after the grab drags past it
  { B = await band(p); const e0 = B.S[0].at + B.S[0].len, x0 = at(B, e0) - 12;
    await drag(p, x0, x0 + 4);   // 4 px: inside the snap, the edge stays on Picks' cut at the same place
    c = await cut(p); ok(shots(c) === base, 'a 4 px drag near Picks’ cut snaps back onto it (no change)');
    await drag(p, x0, x0 + 4, {altLate:true});
    c = await cut(p); const d = c.lanes[0].shots[0].b - 2.5;
    ok(d > 0.5 * px && d < 8 * px, '⌥ pressed after the grab: past the snap, 4 px later (' + d.toFixed(3) + ' s)');
    await undo(p); }

  // 5: Picks: a trim is the range; a move makes a variant
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(400); B = await band(p);
  ok(B.lane === 0, 'Picks on show (↑)');
  { const id = B.S[0].id; await drag(p, at(B, B.S[0].at + B.S[0].len) - 12, at(B, B.S[0].at + B.S[0].len) - 12 + dx);
    const R1 = await p.evaluate(() => window.luminaSkimDebug('ranges')); ok(R1[id] && R1[id][0][1] > 2.5 && R1[id][0][0] === 0.5, 'a trim on Picks moves the clip’s own range (' + JSON.stringify(R1[id]) + ')');
    await undo(p); const R2 = await p.evaluate(() => window.luminaSkimDebug('ranges')); ok(JSON.stringify(R2[id]) === '[[0.5,2.5,"keep"]]', '⌘Z: the range as it was'); }
  { const n0 = (await cut(p)).lanes.length; await drag(p, at(B, B.S[0].at + B.S[0].len / 2), at(B, B.S[3].at + B.S[3].len * 0.8));
    c = await cut(p); ok(c.lanes.length === n0 + 1 && c.cur === n0 + 1, 'a move on Picks: a new variant holds the new order, on show (' + c.lanes.map(l => l.name) + ')');
    await undo(p); c = await cut(p); ok(c.lanes.length === n0, '⌘Z: one step takes the variant away'); }
  if (process.env.LUMINA_SHOT) await p.screenshot({path:process.env.LUMINA_SHOT});
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }

{ // 7: 500 shots of one long clip
  const {p, errs} = await open(big);
  const F = await p.evaluate(() => window.luminaSkimDebug('facts')), R = {}; R[F[0].id] = Array.from({length:500}, (_, i) => [i * 0.25, i * 0.25 + 0.2, 'keep']);
  await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R);
  await p.keyboard.press('Meta+3'); await p.waitForTimeout(900); await p.keyboard.press('v'); await p.waitForTimeout(500);
  await p.keyboard.press('0'); await p.waitForTimeout(200);   // 500 short shots open with room to hold one; the whole film on the band is the heavy case
  const B = await band(p); ok(B.S.length === 500, '500 shots on the variant (' + B.S.length + ')');
  const last = B.S[B.S.length - 1], x0 = at(B, last.at + last.len) - 1;
  await p.evaluate(() => { window.__gaps = []; let t = performance.now(); const f = n => { window.__gaps.push(n - t); t = n; if (window.__gaps.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await drag(p, x0, x0 - 300, {steps:60});
  const E = await p.evaluate(() => window.luminaSkimDebug('edit')), P = +(process.env.LUMINA_EDIT_P95 || 16);
  ok(E.n >= 50 && E.p95 <= P, 'a trim across 500 shots: ' + E.n + ' moves, p95 ' + (E.p95 || 0).toFixed(1) + ' ms, max ' + (E.max || 0).toFixed(1) + ' ms (≤ ' + P + ')');
  ok(!errs.length, 'no page errors (500 shots)' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }

await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
