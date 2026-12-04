// node Tools/askplan/signals.test.mjs — the word → signal reasoning on a synthetic shoot (Linux too, no model)
import assert from 'assert/strict';
import { reason, read, card } from './signals.mjs';

const isos = [400, 3200, 3200, 4000, 4000, 5000, 8000, 12800, 12800], T0 = new Date(2026, 10, 29, 9, 0).getTime();
const items = isos.map((iso, i) => ({ id: 'p' + i, iso, exp: 1 / (25 + i * 60), fnum: 2.8, fl: [28, 28, 35, 50, 75, 28, 75, 50, 35][i], lum: 0.03 + i * 0.04,
  col: { w: (i - 3) / 30, h: Array(12).fill(0.01 * (9 - i)) }, date: T0 + i * 60000, sharp: 0.2 + 0.08 * i, faces: i % 3, tags: ['night'], kept: false }));
let n = 0; const ok = (name, f) => { f(); n++; };
const ids = (q, L) => reason(q, items, L).ids;

ok('least grainy: every photo, ISO ascending, the range on the line', () => { const r = reason('least grainy', items);
  assert.deepEqual(r.ids.slice(0, 3), ['p0', 'p1', 'p2']); assert.equal(r.ids.length, 9); assert.equal(r.reply, 'least grainy first · by ISO · ISO 400–12800'); });
ok('grainiest / most grainy / cleanest turn the order', () => { assert.equal(ids('grainiest')[0], 'p7'); assert.equal(ids('most grainy')[0], 'p7'); assert.equal(ids('cleanest')[0], 'p0'); });
ok('grainy alone is the fitted band (past ISO 3200), ordered within', () => { const r = reason('grainy', items); assert.deepEqual(new Set(r.ids), new Set(['p3', 'p4', 'p5', 'p6', 'p7', 'p8'])); assert.match(r.reply, /^grainy \(past ISO 3200/); });
ok('not grainy is the other side', () => assert.deepEqual(new Set(ids('not grainy')), new Set(['p0', 'p1', 'p2'])));
ok('a count: the 3 least grainy, the least grainy one', () => { assert.deepEqual(ids('the 3 least grainy'), ['p0', 'p1', 'p2']); assert.deepEqual(ids('the least grainy one'), ['p0']); });
ok('compound: a band then an order', () => { const r = reason('dark and least grainy', items); assert.ok(r.ids.every(id => +id.slice(1) <= 3)); assert.equal(r.ids[0], 'p0'); });
ok('never none: an empty band falls back to the order and says so', () => { const r = reason('shaky', items); assert.equal(r.ids.length, 9); assert.match(r.reply, /^none shaky .*so ordered/); });
ok('typos and forms: grainey, punchiest, busiest', () => { assert.ok(read('grainey')); assert.equal(read('the punchiest').steps.at(-1).sig, 'colour'); assert.equal(read('busiest').steps.at(-1).op, 'order'); });
ok('a look move stays the grammar\'s; "the warmer ones" is ours', () => { assert.equal(read('make them warmer'), null); assert.equal(read('the warmer ones').steps.at(-1).sig, 'warm'); });
ok('a word the table lacks reads through what the one call learned', () => { assert.equal(read('least dramatic'), null);
  const r = reason('least dramatic', items, [{ word: 'dramatic', sig: 'light', dir: -1 }]); assert.equal(r.ids[0], 'p8'); assert.match(r.reply, /^least dramatic first/); });
ok('unmeasured is said, never guessed', () => assert.match(reason('tilted', items).reply, /^tilt not measured/));
ok('ask-see measures: tilt ±2°, clutter cuts, measured noise beats ISO when the shoot has it, said', () => {
  const S = items.map((it, i) => ({ ...it, tilt: [0.3, -2.5, 1, 4, null, -0.5, 2.2, 0, 1.9][i], clutter: i / 9, noise: [0.3, 0.05, 0.1, 0.02, 0.4, 0.01, 0.25, 0.12, 0.08][i] }));
  assert.deepEqual(new Set(reason('tilted', S).ids), new Set(['p1', 'p3', 'p6']));
  assert.deepEqual(new Set(reason('busy', S).ids), new Set(['p7', 'p8'])); assert.deepEqual(new Set(reason('calm', S).ids), new Set(['p0', 'p1', 'p2', 'p3']));
  const g = reason('least grainy', S); assert.equal(g.ids[0], 'p5'); assert.match(g.reply, /least grainy first · by measured noise · grain 1–40 · ISO /);
  assert.deepEqual(new Set(reason('grainy', S).ids), new Set(['p0', 'p4', 'p6'])); });
ok('the card names every measured signal with its range', () => { const c = card(items); assert.match(c, /grain: ISO 400–12800/); assert.match(c, /focal: 28 mm–75 mm/); });
ok('two senses with spread on both: the question card, never chips', () => { const its = items.map((it, i) => ({ ...it, clutter: i / 10 })); const r = reason('clean ones', its);
  assert.ok(r.ask); assert.deepEqual(r.ask.choices, ['less noise', 'less clutter']); assert.equal(r.ids, null); });
ok('two senses, the shoot supports one: take it and say so', () => { const r = reason('clean ones', items); assert.ok(!r.ask); assert.equal(r.ids[0], 'p0'); assert.match(r.reply, /assumed less noise/); });
ok('only the shipped views: sharp · soft and people · details · venue; any other sort falls back to filter + order', () => {
  const r = reason('sort these by how sharp', items); assert.equal(r.view, 'sharp · soft'); assert.deepEqual(r.spec, { v: 1, layout: 'clusters', group: 'focus', order: 'sharpness', overlays: ['count'] });
  const p = reason('people vs details vs venue', items); assert.equal(p.view, 'people · details · venue'); assert.equal(p.spec.group, 'subject');
  const g = reason('sort them by noise level', items); assert.equal(g.spec, undefined); assert.equal(g.ids[0], 'p0'); assert.match(g.reply, /first · by ISO/);
  assert.equal(reason('least grainy', items).intent, 'filter'); });
ok('the reply names what it assumed', () => assert.match(reason('warmest', items).reply, /warmest first · by warmth/));
console.log('signals: ' + n + ' pass');
// canvas-views' spec v1, checked against its schema when the shared file is there (keys, enums, sections ≤ 8)
import fs from 'fs';
{ const F = process.env.HOME + '/Library/Application Support/Claude/side-session-notes/local_64c9d701-5a4d-4e6b-8d5a-d26e56bf21fa/canvas-views-schema.json';
  const sp = reason('dark ones, sorted by sharpness', items).spec; assert.ok(sp.on && sp.on.ids.length < items.length);
  if (fs.existsSync(F)) { const S = JSON.parse(fs.readFileSync(F)).schema, P = S.properties;
    for (const k of Object.keys(sp)) assert.ok(P[k], 'key ' + k); if (sp.order) assert.ok(P.order.enum.includes(sp.order), 'order given');  assert.ok(P.layout.enum.includes(sp.layout));
    sp.overlays.forEach(o => assert.ok(P.overlays.items.enum.includes(o))); assert.ok(P.group.enum.includes(sp.group));
    const cat = JSON.parse(fs.readFileSync(F)).catalog; for (const k of ['sharp · soft', 'people · details · venue']) assert.ok(cat.find(c => c.name === k), 'in catalog: ' + k);
    console.log('views: spec fits luminaViews.schema'); } }
// the page's own ship gate (canvas-views f542de9b: shipped() refuses caption, words, sections, per, n …) once lumina-views.js is in the tree
{ const L = new URL('../../design/handoff/lumina-cull/lumina-views.js', import.meta.url).pathname, Vp = process.env.LUMINA_VIEWS_JS || L;
  if (fs.existsSync(Vp)) { const { createRequire } = await import('node:module'); const V = createRequire(import.meta.url)(Vp);
    for (const q of ['sort these by how sharp', 'separate the soft ones', 'dark ones, sorted by sharpness', 'people vs details vs venue', 'split into people, details and venue']) {
      const r = reason(q, items); assert.ok(r.spec, 'a view for ' + q); assert.ok(V.shipped(r.spec), 'shipped: ' + q + ' ' + JSON.stringify(r.spec)); assert.ok(V.validate(r.spec).ok, 'valid: ' + q); }
    console.log('views: every spec passes the page\'s ship gate'); } }
