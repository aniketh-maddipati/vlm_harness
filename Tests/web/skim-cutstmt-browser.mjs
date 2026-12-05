// The cut statement (2026-12-04): the Reel's lanes as one model, in a real browser. The web preview build in headless
// Chromium over four clips made here with ffmpeg. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. Picks (lane 0) is the Viewer's ranges; its statement is engine's text (lumina-cut.js parses it back, 4 shots).
//   2. V makes a variant: one undo step; every shot has a stable sid.
//   3. ⌫, ⌥→ and ] on the variant: one undo step each (⌘Z puts that one move back, ⇧⌘Z does it again); sids travel
//      with their shots.
//   4. Fold into this: one undo step (⌘Z brings the other lane back).
//   5. The statement goes with the session: a reload and Resume give the same lanes, lane on show and sids.
//   6. lumina.video.cutPut gets the lane on show's text, which engine's parser reads.
//   node Tests/web/skim-cutstmt-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-cutstmt-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-cutstmt-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
[2, 4, 6, 8].forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=' + s, '-vf', 'hue=h=' + (i + 1) * 41,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '200k', path.join(dir, 'C000' + (i + 1) + '.MP4')]));

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}});
await ctx.addInitScript(() => { window.__puts = []; window.lumina = {video:{cutPut:(key, text) => { window.__puts.push({key, text}); return Promise.resolve({ok:true}); }}}; });
async function open() {
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e) + ' @ ' + String(e.stack || '').split('\n').slice(0, 4).join(' / ')));
  await p.goto('file://' + page); await p.waitForTimeout(800);
  await p.setInputFiles('input[type=file]', dir);
  for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(300);
  await p.mouse.click(2, 600); await p.waitForTimeout(200);
  return {p, errs};
}
const cut = p => p.evaluate(() => window.luminaSkimDebug('cut'));
const key = async (p, k, ms = 250) => { await p.keyboard.press(k); await p.waitForTimeout(ms); };
const sids = c => (c.lanes[c.cur - 1] || {shots:[]}).shots.map(s => s.sid).join(',');
const parse = (p, t) => p.evaluate(t => { if (typeof t !== 'string') return {ok:false, why:'not text: ' + typeof t + ' ' + JSON.stringify(t).slice(0, 80)}; const r = window.LuminaCut.parse(t); return r.ok ? {ok:true, n:r.cut.shots.length, audio:r.cut.audio.length} : {ok:false, why:r.error}; }, t);

let firstSids = '', lanesAfter = null;
{ const {p, errs} = await open();
  const F = await p.evaluate(() => window.luminaSkimDebug('facts'));
  ok(F && F.length === 4, 'four clips read (' + (F && F.length) + ')');
  const R = {}; F.forEach(c => { R[c.id] = [[0.25, 1.25, 'keep']]; }); await p.evaluate(R => window.luminaSkimDebug('rangesSet', R), R);
  await key(p, 'Meta+3', 700);
  let c = await cut(p);
  ok(c.cur === 0 && c.lanes.length === 0, 'the Reel opens on Picks with no variants');
  let r = await parse(p, c.text); ok(r.ok && r.n === 4, 'Picks as engine’s text: parsed back, 4 shots (' + JSON.stringify(r) + ')');
  ok(/^cut v:1 fps:24000\/1001\nshot id:p[0-9a-z]+ clip:/.test(c.text || ''), 'the text is a cut statement (' + JSON.stringify((c.text || '').slice(0, 60)) + ')');

  await key(p, 'v', 400); c = await cut(p);
  ok(c.lanes.length === 1 && c.cur === 1 && c.lanes[0].shots.length === 4, 'V: a variant, on show, 4 shots');
  ok(/^s0,s1,s2,s3$/.test(sids(c)), 'every shot has a stable sid (' + sids(c) + ')');
  firstSids = sids(c);
  await key(p, 'Backspace'); c = await cut(p);
  ok(c.lanes[0].shots.length === 3 && sids(c) === 's1,s2,s3', '⌫ drops the shot under the playhead (' + sids(c) + ')');
  await key(p, 'Meta+z', 400); c = await cut(p);
  ok(c.lanes.length === 1 && sids(c) === firstSids, '⌘Z: that one move back, the variant still there (' + sids(c) + ')');
  await key(p, 'Meta+z', 400); c = await cut(p);
  ok(c.lanes.length === 0 && c.cur === 0, '⌘Z again: the variant is gone, Picks on show');
  await key(p, 'Meta+Shift+z', 400); c = await cut(p);
  ok(c.lanes.length === 1 && c.cur === 1 && sids(c) === firstSids, '⇧⌘Z: the variant again, same sids');
  await key(p, 'Alt+ArrowRight', 400); c = await cut(p);
  ok(sids(c) === 's1,s0,s2,s3', '⌥→ moves the shot later; its sid moves with it (' + sids(c) + ')');
  await key(p, 'Meta+z', 400); c = await cut(p); ok(sids(c) === firstSids, '⌘Z puts it back (' + sids(c) + ')');
  { const sum = c => c.lanes[0].shots.reduce((s, x) => s + x.b, 0), b0 = sum(await cut(p)); await key(p, 'BracketRight', 400); c = await cut(p);
    ok(sum(c) > b0, '] trims the out point of the shot under the playhead later (' + b0 + ' → ' + sum(c) + ')');
    await key(p, 'Meta+z', 400); c = await cut(p); ok(sum(c) === b0, '⌘Z: one step'); }

  await key(p, 'v', 400); c = await cut(p);
  ok(c.lanes.length === 2 && c.cur === 2, 'a second variant (' + c.lanes.map(l => l.name).join(',') + ')');
  ok(sids(c) === firstSids, 'a copy keeps the shots’ sids (the same shot in two versions)');
  await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(b => /^Fold into/.test(b.innerText || '')); if (b) b.click(); }); await p.waitForTimeout(400);
  c = await cut(p); ok(c.lanes.length === 1 && c.cur === 1 && c.lanes[0].name === 'B', 'Fold into B: one lane left');
  await key(p, 'Meta+z', 400); c = await cut(p); ok(c.lanes.length === 2 && c.cur === 2, '⌘Z unfolds (one step)');

  await p.waitForTimeout(700);
  const puts = await p.evaluate(() => window.__puts);
  const last = puts[puts.length - 1];
  ok(puts.length > 0 && last && last.key && !/^lumina-skim:/.test(last.key), 'lumina.video.cutPut is told (' + puts.length + ' times, key ' + (last && last.key) + ')');
  r = await parse(p, last && last.text); ok(r.ok && r.n === 4, 'what the Mac gets parses as a cut (' + JSON.stringify(r) + ')');
  lanesAfter = JSON.stringify(c.lanes);
  if (process.env.LUMINA_SHOT) await p.screenshot({path:process.env.LUMINA_SHOT});
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  // 5: the session: a reload, then Resume with the same folder (Safari's path; the app's ⌘R and hot reload keep it the same way)
  await p.reload(); await p.waitForTimeout(1200);
  ok(await p.evaluate(() => !!document.querySelector('[data-lumina="resume-go"]')), 'after a reload, Open offers Resume');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-lumina="resume-go"]')]); await fc.setFiles(dir);
  for (let k = 0; k < 60; k++) { await p.waitForTimeout(400); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.waitForTimeout(600); await key(p, 'Meta+3', 700);
  c = await cut(p);
  ok(JSON.stringify(c.lanes) === lanesAfter && c.cur === 2, 'Resume: the same lanes, lane on show and sids (' + c.lanes.length + ' lanes, cur ' + c.cur + ')');
  ok(!errs.length, 'no page errors after the reload' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await p.close(); }

await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
