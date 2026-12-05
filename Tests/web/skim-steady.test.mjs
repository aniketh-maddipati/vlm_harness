// Steady on the Reel (2026-12-04): the control's words and buttons, the shot's job for the render, and the CSS matrix
// the Reel's picture is drawn through (the Mac's per-frame warp, nearest frame, y turned down for CSS). The methods are
// read out of the page itself; the Mac's side (VideoSteady) is LuminaLogicTests/VideoSteadyTests.
//
//   node --test Tests/web/skim-steady.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const M = head => extractMethod(src, head.slice(0, head.indexOf('(')), head + ' {');
const st = src.slice(src.indexOf('\n  static ST = '), src.indexOf('\n', src.indexOf('\n  static ST = ') + 1));
const C = new Function('return class Component {\n' + st + '\n' + extractMethod(src, 'reelShots', 'static reelShots(') + '\n' +
  ['stApi()', 'stMode(c)', 'stKey(s, c)', 'stCss(p, ct, el, vid)', 'stVals(s, c)'].map(M).join('\n') + '\n}')();
C.lkFlat = () => true; C.lkCubeData = () => [];

function host(plan, mode) {
  const h = new C(); h.stBy = mode ? {'C0018.MP4@x': mode} : {}; h.clipKey = c => c.name + '@x';
  h.stPlan = () => plan; h.stSet = () => {};
  return h;
}
const clip = {id:'c1', name:'C0018.MP4', path:'CLIP/C0018.MP4'}, shot = {id:'c1', a:2, len:4, at:0};

test('no Mac, no control: the browser preview shows no Steady', () => {
  globalThis.window = {};
  assert.equal(host(null, 'calm').stVals(shot, clip).stOn, false);
});

test('the control: Off · Calm · Locked, the one on lit, the crop beside it', () => {
  globalThis.window = {lumina:{video:{steady() {}}}};
  let v = host(null, null).stVals(shot, clip);
  assert.equal(v.stOn, true);
  assert.deepEqual(v.stModes.map(m => m.t + ':' + m.on), ['Off:true', 'Calm:false', 'Locked:false']);
  assert.equal(v.stSay, '');
  v = host({state:'ready', crop:0.112, unread:0}, 'calm').stVals(shot, clip);
  assert.deepEqual(v.stModes.map(m => m.on), ['false', 'true', 'false']);
  assert.equal(v.stSay, 'crop 11 %');
  assert.equal(host({state:'ready', crop:0.13, unread:0.2}, 'locked').stVals(shot, clip).stSay, 'crop 13 % · 20 % as shot');
  assert.equal(host({state:'ready', crop:0, unread:0.7}, 'calm').stVals(shot, clip).stSay, 'motion not readable · drawn as shot');
  assert.equal(host({state:'ready', crop:0.13, unread:0, source:'gyro'}, 'calm').stVals(shot, clip).stSay, 'crop 13 % · from the camera’s gyro');
  assert.equal(host({state:'ready', crop:0, unread:0.1, helps:false}, 'calm').stVals(shot, clip).stSay, 'too much motion to steady · drawn as shot');
  assert.equal(host({state:'reading', done:0.4}, 'calm').stVals(shot, clip).stSay, 'reading the motion · 40 %');
  const f = host({state:'failed', why:'the clip has no picture'}, 'calm').stVals(shot, clip);
  assert.equal(f.stSay, 'the clip has no picture'); assert.equal(f.stSayC, '#FF8A7A');
  assert.match(v.stTip, /^Steady for C0018’s shots/);
});

test('the render job carries steady per shot, nothing when off', () => {
  const j = C.reelShots([{id:'a', a:1, len:2}, {id:'b', a:0, len:3}], s => ({path:s.id + '.MP4', L:{}, mode:0, steady:s.id === 'a' ? 'calm' : null}));
  assert.deepEqual(j.shots, [{path:'a.MP4', a:1, len:2, steady:'calm'}, {path:'b.MP4', a:0, len:3}]);
});

test('the Reel picture: the nearest frame\'s warp as a CSS matrix, y down, shifts in the fitted frame\'s pixels', () => {
  const h = host(null, 'calm');
  const p = {state:'ready', t:[2, 2.0417, 2.0834], m:[1.1, 0, 0, 0, 1.1, 0.01, 0.02, -0.01, 1.1, 0, 0, 0]};
  // a 1000 × 800 element showing a 16:9 video: the frame is fitted 1000 wide
  const el = {clientWidth:1000, clientHeight:800}, vid = {videoWidth:3840, videoHeight:2160};
  assert.equal(h.stCss(p, 2.03, el, vid), 'matrix(1.1,-0.01,0.01,1.1,20,10)');
  assert.equal(h.stCss(p, 0, el, vid), 'matrix(1.1,0,0,1.1,0,0)', 'before the shot: its first frame');
  // a tall element: the frame is fitted by height (450 / (9/16) = 800 wide)
  assert.equal(h.stCss(p, 2.04, {clientWidth:1000, clientHeight:450}, vid), 'matrix(1.1,-0.01,0.01,1.1,16,8)');
  assert.equal(h.stCss({state:'reading'}, 2, el, vid), '');
  assert.equal(h.stCss(p, 2, el, {videoWidth:0, videoHeight:0}), '', 'no picture yet: no transform');
});

test('a trim or a new mode is a new plan', () => {
  const h = host(null, 'calm');
  assert.notEqual(h.stKey({a:2, len:4}, clip), h.stKey({a:2, len:3.5}, clip));
  h.stBy['C0018.MP4@x'] = 'locked';
  assert.match(h.stKey({a:2, len:4}, clip), /\|locked$/);
});
