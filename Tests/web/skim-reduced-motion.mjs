// Skim's motion at run time, with and without Reduce Motion (docs/motion/MOTION.md). The same walk through the page
// twice (open clips, every step, the Viewer, a mark, the ask card, Export's folds), recording every CSS animation and
// transition that starts (animationstart / transitionrun, with its own timing from getAnimations()).
//   motion on:   every one that ends runs 100–250 ms (the tokens: --t1 120, --t2 180, --t3 240) with at most --t1 of
//                delay; loading loops (infinite) are listed apart. At least 3 run, or the walk did not reach them.
//   reduce:      none runs longer than 1 ms, none waits, none repeats; transitions do not run at all.
//   node Tests/web/skim-reduced-motion.mjs [--verbose]
// Bounded (LUMINA_WEB_LIMIT, 240 s). Needs ffmpeg and Playwright's Chromium.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-reduced-motion', 240);
const VERBOSE = process.argv.includes('--verbose');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-rm-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 3; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=4', '-vf', 'hue=h=' + i * 41,
  '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '150k', path.join(dir, 'C000' + i + '.webm')]);

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
let fail = 0; const bad = m => { fail++; console.log('FAIL ' + m); };

async function walk(reduce) {
  const ctx = await b.newContext({viewport:{width:1440, height:900}, reducedMotion:reduce ? 'reduce' : 'no-preference'}), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(() => {
    const L = window.__motion = [];
    const who = el => el && el.getAttribute ? (el.getAttribute('data-lumina') || el.getAttribute('data-screen-label') || el.tagName.toLowerCase()) : '?';
    const rec = (e, kind) => {
      const a = (e.target.getAnimations ? e.target.getAnimations() : []).find(x => kind === 'animation' ? x.animationName === e.animationName : x.transitionProperty === e.propertyName);
      let t = a && a.effect ? a.effect.getComputedTiming() : null;
      if (!t) {   // already over (a 1 ms animation ends before its start event): its timing from the computed style
        const cs = getComputedStyle(e.target), names = (kind === 'animation' ? cs.animationName : cs.transitionProperty).split(',').map(x => x.trim());
        const i = Math.max(0, names.indexOf(kind === 'animation' ? e.animationName : e.propertyName)), pick = (v) => { const L = v.split(','); return L[Math.min(i, L.length - 1)].trim(); };
        const sec = v => v.endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000;
        t = kind === 'animation' ? {duration:sec(pick(cs.animationDuration)), delay:sec(pick(cs.animationDelay)), iterations:pick(cs.animationIterationCount) === 'infinite' ? Infinity : +pick(cs.animationIterationCount)}
          : {duration:sec(pick(cs.transitionDuration)), delay:sec(pick(cs.transitionDelay)), iterations:1};
      }
      L.push({kind, name:kind === 'animation' ? e.animationName : e.propertyName, who:who(e.target), dur:+t.duration, delay:t.delay, iter:t.iterations});
    };
    document.addEventListener('animationstart', e => rec(e, 'animation'), true);
    document.addEventListener('transitionrun', e => rec(e, 'transition'), true);
  });
  const wait = ms => p.waitForTimeout(ms), has = s => p.evaluate(s => !!document.querySelector(s), s);
  const steps = [];
  const step = async (name, fn) => { const n0 = await p.evaluate(() => window.__motion.length); try { await fn(); } catch (e) { steps.push({name, err:String(e).slice(0, 80)}); return; } await wait(350); steps.push({name, n:(await p.evaluate(() => window.__motion.length)) - n0}); };

  await p.goto('file://' + page); await wait(800);
  await step('open clips', async () => { await p.setInputFiles('input[type=file]', dir);
    for (let k = 0; k < 60; k++) { await wait(300); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; } });
  await step('sort now', async () => { await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); });
  await p.mouse.click(2, 600);
  for (const k of ['3', '4', '1', '2']) await step('⌘' + k, () => p.keyboard.press('Meta+' + k));
  await step('open the Viewer', async () => { await p.keyboard.press('Escape'); await wait(200); if (await has('[data-gi="0"]')) await p.dblclick('[data-gi="0"]'); });
  await step('mark K', () => p.keyboard.press('k'));
  await step('ask card', async () => { await p.keyboard.press('/'); await wait(250); await p.keyboard.press('Escape'); });
  await step('close the Viewer', () => p.keyboard.press('Escape'));
  await step('Export', () => p.keyboard.press('Meta+4'));
  await step('Export folds', async () => { for (const s of ['[data-lumina="ex-preview"]', '[aria-expanded="false"]']) if (await has(s)) { await p.click(s); await wait(250); } });
  await step('back to Sort', () => p.keyboard.press('Meta+2'));
  const L = await p.evaluate(() => window.__motion.slice());
  await ctx.close();
  return {L, steps, errs};
}

const fmt = x => `${x.kind} ${x.name} on ${x.who}: ${x.dur == null ? '?' : Math.round(x.dur)} ms` + (x.delay ? ` +${Math.round(x.delay)} ms` : '') + (x.iter !== 1 ? ` ×${x.iter}` : '');
for (const reduce of [false, true]) {
  const {L, steps, errs} = await walk(reduce), label = reduce ? 'reduce' : 'motion on';
  if (errs.length) bad(`${label}: page errors: ${errs.slice(0, 2).join(' | ')}`);
  const loops = L.filter(x => x.iter === Infinity), ends = L.filter(x => x.iter !== Infinity);
  console.log(`${label}: ${L.length} started (${ends.length} that end, ${loops.length} loops) · ` + steps.map(s => `${s.name} ${s.err ? 'ERR ' + s.err : s.n}`).join(' · '));
  if (VERBOSE) for (const x of L) console.log('  ' + fmt(x));
  if (!reduce) {
    if (ends.length < 3) bad(`${label}: only ${ends.length} animations ran; the walk did not reach the page's motion`);
    for (const x of ends) if (x.dur == null || x.dur < 100 || x.dur > 250 || (x.delay || 0) > 120) bad(`${label}: off the tokens: ${fmt(x)}`);
  } else {
    for (const x of L) if (x.kind === 'transition' && x.dur > 0) bad(`${label}: a transition ran: ${fmt(x)}`);
    for (const x of L) if (x.kind === 'animation' && (x.dur > 1 || (x.delay || 0) > 0 || x.iter !== 1)) bad(`${label}: still moves: ${fmt(x)}`);
  }
}
await b.close();
console.log(fail ? `${fail} failed` : 'all ok');
process.exit(fail ? 1 : 0);
