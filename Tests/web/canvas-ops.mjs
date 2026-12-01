// The canvas hook (window.luminaCanvas): the ask line's view / group ops on the real Pick page.
//   inert at home; a view op shows only those photos; a group op re-rows the same photos; every step slides (flip);
//   esc steps back, ⇧esc goes home, and home is the page exactly as it was (rows, tiles, luminaState).
// node Tests/web/canvas-ops.mjs [--shots <dir>]
import path from 'path';
import { pw, open, LOGIC, deadline } from './lib.mjs';
deadline('canvas-ops', 180);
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
// rows of photos that look alike: the page's own stacks until the Mac has measured neighbours, then the rows grow, sliding
const heads = () => L(() => [...document.querySelectorAll('[data-head] span:first-child')].map(n => n.textContent.trim()));
const allIds = home.order.split(',').sort().join();
ok((await L(() => window.luminaCanvas.arrange({ groupBy: 'similar' }))) === true, 'arrange({groupBy: similar}) draws with nothing measured'); await wait(450); await shot('real-6-similar-stacks');
const sim0 = await L(() => { const l = __l(); return { rows: l.data.R.map(r => [r.m.cvKind, r.ids.length]), order: l.data.order.slice().sort().join(), stacks: Object.values(l.data.G).filter(g => g.frames.length > 1).length }; });
ok(sim0.order === allIds && sim0.rows.filter(r => r[0] === 'alike').length === sim0.stacks && sim0.rows.filter(r => r[0] === 'alike').every(r => r[1] > 1) && (await heads()).some(h => /alike/.test(h)), 'unmeasured: one row per stack of the page, the rest wait on their own, every photo there', sim0.rows.slice(0, 6));
await L(() => window.luminaCanvas.reset()); await wait(300);
await L(() => { const st = window.__near = { n: 0, live: 0, max: 0 }; window.lumina = { nearLimit: 0.35, near: (a, b) => new Promise(res => { st.n++; st.live++; st.max = Math.max(st.max, st.live); setTimeout(() => { st.live--; res(st.n % 3 ? 0.5 : 0.9); }, 4); }) }; });
ok((await L(() => window.luminaCanvas.arrange({ groupBy: 'similar' }))) === true, 'similar with the Mac measuring'); await wait(200);
const mid = await L(() => __l().data.R.length); await wait(2200); await shot('real-7-similar-measured');
const sim1 = await L(() => { const l = __l(); return { rows: l.data.R.map(r => [r.m.cvKind, r.ids.length]), order: l.data.order.slice().sort().join(), near: window.__near, units: l._cvU.length }; });
ok(sim1.near.max === 1 && sim1.near.n === sim1.units - 1, 'only neighbours are measured, one at a time', sim1.near);
ok(sim1.order === allIds && sim1.rows.length < sim0.rows.length + 0 || sim1.rows.filter(r => r[0] === 'alike').reduce((n, r) => n + r[1], 0) > sim0.rows.filter(r => r[0] === 'alike').reduce((n, r) => n + r[1], 0), 'measured at 0.5 (limit 0.35 × 1.5): neighbours join rows, every photo still there', [mid, sim1.rows.slice(0, 6)]);
ok((await L(() => __l()._flipLast)) != null, 'the rows refine with the page\'s own slide');
// mark: focus
// the sample shoot's pictures are not in this harness: serve one that is sharp on its left half only
{ const u = await L(() => { const c = document.createElement('canvas'); c.width = 360; c.height = 240; const x = c.getContext('2d'); x.fillStyle = '#777'; x.fillRect(0, 0, 360, 240); for (let y = 0; y < 240; y += 4) for (let q = 0; q < 180; q += 4) { x.fillStyle = (q + y) % 8 ? '#fff' : '#000'; x.fillRect(q, y, 4, 4); } return c.toDataURL('image/png'); });
  const body = Buffer.from(u.split(',')[1], 'base64'); await page.route('**/uploads/**', r => r.fulfill({ status: 200, contentType: 'image/png', body })); }
ok((await L(() => window.luminaCanvas.arrange({ groupBy: 'similar', mark: 'focus' }))) === true && (await L(() => window.luminaCanvas.arrange({ mark: 'colour' }))) === false, 'arrange({mark: focus}); an unknown mark is refused'); await wait(1500); await shot('real-8-focus-mark');
const fm = await L(() => { const T = [...document.querySelectorAll('[data-row] [data-tile]')]; return { tiles: T.length, words: T.map(n => { const c = n.querySelector('[data-lumina="tile-chips"] span'); return c ? c.textContent : ''; }), grids: T.filter(n => [...n.querySelectorAll('div')].some(d => /svg/.test(d.style.backgroundImage))).length, withPic: T.filter(n => n.querySelector('img')).length, dim: T.filter(n => +getComputedStyle(n.firstElementChild).opacity < 1).length, cur: window.luminaCanvas.current() }; });
ok(fm.words.length > 0 && fm.words.every(w => w === 'sharp' || w === 'soft') && fm.cur.mark === 'focus' && fm.dim === 0, 'each tile says sharp or soft, nothing is dimmed', fm);
const cells = await L(() => { const d = [...document.querySelectorAll('[data-row] [data-tile] div')].find(d => /svg/.test(d.style.backgroundImage)); if (!d) return null; const xs = [...decodeURIComponent(d.style.backgroundImage).matchAll(/x="([\d.]+)%/g)].map(m => +m[1]); return { n: xs.length, right: xs.filter(v => v >= 50).length }; });
ok(fm.grids === fm.tiles && cells && cells.n >= 16 && cells.right === 0, 'every tile shows where its picture is sharp: the left half here, nothing on the flat half', [fm.grids, fm.tiles, cells]);
ok((await L(() => window.luminaCanvas.arrange({ groupBy: 'similar', mark: null }))) === true, 'mark: null'); await wait(400);
ok((await L(() => document.querySelectorAll('[data-row] [data-lumina="tile-chips"]').length)) === 0 && (await L(() => window.luminaCanvas.current().mark)) === null, 'mark: null clears the words and the grid');
// pick one
await L(() => window.luminaCanvas.reset()); await wait(300);
ok((await L(() => window.luminaCanvas.mode('pickOne'))) === false, 'mode(pickOne) is refused outside rows of alike photos');
await L(() => window.luminaCanvas.arrange({ groupBy: 'similar' })); await wait(2400);
ok((await L(() => window.luminaCanvas.mode('pickOne'))) === true && (await L(() => window.luminaCanvas.current().mode)) === 'pickOne', 'mode(pickOne) is on'); await wait(1400);
ok(/Pick one/.test(await L(() => document.body.innerText)), 'the footer says the mode');
const pk = await L(() => { const l = __l(), La = l.layout(), rw = La.rows.find(r => r.r.m.cvKind === 'alike' && r.cells.length > 1), a = rw.cells[0].id, b = rw.cells[1].id; l.setState({ cur: b, marks: { ...l.state.marks, [a]: 'keep' } }); return { a, b, ids: rw.r.ids, ri: rw.ri, undo: l.state.undo.length }; }); await wait(200);
await page.keyboard.press('Enter'); await wait(300); await shot('real-9-pick-one');
const pk1 = await L(p => { const l = __l(), s = l.state, c = l.curCell(); return { kept: p.ids.filter(id => s.marks[id] === 'keep'), ri: c.ri, undo: s.undo.length }; }, pk);
ok(pk1.kept.join() === pk.b && pk1.ri > pk.ri && pk1.undo === pk.undo + 1, '⏎ keeps the photo under the cursor, un-keeps the rest of its row, moves to the next row: one undo step', [pk, pk1]);
await page.keyboard.press('Meta+z'); await wait(300);
ok((await L(p => p.ids.filter(id => __l().state.marks[id] === 'keep').join(), pk)) === pk.a, '⌘Z puts the row back as it was');
await L(p => __l().setState({ cur: p.b }), pk); await wait(100); await page.keyboard.press('Enter'); await wait(300);
// lock
ok((await L(() => window.luminaCanvas.lock(true))) === true && (await L(() => window.luminaCanvas.current().lock)) === true, 'lock(true)'); await wait(300); await shot('real-10-locked');
ok((await heads()).some(h => /locked/.test(h)), 'a decided row says locked on its label', await heads());
await L(p => __l().setState({ cur: p.b }), pk); await wait(100);
await L(() => __l().decide('out')); await wait(200); await page.keyboard.press('Enter'); await wait(300);
ok((await L(p => p.ids.filter(id => __l().state.marks[id] === 'keep').join(), pk)) === pk.b && /locked/i.test(await L(() => __l().state.toast || '')), 'un-keep and ⏎ change nothing in a locked row, and the footer says why');
await page.keyboard.press('Escape'); await wait(300);
ok((await L(() => window.luminaCanvas.current())) && (await L(() => window.luminaCanvas.current().mode)) === null && (await L(() => window.luminaCanvas.current().groupBy)) === 'similar', 'esc leaves pick one first; the arrangement stays');
await page.keyboard.press('Meta+z'); await wait(300);
ok((await L(() => window.luminaCanvas.current().lock)) === false, '⌘Z undoes the lock');
ok((await L(() => window.luminaCanvas.lock(true))) === true && (await L(() => window.luminaCanvas.lock(false))) === true && (await L(() => window.luminaCanvas.current().lock)) === false, 'lock(false) unlocks');
await L(() => { while (__l().state.undo.length) __l().undo(); delete window.lumina; window.luminaCanvas.reset(); }); await wait(500);
ok((await L(() => window.luminaCanvas.current())) === null && (await snap()).rows === home.rows, 'home again: the page as it was');
ok(!(await L(() => window.luminaCanvas.apply([{ op: 'keep', ids: ['f0'] }]))).ok, 'ops it does not own (keep, look) are left to the page');
ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await ctx.close(); await browser.close();
console.log(fails.length ? '\nFAIL ' + fails.length : '\nPASS'); process.exit(fails.length ? 1 : 0);
