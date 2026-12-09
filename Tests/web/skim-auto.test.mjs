// Skim's Auto: the measures each clip keeps for it (the percentiles Stills' Auto reads), and A (Stills' recipe per clip),
// read out of the page itself.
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

// A: the recipe and the key, on a stand-in for the page (the look block's own helpers, the page's methods)
const look = src.slice(src.indexOf('// LOOK-BEGIN'), src.indexOf('// LOOK-END'));
const meth = (n, h) => extractMethod(src, n, h);
const K = new Function('return class Component {\n' + look + '\n' + src.match(/static AUTO_Q = \[[^;]*\];/)[0] + '\n' + src.match(/static AUTO_FIT = \{[^;]*\};/)[0]
  + '\n' + ['static ' + stat('autoClip', 'static autoClip(px) {'), 'static ' + stat('autoLook', 'static autoLook(st) {'), 'static ' + stat('evSay', 'static evSay(x) {'),
    meth('autoGo'), meth('autoStats', 'autoStats(c) {'), meth('lkBegin', 'lkBegin(ids) {'), meth('lkEnd', 'lkEnd(say) {'), meth('evIds'), meth('plural', 'plural(n, w) {')].join('\n') + '\n}')();
const coreLook = new Function(core.slice(core.indexOf('const AUTO_FIT='), core.indexOf('// Per-shoot carry')) + '\nreturn autoLook;')();

test('the recipe is Stills\' (lumina-core\'s AUTO_FIT and autoLook), number for number', () => {
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 2000; n++) {
    const v = Array.from({length:7}, r).sort((a, b) => a - b), st = {p05:v[0], p10:v[1], p25:v[2], med:v[3], p75:v[4], p95:v[5], p99:v[6]};
    assert.deepEqual(K.autoLook(st), coreLook(st));
  }
  assert.equal(K.autoLook(null), null); assert.equal(K.autoLook({n:0}), null, 'no measures, no Auto (not Stills\' fallback)');
});

const stand = () => {
  const au = v => ({au:{p05:v / 8, p10:v / 5, p25:v / 2, med:v * 0.8, p75:v, p95:Math.min(1, v * 1.3), p99:Math.min(1, v * 1.5)}});
  const clips = [{id:'a', name:'C0001.MP4', _px:{0:au(0.3), 1:au(0.34)}}, {id:'b', name:'IMG_1.MOV', _px:{0:au(0.7)}}, {id:'c', name:'C0002.MP4', _px:{}},
    {id:'d', name:'C0003.MP4', log:true, _px:{0:au(0.2)}}];
  const k = new K(); let m = {b:{temp:20, ev:1}}; const steps = [], said = [];
  Object.assign(k, {state:{sel:[], lv:2, cur:'a'}, d:{clips}, byId:Object.fromEntries(clips.map(c => [c.id, c])), looks:() => m, looksPut:x => { m = x; },
    prof:c => c.log ? {g:'S-Log3'} : {g:'none'}, flash:t => said.push(t), pushStep:s => steps.push(s), evMoved() {}, targets:() => ['a', 'b', 'c', 'd']});
  return {k, m:() => m, steps, said};
};

test('A on the Viewer\'s clip: the recipe over its look, one step; A again puts it back', () => {
  const {k, m, steps, said} = stand();
  k.autoGo(); const want = K.autoLook(k.autoStats(k.byId.a));
  assert.deepEqual(m().a, want); assert.equal(steps.length, 1); assert.deepEqual(steps[0].prev, {a:null});
  assert.match(said[0], /^Auto · EV \+0\.70 · highlights -\d+ · shadows \+\d+ · white balance as shot · A again undoes$/);
  k.autoGo(); assert.equal(m().a, undefined, 'A again: as it was'); assert.equal(steps.length, 2); assert.equal(said[1], 'Auto undone');
  k.autoGo(); assert.deepEqual(m().a, want, 'and A once more applies it');
});

test('A over a look keeps what Auto has no slider for (white balance as shot); a move after Auto makes A apply again', () => {
  const {k, m} = stand(); k.state.cur = 'b';
  k.autoGo(); assert.equal(m().b.temp, 20, 'white balance untouched'); assert.equal(m().b.ev, K.autoLook(k.autoStats(k.byId.b)).ev);
  m().b = {...m().b, con:30}; k.autoGo(); assert.equal(m().b.con, 6, 'not an undo: the look moved since, so Auto again');
});

test('A on many: unread and log clips left alone and said so', () => {
  const {k, m, said, steps} = stand(); k.state.lv = 0;
  k.autoGo(); assert.deepEqual(Object.keys(m()).sort(), ['a', 'b']); assert.deepEqual(steps[0].ids, ['a', 'b']);
  assert.match(said[0], /^Auto · 2 clips · white balance as shot · left alone: 1 log, 1 not read yet · A again undoes$/);
  const o = stand(); o.k.state.cur = 'd'; o.k.autoGo(); assert.equal(o.steps.length, 0); assert.match(o.said[0], /Rec\.709 and phone clips/);
  o.k.state.cur = 'c'; o.k.autoGo(); assert.match(o.said[1], /once the clip is read/);
});

test('A is the key: plain A, not with ⌥ ⇧ ⌘ or in a text field', () => {
  assert.match(src, /if \(e\.code === 'KeyA' && !e\.altKey && !meta && !e\.shiftKey && !\(t && \(t\.tagName === 'INPUT' \|\| t\.tagName === 'TEXTAREA'\)\)\) \{ e\.preventDefault\(\); if \(!e\.repeat\) this\.autoGo\(\); return; \}/);
});
