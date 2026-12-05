// The Reel (2026-12-02): shots in the order they were shot across cameras, each ending on the beat nearest its out
// point, and the beat found in a piece of music. The functions are read out of the page itself.
//
//   node --test Tests/web/skim-reel.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const S = name => extractMethod(src, name, 'static ' + name + '(');
const C = new Function('return class Component {\n static RL = {near:0.6, duck:0.28, music:0.9};\n' + ['reelOrder', 'reelSnap', 'beatsOf', 'reelGains'].map(S).join('\n') + '\n}')();

test('shots follow the wall clock across clips and cameras, ranges inside a clip in order', () => {
  const L = [
    {id:'sony1', at:1000, i:0, dur:60, R:[[40, 45], [5, 9]]},
    {id:'phone1', at:1020, i:1, dur:30, R:[[2, 6]]},      // its range starts at 1022, between sony1's two
  ];
  assert.deepEqual(C.reelOrder(L).map(s => s.id + '@' + s.a), ['sony1@5', 'phone1@2', 'sony1@40']);
});

test('no music: each shot plays its own length, end to end', () => {
  const R = C.reelSnap([{id:'a', a:1, b:3, dur:10}, {id:'b', a:0, b:1.5, dur:10}], null, 0.5);
  assert.deepEqual(R.map(s => [s.at, s.len, s.on]), [[0, 2, false], [2, 1.5, false]]);
});

test('on the beat: the nearest beat to the out point, longer only where the clip has the frames', () => {
  const beats = Array.from({length:40}, (_, i) => i * 0.5 + 0.25);   // 120 bpm, first beat at 0.25
  const R = C.reelSnap([{id:'a', a:0, b:2.1, dur:10}, {id:'b', a:0, b:1.6, dur:1.6}, {id:'c', a:2, b:2.3, dur:9}], beats, 0.5);
  assert.equal(R[0].len, 2.25); assert.ok(R[0].on);                    // 2.1 → the beat at 2.25 (the clip has the frames)
  assert.equal(R[1].at, 2.25); assert.equal(R[1].len, 1.5);            // ends at 3.75: 3.85 would need frames past the clip's end
  assert.ok(R[2].len >= 0.5);                                          // never under half a second
  assert.ok(Math.abs((R[2].at + R[2].len - 0.25) % 0.5) < 1e-9);
  // a beat too far past the out point is not taken
  const far = C.reelSnap([{id:'a', a:0, b:1, dur:10}], [3, 4], 0.5); assert.equal(far[0].len, 1); assert.equal(far[0].on, false);
});

test('the beat of a click track, its tempo and where the clicks are', () => {
  const rate = 22050, bpm = 117, secs = 20, x = new Float32Array(rate * secs); let seed = 3;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
  for (let i = 0; i < x.length; i++) x[i] = rnd() * 0.01;
  const clicks = []; for (let t = 0.4; t < secs; t += 60 / bpm) clicks.push(t);
  clicks.forEach((t, k) => { const i0 = Math.round(t * rate); for (let j = 0; j < 600 && i0 + j < x.length; j++) x[i0 + j] += (k % 4 ? 0.4 : 0.8) * rnd() * Math.exp(-j / 120); });
  const b = C.beatsOf(x, rate);
  assert.ok(Math.abs(b.bpm - bpm) < 1.5, 'bpm ' + b.bpm);
  const inner = b.beats.filter(t => t > 2 && t < secs - 2), err = inner.map(t => Math.min(...clicks.map(c => Math.abs(c - t))));
  assert.ok(inner.length > 30); assert.ok(Math.max(...err) < 0.03, 'off by ' + Math.max(...err));
  assert.deepEqual(C.beatsOf(new Float32Array(rate), rate), {bpm:0, beats:[]}, 'under four seconds: nothing');
});

test('the mix: music dips under speech, the clip sound under the music elsewhere, the music fades in and out', () => {
  const S = [{id:'a', a:0, at:0, len:4}, {id:'b', a:10, at:4, len:6}];
  const voice = (s, t) => s.id === 'b' && t >= 12 && t < 14;   // reel 6 to 8
  const g = C.reelGains(S, voice, true), at = (K, t) => { let v = K[0].v; for (let i = 0; i < K.length; i++) { const k = K[i], n = K[i + 1]; if (t >= k.t) v = n && t < n.t ? k.v + (n.v - k.v) * (t - k.t) / (n.t - k.t) : k.v; } return v; };
  assert.equal(at(g.music, 0), 0); assert.ok(Math.abs(at(g.music, 3) - 0.9) < 1e-9); assert.ok(Math.abs(at(g.music, 7) - 0.28) < 1e-9); assert.equal(at(g.music, 10), 0);
  assert.equal(at(g.clip, 3), 0.55); assert.equal(at(g.clip, 7), 1); assert.equal(at(g.clip, 9), 0.55);
  assert.ok(g.music.every((k, i, A) => !i || k.t >= A[i - 1].t), 'keys in time order');
  const none = C.reelGains(S, voice, false); assert.deepEqual(none.music, []); assert.ok(none.clip.every(k => k.v === 1), 'no music: the clips as they are');
});
