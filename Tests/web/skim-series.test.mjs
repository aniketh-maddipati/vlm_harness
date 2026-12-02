// Measures along a clip (the series) in the Skim page: when the moments are, how movement is told from a change of
// exposure, and the series as LuminaAsk.span's samples. The plain functions are read out of the page.
//
//   node --test Tests/web/skim-series.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PAGE, extractMethod } from './skim-export.mjs';

const PAGE_PATH = typeof PAGE === 'string' ? PAGE : fileURLToPath(PAGE), src = fs.readFileSync(PAGE_PATH, 'utf8');
const C = {};
for (const [name, args] of [['serTimes', 'dur, step, cap'], ['serThumb', 'im'], ['serMove', 'a, b'], ['serBuild', 'rows, dur'], ['serSamples', 'S']]) {
  const body = extractMethod(src, name, 'static ' + name + '(' + args + ') {').replace(/^static /, 'function ');
  C[name] = new Function('Component', 'return ' + body)(C);
}
const SPAN = createRequire(import.meta.url)(path.join(path.dirname(PAGE_PATH), '../lumina-cull/lumina-ask.js')).span;

test('moments: every half second, evenly, inside the clip; a long clip is measured wider apart', () => {
  assert.deepEqual(C.serTimes(2), [0.25, 0.75, 1.25, 1.75]);
  assert.deepEqual(C.serTimes(0.2), [0.1]);
  assert.deepEqual(C.serTimes(0), []);
  const L = C.serTimes(600); assert.equal(L.length, 240); assert.equal(L[0], 1.25); assert.ok(L[239] < 600);
  assert.equal(C.serTimes(10, 1).length, 10);
});

const img = f => { const W = 320, H = 180, D = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = f(x, y), i = (y * W + x) * 4; D[i] = D[i + 1] = D[i + 2] = v; D[i + 3] = 255; } return {data:D, width:W, height:H}; };
const bars = sh => img(x => (Math.floor((x + sh) / 40) % 2 ? 200 : 40));

test('movement is a change in the picture, not in its brightness', () => {
  const a = C.serThumb(bars(0)); assert.equal(a.length, 144);
  assert.equal(C.serMove(a, a), 0);
  const brighter = C.serThumb(img(x => (Math.floor(x / 40) % 2 ? 230 : 70)));
  assert.ok(C.serMove(a, brighter) < 0.01, 'the same picture a little brighter: ' + C.serMove(a, brighter));
  assert.ok(C.serMove(a, C.serThumb(bars(40))) > 0.2, 'the bars moved over: ' + C.serMove(a, C.serThumb(bars(40))));
  assert.equal(C.serMove(a, null), null);
});

test('a series from rows: in time order, one row per moment, the chips’ own sharpness and exposure', () => {
  const th = C.serThumb(bars(0)), th2 = C.serThumb(bars(40));
  const S = C.serBuild([{t:1.5, lap:0.01, mean:0.46, th:th2}, {t:0.5, lap:0.05, mean:0.46, th}, {t:0.5, lap:0.05, mean:0.46, th}, {t:2.5, lap:0.2, mean:0.23, th:th2}], 3);
  assert.deepEqual([S.state, S.n, S.t, S.sharp, S.ev], ['ready', 3, [0.5, 1.5, 2.5], [1, 0.2, 1], [0, 0, -2.2]]);
  assert.ok(S.move[1] > 0.2 && S.move[2] === 0 && S.move[0] === S.move[1]);
  assert.deepEqual(C.serBuild([], 3), {state:'unreliable'});
  assert.deepEqual(C.serSamples({state:'unreliable'}), []);
});

test('a series becomes parts: sharp for 4 s, soft for 4 s, sharp again; the camera still at the end', () => {
  const th = k => C.serThumb(bars(k)), rows = C.serTimes(12).map((t, i) => ({t, lap:t >= 4 && t < 8 ? 0.005 : 0.04, mean:0.46, th:th(t < 9 ? i * 13 : 9 * 26)}));
  const S = C.serBuild(rows, 12), M = C.serSamples(S); assert.equal(M.length, 24);
  assert.deepEqual(SPAN.runs(M, s => s.sharp >= 0.35, 12), [[0, 4], [8, 12]]);
  assert.deepEqual(SPAN.runs(M, s => s.sharp < 0.35, 12), [[4, 8]]);
  const still = SPAN.runs(M, s => s.move != null && s.move < 0.02, 12);
  assert.deepEqual(still, [[9.5, 12]], JSON.stringify(still) + ' ' + JSON.stringify(S.move));
  assert.deepEqual(SPAN.and(SPAN.runs(M, s => s.sharp >= 0.35, 12), still), [[9.5, 12]], 'sharp and still');
});
