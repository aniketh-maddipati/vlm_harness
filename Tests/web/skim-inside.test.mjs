// Inside the shape (2026-12-02): a clip's look graded differently inside its followed shape, feathered at the edge. The
// mask of a frame, how the inside look stacks, and the Reel's job with its second cube and track, read out of the page.
//
//   node --test Tests/web/skim-inside.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const S = name => extractMethod(src, name, 'static ' + name + '(');
const statics = ['lkDef', 'lkGet', 'lkClean', 'lkFlat', 'lkRange', 'lkU', 'lkHsv', 'lkRgb', 'lkTone', 'lkSpline', 'lkPts', 'lkCvClean', 'lkMaster', 'lkCvOf', 'lkChain', 'lkCurve', 'lkPx', 'lkSl3', 'lkIn', 'lkPreview', 'lkCubeData', 'lkStack', 'lkLocStack', 'lkBoxMean', 'lkLocPlane', 'reelShots'];
const C = new Function('return class Component {\n static LK_LOC = {feather:0.012, edge:320};\n' + statics.map(S).join('\n')
  + '\n static LK_HUES = ' + /static LK_HUES = (\[.*?\]);/.exec(src)[1] + ';\n static SL3T = ' + /static SL3T = (\[.*?\]);/.exec(src)[1] + ';\n static SL3M = ' + /static SL3M = (\[.*?\]);/.exec(src)[1] + ';\n}')();

const square = [[[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]]];
const mean = m => { let s = 0; for (const v of m.data) s += v; return s / m.data.length / 255; };

test('the mask of a frame: the outline filled, exact coverage, row 0 at the top', () => {
  const m = C.lkLocPlane(square, 64, 32, null, 0);
  assert.equal(m.w, 64); assert.equal(m.h, 32); assert.equal(m.data.length, 64 * 32);
  assert.equal(m.data[16 * 64 + 32], 255, 'the middle is inside');
  assert.equal(m.data[2 * 64 + 2], 0, 'the corner is outside');
  assert.ok(Math.abs(mean(m) - 0.25) < 0.002, 'a quarter of the frame: ' + mean(m));
  // a shape in the top half only: the top rows carry it (row 0 is the frame's top, as the video texture is uploaded)
  const top = C.lkLocPlane([[[0.1, 0.0], [0.9, 0.0], [0.9, 0.4], [0.1, 0.4]]], 40, 20, null, 0);
  assert.equal(top.data[1 * 40 + 20], 255); assert.equal(top.data[18 * 40 + 20], 0);
  // even-odd: a loop inside a loop is a hole
  const ring = C.lkLocPlane([square[0], [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]]], 64, 64, null, 0);
  assert.equal(ring.data[32 * 64 + 32], 0, 'the hole'); assert.equal(ring.data[20 * 64 + 20], 255, 'the ring');
  assert.ok(Math.abs(mean(ring) - 0.21) < 0.005, 'a quarter less a twenty-fifth: ' + mean(ring));
  // a partly covered pixel holds its share
  const half = C.lkLocPlane([[[0.0, 0.0], [0.5078125, 0.0], [0.5078125, 1.0], [0.0, 1.0]]], 64, 8, null, 0);   // 32.5 px wide
  assert.equal(half.data[32], 128, 'half a pixel: ' + half.data[32]); assert.equal(half.data[31], 255); assert.equal(half.data[33], 0);
  assert.deepEqual(C.lkLocPlane([], 8, 8, null, 0).data, new Uint8Array(64), 'no outline: nothing inside');
  assert.deepEqual(C.lkLocPlane([[[0.1, 0.1], [0.9, 0.9]]], 8, 8, null, 0).data, new Uint8Array(64), 'two points enclose nothing');
});

test('the feather softens the edge without moving it; the shape\'s edge grows, shrinks and softens as set', () => {
  const hard = C.lkLocPlane(square, 128, 128, null, 0), soft = C.lkLocPlane(square, 128, 128, null, 0.05);
  const row = m => Array.from(m.data.subarray(64 * 128, 65 * 128));
  const edge = r => r.findIndex(v => v >= 128);
  assert.ok(Math.abs(edge(row(soft)) - edge(row(hard))) <= 1, 'the half-way point stays at the edge');
  const ramp = row(soft).slice(20, 44);
  assert.ok(ramp.every((v, i) => !i || v >= ramp[i - 1]), 'a monotone ramp across the edge');
  assert.ok(ramp[0] < 10 && ramp[ramp.length - 1] > 245, 'from outside to inside over the feather: ' + ramp[0] + '…' + ramp[ramp.length - 1]);
  assert.ok(Math.abs(mean(soft) - mean(hard)) < 0.003, 'the same area under it');
  const grown = C.lkLocPlane(square, 128, 128, {grow:0.05, soft:0}, 0), shrunk = C.lkLocPlane(square, 128, 128, {grow:-0.05, soft:0}, 0);
  assert.ok(mean(grown) > mean(hard) * 1.25, 'grown: ' + mean(grown)); assert.ok(mean(shrunk) < mean(hard) * 0.8, 'shrunk: ' + mean(shrunk));
  assert.ok(grown.data.every(v => v === 0 || v === 255), 'grown with no softening: a hard edge');
  const softened = C.lkLocPlane(square, 128, 128, {grow:0, soft:0.04}, 0);
  assert.ok(softened.data.some(v => v > 20 && v < 235), 'softened: a ramp');
});

test('the inside look stacks over the clip\'s full look', () => {
  const full = {temp:10, con:8, 'grade.hi.h':40, 'grade.hi.s':10}, loc = {temp:12, ev:0.5, 'grade.hi.h':40, 'grade.hi.s':10};
  const L = C.lkLocStack(full, loc);
  assert.equal(L.temp, 22); assert.equal(L.con, 8); assert.equal(L.ev, 0.5); assert.equal(L['grade.hi.s'], 20); assert.equal(L['grade.hi.h'], 40);
  assert.equal(C.lkLocStack(full, null)['temp'], 10, 'no inside layer: the full look'); assert.equal(C.lkLocStack(null, null), null);
});

test('the Reel\'s job: one cube per distinct look, the inside cube and its track per shot, the patch by its path', () => {
  const S = [{id:'a', a:1, len:2}, {id:'b', a:0, len:3}, {id:'c', a:2, len:1}, {id:'d', a:0, len:1}];
  const info = {
    a:{path:'A.MP4', L:{temp:10}, mode:0, loc:{ev:0.5}, track:'trk-a', edge:{grow:0.01, soft:0}},
    b:{path:'B.MP4', L:{temp:10}, mode:0, loc:{ev:0.5}, track:'trk-b', edge:{grow:0, soft:0}, patch:'/Save/B patch.mov'},
    c:{path:'C.MP4', L:{}, mode:0, loc:{ev:0.5}, track:null},
    d:{path:'D.MOV', L:{}, mode:1, loc:null, track:'trk-d'},
  };
  const j = C.reelShots(S, s => info[s.id]);
  assert.equal(j.cubes.length, 3, 'outside (a, b), inside (a, b), the log preview (d)');
  assert.deepEqual(j.shots[0], {path:'A.MP4', a:1, len:2, cube:0, inside:1, matte:'trk-a', grow:0.01});
  assert.deepEqual(j.shots[1], {path:'B.MP4', a:0, len:3, cube:0, inside:1, matte:'trk-b', patch:'/Save/B patch.mov'});
  assert.deepEqual(j.shots[2], {path:'C.MP4', a:2, len:1}, 'an inside layer with no track on the Mac is left out');
  assert.deepEqual(j.shots[3], {path:'D.MOV', a:0, len:1, cube:2}, 'a track with no inside layer is just the clip');
  assert.ok(j.cubes.every(c => c.n === 33 && c.d.length === 33 * 33 * 33 * 3));
  const warm = j.cubes[1].d, plain = j.cubes[0].d, mid = (16 * 33 * 33 + 16 * 33 + 16) * 3;
  assert.ok(warm[mid] > plain[mid] && warm[mid + 1] > plain[mid + 1], 'the inside cube is half a stop up on the outside');
});

test('the page draws the inside pass through the mask and keeps the layer with the looks', () => {
  assert.match(src, /uniform sampler2D uVid, uLut, uMask;/);
  assert.match(src, /uMaskOn == 1 \? texture2D\(uMask, vUv\)\.r : 1\.0/);
  assert.match(src, /blendFuncSeparate\(gl\.SRC_ALPHA, gl\.ONE_MINUS_SRC_ALPHA, gl\.ZERO, gl\.ONE\)/, 'the canvas stays opaque under the feather');
  assert.match(src, /\['in', 'Inside'\]/, 'the layer tab, in the page\'s words');
  assert.match(src, /'@shape:' \+ cid\] = \{kind:/, 'the shape followed is saved with the inside layer');
  const to = extractMethod(src, 'lkTo', 'lkTo(c) {');
  assert.match(to, /this\.lkLocOn\(c\) \? 'in' : 'clip'/, 'the inside tab falls back to the clip when it has no shape');
});

test('healing: a shot whose clip has a Remove patch carries it by its path; the page says where the patch goes', () => {
  const S = [{id:'a', a:0, len:2}, {id:'b', a:1, len:1}];
  const info = {a:{path:'A.MP4', L:{}, mode:0, loc:null, track:null, patch:'/Save/A patch.mov'}, b:{path:'B.MP4', L:{}, mode:0, loc:{ev:1}, track:null, patch:'/Save/B patch.mov'}};
  const j = C.reelShots(S, s => info[s.id]);
  assert.deepEqual(j.shots[0], {path:'A.MP4', a:0, len:2, patch:'/Save/A patch.mov'}, 'no look: the clip and its patch');
  assert.deepEqual(j.shots[1], {path:'B.MP4', a:1, len:1, patch:'/Save/B patch.mov'}, 'an inside layer with no track on the Mac is left out, the patch stays');
  assert.equal(j.cubes.length, 0);
  assert.match(src, /over its clip in the next \.fcpxml and the Reel’s render/, 'the follow line says the patch is in the render too');
  assert.match(src, /still camera only\), as a layer for Final Cut next to the \.fcpxml, and in the Reel’s render/, 'the Remove button says so, and that it is still camera only');
  const trust = fs.readFileSync(new URL('../../docs/release/TRUST.md', import.meta.url), 'utf8');
  assert.match(trust, /\| `skimRender` \|[^\n]*the Remove patches `skimRemove` wrote, named by their paths, read only and only inside the Save to folder or a folder Skim was let into/, 'the TRUST row');
});
