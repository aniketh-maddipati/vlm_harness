// Takes, the best take and the accidental bin (GROUPING.md 2 and 4, roadmap P7.2): the plain functions read out of the
// page, the two keys that act on them (⌥C, ⌥K: one undo step each, nothing without the key), and the lines they add.
//
//   node --test Tests/web/skim-takes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const C = {TAKE:{gap:120, col:0.11, move:0.10, ev:1.0}, ACC:{short:2, dark:-3, crush:50, blur:0.15}};
for (const [name, args] of [['colDist', 'a, b'], ['serMove', 'a, b'], ['takeMove', 'a, b'], ['takeLike', 'a, b, gap'], ['accidental', 'c'], ['takeBest', 'clips'], ['takes', 'clips, gapBy'], ['takeBy', 'groups']]) {
  C[name] = new Function('Component', 'return ' + extractMethod(src, name, 'static ' + name + '(' + args + ') {').replace(/^static /, 'function '))(C);
}
assert.match(src, /static TAKE = \{gap:120, col:0\.11, move:0\.10, ev:1\.0\};/); assert.match(src, /static ACC = \{short:2, dark:-3, crush:50, blur:0\.15\};/);
// a view: a 16 × 9 brightness grid (the series' thumb); the same view a little brighter still matches, another view does not
const view = (k, b = 0) => Array.from({length:144}, (_, i) => b + (k === 'road' ? (i % 16) / 32 + (i > 72 ? 0.3 : 0) : k === 'lake' ? (Math.floor(i / 16) / 18) : 0.5));
const ready = (id, o) => ({id, name:id + '.MP4', dur:8, fps:24, w:3840, h:2160, col:[0.4, 0.5, 0.3], _px:{0:{th:view('road')}, 3:{th:view('road', 0.1)}}, facts:{state:'ready', ev:0.2, crush:0, sharp:0.8, sharpF:[0.8, 0.9, 0.85], motion:null}, ...o});

test('a take: the next clip of the same view, rate and size within two minutes', () => {
  const a = ready('a'), b = ready('b');
  assert.ok(C.takeLike(a, b, 5)); assert.ok(C.takeLike(a, b, 120));
  assert.ok(!C.takeLike(a, b, 121), 'too long after'); assert.ok(!C.takeLike(a, b, null), 'no gap known: not a take');
  assert.ok(!C.takeLike(a, ready('b', {fps:60}), 5), 'another rate'); assert.ok(!C.takeLike(a, ready('b', {w:1920, h:1080}), 5), 'another size');
  assert.ok(!C.takeLike(a, ready('b', {col:[0.6, 0.3, 0.3]}), 5), 'another colour'); assert.ok(!C.takeLike(a, ready('b', {col:null}), 5), 'no first frame yet');
  assert.ok(!C.takeLike(a, ready('b', {_px:{0:{th:view('lake')}}}), 5), 'the same colours on another view'); assert.ok(C.takeLike(a, ready('b', {_px:{0:{th:view('road', 0.2)}}}), 5), 'the same view, brighter');
  assert.ok(!C.takeLike(a, ready('b', {_px:{0:{th:view('lake')}, 5:{th:view('road')}}}), 5), 'a pan that passes the view is not a retake: the first frames, or the same slots, are compared');
  assert.ok(C.takeLike(ready('a', {_px:{0:{th:view('lake')}, 3:{th:view('road')}, 5:{th:view('road')}}}), ready('b', {_px:{0:{th:view('lake')}, 3:{th:view('road')}, 5:{th:view('road')}}}), 5), 'the same pan twice'); assert.ok(!C.takeLike(a, ready('b', {_px:null, th:null}), 5), 'no frame yet');
  assert.equal(C.takeMove(a, ready('b', {_px:{0:{th:view('road')}}})), 0); assert.equal(C.takeMove(a, {}), null);
  assert.ok(!C.takeLike(a, ready('b', {facts:{state:'ready', ev:1.5}}), 5), 'over a stop apart'); assert.ok(C.takeLike(a, ready('b', {facts:{state:'pending'}}), 5), 'unmeasured: judged on the frame alone');
  assert.ok(Math.abs(C.colDist([0, 0, 0], [1, 1, 1]) - 1) < 1e-3); assert.equal(C.colDist(null, [1, 1, 1]), Infinity);
});

test('the accidental bin: under 2 s, dark, blurred in every frame; a clip not measured yet is not judged', () => {
  assert.equal(C.accidental(ready('a')), null);
  assert.equal(C.accidental(ready('a', {dur:1.6})), 'under 2 s'); assert.equal(C.accidental(ready('a', {dur:2})), null);
  assert.equal(C.accidental(ready('a', {facts:{state:'ready', ev:-3.2, crush:10, sharpF:[0.8, 0.9, 0.7]}})), 'dark');
  assert.equal(C.accidental(ready('a', {facts:{state:'ready', ev:-1, crush:60, sharpF:[0.8, 0.9, 0.7]}})), 'dark', 'mostly crushed is dark too');
  assert.equal(C.accidental(ready('a', {facts:{state:'ready', ev:0, crush:0, sharpF:[0.1, 0.14, 0.05]}})), 'blurred');
  assert.equal(C.accidental(ready('a', {facts:{state:'ready', ev:0, crush:0, sharpF:[0.1, 0.4, 0.05]}})), null, 'one sharp frame is a shot');
  assert.equal(C.accidental(ready('a', {facts:{state:'ready', ev:-4, crush:70, sharpF:[0.1, 0.1, 0.05]}})), 'dark and blurred');
  assert.equal(C.accidental(ready('a', {facts:{state:'pending'}})), null); assert.equal(C.accidental(ready('a', {dur:1, facts:{state:'pending'}})), 'under 2 s');
  assert.equal(C.accidental(null), null);
});

test('the best take: the sharpest, then the steadiest, then the best exposed; an accidental clip is never the best', () => {
  const a = ready('a', {facts:{state:'ready', ev:0.2, sharp:0.6, sharpF:[0.6, 0.7, 0.8]}}), b = ready('b', {facts:{state:'ready', ev:0.2, sharp:0.9, sharpF:[0.9, 0.9, 0.9]}});
  assert.deepEqual(C.takeBest([a, b]), {id:'b', why:'sharpest'});
  const c = ready('c', {facts:{state:'ready', ev:0.2, sharp:0.88, sharpF:[0.9, 0.9, 0.9], shake:{clip:0.2}}}), d = ready('d', {facts:{state:'ready', ev:0.2, sharp:0.9, sharpF:[0.9, 0.9, 0.9], shake:{clip:1.4}, motion:'shaky'}});
  assert.deepEqual(C.takeBest([c, d]), {id:'d', why:'steadiest'}.id === 'd' ? {id:'d', why:'as good as the next'} : null, 'sharpness within 0.1 and d sharper: d first; its shake is worse, so no steadier claim');
  const e = ready('e', {facts:{state:'ready', ev:0.2, sharp:0.9, sharpF:[0.9, 0.9, 0.9], shake:{clip:0.2}}}), f = ready('f', {facts:{state:'ready', ev:0.2, sharp:0.9, sharpF:[0.9, 0.9, 0.9], shake:{clip:1.4}, motion:'shaky'}});
  assert.deepEqual(C.takeBest([f, e]), {id:'e', why:'steadiest'});
  const g = ready('g', {facts:{state:'ready', ev:1.2, sharp:0.9, sharpF:[0.9, 0.9, 0.9], shake:{clip:0.2}}}), h = ready('h', {facts:{state:'ready', ev:0.1, sharp:0.9, sharpF:[0.9, 0.9, 0.9], shake:{clip:0.2}}});
  assert.deepEqual(C.takeBest([g, h]), {id:'h', why:'best exposed'});
  const dark = ready('x', {facts:{state:'ready', ev:-4, crush:80, sharp:1, sharpF:[1, 1, 1]}});
  assert.deepEqual(C.takeBest([dark, a]), {id:'a', why:'first'}); assert.equal(C.takeBest([dark]), null); assert.equal(C.takeBest([ready('p', {facts:{state:'pending'}})]), null);
});

test('takes: runs of two or more in capture order, broken by a gap, a new view or a new rate; each with its best', () => {
  const clips = [ready('a'), ready('b', {facts:{state:'ready', ev:0.2, sharp:0.95, sharpF:[0.95, 1, 1]}}), ready('c'), ready('d', {col:[0.7, 0.2, 0.2]}), ready('e', {col:[0.7, 0.2, 0.2]}), ready('f', {col:[0.7, 0.2, 0.2], fps:60}), ready('g', {fps:60}), ready('h', {fps:60})];
  const gapBy = {a:3, b:4, c:400, d:2, e:2, f:2, g:2};
  const G = C.takes(clips, gapBy);
  assert.deepEqual(G.map(g => g.ids), [['a', 'b', 'c'], ['d', 'e'], ['g', 'h']], 'c ends on a long gap; f is another rate; g h share it');
  assert.equal(G[0].best, 'b'); assert.equal(G[0].why, 'sharpest'); assert.equal(G[1].best, 'd'); assert.equal(G[1].why, 'as good as the next');
  const by = C.takeBy(G);
  assert.deepEqual(by.b, {k:2, n:3, best:true, bestId:'b', why:'sharpest'}); assert.deepEqual(by.c, {k:3, n:3, best:false, bestId:'b', why:'sharpest'}); assert.equal(by.f, undefined);
  assert.deepEqual(C.takes([ready('a')], {}), []); assert.deepEqual(C.takes([], {}), []); assert.deepEqual(C.takes(clips, null), [], 'no gaps known: no takes');
});

test('⌥C cuts the accidental ones and ⌥K keeps the best takes, one undo step each; the footer says so; the lines and chips are in the page', () => {
  const Page = new Function('Component', 'return class {\n' + ['takesNow', 'accidentalIds', 'accWord', 'cutAccidental', 'keepBestTakes'].map(n => extractMethod(src, n, n + '() {')).join('\n') + '\n}')(C);
  const clips = [ready('a', {dur:1.2}), ready('b'), ready('c', {facts:{state:'ready', ev:0.2, sharp:0.95, sharpF:[0.95, 1, 1]}}), ready('d', {col:[0.7, 0.2, 0.2], facts:{state:'ready', ev:0, crush:0, sharp:0.1, sharpF:[0.1, 0.1, 0.05]}})];
  const steps = [], flashes = [];
  const p = Object.assign(new Page(), {d:{clips, gaps:[{}, {}, {}]}, gapBy:{a:1, b:2, c:2}, stks:() => ({groups:[]}), byId:Object.fromEntries(clips.map(c => [c.id, c])), state:{marks:{}, vw:1440}, doMark:(ids, m) => { steps.push([ids, m]); ids.forEach(id => p.state.marks[id] = m); }, flash:t => flashes.push(t), plural:(n, w) => n + ' ' + w + (n === 1 ? '' : 's')});
  assert.deepEqual(p.accidentalIds(), ['a', 'd']); assert.equal(p.accWord(), ' · 2 probably accidental · ⌥C cuts them');
  assert.deepEqual(p.takesNow().groups, [{ids:['a', 'b', 'c'], best:'c', why:'sharpest'}], 'a (under 2 s) is still a take of b: its first frame is alike; it is never the best');
  p.cutAccidental(); assert.deepEqual(steps, [[['a', 'd'], 'cut']]); assert.match(flashes.pop(), /^cut 2 clips that looked accidental · ⌘Z/);
  p.cutAccidental(); assert.equal(steps.length, 1); assert.match(flashes.pop(), /cut already/);
  p.keepBestTakes(); assert.deepEqual(steps[1], [['c'], 'keep']); assert.match(flashes.pop(), /^kept the best take of 1 group · the other takes are as they were/);
  p.keepBestTakes(); assert.equal(steps.length, 2);
  assert.equal(Object.assign(new Page(), {d:{clips:[], gaps:[]}, state:{marks:{}, vw:1440}}).accWord(), '');
  assert.match(src, /e\.code === 'KeyC' && e\.altKey && !meta && !e\.shiftKey[^\n]*this\.cutAccidental\(\)/);
  assert.match(src, /e\.code === 'KeyK' && e\.altKey && !meta && !e\.shiftKey[^\n]*this\.keepBestTakes\(\)/);
  assert.match(src, /add\('accidental', acc \? acc \+ ' · probably accidental' : '', 95, !!acc\)/); assert.match(src, /add\('take', T \? 'take ' \+ T\.k \+ ' of ' \+ T\.n \+ \(T\.best \? ' · best' : ''\) : '', 45, !!T\)/);
  assert.match(src, /facts\.push\(\{k:'shot', v:'probably accidental · ' \+ acc/); assert.match(src, /facts\.push\(\{k:'take', v:T\.k \+ ' of ' \+ T\.n/);
  assert.match(src, /look:\['exposure', 'crushed', 'sharpness', 'motion', 'steady', 'bump', 'shot', 'take'/);
  assert.match(src, /vals\.counts = st\.flash \|\| \(Component\.countsLine\(decided, und, st\.vw\) \+ this\.accWord\(\)\)/);
});
