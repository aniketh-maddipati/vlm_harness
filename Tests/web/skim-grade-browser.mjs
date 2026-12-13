// Skim's grade panel (docs/video/SLIDERS.md): the web preview build in headless Chromium over clips made here with ffmpeg.
// Bounded (LUMINA_WEB_LIMIT, 420 s: the Mac this runs on is often loaded).
//   (Compare films: the Color card's button opens salvage's films side by side; G is gone, no hidden controls.)
//   1. One slider: the slider methods between GS-SLIDER-BEGIN / -END and the slider's markup are Edit v23's, byte for byte.
//   2. The panel shows the sliders in Edit's order and names; Applies to (This shot · Range · All shots), the base line with
//      its switch, Before / After; no Color pad, no hidden E or G.
//   3. A drag on Exposure grades the picture (the canvas over the video), one ⌘Z; esc mid-drag puts it back; a double-click
//      resets; ← → on a focused slider step it; a typed value lands.
//   4. All shots writes '@all' (the next clip shows it too); Range writes the range under the playhead only.
//   5. Before / After hides the look and shows it again; the Outline tab's rail holds the outlines, not the sliders (I053).
//   6. Speed: a drag move → the canvas drawn, p95 over 40 moves (reported; gated with LUMINA_GRADE_P95, the 16 ms gate is a Mac GPU's).
//
//   node Tests/web/skim-grade-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-grade-browser', 420);
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };

// 1. byte for byte
{
  const skim = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html'), 'utf8');
  const edit = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/Lumina Edit v23.dc.html'), 'utf8');
  const blk = skim.slice(skim.indexOf('// GS-SLIDER-BEGIN'), skim.indexOf('// GS-SLIDER-END'));
  const method = (src, name) => { const m = new RegExp('\\n  ' + name + '\\(([^\\n]*?)\\)\\{').exec(src); if (!m) return null; let i = src.indexOf('{', m.index + m[0].length - 1), d = 0, q = null;
    for (; i < src.length; i++) { const ch = src[i]; if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; } else if (ch === '\'' || ch === '"' || ch === '`') q = ch; else if (ch === '{') d++; else if (ch === '}' && --d === 0) break; }
    return src.slice(m.index + 1, i + 1); };
  const names = ['val', 'pos', 'fromPos', 'calAt', 'gain', 'dec', 'prec', 'clampV', 'sg', 'fmt', 'fmtHeld', 'short', 'detent', 'haptic', 'sDown', 'sWheel', 'nudge', 'startEdit', 'commitEdit', 'ticks', 'sliderRow'];
  const diff = names.filter(n => { const e = method(edit, n), s = method('\n' + blk, n); return !e || e !== s; });
  ok(!diff.length, 'the slider methods are Edit v23\'s byte for byte' + (diff.length ? ': differ ' + diff.join(' ') : ' (' + names.length + ')'));
  const mk = src => { const a = src.indexOf('<div data-lumina="slider" data-slider="{{ s.k }}"'); return a < 0 ? null : src.slice(a, src.indexOf('              </sc-for>', a)); };
  // Skim's copy carries declared changes: SVG geometry under data-svg* (svgSync sets it after the render, so the page logs no
  // SVG parse errors), the value as a real <button> (skim-mobile: every onClick on a button), and no pick white (Skim has no wb)
  const skimForm = h => h && h.replace(/(<path\b[^>]*?) d="\{\{/g, '$1 data-svgd="{{').replace('<rect x="{{ s.bx }}" y="0" width="{{ s.bw }}"', '<rect data-svgx="{{ s.bx }}" y="0" data-svgw="{{ s.bw }}"')
    .replace(/<sc-if value="\{\{ s\.pickOn \}\}"[^\n]*?<\/svg><\/span><\/sc-if>/, '')
    .replace('<span data-lumina="slider-value" onClick="{{ s.edit }}" onPointerDown="{{ s.numDown }}" style="box-sizing:border-box;', '<button type="button" data-lumina="slider-value" onClick="{{ s.edit }}" onPointerDown="{{ s.numDown }}" style="box-sizing:border-box;padding:0;border:0;margin:0;font:inherit;-webkit-appearance:none;appearance:none;')
    .replace('{{ s.vu }}</span></span></sc-if>', '{{ s.vu }}</span></button></sc-if>')
    .replace('data-slider="{{ s.k }}" role="slider"', 'data-slider="{{ s.k }}" data-group="{{ s.grp }}" role="slider"');   // + the group's word over its first slider (Light, Color: 2026-12-07)
  ok(mk(skim) && mk(skim) === skimForm(mk(edit)), 'the slider\'s markup is Edit v23\'s byte for byte (but data-svg*, the value button, no pick white)');
  const gone = ['<div data-lumina="look-hub"', 'data-lumina="look-compare" title', "code === 'KeyG') { e.preventDefault(); this.cmpOpen", "e.code === 'KeyE' || kl === 'e') && !st.held"].filter(x => skim.includes(x));
  ok(!gone.length, 'no Color pad, no G compare in the page' + (gone.length ? ': ' + gone.join(' · ') : ''));
}

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-grade-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 2; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=4', '-vf', 'hue=h=' + i * 11,
  '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + i + '.MP4')]);

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:1000}}), errs = [];
await ctx.addInitScript(() => { try { localStorage.setItem('lumina-skimrail', 'more'); } catch (x) {} });   // the rail's More open (2026-12-06): these checks use what it holds
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); if (process.env.DBG) p.on('console', m => console.log('CON', m.text().slice(0, 300)));
ctx.setDefaultTimeout(90000); await p.goto('file://' + page, {timeout:120000}); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(800);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1200);

const say = () => p.evaluate(() => document.querySelector('[data-lumina="look-say"]')?.innerText || '');
const val = k => p.evaluate(k => document.querySelector('[data-slider="' + k + '"] [data-lumina="slider-value"]')?.innerText.replace(/\s+/g, ' ').trim(), k);
const lookOn = () => p.evaluate(() => document.querySelector('[data-lumina="viewer-look"]')?.dataset.look);
const looks = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.indexOf('lumina-skim:looks:') === 0); try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (x) { return {}; } });
const box = async k => { const el = await p.$('[data-slider="' + k + '"]'); await el.scrollIntoViewIfNeeded(); return el.boundingBox(); };
// the pointer goes to the slider first and the slider is measured again under it: a render the move itself brings (the
// top bar's "ready" line going, 6 s after the read, 56 px) moves the panel, and a press at the old place lands a row off
const drag = async (k, dx, opts = {}) => { let r = await box(k), y = r.y + r.height / 2, x = r.x + r.width * 0.3; await p.mouse.move(x, y);
  for (let i = 0; i < 4; i++) { await p.waitForTimeout(60); const q = await box(k); if (Math.abs(q.y - r.y) < 1 && Math.abs(q.x - r.x) < 1) break; r = q; y = r.y + r.height / 2; x = r.x + r.width * 0.3; await p.mouse.move(x, y); }
  await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(x + dx * i / 8, y); if (opts.esc) await p.keyboard.press('Escape'); await p.mouse.up(); await p.waitForTimeout(250); };

// 2. the panel
if (process.env.DBG) { console.log('errs', errs); await p.screenshot({path:path.join(T, 'open.png')}); console.log(path.join(T, 'open.png')); }
ok(!!(await p.$('[data-lumina="look"]')), 'the Viewer has the grade panel');
const names = await p.$$eval('[data-lumina="look-sliders"] [data-lumina="slider"]', r => r.map(x => x.getAttribute('aria-label')));
ok(names.join(' · ') === 'Exposure · Contrast · Highlights · Shadows · Whites · Blacks · Temperature · Tint · Saturation · Vibrance', 'Edit\'s names and order: ' + names.join(' · '));
ok((await p.$$eval('[data-lumina="look-applies"] [data-lkto]', r => r.map(x => x.innerText.trim()))).join(' · ') === 'This shot · Range · All shots', 'Applies to: This shot · Range · All shots');
ok(await p.$eval('[data-lkto="rng"]', x => x.getAttribute('aria-disabled')) === 'true', 'Range is off while the clip has no range');
ok(/nothing to convert|→ Rec\.709/.test(await p.$eval('[data-lumina="look-base-say"]', x => x.innerText)), 'the base line says what the base does: ' + await p.$eval('[data-lumina="look-base-say"]', x => x.innerText));
ok(!!(await p.$('[data-lumina="look-before"]')), 'a Before / After button');
// 2026-12-06 (owner: "simplify edit controls … the most important things available"): the rail rests on six sliders and one
// fold, More, holds the rest (Tests/web/skim-editbar-browser.mjs); this suite opens it before the page loads
ok(!(await p.$('[data-lumina="look-hub"]')) && await p.$eval('[data-lumina="look-more"]', x => x.getAttribute('aria-expanded')) === 'true', 'no Color pad; the one fold, More, is open here');
ok(await say() === 'as shot', 'a clip starts as shot');

// 3. Exposure by drag
const v0 = await val('ev');
await drag('ev', 120);
const s1 = await say(), e1 = await val('ev');
ok(/^Exposure \+\d\.\d\d$/.test(s1) && e1 !== v0, 'a drag on Exposure moves it: ' + v0 + ' → ' + e1 + ' (' + s1 + ')');
await p.waitForTimeout(300);
ok(await lookOn() === 'on', 'the grade canvas draws the picture: ' + await lookOn());
await p.waitForTimeout(800); await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
ok(await say() === 'as shot', 'one ⌘Z takes the whole drag back: ' + JSON.stringify(await say()));
await drag('con', 100, {esc:true});
ok(await say() === 'as shot', 'esc during a drag puts it back: ' + JSON.stringify(await say()));
await p.click('[data-gssec="bal"]'); await p.waitForTimeout(200);   // Edit v23's Balance: Temperature · Tint · Saturation (+ Vibrance)
await drag('sat', 80); await p.waitForTimeout(800);
ok(/Saturation \+\d+/.test(await say()), 'Saturation moved: ' + await say());
await p.dblclick('[data-slider="sat"]'); await p.waitForTimeout(300);
ok(await say() === 'as shot', 'a double-click resets: ' + JSON.stringify(await say()));
await p.focus('[data-slider="tint"]'); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200);
ok(/^Tint \+\d+$/.test(await say()), '→ on a focused slider steps it: ' + await say());
await p.keyboard.press('ArrowDown'); ok(await p.evaluate(() => document.activeElement?.getAttribute('data-slider')) === 'sat', '↓ goes to the next slider (Saturation)');
await p.keyboard.press('Escape'); await p.waitForTimeout(800);
ok(!!(await p.$('[data-lumina="viewer-top"]')), 'esc lets go of the slider and stays in the Viewer');
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
ok(await say() === 'as shot', 'the arrows were one ⌘Z: ' + JSON.stringify(await say()));
await p.click('[data-gssec="tone"]'); await p.waitForTimeout(200);
await p.click('[data-slider="ev"] [data-lumina="slider-value"]'); await p.waitForTimeout(150);
await p.keyboard.press('Meta+a'); await p.keyboard.type('0.5'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
ok(/^Exposure \+0\.50$/.test(await say()), 'a typed value lands: ' + await say());

// 5. Before / After
const lk1 = await lookOn();
await p.click('[data-lumina="look-before"]'); await p.waitForTimeout(300);
ok(await lookOn() === 'as shot' && /before/.test(await say()) && /\+0\.00|^0\.00/.test((await val('ev')) || ''), 'Before: the picture and the sliders as shot: ' + await lookOn() + ' · ' + await val('ev'));
await p.click('[data-lumina="look-before"]'); await p.waitForTimeout(300);
ok(await lookOn() === lk1 && /\+0\.50/.test(await val('ev')), 'After: the look again');
// Compare films (salvage's, once on G): a visible button in the Color card opens it; esc closes it
ok(!!(await p.$('[data-lumina="look-films"]')), 'Compare films is a visible button in the Color card');
await p.click('[data-lumina="look-films"]'); await p.waitForTimeout(500);
ok(!!(await p.$('[data-lumina="compare"]')) && (await p.$$('[data-lumina="compare-cell"]')).length === 4, 'Compare films opens the four films side by side: ' + (await p.$$('[data-lumina="compare-cell"]')).length);
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
ok(!(await p.$('[data-lumina="compare"]')), 'esc closes it');

// 4. All shots, then Range
await p.click('[data-lkto="all"]'); await p.waitForTimeout(150);
await p.click('[data-gssec="bal"]'); await p.waitForTimeout(200);
await drag('temp', 90); await p.waitForTimeout(800);
let L = await looks(); ok(L['@all'] && L['@all'].temp > 0, 'All shots writes the shared layer: ' + JSON.stringify(L['@all']));
const name0 = await p.evaluate(() => document.querySelector('[data-lumina="info-head"] span')?.innerText);
await p.keyboard.press('Escape'); await p.waitForTimeout(150);   // the dragged slider has the keys (Edit's): esc gives them back
await p.keyboard.press('ArrowRight'); await p.waitForTimeout(900);
ok(await p.evaluate(() => document.querySelector('[data-lumina="info-head"] span')?.innerText) !== name0, 'on the next clip');
ok(/Temp(erature)? \+\d+/.test(await say()) && await lookOn() === 'on', 'All shots shows on the next clip too: ' + await say());
await p.click('[data-lkto="clip"]'); await p.waitForTimeout(150);
ok(await say() === 'as shot', 'This shot: the next clip\'s own layer is empty');
// a range: I at 1 s, O at 3 s (the band's keys at the playhead)
await p.evaluate(() => { const v = document.querySelector('video'); if (v) v.currentTime = 1; }); await p.waitForTimeout(400);
await p.keyboard.press('i'); await p.evaluate(() => { const v = document.querySelector('video'); if (v) v.currentTime = 3; }); await p.waitForTimeout(400); await p.keyboard.press('o'); await p.waitForTimeout(400);
const rgOn = await p.$eval('[data-lkto="rng"]', x => x.getAttribute('aria-disabled'));
ok(rgOn === 'false', 'with a range marked, Range can be chosen');
if (rgOn === 'false') {
  await p.click('[data-lkto="rng"]'); await p.waitForTimeout(150);
  await p.evaluate(() => { const v = document.querySelector('video'); if (v) v.currentTime = 2; }); await p.waitForTimeout(400);
  await p.click('[data-gssec="tone"]'); await p.waitForTimeout(200);
  await drag('sh', 90); await p.waitForTimeout(800);
  L = await looks(); const rk = Object.keys(L).find(k => k.indexOf('@rng:') === 0);
  ok(rk && L[rk].sh > 0, 'Range writes a layer of its own: ' + rk + ' ' + JSON.stringify(rk && L[rk]));
}

// 6. speed: drag moves → canvas drawn (gradeDraw's own time, the move's handler included)
{ const r = await box('ev'), y = r.y + r.height / 2, x = r.x + r.width * 0.4;
  await p.evaluate(() => { window.__gt = []; const v = document.querySelector('[data-lumina="viewer-look"]'); });
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 6, y);
  const ts = [];
  for (let i = 0; i < 40; i++) { const t = await p.evaluate(([x, y]) => new Promise(res => { const t0 = performance.now(); window.dispatchEvent(new PointerEvent('pointermove', {clientX:x, clientY:y, pointerId:1, bubbles:true})); requestAnimationFrame(() => res(performance.now() - t0)); }), [x + 8 + i * 2, y]); ts.push(t); }
  await p.mouse.up(); ts.sort((a, b) => a - b); const p95 = ts[Math.floor(ts.length * 0.95)];
  console.log('info  drag move → next frame p50 ' + ts[20].toFixed(1) + ' ms, p95 ' + p95.toFixed(1) + ' ms (SwiftShader, no GPU)');
  // gated only when asked (LUMINA_GRADE_P95=<ms>): SwiftShader on a shared Mac measures the load, not the panel; the 16 ms gate is a GPU's
  if (process.env.LUMINA_GRADE_P95) ok(p95 <= +process.env.LUMINA_GRADE_P95, 'drag → frame p95 within ' + process.env.LUMINA_GRADE_P95 + ' ms: ' + p95.toFixed(1));
}

// I053: the Outline tab's rail holds outlines, not the sliders
if (await p.$('[data-lumina="tab-outline"]')) { await p.click('[data-lumina="tab-outline"]'); await p.waitForTimeout(300);
  ok(!(await p.$('[data-lumina="look-sliders"]')) && !(await p.$('[data-lumina="look-applies"]')), 'Outline tab: no Color controls in the rail (I053)');
  await p.click('[data-lumina="tab-color"]'); await p.waitForTimeout(300); }
else console.log('skip  Outline tab (no outline host in the web preview)');

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await p.screenshot({path:path.join(T, 'grade.png')}); console.log('shot  ' + path.join(T, 'grade.png'));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
