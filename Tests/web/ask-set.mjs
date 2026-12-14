// One sentence for the whole shoot (owner 2026-12-14): a set on top, the rest by focus, auto from a base kelvin; short words edit it; one ⌘Z each.
//   node Tests/web/ask-set.mjs        LUMINA_SHOT=<dir> saves pictures
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-set.mjs', 240);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const prep = b => { b.tags = {}; for (let i = 0; i < 9; i++) b.tags[rel(i)] = { labels: i < 3 ? ['person', 'outdoor'] : ['outdoor', 'sky'], faces: i < 3 ? 1 : 0, text: [] }; };
const { page, L, key, type, wait, bridge } = await start(true, { prep });
await wait(1500); const shot = async n => { if (process.env.LUMINA_SHOT) await page.screenshot({ path: process.env.LUMINA_SHOT + '/' + n + '.png' }); };
const say = async (q, ms = 1500) => { await key('Slash', 250); await type(q); await key('Enter', ms); };
const read = () => L(() => { const l = __lumina.logic(), a = l.state.ask || {}, c = window.luminaCanvas.current() || {}, S = l.askSetOn(), E = JSON.parse(localStorage.getItem(l.editKey()) || '{}');
  return { view: l.state.view, why: a.why || '', note: a.done ? a.done.note : null, typed: a.done ? a.done.typed : null, undo: l.state.undo.length, bands: (c.bands || []).map(b => [b.name, b.n ?? (b.ids || []).length]), top: S ? S.top : null, must: S ? S.must : null, kept: l.kept().length, looks: E.looks || {}, tags: E.tags || {}, said: (window.__said || []).join(' | '), n: l.data.order.length }; });

// by hand first: one photo has an edit of the owner's, which nothing here may touch
const hand = await L(() => { const l = __lumina.logic(), id = l.data.order[4], k = l.editKey(); localStorage.setItem(k, JSON.stringify({ looks: { [id]: { ev: 1.1, con: 7 } }, tags: {}, keep: {}, done: {}, vers: {} })); l.loadEdited(); return id; });
const Q = 'lets pick 4 photos that capture the end to end and put them up top and that includes people and then for the others separate out into buckets based on focus quality and then apply auto but going from the warm 6600 white blaance and adjusting thigns accordingly';
await L(() => { const l = __lumina.logic(), f = l.say.bind(l); window.__said = []; l.say = t => { window.__said.push(String(t)); return f(t); }; });
await key('Slash', 250); await type(Q); await shot('0-typed');
{ const f = await L(() => { const e = document.querySelector('[data-lumina="ask"]'), l = document.querySelector('[data-lumina="ask-line"]').getBoundingClientRect(); return { v: e.value.length, over: e.scrollHeight - e.clientHeight, side: e.scrollWidth - e.clientWidth, h: l.height, bottom: l.bottom, win: innerHeight }; }); const say = await L(() => document.querySelector('[data-lumina="ask-say"]').textContent); ok(say === '4 across the shoot · people · the rest by focus · auto from 6600 K', 'while typing it says back what it heard', say); ok(f.over <= 2 && f.side <= 1 && f.h > 88 && f.bottom < f.win, 'a long sentence wraps: every word in view, the line grows', f); }
await key('Enter', 2500); let s = await read(); await shot('1-set');
ok(s.view === 'cull' && s.undo === 1 && s.typed === Q && !s.why, 'the whole sentence runs at once, Sort stays on screen, one undo step, the line keeps the words', s);
ok(s.bands[0] && s.bands[0][0] === 'the 4' && s.bands[0][1] === 4 && s.bands.length >= 2 && s.bands.reduce((a, b) => a + b[1], 0) === 9, 'the four on top, every other photo below in a bucket, none hidden', s.bands);
const drawn = await L(() => { const c = __lumina.logic().layout().cells; return c.slice(0, 4).map(x => x.id); }); ok(drawn.every(id => s.top.includes(id)), 'and they are the first row drawn', { drawn, top: s.top });
ok(s.kept === 0, 'nothing is marked kept by choosing');
const K = Object.entries(s.looks).filter(([k]) => k !== hand); ok(K.length === 8 && K.every(([k, l]) => l.wb >= 6200 && l.wb <= 6900 && l.con === 6 && s.tags[k] === 'auto'), 'auto on the other eight, white balance within 400 K of 6600', s.looks);
ok(JSON.stringify(s.looks[hand]) === '{"ev":1.1,"con":7}' && /1 you edited left alone/.test(s.said), 'the photo edited by hand is left alone, and it says so', { l: s.looks[hand], t: s.said });

{ const E = bridge.edited || []; ok(E.length >= 8 && E.some(x => /wb:6\d{3}/.test(JSON.stringify(x))), 'and the Sort tiles are asked of the Mac with their looks', E.slice(0, 2)); }

// a few words edit it
const top0 = s.top; await say('cooler', 1800); s = await read(); const wb = Object.entries(s.looks).filter(([k]) => k !== hand).map(([, l]) => l.wb);
ok(s.undo === 2 && JSON.stringify(s.top) === JSON.stringify(top0) && wb.length === 8 && wb.every(v => v >= 5900 && v <= 6600) && JSON.stringify(s.looks[hand]) === '{"ev":1.1,"con":7}', '"cooler": the same four, every look 300 K down, read again and not stacked', { wb, top: s.top });
await say('swap the second', 1500); s = await read(); ok(s.top.length === 4 && !s.top.includes(top0[1]) && s.top.filter(x => top0.includes(x)).length === 3, '"swap the second": one photo changes', { top0, top: s.top });
ok(s.top.every((x, i) => !i || +x.slice(1) > +s.top[i - 1].slice(1)), 'in shooting order still', s.top); await say('5', 1500); s = await read(); ok(s.top.length === 5 && s.bands[0][0] === 'the 5', '"5": one more', s.bands); await shot('2-edited');
// a follow-up lands on the set, at the tile size the last one had, however far down he had scrolled; the line says all of itself (found in the Mac app, 2026-12-14)
{ const g = () => L(() => { const l = __lumina.logic(), e = l.scrollRef.current; return { tsz: l.state.tsz, top: e.scrollTop, max: e.scrollHeight - e.clientHeight }; }), a = await g(); await L(() => { const e = __lumina.logic().scrollRef.current; e.scrollTop = e.scrollHeight; }); await wait(700);
  await say('cooler', 1200); const b = await g(); await say('warmer', 1200); const c = await g(); ok(b.tsz === a.tsz && c.tsz === a.tsz && b.top === 0 && c.top === 0, 'follow-ups keep one tile size and show the set', { a, b, c });
  await L(() => { const l = __lumina.logic(); l.undo(); l.undo(); }); await wait(500); const d = await g(); ok(d.tsz === a.tsz, 'and so does undo', d); await L(() => __lumina.logic().askMin()); await wait(400);
  const t = await L(() => { const e = document.querySelector('[data-lumina="ask-rest-t"]'); return e && { t: e.textContent, over: e.scrollHeight - e.clientHeight, side: e.scrollWidth - e.clientWidth }; }); ok(t && /across the shoot/.test(t.t) && /focus/.test(t.t) && t.over <= 1 && t.side <= 1, 'the resting line says the whole set, nothing cut', t); await shot('3-rest'); }
// undo walks back, redo forward
await key('Escape', 300); for (let i = 0; i < 2; i++) await L(() => __lumina.logic().undo()); await wait(500); s = await read(); ok(JSON.stringify(s.top) === JSON.stringify(top0), 'two undos: the four as they were', s.top);
await L(() => __lumina.logic().undo()); await wait(400); s = await read(); ok(Object.entries(s.looks).filter(([k]) => k !== hand).every(([, l]) => l.wb >= 6200), 'undo "cooler": 6600 again', s.looks);
await L(() => __lumina.logic().undo()); await wait(400); s = await read(); ok(s.undo === 0 && !s.bands.length && Object.keys(s.looks).length === 1 && s.looks[hand] && Object.keys(s.tags).length === 0, 'and the first: no set, no looks but the owner’s', s);
await L(() => __lumina.logic().redo()); await wait(500); s = await read(); ok(s.bands[0] && s.bands[0][0] === 'the 4' && Object.keys(s.looks).length === 9, 'redo brings the set and the looks back', s);
// the line's own asks still are
await L(() => __lumina.logic().undo()); await wait(300); await say('people on top', 1200); s = await read(); ok(s.bands[0] && s.bands[0][0] === 'with people' && !s.top, '"people on top" is the line’s as before', s.bands);
await key('Escape', 300); await key('Escape', 300);
await say('keep 3 that cover the whole day', 1500); s = await read(); ok(s.kept === 3 && s.top.length === 3, '"keep 3 that …" marks them kept', s);
await finish();
