// Look layers (2026-12-02): a camera base, a film and the clip's own look stacked; the camera a clip came from; the
// four films' presets in range. Read out of the page itself.
//
//   node --test Tests/web/skim-layers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const S = name => extractMethod(src, name, 'static ' + name + '(');
const films = src.slice(src.indexOf('  static FILMS = '), src.indexOf('];\n', src.indexOf('  static FILMS = ')) + 3);
const C = new Function('return class Component {\n' + films + ['lkDef', 'lkRange', 'lkGet', 'lkClean', 'lkFlat', 'lkStack', 'lkPts', 'lkCvClean', 'lkMaster', 'lkChain', 'lkSpline', 'camOf', 'filmPre'].map(S).join('\n') + '\n}')();

test('layers add up, clamped; nothing moved is no look', () => {
  assert.deepEqual(C.lkStack({temp:20, con:10}, {temp:15}, {con:-10, ev:0.5}), {temp:35, ev:0.5});
  assert.equal(C.lkStack({temp:80}, {temp:80}).temp, 100);
  assert.equal(C.lkStack(null, {}, undefined), null);
  assert.equal(C.lkStack({'grade.blend':60}, {'grade.blend':70})['grade.blend'], 80, 'blend adds as a move from its rest at 50');
});

test('a zone tint adds as a vector: the same hue doubles, opposite hues cancel', () => {
  const warm = {'grade.hi.h':40, 'grade.hi.s':10};
  const two = C.lkStack(warm, warm); assert.equal(two['grade.hi.h'], 40); assert.equal(two['grade.hi.s'], 20);
  assert.equal(C.lkStack(warm, {'grade.hi.h':220, 'grade.hi.s':10}), null);
  const mix = C.lkStack({'grade.sh.h':0, 'grade.sh.s':10}, {'grade.sh.h':90, 'grade.sh.s':10});
  assert.equal(mix['grade.sh.h'], 45); assert.ok(Math.abs(mix['grade.sh.s'] - 14.14) < 0.5);
});

test('the camera: the Mac\'s reading first, else the names the cameras give files', () => {
  assert.equal(C.camOf({name:'C0021.MP4'}).key, 'sony');
  assert.equal(C.camOf({name:'clip.mp4', profile:{source:'sidecar'}}).key, 'sony');
  assert.equal(C.camOf({name:'IMG_6412.MOV'}).key, 'phone');
  assert.equal(C.camOf({name:'DJI_0001.MP4'}).key, 'other');
  assert.equal(C.camOf({name:'renamed.mp4'}, 'phone').key, 'phone');
});

test('four films, Neutral first and empty, every preset value inside its slider', () => {
  assert.equal(C.FILMS.length, 4); assert.deepEqual(C.FILMS[0], ['Neutral', {}]);
  for (const [n, L] of C.FILMS) for (const p of Object.keys(L)) assert.equal(C.lkClean(p, L[p]), L[p], n + ' ' + p);
  assert.ok(C.FILMS.slice(1).every(([, L]) => L.temp > 0), 'the films after Neutral are warm');
  assert.deepEqual(C.filmPre('@film:1'), C.FILMS[1][1]); assert.notEqual(C.filmPre('@film:1'), C.FILMS[1][1], 'a copy');
});
