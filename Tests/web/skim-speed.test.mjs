// Speed (2026-12-08, owner: "Speed first"): a clip plays `sp` clip seconds for each second of the reel. The page's plain
// functions: a slowed shot is longer on the lane and still inside its clip, an edge drag moves the clip's time by the
// drag × the speed, the cut statement says `speed:`, the render's job carries `speed`, the sound is read at the clip's
// own time, and the slider's stops.
//
//   node Tests/web/skim-speed.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const S = name => extractMethod(src, name, 'static ' + name + '(');
const sp = src.match(/\n  static SP = (\{[^;]*\});/); assert.ok(sp, 'in the page: SP');
const C = new Function('return class Component {\n static RL = {near:0.6, duck:0.28, music:0.9};\n static ED = {minLen:0.5};\n static SP = ' + sp[1] + ';\n'
  + ['spd', 'clipEnd', 'shotAt', 'spPos', 'spAt', 'spSmooth', 'reelSnap', 'cutFlow', 'cutDrag', 'cutStmt', 'cutMiss', 'reelShots', 'reelGains'].map(S).join('\n') + '\n}')();
C.lkFlat = () => true; C.lkCubeData = () => [];
const LC = createRequire(import.meta.url)(new URL('../../design/handoff/lumina-skim/lumina-cut.js', import.meta.url).pathname);
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

test('a slowed shot is longer on the lane, a faster one shorter; the shots after follow', () => {
  const P = C.reelSnap([{id:'a', a:1, b:3, dur:10, sp:0.4}, {id:'b', a:0, b:4, dur:6, sp:2}, {id:'c', a:0, b:1, dur:4}], null, 0.5);
  assert.deepEqual(P.map(s => [s.at, s.len].map(x => Math.round(x * 1000) / 1000)), [[0, 5], [5, 2], [7, 1]]);
  assert.ok(near(C.clipEnd(P[0]), 3) && near(C.clipEnd(P[1]), 4) && near(C.clipEnd(P[2]), 1), 'each still ends where its clip range ends');
  assert.ok(near(C.shotAt(P[0], 2.5), 2) && near(C.shotAt(P[1], 6), 2) && near(C.shotAt(P[2], 7.5), 0.5), 'the clip\'s own time under the playhead');
});

test('on the beat: the room a slowed shot has is its clip\'s frames at that speed', () => {
  // 2 s of clip left after the in point: at half speed 4 s of reel, so the beat at 3.6 is reachable; as shot it is not
  const slow = C.reelSnap([{id:'a', a:8, b:9.8, dur:10, sp:0.5}], [3.6], 0.5), plain = C.reelSnap([{id:'a', a:8, b:9.8, dur:10}], [3.6], 0.5);
  assert.ok(slow[0].on && near(slow[0].len, 3.6) && C.clipEnd(slow[0]) <= 10 + 1e-9);
  assert.ok(!plain[0].on && near(plain[0].len, 1.8));
  const B = [{n:1, a:0, b:2}, {n:2, a:2, b:4}, {n:3, a:4, b:6}], F = C.cutFlow([{id:'a', a:0, b:2, dur:10, sp:0.5}, {id:'b', a:0, b:1, dur:1.2, sp:0.5, bars:2}], null, B, 0.5);
  assert.ok(near(F[0].len, 4) && F[1].pin === 1 && near(F[1].len, 2), 'pinned to bars: one bar is all a 1.2 s clip has at half speed (' + JSON.stringify(F.map(s => [s.at, s.len, s.pin])) + ')');
});

test('an edge drag moves the clip\'s time by the drag × the speed, and stays inside the clip', () => {
  const shots = [{id:'a', a:1, b:3}, {id:'b', a:0, b:4}], dur = id => ({a:10, b:6})[id], spd = id => ({a:0.5, b:2})[id];
  assert.ok(near(C.cutDrag(shots, {op:'out', i:0}, 2, dur, false, spd)[0].b, 4), 'out by 2 s of reel at half speed: 1 s of clip');
  assert.ok(near(C.cutDrag(shots, {op:'out', i:1}, 0.5, dur, false, spd)[1].b, 5), 'at double speed: 1 s of clip for half a second of reel');
  assert.ok(near(C.cutDrag(shots, {op:'out', i:1}, 9, dur, false, spd)[1].b, 6), 'never past the clip\'s end');
  assert.ok(near(C.cutDrag(shots, {op:'in', i:1}, 5, dur, false, spd)[1].a, 3), 'the shortest shot is half a second of reel: 1 s of clip at double speed');
  const R = C.cutDrag(shots, {op:'roll', i:0}, 1, dur, false, spd);
  assert.ok(near(R[0].b, 3.5) && near(R[1].a, 2), 'a roll moves the cut 1 s on the reel: each side by its own speed');
  assert.deepEqual(C.cutDrag(shots, {op:'out', i:0}, 1, dur, false), C.cutDrag(shots, {op:'out', i:0}, 1, dur, false, () => 1), 'without speeds it is as before');
});

test('the cut statement says speed and its timeline counts the frames played; the render\'s job carries it', () => {
  const P = C.reelSnap([{id:'a', a:1, b:3, dur:10, sp:0.4, sid:'s1'}, {id:'b', a:0, b:2, dur:6, sid:'s2'}], null, 0.5);
  const st = C.cutStmt(P, id => id + '.mp4', null, [], LC.micros), text = LC.print(st);
  assert.match(text, /shot id:s1 clip:a\.mp4 in:1 out:3 speed:0\.4\n/); assert.ok(!/shot id:s2[^\n]*speed/.test(text), 'a shot as shot says nothing');
  const back = LC.parse(text); assert.ok(back.ok, back.error);
  assert.deepEqual(LC.timeline(back.cut).map(s => [s.shot.id, s.start, s.frames]), [['s1', 0, 120], ['s2', 120, 48]], '2 s of clip at 0.4 is 5 s: 120 frames');
  const {shots} = C.reelShots(P, s => ({path:'/x/' + s.id}));
  assert.deepEqual(shots, [{path:'/x/a', a:1, len:5, speed:0.4}, {path:'/x/b', a:0, len:2}]);
});

test('sound and what is missing from a lane are read at the clip\'s own time', () => {
  const P = C.reelSnap([{id:'a', a:0, b:2, dur:10, sp:0.5}, {id:'b', a:0, b:2, dur:6}], null, 0.5), seen = [];
  C.reelGains(P, (s, ct) => { seen.push([s.id, Math.round(ct * 100) / 100]); return false; }, false);
  assert.ok(seen.filter(x => x[0] === 'a').every(x => x[1] <= 2 + 1e-9) && seen.some(x => x[0] === 'a' && x[1] > 1.9), 'four seconds of reel read two seconds of clip a');
  assert.deepEqual(C.cutMiss(P, {shots:[{id:'a', a:0, b:2}], off:[]}).map(p => p.id), ['b']);
  assert.deepEqual(C.cutMiss(P, {shots:[{id:'a', a:2.5, b:4}], off:[]}).map(p => p.id), ['a', 'b'], 'a\'s shot ends at 2 s of its clip, not at its 4 s on the reel');
});

test('the slider: even in stops, pulled onto a stop, a whole percent between; the smooth stop of a clip', () => {
  assert.ok(near(C.spPos(0.2), 0) && near(C.spPos(4), 1) && C.spPos(1) > 0.5 && C.spPos(1) < 0.56);
  assert.ok(near(C.spPos(0.5) - C.spPos(0.25), C.spPos(2) - C.spPos(1)), 'a halving is the same distance anywhere');
  const stops = [0.25, 0.5, 1, 2, 4, 0.4];
  for (const x of stops) assert.equal(C.spAt(C.spPos(x) + 0.012, stops), x, 'near ' + x + ' is ' + x);
  assert.equal(C.spAt(C.spPos(0.4) - 0.006, stops), 0.4); assert.equal(C.spAt(C.spPos(0.5) - 0.02, stops), 0.5, 'between two stops the nearer wins');
  const mid = C.spAt((C.spPos(1) + C.spPos(2)) / 2, stops); assert.ok(mid > 1.3 && mid < 1.5 && near(mid * 100, Math.round(mid * 100)), 'between stops: a whole percent (' + mid + ')');
  assert.equal(C.spAt(-1, stops), 0.2); assert.equal(C.spAt(2, stops), 4);
  assert.equal(C.spSmooth(59.94), 0.4); assert.equal(C.spSmooth(60), 0.4); assert.equal(C.spSmooth(119.88), 0.2); assert.equal(C.spSmooth(50), 0.48);
  assert.equal(C.spSmooth(29.97), null); assert.equal(C.spSmooth(23.976), null); assert.equal(C.spSmooth(240), null, 'slower than the slider goes');
});

test('the page wires it: the lanes, the videos\' rate, the step, the shoot\'s saved state', () => {
  assert.equal((src.match(/this\.spLay\(Component\.(cutShots|reelOrder)\(/g) || []).length, 4, 'every lane is laid with its clips\' speeds');
  assert.match(src, /rlRateOn\(v\) \{ try \{ v\.preservesPitch = true; v\.playbackRate = Math\.max\(0\.0625, Math\.min\(16, \(this\.rlRate \|\| 1\) \* Component\.spd\(v\.rlShot\)\)\); \}/, 'a video plays at J / L\'s rate × its shot\'s speed, its pitch kept');
  assert.match(src, /const t = s\.at \+ Math\.max\(0, v\.currentTime - s\.a\) \/ Component\.spd\(s\); this\.rlT = t;/, 'the playhead is the video\'s time over the speed');
  assert.match(src, /if \(step\.k === 'speed'\) \{[^\n]*this\.tabKeepSave\(\);/, 'undone and redone as one step');
  assert.match(src, /spd:\{\.\.\.\(this\.spBy \|\| \{\}\)\}/, 'kept with the shoot'); assert.match(src, /if \(k\.spd && typeof k\.spd === 'object'\)/, 'and read back');
  assert.match(src, /api\.steady\(\{path:c\.path, a:s\.a, len:s\.len \* Component\.spd\(s\), mode:m, frames:true\}\)/, 'Steady reads the clip\'s own seconds');
});
