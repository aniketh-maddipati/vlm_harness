// Interruptible motion in Skim (docs/motion/MOTION.md, charter item 2): a move redirected halfway starts from where the
// thing is and with the speed it has, never from the start, and never jumps.
// Each case runs a move alone (the clean run), then the same move redirected a third of the way in. The page's
// animations run 20× slower (CDP Animation.setPlaybackRate), so a sample every frame is a sample every 0.8 ms of
// animation time: fine enough to see a speed change the eye would read as a jerk. (The slowed clock is the frame's own:
// requestAnimationFrame's time runs at the same rate, so speeds come from it; the redirect is found by real time.)
//   position   the largest step between two samples around the redirect ≤ 2 × the clean run's largest step
//   speed      the change of speed at the redirect (px/s, animation time) ≤ 35 % of the clean run's peak speed
//              (a spring that keeps its speed turns over several samples; a restarted ease turns in one)
//   cases      the steps' thumb sent back (⌘2 → ⌘4, then ⌘1), sent further (⌘1 → ⌘3, then ⌘4), an Export switch
//              flipped twice
//   node Tests/web/skim-interrupt.mjs [--page built-preview.html] [--json out.json] [--report]   (--report: never fails)
// Bounded (LUMINA_WEB_LIMIT, 240 s). Needs ffmpeg and Playwright's Chromium.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-interrupt', 240);
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const REPORT = process.argv.includes('--report'), JSON_OUT = arg('--json'), RATE = 0.05;
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-int-')), page = arg('--page') || path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
if (!arg('--page')) execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 2; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=3', '-vf', 'hue=h=' + i * 41,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, 'C000' + i + '.webm')]);

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const ctx = await b.newContext({viewport:{width:1440, height:900}}), p = await ctx.newPage(), errs = [];
p.on('pageerror', e => errs.push(String(e)));
const cdp = await ctx.newCDPSession(p); await cdp.send('Animation.enable');
const wait = ms => p.waitForTimeout(ms);
await p.addInitScript(() => {
  const R = window.__int = {sel:null, on:false, S:[], keys:[]};
  const tick = t => { if (R.on && R.sel) { const e = typeof R.sel === 'string' ? document.querySelector(R.sel) : null; if (e) R.S.push([t, e.getBoundingClientRect().left, performance.now()]); } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  for (const k of ['keydown', 'pointerdown']) window.addEventListener(k, () => { if (R.on) R.keys.push(performance.now()); }, true);
});

await p.goto('file://' + page); await wait(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await wait(300); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await wait(400);
await p.mouse.click(2, 600); await wait(200);

// one run: settle, start recording, the first action, (the redirect after `at` ms of animation time), record until still
async function run(sel, first, second, at) {
  await p.evaluate(sel => Object.assign(window.__int, {sel, on:true, S:[], keys:[]}), sel);
  await cdp.send('Animation.setPlaybackRate', {playbackRate:RATE}); await wait(80);
  await first(); if (second) { await wait(at / RATE); await second(); }
  await wait(320 / RATE);
  const R = await p.evaluate(() => { const R = window.__int; R.on = false; return {S:R.S.slice(), keys:R.keys.slice()}; });
  await cdp.send('Animation.setPlaybackRate', {playbackRate:1});
  return R;
}
// speeds (px/s of animation time) between samples; the steps and the speed change at each sample
function shape(R) {
  const S = R.S, V = [], D = [];
  for (let i = 1; i < S.length; i++) { const dt = (S[i][0] - S[i - 1][0]) / 1000; D.push(Math.abs(S[i][1] - S[i - 1][1])); V.push(dt > 0 ? (S[i][1] - S[i - 1][1]) / dt : 0); }
  return {S, V, D};
}
const max = A => A.reduce((m, x) => Math.max(m, x), 0), r1 = x => Math.round(x * 10) / 10;
let fail = 0; const rows = [];
async function kase(name, sel, setup, first, second, back) {
  if (setup && !(await setup())) { console.log(`skip  ${name}: could not set up`); rows.push({name, skipped:true}); return; }
  const clean = shape(await run(sel, first, null)); await back(); await wait(300);
  const R = await run(sel, first, second, 60), I = shape(R); await back(); await wait(300);
  if (process.env.INT_DUMP) fs.writeFileSync(process.env.INT_DUMP + "-" + name.replace(/\W+/g, "_") + ".json", JSON.stringify({clean:clean.S, I:I.S, keys:R.keys}));
  const peak = max(clean.V.map(Math.abs)), step = max(clean.D);
  if (!R.keys.length || peak < 50 || I.S.length < 10) { console.log(`skip  ${name}: nothing moved (peak ${r1(peak)} px/s)`); rows.push({name, skipped:true}); return; }
  // the samples around the redirect: from the last key to 6 frames after it
  const tk = R.keys[R.keys.length - 1], k0 = Math.max(1, I.S.findIndex(s => s[2] >= tk)), lo = Math.max(1, k0 - 1), hi = Math.min(I.V.length - 1, k0 + 6);
  let dv = 0, jump = 0; for (let i = lo; i <= hi; i++) { dv = Math.max(dv, Math.abs(I.V[i] - I.V[i - 1])); jump = Math.max(jump, I.D[i]); }
  const row = {name, peak:r1(peak), cleanStep:r1(step), jump:r1(jump), dv:r1(dv), dvShare:Math.round(dv / peak * 100), posOk:jump <= 2 * step + 0.5, speedOk:dv <= 0.35 * peak};
  rows.push(row);
  console.log(`${name.padEnd(22)} peak ${String(row.peak).padStart(7)} px/s · largest step ${row.cleanStep} px clean, ${row.jump} px at the redirect · speed change at the redirect ${row.dv} px/s (${row.dvShare} % of peak)  ${row.posOk && row.speedOk ? 'ok' : 'JUMP'}`);
  if (!row.posOk) { fail++; console.log(`FAIL ${name}: the position jumped at the redirect (${row.jump} px in one sample, the clean run's largest ${row.cleanStep})`); }
  if (!row.speedOk) { fail++; console.log(`FAIL ${name}: the speed jumped at the redirect (${row.dv} px/s, ${row.dvShare} % of its peak)`); }
}
const key = k => () => p.keyboard.press(k);
const THUMB = '[data-lumina="steps"]>div:first-child';
await kase('steps thumb, sent back', THUMB, async () => { await key('Meta+2')(); await wait(400); return true; }, key('Meta+4'), key('Meta+1'), async () => { await key('Meta+2')(); });
await kase('steps thumb, further', THUMB, async () => { await key('Meta+1')(); await wait(400); return true; }, key('Meta+3'), key('Meta+4'), async () => { await key('Meta+1')(); });
const knob = async () => { const r = await p.evaluate(() => { const k = document.querySelector('[data-knob]'); if (!k) return null; const q = k.getBoundingClientRect(); return {x:q.x + q.width / 2, y:q.y + q.height / 2}; }); if (r) await p.mouse.click(r.x, r.y); };
const knobOn = () => p.evaluate(() => { const k = document.querySelector('[data-knob]'), b = k && k.closest('[aria-checked]'); return b ? b.getAttribute('aria-checked') : null; });
await kase('Export switch, twice', '[data-knob]', async () => { await key('Meta+4')(); await wait(600); return !!(await knobOn()); }, knob, knob,
  async () => { if ((await knobOn()) === 'true') await knob(); });

if (errs.length) { fail++; console.log('FAIL page errors: ' + errs.slice(0, 2).join(' | ')); }
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({date:new Date().toISOString(), rate:RATE, rows}, null, 1));
await b.close();
console.log(fail ? `${fail} failed` + (REPORT ? ' (reported only)' : '') : 'all ok');
process.exit(fail && !REPORT ? 1 : 0);
