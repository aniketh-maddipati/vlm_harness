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
const C = new Function('return class Component {\n static RL = {near:0.6, music:0.9};\n static TR = ' + tr[1] + ';\n' + ['trPeaks', 'trCols', 'trTicks', 'trTime', 'trZoom', 'trPan', 'trBars', 'trPack', 'trUnpack', 'trTapGrid', 'trBarsAt', 'trEff', 'cutFlow', 'reelSnap', 'trSndSrc', 'trFound', 'trFoundD0', 'trBarsDn', 'trSndKeep', 'trBarsOf'].map(S).join('\n') + '\n}')();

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

test('a lane with nothing pinned flows as reelSnap lays it', () => {
  const S = [{id:'a', a:0, b:2.1, dur:10}, {id:'b', a:1, b:3, dur:9}], beats = Array.from({length:40}, (_, i) => i * 0.5 + 0.25);
  assert.deepEqual(C.cutFlow(S, beats, C.trBars(beats, 4), 0.5), C.reelSnap(S, beats, 0.5));
  assert.deepEqual(C.cutFlow(S, null, null, 0.5), C.reelSnap(S, null, 0.5));
});

test('pinned to bars: the shot starts on a bar and keeps whole bars of the song; the one before stretches to that bar', () => {
  const S = [{id:'a', a:0, b:3, dur:10}, {id:'b', a:0, b:4, dur:20, bars:2}, {id:'c', a:0, b:1, dur:5}];
  const at = bpm => { const beats = Array.from({length:200}, (_, i) => i * 60 / bpm); return {beats, bars:C.trBars(beats, 4)}; };
  const x = at(120), f = C.cutFlow(S, x.beats, x.bars, 0.5);                 // a bar is 2 s
  assert.equal(f[1].at, 4, 'a (3 s) stretches to the bar at 4 s'); assert.equal(f[0].len, 4); assert.equal(f[1].len, 4, 'b plays 2 bars'); assert.equal(f[1].pin, 2);
  // another song, slower: b keeps 2 bars, now 2 × 2.4 s
  const y = at(100), g = C.cutFlow(S, y.beats, y.bars, 0.5);
  assert.ok(Math.abs(g[1].len - 4.8) < 1e-9 && Math.abs(g[1].at % 2.4) < 1e-9, 'on the new song’s bars: at ' + g[1].at + ', ' + g[1].len + ' s');
  assert.ok(Math.abs(g[0].len - 2.4) < 1e-9, 'a is cut to the nearest bar its clip allows: ' + g[0].len);
  // a clip without the frames for 2 bars plays 1
  const h = C.cutFlow([{id:'b', a:0, b:4, dur:3, bars:2}], x.beats, x.bars, 0.5); assert.equal(h[0].len, 2); assert.equal(h[0].pin, 1);
  // no bars (no beat): the pin waits, the shot plays its own length
  assert.equal(C.cutFlow(S, null, null, 0.5)[1].len, 4);
});

test('taps make a grid: four steady taps at 120 bpm, a skipped beat allowed, laid over the whole song from the first tap', () => {
  // a person a few ms off each time, one beat skipped
  const taps = [10.004, 10.497, 11.003, 12.001, 12.498, 13.002], g = C.trTapGrid(taps, 30);
  assert.ok(g, 'a grid'); assert.ok(Math.abs(g.bpm - 120) < 0.5, 'bpm ' + g.bpm); assert.equal(g.n, 6);
  assert.ok(g.beats[0] >= 0 && g.beats[0] < 0.5, 'starts at the song\'s start: ' + g.beats[0]);
  assert.ok(g.beats[g.beats.length - 1] <= 30 && g.beats[g.beats.length - 1] > 29.4, 'runs to the end');
  const first = g.beats.findIndex(b => Math.abs(b - 10) < 0.02); assert.ok(first >= 0, 'a beat on the first tap');
  assert.equal((first - g.d0) % 4, 0, 'the first tap starts a bar');
  const bars = C.trBarsAt(g.beats, g.d0); assert.ok(bars.some(b => Math.abs(b.a - 10) < 0.02), 'a bar starts at the first tap');
  for (let i = 1; i < g.beats.length; i++) assert.ok(Math.abs(g.beats[i] - g.beats[i - 1] - 0.5) < 0.01);
});

test('taps that are not a grid: fewer than four, unsteady, or too fast or slow', () => {
  assert.equal(C.trTapGrid([1, 1.5, 2], 10), null);
  assert.equal(C.trTapGrid([1, 1.5, 2.3, 2.6, 3.4], 10), null);
  assert.equal(C.trTapGrid([1, 1.1, 1.2, 1.3, 1.4], 10), null);
  assert.equal(C.trTapGrid([1, 4, 7, 10], 20), null);
});

test('your beats are the ones used when there are any', () => {
  assert.deepEqual(C.trEff({beats:[1, 2]}), [1, 2]);
  assert.deepEqual(C.trEff({beats:[1, 2], fix:{beats:[1.1, 2.1]}}), [1.1, 2.1]);
  assert.deepEqual(C.trEff({beats:[1, 2], fix:{beats:[]}}), [1, 2]);
});

test('the song cache: a 5 min stereo pyramid from 1024 samples a bin up packs small, comes back within a byte, and draws the same columns', () => {
  const x = sine(300, 2, 0.7), y = sine(300, 0.5, 0.3), P = C.trPeaks([x, y]), so = {sha:'a'.repeat(64), name:'s', dur:300, rate, bpm:120, beats:[0.5, 1, 1.5], P};
  const t0 = performance.now(), text = C.trPack(so), t1 = performance.now(), c = C.trUnpack(text), t2 = performance.now();
  console.log('pack ' + (t1 - t0).toFixed(1) + ' ms, unpack ' + (t2 - t1).toFixed(1) + ' ms, ' + Math.round(text.length / 1024) + ' KB');
  assert.ok(text.length < 256 * 1024, 'under the store’s 256 KB a value: ' + text.length);
  assert.ok(c.P.lv[0].bin >= 1024 && c.P.n === P.n && c.dur === 300 && c.beats.length === 3 && c.bpm === 120);
  const W = 1200, a = C.trCols(P, [x, y], rate, 0, 300, W), b = C.trCols(c.P, null, rate, 0, 300, W);
  assert.equal(b.length, 2, 'both channels from the cache alone');
  let worst = 0; for (let ch = 0; ch < 2; ch++) for (let i = 0; i < W; i++) worst = Math.max(worst, Math.abs(a[ch].mx[i] - b[ch].mx[i]), Math.abs(a[ch].mn[i] - b[ch].mn[i]));
  assert.ok(worst <= 1 / 127 + 1e-6, 'columns within a byte: ' + worst);
  const z = C.trCols(c.P, null, rate, 10, 10.05, 400);   // past its finest level: blocky, never empty inside the song
  assert.ok(z[0].mx.every(v => !Number.isNaN(v)));
});

test('the Mac’s reading (skimSound): grid, else Beat This!, else the Mac’s own, else the page’s; your beats win over all', () => {
  const g = [0.1, 0.5, 0.9, 1.3, 1.7, 2.1], bt = g.map(t => t + 0.01), sk = g.map(t => t - 0.01), page = [0, 0.5, 1, 1.5, 2];
  const snd = C.trSndKeep({v:1, beats:{skim:sk, beatthis:bt, grid:g}, downbeats:{skim:[0.1], beatthis:null, grid:[0.1, 1.7]}, phrases:[[0.1, 1.7], [1.7, 'x'], [1.7, 3]], lufs:{step:0.1, short:[-70, -20.04, NaN], integrated:-14.25}, bpm:150, learned:true, sha:'s', key:'k'});
  assert.equal(C.trSndSrc(snd), 'grid'); assert.deepEqual(C.trFound({snd, beats:page}), g);
  assert.equal(C.trSndSrc({...snd, beats:{...snd.beats, grid:null}}), 'beatthis');
  assert.equal(C.trSndSrc({...snd, beats:{skim:sk, beatthis:null, grid:[1, 2]}}), 'skim', 'a row of three or fewer is not a beat');
  assert.deepEqual(C.trFound({snd:null, beats:page}), page, 'no answer: the page’s own');
  assert.deepEqual(C.trEff({snd, beats:page, fix:{beats:[5, 6]}}), [5, 6], 'your beats first');
  assert.deepEqual(snd.phrases, [[0.1, 1.7], [1.7, 3]], 'only numbers kept'); assert.deepEqual(snd.lufs.short, [-70, -20, -70]); assert.equal(snd.lufs.integrated, -14.2);
  assert.equal(snd.key, undefined, 'nothing else carried over');
  const bars = C.trBarsOf({snd, beats:page}); assert.deepEqual(bars.map(b => [b.n, b.a, b.b]), [[1, 0.1, 1.7], [2, 1.7, 3.3]], 'bars from the grid’s downbeats, the last as long as the one before');
  assert.equal(C.trFoundD0({snd: {...snd, downbeats:{grid:[0.9]}}, beats:page}), 2, 'the first downbeat’s place among the beats');
});

test('the song cache keeps the Mac’s reading with the waveform', () => {
  const ch = new Float32Array(22050 * 10).map((_, i) => Math.sin(i / 50)), so = {sha:'a'.repeat(64), name:'S', dur:10, rate:22050, bpm:120, beats:[0, 0.5], P:C.trPeaks([ch, ch]), snd:C.trSndKeep({beats:{grid:[0.1, 0.5, 0.9, 1.3]}, lufs:{step:0.1, short:[-20], integrated:-20}})};
  const back = C.trUnpack(C.trPack(so)); assert.deepEqual(back.snd, so.snd);
  const old = JSON.parse(C.trPack(so)); delete old.snd; assert.equal(C.trUnpack(JSON.stringify(old)).snd, null, 'an entry from before has none');
});
