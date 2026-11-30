// The canvas hook (window.luminaCanvas): the ask line's view / group ops on the real Pick page.
//   inert at home; a view op shows only those photos; a group op re-rows the same photos; every step slides (flip);
//   esc steps back, ⇧esc goes home, and home is the page exactly as it was (rows, tiles, luminaState).
// node Tests/web/canvas-ops.mjs [--shots <dir>]
import path from 'path';
import { pw, open, LOGIC, deadline } from './lib.mjs';
deadline('canvas-ops', 120);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null;
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 400) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
{ const { ctx: c0, page: p0 } = await open(browser, null, { app: false, size: [1000, 700] });   // the hook is Debug only
  ok(await p0.evaluate(() => window.luminaCanvas === undefined), 'without debug there is no luminaCanvas'); await c0.close(); }
const { ctx, page, errors } = await open(browser, null, { app: false, size: [1440, 900], query: 'debug' });
await page.evaluate(`window.__l = ${LOGIC}`);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); }); await wait(500);
const snap = () => L(() => { const l = __l(), s = window.luminaState(); return { state: JSON.stringify(s), rows: [...document.querySelectorAll('[data-lumina="row"]')].map(n => n.dataset.key + '@' + Math.round(n.getBoundingClientRect().top)).join(' '),
  tiles: [...document.querySelectorAll('[data-row] [data-tile]')].map(n => { const r = n.getBoundingClientRect(); return n.dataset.tile + '@' + Math.round(r.left) + ',' + Math.round(r.top); }).join(' '), heads: [...document.querySelectorAll('[data-head] span:first-child')].map(n => n.textContent.trim()), order: l.data.order.join(','), nrows: l.data.R.length }; });
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };

ok(await L(() => typeof window.luminaCanvas === 'object' && window.luminaCanvas.state().at === 0), 'luminaCanvas is there and at home');
const home = await snap(); await shot('real-0-home');
const items = await L(() => window.luminaCanvas.items());
ok(items.length === home.order.split(',').length && items.every(i => i.id && 'kept' in i && 'body' in i && 'lens' in i && 'sharp' in i), 'items(): one plain record per photo for the ask grammar', items[0]);

// group by camera: same photos, new rows, slid there
let r = await L(() => window.luminaCanvas.apply([{ op: 'group', by: 'body' }], 'by camera'));
const flip1 = await L(() => __l()._flipLast); await wait(120); await shot('real-1-by-camera-mid'); await wait(400);
let s = await snap(); await shot('real-1-by-camera');
ok(r.ok && r.at === 1 && s.nrows !== home.nrows && s.order.split(',').sort().join() === home.order.split(',').sort().join(), 'group by camera: every photo still there, rows by camera', [r, s.nrows, s.heads.slice(0, 4)]);
ok(flip1 && flip1.tiles + flip1.rows + flip1.fresh > 0, 'the regroup slides (flip ran)', flip1);
ok(JSON.stringify(JSON.parse(s.state).marks) === JSON.stringify(JSON.parse(home.state).marks) && JSON.stringify(JSON.parse(s.state).cuts) === JSON.stringify(JSON.parse(home.state).cuts), 'decisions and row splits untouched by a view change');

// view some photos, then group them by lens, in one step each
const some = items.filter((x, i) => i % 3 === 0).map(x => x.id);
r = await L(ids => window.luminaCanvas.apply([{ op: 'view', ids }, { op: 'group', by: 'lens' }], 'every third · by lens'), some); await wait(120); await shot('real-2-view-mid'); await wait(400);
s = await snap(); await shot('real-2-view-by-lens');
const shown = await L(() => { const l = __l(), out = new Set(); l.layout().cells.forEach(c => { if (c.t === 'stack') l.data.G[c.gid].frames.forEach(f => out.add(f.id)); else out.add(c.id); }); return [...out]; });
ok(r.ok && r.at === 2 && some.every(id => shown.includes(id)) && s.tiles.split(' ').every(t => shown.includes(t.split('@')[0])), 'view + group: only the asked photos (and their stacks) are on the canvas', [r, shown.length, some.length]);
ok(await L(() => { const l = __l(); return l.layout().at[l.state.cur] != null; }), 'the cursor is on a photo that shows');
// a preview that replaces the step being typed, not a new step
r = await L(ids => window.luminaCanvas.apply([{ op: 'view', ids }], 'typing', { replace: true }), some.slice(0, 5)); await wait(400);
ok(r.ok && r.at === 2 && (await L(() => window.luminaCanvas.state().steps.length)) === 3, 'replace: a live preview re-uses its step', r);
// keys still work on what shows
await page.keyboard.press('Enter'); await wait(250);
ok((await L(() => Object.values(window.luminaState().marks).filter(v => v === 'keep').length)) === 1, '⏎ keeps the photo under the cursor while a canvas step is on');
await page.keyboard.press('Meta+z'); await wait(250);
ok((await L(() => window.luminaCanvas.state().at)) === 2 && (await L(() => Object.keys(window.luminaState().marks).filter(k => window.luminaState().marks[k]).length)) === 0, '⌘Z undoes the keep, not the canvas step');

// esc walks back; the undo ops of the ask grammar are the same step back
await page.keyboard.press('Escape'); await wait(450);
ok((await L(() => window.luminaCanvas.state().at)) === 1, 'esc steps back one');
r = await L(() => window.luminaCanvas.apply([{ op: 'group', restore: true }])); await wait(450);
const back = await snap(); await shot('real-3-home-again');
ok(r.ok && r.at === 0 && back.rows === home.rows && back.tiles === home.tiles && back.order === home.order && back.heads.join('|') === home.heads.join('|'), 'restore ops step back; home is the page exactly as it was (rows, tiles, order)', [back.heads.slice(0, 3), home.heads.slice(0, 3)]);
ok(JSON.parse(back.state).cuts && JSON.stringify({ ...JSON.parse(back.state), cur: 0, lastMove: 0 }) === JSON.stringify({ ...JSON.parse(home.state), cur: 0, lastMove: 0 }), 'luminaState is what it was (cursor aside)');
// ⇧esc from two deep; esc at home still does what it did
await L(() => { window.luminaCanvas.apply([{ op: 'group', by: 'day' }], 'by day'); }); await wait(300); await L(() => { window.luminaCanvas.apply([{ op: 'group', by: 'none' }], 'by nothing'); }); await wait(300); await shot('real-4-one-row');
await page.keyboard.press('Shift+Escape'); await wait(450);
ok((await L(() => window.luminaCanvas.state().at)) === 0 && (await snap()).rows === home.rows, '⇧esc goes home from any depth');
ok((await L(() => window.luminaCanvas.back())).ok === false, 'back at home changes nothing');
// the ask line's seam: arrange / current / reset
const sharp = items.filter(x => x.sharp != null && x.stack == null).sort((a, b) => b.sharp - a.sharp).slice(0, 12).map(x => x.id);
ok((await L(() => window.luminaCanvas.current())) === null, 'current() is null at home');
ok((await L(ids => window.luminaCanvas.arrange({ ids, groupBy: 'none', orderBy: 'sharp', dir: 'desc', label: 'sharpest 12' }), sharp)) === true, 'arrange({ids, groupBy, orderBy}) draws it'); await wait(450); await shot('real-5-arrange-sharpest');
const drawn = await L(() => [...document.querySelectorAll('[data-row] [data-tile]')].map(n => n.dataset.tile));
ok(drawn.join() === sharp.join(), 'one row, in the order the ids were given', [drawn, sharp]);
const cur = await L(() => window.luminaCanvas.current());
ok(cur && cur.groupBy === 'none' && cur.orderBy === 'sharp' && cur.ids.join() === sharp.join(), 'current() is the active arrangement', cur);
ok((await L(() => window.luminaCanvas.arrange({ ids: null, groupBy: 'lens' }))) === true && (await L(() => window.luminaCanvas.state().at)) === 1, 'a second arrange replaces the first (one active arrangement)'); await wait(450);
ok((await L(() => window.luminaCanvas.arrange({ groupBy: 'colour' }))) === false && (await L(() => window.luminaCanvas.arrange({ ids: ['nope'] }))) === false, 'arrange returns false for what it cannot draw');
ok((await L(() => window.luminaCanvas.reset())) === true, 'reset()'); await wait(450);
ok((await L(() => window.luminaCanvas.current())) === null && (await snap()).rows === home.rows && (await snap()).tiles === home.tiles, 'after reset the page is exactly as it was');
ok(!(await L(() => window.luminaCanvas.apply([{ op: 'keep', ids: ['f0'] }]))).ok, 'ops it does not own (keep, look) are left to the page');
ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await ctx.close(); await browser.close();
console.log(fails.length ? '\nFAIL ' + fails.length : '\nPASS'); process.exit(fails.length ? 1 : 0);
