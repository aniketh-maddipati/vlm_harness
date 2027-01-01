// The owner's compound ask in one view (2026-12-03): "split by hour, separate out all mehendi or henna on hands from non and group them by similarity and rank by
// focus and overlay the focus squares and subjects; I just wanna know what's in and out and the scores for each and just toggle them on and off", on the real Pick
// page with the ask line and a 9-photo shoot over two days (lumina.match and lumina.signals stubbed, the quick match faster than the checked one):
//   ⏎ draws rows by the hour at once (≤ 300 ms), each hour split in / out by the image match (any of the words), in before out, ranked sharpest first, with the AF
//   point, the subject and a score chip on every tile; I / W / N turn each overlay off and on; the line says what is in and out and "in place".
// And split or mark (cvRule): a few photos are outlined on the main view (⌘↓ jumps), "… on top" splits into bands with a divider; nearly everything marks; nothing is hidden.
//   node Tests/web/compound-view.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('compound-view.mjs', 300);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
// photos 0, 1: mehendi; 2 and 5: henna on hands (5 leads the camera's burst 5–7); 3, 4: river; 0–3: street; 8: tower
const W = { mehendi: [0, 1], 'henna on hands': [2, 5], river: [3, 4], street: [0, 1, 2, 3], tower: [8] };
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = Object.fromEntries(Object.entries(W).map(([w, s]) => [w, s.includes(i) ? 0.6 : 0.001]));
  b.tags[rel(i)] = { labels: Object.keys(W).filter(w => W[w].includes(i) && !/ /.test(w)), faces: 0, text: [] }; } };
const { page, L, key, type, wait } = await start(true, { prep });
await wait(1200);
const ids = await L(() => { const d = __lumina.logic().data; return d.order.slice().sort((a, b) => d.byId[a].file.localeCompare(d.byId[b].file)); });
const IN = [0, 1, 2, 5].map(i => ids[i]);
// the quick match answers in 120 ms, the checked one in 900 ms; signals: sharpness per photo, a person with a face (eyes open 0.9)
const SH = [0.31, 0.72, 0.55, 0.12, 0.93, 0.44, 0.61, 0.25, 0.8];
await L(([ids, SH]) => { const Wl = window.lumina, m0 = Wl.match, l = __lumina.logic();
  Wl.match = o => new Promise(r => setTimeout(() => r(m0(o)), o.check === false ? 120 : 900));
  Wl.signals = p => new Promise(r => setTimeout(() => { const i = ids.findIndex(id => l.data.byId[id].path === p || l.data.byId[id].file === p.split('/').pop()), v = SH[i] ?? 0.5;
    r({ v: 1, size: [1536, 1024], frame: { sharp: v, exposure: 0, high: 0, hot: 0, low: 0, headroom: 0.2, streak: 0.1, angle: 0, detail: 0.05, area: 1 }, grid: { columns: 1, rows: 1, sharp: [v] },
      things: [{ id: 1, kind: 'face', of: 2, box: [0.42, 0.2, 0.1, 0.15], area: 0.015, sharp: v, eyes: 0.9 }, { id: 2, kind: 'person', box: [0.3, 0.15, 0.32, 0.7], area: 0.22, sharp: v }] }); }, 5));
  ids.forEach((id, i) => { if (i % 2 === 0) (l.real || []).forEach(p => { if (p.path === l.data.byId[id].path) p.af = [0.47, 0.3]; }); }); l._afR = null; l._cvC = null; }, [ids, SH]);
const fresh = () => L(() => { const l = __lumina.logic(); l._amC = {}; l._amWP = {}; l._amWt = {}; });
const reset = async () => { await L(() => { const l = __lumina.logic(); if (l.state.ask) l.askEnd(); l.setState({ ov: null, marks: {} }); try { window.luminaCanvas.reset(); } catch (_) {} }); await fresh(); await wait(300); };
const open = async () => { if (!(await L(() => { const a = __lumina.logic().state.ask; return !!a && !a.min && document.activeElement === __lumina.logic().askRef.current; }))) await key('Slash', 250); };
const rows = () => L(() => { const l = __lumina.logic(); return l.layout().rows.map(r => ({ t: r.r.m.time, ids: r.cells.map(c => c.id), all: r.r.ids.slice() })); });
const tiles = () => L(() => [...document.querySelectorAll('[data-tile]')].map(e => ({ id: e.dataset.tile, af: !!e.querySelector('[data-lumina="flaw-mark"][data-what="af"]'), sub: !!e.querySelector('[data-lumina="flaw-mark"][data-what="subject"]'), chip: [...new Set([...e.querySelectorAll('[data-lumina="tile-chips"] span')].map(x => x.textContent))].join(' | '), op: ((e.firstElementChild && e.firstElementChild.getAttribute('style') || '').match(/opacity:\s*([\d.]+)/) || [])[1] || '1' })));
const said = () => L(() => { const a = __lumina.logic().state.ask; return a && a.done ? a.done.report : ''; });

// 1. the compound ask: one view at once, the split filled in as the match lands
await reset();
const Q = "split by hour, separate out all mehendi or henna on hands from non and group them by similarity and rank by focus and overlay the focus squares and subjects; I just wanna know what's in and out and the scores for each and just toggle them on and off";
await open(); await L(q => { const l = __lumina.logic(); l.askType(q); }, Q); await wait(200);
const ms = await L(async () => { const l = __lumina.logic(), t0 = performance.now(); l.askGo(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const c = window.luminaCanvas.current(); return c && c.groupBy === 'hour' ? performance.now() - t0 : -1; });
ok(ms >= 0 && ms <= 300, '⏎ draws the rows by the hour at once (' + Math.round(ms) + ' ms, ≤ 300)', ms);
let c = await L(() => window.luminaCanvas.current());
ok(c.groupBy === 'hour' && c.alike && c.orderBy === 'sharp', 'one view: hour, alike stacked, sharpest first', c);
ok(c.ov && c.ov.af && c.ov.sub && c.ov.sc, 'the overlays asked for are on: AF point, subject, scores', c.ov);
const split300 = await L(async () => { const t0 = performance.now(); while (performance.now() - t0 < 600) { const c = window.luminaCanvas.current(); if (c && c.split) return performance.now() - t0; await new Promise(r => setTimeout(r, 10)); } return -1; });
ok(split300 >= 0, 'the quick match fills the in / out split in (' + Math.round(split300) + ' ms after the first draw)', split300);
await wait(1400);
c = await L(() => window.luminaCanvas.current()); let R = await rows();
const lab = 'mehendi / henna on hands';
ok(c.split && c.split.label === lab && c.split.n === 4, 'the checked match: 4 in (mehendi or henna on hands, any word)', c.split);
ok(R.map(r => r.t.replace('Sept', 'Sep')).join(' | ') === ['Tue 1 Sep · 10:00–11:00 · ' + lab, 'Tue 1 Sep · 10:00–11:00 · not ' + lab, 'Wed 2 Sep · 09:00–10:00 · ' + lab, 'Wed 2 Sep · 09:00–10:00 · not ' + lab].join(' | '), 'rows: each hour, in before out', R.map(r => r.t));
const inRows = R.filter(r => !/ · not /.test(r.t)).flatMap(r => r.all), outRows = R.filter(r => / · not /.test(r.t)).flatMap(r => r.all);
ok(IN.every(id => inRows.includes(id)) && [3, 4, 8].every(i => outRows.includes(ids[i])), 'what is in and out: the found photos in, the rest out (the burst goes with its frame 5)', { inRows, outRows });
await wait(800); R = await rows();
const sh = id => SH[ids.indexOf(id)], ranked = R.every(r => { const v = r.ids.map(sh); return v.every((x, k) => k === 0 || v[k - 1] >= x); });
ok(ranked, 'each row ranked by focus, sharpest first', R.map(r => r.ids.map(sh)));
let T = await tiles();
ok(T.filter(t => t.af).length >= 3 && T.filter(t => t.sub).length >= 5, 'overlays: the AF square on photos the camera named one for, the subject outlined', T);
ok(T.some(t => /focus \d+ · eyes 90/.test(t.chip)), 'a score chip per tile (focus, eyes)', T.map(t => t.chip));
const sy = await said();
ok(/4 mehendi \/ henna on hands · 5 not/.test(sy) && /in place/.test(sy), 'the line says what is in and out, and in place', sy);

// 2. one key per overlay: I the AF point, W the subject, N the scores
await L(() => document.activeElement && document.activeElement.blur()); await key('i', 250); T = await tiles();
ok(!T.some(t => t.af) && T.some(t => t.sub), 'I turns the AF point off, the subject stays', T);
await key('w', 250); T = await tiles(); ok(!T.some(t => t.sub) && T.some(t => /focus \d+/.test(t.chip)), 'W turns the subject off, the scores stay', T);
await key('n', 250); T = await tiles(); ok(!T.some(t => /focus \d+ · eyes/.test(t.chip)) && !(await L(() => __lumina.logic().state.ov)), 'N turns the scores off: nothing left on', T);
await key('i', 250); T = await tiles(); ok(T.filter(t => t.af).length >= 3, 'I again: the AF point is back', T);
await key('Meta+z', 400); c = await L(() => window.luminaCanvas.current());
ok(!c || !c.groupBy, '⌘Z puts the view back as it was', c);

// 3. split or mark (cvRule, owner 2026-12-03): no ask hides a photo; the first rule that fires
const find = async q => { await reset(); await open(); await type(q); await wait(300); await key('Enter', 0);
  // the stubbed checked match takes 900 ms itself, so wait for the view, not a clock (read at 900 ms it raced its own stub: "river" red now and then)
  await page.waitForFunction(() => { const c = window.luminaCanvas.current(), a = __lumina.logic().state.ask; return c && c.rule != null && a && a.done; }, null, { timeout: 8000 }).catch(() => {}); await wait(1000);
  return L(() => { const l = __lumina.logic(), c = window.luminaCanvas.current(); return { cur: c, cells: l.layout().cells.length, rep: l.state.ask && l.state.ask.done ? l.state.ask.done.report : '', at: l.state.cur, out: [...document.querySelectorAll('[data-tile]')].filter(e => /255, 210, 122/.test(getComputedStyle(e.firstElementChild).outlineColor) && getComputedStyle(e.firstElementChild).outlineStyle === 'solid').map(e => e.dataset.tile) }; }); };
let r = await find('river');
ok(r.cur && r.cur.hl && !r.cur.bands && r.cells === 9 && !/marked|rule|split/.test(r.rep) && r.cur.rule === 3, 'a few photos (one screen or less): marked on the main view, nothing hidden, no internal words in the line (rule in current())', r);
ok(r.out.length === 2 && r.out.every(id => [3, 4].map(i => ids[i]).includes(id)) && r.at === ids[3], '…the two outlined, the cursor on the first', r.out);
// leave the line with a click, as a person does: a blur without one gives the caret back on the next frame (by design), and the key raced it
{ const at = await L(() => { for (let y = innerHeight - 60; y > 80; y -= 12) for (let x = innerWidth - 30; x > 200; x -= 40) { const e = document.elementFromPoint(x, y); if (e && !e.closest('[data-tile],[data-lumina^="ask"],button,a,input,textarea') && getComputedStyle(e).cursor !== 'pointer') return { x, y }; } return null; });
  ok(!!at, 'an empty spot on the canvas to click', at); await page.mouse.click(at.x, at.y); await wait(200); ok(await L(() => document.activeElement !== __lumina.logic().askRef.current), 'the click leaves the line'); }
await key('Meta+ArrowDown', 300);
ok((await L(() => __lumina.logic().state.cur)) === ids[4], '⌘↓ jumps to the next marked photo', await L(() => __lumina.logic().state.cur));
// the click above closed the line: / opens it again with the caret in it
await key('Meta+ArrowUp', 300); await open(); await key('Meta+ArrowDown', 300); ok((await L(() => [__lumina.logic().state.cur, document.activeElement === __lumina.logic().askRef.current])).join() === ids[4] + ',true', '…and with the caret still in the ask line, where ⏎ leaves it', await L(() => __lumina.logic().state.cur));
await L(() => { const l = __lumina.logic(); l.__sn = l.cvScreenN; l.cvScreenN = () => 2; }); r = await find('street'); await L(() => { const l = __lumina.logic(); l.cvScreenN = l.__sn; });
const dv = await L(() => [...document.querySelectorAll('[data-lumina="band-divider"]')].map(e => e.textContent.trim()));
ok(r.cur && r.cur.bands && r.cur.bands.length === 2 && r.cells >= 8 && !/rule/.test(r.rep) && r.cur.rule === 6 && dv.length === 2, 'more than a screen, in a few rows: split into bands with a divider each, nothing hidden (rule 6)', [r, dv]);
const R4 = await L(ids => { const l = __lumina.logic(), sn = l.cvScreenN; l.cvScreenN = () => 2; const o = { most: l.cvRule(ids.slice(0, 8), 'x'), split: l.cvRule([ids[5], ids[6], ids[7]], 'x'), spread: l.cvRule([ids[0], ids[5], ids[8]], 'x'), none: l.cvRule([], 'x'), say: l.cvRule(ids.slice(0, 8), 'mark the street'), top: l.cvRule(ids.slice(0, 2), 'people on top') }; l.cvScreenN = sn; return o; }, ids);
ok(R4.most.kind === 'mark' && R4.most.rule === 4, 'nearly everything (≥ 85 %): marked (rule 4)', R4.most);
ok(R4.none.kind === 'none' && R4.say.kind === 'mark' && R4.say.rule === 1 && R4.top.kind === 'split' && R4.top.rule === 1, 'none: nothing changes (rule 2); "mark …" marks and "… on top" splits whatever the count (rule 1)', R4);
ok(R4.split.kind === 'split' && R4.split.rule === 6, 'otherwise (one burst, more than a screen): split (rule 6)', R4.split);
ok(['mark', 'split'].includes(R4.spread.kind), 'a set across the rows is decided (rule 5 or 6)', R4.spread);
await reset();
await finish();
