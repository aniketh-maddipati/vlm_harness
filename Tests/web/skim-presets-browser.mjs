// Skim's presets (2026-12-07: "i want to save the preset of one clip and copy paste to other clips"): a clip's look
// saved under the clip's name from the Color panel, kept on this Mac (lumina-skim:presets), put onto another clip with
// one click (one ⌘Z), lit on the clips that have it, forgotten with ⌥ click. The web preview in headless Chromium.
// Bounded (150 s).
//
//   node Tests/web/skim-presets-browser.mjs               # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-presets-browser', 150);
const T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-presets-')), CLIPS = path.join(T0, 'shoot'), OUT = path.join(T0, 'shots'); fs.mkdirSync(CLIPS); fs.mkdirSync(OUT);
[3, 3, 3].forEach((d, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + d, '-vf', 'hue=h=' + i * 80, '-c:v', 'libvpx-vp9', '-b:v', '120k', path.join(CLIPS, 'C000' + (i + 1) + '.webm')]));
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const page = path.join(T0, 'preview.html'); execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const wait = ms => p.waitForTimeout(ms);
await p.goto('file://' + page); await wait(800); await p.setInputFiles('input[type=file]', CLIPS);
for (let k = 0; k < 90; k++) { await wait(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.mouse.click(2, 600); await wait(400);
for (let k = 0; k < 3 && !(await p.$('[data-lumina="keybar"]')); k++) { await p.keyboard.press('Enter'); await wait(500); }
const tab = p.locator('[data-lumina="levels"] [role=tab]').nth(1); if (await tab.count()) { await tab.click(); await wait(300); }
await p.mouse.click(2, 600); await wait(200);
const viewer = async () => { for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await wait(700); } await wait(600); };
const grid = async () => { for (let k = 0; k < 3 && (await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press('Escape'); await wait(500); } };
const I = '[data-lumina="info"] ';
const looks = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.indexOf('lumina-skim:looks:') === 0); try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (x) { return {}; } });
const evs = async () => Object.entries(await looks()).filter(([k, v]) => k[0] !== '@' && v && v.ev != null).map(([, v]) => v.ev);
const kept = () => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('lumina-skim:presets') || '[]'); } catch (x) { return null; } });
const chips = () => p.$$eval(I + '[data-lumina="look-presets"] [data-ps]', E => E.map(e => ({t:e.innerText.trim(), on:e.getAttribute('aria-pressed'), h:Math.round(e.getBoundingClientRect().height), tip:e.title})));
// the pointer off the panel first: a row it rests on is 10 px taller, and the rows under it move back as it leaves
const setEv = async v => { await p.mouse.move(400, 300); await wait(250); await p.click(I + '[data-slider="ev"] [data-lumina="slider-value"]'); await wait(250); await p.keyboard.press('Meta+a'); await p.keyboard.type(String(v)); await p.keyboard.press('Enter'); await wait(400); };
const undoN = () => p.evaluate(() => (window.luminaSkimDebug('track') || {}).undo);

await viewer();
ok(!!(await p.$(I + '[data-lumina="look-presets"]')) && (await chips()).length === 0, 'the Color panel has a Presets row, empty to begin with');
ok(/Save as a preset/.test(await p.$eval(I + '[data-lumina="look-preset-save"]', e => e.innerText)), 'a dotted box to save one');
// room under the hand: the box to save is the row's whole width, taller under the pointer; a slider row too, and nothing scrolls
{ const box = sel => p.$eval(I + sel, e => { const r = e.getBoundingClientRect(); return {w:Math.round(r.width), h:Math.round(r.height)}; }), over = () => p.$eval('[data-lumina="info"]', i => i.scrollHeight - i.clientHeight);
  await p.mouse.move(400, 300); await wait(250); const s0 = await box('[data-lumina="look-preset-save"]'), r0 = await box('[data-slider="con"]'), row = await box('[data-lumina="look-presets"]'), o0 = await over();
  ok(s0.w >= row.w - 90 && s0.h === 34, 'the box to save takes the row: ' + s0.w + ' × ' + s0.h + ' px of ' + row.w);
  await p.hover(I + '[data-lumina="look-preset-save"]'); await wait(250); const s1 = await box('[data-lumina="look-preset-save"]'); await p.screenshot({path:path.join(OUT, 'hover-save.png')});
  ok(s1.h === 44 && (await over()) <= Math.max(0, o0), 'under the pointer it is 44 px tall, and nothing scrolls');
  await p.hover(I + '[data-slider="con"]'); await wait(250); await p.screenshot({path:path.join(OUT, 'hover-row.png')}); const r1 = await box('[data-slider="con"]'), s2 = await box('[data-lumina="look-preset-save"]');
  ok(r1.h === r0.h + 10 && s2.h === 34 && (await over()) <= Math.max(0, o0), 'a slider row under the pointer is 10 px taller (' + r0.h + ' → ' + r1.h + '), the rest give way, nothing scrolls');
  // 367: the sound dock runs the window's width under the panel here and takes 108 px of its room (owner, 2026-12-08: "Keep it, 25 px rows"; 35 px before)
  ok(r0.h >= 24 && r0.h <= 30 && o0 <= 0, 'the rows fill the panel beside the full-width sound dock: ' + r0.h + ' px each at 1440 × 900, all on one screen');
  await p.mouse.move(400, 300); await wait(200); }
await p.click(I + '[data-lumina="look-preset-save"]'); await wait(300);
ok((await kept()).length === 0, 'nothing set on the clip yet: nothing saved');
await setEv(0.5); await p.click(I + '[data-lumina="look-preset-save"]'); await wait(400);
let C = await chips(), K = await kept();
ok(C.length === 1 && C[0].t === 'C0001' && C[0].on === 'true' && C[0].h >= 34, 'Exposure +0.5, saved: a chip named after the clip, lit on it (' + JSON.stringify(C.map(c => c.t + ':' + c.on)) + ')');
ok(K.length === 1 && K[0].n === 'C0001' && K[0].L.ev === 0.5, 'kept on this Mac under lumina-skim:presets');
ok(/click: onto C0001/.test(C[0].tip) && /forget/.test(C[0].tip), 'its tip says what it holds and what a click does');
await p.screenshot({path:path.join(OUT, 'preset-saved.png')});
// onto the next clip
await grid(); await p.keyboard.press('ArrowRight'); await wait(300); await viewer();
C = await chips(); ok(C.length === 1 && C[0].on === 'false' && (await evs()).length === 1, 'on the next clip the chip is there, not lit');
const u0 = await undoN();
await p.click(I + '[data-lumina="look-presets"] [data-ps="0"]'); await wait(500);
C = await chips(); let E = await evs(); ok(E.length === 2 && E.every(v => v === 0.5) && C[0].on === 'true', 'one click: this clip has the look too, the chip lit (' + JSON.stringify(E) + ')');
await p.screenshot({path:path.join(OUT, 'preset-on-the-next-clip.png')});
await p.mouse.click(700, 300); await p.keyboard.press('Meta+z'); await wait(500); E = await evs(); C = await chips();
ok(E.length === 1 && C[0].on === 'false', '⌘Z: the clip as it was, one step');
// a second preset, then the first forgotten
await setEv(1); await p.click(I + '[data-lumina="look-preset-save"]'); await wait(400); C = await chips();
ok(C.length === 2 && C[1].t === 'C0002' && C[1].on === 'true' && C[0].on === 'false', 'a second preset from this clip (' + JSON.stringify(C.map(c => c.t + ':' + c.on)) + ')');
await setEv(1.5); await p.click(I + '[data-lumina="look-preset-save"]'); await wait(400); K = await kept();
ok(K.length === 2 && K[1].L.ev === 1.5, 'saved again from the same clip: its preset is replaced, not a third');
await p.click(I + '[data-lumina="look-presets"] [data-ps="0"]', {modifiers:['Alt']}); await wait(400); C = await chips(); K = await kept();
ok(C.length === 1 && C[0].t === 'C0002' && K.length === 1 && (await evs()).length === 2, '⌥ click forgets a preset; no clip changed');
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
console.log('shots: ' + OUT);
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
