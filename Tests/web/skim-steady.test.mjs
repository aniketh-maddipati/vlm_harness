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

// ——— Stability first (2026-12-07): the forecast, its words, and the Viewer's warp under the zoom
const stf = src.slice(src.indexOf('\n  static STF = '), src.indexOf('\n', src.indexOf('\n  static STF = ') + 1));
const F = new Function('return class Component {\n' + stf + '\n' + ['steadyFacts', 'steadyFore', 'steadySay', 'stParts'].map(n => extractMethod(src, n, 'static ' + n + '(')).join('\n') + '\n}')();
const shaky = (clip, steady) => ({state:'ready', motion:'shaky', shake:{clip, worst:clip + 0.4, pan:12}, ...(steady ? {steady} : {})});

test('the Mac’s solve as the facts keep it; nothing until it is ready or when it carries no forecast', () => {
  assert.equal(F.steadyFacts({state:'reading', done:0.4}), null);
  assert.equal(F.steadyFacts({state:'ready', crop:0.13, helps:true}), null, 'a Mac that sends no before / after gives no forecast');
  assert.deepEqual(F.steadyFacts({state:'ready', crop:0.13, helps:true, unread:0, before:1.68, after:0.59, source:'gyro', t:[0], m:[1, 0, 0, 0]}), {crop:0.13, helps:true, unread:0, before:1.68, after:0.59, src:'gyro'});
});

test('the forecast: the clip’s own shake × after / before, against the Mac’s line for shaky (1 %)', () => {
  assert.equal(F.steadyFore({state:'ready'}), null, 'no shake measure, no forecast');
  assert.deepEqual(F.steadyFore({state:'ready', motion:null, shake:{clip:0.21}}), {fix:'none', from:0.21, to:0.21, cut:0, crop:0, why:''});
  assert.equal(F.steadyFore(shaky(1.48)).fix, null, 'shaky, not solved yet');
  const a = F.steadyFore(shaky(1.48, {crop:0.13, helps:true, unread:0, before:1.68, after:0.59}));
  assert.equal(a.fix, 'steady'); assert.ok(Math.abs(a.to - 1.48 * 0.59 / 1.68) < 1e-9); assert.equal(a.crop, 0.13);
  const b = F.steadyFore(shaky(1.9, {crop:0.13, helps:true, unread:0, before:1.9, after:1.33}));
  assert.equal(b.fix, 'calmer'); assert.ok(b.to >= 1);
  const c = F.steadyFore(shaky(3.3, {crop:0, helps:false, unread:0.14, before:3.29, after:3.29}));
  assert.deepEqual([c.fix, c.to, c.crop, c.why], ['no', 3.3, 0, 'wild']);
  assert.equal(F.steadyFore(shaky(2, {crop:0.13, helps:true, unread:0.62, before:2, after:1})).why, 'unread', 'half its motion unread: Steady can’t help');
});

test('the words: a few beside the buttons, the sentence in the tip and the facts', () => {
  const fix = shaky(1.48, {crop:0.13, helps:true, unread:0, before:1.68, after:0.59});
  assert.equal(F.steadySay(fix, true, true), '1.48 → ~0.52 % · crop 13 %');
  assert.equal(F.steadySay(fix, true), 'shaky · 1.48 % → about 0.52 % with Steady (Calm) · crop 13 %');
  assert.equal(F.steadySay(shaky(1.9, {crop:0.13, helps:true, unread:0, before:1.9, after:1.33}), true, true), '1.90 → ~1.33 % · still shaky');
  assert.equal(F.steadySay(shaky(3.3, {crop:0, helps:false, unread:0.14, before:3.29, after:3.29}), true, true), 'shaky · can’t be steadied');
  assert.equal(F.steadySay(shaky(1.48), true, true), 'shaky 1.48 % · reading…');
  assert.equal(F.steadySay(shaky(1.48), false, true), 'shaky 1.48 %', 'in a browser nothing is being read');
  assert.equal(F.steadySay({state:'ready', motion:null, shake:{clip:0.21}}, true, true), 'steady · 0.21 %');
  assert.equal(F.steadySay({state:'ready'}, true, true), 'being measured'); assert.equal(F.steadySay({state:'ready'}, false, true), '');
});

test('the Viewer’s warp is zoom ∘ warp: translate / rotate / scale about the zoom’s origin give the same picture', () => {
  // one frame: zoom 1.15, a turn of 1.5°, a shift of (1 %, −2 %) of the width; a 960 × 540 box, a 16:9 clip
  const th = 1.5 * Math.PI / 180, a = 1.15 * Math.cos(th), b = 1.15 * Math.sin(th), plan = {state:'ready', t:[0, 1 / 24], m:[1, 0, 0, 0, a, b, 0.01, -0.02]}, w = 960, h = 540;
  assert.equal(F.stParts({state:'reading'}, 0, w, h, 9 / 16, 1, null), null);
  assert.equal(F.stParts({...plan, helps:false}, 0.04, w, h, 9 / 16, 1, null), null, 'a plan that does not help draws the clip as shot');
  const want = (p, zk, o) => { const x = a * p.x + b * p.y + 0.01 * w, y = -b * p.x + a * p.y + 0.02 * w; return {x:o.x + zk * (x - o.x), y:o.y + zk * (y - o.y)}; };   // the warp about the centre, then the zoom about o
  for (const [zk, zo] of [[1, {x:0.5, y:0.5}], [2.5, {x:0.5, y:0.5}], [2.5, {x:0.2, y:0.9}], [1, {x:0.8, y:0.1}]]) {
    const T = F.stParts(plan, 0.04, w, h, 9 / 16, zk, zo), o = {x:(zo.x - 0.5) * w, y:(zo.y - 0.5) * h}, r = T.deg * Math.PI / 180;
    for (const p of [{x:0, y:0}, {x:-480, y:-270}, {x:300, y:120}]) {
      // CSS: translate · rotate · scale · [the element's own scale(zk)], all about o
      const q = {x:(p.x - o.x) * zk * T.s, y:(p.y - o.y) * zk * T.s}, got = {x:o.x + T.tx + Math.cos(r) * q.x - Math.sin(r) * q.y, y:o.y + T.ty + Math.sin(r) * q.x + Math.cos(r) * q.y}, W = want(p, zk, o);
      assert.ok(Math.abs(got.x - W.x) < 0.02 && Math.abs(got.y - W.y) < 0.02, 'zoom ' + zk + ' about ' + JSON.stringify(zo) + ': ' + JSON.stringify(got) + ' = ' + JSON.stringify(W));
    }
  }
  assert.deepEqual(F.stParts(plan, 0, w, h, 9 / 16, 1, null), {tx:0, ty:0, deg:0, s:1}, 'the nearest frame: the first is as shot');
});
