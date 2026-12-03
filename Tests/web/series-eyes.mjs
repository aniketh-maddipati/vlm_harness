// Series and eyes (2026-12-03, pro sim #1 and #2): in a Debug app Sort opens folded — inside a row, neighbours ≤ 10 s apart that look alike to the Mac
// (lumina.near at or under 1.5 × nearLimit) are one stack, the proposed pick on top — and every photo's eyes are measured from the moment the shoot is
// read (lumina.facesFill → SetsFaces.fill), held while keys are pressed, so the pick on top is never a photo with its eyes shut.
// On the real Pick page with plumbing.js and the Node bridge: 60 photos, a series of 6 (4 s apart), a series of 4 and a fifth frame 15 s after it
// (alike, too far apart), the rest on their own.
//   node Tests/web/series-eyes.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, makeJpegs, Bridge } from './lib.mjs';
deadline('series-eyes.mjs', 240);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();

// ——— the shoot: series A (6 frames, 4 s apart), a single, series B (4 frames, 5 s apart) and B5 15 s after it, then singles 30 s apart
const jpegs = await makeJpegs(browser, 60);   // over 40: a shoot of 40 or fewer shows its stacks open (flatUpTo)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-series-')), dir = path.join(tmp, 'Party'); fs.mkdirSync(dir, { recursive: true });
const plan = []; const add = (t, g) => plan.push({ t, g });
for (let j = 0; j < 6; j++) add(15 * 3600 + j * 4, 'A');
add(15 * 3600 + 80, 'S0');
for (let j = 0; j < 4; j++) add(15 * 3600 + 140 + j * 5, 'B');
add(15 * 3600 + 170, 'B');                                  // alike to B, but 15 s after its last frame
for (let j = 0; plan.length < 60; j++) add(15 * 3600 + 230 + j * 30, 'S' + (j + 1));
const hms = t => [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(n => String(n).padStart(2, '0')).join(':');
plan.forEach((p, i) => { p.rel = 'Party/DSC' + (30001 + i) + '.ARW'; fs.writeFileSync(path.join(dir, 'DSC' + (30001 + i) + '.ARW'), tiff({ date: '2026:06:20 ' + hms(p.t), jpeg: jpegs[i] })); });
const grp = new Map(plan.map(p => [p.rel, p.g]));
const A = plan.filter(p => p.g === 'A').map(p => p.rel), B = plan.filter(p => p.g === 'B').map(p => p.rel);

async function shoot(config) {
  const bridge = new Bridge(); bridge.nearOf = (a, b) => (grp.get(a) === grp.get(b) ? 0.2 : 0.9); bridge.eyes = {}; bridge.fillRate = 0;
  const { ctx, page, errors } = await open(browser, bridge, { size: [1440, 900], config });
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, plan.length, { timeout: 60000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
  return { bridge, ctx, page, errors, t0: Date.now() };
}
const relOf = (page, id) => page.evaluate(i => { const p = __lumina.logic().data.byId[i]; return p.rel || p.path || p.file; }, id);
const folds = page => page.evaluate(() => { const l = __lumina.logic(); return Object.values(l.data.G).filter(g => g.alike).map(g => ({ gid: g.gid, rels: g.frames.map(f => f.rel || f.path || f.file), top: (g.ranked[0].rel || g.ranked[0].path || g.ranked[0].file) })); });

// ——— Debug: folded by default, eyes for every photo
{ const { bridge, ctx, page, errors, t0 } = await shoot({ debug: true });
  ok(await page.evaluate(() => window.luminaCanvas.homeFold() === true && window.luminaCanvas.current() === null), 'Debug: Sort opens at home with the fold on');
  const formed = await page.waitForFunction(() => { const G = Object.values(__lumina.logic().data.G).filter(g => g.alike); return G.length === 2 && G.some(g => g.frames.length === 6); }, null, { timeout: 15000 }).then(() => true, () => false);
  const ms = Date.now() - t0;
  let F = await folds(page);
  const fa = F.find(f => f.rels.includes(A[0])), fb = F.find(f => f.rels.includes(B[0]));
  ok(formed && fa && fa.rels.length === 6 && A.every(r => fa.rels.includes(r)), 'series A (6 frames, 4 s apart) is one stack at home', F);
  ok(fb && fb.rels.length === 4 && !fb.rels.includes(B[4]), 'series B is 4 frames; the alike frame 15 s later stays out (≤ 10 s)', F);
  ok(F.length === 2, 'nothing else folds (singles look different)', F.map(f => f.rels.length));
  ok(ms < 8000, 'the fold is there within 8 s of the read', ms);
  const nears = bridge.nears || [];
  ok(nears.every(q => Math.abs(plan.find(p => p.rel === q.a.p).t - plan.find(p => p.rel === q.b.p).t) <= 12 || grp.get(q.a.p) === grp.get(q.b.p)), 'only neighbours ≤ 12 s apart are measured ahead (and a joiner against its stack\'s first frame)', nears.length);

  // the eyes fill: asked once with every photo, from the cursor's on
  const fills = () => (bridge.fillAsks || []);
  ok(fills().length >= 1 && Array.isArray(fills()[0].items) && fills()[0].items.length === plan.length, 'the eyes fill starts with every photo of the shoot', fills().slice(0, 2).map(x => x.items && x.items.length));
  ok(fills().every((x, i) => i === 0 || !x.items), 'the fill is started once; after that the page only asks what landed', fills().filter(x => x.items).length);
  ok(await page.evaluate(() => window.luminaCanvas.eyes().running === true), 'the fill runs while the Mac has photos left');

  // keys held: the Mac's pass waits, asked at most twice a second
  const h0 = bridge.fillHolds || 0, k0 = Date.now();
  for (let i = 0; i < 8; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(90); }
  const holds = (bridge.fillHolds || 0) - h0, secs = (Date.now() - k0) / 1000;
  ok(holds >= 1 && holds <= Math.ceil(secs * 2) + 1, 'keys pressed in Sort hold the eyes pass (≤ 2 asks a second)', { holds, secs });
  ok(fills().filter(x => x.hold).every(x => x.hold === 1500), 'each hold is 1.5 s', fills().filter(x => x.hold).map(x => x.hold));

  // eyes land: the top of series A has its eyes shut, the rest open → it goes under
  const topA = (await folds(page)).find(f => f.rels.includes(A[0])).top;
  const face = e => [{ box: [0.4, 0.2, 0.2, 0.3], quality: 0.5, eyes: e }];
  for (const p of plan) bridge.eyes[p.rel] = p.g === 'A' ? face(p.rel === topA ? 0.05 : 0.31) : p.g === 'S0' ? face(0.04) : [];
  bridge.fillRate = Infinity;
  const done = await page.waitForFunction(n => { const e = window.luminaCanvas.eyes(); return e.measured === n && !e.running && e.known === n; }, plan.length, { timeout: 10000 }).then(() => true, () => false);
  const E = await page.evaluate(() => window.luminaCanvas.eyes());
  ok(done, 'every photo\'s eyes are in', E);
  ok(E.shut.length === 2, 'two photos have their eyes shut', E.shut.length);
  const moved = await page.waitForFunction(r => { const l = __lumina.logic(); const g = Object.values(l.data.G).find(g => g.alike && g.frames.some(f => (f.rel || f.path) === r)); const t = g && g.ranked[0]; return t && (t.rel || t.path) !== r; }, topA, { timeout: 8000 }).then(() => true, () => false);
  F = await folds(page); const fa2 = F.find(f => f.rels.includes(A[0]));
  ok(moved && fa2.top !== topA, 'the pick on top of series A is no longer the frame with its eyes shut', { topA, now: fa2 && fa2.top });
  ok(await page.evaluate(r => { const l = __lumina.logic(); const g = Object.values(l.data.G).find(g => g.alike && g.frames.some(f => (f.rel || f.path) === r)); return (g.ranked[g.ranked.length - 1].rel || g.ranked[g.ranked.length - 1].path) === r; }, topA), 'the frame with its eyes shut ranks last');
  await page.waitForFunction(() => [...document.querySelectorAll('[data-row] [data-tile] [data-lumina="tile-chips"]')].some(n => /eyes open · 1 shut/.test(n.textContent)), null, { timeout: 4000 }).catch(() => {});
  const chips = await page.evaluate(() => [...document.querySelectorAll('[data-row] [data-tile]')].map(n => ({ id: n.dataset.tile, chips: [...n.querySelectorAll('[data-lumina="tile-chips"] div, [data-lumina="tile-chips"] span')].map(c => c.textContent.trim()).filter(Boolean) })).filter(t => t.chips.length));
  ok(chips.some(t => t.chips.some(c => c === 'eyes open · 1 shut')), 'series A\'s tile says its pick has its eyes open and one frame has them shut', chips);
  ok(chips.some(t => t.chips.some(c => c === 'eyes shut')), 'a single with its eyes shut says so', chips);
  const foot = await page.evaluate(() => document.body.innerText);
  ok(/eyes 60 in [\d.]+ s · \d+\/s/.test(foot), 'Sort\'s footer says the eyes pass is done and its pace (Debug)', (foot.match(/eyes[^\n]{0,40}/) || [''])[0]);
  if (shots) await page.screenshot({ path: path.join(shots, 'series-eyes.png') });

  // a step on the canvas leaves home: the fold is that step's to say; home again folds again
  await page.evaluate(() => window.luminaCanvas.arrange({ groupBy: 'day' })); await page.waitForTimeout(500);
  ok(await page.evaluate(() => Object.values(__lumina.logic().data.G).filter(g => g.alike).length === 0), 'a canvas step (rows by day) shows the photos unfolded');
  await page.evaluate(() => window.luminaCanvas.reset()); await page.waitForTimeout(500);
  ok((await folds(page)).length === 2, 'home folds them again at once (the pairs are kept)');
  // the large view walks a folded series frame by frame and goes on to the next photo: none skipped (an open stack's frames sit after its cover's line)
  await page.evaluate(r => { const l = __lumina.logic(); const f = Object.values(l.data.byId).find(p => (p.rel || p.path) === r); l.setState({ cur: f.id, open: null }); }, A[0]);
  await page.waitForTimeout(200); await page.keyboard.press('Space'); await page.waitForTimeout(400);
  const walk = [];
  for (let i = 0; i < 12; i++) { const r = await page.evaluate(() => { const l = __lumina.logic(), f = l.data.byId[l.state.cur]; return f.rel || f.path; }); if (walk[walk.length - 1] !== r) walk.push(r); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150); }
  const want = plan.map(p => p.rel).slice(0, walk.length);
  ok(walk.length >= 10 && walk.every((r, i) => r === want[i]), 'Right in the large view walks every photo in time order through the folded series', walk.map(r => r.slice(-9)));
  await page.keyboard.press('Space'); await page.waitForTimeout(300);
  ok(!errors.length, 'no page errors (Debug)', errors);
  await ctx.close(); }

// ——— Release (debug off): no fold, no eyes pass
{ const { bridge, ctx, page, errors } = await shoot({ debug: false });
  await page.waitForTimeout(2500);
  ok(await page.evaluate(() => Object.values(__lumina.logic().data.G).filter(g => g.alike).length === 0), 'Release: Sort is as it was, nothing folded');
  ok(!(bridge.fillAsks || []).length, 'Release: no eyes pass is asked for', (bridge.fillAsks || []).length);
  ok(!/eyes \d/.test(await page.evaluate(() => document.body.innerText)), 'Release: the footer says nothing of eyes');
  ok(!(bridge.nears || []).length, 'Release: nothing is measured ahead', (bridge.nears || []).length);
  ok(!errors.length, 'no page errors (Release)', errors);
  await ctx.close(); }

await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAIL` : '\nall ok'); process.exit(fails.length ? 1 : 0);
