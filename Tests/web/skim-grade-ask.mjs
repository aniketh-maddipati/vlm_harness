// Skim's grade panel, slices 3 and 4 (docs/video/SLIDERS.md): Match to… and the ask chips, in the web preview build in
// headless Chromium over three clips made here with ffmpeg (one neutral, one with a warm cast, one with a green cast).
// Bounded (LUMINA_WEB_LIMIT, 420 s: the Mac this runs on is often loaded).
//   1. Match to…: the button arms a pick, a click on a shot is the reference, the other shots get Temperature / Tint (and
//      Exposure / Blacks) on their own layer: visible slider values, one ⌘Z for all of them; esc lets the pick go.
//   2. The ask: "warm" ⏎ → three chips; hovering a chip puts the sliders where it would and shows it on the picture
//      (pointer → slider drawn, reported; gate 150 ms); ⏎ takes it (one ⌘Z); ⇧⏎ takes its mirror (cooler); esc lets the
//      chips go; "less teal in the shadows" moves the Shadows zone; "match the first shot" gives match candidates.
//
//   node Tests/web/skim-grade-ask.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-grade-ask', 420);
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-ask-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
// the same scene three times: as made, with a warm cast, with a green cast
const casts = ['null', 'colorchannelmixer=rr=1.12:bb=0.84', 'colorchannelmixer=rr=0.92:gg=1.1:bb=0.9'];
casts.forEach((vf, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=3', '-vf', vf,
  '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + (i + 1) + '.MP4')]));

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:1000}}), errs = [];
await ctx.addInitScript(() => { try { localStorage.setItem('lumina-skimrail', 'more'); } catch (x) {} });   // the rail's More open (2026-12-06): these checks use what it holds
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); if (process.env.DBG) p.on('console', m => console.log('CON', m.text().slice(0, 300)));
ctx.setDefaultTimeout(90000); await p.goto('file://' + page, {timeout:120000}); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 80; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(1500);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1500);

const say = () => p.evaluate(() => document.querySelector('[data-lumina="look-say"]')?.innerText || '');
const val = k => p.evaluate(k => document.querySelector('[data-slider="' + k + '"] [data-lumina="slider-value"]')?.innerText.replace(/\s+/g, ' ').trim(), k);
const looks = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.indexOf('lumina-skim:looks:') === 0); try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (x) { return {}; } });
const chips = () => p.$$eval('[data-gschip]', r => r.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
const ask = async q => { await p.click('[data-lumina="look-ask-q"]'); await p.keyboard.press('Meta+a'); await p.keyboard.type(q); await p.keyboard.press('Enter');
  for (let k = 0; k < 40 && !(await chips()).length; k++) await p.waitForTimeout(250); };
const ids = await p.evaluate(() => [...new Set([...document.querySelectorAll('[data-strip]')].map(x => x.getAttribute('data-strip')))]);

// 1. Match to…
ok(!!(await p.$('[data-lumina="look-match-go"]')), 'a Match to… button in the panel: ' + await p.$eval('[data-lumina="look-match-go"]', x => x.innerText).catch(() => '-'));
await p.click('[data-lumina="look-match-go"]'); await p.waitForTimeout(200);
ok(await p.$eval('[data-lumina="look-match-go"]', x => x.getAttribute('aria-pressed')) === 'true', 'it arms a pick: ' + await p.$eval('[data-lumina="look-match-say"]', x => x.innerText));
await p.keyboard.press('Escape'); await p.waitForTimeout(200);
ok(await p.$eval('[data-lumina="look-match-go"]', x => x.getAttribute('aria-pressed')) !== 'true', 'esc lets the pick go');
await p.click('[data-lumina="look-match-go"]'); await p.waitForTimeout(200);
const ref = ids[0];
ok(!!ref, 'the shots are in the strip: ' + ids.length);
if (ref) {
  await p.click('[data-strip="' + ref + '"]');
  let L = {}; for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); L = await looks(); if (ids.slice(1).some(id => L[id])) break; }
  const moved = ids.slice(1).filter(id => L[id] && (L[id].temp || L[id].tint));
  ok(moved.length === ids.length - 1 && !L[ref], 'the other shots get Temperature / Tint on their own layer, the reference none: ' + JSON.stringify(ids.slice(1).map(id => L[id] || null)));
  // the warm one cooled, the green one moved toward magenta
  const w = L[ids[1]] || {}, g = L[ids[2]] || {};
  ok((w.temp || 0) < 0, 'the warm cast is taken out (Temperature down): ' + w.temp);
  ok((g.tint || 0) > 0, 'the green cast is taken out (Tint toward magenta): ' + g.tint);
  ok(/matched to/.test(await p.$eval('[data-lumina="look-match-say"]', x => x.innerText)), 'the panel says what it did: ' + await p.$eval('[data-lumina="look-match-say"]', x => x.innerText));
  await p.waitForTimeout(400); await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  L = await looks(); ok(!ids.slice(1).some(id => L[id]), 'one ⌘Z puts every shot back: ' + JSON.stringify(ids.map(id => L[id] || null)));
}

// 2. the ask
const own = async () => { const L = await looks(), id = await p.evaluate(() => document.querySelector('[data-lumina="clip-row"] [data-pic="1"]')?.getAttribute('data-clip')); return L[id] || null; };
await p.click('[data-gssec="bal"]'); await p.waitForTimeout(200);   // Temperature sits in Balance (Edit v23)
const tvRest = await val('temp');
await ask('warm');
let C = await chips();
ok(C.length === 3, '"warm" ⏎ → three chips: ' + C.join(' | '));
ok(!/\bAI\b/.test(C.join(' ') + await p.$eval('[data-lumina="look-ask"]', x => x.innerText)), 'nothing labelled AI');
// hover the second chip: the sliders and the picture follow before anything is taken
const tv0 = await val('temp');   // the first chip is shown as the chips come
const hov = await p.evaluate(() => new Promise(res => {
  const el = document.querySelectorAll('[data-gschip]')[1], v = document.querySelector('[data-slider="temp"] [data-lumina="slider-value"]'), t0v = v.innerText;
  let t0 = 0; const mo = new MutationObserver(() => { if (v.innerText !== t0v) { mo.disconnect(); requestAnimationFrame(() => res({ms:performance.now() - t0, v:v.innerText})); } });
  mo.observe(document.querySelector('[data-lumina="look-sliders"]'), {subtree:true, childList:true, characterData:true});
  t0 = performance.now(); el.dispatchEvent(new PointerEvent('pointerover', {bubbles:true})); el.dispatchEvent(new PointerEvent('pointerenter', {bubbles:false}));
  setTimeout(() => { mo.disconnect(); res({ms:-1}); }, 3000); }));
if (hov.ms < 0) { const r = await (await p.$$('[data-gschip]'))[1].boundingBox(); const t0 = Date.now(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.waitForTimeout(150); hov.ms = Date.now() - t0; hov.v = await val('temp'); hov.mouse = true; }
console.log('info  hover → sliders and picture drawn: ' + hov.ms.toFixed(1) + ' ms' + (hov.mouse ? ' (by the mouse, upper bound)' : ''));
ok(hov.v && hov.v !== tv0, 'hovering a chip puts Temperature where it would: ' + tv0 + ' → ' + hov.v);
ok(hov.ms <= (+process.env.LUMINA_HOVER_MS || 150), 'hover preview within ' + (+process.env.LUMINA_HOVER_MS || 150) + ' ms: ' + hov.ms.toFixed(1));
ok(await p.evaluate(() => document.querySelector('[data-lumina="viewer-look"]')?.dataset.look) === 'on', 'the picture shows the chip');
ok(!(await own()), 'nothing is taken yet (the clip\'s layer is empty): ' + JSON.stringify(await own()));
await p.keyboard.press('Escape'); await p.waitForTimeout(250);
ok(!(await chips()).length && await val('temp') === tvRest, 'esc lets the chips go, the sliders come back: ' + await val('temp'));
await ask('warm');
await p.keyboard.press('Enter'); await p.waitForTimeout(400);
const s1 = await say();
ok(/Temp(erature)? \+\d+/.test(s1) && ((await own()) || {}).temp > 0 && !(await chips()).length, '⏎ takes the first chip: ' + s1);
await p.click('[data-gssec="tone"]'); await p.waitForTimeout(200);
await drag0(); // the sliders stay editable after an ask
async function drag0() { const el = await p.$('[data-slider="ev"]'); await el.scrollIntoViewIfNeeded(); const r = await el.boundingBox(), y = r.y + r.height / 2, x = r.x + r.width * 0.3;
  await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i <= 6; i++) await p.mouse.move(x + 60 * i / 6, y); await p.mouse.up(); await p.waitForTimeout(800); }
ok(((await own()) || {}).ev > 0 && ((await own()) || {}).temp > 0, 'the sliders stay editable after it: ' + JSON.stringify(await own()));
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
ok(await say() === s1, '⌘Z takes the drag back: ' + await say());
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
ok(await say() === 'as shot', 'one more ⌘Z takes the whole ask back: ' + JSON.stringify(await say()));
await ask('warm');
await p.keyboard.press('Shift+Enter'); await p.waitForTimeout(400);
ok(((await own()) || {}).temp < 0, '⇧⏎ takes its mirror (cooler): ' + await say());
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);

await ask('less teal in the shadows');
C = await chips();
ok(C.length === 3, '"less teal in the shadows" → three chips: ' + C.join(' | '));
await p.keyboard.press('Enter'); await p.waitForTimeout(400);
const L2 = await looks(), cur = Object.keys(L2).find(k => L2[k] && L2[k]['grade.sh.s']);
ok(!!cur, 'it moves the Shadows zone: ' + JSON.stringify(cur && L2[cur]));
await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);

// match the first shot from a later one
await p.keyboard.press('Escape'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(900);
await ask('match the first shot');
C = await chips();
ok(C.length >= 2, '"match the first shot" → match candidates: ' + C.join(' | ') + ' ' + await p.$eval('[data-lumina="look-ask"]', x => x.innerText.replace(/\s+/g, ' ')));

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await p.screenshot({path:path.join(T, 'ask.png')}); console.log('shot  ' + path.join(T, 'ask.png'));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
