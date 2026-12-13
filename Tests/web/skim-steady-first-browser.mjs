// Stability first (2026-12-07): the steady forecast in preprocessing, Steady at the top of Edit, the picture drawn steadied,
// and the forecast as something to ask for. Headless Chromium on the built preview, with a stand-in for the Mac's two
// answers (lumina.video.shake, SkimShake's measure; lumina.video.steady, VideoSteady's solve). The Mac's own half is
// LuminaLogicTests/VideoSteadyTests (testAPlanForecastsTheShakeBeforeAndAfter); the words and the maths are skim-steady.test.mjs.
//
//   node Tests/web/skim-steady-first-browser.mjs [--out <folder for screenshots>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pw, deadline } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
deadline('skim-steady-first-browser', 240);
const OUT = process.argv.includes('--out') ? path.resolve(process.argv[process.argv.indexOf('--out') + 1]) : null;
if (OUT) fs.mkdirSync(OUT, {recursive:true});
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-steady-first-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
// five clips of five pictures, a minute apart (no two are takes of one view)
const SRC = [['testsrc2', 37, ''], ['smptebars', 0, ''], ['testsrc', 111, ''], ['testsrc2', 148, 'hflip,'], ['testsrc2', 222, 'vflip,']];
SRC.forEach(([src, hue, flip], i) => {
  const f = path.join(dir, 'C000' + (i + 1) + '.MP4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', src + '=size=640x360:rate=24:duration=4', '-vf', flip + 'hue=h=' + hue, '-c:v', 'libvpx-vp9', '-b:v', '300k', f]);
  const t = new Date('2026-07-14T10:0' + i + ':00'); fs.utimesSync(f, t, t);
});
const ASK = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-ask.js'), 'utf8');

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:900}, deviceScaleFactor:OUT ? 2 : 1});
// The stand-in Mac. shake: C0002–C0004 are shaky (1.48, 1.90, 3.30 % of the frame a frame), C0001 and C0005 are not.
// steady: "reading" the first time a clip is asked for, then its solve: C0002 comes under the line (1.68 → 0.59 on the
// solve's own scale: 1.48 × 0.35 = 0.52 %), C0003 gets calmer and stays over it (× 0.70 = 1.33 %), C0004 is a run.
// With `frames` it sends one warp for every frame: zoom 1.15, a turn of 1°, a shift of (1 %, 2 %) of the width.
await ctx.addInitScript(() => {
  const SH = {C0002:1.48, C0003:1.9, C0004:3.3, C0005:0.6}, ST = {C0002:{crop:0.13, helps:true, unread:0, before:1.68, after:0.59}, C0003:{crop:0.13, helps:true, unread:0, before:1.9, after:1.33}, C0004:{crop:0, helps:false, unread:0.14, before:3.29, after:3.29}};
  const nameOf = q => (/C000\d/.exec(String(q)) || ['?'])[0], seen = {};
  window.__st = {asks:[], shakes:[]};
  window.lumina = {video:{
    masks:() => Promise.resolve({state:'none'}),   // a host that can outline: the panel shows its Outlines line too, as the app does
    shake:q => { const n = nameOf(q), v = SH[n] || 0.21, shaky = v >= 1; window.__st.shakes.push(n);
      return Promise.resolve({capped:false, dur:4, fps:24, frames:96, pan:12, shake:v, shaky, worst:v + 0.3, sec:{t:[0, 1, 2, 3], n:[24, 24, 24, 24], jumps:[0, 0, 0, 0], pan:[8, 12, 9, 10], shake:[v, v + 0.3, v, v], sharp:[0.5, 0.5, 0.5, 0.5], luma:[0.4, 0.4, 0.4, 0.4]}}); },
    steady:o => { const n = nameOf(o && o.path), k = n + '|' + o.mode; window.__st.asks.push({n, a:o.a, len:o.len, mode:o.mode, frames:!!o.frames});
      if (!seen[k]) { seen[k] = 1; return Promise.resolve({state:'reading', done:0.4}); }
      const r = {state:'ready', mode:o.mode, source:'vision', ...(ST[n] || {crop:0.13, helps:true, unread:0, before:0.3, after:0.1})};
      if (o.frames && r.helps) { const N = Math.max(3, Math.round(o.len * 24)), th = Math.PI / 180, t = [], m = []; for (let i = 0; i < N; i++) { t.push(o.a + i / 24); m.push(1.15 * Math.cos(th), 1.15 * Math.sin(th), 0.01, 0.02); } r.t = t; r.m = m; }
      return Promise.resolve(r); }
  }};
});
await ctx.addInitScript('window.luminaAsk = true;\n' + ASK);
const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
ctx.setDefaultTimeout(90000); await p.goto('file://' + page, {timeout:120000}); await p.waitForTimeout(800);
await p.addStyleTag({content:'[data-lumina="build"]{display:none!important}'});
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 120; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(400);
const wait = ms => p.waitForTimeout(ms), facts = () => p.evaluate(() => window.luminaSkimDebug('facts').map(c => ({id:c.id, name:c.name.replace(/\.\w+$/, ''), dur:c.dur, shake:c.facts && c.facts.shake ? c.facts.shake.clip : null, motion:c.facts && c.facts.motion || null, steady:c.facts && c.facts.steady || null})));
let shot = 0; const snap = async name => { if (!OUT) return; shot++; await p.screenshot({path:path.join(OUT, String(shot).padStart(2, '0') + '-' + name + '.png')}); };

// 1. the forecast, while the shoot is read
let F = [];
for (let k = 0; k < 120; k++) { F = await facts(); if (F.length === 5 && F.every(c => c.shake != null) && F.filter(c => c.steady).length === 3) break; await wait(500); }
console.log('facts: ' + JSON.stringify(F.map(c => [c.name, c.shake, c.motion, c.steady && [c.steady.before, c.steady.after, c.steady.crop, c.steady.helps]])));
const by = Object.fromEntries(F.map(c => [c.name, c])), A = await p.evaluate(() => window.__st.asks);
ok(F.length === 5 && F.every(c => c.shake != null), 'five clips, each with the Mac’s shake measure');
ok(['C0002', 'C0003', 'C0004'].every(n => by[n].steady) && !by.C0001.steady && !by.C0005.steady, 'the three the Mac called shaky have a forecast; the steady ones were not solved');
ok(A.length >= 6 && A.every(a => a.mode === 'calm' && a.a === 0 && !a.frames && Math.abs(a.len - by[a.n].dur) < 0.01) && !A.some(a => a.n === 'C0001' || a.n === 'C0005'), 'each asked for whole, at Calm, without frames, again while the Mac was reading (' + A.length + ' asks)');
ok(by.C0002.steady.after === 0.59 && by.C0002.steady.before === 1.68 && by.C0002.steady.crop === 0.13 && by.C0004.steady.helps === false, 'the facts keep the solve: before, after, crop, helps');

// 2. Sort: the chip
for (let k = 0; k < 3 && !(await p.$('[data-lumina="keybar"]')); k++) { await p.keyboard.press('Enter'); await wait(500); }
{ const clipsTab = p.locator('[data-lumina="levels"] [role=tab]').nth(1); if (await clipsTab.count()) { await clipsTab.click(); await wait(300); } await p.mouse.click(2, 600); await wait(300); }
// (the chip row is in the page for every tile and drawn in the full layout; the plain Sort tile shows a name and a length)
{ const chips = await p.evaluate(ids => Object.fromEntries(ids.map(([n, id]) => [n, [...document.querySelectorAll('[data-lumina="tile-chips"] [data-cid="' + id + '"]')].map(e => e.textContent.trim()).join(' | ')])), F.map(c => [c.name, c.id]));
  console.log('tiles: ' + JSON.stringify(chips));
  ok(/shaky · fixable/.test(chips.C0002 || ''), 'the tile of the clip Steady can fix says so: shaky · fixable');
  ok(/shaky/.test(chips.C0003 || '') && !/fixable/.test(chips.C0003 || '') && /shaky/.test(chips.C0004 || '') && !/fixable/.test(chips.C0004 || '') && !/shaky/.test(chips.C0001 || ''), 'the ones it can’t bring under the line say shaky; a steady clip says nothing');
  await snap('sort-forecast'); }

// 3. Edit: Steady is the first thing on the panel, with the forecast beside it
let at = 0;   // the grid's cursor starts on the first clip and stays on the clip the Viewer was closed on
const open = async name => { const i = F.findIndex(c => c.name === name); for (let k = 0; k < Math.abs(i - at); k++) { await p.keyboard.press(i > at ? 'ArrowRight' : 'ArrowLeft'); await wait(150); } at = i;
  for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await wait(700); } await wait(900); };
const row = () => p.evaluate(() => { const r = document.querySelector('[data-lumina="look-steady"]'), s = document.querySelector('[data-slider="ev"]'); if (!r) return null; const R = r.getBoundingClientRect(), S = s ? s.getBoundingClientRect() : null;
  return {say:(r.querySelector('[data-lumina="look-steady-say"]') || {}).innerText || '', tip:r.getAttribute('title') || '', top:Math.round(R.top), h:Math.round(R.height), evTop:S ? Math.round(S.top) : null,
    ol:!!document.querySelector('[data-lumina="outlines-title"]') && !!document.querySelector('[data-lumina="tab-outline"]'), modes:[...r.querySelectorAll('[role=radio]')].map(x => x.innerText.trim() + ':' + x.getAttribute('aria-checked')).join(' '), marks:(() => { const m = document.querySelector('[data-lumina="rail-marks"]'); return m ? Math.round(m.getBoundingClientRect().bottom) : null; })(), strip:(() => { const m = document.querySelector('[data-lumina="furled-takes"]'); return m ? Math.round(m.getBoundingClientRect().top) : null; })()}; });
const pic = () => p.evaluate(() => { const v = document.querySelector('[data-pic] video'), c = document.querySelector('[data-lumina="viewer-preview"]'), g = s => s ? {translate:s.translate, rotate:s.rotate, scale:s.scale} : null;
  return {v:v ? g(getComputedStyle(v)) : null, c:c ? g(getComputedStyle(c)) : null, w:v ? v.clientWidth : 0, vw:v ? v.videoWidth : 0}; });
await open('C0002');
let R = await row(); console.log('row: ' + JSON.stringify(R));
ok(R && R.evTop != null && R.top < R.evTop, 'Edit opens with Steady over the sliders (row at ' + (R && R.top) + ', Exposure at ' + (R && R.evTop) + ')');
ok(R && R.modes === 'Off:true Calm:false Locked:false', 'Off · Calm · Locked, off to begin with');
ok(R && /^1\.48 → ~0\.52 % · crop 13 %$/.test(R.say) && /about 0\.52 % with Steady \(Calm\)/.test(R.tip), 'the forecast beside it: ' + (R && R.say));
ok(R && R.marks != null && R.strip != null && R.marks <= R.strip && R.ol, 'with Steady and the Outlines line the clip\'s mark stays above the strip at 1440 × 900, the ask bar showing (Selected ends at ' + (R && R.marks) + ', the strip starts at ' + (R && R.strip) + ')');
// the ask line's bar takes 80 px under the Viewer (112 until 2026-12-08, when it was made slim). With it showing the sliders are one line each (name, track, value) and
// the whole panel is on one screen. With it put away the sound dock runs the window's width at the Viewer's foot (367, owner
// 2026-12-08: "A, full-width dock") and takes 108 px of the panel's height: the rows fill what is left (25 px each at
// 1440 × 900, 37 at 1440 × 1020), one line each, on one screen.
{ const fit = () => p.evaluate(() => { const i = document.querySelector('[data-lumina="info"]'), s = i && i.querySelector('[data-lumina="slider"]'), tr = s && s.children[2], lb = s && s.children[0]; return i ? {over:i.scrollHeight - i.clientHeight, h:i.clientHeight, row:s ? Math.round(s.getBoundingClientRect().height) : 0, oneLine:!!(tr && lb && Math.abs(tr.getBoundingClientRect().top - lb.getBoundingClientRect().top) < 8), track:tr ? Math.round(tr.getBoundingClientRect().width) : 0} : null; });
  const withBar = await fit(); await snap('edit-dense-with-the-ask-bar');
  ok(withBar && withBar.over <= 0 && withBar.row === 27 && withBar.oneLine && withBar.track >= 200, 'the ask bar showing: one-line sliders, the whole panel on one screen at 1440 × 900 (' + JSON.stringify(withBar) + ')');
  const x = await p.$('[data-lumina="ask-hide"]'); if (x) { await x.click(); await wait(500); }
  const F = await fit(), R2 = await row(); console.log('panel: with the ask bar ' + JSON.stringify(withBar) + ' · put away ' + JSON.stringify(F));
  const dock = () => p.evaluate(() => { const r = s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; }, d = r('[data-lumina="sound"]'), pic = r('[data-lumina="viewer-preview"]'), i = r('[data-lumina="info"]'); return d && pic && i ? {w:Math.round(d.width), pic:Math.round(pic.width), toInfo:Math.round(d.top - i.bottom), right:Math.round(innerWidth - d.right)} : null; });
  const D = await dock();
  ok(D && D.w > D.pic && D.right === 20 && D.toInfo === 20, 'the ask bar put away: the sound dock across the window, 20 under the panel (' + JSON.stringify(D) + ')');
  ok(F && F.over <= 1 && F.row >= 24 && F.row <= 30 && F.oneLine && F.track >= 200 && R2.marks <= R2.strip, 'and the rows fill what the dock leaves, one line each, still one screen at 1440 × 900 (' + JSON.stringify(F) + ')');
  await p.setViewportSize({width:1440, height:1020}); await wait(700);
  const T2 = await fit(), D2 = await dock(), R3 = await row();
  ok(T2 && T2.over <= 1 && T2.row >= 34 && T2.row <= 42 && T2.oneLine && D2 && D2.w > D2.pic && R3.marks <= R3.strip, 'at 1440 × 1020 the rows are taller again beside the full-width dock (2026-12-08: they fill the room), still one screen (' + JSON.stringify(T2) + ')');
  await p.setViewportSize({width:1440, height:900}); await wait(700); }
await snap('edit-forecast');

// 4. Calm: the picture is drawn through the plan's warp
const n0 = (await p.evaluate(() => window.__st.asks)).length;
await p.click('[data-lumina="steady-calm"]'); await wait(300);
for (let k = 0; k < 20; k++) { await wait(300); if (/crop/.test((await row()).say) && (await pic()).v.scale !== 'none') break; }
R = await row(); let P = await pic(); console.log('calm: ' + JSON.stringify(R && R.say) + ' ' + JSON.stringify(P));
ok(R.modes === 'Off:false Calm:true Locked:false' && /^1\.48 → ~0\.52 % · crop 13 %$/.test(R.say), 'then says what it did: ' + R.say);
{ const asks = (await p.evaluate(() => window.__st.asks)).slice(n0); ok(asks.length >= 1 && asks.every(a => a.n === 'C0002' && a.mode === 'calm' && a.frames && a.a === 0), 'asked for the whole clip with its frames (' + asks.length + ' ask' + (asks.length === 1 ? '' : 's') + ': the Mac had read it for the forecast)'); }
const num = s => (String(s).match(/-?[\d.]+/g) || []).map(Number), near = (a, b, e) => Math.abs(a - b) <= (e || 0.06);
{ const t = num(P.v && P.v.translate), w = P.w;
  ok(P.vw > 0 && P.v && near(+P.v.scale, 1.15, 0.001) && near(num(P.v.rotate)[0], -1, 0.001) && near(t[0], 0.01 * w) && near(t[1], -0.02 * w), 'the video is drawn through the warp: scale ' + (P.v && P.v.scale) + ', rotate ' + (P.v && P.v.rotate) + ', translate ' + (P.v && P.v.translate) + ' (1 % and 2 % of ' + w + ' px)');
  ok(P.c && P.c.scale === P.v.scale && P.c.rotate === P.v.rotate && P.c.translate === P.v.translate, 'and its preview canvas with it'); }
await snap('edit-calm');
// zoomed in, the warp stays under the zoom: the shift grows with it
await p.keyboard.press('z'); await wait(500);
{ const Z = await pic(), t = num(Z.v && Z.v.translate), w = Z.w; ok(near(t[0], 2.5 * 0.01 * w, 0.2) && near(t[1], -2.5 * 0.02 * w, 0.2) && near(+Z.v.scale, 1.15, 0.001), 'Z (2.5×): the shift is 2.5 times as far, the warp under the zoom (' + (Z.v && Z.v.translate) + ')'); }
await p.keyboard.press('z'); await wait(400);
// Locked: a plan of its own, read first
await p.click('[data-lumina="steady-locked"]'); await wait(250);
{ const r = await row(); ok(/^reading the motion · 40 %$/.test(r.say) && r.modes === 'Off:false Calm:false Locked:true', 'Locked: its plan is asked for, and the row says the Mac is reading (' + r.say + ')'); }
for (let k = 0; k < 20; k++) { await wait(300); if (/crop/.test((await row()).say)) break; }
ok(/crop 13 %$/.test((await row()).say) && (await pic()).v.scale === '1.15', 'then drawn through it: ' + (await row()).say);
await p.click('[data-lumina="steady-off"]'); await wait(400);
P = await pic(); R = await row();
ok(P.v.scale === 'none' && P.v.rotate === 'none' && P.v.translate === 'none' && R.modes === 'Off:true Calm:false Locked:false', 'Off: the picture as shot again');

// 5. the other verdicts
await p.keyboard.press('Escape'); await wait(500);
await open('C0003'); R = await row(); ok(/^1\.90 → ~1\.33 % · still shaky$/.test(R.say), 'a clip Steady only calms: ' + R.say);
await p.keyboard.press('Escape'); await wait(500);
await open('C0004'); R = await row(); ok(/^shaky · can’t be steadied$/.test(R.say) && /too much motion to steady/.test(R.tip), 'a run: ' + R.say);
await p.click('[data-lumina="steady-calm"]'); for (let k = 0; k < 20; k++) { await wait(300); if (/as shot/.test((await row()).say)) break; }
R = await row(); P = await pic(); ok(/^too much motion · as shot$/.test(R.say) && P.v.scale === 'none', 'Calm on it anyway: drawn as shot, and it says so (' + R.say + ')');
await p.click('[data-lumina="steady-off"]'); await wait(300);
await p.keyboard.press('Escape'); await wait(500);
await open('C0001'); R = await row(); ok(/^steady · 0\.21 %$/.test(R.say), 'a steady clip: ' + R.say);
await p.keyboard.press('Escape'); await wait(600);

// 6. asked for
const view0 = () => p.evaluate(() => { const c = window.luminaCanvas.current(); return {kind:c ? c.kind : null, found:c && c.found ? c.found.slice() : [], order:c ? c.order.slice() : []}; });
const say = async q => { await p.keyboard.press('/'); await wait(200); await p.keyboard.type(q, {delay:10}); await wait(350); await p.keyboard.press('Enter'); await wait(700); };
const shut = async () => { await p.keyboard.press('Escape'); await wait(200); await p.keyboard.press('Escape'); await wait(400); };
const names = ids => ids.map(id => (F.find(c => c.id === id) || {}).name || id);
await p.mouse.click(2, 600); await wait(200);
await say('shaky but fixable'); { const v = await view0(); ok(names(v.found).join(' ') === 'C0002' && v.order.length === 5, '"shaky but fixable": ' + names(v.found).join(' ') + ', every clip still on the grid'); await snap('ask-fixable'); } await shut();
await say('can’t be steadied'); { const v = await view0(); ok(names(v.found).sort().join(' ') === 'C0003 C0004', '"can’t be steadied": ' + names(v.found).sort().join(' ')); } await shut();
await say('steadiest after the fix'); { const v = await view0(); ok(v.kind === 'rank' && names(v.order).join(' ') === 'C0001 C0002 C0005 C0003 C0004', '"steadiest after the fix" ranks by the forecast: ' + names(v.order).join(' ')); await snap('ask-rank'); } await shut();
await say('steadiest first'); { const v = await view0(); ok(v.kind === 'rank' && names(v.order).join(' ') === 'C0001 C0005 C0002 C0003 C0004', '"steadiest first" is still the clips as shot: ' + names(v.order).join(' ')); } await shut();

ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
