// Create's magnet and its room (2026-12-07): an edge takes a target within reach, further for one the hand is moving
// toward, holds it until well away, and passes over when the hand is fast; Create opens at a zoom where the film's
// middling shot is wide enough to hold. Read out of the page itself.
//
//   node --test Tests/web/skim-magnet.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const S = name => extractMethod(src, name, 'static ' + name + '(');
const lit = n => { const m = src.match(new RegExp('\\n  static ' + n + ' = (\\{[^;]*\\});')); assert.ok(m, 'in the page: ' + n); return m[1]; };
const C = new Function('return class Component {\n static ED = ' + lit('ED') + ';\n static RLZ = ' + lit('RLZ') + ';\n static CUT = ' + lit('CUT') + ';\n' + ['cutSnapT', 'cutMagnet', 'roomZ', 'skWords'].map(S).join('\n') + '\n}')();
const W = 1000, L = 100, px = n => n * L / W, E = C.ED;   // 10 px a second

test('reach: a still hand takes a target within snapPx, not past it', () => {
  assert.deepEqual(C.cutMagnet(50 + px(E.snapPx - 1), [50], W, L, null, 0), {t:50, on:true, passed:false});
  assert.equal(C.cutMagnet(50 + px(E.snapPx + 1), [50], W, L, null, 0).on, false);
  assert.equal(C.cutMagnet(50, [50], W, L, null, 0).on, true, 'on it is on it');
});
test('direction: a target ahead is taken from further, one behind only from close', () => {
  const far = E.snapPx * E.ahead - 1, v = 300;
  assert.equal(C.cutMagnet(50 - px(far), [50], W, L, null, v).on, true, 'moving toward it');
  assert.equal(C.cutMagnet(50 + px(far), [50], W, L, null, v).on, false, 'the same distance, moving away');
  assert.equal(C.cutMagnet(50 + px(E.snapPx * E.behind + 1), [50], W, L, null, v).on, false, 'just left behind: not taken back');
  assert.equal(C.cutMagnet(50 + px(E.snapPx * E.behind - 1), [50], W, L, null, v).on, true);
  assert.equal(C.cutMagnet(50 - px(far), [50], W, L, null, E.slowPx - 1).on, false, 'too slow to have a direction: plain reach');
});
test('hold: once taken it stays until holdPx away, unless another is in reach', () => {
  assert.equal(C.cutMagnet(50 + px(E.holdPx - 1), [50], W, L, 50, 200).t, 50);
  assert.equal(C.cutMagnet(50 + px(E.holdPx + 1), [50], W, L, 50, 200).on, false);
  assert.equal(C.cutMagnet(50 + px(12), [50, 50 + px(14)], W, L, 50, 200).t, 50 + px(14), 'the next one, nearer and ahead, takes over');
  assert.equal(C.cutMagnet(50 + px(E.holdPx - 1), [50], W, L, 50, E.fastPx * 2).t, 50, 'a held edge is kept even at speed');
});
test('speed: a fast hand passes over, and says it passed something', () => {
  assert.deepEqual(C.cutMagnet(50 + px(2), [50], W, L, null, E.fastPx + 1), {t:50 + px(2), on:false, passed:true});
  assert.equal(C.cutMagnet(80, [50], W, L, null, E.fastPx + 1).passed, false, 'nothing near: nothing passed');
});
test('room: the zoom that makes the middling shot wide enough to hold', () => {
  assert.equal(C.roomZ([4, 4, 4, 4], 16, 1360, E && C.RLZ.roomy, C.RLZ.max), 1, 'four shots across 1360 px are 340 px each');
  const lens = Array.from({length:40}, (_, i) => 1 + (i % 3)), span = lens.reduce((a, x) => a + x, 0), z = C.roomZ(lens, span, 1360, C.RLZ.roomy, C.RLZ.max);
  assert.ok(z > 1 && Math.abs(2 / span * 1360 * z - C.RLZ.roomy) < 1e-6, 'forty shots: the 2 s one is ' + C.RLZ.roomy + ' px (zoom ' + z.toFixed(2) + ')');
  assert.equal(C.roomZ([], 0, 1360, C.RLZ.roomy, C.RLZ.max), 1); assert.equal(C.roomZ([0.01], 3600, 1360, C.RLZ.roomy, C.RLZ.max), C.RLZ.max, 'never past the most the band zooms');
  assert.ok(C.CUT.lane[0] >= 100 && C.CUT.lane[0] > 3 * C.CUT.lane[1], 'the lane on show is thick, the others thin');
});
test('words for the band: the view, the playhead, a shot out or back; anything else is the planner’s', () => {
  const w = q => C.skWords(q);
  assert.deepEqual(w('Zoom in.'), {op:'zoom', to:'in'}); assert.deepEqual(w('wider'), {op:'zoom', to:'in'}); assert.deepEqual(w('zoom out'), {op:'zoom', to:'out'});
  assert.deepEqual(w('the whole film'), {op:'zoom', to:'film'}); assert.deepEqual(w('show me the whole cut'), {op:'zoom', to:'film'}); assert.deepEqual(w('room'), {op:'zoom', to:'room'});
  assert.deepEqual(w('go to shot 3'), {op:'go', shot:3}); assert.deepEqual(w('shot 12'), {op:'go', shot:12}); assert.deepEqual(w('to the second shot'), {op:'go', shot:2});
  assert.deepEqual(w('shot 3 out'), {op:'shot', k:3}); assert.deepEqual(w('take shot two off'), {op:'shot', k:2}); assert.deepEqual(w('take out shot 4'), {op:'shot', k:4}); assert.deepEqual(w('the first one out'), {op:'shot', k:1}); assert.deepEqual(w('without shot 2'), {op:'shot', k:2});
  assert.deepEqual(w('take this out'), {op:'shot'}); assert.deepEqual(w('put it back'), {op:'shot', on:true}); assert.deepEqual(w('bring that back in'), {op:'shot', on:true});
  for (const q of ['the elk, then the river at golden hour', 'trim every shot to 2 seconds', 'drop this shot', 'try it with song B', 'a wider shot of the lake', 'zoom in on the elk', 'shot 3 then shot 1', '']) assert.equal(w(q), null, q);
});
