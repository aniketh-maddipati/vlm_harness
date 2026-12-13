// The ask line in Skim, in a real browser: the web preview build in headless Chromium over clips made here with ffmpeg
// (two of 2 s, two of 8 s, two of 12 s), with lumina-ask.js handed to the page the way a Debug build's host does
// (window.luminaAsk and the script). Bounded (LUMINA_WEB_LIMIT, 240 s). The line's rules are Photos' (owner, 2026-12-03 / 04):
//   1. Without the host's flag there is no line: / does nothing.
//   2. The line holds only his keystrokes: no ghost, no word list, no painted words; tab and → take nothing.
//   3. ⏎ puts the line away; his words stay as he typed them in the pill, beside a few words on what was done.
//   4. A phrase with marks ("cut …, keep the rest") is one step: ⌘Z puts every mark back. Loose wording reads the same.
//   5. It never asks back: words it can't read, a question, a measure the page has not got, each end in a few words.
//   6. No ask hides a clip. What was asked goes on top with the rest below a line (a view), or is outlined in place
//      (⌘↓ ⌘↑ between them); an order and groups are views too. The keys work in the view's order; "those" are its clips.
//   7. esc steps back one view, ⇧esc is the time grid; a view is not an undo step; window.luminaCanvas arranges the same way.
//   8. ↑ ↓ walk what was asked in this shoot. The pill opens on a click or ⌘K; a click elsewhere puts it away with its text.
//   9. A look word (brighter) moves each clip's own look: one undo step. Parts of a clip, and measuring along first.
//
//   node Tests/web/skim-ask-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-ask-browser', 240);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-ask-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
[2, 2, 8, 8, 12, 12].forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=' + s, '-vf', 'hue=h=' + (i + 1) * 37, '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + (i + 1) + '.webm')]));
const ASK = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-ask.js'), 'utf8');

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
async function open(withAsk) {
  const p = await (await b.newContext({viewport:{width:1440, height:1000}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
  if (withAsk) await p.addInitScript('window.luminaAsk = true;\n' + ASK);
  await p.goto('file://' + page + '?stacks=0'); await p.waitForTimeout(1000);
  await p.setInputFiles('input[type=file]', dir);
  for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(400);
  await p.mouse.click(2, 600); await p.waitForTimeout(200);
  return {p, errs};
}
const has = (p, sel) => p.evaluate(s => !!document.querySelector(s), sel);
const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : null; }, sel);
// the footer's own count; what was just done is said there first (for up to 3.2 s), so wait for the count to come back
const decided = async p => { for (let k = 0; k < 24; k++) { const m = /(\d+) decided/.exec(await text(p, '[data-lumina="counts"]') || ''); if (m) return +m[1]; await p.waitForTimeout(250); } return null; };
const val = p => p.evaluate(() => { const e = document.querySelector('[data-lumina="ask-q"]'); return e ? e.value : null; });
const shut = async p => { await p.keyboard.press('Escape'); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(250); };
const say = async (p, q) => { await p.keyboard.press('/'); await p.waitForTimeout(200); await p.keyboard.type(q, {delay:10}); await p.waitForTimeout(250); };

// what the grid holds: the tiles in their order (by name), the bands over them, the outlined ones, the view
const grid = p => p.evaluate(() => { const T = [...document.querySelectorAll('[data-gi]')].sort((a, b) => +a.getAttribute('data-gi') - +b.getAttribute('data-gi')), nm = e => (e.getAttribute('aria-label') || '').split(' · ')[0], c = window.luminaCanvas.current();
  return {order:T.map(nm).join(' '), n:T.length, hl:T.filter(e => e.getAttribute('data-hl') === '1').map(nm).join(' '), bands:[...document.querySelectorAll('[data-lumina="view-band"]')].map(e => ({name:e.querySelector('[data-lumina="view-band-name"]').innerText, line:e.querySelector('[data-lumina="view-band-n"]').innerText, quiet:e.getAttribute('data-quiet') === '1', h:e.querySelector('[data-lumina="view-band-name"]').getBoundingClientRect().height})),
    kind:c ? c.kind : null, depth:c ? c.depth : 0, marks:document.querySelectorAll('[data-lumina="time-mark"],[data-lumina="rail-tick"]').length}; });
const bar = p => p.evaluate(() => { const q = s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }; return {t:q('[data-lumina="ask-rest-t"]'), state:(document.querySelector('[data-lumina="ask-rest"]') || {getAttribute:() => null}).getAttribute('data-state'), note:q('[data-lumina="ask-note"]'), undo:!!document.querySelector('[data-lumina="ask-undo"]'), crumbs:[...document.querySelectorAll('[data-lumina="ask-crumb"]')].map(e => e.innerText.replace(/\s+/g, ' ').trim())}; });
const ask = async (p, q, ms) => { await say(p, q); await p.keyboard.press('Enter'); await p.waitForTimeout(ms || 600); };
const TIME = 'C0001 C0002 C0003 C0004 C0005 C0006';

{ const {p, errs} = await open(false);
  await p.keyboard.press('/'); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')), 'without the host’s flag: / opens no line');
  await p.keyboard.press('Meta+k'); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')) && !(await has(p, '[data-lumina="ask-rest"]')), 'without the flag: no ⌘K, no pill');
  ok(!errs.length, 'without the flag: no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }

{ const {p, errs} = await open(true);
  ok(!(await has(p, '[data-lumina="ask"]')), 'the line is away until asked for');
  { const B = await bar(p); ok(B.state === 'rest' && /^Find or change clips · .+ · longest · keep$/.test(B.t), 'it rests worded as Stills words its own: what it does, then asks this shoot can answer (' + B.t + ')');
    const R = await p.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return {x:Math.round(b.left), y:Math.round(b.top), w:Math.round(b.width), h:Math.round(b.height), b:Math.round(b.bottom)}; }, e = document.querySelector('[data-lumina="ask-rest"]'); return {bar:r('[data-lumina="ask-bar"]'), dock:r('[data-lumina="dock"]'), top:r('[data-lumina="topbar"]'), fs:getComputedStyle(e).fontSize, in:!!document.querySelector('[data-lumina="topbar"] [data-lumina="ask-bar"]'), keys:(document.querySelector('[data-lumina="ask-rest-keys"]') || {}).textContent || '', vw:innerWidth}; });
    ok(!R.in && R.bar && R.dock && R.bar.h === 56 && R.fs === '18px' && R.bar.b <= R.dock.y && R.bar.y > R.top.b && R.bar.x === 20 && R.bar.w === R.vw - 40 && R.keys === '/ or ⌘K', 'the bar at rest is slim (2026-12-08, "in the way"): 56 px, 18 px type, the window’s width, at the bottom above the dock, not in the top bar (' + JSON.stringify(R) + ')');
    await p.keyboard.press('/'); await p.waitForTimeout(300);
    const C = await p.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return {x:Math.round(b.left), y:Math.round(b.top), w:Math.round(b.width), h:Math.round(b.height), b:Math.round(b.bottom)}; }; return {card:r('[data-lumina="ask"]'), dock:r('[data-lumina="dock"]'), fs:getComputedStyle(document.querySelector('[data-lumina="ask-q"]')).fontSize, rad:getComputedStyle(document.querySelector('[data-lumina="ask"]')).borderRadius}; });
    ok(C.card && C.card.h === 88 && C.card.x === R.bar.x && C.card.w === R.bar.w && C.card.b === R.bar.b && C.fs === '26px' && C.rad === '44px', 'open, the line is the bar itself, grown from its foot to 88 px and 26 px type while he types, no box in it (' + JSON.stringify(C) + ')');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    const y0 = await p.evaluate(() => document.querySelector('[data-lumina="dock"]').getBoundingClientRect().top);
    await p.click('[data-lumina="ask-hide"]'); await p.waitForTimeout(400);
    ok(!(await has(p, '[data-lumina="ask-bar"]')) && await p.evaluate(() => document.querySelector('[data-lumina="ask-rest-dock"]').getBoundingClientRect().height) === 0 && await p.evaluate(() => document.querySelector('[data-lumina="dock"]').getBoundingClientRect().top) === y0, '× puts the bar away and the grid takes its room');
    await p.keyboard.press('/'); await p.waitForTimeout(300); ok(await has(p, '[data-lumina="ask"]'), '/ opens the line again…'); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    ok(await has(p, '[data-lumina="ask-bar"]'), '…and the bar is back after it'); }
  ok(await p.isVisible('[data-lumina="ask-rest"]'), '…that can be seen (the key bar is hidden in the minimal page)');
  ok((await grid(p)).order === TIME, 'the grid starts in time order');

  // 2: only his keystrokes
  await say(p, 'select under 5s');
  ok(await has(p, '[data-lumina="ask"]'), '/ opens the line');
  ok(await p.evaluate(() => { const e = document.activeElement; return !!e && e.getAttribute('data-lumina') === 'ask-q' && e.tagName === 'TEXTAREA' && e.getAttribute('spellcheck') === 'false'; }), 'the line has the focus: one plain field, no spelling marks');
  ok(/^2 clips$/.test(await text(p, '[data-lumina="ask-n"]') || ''), 'under 5s: 2 clips, said quietly as it is typed (' + await text(p, '[data-lumina="ask-n"]') + ')');
  ok(await p.evaluate(() => { const c = document.querySelector('[data-lumina="ask"]'); return !c.querySelector('[data-lumina="ask-ghost"],[data-lumina="ask-paint"],[data-lumina="ask-next"],[data-lumina="ask-word"],[data-lumina="ask-near"],[data-lumina="ask-keys"],button') && c.innerText.replace(/\s+/g, ' ').trim() === '/ 2 clips'; }), 'the card holds the line and that count: no ghost, no word list, no chips, no key hints');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('[data-lumina="ask-q"]')).color) === 'rgb(239, 236, 230)', 'his words are shown as typed, in one colour');
  await shut(p); await say(p, 'sof');
  await p.keyboard.press('Tab'); await p.waitForTimeout(150); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(150);
  ok(await val(p) === 'sof' && await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-lumina')) === 'ask-q', 'tab, → and ↓ take nothing: the line is "sof" still, and keeps the focus (' + await val(p) + ')');
  ok(await decided(p) === 0, 'typing marks nothing');
  await shut(p);
  ok(!(await has(p, '[data-lumina="ask"]')), 'esc clears the line, esc again puts it away');

  // 3: ⏎, and what stays
  await ask(p, 'select under 5s');
  ok(!(await has(p, '[data-lumina="ask"]')), '⏎ puts the line away');
  { const B = await bar(p); ok(B.t === 'select under 5s' && B.state === 'done' && B.note === '2 clips selected', 'his words stay as typed, with what was done beside them (' + JSON.stringify(B) + ')'); }
  ok(/2 clips selected/.test(await text(p, '[data-lumina="counts"]') || ''), '…and the footer says it too (' + await text(p, '[data-lumina="counts"]') + ')');
  ok(await decided(p) === 0, 'a selection marks nothing');
  await p.keyboard.press('k'); await p.waitForTimeout(900);
  ok(await decided(p) === 2, 'K marks the 2 selected');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 0, '⌘Z takes that back');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);

  // 4: marks, one step; loose wording
  await ask(p, 'cut over 10s, keep the rest');
  ok(await decided(p) === 6, 'cut over 10s, keep the rest: all 6 decided');
  { const B = await bar(p); ok(B.t === 'cut over 10s, keep the rest' && /2 trash/.test(B.note || '') && B.undo, 'the pill: his words, what was done, undo (' + JSON.stringify(B) + ')'); }
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 0, 'one ⌘Z puts every mark back (' + await decided(p) + ' decided)');
  await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 6, '⇧⌘Z marks them again');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  await ask(p, 'can you please get rid of the really short ones');
  { const B = await bar(p); ok(await decided(p) === 2 && /^2 trash/.test(B.note || '') && B.t === 'can you please get rid of the really short ones', 'said loosely, it reads the same: 2 trash (' + JSON.stringify(B) + ')'); }
  await ask(p, 'please trash the short ones');
  { const B = await bar(p); ok(await decided(p) === 2 && /already cut|^nothing changed/.test(B.note || '') && !B.undo, 'asked again: nothing changes, it says so, and there is no empty undo step (' + B.note + ')'); }
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 0, '⌘Z: the 2 back');

  // 5: never asks back
  await ask(p, 'blorp the zib', 900);
  { const B = await bar(p), G = await grid(p); ok(!(await has(p, '[data-lumina="ask"]')) && B.t === 'blorp the zib' && /^nothing found for/.test(B.note || '') && G.order === TIME && G.kind == null && await decided(p) === 0, 'words it can’t read: the line is put away, it says nothing was found, the grid is as it was (' + B.note + ')'); }
  await ask(p, 'cut the blorp clips', 900);
  ok(await decided(p) === 0 && /^nothing found for/.test((await bar(p)).note || ''), 'a mark on words it can’t read marks nothing');
  await ask(p, 'shaky');
  { const B = await bar(p); ok(/motion is not measured/.test(B.note || '') && !/\bsay\b/.test(B.note || ''), 'shaky: motion is not measured on this page, said in a few words (' + B.note + ')'); }
  await ask(p, 'how many are under 5s?');
  { const B = await bar(p), G = await grid(p); ok(/2 of 6/.test((B.crumbs.join(' ') || '') + (B.note || '')) && await decided(p) === 0 && G.hl === 'C0001 C0002', 'a question is answered (2 of 6), the two are outlined, nothing is marked (' + JSON.stringify(B) + ')'); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  ok((await grid(p)).kind == null, 'esc: the outlines are off');

  // 6: views. Nothing is hidden.
  await ask(p, 'over 10s on top');
  { const G = await grid(p), B = await bar(p);
    ok(G.n === 6 && G.order === 'C0005 C0006 C0001 C0002 C0003 C0004', 'over 10s on top: every clip is still there, the two long ones first (' + G.order + ')');
    ok(G.bands.length === 2 && G.bands[0].name === 'over 10s on top' && /^over 10 s · 2 clips/.test(G.bands[0].line) && G.bands[1].name === 'the rest' && /^4 clips/.test(G.bands[1].line) && G.bands[1].quiet, 'two bands: his words with what was read and how many, and the rest (' + JSON.stringify(G.bands) + ')');
    ok(G.bands[0].h >= 24 && G.marks === 0, 'a band’s name has presence (' + G.bands[0].h + ' px), and the time marks are away while the view is up');
    ok(G.kind === 'split' && B.crumbs.length === 1 && /^over 10s on top 2 clips .* on top$/.test(B.crumbs[0]) && B.state === 'done' && B.t === 'over 10s on top' && /on top$/.test(B.note || '') && await p.evaluate(() => { const c = document.querySelector('[data-lumina="crumb"]'); return !!c && !!c.closest('[data-lumina="topbar"]') && /^all clips/.test(c.innerText.trim()); }), 'the ask is a crumb beside the shoot (all clips › …) with what was done; his words stay in the bar (' + JSON.stringify(B) + ')'); }
  await p.keyboard.press('k'); await p.waitForTimeout(700);
  ok(await decided(p) === 1, 'K marks the clip the cursor is on (the first of the band): a real mark');
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200); await p.keyboard.press('c'); await p.waitForTimeout(700);
  { const m = await p.evaluate(() => { const T = [...document.querySelectorAll('[data-gi]')].sort((a, b) => +a.getAttribute('data-gi') - +b.getAttribute('data-gi')); return (T[2].getAttribute('aria-label') || ''); });
    ok(await decided(p) === 2 && /^C0001 .* trash$/i.test(m), '→ → moves in the view’s order: the third tile (C0001) takes the mark (' + m + ')'); }
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400); await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  { const G = await grid(p); ok(await decided(p) === 0 && G.kind === 'split' && G.bands.length === 2, '⌘Z undoes the marks, not the view'); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  { const G = await grid(p), B = await bar(p); ok(G.kind == null && G.order === TIME && !G.bands.length && G.marks > 0 && !B.crumbs.length, 'esc: the time grid as it was, the crumb gone (' + G.order + ')'); }

  // outlined in place, ⌘↓ ⌘↑, "those"
  await ask(p, 'over 10s');
  { const G = await grid(p), B = await bar(p); ok(G.kind === 'mark' && G.order === TIME && G.hl === 'C0005 C0006' && !G.bands.length && /outlined$/.test(B.crumbs[0] || ''), 'over 10s (no more than a screen of them): outlined in place, the grid in time order (' + G.hl + ' · ' + B.crumbs[0] + ')'); }
  await p.keyboard.press('Meta+ArrowDown'); await p.waitForTimeout(400);
  ok(/2 of 2 outlined/.test(await text(p, '[data-lumina="counts"]') || ''), '⌘↓: the next outlined clip (' + await text(p, '[data-lumina="counts"]') + ')');
  await p.keyboard.press('Meta+ArrowUp'); await p.waitForTimeout(400);
  ok(/1 of 2 outlined/.test(await text(p, '[data-lumina="counts"]') || ''), '⌘↑: the one before');
  await ask(p, 'cut those');
  { const B = await bar(p); ok(await decided(p) === 2 && /^2 trash/.test(B.note || '') && B.t === 'cut those', '"cut those": the two outlined (' + B.note + ')'); }
  await ask(p, 'keep the rest');
  ok(await decided(p) === 6, '"keep the rest": the other four');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400); await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 0 && (await grid(p)).kind === 'mark', 'two ⌘Z: no marks, the outlines still up');

  // an order, the other way, groups, a stack of views
  await ask(p, 'longest first');
  { const G = await grid(p); ok(G.kind === 'rank' && G.depth === 2 && G.n === 6 && /^C000[56] C000[56] C000[34] C000[34] C000[12] C000[12]$/.test(G.order) && G.bands.length === 1 && G.bands[0].name === 'longest first', 'longest first: an order over every clip, under one band (' + G.order + ')'); }
  await ask(p, 'flip it');
  { const G = await grid(p), B = await bar(p); ok(/^C000[12] C000[12] C000[34] C000[34] C000[56] C000[56]$/.test(G.order) && B.note === 'the other way round', 'flip it: the other way round (' + G.order + ')'); }
  { const G = await grid(p), B = await bar(p); ok(G.bands[0].name === 'shortest first' && /^shortest first/.test(B.crumbs[B.crumbs.length - 1] || ''), 'turned round, the band and the crumb say the order it is in now (' + G.bands[0].name + ', ' + JSON.stringify(B.crumbs) + ')');
    ok(await p.evaluate(() => document.querySelector('[data-lumina="topbar"]').getBoundingClientRect().height) < 60, 'his words, a note and a crumb in the bar: the top bar is still one row'); }
  await ask(p, 'by length');
  { const G = await grid(p), B = await bar(p); ok(G.kind === 'group' && G.n === 6 && G.bands.map(b => b.name).join(' | ') === 'under 5 s | 5 s to 8 s | over 8 s' && G.bands.every(b => /^2 clips/.test(b.line)), 'by length: a band per group on lines that fit the shoot (no clip here reaches a minute), every clip in one (' + JSON.stringify(G.bands.map(b => b.name + ' ' + b.line)) + ')');
    ok(B.crumbs.length === 2 && /^\+2$/.test(B.crumbs[0]) && /^by length 3 groups$/.test(B.crumbs[1]), 'the newest view is the crumb; the ones under it are one quiet count (' + JSON.stringify(B.crumbs) + ')');
    ok(await p.evaluate(() => [...document.querySelectorAll('[data-lumina="ask-bar"] button')].every(b => b.getBoundingClientRect().height >= 28)), 'every button in the bar is 28 px tall or more'); }
  await p.click('[data-lumina="view-band"]'); await p.waitForTimeout(400); await p.keyboard.press('k'); await p.waitForTimeout(900);
  ok(await decided(p) === 2, 'a click on a band selects its clips: K marks the 2 of them (' + await decided(p) + ')');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 0 && (await grid(p)).kind === 'group', '⌘Z takes the marks back; the view is still up');
  await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  { const G = await grid(p); ok(G.kind === 'rank' && G.depth === 2, 'esc steps back one view: the order again (' + G.kind + ', ' + G.depth + ' deep)'); }
  await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(500);
  { const G = await grid(p); ok(G.kind == null && G.order === TIME && G.marks > 0, '⇧esc: the time grid (' + G.order + ')'); }
  // a note that belongs to no step and no view leaves with the view, or with esc on the time grid
  await ask(p, 'longest first'); await ask(p, 'flip it'); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  { const G = await grid(p), B = await bar(p); ok(G.kind == null && B.state === 'rest' && B.note == null, 'esc out of a turned view: the bar is at rest, no “flip it” left in it (' + B.state + ', ' + B.t + ')'); }
  await ask(p, 'flip it');
  { const B = await bar(p); ok(B.note === 'no order to turn round' && B.t === 'flip it', 'nothing to turn: said in the bar'); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  { const G = await grid(p), B = await bar(p); ok(B.state === 'rest' && B.note == null && G.order === TIME, 'esc clears it (' + B.state + ')'); }
  await ask(p, 'under 5s vs over 10s');
  { const G = await grid(p); ok(G.kind === 'group' && G.bands.map(b => b.name).join(' | ') === 'under 5s | over 10s | the rest' && G.n === 6, 'a list is sections, and the clips neither names are the rest (' + G.bands.map(b => b.name).join(' | ') + ')'); }
  await ask(p, 'show everything');
  ok((await grid(p)).kind == null && (await bar(p)).note === 'in time order', '"show everything": the time grid');

  // 7: the same seam for anyone: window.luminaCanvas
  { const r = await p.evaluate(() => { const ids = window.luminaCanvas.state().view.kind === 'time' ? [...document.querySelectorAll('[data-gi]')].map(e => e.getAttribute('data-first')).slice(4) : []; const a = window.luminaCanvas.arrange({ids, label:'mine', how:'split'}); return {a, ids:ids.length}; }); await p.waitForTimeout(500);
    const G = await grid(p), S = await p.evaluate(() => window.luminaCanvas.state());
    ok(r.a.ok && r.a.kind === 'split' && r.a.n === 2 && G.order === 'C0005 C0006 C0001 C0002 C0003 C0004' && G.bands[0].name === 'mine' && S.view.kind === 'split' && S.depth === 1 && S.step === 'skim', 'luminaCanvas.arrange({ids, label, how}) arranges the same way; state() says so (' + JSON.stringify(r.a) + ')');
    const u0 = await p.evaluate(() => window.luminaCanvas.current().order.length);
    ok(u0 === 6 && await p.evaluate(() => window.luminaCanvas.reset()) === true, 'current() lists every clip; reset() is the time grid'); await p.waitForTimeout(400);
    ok((await grid(p)).order === TIME && await p.evaluate(() => window.luminaCanvas.state().view.kind) === 'time' && await p.evaluate(() => window.luminaCanvas.back()) === false, 'home: nothing to step back from');
    ok(await p.evaluate(() => { const r = window.luminaCanvas.arrange({ids:['nope']}); return r.ok === false && window.luminaCanvas.current() === null; }), 'no clip it knows: no view'); }

  // 8: history, the pill
  await ask(p, 'show everything'); // leaving a view (reset() above) put the bar at rest, so the words are said again
  await p.keyboard.press('/'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => { const e = document.querySelector('[data-lumina="ask-q"]'); return e.value === '' && /^Find or change clips/.test(e.getAttribute('placeholder')) && e.getAttribute('data-said') === '0'; }), 'the open line is empty: none of his last words left in it (2026-12-08, "it doesnt delete on click")');
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(200);
  ok(await val(p) === 'show everything', '↑ on the empty line: the last ask (' + await val(p) + ')');
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(200);
  ok(await val(p) === 'under 5s vs over 10s', '↑ again: the one before');
  await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
  ok(await val(p) === '', '↓ past the newest: the line is empty again');
  await p.keyboard.type('the first of these is a very long ask that goes on and on, well past the width of the card, to see that the line wraps onto a second and a third row and that no word of it is lost or cut off', {delay:1}); await p.waitForTimeout(300);
  { const h = await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').getBoundingClientRect().height); ok(h > 30 && h <= 84, 'a long ask wraps, to three lines at most (' + h + ' px)'); }
  await p.mouse.click(700, 700); await p.waitForTimeout(300);
  { const B = await bar(p); ok(!(await has(p, '[data-lumina="ask"]')) && B.state === 'text' && /^the first of these/.test(B.t || ''), 'a click elsewhere puts it away with its text kept'); }
  await p.click('[data-lumina="ask-rest"]'); await p.waitForTimeout(300);
  ok(/^the first of these/.test(await val(p) || ''), 'a click on the pill opens it with the text');
  await shut(p);
  await p.keyboard.press('Meta+k'); await p.waitForTimeout(300);
  ok(await has(p, '[data-lumina="ask"]'), '⌘K opens it too'); await shut(p);

  // 9: a look word
  { const looks = () => p.evaluate(() => Object.keys(localStorage).filter(k => /^lumina-skim:looks:/.test(k)).map(k => localStorage.getItem(k)).join(''));
    await ask(p, 'cut over 10s'); ok(await decided(p) === 2, 'cut over 10s: 2 cut');
    await ask(p, 'make the cuts brighter', 900);
    { const B = await bar(p); ok((await looks()).split('"ev":0.3').length === 3 && /exposure \+0\.3 stops/.test(B.note || '') && B.undo, 'make the cuts brighter: the 2 clips’ own looks move, and the value is named (' + B.note + ')'); }
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(900);
    ok(!/"ev"/.test(await looks()), 'one ⌘Z puts both looks back');
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(400); ok(await decided(p) === 0, '⌘Z again: the cuts back'); }
  // parts of a clip: kept per clip, one undo, and a measured part measures the clips first
  { const rg = () => p.evaluate(() => JSON.parse(JSON.stringify(window.luminaSkimDebug('ranges')))), d0 = await decided(p);
    await ask(p, 'keep the first 1s of the under 5s');
    let R = await rg(); ok(Object.keys(R).length === 2 && Object.values(R).every(L => JSON.stringify(L) === '[[0,1,"keep"]]'), 'keep the first 1s of the under 5s: two clips each hold that part (' + JSON.stringify(R) + ')');
    ok(await decided(p) === d0, '…and no clip’s own mark moved');
    // the Reel is built from the same parts: the two the line kept are its two shots
    { await p.keyboard.press('Meta+3'); await p.waitForTimeout(600);
      const line = await text(p, '[data-lumina="reel-line"]') || '';
      ok(/ · shot 1 of 2 · /.test(line) && !(await has(p, '[data-lumina="reel-empty"]')), '⌘3: the Reel holds the 2 parts the line kept (' + line + ')');
      // Export: the card and the button count the same clips (a clip with only a kept part goes with the selected ones)
      await p.keyboard.press('Meta+4'); await p.waitForTimeout(600);
      for (let k = 0; k < 12 && await has(p, '[data-lumina="export-why"]'); k++) await p.waitForTimeout(250);
      const card = await text(p, '[data-lumina="ex-ready"]') || '', sub = await text(p, '[data-lumina="ex-ready-sub"]') || '', bt = await text(p, '[data-lumina="download"]') || '', why = await text(p, '[data-lumina="export-why"]') || '';
      ok(/^\d+ clips? to export/.test(card) && !/Nothing selected yet/.test(bt) && !/but the button says/.test(why), '⌘4: the card and the button agree (' + card + ' · ' + bt + (why ? ' · ' + why : '') + ')');
      ok(!/^\s*\./.test(sub), '…and the card’s line starts with what goes, no stray dot (' + sub + ')');
      await p.keyboard.press('Meta+2'); await p.waitForTimeout(600); }
    // a tile with no part shows its usable range in the same strip (P7.3, SKIM-USABLE.md, 96800651): data-part "usable", not a part
    { const T = await p.evaluate(() => [...document.querySelectorAll('[data-lumina="tile-parts"]')].filter(e => !e.querySelector('[data-part="usable"]')).map(e => ({n:e.querySelectorAll('[data-part="keep"]').length, w:e.querySelector('[data-part]') ? e.querySelector('[data-part]').style.width : '', h:e.getBoundingClientRect().height, tip:e.getAttribute('title')})));
      ok(T.length === 2 && T.every(t => t.n === 1 && parseFloat(t.w) === 50 && t.h === 3), 'the tiles in hand draw the part along their lower edge, half of a 2 s clip (' + JSON.stringify(T) + ')');
      if (process.env.LUMINA_SHOT) await p.screenshot({path:process.env.LUMINA_SHOT}); }
    await ask(p, 'cut the last 0.5s of the under 5s');
    R = await rg(); ok(Object.values(R).every(L => L.length === 2 && L[1][2] === 'cut'), 'a second part sits beside the first (' + JSON.stringify(Object.values(R)[0]) + ')');
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
    R = await rg(); ok(Object.values(R).every(L => JSON.stringify(L) === '[[0,1,"keep"]]'), '⌘Z takes the last part back');
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
    ok(Object.keys(await rg()).length === 0, '⌘Z again: no parts');
    { const U = await p.evaluate(() => [...document.querySelectorAll('[data-lumina="tile-parts"]')].map(e => [...e.querySelectorAll('[data-part]')].map(x => x.getAttribute('data-part')).join()));
      ok(U.every(x => x === 'usable'), '…and no tile draws any (only usable ranges are left: ' + JSON.stringify(U) + ')'); }
    await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(400);
    ok(Object.keys(await rg()).length === 2, '⇧⌘Z puts them back');
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
    await say(p, 'keep the moving parts of the under 5s'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    const w0 = await text(p, '[data-lumina="ask-why"]') || ''; let w = w0, done = false;
    for (let k = 0; k < 120 && !done; k++) { await p.waitForTimeout(500); w = await text(p, '[data-lumina="ask-why"]'); done = w == null || !/^measuring along/.test(w); }
    R = await rg(); ok(/^measuring along 2 clips/.test(w0), 'a measured part measures the clips first, and says how far it is (' + w0 + ')');
    { const B = await bar(p); ok(done && !(await has(p, '[data-lumina="ask"]')) && B.t === 'keep the moving parts of the under 5s' && !!B.note && (Object.keys(R).length > 0) === B.undo, '…then the phrase is done, or it says in a few words that nothing was (' + JSON.stringify(R) + ' · ' + B.note + ')'); }
    if (Object.keys(await rg()).length) { await p.keyboard.press('Meta+z'); await p.waitForTimeout(400); } }
  // a part by hand, in the Viewer (one store with the ask line's parts): I on the band where it starts, O where it ends
  { const rg = () => p.evaluate(() => JSON.parse(JSON.stringify(window.luminaSkimDebug('ranges')))), pic = () => p.evaluate(() => !!document.querySelector('[data-pic]'));
    const strip = () => p.evaluate(() => [...document.querySelectorAll('[data-lumina="parts-strip"] [data-part]')].map(e => e.getAttribute('data-part')));
    for (let k = 0; k < 3 && !(await pic()); k++) { await p.keyboard.press('e'); await p.waitForTimeout(500); }
    ok(await pic(), 'the Viewer is open');
    const d0 = await decided(p), n0 = Object.keys(await rg()).length;
    const B = await p.evaluate(() => { const r = document.querySelector('[data-lumina="scrub"]').getBoundingClientRect(); return {x:r.left, y:r.top + r.height / 2, w:r.width}; });
    const at = async f => { await p.mouse.click(B.x + B.w * f, B.y); await p.waitForTimeout(200); await p.mouse.move(B.x + B.w * f, B.y - 300); await p.waitForTimeout(150); };
    await at(0.25); await p.keyboard.press('i'); await p.waitForTimeout(300);
    let R = await rg(), L = Object.values(R).find(x => x.length === 1 && x[0][2] === 'keep');
    ok(Object.keys(R).length === n0 + 1 && !!L && Math.abs(L[0][0] - 0.5) < 0.06 && Math.abs(L[0][1] - 2) < 0.06, 'I: a kept part from there to the end of the 2 s clip, in the shoot’s parts (' + JSON.stringify(R) + ')');
    await at(0.75); await p.keyboard.press('o'); await p.waitForTimeout(300);
    R = await rg(); L = Object.values(R).find(x => x.length === 1 && x[0][2] === 'keep');
    ok(!!L && Math.abs(L[0][0] - 0.5) < 0.06 && Math.abs(L[0][1] - 1.5) < 0.06, 'O: its end moves to three quarters (' + JSON.stringify(R) + ')');
    { const d1 = await decided(p); ok(d1 === d0 + 1 && (await strip()).includes('keep'), '…a part selects its clip in the same step (LOCAL-CHANGES 341), and the strip shows the part (' + d0 + ' → ' + d1 + ')'); }
    if (process.env.LUMINA_SHOT) await p.screenshot({path:process.env.LUMINA_SHOT.replace(/\.png$/, '-viewer.png')});
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
    L = Object.values(await rg()).find(x => x.length === 1); ok(!!L && Math.abs(L[0][1] - 2) < 0.06, '⌘Z: the end goes back');
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
    ok(Object.keys(await rg()).length === n0, '⌘Z again: no part');
    await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(300); await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(400);
    L = Object.values(await rg()).find(x => x.length === 1); ok(!!L && Math.abs(L[0][1] - 1.5) < 0.06, '⇧⌘Z twice: the part again');
    await p.keyboard.press('Alt+x'); await p.waitForTimeout(400);
    ok(Object.keys(await rg()).length === n0 && !(await strip()).includes('keep'), '⌥X drops the part');
    await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
    ok(Object.keys(await rg()).length === n0 + 1, '…one ⌘Z brings it back');
    for (let k = 0; k < 2; k++) { await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); }
    ok(Object.keys(await rg()).length === n0 && await pic(), 'and back to none, still in the Viewer');
    await at(0.25); await p.keyboard.press('i'); await p.waitForTimeout(250); await p.keyboard.press('o'); await p.waitForTimeout(300);
    L = Object.values(await rg()).find(x => x.length === 1);
    ok(!!L && Math.abs(L[0][0] - 0.5) < 0.06 && Math.abs(L[0][1] - 1) < 0.06, 'O where I was: the shortest part (0.5 s), not one joined to the end (' + JSON.stringify(L) + ')');
    for (let k = 0; k < 2; k++) { await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); }
    ok(Object.keys(await rg()).length === n0, '…two ⌘Z: none again');
    await p.keyboard.press('k'); await p.waitForTimeout(700);
    { const d1 = await decided(p); ok(Object.keys(await rg()).length === n0 && Math.abs(d1 - d0) <= 1, 'K makes no part: it is the clip’s mark (decided ' + d0 + ' → ' + d1 + ')'); } await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); }
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }
await b.close(); fs.rmSync(T, {recursive:true, force:true});
process.exit(fails ? 1 : 0);
