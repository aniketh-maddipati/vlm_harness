// The speed bar (pros judge Lumina against Photo Mechanic): headless Chromium, the real page with
// plumbing.js and the Node bridge, timed the way probe.js times it on the Mac (__probe.keyLatency,
// framesStart / tilesStart, scrollFrames). Reported, not gated. Per shoot size:
//   open → first rows, first thumbnail, screen full, read done
//   key → next photo drawn: grid (→, ↓ next row, ⏎ keep → next burst), large view (→, ⏎), Z → 100 %
//   scroll: frame p50 / p95 / max and blank tiles at two tile sizes
//   memory: JS heap and the renderer's RSS once read, and after the scroll
// With --profile, a CPU profile of the slowest key path (top self time per function) is written too.
//
//   node Tests/web/speed.mjs [--src <folder of ARWs>] [--sizes 400,2000,5000] [--out <dir>] [--profile] [--config '{"debug":true}']
//
// --src (default ~/LuminaEvidence/fixtures/scale/folder-5000): the first N files are linked into
// <out>/shoot-N, so one set of files serves every size. Not the Mac pipeline: there is no native
// /media/thumb here (plumbing makes the tile in the page), so read and blank-tile numbers are the
// page's worst case; key latency and layout cost are the page's own. Mac: Scripts/probe.sh scenarios speed-keys.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import { pw, Bridge, open, deadline, ROOT } from './lib.mjs';

deadline('speed.mjs', 3000);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SRC = path.resolve(arg('--src', path.join(os.homedir(), 'LuminaEvidence/fixtures/scale/folder-5000')));
const SIZES = arg('--sizes', '400,2000,5000').split(',').map(Number);
const OUT = path.resolve(arg('--out', path.join(os.homedir(), 'LuminaEvidence/speed', new Date().toISOString().slice(0, 10), 'chromium')));
const PROFILE = process.argv.includes('--profile');
// --config '{"debug":true}': the app's config for the page (Debug: Sort folded at home, every photo's eyes in the background)
const CONFIG = arg('--config', null) ? JSON.parse(arg('--config')) : null;
fs.mkdirSync(OUT, { recursive: true });
const PROBE = fs.readFileSync(path.join(ROOT, 'Tools/LuminaProbe/Sources/LuminaProbe/probe.js'), 'utf8');
const files = fs.readdirSync(SRC).filter(f => /\.arw$/i.test(f) && !f.startsWith('.')).sort();

const shootOf = n => {
  const d = path.join(OUT, 'shoot-' + n);
  if (!fs.existsSync(d) || fs.readdirSync(d).length !== n) {
    fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true });
    for (const f of files.slice(0, n)) fs.symlinkSync(path.join(SRC, f), path.join(d, f));
  }
  return d;
};
const rssMB = pid => {   // the browser and every process under it (renderer, GPU)
  const rows = execSync('ps -A -o pid=,ppid=,rss=,comm=').toString().trim().split('\n').map(l => l.trim().split(/\s+/));
  const kids = new Map(); for (const [p, pp] of rows) { if (!kids.has(pp)) kids.set(pp, []); kids.get(pp).push(p); }
  const all = new Set([String(pid)]), q = [String(pid)]; while (q.length) for (const c of kids.get(q.pop()) || []) if (!all.has(c)) { all.add(c); q.push(c); }
  let tot = 0, ren = 0; for (const [p, , rss, ...c] of rows) if (all.has(p) && p !== String(pid)) { tot += +rss; if (/Renderer|chrome-headless-shell|chromium/i.test(c.join(' ')) && +rss > ren) ren = Math.max(ren, +rss); }
  return { totalMB: Math.round(tot / 1024), rendererMB: Math.round(ren / 1024) };
};
const load = () => os.loadavg().map(x => +x.toFixed(1));

const READ = `(() => { const R = window.__rs = { t0: performance.now(), at: {} }; const mark = (k, t) => { if (R.at[k] == null) R.at[k] = +(t - R.t0).toFixed(1); };
  R.timer = setInterval(() => { const l = __probe.logic(), t = performance.now(); if (!l) return; const rl = l.state.realLoad;
    if (rl) mark('reading', t);
    if (l.real && l.real.length && l.state.view === 'cull') { mark('shown', t); const el = document.querySelector('[data-screen-label="1 Cull"]');
      if (el && (R.at.firstThumb == null || R.at.screenFull == null)) { const vr = el.getBoundingClientRect(); let ready = 0, wait = 0;
        for (const im of el.querySelectorAll('img')) { const r = im.getBoundingClientRect(); if (r.bottom < vr.top || r.top > vr.bottom || r.width < 8) continue;
          if (im.complete && im.naturalWidth > 0 && parseFloat(getComputedStyle(im).opacity) > 0.99) ready++; else wait++; }
        if (ready) mark('firstThumb', t); if (ready >= 6 && !wait) mark('screenFull', t); } }
    if (R.at.reading != null && !rl && l.state.realInfo) { mark('finished', t); clearInterval(R.timer); } }, 16); return true; })()`;

const rows = [];
const browser = await pw.chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const bpid = process.pid;   // Chromium runs under this node process
for (const n of SIZES) {
  if (files.length < n) { console.log(`skip ${n}: ${SRC} has ${files.length}`); continue; }
  const dir = shootOf(n), bridge = new Bridge();
  const { ctx, page, errors } = await open(browser, bridge, { size: [1440, 900], config: CONFIG });
  // a returning user, as the probe starts: no first-run tour (it takes every key) and no landing
  await page.evaluate(() => { localStorage.setItem('lumina-v4-toured', '1'); localStorage.setItem('lumina-land-off', '1'); });
  await page.reload(); await page.waitForFunction(() => window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed, null, { timeout: 30000 });
  await page.addScriptTag({ content: PROBE });
  const row = { n, load0: load() };
  // ——— open → first rows, first thumbnail, screen full, read done
  await page.evaluate(READ);
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => window.__rs.at.finished != null, null, { timeout: 2400_000, polling: 250 });
  row.open = await page.evaluate(() => window.__rs.at);
  await page.waitForTimeout(1500);
  const mem = async tag => { const h = await page.evaluate(() => { if (window.gc) gc(); return performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null; }); row['mem' + tag] = { heapMB: h, ...(bpid ? rssMB(bpid) : {}) }; };
  await mem('Read');
  const go = async (o, prep) => { if (prep) { await page.evaluate(prep); await page.waitForTimeout(800); } return page.evaluate(o => __probe.keyLatency(o), o); };
  const home = `(() => { const l = __probe.logic(); l.setState({ large: false, zoom: false, open: null, cur: (C => C[Math.floor(C.length / 3)].id)(l.layout().cells) }); requestAnimationFrame(() => l.follow && l.follow(true)); return true; })()`;
  // ——— keys (each press waited out; the shoot's middle, so no edge effects)
  const prof = PROFILE && n === SIZES[SIZES.length - 1] ? await ctx.newCDPSession(page) : null;
  row.keys = {};
  row.keys.gridRight = await go({ key: 'ArrowRight', n: 30, at: 'grid' }, home);
  row.keys.gridDown = await go({ key: 'ArrowDown', n: 15, at: 'grid', gapMs: 400 }, home);
  row.keys.gridEnter = await go({ key: 'Enter', n: 20, at: 'grid' }, home);
  row.keys.zoomFromGrid = await go({ key: 'z', code: 'KeyZ', n: 10, at: 'zoom', hold: true, after: ['ArrowRight'], gapMs: 400 }, home);
  await page.evaluate(home); await page.waitForTimeout(600);
  await page.evaluate(() => { dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true })); dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true })); });
  await page.waitForTimeout(800);
  if (prof) { await prof.send('Profiler.enable'); await prof.send('Profiler.setSamplingInterval', { interval: 200 }); await prof.send('Profiler.start'); }
  row.keys.largeRight = await go({ key: 'ArrowRight', n: 30, at: 'large' });
  if (prof) { const { profile } = await prof.send('Profiler.stop'); fs.writeFileSync(path.join(OUT, `large-right-${n}.cpuprofile`), JSON.stringify(profile)); row.profile = topSelf(profile); }
  row.keys.largeEnter = await go({ key: 'Enter', n: 20, at: 'large' });
  row.keys.zoomInLarge = await go({ key: 'z', code: 'KeyZ', n: 10, at: 'zoom', hold: true, after: ['ArrowRight'], gapMs: 400 });
  await page.evaluate(() => { const l = __probe.logic(); l.setState({ large: false, zoom: false }); return true; });
  await page.waitForTimeout(800);
  // ——— scroll (the probe's passes: 120 frames at 60 and 150 CSS px per frame, two tile sizes)
  row.scroll = [];
  for (const tsz of [1, 2]) for (const dy of [60, 150]) {
    await page.evaluate(tsz => { const l = __probe.logic(); l.setState({ tsz }); document.querySelector('[data-screen-label="1 Cull"]').scrollTop = 0; return true; }, tsz);
    await page.waitForTimeout(1500);
    await page.evaluate(() => { __probe.framesStart(); __probe.tilesStart(); });
    await page.evaluate(dy => __probe.scrollFrames(120, dy), dy);
    const f = await page.evaluate(() => __probe.framesStop()), t = await page.evaluate(() => __probe.tilesStop());
    row.scroll.push({ tsz, dy, tile: t.tile, p50: +f.p50.toFixed(1), p95: +f.p95.toFixed(1), max: +f.max.toFixed(1), over33: f.over33, blankPct: t.blankPct, blankFramesPct: t.blankFramesPct, worstBlankPct: t.worstBlankPct });
  }
  await mem('Scroll');
  row.load1 = load(); row.errors = errors.slice(0, 5);
  rows.push(row);
  const k = row.keys, s = x => `${x.full.p50}/${x.full.p95}/${x.full.max}`;
  console.log(`${n}: open rows ${(row.open.shown / 1000).toFixed(2)} s · thumb ${(row.open.firstThumb / 1000).toFixed(2)} s · done ${(row.open.finished / 1000).toFixed(1)} s`
    + ` | grid → ${s(k.gridRight)} ↓ ${s(k.gridDown)} ⏎ ${s(k.gridEnter)} | large → ${s(k.largeRight)} ⏎ ${s(k.largeEnter)} | Z grid ${s(k.zoomFromGrid)} large ${s(k.zoomInLarge)}`
    + ` | scroll p95 ${row.scroll.map(x => x.p95).join('/')} blank ${row.scroll.map(x => x.blankPct).join('/')} % | heap ${row.memScroll.heapMB} MB rss ${row.memScroll.totalMB} MB | load ${row.load0[0]}→${row.load1[0]}`);
  fs.writeFileSync(path.join(OUT, 'speed.json'), JSON.stringify(rows, null, 1));
  await ctx.close();
}
await browser.close();
console.log('evidence: ' + OUT);

function topSelf(p) {   // self time per function name+url, top 15
  const byId = new Map(p.nodes.map(x => [x.id, x])), self = new Map(), dt = p.timeDeltas || [];
  p.samples.forEach((id, i) => { const nd = byId.get(id), c = nd.callFrame, k = `${c.functionName || '(anon)'} ${path.basename(c.url || '')}:${c.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); });
  const tot = [...self.values()].reduce((a, b) => a + b, 0);
  return [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => ({ fn: k, ms: Math.round(v / 1000), pct: +(100 * v / tot).toFixed(1) }));
}
