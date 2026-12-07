// People by age on Pick's ask line (Debug builds; owner 2026-12-03, "aunts and uncles" on a wedding: "show the confident ones and less confident ones below
// but no hiding"). lumina.ages → each face's age from the vision model on the Mac (SetsAskAges); LuminaAsk.cohort reads them against the shoot's own young
// cohort; the canvas rearranges in tiers (luminaCanvas.arrange groupBy tier): sure on top, maybe below, every other photo after in its time row.
//   - the words parse to cohorts (aunts and uncles, elders, older relatives, grandparents, the kids, younger folks …), never "not a word it knows";
//   - cohort maths: relative to the shoot (a young cohort at 34 to the model, an older one past the 2-means split), tiers keep every id;
//   - while the Mac is still reading ages the line says so and the canvas stays; the ask runs by itself once they are in;
//   - tiers order: the sure row first, the maybe row second, then the rest in time order; nothing hidden (every photo in the layout);
//   - one ⌘Z puts the canvas back; esc clears it; a cohort with nobody in it says so and leaves the canvas alone.
//   node Tests/web/people-age.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path'; import { createRequire } from 'module';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('people-age.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 600) : '')); if (!c) fails.push(m); };
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

// ——— 1. the words and the maths, without a page
const A = createRequire(import.meta.url)(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../design/handoff/lumina-cull/lumina-ask.js'));
const ctx0 = A.context([{ id: 1, kind: 'photo', date: 1 }]);
const words = { 'aunts and uncles': 'older', 'show me the aunts': 'older', 'elders': 'older', 'older relatives': 'older', 'uncles': 'older', 'grandparents': 'senior', 'grandma': 'senior',
  'the kids': 'child', 'children': 'child', 'younger folks': 'young', 'young people': 'young' };
for (const [q, v] of Object.entries(words)) { const P = A.parse(q, ctx0).st; ok(P.unknown.length === 0 && P.scope.length === 1 && P.scope[0].k === 'age' && P.scope[0].v === v, `"${q}" reads as ${v}`, P); }
// mehendi as the model saw it (Tools/peopleage: 188 faces): the bride at 34 (162 faces 26–42), older relatives 42–58, a garlanded portrait 75 / 85
const M = []; const add = (n, age, sure = 0.9) => { for (let i = 0; i < n; i++) M.push({ id: 'p' + M.length, age, sure }); };
add(30, 32); add(68, 34); add(48, 35); add(10, 36); add(4, 37); add(3, 38); add(1, 39); add(8, 42); add(2, 45); add(4, 48); add(1, 51); add(4, 52); add(3, 58); add(1, 75); add(1, 85);
const co = A.cohort(M), cnt = (k, t) => Object.values(co.tiers[k]).filter(x => x === t).length;
ok(co && co.young.median === 34 && co.twoCohorts && co.split > 42 && co.split < 48, 'cohort: young median 34, two cohorts, the split between them', co && { y: co.young, s: co.split });
ok(cnt('older', 1) === 14 && cnt('older', 2) === 11, 'older relatives: 14 sure (every face past the split), 11 maybe (39–42)', [cnt('older', 1), cnt('older', 2)]);
ok(cnt('senior', 1) === 2 && cnt('senior', 2) === 3 && cnt('child', 1) + cnt('child', 2) === 0, 'grandparents: the two faces at 75 / 85 sure, the three at 58 maybe; no kids in a shoot without any', [cnt('senior', 1), cnt('child', 1)]);
ok(A.cohort([{ id: 1, age: 30 }, { id: 2, age: 31 }, { id: 3, age: 32 }]) === null, 'under 4 faces: no cohort, no guess');
{ const flat = A.cohort([30, 31, 32, 33, 33, 34, 35, 36].map((age, i) => ({ id: i, age }))); ok(flat && !flat.twoCohorts && Object.keys(flat.tiers.older).length === 0, 'one cohort only: nobody is called older', flat && flat.tiers.older); }
{ const unsure = A.cohort(M.map((f, i) => i === M.length - 1 ? { ...f, sure: 0.3 } : f)); ok(unsure.tiers.senior[M[M.length - 1].id] === 2, 'a face the model was unsure of is at most maybe'); }
{ const T = A.cohortTiers(co, 'older', M.map(f => f.id)); ok(T.sure.length + T.maybe.length + T.rest.length === M.length && T.sure.length === 14, 'cohortTiers keeps every id: sure, maybe, rest', [T.sure.length, T.maybe.length, T.rest.length]); }

// ——— 2. the page: 24 photos in three time rows; ages as the Mac would give them
const browser = await pw.chromium.launch();
const N = 24, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-age-')), dir = path.join(tmp, 'Mehendi'); fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (8001 + i) + '.ARW'), rel = i => 'Mehendi/' + names[i];
const clock = i => '15:' + String((i < 8 ? 0 : i < 16 ? 20 : 40) + (i % 8)).padStart(2, '0') + ':00';
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:28 ' + clock(i), jpeg: j })));
const SURE = [3, 7, 11, 15], MAYBE = [5, 9], SENIOR = 20, NONE = [22, 23], box = [0.4, 0.2, 0.1, 0.15];
const bridge = new Bridge(); bridge.tags = {}; bridge.ages = {};
for (let i = 0; i < N; i++) { bridge.tags[rel(i)] = { labels: ['people'], faces: NONE.includes(i) ? 0 : 1, text: [] };
  bridge.ages[rel(i)] = NONE.includes(i) ? [] : [{ box, age: 34 + (i % 3) - 1, sure: 0.9 }].concat(SURE.includes(i) ? [{ box, age: 52, sure: 0.9 }] : MAYBE.includes(i) ? [{ box, age: 40, sure: 0.8 }] : i === SENIOR ? [{ box, age: 80, sure: 0.9 }] : []); }
// a few more young faces, so the young cohort is the shoot's own
bridge.ages[rel(0)].push({ box, age: 33, sure: 0.9 }, { box, age: 35, sure: 0.9 });
bridge.agesHeld = 10;
const { page, errors } = await open(browser, bridge, { ask: true, query: 'debug', size: [1600, 1000] });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(800);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 250) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 12 }); await wait(400); };
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const idOf = await L(() => { const l = __lumina.logic(), o = {}; l.data.order.forEach(id => { o[l.data.byId[id].path] = id; }); return o; });
const ID = i => idOf[rel(i)];
const view = () => L(() => { const l = __lumina.logic(), Lo = l.layout(), s = l.state, cur = window.luminaCanvas.current ? window.luminaCanvas.current() : null;
  return { rows: (() => { const R = Lo.rows.filter(r => !r.bar), dv = {}; document.querySelectorAll('[data-lumina="band-divider"]').forEach(e => { dv[e.getAttribute('data-band')] = e.textContent.trim(); }); if (!(cur && cur.bands)) return R.map(r => ({ label: r.r.m.time, ids: r.r.ids.slice(), hide: !!r.hide })); const out = []; cur.bands.forEach((b, k) => { const in_k = R.filter(r => r.r.m.band === k); if (b.rest) in_k.forEach(r => out.push({ label: r.r.m.time, ids: r.r.ids.slice(), hide: !!r.hide })); else out.push({ label: dv[k] || b.name, ids: in_k.flatMap(r => r.r.ids), hide: in_k.some(r => r.hide) }); }); return out; })(), cells: Lo.cells.length, askCv: s.askCv || 0, groupBy: cur && (cur.bands ? 'tier' : cur.groupBy) || null, /* tiers are the canvas's bands (hot/dev 8f353fdf): one row per named band, labelled by its divider; then the rest's own time rows */
    why: s.ask ? s.ask.why || '' : '', report: s.ask && s.ask.done ? s.ask.done.report : '' }; });
const home = await view();
ok(await L(() => typeof window.lumina.ages === 'function'), 'plumbing offers lumina.ages (Debug)');
ok(home.cells === N && home.rows.length === 3, 'home: 24 photos in three time rows', [home.cells, home.rows.map(r => r.label)]);

// while the Mac is still reading: the line says so, the canvas stays as it was
await key('Slash', 300); await type('aunts and uncles');
ok((bridge.agesAsks || []).some(m => m.fill !== false && m.items.length === N), 'typing an age word asks the Mac to read every photo\'s faces (fill)', (bridge.agesAsks || []).map(m => [m.fill, m.items.length]));
await key('Enter', 600); let v = await view();
ok(/reading ages · \d+ \/ 24/.test(v.why) && v.askCv === 0 && v.groupBy === null, 'ages not all in: "reading ages · k / 24", the canvas untouched', v.why);
await shot('1-reading');
bridge.agesHeld = null;   // the Mac finishes: the ask runs by itself
await page.waitForFunction(() => (__lumina.logic().state.askCv || 0) > 0, null, { timeout: 8000 }).catch(() => {});
await wait(700); v = await view();
const sure = SURE.map(ID), maybe = MAYBE.map(ID);
ok(v.groupBy === 'tier' && v.askCv > 0, 'once the ages are in, the ask runs by itself: the canvas in tiers', [v.groupBy, v.askCv, v.why]);
ok(v.rows[0] && /^older relatives · 5( of 24)?$/.test(v.rows[0].label) && JSON.stringify(v.rows[0].ids.slice().sort()) === JSON.stringify(sure.concat(ID(SENIOR)).sort()), 'top tier: the 5 sure photos (the grandparent is an older relative too), its divider "older relatives · 5"', v.rows[0]);
ok(v.rows[1] && v.rows[1].label === 'maybe · 2' && JSON.stringify(v.rows[1].ids.slice().sort()) === JSON.stringify(maybe.slice().sort()), 'below: the maybe photos, "maybe · 2"', v.rows[1]);
const restRows = v.rows.slice(2), restIds = restRows.flatMap(r => r.ids), inTime = restRows.every((r, k) => k === 0 || r.label >= restRows[k - 1].label);
ok(restRows.length === 3 && inTime && restIds.length === N - 7 && !restIds.some(id => sure.includes(id) || maybe.includes(id)), 'then everything else, in its own time rows, in time order', restRows.map(r => [r.label, r.ids.length]));
ok(v.cells === N && new Set(v.rows.flatMap(r => r.ids)).size === N && !v.rows.some(r => r.hide), 'nothing hidden: all 24 photos in the layout', [v.cells, v.rows.map(r => r.hide)]);
ok(/older relatives · 5 sure · 2 maybe · the rest below/.test(v.report), 'the line reports: older relatives · 5 sure · 2 maybe · the rest below', v.report);
await shot('2-tiers');

// one ⌘Z puts it back
await page.keyboard.press('Escape'); await wait(200);
await L(() => document.activeElement && document.activeElement.blur()); await wait(100);
v = await view();
if (v.askCv > 0) { await page.keyboard.press('Meta+KeyZ'); await wait(500); v = await view(); }
ok(v.askCv === 0 && v.groupBy === null && v.rows.length === 3 && v.cells === N, 'esc (or one ⌘Z) gives back the canvas as it was', [v.askCv, v.groupBy, v.rows.map(r => r.label)]);

// ⌘Z alone undoes the ask
await key('Slash', 300); await type('aunts and uncles'); await key('Enter', 700); v = await view();
ok(v.groupBy === 'tier', 'asked again: tiers at once (the ages are kept)', [v.groupBy, v.why]);
await L(() => document.activeElement && document.activeElement.blur()); await wait(100);
const u = await L(() => __lumina.logic().state.undo.length); await page.keyboard.press('Meta+KeyZ'); await wait(600); v = await view();
ok(v.askCv === 0 && v.groupBy === null && (await L(() => __lumina.logic().state.undo.length)) === u - 1, 'one ⌘Z undoes the whole ask', [v.askCv, v.groupBy]);

// grandparents: one sure, the rest below; the kids: nobody, said, nothing moves
await key('Slash', 300); await type('grandparents'); await key('Enter', 700); v = await view();
if (!(v.rows[0] && /grandparents/.test(v.rows[0].label))) console.log('debug', JSON.stringify(await L(() => { const l = __lumina.logic(), AG = l._ag; return { why: l.state.ask && l.state.ask.why, q: l.state.ask && l.state.ask.q, co: AG && AG.co && { say: AG.co.say, senior: AG.co.tiers.senior, older: AG.co.older, split: AG.co.split } }; })));
ok(v.rows[0] && /^grandparents · 1( of 24)?$/.test(v.rows[0].label) && v.rows[0].ids[0] === ID(SENIOR) && v.cells === N, 'grandparents: the one older face on top, everyone else below', v.rows[0]);
await page.keyboard.press('Escape'); await wait(300); await L(() => document.activeElement && document.activeElement.blur()); await wait(100); v = await view(); if (v.askCv > 0) { await page.keyboard.press('Meta+KeyZ'); await wait(400); }
await key('Slash', 300); await type('the kids'); await key('Enter', 600); v = await view();
ok(/^no the kids found · young ≈ 34 · older ≈ /.test(v.why) && v.groupBy === null, 'the kids: none here, said with the shoot\'s ages; the canvas stays', v.why);
await shot('3-no-kids');

// owner 2026-12-03: no confidence numbers for users. Outside Debug the sure tier is labelled with the word alone, a quiet "maybe", no counts
await page.keyboard.press('Escape'); await wait(300); await L(() => document.activeElement && document.activeElement.blur());
await L(() => { window.__dbgWas = [location.search, window.lumina.debug]; history.replaceState(null, '', location.pathname); window.lumina.debug = false; });
await key('Slash', 300); await type('aunts and uncles'); await key('Enter', 700); v = await view();
ok(v.rows[0] && /^older relatives · 5( of 24)?$/.test(v.rows[0].label) && v.rows[1] && v.rows[1].label === 'maybe' && !/\d/.test(v.report) && v.cells === N, 'not Debug: "older relatives · 5" (photos, not a confidence), then a quiet "maybe" with no count, no numbers on the line', [v.rows.slice(0, 2).map(r => r.label), v.report]);
await L(() => { history.replaceState(null, '', location.pathname + window.__dbgWas[0]); window.lumina.debug = window.__dbgWas[1]; });

ok(errors.length === 0, 'no page errors', errors);
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
