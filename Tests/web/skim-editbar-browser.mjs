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

deadline('skim-editbar-browser', 260);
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
  ok(sd && Math.abs(sd.x - sb.x) < 1 && sd.w > sb.w && sd.y > sb.y + sb.h && sd.h === 88, 'the sound dock under the picture and wider than it, from the same left edge, 88 px of it (' + Math.round(sd.w) + ' × ' + sd.h + ', the scrub bar ' + Math.round(sb.w) + ')');
  ok(sd.y + sd.h < 900 - 57, 'and above the strip of clips');
  // one set of gutters (LOCAL-CHANGES 337): 20 px at every edge of the window and between the picture and the rail,
  // the rail's name level with the picture, 8 px between the picture, the scrub bar, the sound lane and the transport
  const B = await p.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return {l:Math.round(b.left), t:Math.round(b.top), r:Math.round(b.right), b:Math.round(b.bottom)}; };
    return {bar:r('[data-lumina="topbar"]'), pic:r('[data-lumina="viewer-preview"]'), sb:r('[data-lumina="scrub"]'), sd:r('[data-lumina="sound"]'), play:r('[data-lumina="viewer-play"]'), info:r('[data-lumina="info"]'), head:r('[data-lumina="info-head"]'), marks:r('[data-lumina="rail-marks"]'), strip:r('[data-lumina="furled-takes"]'), th:r('[data-strip]'), w:innerWidth, h:innerHeight}; });
  ok(B.pic.l === 20 && B.pic.t - B.bar.b === 20 && B.w - B.info.r === 20 && B.h - B.th.b === 20, 'the window\'s edges: picture 20 from the left and 20 under the top bar, the rail 20 from the right, the strip\'s clips 20 from the bottom');
  ok(B.info.l - B.pic.r === 20 && B.head.l - B.info.l === 21 && B.head.t === B.pic.t, 'the rail: 20 from the picture, its line, 20 to its name, which is level with the picture (' + B.head.t + ')');
  ok(B.sb.t - B.pic.b === 8 && B.play.t - B.sb.b === 8, 'under the picture: 8 to the scrub bar, 8 to the bar');
  // 367: the sound dock full width at the Viewer's foot
  ok(B.sd.l === 20 && B.w - B.sd.r === 20 && B.sd.b - B.sd.t === 88 && B.sd.t > B.play.b, 'the sound dock: across the window, gutter to gutter, 88 px, under the picture\'s bar (' + (B.sd.r - B.sd.l) + ' × 88 at y ' + B.sd.t + ')');
  ok(B.marks.b === B.info.b && B.sd.t - B.info.b === 20 && B.strip.t - B.sd.b === 20 && B.th.t - B.strip.t === 13, 'the clip\'s mark at the rail\'s foot, 20 over the dock; the dock 20 over the strip; its clips 12 under its line');
  const fitsIn = () => p.evaluate(() => { const g = document.querySelector('[data-screen-label="Clip"]'), i = document.querySelector('[data-lumina="info"]'); return {page:g.scrollHeight - g.clientHeight, rail:i.scrollHeight - i.clientHeight}; });
  const F = await fitsIn(); ok(F.page === 0 && F.rail === 0, 'nothing scrolls: the Viewer ' + F.page + ', the rail ' + F.rail);
  // a window too short for the panel beside a full-width dock: the dock under the picture only, the rail beside both
  await p.setViewportSize({width:1280, height:760}); await wait(700);
  const N = await p.evaluate(() => { const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return {l:Math.round(b.left), t:Math.round(b.top), r:Math.round(b.right), b:Math.round(b.bottom)}; }; return {pic:r('[data-lumina="viewer-preview"]'), sb:r('[data-lumina="scrub"]'), sd:r('[data-lumina="sound"]'), info:r('[data-lumina="info"]'), marks:r('[data-lumina="rail-marks"]'), play:r('[data-lumina="viewer-play"]')}; }), NF = await fitsIn();
  ok(N.sd.l === N.pic.l && N.sd.r === N.pic.r && N.sd.t > N.play.b && N.info.l - N.sd.r === 20 && N.marks.b === N.info.b && N.info.b === N.sd.b && NF.page === 0 && NF.rail === 0, 'at 1280 × 760: the dock as wide as the picture (' + (N.sd.r - N.sd.l) + '), the rail down to its foot, nothing scrolls: ' + JSON.stringify(N.sd));
  await p.setViewportSize({width:B.w, height:B.h}); await wait(700);
}

// 4. sound drawn
const lane = () => p.evaluate(() => { const cv = document.querySelector('[data-lumina="sound-wave"]'), x = cv.getContext('2d'), D = x.getImageData(0, 0, cv.width, cv.height).data, mid = Math.round(cv.height / 2); let ink = 0;
  for (let i = 0; i < cv.width; i++) for (let y = 0; y < cv.height; y++) { const k = (y * cv.width + i) * 4; if (Math.abs(y - mid) > 2 && D[k + 3] > 40 && (D[k + 2] > 190 || (D[k] > 240 && D[k + 1] < 160))) { ink++; break; } }   // the wave's own grey or red: not the level line's gold, nor a ring's dark
  let red = false; for (let i = 0; i < D.length && !red; i += 4) red = D[i] > 240 && D[i + 1] < 160 && D[i + 3] > 200;
  return {ink, red, w:cv.width, say:document.querySelector('[data-lumina="sound-say"]').textContent, db:document.querySelector('[data-lumina="sound-db"]').textContent, now:document.querySelector('[data-lumina="sound"]').getAttribute('aria-valuenow'),
    line:(() => { const cx = Math.round(cv.width * 0.3); for (let y = 0; y < cv.height; y++) { const k = (y * cv.width + cx) * 4; if (D[k] > 240 && D[k + 1] > 190 && D[k + 1] < 225 && D[k + 2] < 160 && D[k + 3] > 150) return y; } return -1; })(), on:document.querySelector('[data-lumina="viewer-mute"]').getAttribute('aria-pressed') === 'true' ? 'false' : 'true', name:(document.querySelector('[data-lumina="info-head"]') || {}).innerText || ''}; });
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

// 7. points, fades, two fingers (LOCAL-CHANGES 345). C0001 is 4 s long; the lane is 88 px, so 0 dB sits (1 − 30 / 42) × 87 px down.
{ const kept1 = () => p.evaluate(() => { const k = Object.keys(localStorage).find(k => /^lumina-skim:vols:/.test(k)); try { const v = k ? Object.values(JSON.parse(localStorage.getItem(k))) : []; return v.length ? v[0] : null; } catch (x) { return 'bad'; } });
  const shape = () => p.evaluate(() => { const cv = document.querySelector('[data-lumina="sound-wave"]'), w = cv.width, h = cv.height, D = cv.getContext('2d').getImageData(0, 0, w, h).data;
    const gold = k => D[k] > 240 && D[k + 1] > 190 && D[k + 1] < 225 && D[k + 2] < 160 && D[k + 3] > 150, yAt = f => { const cx = Math.round(f * (w - 1)); for (let y = 0; y < h; y++) if (gold((y * w + cx) * 4)) return y; return -1; };
    let thumb = 0, t0 = -1; for (let i = 0; i < w; i++) { const k = ((h - 1) * w + i) * 4; if (D[k + 3] > 60 && D[k + 2] > 190) { thumb++; if (t0 < 0) t0 = i; } }
    const hd = document.querySelector('[data-lumina="sound-head"]');
    return {w, h, y10:yAt(0.1), y50:yAt(0.5), y90:yAt(0.9), thumb, t0, head:hd.style.opacity === '0' ? null : Math.round(parseFloat((/translateX\(([-\d.]+)px\)/.exec(hd.style.transform) || [0, 'NaN'])[1]))}; });
  const sb = await box('[data-lumina="scrub"]');
  const y0 = sd.y + (1 - 30 / 42) * 87, X = f => sd.x + sd.w * f, settle = 700, near = (a, b, e) => Math.abs(a - b) <= e;
  const dragTo = async (x1, y1, x2, y2, o = {}) => { await p.mouse.move(x1, y1); await p.mouse.down(); for (let i = 1; i <= 6; i++) await p.mouse.move(x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6); if (o.esc) await p.keyboard.press('Escape'); await p.mouse.up(); await wait(settle); };
  ok(await kept1() === null && (await lane()).db === '0 dB', 'it starts as recorded, nothing kept');

  // two fingers up or down: the level, 16 px a dB, one step once they rest
  await p.mouse.move(sx, sy); await p.mouse.wheel(0, 48); await wait(60); await p.mouse.wheel(0, 48); await wait(120); const W0 = await lane(); await wait(settle);
  ok(W0.db === '+6 dB' && await kept1() === 6, 'two fingers up 96 px in two moves: ' + W0.db + ' while they move, kept once they rest');
  await press('Meta+z', settle); ok((await lane()).db === '0 dB' && await kept1() === null, 'one ⌘Z for the whole scroll');
  await p.mouse.wheel(0, -64); await wait(40); await press('Meta+z', settle); ok((await lane()).db === '0 dB' && await kept1() === null, '⌘Z while the fingers still rest: the scroll is kept as a step, then undone');
  await press('Meta+Shift+z', settle); ok((await lane()).db === '−4 dB', 'and it is there to redo: ' + (await lane()).db); await press('Meta+z', settle);

  // a fade: the ring at the lane's start, pulled along it
  await dragTo(sd.x + 6, y0, X(0.25), y0); const F = await kept1(), FS = await shape();
  ok(F && F.g === 0 && near(F.fi, 1, 0.051) && !F.fo && !F.p, 'the ring at the start pulled to a quarter of 4 s: ' + JSON.stringify(F));
  ok(FS.y10 > FS.y50 + 20 && near(FS.y50, FS.y90, 1), 'the line climbs through the fade (y ' + FS.y10 + ' at 0.4 s, ' + FS.y50 + ' after it)');
  await p.mouse.click(sb.x + 1, sb.y + sb.h / 2); await wait(700); await p.keyboard.press('Space'); let VF = await vid(); for (let k = 0; k < 60 && VF && VF.paused; k++) { await wait(40); VF = await vid(); }   // bounded: the play starts once the seek has landed
  await wait(80); VF = await vid(); await press('Space', 300);
  ok(VF && VF.vol > 0 && VF.vol < 0.85, 'played from the start it comes in: ' + JSON.stringify(VF));
  await dragTo(X(1) - 6, y0, X(0.5), y0, {esc:true}); ok(JSON.stringify(await kept1()) === JSON.stringify(F), 'esc while pulling the other ring: no fade out');
  await dragTo(X(1) - 6, y0, X(0.75), y0); const F2 = await kept1(); ok(F2 && near(F2.fo, 1, 0.051) && near(F2.fi, 1, 0.051), 'the ring at the end: ' + JSON.stringify(F2));
  await p.mouse.dblclick(X(0.75), y0); await wait(settle); const F3 = await kept1(); ok(F3 && !F3.fo && near(F3.fi, 1, 0.051), '2×click on that ring takes the fade out off: ' + JSON.stringify(F3));
  await press('Meta+z', settle); await press('Meta+z', settle); await press('Meta+z', settle); ok(await kept1() === null, 'three steps back: as recorded');

  // points: a click on the line makes one, a drag moves it, off the lane or 2×click takes it out
  await p.mouse.click(X(0.25), y0); await wait(settle); await p.mouse.click(X(0.75), y0); await wait(settle); const P2 = await kept1();
  ok(P2 && P2.p && P2.p.length === 2 && near(P2.p[0][0], 1, 0.03) && near(P2.p[1][0], 3, 0.03) && P2.p[0][1] === 0 && P2.p[1][1] === 0, 'two clicks on the line: two points on it, nothing heard differently yet: ' + JSON.stringify(P2));
  const I0 = (await lane()).ink; await dragTo(X(0.75), y0, X(0.75), sd.y + 87); const P3 = await kept1(), I1 = (await lane()).ink, S3 = await shape();
  ok(P3 && P3.p[1][1] === -30 && near(P3.p[1][0], 3, 0.03) && P3.p[0][1] === 0, 'the second dragged to the foot: silence from 3 s (' + JSON.stringify(P3.p) + ')');
  ok(I1 < I0 * 0.8 && I1 > I0 * 0.5 && S3.y90 > S3.y10 + 50, 'the wave is drawn as it will be heard: none past 3 s (' + I1 + ' of ' + I0 + ' columns), the line down there');
  await dragTo(X(0.25), y0, X(0.4), sd.y + 4); const P4 = await kept1(); ok(P4 && near(P4.p[0][0], 1.6, 0.03) && P4.p[0][1] > 9, 'the first dragged right and up: ' + JSON.stringify(P4.p[0]));
  await press('Meta+z', settle); ok(JSON.stringify(await kept1()) === JSON.stringify(P3), 'one ⌘Z a drag');
  await p.mouse.dblclick(X(0.5), sd.y + (await shape()).y50); await wait(settle); ok(JSON.stringify(await kept1()) === JSON.stringify(P3), '2×click on the bare line: no point left behind, nothing changed');
  await press('Meta+z', settle); ok(JSON.stringify(await kept1()) === JSON.stringify(P2), 'and no step of its own: ⌘Z is the drag before it');
  await dragTo(X(0.75), y0, X(0.75), sd.y - 60); const P5 = await kept1(); ok(P5 && P5.p.length === 1 && near(P5.p[0][0], 1, 0.03), 'a point dragged off the lane is out: ' + JSON.stringify(P5));
  await p.mouse.dblclick(X(0.25), y0); await wait(settle); ok(await kept1() === null, '2×click on the last point: out, and nothing is kept');

  // a pinch on the lane: closer around the pointer; two fingers along it move the view; the head keeps its time
  await p.mouse.click(sb.x + sb.w / 2, sb.y + sb.h / 2); await wait(300); const Z0 = await shape();
  await p.mouse.move(X(0.5), sy); await p.keyboard.down('Control'); await p.mouse.wheel(0, -120); await p.keyboard.up('Control'); await wait(300); const Z1 = await shape(), z = Math.exp(1.2);
  ok(Z0.thumb === 0 && near(Z1.thumb, Z1.w / z, 3) && near(Z1.t0, Z1.w * (0.5 - 0.5 / z), 3), 'pinched open 120: ' + z.toFixed(2) + ' × around the pointer (the bar at the foot ' + Z1.thumb + ' of ' + Z1.w + ' px, from ' + Z1.t0 + ')');
  ok(near(Z0.head, Z0.w / 2, 3) && near(Z1.head, Z1.w / 2, 3), 'the head, mid clip, is still under the pointer (' + Z0.head + ' → ' + Z1.head + ')');
  await p.mouse.click(X(0.25), y0); await wait(settle); const PZ = await kept1(), tz = 2 - 2 / z + 0.25 * 4 / z;
  ok(PZ && PZ.p && near(PZ.p[0][0], tz, 0.03), 'a click a quarter along the closer view: a point at ' + PZ.p[0][0] + ' s (' + tz.toFixed(2) + ')'); await press('Meta+z', settle);
  await p.mouse.move(X(0.5), sy); await p.mouse.wheel(120, 0); await wait(300); const Z2 = await shape();
  ok(near(Z2.t0 - Z1.t0, 120 / z, 3) && Z2.thumb === Z1.thumb && (Z2.head == null || Z2.head < Z1.head), 'two fingers along it: the view moves on (' + Z1.t0 + ' → ' + Z2.t0 + '), the head left behind');
  ok((await lane()).db === '0 dB' && await kept1() === null, 'and neither changed the sound');
  await p.keyboard.down('Control'); await p.mouse.wheel(0, 600); await p.keyboard.up('Control'); await wait(300); const Z3 = await shape(); ok(Z3.thumb === 0 && near(Z3.head, Z3.w / 2, 3), 'pinched shut: the whole clip again');

  // 2×click on the lane: everything back, one step
  await dragTo(sd.x + 6, y0, X(0.25), y0); await p.mouse.click(X(0.6), y0); await wait(settle); await drag(-24); const A1 = await kept1();
  ok(A1 && A1.g === 6 && A1.fi > 0 && A1.p.length === 1, 'a fade, a point and a level: ' + JSON.stringify(A1));
  await p.mouse.dblclick(sx, sd.y + 70); await wait(settle); ok(await kept1() === null && (await lane()).db === '0 dB', '2×click on the lane: as recorded');
  await press('Meta+z', settle); ok(JSON.stringify(await kept1()) === JSON.stringify(A1), 'one ⌘Z brings all of it back');
  await p.mouse.dblclick(sx, sd.y + 70); await wait(settle);

  // 8. the lane is the clip's time too (2026-12-08): a click on the bare lane puts the head there, a drag along it scrubs
  //    the picture, neither changes the sound; up or down is still the level (5.)
  const at = () => p.evaluate(() => +document.querySelector('[data-lumina="scrub"]').getAttribute('aria-valuenow'));
  const lowY = sd.y + 80;
  await p.mouse.click(X(0.25), lowY); await wait(500); const S1 = await at(), H1 = await shape();
  ok(near(S1, 1, 0.08) && near(H1.head, H1.w * 0.25, 3) && await kept1() === null, 'a click a quarter along the lane: the clip at ' + S1 + ' s, the head there, the sound as it was');
  await dragTo(X(0.25), lowY, X(0.75), lowY); await wait(400); const S2 = await at();
  ok(near(S2, 3, 0.08) && await kept1() === null && (await lane()).db === '0 dB', 'a drag along it to three quarters: the clip at ' + S2 + ' s, the sound as it was');
  await dragTo(X(0.75), lowY, X(0.25), lowY, {esc:true}); await wait(400); ok(near(await at(), 3, 0.08), 'esc mid-scrub: the head back where it was (' + (await at()) + ' s)');
  await p.mouse.move(X(0.5), lowY); ok(await p.evaluate(() => document.querySelector('[data-lumina="sound"]').style.cursor) === 'default', 'the bare lane shows the plain pointer');

  // the listening level: 120 px of slider in one pill with the speaker, in the play row
  const VB = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return {v:r('[data-lumina="viewer-volume"]'), m:r('[data-lumina="viewer-mute"]'), pill:r('[data-lumina="viewer-vol"]'), play:r('[data-lumina="viewer-play"]')}; });
  ok(Math.round(VB.v.width) === 120 && VB.m.left >= VB.pill.left && VB.v.right <= VB.pill.right && Math.abs((VB.pill.top + VB.pill.bottom) - (VB.play.top + VB.play.bottom)) < 2, 'volume: 120 px beside the speaker in one pill, level with ▶ (' + Math.round(VB.pill.width) + ' × ' + Math.round(VB.pill.height) + ')');
}

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close();
console.log(fails ? 'FAIL  ' + fails + ' check(s)' : 'PASS  skim-editbar-browser');
process.exit(fails ? 1 : 0);
