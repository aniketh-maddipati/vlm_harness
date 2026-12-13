// Skim's Color panel: fine rows for the tonal range in hand (2026-12-08: "more dynamic options that appear based on the
// range you are in for more fine control"; which range: "Tonal range"). Moving Shadows or Blacks opens the dark range's
// three rows right under that slider (its tone, its colour's hue and amount); Highlights or Whites the light range's;
// Exposure or Contrast the middle's; a Color slider folds them. They write the look's own keys, the rows share the
// panel's room, and with nothing moved the panel is the ten rows it was. Headless Chromium, bounded (150 s).
//
//   node Tests/web/skim-fine-range-browser.mjs            # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-fine-range-browser', 150);
const T0 = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-fine-')), CLIPS = path.join(T0, 'shoot'), OUT = path.join(T0, 'shots'); fs.mkdirSync(CLIPS); fs.mkdirSync(OUT);
[3, 3].forEach((d, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + d, '-vf', 'hue=h=' + i * 80, '-c:v', 'libvpx-vp9', '-b:v', '120k', path.join(CLIPS, 'C000' + (i + 1) + '.webm')]));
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
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await wait(700); } await wait(600);
const I = '[data-lumina="info"] ';
const rows = () => p.$$eval(I + '[data-lumina="look-sliders"] [data-lumina="slider"]', E => E.map(e => e.getAttribute('data-slider')));
const geo = () => p.$eval('[data-lumina="info"]', i => { const s = i.querySelector('[data-lumina="slider"]'); return {over:i.scrollHeight - i.clientHeight, row:Math.round(s.getBoundingClientRect().height), fine:i.querySelector('[data-lumina="look-sliders"]').getAttribute('data-fine') || ''}; });
const looks = () => p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.indexOf('lumina-skim:looks:') === 0); try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (x) { return {}; } });
const look1 = async () => Object.entries(await looks()).filter(([k]) => k[0] !== '@').map(([, v]) => v)[0] || {};
const set = async (k, v) => { await p.click(I + '[data-slider="' + k + '"] [data-lumina="slider-value"]'); await wait(250); await p.keyboard.press('Meta+a'); await p.keyboard.type(String(v)); await p.keyboard.press('Enter'); await wait(450); };
const ESS = 'ev,con,hl,sh,wh,bl,temp,tint,sat,vib';

let R = await rows(), G = await geo();
ok(R.join() === ESS && G.fine === '' && G.over <= 0, 'nothing moved: the ten rows, ' + G.row + ' px each, on one screen');
const row0 = G.row;
await set('sh', 20); R = await rows(); G = await geo();
ok(R.join() === 'ev,con,hl,sh,cDark,grade.sh.h,grade.sh.s,wh,bl,temp,tint,sat,vib' && G.fine === 'sh', 'Shadows moved: the dark range\'s three open right under it (' + R.slice(3, 7).join(' ') + ')');
ok(G.row < row0 && G.row >= 22 && G.over <= 0, 'the rows share the room: ' + row0 + ' → ' + G.row + ' px, still one screen');
{ const L = await p.$$eval(I + '[data-slider="cDark"], ' + I + '[data-slider="grade.sh.h"], ' + I + '[data-slider="grade.sh.s"]', E => E.map(e => e.getAttribute('aria-label')));
  { const cut = await p.$$eval(I + '[data-lumina="look-sliders"] [data-lumina="slider"]', E => E.filter(e => { const l = e.children[0]; return l && l.scrollWidth > l.clientWidth + 1; }).map(e => e.getAttribute('data-slider'))); ok(cut.length === 0, 'no name is cut short' + (cut.length ? ': ' + cut.join(' ') : '')); }
  ok(L.join(' · ') === 'Dark tones · Dark hue · Dark colour', 'named for the range: ' + L.join(' · ')); }
await p.screenshot({path:path.join(OUT, 'fine-shadows.png')});
await set('grade.sh.h', 220); await set('grade.sh.s', 30); await set('cDark', -10); let L = await look1(); R = await rows();
ok(L['grade.sh.h'] === 220 && L['grade.sh.s'] === 30 && L.cDark === -10 && L.sh === 20, 'they write the look\'s own keys (' + JSON.stringify(L) + ')');
ok(R.includes('cDark') && (await geo()).fine === 'sh', 'working in them keeps them open');
await set('bl', -5); R = await rows(); ok(R.join() === 'ev,con,hl,sh,cDark,grade.sh.h,grade.sh.s,wh,bl,temp,tint,sat,vib', 'Blacks is the same range: the rows stay where they are');
await set('hl', -30); R = await rows(); G = await geo();
ok(R.join() === 'ev,con,hl,cLight,grade.hi.h,grade.hi.s,sh,wh,bl,temp,tint,sat,vib' && G.fine === 'hi', 'Highlights moved: the light range\'s instead, under Highlights');
await set('ev', 0.3); R = await rows(); ok(R.slice(0, 5).join() === 'ev,cMid,grade.mid.h,grade.mid.s,con' && (await geo()).fine === 'mid', 'Exposure moved: the middle\'s');
await set('temp', 10); R = await rows(); G = await geo();
ok(R.join() === ESS && G.fine === '' && G.row === row0, 'a Color slider moved: folded, the ten rows at ' + G.row + ' px again');
L = await look1(); ok(L['grade.sh.h'] === 220 && L['grade.sh.s'] === 30, 'what they set stays in the look');
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
console.log('shots: ' + OUT);
await b.close(); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
