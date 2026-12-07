// Measures along a clip, in a real browser: the web preview build in headless Chromium over one 12 s clip made here with
// ffmpeg, blurred from 4 s to 8 s. The page measures it every half second (window.luminaSkimDebug('series', 0)) and
// LuminaAsk.span reads the sharp parts and the soft part off it. Bounded (LUMINA_WEB_LIMIT, 180 s).
//
//   node Tests/web/skim-series-browser.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-series-browser', 180);
const SPAN = createRequire(import.meta.url)(path.join(ROOT, 'design/handoff/lumina-cull/lumina-ask.js')).span;
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-series-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=12', '-vf', "boxblur=14:enable='between(t,4,8)'", '-g', '12', '-c:v', 'libvpx-vp9', '-b:v', '600k', path.join(dir, 'C0001.webm')]);
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=2', '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C0002.webm')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined}), p = await (await b.newContext({viewport:{width:1440, height:1000}})).newPage(), errs = [];
p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(1000);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(1500);

const t0 = Date.now(), S = await p.evaluate(() => window.luminaSkimDebug('series', 0)), ms = Date.now() - t0;
ok(S && S.state === 'ready', 'the 12 s clip has a series (' + (S && S.state) + ', ' + ms + ' ms)');
if (S && S.state === 'ready') {
  ok(S.n >= 20 && S.n <= 24, 'about two moments a second (' + S.n + ')');
  ok(S.t.every((t, i) => !i || t > S.t[i - 1]) && S.t[0] >= 0 && S.t[S.n - 1] < 12, 'in time order, inside the clip');
  const sharp = SPAN.runs(S.samples, s => s.sharp >= 0.35, S.dur, {min:1}), soft = SPAN.runs(S.samples, s => s.sharp < 0.35, S.dur, {min:1});
  ok(soft.length === 1 && Math.abs(soft[0][0] - 4) <= 0.5 && Math.abs(soft[0][1] - 8) <= 0.5, 'the soft part is 4 s to 8 s, to half a second: ' + JSON.stringify(soft));
  ok(sharp.length === 2 && sharp[0][0] === 0 && sharp[1][1] === S.dur, 'the sharp parts are before and after it: ' + JSON.stringify(sharp));
  ok(S.move.every(m => typeof m === 'number'), 'every moment has a movement measure');
  const again = await p.evaluate(async () => { const a = performance.now(); const S = await window.luminaSkimDebug('series', 0); return {ms:performance.now() - a, n:S.n}; });
  ok(again.n === S.n && again.ms < 50, 'asked again, it is kept, not measured again (' + Math.round(again.ms) + ' ms)');
  console.log('      sharp ' + JSON.stringify(S.sharp)); console.log('      move  ' + JSON.stringify(S.move));
}
const S2 = await p.evaluate(() => window.luminaSkimDebug('series', 1));
ok(S2 && S2.state === 'ready' && S2.n === 4, 'a 2 s clip: 4 moments (' + (S2 && S2.n) + ')');
ok((await p.evaluate(() => window.luminaSkimDebug('series', 9))) == null, 'a clip that is not there: nothing');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); fs.rmSync(T, {recursive:true, force:true});
process.exit(fails ? 1 : 0);
