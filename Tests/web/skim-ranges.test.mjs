// Parts of a clip (ranges) in the Skim page: how a part is put over the parts already there, the strip under the Viewer's
// bar, and the ratings the Final Cut file carries for them. The plain functions are read out of the page; the file is built
// by the page's own buildX and checked by its own checkX and by Final Cut's DTD.
//
//   node --test Tests/web/skim-ranges.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod, fixture, loadBuildX, ctxFromFixture, validateAgainstDTD } from './skim-export.mjs';
import { MiniDOMParser } from './mini-xml.mjs';

const src = fs.readFileSync(PAGE, 'utf8'), C = {MK:{keep:'#A9D18E', maybe:'#FFD27A', cut:'#FF8A7A'}};
for (const [name, args] of [['rngPut', 'list, spans, v'], ['rngStrip', 'list, dur'], ['rateSegs', 'nf, fps, mark, list']]) C[name] = new Function('Component', 'return ' + extractMethod(src, name, 'static ' + name + '(' + args + ') {').replace(/^static /, 'function '))(C);
globalThis.Component = C;   // buildX names Component.rateSegs
const checkX = new Function('return function ' + extractMethod(src, 'checkX', 'static checkX(text, n, P, kws) {').replace(/^static /, ''))();
const buildX = loadBuildX().fn, fx = fixture();

test('a part goes over what is there: it replaces what it covers, and neighbours of one kind are one', () => {
  assert.deepEqual(C.rngPut(null, [[2, 5]], 'keep'), [[2, 5, 'keep']]);
  assert.deepEqual(C.rngPut([[2, 5, 'keep']], [[5, 8]], 'keep'), [[2, 8, 'keep']]);
  assert.deepEqual(C.rngPut([[2, 8, 'keep']], [[4, 6]], 'cut'), [[2, 4, 'keep'], [4, 6, 'cut'], [6, 8, 'keep']]);
  assert.deepEqual(C.rngPut([[2, 4, 'keep'], [4, 6, 'cut'], [6, 8, 'keep']], [[3, 7]], 'keep'), [[2, 8, 'keep']]);
  assert.deepEqual(C.rngPut([[0, 10, 'cut']], [[0, 3], [8, 10]], 'keep'), [[0, 3, 'keep'], [3, 8, 'cut'], [8, 10, 'keep']]);
});
test('unmark only clears; nothing left is no list', () => {
  assert.deepEqual(C.rngPut([[2, 8, 'keep']], [[0, 4]], null), [[4, 8, 'keep']]);
  assert.deepEqual(C.rngPut([[2, 8, 'keep']], [[0, 10]], null), []);
  assert.deepEqual(C.rngPut([[2, 8, 'keep']], [[3, 3]], 'cut'), [[2, 8, 'keep']]);
});
test('the strip: each part as a share of the clip, in the mark’s colour', () => {
  assert.deepEqual(C.rngStrip([[2, 5, 'keep'], [8, 12, 'cut']], 10), [{l:'20.00%', w:'30.00%', bg:'#A9D18E', v:'keep'}, {l:'80.00%', w:'20.00%', bg:'#FF8A7A', v:'cut'}]);
  assert.deepEqual(C.rngStrip([[2, 5, 'keep']], 0), []);
});
test('ratings: whole frames, none overlapping, the clip’s own rating over what is left', () => {
  assert.deepEqual(C.rateSegs(240, 24, 'keep', null), [{in:0, out:240, v:'favorite'}]);
  assert.deepEqual(C.rateSegs(240, 24, null, [[1, 2.5, 'keep']]), [{in:24, out:60, v:'favorite'}]);
  assert.deepEqual(C.rateSegs(240, 24, 'keep', [[2, 4, 'cut']]), [{in:0, out:48, v:'favorite'}, {in:48, out:96, v:'reject'}, {in:96, out:240, v:'favorite'}]);
  assert.deepEqual(C.rateSegs(240, 24, 'cut', [[0, 10, 'keep']]), [{in:0, out:240, v:'favorite'}]);
  assert.deepEqual(C.rateSegs(240, 24, 'keep', [[3, 5, 'keep']]), [{in:0, out:240, v:'favorite'}], 'a kept part of a kept clip adds nothing');
  assert.deepEqual(C.rateSegs(240, 24, null, [[0.51, 0.52, 'cut']]), [{in:12, out:13, v:'reject'}], 'a part inside one frame is that frame');
  assert.deepEqual(C.rateSegs(240, 24, null, [[9, 99, 'keep']]), [{in:216, out:240, v:'favorite'}], 'never past the clip');
  assert.deepEqual(C.rateSegs(240, 24, 'maybe', [[1, 2, 'cut']]), [{in:24, out:48, v:'reject'}]);
});

const ctx = (over, rg, marks) => { const c = ctxFromFixture(fx, over); if (marks) c.state.marks = marks; c.ranges = () => rg; return c; };
test('the Final Cut file: a clip with no parts is written as before', () => {
  const plain = buildX.call(ctxFromFixture(fx, {all:true})), same = buildX.call(ctx({all:true}, {}));
  assert.equal(same.text, plain.text);
});
test('the Final Cut file: a kept part is a favourite over its frames, and brings its clip into the file', () => {
  const c = fx.clips.find(x => !x.mark) || fx.clips[0], marks = {}, x = buildX.call(ctx({all:false, maybes:false}, {[c.id]:[[1, 2, 'keep']]}, marks));
  const fps = c.fpsNum / c.fpsDen, i = Math.floor(1 * fps + 1e-6), o = Math.ceil(2 * fps - 1e-6);
  assert.equal(x.n, 1, 'only that clip is in the file');
  assert.ok(x.text.includes('<rating start="' + i * c.fpsDen + '/' + c.fpsNum + 's" duration="' + (o - i) * c.fpsDen + '/' + c.fpsNum + 's" value="favorite"/>'), x.text.split('\n').filter(l => /rating/.test(l)).join('\n'));
  assert.ok(x.text.includes('<match-ratings value="favorites"/>'), 'the selected collection is there for a kept part');
  const r = checkX(x.text, x.n, MiniDOMParser); assert.equal(r.ok, true, JSON.stringify(r.problems));
});
test('the Final Cut file: a cut part of a kept clip splits its rating, and the file passes Final Cut’s DTD', t => {
  const c = fx.clips[0], x = buildX.call(ctx({all:true}, {[c.id]:[[0.5, 1.5, 'cut']]}, {[c.id]:'keep'}));
  const lines = x.text.split('\n'), a = lines.findIndex(l => l.includes('<asset-clip ref="a1"')), R = []; for (let k = a + 1; !lines[k].includes('</asset-clip>'); k++) if (lines[k].includes('<rating')) R.push(/value="(\w+)"/.exec(lines[k])[1]);
  assert.deepEqual(R, ['favorite', 'reject', 'favorite']);
  const r = checkX(x.text, x.n, MiniDOMParser); assert.equal(r.ok, true, JSON.stringify(r.problems));
  const v = validateAgainstDTD(x.text); if (v.skipped) return t.skip(v.skipped); assert.equal(v.ok, true, v.errors || v.error || '');
});
test('the check still refuses a rating that runs past its clip', () => {
  const c = fx.clips[0], x = buildX.call(ctx({all:true}, {[c.id]:[[0.5, 1.5, 'cut']]}, {[c.id]:'keep'}));
  const bad = x.text.replace(/(<rating start="[1-9][^"]*" duration=")[^"]+(" value="reject")/, '$1999999/1s$2');
  assert.notEqual(bad, x.text); assert.equal(checkX(bad, x.n, MiniDOMParser).ok, false);
});
test('the check still refuses two ratings over the same frames, and a part beside a whole-clip rating', () => {
  const c = fx.clips[0], x = buildX.call(ctx({all:true}, {[c.id]:[[0.5, 1.5, 'cut']]}, {[c.id]:'keep'}));
  const one = /\n( *<rating start="[1-9][^"]*" duration="[^"]+" value="reject"\/>)/.exec(x.text)[1];
  assert.equal(checkX(x.text.replace(one, one + '\n' + one.replace('reject', 'favorite')), x.n, MiniDOMParser).ok, false);
  const plain = buildX.call(ctx({all:true}, {}, {[c.id]:'keep'})), whole = /\n( *<rating [^>]*value="favorite"\/>)/.exec(plain.text)[1];
  assert.equal(checkX(plain.text.replace(whole, whole + '\n' + one), plain.n, MiniDOMParser).ok, false);
});
