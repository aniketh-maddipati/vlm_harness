// The canvas hook (window.luminaCanvas): the ask line's view / group ops on the real Pick page.
//   inert at home; a view op shows only those photos; a group op re-rows the same photos; every step slides (flip);
//   esc steps back, ⇧esc goes home, and home is the page exactly as it was (rows, tiles, luminaState).
// node Tests/web/canvas-ops.mjs [--shots <dir>]
import path from 'path';
import { pw, open, LOGIC, deadline } from './lib.mjs';
deadline('canvas-ops', 240);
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
await page.keyboard.press('Shift+Enter'); await wait(250);
ok((await L(() => Object.values(window.luminaState().marks).filter(v => v === 'keep').length)) === 1, '⇧⏎ keeps the photo under the cursor while a canvas step is on');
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
const heads = () => L(() => [...document.querySelectorAll('[data-head]')].map(n => n.textContent.trim()));
const allIds = home.order.split(',').sort().join();
ok((await L(() => __l().askItems().filter(i => 'alike' in i).length)) === 0, 'askItems(): no alike before the Mac has measured');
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
{ const al = await L(() => { const l = __l(), it = l.askItems(), by = {}; it.forEach(i => { if (i.alike) (by[i.alike] = by[i.alike] || []).push(i.id); }); return { runs: Object.values(by).map(a => a.slice().sort().join()).sort(), rows: l.data.R.filter(r => r.m.cvKind === 'alike').map(r => r.ids.slice().sort().join()).sort(), own: l.data.R.filter(r => r.m.cvKind === 'own').flatMap(r => r.ids).filter(id => it.find(i => i.id === id).alike).length }; });
  ok(al.runs.length > 0 && al.runs.join('|') === al.rows.join('|') && al.own === 0, 'askItems(): each photo in an alike row carries that row as alike, the others carry none', [al.runs.length, al.rows.length, al.own]); }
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
// what the Mac measures in each photo (lumina.signals): the words and the rank are judged on the subject
await L(() => window.luminaCanvas.reset()); await wait(300);
await L(() => window.luminaCanvas.arrange({ groupBy: 'similar' })); await wait(2400);
const sg = await L(() => { const l = __l(), La = l.layout(), al = La.rows.find(r => r.r.m.cvKind === 'alike' && r.cells.length > 1), own = La.cells.map(c => c.id).filter(id => !al.r.ids.includes(id));
  const fr = (sharp, x) => ({ sharp, exposure: 0, high: 0, hot: 0, low: 0, headroom: 0.2, streak: 0.1, angle: 0, detail: 0.05, area: 1, ...x }), th = (id, kind, sharp, x) => ({ ...fr(sharp, { area: 0.2, lead: 0.5, cut: 0, edges: [] }), id, kind, box: [0.3, 0.3, 0.4, 0.4], ...x }), sig = (frame, things) => ({ v: 1, size: [1536, 1024], frame, grid: { columns: 1, rows: 1, sharp: [frame.sharp ?? null] }, things: things || [] });
  const ids = { best: al.cells[0].id, softFace: al.cells[1].id, land: own[0], tiny: own[1], none: own[2], flat: own[3], missed: own[4], eyes: own[5] };
  const T = { [ids.best]: sig(fr(0.6), [th('person-1', 'person', 0.75), th('face-1', 'face', 0.8, { area: 0.03, of: 'person-1', eyes: 0.3 })]),
    // a sharp wall behind a soft face, the person cut by the frame's edge, 1.5 stops under the other photo in its row
    [ids.softFace]: sig(fr(0.9), [th('person-1', 'person', 0.7, { cut: 0.3, edges: ['bottom', 'left'] }), th('face-1', 'face', 0.3, { area: 0.03, of: 'person-1', eyes: 0.3, exposure: -1.5 })]),
    // a landscape: nothing but sky and ground; the sky is blown, the frame is not
    [ids.land]: sig(fr(0.7, { high: 0.05 }), [th('sky', 'sky', 0.1, { high: 0.9, area: 0.4 }), th('background', 'background', 0.7, { area: 0.6 })]),
    // a soft thing too small to be the subject
    [ids.tiny]: sig(fr(0.8), [th('object-1', 'object', 0.2, { area: 0.005 })]),
    [ids.none]: null,
    // nothing with an edge to read
    [ids.flat]: sig(fr(undefined)),
    // the subject is sharp enough, the background much sharper
    [ids.missed]: sig(fr(0.9), [th('subject', 'subject', 0.55, { lead: -1.2 })]),
    [ids.eyes]: sig(fr(0.6), [th('person-1', 'person', 0.8, { high: 0.4 }), th('face-1', 'face', 0.8, { area: 0.03, of: 'person-1', eyes: 0.1, high: 0.4 })]) };
  const st = window.__sig = { n: 0, live: 0, max: 0, asked: {} }, key = f => (f.fileObj && f.fileObj.webkitRelativePath) || f.path || f.file || f.id, by = {}; l.data.order.forEach(id => { by[key(l.data.byId[id])] = id; });
  window.lumina.signals = p => new Promise(res => { const id = by[p]; st.n++; st.live++; st.max = Math.max(st.max, st.live); st.asked[id] = (st.asked[id] || 0) + 1; setTimeout(() => { st.live--; res(id in T ? T[id] : sig(fr(0.6))); }, 25); });
  return { ids, n: l.data.order.length, page: Object.fromEntries(Object.values(ids).map(id => [id, l.data.byId[id].sharp])) }; });
const jud = () => L(() => { const l = __l(), La = l.layout(), out = { words: {}, j: {}, rows: [] }; La.rows.forEach(rw => { if (rw.hide) return; out.rows.push(rw.cells.map(c => { const j = window.luminaCanvas.judged(c.id); return j === undefined ? 'u' : j && j.s != null ? j.s : null; })); rw.cells.forEach(c => { out.words[c.id] = l.cvWords(l.data.byId[c.id], rw.r).map(w => w.t).join(' · '); out.j[c.id] = window.luminaCanvas.judged(c.id); }); }); return out; });
const ord0 = await L(() => __l().layout().cells.map(c => c.id).join());
ok((await L(() => window.luminaCanvas.arrange({ groupBy: 'similar', orderBy: 'sharp', mark: 'focus' }))) === true, 'rank by sharpness with the focus mark, the Mac measuring'); await wait(160);
const part = await jud(), ordP = await L(() => __l().layout().cells.map(c => c.id).join());
ok(Object.values(part.j).some(j => j === undefined) && (await L(() => window.__sig.max)) === 1, 'partly measured: one photo at a time', await L(() => window.__sig));
const pageWord = id => (sg.page[id] == null ? '' : sg.page[id] / 100 >= 0.55 ? 'sharp' : 'soft');
{ const un = Object.keys(part.j).find(id => part.j[id] === undefined && sg.page[id] !== undefined) || Object.keys(part.j).find(id => part.j[id] === undefined);
  ok(part.words[un] === 'sharp' || part.words[un] === 'soft' || part.words[un] === '', 'a photo not measured yet keeps the page\'s own sharp / soft', [un, part.words[un]]); }
await wait(sg.n * 40 + 1200); await shot('real-11-reasons');
const full = await jud(), sgs = await L(() => window.__sig);
ok(sgs.n > 0 && sgs.n <= sg.n && sgs.max === 1 && Object.values(sgs.asked).every(n => n === 1) && Object.values(full.j).every(j => j !== undefined), 'every photo in scope measured once, never two at a time', { n: sgs.n, of: sg.n, max: sgs.max });
ok(full.words[sg.ids.best] === 'sharpest', 'in a row of alike photos the best one says sharpest', full.words[sg.ids.best]);
ok(full.words[sg.ids.softFace] === 'face soft · cut off · darker' && full.j[sg.ids.softFace].s === 0.3, 'a soft face in front of a sharp wall is judged on the face; cut off and darker against its row', [full.words[sg.ids.softFace], full.j[sg.ids.softFace]]);
ok(/^sharp(est)?$/.test(full.words[sg.ids.land]) && full.j[sg.ids.land].what === '' && full.j[sg.ids.land].s === 0.7, 'a landscape with no subject is judged on the frame; a blown sky alone says nothing', [full.words[sg.ids.land], full.j[sg.ids.land]]);
ok(/^sharp(est)?$/.test(full.words[sg.ids.tiny]) && full.j[sg.ids.tiny].s === 0.8, 'a thing under 2 % of the frame is not the subject', [full.words[sg.ids.tiny], full.j[sg.ids.tiny]]);
ok(full.j[sg.ids.none] === null && full.words[sg.ids.none] === pageWord(sg.ids.none), 'a photo the Mac can\'t measure keeps the page\'s word', [full.words[sg.ids.none], sg.page[sg.ids.none]]);
ok(full.j[sg.ids.flat] && full.j[sg.ids.flat].s === null && full.words[sg.ids.flat] === pageWord(sg.ids.flat), 'a photo with no edge to read keeps the page\'s word', [full.words[sg.ids.flat], full.j[sg.ids.flat]]);
ok(full.words[sg.ids.missed] === 'focus missed', 'a subject the rest of the photo out-sharpens says focus missed', full.words[sg.ids.missed]);
ok(/^sharp(est)? · eyes shut · blown$/.test(full.words[sg.ids.eyes]), 'eyes shut and a blown subject are said', full.words[sg.ids.eyes]);
ok(full.rows.every(r => r.every((v, k) => k === 0 || (r[k - 1] != null && (v == null || r[k - 1] >= v)) || (r[k - 1] == null && v == null))) && full.rows.some(r => r.length > 2), 'once all are measured each row runs sharpest subject first, unmeasurable last', full.rows.slice(0, 4));
{ const dom = await L(() => { const l = __l(), La = l.layout(); const out = []; La.rows.forEach(rw => rw.cells.forEach(c => { const n = document.querySelector('[data-row] [data-tile="' + c.id + '"] [data-lumina="tile-chips"]'); if (n) out.push([[...n.children].map(x => x.textContent).join(' · '), l.cvWords(l.data.byId[c.id], rw.r).map(w => w.t).join(' · ')]); })); return out; });
  // the words, then the photo's focus number (focusN: the Mac's subject sharpness, 0 … 100) once it is measured
  ok(dom.length > 0 && dom.every(d => d[0] === d[1] || new RegExp('^' + d[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' · focus \\d{1,3}$').test(d[0])), 'the tiles on screen carry those words, then the focus number', dom.filter(d => d[0] !== d[1] && !/ · focus \d{1,3}$/.test(d[0])).slice(0, 3)); }
await L(() => window.luminaCanvas.arrange({ groupBy: 'similar', orderBy: 'sharp', mark: null })); await wait(300); await L(() => window.luminaCanvas.arrange({ groupBy: 'similar', orderBy: 'sharp', mark: 'focus' })); await wait(500);
ok((await L(() => window.__sig.n)) === sgs.n, 'coming back to the mark measures nothing again');
// the time rail beside arranged rows
{ const rl = () => L(() => ({ lines: [...document.querySelectorAll('[data-lumina="rail-ticks"] [data-k="rail-line"], [data-lumina="rail-ticks"] > *')].length, lt: [...document.querySelectorAll('[data-lumina="rail-time"]')].map(n => n.textContent.trim()), own: __l().data.R.filter(r => r.m.cvKind === 'own' && r.ids.length > 1).map(r => [r.m.time, r.ids.map(id => String(__l().data.byId[id].sec || '').slice(0, 5)).sort()]), lineT: __l().axisVals().axTicks.filter(t => t.k === 'rail-line').map(t => t.t), rowT: __l().axisVals().axTicks.filter(t => t.k === 'rail-tick').map(t => t.t) }));
  await L(() => window.luminaCanvas.arrange({ groupBy: 'none', orderBy: 'sharp' })); await wait(500);
  const ranked = await rl(); await shot('real-12-rail-ranked');
  ok(ranked.lineT.length > 0 && ranked.lineT.every(t => t === ''), 'ranked: a row\'s further lines keep their rail mark and drop the time', ranked.lineT.slice(0, 6));
  await L(() => { __l()._cvC = null; window.__near0 = window.lumina.near; window.lumina.near = () => Promise.resolve(0.9); }); await L(() => window.luminaCanvas.arrange({ groupBy: 'similar' })); await wait(1500);
  const own = await rl(); await shot('real-13-rail-own');
  ok(own.own.length > 0 && own.own.every(([t, ts]) => t === (ts[0] === ts[ts.length - 1] ? ts[0] : ts[0] + '–' + (ts[ts.length - 1].slice(0, 2) === ts[0].slice(0, 2) ? ts[ts.length - 1].slice(3) : ts[ts.length - 1]))) && own.own.some(([t]) => /–/.test(t) && own.rowT.includes(t)), 'a row of photos on their own says first–last time (09:25–29), on the rail too', [own.own.slice(0, 3), own.rowT.slice(0, 4)]);
  await L(() => window.luminaCanvas.arrange({ groupBy: 'day' })); await wait(500); const byDay = await rl();
  ok(byDay.lineT.length > 0 && byDay.lineT.every(t => /^\d\d:\d\d$/.test(t)), 'rows by day stay in time order: their lines keep the time', byDay.lineT.slice(0, 6));
  await L(() => window.luminaCanvas.reset()); await wait(400); await L(() => { __l()._cvC = null; window.lumina.near = window.__near0; }); 
  // counts on the rail are whole whatever the row is called
  const cut = () => L(() => [...document.querySelectorAll('[data-lumina="rail-tick"]')].map(n => { const t = n.querySelector('[data-lumina="rail-time"]'), c = n.querySelector('[data-lumina="rail-count"]'); return [t.textContent, c.textContent, c.clientWidth, c.scrollWidth]; }).filter(x => x[3] > x[2]));
  for (const by of ['none', 'day', 'lens', 'body']) { await L(by => window.luminaCanvas.arrange({ groupBy: by }), by); await wait(500); const c = await cut(); ok(c.length === 0, 'rail, rows by ' + by + ': the count beside the name is whole', c); if (by === 'none') await shot('real-14-rail-all-photos'); }
  await L(() => window.luminaCanvas.reset()); await wait(400); ok((await cut()).length === 0, 'rail at home: counts whole');
  // the page's own S (sharpest first) on a row: its further lines drop the time too, and get it back
  const sT = () => L(() => { const l = __l(), c = l.curCell(), rid = l.data.R[c.ri].id; return l.axisVals().axTicks.filter(t => t.k === 'rail-line' && t.rid === rid).map(t => t.t); });
  await L(() => { const l = __l(), R = l.layout().rows.find(r => r.cells.some(c => c.ln > 0)); l.go(R.cells[0].id); }); await wait(200);
  const s0 = await sT(); await L(() => __l().orderStep(1)); await wait(400); const s1 = await sT(); await shot('real-15-rail-s-key');
  await L(() => __l().orderStep(-1)); await wait(400); const s2 = await sT();
  ok(s0.length > 0 && s0.every(t => /^\d\d:\d\d$/.test(t)) && s1.length > 0 && s1.every(t => t === '') && JSON.stringify(s2) === JSON.stringify(s0), 'S on a row: its further lines keep the mark and drop the time; back in time order they return', [s0, s1, s2]); }
await L(() => { delete window.lumina.signals; });
// first pass: newest first, rows by a verdict, and a status + quality bar per row on the rail
{ await L(() => window.luminaCanvas.reset()); await wait(400); const h0 = await snap();
  ok(await L(() => window.luminaCanvas.arrange({ newest: true })), 'arrange({newest}) is taken'); await wait(500); const nw = await snap();
  const ids = t => t.tiles.split(' ').map(x => x.split('@')[0]);
  ok(nw.nrows === h0.nrows && nw.order.split(',').sort().join() === h0.order.split(',').sort().join() && nw.order.split(',')[0] === h0.order.split(',').slice(-1)[0] && nw.heads.length === h0.heads.length, 'newest first: the same rows and photos, last row first, its last photo leading', [nw.order.split(',').slice(0, 3), h0.order.split(',').slice(-3)]);
  ok((await L(() => window.luminaCanvas.current())).newest === true, 'current() says newest');
  await L(() => window.luminaCanvas.reset()); await wait(400); const h1 = await snap(); ok(h1.rows === h0.rows && h1.tiles === h0.tiles, 'reset from newest first: home as it was');
  // alike: inside each time row, neighbours that look alike fold into one stack, the proposed pick on top; the rows and the rail's times stay
  { const view = () => L(() => { const l = __l(), d = l.data; return { times: d.R.map(r => r.m.time).join('|'), ids: d.order.slice().sort().join(), cells: l.layout().cells.length, folds: Object.values(d.G).filter(g => g.alike).map(g => ({ gid: g.gid, n: g.frames.length, top: g.ranked[0].id, last: g.frames[g.frames.length - 1].id, row: new Set(g.frames.map(f => f.mi)).size })), dirty: d.order.filter(id => d.byId[id]._g0).length, cur: l.state.cur, seen: Object.keys(l.state.seen || {}).join() }; });
    await L(() => { __l()._cvC = null; }); const v0 = await view(), hA = await snap(); ok(await L(() => window.luminaCanvas.arrange({ alike: true })), 'arrange({alike}) is taken'); await wait(2500); const v1 = await view(); await shot('real-20-alike-stacks');
    ok(v1.times === v0.times && v1.ids === v0.ids && v1.folds.length > 0 && v1.cells < v0.cells && v1.folds.every(g => g.n > 1 && g.row === 1), 'alike: the same time rows and photos; alike neighbours fold into stacks, each inside one row', [v0.cells, v1.cells, v1.folds.slice(0, 3)]);
    ok((await L(() => window.luminaCanvas.current())).alike === true, 'current() says alike');
    const g0 = v1.folds.find(g => g.top !== g.last) || v1.folds[0]; await L(g => { const l = __l(), S = l.cvCache().S, G = l.data.G[g.gid]; G.frames.forEach(f => S.set(f.id, { s: 0.3, focus: 'on', hi: 'none', shut: null })); S.set(g.last, { s: 0.95, focus: 'on', hi: 'none', shut: null }); S.set(G.frames[0].id, { s: 0.99, focus: 'behind', hi: 'none', shut: null }); l.cvSet(l.state.cv, true, true); }, g0); await wait(400);
    const v2 = await view(), g2 = v2.folds.find(g => g.gid === g0.gid); ok(g2 && g2.top === g0.last, 'the proposed pick is on top of its stack (the sharpest without a flaw that can\'t be fixed; focus missed goes under)', [g0, g2]);
    await L(() => window.luminaCanvas.reset()); await wait(400); const v3 = await view(), h9 = await snap(); ok(v3.folds.length === 0 && v3.dirty === 0 && v3.cells === v0.cells && v3.cur === v0.cur && h9.tiles === hA.tiles && h9.rows === hA.rows && h9.state === hA.state, 'reset from alike: every photo back in its own group, the cursor where it was, home as it was', [v3.cells, v0.cells, v3.dirty, v3.cur]); await L(() => { __l()._cvC = null; });
    // no chains: in a pan each photo looks like the one before it and not like the first; a stack takes a photo only if it also looks like its first
    const chain = async near => { await L(near => { const l = __l(), ix = {}; l._cvC = null; l.data.order.forEach((id, i) => { const f = l.data.byId[id]; ix[(f.fileObj && f.fileObj.webkitRelativePath) || f.path || f.file || f.id] = i; }); window.__far = 0; window.__near0 = window.__near0 || window.lumina.near;
        window.lumina.near = (a, b) => new Promise(res => setTimeout(() => { const nb = Math.abs(ix[a] - ix[b]) === 1; if (!nb) window.__far++; res(nb ? 0.4 : near); }, 2)); }, near);
      await L(() => window.luminaCanvas.arrange({ alike: true })); await wait(3500);
      const r = await L(() => { const l = __l(), d = l.data; return { parts: Object.values(d.G).filter(g => g.alike).map(g => new Set(g.frames.map(f => f._g0 && f._g0.gid)).size), cells: l.layout().cells.length, far: window.__far }; });
      await L(() => window.luminaCanvas.reset()); await wait(400); return r; };
    const pan = await chain(0.9), same = await chain(0.4); await L(() => { window.lumina.near = window.__near0; delete window.__near0; __l()._cvC = null; });
    ok(pan.parts.length > 0 && Math.max(...pan.parts) === 2 && pan.far > 0 && Math.max(...same.parts) > 2 && same.cells < pan.cells, 'alike, no chains: a pan folds two at a time (each asked against its stack\'s first photo); photos that all look like the first fold into one', [pan.parts.slice(0, 8), pan.far, same.parts.slice(0, 8), pan.cells, same.cells]);
    // a blurred retake: a soft single looks only loosely like its sharp twin (0.35 < d ≤ 0.8), so it joins when it is within 12 s, the same way up, and under half as sharp; a sharp one at that distance, or a soft one further away, stays out
    const twin = async (d, ratio, dt) => { const r = await L(([d, ratio, dt]) => { const l = __l(), o = l.data.order, B = l.data.byId, SM = l._sample || [], P = f => (f.fileObj && f.fileObj.webkitRelativePath) || f.path || f.file || f.id, tm = f => Date.parse(f.date10 + 'T' + f.sec + 'Z'); let a = null, b = null;
        // the page rebuilds its frames from the sample on every arrange, so the twin is written into the sample (and put back after)
        for (let i = 1; i < o.length; i++) { const x = B[o[i - 1]], y = B[o[i]], z = B[o[i + 1]]; if (x.mi === y.mi && x.gid !== y.gid && (l.data.G[x.gid] || {}).frames.length === 1 && (l.data.G[y.gid] || {}).frames.length === 1 && x.date10 && x.sec && y.sec && (!z || tm(z) - tm(x) > 60000)) { a = x; b = y; break; } }
        if (!a) return null; const sa = SM.find(s => s.path === a.path), sb = SM.find(s => s.path === b.path); if (!sa || !sb) return null;
        const K = window.__twinKeep = window.__twinKeep || {}; [sa, sb].forEach(s => { if (!K[s.path]) K[s.path] = { date: s.date, focus: s.focus, portrait: s.portrait }; });
        const t = new Date(tm(a) + dt * 1000), p2 = n => String(n).padStart(2, '0'); sb.date = t.getUTCFullYear() + ':' + p2(t.getUTCMonth() + 1) + ':' + p2(t.getUTCDate()) + ' ' + p2(t.getUTCHours()) + ':' + p2(t.getUTCMinutes()) + ':' + p2(t.getUTCSeconds()); sa.focus = 1000; sb.focus = 1000 * ratio; sb.portrait = sa.portrait;
        const ix = {}; o.forEach((id, i) => { ix[P(B[id])] = i; }); const ia = ix[P(a)];
        window.__near0 = window.__near0 || window.lumina.near; window.lumina.near = (p, q) => Promise.resolve(Math.min(ix[p], ix[q]) === ia && Math.abs(ix[p] - ix[q]) === 1 ? d : 0.9); l._cvC = null; return [a.id, b.id]; }, [d, ratio, dt]);
      if (!r) return null; await L(() => window.luminaCanvas.arrange({ alike: true })); await wait(2500);
      const g = await L(([a, b]) => { const l = __l(), G = Object.values(l.data.G).find(g => g.alike && g.frames.some(f => f.id === a)); return { folded: !!G && G.frames.some(f => f.id === b), n: G ? G.frames.length : 0, top: G ? G.ranked[0].id : null, a, fa: l.data.byId[a].focus, fb: l.data.byId[b].focus, ta: l.data.byId[a].sec, tb: l.data.byId[b].sec }; }, r);
      await L(() => window.luminaCanvas.reset()); await wait(400); return g; };
    const tw1 = await twin(0.6, 0.3, 5), tw2 = await twin(0.6, 0.9, 5), tw3 = await twin(0.6, 0.3, 40), tw4 = await twin(0.85, 0.3, 5);
    await L(() => { const l = __l(), K = window.__twinKeep || {}, SM = l._sample || []; Object.keys(K).forEach(p => { const s = SM.find(s => s.path === p); if (s) Object.assign(s, K[p]); }); window.lumina.near = window.__near0; delete window.__near0; delete window.__twinKeep; l._cvC = null; });
    ok(tw1 && tw1.folded && tw1.n === 2 && tw1.top === tw1.a, 'a soft single (d 0.6, a third as sharp, 5 s) folds under its sharp twin', tw1);
    ok(tw2 && !tw2.folded && tw3 && !tw3.folded && tw4 && !tw4.folded, 'a sharp one at d 0.6, a soft one 40 s away, or one at d 0.85 stays out', [tw2, tw3, tw4]); }
  // rows by focus: stacks and photos wait in "not measured yet", then move to in focus / focus missed / can't tell as verdicts land
  const order = h0.order.split(',');
  await page.addScriptTag({ path: path.resolve('design/handoff/lumina-cull/lumina-ask.js') });   // the verdicts are LuminaAsk.judge's (the host loads it in Debug builds)
  await L(order => { __l()._cvC = null; const l = __l(), by = {}; l.data.order.forEach(id => { const f = l.data.byId[id]; by[(f.fileObj && f.fileObj.webkitRelativePath) || f.path || f.file || f.id] = id; });
    window.__sig0 = window.lumina.signals; window.lumina.signals = p => new Promise(res => setTimeout(() => { const k = order.indexOf(by[p]) % 3; res({ v: 1, frame: { sharp: 0.6, high: k === 1 ? 0.2 : 0, blown: { gone: 0, there: 0.2 } }, things: k === 2 ? [] : [{ id: 'subject', kind: 'subject', area: 0.2, sharp: k === 0 ? 0.7 : 0.3 /* missed: soft itself too (JUDGE.behindSharp, 2026-12-14) */, peak: k === 0 ? 0.5 : 0.001, box: [0.2, 0.25, 0.4, 0.5] }] }); }, 4)); }, order);
  ok(await L(() => window.luminaCanvas.arrange({ groupBy: 'focus' })), 'arrange({groupBy: focus}) is taken'); await wait(60);
  const q0 = await L(() => __l().data.R.map(r => r.m.time)); await wait(2500);
  const q1 = await L(() => ({ rows: __l().data.R.map(r => [r.m.time, r.ids.length]), n: __l().data.order.length, rail: [...document.querySelectorAll('[data-lumina="rail-status"]')].map(n => [n.dataset.status, [...n.querySelectorAll('[data-q]')].map(x => parseFloat(getComputedStyle(x).flexGrow))]) })); await shot('real-16-rows-by-focus');
  ok(q0.includes('not measured yet') && q1.rows.map(r => r[0]).join('|') === "in focus|focus missed|can't tell" && q1.rows.reduce((a, r) => a + r[1], 0) === order.length, 'rows by focus: every photo lands in in focus / focus missed / can\'t tell once measured', [q0, q1.rows]);
  ok(q1.rail.length === 3 && q1.rail.every(r => ['done', 'to do', 'all duds'].includes(r[0]) && Math.abs(r[1].reduce((x, y) => x + y, 0) - 1) < 0.01) && q1.rail[0][1][0] >= 0.7 && q1.rail[0][1][2] === 0, 'rail: a status and one bar per row, the row\'s proposed pick\'s focus (2026-12-02: the pick is the row\'s best photo, so even the focus-missed row\'s bar is its sharpest frame\'s), green beside in focus', q1.rail);
  // flaw overlays: in rows by a verdict a tile shows where its flaw is, and only a flaw
  await wait(1200); const fl = await L(() => { const l = __l(), S = l.cvCache().S, T = [...document.querySelectorAll('[data-lumina="tile-flaws"]')], tile = n => n.closest('[data-id]'), miss = T.filter(n => n.querySelector('[data-lumina="flaw-mark"][data-what="subject"]'));
    const m0 = miss[0] && miss[0].querySelector('[data-what="subject"]'), fo = miss[0] && miss[0].querySelector('[data-lumina="flaw-focus"]'), cs = fo && getComputedStyle(fo);
    return { n: T.length, miss: miss.length, ids: T.map(n => (tile(n) || {}).dataset && tile(n).dataset.id), verdicts: T.map(n => { const t = tile(n), j = t && S.get(t.dataset.id); return j ? j.focus + '/' + j.hi : null; }), box: m0 ? [m0.style.left, m0.style.top, m0.style.width, m0.style.height] : null, mask: cs ? /^url\("blob:[^"]+"\)$/.test(cs.webkitMaskImage || cs.maskImage || '') : false, zebra: (() => { const z = document.querySelector('[data-lumina="flaw-blown"]'), c = z && getComputedStyle(z); return z ? [z.dataset.q, /^url\("blob:[^"]+"\)$/.test(c.webkitMaskImage || c.maskImage || '')] : null; })(), words: [...new Set([...document.querySelectorAll('[data-lumina="tile-chips"]')].map(n => n.innerText.trim()))] }; });
  await shot('real-18-flaw-overlays');
  // the too-dark word only where it tells photos apart; grain is a note; cut off needs a face
  const dk = await L(() => { const l = __l(), mk = (lift, expo) => ({ lift, expo, s: 0.7, focus: 'on', hi: 'none' }), keep = l._cvC; l._cvC = { ...keep, S: new Map(), dk: null }; const S = l._cvC.S; for (let i = 0; i < 10; i++) S.set('n' + i, mk(1.2, 'grain')); S.set('far', mk(2.4, 'grain')); const night = [l.cvFlDark(S.get('n0')), l.cvFlDark(S.get('far'))];
    l._cvC = { ...keep, S: new Map(), dk: null }; const D = l._cvC.S; for (let i = 0; i < 10; i++) D.set('d' + i, mk(0.1, 'ok')); D.set('one', mk(1.2, 'lift')); const day = [l.cvFlDark(D.get('d0')), l.cvFlDark(D.get('one'))]; l._cvC = keep;
    const face = { id: 'face-1', kind: 'face', of: 'person-1', area: 0.01, box: [0.4, 0.1, 0.1, 0.1] }, per = { id: 'person-1', kind: 'person', area: 0.3, cut: 0.3, edges: ['left'], box: [0, 0.1, 0.5, 0.9] };
    return { night, day, cut: [!!l.cvGeo({ things: [per] }).cut, !!l.cvGeo({ things: [per, face] }).cut] }; });
  ok(dk.night.join() === 'false,true' && dk.day.join() === 'false,true', 'too dark: in a night shoot only a photo well darker than the rest says so; in a day shoot the one dark photo does', dk);
  ok(dk.cut.join() === 'false,true', 'cut off: only a person or animal with a face of its own (a tower read as a person says nothing)', dk.cut);
  ok(fl.n > 0 && fl.miss > 0 && fl.box && fl.box.map(parseFloat).join() === '20,25,40,50' && fl.mask && fl.zebra && fl.zebra[0] === 'fixable' && fl.zebra[1], 'flaw overlays: a focus-missed tile outlines the subject the Mac found and glows where the edges are crisp; a blown, fixable one is striped over its white', fl);
  ok(fl.verdicts.filter(Boolean).length > 5 && fl.verdicts.every(v => !v /* a stack: judged on the photo it shows */ || /^behind/.test(v) || /there$|rebuild$|gone$/.test(v)) && fl.words.some(w => /focus missed/.test(w)) && !fl.words.some(w => /in focus|sharp/.test(w)), 'flaws only: no overlay and no word on a photo without a flaw', [fl.verdicts.slice(0, 6), fl.words]);
  // eyes shut: a ring on the face the Mac found and the words; no face box, or eyes open, no ring
  const ey = await L(async () => { const l = __l(), C = l.cvCache(), S = C.S, B = C.B, ring = id => document.querySelector('[data-id="' + id + '"] [data-lumina="flaw-mark"][data-what="eyes"]'), tick = () => new Promise(r => setTimeout(r, 150));
    const id = [...document.querySelectorAll('[data-row] [data-id]')].map(n => n.dataset.id).find(id => { const j = S.get(id); return j && j.focus === 'on' && j.hi === 'none' && l.data.byId[id]; }); if (!id) return { id: null };
    const j0 = S.get(id), b0 = B.get(id), f = l.data.byId[id], face = [0.42, 0.2, 0.16, 0.24], before = !!ring(id);
    S.set(id, { ...j0, shut: true }); B.set(id, { sub: [0.3, 0.15, 0.4, 0.8], face, cut: null }); const t = l.cvFlTile(f, false, true); l.forceUpdate(); await tick();
    const n = ring(id), cs = n && getComputedStyle(n), dom = n ? { box: [n.style.left, n.style.top, n.style.width, n.style.height].map(parseFloat).join(), round: cs.borderTopLeftRadius, line: cs.borderTopStyle + ' ' + cs.borderTopColor } : null;
    B.set(id, { sub: [0.3, 0.15, 0.4, 0.8], face: null, cut: null }); const noFace = l.cvFlTile(f, false, true);
    S.set(id, { ...j0, shut: false }); B.set(id, { sub: null, face, cut: null }); const open = l.cvFlTile(f, false, true);
    S.set(id, j0); if (b0 === undefined) B.delete(id); else B.set(id, b0); l.forceUpdate(); await tick();
    return { id, before, mark: t && t.flM.filter(m => m.k === 'eyes').map(m => [m.l, m.t, m.w, m.h, m.r].join()), words: t && t.flW, dom, noFace: noFace && [noFace.flM.length, noFace.flW], open, after: !!ring(id) }; });
  ok(ey.id && !ey.before && ey.mark && ey.mark.join('|') === '42.00%,20.00%,16.00%,24.00%,50%' && ey.words.includes('eyes shut') && ey.dom && ey.dom.box === '42,20,16,24' && ey.dom.round === '50%' && /^solid rgb\(255, 138, 122\)$/.test(ey.dom.line), 'eyes shut: a red ring on the face the Mac found, and the words', ey);
  ok(ey.noFace && ey.noFace[0] === 0 && ey.noFace[1].includes('eyes shut') && ey.open === null && !ey.after, 'eyes shut: with no face box the words alone; eyes open, nothing; the tile is as it was after', ey);
  await L(() => window.luminaCanvas.arrange({ groupBy: 'hi' })); await wait(700);
  const q2 = await L(() => __l().data.R.map(r => r.m.time)); ok(q2.slice(0, 2).join('|') === 'not blown|blown, fixable' && !q2.includes('not measured yet'), 'rows by highlights: not blown / blown, fixable from the same verdicts (an unreadable photo can\'t tell)', q2);
  await L(() => window.luminaCanvas.reset()); await wait(400); const dy = t => { const y = t.rows.split(' ').map(x => +x.split('@')[1]); return y.map(v => v - y[0]).join(); }, h2 = await snap(); ok((dy(h2).startsWith(dy(h0)) || dy(h0).startsWith(dy(h2))) && h2.nrows === h0.nrows && h2.order === h0.order && h2.state === h0.state, 'reset from rows by quality: the same rows, photos and state as home (the scroll stays with the cursor)', [dy(h2).slice(0, 80), dy(h0).slice(0, 80)]);
  const st = await L(() => [...document.querySelectorAll('[data-lumina="rail-status"]')].map(n => n.dataset.status)); ok(st.length > 0 && st.every(x => ['done', 'to do', 'all duds'].includes(x)), 'rail at home (Debug): each row says done / to do / all duds', st.slice(0, 5)); await shot('real-17-rail-status');
  // F held at home: focus and white on every photo of the cursor's row, gone on keyup; the page is as it was
  { await L(() => { const l = __l(); l.go(l.layout().rows.find(r => !r.bar && r.cells.length > 2 && r.cells.every(c => c.t !== 'frame')).cells[0].id); }); await wait(200);
    const cnt = () => L(() => { const l = __l(), c = l.curCell(), r = l.data.R[c.ri], T = [...document.querySelectorAll('[data-lumina="tile-flaws"]')]; return { n: T.length, row: l.layout().rows.find(x => x.r === r || x.cells.some(y => y.id === c.id)).cells.length, focus: document.querySelectorAll('[data-lumina="flaw-focus"]').length }; });
    const f0 = await cnt(); await page.keyboard.down('f'); await wait(1500); const f1 = await cnt(); await shot('real-19-hold-f'); await page.keyboard.up('f'); await wait(300); const f2 = await cnt();
    ok(f0.n === 0 && f1.n >= f1.row && f1.focus >= f1.row && f2.n === 0, 'F held: every photo of the cursor\'s row shows its focus and white; let go and they are gone', [f0, f1, f2]); }
  await L(() => { __l()._cvC = null; delete window.lumina.signals; delete window.LuminaAsk; __l().forceUpdate(); }); await wait(200);
  const { ctx: c1, page: p1 } = await open(browser, null, { app: false, size: [1440, 900] }); await p1.evaluate(`window.__l = ${LOGIC}`); await p1.evaluate(() => { __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); }); await p1.waitForTimeout(500);
  ok(await p1.evaluate(() => document.querySelectorAll('[data-lumina="rail-tick"]').length > 0 && document.querySelectorAll('[data-lumina="rail-status"]').length === 0), 'without debug the rail has no status line'); await c1.close(); }
// first pass mode: ⏎ keeps the cursor's photo and passes the rest of its row, ↓ passes the row, ↑ brings it back, esc leaves
{ await L(() => window.luminaCanvas.reset()); await wait(300); await L(() => { const l = __l(); l.go(l.layout().rows.find(r => !r.bar && r.cells.length > 2).cells[0].id); }); await wait(200);
  const fp = () => L(() => { const l = __l(), s = l.state, c = l.curCell(), r = l.data.R[c.ri]; return { cur: s.cur, ri: c.ri, key: r.ids[0], ids: r.ids, marks: { ...s.marks }, done: Object.keys(s.done || {}), prop: window.luminaCanvas.proposed(), mode: (window.luminaCanvas.current() || {}).mode || null, cell: c.id, foot: document.body.innerText.includes('First pass'), flip: l._flipLast, undo: s.undo.length }; });
  const a0 = await fp(); ok(await L(() => window.luminaCanvas.mode('first')), 'mode(first) is taken at home'); await wait(200);
  const a1 = await fp(); ok(a1.mode === 'first' && a1.foot && a1.ri === a0.ri && a1.ids.includes(a1.prop) && a1.cell === await L(id => __l().cellIdOf(id), a1.prop), 'first pass: the cursor rests on the row\'s proposed pick, the footer says the keys', [a1.prop, a1.cell]);
  await L(id => window.luminaCanvas.propose([id]), a1.ids[a1.ids.length - 1]); ok((await fp()).prop === a1.ids[a1.ids.length - 1], 'propose(ids): the host names the pick'); await L(() => window.luminaCanvas.propose(null));
  await page.keyboard.press('Shift+Enter'); await wait(500); const a2 = await fp(); await shot('real-18-first-pass');
  const kept = Object.keys(a2.marks).filter(k => a2.marks[k] === 'keep' && a0.marks[k] !== 'keep');
  ok(kept.length === 1 && a1.ids.includes(kept[0]) && a2.done.includes(a1.key) && !a1.ids.includes(a2.cur) && a2.ri !== a1.ri && a2.cell === await L(id => __l().cellIdOf(id), a2.prop) && a2.undo === a1.undo + 1, '⇧⏎: one photo of the row kept, the row folded, the cursor on the next row\'s pick, one undo step', [kept, a2.done, a2.prop]);
  ok(Object.keys(a0.marks).every(k => a2.marks[k] === a0.marks[k]) && a2.flip && a2.flip.dealt > 0, 'passed is not un-keep: no mark taken away; the passed photos are dealt off one after another', a2.flip);
  await page.keyboard.press('ArrowDown'); await wait(500); const a3 = await fp();
  ok(a3.done.includes(a2.key) && JSON.stringify(a3.marks) === JSON.stringify(a2.marks) && a3.ri !== a2.ri, '↓: the row is passed whole, nothing kept');
  await page.keyboard.press('ArrowUp'); await wait(500); const a4 = await fp(); ok(!a4.done.includes(a2.key) && a4.key === a2.key, '↑: the row above comes back');
  await L(() => { __l().undo(); __l().undo(); __l().undo(); }); await wait(500); const a5 = await fp();
  ok(JSON.stringify(a5.marks) === JSON.stringify(a0.marks) && a5.done.length === a0.done.length, '⌘Z three times: the marks and the rows as before first pass');
  const al = await L(() => ({ alike: (window.luminaCanvas.current() || {}).alike === true, folds: Object.values(__l().data.G).filter(g => g.alike).length }));
  await page.keyboard.press('Escape'); await wait(500); const al2 = await L(() => ({ cur: window.luminaCanvas.current(), folds: Object.values(__l().data.G).filter(g => g.alike).length }));
  ok((await fp()).mode === null && al.alike && al.folds > 0 && al2.cur === null && al2.folds === 0, 'first pass at home folds alike neighbours into stacks; esc leaves first pass and the fold goes with it', [al, al2]); }
// pick one
await L(() => window.luminaCanvas.reset()); await wait(300);
ok((await L(() => window.luminaCanvas.mode('pickOne'))) === false, 'mode(pickOne) is refused outside rows of alike photos');
await L(() => window.luminaCanvas.arrange({ groupBy: 'similar' })); await wait(2400);
ok((await L(() => window.luminaCanvas.mode('pickOne'))) === true && (await L(() => window.luminaCanvas.current().mode)) === 'pickOne', 'mode(pickOne) is on'); await wait(1400);
ok(/Pick one/.test(await L(() => document.body.innerText)), 'the footer says the mode');
const pk = await L(() => { const l = __l(), La = l.layout(), rw = La.rows.find(r => r.r.m.cvKind === 'alike' && r.cells.length > 1), a = rw.cells[0].id, b = rw.cells[1].id; l.setState({ cur: b, marks: { ...l.state.marks, [a]: 'keep' } }); return { a, b, ids: rw.r.ids, ri: rw.ri, undo: l.state.undo.length }; }); await wait(200);
await page.keyboard.press('Shift+Enter'); await wait(300); await shot('real-9-pick-one');
const pk1 = await L(p => { const l = __l(), s = l.state, c = l.curCell(); return { kept: p.ids.filter(id => s.marks[id] === 'keep'), ri: c.ri, undo: s.undo.length }; }, pk);
ok(pk1.kept.join() === pk.b && pk1.ri > pk.ri && pk1.undo === pk.undo + 1, '⇧⏎ keeps the photo under the cursor, un-keeps the rest of its row, moves to the next row: one undo step', [pk, pk1]);
await page.keyboard.press('Meta+z'); await wait(300);
ok((await L(p => p.ids.filter(id => __l().state.marks[id] === 'keep').join(), pk)) === pk.a, '⌘Z puts the row back as it was');
await L(p => __l().setState({ cur: p.b }), pk); await wait(100); await page.keyboard.press('Shift+Enter'); await wait(300);
// lock
ok((await L(() => window.luminaCanvas.lock(true))) === true && (await L(() => window.luminaCanvas.current().lock)) === true, 'lock(true)'); await wait(300); await shot('real-10-locked');
ok((await heads()).some(h => /locked/.test(h)), 'a decided row says locked on its label', await heads());
await L(p => __l().setState({ cur: p.b }), pk); await wait(100);
await L(() => __l().decide('out')); await wait(200); await page.keyboard.press('Shift+Enter'); await wait(300);
ok((await L(p => p.ids.filter(id => __l().state.marks[id] === 'keep').join(), pk)) === pk.b && /locked/i.test(await L(() => __l().state.toast || '')), 'un-keep and ⇧⏎ change nothing in a locked row, and the footer says why');
await page.keyboard.press('Escape'); await wait(300);
ok((await L(() => window.luminaCanvas.current())) && (await L(() => window.luminaCanvas.current().mode)) === null && (await L(() => window.luminaCanvas.current().groupBy)) === 'similar', 'esc leaves pick one first; the arrangement stays');
await page.keyboard.press('Meta+z'); await wait(300);
ok((await L(() => window.luminaCanvas.current().lock)) === false, '⌘Z undoes the lock');
ok((await L(() => window.luminaCanvas.lock(true))) === true && (await L(() => window.luminaCanvas.lock(false))) === true && (await L(() => window.luminaCanvas.current().lock)) === false, 'lock(false) unlocks');
// drag and drop: press a tile, move, drop: onto a row (joins it), under a row (a row of its own), onto a stack (joins it), a frame out of its open stack; esc cancels; one ⌘Z undoes; M / ⇧M is the key twin
{ const { ctx: c2, page, errors: errors2 } = await open(browser, null, { app: false, size: [1440, 900], query: 'debug' });   // a page of its own: the sample shoot as it opens
  await page.evaluate(`window.__l = ${LOGIC}`); const L = (f, a) => page.evaluate(f, a);
  await L(() => { __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); }); await wait(500);
  const snap = () => L(() => { const l = __l(); return { rows: [...document.querySelectorAll('[data-lumina="row"]')].map(n => n.dataset.key + '@' + Math.round(n.getBoundingClientRect().top)).join(' '), tiles: [...document.querySelectorAll('[data-row] [data-tile]')].map(n => { const r = n.getBoundingClientRect(); return n.dataset.tile + '@' + Math.round(r.left) + ',' + Math.round(r.top); }).join(' '), order: l.data.order.join(',') }; });
  const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  const pt = sel => L(sel => { const n = document.querySelector(sel); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, b: r.bottom }; }, sel);
  const tileAt = id => pt('[data-row] [data-tile="' + id + '"]'), headAt = async rid => { const p = await pt('[data-row="' + rid + '"] [data-head]'); return p && { x: p.l + 80, y: p.y }; }, gapAt = async rid => { const p = await pt('[data-row="' + rid + '"]'); return p && { x: p.l + 300, y: p.b - 8 }; };
  const drag = async (from, to, o = {}) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 12, from.y + 12); await page.mouse.move(to.x, to.y, { steps: 6 }); await wait(80); const m = o.mid ? await o.mid() : null; if (o.esc) await page.keyboard.press('Escape'); await page.mouse.up(); await wait(450); return m; };
  const view = () => L(() => { const l = __l(), s = l.state; return { rows: l.data.R.map(r => [r.id, r.m.time, r.ids.join(',')]), mi: Object.fromEntries(l.data.order.map(id => [id, l.data.byId[id].mi])), undo: s.undo.length, redo: (s.redo || []).length, toast: s.toast || '', cuts: JSON.stringify(s.cuts || {}), dov: s.dov || null, ghost: !!document.querySelector('[data-lumina="drag-ghost"]'), moves: (window.luminaCanvas.current() || {}).moves || null, cur: s.cur, stacks: Object.fromEntries(Object.values(l.data.G).filter(g => g.frames.length > 1).map(g => [g.gid, g.frames.map(f => f.id).join(',')])) }; });
  const h0 = await view(), hs = await snap(), a = h0.rows[0][2].split(',')[0], r1 = h0.rows[1][0];
  // 1. home: onto the next row's head. Mid-drag: the ghost, the row lit, nothing moved yet
  const mid = await drag(await tileAt(a), await headAt(r1), { mid: async () => { await shot('dnd-1-mid'); return view(); } }); const v1 = await view(); await shot('dnd-1-after');
  ok(mid.ghost && mid.dov === 'h:' + r1 && mid.mi[a] === 0 && mid.undo === h0.undo, 'mid-drag: a ghost follows, the target row is lit, nothing has moved', [mid.ghost, mid.dov, mid.mi[a]]);
  ok(!v1.ghost && v1.dov === null && v1.mi[a] === 1 && v1.rows[1][2].split(',').includes(a) && v1.undo === h0.undo + 1 && /moved/i.test(v1.toast) && JSON.parse(v1.cuts)[a] && JSON.parse(v1.cuts)[a].to, 'dropped on a row: the photo joins it as the page\'s own move (cuts), one undo step', [v1.mi[a], v1.toast, v1.cuts]);
  await page.keyboard.press('Meta+z'); await wait(450); const v2 = await view(), s2 = await snap();
  ok(v2.undo === h0.undo && v2.cuts === h0.cuts && s2.rows === hs.rows && s2.tiles === hs.tiles, '⌘Z puts it back: rows and tiles as before');
  // 2. esc mid-drag cancels
  const v3 = await drag(await tileAt(a), await headAt(r1), { esc: true, mid: () => view() }); const v4 = await view();
  ok(v3.ghost && !v4.ghost && v4.dov === null && v4.mi[a] === 0 && v4.undo === h0.undo && v4.cuts === h0.cuts, 'esc during a drag cancels it: no change, no undo step', [v4.mi[a], v4.undo]);
  // 3. a drop that changes nothing changes nothing
  const v5 = await drag(await tileAt(a), await headAt(h0.rows[0][0])); ok(v5 === null && (await view()).undo === h0.undo && /same place/.test((await view()).toast), 'dropped on its own row: nothing moves, the footer says so', (await view()).toast);
  // 4. under a row: a row of its own
  await drag(await tileAt(a), await gapAt(h0.rows[0][0])); const v6 = await view();
  ok(v6.rows.length === h0.rows.length + 1 && v6.rows[1][2] === a && v6.undo === h0.undo + 1, 'dropped under a row: a new row of its own after it', [v6.rows.length, h0.rows.length, v6.rows[1]]);
  await page.keyboard.press('Meta+z'); await wait(450); ok((await view()).rows.length === h0.rows.length, '⌘Z takes the new row away');
  // 2b. onto a photo: its row is lit and the slot shows where the drop lands (at home, in time order), the drop joins the row
  const sg1 = await L(() => { const l = __l(), L = l.layout(), c = L.cells.find(c => c.t === 'single' && c.ri === 1); return c && c.id; });
  if (sg1) { const m2 = await drag(await tileAt(a), await tileAt(sg1), { mid: async () => ({ ...(await view()), slot: await L(() => { const n = document.querySelector('[data-lumina="drag-slot"]'); return n && n.style.opacity === '1' ? n.dataset.at : null; }) }) }); const v2b = await view();
    ok(m2.dov === 'h:' + h0.rows[1][0] && /^before:/.test(m2.slot || '') && v2b.mi[a] === 1 && v2b.undo === h0.undo + 1 && /Q undo/.test(v2b.toast), 'dropped on a photo: its row lit, the slot before the row\'s first photo (time order), the drop joins the row, the footer says Q undo', [m2.dov, m2.slot, v2b.mi[a], v2b.toast]);
    await page.keyboard.press('Meta+z'); await wait(450); ok((await view()).cuts === h0.cuts, '⌘Z puts it back'); }
  // 5. into a stack, and a frame out of its open stack (at home through the page's own splits: only the frame in hand leaves)
  const st = await L(() => { const l = __l(), L = l.layout(); const c = L.cells.find(c => c.t === 'stack' && c.ri === 0 && l.data.G[c.gid].frames.length >= 3); if (!c) return null; const g = l.data.G[c.gid]; const sg = L.cells.find(x => x.t === 'single' && x.ri === 0 && x.id !== c.id); return { gid: c.gid, cell: c.id, n: g.frames.length, last: g.frames[g.frames.length - 1].id, single: sg && sg.id }; });
  ok(!!st && !!st.single, 'the first row has a stack of 3+ and a single to try with', st);
  if (st) { await drag(await tileAt(st.single), await tileAt(st.cell)); const v7 = await view(); const g7 = Object.values(v7.stacks).find(v => v.split(',').includes(st.single));
    ok(g7 && g7.split(',').length === st.n + 1 && v7.undo === h0.undo + 1, 'dropped on a stack: the photo joins it', [g7, st.n]);
    await page.keyboard.press('Meta+z'); await wait(450); ok(JSON.stringify((await view()).stacks) === JSON.stringify(h0.stacks), '⌘Z: the stacks as they were');
    await L(gid => __l().openStack(gid), st.gid); await wait(400); const fr = await tileAt(st.last); await shot('dnd-5-open-stack');
    await drag(fr, await headAt(h0.rows[0][0])); const v8 = await view(); const g8 = v8.stacks[st.gid] || '';
    ok(!g8.split(',').includes(st.last) && v8.mi[st.last] === 0 && v8.undo === h0.undo + 1 && (await L(() => __l().state.open)) === null && JSON.parse(v8.cuts)[st.last] === true, 'a frame dragged out of its open stack onto the row is a photo of its own in it (at home: the page\'s own split)', [g8, st.last, v8.mi[st.last]]);
    await page.keyboard.press('Meta+z'); await wait(450); ok(JSON.stringify((await view()).stacks) === JSON.stringify(h0.stacks) && (await view()).undo === h0.undo, '⌘Z: back in its stack');
    await L(gid => __l().openStack(gid), st.gid); await wait(400); const midF = await L(gid => __l().data.G[gid].frames[1].id, st.gid), nxF = await L(gid => __l().data.G[gid].frames[2].id, st.gid);
    await drag(await tileAt(midF), await headAt(h0.rows[0][0])); const v8b = await view(), c8b = JSON.parse(v8b.cuts), stk = Object.values(v8b.stacks);
    ok(c8b[midF] === true && c8b[nxF] === true && !stk.some(v => v.split(',').includes(midF)) && stk.some(v => v.split(',').includes(nxF)) && v8b.mi[midF] === 0, 'a middle frame dragged out leaves alone: the frames after it stay a stack of their own', [c8b[midF], c8b[nxF], stk.length]);
    await page.keyboard.press('Meta+z'); await wait(450); ok(JSON.stringify((await view()).stacks) === JSON.stringify(h0.stacks) && (await view()).undo === h0.undo, '⌘Z: the stack whole again'); await L(() => __l().setState({ open: null })); }
  // 6. a locked row refuses, with the word
  const lk = await L(() => { const l = __l(), r = l.data.R[2], m = { ...l.state.marks }; r.ids.forEach(id => { m[id] = 'keep'; }); window.__seen0 = l.state.seen; l.setState({ marks: m, seen: {} }); /* rows the cursor passed are seen, and seen rows lock: only the kept row locks here */ return { rid: r.id, ids: r.ids }; }); await wait(100);
  ok((await L(() => window.luminaCanvas.lock(true))) === true && (await L(() => Object.keys(__l().cvLk() || {}).length)) === lk.ids.length, 'lock(true) on the one decided row'); await wait(300); const u9 = (await view()).undo;
  await drag(await tileAt(a), await headAt(lk.rid)); const v9 = await view();
  ok(v9.mi[a] === 0 && v9.undo === u9 && /locked/.test(v9.toast), 'dropped on a locked row: refused, the footer says locked', [v9.mi[a], v9.toast]);
  await L(() => { __l().undo(); const l = __l(), m = { ...l.state.marks }; Object.keys(m).forEach(id => { if (l.data.byId[id].mi === 2) delete m[id]; }); l.setState({ marks: m, seen: window.__seen0 }); }); await wait(300);
  // 7. the selection moves together
  const two = h0.rows[0][2].split(',').slice(0, 2); await L(ids => __l().setState({ sel: Object.fromEntries(ids.map(id => [id, true])), cur: ids[0] }), two); await wait(100);
  await drag(await tileAt(two[0]), await headAt(r1), { mid: async () => { await shot('dnd-7-two-mid'); } }); const v10 = await view();
  ok(two.every(id => v10.mi[id] === 1) && v10.undo === h0.undo + 1, 'a selection of two drags as one: both join the row, one undo step', [two.map(id => v10.mi[id]), v10.undo - h0.undo]);
  await page.keyboard.press('Meta+z'); await wait(450); { const vb = await view(); ok(two.every(id => vb.mi[id] === 0), '⌘Z brings both back'); }
  // 8. keys: M to the next row, ⇧M back, each one undo step
  await L(id => __l().setState({ sel: {}, cur: id }), a); await wait(100); await page.keyboard.press('m'); await wait(200); await page.keyboard.press('Enter'); await wait(450); const v11 = await view();
  ok(v11.mi[a] === 1 && v11.undo === h0.undo + 1 && v11.cur === a, 'M: the cursor\'s photo to the next row, the cursor with it', [v11.mi[a], v11.undo - h0.undo]);
  await page.keyboard.press('Shift+M'); await wait(200); await page.keyboard.press('Enter'); await wait(450); const v12 = await view(); ok(v12.mi[a] === 0 && v12.undo === h0.undo + 2, '⇧M: back to the row before', [v12.mi[a]]);
  await page.keyboard.press('Meta+z'); await wait(300); await page.keyboard.press('Meta+z'); await wait(450); ok((await view()).undo === h0.undo && (await snap()).rows === hs.rows, '⌘Z twice: as before');
  // 9. in an arrangement the move belongs to the step: current().moves; ⌘Z / ⇧⌘Z; reset drops it
  const byLens = await L(() => { const it = window.luminaCanvas.items(), by = {}; it.forEach(i => { (by[i.lens] = by[i.lens] || []).push(i.id); }); const ls = Object.keys(by).filter(k => by[k].length >= 6).slice(0, 2); return ls.map(k => by[k].slice(0, 6)); });
  ok(byLens.length === 2 && (await L(ids => window.luminaCanvas.arrange({ ids, groupBy: 'lens' }), byLens.flat())) === true, 'arrange: two lenses, 6 each'); await wait(500);
  const a0 = await view(), m1 = a0.rows[0][2].split(',').find(id => byLens.flat().includes(id)), r2 = a0.rows[1][0];
  await drag(await tileAt(m1), await headAt(r2), { mid: async () => { await shot('dnd-9-arranged-mid'); } }); const a1 = await view(); await shot('dnd-9-arranged-after');
  ok(a1.rows[1][2].split(',').includes(m1) && !a1.rows[0][2].split(',').includes(m1) && a1.moves && a1.moves.length === 1 && a1.moves[0].ids.join() === m1 && a1.undo === h0.undo + 1 && a1.cuts === h0.cuts, 'in rows by lens: the photo joins the other row, the step carries the move (current().moves), cuts untouched', [a1.moves, a1.rows.map(r => r[2].split(',').length)]);
  await page.keyboard.press('Meta+z'); await wait(450); const a2 = await view();
  ok(a2.rows[0][2] === a0.rows[0][2] && a2.rows[1][2] === a0.rows[1][2] && a2.moves.length === 0 && a2.redo === 1, '⌘Z: the rows as arranged, no move', [a2.moves, a2.redo]);
  await page.keyboard.press('Shift+Meta+z'); await wait(450); const a3 = await view(); ok(a3.rows[1][2].split(',').includes(m1) && a3.moves.length === 1, '⇧⌘Z: the move again');
  await drag(await tileAt(m1), await gapAt(r2)); const a4 = await view(); ok(a4.rows.length === a0.rows.length + 1 && a4.rows[2][2] === m1 && a4.moves.length === 2 && /^\d\d:\d\d$/.test(a4.rows[2][1]), 'under a row, arranged: a row of its own, named by its time', [a4.rows.map(r => [r[1], r[2].split(',').length]), a4.moves.length]);
  // into a stack and out again, arranged
  const sk = await L(() => { const l = __l(), L = l.layout(), c = L.cells.find(c => c.t === 'stack'), s = L.cells.find(c => c.t === 'single'); return c && s ? { gid: c.gid, cell: c.id, n: l.data.G[c.gid].frames.length, single: s.id } : null; });
  if (sk) { await drag(await tileAt(sk.single), await tileAt(sk.cell)); const a5 = await view(); const g5 = Object.values(a5.stacks).find(v => v.split(',').includes(sk.single));
    ok(g5 && g5.split(',').length === sk.n + 1 && a5.moves.length === 3 && a5.moves[2].stack, 'arranged, dropped on a stack: joins it', [g5, sk.n]);
    await L(gid => __l().openStack(gid), sk.gid); await wait(400); const rowOf = a5.rows.find(r => r[2].split(',').includes(sk.single))[0];
    await drag(await tileAt(sk.single), await headAt(rowOf)); const a6 = await view(); const g6 = Object.values(a6.stacks).find(v => v.split(',').includes(sk.single));
    ok(!g6 && a6.moves.length === 4 && a6.rows.find(r => r[2].split(',').includes(sk.single)), 'arranged, a frame dragged out of its open stack: on its own again', [g6, a6.moves.length]); await L(() => __l().setState({ open: null })); }
  else ok(false, 'arranged: a stack and a single to try with');
  ok((await L(() => window.luminaCanvas.reset())) === true, 'reset()'); await wait(500); const a7 = await view(), s7 = await snap();
  ok(a7.moves === null && s7.rows === hs.rows && s7.tiles === hs.tiles && a7.cuts === h0.cuts, 'reset: home as it was, the arranged moves gone, cuts untouched');
  await L(() => { while (__l().state.undo.length) __l().undo(); }); await wait(300); const s8 = await snap(), keys = t => t.rows.split(' ').map(x => x.split('@')[0]).join(' '); ok(keys(s8) === keys(hs) && s8.order === hs.order && (await view()).cuts === h0.cuts, 'every move undone: the rows, order and cuts as the page opened');
  ok(errors2.length === 0, 'no page errors on the drag page', errors2.slice(0, 3)); await c2.close(); }
await L(() => { while (__l().state.undo.length) __l().undo(); __l().setState({ marks: {} }); /* the keep set straight into state for pick one was never an undo step; with it gone the picks tray goes too (it comes with the first pick) */ delete window.lumina; window.luminaCanvas.reset(); }); await wait(500);
ok((await L(() => window.luminaCanvas.current())) === null && (await snap()).rows === home.rows, 'home again: the page as it was');
ok(!(await L(() => window.luminaCanvas.apply([{ op: 'keep', ids: ['f0'] }]))).ok, 'ops it does not own (keep, look) are left to the page');

// ---- the op contract (docs/ask-canvas/SPEC.md §3): every canvas op has a schema, can, preview, describe; do runs it the click's way; a program is one ⌘Z
{ const cv = (f, a) => L(f, a), canvasState = () => L(() => JSON.stringify(window.luminaCanvas.state()));
  const ops = await cv(() => window.luminaCanvas.ops());
  ok(ops.length >= 12 && ops.every(o => o.name && 'target' in o && typeof o.change === 'boolean' && ['view', 'page', 'mac'].includes(o.cost) && o.args && Array.isArray(o.need)), 'ops(): every op has target, change, cost, args, need', ops.map(o => o.name));
  for (const n of ['stacks', 'stack1', 'zoom', 'breaks', 'goto', 'move', 'join', 'split', 'select', 'photo', 'back', 'done']) ok(ops.some(o => o.name === n), 'ops(): ' + n);
  const can = o => cv(o => window.luminaCanvas.can(o), o);
  ok(/not a canvas step/.test(await can({ op: 'paint' })), 'can: an unknown op is refused');
  ok(/takes no colour/.test(await can({ op: 'stacks', v: 'open', colour: 'red' })), 'can: an unknown key is refused');
  ok(/zoom: v is not/.test(await can({ op: 'zoom', v: 'huge' })), 'can: a wrong type is refused');
  ok(/goto needs min/.test(await can({ op: 'goto' })), 'can: a missing key is refused');
  ok((await can({ op: 'stack1', v: 'fold' })) === 'no stack open', 'can: the page\'s own words (no stack open)');
  const two = await cv(() => __l().layout().cells.filter(c => c.t === 'single').slice(0, 2).map(c => c.id));
  ok((await can({ op: 'join', ids: two.slice(0, 1) })) === 'a stack takes two photos or more' && (await can({ op: 'join', ids: two })) === true, 'can: join takes two photos or more');
  // preview changes nothing
  const st0 = await snap(), c0 = await canvasState();
  const pv = await cv(two => ['stacks:open', 'zoom:1', 'breaks:3600', 'move', 'join', 'select', 'photo', 'done'].map(k => { const [op, v] = k.split(':'), o = { op }; if (op === 'stacks') o.v = v; if (op === 'zoom') o.v = +v; if (op === 'breaks') o.sec = +v; if (op === 'move') o.v = 1; if (['move', 'join', 'select', 'photo'].includes(op)) o.ids = two; return window.luminaCanvas.preview(o); }), two);
  await wait(200); const st1 = await snap();
  ok(pv.every(p => p.ok && typeof p.say === 'string' && p.say.length <= 40), 'preview: ok and a crumb ≤ 40 chars for each', pv);
  ok(pv.find(p => p.op === 'join').n === 2 && /into one stack · 2 photos/.test(pv.find(p => p.op === 'join').say), 'preview: join names its 2 photos');
  ok(st1.state === st0.state && st1.rows === st0.rows && st1.tiles === st0.tiles && (await canvasState()) === c0, 'preview: nothing on the page changed');
  ok((await cv(() => window.luminaCanvas.do({ op: 'zoom', v: 'huge' }))).ok === false && (await snap()).state === st0.state, 'do: a refused op changes nothing');
  // a step said = the click: the same canvas state either way, and ⌘Z restores it
  const byClick = await cv(async () => { const l = __l(), cur = l.state.cur; l.unfSet(true); await new Promise(r => setTimeout(r, 300)); const s = JSON.stringify(window.luminaCanvas.state()); l.setState({ unf: false, open: null, cur }); await new Promise(r => setTimeout(r, 300)); return s; });
  const r1 = await cv(() => window.luminaCanvas.do({ op: 'stacks', v: 'open' })); await wait(300); const byOp = await canvasState();
  ok(r1.ok && r1.crumb === 'every stack open' && byOp === byClick, 'do stacks open = the click (unfSet)', [byOp, byClick]);
  await page.keyboard.press('Meta+z'); await wait(400); ok((await canvasState()) === c0 && (await snap()).state === st0.state, '⌘Z after do: the canvas as it was');
  // a program: three steps, one transaction, one ⌘Z
  const u = await cv(() => __l().state.undo.length);
  await cv(() => new Promise(res => { const l = __l(); window.luminaCanvas.run([{ op: 'stacks', v: 'open' }, { op: 'zoom', v: 1 }, { op: 'breaks', sec: 3600 }], ({ u0 }) => { l.undoJoin(u0, 'ask · test program'); setTimeout(res, 300); }); })); await wait(300);
  const mid = await cv(() => window.luminaCanvas.state());
  ok(mid.unf && (await cv(() => __l().state.undo.length)) === u + 1, 'a program of 3 steps: all three ran, one undo step', mid);
  await page.keyboard.press('Meta+z'); await wait(500); const back = await snap();
  ok((await canvasState()) === c0 && back.rows.split(' ').map(x => x.split('@')[0]).join() === st0.rows.split(' ').map(x => x.split('@')[0]).join(), 'one ⌘Z undoes the whole program', [await canvasState(), c0]);
}
// ---- regions as queryable nodes (SPEC §1): signals' things, masks' sky / background, dust spots; measured only when asked, never changing the page
{ const st0 = await snap();
  const R = await L(async () => { const l = __l(); l._cvC = null; const W = window.lumina || (window.lumina = {}), keep = { s: W.signals, m: W.masks, d: W.dust }, asked = { s: 0, m: 0, d: 0 };
    W.signals = p => { asked.s++; return Promise.resolve({ v: 1, frame: { sharp: 0.6 }, things: [{ id: 'person-1', kind: 'person', box: [0.2, 0.1, 0.4, 0.8], area: 0.32, sharp: 0.7 }, { id: 'face-1', kind: 'face', of: 'person-1', box: [0.3, 0.15, 0.1, 0.12], eyes: 'open' }] }); };
    W.masks = p => { asked.m++; return Promise.resolve([{ id: 'person-1', kind: 'person', box: [0.2, 0.1, 0.4, 0.8], area: 0.3, outline: [] }, { id: 'sky', kind: 'sky', box: [0, 0, 1, 0.35], area: 0.3, outline: [] }]); };
    W.dust = paths => { asked.d++; return Promise.resolve({ photos: Object.fromEntries(paths.map((p, k) => [p, k === 0 ? [{ x: 0.5, y: 0.2, r: 0.01 }, { x: 0.7, y: 0.3, r: 0.02 }] : []])) }); };
    const ids = l.layout().cells.filter(c => c.t === 'single').slice(0, 3).map(c => c.id);
    const before = await window.luminaCanvas.regions({ ids });
    const all = await window.luminaCanvas.regions({ ids, measure: true }), n0 = { ...asked };
    const again = await window.luminaCanvas.regions({ ids, measure: true });
    const sky = await window.luminaCanvas.regions({ ids, kind: 'sky' }), faces = await window.luminaCanvas.regions({ ids, kind: 'face' }), dust = await window.luminaCanvas.regions({ ids, kind: 'dust' }), bad = await window.luminaCanvas.regions({ ids, kind: 'clouds' });
    W.signals = keep.s; W.masks = keep.m; W.dust = keep.d; if (!keep.s) delete W.signals; if (!keep.m) delete W.masks; if (!keep.d) delete W.dust;
    return { ids, before, all, again, n0, asked: { ...asked }, sky, faces, dust, bad }; });
  ok(R.before.nodes.length === 0 && R.before.measured === 0 && R.before.total === 3 && R.n0.s === 3, 'regions: nothing known until measured (measured 0 of 3), the Mac not asked without measure', [R.before, R.n0]);
  ok(R.all.measured === 3 && R.all.total === 3 && R.n0.s === 3 && R.n0.m === 3 && R.n0.d === 1, 'regions with measure: signals and masks once per photo, one dust search for all', R.n0);
  const kinds = [...new Set(R.all.nodes.map(n => n.kind))].sort().join();
  ok(kinds === 'dust,face,person,sky', 'regions: one node per thing: person, face (signals), sky (masks), dust spots', kinds);
  ok(R.all.nodes.filter(n => n.kind === 'person').length === 3 && R.all.nodes.every(n => n.box.length === 4 && n.box.every(v => v >= 0 && v <= 1) && n.photo && n.id.startsWith(n.photo + '#')), 'regions: masks\' person is the signals\' one (no double); every box a fraction, every id photo#thing', R.all.nodes.slice(0, 4));
  const f = R.all.nodes.find(n => n.kind === 'face'); ok(f && f.of === f.photo + '#person-1' && R.all.nodes.find(n => n.kind === 'person').sharp === 0.7, 'regions: a face names its person; a thing carries its sharpness', f);
  ok(R.asked.s === 3 && R.asked.m === 3 && R.asked.d === 1 && R.again.nodes.length === R.all.nodes.length, 'regions: asked again, measured once (cached)', R.asked);
  ok(R.sky.nodes.length === 3 && R.sky.nodes.every(n => n.src === 'masks') && R.faces.nodes.length === 3 && R.dust.nodes.length === 2 && R.dust.nodes.every(n => n.photo === R.ids[0]), 'regions by kind: sky 3, face 3, dust 2 on the one dusty photo', [R.sky.nodes.length, R.faces.nodes.length, R.dust.nodes.length]);
  ok(R.bad.nodes.length === 0 && /no region called clouds/.test(R.bad.why), 'regions: an unknown kind answers none, says why');
  const st1 = await snap(); ok(st1.state === st0.state && st1.rows === st0.rows && st1.tiles === st0.tiles, 'regions: the page is as it was');
  await L(() => { __l()._cvC = null; });
}
ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await ctx.close(); await browser.close();
console.log(fails.length ? '\nFAIL ' + fails.length : '\nPASS'); process.exit(fails.length ? 1 : 0);
