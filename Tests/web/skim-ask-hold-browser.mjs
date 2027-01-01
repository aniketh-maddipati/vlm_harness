// Skim's ask line holds its hand where a sentence says more than the reader hears, in a real browser (the web preview build in
// headless Chromium over six clips made here with ffmpeg; lumina-ask.js handed to the page as a Debug build's host does; a
// stand-in for `lumina.video.askModel`). Owner, 2026-12-08: "push the sophistication and conversational balance really high".
// Measured on made-up asks (Tools/skim-planner): "dont delete anything, i just want to look at my picks" was read as a cut.
//   1. An order marks, as before. A favour ("could you cut …") is an order.
//   2. Without a model: a question, or "don't <mark>", marks nothing and says why. A doubt still reads as before.
//   3. With a model: those sentences, a change of mind and a doubt go to it once; its steps run; with no answer the reader's
//      reading stands, unless the sentence holds.
//   4. "don't cut / delete / bin" cuts nothing, whoever read it. A question marks nothing, whoever read it.
//   5. In a run of several steps: a question clause marks nothing; a clause may be six steps; what the model can't say is said.
//
//   node Tests/web/skim-ask-hold-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-ask-hold-browser', 200);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-hold-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
[2, 2, 8, 8, 12, 12].forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=' + s, '-vf', 'hue=h=' + (i + 1) * 37, '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + (i + 1) + '.webm')]));
// the clips' time is their file's: midday, or a run after 18:00 makes "a summer evening" name all six
fs.readdirSync(dir).forEach(f => { const t = new Date(); t.setHours(12, 0, 0, 0); fs.utimesSync(path.join(dir, f), t, t); });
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

const runCard = p => p.evaluate(() => { const c = document.querySelector('[data-lumina="ask-run"]'); return c ? [...c.querySelectorAll('[data-lumina="ask-run-row"]')].map(r => ({st:r.dataset.st, s:r.querySelector('[data-lumina="ask-run-s"]').innerText.trim(), note:r.querySelector('[data-lumina="ask-run-note"]').innerText.replace(/\s+/g, ' ').trim()})) : null; });
const home = async p => { await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400); };
const undo = async p => { await p.keyboard.press('Meta+z'); await p.waitForTimeout(500); };

// ——— without a model (Release, or none loaded)
{ const {p, errs} = await open(false);
  await ask(p, 'cut the short ones');
  { const c = await nCut(p); ok(c === 2, '1 · an order marks, as before (cut ' + c + ')'); } await undo(p); await home(p);
  await ask(p, 'could you cut the short ones');
  { const c = await nCut(p); ok(c === 2, '1 · a favour is an order (cut ' + c + ')'); } await undo(p); await home(p);
  await ask(p, 'dont cut anything, i just want to look at the short ones');
  { const B = await bar(p), c = await nCut(p); ok(!c && (B.depth === 1 || (B.note === 'nothing changed' && /you said not to change anything/.test(B.why || ''))), '2 · "dont cut anything …": nothing marked: shown, or it says why (cut ' + c + ' | ' + B.note + ' | ' + B.why + ')'); } await home(p);
  await ask(p, 'should i cut the short ones');
  { const B = await bar(p), c = await nCut(p); ok(!c && B.depth === 1 && /^2 clips · nothing marked/.test(B.note || '') && /a question: nothing is marked from it/.test(B.why || ''), '2 · a question marks nothing: the clips it is about are shown, and it says why (cut ' + c + ' | ' + B.note + ' | ' + B.why + ')'); } await home(p);
  await ask(p, 'should i cut the short ones then propose windows', 2500);
  { const R = await runCard(p), c = await nCut(p); ok(!c && R && R[0] && R[0].st === 'skip' && /a question/.test(R[0].note), '5 · in a run, a question clause marks nothing (cut ' + c + ' | ' + JSON.stringify(R && R[0]) + ')'); }
  await ask(p, 'stop'); await home(p);
  ok(!errs.length, 'no model: no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }

// ——— with the Mac's model
{ const {p, errs} = await open(true);
  await p.evaluate(() => { window.__answer = {steps:['short'], cant:[]}; });
  await ask(p, 'cut the short ones, actually no just show me them', 1800);
  { const B = await bar(p), c = await nCut(p), A = await p.evaluate(() => window.__asked[window.__asked.length - 1]); ok(B.asked === 1 && A.user === 'cut the short ones, actually no just show me them' && !c && B.depth === 1 && B.why === 'thought: short', '3 · a change of mind goes to the model once; its step runs: shown, not cut (asked ' + B.asked + ', cut ' + c + ' | ' + B.why + ')'); } await home(p);
  await p.evaluate(() => { window.__answer = {steps:[], cant:[]}; });
  await ask(p, 'cut the short ones, actually no just show me them', 1800);
  { const B = await bar(p), c = await nCut(p); ok(B.asked === 2 && c === 2, '3 · no answer: the reader\'s reading stands (cut ' + c + ')'); } await undo(p); await home(p);
  await ask(p, 'should i cut the short ones', 1800);
  { const B = await bar(p), c = await nCut(p); ok(B.asked === 3 && !c && B.depth === 1 && /nothing marked/.test(B.note || '') && /a question/.test(B.why || ''), '3 · no answer to a question: nothing marked, its clips shown (cut ' + c + ' | ' + B.note + ' | ' + B.why + ')'); } await home(p);
  await p.evaluate(() => { window.__answer = {steps:['short', 'cut those'], cant:[]}; });
  await ask(p, 'dont delete anything, i just want to look at the short ones', 1800);
  { const B = await bar(p), c = await nCut(p); ok(!c && B.depth === 1 && /cut those \(you said not to cut\)/.test(B.why || ''), '4 · "dont delete …" cuts nothing even when the model says cut (cut ' + c + ' | ' + B.why + ')'); } await home(p);
  await ask(p, 'should i cut the short ones', 1800);
  { const B = await bar(p), c = await nCut(p); ok(!c && B.depth === 1 && /a question: shown, not changed/.test(B.why || ''), '4 · a question marks nothing even when the model says cut (cut ' + c + ' | ' + B.why + ')'); } await home(p);
  await p.evaluate(() => { window.__answer = {steps:['short', 'keep those'], cant:[]}; });
  await ask(p, 'dont cut the short ones, keep them', 1800);
  { const B = await bar(p), c = await nCut(p); ok(!c && B.depth === 1 && B.why === 'thought: short → keep those', '4 · "dont cut …, keep them": the keep runs (cut ' + c + ' | ' + B.why + ')'); } await undo(p); await home(p);
  // a run of several steps
  await p.evaluate(() => { window.__answer = b => /dog/.test(b.user) ? {steps:[], cant:['the dog']} : /should/.test(b.user) ? {steps:['short', 'cut those'], cant:[]} : {steps:['short', 'keep those', 'long takes', 'maybe those', 'longest first'], cant:[]}; });
  await ask(p, 'should i cut the short ones then propose windows', 3000);
  { const R = await runCard(p), c = await nCut(p); ok(!c && R && R[0].s === 'should i cut the short ones' && R[0].st === 'done' && R[1].st === 'skip' && /a question/.test(R[1].note), '5 · a question clause, read by the model: shown, its cut not run (cut ' + c + ' | ' + JSON.stringify(R && R.slice(0, 2)) + ')'); }
  await ask(p, 'stop'); await home(p);
  await ask(p, 'sort my stuff out the way i like it then find the dog then propose windows', 5000);
  { const R = await runCard(p), n = R ? R.filter(r => r.s === 'sort my stuff out the way i like it').length : 0, D = await bar(p); ok(n === 5, '5 · a clause may be six steps: five ran from one clause (' + n + ')');
    await ask(p, 'go on', 1500); const E = await bar(p); ok(/could not say: the dog/.test((E.note || '') + (D.note || '')), '5 · what the model can\'t say is said when the run ends (' + E.note + ')'); }
  await home(p);
  // ONE BAR, NO DEAD END (2026-12-08)
  await p.keyboard.press('/'); await p.waitForTimeout(250); await p.keyboard.type('long', {delay:4}); await p.waitForTimeout(200);
  { const L = await p.evaluate(() => { const d = document.querySelector('[data-lumina="ask"]'), t = document.querySelector('[data-lumina="ask-q"]'), cs = getComputedStyle(t), ds = getComputedStyle(d);
      return {on:document.activeElement === t, out:cs.outlineStyle + ' ' + cs.outlineWidth, ring:ds.boxShadow, r:ds.borderRadius, cur:ds.cursor}; });
    ok(L.on && /none|0px/.test(L.out) && /255, 210, 122/.test(L.ring) && L.r === '44px' && L.cur === 'text', '6 · the open line is the bar: no edge round the field, the bar lit, the pill\'s own shape (' + JSON.stringify(L) + ')'); }
  { const B = await p.evaluate(() => { const r = document.querySelector('[data-lumina="ask"]').getBoundingClientRect(); return {x:r.right - 60, y:r.top + r.height / 2}; });
    await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').blur()); await p.mouse.click(B.x, B.y); await p.waitForTimeout(150); await p.keyboard.type(' takes', {delay:4}); await p.waitForTimeout(150);
    const v = await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').value); ok(v === 'long takes', '6 · a click anywhere on the bar puts the caret in it (' + v + ')'); }
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  const tries = () => p.evaluate(() => [...document.querySelectorAll('[data-lumina="ask-try"]')].map(b => b.innerText.trim()));
  await p.evaluate(() => { window.__answer = {steps:[], cant:[]}; });
  await ask(p, 'make these feel like a summer evening', 1500);
  { const B = await bar(p), T = await tries(); ok(B.depth === 0 && T.length === 1 && T[0] === 'all clips warmer', '7 · an ask that did nothing offers a step his own words lean to, and only that (' + B.note + ' | ' + JSON.stringify(T) + ')'); }
  { const r = await p.evaluate(() => { const b = document.querySelector('[data-lumina="ask-note"]').getBoundingClientRect(); return {x:b.left + b.width / 2, y:b.top + b.height / 2}; }); await p.mouse.click(r.x, r.y); await p.waitForTimeout(350); }   // anywhere on the bar, not only on his words
  { const S = await p.evaluate(() => { const t = document.querySelector('[data-lumina="ask-q"]'); return t ? {v:t.value, on:document.activeElement === t, ph:t.getAttribute('placeholder'), c:getComputedStyle(t, '::selection').color} : null; });
    ok(S && S.v === '' && S.on && /^Find or change clips/.test(S.ph) && !/, 0\)$|transparent/.test(S.c), '7 · a click on the bar is an empty line with the caret in it: none of his words left (' + JSON.stringify(S) + ')');
    await p.keyboard.press('ArrowUp'); await p.waitForTimeout(150); const v = await p.evaluate(() => document.querySelector('[data-lumina="ask-q"]').value); ok(v === 'make these feel like a summer evening', '7 · ↑ brings them back to mend (' + v + ')'); }
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.click('[data-lumina="ask-try"]'); await p.waitForTimeout(900);
  { const B = await bar(p), T = await tries(); ok(B.t === 'all clips warmer' && B.undo && !T.length, '7 · a tap runs the step as if typed: one undo step, the offer gone (' + B.t + ' | ' + B.note + ')'); } await undo(p); await home(p);
  await p.evaluate(() => { window.__answer = {steps:[], cant:['the dog']}; });
  await ask(p, 'where is the dog', 1800);
  { const B = await bar(p), T = await tries(); ok(/nothing found/.test(B.note || '') && /can’t see inside clips yet/.test(B.why || '') && T.length >= 1 && T.length <= 2, '7 · nothing of his to go on: said plainly, and two of what the shoot has at most (' + B.why + ' | ' + JSON.stringify(T) + ')'); }
  { const X = await p.evaluate(() => { const x = document.querySelector('[data-lumina="ask-hide"]'); return x ? x.dataset.does : null; }); await p.click('[data-lumina="ask-hide"]'); await p.waitForTimeout(300); const B = await bar(p), on = await p.evaluate(() => !!document.querySelector('[data-lumina="ask-bar"]')), T = await tries();
    ok(X === 'clear' && on && !B.note && !T.length && /^Find or change clips/.test(B.t || ''), '7 · × on a bar that says something clears it; the bar stays (' + X + ' | ' + B.t + ')'); }
  await home(p);
  await ask(p, 'kept shaky dark vertical');   // read whole, and no clip is all of it
  { const B = await bar(p), T = await tries(), d0 = B.depth; if (T.length) { await p.click('[data-lumina="ask-try"]'); await p.waitForTimeout(900); } const C = await bar(p);
    ok(!T.length || C.depth === d0 + 1 || C.undo, '7 · a step is offered only if it does something here (' + B.note + ' | ' + JSON.stringify(T) + ' → ' + C.note + ')'); if (C.undo) await undo(p); } await home(p);
  await p.evaluate(() => { window.__answer = {steps:['short', 'cut those'], cant:[]}; window.__wait = 1500; });
  await p.keyboard.press('/'); await p.waitForTimeout(250); await p.keyboard.type('where is the dog', {delay:4}); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  { const K = await p.evaluate(() => { const d = document.querySelector('[data-lumina="ask"]'), w = document.querySelector('[data-lumina="ask-why"]'); return {busy:d && d.dataset.busy, why:w && w.innerText.trim(), h:d && Math.round(d.getBoundingClientRect().height), n:!!document.querySelector('[data-lumina="ask-n"]')}; });
    ok(K.busy === '1' && /thinking/.test(K.why || '') && K.h === 88 && !K.n, '8 · while the Mac reads: said on the bar itself, which keeps its height (' + JSON.stringify(K) + ')'); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(1800);
  { const c = await nCut(p), K = await p.evaluate(() => { const d = document.querySelector('[data-lumina="ask"]'), t = document.querySelector('[data-lumina="ask-q"]'); return {busy:d && d.dataset.busy, v:t && t.value}; });
    ok(!c && K.busy === '0' && K.v === 'where is the dog', '8 · esc while it reads drops the reading: his words stay, its answer is not run (cut ' + c + ' | ' + JSON.stringify(K) + ')'); }
  await p.evaluate(() => { window.__wait = 0; }); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); await home(p);
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.context().close(); }
await b.close(); fs.rmSync(T, {recursive:true, force:true});
process.exit(fails ? 1 : 0);
