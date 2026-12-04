// Groups are stable for a shoot (2026-12-03, the owner's group walk: look at a group, pick, sweep). In a Debug app the home fold is worked out until
// every pair it needs is measured and only then shown, once; a pair or a face landing late may change a stack's pick, never split or merge a group.
// Same photos, same distances: the same group ids on every open, and the burst pass (V) walks the bursts and the series (each labelled as what it is) in the same order. On the real Pick page with plumbing.js and the Node bridge (lumina.near answers
// 40 ms apart, the eyes pass lands 6 photos at a time, some eyes shut): sampled every 100 ms from open to rest, then reloaded 3 times.
//   node Tests/web/group-stable.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, makeJpegs, Bridge } from './lib.mjs';
deadline('group-stable.mjs', 300);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 600) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 60, jpegs = await makeJpegs(browser, N);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-gstable-')), dir = path.join(tmp, 'Walk'); fs.mkdirSync(dir, { recursive: true });
const hms = t => [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(n => String(n).padStart(2, '0')).join(':');
// series A (6, 4 s apart), a burst of 3 (1 s apart, one picture), series B (4, 5 s apart) + B5 15 s later, series C (3, 6 s apart), the rest 30 s apart
const plan = []; const add = (t, g, j) => plan.push({ t, g, j });
for (let k = 0; k < 6; k++) add(10 * 3600 + k * 4, 'A');
for (let k = 0; k < 3; k++) add(10 * 3600 + 60 + k, 'K', 'K');
for (let k = 0; k < 4; k++) add(10 * 3600 + 140 + k * 5, 'B');
add(10 * 3600 + 170, 'B');
for (let k = 0; k < 3; k++) add(10 * 3600 + 260 + k * 6, 'C');
for (let k = 0; plan.length < N; k++) add(10 * 3600 + 400 + k * 30, 'S' + k);
const rels = plan.map((p, i) => { const name = 'DSC' + (60001 + i) + '.ARW'; fs.writeFileSync(path.join(dir, name), tiff({ date: '2026:06:23 ' + hms(p.t), jpeg: jpegs[p.j === 'K' ? 0 : i] })); return 'Walk/' + name; });
const grp = new Map(plan.map((p, i) => [rels[i], p.g]));
const face = e => [{ box: [0.4, 0.3, 0.12, 0.16], eyes: e, quality: 0.5, roll: 0, yaw: 0 }];
const eyes = {}; rels.forEach((r, i) => { if (i % 3 === 0) eyes[r] = face(i % 2 ? 0.05 : 0.3); });   // a third of the photos have a face, half of those eyes shut

// every group the user can see: alike folds and the core's stacks, as gid:frames (ids are the core's f<n>, by time)
const sig = page => page.evaluate(() => { const d = __lumina.logic().data; return Object.values(d.G).filter(g => g.frames.length > 1).map(g => g.gid + ':' + g.frames.map(f => f.id).join(',')).sort().join(' '); });
const alikeN = page => page.evaluate(() => Object.values(__lumina.logic().data.G).filter(g => g.alike).length);
async function openOnce(i) {
  const bridge = new Bridge(); bridge.nearOf = (a, b) => (grp.get(a) === grp.get(b) ? 0.2 : 0.9); bridge.slowOps = { near: 40 }; bridge.eyes = eyes; bridge.fillRate = 6;
  const { ctx, page, errors } = await open(browser, bridge, { size: [1440, 900], config: { debug: true } });
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
  const seen = [], t0 = Date.now(); let last = null, settledAt = null;
  // from open to rest: the fold settled, the eyes pass done, 3 s more
  for (;;) { const s = await sig(page), a = await alikeN(page); if (s !== last) { seen.push({ ms: Date.now() - t0, alike: a, s }); last = s; }
    const st = await page.evaluate(() => { const l = __lumina.logic(), C = l._cvC, e = window.luminaCanvas && window.luminaCanvas.eyes(); return { fz: !!(C && C.fz), eyes: !!e && e.total > 0 && !e.running }; });
    if (st.fz && settledAt == null) settledAt = Date.now() - t0;
    if (st.fz && st.eyes && Date.now() - t0 > (settledAt || 0) + 3000) break; if (Date.now() - t0 > 40000) break; await page.waitForTimeout(100); }
  // the burst pass (V) walks bursts and the fold's look-alike series, each labelled as what it is, in the same order on every open
  const walk = [], r = await page.evaluate(() => window.luminaCanvas.do({ op: 'bursts' }));
  if (r && r.ok) for (let k = 0; k < 20; k++) { const b = await page.evaluate(() => { const b = window.luminaCanvas.burstsNow(), h = document.querySelector('[data-lumina="bg-burst"]'); return b && { gid: b.gid, word: b.word, n: b.n, i: b.i, head: h ? h.textContent : null, frames: b.frames }; });
    if (!b) break; walk.push(b); if (b.i >= b.n - 1) break; await page.evaluate(() => window.luminaCanvas.do({ op: 'burstGo', v: 1 })); await page.waitForTimeout(80); }
  const res = { seen, settledAt, final: last, alike: await alikeN(page), nears: (bridge.nears || []).length, errors: errors.slice(), walk };
  await ctx.close(); return res;
}
const runs = [];
for (let i = 0; i < 4; i++) runs.push(await openOnce(i));
const r0 = runs[0];
console.log('open 1: fold settled at ' + r0.settledAt + ' ms after the read, ' + r0.nears + ' pairs measured, ' + r0.alike + ' alike stacks; group states seen: ' + r0.seen.map(x => x.ms + ' ms ' + x.alike + ' alike').join(' → '));
ok(r0.settledAt != null, 'the home fold settles');
ok(r0.alike === 3 && /a?f0:f0,f1,f2,f3,f4,f5/.test(r0.final), 'the settled fold: A (6), B (4; B5 15 s later stays out) and C (3) folded, the burst its own stack', r0.final);
ok(r0.seen.length <= 2 && (r0.seen.length === 1 || r0.seen[0].alike === 0), 'from open to rest the groups change at most once: unfolded, then the settled fold (never a partial fold)', r0.seen.map(x => x.alike));
ok(runs.every(r => r.seen.length <= 2), 'every open: at most one regroup, when the fold settles', runs.map(r => r.seen.length));
ok(runs.slice(1).every(r => r.final === r0.final), 'reloaded 3 times: the same group ids and members every time', runs.map(r => r.final.slice(0, 160)));
const w0 = r0.walk, words = w0.map(b => b.word + ':' + b.frames).join(' ');
console.log('burst pass, open 1: ' + w0.map(b => b.head).join(' → '));
ok(w0.length === 4 && w0.filter(b => b.word === 'series').length === 3 && w0.filter(b => b.word === 'burst').length === 1, 'the burst pass walks the burst and the 3 look-alike series', words);
ok(w0.every(b => b.head === b.word + ' ' + (b.i + 1) + ' / ' + b.n), 'each says which it is: "burst 1 / 4", "series 2 / 4"', w0.map(b => b.head));
ok(w0.some(b => b.word === 'burst' && b.frames === 3), 'the true burst (1 s apart) stays a burst', words);
ok(runs.slice(1).every(r => r.walk.map(b => b.gid + b.word).join() === w0.map(b => b.gid + b.word).join()), 'the pass walks them in the same order on every open', runs.map(r => r.walk.map(b => b.gid).join()));
ok(runs.every(r => !r.errors.length), 'no page errors', runs.flatMap(r => r.errors));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAIL` : '\nall ok'); process.exit(fails.length ? 1 : 0);
