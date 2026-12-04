// Bands (owner 2026-12-03: "put all the people on top and non people below" answered "can't do … yet"). The line reads "X on top", "X first,
//   then the rest", "split by X", "separate X from Y", "X at the bottom / last" as bands: the photos named in one, the rest in another, every photo
//   on screen in one, none hidden. The page hands them to luminaCanvas.arrange({bands:[{name, ids}], orderBy, intent}) (the shape agreed with
//   Fable: orderBy ranks inside each band, intent 'split' when the words place the photos, null when they only order them). Held here:
//   - with a canvas that has no bands yet: the view is put back and the line says what the split would be, no undo step;
//   - with one that has (a stand-in for Fable's, recording the call): the bands, their names and counts, ranked inside, one ⌘Z, the note "N · split";
//   - "blury"-style typos: ⏎ on a word one letter off a word the grammar reads runs the fixed ask (live-loop 889a4b75), the line keeps what was typed.
//   node Tests/web/ask-bands.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-bands.mjs', 240);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const prep = b => { b.tags = {}; for (let i = 0; i < 9; i++) b.tags[rel(i)] = { labels: i < 4 ? ['person', 'outdoor'] : ['outdoor', 'sky'], faces: i < 4 ? 1 : 0, text: [] }; };
const { ctx, st, L, key, type, wait } = await start(true, { prep });
await wait(1500);
const ask = async (q, ms = 900) => { await key('Escape', 150); await key('Escape', 150); await key('Slash', 250); await type(q); await key('Enter', ms); };
const read = () => L(() => { const l = __lumina.logic(), a = l.state.ask || {}, C = window.luminaCanvas, cur = C && C.current ? C.current() : null;
  return { q: a.q, why: a.why || '', note: a.done ? a.done.note : null, typed: a.done ? a.done.typed : null, undo: l.state.undo.length, cur: cur ? { ids: cur.ids ? cur.ids.length : null, bands: cur.bands || null } : null, calls: window.__bands || [] }; });
const plan = q => L(q => { const A = window.LuminaAsk, l = __lumina.logic(); const P = A.parse(q + ' ', A.context(l.askItems())); const p = A.plan(P.st, l.askItems(), A.context(l.askItems())); return { ok: p.ok, why: p.why, bands: (p.ops || []).filter(o => o.op === 'bands').map(o => ({ say: o.say, first: o.first, b: o.bands.map(b => b.name + '=' + b.ids.length) }))[0] || null }; }, q);

// the line's reading, on this shoot's tags (4 with people, 5 without)
const R = {
  'put all the people on top and non people below': ['with people=4', 'the rest=5'], 'people first, then the rest': ['with people=4', 'the rest=5'],
  'split by people': ['with people=4', 'the rest=5'], 'separate people from the rest': ['with people=4', 'the rest=5'],
  'people at the bottom': ['the rest=5', 'with people=4'], 'people last': ['the rest=5', 'with people=4'], 'no people on top': ['not with people=5', 'the rest=4'] };
for (const [q, want] of Object.entries(R)) { const p = await plan(q); ok(p.ok && p.bands && JSON.stringify(p.bands.b) === JSON.stringify(want), `"${q}": bands ${want.join(' / ')}`, p); }
{ const p = await plan('people on top'); ok(p.bands && p.bands.say === 'split', '"on top" places the photos: intent split', p); const f = await plan('people first'); ok(f.bands && f.bands.say === null, '"first" only orders: intent null (the canvas picks)', f); }
for (const q of ['newest first', 'eyes open first', 'split them up', 'the last 3']) { const p = await plan(q); ok(!p.bands, `"${q}": not bands (as before)`, p); }

// 1. the real canvas (bands since 7dd35c77): the split drawn, one undo step, ⌘Z takes it back
{ await ask('put all the people on top and non people below'); const s = await read(), b = (s.cur && s.cur.bands) || [];
  ok(s.undo === 1 && b.length >= 2 && b[0].name === 'with people' && b[0].n === 4 && /split/.test(s.note || ''), 'the canvas draws the bands: people (4), then the rest; one undo step; the note says split', s);
  await key('Meta+z', 400); const u = await read(); ok(u.undo === 0, '⌘Z takes it back', u); }

// 2. a canvas with bands (a stand-in for Fable's arrange({bands}), recording the call)
await L(() => { const C = window.luminaCanvas, ar = C.arrange.bind(C), cu = C.current.bind(C); let on = null; window.__bands = [];
  C.arrange = arg => { if (arg && arg.bands) { window.__bands.push(JSON.parse(JSON.stringify(arg))); on = { bands: arg.bands.map(b => ({ name: b.name, n: b.ids.length })), orderBy: arg.orderBy || null }; return true; } on = null; return ar(arg); };
  C.current = () => on || cu(); const rs = C.reset && C.reset.bind(C); if (rs) C.reset = () => { on = null; return rs(); }; });
{ await ask('put all the people on top and non people below'); const s = await read(), c = s.calls[s.calls.length - 1] || {};
  ok(c.bands && c.bands.length === 2 && c.bands[0].name === 'with people' && c.bands[0].ids.length === 4 && c.bands[1].ids.length === 5 && !c.ids && !c.groupBy, 'arrange({bands}): people (4), then the rest (5); no ids or groupBy beside them', c);
  ok(c.intent === 'split', 'intent split for "on top"', c.intent);
  ok(s.undo === 1 && s.typed === 'put all the people on top and non people below' && /split/.test(s.note || ''), 'one undo step; the line keeps the words; the note says split', s);
  await key('Meta+z', 400); const u = await read(); ok(u.undo === 0, '⌘Z takes it back', u); }
{ await ask('people on top, sharpest first'); const s = await read(), c = s.calls[s.calls.length - 1] || {};
  ok(c.bands && c.orderBy === 'sharp' && c.bands.every(b => b.ids.length), 'with a ranking: orderBy beside the bands (ranked inside each)', c); }

// 3. a typo of a grammar word: ⏎ runs the fixed word, the line keeps the typo
await key('Escape', 150); await key('Escape', 150); await L(() => { const l = __lumina.logic(); l.undo && l.state.undo.length && l.undo(); });
{ await L(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.slice(0, 2).map(id => [id, 'keep'])) }); }); await wait(200);
  await ask('keeprs', 1200); const s = await read(), b = await L(() => __lumina.logic().state.undo.slice(-1)[0] || null);
  ok(!/no photo looks like|can.t do/.test(s.why) && s.typed === 'keeprs', '"keeprs": read as keepers, the line keeps "keeprs"', s); }

await ctx.close();
await finish();
