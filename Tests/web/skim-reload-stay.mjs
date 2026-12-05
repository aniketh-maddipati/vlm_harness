// Skim never navigates on its own (ingest charter item 1): a reload in place, as the app does it (luminaSkimKeep.take,
// reload, luminaSkimKeep.reopen answered with the same clips), lands on the same step, clip, level and frame, within
// 1 s of the page asking for the clips, and reads no clip again whose first frame was already read, nor any frame of a
// strip that was filled in (I056: ⌘R refilled every clip's detail from 0).
// Headless Chromium on the Skim web preview with a stand-in host store (as the app's, so ⌘R's rules apply).
//
//   node Tests/web/skim-reload-stay.mjs [--clips DIR] [--json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, deadline, ROOT } from './lib.mjs';

deadline('skim-reload-stay', 240);
// the shoot back within 1 s of the reopen; LUMINA_BACK_MS on a Mac other runs are loading (the view is still exact)
const BACK_MS = +(process.env.LUMINA_BACK_MS || 1000);
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const clipsDir = path.resolve(opt('--clips', path.join(ROOT, 'Tests/web/fixtures/skim-clips')));
const files = fs.readdirSync(clipsDir).filter(f => /\.(mp4|mov)$/i.test(f) && !f.startsWith('._')).sort().map(f => path.join(clipsDir, f));
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-stay-')), html = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), html], {stdio: 'ignore'});

// The app's host store, in memory, kept across the reload through sessionStorage (the app's lives in its container).
const HOST = `(() => { const K = '__hostStore', get = () => { try { return JSON.parse(sessionStorage.getItem(K) || '{}'); } catch (e) { return {}; } };
  window.lumina = window.lumina || {}; window.lumina.video = Object.assign(window.lumina.video || {}, {
    storeAll: () => Promise.resolve(get()), storeSet: (k, v) => { const o = get(); if (v == null) delete o[k]; else o[k] = v; sessionStorage.setItem(K, JSON.stringify(o)); return Promise.resolve(true); } }); })();`;

const browser = await pw.chromium.launch({channel: 'chrome'});
const ctx = await browser.newContext({viewport: {width: 1440, height: 900}});
const page = await ctx.newPage();
await page.addInitScript(HOST);
// as the app has it: not the web preview, so the sample cards are on Open
await page.addInitScript(() => Object.defineProperty(window, 'luminaPreview', {configurable: true, get: () => false, set: () => {}}));
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
const wait = ms => page.waitForTimeout(ms);
const until = async (fn, ms, what, arg) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await page.evaluate(fn, arg).catch(() => false)) return Date.now();
  throw new Error('gave up waiting for ' + what);
};
const view = () => page.evaluate(() => {
  const k = JSON.parse(window.luminaSkimKeep.take() || 'null') || {}, v = window.luminaSkimView ? window.luminaSkimView() : {};
  return {step: k.step, lv: k.lv, cur: k.cur, gi: k.gi, vt: k.vt == null ? null : Math.round(k.vt * 100) / 100, rt: k.rt == null ? null : Math.round(k.rt * 100) / 100, reads: window.luminaSkimReads ? window.luminaSkimReads.n : null, strip: window.luminaSkimReads ? window.luminaSkimReads.strip || 0 : null, ...v};
});
const out = {cases: []};
let fail = 0;
try {
  await page.goto('file://' + html);
  await until(() => !!document.querySelector('[data-lumina="drop"]'), 15000, 'the Open screen');
  await page.setInputFiles('input[type=file]', clipsDir);
  await until(() => { try { const c = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(c && c.done != null); } catch (e) { return false; } }, 90000, 'the clips to be read');
  await until(() => document.querySelectorAll('[data-gi]').length > 0, 10000, 'clip tiles');
  // every clip's strip filled in (the quiet fill), so a reload has a whole strip per clip to keep
  await until(() => { const v = window.luminaSkimView(); return v.n > 0 && v.full === v.n; }, 90000, 'every strip filled in');
  await wait(1800);   // past the poster batch (1.5 s)
  const reload = async (name, setup, noFiles) => {
    await setup();
    await wait(400);
    const before = await view();
    const kept = await page.evaluate(async () => { const k = window.luminaSkimKeep; if (k.flush) await k.flush(); return k.take(); });   // as the app takes (SetsRootView.skimTake)
    await page.reload();
    await until(() => !!window.luminaSkimKeep && document.querySelector('input[type=file]'), 15000, 'the page again');
    const chooser = noFiles ? null : page.waitForEvent('filechooser');
    const t0 = Date.now();
    await page.evaluate(k => window.luminaSkimKeep.reopen(k), kept);
    if (chooser) await (await chooser).setFiles(clipsDir);
    const t1 = await until(() => window.luminaSkimKeep.state() === 'done', 10000, 'the shoot back');
    await wait(2500);   // past the first pass's end: anything that moves the view when the reading finishes has run
    const after = await view();
    const same = ['step', 'lv', 'cur', 'gi', 'vt', 'rt'].filter(k => before[k] !== after[k] && !(k.endsWith('t') && before[k] != null && after[k] != null && Math.abs(before[k] - after[k]) < 0.05));
    // a sample card's frames are drawn, not read: only real clips count their strip frames
    const ok = !same.length && before.step && after.reads === 0 && (noFiles || after.strip === 0) && t1 - t0 <= BACK_MS;
    if (!ok) fail++;
    out.cases.push({name, ok, backMs: t1 - t0, reads: after.reads, strip: after.strip, before, after, moved: same});
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(16)} back ${t1 - t0} ms · clips read again ${after.reads} · strip frames read again ${noFiles ? '–' : after.strip} · ${same.length ? 'moved: ' + same.map(k => k + ' ' + before[k] + ' → ' + after[k]).join(', ') : 'same view'}`);
  };
  await reload('sort', async () => { await page.mouse.click(2, 600); });
  await reload('viewer frame', async () => {
    await page.evaluate(() => { const t = document.querySelectorAll('[data-gi]')[1]; t && t.dispatchEvent(new MouseEvent('dblclick', {bubbles: true})); });
    await wait(600);
    await page.evaluate(() => window.luminaSkimView && window.luminaSkimView({vt: 0.4}));
  });
  // mid-Reel with a shot in it: a range marked in the Viewer (I at 0.1 s, O at 0.9 s), then the Reel at a time inside it
  await reload('reel', async () => {
    await page.evaluate(() => window.luminaSkimView({vt: 0.1})); await wait(200); await page.keyboard.press('i');
    await page.evaluate(() => window.luminaSkimView({vt: 0.9})); await wait(200); await page.keyboard.press('o'); await wait(300);
    await page.keyboard.press('Meta+3'); await wait(600); await page.evaluate(() => window.luminaSkimView({rt: 0.5}));
  });
  // a sample card (I056: the FX5 Sample Pack came back on Open): no files, the card opens again in the Viewer at its frame
  await reload('sample card', async () => {
    await page.keyboard.press('Meta+1'); await wait(400);
    await page.evaluate(() => { const b = document.querySelector('[data-lumina="card"]'); b && b.click(); }); await wait(800);
    await page.evaluate(() => { const t = document.querySelectorAll('[data-gi]')[2]; t && t.dispatchEvent(new MouseEvent('dblclick', {bubbles: true})); }); await wait(600);
    await page.evaluate(() => window.luminaSkimView({vt: 3.3}));
  }, true);
} catch (e) {
  fail++; console.log('FAIL  setup: ' + (e && e.message || e));
}
if (errors.length) { fail++; console.log('FAIL  page errors: ' + errors.slice(0, 3).join(' | ')); }
await browser.close();
if (args.includes('--json')) console.log(JSON.stringify(out));
console.log(fail ? `${fail} FAIL` : 'all ok');
process.exit(fail ? 1 : 0);
