// The ask line in Skim, in a real browser: the web preview build in headless Chromium over clips made here with ffmpeg
// (two short, two of 8 s, two of 12 s), with lumina-ask.js handed to the page the way a Debug build's host does
// (window.luminaAsk and the script). Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. Without the host's flag there is no line: / does nothing.
//   2. / opens it; a phrase that names clips says how many as it is typed; ⏎ selects them and K marks them.
//   3. A phrase with marks ("cut …, keep the rest") is one step: ⌘Z puts every mark back.
//   4. A phrase it can't apply says why and changes nothing; esc puts the line away.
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
const say = async (p, q) => { await p.keyboard.press('/'); await p.waitForTimeout(200); await p.keyboard.type(q, {delay:10}); await p.waitForTimeout(250); };

{ const {p, errs} = await open(false);
  await p.keyboard.press('/'); await p.waitForTimeout(300);
  ok(!(await has(p, '[data-lumina="ask"]')), 'without the host’s flag: / opens no line');
  ok(!errs.length, 'without the flag: no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }

{ const {p, errs} = await open(true);
  ok(!(await has(p, '[data-lumina="ask"]')), 'the line is away until asked for');
  await say(p, 'under 5s');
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
  ok(!(await has(p, '[data-lumina="ask"]')) && await decided(p) === 6, 'esc puts the line away and changes nothing');

  await say(p, 'cut the wobbly ones'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok((await text(p, '[data-lumina="ask-why"]') || '').includes('"wobbly" is not a word it knows'), 'a word it can’t read is named (' + await text(p, '[data-lumina="ask-why"]') + ')');
  ok(await decided(p) === 6, '…and nothing is marked');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await say(p, 'sha'); await p.keyboard.press('Tab'); await p.waitForTimeout(250);
  ok(/^sha\w+ $/.test(await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').value)), 'tab finishes the word (' + await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').value) + ')');
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }
await b.close(); fs.rmSync(T, {recursive:true, force:true});
process.exit(fails ? 1 : 0);
