// The ask line's typing speed (2026-12-02, the owner: "the line must feel faster"): keystroke → paint, measured in the page.
//   A 120-photo shoot on three days with index tags and a stub matcher; three phrases typed a key at a time.
//   work: the input event's own time (askType → the React commit, a microtask later); paint: the same to the next frame.
//   Gate: paint p95 ≤ one 60 Hz frame, 16.7 ms (LUMINA_ASK_P95; paint is measured to the next animation frame, so it lands on the
//   frame boundary: 16.1 ms is the same frame, not a slow key; work p95 is 4–6 ms). Also: how long after the last key the count (ask-say) and the ghost arrive.
//   node Tests/web/ask-speed.mjs [--json out.json]   (LUMINA_ASK_N: photos in the shoot, 120)
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-speed.mjs', 300);
const fails = [], P95 = +(process.env.LUMINA_ASK_P95 || 16.7), jsonAt = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-asks-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const N = +(process.env.LUMINA_ASK_N || 120), TAGS = ['cityscape', 'night sky', 'automobile', 'boat', 'tower', 'people', 'sky', 'river', 'scooter', 'bicycle', 'statue', 'food'];
const jp = await makeJpegs(browser, 12), names = [];
for (let i = 0; i < N; i++) { const d = 1 + Math.floor(i / 40), h = 8 + Math.floor((i % 40) / 4), m = (i * 7) % 60; const nm = 'DSC0' + (1001 + i) + '.ARW'; names.push(nm);
  fs.writeFileSync(path.join(dir, nm), tiff({ date: `2026:09:0${d} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`, jpeg: jp[i % 12], model: i % 3 ? 'ILCE-7M4' : 'ILCE-7RM5' })); }
const bridge = new Bridge(); bridge.tags = Object.fromEntries(names.map((nm, i) => ['Shoot/' + nm, { labels: [TAGS[i % TAGS.length], TAGS[(i * 5) % TAGS.length]], faces: i % 4 === 0 ? 1 : 0, text: i % 9 === 0 ? ['BUND'] : [] }]));
bridge.askModel = m => ({ steps: [], cant: [m.user] });
const { page, errors } = await open(browser, bridge, { ask: true });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 90000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
await page.waitForFunction(() => __lumina.logic().askItems().filter(it => (it.tags || []).length).length >= 100, null, { timeout: 60000 }); await page.waitForTimeout(300);
await page.evaluate(names => { const S = { bund: names.filter((_, i) => i % 3 === 0), night: names.filter((_, i) => i % 2 === 0), boats: names.filter((_, i) => i % 7 === 0), automobile: names.filter((_, i) => i % 5 === 0), scooter: names.filter((_, i) => i % 11 === 0) };
  window.lumina.match = o => { const f = (S[o.content.toLowerCase()] || []).map(x => 'Shoot/' + x); return new Promise(r => setTimeout(() => r({ scores: Object.fromEntries(f.map(x => [x, 0.5])), cut: 0.05, best: 0.5, found: f.length > 0, sure: [], kept: f.length, keep: f, unsure: [] }), 30)); };
  window.lumina.matchIndex = () => Promise.resolve({ indexed: names.length, total: names.length, running: false, model: 'stub' }); }, names);
// the probe: every askType's own time and its frame, kept in the page
await page.evaluate(() => { const l = __lumina.logic(), orig = l.askType.bind(l); window.__ks = []; l.askType = (q, hi) => { const t0 = performance.now(), r = { q, work: null, paint: null }; window.__ks.push(r); orig(q, hi); queueMicrotask(() => { r.work = performance.now() - t0; }); requestAnimationFrame(() => { r.paint = performance.now() - t0; }); }; });
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 150) => { await page.keyboard.press(k); await wait(ms); };
const say = () => L(() => (document.querySelector('[data-lumina=ask-say]') || {}).textContent || '');
// arrival: polled every 10 ms after the last key, the first moment the count or the ghost shows
const arrive = () => L(() => new Promise(res => { const t0 = performance.now(), out = { count: null, ghost: null }; const tick = () => { const s = (document.querySelector('[data-lumina=ask-say]') || {}).textContent || '', g = [...document.querySelectorAll('[data-lumina=ask-ghost] > span')].pop(); if (out.count == null && /\d+ photos?/.test(s)) out.count = performance.now() - t0; if (out.ghost == null && g && g.textContent) out.ghost = performance.now() - t0; if ((out.count != null && out.ghost != null) || performance.now() - t0 > 1500) return res(out); setTimeout(tick, 10); }; tick(); }));
const phrases = ['the bund at night', 'day 1 sharpest keep', 'show automobile, or scooter'];
await key('Slash', 300); await page.keyboard.type('x'); await key('Backspace', 1200); await key('Escape', 300);   // matchIndex read once, the index warm
const rows = [];
for (const ph of phrases) { await key('Slash', 300); await L(() => { window.__ks.length = 0; });
  for (const ch of ph) { await page.keyboard.type(ch); await wait(40); }
  const a = await arrive(); await wait(600); const ks = await L(() => window.__ks.slice()); const s = await say();
  rows.push({ phrase: ph, keys: ks, arrive: a, say: s }); await key('Escape', 250); await key('Escape', 300); }
const pct = (xs, p) => { const a = xs.filter(x => x != null).sort((x, y) => x - y); return a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(p * a.length))] * 10) / 10 : null; };
const all = rows.flatMap(r => r.keys), work = all.map(k => k.work), paint = all.map(k => k.paint);
console.log(`${N} photos · keys ${all.length} · work p50 ${pct(work, 0.5)} ms p95 ${pct(work, 0.95)} ms max ${pct(work, 1)} ms · paint p50 ${pct(paint, 0.5)} ms p95 ${pct(paint, 0.95)} ms max ${pct(paint, 1)} ms`);
for (const r of rows) console.log(`  “${r.phrase}”: work p95 ${pct(r.keys.map(k => k.work), 0.95)} ms · paint p95 ${pct(r.keys.map(k => k.paint), 0.95)} ms · count after ${r.arrive.count == null ? '—' : Math.round(r.arrive.count) + ' ms'} · ghost after ${r.arrive.ghost == null ? '—' : Math.round(r.arrive.ghost) + ' ms'} · says “${r.say}”`);
ok(pct(paint, 0.95) <= P95, `keystroke → paint p95 ≤ ${P95} ms`, pct(paint, 0.95));
ok(rows.every(r => r.arrive.count != null && r.arrive.count <= 1200), 'the count arrives after the line rests', rows.map(r => r.arrive.count));
ok(!errors.length, 'no page errors', errors);
if (jsonAt) fs.writeFileSync(jsonAt, JSON.stringify({ at: new Date().toISOString(), keys: all.length, work: { p50: pct(work, 0.5), p95: pct(work, 0.95), max: pct(work, 1) }, paint: { p50: pct(paint, 0.5), p95: pct(paint, 0.95), max: pct(paint, 1) }, rows: rows.map(r => ({ phrase: r.phrase, arrive: r.arrive, say: r.say })) }, null, 1));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? '\n' + fails.length + ' failed' : '\nall ok'); process.exit(fails.length ? 1 : 0);
