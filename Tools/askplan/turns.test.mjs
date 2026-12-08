// node Tools/askplan/turns.test.mjs — typed turns: refine, replace, adjust, back, and no loop (React #185's talk)
import assert from 'assert/strict';
import { empty, dispatch, current, kindOf, MAX } from './turns.mjs';
import { reason, run } from './signals.mjs';

const items = Array.from({ length: 12 }, (_, i) => ({ id: 'p' + i, iso: 200 * (i + 1), lum: i / 12, faces: i % 3, face: { smile: i % 2 ? 0.8 : 0.1 }, golden: i >= 4, col: { w: (i - 6) / 20, h: Array(12).fill(0.02) } }));
// content words stand in for the line's other readers (the image match, the eyes pass)
const CONTENT = { 'golden hour': it => it.golden, 'the ones with people': it => it.faces > 0, 'smiling': it => it.face.smile > 0.5 };
const read = (x, base) => { if (typeof x !== 'string') return run({ steps: x.steps.map(s => ({ ...s })) }, base);
  const r = reason(x, base); if (r) return r; const k = Object.keys(CONTENT).find(w => x.includes(w)); if (!k) return null;
  const ids = base.filter(CONTENT[k]).map(it => it.id); return { ids, reply: k + ' · ' + ids.length, steps: [] }; };
let n = 0; const ok = (name, f) => { f(); n++; };
const talk = (...texts) => { let s = empty(); texts.forEach((t, i) => { s = dispatch(s, { seq: i + 1, text: t }, items, read); }); return s; };

ok('the #185 talk: three turns, each read once, sets shrink, nothing grows', () => {
  const s = talk('golden hour', 'only the ones with people', 'and smiling');
  assert.deepEqual(s.turns.map(t => t.kind), ['new', 'refine', 'refine']);
  assert.deepEqual(new Set(current(s).ids), new Set(items.filter(it => it.golden && it.faces > 0 && it.face.smile > 0.5).map(it => it.id)));
  assert.ok(s.turns.every(t => t.words.length <= 30));                  // no written-out line fed back in
});
ok('dispatching an applied turn again returns the same object (a re-render cannot loop)', () => {
  const s = talk('golden hour', 'only the ones with people', 'and smiling'); let x = s;
  for (let i = 0; i < 100; i++) x = dispatch(x, { seq: 3, text: 'and smiling' }, items, read);
  assert.equal(x, s);
});
ok('"no, …" replaces the last turn over its base', () => { const s = talk('least grainy', 'no, the warmest');
  assert.equal(s.turns.length, 1); assert.equal(current(s).kind, 'replace'); assert.equal(current(s).ids[0], 'p11'); });
ok('refine runs the new words over the last result only', () => { const s = talk('golden hour', 'of those, least grainy');
  assert.equal(current(s).ids[0], 'p4'); assert.equal(current(s).ids.length, 8); });
ok('flip / more / less change the last order, no reading', () => {
  assert.equal(current(talk('least grainy', 'flip it')).ids[0], 'p11');
  assert.equal(current(talk('the 4 least grainy', 'more')).ids.length, 8);
  assert.equal(current(talk('the 4 least grainy', 'less')).ids.length, 2); });
ok('undo that drops the last turn', () => { const s = talk('golden hour', 'only the ones with people', 'undo that'); assert.equal(s.turns.length, 1); });
ok('the chain never grows past MAX', () => { const s = talk(...Array.from({ length: 20 }, (_, i) => i % 2 ? 'flip it' : 'least grainy')); assert.ok(s.turns.length <= MAX); });
ok('kinds', () => { const s = talk('golden hour'); assert.equal(kindOf('nope, the dark ones', s).kind, 'replace'); assert.equal(kindOf('sharpest of those', s).kind, 'refine'); assert.equal(kindOf('warm ones', s).kind, 'new'); });
console.log('turns: ' + n + ' pass');
