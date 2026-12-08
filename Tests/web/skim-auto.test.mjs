// Skim's Auto: the measures each clip keeps for it (the percentiles Stills' Auto reads), read out of the page itself.
//
//   node --test Tests/web/skim-auto.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const core = fs.readFileSync(new URL('../../design/handoff/lumina-cull/lumina-core-v4.js', import.meta.url), 'utf8');
const stat = (name, head) => extractMethod(src, name, head).replace(/^static /, '');
const C = new Function('return class Component {\n' + src.match(/static AUTO_Q = \[[^;]*\];/)[0] + '\n static ' + stat('autoQ', 'static autoQ(D, W, H) {') + '\n static ' + stat('autoClip', 'static autoClip(px) {') + '\n}')();
const autoStatsOf = new Function(core.slice(core.indexOf('function autoStatsOf(d){'), core.indexOf('// slider = a + b')) + '\nreturn autoStatsOf;')();

const img = (W, H, f) => { const D = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = f(x, y), i = (y * W + x) * 4; D[i] = r; D[i + 1] = g; D[i + 2] = b; D[i + 3] = 255; } return D; };

test('a flat grey frame: every percentile is its level', () => {
  const q = C.autoQ(img(320, 180, () => [128, 128, 128]), 320, 180);
  for (const k of ['p05', 'p10', 'p25', 'med', 'p75', 'p95', 'p99']) assert.equal(q[k], 0.502);
});

test('half black, half white: the median is the first white pixel, as Stills counts it', () => {
  const q = C.autoQ(img(320, 180, (x, y) => y < 90 ? [0, 0, 0] : [255, 255, 255]), 320, 180);
  assert.deepEqual(q, { p05:0, p10:0, p25:0, med:1, p75:1, p95:1, p99:1 });
});

test('the same numbers as Stills\' autoStatsOf on the 160 px picture (lumina-core)', () => {
  // a 160 × 90 picture with every level and colour, doubled to 320 × 180: the 2 × 2 average gives it back exactly
  const small = (x, y) => [(x * 7 + y * 3) % 256, (x * 3 + y * 11) % 256, (x * 13 + y * 5) % 256];
  const q = C.autoQ(img(320, 180, (x, y) => small(x >> 1, y >> 1)), 320, 180), s = autoStatsOf(img(160, 90, small));
  for (const k of ['p05', 'p10', 'p25', 'med', 'p75', 'p95', 'p99']) assert.ok(Math.abs(q[k] - s[k]) < 6e-5, k + ': ' + q[k] + ' vs ' + s[k]);
});

test('a clip\'s measures: the median of its frames\', frames without them left out', () => {
  const f = (v) => ({ au:{ p05:v, p10:v, p25:v, med:v, p75:v, p95:v, p99:v } });
  assert.equal(C.autoClip([]), null);
  assert.equal(C.autoClip([{ mean:0.4 }, null]), null, 'frames read before the measures existed');
  assert.deepEqual(C.autoClip([f(0.1), f(0.9), f(0.3)]), { n:3, p05:0.3, p10:0.3, p25:0.3, med:0.3, p75:0.3, p95:0.3, p99:0.3 });
  assert.equal(C.autoClip([f(0.2), f(0.4), {}, f(0.5), f(0.9)]).med, 0.45, 'even count: the mean of the middle two');
});

test('read as shot: through the profile, none of the clip\'s look', () => {
  assert.match(extractMethod(src, 'autoOf', 'autoOf(im, c) {'), /this\.toDisplay\(im, c, 0\)/);
  assert.equal(src.split('pp.sl = this.sceneSl(im, c); pp.au = this.autoOf(im, c);').length - 1, 5, 'every place a frame is measured');
  assert.equal(src.split('pp.sl = this.sceneSl(im, c);').length - 1, 5);
});

test('saved covers without the measures are measured again', () => {
  assert.match(extractMethod(src, 'coverVer', 'coverVer() {'), /'v2-'/);
});
