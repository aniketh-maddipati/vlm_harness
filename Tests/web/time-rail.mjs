// The time rail as the Cull grid's axis (2026-12-02): what the rail carries that the rows no longer say.
//   A row that starts on a time gap shows the gap as a dotted break in the rod, sized by the gap; a lens or focal-length
//   change is a hollow mark; the reason is the tick's tooltip. The row head says none of it while the rail is there, no
//   tile carries a number chip at home, the rail's status is data (not a word), the picks tray comes with the first ⇧⏎,
//   and the working-files pill shows only with something in it.
//   node Tests/web/time-rail.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge, LOGIC } from './lib.mjs';
deadline('time-rail', 240);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null;
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-rail-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir, { recursive: true });
// four rows: a 5-frame burst then singles · a 32 min gap · 50 → 24 mm twelve minutes on · a 34 min gap
const plan = [['10:00:00', 50, 0], ['10:00:01', 50, 0], ['10:00:01', 50, 0], ['10:00:02', 50, 0], ['10:00:02', 50, 0], ['10:03:00', 50, 1], ['10:05:00', 50, 2], ['10:37:00', 50, 3], ['10:38:00', 50, 4], ['10:50:00', 24, 5], ['10:51:00', 24, 6], ['11:25:00', 24, 7]];
const J = await makeJpegs(browser, 8);
plan.forEach(([t, fl, j], i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: '2026:09:01 ' + t, fl: [fl, 1], jpeg: J[j] })));

async function cull(opts) {
  const bridge = new Bridge(), { page, errors } = await open(browser, bridge, opts);
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 12 && !l.state.realLoad; }, null, { timeout: 60000 });
  await page.evaluate(`window.__l = ${LOGIC}`);
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false, prefsOn: false }); });
  await page.waitForTimeout(600);
  return { page, errors };
}
const rail = p => p.evaluate(() => [...document.querySelectorAll('[data-lumina="rail-tick"]')].map(n => { const g = n.querySelector('[data-lumina="rail-gap"]'), st = n.querySelector('[data-lumina="rail-status"]'), mk = n.firstElementChild && n.firstElementChild.firstElementChild; return { why: n.dataset.why, on: n.dataset.on, tip: n.title.split(' · ')[0], gap: g ? g.getBoundingClientRect().height : 0, border: mk ? getComputedStyle(mk).borderTopWidth : '', time: n.querySelector('[data-lumina="rail-time"]').textContent, count: n.querySelector('[data-lumina="rail-count"]').textContent, status: st ? st.dataset.status : null, word: st ? st.textContent.trim() : null }; }));

{ const { page, errors } = await cull({ ask: true, size: [1440, 900], query: 'debug' });
  const shot = async n => { if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const rows = await page.evaluate(() => __l().data.R.map(r => [r.m.time, r.m.reason, r.ids.length]));
  ok(rows.length === 4 && rows[1][1] === '32 min gap' && rows[2][1] === '50 → 24 mm' && rows[3][1] === '34 min gap', 'the shoot: four rows, a gap, a lens change, a gap', rows);
  const t = await rail(page); await shot('rail-1-home');
  ok(t.length === 4 && t[0].why === '' && t[1].why === 'gap' && t[2].why === 'lens' && t[3].why === 'gap', 'each tick says why its row starts (data-why)', t.map(x => x.why));
  ok(t[1].gap === 15 && t[3].gap === 15 && t[0].gap === 0 && t[2].gap === 0, 'a gap row: a dotted break in the rod above its tick, 2 px per doubling over 10 s (32 min → 15 px)', t.map(x => x.gap));
  ok(parseFloat(t[2].border) >= 1 && t[1].border === '0px' && t[0].border === '0px', 'a lens change: a hollow mark; the others filled', t.map(x => x.border));
  ok(t[1].tip === '32 min gap' && t[2].tip === '50 → 24 mm' && /^a new row/.test(t[0].tip), 'the reason is the tick\'s tooltip', t.map(x => x.tip));
  ok(t.every(x => x.status === 'to do' && x.word === '') && t[0].count === '7 · 0', 'the rail\'s status is data and a bar, not a word; the count stays', t.map(x => [x.status, x.word, x.count]));
  const heads = await page.evaluate(() => ({ reason: [...document.querySelectorAll('[data-lumina="row-reason"]')].map(n => n.textContent.trim()), prog: [...document.querySelectorAll('[data-lumina="row-progress"]')].map(n => n.textContent.trim()), chips: document.querySelectorAll('[data-row] [data-lumina="tile-chips"]').length, mb: document.querySelectorAll('[data-lumina="tile-measure"]').length, tray: !!document.querySelector('[data-lumina="keepers-tray"]'), pill: !!document.querySelector('[data-lumina="cache-pill"]'), lead: (document.querySelector('[data-lumina="bar-lead"]') || {}).textContent }));
  ok(heads.reason.every(x => x === '') && heads.prog.every(x => x === ''), 'with the rail there the row head says no reason and no seen / ok', heads);
  ok(heads.chips === 0 && heads.mb === 0, 'no number chip and no measure bar on the tiles at home', heads);
  ok(!heads.tray && !heads.pill && heads.lead == null, 'no picks tray and no working-files pill before there is anything in them (the key bar shows the newcomer\'s keys line, then the count)', heads);
  await page.keyboard.press('Shift+Enter'); await page.waitForTimeout(400); await shot('rail-2-first-keep');
  const after = await page.evaluate(() => ({ tray: !!document.querySelector('[data-lumina="keepers-tray"]'), n: (document.querySelector('[data-lumina="tray-count"]') || {}).textContent }));
  ok(after.tray && after.n === '1 / 20', 'the picks tray comes with the first ⇧⏎', after);
  await page.keyboard.press('Meta+z'); await page.waitForTimeout(300);
  ok(!(await page.evaluate(() => !!document.querySelector('[data-lumina="keepers-tray"]'))), '…and goes with ⌘Z', null);
  // the row's bar: its proposed pick's score, coloured by what is wrong with it; a row whose pick can't be told sinks
  { const q = await page.evaluate(() => { const l = __l(), S = l.cvCache().S, R = l.data.R, pk = r => l.cvProp(r); l._dead = true; /* stops askSig's refill for the moment */ const all = (r, j) => r.ids.forEach(id => j ? S.set(id, { ...j }) : S.delete(id)); /* the pick is the row's best, so every photo of the row is set */ all(R[0], null); all(R[1], { s: 0.8, focus: 'on' }); all(R[2], { s: 0.3, focus: 'behind' }); all(R[3], { s: 0.6, focus: 'on', hi: 'there' }); l.forceUpdate();
      return new Promise(res => setTimeout(() => res([...document.querySelectorAll('[data-lumina="rail-tick"]')].map(n => { const st = n.querySelector('[data-lumina="rail-status"]'); return { sink: st.dataset.sink, tip: st.title, fg: getComputedStyle(n.querySelector('[data-lumina="rail-time"]')).color, q: [...st.querySelectorAll('[data-q]')].map(x => +parseFloat(getComputedStyle(x).flexGrow).toFixed(2)) }; })), 150)); });
    await shot('rail-4-pick-bar');
    ok(q[0].sink === '1' && q[0].q.join() === '0,0,0,1' && q[0].fg === 'rgb(239, 236, 230)' && /can't be told/.test(q[0].tip), 'a row whose pick is not measured sinks: no fill, the tooltip says (the cursor sits on it, so its time stays bright)', q[0]);
    ok(q[1].sink === '0' && q[1].q.join() === '0.8,0,0,0.2' && /focus 80/.test(q[1].tip), 'the pick in focus: green, filled to its score', q[1]);
    ok(q[2].q.join() === '0,0,0.08,0.92' && /focus missed/.test(q[2].tip), 'the pick a dud: a short red stub', q[2]);
    ok(q[3].q.join() === '0,0.6,0,0.4' && /white the RAW still holds/.test(q[3].tip), 'the pick blown but fixable: amber to its score', q[3]);
    await page.evaluate(() => { const l = __l(); l._dead = false; l.cvCache().S.clear(); l.forceUpdate(); }); await page.waitForTimeout(150); }
  // J / L: the previous / next gap on the rail; ⇧J ⇧L the previous / next lens change; the rail follows the cursor
  const at = () => page.evaluate(() => { const l = __l(), c = l.curCell(); return { ri: c.ri, say: l.state.toast || '', lit: [...document.querySelectorAll('[data-lumina="rail-tick"]')].findIndex(n => n.dataset.on === '1') }; });
  await page.keyboard.press('l'); await page.waitForTimeout(400); let j = await at(); await shot('rail-3-L');
  ok(j.ri === 1 && j.lit === 1 && /^10:37 · 32 min gap/.test(j.say), 'L: the next row that starts on a gap, the rail lit there, the footer says where', j);
  // a burst is the rail's own tick: with the cursor away from it, the 10:00 row's mark is a comb (three 1 px lines, 7 px tall), its tooltip says the burst's size; a row of singles keeps the 1 px mark
  { const mk = await page.evaluate(() => [...document.querySelectorAll('[data-lumina="rail-tick"]')].map(n => { const m = n.firstElementChild.firstElementChild, cs = getComputedStyle(m); return { h: m.getBoundingClientRect().height, comb: /repeating-linear-gradient/.test(cs.backgroundImage), tip: n.title }; }));
    ok(mk[0].comb && Math.round(mk[0].h) === 7 && /a burst of 5/.test(mk[0].tip), 'the burst row: a comb mark, 7 px, "a burst of 5" in the tooltip', mk[0]);
    ok(!mk[2].comb && Math.round(mk[2].h) === 6 && !/burst/.test(mk[2].tip) && !mk[3].comb && Math.round(mk[3].h) === 1, 'the other rows keep their marks: the lens square, the 1 px line', [mk[2], mk[3]]); }
  await page.keyboard.press('l'); await page.waitForTimeout(400); j = await at();
  ok(j.ri === 3 && j.lit === 3 && /^11:25 · 34 min gap/.test(j.say), 'L again: the lens-change row is skipped, the next gap', j);
  await page.keyboard.press('l'); await page.waitForTimeout(300); j = await at();
  ok(j.ri === 3 && /no gap further on/i.test(j.say), 'L at the last gap: stays, says so', j);
  await page.keyboard.press('j'); await page.waitForTimeout(400); j = await at();
  ok(j.ri === 1 && j.lit === 1, 'J: back to the gap before', j);
  await page.keyboard.press('Shift+L'); await page.waitForTimeout(400); j = await at();
  ok(j.ri === 2 && j.lit === 2 && /^10:50 · 50 → 24 mm/.test(j.say), '⇧L: the next lens change', j);
  await page.keyboard.press('Shift+J'); await page.waitForTimeout(300); j = await at();
  ok(j.ri === 2 && /no lens change before/i.test(j.say), '⇧J with none before: stays, says so', j);
  // the ask line's time words light the rail while they are typed: "after 10:30" lights 10:37, 10:50 and 11:25 in amber and dims 10:00; esc puts it back
  { const lit = () => page.evaluate(() => [...document.querySelectorAll('[data-lumina="rail-tick"]')].map(n => n.dataset.span + ':' + getComputedStyle(n.querySelector('[data-lumina="rail-time"]')).color));
    await page.keyboard.press('/'); await page.waitForTimeout(300); await page.keyboard.type('after 10:30'); await page.waitForTimeout(500); const on = await lit(); await shot('rail-6-ask-span');
    ok(on.join('|') === '0:rgb(110, 106, 100)|1:rgb(255, 210, 122)|1:rgb(255, 210, 122)|1:rgb(255, 210, 122)', '"after 10:30" typed: the three rows after it lit amber on the rail, the one before dimmed', on);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300); const off = await lit();
    ok(off.every(x => x.startsWith('0:')) && !off.some(x => /255, 210, 122/.test(x)), 'esc: the rail as it was', off); }
  // the zoom keys go on into the axis (grid fill + time breaks follow the pinch, owner 2026-12-03): a step is a number of
  // columns and steps that only grow the gaps are passed over, so these 12 photos sit at their fewest columns at home;
  // − there widens the breaks toward the whole day (20 min, then 1 h gaps); = brings them back by scene, then grows the tiles; 0 resets both
  { const z = () => page.evaluate(() => ({ tsz: __l().state.tsz, per: __l().layout().per, per0: __l().perAt(0), auto: __l().tdAuto(), td: __l().td(), rows: __l().data.R.length, ticks: document.querySelectorAll('[data-lumina="rail-tick"]').length, say: __l().state.toast || '' }));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);   /* the first esc cleared the words; this one puts the line away */
    let s = await z(); const home = s.tsz, homePer = s.per;
    ok(s.per === s.per0 && s.td === 0 && s.rows === 4 && s.auto, 'home is already the fewest columns (smaller steps only grew the gaps): rows by scene, breaks follow the zoom', s);
    await page.keyboard.press('Minus'); await page.waitForTimeout(400); s = await z(); await shot('rail-7-axis-zoom');
    ok(s.tsz === home && s.td === -1 && s.rows === 3 && s.ticks === 3 && /rows at 20 min gaps · 3 rows/i.test(s.say), '−: rows at 20 min gaps, the 13 min lens-change row folds into 10:37', s);
    await page.keyboard.press('Minus'); await page.waitForTimeout(400); s = await z();
    ok(s.tsz === home && s.td === -2 && s.rows === 1 && s.ticks === 1, '− again: 1 h gaps, the whole morning is one row', s);
    await page.keyboard.press('Equal'); await page.waitForTimeout(400); await page.keyboard.press('Equal'); await page.waitForTimeout(400); s = await z();
    ok(s.tsz === home && s.td === 0 && s.rows === 4, '= twice: back by scene, the tiles as they were', s);
    await page.keyboard.press('Equal'); await page.waitForTimeout(300); s = await z();
    ok(s.tsz > home && s.per < homePer && s.td === 0, '= again: the tiles grow', s);
    await page.keyboard.press('Minus'); await page.waitForTimeout(300); await page.keyboard.press('Minus'); await page.waitForTimeout(400); s = await z();
    ok(s.tsz === home && s.td === -1, '− twice: the tiles home, then the breaks widen', s);
    await page.keyboard.press('Digit0'); await page.waitForTimeout(400); s = await z();
    ok(s.tsz === home && s.td === 0 && s.rows === 4 && s.auto, '0: the tiles home and the rows by scene', s); }
  ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
  await page.context().close(); }

{ const { page, errors } = await cull({ size: [1440, 900] });   // Release: no luminaCanvas, no status bar; the gap and lens marks are for everyone
  const t = await rail(page);
  ok(t.length === 4 && t[1].gap === 15 && parseFloat(t[2].border) >= 1 && t.every(x => x.status === null), 'without Debug: the gap break and the lens mark, no status line', t.map(x => [x.gap, x.border, x.status]));
  ok(errors.length === 0, 'no page errors (Release)', errors.slice(0, 3));
  await page.context().close(); }

await browser.close();
console.log(fails.length ? 'FAIL ' + fails.length : 'PASS');
process.exit(fails.length ? 1 : 0);
