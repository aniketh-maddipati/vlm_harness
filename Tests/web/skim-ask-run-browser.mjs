// Skim's ask line runs one sentence as several steps, in a real browser: the web preview build in headless Chromium over eight
// clips made here with ffmpeg (two days; three with a black stretch, so they have a window shorter than the clip), with
// lumina-ask.js handed to the page as a Debug build's host does. Bounded (LUMINA_WEB_LIMIT, 280 s).
// Owner, 2026-12-07: "rec709 and then keep it warm for all clips and order based on subject shaprness. draw the window on each
// clip dotted line where there arent any peripheral distrubances or obstructions and hten ill go. afterward save to folder
// system thats sorting the clips basedo n current keeps and then rest are day by day for my trip".
//   1. A sentence that is one view or one mark shows no steps: the line answers as before.
//   2. His sentence, typos and all, is six steps in his own words above the bar; each is run in order and ticked, with what it
//      did beside it; what was read off his words is said (the misspelt word, the whole frame's sharpness, no measure for what
//      crosses the frame).
//   3. The windows are proposed, dotted on the tiles, and nothing is stored; the run waits at "ill go" with go on and stop.
//   4. "go" typed in the line (or go on) takes the windows as parts, one ⌘Z for all of them, and the run goes on.
//   5. Folders with no Mac app: said, nothing done. With the app (a stand-in): the selected clips to Selected, the rest to a
//      folder a day, as a draft; nothing is moved.
//   6. stop at the pause: the steps and the dotted windows go, what was done stays. ⇧ go on: on, without the windows.
//   7. Windows asked for with no pause said still wait for him ("your pass").
//   8. A step the reader can't read goes to the Mac's model alone (a stand-in), and its reading is said on the row; with no
//      model it is listed as not read and the run goes on.
//
//   node Tests/web/skim-ask-run-browser.mjs        # needs ffmpeg and Playwright's Chromium   (SKIM_SHOTS=dir: captures)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-ask-run-browser', 280);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-run-')), page = path.join(T, 'preview.html'), shots = process.env.SKIM_SHOTS; if (shots) fs.mkdirSync(shots, {recursive:true});
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
// [seconds, black from, black to]: a black stretch is not usable, so the window is the rest
const CL = [[8], [12, 0, 4], [9], [10, 7, 10], [14], [12, 0, 3], [7], [9]];
CL.forEach(([s, a, z], i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', (i % 2 ? 'testsrc2' : 'mandelbrot') + '=size=640x360:rate=24', '-t', String(s), ...(a != null ? ['-vf', "eq=brightness=-1:enable='between(t," + a + ',' + z + ")'"] : []),
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-metadata', 'creation_time=2026-11-1' + (i < 4 ? 4 : 5) + 'T1' + i + ':00:00Z', path.join(dir, 'C00' + (i + 1) + '.mp4')]));
const ASK = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-ask.js'), 'utf8');
const MODEL = `window.__asked = []; window.__answer = null; window.lumina = window.lumina || {}; window.lumina.video = Object.assign(window.lumina.video || {}, {askModel: b => { if (b && b.warm) return Promise.resolve({steps:[], cant:[]}); window.__asked.push(b); const a = window.__answer; return new Promise(res => setTimeout(() => res(typeof a === 'function' ? a(b) : a), 60)); }});`;
// the Mac app's half of Files, as far as a draft needs it (the moves themselves are skim-export-browser's)
const HOST = `(() => { const ask = v => new Promise(r => setTimeout(() => r(v), 5)); window.__calls = []; const place = {ask:false, finalCut:true, clips:'/Users/sam/Desktop/dump', path:'/Users/sam/Movies/Exports', name:'Exports'};
  window.lumina = {video:{exportPlace:() => ask(place), exportSave:() => ask({ok:true}), exportsList:() => ask([]), places:() => ask({saveTo:place.path, home:'/Users/sam', places:[], drives:[]}), dirList:() => ask([]), exportCheck:() => ask({dtd:'ok', errors:[], unchecked:0, missing:[]}), drive:() => ask(null), trashList:() => ask([]), arrangeList:() => ask([]),
    arrangeApply:(shoot, moves) => { window.__calls.push(['arrange', moves.length]); return ask({run:'r0', moves:[]}); }}}; })();`;
const SENT = 'rec709 and then keep it warm for all clips and order based on subject shaprness. draw the window on each clip dotted line where there arent any peripheral distrubances or obstructions and hten ill go. afterward save to folder system thats sorting the clips basedo n current keeps and then rest are day by day for my trip';

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
async function open(extra) {
  const p = await (await b.newContext({viewport:{width:1440, height:900}, deviceScaleFactor:shots ? 2 : 1})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript('window.luminaAsk = true;\n' + ASK + (extra ? '\n' + extra : ''));
  await p.goto('file://' + page + '?stacks=0'); await p.waitForTimeout(1000);
  await p.setInputFiles('input[type=file]', dir);
  const read = () => p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } });
  for (let k = 0; k < 80; k++) { await p.waitForTimeout(500); if (await read()) break; }
  await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(500);
  await p.mouse.click(2, 600); await p.waitForTimeout(5000);   // the page measures the clips (sharpness, motion, light) before a window can be found
  for (const k of ['k', 'ArrowRight', 'ArrowRight', 'k']) { await p.keyboard.press(k); await p.waitForTimeout(120); }   // two selected
  await p.mouse.click(2, 600); await p.waitForTimeout(300);
  return {p, errs};
}
const ask = async (p, q, ms) => { await p.keyboard.press('/'); await p.waitForTimeout(200); await p.keyboard.type(q, {delay:1}); await p.waitForTimeout(200); await p.keyboard.press('Enter'); await p.waitForTimeout(ms || 900); };
const see = p => p.evaluate(() => { const q = s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, c = document.querySelector('[data-lumina="ask-run"]'), cur = window.luminaCanvas.current();
  const rows = c ? [...c.querySelectorAll('[data-lumina="ask-run-row"]')].map(r => ({st:r.dataset.st, s:r.querySelector('[data-lumina="ask-run-s"]').innerText.trim(), note:r.querySelector('[data-lumina="ask-run-note"]').innerText.replace(/\s+/g, ' ').trim()})) : null;
  let rng = 0, looks = 0; for (const k of Object.keys(localStorage)) { let v = null; try { v = JSON.parse(localStorage.getItem(k)); } catch (x) {} if (!v || typeof v !== 'object') continue; if (/rng|range/i.test(k)) rng += Object.keys(v).length; if (/look/i.test(k)) looks += Object.keys(v).length; }
  return {rows, go:!!document.querySelector('[data-lumina="ask-run-go"]'), stop:!!document.querySelector('[data-lumina="ask-run-stop"]'), x:!!document.querySelector('[data-lumina="ask-run-x"]'), t:q('[data-lumina="ask-rest-t"]'), note:q('[data-lumina="ask-note"]'),
    dotted:[...document.querySelectorAll('[data-lumina="tile-parts"]')].filter(e => /^a window, proposed/.test(e.title)).length, parts:[...document.querySelectorAll('[data-lumina="tile-parts"]')].filter(e => !/^a window, proposed|^usable/.test(e.title)).length,
    rng, looks, kind:cur ? cur.kind : null, asked:(window.__asked || []).map(a => a.user), calls:(window.__calls || []).map(c => c[0])}; });
const st = R => (R.rows || []).map(r => r.st).join(' ');

// ——— no Mac app, no model
{ const {p, errs} = await open('');
  await ask(p, 'longest first');
  { const S = await see(p); ok(S.rows === null && S.kind === 'rank', '1 · one view is no run: no steps shown, the line answers as before (' + S.kind + ')'); }
  await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400);

  await p.keyboard.press('/'); await p.waitForTimeout(200); await p.keyboard.type(SENT, {delay:1}); await p.waitForTimeout(200); if (shots) await p.screenshot({path:path.join(shots, '1-typed.png')});
  await p.keyboard.press('Enter'); await p.waitForTimeout(450); if (shots) await p.screenshot({path:path.join(shots, '2-running.png')});
  { const S = await see(p); ok(S.rows && S.rows.length === 6 && S.rows[0].s === 'rec709' && S.rows[2].s === 'order based on subject shaprness' && S.rows[4].s === 'ill go' && /^save to folder system/.test(S.rows[5].s), '2 · his sentence is six steps in his own words: ' + JSON.stringify((S.rows || []).map(r => r.s.slice(0, 28)))); }
  await p.waitForTimeout(3000); if (shots) await p.screenshot({path:path.join(shots, '3-waiting.png')});
  const W = await see(p);
  ok(/^(?:done|skip) done done done wait next$/.test(st(W)), '2 · run in order, then waiting at his step, the folders not started (' + st(W) + ')');
  ok(W.rows && /temp \+10/.test(W.rows[1].note) && /8 clips/.test(W.rows[1].note) && W.looks === 8, '2 · "keep it warm for all clips" warmed every clip: ' + (W.rows && W.rows[1].note) + ' (looks ' + W.looks + ')');
  ok(W.rows && /sharpest first/.test(W.rows[2].note) && /“shaprness” read as sharpness/.test(W.rows[2].note) && /whole frame/.test(W.rows[2].note) && W.kind === 'rank', '2 · the order is the sharpest first, and what was read off his words is said: ' + (W.rows && W.rows[2].note));
  ok(W.rows && /dotted on 3 clips/.test(W.rows[3].note) && /no measure for what crosses the frame/.test(W.rows[3].note), '2 · the windows: ' + (W.rows && W.rows[3].note));
  ok(W.dotted === 3 && W.rng === 0 && W.parts === 0, '3 · three windows dotted on their tiles, nothing stored (dotted ' + W.dotted + ', stored ' + W.rng + ')');
  ok(W.go && W.stop && !W.x, '3 · the run waits for him: go on and stop are there');
  await ask(p, 'go', 1600); if (shots) await p.screenshot({path:path.join(shots, '4-done.png')});
  { const S = await see(p); ok(S.rng === 3 && S.dotted === 0 && S.parts === 3 && /windows taken on 3 clips/.test(S.rows[4].note), '4 · "go" took the windows as parts and went on (stored ' + S.rng + ', dotted ' + S.dotted + ' · ' + S.rows[4].note + ')');
    ok(/Mac app/.test(S.rows[5].note) && S.rows[5].st === 'skip' && !S.go && S.x, '5 · no Mac app: the folders are said, not made: ' + S.rows[5].note);
    ok(/steps? done/.test(S.note || '') && S.t === SENT, '4 · the bar: his sentence and how much of it was done (' + S.note + ')'); }
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(700);
  { const S = await see(p); ok(S.rng === 0 && S.looks === 8, '4 · one ⌘Z takes every window back, and only them (stored ' + S.rng + ', looks ' + S.looks + ')'); }
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(700);
  { const S = await see(p); ok(S.looks === 0, 'the next ⌘Z is the warmth, in one step (looks ' + S.looks + ')'); }
  await p.click('[data-lumina="ask-run-x"]'); await p.waitForTimeout(300); await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400);

  // stop at the pause
  await ask(p, 'draw the windows dotted then ill go then all clips warmer', 2200);
  { const S = await see(p); ok(st(S) === 'done wait next' && S.dotted === 3, '6 · waiting with the windows dotted (' + st(S) + ', dotted ' + S.dotted + ')'); }
  await ask(p, 'stop', 700);
  { const S = await see(p); ok(S.rows === null && S.dotted === 0 && S.rng === 0 && S.looks === 0, '6 · stop: the steps and the dotted windows go, the step after was never run (looks ' + S.looks + ')'); }
  // ⇧ go on: without the windows; and windows with no pause said still wait
  await ask(p, 'propose windows then all clips warmer', 2200);
  { const S = await see(p); ok(S.rows && S.rows.length === 3 && S.rows[1].s === 'your pass' && st(S) === 'done wait next' && S.dotted === 3, '7 · windows with no pause said still wait for him: ' + JSON.stringify((S.rows || []).map(r => r.s)) + ' ' + st(S)); }
  await p.click('[data-lumina="ask-run-go"]', {modifiers:['Shift']}); await p.waitForTimeout(1500);
  { const S = await see(p); ok(S.rng === 0 && S.dotted === 0 && S.looks === 8 && /without the windows/.test(S.rows[1].note), '6 · ⇧ go on: on without the windows (stored ' + S.rng + ', looks ' + S.looks + ' · ' + S.rows[1].note + ')'); }
  await p.keyboard.press('Meta+z'); await p.waitForTimeout(500); await p.click('[data-lumina="ask-run-x"]'); await p.waitForTimeout(300);
  // a step nobody can read, with no model
  await ask(p, 'rec709 then make it feel like summer then longest first', 2200);
  { const S = await see(p); ok(S.rows && S.rows.length === 3 && S.rows[1].st === 'skip' && /not read/.test(S.rows[1].note) && S.rows[2].st === 'done' && S.kind === 'rank', '8 · no model: the step that can’t be read is said, the run goes on: ' + JSON.stringify(S.rows && S.rows[1]) + ' → ' + S.kind); }
  ok(!errs.length, 'no page error (' + errs.slice(0, 2).join(' | ') + ')');
  await p.context().close(); }

// ——— with the Mac app (a stand-in for its folders) and the Mac's model (a stand-in)
{ const {p, errs} = await open(HOST + '\n' + MODEL);
  await ask(p, 'save to folders sorting by current keeps and then the rest day by day', 1800);
  { const S = await see(p); ok(S.rows === null && /2 → Selected/.test(S.note || '') && /6 → Day 1, Day 2/.test(S.note || '') && /nothing moves until Apply/.test(S.note || '') && !S.calls.includes('arrange'), '5 · the app: a draft, the selected to Selected and the rest a folder a day, nothing moved: ' + S.note); }
  await p.evaluate(() => { window.__answer = b => /summer/.test(b.user) ? {steps:['all clips warmer'], cant:[]} : {steps:[], cant:[]}; });
  await ask(p, 'rec709 then make it feel like summer then longest first', 2600);
  { const S = await see(p); ok(S.asked.length === 1 && S.asked[0] === 'make it feel like summer', '8 · only the step the reader can’t read goes to the Mac’s model, alone: ' + JSON.stringify(S.asked));
    ok(S.rows && S.rows.length === 3 && S.rows[1].s === 'make it feel like summer' && /read as all clips warmer/.test(S.rows[1].note) && S.rows[1].st === 'done' && S.looks === 8 && S.kind === 'rank', '8 · its reading is run and said on his own words: ' + JSON.stringify(S.rows && S.rows[1])); }
  ok(!errs.length, 'no page error (' + errs.slice(0, 2).join(' | ') + ')');
  await p.context().close(); }

// ——— the Mac app, but clips with no folder on disk (a sample pack): said as that, never as "made by the Mac app"
{ const {p, errs} = await open(HOST.replace("clips:'/Users/sam/Desktop/dump'", "clips:''"));
  await ask(p, 'save to folders sorting by current keeps and then the rest day by day', 1800);
  { const S = await see(p); ok(/no folder on disk/.test(S.note || '') && !/Mac app/.test(S.note || '') && !S.calls.includes('arrange'), '5 · the app, clips with no folder: said, nothing made: ' + S.note); }
  ok(!errs.length, 'no page error (' + errs.slice(0, 2).join(' | ') + ')');
  await p.context().close(); }

await b.close(); fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
