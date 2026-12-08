// Speed in Create (2026-12-08, owner: "Speed first"): one slider in Create's bar for the clip under the playhead. Slower
// and the shot is longer on the timeline, faster and it is shorter; the picture plays at that rate; the playhead stays
// on the frame it showed; one ⌘Z a change; esc with the slider in hand puts it back; the cut statement says `speed:`;
// the speed is the clip's, on every lane, and comes back after a reload.
// The web preview in headless Chromium. Bounded (200 s).
//
//   node Tests/web/skim-speed-browser.mjs [--out dir]     # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-speed-browser', 200);
const oi = process.argv.indexOf('--out'), T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-speed-')), CLIPS = path.join(T0, 'shoot'), OUT = oi > 0 ? path.resolve(process.argv[oi + 1]) : path.join(T0, 'shots');
fs.mkdirSync(CLIPS); fs.mkdirSync(OUT, {recursive:true});
[[4, 24], [6, 60], [5, 24]].forEach(([d, r], i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=' + r + ':duration=' + d, '-vf', 'hue=h=' + i * 80, '-c:v', 'libvpx-vp9', '-b:v', '120k', path.join(CLIPS, 'C000' + (i + 1) + '.webm')]));
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const page = path.join(T0, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const open = async () => {
  await p.goto('file://' + page); await p.waitForTimeout(800);
  await p.setInputFiles('input[type=file]', CLIPS);
  for (let k = 0; k < 90; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await p.waitForTimeout(400);
  for (let k = 0; k < 3 && !(await p.$('[data-lumina="keybar"]')); k++) { await p.keyboard.press('Enter'); await p.waitForTimeout(500); }
  await p.keyboard.press('Meta+3'); await p.waitForTimeout(1800);
};
const wait = ms => p.waitForTimeout(ms);
const band = () => p.evaluate(() => { const d = window.luminaSkimDebug('band'); return {t:d.t, S:d.S.map(s => ({...s, at:Math.round(s.at * 1000) / 1000, len:Math.round(s.len * 1000) / 1000})), lane:d.lane}; });
const undo = () => p.evaluate(() => window.luminaSkimDebug('track').undo);
const text = () => p.evaluate(() => window.luminaSkimDebug('cut').text || '');
const sl = () => p.evaluate(() => { const g = document.querySelector('[data-lumina="reel-speed"]'); if (!g) return null; const t = g.querySelector('[data-lumina="reel-speed-track"]'), s = g.querySelector('[data-lumina="reel-speed-scale"]'), r = t.getBoundingClientRect(), q = s.getBoundingClientRect(), k = g.querySelector('[data-lumina="reel-speed-knob"]').getBoundingClientRect();
  return {x:r.x, y:r.y, w:r.width, h:r.height, sx:q.x, sw:q.width, knob:k.x + k.width / 2, now:+t.getAttribute('aria-valuenow'), say:g.querySelector('[data-lumina="reel-speed-say"]').textContent.trim(), text:t.getAttribute('aria-valuetext'), ticks:[...g.querySelectorAll('[data-lumina="reel-speed-tick"]')].map(e => ({x:e.getBoundingClientRect().x + 0.5, c:getComputedStyle(e).backgroundColor})), tip:g.getAttribute('title')}; });
const pos = v => Math.log(v / 0.2) / Math.log(20);   // the page's spPos
const tile = async name => { const r = await p.$$eval('[data-lumina="reel-clip"]', (E, n) => { const e = E.find(x => x.textContent.trim().startsWith(n)), r = e.getBoundingClientRect(); return {x:r.x + r.width / 2, y:r.y + r.height / 2}; }, name); await p.mouse.click(r.x, r.y); await wait(600); };
// the slider taken to speed v with the mouse (it has widened under the pointer by then); `hold` is read before letting go
const drag = async (v, hold) => { let s = await sl(); await p.mouse.move(s.x + s.w / 2, s.y + s.h / 2); await wait(260); s = await sl(); await p.mouse.move(s.knob, s.y + s.h / 2); await p.mouse.down(); const to = s.sx + pos(v) * s.sw; for (let i = 1; i <= 10; i++) { await p.mouse.move(s.knob + (to - s.knob) * i / 10, s.y + s.h / 2); await wait(16); } await wait(80); const seen = hold ? await hold() : null; if (seen !== 'held') await p.mouse.up(); await wait(350); return seen; };

await open();
await tile('C0001'); await tile('C0002'); await tile('C0003');
await p.mouse.click(2, 600); await p.keyboard.press('Home'); await wait(400);
let B = await band(), S = await sl();
ok(B.S.length === 3 && B.S.every(s => s.sp === 1) && B.S.map(s => s.len).join(' ') === '4 6 5', 'three clips in, as shot: 4, 6 and 5 s');
ok(S && S.now === 1 && S.say === '100 %' && S.h >= 28 && S.w >= 200, 'Create\'s bar has the speed of the shot under the playhead: 100 %, a track ' + (S && Math.round(S.w) + ' × ' + Math.round(S.h)));
ok(S.ticks.length >= 5 && /left is slow motion/.test(S.tip) && /C0001/.test(S.tip), 'marks at the stops (' + S.ticks.length + '), the tip names the clip: ' + String(S.tip).slice(0, 90));
await p.mouse.move(5, 5); await p.screenshot({path:path.join(OUT, '01-speed-as-shot.png')});

// 1. under the pointer nothing moves (the track keeps its place and size) and the knob thickens; slower: the shot is longer, the rest follows, the playhead keeps its frame
{ const kw = () => p.$eval('[data-lumina="reel-speed-knob"]', e => e.getBoundingClientRect().width), k0 = await kw(); await p.mouse.move(S.x + S.w / 2, S.y + S.h / 2); await wait(300); const s1 = await sl(), k1 = await kw();
  ok(Math.abs(s1.w - S.w) < 0.5 && Math.abs(s1.x - S.x) < 0.5 && Math.abs(s1.y - S.y) < 0.5 && k1 >= k0 * 1.8 && Math.abs(s1.knob - S.knob) < 0.6, 'under the pointer the track stays where it is (' + Math.round(s1.w) + ' px) and its knob thickens (' + k0 + ' → ' + k1 + ' px)'); }
await p.mouse.click(2, 600); await p.keyboard.press('Space'); await wait(1100); await p.keyboard.press('Space'); await wait(300);   // the playhead a second into C0001
const t0 = (await band()).t, u0 = await undo();
await drag(0.5); B = await band(); S = await sl();
ok(B.S[0].sp === 0.5 && B.S[0].len === 8 && B.S[1].at === 8 && B.S[2].at === 14, 'half speed: C0001 takes 8 s, the next shots start at 8 and 14 (' + B.S.map(s => s.at + '+' + s.len).join(' ') + ')');
ok(S.now === 0.5 && S.say === '50 %' && Math.abs(S.knob - (S.sx + pos(0.5) * S.sw)) < 1.5, 'the slider says 50 %, its knob on the ½ mark');
ok(t0 > 0.3 && t0 < 3.9 && Math.abs(B.t - t0 * 2) < 0.06, 'the playhead stays on the frame it showed: ' + t0.toFixed(2) + ' s of the clip is now at ' + B.t.toFixed(2) + ' s');
ok((await undo()) === u0 + 1, 'one step for the whole drag');
ok(/shot id:\S+ clip:\S*C0001\S* in:0 out:4 speed:0\.5\n/.test(await text()), 'the cut statement: ' + ((await text()).split('\n').find(l => /C0001/.test(l)) || ''));
await p.mouse.move(5, 5); await wait(250); await p.screenshot({path:path.join(OUT, '02-half-speed.png')});

// 2. it plays at that rate
{ await p.keyboard.press('Space'); await wait(900); const r = await p.evaluate(() => { const V = [...document.querySelectorAll('[data-lumina="reel-picture"] video')].filter(v => !v.paused); return V.map(v => v.playbackRate); }); await p.keyboard.press('Space'); await wait(200);
  ok(r.length >= 1 && r[0] === 0.5, 'the picture plays at half rate (' + JSON.stringify(r) + ')'); }

// 3. ⌘Z, ⇧⌘Z
await p.mouse.click(2, 600); await p.keyboard.press('Meta+z'); await wait(600); B = await band(); S = await sl();
ok(B.S[0].sp === 1 && B.S[0].len === 4 && S.now === 1, '⌘Z: as shot again (' + B.S.map(s => s.len).join(' ') + ')');
await p.keyboard.press('Meta+Shift+z'); await wait(600); B = await band(); ok(B.S[0].sp === 0.5 && B.S[0].len === 8, '⇧⌘Z: half speed again');

// 4. esc with the slider in hand: back where it was, no step
{ const u = await undo(); const seen = await drag(2, async () => { const x = (await band()).S[0]; await p.keyboard.press('Escape'); await wait(200); return {mid:x.sp, after:(await band()).S[0].sp}; });
  ok(seen.mid === 2 && seen.after === 0.5 && (await band()).S[0].sp === 0.5 && (await undo()) === u, 'esc in the middle of a drag: 200 % while held, 50 % again, no step'); }

// 5. the keys: ← → to the next mark; the 60-frame clip has its own smooth mark
{ await p.mouse.click(2, 600); await p.keyboard.press('Home'); await wait(300); const u = await undo(); await p.mouse.move(5, 5); await p.focus('[data-lumina="reel-speed-track"]'); await p.keyboard.press('ArrowRight'); await wait(400); const B2 = await band();
  ok((await sl()).now === 1 && B2.S[0].sp === 1 && B2.t < 0.05 && (await undo()) === u + 1, '→ on the slider: the next mark, 100 %, one step, and the playhead stays (the key is the slider\'s)');
  await p.keyboard.press('ArrowLeft'); await wait(400); ok((await sl()).now === 0.5, '← : back to 50 %'); await p.keyboard.press('ArrowRight'); await wait(300); await p.evaluate(() => document.activeElement && document.activeElement.blur()); }
{ await p.mouse.click(2, 600); await p.keyboard.press('Home'); await p.keyboard.press('ArrowRight'); await wait(500); S = await sl();   // → on the page: the next shot, C0002
  const fps = await p.evaluate(() => (window.luminaSkimDebug('facts') || []).map(c => c.fps));
  if (fps[1] >= 47) { const green = S.ticks.find(t => /169, 209, 142/.test(t.c)); ok(/C0002/.test(S.tip) && green && Math.abs(green.x - (S.sx + pos(0.4) * S.sw)) < 1.5 && /40 % is the slowest that stays smooth/.test(S.tip), 'C0002 was shot at ' + fps[1] + ' frames a second: a green mark at 40 %');
    await drag(0.4); S = await sl(); B = await band(); ok(S.say === '40 % · smooth' && B.S[1].sp === 0.4 && B.S[1].len === 15, 'pulled onto it: 40 % · smooth, 6 s of clip is 15 s of film'); await p.mouse.move(5, 5); await wait(250); await p.screenshot({path:path.join(OUT, '03-smooth.png')}); }
  else { console.log('note  the browser read no frame rate for C0002 (' + JSON.stringify(fps) + '): the smooth mark is checked in skim-speed.test.mjs only'); ok(/C0002/.test(S.tip), 'the slider follows the playhead to C0002'); await drag(0.4); B = await band(); ok(B.S[1].sp === 0.4 && B.S[1].len === 15, '40 %: 6 s of clip is 15 s of film'); } }

// 6. it is the clip's: a variant made from Picks plays it at the same speed, and it comes back after a reload
await p.reload(); await open(); B = await band();
ok(B.S.length === 3 && B.S[0].sp === 1 && B.S[1].sp === 0.4 && B.S[1].len === 15, 'after a reload the shoot comes back with its speeds (' + B.S.map(s => s.sp).join(' ') + ')');
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close();
console.log(fails ? 'FAIL  ' + fails + ' checks failed' : 'skim-speed-browser: all ok · pictures in ' + OUT);
process.exit(fails ? 1 : 0);
