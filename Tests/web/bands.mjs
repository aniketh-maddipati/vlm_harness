// Bands (owner 2026-12-03: "no query should hide what isn't relevant, just push to below and create divider so that the rails are separate"), on the real
// Pick page with the ask line and a 9-photo shoot over two days:
//   luminaCanvas.arrange({bands:[{name, ids}]}): every photo once, the named band on top with its own time rows, a divider over each band
//   ("people · 4", "the rest · 5"), the rest last; the cursor crosses bands in reading order; a divider's click folds its band to bars and back;
//   current() names the bands; people-age's groupBy:'tier' is the same thing; esc goes home.
//   node Tests/web/bands.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('bands.mjs', 240);
const { page, L, key, wait } = await start(true, {});
await wait(1000);
const ids = await L(() => { const d = __lumina.logic().data; return d.order.slice().sort((a, b) => d.byId[a].file.localeCompare(d.byId[b].file)); });
const P = [0, 2, 5, 8].map(i => ids[i]);
const rows = () => L(() => { const l = __lumina.logic(); return l.layout().rows.filter(r => !r.hide).map(r => ({ t: r.r.m.time, band: r.r.m.band, ids: r.r.ids.slice(), bar: !!r.bar, div: r.r.m.div ? r.r.m.div.name : null, d10: l.data.byId[r.r.ids[0]].date10, sec: l.data.byId[r.r.ids[0]].sec })); });

// 1. two bands: every photo once, people on top
let drew = await L(P => window.luminaCanvas.arrange({ bands: [{ name: 'people', ids: P }] }), P); await wait(500);
ok(drew === true, 'arrange({bands}) draws');
let R = await rows(); const all = R.flatMap(r => r.ids);
ok(all.length === 9 && new Set(all).size === 9, 'every photo once, nothing hidden', all);
const b0 = R.filter(r => r.band === 0).flatMap(r => r.ids), b1 = R.filter(r => r.band === 1).flatMap(r => r.ids);
ok(b0.length >= 4 && P.every(id => b0.includes(id)) && R.findIndex(r => r.band === 1) > R.findLastIndex(r => r.band === 0), 'the people band first (a stack goes with any of its frames), the rest after', R);
const inOrder = k => { const t = R.filter(r => r.band === k).map(r => r.d10 + ' ' + r.sec); return t.every((x, i) => i === 0 || t[i - 1] <= x); };
ok(inOrder(0) && inOrder(1) && R.filter(r => r.band === 1)[0].d10 + R.filter(r => r.band === 1)[0].sec <= R.filter(r => r.band === 0).slice(-1)[0].d10 + R.filter(r => r.band === 0).slice(-1)[0].sec, 'each band keeps its own time rows (its rail starts again)', R.map(r => [r.band, r.d10, r.sec]));
const dv = await L(() => [...document.querySelectorAll('[data-lumina="band-divider"]')].map(e => e.textContent.trim()));
ok(dv.length === 2 && /^people · 4 of 9$/.test(dv[0]) && /^the rest · 5$/.test(dv[1]), 'a divider over each band, named, with its count (the top band: of the shoot)', dv);
const cur = await L(() => window.luminaCanvas.current());
ok(cur && cur.bands && cur.bands.length === 2 && cur.bands[0].name === 'people' && cur.bands[1].rest, 'current() names the bands', cur);

// 2. the cursor crosses bands in reading order
const cross = await L(() => { const l = __lumina.logic(), C = l.layout().cells, last0 = C.filter(c => l.layout().rows[c.ri].r.m.band === 0).pop(); l.setState({ cur: last0.id, open: null }); return last0.id; });
await L(() => document.activeElement && document.activeElement.blur()); await key('ArrowRight', 250);
const nx = await L(() => { const l = __lumina.logic(), c = l.curCell(); return c ? l.layout().rows[c.ri].r.m.band : null; });
ok(nx === 1, '→ from the last photo of the top band lands in the next band', [cross, nx]);

// 3. a divider's click folds its band to bars and back
await L(() => document.querySelectorAll('[data-lumina="band-divider"]')[1].click()); await wait(400);
R = await rows(); ok(R.filter(r => r.band === 1).every(r => r.bar) && R.filter(r => r.band === 0).every(r => !r.bar), 'a click on the rest\'s divider folds that band to bars', R.map(r => [r.band, r.bar]));
await L(() => document.querySelectorAll('[data-lumina="band-divider"]')[1].click()); await wait(400);
R = await rows(); ok(R.every(r => !r.bar), 'a second click unfolds it', R.map(r => [r.band, r.bar]));

// 4. tiers (people-age's shape) are bands: sure, a quiet maybe, the rest
drew = await L(ids => window.luminaCanvas.arrange({ groupBy: 'tier', tiers: [{ label: 'older relatives', ids: [ids[0], ids[1]] }, { label: 'maybe', ids: [ids[3]], quiet: true }] }), ids); await wait(400);
R = await rows();
ok(drew === true && R[0].t === 'older relatives' && R[0].ids.length === 2 && R[1].t === 'maybe' && R.slice(2).every(r => r.band === 2) && R.flatMap(r => r.ids).length === 9 && (await L(() => window.luminaCanvas.current().groupBy)) === 'tier', 'tiers (people-age): one row per tier named by its label, "maybe" quiet, the rest in its time rows; every photo once; groupBy tier', R.map(r => [r.t, r.ids.length, r.band]));

// 5. esc goes home: the page's own rows, no dividers
await L(() => document.activeElement && document.activeElement.blur()); await key('Escape', 400); await key('Escape', 400);
const home = await L(() => ({ cur: window.luminaCanvas.current(), dv: document.querySelectorAll('[data-lumina="band-divider"]').length }));
ok(!home.cur && home.dv === 0, 'esc goes home: no bands, no dividers', home);
await finish();
