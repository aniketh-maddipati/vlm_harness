// The usable range of a clip in the Skim page (GROUPING.md 5, roadmap P7.3): the stretch worth cutting in, from the Mac's
// seconds (SkimShake) or the 8 frames, said on the Viewer line and the chip, drawn under the bar, and written into the
// Final Cut file as the sorted timeline clip's in and out while the event keeps the whole clip. The plain functions are
// read out of the page; the file is built by the page's own buildX and checked by its checkX and Final Cut's DTD.
//
//   node --test Tests/web/skim-usable.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod, fixture, loadBuildX, ctxFromFixture, validateAgainstDTD } from './skim-export.mjs';
import { MiniDOMParser } from './mini-xml.mjs';

const src = fs.readFileSync(PAGE, 'utf8'), C = {SHAKE_SEC:300, USE:{target:7, min:1, pad:0.5, shake:1.5, pan:60, soft:0.5, dark:0.08}};
for (const [name, args] of [['shakeFacts', 'm'], ['useRuns', 'samples, ok, dur, gap'], ['useSamples', 'c'], ['usable', 'c, full'], ['usableCut', 'c'], ['usableSay', 'c'], ['rateSegs', 'nf, fps, mark, list']])
  C[name] = new Function('Component', 'return ' + extractMethod(src, name, 'static ' + name + '(' + args + ') {').replace(/^static /, 'function '))(C);
assert.match(src, /static USE = \{target:7, min:1, pad:0\.5, shake:1\.5, pan:60, soft:0\.5, dark:0\.08\};/);
globalThis.Component = C;   // buildX names Component.rateSegs and Component.usableCut
const checkX = new Function('return function ' + extractMethod(src, 'checkX', 'static checkX(text, n, P, kws) {').replace(/^static /, ''))();
const buildX = loadBuildX().fn, fx = fixture();

// a clip the Mac measured: one entry per second
const sec = (shake, pan, sharp, luma) => ({shake, pan, sharp:sharp || shake.map(() => 1), luma:luma || shake.map(() => 0.5)});
const macClip = (dur, S, extra) => ({id:'m', name:'M.MP4', dur, fps:23.976, w:3840, h:2160, facts:{state:'ready', ev:0, crush:0, sharp:0.8, sharpF:[0.8, 0.8, 0.8], idx:[0, 3, 7], of:8, shake:{clip:0.2, worst:1, pan:5, capped:false, more:false, sec:S}, ...(extra || {})}});

test('runs: the samples that pass, in a row; a sample not measured breaks a run', () => {
  const s = [0, 1, 2, 3, 4].map(i => ({from:i, to:i + 1, v:i}));
  assert.deepEqual(C.useRuns(s, x => x.v !== 2, 5, 0.001), [[0, 2], [3, 5]]);
  assert.deepEqual(C.useRuns(s, x => x.v === 2 ? null : true, 5, 0.001), [[0, 2], [3, 5]]);
  assert.deepEqual(C.useRuns(s, () => false, 5, 0.001), []);
  assert.deepEqual(C.useRuns(s, () => true, 4.5, 0.001), [[0, 4.5]], 'never past the clip');
});

test('the Mac’s seconds: a whip head and a shaky tail are skipped, the stretch padded in by half a second', () => {
  //            0    1    2    3    4    5    6    7    8    9
  const shake = [0.3, 0.3, 0.2, 0.2, 0.3, 0.2, 0.2, 2.1, 2.4, 2.0], pan = [300, 80, 5, 3, 4, 6, 5, 20, 30, 10];
  const U = C.usable(macClip(10, sec(shake, pan)));
  assert.deepEqual(U, {in:2.5, out:6.5, why:'the first 2.5 s skipped · the last 3.5 s skipped', kind:'seconds'});
});

test('a long steady clip gives its first 7 s; a short one the whole clip; a shaky one nothing; a soft second is judged against the clip’s sharpest', () => {
  const calm = n => Array.from({length:n}, () => 0.2), still = n => Array.from({length:n}, () => 3);
  assert.deepEqual(C.usable(macClip(20, sec(calm(20), still(20)))), {in:0, out:7, why:'the first 7 s of a 20 s stretch', kind:'seconds'});
  assert.deepEqual(C.usable(macClip(3.5, sec(calm(4), still(4)))), {in:0, out:3.5, why:'the whole clip', kind:'seconds'});
  const bad = C.usable(macClip(6, sec(Array.from({length:6}, () => 1.6), still(6)))); assert.equal(bad.in, null); assert.match(bad.why, /^no usable stretch/);
  const dim = C.usable(macClip(6, sec(calm(6), still(6), [0.3, 0.3, 0.3, 0.3, 0.3, 0.3]))); assert.deepEqual([dim.in, dim.out], [0, 6], 'a wide view that reads soft all through is not soft');
  const blur = C.usable(macClip(6, sec(calm(6), still(6), [0.9, 0.9, 0.9, 0.2, 0.9, 0.9]))); assert.equal(blur.why, 'the longest of 2 stretches · the last 3.5 s skipped'); assert.deepEqual([blur.in, blur.out], [0, 2.5]);
  const dark = C.usable(macClip(6, sec(calm(6), still(6), null, [0.5, 0.5, 0.5, 0.02, 0.02, 0.02]))); assert.deepEqual([dark.in, dark.out], [0, 2.5]);
  const tiny = C.usable(macClip(3, sec([0.2, 2, 2], [3, 3, 3]))); assert.equal(tiny.in, null); assert.match(tiny.why, /under 1 s/);
  const more = C.usable(macClip(400, sec(calm(300), still(300)), {shake:{clip:0.2, worst:1, pan:5, capped:true, more:true, sec:sec(calm(300), still(300))}}));
  assert.deepEqual([more.in, more.out], [0, 7], 'the seconds past the cover are not measured, the stretch ends there');
});

test('the Mac’s shake answer: the usable range is read from what shakeFacts keeps', () => {
  const mac = {fps:23.98, dur:4, frames:96, capped:false, shake:0.3, worst:2.1, pan:40, shaky:false, sec:{t:[0, 1, 2, 3], n:[24, 24, 24, 24], jumps:[0, 0, 0, 0], pan:[200, 5, 5, 5], shake:[0.5, 0.3, 0.2, 2.1], sharp:[1, 1, 1, 1], luma:[0.5, 0.5, 0.5, 0.5]}};
  const c = {id:'x', name:'X.MP4', dur:4, facts:{state:'ready', ev:0, crush:0, sharp:0.9, ...C.shakeFacts(mac)}};
  assert.deepEqual(C.usable(c), {in:1.5, out:2.5, why:'the first 1.5 s skipped · the last 1.5 s skipped', kind:'seconds'});
});

test('in a browser, from the 8 frames: soft frames and the bump are skipped, by frame slot; three frames of eight cover the clip', () => {
  const c = {id:'b', name:'B.MP4', dur:16, facts:{state:'ready', ev:0, crush:0, sharp:0.1, sharpF:[0.1, 0.9, 0.8, 0.9, 0.9, 0.2, 0.9, 0.9], idx:[0, 1, 2, 3, 4, 5, 6, 7], of:8, bump:5}};
  assert.deepEqual(C.usable(c), {in:2.5, out:9.5, why:'the first 2.5 s skipped · the longest of 2 stretches · the last 6.5 s skipped', kind:'frames'});
  assert.equal(C.usable({id:'p', name:'P.MP4', dur:5, facts:{state:'pending'}}), null, 'not measured yet');
  assert.equal(C.usable({id:'p', name:'P.MP4', dur:5, facts:{state:'ready', ev:0, crush:0, sharp:0.5}}), null, 'no frames yet');
  const whole = C.usable({id:'w', name:'W.MP4', dur:5, facts:{state:'ready', ev:0, crush:0, sharp:0.9, sharpF:[0.9, 0.9, 0.8], idx:[0, 3, 7], of:8}});
  assert.deepEqual(whole, {in:0, out:5, why:'the whole clip', kind:'frames'});
});

test('the chip and the line: only a range that trims says so; the whole clip is said plainly', () => {
  const calm = n => Array.from({length:n}, () => 0.2), still = n => Array.from({length:n}, () => 3);
  assert.equal(C.usableCut(macClip(3.5, sec(calm(4), still(4)))), null, 'the whole clip: nothing to cut');
  assert.equal(C.usableSay(macClip(3.5, sec(calm(4), still(4)))).v, 'the whole clip');
  const long = macClip(20, sec(calm(20), still(20)));
  assert.deepEqual(C.usableCut(long), {in:0, out:7, why:'the first 7 s of a 20 s stretch', kind:'seconds'});
  assert.equal(C.usableSay(long).v, '0.0 to 7.0 s · the first 7 s of a 20 s stretch · Final Cut’s timeline clip is cut to it, the whole clip stays in the event');
  const none = C.usableSay(macClip(6, sec(Array.from({length:6}, () => 1.6), still(6))));
  assert.equal(none.v, 'no usable stretch: every second shakes, whips, is soft or dark · the whole clip goes to Final Cut'); assert.equal(none.c, '#9A958D');
  assert.equal(C.usableSay({id:'p', name:'P.MP4', dur:5, facts:{state:'pending'}}), null);
  assert.match(src, /add\('usable', UC \? 'use ' \+/); assert.match(src, /facts\.push\(\{k:'usable', v:US\.v/); assert.match(src, /'take', 'usable', 'shape'/);
  assert.match(src, /v:'usable'\}\], rgTip:'usable ' \+ this\.tc\(UC\.in\)/, 'the band under the bar'); assert.match(src, /sw\('ex-usable', 'Usable ranges'/, 'the export switch');
  assert.match(src, /static USE_TIP = 'Usable: the longest stretch/);
});

// the Final Cut file: the fixture's clips with the Mac's seconds put on them
const withSec = (over, per, marks, rg) => {
  const c = ctxFromFixture(fx, over); if (marks) c.state.marks = marks; c.ranges = () => rg || {};
  c.d.clips.forEach(x => { if (per[x.id]) x.facts = {state:'ready', ev:0, crush:0, sharp:0.8, sharpF:[0.8, 0.8, 0.8], idx:[0, 3, 7], of:8, shake:{clip:0.2, worst:1, pan:5, capped:false, more:false, sec:per[x.id]}}; });
  return c;
};
const calm = n => Array.from({length:n}, () => 0.2), still = n => Array.from({length:n}, () => 3);
const timeline = text => { const lines = text.split('\n'), at = lines.findIndex(l => /<project /.test(l)); return at < 0 ? [] : lines.slice(at).filter(l => /<asset-clip /.test(l)); };
const attr = (l, k) => { const m = new RegExp(' ' + k + '="([^"]*)"').exec(l); return m ? m[1] : null; };

test('the Final Cut file: a clip with a usable stretch is cut to it on the sorted timeline, in whole frames, and stays whole in the event', t => {
  const c = fx.clips[0], fps = c.fpsNum / c.fpsDen, dur = c.durF / fps;
  const n = Math.ceil(dur), shake = calm(n), pan = still(n); shake[0] = 2.2; shake[1] = 2.0;   // a shaky head
  const x = buildX.call(withSec({all:true}, {[c.id]:sec(shake, pan)}));
  const U = C.usable({dur, facts:{state:'ready', shake:{sec:sec(shake, pan)}, sharpF:[1], idx:[0], of:8}});
  assert.equal(U.in, 2.5, 'the head is skipped');
  const tl = timeline(x.text).find(l => attr(l, 'ref') === 'a1'), k0 = Math.floor(U.in * c.fpsNum / c.fpsDen + 1e-6), kc = Math.round((U.out - U.in) * c.fpsNum / c.fpsDen);
  assert.ok(tl, 'the clip is on the timeline');
  assert.equal(attr(tl, 'start'), k0 * c.fpsDen + '/' + c.fpsNum + 's', 'start = the stretch’s first frame');
  assert.equal(attr(tl, 'duration'), kc * c.fpsDen + '/' + c.fpsNum + 's', 'duration = the stretch’s frames');
  const ev = x.text.split('\n').find(l => /<asset-clip ref="a1"/.test(l) && !/offset=/.test(l));
  assert.equal(attr(ev, 'start'), null); assert.equal(attr(ev, 'duration'), c.durF * c.fpsDen + '/' + c.fpsNum + 's', 'the event’s clip is the whole clip');
  const mk = x.text.split('\n').filter(l => /<marker /.test(l) && /clips?"/.test(l) && !/soft|bump/.test(l));
  assert.ok(mk.every(l => /start="(\d+\/\d+s|0s)"/.test(l)), 'the part markers sit at their clip’s start');
  const r = checkX(x.text, x.n, MiniDOMParser); assert.equal(r.ok, true, JSON.stringify(r.problems));
  const v = validateAgainstDTD(x.text); if (v.skipped) return t.skip(v.skipped); assert.equal(v.ok, true, v.errors || v.error || '');
});

test('the Final Cut file: a part the user marked wins, a cut clip is not trimmed, the switch off writes every clip whole, and a clip the Mac has not measured is as before', () => {
  const c = fx.clips[0], d = fx.clips[1], fps = c.fpsNum / c.fpsDen, n = Math.ceil(c.durF / fps), shake = calm(n), pan = still(n); shake[0] = 2.2; shake[1] = 2.0;
  const per = {[c.id]:sec(shake, pan)};
  const own = buildX.call(withSec({all:true}, per, null, {[c.id]:[[0.5, 1.5, 'keep']]}));
  assert.equal(attr(timeline(own.text).find(l => attr(l, 'ref') === 'a1'), 'start'), null, 'a kept part: the timeline clip runs whole');
  const cut = buildX.call(withSec({all:true}, per, {[c.id]:'cut'}));
  assert.equal(attr(timeline(cut.text).find(l => attr(l, 'ref') === 'a1'), 'start'), null, 'a cut clip is not trimmed');
  const off = buildX.call(withSec({all:true, usable:false}, per)), plain = buildX.call(withSec({all:true}, {}));
  assert.equal(off.text, plain.text, 'the switch off: the file as before');
  const un = buildX.call(withSec({all:true}, per));
  assert.equal(attr(timeline(un.text).find(l => attr(l, 'ref') === 'a2'), 'start'), null, 'a clip without seconds is as before');
  assert.notEqual(un.text, plain.text);
});
