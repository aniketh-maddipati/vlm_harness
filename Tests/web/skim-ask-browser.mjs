// The ask line in Skim, in a real browser: the web preview build in headless Chromium over clips made here with ffmpeg
// (two short, two of 8 s, two of 12 s), with lumina-ask.js handed to the page the way a Debug build's host does
// (window.luminaAsk and the script). Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. Without the host's flag there is no line: / does nothing.
//   2. / opens it; a phrase that names clips says how many as it is typed; "select …" ⏎ selects them and K marks them.
//   3. A phrase with marks ("cut …, keep the rest") is one step: ⌘Z puts every mark back.
//   4. A phrase it can't apply says why and changes nothing; esc clears the line, esc again puts it away.
//   5. The words are painted as they are read; the next words come with counts (tab, ↓ ↑, ⏎ takes one).
//   6. The line rests as a pill in the header: a click or ⌘K opens it, a click elsewhere puts it away with its text.
//   7. ↑ ↓ walk what was asked in this shoot; the empty line leads with it and with where to start.
//   8. A phrase that names clips and no mark narrows the grid to them; the bar says so, × or esc shows every clip again,
//      and the next phrase looks in what is shown ("everything" is the whole shoot).
//   9. What was applied stays in the bar with its undo and the steps that may follow, each with its count; a click applies one.
//  10. A look word (brighter) moves each clip's own look: one undo step.
//  11. A word it can't read: the nearest word it reads is offered (tab or a click takes it), never applied for it.
//  12. Each step is a chip that a click takes out of the phrase. Motion is not measured, and the line says so.
//
//   node Tests/web/skim-ask-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-ask-browser', 180);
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
  await p.goto('file://' + page); await p.waitForTimeout(1000);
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
const words = p => p.evaluate(() => [...document.querySelectorAll('[data-lumina="ask-word"]')].map(b => ({w:b.querySelector('[data-lumina="ask-word-w"]').innerText, n:(b.querySelector('[data-lumina="ask-word-n"]') || {}).innerText || '', kind:b.getAttribute('data-kind'), on:b.getAttribute('data-on')})));
const shut = async p => { await p.keyboard.press('Escape'); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(250); };
const say = async (p, q) => { await p.keyboard.press('/'); await p.waitForTimeout(200); await p.keyboard.type(q, {delay:10}); await p.waitForTimeout(250); };

{ const {p, errs} = await open(false);
  await p.keyboard.press('/'); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')), 'without the host’s flag: / opens no line');
  await p.keyboard.press('Meta+k'); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')) && !(await has(p, '[data-lumina="ask-rest"]')), 'without the flag: no ⌘K, no pill');
  ok(!errs.length, 'without the flag: no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }

{ const {p, errs} = await open(true);
  ok(!(await has(p, '[data-lumina="ask"]')), 'the line is away until asked for');
  ok(await has(p, '[data-lumina="ask-rest"]') && await p.getAttribute('[data-lumina="ask-rest"]', 'data-state') === 'rest', 'it rests as a pill');
  ok(await p.isVisible('[data-lumina="ask-rest"]'), '…that can be seen (the key bar is hidden in the minimal page)');
  await say(p, 'select under 5s');
  ok(await has(p, '[data-lumina="ask"]'), '/ opens the line');
  ok(await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-lumina')) === 'ask-q', 'the line has the focus');
  ok(/^2 clips/.test(await text(p, '[data-lumina="ask-n"]') || ''), 'under 5s: 2 clips, said as it is typed (' + await text(p, '[data-lumina="ask-n"]') + ')');
  ok((await text(p, '[data-lumina="ask-say"]') || '').includes('under 5 s'), 'what it read is said back (' + await text(p, '[data-lumina="ask-say"]') + ')');
  ok(await decided(p) === 0, 'typing marks nothing');
  await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  ok(!(await has(p, '[data-lumina="ask"]')), '⏎ puts the line away');
  ok(/2 clips .* selected/.test(await text(p, '[data-lumina="counts"]') || ''), '⏎ selects them and says so (' + await text(p, '[data-lumina="counts"]') + ')');
  ok(await decided(p) === 0, 'a selection marks nothing');
  await p.keyboard.press('k'); await p.waitForTimeout(900);
  ok(await decided(p) === 2, 'K marks the 2 selected (' + await decided(p) + ' decided)');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 0, '⌘Z takes that back');

  await say(p, 'cut over 10s, keep the rest');
  ok(/^6 clips/.test(await text(p, '[data-lumina="ask-n"]') || ''), 'two marks in one phrase: 6 clips (' + await text(p, '[data-lumina="ask-n"]') + ')');
  await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  ok(await decided(p) === 6, '⏎ marks all 6 (' + await decided(p) + ' decided)');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 0, 'one ⌘Z puts every mark back (' + await decided(p) + ' decided)');
  await p.keyboard.press('Meta+Shift+z'); await p.waitForTimeout(400);
  ok(await decided(p) === 6, '⇧⌘Z marks them again');
  await say(p, 'cuts');
  ok(/^2 clips/.test(await text(p, '[data-lumina="ask-n"]') || ''), 'cuts: the 2 over 10 s (' + await text(p, '[data-lumina="ask-n"]') + ')');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(await has(p, '[data-lumina="ask"]') && await val(p) === '', 'esc clears the line');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')) && await decided(p) === 6, 'esc again puts the line away; nothing changed');

  await say(p, 'cut the wobbly ones');
  { const k = await p.evaluate(() => [...document.querySelectorAll('[data-lumina="ask-paint"] [data-k]')].filter(e => e.getAttribute('data-k') !== 'space').map(e => e.getAttribute('data-k') + (e.getAttribute('data-k') === 'unknown' ? ':' + getComputedStyle(e).color : '')));
    ok(k.join(' ') === 'verb fill unknown:rgb(255, 138, 122) fill', 'the words are painted as they are read, the unread one in red (' + k.join(' ') + ')'); }
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('[data-lumina="ask-q"]')).color) === 'rgba(0, 0, 0, 0)', 'the input’s own text is see-through: the paint is what shows');
  await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok((await text(p, '[data-lumina="ask-why"]') || '').includes('"wobbly" is not a word it knows'), 'a word it can’t read is named (' + await text(p, '[data-lumina="ask-why"]') + ')');
  ok(await decided(p) === 6, '…and nothing is marked');
  await shut(p);
  await say(p, 'sha'); await p.keyboard.press('Tab'); await p.waitForTimeout(250);
  ok(/^sha\w+ $/.test(await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').value)), 'tab finishes the word (' + await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').value) + ')');
  await shut(p);

  // the next words, with counts
  await say(p, 'cu');
  { const W = await words(p), c = W.find(x => x.w === 'cuts');
    ok(!!c && c.n === '2' && W[0].on === '1', 'cu: the next words, cuts with its count (' + JSON.stringify(W) + ')');
    ok(await text(p, '[data-lumina="ask-ghost"]') === W[0].w.slice(2), 'the first word’s ending is ghosted after the text (' + await text(p, '[data-lumina="ask-ghost"]') + ')');
    await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
    const W2 = await words(p); ok(W2.length > 1 && W2[1].on === '1' && W2[0].on === '0', '↓ moves to the next word');
    await p.keyboard.press('Enter'); await p.waitForTimeout(250);
    ok(await val(p) === W2[1].w + ' ' && await decided(p) === 6, '⏎ takes the chosen word, applies nothing (' + await val(p) + ')'); }
  await shut(p);
  await say(p, '');
  { const W = await words(p);
    ok(W.length > 0 && W[0].kind === 'recent' && W[0].w === 'select under 5s' && W[0].n === '2', 'the empty line leads with what was asked here (' + JSON.stringify(W.slice(0, 2)) + ')');
    ok(W.some(x => x.kind === 'start' && x.w === 'short' && x.n === '2') && W.every(x => x.n !== '0' && x.n !== '6'), '…then where to start, each naming some clips and not all');
    await p.click('[data-lumina="ask-word"][data-kind="start"]'); await p.waitForTimeout(250);
    const st = W.find(x => x.kind === 'start');
    ok(await val(p) === st.w + ' ' && await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-lumina')) === 'ask-q', 'a click on a word puts it in the line, which keeps the focus'); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // history
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(200);
  ok(await val(p) === 'cut over 10s, keep the rest', '↑ on the empty line: the last phrase asked (' + await val(p) + ')');
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(200);
  ok(await val(p) === 'select under 5s', '↑ again: the one before');
  await p.keyboard.press('ArrowDown'); await p.waitForTimeout(150); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
  ok(await val(p) === '', '↓ comes back, and past the newest the line is empty');
  // the pill, ⌘K, a click elsewhere
  await p.keyboard.type('soft', {delay:10}); await p.waitForTimeout(200);
  await p.mouse.click(2, 600); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')) && await text(p, '[data-lumina="ask-rest-t"]') === 'soft', 'a click elsewhere puts the line away; the pill keeps its text (' + await text(p, '[data-lumina="ask-rest-t"]') + ')');
  await p.keyboard.press('k'); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')), 'put away, the keys are the page’s');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(300);
  await p.keyboard.press('Meta+k'); await p.waitForTimeout(300);
  ok(await has(p, '[data-lumina="ask"]') && await val(p) === 'soft', '⌘K opens it with the text it held');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.mouse.click(2, 600); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')) && await p.getAttribute('[data-lumina="ask-rest"]', 'data-state') === 'done', 'a click elsewhere closes an empty line; the pill is back to what was last applied');
  await p.click('[data-lumina="ask-rest"]'); await p.waitForTimeout(300);
  ok(await has(p, '[data-lumina="ask"]') && await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-lumina')) === 'ask-q', 'a click on the pill opens the line');
  await shut(p);

  // 8, 9: a narrowed grid, the applied chip, what may follow
  const tiles = () => p.evaluate(() => document.querySelectorAll('[data-lumina="ft"],[data-gi]').length);
  const then = () => p.evaluate(() => [...document.querySelectorAll('[data-lumina="ask-then"]')].map(b => b.querySelector('[data-lumina="ask-then-w"]').innerText + ' ' + b.querySelector('[data-lumina="ask-then-n"]').innerText));
  const looks = () => p.evaluate(() => Object.keys(localStorage).filter(k => /^lumina-skim:looks:/.test(k)).map(k => localStorage.getItem(k)).join(''));
  ok(await tiles() === 6, 'the grid holds the 6 clips');
  await say(p, 'cuts'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  ok(await tiles() === 2, 'cuts ⏎: the grid holds the 2 it named (' + await tiles() + ')');
  ok(await decided(p) === 6, '…and nothing is marked');
  ok(await p.getAttribute('[data-lumina="ask-rest"]', 'data-state') === 'done' && /cuts · 2 clips/.test(await text(p, '[data-lumina="ask-rest-t"]') || ''), 'the bar keeps what was applied (' + await text(p, '[data-lumina="ask-rest-t"]') + ')');
  ok(/^2 of 6 clips shown/.test(await text(p, '[data-lumina="ask-in"]') || ''), '…and how many are shown (' + await text(p, '[data-lumina="ask-in"]') + ')');
  ok((await then()).join(', ') === 'keep 2, maybe 2', 'what may follow, with counts; a step that would change nothing is not offered (' + (await then()).join(', ') + ')');
  await say(p, 'over 10s'); ok(/^2 clips/.test(await text(p, '[data-lumina="ask-n"]') || ''), 'the next phrase looks in what is shown: over 10s, 2');
  ok(/^in the\s+2 of 6 clips shown/.test(await text(p, '[data-lumina="ask"] [data-lumina="ask-in"]') || ''), '…and the line says where it looks (' + JSON.stringify(await text(p, '[data-lumina="ask"] [data-lumina="ask-in"]')) + ')');
  await shut(p);
  await say(p, 'under 5s'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok((await text(p, '[data-lumina="ask-why"]') || '') === 'no clips match' && await tiles() === 2, 'under 5s names none of the 2 shown (' + await text(p, '[data-lumina="ask-why"]') + ')');
  await shut(p);
  await p.click('[data-lumina="ask-then"]'); await p.waitForTimeout(400);
  ok(await has(p, '[data-lumina="ask-undo"]') && /keep · 2 clips/.test(await text(p, '[data-lumina="ask-rest-t"]') || ''), 'a click on keep applies it to the 2 shown; the bar has its undo (' + await text(p, '[data-lumina="ask-rest-t"]') + ')');
  ok(!(await then()).some(w => /^keep /.test(w)), '…and keep is no longer offered (' + (await then()).join(', ') + ')');
  await p.click('[data-lumina="ask-undo"]'); await p.waitForTimeout(400);
  ok(!(await has(p, '[data-lumina="ask-undo"]')) && await tiles() === 2, 'undo takes it back; the grid stays as narrowed');
  await say(p, 'kept'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok((await text(p, '[data-lumina="ask-why"]') || '') === 'no clips match', '…and the 2 are cuts again');
  await shut(p);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  ok(await tiles() === 6 && !(await has(p, '[data-lumina="ask-in"]')), 'esc at the grid: every clip again');
  await say(p, 'cuts'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  await p.click('[data-lumina="ask-in"]'); await p.waitForTimeout(300);
  ok(await tiles() === 6, '× on the shown chip: every clip again');
  await say(p, 'cuts'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  await say(p, 'everything'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok(await tiles() === 6 && !(await has(p, '[data-lumina="ask-in"]')), 'everything ⏎: the whole shoot again');

  // 10: a look word
  await say(p, 'cuts brighter');
  ok(/^2 clips/.test(await text(p, '[data-lumina="ask-n"]') || '') && /exposure \+0\.3 stops/.test(await text(p, '[data-lumina="ask-note"]') || ''), 'cuts brighter: 2 clips, and the value it moves is named (' + await text(p, '[data-lumina="ask-note"]') + ')');
  await p.keyboard.press('Enter'); await p.waitForTimeout(900);
  ok((await looks()).split('"ev":0.3').length === 3 && await tiles() === 6, '⏎ moves the exposure of the 2 clips’ looks (' + await looks() + ')');
  ok(await has(p, '[data-lumina="ask-undo"]'), '…with its undo in the bar');
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(900);
  ok(!/"ev"/.test(await looks()) && !(await has(p, '[data-lumina="ask-undo"]')), 'one ⌘Z puts both looks back');

  // 11: the nearest word
  await say(p, 'cut the sofy ones'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok(await text(p, '[data-lumina="ask-near-w"]') === 'soft' && await decided(p) === 6, 'sofy: soft is offered, nothing applied (' + await text(p, '[data-lumina="ask-near-w"]') + ')');
  await p.keyboard.press('Tab'); await p.waitForTimeout(250);
  ok(await val(p) === 'cut the soft ones ', 'tab takes the nearest word (' + await val(p) + ')');
  await shut(p);
  await say(p, 'sofy'); await p.keyboard.press('Enter'); await p.waitForTimeout(250); await p.click('[data-lumina="ask-near"]'); await p.waitForTimeout(250);
  ok(await val(p) === 'soft ' && await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-lumina')) === 'ask-q', 'a click takes it too; the line keeps the focus');
  await shut(p);

  // 12: crumbs; motion
  await say(p, 'cut over 10s, keep the rest');
  { const C = await p.evaluate(() => [...document.querySelectorAll('[data-lumina="ask-crumb"]')].map(b => b.querySelector('[data-lumina="ask-crumb-t"]').innerText));
    ok(C.join(' | ') === 'over 10 s · cut | the rest · keep', 'each step is a chip (' + C.join(' | ') + ')');
    await p.click('[data-lumina="ask-crumb"]'); await p.waitForTimeout(250);
    ok(await val(p) === 'keep the rest', 'a click takes that step out of the phrase (' + await val(p) + ')'); }
  await shut(p);
  await say(p, 'shaky'); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
  ok(/^motion is not measured yet/.test(await text(p, '[data-lumina="ask-why"]') || ''), 'shaky: motion is not measured, and the line says so');
  await shut(p);
  // parts of a clip: kept per clip, one undo, and a measured part measures the clips first
  { const rg = () => p.evaluate(() => JSON.parse(JSON.stringify(window.luminaSkimDebug('ranges')))), d0 = await decided(p);
    await say(p, 'keep the first 1s of the under 5s'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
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
      ok(T.length === 2 && T.every(t => t.n === 1 && parseFloat(t.w) === 50 && t.h === 3), 'the two tiles draw the part along their lower edge, half of a 2 s clip (' + JSON.stringify(T) + ')');
      if (process.env.LUMINA_SHOT) await p.screenshot({path:process.env.LUMINA_SHOT}); }
    await say(p, 'cut the last 0.5s of the under 5s'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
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
    ok(done && (Object.keys(R).length > 0 || /no clips match/.test(w || '')), '…then the phrase is applied, or says nothing matches (' + JSON.stringify(R) + ' · ' + w + ')');
    await shut(p); if (Object.keys(await rg()).length) { await p.keyboard.press('Meta+z'); await p.waitForTimeout(400); } }
  ok(await p.evaluate(() => [...document.querySelectorAll('[data-lumina="ask-bar"] button')].every(b => b.getBoundingClientRect().height >= 28)), 'every button in the bar is 28 px tall or more');
  // a part by hand, in the Viewer (one store with the ask line's parts): I on the band where it starts, O where it ends
  { const rg = () => p.evaluate(() => JSON.parse(JSON.stringify(window.luminaSkimDebug('ranges')))), pic = () => p.evaluate(() => !!document.querySelector('[data-pic]'));
    const strip = () => p.evaluate(() => [...document.querySelectorAll('[data-lumina="parts-strip"] [data-part]')].map(e => e.getAttribute('data-part')));
    for (let k = 0; k < 3 && !(await pic()); k++) { await p.keyboard.press('Enter'); await p.waitForTimeout(500); }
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
    ok(await decided(p) === d0 && (await strip()).includes('keep'), '…the clip’s own mark is as it was, and the strip shows the part');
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
