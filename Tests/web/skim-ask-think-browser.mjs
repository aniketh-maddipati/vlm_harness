// Skim's ask line reasons with the Mac's own model, in a real browser: the web preview build in headless Chromium over six
// clips made here with ffmpeg (two of 2 s, two of 8 s, two of 12 s), with lumina-ask.js handed to the page as a Debug build's
// host does, and a stand-in for `lumina.video.askModel` (the bridge's askModel: the loopback model, nothing leaves the Mac).
// Bounded (LUMINA_WEB_LIMIT, 200 s). Owner, 2026-12-07: "as loose and reasoning heavy as Claude", "Local only", and
// "allow it to show reasoning but not use that as an autocorrect or keyword matcher".
//   1. A sentence the reader reads never goes to the model.
//   2. A sentence it can't read goes once, with the reader's words and this shoot's facts; "thinking…" shows while it waits.
//   3. The answer's steps are read again by the page and run in order: a view, then a mark on "those". Each is its own
//      esc / ⌘Z. The steps are said under his words afterwards (the reasoning line), never while he types.
//   4. A step that marks "those" with nothing shown by this run changes nothing.
//   5. What the model can't put in steps goes to the moment search; no model or no answer: the search, as before.
//   7. The line opening readies the model (one small ask, dropped), once a minute at most.
//   8. A question never marks; 9. the model never moves the views (back, home, flip are his).
//   6. Why a word was read off its usual line ("long" on a shoot with no long clip) is said under his words too.
//
//   node Tests/web/skim-ask-think-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-ask-think-browser', 200);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-think-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
[2, 2, 8, 8, 12, 12].forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=' + s, '-vf', 'hue=h=' + (i + 1) * 37, '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + (i + 1) + '.webm')]));
const ASK = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-ask.js'), 'utf8');
const STUB = `window.__asked = []; window.__warmed = []; window.__answer = null; window.__wait = 0;
  window.lumina = window.lumina || {}; window.lumina.video = Object.assign(window.lumina.video || {}, {askModel: b => { if (b && b.warm) { window.__warmed.push(b); return Promise.resolve({steps:[], cant:[]}); } window.__asked.push(b); const a = window.__answer; return new Promise(res => setTimeout(() => res(typeof a === 'function' ? a(b) : a), window.__wait)); }});`;

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
async function open(model) {
  const p = await (await b.newContext({viewport:{width:1440, height:1000}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript('window.luminaAsk = true;\n' + ASK + (model ? '\n' + STUB : ''));
  await p.goto('file://' + page); await p.waitForTimeout(1000);
  await p.setInputFiles('input[type=file]', dir);
  for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(400);
  await p.mouse.click(2, 600); await p.waitForTimeout(200);
  return {p, errs};
}
const say = async (p, q) => { await p.keyboard.press('/'); await p.waitForTimeout(200); await p.keyboard.type(q, {delay:6}); await p.waitForTimeout(200); };
const ask = async (p, q, ms) => { await say(p, q); await p.keyboard.press('Enter'); await p.waitForTimeout(ms || 900); };
const bar = p => p.evaluate(() => { const q = s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, c = window.luminaCanvas.current();
  return {t:q('[data-lumina="ask-rest-t"]'), note:q('[data-lumina="ask-note"]'), why:q('[data-lumina="ask-reason"]'), undo:!!document.querySelector('[data-lumina="ask-undo"]'), crumbs:[...document.querySelectorAll('[data-lumina="ask-crumb"]')].map(e => e.innerText.replace(/\s+/g, ' ').trim()),
    kind:c ? c.kind : null, depth:c ? c.depth : 0, asked:(window.__asked || []).length, warmed:(window.__warmed || []).length}; });
// the dock's own count of cut clips
const nCut = p => p.evaluate(() => { const e = document.querySelector('[data-lumina="dock"] [data-bucket="cut"]'), n = e ? e.getAttribute('data-n') : null; return n == null ? null : +n; });   // the dock shows no 0

// ——— with the Mac's model
{ const {p, errs} = await open(true);
  await ask(p, 'longest first');
  { const B = await bar(p); ok(B.kind === 'rank' && B.asked === 0, '1 · a sentence the reader reads never goes to the model (' + B.kind + ', asked ' + B.asked + ')');
    ok(B.warmed === 1, '7 · the line opening readies the model once: one small ask, not a sentence of his (' + B.warmed + ')'); }
  await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400);

  await ask(p, 'where are the long ones');
  { const B = await bar(p); ok(B.asked === 0 && B.t === 'where are the long ones' && /read as over 8 s/.test(B.why || '') && /no clip here reaches 1 min, so long is the longest third/.test(B.why || ''), '6 · why "long" was read off its usual line is said under his words (' + B.why + ')'); }
  await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400);

  await p.evaluate(() => { window.__answer = {steps:['long takes', 'cut those'], cant:[]}; window.__wait = 700; });
  await say(p, 'tidy this up for me'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok(/thinking/.test(await p.evaluate(() => (document.querySelector('[data-lumina="ask-why"]') || {}).innerText || '')), '2 · while the model reads: thinking…, the line still open');
  await p.waitForTimeout(1800);
  { const B = await bar(p), A = await p.evaluate(() => window.__asked[0]), c = await nCut(p);
    ok(B.asked === 1 && A.user === 'tidy this up for me' && /Words that name clips: .*long takes/.test(A.system) && /This shoot: 6 clips/.test(A.system) && /"long takes" is over 8 s/.test(A.system), '2 · it goes once, with the reader’s words and this shoot’s facts');
    ok(B.t === 'tidy this up for me' && B.why === 'thought: long takes → cut those' && B.depth === 1 && /^long takes/.test(B.crumbs[B.crumbs.length - 1] || '') && c === 2 && B.undo, '3 · the steps ran in order: the long takes shown, those two cut; his words stay, the steps under them (' + JSON.stringify({t:B.t, why:B.why, crumbs:B.crumbs, cut:c, undo:B.undo, depth:B.depth}) + ')'); }
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(500);
  { const B = await bar(p), c = await nCut(p); ok(c === 0 && B.depth === 1, '3 · ⌘Z takes the cut back and leaves the view (cut ' + c + ', depth ' + B.depth + ')'); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  { const B = await bar(p); ok(B.depth === 0, '3 · esc takes the view back: the time grid'); }

  await p.evaluate(() => { window.__answer = {steps:['cut those'], cant:[]}; window.__wait = 0; });
  await ask(p, 'would any of these open the film well', 1500);
  { const B = await bar(p), c = await nCut(p); ok(c === 0 && B.depth === 0 && B.note === 'nothing changed' && /^thought: cut those \(|gave no step it could read/.test(B.why || ''), '4 · "cut those" with nothing shown: nothing changes, and it is said (' + B.note + ' | ' + B.why + ')'); }
  await ask(p, 'where are the long ones');   // a view he made before the sentence: its clips are not the model's to mark
  await ask(p, 'would any of these open the film well', 1500);
  { const B = await bar(p), c = await nCut(p); ok(c === 0 && B.depth === 1 && /cut those \(nothing shown to act on\)/.test(B.why || ''), '4 · a step that marks "those" never takes a view that was up before the sentence (cut ' + c + ' | ' + B.why + ')'); }
  await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400);

  // a question never marks, whatever the model answers; and the model does not move the views
  await p.evaluate(() => { window.__answer = {steps:['long takes', 'cut those'], cant:[]}; });
  await ask(p, 'would any of these open the film well', 1800);
  { const B = await bar(p), c = await nCut(p); ok(c === 0 && B.depth === 1 && /long takes → cut those \(a question: shown, not changed\)/.test(B.why || ''), '8 · a question is answered with a view and marks nothing (cut ' + c + ' | ' + B.why + ')'); }
  await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400);
  await p.evaluate(() => { window.__answer = {steps:['long takes', 'go back', 'show everything'], cant:[]}; });
  await ask(p, 'tidy this up for me', 1800);
  { const B = await bar(p); ok(B.depth === 1 && B.why === 'thought: long takes', '9 · the model does not move the views: its "go back" and "show everything" are not run (depth ' + B.depth + ' | ' + B.why + ')'); }
  await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400);

  await p.evaluate(() => { window.__answer = {steps:[], cant:['the dog']}; });
  await ask(p, 'would any of these open the film well', 1800);
  { const B = await bar(p); ok(B.asked === 6 && /nothing found for “the dog”/.test(B.note || '') && /could not put it in steps/.test(B.why || '') && /no measure for “the dog”/.test(B.why || '') && B.depth === 0, '5 · what the model can’t say goes to the search, and it is said (' + B.note + ' | ' + B.why + ')'); }

  await p.evaluate(() => { window.__answer = null; });
  await ask(p, 'would any of these open the film well', 1800);
  { const B = await bar(p); ok(/nothing found for “open film well”/.test(B.note || '') && B.depth === 0, '5 · no answer: the search on the words left over, as before (' + B.note + ')'); }

  { const B = await bar(p); ok(B.warmed === 1, '7 · opened again within the minute: not readied again (' + B.warmed + ')'); }
  await say(p, 'tidy this up');
  ok(!(await p.evaluate(() => !!document.querySelector('[data-lumina="ask-reason"]'))) && !/thought|read as/.test(await p.evaluate(() => (document.querySelector('[data-lumina="ask"]') || {}).innerText || '')), '3 · nothing of the reasoning shows while he types');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }

// ——— without it (Release, or no model loaded): as before
{ const {p, errs} = await open(false);
  await ask(p, 'would any of these open the film well', 1500);
  { const B = await bar(p); ok(/nothing found for “open film well”/.test(B.note || '') && B.asked === 0, 'no model on the host: the search, at once (' + B.note + ')'); }
  ok(!errs.length, 'no model: no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }
await b.close(); fs.rmSync(T, {recursive:true, force:true});
process.exit(fails ? 1 : 0);
