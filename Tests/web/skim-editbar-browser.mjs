// Skim reads as an editor (2026-12-06): Edit is a tab in the step row, the Viewer's rail is six sliders and one More, the
// picture gives a strip to the rail, and the clip's sound sits under the scrub bar with a level line to drag. The web
// preview build in headless Chromium over three clips made here with ffmpeg (PCM sound, Opus sound, no sound).
// Bounded (LUMINA_WEB_LIMIT, 200 s).
//   1. The step row: Import · Sort · Edit · Reel · Export. Edit lights in the Viewer and wears ⏎; a click on it opens the
//      Viewer from Sort and from the Reel; a click on Sort goes back to the grid; ⌘3 is still the Reel.
//   2. The rail: Exposure, Temperature, Contrast, Highlights, Shadows, Saturation, then More; More opens Whites, Blacks, the
//      section words and Applies to … under them and is kept for the next visit; Less folds them.
//   3. The room: at 1440 × 900 the picture is 948 wide (it was 1038) and the sound lane sits under the scrub bar, as wide.
//   4. Sound: a wave is drawn for PCM (read by the file's own table) and for Opus (decoded); a clip with none says so.
//   5. The level: a drag up is + dB (4 px a dB), esc mid-drag lets go, one ⌘Z a drag, a double-click puts it back and
//      stays in the Viewer.
//   6. Playing is heard (the <video> is not muted); the Sound switch mutes and unmutes it; at −30 dB it is silent.
//   node Tests/web/skim-editbar-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-editbar-browser', 200);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-editbar-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
const clip = (name, h, audio) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=4',
  ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=330:duration=4,volume=6'] : []), '-vf', 'hue=h=' + h, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k',
  ...(audio ? ['-c:a', ...audio, '-shortest'] : []), path.join(dir, name)]);
clip('C0001.MP4', 41, ['pcm_s16be']); clip('C0002.MP4', 82, ['libopus', '-b:a', '48k']); clip('C0003.MP4', 123, null);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const wait = ms => p.waitForTimeout(ms), press = async (k, ms = 300) => { await p.keyboard.press(k); await wait(ms); };
await p.goto('file://' + page); await wait(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await wait(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await wait(400);

const tabs = () => p.evaluate(() => [...document.querySelectorAll('[data-lumina="steps"] [role=tab]')].map(t => ({t:t.innerText.trim(), k:t.getAttribute('data-key'), on:t.getAttribute('aria-selected') === 'true'})));
const lit = async () => ((await tabs()).find(t => t.on) || {}).t, viewer = () => p.evaluate(() => !!document.querySelector('[data-lumina="scrub"]'));
const tab = async name => { await p.evaluate(n => [...document.querySelectorAll('[data-lumina="steps"] [role=tab]')].find(t => t.innerText.trim() === n).click(), name); await wait(500); };
const box = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; }, sel);

// 0. the status line takes no room in the Viewer (LOCAL-CHANGES 336): while it is on, and once it has gone, the picture and
// the sliders sit where they sat (it was a 56 px row; a drag started as it left landed one slider down)
{ const at = () => p.evaluate(() => { const y = s => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().y) : null; }, bar = document.querySelector('div[data-lumina="skim-bar"][data-busy="true"]'), chip = bar && bar.firstElementChild.getBoundingClientRect();
    return {bar:bar ? [Math.round(bar.getBoundingClientRect().height), bar.innerText.replace(/\s+/g, ' ').trim()] : null, chip:chip ? [Math.round(chip.width), Math.round(chip.height)] : null, pic:y('[data-lumina="viewer-preview"]'), ev:y('[data-slider="ev"]'), head:y('[data-lumina="info-head"]')}; });
  await p.keyboard.press('Enter'); await wait(700); const A = await at();
  ok(!!A.bar && A.bar[0] === 0 && !!A.chip && A.chip[0] > 60 && A.chip[1] === 40 && A.pic != null && A.ev != null, 'the Viewer opens with the "ready" line on, as a chip that takes no room: ' + JSON.stringify(A.bar) + ' ' + JSON.stringify(A.chip));
  for (let k = 0; k < 48 && (await at()).bar; k++) await wait(250); const B = await at();
  ok(!B.bar && A.pic === B.pic && A.ev === B.ev && A.head === B.head, 'it goes and nothing moves: picture ' + A.pic + ' → ' + B.pic + ', Exposure ' + A.ev + ' → ' + B.ev + ', the name ' + A.head + ' → ' + B.head);
  await p.keyboard.press('Escape'); await wait(500); }

// 1. the step row
{ const T0 = await tabs();
  ok(T0.map(t => t.t).join(' ') === 'Import Sort Edit Create Export' && T0.map(t => t.k).join(' ') === '⌘1 ⌘2 ⏎ ⌘3 ⌘4', 'the step row: ' + T0.map(t => t.t + ' ' + t.k).join(' · '));
  ok(await lit() === 'Sort' && !(await viewer()), 'in the grid Sort is lit');
  await tab('Edit'); ok(await lit() === 'Edit' && await viewer(), 'a click on Edit opens the Viewer and lights Edit');
  await tab('Sort'); ok(await lit() === 'Sort' && !(await viewer()), 'a click on Sort goes back to the grid');
  await press('Enter', 500); ok(await lit() === 'Edit' && await viewer(), '⏎ opens it too: the tab is the control for that key');
  await press('Meta+3', 700); ok(await lit() === 'Create', '⌘3 is still Create (the step that was called Reel)');
  await tab('Edit'); ok(await lit() === 'Edit' && await viewer(), 'from the Reel, Edit opens the Viewer');
}

// 2. the rail
const sliders = () => p.$$eval('[data-lumina="look-sliders"] [data-lumina="slider"]', r => r.map(x => x.getAttribute('aria-label')));
const shown = sel => p.evaluate(s => { const e = document.querySelector(s); return !!e && !!e.offsetParent; }, sel);
const TEN = 'Exposure Contrast Highlights Shadows Whites Blacks Temperature Tint Saturation Vibrance';   // one screen (2026-12-07): Light's six, Color's four, nothing behind More
{ ok((await sliders()).join(' ') === TEN, 'folded: ' + (await sliders()).join(', '));
  const G = await p.$$eval('[data-lumina="look-sliders"] [data-lumina="slider"]', r => r.map(x => x.getAttribute('data-group')).filter(Boolean));
  ok(G.join(' ') === 'Light Color', 'in two groups, each with its word: ' + G.join(', '));
  ok(!(await shown('[data-lumina="look-applies"]')) && !(await shown('[data-lumina="look-secs"]')) && !(await shown('[data-lumina="look-ask"]')) && await shown('[data-lumina="look-before"]') && await shown('[data-lumina="look-copy"]'),
    'folded: no Applies to, section words or ask line; Before / After and Copy look stay');
  const more = await p.evaluate(() => { const m = document.querySelector('[data-lumina="look-more"]'); return [m.innerText.trim(), m.getAttribute('aria-expanded')]; });
  ok(more[0] === '▸ More' && more[1] === 'false', 'one fold: ' + more[0]);
  const y0 = (await box('[data-slider="ev"]')).y, m0 = await box('[data-lumina="look-more"]');
  await p.click('[data-lumina="look-more"]'); await wait(300);
  const S1 = await sliders(), a = await box('[data-lumina="look-applies"]'), m1 = await box('[data-lumina="look-more"]'), last = await box('[data-slider="vib"]');
  ok(S1.join(' ') === TEN && await shown('[data-lumina="look-secs"]') && await shown('[data-lumina="look-applies"]') && await shown('[data-lumina="look-match-go"]'), 'More: the same ten, and the sections, Applies to, Match');
  ok(last && m1.y > last.y && a.y > m1.y && m0.y > y0, 'what More opens is under the sliders, not above them (sliders ' + Math.round(y0) + ', Less ' + Math.round(m1.y) + ', Applies to ' + Math.round(a.y) + ')');
  ok(await p.evaluate(() => localStorage.getItem('lumina-skimrail')) === 'more', 'kept for the next visit');
  await p.click('[data-gssec="grade"]'); await wait(250); ok(await shown('[data-lumina="look-wheel"]'), 'inside More the Grade section opens');
  await p.click('[data-lumina="look-more"]'); await wait(300);
  ok((await sliders()).join(' ') === TEN && !(await shown('[data-lumina="look-wheel"]')) && await p.evaluate(() => localStorage.getItem('lumina-skimrail')) === null, 'Less: the ten again, whatever section was open');
}

// 3. the room
{ const pic = await box('[data-pic] canvas[data-lumina="viewer-preview"]'), sb = await box('[data-lumina="scrub"]'), sd = await box('[data-lumina="sound"]'), rail = await box('[data-lumina="info"]');
  ok(pic && Math.abs(pic.w - 948) <= 1, 'the picture at 1440 × 900: ' + Math.round(pic.w) + ' × ' + Math.round(pic.h) + ' (was 1038 × 584), the rail ' + Math.round(rail.w));
  ok(sd && Math.abs(sd.x - sb.x) < 1 && Math.abs(sd.w - sb.w) < 1 && sd.y >= sb.y + sb.h && sd.y - (sb.y + sb.h) <= 12 && sd.h === 64, 'the sound lane under the scrub bar, on its time axis (' + Math.round(sd.w) + ' × ' + sd.h + ')');
  ok(sd.y + sd.h < 900 - 57, 'and above the strip of clips');
  // one set of gutters (LOCAL-CHANGES 337): 20 px at every edge of the window and between the picture and the rail,
  // the rail's name level with the picture, 8 px between the picture, the scrub bar, the sound lane and the transport
  const B = await p.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return {l:Math.round(b.left), t:Math.round(b.top), r:Math.round(b.right), b:Math.round(b.bottom)}; };
    return {bar:r('[data-lumina="topbar"]'), pic:r('[data-lumina="viewer-preview"]'), sb:r('[data-lumina="scrub"]'), sd:r('[data-lumina="sound"]'), play:r('[data-lumina="viewer-play"]'), info:r('[data-lumina="info"]'), head:r('[data-lumina="info-head"]'), marks:r('[data-lumina="rail-marks"]'), strip:r('[data-lumina="furled-takes"]'), th:r('[data-strip]'), w:innerWidth, h:innerHeight}; });
  ok(B.pic.l === 20 && B.pic.t - B.bar.b === 20 && B.w - B.info.r === 20 && B.h - B.th.b === 20, 'the window\'s edges: picture 20 from the left and 20 under the top bar, the rail 20 from the right, the strip\'s clips 20 from the bottom');
  ok(B.info.l - B.pic.r === 20 && B.head.l - B.info.l === 21 && B.head.t === B.pic.t, 'the rail: 20 from the picture, its line, 20 to its name, which is level with the picture (' + B.head.t + ')');
  ok(B.sb.t - B.pic.b === 8 && B.sd.t - B.sb.b === 8 && B.play.t - B.sd.b === 8, 'under the picture: 8, 8, 8');
  ok(B.strip.t - B.marks.b === 20 && B.th.t - B.strip.t === 13, 'Selected / Maybe / Cut 20 over the strip; its clips 12 under its line');
}

// 4. sound drawn
const lane = () => p.evaluate(() => { const cv = document.querySelector('[data-lumina="sound-wave"]'), x = cv.getContext('2d'), D = x.getImageData(0, 0, cv.width, cv.height).data, mid = Math.round(cv.height / 2); let ink = 0;
  for (let i = 0; i < cv.width; i++) for (let y = 0; y < cv.height; y++) if (Math.abs(y - mid) > 2 && D[(y * cv.width + i) * 4 + 3] > 40) { ink++; break; }
  let red = false; for (let i = 0; i < D.length && !red; i += 4) red = D[i] > 240 && D[i + 1] < 160 && D[i + 3] > 200;
  return {ink, red, w:cv.width, say:document.querySelector('[data-lumina="sound-say"]').textContent, db:document.querySelector('[data-lumina="sound-db"]').textContent, now:document.querySelector('[data-lumina="sound"]').getAttribute('aria-valuenow'),
    line:document.querySelector('[data-lumina="sound-level"]').style.transform, on:document.querySelector('[data-lumina="viewer-mute"]').getAttribute('aria-pressed') === 'true' ? 'false' : 'true', name:(document.querySelector('[data-lumina="info-head"]') || {}).innerText || ''}; });
// the lane at rest: read and drawn, or saying why there is nothing to draw (bounded: 40 looks, 150 ms apart)
const settled = async () => { for (let k = 0; k < 40; k++) { const L = await lane(); if (L.say !== 'reading' && (L.ink > 0 || L.say !== '')) return L; await wait(150); } return lane(); };
// the clip named, whichever way the three sorted (made in the same second): → up to twice, then ← up to twice
const goto = async name => { for (const k of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) { if ((await lane()).name.includes(name)) break; await press(k, 400); } return settled(); };
{ const A = await goto('C0001'); if (process.env.DBG) console.log('lane', JSON.stringify(A)); ok(A.say === '' && A.ink > A.w * 0.9, 'PCM sound (read by the file\'s table): a wave across the lane (' + A.ink + ' of ' + A.w + ' columns)');
  const B = await goto('C0002'); ok(/C0002/.test(B.name) && B.say === '' && B.ink > B.w * 0.9, 'Opus sound (decoded): a wave (' + B.ink + ' of ' + B.w + ')');
  const N = await goto('C0003'); ok(/C0003/.test(N.name) && N.say === 'none in this clip' && N.ink === 0, 'no sound track: "' + N.say + '", nothing drawn (' + N.name.replace(/\s+/g, ' ').slice(0, 20) + ', ' + N.ink + ' columns)');
  const Z = await goto('C0001'); ok(/C0001/.test(Z.name) && Z.ink > 0, 'back on the first clip, its wave kept (' + Z.ink + ' of ' + Z.w + ')');
}

// 5. the level
const sd = await box('[data-lumina="sound"]'), sx = sd.x + sd.w / 2, sy = sd.y + sd.h / 2;
const drag = async (dy, o = {}) => { await p.mouse.move(sx, sy); await p.mouse.down(); for (let i = 1; i <= 6; i++) await p.mouse.move(sx, sy + dy * i / 6); if (o.esc) await p.keyboard.press('Escape'); await p.mouse.up(); await wait(300); };
{ const L0 = await lane(); ok(L0.db === '0 dB' && L0.now === '0.0', 'at rest: ' + L0.db);
  await drag(-24); const L1 = await lane(); ok(L1.db === '+6 dB' && L1.now === '6.0' && L1.line !== L0.line, 'a drag 24 px up: ' + L1.db + ' (4 px a dB), the line moved');
  ok(L1.ink > 0 && !L0.red && L1.red, 'the sine peaks at 0.75: at 0 dB the wave is plain, at +6 dB (× 2, past full scale) it is drawn red');
  await drag(40, {esc:true}); const L2 = await lane(); ok(L2.db === '+6 dB' && await viewer(), 'esc mid-drag lets go: still ' + L2.db + ', still the Viewer');
  await drag(60); const L3 = await lane(); ok(L3.db === '−9 dB', 'a drag 60 px down from +6: ' + L3.db);
  await press('Meta+z'); ok((await lane()).db === '+6 dB', 'one ⌘Z: the last drag only');
  await press('Meta+z'); ok((await lane()).db === '0 dB', 'another: as recorded');
  await press('Meta+Shift+z'); ok((await lane()).db === '+6 dB', 'redo');
  await p.mouse.dblclick(sx, sy); await wait(400); ok((await lane()).db === '0 dB' && await viewer(), 'a double-click puts it back, and stays in the Viewer');
  await press('Meta+z'); ok((await lane()).db === '+6 dB', 'that too is one step'); await press('Meta+z');
  // kept with the shoot's looks (written 300 ms after the change); a clip back at 0 dB keeps nothing
  const kept = () => p.evaluate(() => { const k = Object.keys(localStorage).find(k => /^lumina-skim:vols:/.test(k)); try { return k ? Object.values(JSON.parse(localStorage.getItem(k))) : []; } catch (x) { return null; } });
  await press('Meta+Shift+z', 600); const K1 = await kept(); await press('Meta+z', 600); const K0 = await kept();
  ok(K1 && K1.length === 1 && K1[0] === 6 && K0 && !K0.length, 'kept with the shoot: ' + JSON.stringify(K1) + ', and nothing once back at 0 dB: ' + JSON.stringify(K0));
}

// 6. heard (Space plays and pauses in the Viewer; the bar's mute button is the Sound switch)
// the level the element plays at: its own volume, or its gain node once it has one (past 0 dB it needs one, and keeps it)
const vid = () => p.evaluate(() => { const v = document.querySelector('[data-pic] video'); return v ? {paused:v.paused, muted:v.muted, vol:Math.round((v.rlG ? v.rlG.gain.value : v.volume) * 1000) / 1000, node:!!v.rlG} : null; });
{ await press('Space', 900); const V = await vid(); ok(V && !V.paused && !V.muted && V.vol === 1, 'playing is heard: ' + JSON.stringify(V));
  await p.click('[data-lumina="viewer-mute"]'); await wait(200); const V1 = await vid(), L = await lane(); ok(V1.muted && L.on === 'false', 'Sound off: muted, the switch says so');
  await p.click('[data-lumina="viewer-mute"]'); await wait(200); ok(!(await vid()).muted && (await lane()).on === 'true', 'Sound on again');
  await press('Space', 300); await drag(24); const V2 = await vid(); ok(Math.abs(V2.vol - 0.501) < 0.01, '−6 dB plays at half: ' + JSON.stringify(V2));
  await drag(200); const L2 = await lane(); await press('Space', 600); const V3 = await vid(); ok(L2.db === 'silent' && V3.muted, 'all the way down: "' + L2.db + '", played muted'); await press('Space', 300);
  await press('Meta+z'); await press('Meta+z');
}

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close();
console.log(fails ? 'FAIL  ' + fails + ' check(s)' : 'PASS  skim-editbar-browser');
process.exit(fails ? 1 : 0);
