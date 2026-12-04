// Skim's sound track (docs/video/TRACKS.md): the peak pyramid under the wide waveform, the columns drawn from it at
// any zoom, the ruler, zoom about a point and pan. Read out of the page itself.
//
//   node --test Tests/web/skim-track.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const S = name => extractMethod(src, name, 'static ' + name + '(');
const tr = src.match(/\n  static TR = (\{[^;]*\});/); assert.ok(tr, 'in the page: TR');
const C = new Function('return class Component {\n static TR = ' + tr[1] + ';\n' + ['trPeaks', 'trCols', 'trTicks', 'trTime', 'trZoom', 'trPan', 'trBars'].map(S).join('\n') + '\n}')();

const rate = 22050, sine = (secs, f, amp, ph = 0) => { const x = new Float32Array(Math.round(secs * rate)); for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * f * i / rate + ph); return x; };

test('the pyramid: 256 samples a bin, then ×4 a level, each level the envelope of the one below', () => {
  const x = sine(10, 220, 0.5); x[100000] = 0.95; x[150000] = -0.9;
  const P = C.trPeaks([x]);
  assert.equal(P.n, x.length); assert.equal(P.lv[0].bin, 256); assert.equal(P.lv[1].bin, 1024);
  assert.equal(P.lv[0].mn[0].length, Math.ceil(x.length / 256));
  assert.ok(P.lv[P.lv.length - 1].mn[0].length <= 64, 'it stops at 64 bins or fewer');
  for (const l of P.lv) { assert.ok(Math.abs(Math.max(...l.mx[0]) - 0.95) < 1e-6, 'peak kept at bin ' + l.bin); assert.ok(Math.abs(Math.min(...l.mn[0]) + 0.9) < 1e-6, 'trough kept at bin ' + l.bin); }
});

test('columns: the same envelope from the pyramid as from the samples, and nothing outside the song', () => {
  const x = sine(30, 3, 0.8), P = C.trPeaks([x]), W = 300, cols = C.trCols(P, [x], rate, -5, 35, W)[0];
  // brute force, per column
  const env = (a, b) => { let lo = 0, hi = 0; for (let j = Math.max(0, a); j < Math.min(x.length, b); j++) { lo = Math.min(lo, x[j]); hi = Math.max(hi, x[j]); } return [lo, hi]; };
  let bad = 0;
  for (let i = 0; i < W; i++) {
    const s0 = -5 + 40 * i / W, s1 = -5 + 40 * (i + 1) / W, a = Math.floor(s0 * rate), b = Math.floor(s1 * rate), q = Math.ceil((b - a) / 4);
    if (b <= 0 || a >= x.length) { assert.ok(Number.isNaN(cols.mn[i]), 'column ' + i + ' outside the song is empty'); continue; }
    const [lo, hi] = env(a, b), [lo2, hi2] = env(a - q, b + q);   // at least the column's own envelope, at most a quarter column more each side
    if (!(cols.mn[i] <= lo + 1e-6 && cols.mx[i] >= hi - 1e-6 && cols.mn[i] >= lo2 - 1e-6 && cols.mx[i] <= hi2 + 1e-6)) bad++;
  }
  assert.equal(bad, 0, 'columns outside their envelope');
  // zoomed in past a bin a column: the samples themselves
  const z = C.trCols(P, [x], rate, 10, 10.01, 400)[0]; assert.ok(z.mn.every(v => !Number.isNaN(v)));
});

test('stereo: one row of columns per channel', () => {
  const L = sine(5, 440, 0.2), R = sine(5, 440, 0.7), P = C.trPeaks([L, R]), c = C.trCols(P, [L, R], rate, 0, 5, 100);
  assert.equal(c.length, 2); assert.ok(Math.max(...c[0].mx) < 0.21 && Math.max(...c[1].mx) > 0.69);
});

test('a 5 min stereo song: the pyramid in under 150 ms and a 2880-column draw in under 20 ms', () => {
  const L = sine(300, 110, 0.5), R = sine(300, 165, 0.5);
  let t = performance.now(); const P = C.trPeaks([L, R]); const tp = performance.now() - t;
  t = performance.now(); C.trCols(P, [L, R], rate, 0, 300, 2880); const tc = performance.now() - t;
  console.log('pyramid ' + tp.toFixed(1) + ' ms, columns ' + tc.toFixed(1) + ' ms');
  assert.ok(tp < 150, 'pyramid ' + tp); assert.ok(tc < 20, 'columns ' + tc);
});

test('the ruler: about a label every 90 px, steps that read, times as m:ss', () => {
  assert.equal(C.trTicks(0, 300, 900).st, 30); assert.equal(C.trTicks(0, 2, 1800).st, 0.1);
  assert.deepEqual(C.trTicks(-1, 1, 180).ts, [-1, 0, 1]);
  assert.equal(C.trTime(75, 1), '1:15'); assert.equal(C.trTime(5.25, 0.05), '0:05.25'); assert.equal(C.trTime(-2, 1), '−0:02'); assert.equal(C.trTime(0.5, 0.5), '0:00.5');
});

test('zoom keeps the time under the pointer, never past the song or under a quarter second; pan stays inside', () => {
  const full = {a:-2, b:240}, v = {a:0, b:100};
  const z = C.trZoom(v, 25, 0.5, full); assert.ok(Math.abs((25 - z.a) / (z.b - z.a) - 0.25) < 1e-9); assert.ok(Math.abs(z.b - z.a - 50) < 1e-9);
  const tiny = C.trZoom(v, 50, 1e-6, full); assert.ok(Math.abs(tiny.b - tiny.a - C.TR.minSpan) < 1e-9);
  assert.deepEqual(C.trZoom(v, 50, 100, full), full, 'out past the whole: the whole');
  assert.deepEqual(C.trPan({a:200, b:230}, 50, full), {a:210, b:240}); assert.deepEqual(C.trPan(v, -50, full), {a:-2, b:98});
});

test('bars: four beats a bar from the first beat, numbered from 1, the last as long as the one before', () => {
  const beats = Array.from({length:10}, (_, i) => 1 + i * 0.5);
  assert.deepEqual(C.trBars(beats, 4), [{n:1, a:1, b:3}, {n:2, a:3, b:5}, {n:3, a:5, b:7}]);
  assert.deepEqual(C.trBars([2], 4), [], 'one beat: no bar');
  const one = C.trBars([0, 0.5, 1], 4); assert.equal(one.length, 1); assert.equal(one[0].b, 2, 'a song shorter than a bar: one bar at the beat’s pace');
});
