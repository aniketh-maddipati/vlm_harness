// The Reel's cuts (2026-12-02, step 5): variants stacked as lanes on the band, changed on the Reel (a shot dropped,
// moved, trimmed, copied in from another lane), and where a lane sits on the band. Read out of the page itself.
//
//   node --test Tests/web/skim-cuts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const S = name => extractMethod(src, name, 'static ' + name + '(');
const cut = src.match(/\n  static CUT = (\{[^;]*\});/); assert.ok(cut, 'in the page: CUT');
const C = new Function('return class Component {\n static RL = {near:0.6};\n static CUT = ' + cut[1] + ';\n' +
  ['reelSnap', 'cutLay', 'cutHit', 'cutName', 'cutShots', 'cutEdit', 'cutTake'].map(S).join('\n') + '\n}')();

const byId = {a:{dur:10, _i:0}, b:{dur:6, _i:1}, c:{dur:4, _i:2}};
const V = [{id:'a', a:1, b:3}, {id:'b', a:0, b:2}, {id:'c', a:0.5, b:2.5}];

test('lanes: the one on show is taller, the band grows a lane at a time, a height finds its lane', () => {
  const one = C.cutLay(1, 0), three = C.cutLay(3, 1);
  assert.equal(three.L[1].h, C.CUT.lane[0]); assert.equal(three.L[0].h, C.CUT.lane[1]);
  assert.ok(three.L[1].y > three.L[0].y + three.L[0].h && three.L[2].y > three.L[1].y + three.L[1].h, 'stacked, apart');
  assert.equal(three.H - one.H, 2 * (C.CUT.lane[1] + C.CUT.gap));
  assert.equal(C.cutHit(three, three.L[0].y + 1), 0); assert.equal(C.cutHit(three, three.L[1].y + 30), 1);
  assert.equal(C.cutHit(three, three.H - 2), 2, 'the beats row belongs to the last lane');
});

test('names: the first free letter', () => {
  assert.equal(C.cutName([]), 'A'); assert.equal(C.cutName([{name:'A'}, {name:'C'}]), 'B');
});

test('a variant plays in its own order, ranges kept inside their clips, shots of missing clips left out', () => {
  const s = C.cutShots([V[2], {id:'gone', a:0, b:1}, V[0], {id:'b', a:5.9, b:9}], byId, 0.5);
  assert.deepEqual(s.map(x => [x.id, x.k]), [['c', 0], ['a', 2], ['b', 3]]);
  assert.deepEqual([s[2].a, s[2].b], [5.5, 6], 'past the end: pulled in, still minLen long');
  const p = C.reelSnap(s, null, 0.5); assert.deepEqual(p.map(x => x.at), [0, 2, 4]); assert.equal(p[1].k, 2, 'the place in the variant goes through the snap');
});

test('drop, move and trim make a new list and leave the old one alone', () => {
  const was = JSON.stringify(V);
  assert.deepEqual(C.cutEdit(V, 'drop', 1, 0, 6, 0.5).map(x => x.id), ['a', 'c']);
  assert.deepEqual(C.cutEdit(V, 'move', 0, 1, 10, 0.5).map(x => x.id), ['b', 'a', 'c']);
  assert.deepEqual(C.cutEdit(V, 'move', 2, -2, 4, 0.5).map(x => x.id), ['c', 'a', 'b']);
  assert.equal(C.cutEdit(V, 'move', 2, 1, 4, 0.5), null, 'already last');
  assert.equal(C.cutEdit(V, 'trim', 0, 0.5, 10, 0.5)[0].b, 3.5);
  assert.equal(C.cutEdit(V, 'trim', 2, 9, 4, 0.5)[2].b, 4, 'not past the clip');
  assert.equal(C.cutEdit(V, 'trim', 0, -9, 10, 0.5)[0].b, 1.5, 'never under minLen');
  assert.equal(C.cutEdit(V, 'trim', 2, 0, 4, 0.5), null);
  assert.equal(C.cutEdit(V, 'drop', 7, 0, 4, 0.5), null);
  assert.equal(JSON.stringify(V), was);
});

test('a shot copied in lands where the reel is: before the first shot starting there or later', () => {
  const T = [V[0], V[1]], snapped = C.reelSnap(C.cutShots(T, byId, 0.5), null, 0.5);   // a at 0–2, b at 2–4
  const s = {id:'c', a:0.5, b:2.5};
  assert.deepEqual(C.cutTake(T, snapped, s, 2).shots.map(x => x.id), ['a', 'c', 'b']);
  assert.deepEqual(C.cutTake(T, snapped, s, 0).shots.map(x => x.id), ['c', 'a', 'b']);
  const end = C.cutTake(T, snapped, s, 3); assert.deepEqual(end.shots.map(x => x.id), ['a', 'b', 'c']); assert.equal(end.k, 2);
  assert.equal(T.length, 2, 'the old list untouched');
});
