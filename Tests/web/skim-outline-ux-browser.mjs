// The outline's gestures (outline UX, 2026-12-04: one gesture per move): the web preview build in headless Chromium
// over clips made here with ffmpeg, with stand-ins for the app's lumina.video.masks, .promptReady, .prompt, .track,
// .trackPoll, .trackEnd and .matte. The prompt stand-in answers in 40 ms (a disc round the first point, narrower for each
// point that takes away); the track answers 48 frames of 2 s at 24p, the last six shaky. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. Pointing shows the outline a click would pick (one prompt, at the pointer, nothing chosen yet).
//   2. A click inside it picks that outline at once (nothing asked again); the first outline is drawn within 100 ms of
//      the click (performance marks lumina-outline-click → -first / -refined, page side; the Mac's own time is
//      masklab-outline-bench's).
//   3. Following starts by itself (prompted); the band fills while it runs; the line is one sentence; no Follow button.
//   4. Done: one primary action (Save matte), the rest quiet buttons; "Followed · 1 spot to check"; details on a click.
//   5. ⇧-click takes away (a point that takes away) and the new outline is followed again.
//   6. esc lets go (outline and follow); ⌘Z brings it back (and follows it); ⌘Z again undoes the ⇧-click, then the pick.
//   7. A click with no pointing first: Vision's shape stands in at once, the Mac's outline follows.
//   node Tests/web/skim-outline-ux-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-outline-ux-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-outline-ux-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 2; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=2', '-vf', 'hue=h=' + i * 11,
  '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + i + '.MP4')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const disc = (cx, cy, r) => [Array.from({length:24}, (_, i) => [cx + r * Math.cos(i / 24 * 2 * Math.PI) * 9 / 16, cy + r * Math.sin(i / 24 * 2 * Math.PI)])];
const SHAPES = [{id:'subject', kind:'subject', score:0.9, area:0.1, box:[0.65, 0.3, 0.2, 0.4], outline:disc(0.75, 0.5, 0.2)},
  {id:'background', kind:'background', score:1, area:0.9, box:[0, 0, 1, 1], outline:[[[0, 0], [1, 0], [1, 1], [0, 1]], disc(0.75, 0.5, 0.2)[0].slice().reverse()]}];

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined}), ctx = await b.newContext({viewport:{width:1440, height:900}}), errs = [];
await ctx.addInitScript(shapes => {
  window.__prompts = []; window.__snaps = []; window.__track = []; window.__end = []; window.__matte = [];
  const later = (v, ms) => new Promise(r => setTimeout(() => r(v), ms || 5));
  const disc = (cx, cy, r) => [Array.from({length:24}, (_, i) => [cx + r * Math.cos(i / 24 * 2 * Math.PI) * 9 / 16, cy + r * Math.sin(i / 24 * 2 * Math.PI)])];
  const frames = Array.from({length:48}, (_, k) => ({t:k / 24, box:[0.2, 0.3, 0.2, 0.4], held:true, sure:k >= 42 ? 'shaky' : 'sure', outline:disc(0.3, 0.5, 0.12)}));
  const polls = {};
  window.lumina = {video:{
    masks:frame => later(/^\/9j\//.test(frame) ? shapes : null, 20),
    promptReady:() => later('ready'),
    // As the Mac: asked quick, the outline before its edge is snapped (a little wider, marked quick) in 25 ms; the
    // same clicks asked again snap it in 15 ms without asking Vision (logged apart, in __snaps).
    prompt:(key, frame, points, stroke, quick) => {
      const pts = points.map(p => ({x:+p.x.toFixed(3), y:+p.y.toFixed(3), in:p.in})), sig = key + JSON.stringify(pts);
      const snap = !quick && window.__quick === sig; window.__quick = quick ? sig : null;
      if (snap) window.__snaps.push({key, at:performance.now()}); else window.__prompts.push({key, points:pts, quick:!!quick, at:performance.now()});
      const c = points[0], r = Math.max(0.05, 0.12 - 0.04 * points.filter(p => !p.in).length) + (quick ? 0.015 : 0);
      return later({id:'pick', kind:'object', score:1, area:Math.PI * r * r * 9 / 16, box:[c.x - r * 9 / 16, c.y - r, r * 9 / 8, 2 * r], outline:disc(c.x, c.y, r), ...(quick ? {quick:true} : {})}, quick ? 25 : snap ? 15 : 40);
    },
    follow:() => later(null), followEnd:() => later(true),
    track:(id, path, start, t) => { window.__track.push({id, start, t}); return later(true); },
    trackPoll:(id, from) => { const k = polls[id] = (polls[id] || 0) + 1, n = Math.min(48, k * 6), page = frames.slice(from, n);
      return later({state:n >= 48 && from + page.length >= 48 ? 'done' : 'run', done:n / 48, n, from, frames:page}, 60); },
    trackEnd:id => { window.__end.push(id); return later(true); },
    matte:m => { window.__matte.push(m); return later({ok:true, path:'/Users/me/Export/x matte.mov', name:'x matte.mov', folder:'/Users/me/Export'}); },
  }};
}, SHAPES);
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(800);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1200);

const sel = () => p.evaluate(() => (document.querySelector('[data-lumina="viewer-selections"]')?.innerText || ''));
const say = () => p.evaluate(() => document.querySelector('[data-lumina="outline-say"]')?.innerText || '');
const pick = () => p.evaluate(() => document.querySelector('[data-ol="pick"]')?.getAttribute('aria-pressed') || '');
const prompts = () => p.evaluate(() => window.__prompts);
const tracks = () => p.evaluate(() => window.__track.length);
const until = async (test, n = 40) => { for (let k = 0; k < n; k++) { if (await test()) return true; await p.waitForTimeout(100); } return false; };
const marks = () => p.evaluate(() => { const g = n => (performance.getEntriesByName('lumina-outline-' + n).pop() || {}).startTime; const c = g('click'); return {first:g('first') - c, refined:g('refined') - c}; });
const clear = () => p.evaluate(() => performance.clearMarks());
const shot = async name => { if (process.env.OUTLINE_SHOTS) await p.screenshot({path:path.join(process.env.OUTLINE_SHOTS, name + '.png')}); };

await p.keyboard.press('s');
const cv = await (await p.$('[data-lumina="viewer-outlines"]')).boundingBox(), xy = (fx, fy) => [cv.x + cv.width * fx, cv.y + cv.height * fy];
ok(await until(async () => /^Point at a thing/.test(await say())), 'the line says what to do: ' + JSON.stringify(await say()));
await p.waitForTimeout(400);
const ahead = (await prompts()).length;
ok(ahead === 1, 'the subject is outlined ahead once the frame is read: ' + ahead);

// 1. pointing
await p.mouse.move(...xy(0.28, 0.48)); await p.mouse.move(...xy(0.3, 0.5));
ok(await until(async () => (await prompts()).length === ahead + 1), 'pointing asks one outline, at the pointer: ' + JSON.stringify((await prompts()).slice(ahead)));
const hp = (await prompts())[ahead];
ok(hp && Math.abs(hp.points[0].x - 0.3) < 0.02 && hp.points.length === 1, 'where it points');
await p.waitForTimeout(150);
ok(await pick() === '', 'nothing is picked by pointing');
await shot('after-1-hover');

// 2. a click inside the outline shown
await clear(); await p.mouse.click(...xy(0.31, 0.51));
await until(async () => await pick() === 'true', 10);
ok(await pick() === 'true', 'the click picks it');
ok((await prompts()).length === ahead + 1, 'without asking again: ' + (await prompts()).length);
const m1 = await marks();
ok(m1.first >= 0 && m1.first <= 100, 'click → first outline drawn ≤ 100 ms (page): ' + m1.first.toFixed(1) + ' ms');
console.log('      click → refined (pointed first): ' + m1.refined.toFixed(1) + ' ms');

// 3. following starts by itself
ok(await until(async () => await tracks() === 1, 20), 'following starts by itself after the pick: ' + await tracks());
ok((await p.evaluate(() => window.__track[0].start.prompted)) === true, 'prompted');
ok(await until(async () => /^Following · \d+%/.test(await say()), 20), 'one sentence while it runs: ' + JSON.stringify(await say()));
ok(await until(async () => !!(await p.$('[data-lumina="follow-strip"]')), 20), 'the band fills while it runs');
ok(!(await p.$('[data-lumina="follow-go"]')), 'no Follow button');
await shot('after-2-following');

// 4. done
ok(await until(async () => /^Followed/.test(await say()), 40), 'done: ' + JSON.stringify(await say()));
ok(/^Followed · 1 spot to check$/.test(await say()), 'the spots to check: ' + JSON.stringify(await say()));
const prim = await p.$$eval('[data-lumina="viewer-selections"] .lm-primary', els => els.map(e => e.innerText));
ok(prim.length === 1 && prim[0] === 'Save matte', 'one primary action, Save matte: ' + JSON.stringify(prim));
const words = await p.$$eval('[data-lumina="follow"] button:not(.lm-primary)', els => els.map(e => e.innerText + ':' + e.className));
ok(words.length >= 1 && words.every(w => /:lm-quiet\b/.test(w)), 'the rest are quiet buttons: ' + JSON.stringify(words));
ok(!(await p.$('[data-lumina="follow-say"]')), 'details folded');
await shot('after-3-followed');
await p.click('[data-lumina="outline-say"]');
ok(await until(async () => /followed · every frame · in \d+% of the clip/.test(await p.evaluate(() => document.querySelector('[data-lumina="follow-say"]')?.innerText || '')), 10), 'details on a click');
await shot('after-3b-details-on-click');
await p.click('[data-lumina="outline-say"]');

// 5. ⇧-click takes away, and the new outline is followed
const nb = (await prompts()).length, tb = await tracks();
await p.keyboard.down('Shift'); await p.mouse.click(...xy(0.34, 0.5)); await p.keyboard.up('Shift');
ok(await until(async () => (await prompts()).length === nb + 1), '⇧-click asks once');
const q5 = (await prompts())[nb];
ok(q5 && q5.points.length === 2 && q5.points[1].in === false, 'with a point that takes away: ' + JSON.stringify(q5 && q5.points));
ok(await until(async () => await tracks() === tb + 1, 20), 'the new outline is followed: ' + await tracks());
ok(await until(async () => /^Followed/.test(await say()), 40), 'and done again');

// 6. esc lets go; ⌘Z brings it back
const eb = await p.evaluate(() => window.__end.length);
await p.keyboard.press('Escape');
ok(await until(async () => await pick() !== 'true', 10), 'esc lets the outline go: ' + await pick());
ok(/^Point at a thing/.test(await say()) && !(await p.$('[data-lumina="follow-matte"]')), 'and its follow: ' + JSON.stringify(await say()));
ok((await p.evaluate(() => window.__end.length)) > eb, 'the Mac lets the track go');
const tz = await tracks();
await p.keyboard.press('Meta+z');
ok(await until(async () => await pick() === 'true', 10), '⌘Z brings the outline back');
ok(await until(async () => await tracks() === tz + 1, 20), 'and follows it again: ' + await tracks());
await p.keyboard.press('Meta+z');
ok(await until(async () => await pick() === 'true', 5), '⌘Z again: the outline before ⇧-click');
const pa = await p.evaluate(() => (document.querySelector('[data-ol="pick"]') ? 1 : 0));
ok(pa === 1, 'still picked');
await p.keyboard.press('Meta+z');
ok(await until(async () => await pick() !== 'true', 10), '⌘Z again: nothing picked: ' + JSON.stringify(await pick()));
ok((await prompts()).length === nb + 1, 'undo asks the Mac nothing: ' + (await prompts()).length);

// 7. a click with no pointing first, on the next clip
await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1500);
await until(async () => /^Point at a thing/.test(await say()), 30);
await p.waitForTimeout(400);
await clear(); const n7 = (await prompts()).length;
await p.mouse.click(...xy(0.75, 0.6));   // on Vision's subject, where nothing was pointed at
await until(async () => await pick() === 'true', 20);
const m7 = await marks();
ok(await pick() === 'true', 'a click with no pointing picks too');
ok(m7.first >= 0 && m7.first <= 100, 'click → first outline (cached ahead, or Vision\'s shape standing in) ≤ 100 ms: ' + m7.first.toFixed(1) + ' ms');
const asked7 = (await prompts()).slice(n7);
ok(asked7.length === 1 && asked7[0].quick === true, 'the click asks the Mac once, quick: ' + JSON.stringify(asked7));
ok(await until(async () => (await p.evaluate(() => window.__snaps.length)) >= 1, 10), 'then its edge is snapped, Vision not asked again');
const m7b = await marks();
ok(m7b.refined > 0 && m7b.refined <= 300, 'click → refined (no pointing, quick then snapped) ≤ 300 ms: ' + m7b.refined.toFixed(1) + ' ms');
await p.keyboard.press('Meta+z');
ok(await until(async () => await pick() !== 'true', 10), 'one ⌘Z takes the snapped outline back, not the quick one first: ' + JSON.stringify(await pick()));
await p.keyboard.press('Meta+Shift+z');
ok(await until(async () => await pick() === 'true', 10), '⇧⌘Z: picked again');
await shot('after-4-second-clip');
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await b.close();
if (fails) { console.log(fails + ' failed'); process.exit(1); }
console.log('all ok');
